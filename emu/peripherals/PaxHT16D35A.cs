//
// Two Holtek HT16D35A LED matrix drivers sharing SPI4 (docs/EMULATOR_DESIGN.md §4.5).
//
// GPIO inputs: 0 = chip select of chip 0 (PE3), 1 = chip select of chip 1 (PE4), both
// active low. With both low, the firmware broadcasts set-up commands to both chips.
//
// Decoded from the firmware's traffic:
//   CC            software reset
//   41 xx, 42 xx xx xx xx, 31 xx, 32 xx, 34 xx, 36 xx, 37 xx   configuration (stored, not applied)
//   35 xx         system control; bit 1 = display on (0x03 at the end of set-up)
//   80 aa d…      write grey RAM from address aa (224 bytes = 28 rows × 8 COMs per chip)
//   82/84/86/88   other RAM areas, written once at set-up (ignored)
// Every refresh sends 80 00 and 224 grey bytes to one chip at a time.
//
// The grey RAM of both chips is written as JSON to LedStatePath (for the virtual panel),
// at most every LedStateIntervalMs of host time after a change. Mapping RAM bytes to
// pads and buttons is done by the panel (emu/live/led-map.json).
//
using System;
using System.IO;
using System.Text;

using Antmicro.Renode.Core;
using Antmicro.Renode.Peripherals.SPI;

namespace Antmicro.Renode.Peripherals.Miscellaneous
{
    public sealed class PaxHT16D35A : ISPIPeripheral, IGPIOReceiver
    {
        public PaxHT16D35A(IMachine machine)
        {
            Reset();
        }

        public void Reset()
        {
            for(var c = 0; c < 2; c++)
            {
                Array.Clear(ram[c], 0, RamSize);
                selected[c] = false;
                displayOn[c] = false;
            }
        }

        public void OnGPIO(int number, bool value)
        {
            if(number < 0 || number > 1)
            {
                return;
            }
            var nowSelected = !value;
            if(nowSelected && !selected[number])
            {
                // Each chip-select assertion starts a new command.
                byteIndex[number] = 0;
            }
            selected[number] = nowSelected;
            if(!nowSelected)
            {
                MaybeWriteState();
            }
        }

        public byte Transmit(byte data)
        {
            for(var c = 0; c < 2; c++)
            {
                if(selected[c])
                {
                    Receive(c, data);
                }
            }
            return 0;
        }

        public void FinishTransmission()
        {
        }

        private void Receive(int chip, byte data)
        {
            var i = byteIndex[chip]++;
            if(i == 0)
            {
                command[chip] = data;
                if(data == 0xCC)
                {
                    Array.Clear(ram[chip], 0, RamSize);
                    displayOn[chip] = false;
                }
                return;
            }
            switch(command[chip])
            {
            case 0x35:
                if(i == 1)
                {
                    displayOn[chip] = (data & 0x2) != 0;
                    dirty = true;
                }
                break;
            case 0x80:
                if(i == 1)
                {
                    address[chip] = data;
                }
                else
                {
                    var a = address[chip] + (i - 2);
                    if(a < RamSize && ram[chip][a] != data)
                    {
                        ram[chip][a] = data;
                        dirty = true;
                    }
                }
                break;
            }
        }

        /// <summary>Grey RAM of one chip as hex, for the monitor.</summary>
        public string Dump(int chip)
        {
            var sb = new StringBuilder();
            for(var a = 0; a < RamSize; a++)
            {
                if(a % 28 == 0) sb.Append(a == 0 ? "" : "\n");
                sb.Append(ram[chip][a].ToString("X2")).Append(' ');
            }
            return sb.ToString();
        }

        /// <summary>When set, the LED state is written here as JSON: { on: [b, b], ram: [[224], [224]] }.</summary>
        public string LedStatePath { get; set; }

        public int LedStateIntervalMs { get; set; } = 40;

        private void MaybeWriteState()
        {
            if(!dirty || string.IsNullOrEmpty(LedStatePath))
            {
                return;
            }
            var now = DateTime.UtcNow;
            if((now - lastWrite).TotalMilliseconds < LedStateIntervalMs)
            {
                return;
            }
            lastWrite = now;
            dirty = false;
            var sb = new StringBuilder();
            sb.Append("{\"on\":[").Append(displayOn[0] ? "true" : "false").Append(',').Append(displayOn[1] ? "true" : "false").Append("],\"ram\":[");
            for(var c = 0; c < 2; c++)
            {
                sb.Append(c == 0 ? "[" : ",[");
                for(var a = 0; a < RamSize; a++)
                {
                    if(a > 0) sb.Append(',');
                    sb.Append(ram[c][a]);
                }
                sb.Append(']');
            }
            sb.Append("]}");
            var tmp = LedStatePath + ".tmp";
            File.WriteAllText(tmp, sb.ToString());
            File.Move(tmp, LedStatePath, true);
        }

        private const int RamSize = 224;

        private readonly byte[][] ram = { new byte[RamSize], new byte[RamSize] };
        private readonly bool[] selected = new bool[2];
        private readonly bool[] displayOn = new bool[2];
        private readonly int[] byteIndex = new int[2];
        private readonly byte[] command = new byte[2];
        private readonly int[] address = new int[2];
        private bool dirty;
        private DateTime lastWrite;
    }
}
