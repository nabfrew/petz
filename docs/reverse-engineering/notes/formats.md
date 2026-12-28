# File-format and engine leftovers (Ph5)

The RE Investigation leftovers for BHD, the geometry, the renderer, LNZ, SCP, SRF and the
texture lookup. Each was resolved from the disassembly; the port changed only where it differed
(`getdouble`). Docs updated: ../ballz_geometry.md,
../render.md, ../lnz.md, ../scp.md, ../areas.md, ../orig_bugs.md (OB-150, OB-151).

Method: a linear capstone sweep of the exe and of every game DLL (Area, Toyz, Clothes, breed files,
Rez), grepped for the field displacements. Every claim below was checked against the
disassembly alone (function bounds from funcs.csv; no Ghidra output).

## BHD

- **+0x10** = the stand frame, relative to firstFrame (`XBallzData+0x160`): `XBallzQuick::GetRawStandFrame`
  0x00428F10 returns frame `firstFrame + [+0x160]` (NULL when it is < 0). Its only caller is
  `XSex::CheckForExtraOffset` 0x004626A1 (tools/xsex.py, faithful/xsex.js `unk10`, already ported).
  The XBallzData ctor 0x00428180 sets -1 before the load. Cat 0, mouse 31.
- **+0x14..+0x1F** = s16[6], the union of every frame's header bbox (min x, y, z, max x, y, z): equal
  for all 16 shipped BHDs (the 11 of the Rez DLLs, the Bunny's BN and the toys' BALL_A1, STIC_D1, BONE_F1,
  _DOG_MBOX_H1).
  **+0x20..+0x25** = s16[3], always 0. Not read: the loader `_LoadBallzHeader` 0x00427070 copies
  only +4/+6/+8/+0xC/+0x10/+0xAC, and every function that locks the header (+0x164) reads only
  +0x26 (sizes), +0xAC/+0xAE (groups), +0x496 (BDT handles) and +0xC66 (offsets).

## Geometry

- **Frame flags (+12)** = paws in the air. GetIfPawIsInAir 0x00461240 (vslot 0xEC) is called only
  by DoLocationClipping (0x0046100B.., masks 0x08 / 0x10 / 0x20 / 0x40 with UBall 6 / 7 / 8 / 9) and
  the case z-sort (0x004BB6D3: 8, 0x004BB722: 0x10); no DLL calls vslot 0xEC. UBall 6..9 =
  cat balls 22, 23, 34, 35 / dog 13, 37, 12, 36 (MapFromUBall tables 0x0062C0FC / 0x0062C178).
  (0x00527CD4, 0x00528091, 0x00528FF2, 0x0052A19D, 0x0054AC40 / 53 call +0xEC of an Area object with two
  arguments: another class.)  Checked on the data: over all cat / dog frames the paw named by a clear bit
  sits 12..17 units above the frame's lowest ball on average; set, 137..169 (cat), 77..95 (dog). Bits 0x01 / 0x02 / 0x04
  are never tested (unused).
- **BallState +0x04** = the whisker tick: AdvanceToNextBallState(true) 0x00459210 increments it (the
  VM, once per script frame; already ported: scriptvm `nbs.tick`), PopScriptLight 0x0045D7B6 copies
  it to the current state, BallState::Clear zeroes it. tools/draw_pet.py's `--tick` (a lone frame)
  is no longer a PORT stand-in: the game paths pass the VM's count.
- **+0x78** (eye rect grow) and **+0xB0** (pre-after-tilt, the 4th pre-angle: `sRotatePoint`'s 4th
  angle, a second X pass) are never non-zero: every store to `[ScriptSprite+0x3230]` writes 0
  (ResetEyes, ResetHeadEyes, ResetParams, SetEyesTracking, SetHeadTracking, lookAtUser,
  LookAtUserEarCock, CharacterSprite::LookAtUser), `[+0x3268]` has no store at all, no fudger feeds
  them and no DLL touches them.
- **LNZ defaults for missing shape sections**: `Linez::SetDefaults` 0x00449650..0x004496A6: body /
  face extension 0, ear extension 100, leg extension (0, 0), head / feet enlargement (100, 0),
  default scales (100, 130) = tools/lnz.py's (no change). XSex::ResetBeforeMixTraits stores the same.

## Renderer

- **Tiled-texture row orientation**: bottom-up, as the port assumed. `Filmstrip::DrawFilmstripImage`
  addresses any XAbstractDraw destination as `bits + rb*(H - oy - bottom)` (0x004405A2..0x0044060D),
  so an XTexture's memory is a bottom-up DIB like the port's; InitAndTile 0x0046D180 tiles at
  top-down rects from (0,0). Comments updated in tools/render_ballz.py / faithful/render.js.
- **Rotating-texture matrix start**: the identity. The XBallz ctor writes it into the 512 records at
  XBallz+0x10E8 (0x00429056..0x00429105). 
- **BallState +0xE4** = the state's own stacked-sprite table (0x1C bytes: a pfvector of
  XTSmartPtr<XSprite> and one XTSmartPtr<XSprite>; ctor 0x00426850, deep copy in operator=
  0x00426970), drawn through XSprite::DrawStacked 0x00468690 (vslot 0x70); already ported
  (faithful/hold.js stackedHook).
- **+0xEC / +0x100**: threshold = +0x100 + +0xEC; +0x100 the reference z that MoveFrameRect moves
  with the pivot ball, +0xEC the setter's bias (-32000 basket / door wait = clip the whole pet,
  -20 / 0 at the door). Already ported (`clip_top` = +0xEC, `clip_bottom` = +0x100).
- **Linez +0x89D / +0x89E** = hasChin / hasJaw (ParseKeyBalls 0x00466450 / 0x00466476). +0x87F9 is
  written 0 and never read.
- **XFurInfo**: not read on the draw path (readers: Linez, XPhenotype, XSex); its Init only fills
  its own tables.

## LNZ

- **`getdouble` grammar** (MSVCIRT 0x780A4D46, operator>> 0x780A44C0), exact in tools/lnz.py
  `IStream.read_double` + `strtod` = faithful/lnz.js. Checked against the game's own MSVCIRT.DLL and MSVCRT.DLL
  under Unicorn (tools/emu_istream.py, `python tools/emu_tests.py istream`): value bits, stream position and
  state after each read, for all 157899 number tokens of the 246 shipped LNZ / CLZ texts (each alone and with
  the rest of its line), every string of up to 5 of `1 . e - ,`, and random strings and numbers. 0 mismatches
  for Python and JS, apart from the PORT below. tests/lnz_istream.test.mjs has 47 cases with the original's results.
  - The value is `strtod(buf)` whenever at least one char was accepted, even with fail set ("-" / "." / "e5"
    read 0.0, not unchanged); chars are consumed on failure; a second '.' or 'e' stops the number; a 28-char
    cap; an 'e' without exponent digits is put back (OB-150: the original stores a stale byte there; PORT: the
    port keeps the char).
  - strtod rounds a remainder of exactly 1/2 or 3/4 ulp down (`_ZeroTail` 0x78027F64 starts one bit late) and
    gives +0.0 on underflow; ported. PORT: exact powers of ten instead of 80-bit products: about 1 in 30000
    random numbers of 18+ digits is 1 ulp off, and a negative number below about 1e-4950 reads -0.0 there.
  - The emulation also found that getint's put-back clears eof (0x780A5115: "-" ends with fail only), fixed in
    both; and `-0` read as an int was -0 in JS, fixed.
  - No shipped data changes: the 78 LNZ files x seeds 1, 2, 12345 and the 168 clothing items x 2 species parse
    to the same JSON with the old and the new reader. The numbers `>> double` really reads there have at most
    4 characters and none fails.
- **2nd `[256 Eyelid Color]` value** (+0x35C8) = the eyelid's colour group (SetGroupIndex /
  SetGroupColor / SetGroupBallIndex recolour the lids with that group; already in tools/paint.py).
- **`[Move]` field 5** = the reference ball whose orientation the offset is in (MoveBallz 0x00426520
  rotates by its rotation bytes; already ported as `key2`).
- **`[Marking/Spot Factor]`** clamp = GetStaticInfo(0x13 / 0x14) = (0, 100), default 100 (already in
  tools/xsex.py).
- **Texture lookup order**: the XTexture's library list (the pet's: breed DLL(s), then the area's),
  then the exe and the Rez modules (XFindNamedResource), so the pet's own module first is right;
  but the pixels are cached process-wide by XTiled::FindTiled 0x0046D490, keyed by name / bounds /
  remap / ramp and not the library: the first load of a name wins for every later pet. No BMP name
  is in two modules, so this is invisible in shipped data. The PORT item closes; the area DLL tail
  stays under the breed-library PORT item.

## SCP

- **Action +0x12**: unused (no reader in the exe or any game DLL). Set in CAT 4, DOG 242, PG 3,
  SD 2, BD / BN / CH / DH / SC 1 actions.
- **Sprite tokens**: 1 = g_CursorSprite, 2 = g_Case_ptr (the carrying case), 4..6 and negatives =
  null. Token 2 is never requested: the shipped SCPs use only 1 (60x) and 3 (565x), the exe's
  constant callers pass 1 or 3, the brain pushes session ids. The port's `Env.sprite(2)` = None
  is therefore unobservable (no change).

## SRF surfaces

The surface readers: DownloadArea PlayFootstep / GetHoleTypeName / MakeDirtHere / GetSurfaceAdjAt,
SurfaceMap::GetBounceyAt and Sprite_Crpt's unroll 0x00575A20 (13 / 14 block it). The class table
DownloadArea+0x8CC (ctor 0x00528800) = (0,1,2,0,0,0,5,0,0,0,0,1,3,0,0,0), already in
tools/toybeh/_foley.py. 3 = indoor floor (Kitchen, closets, travel rooms): hard (adj 3), bounce
0.01, no footprint. 6 = the Beach towel: class 5 (adj 2, its own footstep sounds), bounce 1.0.
8 = stone (Adoption Center stepping stones, Arabia floor, South Seas, Wild West): like 3.
13 = wall / backdrop, 14 = sky: hard, bounce 1.0, a rug will not unroll there. Names in
tools/area.py SURFACE_NAMES and ../areas.md (a table per ESurface).

## Left open

- PlayFootstep 0x005291F0 (the footstep sound / footprint sprite): `tools/footstep.py` / `faithful/footstep.js`.
- OB-150's stale byte is unknowable (PORT, unreached by the shipped data); strtod's last bit for 18+ digits (PORT).


