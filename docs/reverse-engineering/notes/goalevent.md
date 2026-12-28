# The goals the pet events start (tools/goalevent.py, faithful/goalevent.js)

Pet events (tools/petsensors.py HandleEvents) and EmotionFear add goals that had no Execute:
82 RunAwayFromSprite, 93 Sprayed, 25 Emotional, 47 Insanity, 48 InvestigateSprite and 26
EnterPetDoor. tools/goalevent.py transcribes them, their plans and states, and the Event*
handlers a lone pet in a playscene can get.
faithful/goalevent.js mirrors it function for function and draw for draw. Both are installed after
pethand (petbrain.py `_GV.merge_into`, petbrain.js `installGoalEvent`). Their OVERRIDES replace
petsensors' `event_handler` / `event_cursor` stand-ins.

## Goals

| goal | Execute | plans |
|---|---|---|
| 0x52 RunAwayFromSprite | 0x004E7650 | 0x4D RunAwayFromSprite; 0x27 HideBehindSprite (25 %, the case here and not overlapping it); 0x2D JumpToCeiling (cats, climbable walls: Area_Playpen only, TBD) |
| 0x5D Sprayed | 0x004EA7A0 | 0x59 Sprayed -> state 0x40 |
| 0x19 Emotional | 0x004DA5B0 | 0x1A Emotional (a28 the UAction, a2c turn away first, a30 eyes 1 mean / 0 sad); status 3 adds the follow-up goal PlanEmotional 1.0 wrote into the goal's a28 (UAction 0x1F4: 8 BringToyInShame, tools/goalmisc.py) |
| 0x2F Insanity | 0x004DF270 | mode 0: 5 % (not the host) 0x1B EnterPetDoor; in a playscene (g_ShlGlobals+0x274) a dog always, a cat 20 %: 8 BounceOffShelf; else 35 % 0x45 PotatoBug; else 0x2A Insanity. Mode 1: 0x2A with a30 1. Then Pause (0x45) |
| 0x1A EnterPetDoor | 0x004DA8C0 | +0x139 = 0; the host character -> status 4; status 0: +0x138 = 1, 0x1B EnterPetDoor |
| 0x30 InvestigateSprite | 0x004DF710 (Filter 0x004DF700 returns 0) | sp1 in a strong container and not rooted -> done; in a container and not rooted: mode 0, 0x61 SwatSprite (knock it out), then the goal restarts in mode 1: 0x2B InvestigateSprite |

- GoalSprayed sets +0x138 = 1. StateSprayed ends with SetGoalProcessing(1), which then deletes the goal.
- GoalInsanity: status 0 in mode >= 2 runs the status-3 code (the switch on the mode falls into it).
- PlanEmotional 0.0 with no sprite turns to the absolute angle rand2(-10, 10) and not to a
  relative one. This is the original's behaviour and is kept.
- PlanRunAwayFromSprite: 0.0 skips the startle UAction 0x1DC when the sprite is within 2 x
  +0x3E08 or 70 % of the time. 1.0 runs to TargetACornerToAvoidSprite. 2.0 watches. Coming back
  near restarts the plan. Its phase-1 tail succeeds after 10 ticks14 unless the sprite is a pet
  chasing this one.
- PlanHideBehindSprite sets +0x3B70 = -30000. PetSprite::HandleMiscEnvironment
  (petbrain.py) puts 0x32 back once +0x3F08 is cleared.

## Plans 8, 0x1B, 0x45, 0x2B

- **8 BounceOffShelf 0x004F20F0** (table 0x004F25F0 by step*4+phase - 0x38). Status 0: +0x6C =
  emotion 6 > 50, go to 14.0. 14.0: no case -> fail; walk to g_Case (dog sound 0x2E, cat 0x39),
  EyesClosed. 14.1: the ball MapFromUBall(10) inside the case rect shrunk by 20 and |rotation| >
  75 -> 15.0; after 5 step ticks14 fail. 15.0: the case's SetVelocity(ProjectPoint((0, 0), rot,
  25)) (vslot 0x29C), sound crand(7) + 5 (vslot 0x2A8); in an Insanity goal with the shelf not
  minimised, the first case toy that passes crand(100) < 90 is knocked out (MoveAlpoToHere,
  velocity PickFrom2(rand2(-50, -35), rand2(35, 50)) per axis, SetUsed); ResetStack(2, 5),
  SupressNextAutoTransition; 0 < rot < 75 -> SetFudgerNow(+0x1E0, rand2(90, 100)), -75 < rot < 0
  -> rand2(-100, -90); PlayUAction4(0x3E). 15.2: crand(100) < 80 -> 14.0. 16.0 success.
- **0x1B EnterPetDoor 0x004F70E0** (byte table 0x004F75BC, dword 0x004F7594). Status 0: +0x6C =
  emotion 6 > 50; carrying a baby (+0x4904): plan sp2 = it (a warning log when it is not out).
  0.0 GetPetDoor 0x004F33E0 (one draw over the doors; none -> fail), walk to the door + (400, 150)
  (+ (0, 300) in a playscene); 1.0 the same, + (0, 50); 2.0 ResetStack(0, 5), state 0xD
  (StateEnterPetDoor, tools/pethand.py); 2.3 -> 4.0 UAction 0x1F5; 3.0 success; 5.0 fail.
  **In a playscene the target is 300 below the door, off the bottom of the screen**: the pet
  walks there for good (seeds 6, 25) or reaches state 0xD (seed 7). PORT: GetPetDoor finding no
  door in 0.1 / 1.0 / 1.1 does nothing (the original would dereference NULL).
- **0x45 PotatoBug 0x00501ED0** (byte table 0x005020CC, dword 0x005020B4). 0.0 UAction 0x1E2.
  1.0 the point 2.2 x +0x3E08 ahead on screen and crand(100) >= 20 (drawn only then) ->
  PotatoBug2(0x1E7, 50), else 2.0. 1.2 -> 3.0. 2.0 PotatoBug2(0x1E8, 0). 3.0 success.
  PotatoBug2 0x00490870 (vslot 0x73C): +0x4B9C = ftol(MapBiorhythmToRange(8, 90, 100) * n /
  (|sin(rot pi/128 + pi/2)| + 0.75) / 100), +0x4B34 = the UAction, state 0x41. [0x00642590] = pi
  and [0x00642580] = pi/2 are set by static initializers 0x0048DF40 / 0x0048DF60.
- **0x2B InvestigateSprite 0x004FAD60** (byte table 0x004FB56C, dword 0x004FB514). Status 0: no
  sp1 -> fail; sp1 adj 2 in 0x12 / 0x23 / 0xB -> 5.0 at once. 0.0 walk to it (+0x3D60 = 2 x
  +0x3E08). 0.1 / 2.1 a mouse after 15 step ticks14 -> 5.0. 0.2 the cursor -> 6.0. 1.0
  crand(100) < MapTraitToRange(3, 0, 50) (always drawn), adj 8 < 100, not rooted, not held ->
  2.0; else WaitAndWatchSprite3(sp1, 0x1DD + (crand(100) < MapTraitToRange(3, 75, 25)), 1). 1.1
  target lost -> ResetStack, 0.0. 1.2 crand(100) < 50 (always drawn), held or rooted -> 5.0.
  2.0 walk (+0x3DA8 = 1). 2.2 CanIPounce false or adj 8 == 100 -> 5.0. 3.0 held -> 0.0, else
  PounceOnSprite1. 3.3 -> 2.0. 4.0 UAction 0x9A. 4.1 not attached -> 5.0. **5.0
  LearnAboutSprite(sp1), PushEvent(0x15, sp1, Empty), reward + success.** 6.0 the cursor: sp1 =
  the cursor, walk (0x40). 6.2 save its place. 7.0 bounce-dock ball 10 to it; 7.1 moved -> 5.0;
  7.3 > 10 step ticks14 fail, else 7.0. 8.0 second time -> 5.0, else UAction 0x182. 8.1 moved ->
  ResetStack, 6.0. 8.2 < 10 step ticks14 or crand(100) < 50 -> 8.0, else 5.0. Phase-1 tail: sp1
  (not the cursor) in a container and not rooted -> fail; its "ticks >= 30 at step 0.0 / 6.0"
  test can never be true in phase 1 (kept).

## State 0x41 StatePotatoBug (0x00512F50)

Enter: +0x4BA0 = the rotation, bytes +0x4B98 (rolling) = +0x4B99 = +0x4B9A (thrown up) = 0,
the fudgers' +0x34 bytes (+0x214, +0x384) = 0, EyesClosed, PushCatLayeredAction(PickFrom2(0x5B1,
0x412), 1, 0) (one draw), PushUAction(+0x4B34), DecrementTraitValue3 (CharacterSprite's no-op).
Exit: +0x214 = 1, drift targets of +0x1E0 / +0x350 and aim target of +0x350 = 0,
SetGrabbing(NULL, 0). Tick: PopScript. Rolling: the user may grab it (a new press on its rect,
the cursor holding nothing) and throw it (release: speed = round(|mouse move|) / 2, heading
PtToPtAngle; thrown above the horizon: +0x4B9A, speed >= 50, heading
Map0To100ToRange(|a % 100|, 0, 30) * sign); it moves +0x4B9C along +0x4BA0, bounces off the
screen sides (mirror heading), the horizon (0x80 - a when |a| > 0x40) and the bottom (0x80 - a
when |a| < 0x40); a bounce loses |(50 - v) / 3|, layers 0x5B9, and with layer 0 idle
crand(100) < 40 -> PickFrom2(0x5B0, 0x412); speed < 35 loses 3 more, then 1 per tick. Every
third tick, rolling and not held: BumpAnyToys and the other pet's event 0x26. Drift targets
-cos / sin of the heading x max(speed, 75 when 20 < speed < 75) / 2 ([0x00642E28] = pi,
[0x00642E18] = pi/2, static initializers 0x00512570 / 0x00512590). Curled up (not rolling yet):
kept on screen and below the horizon. Script end: crand(100) < 3 -> step status 3; else rolling,
UAction 0x1E3 (stopped) or 0x1E4 (+ layer 0x583). PORT: the curled-up tick's horizon point is an
uninitialised stack local in the original; the port uses the draw rect's top-left. PORT: fdlibm
sin / cos for the x87 fsin / fcos.

PushCatLayeredAction 0x0051A630 (vslot 0x8C8) is now real in both languages (it was goalfilters'
no-op): a cat pushes the raw action as a layered action (PushLayeredAction(a, -1, repeat, layer,
-1)); a dog nothing. Its other caller is goalfilters' event 0xE cat reaction.

## The snowball hit (Snowballz.toy)

Snowballz InitToyExtraCode registers a DLL goal: Goal::Goal(0x4EA0, "snowball_hitBySnowball", 1,
'DEF ') (+0x16 = 1; the DLL class sets +0x18 = +0x1B = 1; vtable 0x10004838) with
SBehaviorRegistry::RegisterGoal 0x004A87F0, which returns its **registry index** (a PetGoalName:
109 for the first goal registered after the exe's own) into +0x3C70. 0x4EA0 is the class word.
The hit (vslot 0x2F0 0x100021C0): unless pet+0x3E10, goal processing off or a newborn, the pet's
GoalManager AddGoal(GoalToken(+0x3C70, 100, Empty, Empty, -1, -1, -1)). The goal's Filter
0x100025F0 returns 0; its Execute 0x10002600: mode 0: crand(100) < 75 -> DetachSprites(10,
0x29A); plan 0x36 Metascript with UAction 0x1D9. Status 3 in mode 0: mode 1 and the goal restarts:
+0x138 = 1, priority 0x63, Metascript with 0x1CA (a2c = a30 = 0). Status 3 in mode 1 / status 4:
done. goalmanager.register_goal / extend_registry (both languages) keep the run's DLL goals; a
pet's registry takes them on when one is handed to it. The exe's 109 come first, then the
areas' (Family Room.env, Back Yard.env, Snow Scene.env: tools/areagoals.py) and
the toys' in the order they are made.

## State 0x40 StateSprayed (0x00512B60)

Enter: SetGoalProcessing(0), ResetStack(2, 5), SupressNextAutoTransition, +0x4B78 = 0,
SetHeadTracking(1, +0x4B20, 0, 0x9C4, 0), PushUAction(+0x4B34). The enter call goes on as a tick.
Tick: if +0x4B98 (a2c != 0), the fuzz is 0 3 6 9 9 7 6 4 2 on every ball (Linez::SetExtraFuzz,
numBallz + the loaded add balls; drawn: tools/draw_pet.py `L.extraFuzz`, see "Extra fuzz" below).
From then on DefuzzPet runs every tick. At +0x4B78 == 5 it calls DetachSprites(100, 0x29A).
PopScript & 1 -> SetGoalProcessing(1). Exit: SetGoalProcessing(1) if processing is off, then DefuzzPet.

## Event handlers

| handler | what |
|---|---|
| EventCursor 0x2F (ClickNothing) | GotPlayedWith, LookAtSprite1(cursor) with +0x3EA4, pc(MapTraitToRange(2, 0, 50)). A cat whose draw fails and whose cursor is above the horizon gets BeOnLedge (5, 0x63). Else FollowSprite (0x1D, 0x4B or 0x62, Empty, cursor, +0x3E08, pc(cat 50 / dog 80) ? 1 : 0x1B, 0) |
| EventCursor 0x31 (wiggled) | EnterPetDoor (0x1A) outside the playscenes. In a playscene, once every 840 x MapTraitToRange(2, 2, 15) wiggles: pc(25) EnterPetDoor, else Lonely (0x33, not ported) |
| EventCursor 0x32 (area changed) | ResetStack(0, 5), Emotional (0x63, a28 0x203, a2c 0, a30 -1) |
| EventIngested (0xA) | DetachSprites(-1, 0x29A), the eaten sprite's SetShouldIBeDeleted(1) (its vslot 0x6C: to the Crib, freed) |
| EventAphrodisiac 0x0049CBD0 (sp1 adj 0x11 set) | n = sp1 adj 0x11. 0x11: breedable -> bio 6 = min(bio 6 + 20, 50), MapAndPlayPetSound(1). 0xE: not breedable or +0x4904 set -> Detach(-1), HandleOnLedge, Emotional (0x63, 0x198, 0, 0); n > 0 -> bio 6 = max(bio 6, n), Detach(0x32), HandleOnLedge, ResetStack(2, 5), Emotional (0x63, 0x199, 0, 0); n <= -2 -> bio 6 = 0, HandleDisciplined, HandleOnLedge, Detach(0x32), Sprayed (0x64, 0x1D9, 1, -1); -1, 0 nothing |
| EventMedicine 0x0049E590 (sp1 adj 0x10 == 100) | only 0xE. sp1 adj 7 0x1A (the Flea Spray Bottle): Record('MFLE', bio 5), bio 5 = 0, bio 3 += 20, bio 3 > 80 -> Sprayed (0x64, 0x1D9, 1, -1); then Detach(-1) and Emotional (0x63, 0x198, 0, 0). adj 7 0x19: Record('MSCK', bio 3), bio 3 = 0 |
| EventCamera 0x0049D1D0 (0x30) | pc(MapTraitToRange(2, 75, 5)), else trait 9 > 50 and pc(80): the active goal's priority <= 0x62 -> Emotional (0x62, 0x202, 0, -1) |
| EventDisciplineToy 0x0049DF40 (sp1 adj 0x12 == 100) | only 0xE: Detach(0x32), HandleDisciplined, HandleOnLedge, Sprayed (0x64, 0x1D9, 1, -1) |
| EventLedgesRemoved (0x3F) | on / going to a ledge: delete all goals, state 0xA; else delete the BeOnLedge slots (the slot after a deleted one is skipped) |
| EventOverDisciplined (0x17) | HandleOnLedge, then delete all goals and add Emotional (0x63, 0x1F7, 0, 0) |
| EventUnfamiliarSprite | trait 3 < 30 and pc(MapTraitToRange(3, 20, 0)) -> RunAwayFromSprite; else InvestigateSprite (0x30) unless one is already there |
| EventWateringCan | **Every event of a sprite with adj 2 == 0x25 draws pc(MapTraitToRange(3, 20, 0)) when trait 3 < 50**, and only then is the id checked. Only 0xE (sprayed) goes on. Cats, or a dog whose draw passed: HandleDisciplined (PORT: logged), bio 6 = 0, Sprayed (0x64, 0x1D9, 1). Other dogs: Emotional with a PickFrom5 UAction and maybe a bark |

HandleOnLedge 0x0049CB60: it returns true within 5 s of +0x3ED0. That field starts at 0 in the
port: the first 5 s of the GoalManager clock. In state 0x30 it also stores the event (+0x3EA8 =
goalledge's f3EAC / f3EBC) and returns true.

The hook the toy port left (tools/toybeh/_grab.py): RunClicksGrabbed / RunClicksDropped push (2 / 3
/ 5, toy, grabber). Their 'petEventFrom' log is now delivered by petsensors.scene_event_args (both
languages).

## Plan 0x2D JumpToCeiling (0x004FBAF0), state 0x32 StateCatJumpToCeiling (0x00512710)

Only with climbable walls (Area_Playpen, not ported: only the self-test and the petsprite fixture
reach it, with `area_get_has_climbable_walls` answering true). The plan: 0.0 JumpToCeiling1(sp1)
(0x0048EA90: +0x4B20 = sp, ResetStack(0, 5), NewState(0x32)); 1.0 the reward and PlanSuccess;
then the usual tail. The state: enter clears +0x4B7C / +0x4B78, ResetStack(1, 5),
SetHeadTracking(0, +0x4B20, 0, 0x7D0, 0), reverse head track (+0x3048) on, EyesSad, ResetStack(2,
5), SupressNextAutoTransition, +0x3CD4 = rotation <= 0 ? -0x40 : 0x40, AlignFudgeBallToPt(0,
+0x3CD4) and AlignBallToPt(ball 6, the pet's x, the screen's top), PushUAction(0x96). Tick: once
up, within +0x3E08 of +0x4B20 -> step status 4. Each script end: the first moves the pet down to
put ball 6 under the screen top (SetDrawPoint - h); +0x4B78 > 3 and crand < 20 -> step status 3;
crand < 30 -> MapAndPlayPetSound(0x16); rotation 0x40 and crand < 20 -> UAction 0x97, else 0x98;
PopScript again. Exit: reverse head track off, LookForward.

## Extra fuzz

Linez::SetExtraFuzz(ball, n) 0x00448AD0 stores +0x1DA70[ball] = n unless the ball's body area
is 0x13 / 0x14 ([Extra Balls], [Extra Head Balls]) or a Flat clothing item covers it (Clothing
+0x18[ball]); the circle code draws the ball with fuzz + that. ClearExtraFuzz 0x00448B10 zeroes
numBallz + numAddBallz (+0xC) entries. StateSprayed sets every ball, UpdatePettingFuzz (pethand)
the last three petted balls; DefuzzPet clears. Port: `L.extraFuzz` (tools/draw_pet.py
set_extra_fuzz / clear_extra_fuzz = faithful/pet.js), copied into the render scene per frame. No
rand() (the ball fuzz offsets are static tables), so only the pixels change.

## TBD

- The Love Potion Bottle's DLL (its own mist RunUpdate with GetAffinity / DoIKnowOfSprite) is not
  ported; EventAphrodisiac is tested with a scene toy given adj 0x11.
- Known sprites: DoIKnowOfSprite reads the matrix (behave.md).
- Every Event* handler is ported: here, tools/goalsolo2.py (Clothed, BackgroundChange),
  goalpaint.py (Paint), goalsocial.py (Pet; IsPetInAnAlignmentGoal 0x0051B430 too), goaltricks.py
  (Treat). HandleDisciplined 0x00517990 is here; LookAtSprite1 0x0048F150 is real in petsensors /
  goalfilters (SetHeadTracking(1, sp, 0, 0x9C4, 0)).
- The cursor's still-frame count (+0x3CC4) for EventCursor 0x31 is set by tools/cursorsprite.py
  HandleCursorWiggling into run.vars['cursorWiggles'].
- 76 ReactToSound is voice driven (only PetSprite::ReactToVoiceInterpretation 0x0056C510 adds it),
  not event driven.
- A held toy follows the pet (tools/hold.py, goalexec.md §1 Holding): Oberon::MoveAlpoToHost
  0x0054A610 into the pet's Host (+0x3430), SetControlSprite 0x00459DB0's +0x3320 / +0x3310 /
  +0x3314, XBallz::SetStackedSprite 0x0042A080 (drawn with the pet's ball), UpdateShiftSprite
  0x0045A050 every tick, DetachSprites' MoveAlpoToHere on release. The knock-out-of-case toy's
  SetVelocity / SetUsed are the toy's own (`set_sprite_velocity`, `set_used`). The travel-scene
  hosts' gifts ride at the mouth (after the first ~20 ticks).

## Self-test

`python tools/goalevent.py [variant ...] [seed ...]` (seeds 1-3 by default, DEFAULT_SEEDS where
those don't show the goal) has two kinds of variant. EVENT_GOALS forces each goal: sprayed,
sprayed-dog, emotional, emotional-turn, runaway, runaway-dog, insanity, insanity-dog (Kitchen, no
case: BounceOffShelf fails at 14.0), insanity-dog-case (with the case: the bounces), insanity-door
/ insanity-door-dog (EnterPetDoor forced), enter-pet-door, insanity-potato / insanity-potato-dog
(PotatoBug forced), investigate, investigate-dog. EVENT_CASES pushes an event: loud near
(Sprayed), loud far (RunAwayFromSprite), overdisciplined, area-changed (Emotional), click-nothing
(BeOnLedge), unfamiliar / unfamiliar-dog (event 0x16: InvestigateSprite), snowball / snowball-dog
(a snowball's hit in Snow_Scene), discipline (the Water Spray Bottle), medicine / medicine-dog (the
Flea Spray Bottle), aphrodisiac / aphrodisiac-dog / aphrodisiac-neg (a brush with adj 0x11),
camera, ingested (a Candy Heart, EVENT_CHECK: deleted), and runaway-ceiling (EVENT_CLIMBABLE). The `_WITH_CASE` variants run with the carrying case and a
300-tick warm-up; EVENT_FORCE_PLAN replaces the goal's first plan choice after its own draws. A
variant passes when the goal starts and leaves slot 0 (EVENT_NO_END: or keeps it), or reaches a
TBD plan, with no unported plan or own goal on the way.
