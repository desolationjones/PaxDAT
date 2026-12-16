//
// MIDI DIN ports of the emulated F205 co-processor (docs/EMULATOR_DESIGN.md §4.6).
//
// From the F205 image: all five U(S)ARTs run at 31250 baud. OUT A-D = USART1, USART2,
// UART4, USART6 (transmit); IN A = USART1, IN B = USART3 (receive).
//
// Outgoing bytes are parsed into messages (running status, real-time bytes, SysEx) and
// appended to MidiOutPath as {"t":ms,"port":"A","data":[..]} lines, the format of
// PaxCoprocLink. Incoming messages are read from MidiInFile ({"port":"A","data":[..]},
// ports A and B only; USB ports are left to the H7 side) and written to the input UARTs.
//
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Timers;
using Antmicro.Renode.Peripherals.UART;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    public sealed class PaxMidiDin : IPeripheral
    {
        public PaxMidiDin(IMachine machine, IUART outA, IUART outB, IUART outC, IUART outD, IUART inA, IUART inB)
        {
            this.machine = machine;
            inputs = new[] { inA, inB };
            var outs = new[] { outA, outB, outC, outD };
            for(var i = 0; i < 4; i++)
            {
                var port = i;
                parsers[i] = new Parser();
                outs[i].CharReceived += b => Output(port, b);
            }
            poll = new LimitTimer(machine.ClockSource, 1000, this, "midiDinPoll", limit: 5, direction: Direction.Ascending,
                enabled: true, eventEnabled: true, autoUpdate: true);
            poll.LimitReached += PollInput;
        }

        public void Reset()
        {
            foreach(var p in parsers)
            {
                p.Reset();
            }
        }

        /// <summary>Send one message into IN A or IN B, e.g. `sysbus.midiDin Send "A" 0x90 60 100`.</summary>
        public void Send(string port, int status, int data1, int data2)
        {
            var bytes = new List<byte> { (byte)status };
            var n = Parser.Length((byte)status);
            if(n > 1) bytes.Add((byte)data1);
            if(n > 2) bytes.Add((byte)data2);
            Input(port, bytes);
        }

        /// <summary>Appended to, never truncated: the H7's link model owns the file.</summary>
        public string MidiOutPath { get; set; }

        public string MidiInFile
        {
            get => midiInFile;
            set
            {
                midiInFile = value;
                inputOffset = File.Exists(value) ? new FileInfo(value).Length : 0;
            }
        }

        /// <summary>Log every message in both directions at Info level.</summary>
        public bool Trace { get; set; }

        public long BytesOut { get; private set; }
        public long BytesIn { get; private set; }

        private void Output(int port, byte b)
        {
            BytesOut++;
            var message = parsers[port].Feed(b);
            if(message == null)
            {
                return;
            }
            var name = ((char)('A' + port)).ToString();
            if(Trace)
            {
                this.Log(LogLevel.Info, "out {0}: {1}", name, BitConverter.ToString(message));
            }
            if(MidiOutPath == null)
            {
                return;
            }
            var sb = new StringBuilder();
            sb.Append("{\"t\":").Append((long)machine.ElapsedVirtualTime.TimeElapsed.TotalMilliseconds)
              .Append(",\"port\":\"").Append(name).Append("\",\"data\":[");
            for(var i = 0; i < message.Length; i++)
            {
                sb.Append(i > 0 ? "," : "").Append(message[i]);
            }
            sb.Append("]}\n");
            try
            {
                PaxWire.Append(MidiOutPath, sb.ToString());
            }
            catch(IOException e)
            {
                this.Log(LogLevel.Warning, "Writing {0}: {1}", MidiOutPath, e.Message);
            }
        }

        private void Input(string port, IList<byte> bytes)
        {
            var i = port == "A" ? 0 : port == "B" ? 1 : -1;
            if(i < 0 || bytes.Count == 0)
            {
                return;
            }
            if(Trace)
            {
                this.Log(LogLevel.Info, "in  {0}: {1}", port, BitConverter.ToString(new List<byte>(bytes).ToArray()));
            }
            foreach(var b in bytes)
            {
                inputs[i].WriteChar(b);
                BytesIn++;
            }
        }

        private void PollInput()
        {
            if(midiInFile == null || !File.Exists(midiInFile))
            {
                return;
            }
            try
            {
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
                            var m = Regex.Match(line, "\"port\":\"([AB])\",\"data\":\\[([0-9,]*)\\]");
                            if(!m.Success)
                            {
                                continue;
                            }
                            var bytes = new List<byte>();
                            foreach(var p in m.Groups[2].Value.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries))
                            {
                                bytes.Add((byte)int.Parse(p));
                            }
                            Input(m.Groups[1].Value, bytes);
                        }
                    }
                }
            }
            catch(IOException e)
            {
                this.Log(LogLevel.Warning, "Reading {0}: {1}", midiInFile, e.Message);
            }
        }

        // Turns a MIDI byte stream into whole messages.
        private sealed class Parser
        {
            public void Reset()
            {
                running = 0;
                buffer.Clear();
                sysex = false;
            }

            public byte[] Feed(byte b)
            {
                if(b >= 0xF8)
                {
                    return new[] { b }; // real-time: may arrive anywhere
                }
                if(sysex)
                {
                    buffer.Add(b);
                    if(b == 0xF7 || buffer.Count > 4096)
                    {
                        sysex = false;
                        return Take();
                    }
                    if((b & 0x80) == 0)
                    {
                        return null;
                    }
                    // another status byte ends the SysEx without F7
                    buffer.RemoveAt(buffer.Count - 1);
                    sysex = false;
                }
                if(b == 0xF0)
                {
                    buffer.Clear();
                    buffer.Add(b);
                    sysex = true;
                    running = 0;
                    return null;
                }
                if((b & 0x80) != 0)
                {
                    buffer.Clear();
                    buffer.Add(b);
                    running = b < 0xF0 ? b : (byte)0; // system common cancels running status
                    return Length(b) == 1 ? Take() : null;
                }
                if(buffer.Count == 0)
                {
                    if(running == 0)
                    {
                        return null; // stray data byte
                    }
                    buffer.Add(running);
                }
                buffer.Add(b);
                return buffer.Count == Length(buffer[0]) ? Take() : null;
            }

            public static int Length(byte status)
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

            private byte[] Take()
            {
                var m = buffer.ToArray();
                buffer.Clear();
                return m;
            }

            private readonly List<byte> buffer = new List<byte>();
            private byte running;
            private bool sysex;
        }

        private readonly IMachine machine;
        private readonly IUART[] inputs;
        private readonly Parser[] parsers = new Parser[4];
        private readonly LimitTimer poll;
        private string midiInFile;
        private long inputOffset;
    }
}
