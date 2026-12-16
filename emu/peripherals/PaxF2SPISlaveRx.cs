//
// STM32F2 SPI in slave, receive-only mode: the F205's SPI1, which receives the H7's MIDI
// packets (docs/EMULATOR_DESIGN.md §4.6). Renode's STM32SPI model is master-only.
//
// The firmware (IRQ_35) reads one byte from DR per RXNE interrupt and assembles 4-byte
// packets, so the IRQ is held while the receive FIFO holds data, SPE and RXNEIE are set.
// Bytes come from the "h7-f205" wire (PaxWire.cs), drained every 100 µs of virtual time.
//
using System.Collections.Concurrent;
using System.Collections.Generic;

using Antmicro.Renode.Core;
using Antmicro.Renode.Peripherals.Bus;
using Antmicro.Renode.Peripherals.Timers;
using Antmicro.Renode.Time;

namespace Antmicro.Renode.Peripherals.SPI
{
    public sealed class PaxF2SPISlaveRx : IDoubleWordPeripheral, IWordPeripheral, IKnownSize
    {
        public PaxF2SPISlaveRx(IMachine machine, string wire = "h7-f205")
        {
            IRQ = new GPIO();
            input = PaxWire.Get(wire);
            drain = new LimitTimer(machine.ClockSource, 1000000, this, "spiDrain", limit: 100, direction: Direction.Ascending,
                enabled: true, eventEnabled: true, autoUpdate: true);
            drain.LimitReached += Drain;
            Reset();
        }

        public void Reset()
        {
            fifo.Clear();
            cr1 = cr2 = i2scfgr = 0;
            Received = 0;
            IRQ.Unset();
        }

        public uint ReadDoubleWord(long offset)
        {
            switch(offset)
            {
            case Cr1: return cr1;
            case Cr2: return cr2;
            case Sr: return fifo.Count > 0 ? 0x3u : 0x2u; // RXNE, TXE
            case Dr: return Pop();
            case I2scfgr: return i2scfgr;
            default:
                return 0;
            }
        }

        public void WriteDoubleWord(long offset, uint value)
        {
            switch(offset)
            {
            case Cr1: cr1 = value; break;
            case Cr2: cr2 = value; break;
            case I2scfgr: i2scfgr = value; break;
            default:
                break; // DR (nothing to send), CRC registers
            }
            Update();
        }

        public ushort ReadWord(long offset) => (ushort)ReadDoubleWord(offset);

        public void WriteWord(long offset, ushort value) => WriteDoubleWord(offset, value);

        public long Size => 0x400;

        public GPIO IRQ { get; }

        public int Pending => fifo.Count;

        public long Received { get; private set; }

        private void Drain()
        {
            var any = false;
            while(input.TryDequeue(out var b))
            {
                fifo.Enqueue(b);
                Received++;
                any = true;
            }
            if(any)
            {
                Update();
            }
        }

        private uint Pop()
        {
            var v = fifo.Count > 0 ? fifo.Dequeue() : 0u;
            Update();
            return v;
        }

        private void Update()
        {
            IRQ.Set(fifo.Count > 0 && (cr1 & 0x40) != 0 && (cr2 & 0x40) != 0);
        }

        private readonly ConcurrentQueue<byte> input;
        private readonly LimitTimer drain;
        private readonly Queue<byte> fifo = new Queue<byte>();
        private uint cr1, cr2, i2scfgr;

        private const long Cr1 = 0x00, Cr2 = 0x04, Sr = 0x08, Dr = 0x0C, I2scfgr = 0x1C;
    }
}
