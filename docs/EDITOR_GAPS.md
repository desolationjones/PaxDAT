# Edits the Hapax can make that PaxDAT can't (2026-12-18)

This list comes from reading the Hapax manual (written for OS 3.10) against the editor's code.
It covers edits that change a project or the device's settings. Pure performance actions
(launching patterns, recording, Live-mode playing, muting during playback) are listed at the end.

Each item is tagged:

- **[ready]**: the data is decoded and stored in the files. Only the UI or an operation is missing.
- **[decode]**: the setting is saved, but where or how isn't known yet. It needs a capture on the
  emulator first, using the same method as for instrument definitions.
- **[new]**: an operation that changes notes or points. It needs no format work.
- **[?]**: it isn't known whether the setting is saved at all.

## Tracks

| Hapax action | Tag | Notes |
|---|---|---|
| Change track type (Step + menu encoder): POLY / DRUM / MPE, and AFTR (OS 3.22) | ready | Type is `@0x0c`; AFTR is `@0x10`. Notes live in a different file per type (`notes.dat` / `drums.dat` / `mpe.dat`), so a type change has to move or convert them. What the device does with existing notes needs a capture |
| Copy / paste a track (copy + track, paste + track) | ready | Whole-track copy, including patterns, FX, lanes and automation |
| Delete (reset) a track (delete + track) | ready | Reset to the `newTrack()` template; check what the device keeps (name? routing?) |
| Swap tracks (hold track + ◀/▶) | ready | The TR16 transpose role moves with the track (manual §6.5) |
| Input USB virtual cable (hold INPUT encoder) | ready | Port index 0–15 is decoded; the editor only offers cable 1 for inputs |
| MPE track output channel range (2..N lower zone, 15..N upper zone) and MPE input | decode | The "ports of MPE tracks" list in the track block is only partly decoded |
| 8 ASSIGN knobs (2ND + fill): set any knob to a CC, PB, AT, CV, NRPN or FX parameter | ready | Stored in `fx.ccKnobs`. Only *Apply instrument definition* sets them today |
| Knob and lane DEFAULT values from an instrument definition | decode | Project-level `u_25` list; one capture decoded the CV value (42597 for 1.5 V), the rest is partial |
| MIDI file import / export (2ND + track) | new | Could be done in the browser. The device's mapping is documented in FORMAT §6.1 |

## Live mode (saved per track)

| Hapax action | Tag | Notes |
|---|---|---|
| Live keyboard scale COLOR / SCALE | decode | Probably one of the unknown bytes `@0x19`, `@0x1b`, `@0x1d` |
| VIEW (KEY / NOTES IN PATTERN / CHROMATIC+SCALE) and row JUMP | decode | Same |
| PLAY = RELATCH | ready | HOLD = 1 is confirmed; RELATCH = 2 is assumed. The editor offers it but it hasn't been checked on the device |
| Chord mode and its modifier stack (up to 8 latched modifiers) | ? | |
| MPE initial PRESSURE / TIMBRE sent with live notes | decode | Likely `@0x1e` (127) and `@0x2b` (64) |
| Drum lane rows shown (page 1/2), 16/8/4/1-velocity layout | ? | The pad layout is a device setting (`settings.dat`) |

## Step mode

| Hapax action | Tag | Notes |
|---|---|---|
| Mute / unmute notes (mute + pad, or a selection) | ready | Pitch bit 7 = disabled. The editor shows muted notes but can't toggle them |
| Loop points (start/end per pattern) | ready | Pattern header bytes 7–10. Not shown or editable |
| Warp a selection (+/−: compress or expand in time, e.g. tuplets) | new | |
| Rotate a selection (+/− with SELECT = ROTATE) | new | |
| Destructive quantize (select + hold µTIME): snap to the zoom grid | new | |
| Halve the length and delete the second half (2ND + ◀) | new | ×2 exists in PATTERN mode, but not halving |
| Paste at an XY position (2ND + paste, transposed) | new | Paste only goes after the selection today |
| Infinite note length | decode | The value that means INFINITY isn't known |
| Drum event TRSP (a selection's transpose from the lane's note) | decode | The manual mentions it; the editor treats the drum note byte as fixed 0 |
| MPE notes: set new notes' PRESSURE / TIMBRE / PITCHBEND | ready | Curves are decoded; new notes get the defaults only |
| MPE notes: offset or reset a recorded note's XYZ curves | new | |
| MONO EDIT enforcement (adding a note removes others in the column) | new | The flag can be set, but the piano roll doesn't apply it |

## Drum lanes

| Hapax action | Tag | Notes |
|---|---|---|
| Lane INPUT note (0–127 or LINK) | ready | Lane record bytes 5–6 (decoded 2026-12-16) |
| Lane OUTPUT channel: TRACK CH, CH 1–16, GATE / CV / CV-GATE 1–4 | ready | Record bytes 1–4 |
| Set the output note of several lanes at once | new | |

(Lane names and output notes are editable today.)

## Automation

| Hapax action | Tag | Notes |
|---|---|---|
| Lane destinations other than CC: PB, AT, PC, velocity, NRPN, CC pair, CV IN, CV OUT, FX parameter | ready / decode | PB 6, AT 5, CV 2, NRPN 9 and FX 3 are decoded. PC, velocity, CC pair and CV IN target bytes still need a capture. Lanes of these types load and edit already; only *adding* them is missing |
| VOID lanes (points without a destination) | decode | |
| Change a lane's destination, keeping its points | ready | For known types |
| Per-row snap values (8 per lane) | ready | Trailing `opt<u16[8]>`; preserved, not editable |
| Mute a lane on a pattern | decode | Probably a byte in the per-pattern PointList header |
| LOCK a lane | decode | |
| MAXIMUM RATE (192…1 ppqn) | decode | |
| Copy / paste a lane, PASTE TO… another destination | new | |
| Multi-point selection: scale MIN / MAX / CENTROID | new | Today points are edited one by one or drawn |
| Algo CURVES on automation | new | See Algo below |

## Patterns

| Hapax action | Tag | Notes |
|---|---|---|
| Pattern COLOR (RGB1–8) | decode | Possibly the `u_nibble17` nibble |
| Mute a pattern (mute + pattern pad) | ? | Sections store mute states, so it may be in the pattern or section bytes |
| Copy a pattern to *another track* | new | Copying works within a track only |
| Copy / paste a row of patterns across all tracks | new | |
| Move a pattern (hold + ◀/▶) | new | |
| Delete a pattern (events *and* settings) | new | "Clear" removes events but keeps the settings |
| Edit several patterns of a track at once | new | |
| PC popup: PRE-SEND (per track) and WHEN = CHANGED / ALWAYS | decode | `u_flag14` is a candidate for WHEN |
| PC from the instrument definition's `[PC]` names | new | The definitions are parsed already |

## Sections and song

| Hapax action | Tag | Notes |
|---|---|---|
| Reorder sections (MOVE) | new | Song entries can be reordered; sections can't |
| Section mute states | decode | The stored per-track byte is shown raw above 16 |
| Song entry duration in exact units | decode | The unit isn't confirmed (32 for a 2-bar section) |

## Effects

| Hapax action | Tag | Notes |
|---|---|---|
| Add an effect to an empty slot | decode | Each effect type's parameter list and defaults would come from a capture per type (18 types) |
| Delete an effect | ready | |
| Replace an effect with another type | decode | Same as adding |
| Reorder effects (hold + turn) | ready | Slot `position` byte |
| Copy / paste an effect (also to another track) | ready | |
| ModMatrix routes: source, destination, DEPTH, OFFSET, POLARITY, CONSUME | ready / decode | Structure known; the editor only shows the number of routes. OFFSET/POLARITY/CONSUME bit packing needs checking |
| Lock ON/OFF per pattern | ready | The editor toggles ON/OFF globally only |
| Lock a parameter that isn't locked yet (2ND + encoder) | ready | You can edit or remove an existing lock, but not create one |
| Parameter values in real units (rates, %, notes) | decode | Values are shown as raw numbers |

## Project and LFOs

| Hapax action | Tag | Notes |
|---|---|---|
| LFO FLAT level and the 4th field | decode | Shown raw |
| Snapshot (the saved "captured" pattern version) | ? | Probably not saved |

## Algo (all [new]: they rewrite notes or points, so no format work is needed)

- **Generator** (POLY, DRUM): random notes with grid, length range, velocity range, density, polyphony and pitch range.
- **Curves** (POLY, DRUM, automation): a waveform applied to keys, velocity, length, chance, roll, Math or µTime, with amplitude, repeat, steps, phase, seed and valleys.
- **Shuffle** (POLY): STEP or PART mode, with probability, destination and interval.
- **Symmetry** (POLY): flip in time or pitch, with an option to keep the original.
- **Every N** (DRUM): accents and ghost notes on a grid.

## Device settings (`settings.dat`)

Every value is editable, but only as a raw number under its stored name, with no labels or choices. Missing:

- Named choices for each setting: sync in/out, MIDI in filters, MIDI thru, compensation, misc, CV/gate and pedal.
- The colour palette (HSL per item; the `21`/`22` tail of the file).
- REC settings, if they're stored here (not checked).
- CV calibration (done on the device, and stored in a separate file).

## Not saved, so out of scope (performance actions)

Launching patterns or sections, song PLAY/LOOP/PERFORM mode, live track and project mute,
solo, temporary toggle, recording and multitrack arm (unless they turn out to be saved),
note learn and step-rec (input methods; their result is notes, which the editor can enter
directly), tap tempo, ping, MCM, the MIDI monitor and undo history.
