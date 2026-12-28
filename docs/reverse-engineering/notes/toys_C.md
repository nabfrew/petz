# Toys, group C: Family Room, Back Yard and the pillows

Modules: `tools/toybeh/<Name>.py` + `faithful/toybeh/<Name>.js` for White Pillow, Blue Pillow, Blue
Tasselled Pillow, Wool Scratching Post, Blue Dog Brush, Cuckoo Clock, Yellow Picture Frame,
Watering Can, Stick.
DLL vtable slots are quoted on the 0x005A3388 layout (`tools/dllvtbl.py --find 0x005A3388 188 --host`).
"r%n" below = `(rand() >> 2) % n` (never negative, so C % = %).

Cuckoo Clock, Blue Tasselled Pillow, Watering Can and Yellow Picture Frame are byte-identical on
both CDs; White Pillow and Wool Scratching Post are Catz-only files, Blue Pillow, Blue Dog Brush
and Stick Dogz-only.

## Pillows (White Pill_W1, Blue Pill_B1, Blue Tasselled Pill_S1): one source
A disassembly diff of the three DLLs' InitToyExtraCode / InitToyResources / dtor shows the same code
except: adj[6] (`push` at 0x100012EF: 0 white, 5 blue, 2 tasselled), the BEvent file name, and the
Tasselled pillow's RemInHostExtraCode (DLL 0x100013E0 = a bare call of ToySprite::RemInHostExtraCode
0x00568140, so it skips Sprite_Pill's case/closet TakeOutA; the other two use Sprite_Pill's).
Shared class `Pillow` in White_Pillow.py/js.
- InitToyExtraCode 0x100012D0 (first only): adj 2=0x16, 6, 7=10, 8=100, 9=35+r%11, 10=30+r%5,
  19=75+r%11, 23=90+r%11, 24=15+r%11, 26=15+r%11 -> **6 rand()**.  Ported.
- InitToyResources 0x10001120: the exe default + BEvent_<base>.txt via the +0x364C object's vslot 8
  (pet behaviour events; not modelled, no rand()).
- RunUpdate -> Sprite_Pill::RunUpdate 0x0057D350: AlpoSprite::RunUpdate; stack empty and
  GetGrabbing (vslot 0x220, called twice) == cursor or +0x3320 -> PushGroup("GrabbedA"); UFR.
  Ported (never grabbed).
- Unreachable: GetDropTest -> Sprite_Pill 0x0057D3D0 (a pet's rect overlapping the pillow's
  middle band, +0x3B68 host passes a 0x00584FA2 RTTI check -> SetUsed(0), EDrop 1);
  RemInHostExtraCode -> Sprite_Pill 0x0057D4A0 (grabbed out of g_Case/g_TClo: Reset, TakeOutA,
  GrabbedA, +0x3666 = 0).

## Wool Scratching Post (Post_W1)
- InitToyExtraCode 0x10001120: adj 2=0x17, 6=0, 7=10, 8=100, 9=90+r%11, 10=28+r%5, 19=35+r%11,
  23=15+r%11, 24=55+r%11, 26=10+r%11 -> **6 rand()**.  Ported.
- PlayFoleySound 0x10001230: kind 8 -> PlaySoundIndex(r%8, 0, 100, 0, 0) (no s_SoundInit test);
  else the exe default.  Ported (kind 8 comes from pets only).
- No RunUpdate override.  Unreachable: RemInHostExtraCode -> Sprite_Post 0x0057D7C0 (same as
  Sprite_Pill's).

## Blue Dog Brush (Brus_D1)
- InitToyExtraCode 0x10001120: adj 2=6, 6=5, 7=12, 8=40+r%11, 9=55+r%11, 10=29+r%5,
  19/23/24/26=15+r%11, 29/31=90+r%11 -> **9 rand()**.  Ported.
- PlayFoleySound 0x10001270: kind 5 -> PlaySoundIndex(r%4, 0, 100, 0, 0); else default.  Ported.
- RunUpdate -> Sprite_Brus::RunUpdate 0x00572190: OperatorNew(0), AlpoSprite::RunUpdate; grabbed by
  the cursor (or +0x3320) with an empty stack: each pet (PetzMatch host list) overlapping, other than
  the grabber -> PushGroup("UsedA"), foley(5).  UFR.  Ported (never grabbed).
- Unreachable: SetUsed -> Sprite_Brus 0x00572350 = vslot 0x224 SetGrabbing(0, pet).

## Watering Can (WCan_X1)
Sprite_WCan ctor 0x00583020: +0x3C70 pouring = 0, +0x3C74 pour DxSHandle, +0x365D = 1.
- InitToyExtraCode 0x10001120: adj 2=0x25, 6=10, 7=13, 8=100, 9=90+r%11, 10=28+r%5, 26=15+r%11
  -> **3 rand()**.  Ported.
- PlayFoleySound 0x100011D0 (jump table 0x100012C0, kinds 0..7): 0 -> sound r%3+3; 1, 4 ->
  PlaySurfaceContactSound then sound r%3; 5 -> sound r%3; 6 -> sound 7; 7 -> +0x3C74 = sound(6,
  looped); 2, 3, >7 -> default.  Ported; PlaySurfaceContactSound is a logged stand-in (PORT) until
  the default-foley port exists.
- RunUpdate -> Sprite_WCan::RunUpdate 0x005831C0.  Grabbed: pour over overlapping hosts (PourA on
  the first, PourB while the stack is empty; case-content rect test, pets vslot 0x77C(14, ...),
  plants via +0x3D08/+0x3D54 and vslot 0x3A4(-1, 0x29A), pets' adj[14]/adj[2]/adj[7] checks and
  vslots 0x2F4/0x2FC), PourC + XSoundStop + foley(6) when the stack runs out.  Not grabbed
  (0x00583732): pouring and the handle valid -> XSoundStop, foley(6); pouring = 0.  UFR.  Ported
  for the not-grabbed path (state kept for when the cursor arrives).
- Unreachable: AddInHostExtraCode -> Sprite_WCan 0x00583770 (stop the pour sound, foley(6)).

## Cuckoo Clock (Cloc_C1)
Sprite_Cloc ctor 0x00572AD0 (physical +0x3669 = **0**, +0x365C/D/E, +0x3660 = 1, +0x366C = 5, face
rect +0x3C70 = 0) + DLL ctor 0x10001120 (HangingA idx +0x3C80, TimeA idx +0x3C82, phase +0x3C84,
TimeA count +0x3C88, pendulum rect +0x3C8C, armed +0x3C9C = 1, cuckoo countdown +0x3CA0 = 0).
- InitToyExtraCode 0x10001240: first -> adj 2=8, 6=9, 7=12, 8=100, 9=90+r%11, 10=28+r%5, 26=15+r%11
  (**3 rand()**); always the indices (HangingA 13, TimeA 28, count 28); then
  Sprite_Cloc::InitToyExtraCode 0x00572D70: GetInstData("<name> <id>'s Physical") (registry, PORT:
  absent, physical stays 0) -> PushGroup("HangingA"), z +0x3B70 = -50000, re-sort.  Ported.
- FixRects -> Sprite_Cloc::FixRects 0x005730A0: moved (+0x3BD0) or flag: face rect = bounds(min(frame,
  HangingA) + 14) placed like the frame.  Ported, with +0x3BD0 modelled (ctor 1, SetDrawRect,
  SetDrawPoint).
- RunUpdate 0x10001350: Sprite_Cloc::RunUpdate 0x00572DF0 (AlpoSprite::RunUpdate, SetDirty(face),
  UFR); unless grabbed: countdown > 0 -> (countdown % 13 == 0 -> foley(7)) countdown--; frame >=
  HangingA -> phase = (phase + 1) % count (0 -> PlaySoundIndex(4): the tick), pendulum rect =
  bounds(TimeA + phase) placed like the frame; **localtime**: tm_min % 15 != 0 re-arms; on a quarter
  hour while armed: disarm, countdown 13, PushGroup("BirdA"), and on the hour (tm_hour % 12, 0 ->
  12) hour-1 more BirdA / +13 each, then HangingA.  Ported.
- PlayFoleySound 0x10001590: 5 -> sound r%3+1; 7 -> sound 0 (the cuckoo); else default.  Ported.
- Draw 0x10001610: Sprite_Cloc::Draw 0x00573530 = AlpoSprite::Draw + DrawFace 0x005731F0 (vslot
  0x2F0), then frame >= HangingA -> DrawFilmstripImage(TimeA + phase) at the pendulum rect.  Ported
  as draw_items.  DrawFace: L = face width / 8 + 1, minute hand length 3L at pi/2 - min*2pi/60, hour
  hand 2L at pi/2 - (min/60 + hour)*2pi/12, both RoundHalfAway, XDrawLine 0x0043CF90 (Bresenham;
  whole line dropped if an end is off the port) in colour 0xF4.  pi and pi/2 are runtime statics
  (0x005729F0 / 0x00572A10).  Lines are draw items (Line objects with rows()/draw()).
- **PORT: the time of day.**  `local_time(run)` / `localTime(run)`: `run.clock()` -> (hour, minute)
  if the run has a `clock`, else 12:00.  The web app should set `run.clock = () => { const d = new
  Date(); return [d.getHours(), d.getMinutes()]; }`.  At 12:00 the first tick strikes twelve (156
  ticks of cuckoo), which the fixture exercises.
- Unreachable: RunClicksDropped 0x10001560 = Sprite_Cloc::RunClicksDropped 0x00572E20 (not over a
  grabbable sprite, speed <= 1.0 and the drop rect inside one of the host's wall regions (+0x3B68
  vslot 0x48(3) list) -> SetPhysical(0), z -50000, foley(5), MountedA + HangingA; else
  SetPhysical(1), z 0) then phase = 0; RemInHostExtraCode -> Sprite_Cloc 0x005731A0 (RestingA/
  GrabbedA when physical, else HangingA/MountedA).

## Yellow Picture Frame (Pict_Y1)
Sprite_Pict ctor 0x0057C1F0: physical 0, +0x365D = 1, +0x366C = 5, picture rect +0x3C70 = 0, file
name +0x3C80 = "", Filmstrips +0x3D84 (picture) and +0x3EB0 (scaled copy).  The same exe code
serves the Blue/Brown/Green/Red frames.
- InitToyExtraCode 0x10001120: first -> adj 2=0x15, 6=4, 7=12, 8=100, 9=80+r%11, 10=28+r%5,
  26=15+r%11 (**3 rand()**); Sprite_Pict::InitToyExtraCode 0x0057C550: Physical (PORT: 0) ->
  HangingA, z -50000; GetInstCString("...'s PictFile") (shellbits.md) -> LoadPicture 0x0057C9A0:
  empty name -> \Art\AutoBuild\Picture.bmp (res/Petz_4_Rez/BMP/PICTURE.bmp, 100x70) through
  LoadBMPFilmstrip(.., 0xFA, force8) / Filmstrip_LoadBMP8 (the area BMP remap; no 0xFD results),
  FixRects(1), CreateScaled 0x0057CE30.  Ported.
- FixRects -> Sprite_Pict::FixRects 0x0057C8C0: picture rect = bounds(frame + 9) placed like the
  frame (100x70 for every frame).  Ported.
- CreateScaled: LoadEmptyFilmstrip(w x h of the picture rect) + DrawPictureTo 0x0057CC00: picture
  centred; a corner outside -> the scaled path; FillRect(R, 0x28); FillRect(picture rect + 3 ∩ R,
  0x60); the picture.  Ported for a fitting picture; **PORT**: the scaled path (GetScaledRect
  0x004435D0, DrawFilmstripImageScaled 0x00440BA0) is drawn unscaled (never hit by the stock picture).
- Draw -> Sprite_Pict::Draw 0x0057CEC0: re-CreateScaled if the canvas size differs; AlpoSprite::Draw;
  the canvas centred on the picture rect, transparent -1.  Ported as draw_items.  JS: `T.preload`
  loads PICTURE.bmp + palette.json (wired by the framework).
- PlayFoleySound 0x100011E0: 5 -> sound r%3; else default.  Ported.
- No RunUpdate override (ToySprite::RunUpdate; the module re-adds UFR's FixRects(0)).
- Unreachable: RunClicksClicked -> 0x0057C620 (FixLedgeMove; CommandList push 0xC = the "choose a
  picture" dialog); RunClicksDropped -> 0x0057C650 (dropped on a wall: mount like the clock; rect
  bottom + 7 overlap test against grabbable hosts); RemInHostExtraCode -> 0x0057CBB0 (group names by
  physical); DrawAwayFrameTo -> 0x0057CFF0 (ToySprite's, then the picture DrawFilmstripImageScaled
  into a 33x25 rect centred on the draw rect: shelves/closet only).

## Stick (Stic_X1): a ToySprite3D
Sprite_Stic ctor 0x00580D20 (ToySprite3D ctor 0x00568270; +0x365C/D/E, +0x3660 = 1, +0x3C74 = 6);
physical stays 1.
- InitToyResources -> ToySprite3D 0x00568550: only `_Away.flm`; the main filmstrip +0x3C2C stays
  NULL (so no UFR frames, no AlpoSprite::Draw); XSoundInit(Sounds file), BEvent.  Ported (strip and
  player None).
- InitToyExtraCode 0x10001120: vslot 0x31C InitToyLnzAndScp("Stic", 0x3CBC, NULL) 0x005686A0
  (SetAdjValue(5, 100) -- ported; Linez load, InitScriptSprite, LoadScripts, Fudger limits,
  SetXYZRotation(resting), PopScript; modelled as for Bone / Milk Bottle / Driftwood / Fish Bone:
  srand(0) + 151 rand(), tools/toybeh/_toy_sprite3d; earlier ports logged it as an event and missed
  the reseed); first -> adj 2=0x1D,
  6=9, 7=12, 8=55+r%11, 9=55+r%11, 10=40, 11=90+r%11 (the `push ecx` reuses the divisor 0xB as the
  slot), 19=90+r%11, 20=75+r%11, 26=75+r%11, 34=55+r%11, 22=30 -> **7 rand()** (8, 9, 11, 19, 20,
  26, 34; an earlier count said 9).  Ported.
- RunUpdate -> ToySprite3D::RunUpdate 0x005688F0: AlpoSprite::RunUpdate; speed +0x3BD8 > 30.0 and
  bounced +0x3BA0 -> adj[10] = 3, two rand() (drift target ((r2 % 16) + 16) * (r1 % 2 ? 1 : -1),
  Fudger +0x298 SetDriftTarget 0x00444110); speed <= 30 and adj[10] == 3 -> adj[10] = 40 + resting
  rotation, three SetAimTarget(0); three Fudger bytes cleared; PopScriptOnHoldPoint 0x00459D60;
  FixRects(0).  No UFR.  Ported: the adj/rand part (adj[10] is the physics damping, so it matters);
  PORT: rotation, Fudgers, the script VM.
- Draw -> ToySprite3D::Draw 0x0056A0C0 (ballz).  PORT: the 2D STIC_X1.flm frame stands in.
- PlayFoleySound 0x10001270: 0 -> sound r%4+4; 1, 4 -> PlaySurfaceContactSound, then the area's
  GetSurfaceAdjAt(GetDrawPoint) (DownloadArea 0x005291A0: table +0x8CC[GetSurfaceAt 0x00528980],
  ctor table {1:1, 2:2, 6:5, 11:1, 12:3, else 0}; 3 -> 0, 1/2/4 -> 1, 5 -> 2, else 3) == 3 or
  speed > 10.0 -> sound r%4; else default.  Ported (PlaySurfaceContactSound logged, PORT; area DLL
  writes to +0x8CC not checked).
- Unreachable: RunClicksGrabbed/Dropped -> ToySprite3D 0x00568A30/0x00568B20, RemInHostExtraCode ->
  0x00569F40, GetFreeBallToAttachTo -> Sprite_Stic 0x00580FF0 (attach 1: ball 6 -> (0, 64), else (6,
  -64); other -> (3, 0)).
- **Open:** making a Stick loads STIC.lnz through LinezCache: srand(seed + 1), srand(seed) per file,
  then Randomize 0x0046BA90 = srand(timeGetTime() / 17) (../lnz.md, ../render.md).  If that path
  runs here, the global rand() stream after the Back Yard's first fill is wall-clock seeded in the
  original; check whether LoadLinezFile with a NULL XBallz takes the cache path and whether
  InitScriptSprite's seed argument (0x3CBC) reseeds.  ToySprite3D (shared with Auto-Rolling Ball and
  other 3D toys) needs its own port: LNZ + SCP + ballz render + Fudgers.

## Framework notes
- `run.update_filmstrip_and_rect` (0x005220F0) does not call the sprite's FixRects(0) at its end
  (whenever armed) nor model the moved byte +0x3BD0 that SetDrawRect 0x005221C0 / SetDrawPoint
  0x00522220 set.  The clock and the picture frame need both: `ufr()` in Cuckoo_Clock.py/js adds
  them locally (fix_rects_v = the vslot; fix_rects = make_toy's call, then SetDrawPoint's moved = 1).
  If the framework gains them, drop ufr and keep fix_rects idempotent (it is: moved is cleared).
- Observed with the exe-default toys (not this group's code): the pillows, the post, the brush and
  the watering can never get a frame (stack empty -> rect stays the zero-size point) so they are
  invisible; and the Blue Dog Brush placed at (380, 109) (the mantel) leaves state 1 for state 0
  with angle -pi/2 and climbs ~4 px/tick forever (rect y < -500 by tick 200), with or without
  this module's adj values -- a ledge / physics question for toyphys.
