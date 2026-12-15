//
// Derived from Renode's STM32DMA.cs (Copyright (c) 2010-2025 Antmicro, MIT License).
//
// STM32F4/F7/H7 stream DMA (DMA1/DMA2) with the features the Hapax firmware uses
// and the stock model lacks:
//   - circular mode (CIRC): NDTR reloads and the stream keeps running (ADC scanning);
//   - double-buffer mode (DBM/CT): alternate between M0AR and M1AR (SPI double buffering);
//   - half-transfer, transfer-error, FIFO-error and direct-mode-error flags with their
//     clear bits and interrupt enables;
//   - EN clears itself when a non-circular transfer completes, as on hardware.
// Peripheral-to-memory streams move one peripheral data item per request, which keeps
// NDTR consistent whatever the FIFO threshold is (the stock model could underflow it).
//
using System.Collections.Generic;
using System.Linq;

using Antmicro.Renode.Core;
using Antmicro.Renode.Core.Structure.Registers;
using Antmicro.Renode.Logging;

namespace Antmicro.Renode.Peripherals.DMA
{
    public sealed class PaxSTM32DMA : BasicDoubleWordPeripheral, IKnownSize, IGPIOReceiver, INumberedGPIOOutput
    {
        public PaxSTM32DMA(IMachine machine) : base(machine)
        {
            engine = new DmaEngine(machine.GetSystemBus(this));
            streams = Enumerable.Range(0, NrOfStreams).Select(id => new Stream(this, id)).ToArray();
            Connections = Enumerable.Range(0, NrOfStreams).ToDictionary(idx => idx, idx => streams[idx].IRQ);
            DefineRegisters();
            Reset();
        }

        public override void Reset()
        {
            base.Reset();
            foreach(var stream in streams)
            {
                stream.Reset();
            }
        }

        public void OnGPIO(int number, bool value)
        {
            if(number < 0 || number >= streams.Length)
            {
                this.WarningLog("Attempted to signal DMA stream {0}. Maximum value is {1}", number, streams.Length - 1);
                return;
            }
            streams[number].OnRequest(value);
        }

        public long Size => 0x400;

        public IReadOnlyDictionary<int, IGPIO> Connections { get; }

        private void DefineRegisters()
        {
            // Bit offset of each stream's flag group inside LISR/HISR and LIFCR/HIFCR.
            var flagOffset = new int[] { 0, 6, 16, 22 };

            foreach(var high in new[] { false, true })
            {
                var status = (high ? Registers.HighInterruptStatus : Registers.LowInterruptStatus).Define(this);
                var clear = (high ? Registers.HighInterruptClear : Registers.LowInterruptClear).Define(this);
                for(var i = 0; i < 4; i++)
                {
                    var stream = streams[high ? i + 4 : i];
                    var o = flagOffset[i];
                    status
                        .WithFlag(o, FieldMode.Read, valueProviderCallback: _ => stream.FifoError, name: $"FEIF{stream.Id}")
                        .WithFlag(o + 2, FieldMode.Read, valueProviderCallback: _ => stream.DirectModeError, name: $"DMEIF{stream.Id}")
                        .WithFlag(o + 3, FieldMode.Read, valueProviderCallback: _ => stream.TransferError, name: $"TEIF{stream.Id}")
                        .WithFlag(o + 4, FieldMode.Read, valueProviderCallback: _ => stream.HalfTransfer, name: $"HTIF{stream.Id}")
                        .WithFlag(o + 5, FieldMode.Read, valueProviderCallback: _ => stream.TransferComplete, name: $"TCIF{stream.Id}");
                    clear
                        .WithFlag(o, FieldMode.Set, writeCallback: (_, v) => { if(v) stream.ClearFlags(fifo: true); }, name: $"CFEIF{stream.Id}")
                        .WithFlag(o + 2, FieldMode.Set, writeCallback: (_, v) => { if(v) stream.ClearFlags(directMode: true); }, name: $"CDMEIF{stream.Id}")
                        .WithFlag(o + 3, FieldMode.Set, writeCallback: (_, v) => { if(v) stream.ClearFlags(error: true); }, name: $"CTEIF{stream.Id}")
                        .WithFlag(o + 4, FieldMode.Set, writeCallback: (_, v) => { if(v) stream.ClearFlags(half: true); }, name: $"CHTIF{stream.Id}")
                        .WithFlag(o + 5, FieldMode.Set, writeCallback: (_, v) => { if(v) stream.ClearFlags(complete: true); }, name: $"CTCIF{stream.Id}");
                }
                status.WithReservedBits(12, 4).WithReservedBits(28, 4);
                clear.WithReservedBits(12, 4).WithReservedBits(28, 4);
            }
        }

        private readonly DmaEngine engine;
        private readonly Stream[] streams;

        private const int NrOfStreams = 8;
        private const int StreamStep = 0x18;

        private class Stream
        {
            public Stream(PaxSTM32DMA parent, int id)
            {
                this.parent = parent;
                Id = id;
                DefineRegisters();
                Reset();
            }

            public void Reset()
            {
                dataOffset = 0;
                reloadCount = 0;
                FifoError = DirectModeError = TransferError = HalfTransfer = TransferComplete = false;
                IRQ.Unset();
            }

            public void OnRequest(bool value)
            {
                if(!value)
                {
                    return;
                }
                if(!isEnabled.Value)
                {
                    parent.NoisyLog("Request on disabled DMA stream {0} ignored", Id);
                    return;
                }
                if(direction.Value == Direction.PeripheralToMemory)
                {
                    TransferItems(1);
                }
            }

            public void ClearFlags(bool fifo = false, bool directMode = false, bool error = false, bool half = false, bool complete = false)
            {
                if(fifo) FifoError = false;
                if(directMode) DirectModeError = false;
                if(error) TransferError = false;
                if(half) HalfTransfer = false;
                if(complete) TransferComplete = false;
                UpdateInterrupt();
            }

            public int Id { get; }
            public IGPIO IRQ { get; } = new GPIO();
            public bool FifoError { get; private set; }
            public bool DirectModeError { get; private set; }
            public bool TransferError { get; private set; }
            public bool HalfTransfer { get; private set; }
            public bool TransferComplete { get; private set; }

            private void DefineRegisters()
            {
                var streamOffset = Id * StreamStep;

                (Registers.StreamConfiguration + streamOffset).Define(parent)
                    .WithFlag(0, out isEnabled, name: "EN", writeCallback: (_, value) => HandleEnable(value))
                    .WithFlag(1, out directModeErrorIrqEnable, name: "DMEIE", writeCallback: (_, __) => UpdateInterrupt())
                    .WithFlag(2, out transferErrorIrqEnable, name: "TEIE", writeCallback: (_, __) => UpdateInterrupt())
                    .WithFlag(3, out halfTransferIrqEnable, name: "HTIE", writeCallback: (_, __) => UpdateInterrupt())
                    .WithFlag(4, out transferCompleteIrqEnable, name: "TCIE", writeCallback: (_, __) => UpdateInterrupt())
                    .WithFlag(5, name: "PFCTRL")
                    .WithEnumField(6, 2, out direction, name: "DIR")
                    .WithFlag(8, out circular, name: "CIRC")
                    .WithFlag(9, out peripheralIncrement, name: "PINC")
                    .WithFlag(10, out memoryIncrement, name: "MINC")
                    .WithEnumField(11, 2, out peripheralDataSize, name: "PSIZE")
                    .WithEnumField(13, 2, out memoryDataSize, name: "MSIZE")
                    .WithFlag(15, name: "PINCOS")
                    .WithValueField(16, 2, name: "PL")
                    .WithFlag(18, out doubleBuffer, name: "DBM")
                    .WithFlag(19, out currentTarget, name: "CT")
                    .WithFlag(20, name: "TRBUFF")
                    .WithValueField(21, 2, name: "PBURST")
                    .WithValueField(23, 2, name: "MBURST")
                    .WithReservedBits(25, 7);

                (Registers.StreamNumberOfData + streamOffset).Define(parent)
                    .WithValueField(0, 16, out nrOfData, name: "NDT")
                    .WithReservedBits(16, 16);

                (Registers.StreamPeripheralAddress + streamOffset).Define(parent)
                    .WithValueField(0, 32, out peripheralAddress, name: "PAR");

                (Registers.StreamMemory0Address + streamOffset).Define(parent)
                    .WithValueField(0, 32, out memory0Address, name: "M0A");

                (Registers.StreamMemory1Address + streamOffset).Define(parent)
                    .WithValueField(0, 32, out memory1Address, name: "M1A");

                (Registers.StreamFIFOControl + streamOffset).Define(parent)
                    .WithValueField(0, 2, name: "FTH")
                    .WithFlag(2, name: "DMDIS")
                    // FS: report an empty FIFO (100b), since transfers complete immediately.
                    .WithValueField(3, 3, FieldMode.Read, valueProviderCallback: _ => 0x4, name: "FS")
                    .WithReservedBits(6, 1)
                    .WithFlag(7, out fifoErrorIrqEnable, name: "FEIE", writeCallback: (_, __) => UpdateInterrupt())
                    .WithReservedBits(8, 24);
            }

            private void HandleEnable(bool value)
            {
                if(!value)
                {
                    return;
                }
                dataOffset = 0;
                reloadCount = nrOfData.Value;
                if(reloadCount == 0)
                {
                    parent.WarningLog("Stream {0} enabled with NDTR = 0", Id);
                    return;
                }
                // Memory-sourced streams run to completion at once; peripheral-sourced
                // streams wait for requests. A circular memory-sourced stream runs one pass
                // per enable so it can't spin forever.
                if(direction.Value != Direction.PeripheralToMemory)
                {
                    TransferItems((int)nrOfData.Value);
                }
            }

            private void TransferItems(int items)
            {
                if(direction.Value == Direction.Reserved || nrOfData.Value == 0)
                {
                    return;
                }
                items = (int)System.Math.Min((ulong)items, nrOfData.Value);
                // NDTR counts items of the source size (PSIZE for P2M, MSIZE otherwise,
                // which on this DMA equals PSIZE unless packing is used).
                var unit = direction.Value == Direction.PeripheralToMemory ? PeripheralDataSizeInBytes : MemoryDataSizeInBytes;
                var size = items * unit;
                var memoryBase = doubleBuffer.Value && currentTarget.Value ? memory1Address.Value : memory0Address.Value;
                var memory = memoryBase + (memoryIncrement.Value ? dataOffset : 0);
                var peripheral = peripheralAddress.Value + (peripheralIncrement.Value ? dataOffset : 0);
                var memoryType = DataSizeToTransferType(memoryDataSize.Value);
                var peripheralType = DataSizeToTransferType(peripheralDataSize.Value);

                Request request;
                if(direction.Value == Direction.MemoryToPeripheral)
                {
                    request = new Request(memory, peripheral, size, memoryType, peripheralType, memoryIncrement.Value, peripheralIncrement.Value);
                }
                else
                {
                    // Memory-to-memory uses PAR as the source, like peripheral-to-memory.
                    request = new Request(peripheral, memory, size, peripheralType, memoryType, peripheralIncrement.Value, memoryIncrement.Value);
                }
                parent.engine.IssueCopy(request);

                var before = nrOfData.Value;
                nrOfData.Value -= (ulong)items;
                dataOffset += (ulong)size;
                var half = reloadCount / 2;
                if(before > half && nrOfData.Value <= half && nrOfData.Value > 0)
                {
                    HalfTransfer = true;
                }
                if(nrOfData.Value == 0)
                {
                    HalfTransfer = true;
                    TransferComplete = true;
                    dataOffset = 0;
                    if(circular.Value || doubleBuffer.Value)
                    {
                        nrOfData.Value = reloadCount;
                        if(doubleBuffer.Value)
                        {
                            currentTarget.Value = !currentTarget.Value;
                        }
                    }
                    else
                    {
                        isEnabled.Value = false;
                    }
                }
                UpdateInterrupt();
            }

            private void UpdateInterrupt()
            {
                var irq = (TransferComplete && transferCompleteIrqEnable.Value)
                    || (HalfTransfer && halfTransferIrqEnable.Value)
                    || (TransferError && transferErrorIrqEnable.Value)
                    || (DirectModeError && directModeErrorIrqEnable.Value)
                    || (FifoError && fifoErrorIrqEnable.Value);
                IRQ.Set(irq);
            }

            private TransferType DataSizeToTransferType(DataSize dataSize)
            {
                switch(dataSize)
                {
                case DataSize.HalfWord:
                    return TransferType.Word;
                case DataSize.Word:
                    return TransferType.DoubleWord;
                default:
                    return TransferType.Byte;
                }
            }

            private int PeripheralDataSizeInBytes => 1 << (int)peripheralDataSize.Value;
            private int MemoryDataSizeInBytes => 1 << (int)memoryDataSize.Value;

            private IFlagRegisterField isEnabled;
            private IFlagRegisterField directModeErrorIrqEnable;
            private IFlagRegisterField transferErrorIrqEnable;
            private IFlagRegisterField halfTransferIrqEnable;
            private IFlagRegisterField transferCompleteIrqEnable;
            private IFlagRegisterField fifoErrorIrqEnable;
            private IEnumRegisterField<Direction> direction;
            private IFlagRegisterField circular;
            private IFlagRegisterField peripheralIncrement;
            private IFlagRegisterField memoryIncrement;
            private IEnumRegisterField<DataSize> peripheralDataSize;
            private IEnumRegisterField<DataSize> memoryDataSize;
            private IFlagRegisterField doubleBuffer;
            private IFlagRegisterField currentTarget;
            private IValueRegisterField nrOfData;
            private IValueRegisterField peripheralAddress;
            private IValueRegisterField memory0Address;
            private IValueRegisterField memory1Address;

            private ulong dataOffset;
            private ulong reloadCount;

            private readonly PaxSTM32DMA parent;

            private enum Direction
            {
                PeripheralToMemory = 0x0,
                MemoryToPeripheral = 0x1,
                MemoryToMemory = 0x2,
                Reserved = 0x3,
            }

            private enum DataSize
            {
                Byte = 0x0,
                HalfWord = 0x1,
                Word = 0x2,
                Reserved = 0x3,
            }
        }

        private enum Registers
        {
            LowInterruptStatus = 0x0,
            HighInterruptStatus = 0x4,
            LowInterruptClear = 0x8,
            HighInterruptClear = 0xC,
            StreamConfiguration = 0x10,
            StreamNumberOfData = 0x14,
            StreamPeripheralAddress = 0x18,
            StreamMemory0Address = 0x1C,
            StreamMemory1Address = 0x20,
            StreamFIFOControl = 0x24,
        }
    }
}
