# Squarp Hapax project file format: working notes

Status: **third pass**. Sample-file analysis is now cross-checked against the
OS 3.22 firmware's own serializers (see `docs/FIRMWARE_NOTES.md`). The
TypeScript codec in `packages/core` implements this layout and is the reference
implementation; its tests round-trip every sample byte for byte. Sources:

| Sample | OS | Notes |
|---|---|---|
| `Samples/OS 3.10/OT_REDUX-101026` | 3.10 | original sample |
| `Samples/OS 3.22/OT_REDUX-101026{A,B,C}` | 3.22 | variations: routings, notes, FX, automation, mod matrix, song |
| `Samples/OS 3.22/102726A` | 3.22 | targeted capture: tempo, pScale, signature, pQuant, TRSP, routing, note properties, MPE/AFTR/DRUM tracks |
| `Samples/OS 3.22/settings.dat`, `AUTO.LOAD`, `*.txt` | 3.22 | device-level files |
| OS 3.22 firmware (not in repo) | 3.22 | save/load code, read with Ghidra |

Apart from the manual cross-reference (§11), nothing here comes from vendor
documentation. Capture 102726A is the only sample with drum, MPE or AFTR
(poly-aftertouch) tracks.

Track and pattern numbers in prose are **1-based**, as on the device. Indexes
stored in the file are 0-based.

Confidence markers:

- 🔧 **firmware**: read directly from the firmware's serializer or deserializer.
- ✅ **confirmed**: `tools/paxdat_probe.py` and the `packages/core` codec both parse every sample byte for byte with this layout.
- 🟡 **likely**: consistent across samples, but the meaning is inferred.
- ❓ **unknown**: position and size are known, meaning is not.

```
python3 tools/paxdat_probe.py "<project_dir>"     [--dump]   # project files
python3 tools/paxdat_probe.py "<sd_root>"         [--dump]   # settings.dat + AUTO.LOAD
```

---

## 1. SD card layout

```
<sd root>/
  HAPAX/settings.dat        device settings (key/value), see §8
  HAPAX/AUTO.LOAD           name of the project to open at boot, see §9
  HAPAX/calibration.dat     calibration (class 23; never captured)
  <Instrument>.txt          instrument definitions (plain text, documented by Squarp)
  <PROJECT NAME>/           one folder per project; folder name = project name
    project.dat             global + 16 tracks: settings, FX, pattern headers, lanes, song
    notes.dat               note events for poly tracks
    autom.dat               automation lanes
    drums.dat               drum-track events (empty except in capture 102726A)
    mpe.dat                 MPE and AFTR events (empty except in capture 102726A)
```

🔧 The firmware opens the device files under `/HAPAX/`. The samples were
copied without that folder, so where the instrument `.txt` files and project
folders sit relative to it isn't confirmed. The inspector finds files at any depth.

- The project name is **not** stored inside any project file. It is the folder name. ✅
- File mtimes are 1980-01-01 because the device has no RTC. 🟡
- `*:Zone.Identifier` files come from Windows zip extraction and are not part of the format.
- No magic number, checksum or length field exists anywhere. ✅

## 2. Encoding primitives ✅

| Primitive | Encoding |
|---|---|
| Integers | little-endian |
| Float | IEEE-754 LE `f32` |
| String | ASCII, NUL-terminated, no length prefix, no padding |
| `opt<T>` | `u8` presence flag (0/1), then `T` only if 1 |
| `valN` | scalar wrapper: tag `0e 31` followed by an N-byte LE int. 🔧 The width (1, 2 or 4) is chosen by the *calling* serializer and isn't recorded in the stream. |

### Object tags

Most structures start with a 2-byte tag: `class_id`, then `0x30 + version`
(so `'1'`=v1, `'<'`=v12, `'B'`=v18, `'C'`=v19).

The tags are **not TLV**. Payload size is fixed by each class's serializer and
is not written to the file, so a parser has to know every class layout. The
version byte changes when a layout changes:

| Class | 3.10 | 3.22 | Layout change |
|---|---|---|---|
| `0c` Track | v18 | **v19** | v19 appends a `val32` at the end of the track (§3.1) |
| all others seen | n/a | n/a | unchanged |

🔧 How the firmware treats versions: every reader checks the class byte (a
mismatch gives `SD ERROR: CORRUPTED FILE`) and rejects versions newer than it
knows (`SD ERROR: UNSUPPORTED VERSION`). It **does accept every older
version** and migrates it in code. Examples: before track v9 there were only
8 patterns per track, and before track v18 one enum field was renumbered.
`docs/FIRMWARE_NOTES.md` §5 lists every class with the version OS 3.22 writes.

This is useful for an editor: a reader can dispatch on the version, and a
writer must emit the version the target firmware expects.

## 3. `project.dat` ✅ structure

```
0f 31                                   project root
0d 3c                                   globals
  u16  tempo × 10                       1300 = 130.0 BPM, 1205 = 120.5 BPM ✅ (taken from the global
                                        tempo shared by both projects)
  8 × val8  project settings (default → capture 102726A):
    +5   pSCALE mode        0 → 3     🟡 0 = OFF … 3 = FILTER (pScale on/off and STICK combined)
    +6   key                0 → 2     ✅ semitone, 2 = D
    +7   scale              1 → 10    🟡 scale id (10 = Dorian); list remapped for files < v11
    +8   signature upper    4 → 7     ✅
    +9   signature lower    2 → 3     ✅ index into 1/2/4/8 (3 = /8)
    +10  pQUANT             0 → 3     🔧 index into –– 1/64 1/32 1/24 1/16 (3 = 1/24)
    +11  ❓                 3         (since v5)
    +12  ❓                 0         (since v8)
16 × { u8 track_index; Track }
u8[16]                                  00 01 … 0f  ❓ (track order / mapping)
1c 31  u32 n  n × Section               song sections, see §3.7
1e 31  u32 n  n × SongEntry             song arrangement, see §3.7
2 × 24 32 { val8 val8 val8 val8 val16 val8 }   Project LFO A/B (§11) [0,1,60,10,0,50]
16 × 25 31 u32 n …                      per-track list (n = 0 in all samples) ❓. The codec
                                        assumes n × { Target; u16 }, which no sample has tested
u8[16]                                  per-track byte ❓ (0 in all samples)
u8 n; n × { Port; u8; u8 }              🔧 ports of MPE tracks (zone?). Capture: {MIDI A}, 0, 15.
                                        n = 0 in every other sample, 3.10 included
```

### 3.1 Track (`0c 42` / `0c 43`) 🔧

The firmware's track serializer writes these fields in this order. `@0x..` is
the field's offset in the in-memory `Track` struct (stride `0xcd8`, 16 tracks).
The offsets are stable names for the editor even where the meaning is unknown.

```
0c 43                           v19 (OS 3.22); v18 in 3.10. Reader accepts ≤ v19
  val32 @0x0c                   ✅ TRACK TYPE: 0 POLY, 1 MPE, 2 DRUM (AFTR = MPE + @0x10)
2c 34  Output (§3.1.1)
2b 33  Inputs (§3.1.2)
  val8  @0x18                   Live mode KEY: lowest note of the pad keyboard (60 by default; 0 = C0) ✅ emulator
  val8  @0x19                   enum; renumbered by migration from < v18  ❓ (clock/rate-like)
  val8  @0x1a                   Live mode PLAY: 0 = off, 1 = HOLD ✅ emulator (RELATCH probably 2). With HOLD, the
                                track ignores note-offs at its MIDI input (FUN_0810bc9c returns early)
  val8  @0x1b                   3  ❓
  val8  @0x1d                   0  ❓ (separate reader: since v15)
  val8  @0x1c                   Live mode VELOCITY of the pads (100 default) ✅ emulator
  val8  @0x1e                   127  ❓ (since v17)
  val8  @0x2b                   64  ❓ (since v17)
  val16 @0x2e                   0  🟡 signed; −17 after live recording (last µTime?)
  val16 @0x36                   48  🟡 note LENGTH for new notes (ticks); updated by recording (137)
  val8  @0x3f                   100 🟡 default VELOCITY   val8 @0x40  100 🟡 default CHANCE
  val8  @0x41                   23  🟡 default MATH (OFF) val8 @0x42  0 🟡 default ROLL (OFF)
  val16 @0x48                   10000 🟡 time elasticity ×100 (100.00 %, manual)
  val8  @0x14                   0/1  ❓
  u8    @0x260                  track index (checked against position on load)
  u8    @0x261                  ✅ bit 0 = MONO EDIT (per track). ❓ bit 1 is set by a .mid
                                import (value 2 after importing into track 9;
                                the UI still shows Mono Edit off). Preserve
  opt<cstr> @0x264              track name ("OCTATRACK"; set by the instrument def)
  val8  @0x4a                   4 ❓
  u16   @0x284                  ❓
  u8    @0x280                  ❓ (track 9: 0 → 1 between A and B)
  opt<cstr> @0x240              instrument definition file name. On load the
                                firmware re-reads this .txt ("LOADING INSTRUMENT DEF")
  u8 @0x287  pSCALE (track)  ✅ 1 = follow project scale (default)
  u8 @0x286  pTRSP (track)   ✅ 1 = transposed by track 16      (since v14)
  u8 @0x289  ❓ 0                                              (since v15)
16 × PatternHeader (0b 35) @0x2c0 + 0x18·n   §3.2
FxChain (12 32) @0x458                        §3.3 (includes the 8 CC knob slots)
LaneTable (2d 33)                             §3.6
1f 31 u32 @0xae8                              ❓ (0 in all samples)
val8 @0x15                                    ❓
8 × { 2a 31 u8 } @0x294 + 4·n                 ❓ (0 in all samples)
[v19] val32 @0x10                             ✅ AFTR flag (1 on AFTR tracks; new in OS 3.22)
```

Earlier passes listed "16 values inside the `2b` block". The firmware shows the
`2b` block ends after the input routing; the 16 values are separate track
fields. The widths observed in the samples (`1,1,1,1,1,1,1,1,2,2,1,1,1,1,2,1`)
match the serializer exactly.

#### 3.1.1 Output (`2c 34`) 🔧

```
2c 34
  val8  midi_channel (0-based)
  u32   output type             ✅ 0 = MIDI port, 1 = CV/GATE, 2 = CV, 3 = GATE (emulator)
  if type == 0:
    Port { u32 kind; u8 index }   ✅ kind 0 = MIDI DIN (index 0–3 = A–D)
                                  ✅ kind 1 = USB DEVICE (index 0–15 = virtual cable 1–16)
                                  ✅ kind 2 = USB HOST   (index 0–15 = cable 1–16)
    u16   ❓ derived from the port by a lookup (00 0f on every MIDI output, device-made too)
  else: u8 jack 0–3 + u16 0               ✅ e.g. type 1, jack 1 = CV/GATE 2; type 3, jack 3 = GATE 4
```

The OUTPUT encoder steps through MIDI A–D, USB DEVICE, USB HOST, CV/GATE 1–4,
CV 1–4, GATE 1–4 (emulated device, 2026-12-16). The USB cable isn't on this
encoder. Checks: track 9 (C) = `kind 0, index 3` → MIDI D. The Octatrack tracks use
`kind 1, index 0` = `OUTPORT USBD1`. Capture 102726A track 1 = `kind 2, index 3`
= USB HOST cable 4 ✅.

#### 3.1.2 Inputs (`2b 33`) 🔧

```
2b 33
  val8 input channel (0-based)          ✅ 12 = channel 13
  u32 mode_a ; if mode_a == 2: Port     (always 2 + {kind 2, index 0} in samples ❓)
  u32 input mode ; if == 2: Port        ✅ 0 = ––, 1 = ALL ACTIVE (default), 2 = this port,
                                        3 = CV/GATE (emulator; CV IN 1 = pitch, IN 2 = gate)
                                        (capture: {kind 0, index 1} = MIDI B)
  input channel 16 = ALL (shown "ALL 1..16") ✅ emulator
```

The firmware's input-port names, in UI order: `INTERNAL, MIDI IN A, MIDI IN B
(TRS), USB DEVICE, USB HOST, MIDI AUTO`. The track INPUT encoder steps through
––, ALL ACTIVE, MIDI A, MIDI B, USB DEVICE, USB HOST, CV/GATE (emulator). ALL
ACTIVE only listens while its track is the active one.

### 3.2 Pattern header (`0b 35`), 16 per track, 23 bytes 🔧

In memory the pattern is a **packed bitfield struct**. The serializer unpacks
each field into its own byte or u16. Bit widths are from the shift/mask code,
so they give each field's legal range. Meanings marked 📖 come from matching
the widths to the manual's pattern settings (§11); the codec field name is in
brackets:

| File bytes | Width | Default | Notes |
|---|---|---|---|
| 0 | u8 | | pattern index (@0x14) |
| 1 | 3 bits | 0 | 📖 RUN mode, §12 [`run`] (2 = PING-PONG on track 11 pattern 1 in C) |
| 2 | 1 bit | 1 | 📖 TRIG, §12 [`trig`] (0 on track 11 pattern 1 in C) |
| 3 | 7 bits | 60 | 🟡 piano-roll scroll, UI state [`viewNote`] |
| 4-5 | 10 bits | 16 | **length**, 🟡 in 16th steps (32 on track 9 pattern 1) |
| 6 | 1 bit | 0 | 🟡 [`u_flag6`]: runtime state. The emulated device sets it on **every pattern holding events** once it has loaded the project (and a .mid import sets it); patterns recorded in the same session keep 0 (hardware captures). It doesn't affect loading. Editors should preserve it |
| 7-8 | u16 | 0 | 📖 loop start [`loopStart`] |
| 9-10 | u16 | ffff | 📖 loop end, `ffff` = none [`loopEnd`] |
| 11, 12, 13 | u8 | ff | 📖 PC / MSB / LSB, `ff` = none (track 4, 3.10: `04 18 05`) |
| 14 | 1 bit | 0 | ❓ [`u_flag14`] |
| 15, 16, 17 | 4 bits each | 0 | 📖 FOLLOW 1, FOLLOW 2 (§12), colour? [`u_nibble17`] (`06` in one sample) |
| 18 | 7 bits | 100 | 📖 follow probability % |
| 19-20 | 10 bits | 0 | 📖 FOLLOW LEN |

Note data is not here (see §4).

### 3.3 FX chain (`12 32`) 🔧

```
12 32
  if track index == 15:  13 32 + val8     🔧 TR16 TRSP mode: 0 = ––, 1 = TRANSPOSE, 2 = MATCH CHORD
  else:                  14 31 + val8     ❓ (1 in all samples)
  8 × FxSlot                               @+0x400, stride 8
  8 × opt<16 31 Target>                    CC knob assignments (§3.5), @+0x440 stride 0xc
  val8 @+1  QUANTIZE                       🟡 3 (locked by pQuant in the capture)
  val8 @+2  STRENGTH %                     ✅ 100 default, 57 in the capture
```

```
FxSlot:
  10 35 u8 present
  if present:
    u8 slot_position          order in the chain (slots aren't stored sorted)
    u8 fx_type                see table
    u8[3] 0 ❓
    u8 live_off               🟡 1 when the param ON/OFF's value2 == 0
    u8 0x31|0x32              ❓ per-FX sub-version? (chance and filter use 0x32)
    Param… until idx == 0xFF
    if fx_type == 0: 4 × ModRoute (§3.4)
    if fx_type == 6: opt<16 31 Target> destination   ✅ the LFO's DEST (§3.5); CV OUT 1 → 2 on the device
                              changes only byte 4 of this target (01 → 02)
```

```
Param:  18 34
  u8  idx                     0xFF = ON/OFF, always last
  u16 value                   stored value
  u16 value2                  live/runtime value 🟡 (differs under automation or modulation)
  16 × opt<u16> locks         📖 per-pattern locked values (16 patterns); all absent in 3.10
  cstr name
```

In 3.10 all 16 slots were absent, which is why the record looked like a fixed
20 bytes. The parameter names are stored in the file, so FX parameters are
largely self-describing.

| fx_type | Effect 🔧 (factory switch) | Params (as stored) |
|---|---|---|
| 0x00 | ModMatrix (slot 0 on every track) | Mod Depth 1-4 (+ 4 ModRoutes) |
| 0x01 | Arpeggiator | STYLE RATE OCTAVE CHORD GATE HUMAN RE-TRIG REPEAT SYNC RATE% |
| 0x02 | Chance | CHANCE LOT SYNC SYNC-CH USE VELO |
| 0x03 | Euclid | NOTE RATE STEPS PULSES ROTATE GATE |
| 0x04 | Filter | NOTE MIN/MAX, CC MIN/MAX, DROP PB, DROP AFT, VELO MIN/MAX |
| 0x05 | Harmonizer | ORIGIN, NOTE 2…NOTE 8 |
| 0x06 | LFO | (incl. PHASE) |
| 0x07 | Randomizer | NOTE-/+ OCTAVE-/+ VELO-/+ LENGTH CHANCE USE VELO |
| 0x08 | Scaler | (incl. SCALE, STICK) |
| 0x09 | Swing | GROOVE SYNC ACCENT HUMAN |
| 0x0A | Envelope | (incl. ATTACK …) |
| 0x0B | Output | OUTPUT CHANNEL CONSUME CABLE RETRIG |
| 0x0C | Echo | SYNC RATE RATE% REPEATS VEL CURV GATE CURV NOTE+ NOTE- VOICES VEL END GATE END |
| 0x0E | Register | SEED RATE BITS TOGGLE CENTER SPAN GATE STEADY |
| 0x10 | Shaper | (incl. CURVE) |
| 0x11 | Mono | (incl. LEGATO) |
| 0x12 | Arpoly | T1-T8, SPEED I-III, LOOP I-III, GATE, SHIFT |
| 0x13 | Spring | SCALE TARGET DAMPING PRESHOT … |

`0x0D` and `0x0F` aren't constructible in OS 3.22 (hidden or removed effects). Effects not yet seen in a sample still need their full parameter list captured, or read from their constructors, before an editor can *create* them.

### 3.4 ModRoute (`11 33`), 4 per Mod Depth slot ✅ structure

```
11 33
  opt<15 31 Source(u8[8])>    02 00 00 00 01 00 00 00 seen   ❓ (type 2 = LFO? index 1?)
  opt<16 31 Target(u8[8])>    0a 00 00 00 00 00 00 00 seen   ❓
  f32  depth                  1.0 default; 0.24 on the one configured route
  u16  ❓ 1
  u16  ❓ 500 default; 649 on the configured route
```

Only one populated route appears (track 9, in A/B/C). If you set up two, the
second one isn't in these files.

### 3.5 Target (`16 31`), shared by CC knobs, automation lanes and mod targets ✅

8 bytes after the tag. Byte 0 is the target type:

| type | Meaning | Layout seen |
|---|---|---|
| 0x00 | MIDI CC 🔧 | byte 5 = CC number; byte 6 = 1 on a knob whose definition gives a DEFAULT; bytes 6/7 otherwise vary (`03 61`) ❓ |
| 0x02 | CV ✅ | byte 4 = CV jack 1–4 (emulator) |
| 0x03 | FX parameter ✅ | byte 4 = `slot << 5`? (0x20…0x80, 0x22); byte 5 = param idx (`ff` = ON/OFF) |
| 0x04 | poly aftertouch 🔧 | |
| 0x05 | channel aftertouch 🔧 | |
| 0x06 | pitch bend, 14-bit 🔧 | values up to 11702, default 8568 |
| 0x08 | program change 🔧 | |
| 0x09 | NRPN ✅ | byte 4 = MSB×2 + 1 if 14-bit; byte 5 = LSB (emulator) |
| 0x0A | mod-matrix target ❓ | all other bytes 0 |

Types 0/4/5/6/8 come from the firmware's MIDI-file exporter, which switches on
this byte to choose the MIDI status (`B0/A0/D0/E0/C0`). CV (2) and NRPN (9)
were mapped on the emulator by loading a definition with `[ASSIGN]` and
`[AUTOMATION]` entries of every type (§10). Velocity and CC-pair ids are not mapped.

### 3.6 Lane table (`2d 33`) ✅

```
2d 33
  16 × cstr lane_name         from the instrument def DRUMLANES, else built-in defaults
  16 × u8[7] lane_record      see below ✅
  u8 ❓
```

The record, mapped on the emulator by loading definitions with every `CHAN` form:

| byte | Meaning |
|---|---|
| 0 | output note (kept when the definition says NULL) |
| 1, 2 | MIDI channel − 1, and 1 if set (0/0 = the track's channel) |
| 3, 4 | CV output code, and 1 if set: GATE *x* = 20 + *x*, CV *x* = 24 + *x*, CV/GATE *x* = 28 + *x* |
| 5, 6 | input (TRIG) note, and 1 if set (0/0 = LINK) |

So `8:NULL:8:43 TRACK 8` → `2b 07 01 00 00 00 00`, `2:38:10:50` → `32 09 01 00 00 26 01`,
`3:NULL:G1:60` → `3c 00 00 15 01 00 00`. Loading a definition rewrites rows 1–8
(lane indices 7…0) only; a lane line without a NAME is a syntax error on the device
(`7:NULL:NULL:NULL NULL` is the empty form). **Drum events reference a lane by its
index in this list** (byte 7 of the payload). 🟡 Index 0–7 = rows 8…1 of the
first page (index 7 = row 1 = KICK by default; capture 102726A alternates
index 7 on the beat and 6 on the off-beat, i.e. KICK/SNARE), index 8–15 = rows
16…9.

### 3.7 Song mode ✅ structure, 🟡 meaning

```
Section:   u8 index?  1b 33  cstr name  u8[16] pattern_per_track?
           "SECTION A"  [1,0,0,1,0,0,0,0,0,0,0,0,0,0,0,0]
SongEntry: 1d 31  u8 section_index?  u16 length?   (0, 32)
```

## 4. `notes.dat` 🔧 structure

```
05 32                           reader accepts ≤ v2
u8 track_count
  u8 track_index                0..15
  u8 pattern_count
    u8 pattern_index            0..16 (17 slots per track in memory) 🔧
    00 31                       NoteList tag: class 0x00, v1 🔧
    u32 note_count
    note_count × { u8 0x08 (event type: note); u16 position; u8[10] payload }
```

🔧 The 10-byte payload is copied **verbatim from the in-memory note struct**
(`memcpy`, not field by field). Notes are kept in a container sorted by
position. The loader pre-fills defaults `0x64` (100) and `0x17` (23) at payload
bytes 5 and 6 (file bytes 8 and 9), which matches the probability and length
defaults below. The firmware stores notes in RAM as
`[project slot A/B][16 tracks][17 lists]`.

Note layout, from 22 notes across 4 tracks:

| Byte | Payload | Observed | Interpretation |
|---|---|---|---|
| 0 | n/a | `08` always | 🔧 event type "note" (the reader stops on anything else) |
| 1-2 | n/a | 0, 96, **102**, 144 … 672 | ✅ **u16 start position in ticks, µTime included** (capture: µTime +8 % → position 4) |
| 3 | +0 | `00`, `02`, `0c`, `b0`, `94` | 🔧 bit 0 = UI selection flag; other bits look like **uninitialised padding** (random on recorded and drum notes). Preserve |
| 4 | +1 | 0–127 | 🔧 **pitch**. Bit 7 set ⇒ note skipped on export (disabled flag) |
| 5 | +2 | `64`, `7f` | 🔧 **velocity** |
| 6 | +3 | `00`; `64` on the recorded chord | 🔧 **note-off (release) velocity** |
| 7 | +4 | `00`, `60`; drums `06`/`07` | ✅ **drum lane** on drum tracks; on poly notes apparently padding (`60` on some notes). Preserve |
| 8 | +5 | `64`, `4e`, `4a` | ✅ **chance %** (default 100; capture 74) |
| 9 | +6 | `16`, `17`, `18`, `42` | ✅ **Math condition index**: 23 = OFF (default), 22 = FILL, 24 = `1:2`, 66 = FX IF FILL (capture). Table in FIRMWARE_NOTES §8 |
| 10 | +7 | `00`, `01`, `03` | ✅ **Roll index**: 0 = OFF, 1 = 1/8, 2 = 1/12, 3 = 1/16 (capture) … 10 = 1/256 |
| 11-12 | +8 | `30 00`, `90 00`, `00 03` | 🔧 **u16 length in ticks** (48 = 1 step). The exporter writes note-off at start + length |

Timing: **192 PPQN, 48 ticks per 16th step** ✅ (manual: ×48 maximum zoom;
firmware: pattern length × 0x30).

## 5. `autom.dat` ✅ structure

```
07 31
u8 track_count
  u8 track_index
  17 33
  u8 lane_count
    2e 32
    16 31 Target(u8[8])                  §3.5
    opt<u16> default_value              📖 lane default value
    17 × PointList
    opt<u16[8]>                          📖 per-row snap values (one lane only: 35,82,87,92,97,107,108,127)
PointList:
  03 34  u8 0  u8 flag  u8 0  u8 4       flag ✅ 1 = interpolated (smooth), 0 = stepped
                                         (confirmed on the emulated device; §6.1)
  u32 n  n × (u16 pos_ticks, u16 value)
```

Recorded lanes contain up to about 100 points per pattern. There are 17
PointLists per lane where 16 patterns would be expected; the extra one may be
a "lane default". ❓

## 6. `drums.dat` / `mpe.dat` ✅ (capture 102726A)

```
drums.dat:  06 32 · u8 track_count · { u8 track · u8 pattern_count · { u8 pattern · DrumList } }
DrumList  = 02 32 · u32 count · count × { u16 position; u8[10] payload }   (no 08 type byte)

mpe.dat:    26 32 · same nesting · MpeList
MpeList   = 27 31 · u32 count · count × { 08; u16 position; 29 31 · u8[10] payload · 3 × Curve }
Curve     = 28 32 · u8 flag · u32 n · n × { u16 position; u16 value }
```

- **Drum events** use the note payload with **byte 7 = lane index** into the
  lane table (§3.6). The capture alternates 7 (KICK, row 1) and 6 (SNARE, row 2) 🟡. Byte 4 (pitch) is 0, and the release velocity
  defaults to 100.
- **MPE and AFTR notes** both live in `mpe.dat`. An AFTR track is an MPE-type
  track with the v19 AFTR flag set (§3.1). A hand-placed note gets three
  one-point curves, in file order: **8192** (pitch bend centre), **110** and **64**.
  Which of pressure and timbre is which is still 🟡.
- Live recording can store **exact duplicate notes** (ten identical notes at
  one position in the capture). Readers and editors must tolerate them.

### 6.1 MIDI-file export and import (tested on the emulator, 2026-12-16)

The device exports a pattern to `/MIDI/<project> TR<n> P<m>.mid` and imports
`.mid` files from the same folder. Test: export track 9, pattern 1 of sample C,
then import it into empty pattern 3 of the same track. The importer lets the user
pick one element per import: notes, then each automation lane.

**Export** (SMF format 1, **192 ticks per quarter**, the sequencer's own resolution,
so ticks map 1:1):

| Data | Result |
|---|---|
| Pitch, velocity, start time incl. µTime, length | ✅ exact |
| Release velocity | written as note-off velocity (0 in the test) |
| Chance, Math, Roll | ❌ dropped; rolls are not written out as repeated notes |
| Automation | ✅ one file track per lane, named after the target (`CC16`, `PITCHBEND`); exact points, 14-bit pitch bend |
| Lane default value, interpolation | ❌ not exported |
| Pattern length | ✅ as the end-of-track time |
| MIDI channel | ⚠️ always channel 1 (track 9 sends on channel 7) |
| Tempo, time signature | ❌ no meta events |

The notes track is named `NOTES`.

**Import:**

| Data | Result |
|---|---|
| Notes | ✅ pitch, velocity, timing incl. µTime, length; chance 100, Math and Roll off |
| Automation | ✅ exact points into the track's existing lanes; default values kept; **interpolation off** (stepped) |
| Pattern header | length set from the file (32); byte 6 set to 1 (§3.2) |
| Track | ❓ `@0x261` bit 1 set (§3.1) |
| Note payload | byte 0 = 0 on every new note; byte 4 = 0x10 on some notes and 0 on others (more evidence that it's junk; preserve) |

## 7. Runtime state is saved too

Apart from Mono Edit, which was switched on for tracks 1 and 4, and `@0x280`
on track 9, samples A and B differ only in live state: FX `value2` and the
`live_off` flag (§3.3) change while the stored `value`s stay the same
(`paxdat diff` shows all 13 differences). So the file
captures where the performance was when saving, not just the "document".

✅ The device itself resets this state on load. Loading sample C on the emulator
and saving it unchanged cleared track 2's `live_off` and set `value2 = value`
(2026-12-16). So an editor can normalise live state the same way.

## 8. `settings.dat` ✅ (fully self-describing)

```
1a 34
9 × val8                                  [1,0,0,…] ❓
n × { 09 31  u32 count  count × (cstr key, u32 value) }   8 groups
21 34  <191 bytes not yet decoded: lists tagged 22 32 with u32 counts>
```

A `settings.dat` written by OS 3.22 itself (saved on the emulator, 2026-12-16) uses
group class `09` version **3** (`09 33`); the sample uses v1. The codec round-trips v3
byte for byte, but doesn't decode it yet.

Groups seen: clock/sync (`clk_src`, `midi_start_stop` …), MIDI ports
(`midia`, `usbd` …), preferences (`autoload`, `metronome_*`, `contrast` …),
CV/gate/pedal, MIDI input filters (`ignore_*`), MIDI thru routing
(`usbd_to_a` …), per-port/channel compensation (`comp_a_01` …), and clock
outputs (`clock_div_l` …). Because the keys are stored as names, an editor
can read and write this file without fully understanding the firmware.

## 9. `AUTO.LOAD` ✅

The NUL-terminated folder name of the project to open at boot
(`OT_REDUX-101026C\0`). It probably only matters when `settings.dat`
`autoload` = 1.

## 10. Instrument definition `.txt` ✅ (documented by Squarp)

Plain text. Squarp documents the syntax in comments inside the file. Sections:
`TRACKNAME`, `TYPE` (POLY/DRUM/MPE), `OUTPORT`, `OUTCHAN`, `INPORT`, `INCHAN`,
`[DRUMLANES]`, `[PC]`, `[CC]`, `[NRPN]`, `[ASSIGN]`, `[AUTOMATION]`,
`[COMMENT]`. A project stores the file name (§3.1) and a copy of the lane
names and notes (§3.6). It does not store the whole definition.

Loading a definition on the device (2ND + track → INSTRUM; emulator, 2026-12-16;
captures in `re-work/captures/instrument-apply/`, local) changes: the track name and
file name (upper case); output type, port, channel and CV jack (OUTCHAN is stored
even for a CV output); input mode, port and channel; the drum lane names and records
of rows 1–8; the 8 FX-chain CC knobs from `[ASSIGN]` (unlisted pots cleared); new
automation lanes from `[AUTOMATION]` (default 8192 for PB, 0 for AT, 32768 for CV).
DEFAULT values go into a project-level list (`u_25`, one per track: target + value,
e.g. `CV:2 DEFAULT=1.5V` → 42597) that PaxDAT doesn't edit yet.
`applyInstrumentDef` (core) reproduces the rest; the tests compare it with the captures.

---

## 11. Cross-reference with the Hapax manual

Source: the official manual (squarp.net/hapax/manual, PDF dated June 2026, and
the per-mode web pages). 📖 marks a field whose *meaning* comes from the
manual. The exact encoding of each still needs one confirmation, from firmware
or a capture.

| Area | Manual says | Matches in the file |
|---|---|---|
| Timing | Max zoom ×48 per 16th step; envelope: "48 clock ticks = 1 step" | **192 PPQN, 48 ticks per step** ✅. Note positions and automation points are in ticks |
| Pattern params | RUN (–– REVERSE PING-PONG RND BAR RND BEAT RND 1/16), TRIG (FREE/RESTART), LENGTH 1 step–32 bars (512 steps), PC/MSB/LSB, COLOR RGB1–8, FOLLOW 1/2 (–– STOP NEXT PREVIOUS ANY OTHER FIRST LAST RSTR) with probability, FOLLOW LEN, loop points, pattern mute | §3.2 bitfields 📖: 3-bit = RUN, 1-bit = TRIG, 10-bit = LENGTH, 3 × u8 `ff` = PC/MSB/LSB (`ff` = none), 4-bit fields = FOLLOW 1/2 and COLOR, 7-bit `100` = follow probability, 10-bit = FOLLOW LEN, u16 0 / u16 ffff = loop start/end, 1-bit = mute. The varying 7-bit `0x3c` field is likely piano-roll scroll (UI state) |
| Track 16 | Track 16 is the **transpose (TRSP) leader** | why the FX chain special-cases index 15 (§3.3) |
| Track settings | output port (MIDI A–D, USB DEVICE/HOST × **16 virtual cables**, CV/GATE 1–4, CV 1–4, GATE 1–4), output channel; input port (––, MIDI A–D, USB D/H, ALL ACTIVE), input channel (1–16, ALL); quantize (–– 1/64 1/32 1/24 1/16), strength %; pTRSP, pSCALE; track name; mono edit; instrument def; **time elasticity %** (per track); track type POLY / DRUM / MPE / **AFTR** | Port index of 4 bits = 16 virtual cables. `val16 @0x48 = 10000` = elasticity 100.00 %. The `opt<cstr> @0x264` is the **track name** (the instrument def sets it). Located by capture ✅: track type `@0x0c` + AFTR flag `@0x10`, mono edit `@0x261`, pSCALE `@0x287`, pTRSP `@0x286`, quantize and strength in the FX chain (§3.3). `@0x18` = Live KEY and `@0x1a` = Live PLAY (HOLD) ✅ emulator; the remaining `@0x19`, `@0x1b…@0x1e` are probably more live-mode settings (scale, colour, view) 📖 |
| Project settings | pSCALE on/off, key, scale, STICK (down/up/filter), time signature (upper and lower numeral), TR16 TRSP (off/TRSP/CHRD) | the 8 `val8` globals in `0d` 📖. The scale list grew over versions (firmware remap for < v11 clamps at 66) |
| Tempo | BPM shared by both projects, with fine digits | u16 at the start of `0d`, **BPM × 10** ✅ (capture: 1205 = 120.5) |
| Project LFO A+B | wave (SINE TRI RAMP SQUARE RANDOM FLAT), SYNC, RATE 64 bars–1/128, PHASE ±180°, FLAT level | **the two `24 32` blocks** 📖 (`[0,1,60,10,0,50]`) |
| FX locking | "lock effect parameter to current pattern"; "lock ON/OFF per pattern" | the **16 `opt<u16>` slots** in each FX param are per-pattern locks ✅ |
| FX catalogue | ModMatrix (always first), Arpeggiator, Arpoly, Chance, Echo, Envelope, Euclid, Filter, Harmonizer, LFO, Mono, Output, Randomizer, Register, Scaler, Shaper, Spring, Swing (+ Quantizer and Project LFO outside the chain) | all 18 ids known from the firmware's effect factory 🔧 (§3.3). Every saved param also carries its name |
| ModMatrix | sources: CC 0–119, PB, AT, CV IN 1–2, Project LFO A/B, keytracking, velocity, fill. Destinations: CC, PB, AT, PC, velocity, NRPN, CC pair, CV OUT 1–4, FX param. Params: DEPTH, OFFSET, POLARITY, CONSUME | `11 33`: `15` = source, `16` = destination, f32 = DEPTH, then OFFSET / POLARITY / CONSUME packed in the two u16s 📖 |
| Automation | destinations: CC, PB, AT, PC, velocity, NRPN, CC pair (14-bit), CV IN, CV OUT, effect param, VOID. Per-lane **default value**; **per-row snap values** (8 rows); **mute per pattern**; interpolation on/off; events stored per pattern | `opt<u16>` = default value; trailing `opt<u16[8]>` = **row snap values** ✅ (`35…127`). The per-pattern flag in each PointList header is **interpolation** ✅ (§5). `16 31` byte 0 = destination type 📖 |
| Sections / song | a section = 16 pattern selections (+ mute states), named "section A…"; a song = list of (section, duration); modes PLAY / LOOP / PERFORM | `1b` = name + 16 bytes; `1d` = (section, duration) ✅ |
| Drum lanes | per lane: INPUT note (0–127 or LINK), OUTPUT note, OUTPUT channel (TRACK CH, CH 1–16, GATE/CV/CVG 1–4); 16 lanes | the 7-byte lane record (§3.6) 📖 |
| Notes | per note: pitch, velocity, LENGTH (1/16…∞, tick fine-tune), µTIME ±50 %, CHANCE 0–100 %, ROLL 1/8…1/256, MATH (69 conditions incl. FILL, 1ST, PRE, SYNC, NT, PS, PB, X:Y, NO FX); AFTR/MPE: per-note pressure (curve or fixed) | all located ✅ (§4): µTime is folded into the start position, length is u16 ticks, Math and Roll are enum indexes (§12) |
| AFTR | new track type after MPE; single channel; per-note pressure curves | ✅ an MPE-type track with the v19 AFTR flag; its notes and curves live in `mpe.dat` (§6) |
| Settings | saved only when the user selects SAVE in settings | explains `settings.dat` carrying older class versions ✅; the `21`/`22` tail = **colour palette** (`palette_serde.cpp`) 📖 |

## 12. Enum reference (OS 3.22) 🔧

Read from the firmware's UI tables (`{length, text}` arrays in display order),
then confirmed against captures and your encoder walk where noted. Index = the
stored value.

**Math (note condition)**, 69 values. Confirmed by the encoder walk (FX IF FILL = 66) and capture 102726A:

| Index | Values |
|---|---|
| 0–4 | PB<5, PB<4, PB<3, PB<2, PB=0 |
| 5–9 | PS<5 … PS=0 |
| 10–14 | NT<5 … NT=0 |
| 15–22 | !SYNC, SYNC, !PRE, PRE, !FIRST, FIRST, !FILL, FILL |
| **23** | (blank) = OFF, **default** |
| 24–32 | 1:2, 2:2, 1:3, 2:3, 3:3, 1:4, 2:4, 3:4, 4:4 |
| 33–44 | 1:5, 1:6 … 1:16 |
| 45–65 | !1:2 … !1:16 (same order as 24–44) |
| 66–68 | FX IF FILL, NO FX IF FILL, NO FX |

**Roll:** 0 OFF, 1 1/8, 2 1/12, 3 1/16, 4 1/24, 5 1/32, 6 1/48, 7 1/64, 8 1/96, 9 1/128, 10 1/256.

**pSCALE mode** (global +5): 0 OFF, 1 STICK DOWN, 2 STICK UP, 3 FILTER ✅.

**pQUANT** (global +10): 0 ––, 1 1/64, 2 1/32, 3 1/24 ✅, 4 1/16.

**TR16 TRSP** (track 16, FX-chain head): 0 ––, 1 TRANSPOSE, 2 MATCH CHORD ✅.

**Pattern RUN:** 0 ––, 1 REVERSE, 2 PING-PONG, 3 RANDOM BAR, 4 RANDOM BEAT, 5 RANDOM 1/16.

**Pattern TRIG:** 0 FREE, 1 RESTART 🟡. The stored default is 1, but the manual says the default is FREE. Check one pattern.

**Follow action:** 0 ––, 1 STOP, **2 PREVIOUS, 3 NEXT**, 4 ANY, 5 OTHER, 6 FIRST, 7 LAST, 8 RSTR. The firmware order differs from the manual's listing.

**Track type** (`@0x0c`): 0 POLY, 1 MPE, 2 DRUM. AFTR = 1 + AFTR flag (`@0x10`).

**Project LFO wave** (`24 32` first field) 📖: 0 SINE, 1 TRIANGLE, 2 RAMP, 3 SQUARE, 4 RANDOM, 5 FLAT. Manual order; only 0 has been seen.

**Note names:** the device numbers octaves from 0, so pitch 0 = C0, 60 = C5 and 127 = G10.

**Port kind:** 0 MIDI DIN (A–D), 1 USB DEVICE (cable 1–16), 2 USB HOST (cable 1–16).

**Input mode:** 0 ––, 1 ALL ACTIVE, 2 specific port.

**CV/Gate outputs** (non-MIDI output branch; UI order): GATE 1–4, CV 1–4, CV/G 1–4 (not yet captured).

**FX type:** see §3.3. The UI name table (MATRIX, ARP, CHANCE, EUCLID, FILTER,
HARMO, LFO, RANDOM, SCALER, SWING, ENV, OUTPUT, ECHO, __COLLECT, REGISTER,
__MUTATE, SHAPER, MONO, ARPOLY, SPRING) matches the factory ids.

**Scale** (global +7; track `@0x19`), 67 values, 0–66. Order from the firmware's
scale objects. Colour groups and duplicate disambiguation are from the manual
§2.7 and the device's colour/scale encoders. ✅ 10 = DORIAN (capture). ✅ The
maximum, 66, equals the firmware's migration clamp. 58–66 are 🟡 (manual only).

| Colour | Index: scale |
|---|---|
| – | 0 CHROMATIC (not offered for pScale) |
| MAJ | 1 MAJOR · 2 HARMONIC · 3 AUGMENTED · 4 PENTATONIC · 5 PENTATONIC (V) · 6 PENTATONIC (ION) · 7 ARABIC · 8 LYDIAN · 9 LYDIAN AUGMENTED |
| MIN | 10 DORIAN · 11 AEOLIAN · 12 PHRYGIAN · 13 JAPANESE · 14 SPANISH · 15 PENTATONIC (minor) · 16 PENTA (DORIAN) · 17 PENTA (PELOG) · 18 BLUES (minor) · 19 ROMANIAN · 20 GYPSY b7 · 21 HAWAIIAN · 22 MELODIC (minor) · 23 HARMONIC (minor) · 24 DIMINISHED (minor) · 25 GYPSY · 26 LYDIAN b6 |
| DOMI | 27 MIXOLYDIAN · 28 ARABIC (7) · 29 BLUES (dominant) · 30 PENTATONIC (dominant) · 31 PENTA (IV) · 32 PENTA (D II) · 33 LYDIAN DOMINANT · 34 MELODIC MAJOR · 35 PHRYGIAN DOMINANT · 36 DIMINISHED (dominant) · 37 TRITONE · 38 ALTERED · 39 ROCK N ROLL · 40 WHOLE TONE · 41 INVERTED (AUG) |
| SUS | 42 MIXOLYDIAN (sus) · 43 PENTATONIC (sus) · 44 RITUSEN · 45 DORIAN (b2) |
| HALF | 46 HALF DIMINISHED · 47 LOCRIAN · 48 PENTA MINOR b5 |
| DIMI | 49 DIMINISHED · 50 HALF TONE · 51 ROMANIAN (minor) · 52 ULTRALOCRIAN · 53 BLUES HEPTATONIC |
| MESS | 54 2ND MODE T · 55 3RD MODE · 56 4TH MODE · 57 4TH I MODE · 58 5TH MODE · 59 5TH I MODE · 60 6TH MODE · 61 6TH I MODE |
| INT | 62 MINOR THIRDS · 63 MAJOR THIRDS · 64 FOURTHS · 65 FIFTH OCTAVE · 66 OCTAVE |

The colour isn't stored: it's derived from the scale index. **Key** (global +6)
is the root, 0 = C … 11 = B.

Files saved before track/project v11 used an older, shorter scale list. The
firmware remaps those values on load, and the editor will need to port that
remap.

## 13. Open questions (after capture 102726A)

| # | Open item | Status |
|---|---|---|
| 1 | Note payload | ✅ solved, except for padding-like bits (byte 3 bits 1–7; byte 7 on poly notes): preserve them |
| 2 | Enums | ✅ see §12. CV outputs and inputs ✅ (§3.1.1, §3.1.2). Left: TRIG default, mod-source ids |
| 3 | Field order | ✅ project settings mostly; track settings mostly. Left: globals +11/+12, track `@0x19`, `@0x1b…@0x1e`, `@0x2b`, `@0x14`, `@0x15`, `@0x4a` (live-mode and misc) |
| 4 | Tempo | ✅ BPM × 10 |
| 5 | drums/mpe/AFTR | ✅ structure. Left: which curve is pressure vs timbre |
| 6 | Capacity | shared RAM arena; size still to find |
| 7 | Minor classes `1f`, `25`, `2a`, the per-track tail byte | preserve as-is |

### Emulator captures (2026-12-16)

- **A new project** (proA → NEW → SAVE): `packages/core/src/template.ts` rebuilds it
  byte for byte (test in `edit.test.ts`; the capture is kept locally in
  `re-work/captures/new-project/`). Defaults: 130.0 BPM, C, scale MAJOR (1), 4/4,
  track *n* on MIDI A channel *n*, input ALL ACTIVE, a ModMatrix in FX slot 1, GM-style
  drum lanes (KICK = note 48 … COWBELL = 55, D1–D8 = 56–63).
- **Project names:** the name editor offers `A–Z 0–9 _ - +` and SPACE, and RAND.
- **Device round-trip:** a project made in PaxDAT, and edits to capture 102726A
  (drum hits, an MPE note, pattern ×2, an FX value) loaded on the emulated device;
  its own SAVE reproduced every file byte for byte, apart from pattern byte 6 (§3.2).

- **Instrument definitions** applied on the device: see §10 and the lane record in §3.6.

### Captures still worth doing (optional)

1. ~~One drum lane routed to a GATE output~~ done (§3.6).
2. One MPE note recorded with pressure only (curve identity).
