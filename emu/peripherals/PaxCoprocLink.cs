//
// Stand-in for the STM32F205 co-processor's side of the H7 link (docs/EMULATOR_DESIGN.md
// §4.6). Speaks the H7's protocol directly instead of running the F205 image.
//
// H7 -> F205 (SPI2, master, half-duplex transmit, DMA from the 1 ms SysTick):
//   batches of 4-byte packets [status, data1, data2, destination]. Destination codes
//   (FUN_0814ef0c): 7-10 = DIN OUT A-D; USB DEVICE cable 1 = 0x0B, cables 2-16 =
//   0x41-0x4F; USB HOST cable 1 = 0x0C, cables 2-16 = 0x50-0x5E. A batch may start
//   with [x, 0, 0, 0x22] (not decoded yet).
//
// F205 -> H7 (SPI3, H7 is a receive-only slave): nanopb messages, each preceded by a
//   varint length (at most 74). Field 1 of the top-level oneof is 4 fixed bytes holding
//   the same [status, data1, data2, port] record; only the status byte has bit 7 set.
//   Source codes (FUN_0814ef60): 2 = MIDI IN A, 3 = MIDI IN B; USB DEVICE cable 1 = 4,
//   cables 2-16 = 0x23-0x31; USB HOST cable 1 = 5, cables 2-16 = 0x32-0x40. Any other
//   code stops the firmware with "INVALID MIDI MESSAGE" (project_router.cpp:110).
//   A note-on with velocity 0 arrives as a note-off (0x80, velocity 0), as the F205 sends it.
//   Fields 2-4 (two 32-char strings + two small ints; two empty messages) look like USB
//   device information and are not sent yet.
//
// Host side (the virtual panel bridges these files to Web MIDI):
//   Ports are named A-D (DIN), usbd1-usbd16 (USB DEVICE cables), usbh1-usbh16 (USB HOST).
//   MidiOutPath  JSON lines appended per outgoing message: {"t":ms,"port":"A","data":[..]}
//   MidiInFile   JSON lines read from the end, {"port":"A","data":[s,d1,d2]}; polled every 5 ms
//   Send("A", status, d1, d2) injects one message from the monitor.
//
// With ForwardWire set (live.sh's default), the real F205 image runs as a second machine:
// every byte is also put on that wire for its SPI1 (PaxWire.cs, PaxF2SPISlaveRx.cs) and the
// DIN ports belong to its UARTs (PaxMidiDin.cs). USB isn't emulated on the F205, so this
// model keeps handling the USB ports: it writes USB-bound messages itself and slots
// incoming USB messages in between the F205's (PaxSPISlaveRx.FeedMessage).
//
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Timers;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.SPI
{
    public sealed class PaxCoprocLink : ISPIPeripheral
    {
        public PaxCoprocLink(IMachine machine, PaxSPISlaveRx receiver)
        {
            this.machine = machine;
            this.receiver = receiver;
            poll = new LimitTimer(machine.ClockSource, 1000, this, "midiPoll", limit: 5, direction: Direction.Ascending,
                enabled: true, eventEnabled: true, autoUpdate: true);
            poll.LimitReached += PollInput;
            Reset();
        }

        public void Reset()
        {
            packetIndex = 0;
            PacketsOut = 0;
            MessagesIn = 0;
        }

        public byte Transmit(byte data)
        {
            forward?.Enqueue(data);
            packet[packetIndex++] = data;
            if(packetIndex == 4)
            {
                packetIndex = 0;
                Outgoing(packet[0], packet[1], packet[2], packet[3]);
            }
            return 0;
        }

        public void FinishTransmission()
        {
            if(packetIndex != 0)
            {
                this.Log(LogLevel.Warning, "Transfer ended mid-packet ({0} bytes)", packetIndex);
            }
            packetIndex = 0;
        }

        /// <summary>Inject one incoming message, e.g. `sysbus.spi2.link Send "A" 0x90 60 100`.</summary>
        public void Send(string port, int status, int data1, int data2)
        {
            Incoming(port, new[] { (byte)status, (byte)data1, (byte)data2 });
        }

        /// <summary>Source code the firmware expects for an input port name, or -1.</summary>
        public static int SourceCode(string port)
        {
            switch(port)
            {
            case "A": return 2;
            case "B": return 3;
            }
            var cable = Cable(port);
            if(cable < 1)
            {
                return -1;
            }
            var host = port.StartsWith("usbh");
            return cable == 1 ? (host ? 5 : 4) : (host ? 0x31 : 0x22) + cable - 1;
        }

        /// <summary>Name of an output destination code, or "0xNN" if unknown.</summary>
        public static string DestinationName(byte code)
        {
            if(code >= 7 && code <= 10) return ((char)('A' + code - 7)).ToString();
            if(code == 0x0B) return "usbd1";
            if(code == 0x0C) return "usbh1";
            if(code >= 0x41 && code <= 0x4F) return $"usbd{code - 0x40 + 1}";
            if(code >= 0x50 && code <= 0x5E) return $"usbh{code - 0x4F + 1}";
            return $"0x{code:X2}";
        }

        private static int Cable(string port)
        {
            if(port == null || port.Length < 5 || !(port.StartsWith("usbd") || port.StartsWith("usbh")))
            {
                return -1;
            }
            return int.TryParse(port.Substring(4), out var n) && n >= 1 && n <= 16 ? n : -1;
        }

        public string MidiOutPath
        {
            get => midiOutPath;
            set
            {
                midiOutPath = value;
                if(value != null)
                {
                    File.WriteAllText(value, "");
                }
            }
        }

        public string MidiInFile
        {
            get => midiInFile;
            set
            {
                midiInFile = value;
                inputOffset = File.Exists(value) ? new FileInfo(value).Length : 0;
            }
        }

        /// <summary>Wire to the emulated F205's SPI1, or null for the stand-in.</summary>
        public string ForwardWire
        {
            get => forwardWire;
            set
            {
                forwardWire = value;
                forward = string.IsNullOrEmpty(value) ? null : PaxWire.Get(value);
            }
        }

        /// <summary>Log every packet in both directions at Info level.</summary>
        public bool Trace { get; set; }

        public int PacketsOut { get; private set; }
        public int MessagesIn { get; private set; }

        public string Stats => $"out {PacketsOut} packets, in {MessagesIn} messages, rx pending {receiver.Pending}, rx overruns {receiver.Overruns}";

        private void Outgoing(byte status, byte d1, byte d2, byte dest)
        {
            PacketsOut++;
            if(Trace)
            {
                this.Log(LogLevel.Info, "out {0:X2} {1:X2} {2:X2} -> {3:X2} ({4})", status, d1, d2, dest, DestinationName(dest));
            }
            if(midiOutPath == null || (status & 0x80) == 0)
            {
                return;
            }
            var name = DestinationName(dest);
            if(forward != null && !name.StartsWith("usb"))
            {
                return; // the F205's UARTs carry the DIN ports
            }
            var n = MessageLength(status);
            var sb = new StringBuilder();
            sb.Append("{\"t\":").Append((long)machine.ElapsedVirtualTime.TimeElapsed.TotalMilliseconds)
              .Append(",\"port\":\"").Append(name).Append('"').Append(",\"data\":[").Append(status);
            if(n > 1) sb.Append(',').Append(d1);
            if(n > 2) sb.Append(',').Append(d2);
            sb.Append("]}\n");
            try
            {
                PaxWire.Append(midiOutPath, sb.ToString());
            }
            catch(IOException e)
            {
                this.Log(LogLevel.Warning, "Writing {0}: {1}", midiOutPath, e.Message);
            }
        }

        private void Incoming(string portName, byte[] data)
        {
            var port = SourceCode(portName);
            if(port < 0)
            {
                this.Log(LogLevel.Warning, "Unknown input port '{0}' (A, B, usbd1-16, usbh1-16)", portName);
                return;
            }
            if(data.Length == 0 || (data[0] & 0x80) == 0 || data[0] == 0xF0 || data[0] == 0xF7)
            {
                return; // running status and SysEx don't fit the 4-byte record
            }
            var n = MessageLength(data[0]);
            var rec = new byte[4];
            rec[0] = data[0];
            rec[1] = (byte)(n > 1 && data.Length > 1 ? data[1] & 0x7F : 0);
            rec[2] = (byte)(n > 2 && data.Length > 2 ? data[2] & 0x7F : 0);
            rec[3] = (byte)port;
            if((rec[0] & 0xF0) == 0x90 && rec[2] == 0)
            {
                // The F205 turns a note-on with velocity 0 into a note-off, from DIN and USB
                // alike (FUN_0800cc64, FUN_0800ccd8; seen with the emulated F205).
                rec[0] = (byte)(0x80 | (rec[0] & 0x0F));
            }
            // varint length, then field 1 (wire type 2, length 4) of the top-level message
            receiver.FeedMessage(new byte[] { 6, 0x0A, 4, rec[0], rec[1], rec[2], rec[3] });
            MessagesIn++;
            if(Trace)
            {
                this.Log(LogLevel.Info, "in  {0:X2} {1:X2} {2:X2} <- {3:X2} ({4})", rec[0], rec[1], rec[2], rec[3], portName);
            }
        }

        private static int MessageLength(byte status)
        {
            if(status < 0xF0)
            {
                var kind = status & 0xF0;
                return kind == 0xC0 || kind == 0xD0 ? 2 : 3;
            }
            switch(status)
            {
            case 0xF1: case 0xF3: return 2;
            case 0xF2: return 3;
            default: return 1;
            }
        }

        private void PollInput()
        {
            if(midiInFile == null)
            {
                return;
            }
            try
            {
                if(!File.Exists(midiInFile))
                {
                    return;
                }
                using(var f = new FileStream(midiInFile, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    if(f.Length < inputOffset)
                    {
                        inputOffset = 0; // file was recreated
                    }
                    if(f.Length == inputOffset)
                    {
                        return;
                    }
                    f.Seek(inputOffset, SeekOrigin.Begin);
                    using(var r = new StreamReader(f))
                    {
                        var text = r.ReadToEnd();
                        var end = text.LastIndexOf('\n');
                        if(end < 0)
                        {
                            return;
                        }
                        inputOffset += Encoding.UTF8.GetByteCount(text.Substring(0, end + 1));
                        foreach(var line in text.Substring(0, end).Split('\n'))
                        {
                            var m = Regex.Match(line, "\"port\":\"([A-Za-z0-9]+)\",\"data\":\\[([0-9,]*)\\]");
                            if(!m.Success || (forward != null && !m.Groups[1].Value.StartsWith("usb")))
                            {
                                continue; // with the F205 emulated, its UARTs take ports A and B
                            }
                            var parts = m.Groups[2].Value.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                            var bytes = new List<byte>();
                            foreach(var p in parts)
                            {
                                bytes.Add((byte)int.Parse(p));
                            }
                            Incoming(m.Groups[1].Value, bytes.ToArray());
                        }
                    }
                }
            }
            catch(IOException e)
            {
                this.Log(LogLevel.Warning, "Reading {0}: {1}", midiInFile, e.Message);
            }
        }

        private readonly IMachine machine;
        private readonly PaxSPISlaveRx receiver;
        private readonly LimitTimer poll;
        private readonly byte[] packet = new byte[4];
        private int packetIndex;
        private string midiOutPath;
        private string forwardWire;
        private ConcurrentQueue<byte> forward;
        private string midiInFile;
        private long inputOffset;
    }
}
