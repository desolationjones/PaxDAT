# PaxDAT

Offline tools for **Squarp Hapax** project files, built from a reverse-engineered
understanding of the format (`docs/FORMAT.md`).

Status: **offline editor** (December 2026). Edits are checked on an emulated Hapax
running the real firmware (`emu/`): the device loads them and its own save
reproduces PaxDAT's files byte for byte (`docs/DEVICE_TESTS.md`).

| Part | What it is |
|---|---|
| `packages/core` | TypeScript codec for `project.dat`, `notes.dat`, `drums.dat`, `mpe.dat`, `autom.dat`, `settings.dat`, `AUTO.LOAD` and instrument definitions. Every reader has a mirror writer; the tests prove byte-identical round-trips |
| `packages/cli` | `paxdat inspect / diff / roundtrip` |
| `apps/web` | the editor, in the browser (Firefox and Chromium): laid out like the Hapax, with track and pattern buttons, mode buttons and encoder cells. Edits notes, drum hits, automation, track routing, patterns, sections and song, FX values, LFOs, project settings, `settings.dat`, `AUTO.LOAD` and instrument definitions; new and duplicated projects |
| `tools/paxdat_probe.py` | the original Python research parser, kept as an independent cross-check |
| `docs/` | format notes, firmware notes, editor design |

## Use

Requires Node 22+ (developed on 24).

```sh
npm install
npm run dev                 # the editor on http://localhost:5173 → "Open SD card or project folder"
npm run build               # static build in apps/web/dist (works from any folder)
npm test                    # golden round-trip + cross-check tests (uses ./Samples if present)

npm run paxdat -- inspect <card-or-project-dir> [--json] [--brief]
npm run paxdat -- diff <project-dir-a> <project-dir-b>
npm run paxdat -- roundtrip <card-or-project-dir>
```

Work on a **copy** of your SD card. The editor reads files locally in the
browser and uploads nothing.

## The editor

- **Layout:** the top bar holds the project (switch, New, Duplicate), Undo/Redo and
  Save. Below it are the 16 track buttons, the mode buttons and the 16 pattern buttons
  of the selected track.
- **Modes, named after the device's buttons:**
  - PROJECT (hold proA): tempo, key, scale, signature, pQUANT, TR16 TRSP, name, AUTO.LOAD.
  - TRACK (hold a track button): output, channel, input, length, run, trig, PC. Also
    the 2ND page, Live mode and new-note defaults, and drum lanes.
  - PATTERN: length, run, follow actions, bank and program; clear, ×2, copy to another
    pattern.
  - STEP: piano roll, or a lane grid on drum tracks.
  - AUTOM: CC lanes and points.
  - EFFECTS: FX values and pattern locks.
  - LFO, SONG (sections and the song).
  - DEVICE: `settings.dat`, instrument definitions, comparing projects.
- **Encoder cells** work like the encoders:
  - turn with the mouse wheel (Shift = ×10), drag up and down, or use the arrow keys;
  - click to pick from a list or type a value;
  - double-click to reset to the default.
- **Step mode:**
  - click to add a note; drag to move, and drag a note's right edge to change its length;
  - right-click or double-click deletes;
  - Shift+click or drag a box to select; Ctrl+C/V/D copy, paste and duplicate; the
    arrow keys nudge.
  - The left screen edits the selected notes: note, velocity, length, µTIME, chance,
    roll, Math, release velocity.
- **Saving:**
  - Every file is read back and checked before it's offered, and validation errors
    block a save.
  - Save downloads a zip of just the changed files, laid out like the folder you
    opened: unzip it there.
  - In Chrome or Edge, "Open with write access" lets Save write straight into the folder.
  - New and renamed projects go to new folders; the original stays.
- **Not editable** (do these on the device): the track type, adding or removing FX
  and their mod routes, SysEx, and recorded MPE curves (kept as they are). FX
  values are shown as stored numbers.

To try edits on the emulated Hapax, see `emu/README.md` (`emu/scripts/card-put.sh`).

## Test data

Sample projects live in `Samples/` (git-ignored for now). The tests skip the
sample-based checks when the folder is absent.
