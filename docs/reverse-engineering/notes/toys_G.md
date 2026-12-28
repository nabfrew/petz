# Toys, seventh batch

Python `tools/toybeh/*.py`, JS twins in `faithful/toybeh/*.js`; labels in `labels.csv`.
No new original bugs (no OB ids taken).

## Ported

- **Flute** (`Flute.py`). Ctor: physical, +0x365D = 1, +0x3667 = 1, GRAB_CURS 4. InitToyExtraCode
  takes 2 rand() (adj 9 / 10). RunClicksGrabbed 0x10001380 = ToySprite's, then tune(15): sound
  (r>>2)%4, PushGroup "Playing", PushEventToAllPetz(8), then PercentChance(n) charms every pet
  within 200.0 px (sqrt of the squared distance): brain +0x3ED8 = 1 and EyesClosed (vslot 0x3C0).
  RunUpdate 0x100018A0: stack empty and grabbed -> 0x10001580: each toy strictly overlapping that is
  a CSnakeBasket (__RTDynamicCast, Flute RTTI 0x10005578) and charmable -> its Charm, then
  tune(30). PORT: a pet with no brain gets the event `fluteCharm` in place of the brain fields.
- **Snake Basket**: CSnakeBasket (sub-object +0x3C70, vtable 0x1000246C) IsCharmable 0x10001230
  (1) and Charm 0x10001390 (stack empty and (r>>2)%2 == 0 -> pop-out countdown (r>>2)%10 + 0x18;
  returns countdown > 0). The pop-out the module called dead is reached through the Flute.
- **Fish Food** (`Fish_Food.py`). Held over a Goldfish Bowl (adj 2 == 0x34, strictly overlapping,
  its GetHoldPoint y < bowl top + 10; the last match wins) it plays FeedStart, then Feed with
  sound (r>>2)%3 + 2 every time the stack empties; away from a bowl FeedStop + GrabbedA. On a
  change of bowl it calls the old bowl's Sprite_FishInterface slot 0 with 0 and the new one's
  with 1 (the bowl's +0x3C70 sub-object, vtable 0x10004964; slot 0 0x10002B90 sets the fish's
  +0x3DA4, the column the fish script's weighted pick reads). RunClicksDropped 0x100015F0 ends a
  feed. With the Goldfish Bowl unported nothing answers the interface: the fixture carries and
  drops the food without a bowl.
- **Medicine Bottle**: the bowl search uses the ported GetHoldPoint (Flowers.hold_point =
  AlpoSprite::GetHoldPoint 0x00522300; the old `unported` event is gone); RunClicksDropped
  0x100015A0 added (tipped -> TurnBackA; DroppedA, RestingA; it does not call the base).
- **Blue Carpet, Green Carpet** (`_sprite_crpt.py` = the exe's Sprite_Crpt, plus the DLL class).
  States: rolled 5, dropped 0, unrolled 1, rolling up 2, floating 4. Dropped -> Unroll 0x00575A20:
  the Unroll group's last frame rect (MoveFrameRect) is tested with the area's surface map at its
  top-left and top-right; surface 0xD or 0xE (a wall / no floor) -> RestingA, stays rolled; else
  Unroll, adj 2 = 0x44, z -50000, and every other toy strictly under it gets SetUsed(NULL)
  (0x005758C0). An unrolled carpet is never picked up: a click (WasClicked) plays Roll, and when
  the stack empties it is rolled, z 0, SetDirty(1). The registry "<name> <sid>'s rolled" keeps an
  unrolled carpet unrolled across sessions (~Sprite_Crpt writes 2 / 1, or deletes the key when the
  shell is not saving). DoFloatCarpet 0x00575D60's only caller is the Genie Lamp's wish (toys_I.md).
- **Confetti Ball** (`Confetti_Ball.py`). Shaken in the hand: the cursor history (g_ShlGlobals
  +0x2F8.., `run.chist`) gives the last two moves, and a turn back (cos of the angle between them
  < -0.707) rates the shake by the last move's length (< 3, < 7, else). Each time the stack
  empties while it is held, rated and within 6 ticks of a turn back it shakes (ShakeA for a medium
  shake, else ShakeB/C/D); after 1 hard shake or 3 medium ones it bursts: let go, strip swapped
  for Conf_X1_Explode, POOF sound, ExplodeA, then SetShouldIBeDeleted. A move of 0 after a move
  right also counts as a turn back (atan2(0, 0) is 0.0), rated "soft": the user has to move every
  tick for the shakes to count (original behaviour, not listed as a bug).
- **Circus Cannon**: the Confetti Ball's CCannonFodder now loads it. GetDropTest 0x10001AF0 (state
  4, a fodder, its draw point in LoadLoc) -> 2; MoveAlpoInside 0x10001C30 (load sound, state 1,
  Host::MoveAlpoInside); Add / RemAlpoExtraCode set EOpen 0 / 3 (the loaded ball neither runs nor
  takes clicks); the fuse click fires Launch 0x10001630 (the ball to LaunchLoc's centre, speed
  ((r>>2)%101 * 0.03 + 3.0) * 30.0, heading ((r>>2)&15 + 200) * pi / 180 (pi is set by the DLL's
  static init: 0x100052B8 from 0x10003480), DoDefaultPhysics(1), the cannon's sound (r>>2)&3, the
  fodder's slot 2: the ball bursts on its next RunUpdate). PORT: the PostMessage(0x85D) to the
  dialog window is not modelled.
- **Yarn Ball**: its RunUpdate's SetDirty(trail box + 14, false) (0x1000170E) and SetDirty(true)
  when the trail end is off centre (0x1000174B) now go to the dirty-rect stage. No Adoption
  Center fixture moved.
- **Port fix**: `tools/scene.py` cached the Gypsy Circus shelf's away strips under
  `'Toyz/<name>'`, the key `SceneRun.dll_new` uses for a toy's (main, away) pair, so `make_toy`
  of a shelf toy (Confetti Ball, Gold Hoop, ...) failed there; the shelf now uses
  `'Toyz/<name>/_AWAY'` (the JS keeps toy kits apart already).

## Found, not ported

- **Wagon shelf fill draws**: the Gypsy Circus shelves' RealFillOnce fills its slots through
  Host::InitFillToyz -> InitToy(1, 0), so each toy's InitToyExtraCode runs with `first`: Confetti
  Ball draws 5 rand() (two balls: 10) and Gold Hoop has its own InitToyExtraCode 0x100012B0 too.
  ../areas.md says none of the five has InitToyExtraCode; that is wrong. The port's shelf takes no
  draws for them, so the Gypsy Circus first-visit rand() stream likely misses some. TBD: confirm
  when RealFillOnce runs against InitTempAlpo's 8 jitter draws, list each shelf toy's
  InitToyExtraCode draws, and re-time the Gypsy Circus fixtures.
- **Flowers.toy 0x10002902** SetDirty(true) is at the end of the Sprite_Bowl_F1 (class 0,
  'Flowers') InitToyExtraCode 0x10002690, a class the port does not make. Nothing to wire.
- **Goldfish Bowl** (ported since: toys_H.md; the names below are swapped, the bowl is
  Sprite_Fish_G1, the fish Sprite_FshX_G1). Bowl
  Sprite_FshX_G1 (PetzNew 0x3C94, ctor 0x100022B0; vtable 0x100049B0, Host 0x1000497C): ctor
  +0x3C7C = 1 (first tick), +0x3C80 = -1 (sound countdown), +0x3C84 fish = 0, +0x365D = 1,
  +0x366C = 5, +0x366A = 1, +0x3C74/78 = 0 (the last draw point). InitToyExtraCode 0x10002490: adj
  2 = 0x34, 6 = 0xB, 8 = 75+r%11, 9 = 90+r%11, 10 = 26+r%5, 0xD = 0, 0x1A = 15+r%11 (4 rand()).
  InitToyHostStuff 0x10002790 = InitHost(3, 0, 0). PlayFoleySound 0x10002550: kind 0 -> sound
  (r>>2)%2+2; kinds 1 and 4 -> (r>>2)%2; else Alpo's. RunUpdate 0x10002980: ToySprite::RunUpdate;
  countdown >= 0 -> -1, below 0 -> sound (r>>2)%5+4; the first tick makes the fish (0x100025F0:
  DLLNew(1), InitToy(1, 0), MoveAlpoInside, SetDrawPoint at the swim rect's centre); later ticks
  move each hosted child by the bowl's draw-point delta and SetDirty its rect / region (vslots
  0x48 / 0x44). Swim rect 0x10002850: the current group's name with its last letter -> 'M', the
  same frame offset, MoveFrameRect (an empty comment gives l = r = 0 and t / b uninitialised).
  FixRects 0x10002BB0: the swim rect, the fish's rect / region dirtied, the fish's vslot 0x2F0(r)
  (0x10001250: bounds +0x3C8C..98), SetMoved(0). Draw 0x10002C40: AlpoSprite::Draw then each
  child's DrawStacked (vslot 0x70). The fish (PetzNew 0x3DBC, ctor 0x10001120, vtable 0x10004620):
  FshL_G1 / FshR_G1 strips (InitToyResources 0x10002260), InitToyExtraCode 0x100013B0 (adj 2 =
  0x35 ...; 5 rand()), RunUpdate 0x10001F70 (to read), group scripts with `*N` commands
  (0x10001670 / 0x100019D0 / 0x10001BB0: *0 flips the direction strip, *1 FlipSplashA + RestingA on
  the bowl and the bowl's countdown = 0x11), weighted pick 0x10001900 (rand % 1000 over the
  20-byte tables 0x10004498 (7), 0x10004528 (3), 0x10004568 (3); +0x3DA4 picks the column), swim
  0x10001E10 (a random target in the bounds, the draw point interpolated).
- **Jack O'Lantern**: InitToyExtraCode 0x100012E0 read (labels). RunUpdate 0x10001450 plays
  sounds at frames +0xE / +0x1C (PercentChance 50) and every 420 frames (g_ShlGlobals+0x360 % 0x1A4)
  scans the pets: within 200 px they get goal tokens through a 0x62-entry switch (0x10002110 /
  0x10002128) that builds GoalToken / EmotionToken plans (0x10001890..0x100020D9). Not ported:
  the goal side needs the pet AI's token types for each case.
- **Not started** (vtable overrides surveyed with dllvtbl): Yellow Cat Dancer (Sprite_PPom
  RunClicksGrabbed 0x00576220 / Dropped 0x00576230, Sprite_Danc 0x00576B70 / 0x00576BA0),
  Surprise (Sprite_Pres host and 3 classes), Marble Vase (Draw 0x10001B00, GetDropTest 0x100013A0,
  GetMoreRoom 0x10001210, FixRects 0x100017D0, PutStuffInShelf 0x10001640, InitToyExtraCode
  0x10001300, InitToyHostStuff 0x10001380, MoveAlpoInside 0x10001560, Add / RemAlpoExtra
  0x10001770 / 0x100017A0), Xmas Light Box / Ornament Box (box + content classes), Xmas Tree,
  Red Toy Car (RunClicksGrabbed 0x10002740, Dropped 0x10002790, RemInHost 0x10002D30, GetSpeed
  0x100012B0, foley 0x10002C50, DoPhysics 0x10001660, InitToyExtraCode 0x100014E0, RunUpdate
  0x10001740), Propeller Plane (0x19C 0x10002E60, 0x1A0 0x10002F70, foley 0x10002160,
  InitToyResources 0x10001F20, InitToyExtraCode 0x10002050, RunUpdate 0x10002900), Treasure Chest
  (Draw 0x10001AE0, GetDropTest 0x10001990, FixRects 0x10001C60, SetUsed 0x10001AA0,
  InitToyResources 0x100013B0, InitToyExtraCode 0x10001320, InitToyHostStuff 0x10001540,
  RunClicks 0x10001780, RunUpdate 0x10001560, MoveAlpoInside 0x10001AC0). Also left from
  grab.md section 6: the Watering Can's pour while held, the Coal Bag's host code, whether
  scene-placed treasures get a rect.

## Fixtures

New: Flute (Arabia, the user plays the flute by the snake basket: the snake pops out), Fish Food
(Kitchen, carried and dropped), Blue Carpet (Family Room, dropped, unrolled over a Jingle Ball,
clicked to roll up), Green Carpet (Kitchen, on the floor), Confetti Ball x2 (Family Room shaken
until it bursts; Gypsy Circus loaded into the cannon and fired). None re-timed.
