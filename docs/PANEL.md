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

- **Polarity:** inputs are active low, except the encoder push switches, which are
  active high (idle low). Two pieces of evidence: the boot-time key check
  (`FUN_080f894c`) treats a high push as "held at power-up" and selects a test mode,
  and the encoder decoder tags each turn with the push state, where low gives a plain
  turn. Holding the pushes high only after boot broke turning on the virtual panel.
  Not every channel of the PA7, PA6, PJ0 and PI15 lines is scanned as a button:
  55, 68 and 69 are never read.
- **Encoders:** the quadrature lines sit on fixed channels of the PA7, PA6, PJ0
  and PI15 lines, plus PJ14/PJ15. Encoder slot pushes are button indexes 63, 67, 66,
  52, 53, 73, 72, 58 and 59 (slots 0–8).
- **Mapping file:** the emulator's control map is `emu/live/panel-map.json`.

Button indexes found by pressing each one in the emulator (✅ = screen reaction
confirms it; 🟡 = inferred from position in the scan, needs a hands-on check):

| Index | Control | | Index | Control | |
|---|---|---|---|---|---|
| 0 | Play | ✅ playhead | 32 | D-pad Down | 🟡 note view −6 |
| 1–5 | Stop, Rec, Delete, Paste, Copy | 🟡 | 33 | D-pad Left | 🟡 |
| 6 | Algo | ✅ | 34 | − | ✅ length ÷2 |
| 7 | 2ND | 🟡 | 35, 36 | Snapshot, Fill | 🟡 |
| 8–23 | Tracks 1–16 | ✅ | 37, 38, 39 | Settings, Pattern, Live | ✅ |
| 24–31 | Row buttons 1–8 (bottom to top) | ✅ | 40 | D-pad Right | 🟡 view change |
| 60 | proB | ✅ | 41 | D-pad Up | 🟡 note view +6 |
| 61 | proA | 🟡 | 42 | + | ✅ length ×2 |
| 62 | all | 🟡 view change | 43 | Undo | 🟡 |
| | | | 44, 45, 46 | BPM, Effects, Autom | ✅ |
| | | | 47 | Step | 🟡 already active |

Not found yet: **mute**. The best candidate is 54, the only scanned index with no
known function; otherwise one of the 🟡 guesses 33, 40, 61 or 62. Pads are mapped
P*n* → pad index *n* − 1 (unverified).

**Encoders (confirmed on the virtual panel):** E1–E8 are slots 1–8 and E9 (menu) is
slot 0, on the separate PJ14/PJ15 lines. Clockwise runs the quadrature sequence
backwards relative to the model's first guess.

## Open questions

1. Button LED colours on real hardware: all white, or rec red? (Low priority.)

The mapping from controls to '151 inputs and from LEDs to HT16D35A outputs is
phase E2 work (`EMULATOR_DESIGN.md` §4.5).
