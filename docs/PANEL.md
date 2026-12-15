# Hapax front panel: layout reference

Sources:
- the owner's inspection of the panel (2026-12-15). Button names and the `D…`
  (LED) and `R…` (resistor) designators come from the panel PCB's artwork;
- Squarp's render of the button area, `CHORDS_PADS.avif` (linked from
  squarp.net, not copied here):
  <https://squarp.net/static/87125b4d58acc05c304098b4764181a0/6bf57/CHORDS_PADS.avif>.
  It shows the printed button labels, but not the encoders or screens;
- the Hapax manual.

Where the printed button and the PCB artwork differ, both are given. This is
the reference for mapping panel inputs and LEDs in the emulator
(`EMULATOR_DESIGN.md` §4.5, phase E2). Positions are as seen from the front.

## Layout

The top ≈25 % of the panel holds the encoders and screens. The rest is a
regular button grid of **9 rows** (the track-button row, then 8 pad rows) by
**20 columns**: the left column, 16 pad columns, the row-button column and two
navigation columns. The pad block is slightly left of centre, and the
navigation pair takes ≈15 % of the width.

```
 (E1)(E2) ┌───────────┐ (E5)(E6) ┌───────────┐
 (E3)(E4) │LEFT screen│ (E7)(E8) │RIGHT scrn │        (E9 menu)
          └───────────┘          └───────────┘

          col 0     cols 1–16                     col 17    col 18      col 19
 row T   [mute*]   [1][2][3][4][5]…[15][16/TRSP]  [all]     [proA]      [proB]
 pad 8   [2ND*]    P8  P16 …               P128   [← r8]    [live]      [step]
 pad 7   [algo]    P7  …                          [← r7]    [pattern]   [autom]
 pad 6   [copy]    P6                             [← r6]    [settings]  [effects]
                                                            [  REC  ]   [  LFO  ]
 pad 5   [paste]   P5                             [← r5]    [fill]      [bpm]
                                                            [ ASSIGN]
 pad 4   [delete]  P4                             [← r4]    [snapshot]  [undo]
                                                                        [ REDO ]
 pad 3   [● rec]   P3                             [← r3]    [−]         [+]
 pad 2   [■ stop]  P2                             [← r2]       ╲  up  ╱
 pad 1   [▶ play]  P1  P9  …               P121   [← r1]    left ╳ right
                                                               ╱ down ╲
```

`[  X  ]` under a button is its alternate label (a boxed label on the button,
the same style as the band on 2ND; the manual confirms 2ND + fill = Assign).
The D-pad is one X-shaped cluster spanning both navigation columns over pad
rows 1–2.

\* **2ND and Mute were swapped after the PCB artwork was finalised** (probably
for ergonomics). The printed buttons, and so the firmware functions, follow
the render: **mute** in the top-left corner, **2ND** at the top of the left
column. The LED designators stay where the PCB puts them: the corner button's
LED is **D52** (artwork "2ND") and the left-column top button's LED is **D8**
(artwork "Mute").

## Top row

| Control | Position | Function (manual) |
|---|---|---|
| E1–E4 | 2×2, far left, numbered in reading order | the 8 encoders control the **left** screen's parameters |
| Left screen | between E1–E4 and E5–E8 | parameter screen (e.g. step-edit note properties µTIME, CHANCE, ROLL, MATH) |
| E5–E8 | 2×2, in reading order | as E1–E4 |
| Right screen | right of E5–E8 | main/menu screen (piano roll, menus, save/load) |
| E9 | far right, vertically centred | **menu encoder**, controls the right screen |

All nine encoders have push switches: the manual says to "Press one of the 8
encoders" to assign it, to hold one to reset a parameter, and to press the menu
encoder to select.

**Emulator:** the left screen is the controller selected when PJ13 is **high**
(model screen index 1). The right screen is selected when PJ13 is low (index 0).

## Play surface

128 RGB-lit pads in 16 columns × 8 rows. Numbered **P1** (lower left) to
**P128** (upper right), counting **up each column first**:

- `column = (n − 1) div 8` (0 = leftmost)
- `row = (n − 1) mod 8` (0 = bottom)

So P1–P8 is the leftmost column, bottom to top, and P121–P128 is the rightmost
column. Each pad's RGB LED has the same number as its pad.

## Border buttons

| Group | Buttons (counting direction) | Alt labels | LEDs | Resistors |
|---|---|---|---|---|
| Left column | Play ▶, Stop ■, Rec ●, Delete, Paste, Copy, Algo, **2ND*** (bottom to top) | | D1 … D8 (2ND = D8) | R201 … R208 |
| Top-left corner | **mute*** | | D52 | illegible |
| Top row ("track buttons") | 1 … 16 (left to right); 1, 5, 9, 13 carry an underline marking groups of four | 16: **TRSP** | D9 … D24 | R109 … R224 (only the ends were read) |
| Top-right corner | all | | D49 | R249 |
| Right column ("row buttons") | row 1 … row 8 (bottom to top), printed with a "←" arrow | | D25 … D32 | |

\* Function follows the printed button; the PCB artwork has these two swapped. See the layout note.

## Navigation buttons

Two columns of 7 (their top buttons, proA and proB, sit in the track-button
row), plus the D-pad below.

| Left column (bottom to top) | Alt | LED | Right column (bottom to top) | Alt | LED |
|---|---|---|---|---|---|
| − | | D35 | + | | D43 |
| Snapshot | | D36 🟡 | Undo | **REDO** | D44 🟡 |
| Fill (PCB artwork: Assign) | **ASSIGN** | D37 🟡 | BPM | | D45 🟡 |
| Settings | **REC** (not the ● Rec button) | D38 🟡 | Effects | **LFO** | D46 🟡 |
| Pattern | | D39 🟡 | Autom | | D47 🟡 |
| Live | | D40 | Step | | D48 |
| proA (Project A) | | D50 | proB (Project B) | | D51 |

| D-pad | LED |
|---|---|
| Up | D42 |
| Left | D34 |
| Down | D33 |
| Right | D41 |

🟡 = inferred: these designators weren't read, but D36–D39 and D44–D47 are the
only numbers left in the D33–D52 range, and they fit the counting order.

## Counts

| Inputs | Count |
|---|---|
| Pads | 128 |
| Border buttons | 8 + 1 + 16 + 1 + 8 = 34 |
| Navigation buttons | 14 + 4 = 18 |
| Encoders | 9 × (2 quadrature lines + 1 push) = 27 |
| **Total** | **≈ 207 switch inputs** |

That fits the "20+" SN74HC151 multiplexers on the board: 26 × 8 = 208 inputs.

## LEDs

- **Pads:** 128 RGB, the only RGB LEDs on the panel (owner's observation).
- **Buttons:** D1–D52, plain white (owner's working assumption, to be
  confirmed on hardware). Colours in Squarp's render are mostly the printed
  artwork on the silicone caps: the ● rec cap is printed red, for example.
  The ● rec button may still light red. The emulator renders button LEDs
  white, with rec as the one candidate exception. This is a minor point.
- All are driven by HT16D35A chips on SPI4.

## Cross-check with the manual

- **Matches:** 128 pads; 16 track buttons; 8 row buttons ("Hold a row
  button"); 2ND as a modifier; proA/proB; Live, Step, Autom, Pattern, BPM, Undo,
  Mute, Delete, Rec; the 8 encoders control the left screen and the menu encoder the right.
- **Fill / Assign:** the PCB artwork calls it Assign, but the button itself
  is printed "fill", with ASSIGN as its alternate (2ND) label. This matches the
  manual's "Hold 2ND + Press fill" for Assign, and the Math conditions that
  test "the fill button".

## Firmware input mapping (emulator)

The firmware scans the '151 bank from its SysTick handler (`FUN_080f8088`). Three
select lines (bit 0 = PC14, bit 1 = PC13, bit 2 = PI8) choose a channel 0–7. One
GPIO data line per '151 is then read:

| Group | Data lines (in index order) | Index |
|---|---|---|
| Buttons | PC15 PI11 PI12 PI13 PI14 PC4 PA7 PA6 PJ0 PI15 | `line × 8 + channel`, 0–79 |
| Pads | PA5 PA4 PA3 PH4 PA2 PA1 PA0 PC3 PC2 PC1 PC0 PF10 PF9 PF8 PF7 PF6 | `line × 8 + channel`, 0–127 |

- **Polarity:** buttons and encoder pushes are **active high** (idle low); pads
  are active low. Confirmed by the owner on the virtual panel. With buttons modelled
  active-low, the firmware saw every button held: 2ND + a click on Live opened the
  Scale/Chord selector, which needs Live held. The boot-time key check
  (`FUN_080f894c`) also treats a high encoder push as "held at power-up". Not every
  channel of the PA7, PA6, PJ0 and PI15 lines is scanned as a button: 55, 68 and 69
  are never read.
- **Encoders:** the quadrature lines sit on fixed channels of the PA7, PA6, PJ0
  and PI15 lines, plus PJ14/PJ15. Encoder slot pushes are button indexes 63, 67, 66,
  52, 53, 73, 72, 58 and 59 (slots 0–8).
- **Mapping file:** the emulator's control map is `emu/live/panel-map.json`.

Button indexes, found by pressing each one in the emulator and then confirmed by
the owner on the virtual panel (2026-12-15):

| Index | Control | Index | Control |
|---|---|---|---|
| 0–7 | Play, Stop, Rec, Delete, Paste, Copy, Algo, 2ND (left column, bottom to top) | 32, 33 | D-pad Down, Left |
| 8–23 | Tracks 1–16 | 34–39 | −, Snapshot, Fill, Settings, Pattern, Live (left navigation column, bottom to top) |
| 24–31 | Row buttons 1–8 (bottom to top) | 40, 41 | D-pad Right, Up |
| 54 | mute | 42–47 | +, Undo, BPM, Effects, Autom, Step (right navigation column, bottom to top) |
| 60 | all | 61, 62 | proA, proB |

- **Pads:** P*n* → pad index *n* − 1 (column-major from the bottom left) ✅.
- **Encoders:** E1–E8 are slots 1–8 and E9 (menu) is slot 0, on the separate PJ14/PJ15
  lines ✅. Clockwise runs the quadrature sequence backwards relative to the model's
  first guess.
- **Spare:** indexes 55, 68 and 69 are never scanned, so they have no
  button.

## LED driver mapping (emulator)

Two HT16D35A chips on SPI4 (chip select active low: chip 0 = PE3, chip 1 = PE4). Each
has 224 grey bytes (0–63): 8 COM rows × 28 bytes. Colour LEDs use three bytes in
the order **G, B, R**. From the firmware's LED routines (`FUN_080f5c98` pads,
`FUN_080f5d9c` RGB buttons, `FUN_080f5e84` single-colour buttons):

- **Pads:** the firmware's LED index is row-major 16 wide, `y × 16 + x`. Columns
  0–7 are on chip 0 and 8–15 on chip 1, at offset `28 × y + 3 × (x mod 8)`.
  **y = 0 is the bottom row** ✅. The owner confirmed this: P1 (bottom left) lights
  the bottom-left LED.
- **RGB buttons (6):** −, +, proA, proB ✅ and, inferred, D-pad left and right 🟡.
  This corrects the earlier "all non-pad LEDs are white".
- **Single-colour buttons (46):** chip 0 for firmware index 0–25, chip 1 for
  26–45, offsets from a table in the firmware. Index order:
  - 0–7: Play, Stop, Rec, Delete, Paste, Copy, Algo, 2ND;
  - 8: mute;
  - 9–24: tracks 1–16;
  - 25: all;
  - 26–33: rows 1–8;
  - 34–36: down, snapshot, fill;
  - 37–39: settings, pattern, live;
  - 40–42: up, undo, bpm;
  - 43–45: effects, autom, step.

  Stop, Rec, Algo, mute, the tracks and the six mode buttons were seen lighting in
  the emulator ✅. The rest follow the designator order 🟡.

The full map is in `emu/live/panel-layout.js`.

## Open questions

1. Button LED colours on real hardware: all white, or rec red? (Low priority.)

The mapping from controls to '151 inputs and from LEDs to HT16D35A outputs is
phase E2 work (`EMULATOR_DESIGN.md` §4.5).
