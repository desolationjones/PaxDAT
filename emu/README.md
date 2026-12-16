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

   **Co-processor image**: the tail from `0x1E0000`, for the emulated F205:

   ```sh
   tail -c +$((0x1E0000 + 1)) "Target Firmware/hapax.bin" > re-work/carved/f205_0x08004000.bin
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

**Virtual panel:** `emu/scripts/live.sh [--fresh] [--standin] [port]` runs the emulator continuously
and serves a virtual Hapax panel at <http://localhost:8090/>. VS Code forwards the port
from the dev container. Every control drives the firmware, and the screens and LEDs show its output
(`docs/PANEL.md`). Input is ignored for about 2 s after boot, as on the device.

**Co-processor:** by default the F205's own firmware runs as a second machine
(`scripts/hapax_f205.resc`) and drives the DIN MIDI ports, so MIDI goes through the
real co-processor code. USB isn't emulated on the F205, so the USB ports still go
through the H7-side stand-in. `--standin` runs the H7 alone with the stand-in on every
port. Both run at about real time; the F205 adds up to 1–2 ms of latency.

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

**Trying PaxDAT edits:** stop the emulator, put the project on its card, and start it
again:

```sh
emu/scripts/live-stop.sh
emu/scripts/card-put.sh --autoload "MY PROJECT" ~/Downloads/paxdat-*.zip   # or a project folder
emu/scripts/live.sh
```

`card-put.sh` merges a PaxDAT zip into `/HAPAX` (only the changed files are in it) or
copies a whole project folder; `--autoload` makes the device open that project at boot.
To check what the device makes of it, save on the device (hold proA, press the menu
encoder on SAVE), stop the emulator, extract the card and compare:
`npm run paxdat -- diff <paxdat-folder> <extracted-folder>` (`docs/DEVICE_TESTS.md`).

**MIDI:** the panel page's MIDI section connects the emulated ports to the host's
MIDI devices through Web MIDI (Chrome, Edge or Firefox on the machine running the
browser; the dev container needs no MIDI support). Pick a device per port:
- **Into the Hapax:** MIDI IN A, MIDI IN B, USB DEVICE, USB HOST (cable 1).
- **Out of the Hapax:** MIDI OUT A–D, USB DEVICE, USB HOST (every cable goes to the chosen device).
- A test-note button and a two-way monitor work without any device.

Behind it, outgoing messages are appended to `re-work/live/midi-out.jsonl` and incoming
ones read from `midi-in.jsonl` (EMULATOR_DESIGN §4.6): by `PaxMidiDin.cs` on the F205's
UARTs for the DIN ports, and by `PaxCoprocLink.cs` on the H7 for USB (and for every
port with `--standin`). In the monitor (the H7 is selected; `mach set "f205"` switches):
- `sysbus.spi2.link Send "usbd1" 0x90 60 100` injects a note at the H7, `Trace true`
  logs every packet and `Stats` counts them;
- `sysbus.spi3 Trace true` logs every message the F205 sends the H7;
- on the F205, `sysbus.midiDin Send "A" 0x90 60 100` plays a note into DIN IN A and
  `sysbus.midiDin Trace true` logs the DIN traffic.

SysEx isn't passed in or out yet.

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
| `peripherals/PaxCoprocLink.cs`, `PaxSPISlaveRx.cs` | H7 side of the link: SPI2 (out) and SPI3 (in, slave); the stand-in for the F205 (USB ports, or all with `--standin`) |
| `platforms/stm32f205.repl`, `hapax_f205.repl`, `scripts/hapax_f205.resc` | the F205 co-processor as a second machine (Renode's F4 description, adapted; USB OTG stubs) |
| `scripts/card-put.sh` | put PaxDAT output (a zip or project folder) onto the emulator's card |
| `peripherals/PaxWire.cs`, `PaxF2SPISlaveRx.cs`, `PaxMidiDin.cs` | link between the machines, the F205's SPI1 slave, its DIN UARTs bridged to the MIDI files |
| `peripherals/PaxDAC8554.cs`, `PaxCvIn.cs` | CV outputs (DAC8554 on SPI6) and the four gate pins; CV inputs (ADC2) |
| `peripherals/PaxSTM32DMA.cs` | stream DMA with circular, double-buffer and half-transfer support |
| `scripts/hapax_h7.resc` | builds the machine, loads the app at `0x08020000`, attaches the card |
| `scripts/probe.sh`, `scripts/mkcard.sh`, `scripts/pgm2png.py` | run-and-report helper, card-image builder, frame converter |
| `scripts/live.sh`, `live-stop.sh`, `card-extract.sh`, `live/` | virtual panel: launcher, page (`panel-layout.js` holds the control list with LED designators) and a small Node server |
