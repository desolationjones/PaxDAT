//
// Hapax front-panel inputs: the SN74HC151 multiplexer bank as the firmware scans it
// (docs/EMULATOR_DESIGN.md §4.5, docs/PANEL.md).
//
// The firmware's SysTick handler sets a 3-bit channel on the shared select lines
// (bit 0 = PC14, bit 1 = PC13, bit 2 = PI8) and reads one GPIO data line per '151:
//   - 10 button lines  C15 I11 I12 I13 I14 C4 A7 A6 J0 I15  -> button index line*8+channel (0..79)
//   - 16 pad lines     A5 A4 A3 H4 A2 A1 A0 C3 C2 C1 C0 F10 F9 F8 F7 F6 -> pad index line*8+channel (0..127)
//   - 2 encoder lines  J14 J15 (used by encoder slot 0)
// Inputs are active low (0 = pressed). The encoder push lines read low until the scan
// starts, because the boot-time key check treats a high push as "held" (test mode). Encoder quadrature lines share some button lines
// on fixed channels (EncoderWiring below). All of this comes from the firmware's scan
// routine (FUN_080f8088) and its tables.
//
// GPIO inputs 0..2 receive the select lines. Controls are driven from the monitor
// (Press/Release/Turn) or from a JSON-lines event file written by the virtual panel
// (InputFile), using a control-id map (MapFile, emu/live/panel-map.json).
//
using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Threading;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    public sealed class PaxPanelInput : IPeripheral, IGPIOReceiver
    {
        public PaxPanelInput(IMachine machine, IGPIOReceiver gpioA, IGPIOReceiver gpioC, IGPIOReceiver gpioF,
            IGPIOReceiver gpioH, IGPIOReceiver gpioI, IGPIOReceiver gpioJ)
        {
            this.machine = machine;
            var ports = new Dictionary<char, IGPIOReceiver> { ['A'] = gpioA, ['C'] = gpioC, ['F'] = gpioF, ['H'] = gpioH, ['I'] = gpioI, ['J'] = gpioJ };
            Func<string, Line> line = s => new Line(ports[s[0]], int.Parse(s.Substring(1)));
            buttonLines = Array.ConvertAll(new[] { "C15", "I11", "I12", "I13", "I14", "C4", "A7", "A6", "J0", "I15" }, s => line(s));
            padLines = Array.ConvertAll(new[] { "A5", "A4", "A3", "H4", "A2", "A1", "A0", "C3", "C2", "C1", "C0", "F10", "F9", "F8", "F7", "F6" }, s => line(s));
            j14 = line("J14");
            j15 = line("J15");
            Reset();
        }

        public void Reset()
        {
            Array.Clear(buttonDown, 0, buttonDown.Length);
            Array.Clear(padDown, 0, padDown.Length);
            for(var i = 0; i < 9; i++)
            {
                quadPhase[i] = 0;
                pendingSteps[i] = 0;
                holdCycles[i] = 0;
            }
            select = 0;
            scanStarted = false;
            Drive(); // everything released before the first scan
        }

        // ------------------------------------------------------------------ select lines

        public void OnGPIO(int number, bool value)
        {
            if(number < 0 || number > 2)
            {
                return;
            }
            var bit = 1 << number;
            var next = value ? (select | bit) : (select & ~bit);
            if(next == select)
            {
                return;
            }
            // The firmware writes the three select bits one at a time, so intermediate
            // channels appear briefly. A scan cycle ends when channel 0 follows channel 7.
            if(next == 7)
            {
                sawLastChannel = true;
            }
            else if(next == 0 && sawLastChannel)
            {
                sawLastChannel = false;
                OnCycle();
            }
            select = next;
            Drive();
        }

        private void Drive()
        {
            var ch = select;
            for(var l = 0; l < buttonLines.Length; l++)
            {
                buttonLines[l].Set(ButtonLineLevel(l, ch));
            }
            for(var l = 0; l < padLines.Length; l++)
            {
                padLines[l].Set(!padDown[l * 8 + ch]);
            }
            j14.Set(EncoderLevel(0, true, 5, ch, j14Default: true));
            j15.Set(EncoderLevel(0, false, 4, ch, j14Default: true));
        }

        // High = released / idle; low = pressed.
        private bool ButtonLineLevel(int line, int ch)
        {
            foreach(var w in EncoderWiring)
            {
                if(w.Line == line && w.Channel == ch)
                {
                    return QuadLevel(w.Slot, w.IsA);
                }
            }
            var index = line * 8 + ch;
            // Encoder pushes read low until the scan starts: the boot-time key check
            // (FUN_080f894c) treats a high push line as "held at power-up" and selects a
            // test mode. Once the SysTick scan runs they are active low like every other
            // button. (On the board the mux is probably not driving yet at boot.)
            if(!scanStarted && Array.IndexOf(EncoderPush, index) >= 0)
            {
                return false;
            }
            return !buttonDown[index];
        }

        private bool EncoderLevel(int slot, bool isA, int channel, int ch, bool j14Default)
        {
            return ch == channel ? QuadLevel(slot, isA) : j14Default;
        }

        // ------------------------------------------------------------------ encoders

        // Gray-code sequence of (A, B) levels; one detent = DetentSteps steps.
        private static readonly bool[,] Gray = { { true, true }, { false, true }, { false, false }, { true, false } };

        private bool QuadLevel(int slot, bool isA)
        {
            var p = quadPhase[slot] & 3;
            return isA ? Gray[p, 0] : Gray[p, 1];
        }

        // Called once per full scan cycle (8 SysTicks): advance pending encoder steps.
        private void OnCycle()
        {
            scanStarted = true;
            Cycles++;
            for(var i = 0; i < 9; i++)
            {
                if(holdCycles[i] > 0)
                {
                    holdCycles[i]--;
                    continue;
                }
                var p = Interlocked.CompareExchange(ref pendingSteps[i], 0, 0);
                if(p == 0)
                {
                    continue;
                }
                var dir = Math.Sign(p);
                quadPhase[i] = (quadPhase[i] + dir + 4) & 3;
                Interlocked.Add(ref pendingSteps[i], -dir);
                holdCycles[i] = CyclesPerStep - 1;
            }
            ApplyFileEvents();
        }

        /// <summary>Turn encoder slot 0..8 by whole detents (positive = clockwise).</summary>
        public void TurnSlot(int slot, int detents)
        {
            // The Gray sequence runs backwards for clockwise (checked on the virtual panel).
            Interlocked.Add(ref pendingSteps[slot], -detents * DetentSteps);
        }

        public int DetentSteps { get; set; } = 4;
        public int CyclesPerStep { get; set; } = 3;
        public ulong Cycles { get; private set; }

        // ------------------------------------------------------------------ raw controls

        public void PressButton(int index) => SetButton(index, true);
        public void ReleaseButton(int index) => SetButton(index, false);
        public void PressPad(int index) => SetPad(index, true);
        public void ReleasePad(int index) => SetPad(index, false);

        private void SetButton(int index, bool down)
        {
            if(index < 0 || index >= 80)
            {
                this.Log(LogLevel.Warning, "Button index {0} out of range", index);
                return;
            }
            buttonDown[index] = down;
        }

        private void SetPad(int index, bool down)
        {
            if(index < 0 || index >= 128)
            {
                this.Log(LogLevel.Warning, "Pad index {0} out of range", index);
                return;
            }
            padDown[index] = down;
        }

        // ------------------------------------------------------------------ named controls

        /// <summary>
        /// Control-id map: a flat JSON object, id -> "button:N" | "pad:N" | "enc:S" (S = slot;
        /// its push is the slot's push button). Unknown ids are logged once and ignored.
        /// </summary>
        public string MapFile
        {
            get => mapFile;
            set
            {
                mapFile = value;
                map.Clear();
                foreach(Match m in Regex.Matches(File.ReadAllText(value), "\"([A-Za-z0-9]+)\"\\s*:\\s*\"(button|pad|enc):(\\d+)\""))
                {
                    map[m.Groups[1].Value] = (m.Groups[2].Value, int.Parse(m.Groups[3].Value));
                }
                this.Log(LogLevel.Info, "Loaded {0} control mappings from {1}", map.Count, value);
            }
        }

        public void Press(string id) => Apply(id, "press", 0);
        public void Release(string id) => Apply(id, "release", 0);
        public void Turn(string id, int detents) => Apply(id, "turn", detents);

        private void Apply(string id, string type, int delta)
        {
            // "raw<N>" addresses button index N directly, for mapping unknown buttons.
            var raw = Regex.Match(id, "^raw([0-9]+)$");
            if(raw.Success)
            {
                if(type != "turn") SetButton(int.Parse(raw.Groups[1].Value), type == "press");
                return;
            }
            if(!map.TryGetValue(id, out var target))
            {
                if(unmapped.Add(id))
                {
                    this.Log(LogLevel.Warning, "No mapping for control '{0}' yet", id);
                }
                return;
            }
            var (kind, n) = target;
            switch(kind)
            {
            case "button":
                if(type != "turn") SetButton(n, type == "press");
                break;
            case "pad":
                if(type != "turn") SetPad(n, type == "press");
                break;
            case "enc":
                if(type == "turn") TurnSlot(n, delta);
                else SetButton(EncoderPush[n], type == "press");
                break;
            }
        }

        // ------------------------------------------------------------------ event file

        /// <summary>JSON-lines event file appended by the virtual panel's server; read from its end.</summary>
        public string InputFile
        {
            get => inputFile;
            set
            {
                inputFile = value;
                inputOffset = File.Exists(value) ? new FileInfo(value).Length : 0;
            }
        }

        private void ApplyFileEvents()
        {
            if(inputFile == null || ++filePoll < 4) // every 4 scan cycles ≈ 32 ms
            {
                return;
            }
            filePoll = 0;
            try
            {
                if(!File.Exists(inputFile))
                {
                    return;
                }
                using(var f = new FileStream(inputFile, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
                {
                    if(f.Length < inputOffset)
                    {
                        inputOffset = 0; // file was recreated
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
                        inputOffset += System.Text.Encoding.UTF8.GetByteCount(text.Substring(0, end + 1));
                        foreach(var lineText in text.Substring(0, end).Split('\n'))
                        {
                            var m = Regex.Match(lineText, "\"type\":\"(press|release|turn)\",\"id\":\"([A-Za-z0-9]+)\"(?:,\"delta\":(-?\\d+))?");
                            if(m.Success)
                            {
                                Apply(m.Groups[2].Value, m.Groups[1].Value, m.Groups[3].Success ? int.Parse(m.Groups[3].Value) : 0);
                            }
                        }
                    }
                }
            }
            catch(IOException e)
            {
                this.Log(LogLevel.Warning, "Reading {0}: {1}", inputFile, e.Message);
            }
        }

        // ------------------------------------------------------------------ wiring tables

        private struct Wire
        {
            public Wire(int slot, bool isA, int line, int channel)
            {
                Slot = slot; IsA = isA; Line = line; Channel = channel;
            }
            public int Slot; public bool IsA; public int Line; public int Channel;
        }

        // Encoder quadrature lines on button data lines (line index into buttonLines).
        // Slot 0 uses J14 (A, channel 5) and J15 (B, channel 4) instead.
        private static readonly Wire[] EncoderWiring =
        {
            new Wire(1, true, 8, 0), new Wire(1, false, 8, 1),   // J0
            new Wire(2, true, 8, 7), new Wire(2, false, 8, 6),   // J0
            new Wire(3, true, 6, 1), new Wire(3, false, 6, 0),   // A7
            new Wire(4, true, 6, 2), new Wire(4, false, 6, 3),   // A7
            new Wire(5, true, 9, 3), new Wire(5, false, 9, 2),   // I15
            new Wire(6, true, 9, 4), new Wire(6, false, 9, 5),   // I15
            new Wire(7, true, 9, 7), new Wire(7, false, 9, 6),   // I15
            new Wire(8, true, 7, 0), new Wire(8, false, 7, 1),   // A6
        };

        // Encoder push switch of each slot, as a button index (line*8+channel).
        private static readonly int[] EncoderPush = { 0x3f, 0x43, 0x42, 0x34, 0x35, 0x49, 0x48, 0x3a, 0x3b };

        private class Line
        {
            public Line(IGPIOReceiver port, int pin)
            {
                this.port = port;
                this.pin = pin;
            }

            public void Set(bool high)
            {
                if(high != last)
                {
                    last = high;
                    port.OnGPIO(pin, high);
                }
            }

            private readonly IGPIOReceiver port;
            private readonly int pin;
            private bool? last;
        }

        private readonly IMachine machine;
        private readonly Line[] buttonLines;
        private readonly Line[] padLines;
        private readonly Line j14, j15;
        private readonly bool[] buttonDown = new bool[80];
        private readonly bool[] padDown = new bool[128];
        private readonly int[] quadPhase = new int[9];
        private readonly int[] pendingSteps = new int[9];
        private readonly int[] holdCycles = new int[9];
        private readonly Dictionary<string, (string, int)> map = new Dictionary<string, (string, int)>();
        private readonly HashSet<string> unmapped = new HashSet<string>();
        private int select;
        private bool sawLastChannel;
        private bool scanStarted;
        private string mapFile;
        private string inputFile;
        private long inputOffset;
        private int filePoll;
    }
}
