# The user picks up any toy: AlpoSprite::RunClicks for every ToySprite

Port: `tools/toybeh/_grab.py` / `faithful/toybeh/_grab.js` (the exe defaults), the toy modules in
`tools/toybeh` / `faithful/toybeh` (the overrides). Everything below
was read in the disassembly (`tools/x86dis.py`, `tools/dlldis.py`); the vtables walked with
`tools/dllvtbl.py DLL --find 0x005A3388 188 --host` over every `Toyz/*.toy` of both CDs.

## 1. Every toy runs AlpoSprite::RunClicks

* The Host RunClicks slot (Host vtable 0x005A3354 slot 0) of every ToySprite is AlpoSprite::RunClicks
  0x00521210 unless the DLL overrides it. The port had it only on the `GrabToy` toys (balloons, the
  snowball, the shelf / closet items); now `GrabToy`'s methods (`GRAB_METHODS`: click,
  run_update_grabbed, run_clicks_clicked, run_clicks_grabbed, run_clicks_dropped) are installed on
  `toybeh._toy.Toy` itself (end of `_grab.py`; `_toy.py` imports `_grab`, `faithful/sceneanim.js`
  imports `_grab.js`), so a toy module overrides only the slots its DLL / exe class overrides.
* `closet.make_grabbable` / `caseshelf.grabbable` (the old PORT that gave shelf and closet items
  GrabToy's methods) are kept but now change nothing: every class already has them.
* GetGrabable (vslot 0x218, AlpoSprite 0x00520A30) = +0x3667, which the AlpoSprite ctor sets 1. One
  name now in every module: `vars.f3667` (Circus Cannon and Snake Basket had `s3667`, the Hermit
  Crab `grabable`: RunClicks ignored them). Sprite_Prop's ctor 0x00563BB6 clears it.
* The side effect that matters without any mouse: RunClicks runs RunClicksGrabbed / RunClicksDropped
  (vslots 0x19C / 0x1A0) whenever GetGrabbed / GetDropped (+0x3C40 / +0x3C50) say so, whoever the
  grabber is, so a pet or the Beach wave picking up / letting go of a toy now plays the toy's
  foley 0 / 1 and pushes pet events 2 / 3 / 5 for every toy (it did only for GrabToys).
* AlpoSprite::WasClicked 0x00526580 (`was_clicked`): not grabbed (vslot 0x220), s_UserGrab and
  s_UserStop empty, a press frame (+0x2DA and not +0x2DB) and the cursor in GetDrawRect ->
  s_UserStop = this, g_ShlGlobals+0x49C = 10, true. A toy whose own RunClicks is AlpoSprite's has
  already claimed s_UserStop when the cursor is over it, so for such a toy WasClicked is false
  whenever the cursor is on it (the Desert Tortoise's click-hide in its RunUpdate is such a call:
  kept as the code has it).

## 2. The overrides ported (DLL vtables)

| toy | slot | code | port |
|---|---|---|---|
| Beach Ball | RunUpdate grabbed | 0x10001609: UFR only | `Beach_Ball` |
| Beach Ball | RunClicksDropped 0x1A0 | 0x10001620: adj[10] = speed < 20 ? 10 : 20; +0x3C78 = speed > 1 ? (> 10 ? 2 : 1) : 0; +0x3C7C = max(trunc((PI + angle) * 2 / PI), 3); ToySprite's | `run_clicks_dropped` |
| Pirate Flag | RunUpdate | the picks only when not grabbed | `update` |
| Pirate Flag | RunClicksDropped | 0x100016A0: PushGroup("DroppedA"), +0x3C70 = 0 (no AlpoSprite part) | `run_clicks_dropped` |
| Sled | RunClicksGrabbed | 0x100019F0: ToySprite's, then the flip flag | `run_clicks_grabbed` |
| Desert Tortoise | RunClicksGrabbed / Dropped | 0x10001E80 (physical, ToySprite's, state 7) / 0x10001E60 (state 6, ToySprite's) | both |
| Green / Yellow Flying Disk (Sprite_Toss) | RunUpdate fly | 0x005824B0..0x00582945 (delay, landing countdown, speed 2 * passes + 20, SmoothPolarOffset, bob clamp, landing DroppedA + RestingA + clipable + physical + speed 30 + foley 1, first frame foley 6 + pet event 5, off-playpen re-entry, passes--) | `fly` |
| Sprite_Toss | RunClicksDropped | 0x00582950: speed < 30 -> ToySprite's + clipable / physical; else the throw: passes = min(cdiv(int(distance - 30), 25), 7) + 1, SetFlyingLoop(1) 0x00582AB0, Reset, push +0x3C85, pet event 5 from +0x3C50 | `run_clicks_dropped`, `set_flying_loop` |
| Cuckoo Clock (Sprite_Cloc) | RunUpdate | 0x1000136D: nothing after Sprite_Cloc::RunUpdate while grabbed | `update` |
| Cuckoo Clock | RunClicksDropped | 0x10001560 = Sprite_Cloc::RunClicksDropped 0x00572E20 (section 3), then the word +0x3C84 (pendulum phase) = 0 | `run_clicks_dropped` |
| Cuckoo Clock | RemInHostExtraCode 0x204 | Sprite_Cloc 0x005731A0: ToySprite's with GetPhysical ? ("GrabbedA", "RestingA") : ("MountedA", "HangingA") | `rem_in_host_extra` |
| Picture frames (Sprite_Pict) | RunClicksClicked 0x198 | 0x0057C620: AlpoSprite's, CommandList::Push({0xC, this}) (the picture dialog) | `run_clicks_clicked` (the dialog in a session: shellbits.md) |
| Picture frames | RunClicksDropped | 0x0057C650: as the clock's on the draw rect with bottom + 7 | `run_clicks_dropped` |
| Picture frames | RemInHostExtraCode | 0x0057CBB0: as the clock's | `rem_in_host_extra` |
| Pillows (Sprite_Pill) | RunUpdate | 0x0057D350: the stack empty and grabbed by the cursor (or +0x3320) -> PushGroup("GrabbedA") | `update` |
| Pillows | GetDropTest 0x1A8 | 0x0057D3D0: the pillow's rect with top + h/4 (C division) against the dropped's with top + h/2, strict overlap; host an Area -> SetUsed(NULL) (vslot 0x278) on the pillow, 1; else 0 (the point / cursor are not looked at) | `get_drop_test` (via `t.drop_test`) |
| Pillows | RemInHostExtraCode | 0x0057D4A0: grabbed out of the case / closet -> Reset(0), TakeOutA, GrabbedA, +0x3666 = 0; ToySprite's. The Blue Tasselled / Red Round pillows have their own 0x100013E0 = a plain call | `rem_in_host_extra`, `PILL_REM` |
| Scratching posts (Sprite_Post) | RemInHostExtraCode | 0x0057D7C0: Sprite_Pill's code | `rem_in_host_extra` |
| Circus Cannon | Host RunClicks | 0x100019A0 (replaces AlpoSprite::RunClicks: never picked up): WasClicked; state 1 and the cursor in "FuseLoc" (0x100018F0 = MoveFrameRect) -> +0x49C = 10, PushGroup("Fire"), state 2; else BannerAble::s_BEvent = its BEvent table | `click`, `loc_rect` |
| Circus Cannon | GetDropTest | 0x10001AF0: dynamic_cast of the dropped sprite to `CCannonFodder` (RTTI 0x10005238), a class only the Confetti Ball DLL has; every ported toy -> 0 | `t.drop_test` = 0 |
| Genie Lamp | Host RunClicks | 0x10001830 (section 4) | `click` |
| Hermit Crab | GetGrabbing | was a stand-in returning False; now +0x3C40 | `get_grabbing` |
| Tumbleweedz | RunUpdate | 0x10001650 reads GetGrabbing (+0x3C40; was a never-set `grabbing` var) | `update` |

Shared helpers (both twins): `was_clicked`, `get_grabable`, `wall_mount_test`,
`wall_mount_dropped`, `move_frame_rect` (Filmstrip::MoveFrameRect 0x0043FE50: bounds(idx) moved
by rect.topleft - bounds(cur).topleft), `play_cursor_animation` (CursorSprite::PlayCursorAnimation
0x00533770, as tools/pethand.py), `hit_rect` (section 5); `xregion.area_adj_xregion(sc, n)`.

## 3. Sprite_Cloc::RunClicksDropped 0x00572E20 (and Sprite_Pict's 0x0057C650)

1. Area_CollectHosts(g_CurrentArea, Match(all), 0): any sprite but this one and g_CursorSprite with
   GetGrabable (vslot 0x218) whose draw rect overlaps r strictly (l < r2, t < b2, r > l2, b > t2)
   -> not mounted.
2. speed +0x3BD8 > 1.0 (c_One_double 0x005982C8) -> not mounted.
3. The host (+0x3B68) dynamic_cast to Area (0x00584FA2), GetAdjRegion(3) (vslot 0x48; region 3 =
   the walls of the scene's `adjRegion`). The region's owner +0x2C is NULL for every area (its own
   test, vslot 0 of the owner, is not reached). The bound +0x1C must contain r (0x00573560: each
   side within, inclusive), and the areas of r intersected with each region rect (0x004560B0:
   (0, 0, 0, 0) without a strict overlap), summed in order, must reach r's area.
4. Mounted: SetPhysical(0) (vslot 0x174), z +0x3B70 = -50000, the re-sort byte +0x3B7C = 1,
   PlayFoleySound(5, -1), ToySprite::RunClicksDropped("MountedA", "HangingA"). Not mounted:
   SetPhysical(1), z = 0, ToySprite::RunClicksDropped(the caller's two).
5. r = the clock's draw rect; the picture's has bottom + 7.

## 4. The Genie Lamp's RunClicks 0x10001830

* WasClicked: the cursor in MoveFrameRect("HandleLoc", cur) -> s_UserStop detached and cleared,
  AlpoSprite::RunClicks (the lamp is picked up by its handle). Elsewhere on the lamp: +0x3C74 = 1,
  g_CursorSprite PlayCursorAnimation(0xB) (one rand()), the wish countdown +0x3C70 =
  (rand()>>2) % 10 + 5, return (no AlpoSprite::RunClicks this frame).
* Not clicked and +0x3C74 set: the cursor on the lamp and the button down -> countdown >= 0: the
  cursor stack empty -> PlayCursorAnimation(0xB); countdown < 0: +0x3C74 = !IsCursorStackEmpty.
  Cursor off or button up -> XCursor::JumpCutToCursor(0, 0), countdown = -1 (the wish is lost
  unless the lamp is rubbed until it fires). Then AlpoSprite::RunClicks.
* (The old label comment of GenieLamp!0x10001830 had the branches the wrong way round.)

## 5. PORT stand-ins

* `hit_rect`: a ToySprite3D's draw rect comes from its ballz (RunUpdate -> PopScriptOnHoldPoint
  0x00459D60 -> PopScriptLight 0x0045D730 -> XBallz::MoveFrameRect, SetDrawRect). The port builds
  no toy ballz, so the rect of a scene-placed 3D toy stays empty at its draw point; RunClicks reads
  it as the stand-in frame's size centred on that point (`BALLZ = True` on ToySprite3D; the rect
  itself is unchanged, so nothing else moves). Not for 2D toys.
* Sprite_Pict::RunClicksClicked's CommandList::Push(0xC): the picture dialog in a session (shellbits.md);
  without one still a `shellRequest` event.
* Sprite_Pill::RunUpdate / Sprite_WCan: +0x3320 (a second grab flag, sprite +0x3320) read as 0.
* wall_mount_test: the host's dynamic_cast to Area is NULL only for a toy not in an Area (the
  original would dereference NULL); the port answers "not mounted". RunClicksDropped is only run
  for hosts with EOpen 3, so this is not reached in practice.
* The Gypsy Circus wagon shelves' GetDropTest 0x10001790: decoded (the dropped's GetDrawPoint
  (vslot 0x34) or the cursor in the shelves' rect, else 0; GetCaseable (0x144) and not
  GetContainsPet (0x214) and +0x353C == 2 and the point / cursor in the inner rect +0x3C68..+0x3C74
  -> 2; else the host an Area -> 1) but the shelves' +0x353C, inner rect and MoveAlpoInside are not
  modelled: still the old stand-in (2 when the default test hits, `dropTestTBD`).

## 6. TBD (not ported)

* Watering Can: Sprite_WCan::RunUpdate 0x005831C0's pour while grabbed by the cursor (PourA /
  PourB / PourC over the overlapped hosts, foley 7 / 6, watering pets and plants, ~450
  instructions); the not-grabbed tail is ported.
* Coal Bag: RunClicksGrabbed 0x10001810, RunClicksDropped 0x10001830, GetDropTest 0x10001D20,
  GetMoreRoom 0x10001C10, MoveAlpoInside 0x10001E00, RemInHostExtraCode 0x100017E0,
  RemAlpoExtraCode 0x10001E90: needs the coal bag as a ToyHost with its coal class.
* Circus Cannon: MoveAlpoInside 0x10001C30, the rest of GetDropTest 0x10001AF0 ("LoadLoc"), Launch
  0x10001630: reachable only with the Confetti Ball (no module).
* No tools/toybeh module, so their click overrides are not ported: Sprite_Pres (Surprise:
  GetDropTest 0x0057E050, GetMoreRoom 0x0057DC70, MoveAlpoInside 0x0057E130), Marble Vase (0x100013A0 / 0x10001210 / 0x10001560), Xmas Light Box /
  Ornament Box / Tree, Blue / Green Carpet and Confetti
  Ball (GetHoldMagic 0x208), Flowers (Sprite_Bowl_F1, not ported at all).
* Sprite_Milk::GetHoldPoint 0x0057A710 is only in the exe vtable 0x005A93A8; the Milk Bottle DLL's
  slot is AlpoSprite::GetHoldPoint, so it is dead for the toy (no port needed).
* No DLL overrides GetHoldPoint 0x3C, GetGrabRect 0x22C or GetDrawRect 0x28; GetHoldMagic 0x208 is
  ported for the balloons and hoops.
* The treasures (gems, doubloons) placed by a scene keep an empty rect while their first frame is
  frame 0 (UpdateFilmstripAndRect's SetDrawRect only runs when Filmstrip::Update reports a change;
  the gems' RunUpdate has no UpdateFilmstripAndRect at all), so the cursor cannot pick them up in
  the port. Whether the original's InitToy / placement gives them a rect is to be checked
  (Filmstrip::Update 0x0043FC30's first call, ToySprite::InitToy); no treasure fixture until then.

## 7. Fixtures

* `Beach the user throws the disk` (Green_Flying_Disk.py): picked up at tick 5, let go at tick 10
  at 50 px/frame -> the throw, the flight, the landing at tick 55.
* `Adoption_Center the user carries the bone` (Bone.py): a ToySprite3D pressed on its stand-in
  frame, carried, let go still at tick 30.
* `Family_Room clock hung elsewhere, picture dropped` (Cuckoo_Clock.py): the clock mounted again
  (foley 5 at tick 16), the picture dropped on the floor (not mounted, physical, falls).
* `Arabia lamp rubbed, then carried by the handle` (Genie_Lamp.py): the rub (cursor animation 0xB,
  the wish at tick 9), then the handle pick-up and drop.
* Session `shelf toys: a ball off the shelf dropped on the pillow, the clock moved on the wall`
  (tools/oberon.py): a shelf toy (the Jingle Ball, slot 5) dropped on the White Pillow
  (Sprite_Pill::GetDropTest: the pillow's foley at tick 18), the clock moved along the wall.

Re-timed (every toy's RunClicksDropped now runs when a pet, a host or the wave lets go, with its
foley / rand() draws and PushEventToAllPetz(3 / 5)):
* `Beach toy Dogz_Plush: washed up, seed 26` -> `washed up, seed 17` (washes up at tick 998).
* `Beach seed 1 shell dragged out to sea` -> `seed 26 toy dragged out to sea` (a Fish Bone washes
  up at 325, dragged out, deleted at 834; seed 1's Purple Shell is no longer dragged out).
* `Beach toy Hermit_Crab: Hermit Crab clicked`: the click moved to tick 1001 (57, 586) on the
  walking crab (the old click at 1101 missed it).
* `South_Seas_Island host brings a sapphire and leaves`: the host freed at 331, not 315 (comment).
* petsprite `calico jumps onto the sink and drinks`: 440 -> 600 ticks (the White Water Bowl the
  cat carried up runs its RunClicksDropped at 343; the cat jumps down at ~500, not ~400).
* Changed but still showing what they were written for (comments hold): Family Room's clock and
  picture (HangingA from tick 0), Arabia's forced host gift, Beach default / red shell, Snow
  Scene's three NS flights, South Seas butterfly / ship, Red Butterfly, Beach Ball, the second
  Hermit Crab (seed 7: now dragged out to sea at 1556), the case-shelf session, petsprite `bulldog tugged at the flying disk it holds`.
