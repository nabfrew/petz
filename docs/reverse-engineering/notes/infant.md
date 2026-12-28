# Carrying a pet, and the newborn's goals

Port: `tools/goalinfant.py` / `faithful/goalinfant.js` (line for line), the baby's side of being carried
in `tools/pethand.py` / `faithful/pethand.js` (StateHeld). Everything
below was read in the disassembly (`tools/x86dis.py`); the decompiler was only a reading aid. Steps are
written `step.phase` (the plan token's +0x78 is step * 4 + phase).

## CarryPet (goal 0xA, plan 0xA)

* `GoalCarryPet::Execute` 0x004D60C0: +0x139 = 0; status 0 -> plan 0xA, a28 / a2c from the goal,
  a30 = 0 (the goal's a30 is never passed on); 3 / 4 -> 5.
* `PlanCarryPet::Execute` 0x004F2B20 (a28 1: the pet is already carried, go straight to 4.0):
  * 0.0 locomote to sp2 (+0x58 = 0, +0x3DA8 = 1, +0x3D70 = 2); 0.1 the own draw rect not overlapping
    the screen rect (g_ShlGlobals+0x2AC) -> +0x6C = IfOffscreenThenAnimateOnscreen, nonzero -> 4.0.
  * 0.2 a2c 1 -> 2.0. 1.0 WaitAndWatchSprite3(sp2, 1, 1); 1.1 sp2's start pose (+0x302C) is its
    MapFromUNeutral(1 / 2 / 0x17) or sp2 is a newborn -> ResetStack(0, 5), 2.0; else the offscreen
    test again; 1.2 step ticks > 15 -> fail, else 1.0.
  * 2.0 `CarryPetDockToPet1` 0x0048E580 (+0x4B20 = sp2, ResetStack(0, 5), state 0x16); 2.3 +0x58++
    > 3 -> fail, else 0.0. **Bug:** 0.0 resets +0x58, so the dock is retried for ever.
  * 3.0 pick up (UAction 0x4C); 3.2 a2c 1 -> a30 1 ? 7.0 : 9.0; 3.3 ticks < 20 -> 0.0, else fail.
  * 4.0 carry: sp1 held or in a container -> sp1 = NULL; sp1 -> locomote to it (+0x3D60 = +0x3E08 / 2);
    a28 1 -> near GetPetDoor 0x004F33E0's rect centre (no door: the screen centre) by
    PickFrom2(rand2(-100, -50), rand2(50, 100)) in x then in y (four rand2 draws and two PickFrom2
    draws, in that order), kept 0x12C from the screen edges, +0x3D88 = 9, +0x3D60 = +0x3E08,
    +0x6C -> +0x3D74 = 1; else a random point: rand2(top, bottom) first, then rand2(left, right).
  * 4.1 sp1 taken away -> 4.0 with sp1 NULL; step ticks > 8 and a28 1 -> 5.0. 5.0 drop (0x4E).
  * 6.0 sp1 -> PushEvent(0x15, sp1) to sp2; reward + success. 7.0 crand(100) < 50 -> LookAtUser;
    PlayUAction4(2). 8.0 pick up again (0x5C; +0x3CC8 = MapFromUBall(0x14), sp2's +0x4B99 = 1).
    9.0 reward + success.
  * Phase 1 of every step: sp2 in a container, held by the cursor or +0x3E10 -> fail.
* `SetPetIAmCarrying` 0x00490440 has no old == new test: picking up the pet already carried (8.0
  after 3.0) sets the baby's +0x4910 again, and StateHeld drops it at once (faithful; the
  self-test's "18 A" state pairs).
* `StateCarryPetDock::Execute` 0x00498010 (0x16): enter -- +0x3CB0/4 = sp2's ball MapFromUBall(2);
  sp2 and the pet on different sides of the shelf -> +0x4B34 = 1, else +0x4B80 = (x, y - 0x14) and
  alignBallToPtSetup(MapFromUBall(3), +0x4B80), +0x4B34 = 0x45; PushUAction(+0x4B34). Each tick: sp2's
  ball moved more than 15 px in x or y -> step status 4; cue 0 -> the rect jumps so that ball 3 is on
  +0x4B80; script end -> status 4 (+0x4B34 1) or 3.

## Its users

* `GoalGroomCapturedSprite::Execute` 0x004DD7B0 (0x27): +0x139 = 1; status 0 -> +0x138 = 1, by
  +0x3C: 0 DetachSprites + CarryPet (0, 1, 1); 1 LookAtSprite1 + plan 0x24 (0x195, 1, 0); 2 CarryPet
  (1, 0, 0). 3 -> +0x3C < 2: +0x3C++, the active token's status 0, UpdateGoals; else Detach, 5.
  4 -> Detach, 5. `PlanGroomCapturedSprite` 0x004F9AD0: 0.0 PlayUAction4(0x5C), 1.0 LookAt +
  0x195, 2.0 pick up (0x5A), 3.0 reward + success.
* `GoalPutToBed::Execute` 0x004E56B0 (0x4B) / `PlanPutToBed::Execute` 0x005025E0 (0x47): the mother
  (a28 1) adds PutToBed (0, 0, 0) to the baby, walks to the bed sp1, docks (1.0: Fudger SetNow
  0x20C8 100, +0x3CB8 = MapFromUBall(0x1C), +0x3C88 = rand2(0x20, 0x40), +0x3C78 = 0x14,
  BounceDockToSprite2), drops the baby into it (the baby's +0x3B80 = the bed, +0x3B90 = 3), 3.0
  crand(100) < 1 (drawn first) or a newborn -> malto 0x163 / 0x164 else 0x161 / 0x162. The baby's
  plan (a28 0) starts at 6.0 (WaitAndWatchSprite3(mother, 0x1B, 1)), 6.1 waits for the mother's
  step >= 3.0 (it restarts the watch every tick: 6.1 always leaves the step). The baby's goal never
  runs while it is carried (StateHeld turns goal processing off): faithful.

## FierceInfant (0x1C, plan 0x1D)

* `GoalFierceInfant::Execute` 0x004DAC60: +0x139 = 0; status 0 -> +0x138 = 1, plan 0x1D, a28 = a2c =
  a30 = the goal's a28.
* `PlanFierceInfant::Execute` 0x004F7670: the initiator (a28 1) adds FierceInfant (0, 0, 0) to sp2,
  waits for sp2 to be in plan 0x1D (0.0 WaitAndWatchSprite3(sp2, 0x1E9, 0), 0.1 15 step ticks ->
  fail), walks to sp1 (1.0), plays 0x1D1 with wide-open eyes (3.0) and mean eyes (4.0), and then
  sits at 5.1 (nothing sends it on). sp2 (a28 0) starts at 13.0: walks to the initiator's ball
  MapFromUBall(0x11), plays 0x1B0 (14.0), 14.1 waits for the initiator's step >= 9.0 (then ResetStack
  and 9.0: the malto 0x15F / 0x160, 12.0 reward + success) -- never reached, and 6.0..8.0 (0x56,
  0x1FE, the dock to sp2's ball 0x10) are reached by nothing. Both end when the other leaves plan
  0x1D or the phase-1 checks fail.

## SuckleSprite (0x63, plan 0x5F, states 0x43 / 0x44)

* The filter (tools/goalfilters.py) wants sp1 a toy with adj 2 == 0x12 (the Milk Bottle,
  Sprite_Milk vtable 0x005A9070) held by the cursor.
* `GoalSuckleSprite::Execute` 0x004ECDD0: +0x139 = 0; status 0 -> plan 0x5F; 3 / 4 -> 5.
* `PlanSuckleSprite::Execute` 0x005089F0: a newborn starts at 5.0; 0.0 DetachSprites, locomote to the
  bottle (+0x3D64 = -0x40, +0x3D6C = +0x3D68 = 0x40, +0x3D74 = crand(100) < 50); 1.0 watch;
  1.1 not held by the cursor -> fail, locomotion target not reached -> 0.0, GetToyDistFromPetMouth
  < 0x14 and GetOtherSuitablePet not in 0x43 / 0x44 -> 2.0; 2.0 `SuckleSprite1` 0x0048FC90
  (+0x4B20, ResetStack(0, 5), state 0x43); 2.2 biorhythm 1 < 0x5F or a newborn -> 4.0; 3.0 UAction
  0x194; 4.0 reward + success; 5.0 WaitAndWatchSprite3(bottle, 0x1AD, 0), 5.1 as 1.1 without the
  locomotion test.
* `StateSucklingStand` 0x00515320: enter -- +0x4A90 = the bottle, its +0x3CA8 = the pet, +0x3CAC =
  3, ShowOrHideBall hides the pet's MapFromUBall(0x13) and the bottle's ball 3, its +0x3B80 / +0x3B90
  = (pet, 2), LookAt the cursor, UAction 0x118 (newborn 0x1AF). Each tick: not a newborn and not in
  0x119 -> distance > 0x4B or rand2(0, 200) == 1 (drawn only when the distance is <= 0x4B) -> pull
  back (targetSprite to the cursor, UAction 0x119, foley 0); distance > 0x64 -> status 4; let go of
  -> a cat (not a newborn, shl+0x30) AttachSprite(bottle, MapFromUBall(0x13)) and 0x44, others
  status 4. Script end: every 10th -> PetJustAteSomething; biorhythm 1 > 0x5F -> crand(100) <
  (trait 0 >= 30 ? 20 : 5) is "full"; +0x4B78 > 10 and full -> status 3; else crand(100) < 20 (or a
  newborn) -> eyes closed, else normal; the UAction again.
* `StateSucklingOnBack` 0x005158B0: UAction 0x11A until full, picked up by the cursor -> status 4.
* PORT: GetToyDistFromPetMouth / GetHandDistFromPetMouth (0x005698D0 / 0x00569980: the toy's ball
  +0x3C70 to the pet's ball GetSnapToUBall) use the toy's location; ShowOrHideBall 0x0042C730 is an
  event. The Milk Bottle held by a pet runs RunUpdateTugging 0x00568CB0, which tools/toybeh/
  Milk_Bottle.py does not have: StateSucklingOnBack raises there (TBD).

## StateNewbornCrawl (5)

* `CrawlToSprite1` 0x0048E780 (tools/born.py; the Nurse / NewbornCrawl plans) sets +0x3DD8 = +0x4B30 =
  the mother. `StateNewbornCrawl::Execute` 0x004C4720: enter -- +0x3DC4 / +0x4B9A / +0x4BA4 /
  +0x3E24 = 0; A = her GetBallPoint(own MapFromUBall(0x10)) + (0, 10); the window +0x4B9C =
  Normalize(PtToPtAngle(her ball MapFromUBall(6), A) + 0x80), +0x4BA0 the same from ball 8, widened
  by 0x14 on each side (which side depends on the MOTHER's +0x4B9C being -5: a field of hers read
  as is); the rotation beyond the window -> UAction 0x22, turn -2, before it -> 0x21, +2; more than 5
  px from A on an axis -> SetDrawPoint 3 px toward it; no turn -> 0x21 + (crand(100) >= 50). Every
  tick: a script end with +0x4B9A set -> SetPlanStepStatus(3); else the turn again, 3 px toward
  her **raw** ball 0x10 (no MapFromUBall, sic), PushUAction, BumpAnyToys. A turn pending: every
  4th tick crand(100) < 0x46 -> Fudger +0x1E0 SetFudgerNow(rotation + turn), inside the window ->
  done turning. Then A again: further than 5 px -> every 4th tick crand(100) < 0x3C -> 3 px toward
  it; within -> +0x4B9A = 1 (arrived). Exit: SetTargetSprite(NULL).

## The baby's side (StateHeld 0x004A4040, tools/pethand.py)

* Enter, carrying a pet (+0x3EF8): kept only when it is the own dependent (FindPetByDependentId
  (+0x4904)), else DetachSprites(-1, 0x29A). End of enter: a dependent (vslot 0x138) held by the
  cursor or carried by anyone but its mother (+0x4906) -> `ILoveYouMom(0x1D)`.
* Carried: the aim target is the carrier's rotation + 0x40; the draw rect moves by (own ball at the
  **carrier's** MapFromUBall(3) index) - own ball MapFromUBall(2) (+ half the ball size for a cat).
* Script end: a mother (+0x4904) whose dependent is not the one carried and further than
  +0x3E08 * 2 -> sound 0x15, UAction 0x79, from the second end on dropped (+0x4BA0 = 1); carried ->
  eyes closed, a newborn whose carrier's +0x3310 is not its own MapFromUBall(3) 0xA7, else 0x75.
* Petting a newborn (StatePetting) -> ILoveYouMom(0x23).
* `PetSprite::ILoveYouMom` 0x0051E6D0 (vslot 0x984): the mother (FindPetById(+0x4906)) drops every
  goal (DeleteAllGoalsBeyondIndex(-1)) and what she holds, then by the argument: 0x1D FollowSprite
  (0x63; 0, 0x1CF); 0x45 Pause (3); 0xA CarryPet (0, 0, 0) and **falls through** into 0x1A: CarryPet
  (0x64; 0, 1) + EnterPetDoor; default GoToSprite; then LookAtSprite1(baby). No mother: the original
  dereferences NULL; the port logs an 'unported' event.
* A carried pet's `UpdateShiftSprite` 0x0045A050: the pet held (+0x330C) is moved so that its free
  ball (+0x3310) is on the holder's (tools/goalexec.py update_shift_sprite since dock.md;
  SetPetIAmCarrying is goalexec's too, and another pet's GetBallPoint is locomote's).
* StateDropped's newborn / dependent branches and IfOffscreenThenAnimateOnscreen: dock.md.
