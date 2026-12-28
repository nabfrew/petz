# ToySprite3D toys drawn as ballz

The exe's ballz toys (ToySprite3D, ctor 0x00568270) now carry their real body, as the digging dirt
did: `tools/toyballz.py` / `faithful/toyballz.js` (Linez, XBallz, the mode-2 ScriptSprite stack, the
ToyFudge fudgers, DisplayBallzFrame).  Classes: Sprite_Bone (Bone `BONE`, Fish Bone `BONE_F1` from
its DLL), Sprite_Stic (Stick `STIC`, Driftwood `STIC_D1` from its DLL), Sprite_Tugs (Tug Toy `TUGS`),
Sprite_Milk (Milk Bottle `MILK`), the Auto-Rolling Ball (`BALL_A1` from its DLL).  Code:
`tools/toybeh/_toy_sprite3d.py` = `faithful/toybeh/_toy_sprite3d.js` (VAs in the docstrings).

## Findings (disassembly)

- **The LNZ seed** (Linez::ReallyLoadLinezFile 0x0044B0F0, seed 0 from InitToyLnzAndScp): one
  `max(rand(), 1)` draw is the LinezCache seed, LinezCache::SetupCache parses with it, then
  **Randomize 0x0046BA90 reseeds `srand(timeGetTime() / 17)`**.  The port's old `srand(0)` was wrong:
  the MSVCRT stream after a 3D toy is made now depends on the clock (PORT: tick * 30 ms, as
  faithful/petinit.js), still not on the session seed.  The same holds for Sprite_Dirt and Sprite_Clot_More,
  and for every ClothingInfo::InitFromFile (its SetupCache ends in Randomize too, 0x0040F931).
- `kit_dir`: a toy DLL with LNZ/<NAME>.lnz in its own resources (Fish Bone, Driftwood, Auto-Rolling
  Ball) loads its kit from there, else Petz 4 Rez (XFindNamedResource order).
- **ScriptSprite::PopScriptLight 0x0045D730** does not advance the script: UpdateSwing (+0x3364),
  the fudgers' Update, XBallz::MoveFrameRect, cur.tick = next.tick, SetDrawRect when the rect or the
  BallState changed, +0x2D48, cur = next.  **PopScriptOnHoldPoint 0x00459D60** wraps it with
  GetHoldPoint before / after and SetHoldPoint back (ToySprite3D::RunUpdate's tail, the Auto-Rolling
  Ball's RunUpdate tail, RemInHostExtraCode).
- **ScriptSprite::Draw 0x0045C730** ignores the draw mode and the clip: DisplayBallzFrame of the next
  BallState at the rect; held by a pet, DrawStacked draws it into the pet's port.
- **AlignToPoints 0x00569AA0**, **AlignToPet 0x00568FB0**, **RunUpdateTugging 0x00568CB0**,
  **AlignHeldToyToPet 0x005696B0**, **PutToyInMouth / PutToyInHand 0x00569540 / 0x00569610**,
  **FindClosestPet 0x00569400**, **GetToyDistFromPetMouth / GetHandDistFromPetMouth /
  GetHandDistFromHandBall 0x005698D0 / 0x00569980 / 0x00569A20**, GetSnapToUBall 0x00569F20:
  transcribed (docstrings; labels.csv).  AlignToPoints' roll is
  RoundHalfAway(atan2(dx, dy) * 256 / 2pi); the two stretch passes write the next BallState's
  stretch (+0x31C8 = scale_xyz[2]) by C division.
- **GetFreeBallToAttachTo** (vslot 0x2B4): Sprite_Bone 0x005714D0, Sprite_Stic 0x00580FF0,
  Sprite_Tugs 0x00582EB0, Sprite_Milk 0x0057A780, the ball 0x10001AA0 (0, 0).  AttachSprite 0x0052FE90
  passes (attach3d, other = sp5 a pet ? sp5's +0x3CBC : -1, &this+0x3CBC, &this+0x3CC0);
  TugOfWarWithSprite1 (1, the other pet's +0x3CBC).  The pet then holds the toy at that ball
  (+0x3310), which is the toy's GetHoldPoint (ScriptSprite::GetHoldPoint 0x00459CD0).
- **Sprite_Milk::GetHoldPoint 0x0057A710**: a pet holds it at a ball -> AlpoSprite::GetHoldPoint
  (no main strip: ScriptSprite's, that ball); else ball 0 (the teat).
- The holding pet's RunUpdate calls the toy's vslot 0x2F4 AlignToPet(pet, state not 0x18 / 0x1B,
  +0x3310 == MapFromUBall(3), +0x4970) (tools/petsensors.py run_sensors_tail).
- **The Auto-Rolling Ball's roll** (RunUpdate 0x10001500, 0x10001538..0x10001776):
  A = AxisRotate((-sin h, 0, -cos h), speed * 0.05 (0x100048A8)); M(+0x3CC0) = A * M (the DLL's sum
  order); XRotation::ConvertTo 0x004501C0 (Euler 0x004505C0, order 0x14: i 0, j 2, k 1, negated, first
  and third swapped; bytes +6 tilt, +7 rotation, +8 roll); the counter +0x3D08: 0 -> 50 and
  Orthogonalize(2) 0x0044FE70 (the (I + X)^(-1/2) series); whenever the sound timer +0x3D10 is 0 a
  second Orthogonalize(2) at 0x1000184E, whatever the speed; SetFudgerNow tilt +0x350, rotation
  +0x1E0, roll +0x298.  The sums' order (TransposeTimes 0x004510B0, operator* 0x00450F90) differs per
  element (TT_LAST / MUL_LAST): exact under Unicorn (`tools/emu_tests.py toy3d`).
- **StateSucklingStand 0x00515504 calls vslot 0x30C** (GetHandDistFromPetMouth: the cursor to the
  pet's snap ball), PlanSuckleSprite / PlanTugOnSprite vslot 0x308 (the toy's mouth ball).
- **XBallz::ShowOrHideBall 0x0042C730** sets the sprite's own Linez +0x35CC[ball] = !show (the
  [Omissions] byte: no draw, no lines, not in the bounds nor the hit tests): the suckling pet's
  MapFromUBall(0x13) and the bottle's ball 3, the tugged Tug Toy's ball 0xD.
- A ToySprite3D in a toy host (the Wicker Basket): DrawStacked is its own Draw, unclipped, as a pet's.  Its tail clears the three aim-off bytes, PopScriptOnHoldPoint, FixRects(0).

## Port changes (Python and JS twins)

- toyballz: per-toy kit (`kit_dir`, textures from the kit's own [Texture List]), the LNZ seed draw +
  LinezCache(seed) + Randomize, pop_script_light, ball_offset, aim / drift,
  set_xyz_rotation(now).  JS: `loadToyBallzKit` (SceneRun.loadToy loads a ToySprite3D class's kit
  before makeToy); `run.toyBallz.attach` (toyballz.js itself is not imported by
  _toy_sprite3d.js: toyballz -> petsprite -> ... -> digsprites -> _toy_sprite3d is a cycle).
- _toy_sprite3d: the whole class on the body (no 2D stand-in strip, no BALLZ flag, no hit_rect
  stand-in); every subclass's ctor fields, FREE_BALL, GetGrabbed* / GetResting*.
- Flowers.script_hold_point (a 3D toy's +0x3310 ball), hold_point (a behaviour's get_hold_point),
  hold.draw_stacked (ballz into the pet's port), locomote.get_ball_point (the toy's own balls),
  goalexec.attach_sprite / goalcarry.tug_of_war_with_sprite1 (pet_get_free_ball),
  petsensors.run_sensors_tail (align_to_pet), goalpet2 (hand ball, stretch), goalinfant
  (_toy_dist_from_pet_mouth), _grab.hit_rect (the rect itself).

## PORT stand-ins left

- PORT: timeGetTime() for the LNZ load's Randomize is tick * 30 (as the pets').
- PORT: FindClosestPet skips a stand-in pet without ballz.
- PORT: goalexec / goalcarry / petsensors log `unported` only for a sprite without a behaviour
  (self-test stand-ins).
- PORT: fdlibm for the x87 fsin / fcos / fpatan (the FPU runs at 53 bits: sums and products are
  exact doubles).

## Fixtures

Why cases move: (a) a 3D toy has its real rect and pixels (every scene / closet with one; no draw
moves); (b) making one, or loading a CLZ, reseeds rand() from the clock, so what follows depends on the
tick, not on the seed; (c) the real balls change distances and reachable points; (d) the line fuzz
tables (CalcOffsetTable 0x0043D510) are lazy and shared by the process: a toy that draws fuzzy lines
fills part of a table before the pet does, so the pet's first Draw takes fewer rand() draws (the
Adoption Center's Bone and Milk Bottle: 96 instead of 120 at the frame the pet comes out); (e) a mouse
knocks the toy along (MouseSprite::BumpAnyToys 0x004CB560 needs an overlapping rect).
Drawing a held one: hold.draw_stacked's `pet_draw` / `petDraw` (one path for pets, mice, 3D toys).

- New: `Family_Room toy Auto-Rolling_Ball: rolling by itself`; `session: suckle: a Calico drinks from
  the Milk Bottle held up, then lies on its back with it` (goal 0x63, states 0x43, 0x44, AlignToPet
  mode 3, ShowOrHideBall).
- Re-timed (b, c, and the event 0 of a toy taken out of the case): `session: tug of war: ...` (press
  at 45; state 0x3D 74..91, the toy stretched by up to 9, let go at 92, the dog keeps it).
- Re-timed (b): `session: Clothes Closet: a sweater and a hat land ...` (the hat is pulled off at (369,
  626)); `Adoption_Center seed 4 butterflies` (tick0 24, a butterfly at 1683); the Back Yard's `seed 3
  (blinds, gust)` (tick0 144), `seed 2 (distant dog)` (114), `seed 10 (butterfly)` (175), `seed 92
  butterfly lands on the watering can` (208; since toylayer.md it picks the cursor, and is named so).  With the old srand(0) these four Back Yard cases were
  one and the same run, without blinds or butterfly.
- Re-seeded (b): `Beach toy Dogz_Plush: washed up` (seed 496, was 17).
- `Beach seed 281 toy dragged out to sea` (a; was seed 26): a toy is dragged out only when its rect fits a 120 px wide
  window of the wave (0x100016C5); the Fish Bone's empty rect always did, its real one (69 px) rarely
  does.  Now a White Shell, dragged at 2004.
- `shelf toys: the Tug Toy dragged ...` (b, c; reseed 3 kept): AttachSprite at frame 101, carried off,
  chewed from 121.
- `adoption, put away at the case door ...` (d): reseed 16 (was 22: the pet walks about at the press),
  now a Sheepdog, grabbed at (828, 690), in the case at 167, out by the menu at 182.
- `Bunny: offered ...` (d): still adopted at 48; its BN frames from 134.  `adoption: the Care Alert ...`
  (d): the same pet states.  `adoption: a Siamese dressed ...` (b, the CLZ loads): the same pet states.
- `shelf toys: a seed planted in the Back Yard` (e): mouse 0 knocks the Stick from frame 484.
- `Clothes Closet: a sweater put on and pulled off, a hat put on` (b): the Calico looks at the sweater
  at 119 (was 139) and walks off for the hat at 144; the drops still miss it, as its comment says.
- petsprite fixtures: the seven Back Yard cases (a, d: the Stick is drawn; the rest of the 38 are the
  same).  `bulldog buries the stick` runs 380 ticks (was 300), the dirt from 243.

## Flags and hosts (checked against toybeh/_flags.py)

The ctors of Sprite_Bone 0x005712D0, Sprite_Milk 0x0057A5A0, Sprite_Stic 0x00580D20, Sprite_Tugs
0x00582C30 and the Auto-Rolling Ball's (0x100011C7) set +0x365C / +0x365D / +0x365E = 1; +0x366A keeps
the AlpoSprite ctor's 1: in none of the lists.  Sprite_Hole 0x00578CA0 / Sprite_Dirt 0x00577030 keep
+0x365C..+0x365E = 0, +0x3667 = 0, Dirt +0x366A = 0 too (tools/digsprites.py).
All of them have vslot 0x200 = ToySprite's 0x005680E0 and 0x204 = ToySprite3D's 0x00569F40, which ends
in ToySprite's 0x00568140: the case events 0 / 1 are sent; the RunUpdateGrabbed at once (0x00568203)
is not reached, a ballz toy has no main strip (+0x3C2C NULL, 0x00568161).
