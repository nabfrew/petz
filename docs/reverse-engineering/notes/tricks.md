# Trick training, and more lovers' goals

Port: `tools/goaltricks.py` / `faithful/goaltricks.js` (trick training; GreetUser registered),
`tools/goalmore.py` / `faithful/goalmore.js` (ShowOff, GroomOther, SniffPet, SleepTogether,
GivingGiftsTogether).  The module docstrings carry the full transcriptions and every rand() draw;
this note is the overview and the findings.

## Trick training (every dog, some cats)

- **Who trains.** `PetSprite::EventTreat` 0x0049F740 (vslot 0x7C0): a treat held out by the cursor
  (events 0, 2, 4, 0x14) to a pet whose `GetTraitValue2(this, 0x10)` is 100.  The species is
  not asked.  ConstructGenome 0x0053AEA0 gives trait 0x10 level 5 (100) to every dog and to a cat
  with percentChance(10), else 0 (0x0053BC8F..0x0053BCC0); breed DLLs change it: Calico 25 %,
  Tabby 50 %, Maine Coon always level 3 (82 to 100 in 200 made, exactly 100 in 7 of them).  So
  **every dog trains, and some cats**.  No goal is added while an Eat goal on a
  trainable treat not in a strong container nor in the cursor's hand is on the stack, nor when sp2
  is the pet itself.  Goal 0x67 TrainTricks, priority 0x63.
- **The goal** `GoalTrainTricks::Execute` 0x004ED5A0 cycles modes:
  0 PlanTrickPreWait (0x68) → 1 the trick plan chosen by PreWait → 2 SwatSprite / 3 PickUpSprite
  (the prop, when the trick needs one and it is in a container / on the floor) → 4 the trick plan
  again with the prop (banner 0x1D40) → 0 …; while the treat is still held by the cursor.  Mode 1's
  success draws once: PetzInfo +0x8 (the "stubborn" count, `rand2(1, 3)` at creation) > 0 and
  crand(100) < 90 → mode 5, Metascript 0x1FF (refuse, banner 0x18C0) and +0x8 decremented.
- **PreWait** 0x0050C7A0: the dog comes to the cursor, sits facing it (rand2(-0x14, 0x14) turn) and
  plays 0x210 (first time) / 0x212 (again); the cursor's gesture (`g_CursorSprite` +0x3CC8, set by
  `CursorSprite::HandleCursorWiggling` 0x00533800 when it sees a wiggle of a trainable treat: the
  gesture is `GetCurrentGesture` 0x00517630, the cursor's angle from the pet -- 1 above, 2 below,
  3 / 4 to either side; 0 when a bouncy-ballish prop is near the treat; see "The cursor" below)
  picks the trick: `GetTrickToDo(treat, gesture, prop)` 0x005170B0 draws one of the three
  rows of tier (treat adj 7) × gesture by their strengths; no gesture within three waits → gesture
  0 (the "wait" tricks).  The treat brought to the mouth (ball 10 within 10 px) → StateEatFromHand
  (0x26) → `LearnTrick(1)` (+30 strength, banner 0x1F80) and success; a new gesture while a trick
  is pending → `LearnTrick(0)` (-20 strength; at 0 the row is replaced by a fresh
  `GetRandomNewTrickForThisGesture` at strength 10).
- **The trick plans** (0x64 BounceOnSprite, 0x65 FetchSprite, 0x66 PerformLeftOrRight, 0x67
  PerformMetascript, 0x69 SlideOnWall, 0x6A ToyBalance): each plays its UAction(s); the prop ones
  find a toy (`FindABouncyBallishProp` 0x0050E460, `FindAFetchProp` 0x0050E540, or the trick
  memory's prop token).
- **Rewarded at the right time.** HandleEvents' eat path (`petsensors` near the TrainTricks check,
  `+0x3E30 != -1`) calls `LearnTrick(1)` when the dog eats the treat within 2 × +0x3E08 of it.

### Voice commands do not use trained tricks

`ReactToVoiceInterpretation` (tools/goalvoice.py) uses `GetRandomNewTrickForThisGesture` and fixed
UActions only; nothing in the voice path reads the trick memory.  Only `GetTrickToDo` from PreWait
does.  So training makes the dog more likely to repeat the rewarded trick **when shown the treat
and the same gesture**, not on a spoken command (../voice.md "Not reached by voice:
GoalTrainTricks" is right).

### Findings / bugs kept

- PlanTrickSlideOnWall status 0 tests `|r - 0x40| < 0x32` for both walls 3 and 4 (the right wall
  should be `r + 0x40`): kept.
- PlanTrickBounceOnSprite 2.0 writes the plan's +0x4C (goto) = 0.
- `FindAFetchProp` calls vslot 0x360 (IsSpriteInStrongContainer1) on a possibly NULL sprite.
- `LearnTrick` has no bounds check on (tier × 5 + gesture) × 3 + pick (the port logs `unported`
  when it falls outside the 120 rows).
- `PlanSniffPet` 0x00506190 (plan 0x55) is never set by any goal; GoalSniffPet runs the
  face-to-face Maltoscript.

### The cursor (tools/cursorsprite.py, faithful/cursorsprite.js)

- `CursorSprite::RunUpdate` 0x00533570 runs every frame (g_CursorSprite is in every area's Host
  list, `Area::RealGoToArea` 0x00528108); `XCursor::Update` 0x00434BB0 advances the cursor's
  animation stack once a frame (`PetModule::DoDrawFrame` 0x0056F448, before Oberon::Run).
- `HandleCursorWiggling` 0x00533800 keeps 20 direction samples (1..4: the quadrant of the move
  from the last frame's cursor point).  At 20: ten or more direction changes after runs shorter
  than 4 samples are a wiggle; else the oldest 5 are dropped.  A wiggle: nobody petting and the
  first pet in the area's list finds the held sprite a trainable treat (vslot 0x784) with no
  gesture set -> +0x3CCC = `FindBouncyBallishPropNearSprite(grab)` 0x0050E620; a prop -> gesture
  0 (cursor sequence 0x13, sound 5, banner 0x1680), else gesture = `GetCurrentGesture` (sequences
  0x13 / 0x11 / 0x12 / 0x14, sounds 8 / 9 / 6 / 7, banners 0xD80 / 0xFC0 / 0x1200 / 0x1440); no
  event.  Otherwise (petting, no treat, a gesture already set) event 4 to every pet (sp1 the held
  sprite or the cursor).  The gesture lasts while the cursor's animation for it plays
  (`IsCursorStackEmpty` 0x00434E80: 28 frames from the neutral cursor).
- +0x3CC4 is the number of frames the cursor stayed still (the old notes' "wiggle count"): event
  0x31 every 14 x 0x3C frames in a playscene with g_ShlGlobals+0x30, else every 14 x 0x12C.
- The cursor's animation stack (sequence table 0x0061C830, 23 sequences) has no random frame: no
  draws.  RunUpdate's double-click branch draws (PickFrom2 / PickFrom3 for the sound).
- `FindBouncyBallishPropNearSprite`: the treat's draw rect grown by 0x14; the first toy of
  `GetAllToys(0, NULL, list, 1, 0)` that is not the treat, adj 0 == 6, not held by the cursor and
  overlapping it.  No draws.

### PORT

- The cursor is not in the port's area list: its RunUpdate runs in the RunUpdate pass at the slot
  of the (0-size) cursor rect by the area's key order (`cursorsprite.run_update_slot`); the
  original's FixZOrder sorts it by its draw point like any other sprite (checked).
- The cursor's image (`XCursor::ChangeCursorImage` 0x00434D10) and sounds are events.
- Brainless pets in the area (adoption-kit stand-ins) count as not petting / no trainable treat.
- `g_PetSpriteList` (the trick memory's prop token lookup) is the area's sprites, recursively.
- PlanTrickSlideOnWall's `JumpToEdgeAndClimb2` → state 0x2C StateJumpToEdge is not ported
  (`state.unported 0x2C`).

## More lovers' goals

See tools/goalmore.py's docstring.  ShowOff / GroomOther / SniffPet are StandardFaceToFaceGoalLogic
(tools/goalface.py) with their UAction pairs; SleepTogether walks to a random point, faces front,
and calls the partner (AddGoal for GoalNesting's a30 == 1, else event 0x24 / 0x25); the partner
walks up and docks at one side.  GivingGifts alternates giver and receiver: the first toy not yet
given is fetched, dropped by the partner and added to both pets' +0x48F0 gift lists; the receiver
ends (50 %) with event 0x15 or becomes the giver.

PORT: PlanGivingGifts 13.2 reads the gift list at +0x58 without a bounds check; past the end the
port passes NULL (`unported` event).

## TBD (not ported here)

- CarryPet (goal 0xA 0x004D60C0, plan 0xA 0x004F2B20, StateCarryPetDock 0x00498010; also used by
  GroomCapturedSprite 0x004DD7B0 and PutToBed 0x004E56B0).
- SwitchSprite's plan 0x62 0x005094F0 (the goal is in tools/goalcarry.py).
- TugOnSprite (goal 0x68 0x004EE140, plan 0x6B 0x0050A2E0).  DefendToy, TugOfWarWithSprite1,
  StateTuggee's pet-tugger branch, TuggeeBecomesTugger and TuggeeDraw are ported (carry.md).
