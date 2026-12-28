# Filmstrips (FLH/FLM), palette and 2D blitting

All 2D art in Petz 4 (scene props, toys, clothing icons, adoption centre, supply case, hearts,
holes, footprints, backgrounds once loaded) is a `Filmstrip`: an 8-bit palettized multi-frame
image. Verified by disassembly of `Petz 4.exe`; addresses are VAs.

Tools: `tools/filmstrip.py` (decoder, writes `gfx/filmstrip/<NAME>/`), `tools/palette.py`
(palette + inverse table, writes `gfx/palette/`), `tools/area.py` (scene backgrounds),
`tools/contact_sheet.py NAME` (debug sheet), `tools/dlldis.py` (disassemble DLL code with the
exe's ordinal imports named).

## Where they live

| Source | Count | Examples |
|--------|-------|----------|
| `Petz 4 Rez.dll` | 22 | `ADPT*` adoption centre, `CASE*` supply case, `HART` pregnancy heart, `HOLE*`, `FOOT_*` footprints |
| `Area/*.env` | 39 | `FAMILYROOM_FIRE`, `KITCHEN_CABINETA`, `ICONS` (Editor) |
| `Toyz/*.toy` | 327 | `<TOY>` + `<TOY>_AWAY` (toy-case shelf image) per toy, extra strips for sub-items (`TREA_B1`) |
| `Clothes/*.clo` | 202 | `CLOT_<x>` + `CLOT_<x>_AWAY` (133 of 168 clothes) |
| `Catz/Bunny.cat`, `Dogz/Pig.dog` | 8 | `ADPTICON_*`, `CASEICON_*` for the extra breeds |

598 filmstrips, 16 478 frames; every one decodes with no size mismatch.

Name resolution: code asks for a path such as `\Art\Sprites\Area\FamilyRoom\FamilyRoom_Fire.flm`.
`XMemory::XFindNamedResource` (0x00417010) splits it into **type = extension** and **name = file
name without extension** and calls `FindResourceA` on the caller's library list, then the exe,
then the Rez DLLs (`g_ShlGlobals+0x4A0/+0x4B0/+0x4A4`), so the file becomes resource
`FLM FAMILYROOM_FIRE` (Windows upper-cases resource names). If the resource is missing the
loader falls back to a real file (`XReallyLoadFromFile`, log "Resource loaded from external file").

## Loading

- `Filmstrip::Filmstrip(XLibraryList const*)` 0x0043F280: `+0x04` library list, `+0x0C` header
  object, `+0x10` numFrames, `+0x14` frame Stack (sequencer), `+0x18` started flag,
  `+0x1A` current frame (s16, -1), `+0x1C` current comment, `+0x124` bits per pixel (8),
  `+0x128` = -1. Two vtables (`XDownload` base at +0, `XAbstractDraw` at +8).
- `Filmstrip::LoadFilmstrip(name)` 0x0043F580 -> `FilmstripHeader_Get` 0x0043EC40:
  `ReplaceExtension(name, ".flh")`; a global cache of headers (array 0x0063D560, count
  0x0063D564, capacity 0x0063D568) is searched by `_stricmp` on the stored name; on a miss a
  0x30-byte header object (an `XMemory` holding the FLH, `+0x20` FLM `XMemory` (lazy),
  `+0x24` name, `+0x2A` in-cache flag, `+0x2C` refcount) is created and loaded. Released by
  0x0043F4B0 when the refcount drops to 0.
- `Filmstrip::GetBits(frame)` 0x0043FEE0 loads the FLM lazily on first use (whole file),
  then returns `flm + frame.offset`.
- `Filmstrip::LoadBMPFilmstrip(path, int maxCheck, bool force8)` 0x00441A90: `.jpg/.jpeg` ->
  0x004437F0 (JPEG, wallpapers); otherwise the BMP is read and 0x00442640 builds a one-frame
  filmstrip (header built by 0x0043F130, bounds = (0,0,w,h)). See *BMP remap* below.

## FLH (header)

| Off | Type | Field | Reader |
|-----|------|-------|--------|
| 0x00 | u32 | version, always 0x65 (101); not checked | |
| 0x04 | s16 | numFrames | LoadFilmstrip -> `+0x10` |
| 0x06 | s16 | maxWidth | `GetMaxBounds` 0x0043F8A0 = (0,0,maxW,maxH) |
| 0x08 | s16 | maxHeight | |
| 0x0A | u16 | 0 (padding) | |
| 0x0C | frame[numFrames] | 40 (0x28) bytes each | |

Frame record (at `0x0C + 0x28*i`):

| Off | Type | Field | Reader |
|-----|------|-------|--------|
| +0x00 | s16 l,t,r,b | bounds: where the frame is drawn, in the strip's canvas | `GetBounds` 0x0043F770 |
| +0x08 | s16 l,t,r,b | placement bounds = the source canvas, constant per strip: (0,0,256,256) toys/clothes, (0,0,1024,768) scene props, (0,0,400,350) HART | `GetPlacementBounds` 0x0043F830 |
| +0x10 | char[16] | comment = group name ("HartA", "DroppedA", "BurnB"...), NUL-terminated | `GetComment` 0x0043F9C0, `GetCommentIndex` 0x0043F8F0 |
| +0x20 | u32 | flags: bit0 = last frame of the strip, bit1 = first frame of a group (has a comment), bit2 = last frame of a group | `GetFlags` 0x0043F7E0, `GetCommentCount` 0x0043FA30 |
| +0x24 | u32 | byte offset of the pixels in the FLM | `GetBits` 0x0043FEE0 |

The flag semantics hold for all 16 478 frames (one exception: Editor `ICONS` frame 0 has bit1
without a comment). Several frames may share an offset (still frames, start/end of loops).

**Groups.** `GetCommentIndex(name)` = first frame whose comment `strcmp`s equal (exact case).
`GetCommentCount(i)` = `j - i + 1` for the first `j >= i` with flag bit2, **or 1 if there is
none** (quirk). `PushGroup(name|index)` 0x0043FAD0/0x0043FB50 pushes frames `i .. i+count-1`
onto the sequencer stack and, if no frame is current, sets it to `i`. `PushFrame` 0x0043FBB0,
`Reset(bool)` 0x0043FBF0, `JumpCut(frame)` 0x0043FC10.

`Filmstrip::Update(XTRect&)` 0x0043FC30 pops the next frame (an entry `0x4000002F` means
`Stack::ResolveRand`), updates the sprite rectangle (if a frame was already shown: shift by the
difference of the two frames' bounds' top-left, and resize; otherwise centre the frame's bounds
on the rectangle's centre) and copies the new frame's comment to `+0x1C`. A per-filmstrip
delay (`+0x11C` reload value, `+0x120` countdown) skips updates.

Group names seen (suffix A/B/C... = variant): toys `Grabbed Dropped Resting Away Used PickedUp
Hanging Mounted InShelf Animating ...`, scene props `Prop Knob Fire Burn Lair Open Shut Door
Butt ...`, UI `ButtA..D IconA..B SizeA DoorA` (ADPT/CASE: `SizeA` frames 0/1/2 = Catz / Dogz /
both-installed artwork).

## FLM (pixels)

Raw 8-bit palette indices, **no compression**. Frame `i` = `w x h` with `w = r-l`, `h = b-t`,
rows padded to 4 bytes (`stride = (w+3) & ~3`), **stored bottom-up** (DIB order), at
`offset[i]`. Total FLM size = last frame end.

## Drawing: `Filmstrip::DrawFilmstripImage` 0x00440020

`DrawFilmstripImage(short frame, XAbstractDraw* dst, XTRect const* where, XTRect const* clip,
int transparent, bool mirror)`:

- Clips the frame's bounds against `where`/`clip` and the destination port, then copies rows
  bottom-up into the destination (which is itself a bottom-up DIB; `GetRowBytes` may be negative).
- `+0x124 > 8` (true-colour filmstrip made from a >8bpp BMP when the display is >8bpp) takes a
  separate path (0x00440303..; not needed for the shipped 8-bit art).
- **Transparency** (`transparent` argument):
  - `>= 0`: a palette index, translated through `XDrawPort::sColorIndexTranslateTable`
    (0x0063B2B0) with the Windows-index fix-ups `255 -> t[0xF4]`, `0 -> t[0xF5]`, `8 -> t[7]`,
    `9 -> t[0xF8]`; every source pixel equal to the result is skipped.
  - `-1`: opaque copy.
  - `-2`: the key is the frame's top-left pixel.
  - `< -2`: an RGB value, converted to an index by 0x0046C400 -> 0x004127C0.
  - **Every caller passes 0xFD (253)**: `AlpoSprite::Draw` 0x00526550, `Sprite_Hart::Draw`,
    `Sprite_Adpt/Case/Door/Bask/Bowl/Pict/Pres/CClo/TClo::Draw`, `ToySprite::DrawAwayFrameTo`,
    `BannerSprite::Draw`; `XStage::LoadTilePort` uses -1. `t[253] = 253` for every palette
    mode, so **index 253 (magenta 255,0,255) is the transparent colour**, a plain colour key
    (no alpha, no RLE, no shadow).
- `mirror = true` copies each row right-to-left (horizontal flip, used for left/right facing).

`DrawFilmstripImageScaled` 0x00440BA0 / `GetScaledRect` 0x004435D0 (zoomed drawing) and
`MakePetzPix` 0x00442E80/0x00443180/0x004434B0 (bitmaps for the Petz picture/adoption
certificates) are not decoded yet.

`Filmstrip::RemapColor(from, to, count)` 0x00442D50 rewrites a copy of the FLM pixels mapping
the index range `from..from+count-1` to `to..` (same 0/8/9/255 fix-ups + translate table);
`RestoreColor` 0x00442D10 reloads the original. Used for colour variants of one strip.

## Palette

The game installs one 256-colour palette at start (`XDrawPort::CreatePalette` 0x00412AE0 ->
`XAbstractDraw::CreatePetzPalette` 0x00425A20, table `g_PetzPalette` RGBQUAD[256] at 0x0063ABB8).
Scenes do **not** change it: all scene/toy BMPs carry the same colour table.

1. `\Art\palette.bmp` = resource `BMP PALETTE` (23x23 8-bit BMP): 256 RGBQUADs copied from
   file+0x36. Only if that fails: `\Art\pal.out` = resource `OUT PAL`: text, 3 header lines
   (`// cluts from file:  green_pal`, `128 PAL BEGIN`, `'00 03 00 00'`) then 256 lines
   `  'RR GG BB 00'`, read with `sscanf(line+3, "%x%x%x")`. **`OUT PAL` is an older, different
   palette (216 entries differ) and is never used** while `BMP PALETTE` exists.
2. Entries 8, 9, 246, 247 <- `GetSystemPaletteEntries` (Windows defaults (192,220,192),
   (166,202,240), (255,251,240), (160,160,164)); entry 0 <- black, 255 <- white (the BMP has 0
   white and 255 black: swapped).
3. If the display is >8 bpp (`GetDeviceCaps(BITSPIXEL)`, stored at `g_ShlGlobals+0x298`):
   entries 8, 9, 229..243, 246, 247, 255 <- `GetSysColor(0..19)` in that order (so on a modern
   true-colour desktop entry 255 = `COLOR_INACTIVECAPTIONTEXT`, not white).
4. Always: entry 243 <- `GetSysColor(COLOR_HIGHLIGHT)`, 231 <- `GetSysColor(COLOR_MENU)`.
5. `CreatePalette`: with `SYSPAL_STATIC` the first/last `NUMRESERVED/2` entries are left to the
   system (flags 0), the rest `PC_RESERVED`; with `SYSPAL_NOSTATIC` all 256 with 0 = black,
   255 = white.

`python tools/palette.py` writes `gfx/palette/palette.json` (modes `raw`, `8bpp`, `hicolor`,
plus the `OUT PAL` table) and swatches. `8bpp` (Windows 98 at 256 colours, standard scheme) is
the reference for the port; system colours are theme-dependent (PORT: Windows Standard values).

### Inverse table and translate table

`XDrawPort::CreateITable` 0x0043A720 builds `XDrawPort::sITable` (0x0063D534, 4096 bytes):
key = `(B>>4)<<8 | (G>>4)<<4 | (R>>4)`; for each key the colour `(R4*17, G4*17, B4*17)` is
matched to the nearest palette entry **1..254** (squared RGB distance, first minimum wins,
default 0xFF). Then the 20 static entries 0..9 and **238..247** are forced onto their own keys
(later wins: black's key -> 244, white's key -> 246 in 8bpp mode).
`sColorIndexTranslateTable[i] = sITable[key(pal[i])]`, then
`t[10..149] = identity`. In 8bpp mode only 0, 4, 163, 170, 174, 177-179, 191, 193, 199, 200,
216, 231, 241, 242, 245, 248, 255 are not identity; 253 always is.

### BMP remap (backgrounds, icons, textures)

0x00442640 (8-bit path of `LoadBMPFilmstrip`): for each pixel index `c`, keep `c` if
`c != 0 && c != 255` and the BMP's colour-table entry `c` equals `g_PetzPalette[c]`; otherwise
replace it with `sITable[key(bmp colour c)]`. The colour table is read at
`BITMAPINFOHEADER + 0x28 + 4*c` for every `c` regardless of `biClrUsed`. All shipped
scene BMPs use the raw `PALETTE.bmp` table, so in 8bpp mode exactly indices
0, 8, 9, 231, 243, 246, 247, 255 are remapped: 8bpp `0 (white) -> 246 (255,251,240)`,
`8 -> 14`, `9/243/247/255 (black) -> 244`, `231 -> 233`, `246 -> 227`; hicolor `0 -> 245`,
`231 -> 50`, blacks -> 247. Note BMP white becomes the system cream 246 on a 256-colour display
(white's 4-bit key is claimed by the forced static entry 246).
If `force8` is false and the display is >8bpp, a BMP whose colours 10..min(maxCheck,228) are not
all in the game palette is kept true-colour instead (0x00441F90).

## Port notes / quirks to reproduce

- Transparent key = index 253 after translation; draw by colour key, no blending.
- Frames are bottom-up on disk; `tools/filmstrip.py` writes top-down PNGs (indexed, game
  palette, tRNS on 253) so browsers get correct alpha and the raw indices stay available.
- `GetCommentCount` returns 1 for a group without an end flag.
- `GetCommentIndex` is case-sensitive and returns the first match only.
- Background BMP pixels with indices 0/8/9/231/243/246/247/255 change value at load.
- On a >8bpp display the palette depends on the Windows colour scheme (entries 8, 9,
  229..243, 246, 247, 255): mark the chosen values `PORT:`.
