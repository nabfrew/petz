# Whole pet frames under Unicorn (`tools/emu_ballz.py`, `tools/emu_load.py`)

`emu_tests.py ballzframe`, `ballzclothes`, `ballzstacked`. The original's own code loads the pet: the LNZ parser on the
game's MSVCIRT / MSVCRT, the XBallz ctor and `InitBallz`, the BHD / BDT loads, the palette tables
(`CreateITable` 0x0043A720), the textures (`XTiled::InitAndTile` 0x0046D180), the clothes, the toys' filmstrips. The
harness gives the BallState, the seed and the files, nothing of the Linez, XBallz or XTexture memory.

## Covered, and equal in Python and JS

- Clothes: 6 pets in 2 to 4 items each (Flat and Add, a slot taken over), drawn dressed, after `TakeOffAll`, after
  `PutOnAll`.
- The clip (BallState +0xE8..+0x100), also inverted rects and thresholds between the balls.
- Stacked sprites (+0xE4): mode 0 on balls, omitted balls too; modes 1 and 2 at the head; a plain AlpoSprite and a
  bowl. The window's pixels are compared, not the 128 pixel margin.
- As loaded (Python against the original): the Linez fields of `tools/emu_growth.py`, hasChin / hasJaw, the three eyelid
  colours, the head total, whether there is an XFurInfo and its two factors, every PaintBallInfo, every texture's
  size and bytes (so the row order: bottom-up).
- After each frame: the rotating textures' records (XBallz +0x10E8) and the paint balls' scrolls.

## Port bugs found (both twins, fixed)

- **The rotating texture's start matrix is the identity, not 0.** The XBallz ctor writes it (0x00429056..0x00429105).
  With 0 the first frame scrolled by nothing instead of by the whole rotation, and the texture stayed shifted.
- **A paint ball's texture scroll outlasts a change of clothes.** It lives in the PaintBallInfo (+0x3C / +0x40) in the
  Linez, and goes with the record when a clothing item saves a ball's list and gives it back. The port's scene is
  built anew then, and began again at 0.
- **A paint ball's rect outlasts a change of clothes too** (`ballzclothes` with the items without a
  texture: 2 pixels of 1 frame in 192). `PaintBallInfo::Update` 0x0044F1C0 sets the record's rect (+0x6C) to
  `{0,0,size+1,size+1}` only when the ball's diameter is not the last one (+0x1C; Parse -1). `CalcBounds` 0x0044F450
  makes it anew for a `front` paint ball; any other is centred again from where the last frame left it, and `(L+R)/2`
  truncates toward 0 (cdq / sub / sar 0x0044F4C1..0x0044F4CF), so the place depends on that by a pixel (OB-530). The
  port's new scene began at `{0,0,9,9}` (centre 4) where the original had `{-61,131,-52,140}` (centre -56, not -57):
  x -68 for -69. The record's diameter, r, size, offset and rect are now in the Linez's paint record (`mem`), beside
  `scroll`; the test compares them after every frame.
- `CalcBounds` centres the rect in place (0x0044F51A) before it returns false for z > 0, x = y = 0: the port left
  the rect where it was. No frame of the ballz tests shows it; the sceneanim case `mice: a Calico out in the Family
  Room ...` does from frame 635, `screen saver: copies of two pets ...` from 575 (both need a new fixture). Update and CalcBounds alone against the original's code,
  18000 random steps with 2667 of these: equal.
- **`[Fur Markings]` or a factor alone make no XFurInfo.** `XFurInfo::Parse` 0x004450C0 returns true only for a line
  of `[Fur Color Areas]` or `[Fur Pattern Balls]`; PG.lnz has none, so the Pig's Linez+0x3214 is NULL.
- `XFurInfo::DoParse` loses the spot factor: kept, OB-330.

Harness error: `tools/emu_growth.py` took PaintBallInfo +0x20 (the cached radius) for the colour, which is +0x38 with
a copy at +0x50.

## Not covered

- The rest of XFurInfo (areas, pattern balls, markings, `XFurInfo::Init`): only its presence and the two factors.
- Clothes naming a texture no module has (Eye Patch, Clown Pants, Giraffe Hat among them): the original throws a C++
  exception (0x00416DE8), which the emulator does not dispatch. The port's NULL texture rests on the disassembly.
- The other items (19 of the set are drawn), the LNZ's own `[Clothes]` put on, `[Adjust Clothing]`.
- Stacked sprites with a Draw of their own: a held pet, mouse or ToySprite3D, the Yellow Cat Dancer. The callers that
  put sprites there and `PetSprite`'s choice of the clip are not run either.
- Painted pets (XBallz +0x78E9 / +0x7AEC), the frame flags with the paw test, BHD +0x10 / +0x14.

## Fixtures that moved

131 sceneanim cases with a pet drawn, 39 petsprite cases (the full run), the pet renders and LNZ parity, the portraits,
and in genetics the mixes with an adult that has no XFurInfo now (Pig, Poodle: `[Fur Markings]` only). Five `cover` cases
print NOT SHOWN (a Labrador leaps, a clumsy Sheepdog, the hairball, the Fish Bone, the Auto-Rolling Ball); they do so
with f302069's `lnz.py`, `render_ballz.py` and `draw_pet.py` too, so they need new seeds whatever is done here.
