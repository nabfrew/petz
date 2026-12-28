# Solo goals: Sleep, Hairball, the area-region goals, Eat (tools/goalsolo.py)

Scope: goals a lone pet picks on its own, depth first. **Complete (Execute + every plan + every
state they reach): 87 Sleep (plans 0x36 Metascript, 0x51 SleepOnSprite, 0x23 GoToSprite), 41
Hairball (plan 0x26), 79 RollOnGround (0x4A), 80 RunAround (0x4B), 100 SunYourself (0x60), 106
WatchClouds (0x6D), 24 Eat (plans 0x18 EatCapturedSprite, 0x19 EatDrinkFromBowl, 0x57
SnubSprite, states 0x24 EatCapturedSprite, 0x25 EatDrinkFromBowl; goalexec's 0x41 / 0x54 / 0x5D /
0x61 / 0x36).** The others' states: StateMetascript (petbrain), the walk (locomote),
StateBounceDock / WaitAndWatchSprite3 / PlayDogAction4 (goalexec).
**Skipped: 12 CatNap** (the basket subsystem, §6.1).

## 1. API (wired into petbrain since b7a53de)

- `GoalSoloMixin`: `is_sprite_directly_in_area`, `pick_area_region_rect`, `eyes_tired`,
  `eyes_mean`, `vet_record` (event); Eat's pet members `eat_captured_sprite0`,
  `eat_drink_from_bowl1`, `get_is_eatable_size_object`, `get_is_at_breedable_age`,
  `can_i_snag_hang`, `pet_just_ate_something`, `ingest_sprite`,
  `meet_food_finickiness_requirement`; the food's vslots through the scene behaviour
  (`run.beh[sp['id']]`, AlpoSprite defaults when it has none): `is_sprite_bowl`,
  `is_sprite_drinkable` (PORT false), `get_eaten_size_of`, `get_fully_eaten_size_of`,
  `sprite_eat`, `get_eat_offset_of`, `get_medicated_of`, `set_medicated_of`, `drinkable_drink`.
  `OVERRIDES = ('meet_food_finickiness_requirement',)`: replaces goalfilters' `true` stand-in
  (so goalfilters' IFeelFinickyAbout / the Eat Filter use it too). Module `pick_state(dv)`
  (Allele::PickState 0x00539D20). No own fields beyond `+0x4920` (read with getattr; §5).
- `STATES` {0x24, 0x25}, `PLANS` {0x18, 0x19, 0x26, 0x4A, 0x4B, 0x51, 0x57, 0x60, 0x6D},
  `GOAL_EXECUTES` {0x18, 0x29, 0x4F, 0x50, 0x57, 0x64, 0x6A}.
- `merge_into(petbrain)` = `goalexec.merge_into` then this module's mixin and dicts; petbrain
  runs it at import (the self-test again, which changes nothing); before any `Brain.start()`.
- The bowls' side (tools/toybeh/_sprite_bowl.py, `SpriteBowl`): `get_eaten_size`,
  `get_fully_eaten_size`, `eat`, `get_eat_offset` (static), `get_medicated`, `set_medicated`.
- goalexec's helpers / plans / states are imported, never redefined (`crand`, `cdiv`,
  `_plan_tail`, `_reward_and_succeed`, `_status_3_4_done`, `PLAN_METASCRIPT`, `_selftest_sprite`,
  `_fmt_ev`, `_fmt_draws`, `QUIET_EVENTS`; the mixin's `wait_and_watch_sprite3`,
  `play_dog_action4_full`, `bounce_dock_to_sprite2`, `reset_docking_variables0`,
  `get_control_sprite`, `host_alpo_of`); locomote's `pick_from2`.
- Self-test `python tools/goalsolo.py [variant ...] [seed ...]` (`SOLO_GOALS`): `sleep` (a28 0),
  `sleep-tired` (a28 1, 6000 ticks), `sleep-dog`, `sleep-pillow` (a Blue Tasselled Pillow made at
  (600, 560) before the pet, `SOLO_PREP`: plan 0x51), `hairball`, `roll` (Bulldog, Beach),
  `runaround`, `sun`, `clouds` (seed 4), all in Family_Room / Beach; `eat` (Calico, Green Cat
  Food Bowl), `eat-dog` (Bulldog, Gray Dog Food Bowl), `drink` (Calico, Brown Water Bowl),
  `drink-dog` (Bulldog, White Water Bowl), all in the Kitchen (product 2 has all four bowls). `runaround-z` (Bulldog, a28 =
  0x24) is not in the defaults (§5). The area's EAreaAdj regions are the running scene's
  (petbrain's get_adj_region, tools/xregion.py). Trace: per tick with a
  change: goal / status / mode (+0x3C) / plan / step.phase / state, events, draws named by function
  (this module's, goalexec's and toybeh/_sprite_bowl's).

## 2. Goals

| id | goal | Execute | status 0 | other |
|---|---|---|---|---|
| 0x57 | Sleep | 0x004E8E50 | see below | **+0x139 = 0** |
| 0x29 | Hairball | 0x004DDEE0 | DetachSprites(-1, 0x29A), plan 0x26 (no +0x138) | 3/4 -> 5; **+0x139 = 0**. No draws |
| 0x4F | RollOnGround | 0x004E6720 | +0x138 = 1, plan 0x4A | 3/4 -> 5; +0x139 = 1 |
| 0x50 | RunAround | 0x004E6C50 | +0x138 = 1, plan 0x4B | 3/4 -> 5; +0x139 = 1 |
| 0x64 | SunYourself | 0x004EC1B0 | +0x138 = 1, plan 0x60 | 3/4 -> 5; +0x139 = 1 |
| 0x6A | WatchClouds | 0x004EE880 | +0x138 = 1, plan 0x6D | 3/4 -> 5; +0x139 = 1 |
| 0x18 | Eat | 0x004DA270 | see below | +0x139 = 1 |

**GoalSleep::Execute 0x004E8E50** (mode +0x3C; dword table 0x004E9494). Status 0: +0x138 = 1;
GetWhatThisSpriteIsHolding1(self) is a mouse -> DetachSprites(-1, 0x29A). bed = goal sp1 !=
g_EmptySprite, sp1+0x3B68 non-NULL and `dynamic_cast<Area *>` of it (sp1 hosted by the area
itself) and mode < 3: plan 0x51 SleepOnSprite, mode 2. Else plan 0x36, plan a2c = a30 = 0; goal a2c
== 1 and mode 1 -> mode 2; word +0x4904 == -1, not GetIsDependent (vslot 0x138) and mode < 1 ->
mode 1. Switch: 0: plan 0x23 GoToSprite, plan sp1 = goal sp1, plan sp2 = the g_PetSpriteList pet
whose +0x3698 == +0x4904 (+0x4904 != -1) else == +0x4906 (NULL if none), a28 = 1, a30 = 1, a2c =
+0x3E08 / 2; 1: a28 = 0x1BA; 2: a30 = goal a30, a28 = goal a28 == 1 ? (bed 0x1C1 / 0x1C0) : (bed
0x1BE / 0x1BD); 3: a28 = 0x1C7. Status 3: mode 0 -> 1; 1 -> crand(100) < (dog 60, cat 90) -> 2;
3 -> status 5 (return); 2 -> GetTraitValue2(self, 1) >= 70 and crand(100) < 30 and a dog ->
AddGoal(GoalToken(0x59 SleepWalk, goal priority, g_EmptySprite x2, -1 x3)) and return (status
unchanged); else bio0 = GetPetBiorhythm2(self, 0), m = MapTraitToRange(0, 90, 50) (a28 == 1) /
(0, 75, 40); (bio0 < m and crand(100) < 50) or bio0 > 90 -> mode 3. Then (all but 3 / SleepWalk)
active goal status = 0 + UpdateGoals. Status 4 -> 5. So: lie down (0x1BA), sleep (repeated while
bio0 stays low), wake (0x1C7). A lone adult never gets mode 0 (no dependents).

**GoalEat::Execute 0x004DA270** (+0x139 = 1; mode +0x3C, dword table 0x004DA538). Status 0:
++(+0x134) > 3 -> +0x138 = 1, plan 0x36 with a28 = 0x1F3, a2c = 1, a30 = 0 (give up; return). sp1
NULL / g_EmptySprite -> status 5; in a strong container (vslot 0x360) and not rooted (sp1 vslot
0x264) -> 5. Mode: in a container (vslot 0x35C) and not rooted -> 0; not
MeetFoodFinickinessRequirement (vslot 0x4C0) -> 4; GetIsEatableSizeObject (vslot 0x8FC 0x0051B4F0:
adj 2 == 5, or adj 2 == 0x1F and rooted) -> 3; +0x330C == sp1 (held at the mouth) -> 2; else 1.
0 -> plan 0x61 SwatSprite. 1 -> ResetStack(1, 5); CanISnagHang (vslot 0x3A0, 0x005304C0: true) and
held by the cursor and g_ShlGlobals+0x30 -> plan 0x54 SnagHangFromSprite, else GetAdjValue(1) != 0
(not a cat) -> 0x41 PickUpSprite, a cat -> 0x5D StalkAttackSprite; a28 = 0, a2c = 1. 2 -> plan
0x18. 3 -> plan 0x19. 4 -> +0x138 = 1; ftol(difftime(time(NULL), +0x4920)) < 30 -> plan 0x61,
else plan 0x57 SnubSprite (+0x4920 is 0 from InitPetSprite; PlanSnubSpriteFinicky 0x00506E00, not
pushed by Eat, writes time()). Status 3: plan 0x41 -> 5; mode >= 2 -> 5; +0x134 > 3 and
crand(100) < 50 -> 5 (the draw at 0x004DA321, ../brain.md §3.6; only when +0x134 > 3); else
+0x134 = 0 + restart (active goal status 0 + UpdateGoals). Status 4: held by the cursor and
GetCurrentGoalOf(0x67 TrainTricks, sp1, NULL, 0) -> 5, else restart (+0x134 kept).

## 3. Plans (step = step*4 + phase)

**PlanHairball 0x004F9E30** (plan 0x26; byte table 0x004FA054, dword table 0x004FA038). Status 0
-> 1. 0.0 ResetLocomoteVariables0, crand(100), +0x3D64 = -0x40, +0x3D68 = 0x40, +0x3D74 = draw <
25, LocomoteToPoint2(rand2(L + 100, R - 100), rand2(T + 100, B - 100)) of the screen
(g_ShlGlobals+0x2AC..; **y drawn first**). 1.0 +0x4C = 0, PlayUAction4(0x19A, 0, sp1, sp2, 1). 2.0
crand(100) < 10 -> SetupGoToStep(0x10) (no tail); else +0x4C = 0, UAction 0x19B. 3.0
WaitAndWatchSprite3(sp1, 1, 0). 4.0 +0x4C = 0x14, UAction 0x194. 5.0 reward + success. Standard
tail.

**PlanRollOnGround 0x00503060** (plan 0x4A, if-chain). Status 0 -> 1. 0.0 Area::GetAdjRegion(8)
(g_CurrentArea vslot 0x48) count <= 0 -> PlanFailure (return); rect (rand() >> 2) % count ->
+0x4B88..+0x4B94; +0x70 = rand2(L, R), +0x74 = rand2(T, B); ResetLocomoteVariables0,
LocomoteToPoint2. 1.0 +0x4C = 0, UAction 0x1AA. 2.0 reward + success.

**PlanRunAround 0x00503290** (plan 0x4B; byte table 0x00503674, dword table 0x00503654). Status 0
-> 1. 0.0 a28 == 0x24: +0x4B88 = the screen rect, +0x4AF0 vslot 0x38 at (L + (R - L) / 2, B +
1000), then L += 50, R -= 50, T = B - 50, B -= 25; else region 4 (empty -> PlanFailure; one draw).
+0x70 = PickFrom2(L, R), SetupGoToStep(4) (return). 1.0 +0x4C = 0, ResetLocomoteVariables0, +0x3D76
= 1, +0x3D60 = 2 x +0x3E08, +0x3D70 = 2, +0x70 = (+0x70 == L ? R : L), +0x74 = PickFrom2(T, B),
LocomoteToPoint2. 1.1 a28 == 0x24: LookAtSprite1(+0x4AF0). 1.2 a28 == 0x24: plan ticks/14 <
rand2(4, 7) -> step 1; dog and crand(100) < 50 -> step 3; else tail (status 5 -> step 2); not
0x24: ticks/14 < 15 -> step 1, else crand(100) < 50 -> step 1, else tail. 2.0 reward + success.
3.0 PlayDogAction4(0x7D, 1, sp1, sp2). 3.2 SetupGoToStep(8). Standard tail. The pet runs from one
side of the rect to the other until 15 ticks/14, then 50 % per lap.

**PlanSleepOnSprite 0x005051A0** (plan 0x51; byte table 0x005055D4, dword table 0x005055A0).
Status 0: status 1; GetSpriteHoldingSprite1(sp1) (vslot 0x340) -> SetupGoToStep(4), return; a30 ==
1 -> SetupGoToStep(0xC), return. 0.0 WaitAndWatchSprite3(sp1, 1, 0), EyesTired (0x00530820). 0.2
sp1 held: step ticks/14 > 10 -> PlanFailure, else step 0. 1.0 ResetLocomoteVariables0, +0x3D74 =
crand(100) < 10, LocomoteToSprite1(sp1). 2.0 +0x4C = 0, +0x3B8C = sp1 (XTSmartPtr +0x3B80), +0x3B90
= 3 (-1 for NULL), ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x3CB8 = MapFromUBall(0x1B),
+0x3C88 = own GetSpriteRotation1, BounceDockToSprite2(sp1, -1). 2.3 step 1. 3.0 (crand(100) < 50
and a2c == 0) or IsThisAPet(sp1) -> step 4; else +0x4C = 0, UAction 0x1B9. 3.1 / 4.1 sp1 held ->
step 6. 3.2 a2c == 1 -> step 5. 4.0 +0x4C = 0, UAction a28. 5.0 reward + success. 6.0 +0x3B8C =
NULL, +0x3B90 = -1, ResetStack(2, 5), SupressNextAutoTransition, UAction 0x1FE. 6.2 (tail) step 0.
Tail: phase 1: sp1 in a container -> PlanFailure; sp1 held and 4 <= step < 12 -> SetupGoToStep(0);
phases 2 / 3 standard. (The UActions: PlayUAction4(ua, 0, sp1, sp2, 1).)

**PlanSunYourself 0x00508EE0** (plan 0x60; byte table 0x00509104, dword table 0x005090F0). Status
0 -> 1. 0.0 region 7 (empty -> PlanFailure), rect (one draw), +0x70 = rand2(L, R), +0x74 =
rand2(T, B), ResetLocomoteVariables0, +0x3D64 = -0x40, +0x3D68 = 0x40, LocomoteToPoint2. 1.0 +0x4C
= 0, UAction 1. 2.0 +0x4C = 0, UAction 0x1A8. 3.0 reward + success.

**PlanWatchClouds 0x0050AA60** (plan 0x6D, if-chain). Status 0 -> 1. 0.0 region 6 count <= 0 ->
PlanFailure (no rect is picked); ResetLocomoteVariables0, +0x3D64 = 100, +0x3D68 = -100, +0x70 =
rand2(-200, 200) + L + (R - L) / 2, +0x74 = g_CurrentArea vslot 0x6C GetHorizonAt(&+0x70) + 0x1E,
LocomoteToPoint2. 1.0 +0x4C = 0, LookForward, UAction 0x1A9. 2.0 reward + success.

**PlanEatCapturedSprite 0x004F6570** (plan 0x18, if-chain). Status 0: status 1; +0x3310 ==
MapFromUBall(3) -> SetupGoToStep(4) (return). 0.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A,
NULL, 1). 1.0 VeterinaryHistory::Record 0x0056A970('TREA' 0x54524541, GetPetBiorhythm2(self, 2),
0x3C), EatCapturedSprite0 (0x0048E8C0: ResetStack(0, 5), NewState(0x24)). 2.0 reward + success.
Standard tail. No draws.

**PlanEatDrinkFromBowl 0x004F6700** (plan 0x19; byte table 0x004F6CBC, dword table 0x004F6C80).
Status 0: status 1, byte +0x6C = 0. 0.0 AmIAttachedToSprite1(sp1) -> DetachSprites(-1, 0x29A);
ResetLocomoteVariables0, crand(100), +0x3DA8 = 1, +0x3D6C = 0x40, +0x3D74 = draw < 10, +0x3D78 =
+0x6C, LocomoteToSprite1(sp1). 1.0 DetachSprites(-1, 0x29A), +0x4C = 0, ResetDockingVariables0,
+0x3C74 = 0x49, +0x3CB8 = MapFromUBall(10), LookForward, EyeTrackSprite1(sp1), r = own
GetSpriteRotation1; sp1 adj 7 == 6: +0x3B8C = sp1, +0x3B90 = 3 (+0x3C88 stays -999); else +0x3C88 =
0x32 (0x40 < r < 0x80) / -0x32 (-0x80 < r < -0x40) / r, +0x3B8C = sp1, +0x3B90 = 1 (-1 for NULL);
(+0x3C8C, +0x3C90) = sp1->GetEatOffset(+0x3C88, or r when -999) (vslot 0x25C: AlpoSprite
0x00520C30 (0, 0); Sprite_Bowl 0x00571CE0 (-(clamp(a, -50, 50) / 4), -5)); BounceDockToSprite2(sp1,
-1). 1.1 plan ticks/14 > 30 -> PlanFailure. 1.3 +0x6C = 1, step 0 (dock failed: walk again with
+0x3D78 = 1). 2.0 +0x4C = 0, EatDrinkFromBowl1(sp1) (0x0048E8E0: +0x4B20 = sp1, ResetStack(0, 5),
NewState(0x25)), Record('BFED' 0x42464544, bio 2, 0x3C). 2.2 crand(100) < MapTraitToRange(0, 25,
90) -> step 18. 3.0 +0x4C = 0x48, PlayUAction4(GetPetBiorhythm2(self, 1) <= 95 ? 0x19E : 0x200, 1,
sp1, the cursor, 1). 3.2 step 18. 9.0 ResetLocomoteVariables0, +0x3D6C = 0x20,
LocomoteToSprite1(sp1). 9.1 no holder (GetSpriteHoldingSprite1, vslot 0x340) -> ResetStack(0, 5),
step 0. 10.0 +0x4C = 0x24, PlayUAction4(0x210, 0, sp1, holder, 1). 10.1 IsLocomotionTargetReached(sp1)
!= 1 -> step 9; then as 9.1. 10.2 step ticks/14 > 10 -> PlanFailure, else step 10. 18.0 reward +
success. Tail: phase 1: in a container, not rooted and not step 3 -> PlanFailure; held by another
(not self) and step < 3 -> step 9; phases 2 / 3 standard. Steps 4..8 and 11..17 are unused.

**PlanSnubSprite 0x005069F0** (plan 0x57; byte table 0x00506DA0, dword table 0x00506D78). Status 0
-> 1. 0.0 EyesMean (0x005307A0: fudgers +0x6E8 / +0x630 aim 0x1E, +0x858 / +0x7A0 aim -0x28),
ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1). 1.0
PlayUAction4(0x130, 0, sp1, sp2, 1), SetHeadTracking(1, sp1, 1, 0x9C4, 0). 1.2 (*). 2.0 the same
with UAction 0x132. 2.2 (*); crand(100) < 50 -> step 4. 3.0 ResetLocomoteVariables0, (+0x70, +0x74)
= TargetACornerToAvoidSprite(sp1) (vslot 0x52C), +0x3D76 = 1, +0x3D84 = 7, +0x3DE8 = sp1,
LocomoteToPoint2. 3.2 (*); the corner moved -> step 3. 4.0 reward + success. 5.0 PushEvent(0x15,
sp1, g_EmptySprite), reward + success. (*) = the active goal is Eat and
MeetFoodFinickinessRequirement(sp1) -> step 5 (it changed its mind). Tail: phase 1: sp1 in a
container and not rooted -> PlanFailure; phases 2 / 3 standard. So: walk to the food, sniff
(0x130), turn up the nose (0x132), 50 % walk off to a corner away from it.

Reward + success = HandleRewarded(active goal sp1, g_EmptySprite, 1, 0) (vslot 0x8A4) +
PlanSuccess, as goalexec's `_reward_and_succeed`.

### 3.1 States and the pet's eating members

**StateEatCapturedSprite 0x00499C40 (0x24).** Enter: byte +0x4B7C = 0, PushUAction(0x9F). Exit:
StopAnySocialDiversion (return). Tick: PopScript (popped -> return); cue 2 and +0x3310 !=
MapFromUBall(3) -> AttachSprite(+0x4B20, MapFromUBall(3), 0, -1, 0, 1, 0); +0x4B7C or +0x330C: cue
0 -> +0x4B7C = 1, IngestSprite(+0x330C), +0x3EA4 = 1, step status 3; else script end -> 4; neither
-> 4. No draws of its own.

**StateEatDrinkFromBowl 0x00499E40 (0x25).** Enter: +0x4B34 = 0x19D (drink) for a SpriteDrinkable
(dynamic_cast, RTTI 0x006244C8) or adj 7 == 0xE, else 0x19C (eat); PushUAction(+0x4B34); +0x4B78 =
0; |own rotation| <= 0x40 and adj 7 != 6 -> AttachSprite(+0x4B20, MapFromUBall(3), 0, -1, 0, 0, 1);
+0x4B80 = GetSpriteLocation1(+0x4B20). Exit: GetPetBiorhythm2(self, 4) > 10 -> byte +0x3ED8 = 1;
DetachSprites(-1, 0x29A); return. Tick: PopScript (popped -> return). Cue 4: LookForward,
EyeTrackSprite1(+0x4B20). Cue 0x11: adj 2 == 5 and a Sprite_Bowl (RTTI 0x006244A8) and GetMedicated
(vslot 0x2F8) -> SetMedicated(0) (0x2FC), Record('MSCK' 0x4D53434B, bio 3, 0x3C),
SetPetBiorhythm3(self, 3, 0); eating: crand(100) < 75 or adj 7 == 6 -> PetJustAteSomething; sp->Eat()
(0x258); GetEatenSize (0x254) <= GetFullyEatenSize (0x260) -> ResetStack(0, 5); drinking: a
SpriteDrinkable -> its vslot 0(pet), vslot 4() false -> ResetStack(0, 5); then byte +0x3E39 = 0.
Every tick after: the bowl's location != +0x4B80: |dx| >= 3 or |dy| >= 3 -> step status 4 (return),
else +0x4B80 = it; chin = own vslot 0xF8 ball point of MapFromUBall(3), chin.y - the bowl's
GetSpriteDrawRect1 bottom >= 0 -> DebugLog_stub 0x00411440("chin diff %d"), step status 4 (return).
Script end: ++(+0x4B78); drinking and +0x4B78 > 3 and crand(100) < 10 -> step status 3 (return);
eating: XBrain 1 (hunger, inlined GetPetBiorhythm2) == 100 -> crand(100) < MapTraitToRange(0, 0,
100) -> 3 (else on, with no fully-eaten test); else GetEatenSize <= GetFullyEatenSize -> 3. Then
PushUAction(+0x4B34), PopScript, not popped and cue 4 -> LookForward, EyeTrackSprite1.

**IngestSprite 0x0049A5C0** (vslot 0x4B8): PetJustAteSomething(sp); sp adj 0x10 == 100 or adj 0x11
== 100 -> PushEvent(0xE, sp, g_EmptySprite); PushEvent(0xA, sp, g_EmptySprite); s =
PickState(GetSpriteAttitude(0x25)); (adj 7, s) in (0, 3), (1, 4), (2, 5), (3, 6), (7, 7) -> byte
+0x3E39 = 1 (its favourite food). No draws of its own.

**PetJustAteSomething 0x0049A700** (vslot 0x4BC): a = sp adj 0x11; GetIsAtBreedableAge (vslot 0x46C
-> PetzInfo 0x00556D20: XBrain 8 >= 30) and a > 0: bio 6 < 50 -> XBrain 6 Increment(a);
MapAndPlayPetSound(1). adj 7 == 6 (catnip): XBrain 4 Increment(10), +0x3F38 = sp, return. Else
XBrain 1 Increment(MapTraitToRange(0xF, 3, 6)); n = adj 0xD; q = n / MapTraitToRange(0xF, 0x32,
0x14); n > 0 and q == 0 and percentChance(25) -> q = 1; XBrain 2 Increment(q); PetzInfo+0x38 =
time(NULL).

**MeetFoodFinickinessRequirement 0x0049A890** (vslot 0x4C0; no draws). NULL -> false. t = adj 7;
has = Allele::HasState(GetSpriteAttitude(7), t) (shl: the count is taken mod 32); A =
GetSpriteAttitude(0x28). f = t == 1, adj 2 == 5, trait 0x10 == 0 and (trait 2 < 50 or trait 9 > 0);
g = not f and t == 7 and (trait 0xA > 90 or trait 0 > 80). not has and (f or g) -> false. t in (0xE,
6) or has -> true. bio 1 <= A's centre -> true. Else PickState(GetSpriteAttitude(0x27)) (table
0x0049ADD4 on state - 1): 1 false; 2 adj 0xE > 0; 3 Area_CollectHosts(AdjMatch(8 >= 75, 0x17 >= 75))
has a host whose draw rect, narrowed by 0x14 left and right, holds the food's location; 4 bio 4 >
0; else true. With the port's DataValue(50, 0) attitudes (bits 1, 4, 5; PickState 1): dog food
(adj 7 1) and water (0xE) always pass, cat food (2) only while bio 1 <= 50.

**Sprite_Bowl** (the toy's side): GetEatenSize 0x00571760 = +0x3C74; GetFullyEatenSize 0x005717B0 =
+0x3C88 (3); GetMedicated 0x005717C0 / SetMedicated 0x005717D0 = byte +0x3C8C; Eat 0x00571C00: a
capacity -> left = max(left - bite, 0), level = left ? capacity - left / (100 / capacity) - 1 :
capacity, returns left == 0; no capacity (water) -> nothing, false; then always timer +0x3C84 =
the refill draw (one rand()) and, the frame stack empty, PushGroup(Used[level]); GetEatOffset
0x00571CE0. AlpoSprite defaults: GetEatenSize 0x00520C10 0, Eat 0x00520C20 false, GetEatOffset
0x00520C30 (0, 0), GetFullyEatenSize 0x00520C40 0.

## 4. rand() draws, in order

- Sleep Execute: status 0 none; status 3: mode 1: crand(100); mode 2: [crand(100) when trait 1 >=
  70], [crand(100) when bio0 < m]. Hairball / RollOnGround / RunAround / SunYourself / WatchClouds
  Execute: none.
- Plan 0x26: 0.0 crand(100), rand2 y, rand2 x; 2.0 crand(100). 3.0: WaitAndWatchSprite3's
  percentChance only for the cursor.
- Plan 0x4A: 0.0 rect (crand(count)), rand2 x, rand2 y. Plan 0x60: the same.
- Plan 0x4B: 0.0 [rect], PickFrom2; 1.0 PickFrom2 (y); 1.2 [rand2(4, 7) z] / [crand(100) after 15
  ticks/14], [crand(100) dog z].
- Plan 0x51: 1.0 crand(100); 3.0 crand(100); then StateBounceDock's (goalexec).
- Plan 0x6D: 0.0 rand2(-200, 200).
- Eat Execute: status 3: crand(100) only when +0x134 > 3 (0x004DA321). Status 0 / 4: none.
- Plan 0x18: none (PickUpSprite4 / StatePickUpSprite: goalexec's). State 0x24: IngestSprite ->
  PetJustAteSomething's percentChance(25) (only when adj 0xD > 0 and the quotient is 0).
- Plan 0x19: 0.0 crand(100); then the walk's and StateBounceDock's; 2.2 crand(100).
- State 0x25: cue 0x11 eating: crand(100), [PetJustAteSomething's percentChance(25) when it runs
  and adj 0xD > 0 and q == 0], Sprite_Bowl::Eat's refill-timer rand(); script end: drinking
  crand(100) when +0x4B78 > 3; eating crand(100) when bio 1 == 100.
- Plan 0x57: 2.2 crand(100) (only when (*) fails); the walks'.

## 5. Findings, PORT, TBD

- **PlanRunAround's z branch is dead from GoalRunAround**: the Filter gives a28 = 0x24 for a sprite
  with adj 2 == 0x24, but UpdateGoals' PlanToken::Initialize sets the plan's a28 to -1 and
  GoalRunAround::Execute copies nothing (only plan 0x4B is pushed, by this Execute alone:
  `decomp.py --grep`). So the plan always runs on region 4. Transcribed, unreached.
- GoalSleep's mode 0 (GoToSprite to the parent / dependent) needs +0x4904 / GetIsDependent: never
  reached by the scene pets (adults, no dependents). PORT: the pet-by-token scans are
  `find_pet_by_dependent_id` (None); +0x4906 is read with getattr (-1).
- `is_sprite_directly_in_area`: sp1's host is the area = spritesearch.host_sprite_of None (a held
  toy is in its pet's Host, tools/hold.py; the control-sprite test kept from before is redundant).
- The area regions are wired (petbrain get_adj_region: tools/xregion.py builds the stored rects
  from the scene's `adjRegion` with RealAppend's merging; ../areas.md *Area adj regions*). Region
  10 is JumpThroughHoop's (this note once said LureMouse); BurySprite reads 0. Family_Room /
  Kitchen / Back_Yard `adjRegion` now carry `list` (3), and Back_Yard's 15 other appends (regions
  0, 2, 4, 5, 8, 9, once kept apart as `otherRegions`) are in it, so a Back_Yard pet can now pick
  RunAround / RollOnGround / SniffSprite / BurySprite.
- PORT VeterinaryHistory::Record, SetFudgerNow, EyesTired are events (petfudge applies the
  fudger ones).
- The walk (was TBD): since the walks steer (790fb33) `clouds` seeds 1..4 arrive and end (t1175,
  t537, t1628, t1275) and `runaround-z` seeds 1..4 end (t202..t275). A free brain on the Beach
  (fudgers on, the default) picks WatchClouds at 0x62, walks there in ~50 ticks and plays UAction
  0x1A9 (cat action 1582: `startBlockLoop1(rand(3,10))` of action 1581), ~500..1200 ticks; Calico
  seed 1: t0..t1241, Bulldog seed 1: t0..t352 and t634..t1727. With `petsprite.FUDGE = False`
  (no PetFudge, so no rotation fudger +0x1E0) nothing steers: the walk never arrives and the
  priority-0x62 goal holds slot 0 for all 3000 ticks (Calico / Bulldog seed 1, states 4 / 7, plan
  0x6D step 0.1). That is the debug switch, not the port: the walk needs SetTargetLocation's
  fudger (locomote.md §4).
- `sleep-pillow` seed 1 (was: sleeps past its 2500 ticks): it ends at t2911, faithfully. The bed
  sleep 4.0 UAction 0x1BE (cat action 1237: `startBlockLoop1(rand(2,5))` of 1196, itself loops of
  rand(1,5)) runs t307..t1612; bio0 98 > 90 -> mode 3, plan 0x36 UAction 0x1C7 (cat action 177:
  a random one of six stretch / groom scripts) t1612..t2911. SOLO_TICKS['sleep-pillow'] = 4000
  (Python and JS).
- TBD `roll` (Bulldog): UAction 0x1AA (dog action 1550) ends in the tick it starts, so the plan
  succeeds at once; whether the script is that short in the original is unchecked.
- `sleep`: mode 2's sleep script lasts ~700 ticks (cat), then bio0 > 90 wakes it (mode 3, 0x1C7).
- PORT GoalEat mode 4: `+0x4920` is read with getattr, None = never (the original's 0 is 1970,
  always >= 30 s ago; the port's time(NULL) stand-in starts at 0). PlanSnubSpriteFinicky (the only
  writer) is not ported.
- PORT SpriteDrinkable: no ported sprite is one (Sprite_HotC in the exe, WildWest.dll's
  Sprite_Trough); `is_sprite_drinkable` reads a behaviour's `DRINKABLE` (none) and its vslots 0 / 4
  are an event. The water bowls drink through adj 7 == 0xE.
- PORT the genome attitudes (GetSpriteAttitude) are goalfilters' DataValue(50, 0): MeetFood is
  exact on top of them. petsensors' `pick_sprite_attitude_state` stand-in returns 0 where
  PickState of that DataValue is 1 (inconsistent stand-ins; IngestSprite uses `pick_state`).
- PORT VeterinaryHistory::Record ('TREA', 'BFED', 'MSCK') and EyesMean are events.
- Unreached in the self-tests: modes 0 / 1 / 2 (no food in a container, no non-bowl food in the
  scenes; goalexec's StatePickUpSprite now calls `ingest_sprite` on the captured food), plan 0x19
  steps 3 / 9 / 10 (nobody holds a bowl in the port:
  GetSpriteHoldingSprite1 is None), the medicated bowl.
- TBD `eat` / `drink` end on "chin diff" (0..10 px) after a few mouthfuls: the chin ball's y is at
  or below the bowl's rect bottom. Whether the original's head sits that low in the eat / drink
  scripts is unchecked (ball positions / the bowl rect while attached: tools/locomote / petsprite).
- TBD docking: after the first meal the pet often fails to dock again (StateBounceDock status 4 ->
  1.3 -> walk again), until the plan's 30 ticks/14 run out; it sometimes walks into the other bowl
  (`toy.setVelocity`). Locomote / docking geometry, not Eat's.
- `eat` (Calico, cat food): eats ~12 mouthfuls (bio 1 rises above 50), the chin check ends the
  state, the restarted goal finds cat food no longer meets the finickiness test (mode 4) and runs
  SnubSprite. `eat-dog`: two meals. `drink*`: the water bowls never empty (no capacity).
- No gen_petsprite_fixtures brain case changes (compared tick by tick with Eat's Execute and the
  MeetFood stand-in swapped back): no pet there picks Eat (Family_Room / Back_Yard have no bowl,
  and free Kitchen runs do not pick it either in 1500 ticks).

## 6. Decoded but not ported

### 6.1 12 CatNap (skipped: the basket subsystem)

GoalCatNap::Execute 0x004D6780: **+0x139 = 0**. Status 3: mode (+0x3C, table 0x004D7714 on mode -
1) 1 / 4 -> 3; 2 / 8 -> 1; 3 / 7 -> 6; 6 -> active goal status 5 (return); else mode + 1; then
active goal status 0 + UpdateGoals. Status 4: active goal status 5. Status 0: +0x138 = 1, plan -1,
holding a mouse -> DetachSprites; mode 1: a pet younger than PetzInfo::GetAdultAge (+0x4B74+0x9B0
+0x160 vslot 0xC) searches the area (Area_CollectHosts 0x0048B340 with an AdjMatch adj 2 == 2 list)
with vslot 0x8DC (pick from the list), then crand(100) < 90 and not carrying -> vslot 0x494(sp) == 0
-> mode 7; else with the case shelf (vslot 0x354) the case's host list (Host::GetHostList), crand(100)
< 45 -> mode 8. Then mode 1 searches AdjMatch adj 2 == 7 (+ crand(100) < 10 retry with adj 2 ==
0x12): nothing -> mode 2, else (not held by another) plan 0x41 PickUpSprite with goal / plan sp1 = it,
a2c = 0. Mode 2: the case's host list -> plan 0x61 SwatSprite, nothing -> mode 3. Mode 3: a sprite
with adj 0 == 6, adj 0x17 >= 75, adj 8 >= 75 -> plan 0xD CatNap on it, else mode 4. Mode 4: the same
search (+ case) -> plan 0x61, else mode 5. Mode 5: plan 0xD with a28 = 8, a30 = 1. Mode 6: plan
0x36 UAction 0x1C7. Mode 7: plan 0x29 **InBasket** (a28 = 0, byte +0xAC = 0). Mode 8: plan 0x61.
Mode 0: DetachSprites, plan 0xD, a28 = 0x24, a2c = 0x1BB. Needs: PlanCatNap 0x004F38D0 (1230
bytes), PlanInBasket 0x004FA5B0 with InBasket3 and the basket states 39 JumpIntoBasket 0x00492FC0,
40 PeekFromBasket 0x00493E70, 41 EndPeekFromBasket 0x004942B0, 42 JumpOutOfBasket 0x00494570 (and
17 DroppedInBasket), the vslot 0x8DC / 0x494 pickers and the ManyMatch / AdjMatch area searches.

### 6.2 24 Eat: ported (§2, §3, §3.1)

Corrections to this section's earlier (pre-port) text: the FourCCs are 'TREA' / 'BFED' / 'MSCK'
(the C literal reading, as petsensors' 'CATN'), not 'AERT' / 'DEFB' / 'KCSM'; StateEatDrinkFromBowl's
fully-eaten reset is ResetStack(0, 5), not (1, 5); its script-end test reads XBrain 1 (hunger) ==
100, not a PetzInfo adj; when that test's crand fails the UAction is pushed again with no
fully-eaten test; GoalEat status 3 checks plan 0x41 first and mode >= 2 (not plan != 0x41 and mode <
2 together, same result); status 4's restart keeps +0x134.

## 7. ../brain.md

The addresses of every goal / plan row used here match (§3.6, §3.7). Missing there: GoalSleep,
GoalHairball and GoalCatNap write +0x139 = 0 (as BeOnLedge; the others 1); PlanRunAround's a28 ==
0x24 branch is dead (the Filter's argument never reaches the plan); PlanHairball's random point
draws y before x; PlanWatchClouds checks region 6 only for being non-empty. goalfilters'
GoalEat Filter docstring is right that its draw is the Execute's (status 3, only once +0x134 > 3).
