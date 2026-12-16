//
// STM32H7 SPI in slave, receive-only mode: just enough of the register set for the
// Hapax's SPI3, which receives the co-processor's messages (docs/EMULATOR_DESIGN.md §4.6).
// Renode's STM32H7_SPI model is master-only.
//
// The firmware enables RXPIE and reads one byte from RXDR per interrupt (IRQ_51), so the
// IRQ is held high while the receive FIFO holds data and RXPIE is set. Bytes arrive
// through Feed(), called by the co-processor link model (PaxCoprocLink.cs).
//
using System.Collections.Generic;

using Antmicro.Renode.Core;
using Antmicro.Renode.Logging;
using Antmicro.Renode.Peripherals.Bus;

namespace Antmicro.Renode.Peripherals.SPI
{
    public sealed class PaxSPISlaveRx : IDoubleWordPeripheral, IBytePeripheral, IKnownSize
    {
        public PaxSPISlaveRx(IMachine machine)
        {
            IRQ = new GPIO();
            Reset();
        }

        public void Reset()
        {
            lock(fifo)
            {
                fifo.Clear();
            }
            cr1 = cr2 = cfg1 = cfg2 = ier = i2scfgr = 0;
            cfg1 = 0x00070007;
            Overruns = 0;
            IRQ.Unset();
        }

        public void Feed(byte[] data)
        {
            lock(fifo)
            {
                foreach(var b in data)
                {
                    if(fifo.Count >= FifoLimit)
                    {
                        Overruns++;
                        break;
                    }
                    fifo.Enqueue(b);
                }
            }
            Update();
        }

        public uint ReadDoubleWord(long offset)
        {
            switch(offset)
            {
            case Cr1: return cr1;
            case Cr2: return cr2;
            case Cfg1: return cfg1;
            case Cfg2: return cfg2;
            case Ier: return ier;
            case Sr: return Status();
            case Rxdr: return Pop();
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
            case Cfg1: cfg1 = value; break;
            case Cfg2: cfg2 = value; break;
            case Ier: ier = value; break;
            case I2scfgr: i2scfgr = value; break;
            default:
                break; // IFCR, TXDR, CRC: nothing to do for a receiver
            }
            Update();
        }

        public byte ReadByte(long offset)
        {
            return offset == Rxdr ? (byte)Pop() : (byte)ReadDoubleWord(offset & ~3L);
        }

        public void WriteByte(long offset, byte value)
        {
            WriteDoubleWord(offset & ~3L, value);
        }

        public int Pending
        {
            get { lock(fifo) { return fifo.Count; } }
        }

        public int Overruns { get; private set; }

        public long Size => 0x400;

        public GPIO IRQ { get; }

        private uint Status()
        {
            uint sr = 0x1002; // TXC, TXP
            lock(fifo)
            {
                if(fifo.Count > 0)
                {
                    sr |= 1; // RXP
                }
            }
            return sr;
        }

        private uint Pop()
        {
            uint v = 0;
            lock(fifo)
            {
                if(fifo.Count > 0)
                {
                    v = fifo.Dequeue();
                }
            }
            Update();
            return v;
        }

        private void Update()
        {
            bool pending;
            lock(fifo)
            {
                pending = fifo.Count > 0;
            }
            IRQ.Set(pending && (cr1 & 1) != 0 && (ier & 1) != 0);
        }

        private readonly Queue<byte> fifo = new Queue<byte>();
        private uint cr1, cr2, cfg1, cfg2, ier, i2scfgr;

        private const int FifoLimit = 4096;
        private const long Cr1 = 0x00, Cr2 = 0x04, Cfg1 = 0x08, Cfg2 = 0x0C, Ier = 0x10, Sr = 0x14, Rxdr = 0x30, I2scfgr = 0x50;
    }
}
