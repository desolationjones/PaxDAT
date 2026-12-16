//
// CV IN 1 and 2 (docs/EMULATOR_DESIGN.md §4.7): sets the voltages that ADC2 samples.
//
// From the firmware (FUN_080f6a84, FUN_080f6b38, FUN_080f6ce8): ADC2 converts channel 9
// (CV IN 1) and channel 5 (CV IN 2) continuously, 16-bit, by circular DMA into
// 0x240007D0. The input stage inverts: the firmware XORs each sample with 0xFFFF and
// maps the result linearly onto -5 V (0) to +5 V (0xFFFF). CV IN RANGE then picks the
// whole span, its upper half (0 to +5 V) or 40-60 % (-1 to +1 V). As a gate or clock,
// an input goes high above +2 V and low below +1 V.
//
// So a jack voltage V puts (5 - V) / 10 * 3.3 V on the ADC pin: 0 V reads as mid-scale.
// Without this model the pins sit at 0 V, which the firmware reads as +5 V on both jacks.
//
// Voltages come from the monitor (`sysbus.cvIn Set 1 2.5`) or from InputFile, a JSON file
// { "volts": [v1, v2] } that the virtual panel's server rewrites; it is checked every 10 ms.
//
using System;
using System.Globalization;
using System.IO;
using System.Text.RegularExpressions;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Analog;
using Antmicro.Renode.Peripherals.Sensor;
using Antmicro.Renode.Peripherals.Timers;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    public sealed class PaxCvIn : IPeripheral
    {
        public PaxCvIn(IMachine machine, STM32H7_ADC adc)
        {
            this.adc = adc;
            poll = new LimitTimer(machine.ClockSource, 1000, this, "cvInPoll", limit: 10, direction: Direction.Ascending,
                enabled: true, eventEnabled: true, autoUpdate: true);
            poll.LimitReached += PollInput;
            Reset();
        }

        public void Reset()
        {
            // The ADC rejects channels until the machine is built, so the first poll applies these.
            volts[0] = volts[1] = 0;
            pending = true;
        }

        /// <summary>Set CV IN 1 or 2 to a jack voltage (clamped to -5 .. +5 V).</summary>
        public void Set(int input, double volts)
        {
            if(input < 1 || input > 2)
            {
                this.Log(LogLevel.Warning, "No CV IN {0} (1 or 2)", input);
                return;
            }
            this.volts[input - 1] = Math.Max(-5, Math.Min(5, volts));
            Apply(input - 1);
        }

        public double Volts(int input) => volts[(input - 1) & 1];

        public string InputFile
        {
            get => inputFile;
            set
            {
                inputFile = value;
                lastWrite = DateTime.MinValue;
            }
        }

        private void Apply(int i)
        {
            var pinMicrovolts = (5 - volts[i]) / 10 * 3300000;
            adc.SetVoltage((uint)Math.Round(pinMicrovolts), Channels[i]);
        }

        private void PollInput()
        {
            if(pending)
            {
                pending = false;
                Apply(0);
                Apply(1);
            }
            if(inputFile == null)
            {
                return;
            }
            try
            {
                var info = new FileInfo(inputFile);
                if(!info.Exists || info.LastWriteTimeUtc == lastWrite)
                {
                    return;
                }
                lastWrite = info.LastWriteTimeUtc;
                var m = Regex.Match(File.ReadAllText(inputFile), @"""volts""\s*:\s*\[\s*(-?[0-9.]+)\s*,\s*(-?[0-9.]+)\s*\]");
                if(!m.Success)
                {
                    return;
                }
                for(var i = 0; i < 2; i++)
                {
                    var v = double.Parse(m.Groups[i + 1].Value, CultureInfo.InvariantCulture);
                    if(v != volts[i])
                    {
                        Set(i + 1, v);
                    }
                }
            }
            catch(Exception e) when(e is IOException || e is FormatException)
            {
                this.Log(LogLevel.Warning, "Reading {0}: {1}", inputFile, e.Message);
            }
        }

        private static readonly int[] Channels = { 9, 5 };

        private readonly STM32H7_ADC adc;
        private readonly LimitTimer poll;
        private readonly double[] volts = new double[2];
        private string inputFile;
        private DateTime lastWrite;
        private bool pending;
    }
}
