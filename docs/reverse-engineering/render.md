# Ballz rendering: pixel level (Petz 4.exe)

How a pet frame becomes 8-bit pixels, from the point where every ball has screen data. Frame → per-ball screen x/y/z/radius is in `ballz_geometry.md`. LNZ text → `Linez` fields is in `lnz.md`.

Reference implementation: `python tools/render_ballz.py SCENE.json OUT.png` (or `--demo` → `gfx/debug/render_demo.png`). New labels are in `labels.csv`.

Conventions:
- All VAs are in `Petz 4.exe`.
- `/` is C division (truncates toward 0).
- `>>` is `sar`.
- `round()` is `RoundHalfAway` 0x00430D00: `_ftol` truncates, then ±1 if the dropped fraction is ≥ 0.5; 0 → 0.
- Doubles are x87 at MSVC's 53-bit precision, so JS doubles reproduce them (except 1-ulp `fsin`/`fcos`/`fpatan` differences, see TBD).

## 1. Pipeline

`XBallz::DisplayBallzFrame(port, rect, BallState*)` 0x0042E810 does the following:
1. `GetCartesianCoordinates` 0x0042BBF0 (geometry) produces the `BallFrameEx` `f`.
2. `ZOrder` 0x0042D9C0 sorts the balls and computes the Z shade.
3. For each ball in draw order:
   1. lines before the ball (`DrawAllLines` 0x0042E500 → `DoDrawLine` 0x0042FCA0 → `XDrawPort::XDrawLine(LineRenderBlock*)` 0x0043D800);
   2. the circle (`SetBallTextureInfo` 0x0042DDF0, then `XDrawPort::XFillCircleEx` 0x0043C8A0);
   3. paint balls (`DrawPaintBallz` 0x0042E240);
   4. the eye (`DrawEyeball` 0x0042F2D0);
   5. whiskers (`DrawAllWhiskers` 0x0042E5D0 → `XDrawWhiskerLine` 0x0043D170);
   6. lines after the ball.

All drawing is software, into an 8-bit bottom-up DIB `XDrawPort`. No GDI is involved unless the LNZ asks for render mode 1/2, which the shipped data never does.

## 2. Inputs (join points)

### 2.1 `BallFrameEx` (from `GetCartesianCoordinates`)

| Off | Type | Use |
|-----|------|-----|
| +0x000/+0x002 | s16 minX, minY | `origin = (rect.L - minX, rect.T - minY)` (0x0042E9BD). Ball screen centre = `rec.x + origin.x`, `rec.y + origin.y` |
| +0x12C | int | zRange = maxZ − minZ (0x0042C58C). Divisor of the Z shade; 0 disables shading |
| +0x144 | s16[512] | per-ball **radius** r. The circle rect is `centre ± r` (0x0042EBE4); r ≤ 0 means not drawn |
| +0x544 | ptr → 10-byte records | `s16 x, y, z; s8 r6, r7, r8, r9`. z: larger = farther. r6..r8 are per-ball rotation angles (256 per turn) used by `RotateBallPoint` 0x0042BB60 (eyelids, paint balls, rotating textures) |

### 2.2 `BallState` (arg 3)

| Off | Use |
|-----|-----|
| +0x04 | whisker tick: the number of `AdvanceToNextBallState(true)` 0x00459210 calls (one per script frame) since `BallState::Clear` (ballz_geometry.md §2.3) |
| +0x40..+0x4C | global rotation; `sRotatePoint(v, p40, p48, p44, p4C)` |
| +0x54 | HeadTrackParams |
| +0x60/+0x64 | eyelid tilt offset, eye 1 / eye 0 |
| +0x70/+0x74 | eyelid closure 0..100, eye 0 (`Linez+0x8A0`) / eye 1 (`+0x8A4`) |
| +0x78 | eye radius grow: always 0 (every store writes 0; dead) |
| +0x80/+0x84 | look offset |
| +0x88 | look mode: 0 iris follows the frame, 1 frame + look offset, 2 centred |
| +0xE4 | the state's stacked-sprite table (0x1C bytes: `pfvector<XTSmartPtr<XSprite>>` per ball + one `XTSmartPtr<XSprite>` at +0xC; ctor 0x00426850, deep-copied by `operator=` 0x00426970); each entry is drawn with `XSprite::DrawStacked` 0x00468690 (vslot 0x70) (port: `faithful/hold.js` stackedHook, `ballzStacked` / `ballzStacked1`) |
| +0xE8 | clip enable |
| +0xEC, +0x100 | clip depth: threshold = `+0x100 + +0xEC`. +0x100 is the reference z (MoveFrameRect 0x0042A4DF moves it by the pivot ball's z change), +0xEC a fixed bias the setter picks: −32000 (DoBasketClipping 0x00494AD7, the door's PreExit wait: never reached, so the clip runs after the loop and covers the whole pet), −20 / 0 (ExitPetDoor_bigWindow) (port: the brain's `clip_top` = +0xEC, `clip_bottom` = +0x100) |
| +0xF0..+0xFC | clip rect |

### 2.3 `Linez` (`XBallz+0x184`) fields read while drawing

Defaults and parsing are in lnz.md.

| Off | LNZ source | Use |
|-----|-----------|-----|
| +0x70 | head-ball count | stacked-sprite hook |
| +0x74[b] | body area (`[xxx Balls]`) | 14 = whisker ball, never drawn as a circle (0x0042EB68); head-part flag table `g_BodyAreaTable` 0x005998A0 `{name, isHead}` |
| +0x874 + 4i | `[Key Balls]` i = 0..9 | i=0: eye-order reference; i=1 (+0x878) and i=8 (+0x894): Z-shade reference pair; i=3..6 (+0x880..+0x88C): 4-ball chain. Bytes +0x89D (hasChin) / +0x89E (hasJaw) enable the chain: `XSpeciesInfo::ParseKeyBalls` 0x00466450 / 0x00466476 sets them from `[Key Balls]` (lnz.md §4.5); +0x89C hasTongue |
| +0x8A0/+0x8A4 | `[Eyes]` eye balls | DrawEyeball |
| +0x8A8/+0x8AC | `[Eyes]` irises | skipped by the main loop (0x0042EAF7), drawn by DrawEyeball |
| +0x8CC | `[Texture List]` | XTexture* table |
| +0x8DC + 20b | TextureInfo | +0 texture index (`[Ballz Info]` col 8), +4 byte rotate (default 1, `[No Texture Rotate]`), +0xC paint-ball count |
| +0x3220 | `[Draw Linez Before Ballz]` (1) | parse time only |
| +0x3224 | `[Circle Render Mode]` (0) | CRB+0 |
| +0x3228 | `[Line Render Mode]` (0) | LRB+0 |
| +0x3230 | `[Z Shade Slope]` (0) | ZOrder |
| +0x323C | `[Draw Small Balls]` (1) | geometry only |
| +0x35C0 | `[256 Eyelid Color]` (244) | eyelid |
| +0x35CC[b] | `[Omissions]` byte | ball replaced by a stacked sprite |
| +0x37D4 + 40i | `[Linez]` records | §8 |
| +0x87D4 + 40b | per-ball line list | +0 count, +4 u8 idx[32], +0x24 byte "has a draw-after line" |
| +0xD7D4[b] | `[Ballz Info]` col 1 colour | CRB+4 (Z-shaded) |
| +0xE7D4[b] | col 2 outline colour | CRB+8 |
| +0x1CA70[b] | col 4 fuzz (default 1) | CRB+0xC |
| +0x1DA70[b] | extra fuzz (`Linez::SetExtraFuzz` 0x00448AD0: petting, spraying) | added to the fuzz |
| +0xEFD4[b] | col 5 outline type (default 2) | CRB+0x1C |
| +0x10014 + 12w | `[Whiskers]` | +0 start, +4 end, +8 colour (the end ball's colour at load time) |
| +0x100D4 + 12b | per-ball whisker list | +0 count, +4 u8 idx[8] |

### 2.4 `XBallz` state (per pet, persists between frames; ctor 0x00428F30)

| Off | Field | Initial value |
|-----|-------|---------------|
| +0x9A20 | int order[512] | identity |
| +0xA220 | int zshade[512] | 0 |
| +0xAA20 | int zlast[512] | 9999 |
| +0x78E8 | byte force full sort | 1 |
| +0x9014 | byte drawn[512] | cleared per frame |
| +0x10DC | XTexture*[ball] | |
| +0x10E8 + 52b | rotating-texture state `{dx, dy, accX, accY, XIntRotation R}` | R the identity (256 on the diagonal), the rest 0: the ctor's loop 0x00429056..0x00429105 over the 512 records (run: `emu_tests.py ballzframe`). So the first frame scrolls by the whole rotation |
| +0x78E9 | byte individually recoloured | |
| +0x7AEC | colour-group override | |

## 3. Frame loop: `DisplayBallzFrame` 0x0042E810

1. Build a template `RenderBlock(Linez+0x3224)`: ctor 0x0042EF00 sets mode, colour 0xF4, outline 0xF4, 0, 0, 0, byte 0. Then +0x1C = −1 and +0x20..+0x3C = 0. Copy it once into the working CRB, which is reused for every ball.
2. Return if rect is empty.
3. If `bs+0xE8`, save the destination rect into a temporary port (§3.1).
4. Clear `bool lineDone[512]` and `XBallz+0x9014` (0x00407C80).
5. Call `ZOrder(f, +0x78E8 ? 0 : 4)`, then clear +0x78E8.
6. For `k` in 0..n−1, `b = order[k]`:
   1. **Head hook.** If area(b) is a head part: `count++`. On the first such ball call `headSprite->vfunc[0x70](port, 1)`; when `count == Linez+0x70` call it with 2. This draws hats etc. between head balls. It is counted before the skip tests.
   2. **Skips.** Skip inactive added balls (`XBallz+0x9CC[b-n] <= 0`) and the irises.
   3. **Omitted ball.** If `Linez+0x35CC[b]`, draw stacked sprite entry b (`vfunc 0x70 (port, 0)`) instead and skip.
   4. **Size and area.** `r = f+0x144[b]`; skip if `r <= 0` or area == 14.
   5. **Clip.** If `bs+0xE8` and not yet clipped and `rec.z < bs+0x100 + bs+0xEC`, call `Clip` once.
   6. **Rect.** `centre = rec.xy + origin`; `rect = (cx-r, cy-r, cx+r, cy+r)`.
   7. **Lines before.** If the line count of b is > 0, call `DrawAllLines(b)`.
   8. **Eye grow.** If eye and `bs+0x78`: rect grows by it on all four sides.
   9. **CRB fields.**
      - +4 colour: eye → `Linez+0xD7D4[b]` raw; else `shade(colour, zshade[b])` (§5).
      - +8 = `+0xE7D4[b]`.
      - +0xC = `+0x1CA70[b] + +0x1DA70[b]`.
      - +0x1C = `+0xEFD4[b]`.
   10. **Texture.** Call `SetBallTextureInfo(crb, …, b)` (§6.5). If `g_ShlGlobals+2` ("Very Fast Render"), CRB+0x10 = 0.
   11. **Fill.** `if XFillCircleEx(crb)`:
       - paint balls, if any (§7);
       - `DrawEyeball` if eye (§9);
       - `DrawAllWhiskers` if the whisker count > 0 (§10).
   12. **After.** `drawn[b] = 1`, even if the fill failed. Draw stacked sprite entry b on top, if any. If byte `Linez+0x87F8[40b]` and count > 0, call `DrawAllLines(b)` again.
7. After the loop: if `bs+0xE8` and never clipped, call `Clip`. Delete the temporary port.

### 3.1 Clip mode (`BallState+0xE8`)

1. **Save.** Allocate a temporary 8-bit port (`new(0xAC)`; `XInitPort({0,0,w,h},8,0,1,0)`; origin −L,−T). Copy the destination rect into it: `port.XCopyBits(temp, rect, rect, 0)`.
2. **`XBallz::Clip` 0x0042E710.** Four `temp.XCopyBits(port, R, R, 0)` calls restore the background outside the inner rect `(F0,F4,F8,FC)`. The bands are `{L,T,R,F4}`, `{L,FC,R,B}`, `{L,F4,F0,FC}` and `{F8,F4,R,FC}`.
3. **Effect.** Balls farther than the threshold get clipped to the inner rect (the pet is partly inside something); nearer balls do not.
4. **Port.** `render_ballz.render` / `render.js render` take `scene['clip']` = {threshold, fn}; `petsprite.ball_clip` builds it from the brain's `clip_on` / `clip_top` / `clip_bottom` / `clip_rect` (PetSprite `+0x32A0..+0x32B8` = the next BallState's `+0xE8..+0x100`), saving the stage port first; `render_ballz.clip_bands` gives the four bands cut to the draw rect (the save port's size). Users: the case's pet door (tools/petcase.py) and the Wicker Basket (tools/petbasket.py DoBasketClipping).

## 4. Draw order and Z shade: `XBallz::ZOrder(f, tol)` 0x0042D9C0

- **Reference depth.** Enabled if `K1 = Linez+0x878 ≥ 0`, `K8 = +0x894 ≥ 0` and `zRange ≠ 0`. Then `ref = (z[K8] + z[K1]) / 2`.
- **Sort.** Bubble sort of the **persistent** `order[0..n-1]`. Passes run `i = 0..n-2`, swapping `order[i], order[i+1]` iff `z[order[i+1]] − z[order[i]] > tol`, until a pass makes no swap. Result: far first.
  - tol = 4 normally. This is hysteresis: near-equal balls keep last frame's order.
  - tol = 0 after construction, `InitAddedBallz` 0x00429680 (which resets the order to identity), or `MorphAddedBallz` 0x00429D20.
- **Z shade** (only if the reference is enabled), for each active ball i:
  - `zr = z[i] − ref`.
  - If `|zr − zlast[i]| > 10`: `zshade[i] = clamp(round(double(zr*6) * D / zRange), −6, 6)`, `zlast[i] = zr`.
  - `D = [Z Shade Slope]*0.02 + 2.2` (doubles 0x00598310, 0x00598308).
  - Otherwise the old shade is kept. This is hysteresis 10.
- **Eyes.** Needs `Linez+0x874`, both eyes and `+0x880` all ≥ 0. With `pos[] = inverse(order)`, for e in (eye1 `+0x8A4`, eye0 `+0x8A0`): if `z[e] < z[K0]` and `pos[e] < pos[K0]`, swap their slots.
- **Chain** (bytes +0x89E and +0x89D). `arr = [K3, K6, K4, K5]`; for k = 1..3, j = 0..k−1: if `pos[arr[j]] > pos[arr[j+1]]`, swap the slots. This is not a full sort; keep the exact loop.

## 5. Palette, ramps, colour fix-ups

### 5.1 Runtime palette

The runtime palette is `g_PetzPalette` 0x0063ABB8, built by `XAbstractDraw::CreatePetzPalette` 0x00425A20 from `\Art\palette.bmp` (= `res/Petz_4/BMP/PALETTE.bmp`, Mac order: 0 white, 255 black). The fallback is `\Art\pal.out`. Fix-ups:
- 0 := black, 255 := white.
- 8, 9, 246, 247 := `GetSystemPaletteEntries` (Win 8-bit defaults (192,220,192), (166,202,240), (255,251,240), (160,160,164)).
- 243 := `GetSysColor(COLOR_HIGHLIGHT)`, 231 := `GetSysColor(COLOR_MENU)`.
- On a display with more than 8 bpp, also {8, 9, 229..243, 246, 247, 255} := `GetSysColor(0..19)`.

### 5.2 Ramps

Indices 10..149 are **14 ramps of 10**, light → dark: ramp `g = (c−10)/10`, shade `(c−10)%10`. Ramps 12 and 13 (130..149, green and blue: eye colours) are not monotonic. 0..9 and 150..255 are fixed colours.

**Shading** (0x0042ECCB, also DoDrawLine and DrawPaintBallz) is applied only to `10 ≤ c < 150`:
- `c' = clamp(c + shade, 10g+10, 10g+19)` (clamp 0x00430E10).
- Other colours are unchanged.
- This is the only "lighting": one flat index per ball. There is **no per-pixel shading** in any fill routine.

### 5.3 Colour fix-ups

- **LNZ parser** (`[Ballz Info]` 0x0044C0D5, `[Linez]` 0x0044D898, `[Paint Ballz]`): `0→244, 255→245, 8→248, 9→7`.
- **Draw routines** (every fill, `XDrawLine(LRB)`, `XRemapColor` 0x0043A9D0): `255→244, 0→245, 8→7, 9→248`. The pairs are **swapped** relative to the parser; this only matters for colours set at run time.
- After the draw fix-up the index goes through `sColorIndexTranslateTable` 0x0063B2B0.

### 5.4 Inverse table and translate table

**ITable** `sITable` 0x0063D534 (`CreateITable` 0x0043A720):
- Cell `i = (B>>4)<<8 | (G>>4)<<4 | R>>4`.
- Value = the palette entry j in 1..254 with the smallest squared RGB distance to (nibble·17). Ties go to the lowest j (strict `<`, start bound 0x30000).
- Then the 20 system entries 0..9 and 238..247 are stamped on their own cells; later entries win.

**Translate table:** `t[c] = sITable[cell(pal[c])]`, then `t[c] = c` for 10..149.
- With the default palette: 0→244, 245→246, 255→246, and a few more (see `build_translate_table`).
- Quirk: LNZ white (255 → 245) is drawn as 246 (system cream).
- Whiskers bypass both the fix-up and the table.

## 6. Circles

### 6.1 Port memory model

`XDrawPort` fields:

| Off | Field |
|-----|-------|
| +0x0C/+0x10 | origin ox, oy |
| +0x14/+0x18 | W, H |
| +0x1C | rb = (W+3)&~3 |
| +0x2C + 12k | per-port offset tables |
| vtbl +4 / +8 / +0x10 | GetBits / CloseBits / GetRowBytes |

Pixel (x, y) is at `(H−1−(y+oy))*rb + x+ox` (bottom-up DIB).
- Circle routines start at the circle's **bottom** row: `_calcInitOffset` 0x0043B1F0 `= (H − T − oy − d)*rb + L + ox`. So table row 0 is the bottom screen row.
- Spans are linear: a span that runs past a row end continues on the next memory row. A faithful port emulates flat memory.
- **The stage's draw port is larger than the window**: `XStage::InitStage` 0x004691F0 makes it 128 pixels (`_c_XStage_MaxBallSize` 0x00640E20) larger on every side, with origin (128, 128) (`DrawSprites` 0x0046983E). Whatever a pet does at "the port's edge" (a ball not entirely inside is dropped, line vertices are clamped, spans run into the next row) happens out of sight there: a pet at the window's edge is simply cut off. Port: `render_ballz.StagePort` = `render.js StagePort` (notes/render.md).

### 6.2 CircleRenderBlock (0x40 bytes; `operator=` 0x0044F060)

| Off | Field |
|-----|-------|
| +0x00 | mode: 0 software; 1 GDI `XFillSystemCircle(rect, +4, +8)` 0x00414670; 2 GDI (−1, 0xF4); else nothing |
| +0x04 | fill colour |
| +0x08 | outline colour (clip circles: < 0 → fill colour) |
| +0x0C | fuzz; clamped 0..7 **and written back** by XFillCircleEx |
| +0x10 | XTexture* or 0 |
| +0x14 | int add (`GetTextureOffset`) |
| +0x18 | byte: add only to texels < 10 |
| +0x1C | type (§6.4) |
| +0x20..+0x2C | rect L,T,R,B: **diameter d = R−L−1**, drawn in cols L..L+d−1, rows T..T+d−1 (0x0043B246) |
| +0x30 | `int*` texture scroll (x, y) in 1/128 of (d+fuzz) |
| +0x34 | angle (rotated circle) |
| +0x38 | cut = rows kept + 1 |
| +0x3C | `CircleRenderBlock*` clip circle (iris in eye, paint ball in ball) |

So a ball of radius r (rect `c ± r`) has diameter **2r − 1**, spanning `c−r .. c+r−2`. Its pixel centre is half a pixel up-left of c.

### 6.3 Circle tables (static, once per process)

`_initStaticCircleLookup` 0x0043A390 builds the tables. It is called from `_initCircleLookup` 0x0043A2C0, guarded by `sStaticCirclesInited` 0x0063D544, on the first `XInitPort(…, circles=true)`. Diameters d = 1..129 are concatenated: d owns rows `tbase(d) = d(d−1)/2 .. +d−1` (8385 rows).

**Exact indent** `ind0` (d = 1 → 0). For d = 2..129, `r = d*0.5`, `half = (d+1)/2`, and for i = 1..half:
```
dy = r − i;  nw = −sqrt(r*r − dy*dy);  x = (int)floor(nw + r)
if !(dy < 0):        // the middle row of odd d skips this
   F(t) = sqrt(r*r−t*t)*(t*0.5) + asin(t/r)*r*r*0.5            // 0x0043A6E0
   cov = (F((x+1)−r) − F(nw)) − dy
   while cov < 0.5: x++; cov = (F((x+1)−r) − F(x−r)) − dy
ind0[row i−1] = x
```
- Rows half..d−1 mirror rows (d−half−1)..0 (0x0043A5B1).
- No decision is within 9e−4 of the threshold, so any libm reproduces it.
- Examples: d=4 → [1,0,0,1]; d=8 → [2,1,0,0,0,0,1,2].

**Widths** `sCircleWidthMemory` 0x0063B458: `(d − 2*ind0) & 0xFF`. Widths are **never jittered**.

**Fuzz tables** `sCircleDeltaOffsetMemory[k]` 0x0063B250 (8 × `pfvector<char>`), k = 1..7. For d = 1..129, `lim = (d+1)/2 − 1`, for each row (ascending) and k = 1..7 in that order:
```
m = min(lim, k);   ind[k][row] = (char)(ind0[row] + (rand()>>2) % (m+1) − m/2)
```
- rand is called even when m = 0: exactly **58695 `rand()` calls**.
- Fuzz is therefore a sideways shift of whole rows, of at most ±k/2 (capped by the radius). It is fixed for the whole session: fur does not flicker.

**Per-port tables** (`_initCircleLookup`): `off[k][first row of d] = ind[k][row]`, and for later rows `(short)(rb + ind[k][j] − ind[k][j−1])`. Drawing walks `p += off[row]` (`getOffsetTable` 0x0043BEC0). Routines that overrun d rows read the next diameter's entries: keep the flat table, don't clamp.

### 6.4 `XFillCircleEx` 0x0043C8A0 and the fill routines

1. If `R−L ≤ 1`, return false.
2. Clamp the fuzz to 0..7 (stored back).
3. If `(R−L) + fuzz − 1 > 127`: `s = 128 − fuzz`, rect = `(cx−s/2, cy−s/2, +s, +s)` with `cx = (L+R)/2`, `cy = (T+B)/2` (stored back).
4. If there is no clip CRB and the rect is not entirely inside the port (`L < −ox || R > W−ox || T < −oy || B > H−oy`), **return false: nothing is drawn**.
5. Mode 1/2 → GDI ellipse; any other non-zero mode → false.
6. If there is a clip CRB, call `XDrawClipCircle`. Otherwise dispatch on type (table 0x0043CAF4, index type+4):

| type | routine |
|------|---------|
| −4 | `XFillRotatedCircle` (first `angle = NormalizeAngle(0x80 − angle)`, stored back) |
| −3 | `XDrawHackSpecular` |
| −2, 0 | `XFillEmbossCircle` |
| −1 | `XFillNormalCircle` |
| ≥ 1 or ≤ −5 | `XFillOutlineCircle` |

`NormalizeAngle` 0x0046BC80: `if a < −128: a += ((127−a)>>8)<<8; if a > 128: a −= ((a+127)>>8)<<8`.

Per row j (bottom → top), `w = width[j]`, `p` = row start (jittered).

- **Normal** (−1, 0x0043B230): `w` pixels of colour, or `w` texels.
- **Emboss** (0x0043B440):
  - Type 0: `p[0] = outline`, then `w−1` fill at p+1 (texels from src+0, i.e. shifted).
  - Type −2: `w−1` fill at p, then `p[w−1] = outline` (also written when w = 0, i.e. at p−1).
- **Outline** (0x0043B7C0), `t = type − 1`:
  - `d ≤ 2t`: every row is outline colour.
  - `t ≤ 0` (type 1): `p[0] = outline`, `max(w−2,0)` fill, `p[w−1] = outline`. That gives 1-px sides and **no top/bottom caps**. Textured variant: texels from src+1, and a 1-wide row gets 2 pixels.
  - `t > 0`: inner diameter `di = d − 2t`. Rows with `t < d−j ≤ d−t` are inner rows `ii = 0..di−1`; the other rows are all outline. For an inner row:
    ```
    diff = w − width[tbase(di)+ii]
    lw = clamp(ind[k][tbase(di)+ii] − ind[k][tbase(d)+j] + t, 1, diff)     // 1 first, then diff
    rw = diff − lw;  outline×lw | fill/texels×width_inner | outline×rw
    ```
    The inner and outer rows have independent jitter, so a fuzzy ball's outline thickness varies per row.
- **Rotated** (−4, 0x0043AD50; flat colour only; used for eyelids):
  - `h = cut − 1`; if `h < 1`, return false. `a` is the stored angle.
  - If `|a| < 3` or `h ≥ d`: fill the bottom h rows (h may exceed d).
  - Else if `|a| > 125`: fill the top h rows.
  - Else:
    ```
    x = NormalizeAngle(a+0x40) * 2π * (1/256);  slope = −tan(x);  r = d*0.5;  m = −(h − r)
    B = (((m*sin(x) − r)*slope) + −(m*cos(x))) + r
    per row: c = round(B)
      if 0 < a ≤ 0x80: c > d → nothing; c < 0 → whole row; else fill [max(c, ind_j), ind_j + w)
      otherwise:       c < 0 → nothing; c > d → whole row; else fill [ind_j, ind_j + min(w, c − ind_j))
      B += slope
    ```
    c and `ind_j` are measured from L.
- **HackSpecular** (−3, 0x0043C700):
  1. Fill a local CRB (colour 0xF4, fuzz 0, type −1) over the rect.
  2. With MSVC magic divisions on `w = R−L` (current): `q = w/−10`: L,T,R,B += q; `q = w/−5`: L−=q, T−=q, R+=q, B+=q.
  3. Then for colours 27, 20, 19, 17, 14, 12, 10: `q = w/−12`: all += q; `q = w/−6`: L−=q, T−=q, R+=q, B+=q; draw if `B−T > 1`.

  The result is a black ball with a highlight drifting up-left.
- **Clip** (0x0043BEF0): draws A only inside B = A.clip.
  - B's interior is shrunk by `tB = max(B.type−1, 0)`. Rows are skipped at the top (`B.T+tB − A.T`) and bottom (`A.B − (B.B−tB)`). Reject if there is no overlap.
  - B's row pointer is advanced `B.B − A.B − rowsEnd + d` rows.
  - Per row: `rel = (B.left+tB) − A.left` (jittered starts). The span is `[max(rel,0), …)` with length `rel > 0 ? min(wA−rel, wB−2tB) : min(wA, wB−2tB+rel)`.
  - Then: texels; or, without a texture and with (`d ≤ 2t` or type −1), a solid fill (type −1 ? fill : outline); else the outline-circle logic clipped to the span.
  - There is no `t ≤ 0` special case here.

### 6.5 Textures

- **Parse** (`Linez::ParseTexture` 0x00448B30): `[Texture List]` `file t [w [,] h]`.
  - `remap = t > 0` (XTexture+0x11C).
  - `ramp = t > 1 ? (10≤t<150 ? (t−10)/10 : 0) : −1` (+0x120).
  - w, h default 256.
  - Shipped LNZs use t = 1.
- **Memory orientation.** XTexture memory is a bottom-up DIB like the port: `Filmstrip::DrawFilmstripImage` 0x004405A2..0x0044060D addresses the destination through the XAbstractDraw vslots (GetBits 4, GetBounds 0xC, GetRowBytes 0x10, GetOrigin 0x14) as `bits + rb*(H − oy − bottom) + left + ox` whatever the port is, and InitAndTile draws its tiles at top-down rects from (0,0). So memory row 0 is the bottom row of the tiled image, and `_initTextureDrawing`'s row `y` (counted from memory row 0, walking up with the circle) shows the image upright. A partial last tile is cut at the right and bottom.
- **Load** (8-bit DIB loader 0x00442640): pixel p is kept if p ∉ {0,255} and the BMP colour p == game colour p; otherwise it becomes `sITable[colour]`. Shipped textures pass unchanged.
- **Tile** (`XTiled::InitAndTile` 0x0046D180): the image is repeated from (0,0) over w×h. The wrap steps +0x17C/+0x180 are `n = w/imgW; (n ≥ 2 && n*imgW == w) ? imgW*(n/2) : w/2`, and the same for y.
- **`SetRemap(c)`** 0x0046DB50: called only for 10 ≤ c < 150 by SetBallTextureInfo, DoDrawLine and DrawPaintBallz. It sets `shade = (c−10)%10` (+0x13C) and `cramp = remap ? (c−10)/10 : 0` (+0x140).
- **`GetBits`** 0x0046DC00 / `CreateRemap` 0x0046DE00: one remapped copy per shade, cached by shade only. For each texel v in 10..149, with `s = (v−10)%10`:
  - t == 1: `v' = REMAP_A[shade][s] + 10` (0x006218E0).
  - Otherwise: `v' = REMAP_B[shade][s]` (0x00621944), plus `10*((v−10)/10)+10` if the texel's ramp ≠ the texture's ramp.
- **CRB fields:** +0x14 = `GetTextureOffset` 0x0042E200 = `(cramp+1)*10 − (ramp < 0 ? 10 : 0)`; +0x18 = `ramp ≥ 0`.
- **Texel rule** (every routine): `if flag { v < 10 ? v+add : v } else if add: v+add` (byte wrap).
  - For t == 1 this gives `10 + 10*cramp + REMAP_A[shade][texShade]`: the texture's light/dark pattern recoloured into the ball's ramp around its shade.
  - Quirk: with flag 0, **every** texel gets the add.
- **Source window** (`_initTextureDrawing` 0x00439F10):
  1. `dd = fuzz + d`; `x = (texW − dd)/2`, `y = (texH − dd)/2`.
  2. If the scroll pointer is set and non-zero: `x += sx*dd/128`, `y += sy*dd/128`.
  3. Wrap: `while x < 0: x += tileW` (once at least), `while x+dd > texW: x −= tileW`, and the same for y.
  4. If it wrapped, write the scroll back as `((x−x0)<<7)/dd`, `((y−y0)<<7)/dd`.

  The source walks with the **same jittered `off[]`** (+ `texRb − portRb`), so the texture is glued to the screen-space circle including the fur jitter.
- **`SetBallTextureInfo`** 0x0042DDF0:
  - If there is no texture or the colour ∉ [10,150): +0x10/+0x14/+0x18 = 0, and **+0x30 is left as is**.
  - Else: SetRemap and the fields above.
  - If the rotate byte is 0: +0x30 = 0.
  - Else (rotating texture):
    1. `R` = XIntRotation (256 = 1.0) whose rows are `RotateBallPoint` of the unit axes.
    2. `M = old^T·R` (`TransposeTimes` 0x0042E080, /256 truncated).
    3. `dx = round(atan2(M[2][0], M[2][2])*256/2π)`, `dy = round(atan2(M[2][1], M[2][2])*256/2π)` (0 when both arguments are 0).
    4. `acc += (dx, dy)`; `old = R`; +0x30 = &acc.

  The texture thus scrolls as the ball turns.

## 7. Paint balls: `DrawPaintBallz` 0x0042E240

`PaintBallInfo` (0x90 bytes, `Parse` 0x0044EDB0): `pct, dx, dy, dz, colour, outline, fuzz, type, group, texture[, front=1]`.
- Colours get the LNZ fix-up.
- Type ∈ {−1, −4, −3} → outline −1.
- The direction is normalised.
- The paint ball has its own CRB at +0x4C, `RenderBlock(0)`: always software.

`DrawPaintBallz(port, b, crb, …)`: `diam = crb.R − crb.L − 1`; return if `diam < 4`. For each paint ball, **last entry first**:
1. `Update(diam)` 0x0044F1C0. If diam changed: `size = pct*diam/100`; own rect `{0,0,size+1,size+1}`; `r = diam/2`; `off = round(r*dir/|dir|)`. Always: scroll pointer = own, texture = 0, colour = +0x38.
2. Rotate `v = off` like `RotateBallPoint`: the ball's r7, r8, r6; head rotation if `IsAHeadBall`; then global.
3. Colour: group override (`group ≥ 0 && XBallz+0x7AEC[group] ≥ 0`), then `shade(colour, zshade[b])` (the **parent's** shade).
4. Texture index ≥ 0 → `Linez+0x8CC[idx]`, set up as for balls. If both scroll pointers are set, `scroll += parent (dx, dy)`.
5. `CalcBounds` 0x0044F450:
   - If front: `v.z ≥ 0` → not drawn; `s = size*min(r, −v.z)/r`; `s ≤ 1` → not drawn; rect `{0,0,s+1,s+1}`.
   - Centre the rect on the parent rect centre (`(L+R)/2`).
   - If `v.z > 0`: `(x,y) = (0,0)` → not drawn; else offset `round(x*(r+v.z)/sqrt(x²+y²))`, likewise for y (pushed outside the rim).
   - Else offset `(v.x, v.y)`.
   - The rect is the record's own (+0x6C) and stays: a paint ball without front is centred from its place in the last
     frame, truncating toward 0, so it may lie a pixel off (OB-530). It outlasts a change of clothes.
6. `DrawIt` 0x0044F6B0: clip = parent CRB, `XFillCircleEx`, clip = 0.

## 8. Lines

### 8.1 LNZ record

`[Linez]` record `LinezInfo` (0x28 bytes at `Linez+0x37D4`; parser 0x0044D600; lnz.md §4.12):

| Off | Field | Default |
|-----|-------|---------|
| +0 | start | |
| +4 | end | |
| +8 | fuzz | 0 |
| +0xC | start thickness % | `[Default Linez Thickness]` 100 |
| +0x10 | end thickness % | 100 |
| +0x14 | colour (−1 = ball colour) | −1 |
| +0x18 | left outline colour (−1 = fill colour) | 244 |
| +0x1C | right outline colour | 244 |
| +0x20 | outline mode | −1 if both outline colours are −1, else 0 |
| +0x24 | byte "after" | `[Draw Linez Before Ballz] == 0` |

`AddLineSpec` 0x0044D930 appends the index (**u8**) to both balls' lists and sets the list's +0x24 flag for "after" lines.

### 8.2 Order (`DrawAllLines` 0x0042E500)

`DrawAllLines` returns at once if `g_ShlGlobals+3` or `XBallz+0x9C8`. It walks the ball's list **last to first**:
- It skips lines already drawn this frame.
- An "after" line is skipped unless both of its balls have `drawn` set.
- Otherwise it calls `DoDrawLine` and marks the line done, drawn or not.

Net effect:
- A normal line is drawn right before the first-drawn of its two balls, so it lies behind both.
- An "after" line is drawn right after the second, so it lies on top.

### 8.3 `DoDrawLine` 0x0042FCA0 → LineRenderBlock (0x3C)

| Off | Field |
|-----|-------|
| +0 | mode `[Line Render Mode]` |
| +4 | colour |
| +8 | left |
| +0xC | fuzz |
| +0x10 | XTexture* |
| +0x14 | tex add |
| +0x18 | tex flag |
| +0x1C/+0x20 | p1 |
| +0x24/+0x28 | p2 |
| +0x2C/+0x30 | w1, w2 |
| +0x34 | right |
| +0x38 | outline mode |

- **Rejections.** Nothing is drawn if a ball is an inactive added ball, is omitted, has `size ≤ 0`, or if `p1 == p2`.
- **Points.** `p = rec.xy + origin − 1`: lines sit **one pixel up-left** of ball centres.
- **Width.** `w = min(2*size − 1, 127) * thick% / 100`. If both widths are < 1, reject; otherwise each is at least 1.
- **Shade.** `s = (zshade[end] + zshade[start]) / 2`.
- **Colour.**
  - If the line colour is ≥ 0 and neither ball is recoloured (`XBallz+0x78E9`): `shade(colour, s)`, no texture.
  - Otherwise use ball B = start if the colour is −1, else end: `shade(colour[B], s)`. If B has a texture and the result is in 10..149: `SetRemap`, then +0x10/+0x14/+0x18 as for circles.
  - `g_ShlGlobals+2` kills the texture.

### 8.4 `XDrawLine(LineRenderBlock*)` 0x0043D800

1. **Fuzz.** `fuzz = clamp(fuzz, 0, 7)` (written back).
2. **Quad.**
   - `dx = x1−x2`, `dy = y2−y1`, `L2 = 2*sqrt(dx²+dy²)`.
   - `rxi = round((wi−1)*dx/L2)`, `ryi = round((wi−1)*dy/L2)`.
   - `v0 = p1 − (ry1, rx1)`, `v1 = p1 + (ry1, rx1)`, `v2 = p2 + (ry2, rx2)`, `v3 = p2 − (ry2, rx2)`.
3. **Vertices are clamped, not clipped.** x ∈ `[fuzz/2 − ox, W − ox − 1 − (fuzz − fuzz/2)]`, y ∈ `[−oy, H − oy − 1]`.
4. **`Vertex4List::CalcBounds` 0x0043D440.** `left = minx − fuzz/2`, `top = miny`, `width = maxx−minx+fuzz+1`, `height = maxy−miny+1`. Nothing is drawn if both extents are 0.
5. **Render mode.** 1 → GDI `XFill4SystemPoly(colour, left)` 0x00414400; 2 → (−1, 0xF4); other non-zero values → nothing.
6. **`CalcOffsetTable` 0x0043D510.**
   - Rows start at `xl = 0x7FFF`, `xr = −0x8000`.
   - The edges v3→v2, v2→v1, v1→v0, v0→v3 are walked with Bresenham (§8.5), each point doing `xl = min`, `xr = max` (0x0043D7D0).
   - `s_vinfo` grows to `max(height, 2*size)`.
7. **Line fuzz** (fuzz > 0):
   - `s_fuzzTables[fuzz]` 0x0063B3C8 is a **process-lifetime** `pfvector<int>`. If it is shorter than height, it is extended to `s_vinfo.size` with `(rand()>>2) % (fuzz+1) − fuzz/2` per new row.
   - Each row r (from the bbox top) is shifted: `xl[r] += T[r]`, `xr[r] += T[r]`.
   - So every line of a given fuzz shows the same jag pattern, and rand is consumed only when a taller line than any before appears.
   - Nothing resets `s_vinfo` or `s_fuzzTables` (the only references: the static ctors 0x0043D330 / 0x0043D3B0 and `CalcOffsetTable`), so every XBallz shares them: a second pet, or a pet put away and made again (a new XBallz), does not refill them. The port keeps one set per session (`render_ballz.line_statics` / `render.js lineStatics`, in `Oberon.statics` or a lone SceneRun's `.statics`), set on each PetSprite's drawer; a lone `PetDrawer` (tools/draw_pet.py) keeps its own.
8. **Colours.** `base = T8[fix(colour)]`; left/right = `T8[fix(c)]` if `c ≥ 0`, else base.
9. **Rows.** With `n = xr−xl+1`:
   - outline −1 or 1: n × base (or texels);
   - outline 0: if `n > 2`, left at xl, base/texels, right at xr; else n × left;
   - any other mode: nothing.
10. **Texels.** The texture is centred on the bbox: column `(tw−width)/2 + x`, memory row `(th−height)/2 + (height−1−r)`. Same add rule as circles. If the bbox is bigger than the texture: "Polygon too big for given texture", nothing is drawn.
11. **Outline 1.** After the fill, draw 1-px Bresenham edges v0→v3 in the left colour and v1→v2 in the right colour.

### 8.5 Bresenham (0x0043CF90 and the edge walk)

- Steps are ±1 (+1 if the delta ≥ 0).
- The line is x-major iff `2|dx| > 2|dy|`.
- `d0 = 2|minor| − |major|`. When `d ≥ 0`: step the minor axis and `d −= 2|major|`. Then step the major axis and `d += 2|minor|`.
- Both ends are plotted.

## 9. Eyes: `DrawEyeball(port, f, bs, eye, crb, r, centre)` 0x0042F2D0

1. **Iris and lid.** `iris = eye == +0x8A4 ? +0x8AC : +0x8A8`; `lid = clamp(eye == +0x8A4 ? bs+0x74 : bs+0x70, 0, 100)`.
2. **Iris offset.** `(dx,dy) = rec[iris].xy − rec[eye].xy`.
   - Look mode 1 adds `bs+0x80/+0x84`; mode 2 zeroes the offset.
   - If `d = sqrt(dx²+dy²) > r`, scale by `r/d` with **truncation**.
3. **Iris CRB.** A fresh template with:
   - type, colour (**unshaded**) and outline of the iris ball;
   - fuzz `+0x1CA70[iris]` **only** (no extra fuzz);
   - rect `(cx+dx, cy+dy) ± f+0x144[iris]`;
   - **clip = the eye CRB**.
4. **No lid.** If `lid == 0`, fill the iris and stop.
5. **Eyelid frame.** `up = avg(Rot(eye1,(0,256,0)), Rot(eye0,…))`, `right = avg(… (256,0,0))` (0x00430DC0, /2 truncated). With `A(y,x) = round(atan2(y,x)*256/2π)` (0 if both are 0), `tilt4 = 4*A(up.z, round(sqrt(up.x²+up.y²)))` and `w = |tilt4|`:
   - `w ≤ 64`: `angle = −A(up.x, up.y)`;
   - `w ≥ 192`: `angle = A(right.y, right.x)`;
   - else `angle = (A(right.y,right.x)*w − (256−w)*A(up.x,up.y)) / 256`.
6. **Lid tilt.** `lo = (eye1 ? bs+0x60 : −bs+0x64) * (100−lid) / 100`.
   - If `|lo| > 9`: `angle += lo`.
   - Else: `t = A(right.z, round(sqrt(right.x²+right.y²)))`; `adj = ((lo>0 ? t : −t) + 27)*lo/27 − t/3`; `angle += adj`.
   - If `adj > 0`: `lid = round((|3*adj|*(100−lid)² * 1.5625e−6f + 1.0) * lid)` (float32 constant 0x00598320).
7. **Lid height.** `lid2 = clamp(lid + (100−lid)*tilt4/256, 1, 100)`; `angle = NormalizeAngle(angle)`; `h = (eye.B − eye.T)*lid2/100`.
8. **Push the iris below the lid.** `θ = angle*2π/256`; `D = −((h − r) − dy*cos θ + dx*sin θ)`. If `D < 0`, the iris rect moves by `(round(D*sin θ), round(−D*cos θ))`.
9. **Fill the iris.**
10. **Eyelid.** Same CRB with rect = eye rect, colour `Linez+0x35C0`, outline 0xF4, fuzz 0, no clip, type −4, angle, `cut = h` → `XFillRotatedCircle` with `0x80 − angle`.

`CalcEyeDir` 0x0042F120 has no caller in the exe, so it is not part of drawing.

## 10. Whiskers

`DrawAllWhiskers` 0x0042E5D0 walks the ball's whisker list last to first and builds a WhiskerRenderBlock:

| Off | Field |
|-----|-------|
| +0 | tick = `bs+4` |
| +4/+8 | p1 = pos[ball] + origin (**no −1**) |
| +0xC/+0x10 | p2 = pos[end] + origin |
| +0x14 | colour (whisker +8: the end ball's LNZ colour, **unshaded, written raw**: no fix-up, no translate) |

`XDrawWhiskerLine` 0x0043D170:
1. If p1 == p2, return.
2. If `tick % 6 == 0`, there is exactly one `rand()`:
   - `k = ((rand()>>2) % 6) − 3`;
   - `dx = x1−x2`, `dy = y2−y1`, `L2 = 2*sqrt(dx²+dy²)`;
   - `x2 += round(dy*k/L2)`, `y2 += round(dx*k/L2)`: a perpendicular twitch of up to 1.5 px.
3. `XDrawLine(p1, p2, colour)` 0x0043CF90. If either end is off-port, the whole whisker is skipped. Otherwise it is a 1-px Bresenham line.

## 11. RNG

- **The only RNG is MSVCRT `rand`** (IAT 0x0059741C): `holdrand = holdrand*214013 + 2531011; return (holdrand>>16) & 0x7FFF`.
  - The state is per thread (`_getptd()`, initial value 1). All drawing runs on the UI thread, so it shares one stream with the game logic (about 90 call sites).
  - The game nearly always uses `rand()>>2`: `rand2(lo,hi)` 0x0046C0E0 `= lo + (rand()>>2) % (hi−lo+1)`, but `hi <= lo` returns `lo` **without calling `rand()`** (verified under emulation, emulation.md); `randNonInclusive2` 0x0046C110.
- **Seeds.** `srand(timeGetTime()/17)` in `InitMath` 0x0046BAB0 and `Randomize` 0x0046BA90. `LinezCache` re-seeds with the per-pet seed for LNZ variation parsing, then calls `Randomize` again. `XSex::DoMixSpot` also seeds.
- **Rendering consumers:**
  1. the static circle fuzz tables (58695 calls, once);
  2. the line fuzz tables (lazy extension);
  3. the whisker twitch (one call per whisker per frame when `tick % 6 == 0`).
- **Bit-exactness.** The original's fur pattern depends on the launch time, so no single "correct" pattern exists. The port must reproduce the algorithm and the call order with one global `MsvcRand`. The reference tool seeds it with `scene.seed` (default 1) and builds the circle tables first.

## 12. Quirks the faithful port must reproduce

- **Circle geometry.**
  - The diameter is `R−L−1` = 2r−1, and drawing starts at the bottom row.
  - A circle not entirely inside the port is **not drawn at all**, unless it has a clip CRB.
  - Sizes above 127−fuzz are clamped, and the rect is rewritten.
- **Fuzz.**
  - Fur is a session-constant random sideways shift per (diameter, row, fuzz); widths stay those of the exact circle.
  - Outline thickness jitters because inner and outer rows have independent shifts.
  - Type 1 outlines have no top/bottom caps.
- **Outline types and colours.**
  - Outline type 0/−2 is a one-sided 1-px edge (emboss).
  - The parser and the drawer use swapped colour fix-up pairs.
  - LNZ white (255) is drawn as 246.
  - Whiskers are written raw.
- **Hysteresis and state.**
  - Draw order is a persistent bubble sort with hysteresis 4 (0 after a reset).
  - Z shade is updated only when the depth moves more than 10.
  - Eyes are forced in front of key ball 0, and the 4-ball chain gets a partial reorder.
- **Colour use.**
  - Eyes and irises are not Z-shaded.
  - Paint balls use the parent's shade.
  - A fixed-colour line touching a recoloured ball takes the END ball's colour.
- **Lines.**
  - Lines are offset (−1,−1); whiskers are not.
  - Thick-line vertices are clamped into the port: a line reaching more than 128 pixels out of the window bends [ORIG-BUG OB-311].
  - Line fuzz tables are shared by all lines of the same fuzz for the whole process.
  - Outline mode 0 colours only the first and last pixel of each scanline, so near-horizontal lines get dotted edges and 1–2-px rows are all outline colour.
  - Line indices in the per-ball lists are bytes.
- **CRB side effects.**
  - The ball's `drawn` flag is set even when its fill fails.
  - `XFillCircleEx` mutates the CRB.
  - A ball without a texture leaves the CRB scroll pointer untouched.
- **Textures.** With flag 0 and a non-zero offset, the add applies to every texel (byte wrap).
- **Rounding.** All rounding is half-away-from-zero, except the iris clamp, which truncates.

## 13. TBD

- **Runtime palette entries.** The machine-dependent entries (8, 9, 229..243, 246, 247, 255) need checking against the original's display mode. The tool uses the Win9x 8-bit defaults (PORT).
- ~~Texture orientation~~: bottom-up, as the port has it (§6.5 Memory orientation).
- ~~Rotating-texture start state~~: 0 (calloc'd XBallz, §2.4).
- ~~BallState fields~~ `+4`, `+0xE4`, `+0xEC/+0x100`: §2.2.
- ~~Linez bytes~~: `+0x89D/+0x89E` are hasChin / hasJaw (§2.3). `+0x87F9` (byte +0x25 of a per-ball line list) is only ever written 0 (`Linez::AddLineSpec` 0x0044D9A7 / 0x0044D9B5, `RemoveXtraBallz` 0x0044D324) and never read: unused.
- **Unused data.** `s_ITableRamp` 0x0063B438 is not on the ballz path. `XFurInfo` (Linez+0x3214, lnz.md §4.22) is not read on the draw path: its readers are Linez (IsBallPartOf, SetValid, Copy, StreamOut), XPhenotype and XSex (genetics), and its load-time `Init` 0x00445F00 (FixupBalls / FixupPaintBalls, tools/xsex.py fur_init) writes only XFurInfo's own tables.
- **GDI paths.** Render modes 1/2 (`XFillSystemCircle` 0x00414670, `XFill4SystemPoly` 0x00414400) are not emulated; shipped data uses 0.
- **x87 maths.** `fsin`/`fcos`/`fpatan` may differ from JS `Math` by 1 ulp: tools/x87.py = faithful/x87.js give the x87's; the sites still on fdlibm / `Math` are the drawing code's (tools/ballz_pose.py) and tools/locomote.py's tables. This only matters when a value lands exactly on a .5 rounding edge (eyelid angle, texture scroll, InitMath tables).
- **Out-of-texture reads.** Reads past the texture memory (large fuzz near the edge) are undefined in the original; the tool reads 0.
- **Verification.** Whole pictures of the running original agree pixel for pixel over sessions of up to 3000 frames (every 25th or 50th; 8-bit draw buffer). Whole frames (`DisplayBallzFrame` and everything below it, on objects built in memory) are compared under Unicorn: `tools/emu_tests.py ballzframe`. Not covered there: the clip mode, stacked sprites, GDI modes, clothes.
