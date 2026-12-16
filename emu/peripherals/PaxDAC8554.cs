//
// CV and gate outputs (docs/EMULATOR_DESIGN.md §4.7): the TI DAC8554 on SPI6 plus the four
// gate pins.
//
// From the firmware (FUN_080f70a0, FUN_080f77b8): each DAC write pulses SYNC (PK3) high,
// then low, and sends three bytes: a control byte (channel << 1) | 0x10, i.e. "write and
// update one channel", then the 16-bit code, high byte first. Nominal scale (the firmware's
// calibration test levels at 0x0818232C): 0 V = 32767, 6553.25 codes per volt, -5 V to
// +5 V. The device's own calibration.dat would trim this; the card has none.
// Gates are GPIOB pins 9, 8, 7, 6 for gates 1-4, driven either as a level (gate) or a
// 13 ms pulse (trigger). A user setting inverts them; levels are reported as driven.
//
// GPIO inputs: 0-3 = gates 1-4, 4 = SYNC (a falling edge starts a frame).
//
// State is written as JSON to CvStatePath (for the virtual panel) at most every
// CvStateIntervalMs of virtual time after a change:
//   { "cv": [code x4], "gate": [bool x4], "pulses": [rising edges x4] }
// The pulse counts let the panel show triggers shorter than its polling interval.
//
using System;
using System.IO;
using System.Text;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.SPI;
using Antmicro.Renode.Peripherals.Timers;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    public sealed class PaxDAC8554 : ISPIPeripheral, IGPIOReceiver
    {
        public PaxDAC8554(IMachine machine)
        {
            flush = new LimitTimer(machine.ClockSource, 1000, this, "cvFlush", limit: 20, direction: Direction.Ascending,
                enabled: true, eventEnabled: true, autoUpdate: true);
            flush.LimitReached += WriteState;
            Reset();
        }

        public void Reset()
        {
            for(var i = 0; i < 4; i++)
            {
                buffer[i] = output[i] = Mid;
                gate[i] = false;
                pulses[i] = 0;
            }
            byteIndex = 0;
            dirty = true;
        }

        public void OnGPIO(int number, bool value)
        {
            if(number >= 0 && number < 4)
            {
                if(value && !gate[number])
                {
                    pulses[number]++;
                }
                if(gate[number] != value)
                {
                    gate[number] = value;
                    dirty = true;
                    if(Trace)
                    {
                        this.Log(LogLevel.Info, "gate {0} {1}", number + 1, value ? "on" : "off");
                    }
                }
            }
            else if(number == 4)
            {
                if(!value && sync)
                {
                    byteIndex = 0;
                }
                sync = value;
            }
        }

        public byte Transmit(byte data)
        {
            frame[byteIndex++] = data;
            if(byteIndex == 3)
            {
                byteIndex = 0;
                Write(frame[0], (ushort)(frame[1] << 8 | frame[2]));
            }
            return 0;
        }

        public void FinishTransmission()
        {
        }

        /// <summary>DAC code of a channel (0-3).</summary>
        public int Code(int channel) => output[channel & 3];

        /// <summary>Nominal output voltage of a channel (0-3).</summary>
        public double Volts(int channel) => (output[channel & 3] - Mid) / CodesPerVolt;

        public string Summary
        {
            get
            {
                var sb = new StringBuilder();
                for(var i = 0; i < 4; i++)
                {
                    sb.AppendFormat("CV{0} {1,6} ({2} V)  gate {3} ({4} pulses)\n",
                        i + 1, output[i], Signed(Volts(i)), gate[i] ? "on " : "off", pulses[i]);
                }
                return sb.ToString();
            }
        }

        /// <summary>Log every DAC write and gate change at Info level.</summary>
        public bool Trace { get; set; }

        public string CvStatePath { get; set; }

        public int CvStateIntervalMs
        {
            get => (int)flush.Limit;
            set => flush.Limit = (ulong)Math.Max(1, value);
        }

        private void Write(byte control, ushort code)
        {
            var load = (control >> 4) & 3;
            var channel = (control >> 1) & 3;
            if((control & 0xC0) != 0)
            {
                return; // addressed to another DAC8554 on the bus
            }
            buffer[channel] = code;
            switch(load)
            {
            case 1: // update this channel
                Load(channel);
                break;
            case 2: // update all channels from their buffers
            case 3: // broadcast
                for(var i = 0; i < 4; i++)
                {
                    Load(i);
                }
                break;
            }
            if(Trace)
            {
                this.Log(LogLevel.Info, "DAC {0:X2} ch{1} {2} ({3} V)", control, channel + 1, code, Signed((code - Mid) / CodesPerVolt));
            }
        }

        private static string Signed(double volts) => (volts < 0 ? "-" : "+") + Math.Abs(volts).ToString("0.000");

        private void Load(int channel)
        {
            if(output[channel] != buffer[channel])
            {
                output[channel] = buffer[channel];
                dirty = true;
            }
        }

        private void WriteState()
        {
            if(!dirty || string.IsNullOrEmpty(CvStatePath))
            {
                return;
            }
            dirty = false;
            var sb = new StringBuilder("{\"cv\":[");
            for(var i = 0; i < 4; i++) sb.Append(i > 0 ? "," : "").Append(output[i]);
            sb.Append("],\"gate\":[");
            for(var i = 0; i < 4; i++) sb.Append(i > 0 ? "," : "").Append(gate[i] ? "true" : "false");
            sb.Append("],\"pulses\":[");
            for(var i = 0; i < 4; i++) sb.Append(i > 0 ? "," : "").Append(pulses[i]);
            sb.Append("]}");
            try
            {
                var tmp = CvStatePath + ".tmp";
                File.WriteAllText(tmp, sb.ToString());
                File.Move(tmp, CvStatePath, true);
            }
            catch(IOException e)
            {
                this.Log(LogLevel.Warning, "Writing {0}: {1}", CvStatePath, e.Message);
            }
        }

        private const int Mid = 32767;
        private const double CodesPerVolt = 6553.25;

        private readonly LimitTimer flush;
        private readonly ushort[] buffer = new ushort[4];
        private readonly ushort[] output = new ushort[4];
        private readonly bool[] gate = new bool[4];
        private readonly int[] pulses = new int[4];
        private readonly byte[] frame = new byte[3];
        private int byteIndex;
        private bool sync;
        private bool dirty;
    }
}
