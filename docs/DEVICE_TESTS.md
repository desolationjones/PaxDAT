# Device tests for PaxDAT edits

A PaxDAT edit is "verified" when the device loads it, shows it, and its own save
reproduces PaxDAT's files. The emulated Hapax (`emu/`) runs the real OS 3.22
firmware, so these tests run without hardware. A check on a real Hapax is still the
final word, especially for timing and audio.

## Procedure

1. **Make the edit** in PaxDAT and save. The scripted versions are
   `apps/web/e2e/new-project.cjs` and `apps/web/e2e/edit-existing.cjs`
   (Playwright + Firefox; they drive the UI like a user and save the zip).
2. **Put it on the emulator's card:** `emu/scripts/live-stop.sh`, then
   `emu/scripts/card-put.sh --autoload <PROJECT> <zip>`, then `emu/scripts/live.sh`.
3. **Look at it on the device:** the panel at http://localhost:8090/ (track
   settings, step mode, project settings, BPM).
4. **Save on the device:** hold proA and press the menu encoder on SAVE. Then stop
   the emulator (this flushes the card image) and extract the card:
   `emu/scripts/card-extract.sh re-work/card-run.img <dir>`.
5. **Compare:** `npm run paxdat -- diff <paxdat-folder> <extracted-folder>`, and
   `cmp` the files. The saved files are dated 1980 by the emulated clock, which
   shows that the device really rewrote them.

Allowed differences are runtime state: pattern header byte 6 (FORMAT §3.2),
FX live values and the UI selection bit of notes.

## Results (emulated device, OS 3.22, 2026-12-16)

| Test | Edits | Result |
|---|---|---|
| New project, made in the UI (`new-project.cjs`) | name with a space; tempo 98.5; key D; AUTO.LOAD; track 1 MIDI B ch 3, 32 steps, name LEAD, Live PLAY HOLD; track 3 CV/GATE 1; track 4 GATE 2 with input CV/GATE; four notes incl. chance 50 %, a 2-step note and Math FILL; a CC 74 lane with four points; two sections and a song of both | ✅ opened at boot from AUTO.LOAD; settings, notes and BPM shown as edited; the device's save is **byte-identical** in all five files, apart from pattern byte 6 on track 1 pattern 1 (the loader sets it on patterns with events; PaxDAT leaves it alone) |
| Edits to capture 102726A (`edit-existing.cjs`) | three drum hits on the DRUM track (snare ×2, closed hat); an MPE note; pattern 1 of track 1 ×2 (notes doubled, length 14 → 28); ModMatrix depth 1 = 3 | ✅ loaded; the drum grid shows the hits; notes, drums and MPE files byte-identical after the device's save; `project.dat` differs only in pattern byte 6 on the patterns holding events (set by the device's loader) |
| Instrument definitions (TEO5, Octatrack, and a test file using every documented form) | loaded on tracks 6–8 with 2ND + track → INSTRUM, then saved | `applyInstrumentDef` gives the same track (and automation lanes) as the device (`instrument.test.ts`); the device's "SYNTAX ERROR line N" for a lane without a NAME is caught by `checkInstrumentDef` |

Also verified on the emulated device:
- a project made by `newProject()` matches the one the firmware creates (unit test against the capture);
- the output and input encodings (CV/GATE, CV, GATE, CV/GATE input, input channel ALL).

## Not covered yet

- Instrument definitions written by PaxDAT (the device re-reads the `.txt` on load).
- `settings.dat` edits (the device only rewrites the file on SAVE in its settings).
- Sections and song playback (the files load and save back unchanged; playback wasn't checked).
- FX values other than ModMatrix depth: the stored numbers are written as given; the
  meaning of each number per effect isn't decoded.
- Capacity: very large projects (the memory limit isn't known; PaxDAT warns past 20,000 notes and points).
