# PaxDAT: Hapax emulator design

Status: proposal (2026-12-15). Goal chosen: **run the unmodified OS 3.22
firmware** (`hapax.bin`) on emulated hardware, so that firmware changes can be
tested before they touch a device, and so that a future custom firmware has a
test bench from day one.

Inputs: the firmware findings in `FIRMWARE_NOTES.md` and a visual inspection of
the circuit boards (chip markings below). Like the firmware itself, the
emulator never ships Squarp code: you supply your own `hapax.bin`.

---

## 1. Goals and non-goals

**Goals**

1. Boot the stock H7 application and reach the normal UI on two emulated OLED
   screens.
2. Load and save projects on an emulated SD card, so that files written by the
   editor can be checked exactly as the device would load them.
3. Drive the UI from a virtual front panel: pads, buttons, encoders and LEDs.
4. Run the co-processor image as well, so MIDI goes in and out through the
   firmware's own code path, and connect it to real MIDI ports on the host.
5. Make patched firmware as easy to run as stock firmware, with tracing and a
   debugger.

**Non-goals for now**

- Cycle-accurate timing. Musical timing has to be steady, not cycle-exact (§6).
- Emulating the H7 bootloader. It isn't in `hapax.bin` (§4.1).
- USB host and USB device at the protocol level. They come last (§7).
- Audio. The Hapax produces none.

## 2. Hardware inventory

| Part | Marking | What it is | Role (source) |
|---|---|---|---|
| Main MCU | STM32H743BIT6 | Cortex-M7, 2 MB flash, 1 MB RAM, LQFP208. **No crypto/hash unit**: that's the H753 | sequencer, UI, SD card, screens, panel (firmware) |
| Co-processor | STM32F205RCT7 | **Cortex-M3** (no FPU), 256 KB flash, 96 KB SRAM (stack top `0x20018000` ✅), LQFP64 | MIDI DIN ports and USB device/host: 5 U(S)ARTs + USB OTG referenced, plus SPI1/SPI3 (firmware) |
| SDRAM | ISSI IS42S32800J-7TLI | 256 Mbit = **32 MB**, 32-bit bus, 143 MHz | on the H7 FMC; "SDRAM FAIL" self-test (firmware) |
| Screens | not yet read | two OLED modules, **SSD1322** controller (init sequence) | on **SPI1** (transmit-only, DMA1 stream 0); D/C = PG9; select = PJ13/PJ12. 128×64 logical, 4-bit grey (§4.4) |
| Panel inputs | TI SN74HC151 (20+) | 8-to-1 digital multiplexers | button/pad/encoder scanning: shared select lines, one data line each |
| Panel LEDs | Holtek HT16D35A | RGB LED matrix driver | pad and button LEDs, on **SPI4** (its init and display-RAM writes are visible there; "SPI4 BUFFER 1/2") |
| Panel link | 50-conductor FPC + power ribbon | | panel ICs wired straight to the H7 (no panel MCU seen) |
| CV out | TI DAC8554 | quad 16-bit SPI DAC | CV 1–4 |
| Gate/MIDI out buffers | TI '244 octal buffer | | gates 1–4 from GPIO; probably also the MIDI DIN outputs |
| CV in | Microchip MCP3202 (🟡 marking barely legible) | 2-channel 12-bit SPI ADC | CV IN 1–2 (the mod-matrix sources) |
| Debug | 10-pin Tag-Connect footprint near the H7 | SWD | none found near the F205 |

The firmware reads CV IN 1–2 through the H7's own ADC2 (§4.7), and no code touches
SPI5, so the MCP3202 identification is doubtful. What ADC1 and ADC3 measure is still
open: the pads, a battery or a supply rail are all candidates.

## 3. Architecture

```
┌──────────────── Host front end (browser or desktop) ─────────────────┐
│  2 × OLED view · pads + LEDs · buttons · encoders · CV/gate meters   │
│  host MIDI ports (Web MIDI / ALSA / CoreMIDI) · SD image picker       │
└───────────────▲───────────────────────────────────────▲──────────────┘
                │ panel events / frames, LED state       │ MIDI bytes
┌───────────────┴───────────────────────────────────────┴──────────────┐
│ Emulation (Renode, two machines, one virtual clock)                  │
│                                                                      │
│  ┌──────────── H743 ────────────┐  link  ┌──────── F205 ──────────┐   │
│  │ Cortex-M7 + FPU, flash, RAM  │◀──────▶│ Cortex-M3, flash, RAM  │   │
│  │ RCC/PWR (stubs), GPIO, EXTI  │ (SPI?) │ RCC, GPIO, U(S)ART ×5  │   │
│  │ DMA1/2, BDMA, MDMA, DMAMUX   │        │ USB OTG (late)         │   │
│  │ FMC → SDRAM 32 MB            │        └────────────────────────┘   │
│  │ SDMMC1 → SD card (image)     │                                    │
│  │ SPI1 → OLED ×2 (SSD1322)     │                                    │
│  │ SPI4 → HT16D35A; GPIO → '151s │                                    │
│  │ SPI → DAC8554, MCP3202       │                                    │
│  └──────────────────────────────┘                                    │
├──────────────────────────────────────────────────────────────────────┤
│ Tooling: GDB stub · access tracer · unmapped-access log · snapshots  │
└──────────────────────────────────────────────────────────────────────┘
```

### 3.1 Why Renode

- It runs **several machines on one virtual clock** and connects them, which
  the H7 + F205 pair needs.
- It ships STM32 platform descriptions for both families. We extend them
  instead of starting from nothing. How complete the H7 peripherals are
  (SDMMC, FMC, MDMA/BDMA, DMAMUX) gets checked in phase E0.
- Peripherals can be added in C# (fast, typed) or Python (quick experiments)
  without rebuilding Renode. Board wiring goes in a `.repl` file.
- It has a GDB server, execution tracing, and logging of accesses to
  unimplemented peripherals. Those are what we need to find out what is
  missing.

Alternatives:
- **QEMU** has an STM32F205 machine (`netduino2`), which is a useful reference
  for the co-processor, but it has no H7 and doesn't co-simulate two
  machines.
- A **custom Unicorn harness** gives full control but means writing every
  peripheral and the scheduler ourselves.

Renode remains the base unless E0 shows a blocker.

### 3.2 Repository layout

```
emu/
  platforms/   hapax_h7.repl, hapax_f2.repl, hapax.resc (wiring, memory map, boot)
  peripherals/ C# models: OLED, HT16D35A, HC151 scan, DAC8554, MCP3202, link, SD
  frontend/    panel UI (reuses apps/web components where useful)
  tests/       Robot Framework tests (Renode's native test runner)
```

`hapax.bin`, carved images and SD images stay out of git, like `re-work/`.

## 4. Key problems and how to approach them

### 4.1 Boot without the bootloader

The H7 bootloader occupies the first 128 KB sector and isn't in `hapax.bin`.
The emulator loads the carved app at `0x08020000` and starts it the way a
bootloader would: set VTOR, take SP and the reset vector from the app's vector
table, then jump.

Risk: the real bootloader may leave clocks, the MPU, caches or RAM in a state
the app relies on. Mitigations:
- watch for early faults or polling loops in E0;
- if needed, read the state at app entry from the real device over SWD
  (§4.6) and reproduce it.

### 4.2 Clocks and polling loops

HAL code waits for PLL lock, oscillator-ready and peripheral-ready flags. The
RCC/PWR models must report "ready" immediately. Every loop that spins on a
status bit gets found from the access log, and its peripheral model then sets
that bit. This is the main work of E0.

### 4.3 SD card

- SDMMC1 with DMA, backed by a **FAT32 image file**.
- A helper builds the image from a folder (for example `Samples/OS 3.22/`
  placed under `/HAPAX/`) and extracts it again afterwards.
- This is where the emulator pays off for the editor (§5): PaxDAT output can
  be loaded by the real firmware code, and the emulator's own saves can be
  compared with the device's.

### 4.4 Screens

Done in `emu/peripherals/PaxSSD1322.cs`.
- **Controller: SSD1322.** The firmware's init sequence is `AE`, `A0 04 11`,
  `B4 A2 FD`, `B9`, `00`, `D1 82 20`, `A6`. The display-enhancement commands
  `B4`/`D1` exist only on the SSD1322. Each refresh sends `C1 <contrast>`,
  `15 1C 5B` (columns), `75 00 3F` (rows), `5C`, then 8192 bytes by DMA.
- **Geometry (🟡 inferred):** the firmware draws into a 128×64 buffer (text is
  clipped at x < 128) and sends one byte per pixel: grey in the high nibble,
  low nibble always `F`. The controller window is 256 pixels wide, so the
  panel is most likely 128×64 on every other segment. The emulator shows the
  high nibbles; `SaveRawFrame` keeps all 256 columns. Counting the physical
  pixels on a real screen would confirm this.
- **Pins:** D/C is PG9, low for a command. Screen select is PJ13 with PJ12 as its
  complement. The firmware flips the pair between the window commands and
  the pixel data, so the model applies window commands to both screens and
  routes pixel data by PJ13.
- Frames are exported as PGM (`SaveFrame`); `emu/scripts/pgm2png.py` converts them.
- **Oracle:** the firmware can save screenshots ("SCREENSHOT SAVED"). Comparing a
  device screenshot with an emulator frame of the same screen validates the
  model pixel for pixel.

### 4.5 Front panel

- **Inputs:** the '151s share select lines (A/B/C from H7 GPIOs). Each output
  feeds one H7 GPIO input. The model holds a matrix of virtual switch states
  and answers GPIO reads according to the current select value. Encoders are
  two switch bits each, with quadrature sequences generated by the front end.
  The physical layout is in `PANEL.md` (≈207 switch inputs: 128 pads, 52
  buttons, 9 encoders with push). The mapping from mux input to control comes
  from that plus a "press one control, watch which bit changes" session in the
  emulator.
- **LEDs:** model the HT16D35A's command set (display RAM writes,
  brightness), then render its RAM as pad and button colours. Its bus (SPI,
  I2C or bit-banged GPIO) gets confirmed from the init code.

### 4.6 Co-processor and link

- **The link (found, 2026-12-16).** No UART is used on the H7. Two SPIs carry the
  link, both set up by `FUN_080f7880` (called from the main init `FUN_08152dd8`):

  | Direction | H7 side | Framing |
  |---|---|---|
  | H7 → F205 | **SPI2**, master, half-duplex transmit, 8-bit, DMA | batches of 4-byte packets `[status, data1, data2, destination]`, built and sent once per 1 ms SysTick by `FUN_080f7c20` |
  | F205 → H7 | **SPI3**, slave, receive-only, 8-bit, RXP interrupt (IRQ 51) | one byte per interrupt into a 16 KB ring (`0x24042668`, write index `0x24042624`, read index `0x24042664`). A TIM14 interrupt (IRQ 45) feeds the bytes to a nanopb stream decoder: varint length (≤ 74), then the message |

  - **F205 → H7 message** (nanopb descriptor `0x081909A0`, a oneof): field 1 = 4
    fixed bytes, the same `[status, data1, data2, source]` record as the outgoing
    packets; field 2 = { string[32], string[32], u8, u8 } (probably a USB device's
    name and maker); fields 3 and 4 = empty messages (probably connect/disconnect
    signals). The handler (`0x08150E9C`) re-frames field 1 byte by byte: a byte with
    bit 7 set starts a record, so only the status byte may have it.
  - **Port codes** (`FUN_0814ef0c` out, `FUN_0814ef60` in; FORMAT.md port kinds):

    | Port | Outgoing destination | Incoming source |
    |---|---|---|
    | MIDI DIN A, B, C, D | 7, 8, 9, 10 | A = 2, B = 3 |
    | USB DEVICE cable 1 / 2–16 | 0x0B / 0x41–0x4F | 4 / 0x23–0x31 |
    | USB HOST cable 1 / 2–16 | 0x0C / 0x50–0x5E | 5 / 0x32–0x40 |

    An unknown incoming code stops the firmware with `INVALID MIDI MESSAGE`
    (`project_router.cpp:110`). The input codes were confirmed on the Hapax's own
    MIDI monitor in the emulator.
  - Notes, pitch bend and note-offs on CV/gate tracks never reach the link: the
    sender diverts them to the CV/gate outputs (`FUN_080f7520`).
  - A batch can start with `[x, 0, 0, 0x22]`; not seen yet, meaning unknown.
  - In the test project, clock (`F8`) goes to DIN A and to USB DEVICE cable 16, but
    start and stop only to USB DEVICE cable 16 (probably its clock-out settings; not
    checked).
- **Stand-in (`live.sh --standin`):** `PaxCoprocLink.cs` on SPI2 and `PaxSPISlaveRx.cs`
  in place of SPI3 speak the H7's side of this protocol directly, and the virtual panel
  bridges them to host MIDI devices through Web MIDI (`emu/README.md`). SysEx doesn't
  fit the 4-byte record and is dropped; the real device ignores SysEx too (owner).
  Fields 2–4 aren't sent. Like the F205, it turns a velocity-0 note-on into a 0x80
  note-off.
- **Emulated co-processor (done, the default):** the F205 image runs as a second
  Renode machine (`emu/scripts/hapax_f205.resc`, `emu/platforms/hapax_f205.repl`).
  - **Image:** the tail of `hapax.bin` from `0x1E0000`, linked at **`0x08004000`**
    (pointer voting: 202 string hits against 66 for the next base). The F205's own
    bootloader, in the first 16 KB of its flash, isn't in `hapax.bin`; the emulator
    starts the app directly. Decompiled with Ghidra like the H7 image
    (`re-work/out-f205/`, local).
  - **Its side of the link:** SPI1 is a receive-only slave whose interrupt (IRQ 35)
    collects the 4-byte packets and dispatches on the destination: 7–10 to the DIN
    UART queues, 0x0B/0x0C (and cables) to USB, 0x22 to commands. SPI3 is a master that
    sends the nanopb messages by DMA1 stream 5.
  - **DIN ports:** all five U(S)ARTs run at 31250 baud. OUT A–D = USART1, USART2,
    UART4, USART6; IN A = USART1 (receive), IN B = USART3. On output, a 0x80 note-off
    may be sent as a velocity-0 note-on to keep running status (a per-port flag).
  - **Note-offs:** the F205 turns every incoming velocity-0 note-on into a 0x80
    note-off before passing it to the H7, from DIN (seen) and from USB (`FUN_0800cc64`,
    `FUN_0800ccd8`). So the H7 only ever sees 0x80 note-offs.
  - **Models:** `PaxF2SPISlaveRx.cs` (SPI1), `PaxWire.cs` (in-process byte queues
    between the machines; each side drains its queue every 100 µs on its own clock),
    `PaxMidiDin.cs` (UARTs to and from the same `midi-*.jsonl` files as the stand-in).
    USB isn't emulated: stubs let the OTG cores finish their set-up, and the H7-side
    stand-in keeps handling the USB ports, slotting its messages in between the F205's.
  - **Speed:** the machines synchronise every 1 ms of virtual time and the F205 runs at
    a 50 MIPS budget; together they run at about real time, like the H7 alone. The link
    adds up to about 1–2 ms of latency.
- **Open: note-offs through a track input are lost.** No MIDI thru routing is enabled
  in the test setup; this is about a track whose input is a MIDI port, where incoming
  messages go through the track's recorder and MIDI effects to the track's output.
  With the real F205 in the loop, a note played into DIN A on a track whose input is
  ALL ACTIVE comes out of the track's output as a note-on only; its 0x80 note-off never
  does, stopped or playing. The F205's messages are correct, so this happens in the H7
  firmware's input router (`FUN_081046d4`) in this configuration. Check on the device;
  if the note-off comes out there, something in the emulated H7 differs. MIDI thru
  routings (input copied straight to an output) are untested.
- **Still to look at:** SysEx, USB enumeration (fields 2–4) and the `0x22` packet.

### 4.7 CV/gate

- **CV out (done):** the DAC8554 is on SPI6, written without DMA (`FUN_080f70a0`,
  `FUN_080f77b8`). Each write pulses SYNC (PK3) high then low and sends three bytes:
  control `(channel << 1) | 0x10` (write and update one channel), then the 16-bit
  code, high byte first. The firmware's calibration test levels (`0x0818232C`) give
  the nominal scale: 0 V = 32767, about 6553 codes per volt, −5 V to +5 V. Notes are
  1 V/octave with note 60 (C5) at 0 V, through an 11-point table per channel (−5 to
  +5 V) that `calibration.dat` trims; the test card has none, so defaults apply.
- **Gates (done):** GPIOB pins 9, 8, 7 and 6 are gates 1–4. Each is driven as a level
  or as a 13 ms trigger pulse. A user setting inverts them.
- Both are modelled in `PaxDAC8554.cs` and shown on the virtual panel.
- **CV in (done):** ADC2 converts channel 9 (CV IN 1) and channel 5 (CV IN 2)
  continuously, 16-bit, by circular DMA into `0x240007D0` (`FUN_080f6a84`). The input
  stage inverts: the firmware XORs each sample with 0xFFFF and maps the result onto
  −5 V (0) to +5 V (0xFFFF); CV IN RANGE uses all of it, the upper half (0 to +5 V)
  or 40–60 % (−1 to +1 V) (`FUN_080f6c74`). As a gate, clock, reset or run input an
  input goes high above +2 V and low below +1 V (`FUN_080f6b38`). As a CV/GATE track
  input, IN 1 sets the pitch (12 semitones per volt, 0 V = note 62) and IN 2 the gate
  and velocity (`FUN_080f6ce8`). `PaxCvIn.cs` sets the ADC2 pin voltages; without it
  both jacks read +5 V.
- **Open:** the firmware's CV/GATE note-offs don't reach the track's MIDI output,
  like 0x80 note-offs arriving at a track's MIDI input (§4.6, which also shows that
  the real co-processor sends the H7 nothing but 0x80 note-offs). Check on the device.

### 4.8 Validation against the real device

- **SWD on the H7** (Tag-Connect TC2050 cable + ST-Link or J-Link): first read the
  option bytes to learn the read-protection (RDP) level.
  - Level 0: the bootloader and live register state can be dumped. This
    answers §4.1 and the update-integrity question from FIRMWARE_NOTES §6.
  - Level 1: memory can't be read through the debugger. **Never lower RDP
    from 1 to 0: that mass-erases the flash.**
- **Behavioural oracles:**
  - project files saved by both;
  - screenshots;
  - MIDI output captured from both for the same project and transport actions.

## 5. What the editor gains

- Device-equivalent loading of PaxDAT output without risking a card. "SD
  ERROR: CORRUPTED FILE" in the emulator is the same check the device makes.
- Fully automated device round trips (EDITOR_DESIGN §4.3): load, save, diff.
- A way to read the remaining unknown fields: change one in a file, load it,
  and watch which UI value or MIDI output changes.

## 6. Timing

- The firmware's clock comes from hardware timers (TIM2/3/5 are referenced).
  Renode's virtual time keeps them consistent with each other, so the
  sequencer runs correctly in emulated time.
- For live use, the emulation must keep pace with real time and MIDI output
  is timestamped in virtual time. A late burst then plays out steadily rather
  than in clumps. External MIDI clock input is fed in at the matching virtual
  time.
- Measuring how many instructions run per tick in E1 tells us whether real
  time is reachable for the H7 at 480 MHz. If it isn't, offline uses (file
  checks, tests, MIDI rendering) still work, just slower than real time.

## 7. Phases

| Phase | Scope | Done when |
|---|---|---|
| **E0: Boot** | H7 only; memory map incl. SDRAM; RCC/PWR/GPIO stubs; unmapped-access log; GDB | the app runs past clock and SDRAM init without faults and reaches the SD mount call |
| **E1: Storage + screens** | SDMMC + FAT image; OLED controller model; frame viewer | the boot screen renders; a sample project loads; saving it gives byte-identical files (checked with `paxdat roundtrip`/`diff`) |
| **E2: Panel** | '151 scan, encoders, HT16D35A; interactive front end | you can navigate menus and edit notes with virtual controls; LEDs match the device |
| **E3: Co-processor + MIDI** | F205 machine; inter-chip link; UART MIDI bridged to host ports | a pattern plays to a host synth; MIDI in records notes |
| **E4: CV/gate** | DAC8554, gates, MCP3202 | CV/gate tracks drive meters; CV IN modulates |
| **E5: Firmware workflow** | patch → build image → run; trace and coverage tools; automated regression tests | a deliberately patched string or behaviour shows up in the emulator, and the test suite passes on stock firmware |
| later | USB device and host | |

**Status (2026-12-16): E0–E4 done (USB through a stand-in)** (`emu/README.md`).
- The stock app boots in Renode without the bootloader. It initialises clocks,
  SDRAM, ADCs, DMA and SPI1–6, then runs its main loop at roughly real-time speed.
- It mounts the FAT32 card image, reads `settings.dat` and loads the project
  named in `AUTO.LOAD`: the project's strings are in emulated SDRAM afterwards.
- Fixes so far: a DBGMCU ID stub; a separate ADC2 instance (the stock model only
  covers ADC1); our own stream DMA model, because the stock one has no circular
  or double-buffer mode and crashed on the firmware's circular ADC DMA; models
  for SPI1/2/3/5/6.
- **Screens work:** the SSD1322 model rebuilds both screens from the
  firmware's own SPI traffic. After about 1 s they show the loaded project:
  track name, piano roll, note properties and the "SETTINGS / AUTOLOAD"
  pop-up. The constant half-duplex traffic on SPI1 is the screen refresh;
  SPI4 carries the HT16D35A LED driver.
- **Virtual panel:** a browser page (`emu/live/`) shows the live screens with
  all encoders, pads and buttons laid out from `PANEL.md`. LEDs render from a
  state file once the HT16D35A model exists.
- **Panel input (E2, inputs done):** `PaxPanelInput.cs` models the '151 bank from
  the firmware's scan routine. Every button, pad and encoder (turn, push and
  push-and-turn) drives the real firmware from the virtual panel. The owner
  confirmed the full mapping against the device's behaviour (`PANEL.md`).
- **LEDs (E2 done, pending owner checks):** `PaxHT16D35A.cs` decodes both LED
  drivers on SPI4. The virtual panel lights pads (RGB), six RGB buttons and 46
  single-colour buttons from the firmware's own output (`PANEL.md`).
- **MIDI (E3, stand-in done):** the link to the co-processor is decoded (§4.6).
  A stand-in model speaks it, so MIDI flows both ways between the firmware and host
  devices through the virtual panel. The owner confirmed it with real host devices.
- **Co-processor (E3 done):** the F205 image runs as a second machine and handles the
  DIN ports (§4.6); USB still goes through the stand-in. `live.sh --standin` runs the
  H7 alone.
- **CV/gate (E4 done):** `PaxDAC8554.cs` decodes the DAC writes and the
  gate pins (§4.7). A track sent to CV/GATE plays its notes as 1 V/octave and its
  gates on the panel. CV IN 1–2 (ADC2) are set from the panel through `PaxCvIn.cs`.

E0 and E1 need no further hardware information. E2 needs the panel layout,
and E4 the analogue front-end details. The OLED module markings speed up E1
but aren't strictly needed.

## 8. Open questions

| # | Question | How to answer |
|---|---|---|
| 1 | OLED panel resolution: 128×64 on every other SSD1322 segment? | count pixels on a real screen, or the module markings (controller is known: SSD1322) |
| 2 | Which control sits on which mux input (layout: `PANEL.md`) | a probe session in E2 |
| 3 | HT16D35A wiring to the pads (it's on SPI4) | its display-RAM writes on SPI4; datasheet |
| 4 | ~~H7 ↔ F205 link and protocol~~ ✅ SPI2 out, SPI3 in, both sides read and emulated (§4.6) | both images, E3 |
| 5 | What the H7 ADCs measure: ADC2 = CV IN 1–2 ✅ (§4.7); ADC1 and ADC3 still open | firmware; board traces |
| 6 | H7 read protection level; bootloader contents | SWD (§4.8) |
| 7 | How the F205 gets programmed (ROM bootloader driven by the H7, or by the H7 bootloader) | firmware; trace from the F205's BOOT0/NRST pins |
