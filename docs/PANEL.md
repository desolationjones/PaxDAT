# Hapax front panel: layout reference

Source: inspection of the panel by the owner (2026-12-15), cross-checked
against the Hapax manual. Designators (`D…` LEDs, `R…` resistors) are the
silkscreen labels on the panel board. This is the reference for mapping panel
inputs and LEDs in the emulator (`EMULATOR_DESIGN.md` §4.5, phase E2).

Positions are as seen from the front. "Bottom to top" and "left to right" are
the counting directions used below.

## Layout

```
┌───────────────────────────────── top row (≈25 % of height) ─────────────────────────────────┐
│ (E1)(E2)  ┌─────────────┐  (E5)(E6)  ┌─────────────┐                                          │
│ (E3)(E4)  │ LEFT screen │  (E7)(E8)  │ RIGHT screen│   (E9 menu)                              │
│           └─────────────┘            └─────────────┘                                          │
├──────────────────────────────── button area (≈75 % of height) ───────────────────────────────┤
│ [2ND] [01][02] … [16] [ALL]                                       │ [proA]   [proB]          │
│ [Mute]  ┌───────────────────────────────┐ [row 8]                 │ [Live]   [Step]          │
│ [Algo]  │                               │ [row 7]                 │ [Pattern][Autom]         │
│ [Copy]  │  play surface, 16 × 8 pads    │   …                     │ [Settings][Effects]      │
│ [Paste] │  P8   P16  …            P128  │                         │ [Assign] [BPM]           │
│ [Delete]│  …                            │                         │ [Snapshot][Undo]         │
│ [Rec]   │  P1   P9   …            P121  │                         │ [-]      [+]             │
│ [Stop]  │                               │ [row 2]                 │      [Up]                │
│ [Play]  └───────────────────────────────┘ [row 1]                 │ [Left] [Down] [Right]    │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

The sketch shows grouping, not exact spacing. The play surface is slightly
left of centre. The navigation group takes about 15 % of the panel width. The
exact placement of the D-pad within that group isn't recorded yet.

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

| Group | Buttons (counting direction) | LEDs | Resistors |
|---|---|---|---|
| Left column | Play, Stop, Rec, Delete, Paste, Copy, Algo, Mute (bottom to top) | D1 … D8 | R201 … R208 |
| Top-left corner | 2ND | D52 | illegible |
| Top row ("track buttons") | 01 … 16 (left to right) | D9 … D24 | R109 … R224 (only the ends were read) |
| Top-right corner | ALL | D49 | R249 |
| Right column ("row buttons") | row 1 … row 8 (bottom to top), unlabelled | D25 … D32 | |

## Navigation buttons

Two columns of 7 plus a 4-button D-pad.

| Left column (bottom to top) | LED | Right column (bottom to top) | LED |
|---|---|---|---|
| − | D35 | + | D43 |
| Snapshot | D36 🟡 | Undo | D44 🟡 |
| Assign | D37 🟡 | BPM | D45 🟡 |
| Settings | D38 🟡 | Effects | D46 🟡 |
| Pattern | D39 🟡 | Autom | D47 🟡 |
| Live | D40 | Step | D48 |
| proA (Project A) | D50 | proB (Project B) | D51 |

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

Non-pad LEDs: D1–D52 (52). Pad LEDs: 128 RGB. All driven by HT16D35A chips on
SPI4.

## Cross-check with the manual

- **Matches:** 128 pads; 16 track buttons; 8 row buttons ("Hold a row
  button"); 2ND as a modifier; proA/proB; Live, Step, Autom, Pattern, BPM, Undo,
  Mute, Delete, Rec; the 8 encoders control the left screen and the menu encoder the right.
- **Naming difference:** the manual says "Hold 2ND + Press **fill**" to show the
  Assign mappings, and Math conditions refer to "the fill button". Either the
  button listed here as Assign also carries a "fill" label, or fill is a
  secondary function printed elsewhere. 🟡 Open.

## Open questions

1. Is "fill" printed on the Assign button, or somewhere else?
2. Are the border and navigation button LEDs single-colour or RGB?
3. Exact position of the D-pad within the navigation group (below the two
   columns, or beside them).
