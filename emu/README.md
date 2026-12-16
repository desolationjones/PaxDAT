# Hapax emulator (Renode)

Runs the unmodified OS 3.22 firmware on an emulated STM32H743. Design and
phases: `docs/EMULATOR_DESIGN.md`. You supply the firmware; nothing from it is
in this repo.

## Setup

1. **Renode 1.17.1**, portable Linux build, unpacked to `re-work/tools/renode`
   (git-ignored):

   ```sh
   curl -LO https://github.com/renode/renode/releases/download/v1.17.1/renode-1.17.1.linux-portable.tar.gz
   # sha256 ac94177678f0ad8f76f0a95bb1b8ad666b448d9a71545b1a06c80b3a847f8d9c
   mkdir -p re-work/tools/renode
   tar -xzf renode-1.17.1.linux-portable.tar.gz -C re-work/tools/renode --strip-components=1
   ```

2. **App image**: the first 0x172CF8 bytes of `hapax.bin` (FIRMWARE_NOTES §2):

   ```sh
   mkdir -p re-work/carved
   head -c $((0x172CF8)) "Target Firmware/hapax.bin" > re-work/carved/app_0x08020000.bin
   ```

3. **SD card**: a FAT32 image with your Hapax folder copied into `/HAPAX`
   (needs `dosfstools` and `mtools`). The emulator writes to the card, so run
   it on a copy:

   ```sh
   emu/scripts/mkcard.sh "Samples/OS 3.22" re-work/card.img
   cp --sparse=always re-work/card.img re-work/card-run.img
   ```

## Run

```sh
emu/scripts/probe.sh 3        # run 3 emulated seconds; print PC/SP/LR and a warning summary
re-work/tools/renode/renode -e 'include @emu/scripts/hapax_h7.resc; start'   # interactive monitor
```

**Virtual panel:** `emu/scripts/live.sh [--fresh] [port]` runs the emulator continuously
and serves a virtual Hapax panel at <http://localhost:8090/>. VS Code forwards the port
from the dev container. Every control drives the firmware, and the screens and LEDs show its output
(`docs/PANEL.md`). Input is ignored for about 2 s after boot, as on the device.

**SD card between sessions:**
- The emulator runs on `re-work/card-run.img` and keeps it, so anything saved on the
  emulated device survives a restart. `--fresh` replaces it with a copy of
  `re-work/card.img` (build that with `mkcard.sh`).
- Stop with `emu/scripts/live-stop.sh`. It asks Renode to quit through its monitor
  (port 1234), which flushes card writes to the image. A hard kill can lose the last writes.
- `emu/scripts/card-extract.sh [image] [outdir]` copies `/HAPAX` out of the card
  (default `re-work/card-out`), for `npm run paxdat -- diff` or `inspect`.
- Checked by saving settings on the emulated device: the new `settings.dat` reached the
  image and was extracted intact.

**MIDI:** the panel page's MIDI section connects the emulated ports to the host's
MIDI devices through Web MIDI (Chrome, Edge or Firefox on the machine running the
browser; the dev container needs no MIDI support). Pick a device per port:
- **Into the Hapax:** MIDI IN A, MIDI IN B, USB DEVICE, USB HOST (cable 1).
- **Out of the Hapax:** MIDI OUT A–D, USB DEVICE, USB HOST (every cable goes to the chosen device).
- A test-note button and a two-way monitor work without any device.

Behind it, `PaxCoprocLink.cs` stands in for the co-processor (EMULATOR_DESIGN §4.6).
It appends outgoing messages to `re-work/live/midi-out.jsonl` and reads incoming ones
from `midi-in.jsonl`. In the monitor, `sysbus.spi2.link Send "A" 0x90 60 100` injects a
note, `Trace true` logs every packet and `Stats` counts them. SysEx is dropped for now.

**CV and gate:** the panel page's CV section shows the four CV outputs as meters
(−5 to +5 V at the nominal scale, with a 1 V/octave note hint, 0 V = C5) and the four
gates as lamps. Set a track's OUTPUT to CV/GATE 1–4, CV 1–4 or GATE 1–4 (hold the
track button, turn E5) and press Play. `PaxDAC8554.cs` decodes the DAC writes on SPI6
and the gate pins, and writes `re-work/live/cv.json`. In the monitor,
`sysbus.spi6.cv Summary` prints the outputs and `Trace true` logs every write.
The two CV inputs have a slider (−5 to +5 V) and a hold-for-gate button each
(`PaxCvIn.cs`, through ADC2); in the monitor, `sysbus.cvIn Set 1 2.5` sets CV IN 1.

Single frames: `sysbus.spi1.oled SaveFrame @frame.pgm` in the monitor writes both
screens side by side as on the panel (128×64 each; `docs/PANEL.md`); `emu/scripts/pgm2png.py frame.pgm
frame.png 4` converts and scales it.

If the PC ends at `0x080F4CC0`, the firmware hit a `BKPT` assertion.
`probe.sh` then prints the stacked frame, whose `pc` is the failed check.

## Files

| File | Purpose |
|---|---|
| `platforms/stm32h743.repl` | Renode's H743 description, vendored and adapted (DMA model, ADC1/ADC2 split) |
| `platforms/hapax_h7.repl` | board level: DBGMCU, ADC2, SPI buses and what sits on them |
| `peripherals/PaxSSD1322.cs` | the two SSD1322 OLED screens on SPI1 |
| `peripherals/PaxPanelInput.cs`, `PaxHT16D35A.cs` | front-panel inputs ('151 bank) and the two LED drivers |
| `peripherals/PaxCoprocLink.cs`, `PaxSPISlaveRx.cs` | stand-in for the F205 co-processor: MIDI over SPI2 (out) and SPI3 (in, slave) |
| `peripherals/PaxDAC8554.cs`, `PaxCvIn.cs` | CV outputs (DAC8554 on SPI6) and the four gate pins; CV inputs (ADC2) |
| `peripherals/PaxSTM32DMA.cs` | stream DMA with circular, double-buffer and half-transfer support |
| `scripts/hapax_h7.resc` | builds the machine, loads the app at `0x08020000`, attaches the card |
| `scripts/probe.sh`, `scripts/mkcard.sh`, `scripts/pgm2png.py` | run-and-report helper, card-image builder, frame converter |
| `scripts/live.sh`, `live-stop.sh`, `card-extract.sh`, `live/` | virtual panel: launcher, page (`panel-layout.js` holds the control list with LED designators) and a small Node server |
