# Text in the game's picture, and the hosts' clothes

Port: `tools/textdraw.py` = `faithful/textdraw.js` (the functions, exact and PORT parts are in the module's
docstring); `tools/clothes.py` `load_clothing_lnz` / `dress_lnz` = `faithful/clothes.js` (../clz.md 3a).

## XDrawText

GDI text: `DrawTextA` into the port's 8-bit DIB, no bitmap font. Five call sites:

| Where | Text | Font | Rect |
|---|---|---|---|
| Sprite_Case::Draw 0x0055F200 | the pet's name (pet+0x369A) on ButtA / ButtB, or "Pick A Pet" 0x00630098 | size 1 bold, 0 when too wide | the button right of the icon (no pet: all of it) |
| Sprite_Adpt::Draw 0x0055A550 | the breed's text (pet+0x39C8), or "Pick A Pet" | size 1 bold, 0 when too wide | the same |
| Sprite_Hart::Draw 0x00563670 (twice) | "%s and %s", then kitten / puppy | size 3 bold, 2 when too wide | the sprite's, the first line 0x3C higher |
| BannerSprite::Draw 0x0052E0B0 | the tips | sizes 12..24, not bold | the bar at the playpen's bottom (banner.md) |

- The case's buttons also draw the pet's icon (GetCaseIcon, vslot 0x454): CASEICON_CATF / CATM / DOGF /
  DOGM, or the Bunny's and Pig's own strips; the frame is the button's press. The port lacked it.
- Glyphs: the fixtures' pictures hold none (PAINTER None), so no md5 depends on a machine's fonts. They
  compare the calls: `texts` = text, font size, rect, colour per frame (when they change). The page sets
  `canvasPainter`.
- OB-200: no DT_NOPREFIX.

Checks: `python tools/emu_tests.py text --n 3000` runs the three Draws of the original, GDI stubbed
(the extents answered from the port's own width table, so the widths themselves are not checked by it);
`python tools/textdraw.py --measure` compares the width tables with this machine's GDI.

## Closet shelves

`tools/scene.py` skipped a `hostedToys` draw item without a `shelf`; no scene has one (only the Gypsy
Circus wagon has the item, with its shelf), so it is an error now. The closets' list loads in their
first RunAlways, so a composition before any tick has empty shelves, as the original's Draw 0x005669E0
would; a running scene draws them (`tools/closet.py` draw_ops).

## Open

- New pets of five ordinary breeds should be dressed by their own LNZ (../clz.md 3a).
- The widths are Windows 11's; Windows 95 / 98 may map "SmallFonts" to another face.
