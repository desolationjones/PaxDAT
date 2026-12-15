// Hapax front-panel layout (docs/PANEL.md), as data.
// Control ids are stable names for the emulator's input and LED mapping.
// Grid rows: 0 = track-button row, 1..8 = pad rows 8..1 (top to bottom).
// Grid columns: 0 = left column, 1..16 = pads/tracks, 17 = row buttons, 18..19 = navigation.

/** Encoders, in the panel's numbering (E1–E8 control the left screen, E9 the right). */
export const ENCODERS = Array.from({ length: 9 }, (_, i) => ({ id: `enc${i + 1}`, label: `E${i + 1}` }));

/** Pads P1..P128: column-major from the bottom-left (docs/PANEL.md). */
export const PADS = Array.from({ length: 128 }, (_, i) => ({
  id: `P${i + 1}`,
  col: 1 + Math.floor(i / 8),
  row: 8 - (i % 8),
}));

/**
 * Buttons. `led` is the panel PCB designator. Labels follow the printed buttons
 * (the PCB artwork swaps 2ND and Mute; the LEDs stay with the PCB positions).
 */
export const BUTTONS = [
  // left column, bottom to top
  { id: 'play', label: '▶', name: 'Play', col: 0, row: 8, led: 'D1' },
  { id: 'stop', label: '■', name: 'Stop', col: 0, row: 7, led: 'D2' },
  { id: 'rec', label: '●', name: 'Rec', col: 0, row: 6, led: 'D3', tone: 'red' },
  { id: 'delete', label: 'delete', col: 0, row: 5, led: 'D4' },
  { id: 'paste', label: 'paste', col: 0, row: 4, led: 'D5' },
  { id: 'copy', label: 'copy', col: 0, row: 3, led: 'D6' },
  { id: 'algo', label: 'algo', col: 0, row: 2, led: 'D7' },
  { id: '2nd', label: '2ND', col: 0, row: 1, led: 'D8', modifier: true },
  { id: 'mute', label: 'mute', col: 0, row: 0, led: 'D52' },
  // track buttons
  ...Array.from({ length: 16 }, (_, i) => ({
    id: `track${i + 1}`,
    label: String(i + 1),
    name: `Track ${i + 1}`,
    col: 1 + i,
    row: 0,
    led: `D${9 + i}`,
    alt: i === 15 ? 'TRSP' : undefined,
    group: i % 4 === 0,
  })),
  { id: 'all', label: 'all', col: 17, row: 0, led: 'D49' },
  // row buttons, bottom to top
  ...Array.from({ length: 8 }, (_, i) => ({
    id: `row${i + 1}`,
    label: '←',
    name: `Row ${i + 1}`,
    col: 17,
    row: 8 - i,
    led: `D${25 + i}`,
  })),
  // navigation, left column top to bottom
  { id: 'proA', label: 'proA', col: 18, row: 0, led: 'D50' },
  { id: 'live', label: 'live', col: 18, row: 1, led: 'D40' },
  { id: 'pattern', label: 'pattern', col: 18, row: 2, led: 'D39' },
  { id: 'settings', label: 'settings', alt: 'REC', col: 18, row: 3, led: 'D38' },
  { id: 'fill', label: 'fill', alt: 'ASSIGN', col: 18, row: 4, led: 'D37' },
  { id: 'snapshot', label: 'snapshot', col: 18, row: 5, led: 'D36' },
  { id: 'minus', label: '−', name: 'Minus', col: 18, row: 6, led: 'D35' },
  // navigation, right column top to bottom
  { id: 'proB', label: 'proB', col: 19, row: 0, led: 'D51' },
  { id: 'step', label: 'step', col: 19, row: 1, led: 'D48' },
  { id: 'autom', label: 'autom', col: 19, row: 2, led: 'D47' },
  { id: 'effects', label: 'effects', alt: 'LFO', col: 19, row: 3, led: 'D46' },
  { id: 'bpm', label: 'bpm', col: 19, row: 4, led: 'D45' },
  { id: 'undo', label: 'undo', alt: 'REDO', col: 19, row: 5, led: 'D44' },
  { id: 'plus', label: '+', name: 'Plus', col: 19, row: 6, led: 'D43' },
];

/** D-pad, drawn as one cluster over navigation columns, pad rows 2–1 (grid rows 7–8). */
export const DPAD = [
  { id: 'up', name: 'Up', led: 'D42' },
  { id: 'left', name: 'Left', led: 'D34' },
  { id: 'right', name: 'Right', led: 'D41' },
  { id: 'down', name: 'Down', led: 'D33' },
];

// ------------------------------------------------------------------ LEDs (HT16D35A × 2)
// Decoded from the firmware's LED routines (FUN_080f5c98 pads, FUN_080f5d9c RGB buttons,
// FUN_080f5e84 single-colour buttons) and confirmed by pressing buttons in the emulator.
// Each chip has 224 grey bytes (8 COM rows × 28). Colour triples are stored G, B, R.

/** Pad Pn → { chip, offset } of its G byte. y = 0 is the bottom row (confirmed on the device). */
export function padLed(n) {
  const x = Math.floor((n - 1) / 8);
  const y = (n - 1) % 8;
  return { chip: x < 8 ? 0 : 1, offset: 28 * y + 3 * (x % 8) };
}

const WHITE_OFFSETS = [27, 55, 83, 111, 139, 167, 195, 223, 24, 25, 26, 52, 53, 54, 80, 81, 82, 108, 109, 110, 136, 137, 138, 164, 165, 166,
  24, 52, 80, 108, 136, 164, 192, 220, 25, 27, 54, 193, 195, 222, 26, 53, 55, 194, 221, 223];

// Firmware single-colour LED index → PCB designator. ✅ = seen lighting in the emulator;
// the rest follow the designator order and are 🟡 until checked.
const WHITE_DESIGNATORS = [
  'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', // play, stop, rec ✅, delete, paste, copy, algo ✅, 2ND
  'D52', // mute ✅
  ...Array.from({ length: 16 }, (_, i) => `D${9 + i}`), // tracks 1–16 ✅
  'D49', // all
  ...Array.from({ length: 8 }, (_, i) => `D${25 + i}`), // row buttons 1–8
  'D33', 'D36', 'D37', // down, snapshot, fill (🟡)
  'D38', 'D39', 'D40', // settings, pattern, live ✅
  'D42', 'D44', 'D45', // up, undo, bpm (🟡)
  'D46', 'D47', 'D48', // effects, autom, step ✅
];

/** Single-colour button LEDs: designator → { chip, offset }. */
export const WHITE_LEDS = Object.fromEntries(WHITE_DESIGNATORS.map((d, i) => [d, { chip: i <= 25 ? 0 : 1, offset: WHITE_OFFSETS[i] }]));

/** RGB button LEDs: designator → { chip, offset } of the G byte. */
export const RGB_LEDS = {
  D34: { chip: 1, offset: 137 }, // left 🟡
  D41: { chip: 1, offset: 165 }, // right 🟡
  D35: { chip: 1, offset: 81 }, // minus ✅
  D43: { chip: 1, offset: 109 }, // plus ✅
  D50: { chip: 0, offset: 192 }, // proA ✅
  D51: { chip: 0, offset: 220 }, // proB ✅
};
