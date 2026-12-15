//
// Two SSD1322 OLED controllers (256x64, 4-bit greyscale) sharing one SPI bus,
// as on the Hapax (docs/EMULATOR_DESIGN.md §4.4).
//
// GPIO inputs:
//   0 = D/C (low = command)            Hapax: PG9
//   1 = screen select                  Hapax: PJ13. The firmware drives PJ13/PJ12 as a
//                                      complementary pair, so while bytes are being sent
//                                      PJ13 low means screen 0 and high means screen 1.
//
// Only what the firmware uses is decoded: column/row windows (0x15/0x75) and RAM writes
// (0x5C), with horizontal address increment. Other commands and their parameters are
// counted and ignored.
//
// Panel geometry: the firmware draws into a 128x64 buffer (text is clipped at x < 0x80)
// and sends 8192 bytes per screen, one byte per pixel: grey level in the high nibble,
// low nibble always 0xF. The controller's 256-pixel window therefore holds each logical
// pixel twice, so the panel is most likely 128x64 on every other segment. SaveFrame
// renders that view (high nibble = even controller pixels); SaveRawFrame shows all 256.
//
using System;
using System.IO;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.SPI;

namespace Antmicro.Renode.Peripherals.Video
{
    public sealed class PaxSSD1322 : ISPIPeripheral, IGPIOReceiver
    {
        public PaxSSD1322(IMachine machine)
        {
            screens = new[] { new Screen(), new Screen() };
            Reset();
        }

        public void Reset()
        {
            dataMode = false;
            selectHigh = false;
            foreach(var s in screens)
            {
                s.Reset();
            }
            FramesCompleted = 0;
        }

        public void OnGPIO(int number, bool value)
        {
            gpioEvents++;
            Trace($"G{number}={(value ? 1 : 0)}");
            switch(number)
            {
            case 0:
                dataMode = value;
                break;
            case 1:
                selectHigh = value;
                break;
            }
        }

        public byte Transmit(byte data)
        {
            Trace($"{(dataMode ? 'D' : 'C')}{(selectHigh ? 1 : 0)}:{data:X2}");
            // The firmware sends its window commands with the select pin in one state and
            // the pixel data that follows with it flipped (it toggles PJ13/PJ12 between the
            // two steps). It always sends the same window to both screens, so commands go
            // to both and RAM data goes to the screen the pin selects.
            if(!dataMode)
            {
                command = data;
                paramIndex = 0;
                foreach(var sc in screens)
                {
                    sc.Commands++;
                    if(data == 0x5C)
                    {
                        sc.StartRamWrite();
                    }
                }
                return 0;
            }
            foreach(var sc in screens)
            {
                switch(command)
                {
                case 0x15:
                    if(paramIndex == 0) sc.ColStart = data; else if(paramIndex == 1) sc.ColEnd = data;
                    break;
                case 0x75:
                    if(paramIndex == 0) sc.RowStart = data; else if(paramIndex == 1) sc.RowEnd = data;
                    break;
                }
            }
            if(command == 0x5C && screens[selectHigh ? 1 : 0].WriteRam(data, HighNibbleFirst))
            {
                FramesCompleted++;
                WriteLiveFrame();
            }
            paramIndex++;
            return 0;
        }

        public void FinishTransmission()
        {
        }

        /// <summary>When true (default) the high nibble of each data byte is the left pixel.</summary>
        public bool HighNibbleFirst { get; set; } = true;

        /// <summary>Number of times a RAM write wrapped past the end of its window.</summary>
        public ulong FramesCompleted { get; private set; }

        /// <summary>
        /// When set, the panel view (as SaveFrame) is rewritten to this path after each
        /// completed screen refresh, at most every LiveFrameIntervalMs of host time.
        /// It's written to a temporary file and renamed, so readers never see a partial frame.
        /// </summary>
        public string LiveFramePath { get; set; }

        public int LiveFrameIntervalMs { get; set; } = 40;

        private void WriteLiveFrame()
        {
            if(string.IsNullOrEmpty(LiveFramePath))
            {
                return;
            }
            var now = DateTime.UtcNow;
            if((now - lastLiveFrame).TotalMilliseconds < LiveFrameIntervalMs)
            {
                return;
            }
            lastLiveFrame = now;
            var tmp = LiveFramePath + ".tmp";
            WritePgm(tmp, Width / 2, 2);
            File.Move(tmp, LiveFramePath, true);
        }

        private DateTime lastLiveFrame;

        /// <summary>
        /// Both screens side by side as on the panel (docs/PANEL.md): the left screen is the
        /// one selected with PJ13 high (index 1), the right one with PJ13 low (index 0).
        /// 128x64 each, 8-bit greyscale PGM.
        /// </summary>
        public void SaveFrame(string path)
        {
            WritePgm(path, Width / 2, 2);
        }

        /// <summary>Both screens' full 256x64 controller RAM, same arrangement, 8-bit greyscale PGM.</summary>
        public void SaveRawFrame(string path)
        {
            WritePgm(path, Width, 1);
        }

        private void WritePgm(string path, int width, int step)
        {
            var total = width * 2 + Gap;
            using(var f = new FileStream(path, FileMode.Create))
            {
                var header = System.Text.Encoding.ASCII.GetBytes($"P5\n{total} {Height}\n255\n");
                f.Write(header, 0, header.Length);
                var row = new byte[total];
                for(var y = 0; y < Height; y++)
                {
                    Array.Clear(row, 0, total);
                    foreach(var (screen, x0) in new[] { (1, 0), (0, width + Gap) })
                    {
                        var px = screens[screen].Pixels;
                        for(var x = 0; x < width; x++)
                        {
                            row[x0 + x] = (byte)(px[y * Width + x * step] * 17);
                        }
                    }
                    f.Write(row, 0, total);
                }
            }
        }

        public string Stats()
        {
            return string.Format("screen0: {0} commands, {1} data bytes; screen1: {2} commands, {3} data bytes; frames {4}; gpio events {5} (dc={6}, select={7})",
                screens[0].Commands, screens[0].DataBytes, screens[1].Commands, screens[1].DataBytes, FramesCompleted, gpioEvents, dataMode, selectHigh);
        }

        private void Trace(string e)
        {
            if(trace.Count < 200) trace.Add(e);
        }

        public string TraceLog() => string.Join(" ", trace);

        private readonly System.Collections.Generic.List<string> trace = new System.Collections.Generic.List<string>();
        private byte command;
        private int paramIndex;
        private ulong gpioEvents;
        private bool dataMode;
        private bool selectHigh;
        private readonly Screen[] screens;

        private const int Width = 256;
        private const int Height = 64;
        private const int Gap = 8;
        // The panel's first column address; the firmware's window is 0x1C..0x5B.
        private const int FirstColumn = 0x1C;

        private class Screen
        {
            public void Reset()
            {
                Array.Clear(Pixels, 0, Pixels.Length);
                ColStart = FirstColumn;
                ColEnd = FirstColumn + 63;
                RowStart = 0;
                RowEnd = 63;
                Commands = DataBytes = 0;
                StartRamWrite();
            }

            public void StartRamWrite()
            {
                col = ColStart;
                row = RowStart;
                byteInColumn = 0;
            }

            // One column address covers 4 pixels = 2 bytes. Returns true on window wrap.
            public bool WriteRam(byte data, bool highFirst)
            {
                DataBytes++;
                var x = (col - FirstColumn) * 4 + byteInColumn * 2;
                if(x >= 0 && x + 1 < Width && row < Height)
                {
                    var first = highFirst ? data >> 4 : data & 0xF;
                    var second = highFirst ? data & 0xF : data >> 4;
                    Pixels[row * Width + x] = (byte)first;
                    Pixels[row * Width + x + 1] = (byte)second;
                }
                if(++byteInColumn < 2)
                {
                    return false;
                }
                byteInColumn = 0;
                if(++col <= ColEnd)
                {
                    return false;
                }
                col = ColStart;
                if(++row <= RowEnd)
                {
                    return false;
                }
                row = RowStart;
                return true;
            }

            public readonly byte[] Pixels = new byte[Width * Height];
            public int ColStart, ColEnd, RowStart, RowEnd;
            public ulong Commands, DataBytes;

            private int col, row, byteInColumn;
        }
    }
}
