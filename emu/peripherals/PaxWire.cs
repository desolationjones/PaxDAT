//
// In-process connections between the two emulated chips (docs/EMULATOR_DESIGN.md §4.6).
//
// Renode runs each machine on its own thread, so a peripheral never calls into the other
// machine directly. The sender enqueues bytes on a named wire; the receiver drains it from
// a timer on its own machine (PaxF2SPISlaveRx, PaxSPISlaveRx). Wires: "h7-f205" (H7 SPI2 ->
// F205 SPI1) and "f205-h7" (F205 SPI3 -> H7 SPI3).
//
// Append() serialises writes to the host-side files that both machines share
// (midi-out.jsonl): the H7 writes USB messages, the F205 the DIN ones.
//
using System.Collections.Concurrent;
using System.IO;

namespace Antmicro.Renode.Peripherals
{
    public static class PaxWire
    {
        public static ConcurrentQueue<byte> Get(string name)
        {
            return wires.GetOrAdd(name, _ => new ConcurrentQueue<byte>());
        }

        /// <summary>Empty every wire, e.g. when the emulation restarts.</summary>
        public static void Clear()
        {
            foreach(var w in wires.Values)
            {
                while(w.TryDequeue(out _))
                {
                }
            }
        }

        public static void Append(string path, string text)
        {
            lock(fileLock)
            {
                File.AppendAllText(path, text);
            }
        }

        private static readonly ConcurrentDictionary<string, ConcurrentQueue<byte>> wires = new ConcurrentDictionary<string, ConcurrentQueue<byte>>();
        private static readonly object fileLock = new object();
    }
}

namespace Antmicro.Renode.Peripherals.SPI
{
    /// <summary>Sits on an SPI master and puts every byte it sends on a wire.</summary>
    public sealed class PaxWireTx : ISPIPeripheral
    {
        public PaxWireTx(string wire)
        {
            output = PaxWire.Get(wire);
        }

        public void Reset()
        {
        }

        public byte Transmit(byte data)
        {
            output.Enqueue(data);
            Sent++;
            return 0;
        }

        public void FinishTransmission()
        {
        }

        public long Sent { get; private set; }

        private readonly ConcurrentQueue<byte> output;
    }
}
