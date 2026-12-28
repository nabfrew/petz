# Sprite_Hart (the courtship heart) and Sprite_Dirt drawn

Port: `tools/hart.py` = `faithful/hart.js` (the heart), `tools/toyballz.py` = `faithful/toyballz.js` (a
ToySprite3D's ballz body), `tools/digsprites.py` = `faithful/digsprites.js` (Sprite_Dirt on it), the users
in `tools/oberon.py` = `faithful/oberon.js` and `tools/goallove.py` = `faithful/goallove.js`. Labels:
`labels.csv`.

## Sprite_Hart (g_Hart 0x00643F48, vtable 0x005A2540)

The whole class is in the `tools/hart.py` docstring (ctor 0x00562CD0, InitHart 0x00562E20, Start
0x00563420, RunClicks 0x00562F90, RunUpdate 0x005632A0, FixRects 0x00563340, Draw 0x00563670,
GetButtIndex 0x00563640). In short:

- Made once by `Oberon::InitOberon` (0x005492A6, right after the case): `InitHart(GetNewSessionID(0x3E8))`.
  EType 4 (`InitAlpoSprite(LoadInfo(id, "Heart"), 4)`), z 30000, `Hart.flm` (Petz 4 Rez `HART`: HartA
  = frames 0..10, ButtA = 11..12), into the Crib. No rand().
- `StateConceive` (0x004C71E0) calls `Start(&+0x4B80, mother's name, father's name, "kitten"/"puppy")`:
  the heart moves into the current area (MoveAlpoToHere), plays HartA at the point, countdown
  +0x3C84 = 0x46. This pet's PetzInfo+0x5BBA0 (female) puts its own AncestryInfo name first. Names
  whose lengths add up to more than 24 are cut to 12 characters + "...".
- RunUpdate counts the countdown down; at 0x37 `g_CursorSprite->PlayFoleySound(0x11, -1)` (the port's
  `cursorFoley` event, as the other cursor foleys); at 0 the button (ButtA + press offset) is drawn and
  dirtied every frame.
- RunClicks is one Sprite_Case-style button (press / held with the cursor in or out / release). A
  release on it, or Enter (`NonTestingKeyIsPressed(VK_RETURN)`), sends the heart back to the Crib
  (`MoveAlpoToHost(GetArea("Crib"), -1)`). So do `Area::RealExitArea` (0x005283DC, after the FixSound
  loop, before HidePetz) and `TransitionArea::RealExitArea` (0x0052A3FE).
- StateConceive's end check (0x004C74DC): the initiator (+0x4BA0) ends its plan step only once g_Hart's
  host (+0x3B68, `dynamic_cast` to Area) is not `g_CurrentArea`. The initiator waits in the state until
  the user clicks the heart away or leaves the area.

PORT stand-ins:
- Draw's two text lines (`"%s and %s"` and the word: XDrawText font 3, or 2 when too wide, colour 0xF5,
  centred on the rect, the first 0x3C higher) are drawn by `tools/textdraw.py` (draw_text.md);
  only the glyph pixels are a stand-in.
- The keyboard: `NonTestingKeyIsPressed(VK_RETURN)` is the run's `keys_down` / `keysDown` set (empty
  unless a harness fills it).
- A SceneRun without a session makes its own heart at the first `hart_of` (InitOberon's, id 1000). The JS
  preloads its strip in `SceneRun.create` (`run.hartStrip`) and, in a session, in `initOberon`.
- GetButtIndex is not ported (no caller found).

## Sprite_Dirt drawn (ToySprite3D ballz)

`ToySprite3D::InitToyLnzAndScp` 0x005686A0 now builds the real body (tools/toyballz.py docstring):
- a Linez (GRASS / SAND / DIRT.lnz, seed 0: `srand(0)`) and an XBallz on its own library (the
  `<NAME>.bhd` / `.bdt` in Petz 4 Rez);
- a ScriptSprite in InitScriptSprite mode 2 (0x004575A0: +0x2D5C = 2, stack cap 1000, 1 main / 0 layer
  stacks): 150 ScriptRand draws, LoadScripts (1 draw);
- the 59 fudgers (ScriptSprite's init only, no PetSprite calls), rotation / roll / tilt limited to
  ±0x80, the next BallState's scales = the LNZ [Default Scales];
- `SetXYZRotation(GetRestingX(1), GetRestingY(1), GetRestingZ(1), 1)` (Z drawn first) -> SetFudgerNow on
  tilt / rotation / roll; cbs = nbs; one PopScript.

The rand() count is unchanged (srand(0) + 151 + GetRestingZ's 1).

Sprite_Dirt's vtable 0x005A70E8 was checked slot by slot:
- ResetStack and UpdateFudgers are ScriptSprite's: no PetSprite Fudger +0x1828 reset. UpdateFudgers
  runs in mode 2: PreRotation / PreRoll / PreTilt and sizeDiff14..16, no head / eyes / morphs.
- GetIsChrz is false: DoLocationClipping only shifts the rect into the playpen (no horizon).
- GetClipable (+0x3665) is 0: SetDrawRect's ClipToPlaypen does nothing.
- Draw is `ToySprite3D::Draw` 0x0056A0C0 -> `ScriptSprite::Draw` 0x0045C730, i.e.
  DisplayBallzFrame(port, rect, nbs), unclipped as a pet's (the scene dict's `pet_draw` / `petDraw`).
  The render's rand() (ball fuzz) is on the global stream, as the pets'. XSprite+0x138 = 1.

Its methods:
- RunUpdate 0x00577230 clears the three rotation fudgers' aim_off bytes (+0x214 / +0x2CC / +0x384),
  then `ScriptSprite::PopScript` (not AlpoSprite::RunUpdate).
- DoDirtDigsAnimation tests the real `GetNumFramesRemainingInCurAction` (0x0045B030).
- DoDirtFillAnimation does a real ResetStack(2, 5).

The rect is the ballz frame's. Seen in the Back Yard dig: 11 x 18 at frame 0, about 110 x 50 while the
clods fly.

PORT: the VM keeps the pets' stack layout (6 main / 5 layer stacks). DIRT / GRASS / SAND.scp (two
sequence2 actions) cannot tell the difference. XBallz+0x9A1C is the ctor's 6 (0x00429159; taken as 1 until toybodies.md), as in petfudge.

Deleted dirt sprites do not stay in the Crib. In the goalmisc
`bury` run (15 dirts made and freed) no dirt is left in the Crib: StateMetascript's exit flags the dirt
and FixShouldIBeDeleted frees it. The JS `loadToyBallzKits` preloads the three LNZ / BHD / BDT / SCP
sets in `SceneRun.create`, so `makeDirtHere` builds the body synchronously.

The other ToySprite3D toys (Bone, Stick, Milk Bottle, Tug Toy, ...) still use the 2D strip stand-in
(`tools/toybeh/_toy_sprite3d.py`). Their
`init_lnz_and_scp` could call `toyballz.attach` the same way. Their RunUpdate / hold-point code
(PopScriptOnHoldPoint, AlignToPet, ...) would then need porting on the body.

## Fixtures and tests

Both new fixtures are petsprite fixtures (`tools/gen_petsprite_fixtures.py`, `tests/petsprite.test.mjs`;
a stage='dirty' run, screen md5 per tick):
- **bulldog and poodle mate, the heart is clicked away** (Family Room, seed 6, 640 ticks).
  `make_lovers` + Mate forced at tick 4 (PORT test setup). The heart is Start'ed at tick 552, its
  button shows at 622, the harness click (down 622 / up 623) sends it to the Crib at 624, and the
  initiator's step ends. Per tick also `hart`: in area, frame, rect, countdown, state, press, button
  rect.
- **bulldog buries the stick, the dirt flies** (Back Yard, seed 1, 300 ticks). BurySprite on the scene
  Stick forced at tick 4: the hole, then from tick 156 the DIRT ballz. Per tick also `dirt`: each
  hole / dirt id, frame, rect, the dirt's ballz frame and frames remaining.

Why they are not session fixtures:
- A second test pet will not come out quickly in a session. With one pet out, GetRandomPetToComeOut
  needs tick > 0x348 and a 5 % roll. The case's PickPetz menu needs real adopted entries (name,
  PetzInfo); `make_lnz_pet` test pets have none.
- In a Back Yard session the dig stalls: the hole is made next to the case and PlanDig 2.1 docks for
  ever (the PlanDig case-corner PORT), and the goal gives up. At the Beach the dog never picks up the
  disk.

Every session fixture still runs InitOberon's heart (into the Crib) and the RealExitArea moves. The
checked `Family Room, Kitchen, Family Room` session regenerates identical to its old fixture.

Self-tests:
- `python tools/hart.py`: Start in a playscene, HartA, one cursor foley, the button at 70, a click ->
  Crib.
- `tools/goallove.py`: `conceived without the heart` fails the run. The harness clicks the button once
  it shows (down one frame, up the next). `mate` seed 2: heart at 676, the step ends at 747.

Re-timing: no existing fixture involves the heart or the dirt. The goallove self-test's `mate` /
`mate-cats` runs now end later, waiting for the click (only `end` is checked).

## TBD

- The Enter key needs a keyboard model.
- What happens to a waiting initiator when the area is left without a click (the heart goes to the
  Crib, so its step ends): not exercised by a fixture.
- The other 3D toys' ballz (see above).
- A session dig fixture once PlanDig's case-corner steps are faithful.
