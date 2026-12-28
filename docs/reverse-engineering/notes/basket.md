# A pet in the Wicker Basket (tools/petbasket.py, faithful/petbasket.js)

The basket states, the pet hosted by the basket and the pet clip.  Python reference
`tools/petbasket.py` (merged into petbrain.Brain after goalpet2), JS mirror `faithful/petbasket.js`
(`installPetBasket`, after installGoalPet2).

## 1. How a pet gets in

- **The goal.** GoalInBasket 0x2E (tools/goalsolo2.py; Filter 0x004DED00: the toy basket-like,
  vslot 0x244 = Sprite_Bask::IsBasketLike 0x0056FFA0 true) -> PlanInBasket 0x29 walks to 200
  pixels above the basket, then step 2.0 InBasket3 0x0048E9D0 -> state 0x27 JumpIntoBasket (or 0x28
  / 0x29 when it is already in).  CatNap's mode 7 (a basket in the area) also runs plan 0x29.
- **The user.** pethand StateDropped (state 0xA): GetBasketNearby 0x00531240 (the location inside
  the basket's rect raised by 50) and GetInitialBasketPeekType != 0, not dependent, no partner ->
  +0x4B20 = basket, state 0x11 DroppedInBasket.  Its action's end AddGoal(InBasket 0x2E, 100,
  basket) -> PlanInBasket: the pet is already in (IsSpriteInThisContainer2) -> InBasket3 -> 0x28.
  The pet is picked up with the right button (PetSprite::RunClicks: rpress on the ball-2 square ->
  SetGrabbing(cursor), state 9 StateHeld).

## 2. The states (disassembly, not the decompiler: Ghidra folds 0x00492FC0 under another symbol)

| state | Execute | what |
|---|---|---|
| 0x27 JumpIntoBasket | 0x00492FC0 | peek type 0 -> SetPlanStepStatus(4); lip (1: CenterLip 0x250, ball 0x1B, UAction 0x124, SetFudgerNow(0x20C8, 100)) / inside (2-3: InBasketPoint 0x24C, ball 0xF, UAction 0x11F, the fudger target PtToPtAngle(location, point), +0x3E8C = another pet in ? PickFrom2(2, 3) : 1); PushScriptElements(rate 0 2000, target 0 angle, AlignBallToPtSetup ball point); cue 0: the point moved -> step status 3, else the countdown +0x4B78 (dog 6 / 3, cat 3 / 1 by lip / inside); at 0: DetachSprites(10, 0x29A), the basket's Host MoveAlpoInside(this, this), +0x4B7C; then every tick DoBasketClipping(1) and the ball held on the point (SetDrawRect); cue 7: basket SetGrabbing(NULL, this); the end: SetFudgerNow(0x1E0, 0), LookForward, 0x28 |
| 0x28 PeekFromBasket | 0x00493E70 | +0x3E88 != 1 -> 2; start pose MapFromUNeutral(0x18 / 0x19) -> ResetStack(2, 5), SupressNextAutoTransition, SetDrawPoint(InBasketPoint + (0 / -20 / +20, -20) by +0x3E8C), DoBasketAnimation(1) else (0).  Tick: DoBasketClipping(1); centre and another pet in -> ResetStack(0, 5) and the end; +0x4A80 (petted) -> EyesNormal, LookAtUser.  End: +0x4B78++; partner -> 0x2A; +0x4B78 > 2 and crand(100) < 25 (drawn only then) and +0x3E88 != 3 and not (g_ShlGlobals+0x274 == 0 and +0x4D8) -> 0x2A; else the end flag, +0x3E88 == 3 or (+0x3E88 != 1 and crand(100) < 5) -> 0x29; else DoBasketAnimation(0), PopScript |
| 0x29 EndPeekFromBasket | 0x004942B0 | crand(100) always drawn on enter, +0x4B7C = draw < 25; UAction 0x120 (x2 inside; 0x121 + 0x120 for 3).  The other pet at the centre: move aside (PickFrom2(2, 3)) or wait (+0x4B7C).  End: +0x4B7C -> 0x28; else first time the basket's SetUsed(this); +0x4B78 > 9 -> crand(100) < 50 ? back to 0x28 : count again |
| 0x2A JumpOutOfBasket | 0x00494570 | DoBasketClipping(1), ResetStack(1, 5), UAction 0x124 (lip) / 0x126 (inside), no tick on enter.  Cue 0: Oberon::MoveAlpoToHere(this, -1) (back in the area; the port's NumberSprites), clip off, +0x3B8C = the basket, +0x3B90 = 3.  End: SetPlanStepStatus(3).  Exit: +0x4A80 = 0, clip off, +0x3B8C = NULL, +0x3B90 = -1 |
| 0x11 DroppedInBasket | 0x004934E0 | DetachSprites(10, 0x29A), SetFudgerNow(0x1E0, 0), LookForward, GetInitialBasketPeekType again (its draws again: StateDropped drew them once), MoveAlpoInside(this, cursor); lip: UAction 0x123; inside: SetDrawPoint(basket x, basket y - 20), UAction 0x122 then 0x120.  Tick: inside and +0x4B78 <= 1 -> SetDrawPoint(basket x, own y); cue 7 -> SetGrabbing(NULL, this), +0x4B7C; inside and +0x4B7C -> ball 0xF held on InBasketPoint.  End: GoalManager +0x20 = 1, an active InBasket at priority 100 deleted, AddGoal(InBasket, 100, basket) |

Helpers: GetInitialBasketPeekType 0x00494730 (+0x30 == 0 -> 1; another pet in the basket -> both
ages <= 30 ? 2 : 0; below the basket -> 2; age > 30 -> 1; percentChance(50) ? 1 : 2);
DoBasketAnimation 0x00494900 (UAction 0x127 / 0x25F on the lip by +0x30; 0x121 / 0x128; inside
0x120, goal 0xC -> CatAction 0x5B6, 0x12B (biorhythm 0 < 50, 10%), 0x12C / 0x12D (another pet, 25%),
LookAtSprite1(cursor) + 0x129 x2 (20%), else 0x12A; the 0x7FFF-style `neg/sbb/and` selects
0x127 / 0x25F); DoBasketClipping 0x00494AC0 (+0x32A0 = 1, +0x32A4 = -32000, +0x32B8 = 0, the clip
rect = the basket's draw rect (l - 300, t - 300, r + 300, b - 50)).  Dead: StatePeekFromBasket's
+0x3E88 == 3 placement (-10 offsets) is never reached (enter turns 3 into 2 first).

## 3. The pet hosted by the basket

Sprite_Bask's Host vslot 0x14 MoveAlpoInside 0x00570230 = SetRects(pet) + Host::MoveAlpoInside:
the pet leaves the area list (XSprite::FixStage) and becomes a child of the basket's Host
(`vars['hosted']`, the pet's `vars['host_toy']`, the brain's `host` = the basket).  From then:

- RunClicks / RunAlways / RunUpdate reach it through the basket's Host passes
  (toybeh/_toy_host.py: a pet child's RunAlways is SceneRun.run_always_one, what it holds first).
- Sprite_Bask::Draw 0x00570810 draws it between the basket and the lip (`('pet', sprite)` draw item:
  scene.draw_sprite / xstage.draw_clipped run its own PetSprite::Draw); its rect goes into the
  basket's dirty region every frame (AlpoSprite::SetDirty 0x00521E90 forwards a child's rect;
  +0x138 += the pet's 1: the basket redraws whole).
- dynamic_cast<Area>(+0x3B68) fails: ClipToPlaypen / DoLocationClipping do nothing, EventList::
  PushEvent 0x0049BC20 queues nothing (the pet hears no events in the basket), host_alpo() is the
  basket (pethand: the hand's petting -> ResetStack(0, 5), +0x4A80 = 1: the peek looks at the user;
  the tug's let-go test sees a basket-like host).
- Oberon::MoveAlpoToHere (0x2A cue 0): Host::RemAlpo from the basket (petcase leave_host), back on
  the area list.  The port forwards the pet's rect to the basket once more as it leaves (that
  tick's SetDrawRect ran while it was still hosted): without it the tail drawn above the basket's
  rect the frame before stayed on screen.  PORT: the forwarding is modelled per frame in
  XStage.draw_sprites (the hosted pets' rects), not at each SetDirty call.

## 4. The pet clip (BallState +0xE8..+0x100 = PetSprite +0x32A0..+0x32B8)

XBallz::DisplayBallzFrame 0x0042E810 with +0xE8: the stage under the draw rect saved first; at the
first drawn ball (after the r <= 0 / area 14 skips) whose frame z < +0x100 + +0xEC, XBallz::Clip
0x0042E710 copies the four bands outside the clip rect back from the save (the balls drawn so far,
the far ones, are cut to the clip rect); none -> Clip after the loop.  XBallz::MoveFrameRectBall
0x0042A3C0: with the clip on, next +0x100 += cur ball z - next ball z.  The port:
`petsprite.ball_clip` (render_ballz.render / render.js `scene.clip`), the drift in
`move_frame_rect_ball(.., clip=brain)`.  The door's clip (tools/petcase.py set_clip) is drawn now
too: every session where a pet comes out of the case changed its screens (regenerated).

## 5. Fixtures (tools/fixtures_basket.py)

1. The user drops a Bulldog in the basket (right-button drag, frames 86..99): 0x11 at 99, the
   InBasket goal, 0x28 from frame 114 (260 frames).
2. A Bulldog jumps in by itself: GoalInBasket at 355, 0x27 at 402, 0x28 at 425, 0x2A at 1759, back
   in the area at ~1789 (1800 frames).  The Toy Closet's 3D toys reseed the stream (srand(0)), so
   seeds do not vary the run; the key 20 frame does: GoalInBasket within 2000 frames only with the
   key at 7 (or the basket drag at 46) out of ~30 timings / drop points tried.

No existing fixture or self-test was re-timed: the stream is unchanged everywhere else (the regenerated
sessions differ only in their screens: the case door's pet clip; the Growing Up session's final
composition too).  `xstage.py --fixtures`' "36 of 123 cases differ" is the same as before.

## 6. PORT stand-ins / TBD

- PetSprite::ForcePetInBasket 0x00494B50 (vslot 0x498) has no caller in the exe or a DLL: dead.
- A pet in the basket when the area changes: Area::MovePetz 0x005285F0 takes every pet along (Oberon::MoveAlpoToHere),
  whatever holds it.  One whose state is JumpIntoBasket goes on with it: its +0x4B20 is still the basket, now in the
  area it left, and it ends up inside, unseen, until that area is entered again.  Whole pets in a session are equal to
  the original in all of this (four lives, two of each kind).
- A pet behind the case's door is not in an Area: no events, no DoLocationClipping (host_alpo, petsprite.py).
- g_ShlGlobals+0x274 and +0x4D8 (StatePeekFromBasket's jump-out test) keep the port's meanings
  (+0x4D8: tools/adoption.py's dialog counter).
