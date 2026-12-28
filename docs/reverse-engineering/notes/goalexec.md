# Goal Executes, their plans and states (tools/goalexec.py)

Scope: the goals a lone pet picks that had no Execute yet (4000-tick calico run in Family_Room:
PlayFetch 17, StalkAttackSprite 16, Groom 15, MarkTerritory 15, AffectionToCursor 12, GiveGiftSolo
10, GravityGame 10, ChewOnSprite 9, PlayWithSprite 5, BeOnLedge 3, FollowSprite 2). Done first:
the ones needing the fewest new states. **Complete (Execute + every plan + every state they reach):
38 Groom, 56 MarkTerritory, 3 AffectionToCursor (all three branches), 97 StalkAttackSprite,
70 PlayFetch (both branches: the container branch's plan 0x61 SwatSprite with states 0x3E
Swatting / 0x3F MayEndSwatting), 29 FollowSprite, 30 GiveGiftSolo (plans 0x41 PickUpSprite, 6
BringSpriteToSprite, 0x46 PushWithNose, 0x54, 0x61; new states 0x12 BlendDock, 0x1D LeanOnLedge),
15 ChewOnSprite (plan 0x10, state 0x17 BounceToRotation), 71 PlayWithSprite (plans 9
CaptureSprite, 0x43 PlayWithCapturedSprite, 0x5D, 0x61, 0x54, 0x41, 6), 84 SharpenClawsOnSprite
(plan 0x4F; TryToTargetAnEdge6 case 8 only), 14 ChaseSprite (plan 0xF), 91 SniffSprite (plan
0x56).** 33 GravityGame is skipped (its mode 2 needs plan 5 BeOnLedge and the Ledge subsystem,
§6). The others are listed in §6 with what is decoded so far.

## 1. API (not wired into petbrain)

- `GoalExecMixin`: PetSprite / CharacterSprite members Brain lacks. Call `b.init_goalexec()` once
  after `Brain.__init__` (sets +0x4924, +0x4954, +0x4970, the docking fields, the holding fields
  +0x32FC / +0x330C / +0x4940 (None) and the pick-up fields +0x3CC4 = 0, +0x3CC8 = MapFromUBall(3)).
- `OVERRIDES = ('bounce_to_rotation1', 'get_sprite_speed1', 'reset_docking_variables0', 'bounce_dock_to_sprite2',
  'is_sprite_being_held_by_cursor1', 'detach_sprites', 'vm_sprite_330C', 'get_control_sprite')`:
  mixin members that must REPLACE what Brain already has (locomote's docking PORT stubs; the
  cursor test, see §7.2; the holding members, whose Brain versions are `None` / event stand-ins;
  GetSpriteSpeed1, a `0` stand-in in goalfilters). Everything else only fills what is missing.
- Holding: AttachSprite (0x0052FE90, full gate) -> `_hold` = SetControlSprite: +0x32FC (GetControlSprite,
  vslot 0x100), +0x330C / +0x3310 (the sprite at a ball), and the port's other readers
  (`control_sprite`, `pet.s['vars']['held']`) kept in step. DetachSprites (0x005300E0) ->
  EndControlSprite, the held toy's +0x3B8C / +0x3B90 in its `vars` (`s3B8C`, `s3B90`), +0x4940 = held.
  For a real toy (a dict sprite) the effects are real (tools/hold.py, faithful/hold.js): AttachSprite =
  the toy's EndControlSprite, SetGrabbing(pet, 0), SetSpeed(0), SetControlSprite 0x00459DB0 (the
  toy's +0x3320 = pet, +0x3310 = the free ball, +0x3314; XBallz::SetStackedSprite 0x0042A080:
  stack 0 -> drawn with ball[ball], 1 -> the head sprite), Oberon::MoveAlpoToHost 0x0054A610 (out
  of the area into the pet's Host +0x3430: `vars['held_slot']`, NULL holes kept as Host::RemAlpo
  0x0053E760 leaves them). DetachSprites = EndControlSprite 0x00459F50 (EndStackedSprite
  0x0042A1B0), a toy's SetGrabbing(0, pet) + SetSpeed(0), [a != -1: SetSpeed(a), SetAngle (b ==
  0x29A: one draw)], Oberon::MoveAlpoToHere 0x0054A5D0 (back into the area, keeping its velocity).
  Every tick PetSprite::RunUpdate 0x0054E9A0 runs the held sprites (Host::RunUpdate 0x0053D1B0 via
  AlpoSprite::RunUpdate at 0x0054E9C1) and, after HandleCaseZSort, UpdateShiftSprite 0x0045A050
  (0x0054ECE5: the toy's SetHoldPoint 0x00522440 to the pet's GetBallPoint(+0x3310); skipped by the
  +0x492C early returns); RunClicks runs Host::RunClicks (0x0054E563); DisplayBallzFrame draws the
  stacked toy with its ball (0x0042EB48 / 0x0042EE3B) or as the head sprite (0x0042EA8A / 0x0042EAB5,
  XSpeciesInfo +0x70 from FixupBodyAreas 0x00466540) through XSprite::DrawStacked 0x00468690.
  SetUsed (vslot 0x278: `set_used`) calls the toy's own override (AlpoSprite 0x00522A70, Sprite_Bowl
  0x00571AD0, Sprite_Brus 0x00572350, BFly empty); the held / target / host toy's SetVelocity is the
  toy's `set_velocity` (`set_sprite_velocity`). IsSpriteBeingHeldByAPetOrMouse1 0x0052E9F0 is real
  (ChrzMatch over the area's hosts).
- `STATES` {0x12, 0x13, 0x14, 0x17, 0x18, 0x19, 0x1A, 0x1D, 0x1E, 0x1F, 0x20, 0x21, 0x22, 0x3E, 0x3F},
  `PLANS` {2, 6, 9, 0xF, 0x10, 0x1E, 0x34, 0x41, 0x42, 0x43, 0x46, 0x4F, 0x54, 0x56, 0x5D, 0x61,
  0x6C}, `GOAL_EXECUTES` {3, 0xE, 0xF, 0x1D, 0x1E, 0x26, 0x38, 0x46, 0x47, 0x54, 0x5B, 0x61}.
- `init_goalexec` sets +0x3CD4 = 0 (BounceToRotation1's rotation) too.
- `bounce_to_rotation1` (BounceToRotation1 0x0048E550) replaces locomote's stand-in (which left
  +0x3CD4 out and had no state 0x17): PlanGoToSprite's a28 == -3 / -4 turns (locomote 2.0 / 3.0)
  now run StateBounceToRotation and end on its step status. `try_to_target_an_edge6`
  (TryToTargetAnEdge6 0x004905A0): EdgeName 8 only.
- `init_goalexec` also sets the swat fields +0x4944 (paw: 0 = ball 6, else 7), +0x4948 (missed
  once), +0x494C (last target height), +0x4950 (swat style) to 0.
- `merge_into(petbrain)` does all of the above (used by the self-test only); it must run before
  any `Brain.start()` (the registry is built there).
- Self-test `python tools/goalexec.py [variant ...] [seed ...]`; variants `groom`,
  `markterritory`, `affection`, `affection-snag` (MapTraitToRange of traits 0 and 1 forced to 100
  so the snag branch is taken), `affection-dog` (a Bulldog, trait 9 forced to 100 so WantAttention
  is taken), `stalk` (Blue Dog Brush put on the floor in front of the cat), `stalk-far` (the brush
  at 1000,375: the corner run and PreStalking), `stalk-held` (the cat holds the brush in its mouth
  first: plan 0x5D from step 11, the throw), `stalk-clock` (the Cuckoo Clock where it hangs),
  `fetch` / `fetch-dog` (calico / Bulldog holding the brush: PlanPlayFetch from step 5, bring it to
  the cursor, drop, beg). `SELFTEST_SETUP` holds the test-only setups (the attach), run untraced
  before AddGoal; `_selftest_sprite` resolves `'toy:<name>[@x,y]'` (moving a toy also resets its
  toyphys vars so that it rests on the floor: test-only PORT). `fetch-swat` / `fetch-swat-dog`:
  PlayFetch on the coal hosted in a Coal Bag put at (440, 610) (`SELFTEST_PREP`, made before the
  pet; `'hosted:<toy>'` = the first sprite the toy hosts): plan 0x61 and states 0x3E / 0x3F; they
  stop once the goal restarts as a fetch (plan 0x42, `SELFTEST_STOP`). `follow` (calico, the brush
  at 700,560) / `follow-cursor` (Bulldog): FollowSprite with the arguments its Filter gives a lone
  pet (a = +0x3E08, b = 0x1B / 1, c = 0; the variant's 6th item). `gift` / `gift-dog` (the brush on
  the floor, the cursor gets it: PickUpSprite, BringSpriteToSprite, PushWithNose), `gift-held` (in
  the mouth already: mode 2), `gift-swat` (the Coal Bag's coal: mode 0). `chew` / `chew-dog` (the
  brush on the floor: plan 0x41 then 0x10), `chew-held` (in the mouth: plan 0x10 at once); `play`
  (calico: 0x61 / 0x5D, then 6 or 0x43), `play-held` (mode 2 / 3 at once), `play-dog` (plan 9
  CaptureSprite, then 6 or 0x43), `play-dog-held`; `sharpen-here` (sp1 = the point sprite +0x4AF0
  at 515,548 as an area region 9 spot would give it, the cat turned to heading 0x70 first by
  `_setup_face`, test-only: see §7.3); `chase` (a Bulldog after the brush: plan 0xF step 1),
  `chase-pet` (sp2 = a second, brainless calico, `'pet:1'`, added after the pet by
  `SELFTEST_PREP_AFTER`: step 0); `sniff` (Bulldog, the brush). Default: each with seed 1 (stalk
  also seed 6, stalk-far seed 22 only, fetch-dog 1 / 13, fetch-swat seeds 2 / 8, fetch-swat-dog
  seed 9, gift-dog 4, gift-held seeds 2 / 3, gift-swat seed 2, play 4 / 6, play-held 1 / 3,
  play-dog 1 / 2, play-dog-held 3 / 4: `DEFAULT_SEEDS`), plus MarkTerritory seed 3. It prints, per tick with a
  change: goal / status / plan / step.phase / state, the brain events, and the draws made by this
  module's code (named by function) plus a count of the others.

## 2. Goals

| id | goal | Execute | status 0 | other |
|---|---|---|---|---|
| 0x26 | Groom | 0x004DD470 | DetachSprites(-1, 0x29A), +0x138 = 1, plan 0x36 Metascript, a28 = UAction 0x194, a2c = 0, a30 = 0 | 3/4 -> 5; +0x139 = 1. No draws |
| 0x38 | MarkTerritory | 0x004E0E10 | plan 0x34 (no +0x138) | 3/4 -> 5; +0x139 = 1. No draws |
| 0x61 | StalkAttackSprite | 0x004EB850 | plan 0x5D (no +0x138) | 3/4 -> 5; +0x139 = 1. No draws |
| 0x46 | PlayFetch | 0x004E37E0 | sp1 in a strong container (vslot 0x360) -> 5; +0x3C = 0 (sp1 in a container, vslot 0x35C) / 1; 0 -> plan 0x61 SwatSprite, 1 -> plan 0x42 PlayFetch | 3: +0x3C >= 1 -> 5, else the active goal's status = 0 + UpdateGoals (vslot 0x14): after the swat the goal starts over as a fetch; 4 -> 5; +0x139 = 1. No draws |
| 0x1D | FollowSprite | 0x004DB5E0 | plan 0x1E; goal sp2 not g_EmptySprite -> plan sp1 = goal sp1 = goal sp2; plan a28 / a2c / a30 = the goal's (no +0x138) | 3/4 -> 5; +0x139 = 1. No draws |
| 0x1E | GiveGiftSolo | 0x004DBE30 | sp1 in a strong container -> 5; mode +0x3C kept at 3, else 0 (sp1 in a container) / 2 (+0x330C == sp1) / 1 (dword table 0x004DC068); 0 -> plan 0x61; 1 -> plan 0x54 when CanISnagHang (true) and sp1 held by the cursor and shl+0x30, else plan 0x41, plan a28 = a2c = 0; 2 -> plan 6, plan a28 = goal a28; 3 -> strong container -> 5, else plan 0x46, plan sp1 / sp2 = the goal's, plan +0x58 = 0 | 3: mode < 2 -> status 0 + UpdateGoals (the goal goes on: picked up -> carry); 2 -> crand(100) < 50 -> mode 3 + restart (push it with the nose too), else 5; 3 -> 5; 4 -> 5; +0x139 = 1 |
| 0xF | ChewOnSprite | 0x004D85A0 | sp1 in a strong container -> 5; +0x3C = 0 (sp1 in a container) / 2 (+0x330C == sp1) / 1; 0 -> plan 0x61; 1 -> plan 0x54 when CanISnagHang (true) and sp1 held by the cursor and shl+0x30, else plan 0x41, a28 = a2c = 0; 2 -> plan 0x10 | 3: mode < 2 -> status 0 + UpdateGoals (picked up -> chew), else DetachSprites(10, 0x29A) and 5; 4: sp1 in a container or above the horizon (vslot 0x368) -> 5; ++(+0x134) > 3 -> 5; else restart; +0x139 = 1 |
| 0x47 | PlayWithSprite | 0x004E4010 | sp1 in a strong container and not rooted -> 5; +0x3C (dword table 0x004E445C) = 0 (in a container or rooted) / held (+0x330C == sp1): 2 + (crand(100) >= 50) / 1; 0 -> 0x61; 1 -> (sp1 adj 8, adj 2, ledge +0x367C read first) adj 8 == 100 or no shl+0x30 -> 0x61; adj 2 == 0xC and crand(100) < 90 -> 0x61; held by the cursor: cat crand(100) >= 75 ? 0x54 : 0x61, dog 0x54; else cat crand(100) >= 75 ? 0x5D : 0x61; dog crand(100) < 25 -> (on a ledge ? 9 : 0x61), else CanIPounce (true) -> 9; 2 -> plan 0x43, a28 = cat: (not a mouse and sp1 adj 0x24 < 50) PickFrom4(0x9A, 0x9C, 0x9D, 0x9E) else crand(100) >= 75 ? 0x9E : 0x99; dog crand(100) >= 50 ? 0x9B : 0x9A; other >= 20 ? 0x9F : 0x9A; 3 -> plan 6, plan sp2 = goal sp2 = cursor | 3: mode 0, plan 0x61 or mode 1 -> restart; else DetachSprites(10, 0x29A) and 5 (a later `mode == 1 and crand(100) < 25` test is dead code); 4: as ChewOnSprite; +0x139 = 1 |
| 0x54 | SharpenClawsOnSprite | 0x004E8020 | +0x138 = 1, plan 0x4F | 3/4 -> 5; +0x139 = 1. No draws |
| 0xE | ChaseSprite | 0x004D7EB0 | plan 0xF; goal sp2 not g_EmptySprite -> plan sp1 = goal sp1 = goal sp2; plan a28 = IsThisAPet(goal sp1) (0 / 1) (no +0x138) | 3 -> 5; 4: sp1 in a container or above the horizon -> 5; ++(+0x134) > 3 -> 5; else active status 0, +0x3C = 0, UpdateGoals; +0x139 = 1. No draws |
| 0x5B | SniffSprite | 0x004EA1A0 | plan 0x56 (no +0x138) | 3/4 -> 5; +0x139 = 1. No draws |
| 3 | AffectionToCursor | 0x004D4910 | +0x138 = 1; crand(100) < MapTraitToRange(0, 0, 25) then crand(100) < MapTraitToRange(1, 0, 25) -> plan 0x54 with plan sp1 = goal sp1 = cursor, a28 = a2c = 0; else a dog: crand(100) < MapTraitToRange(9, 0, 50) -> plan 0x6C; else plan 2 | 3/4 -> 5; +0x139 = 1. Draws: 1-2 (cat), up to 3 (dog) |

## 3. Plans (step = step*4 + phase; jump tables byte / dword)

**PlanAffectionToCursor 0x004F07C0** (tables 0x004F0B90 / 0x004F0BC4). Status 0: status 1, +0x58 = 0.
0.0 sp2 = cursor, ResetLocomoteVariables0, +0x3D6C = 0x40, LocomoteToSprite1(sp2). 0.2 save the
cursor location in +0x70/+0x74. 1.0 goto 0, LookForward, EyeTrackSprite1(sp2),
ResetDockingVariables0, +0x3CB8 = MapFromUBall(10), +0x3C88 = clamp(own rotation, -0x40, 0x40),
BounceDockToSprite2(sp2, -1). 1.1 cursor moved -> SetupGoToStep(0x14). 1.3 step ticks/14 > 10 ->
PlanFailure, else SetupGoToStep(4). 2.0 +0x58++; > 2 -> step 3; else LookForward, EyeTrackSprite1,
PlayUAction4(0x180, 0, sp2, sp2, 1). 2.1 cursor moved -> ResetStack(0, 5), step 5. 2.2 step
ticks/14 < 10 -> step 2 (no draw); else crand(100) < 50 -> step 2; else on. 3.0 g_ShlGlobals+0x30
== 0 -> step 4, else UAction 0x1DF. 4.0 HandleRewarded + PlanSuccess. 5.0 shl+0x30 == 0 -> step 4,
else UAction 0x181. 5.2 -> step 4. Tail: phase 1 and total ticks/14 > 30 -> PlanFailure; phase 2
-> status 5 + UpdatePlan; phase 3 -> PlanFailure.

**PlanMarkTerritory 0x004FCCC0** (tables 0x004FCF7C / 0x004FCF94). Status 0: status 1; the spot
+0x78/+0x7C = GetStrongestTerritoryMarking (vslot 0x3EC), else w = R-L, h = B-T of the screen:
both >= 200 -> rand2(100, w-100), rand2(100, h-100) (**not offset by L / T**, original), else the
screen centre. 0.0 ResetLocomoteVariables0, crand(100) (drawn before anything is set), +0x3D88 = 4,
+0x3D75 = 0, +0x3D74 = draw < 25, LookForward, LocomoteToPoint2(spot). 1.0 total ticks = 0, +0x64 =
rand2(1, 10), ResetLocomoteVariables0, +0x3D88 = 4, +0x3D75 = 0, +0x3D7C = -1 (never arrives: the
walk circles / sniffs), LocomoteToPoint2(spot). 1.1 total ticks/14 >= +0x64 -> step 2. 2.0
SetTerritoryMarking(own location, 100), PlayUAction4(0x1A1, 1, sp1, sp2, 1). 3.0 reward + success.
Standard tail. In the port the circling walk ends with status 4 after ~100 ticks, so with +0x64 > 7
step 1.3 (no case) fails the plan (seed 1); seed 3 marks.

**PlanSnagHangFromSprite 0x00505F50** (tables 0x00506128 / 0x00506140). Status 0 -> 1. 0.0
ResetLocomoteVariables0, +0x3D60 = 2 x +0x3E08, dog: +0x3D6C = 0x20, +0x3D74 = crand(100) < 50,
LocomoteToSprite1(sp1). 0.1 and 1.1: sp1 not held by the cursor -> PlanFailure. 1.0 dog -> step 2;
cat: CatStalkSprite1(sp1). 2.0 goto 0, SnagPounceOnSprite1(sp1). 3.0 reward + success. Tail: phase
1 with sp1 in a container -> failure; phases 2 / 3 standard.

**PlanWantAttention 0x0050A780** (dword table 0x0050A9EC, no byte table). Status 0: status 1, +0x58
= 0. 0.0 sp1 = cursor, ResetLocomoteVariables0, +0x3D6C = 0x40, LocomoteToSprite1. 1.0 goto 0,
LookAtUser, ResetDockingVariables0, +0x3CB8 = MapFromUBall(0x11), +0x3C88 = -0x40 if own rotation in
[-0x80, 0] else 0x40, BounceDockToSprite2(sp1, -1). 1.3 -> step 2. 2.0 +0x58++ > 2 -> step 3; else
LookForward, PlayUAction4(0xC9, 0, sp1, sp1, 1). 2.1 GetDistanceToSprite1(sp1) > +0x3E08 ->
ResetStack(0, 5), step 0. 2.2 as plan 2's (10 step-ticks/14, then 50 %). 3.0 reward + success.

**PlanStalkAttackSprite 0x00507F20** (cats; byte table **0x00508690**, dword table **0x00508638**;
step fields up to 0x3A). Status 0: ResetStack(0, 5), status 1; already holding sp1 in the mouth
(AmIAttachedToSprite1 and +0x3310 == MapFromUBall(3)) -> step 11. 0.0 ResetLocomoteVariables0;
crand < 50 -> step 2; else TargetACornerToAvoidSprite(sp1), +0x3DDC = sp1, +0x3D64/68 = -0x60/0x60,
+0x3D74 = crand < 50, LocomoteToPoint2, PushUAction(0x61), and on into 0.1: 0.1 nearer than 3 x
+0x3E08 -> step 2; sp1 in a container -> fail. 1.0 PreStalkSprite1. 2.0 CatStalkSprite1 +
PushUAction(0x61). 3.0 goto 8, ResetDockingVariables0, PounceOnSprite1. 3.3 (missed) biorhythm 0 >
50 and crand < 75 -> step 2, else fail. 4.0 (caught) the active goal is Eat (0x18) and crand < 80 ->
step 6; crand >= 20 and shl+0x30 -> PlayUAction4(0x99, 0, sp1, sp2, 1); else a mouse -> step 9,
else step 5. 4.2 a mouse -> step 9. 5.0 PlayUAction4(PickFrom3(0x9A, 0x9E, 0x9D)) (0x260 without
shl+0x30). 6.0 reward + success. 9.0 (mouse) crand < MapTraitToRange(1, 90, 60) -> (crand < 50 ?
step 14 : step 10); else UAction 0x9E. 9.2 crand < 75 -> step 6. 10.0 ResetPickUpVariables0,
+0x3CC8 = MapFromUBall(3), PickUpSprite4(sp1, 0x5A, NULL, 0). 10.2 sp1's +0x3D98 = this pet. 11.0
ResetLocomoteVariables0, +0x3D78 = 1, +0x3D74 = crand < 25, walk to (rand2 x, rand2 y) of the screen
(**y drawn first**). 11.2 crand < 25 -> step 13. 12.0 WaitAndWatchSprite3(cursor, 1, 0). 12.2 crand
< 50 -> (crand < 50 ? step 6 : step 11). 13.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(0x14),
PickUpSprite4(sp1, 0x5C, NULL, 0). 14.0 ThrowSprite1(0x51). 14.2 -> step 6. Tail: phase 1: sp1 in a
container -> fail; steps 4.x / 5.x not holding sp1 -> fail; phases 2 / 3 standard.

**PlanPlayFetch 0x00500A40** (byte table 0x00501C3C, dword table 0x00501B84, step fields 0..0x52;
sp1 the toy, sp2 the thrower: the cursor or a pet). "held" below = IsSpriteBeingHeldBySprite2(sp1,
sp2) (0x0052EC20: sp2 the cursor -> IsSpriteBeingHeldByCursor1(sp1), else sp2 a pet / mouse whose
GetControlSprite is sp1); "reset" = ResetStack(1, 5) before the SetupGoToStep; "reward chance" =
step +0x3C (ticks / 14) > 15 and crand < MapTraitToRange(2, 3, 8). Status 0: status 1; sp1 NULL or
adj 8 == 100 -> fail; +0x6D = crand < 20 and a dog (one draw; adj 1 read only after a pass);
LookAtSprite1(sp1); not held -> step 3 (no reset).
- 0.0 holding sp1 -> step 5; else ResetLocomoteVariables0, +0x3D60 = 2 x +0x3E08,
  LocomoteToSprite1(sp1), PushUAction(0x5D). 0.1 / 2.1 not held -> reset, step 3.
- 1.0 goto 0, LookAtSprite1, PlayUAction4(beg, 1, sp1, sp2, 1), beg = 0x25A without shl+0x30, else
  0x1D2 adult / 0x1D3 (neg/sbb). 1.1 IsLocomotionTargetReached(sp1) != 1 -> step 0; not held ->
  reset, step 3; a dog and GetSpriteSpeed1(sp1) > 100 -> reset, step 2. 1.2 sp2 a pet -> its
  PushEvent(0x18, NULL, this); held -> reset, step 1.
- 2.0 PushDogAction(0x144). 2.2 / 4.3 reset, step 0.
- 3.0 holding -> step 5; sp1 adj 0x22 >= 50 and speed > 0 (flying) -> step 14; else
  ResetLocomoteVariables0, +0x3D77 = 1, +0x3D7C = -1, CanIPounce (always true) -> +0x3D88 = 2 (the
  catch walk: StateLocomote sets +0x3D90 = 0x53 when it intercepts), LocomoteToSprite1(sp1). 3.1
  +0x3D90 != -1 -> step 4; held -> reset, step 0; held by a pet / mouse or the cursor -> reset, step
  5; speed < 5 -> +0x3D88 = 0, +0x3D7C = 5. 3.2 step 12 (19 if not CanIPounce).
- 4.0 goto 0, ResetDockingVariables0, SkidorJumpDockToSprite2(sp1, +0x3D90). 4.1 / 16.1 held ->
  step 0. 4.2 reward chance -> reward + success.
- 5.0 ResetLocomoteVariables0, +0x3D60 = +0x3E08, +0x3D78 = 1, +0x3D6C = 0x40,
  LocomoteToSprite1(sp2), PushUAction(0x5D). 5.2 not holding -> +0x58 = 0, reset, step 7; +0x6D
  and crand < 50 -> step 8.
- 6.0 not holding -> step 7; sp2 the cursor -> DropSprite2(0x4E, NULL), else ThrowSprite1(0x50).
  6.2 reward chance -> reward + success; +0x6D -> +0x80 = sp1's location, +0x88 = sp2's, step 8;
  else +0x58 = 0.
- 7.0 +0x70 = sp1's location; shl+0x30 and crand < 20 -> PlayUAction4(0x1DF, 0, ...); else
  PlayUAction4(PickFrom2(beg, 3), 1, ...). 7.1 held -> reset, step 0; sp1 moved more than +0x3E08
  (RoundHalfAway): GetSpriteHoldingSprite1 NULL -> step 3; a pet whose GetGoalInfo5 plan is 0x42 ->
  on; any other holder -> fail. 7.2 sp2 a pet -> PushEvent(0x18); ++(+0x58) < 2 -> step 7; crand <
  MapTraitToRange(2, 25, 75) -> step 18, else step 7.
- 8.0 PlayDogAction4(0x149, 1, sp1, sp2). 8.1 held -> reset, step 0; not holding and sp1 not at
  +0x80 -> reset, step 0; sp2 not at +0x88 and nearer than 200 -> not holding: reset, step 9;
  holding: step 10; else crand < 5 -> step 18.
- 9.0 / 20.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x4C, NULL, 0). 9.3 / 12.3 / 13.3 / 19.3
  step 0. 13.2 / 20.2 step 5.
- 10.0 ResetLocomoteVariables0, TargetACornerToAvoidSprite(sp2), +0x3D76 = 1, +0x3DDC = sp2,
  LocomoteToPoint2 (keep-away). 11.0 WaitAndWatchSprite3(sp2, 1, 1). 11.1 sp2 nearer than 2 x
  +0x3E08 -> crand < 50 ? step 10 : SetupGoToStep(0x2E) (straight to 11.2). 11.2 +0x6D = 0, step 5.
- 12.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1). 13.0 ResetPickUpVariables0,
  PickUpSprite4(sp1, 0x5A, NULL, 0). 13.1 not holding -> step 0.
- 14.0 ResetLocomoteVariables0; x = rand2(L + 2m, R - 2m) (m = +0x3E08; both = L + (R - L) / 2
  when that is empty), y = sp1's y + m, +0x3D76 = 1, +0x3D75 = 0, LocomoteToPoint2; plan unchanged
  -> LookAtSprite1(sp1). 14.1 sp1 stopped -> step 3.
- 15.0 WaitAndWatchSprite3(sp1, 0x1E, 0). 15.1 stopped -> reset, step 3; a dog with dy = own y -
  sp1's y < 2m, |dx| < m and start pose MapFromUNeutral(0xB) -> reset, step 16; dy in 25..2m ->
  held: reset, step 0; else step 14. 15.2 step 15.
- 16.0 goto 0, ResetDockingVariables0, +0x3CCC = GetAndrewFuturePoint(7, draw-point log 0, log 1),
  SkidorJumpDockToSprite2(sp1, 0x39). 16.2 reward chance -> reward + success, else step 5. 16.3
  step 17. 17.0 WaitAndWatchSprite3(sp1, 1, 0). 17.2 step 14. 18.0 reward + success.
- 19.0 ResetDockingVariables0, +0x3C74 = 0x4A, BounceDockToSprite2(sp1, -1).
- Tail: phase 1: sp1 in a container -> fail; phases 2 / 3 standard.

**PlanSwatSprite 0x00509160** (dword table 0x00509448, step fields 0..8). cone = GetSwatCone(0)
(0x0054C3A0: 0x1E). Status 0: status 1, +0x6C = 0; sp1 in a container -> +0x50 = rand2(20, 30),
cone = GetSwatCone(1); else +0x50 = rand2(10, crand < 50 ? 15 : 30). 0.0 ResetLocomoteVariables0,
+0x3D6C = cone, +0x3D60 = +0x3E08 / 2; IsShelfHere0 and sp1 in the shelf and sp1's y - the case
rect's top < 100 -> +0x3D60 = +0x3E08; +0x3D78 = +0x6C, +0x6C = 0, +0x3D70 = 2, LocomoteToSprite1.
1.0 goto 0, SwatSprite1(sp1) (ResetStack(0, 5), +0x4B20, NewState(0x3E)). 1.1 sp1 out of its
container and farther than +0x3E08 -> +0x6C = 1, step 0. 2.0 reward + success. Tail: phase 1: plan
ticks / 14 > +0x50 -> reward + success; a mouse in a container -> fail; phases 2 / 3 standard.

**PlanFollowSprite 0x004F7D10** (plan 0x1E; dword table 0x004F7FE0, step fields 0..6, no byte
table; sp1 the sprite followed, a28 the arrival distance (-1: keep the default), a2c the UAction to
watch with (0x1CF: whine), a30 == 1: tell sp1). Status 0: status 1; a30 == 1 -> sp1->PushEvent(0x20,
g_EmptySprite, this pet) (vslot 0x77C); +0x50 = rand2(10, 20). 0.0 ResetLocomoteVariables0, +0x3D6C
= 0x20, a28 != -1 -> +0x3D60 = a28; a2c == 0x1CF -> +0x3D84 = 0x19, +0x3D74 = 0; else +0x3D74 =
(plan ticks/14 == 0 and crand(100) < 50); LocomoteToSprite1(sp1). 1.0 goto 0, WaitAndWatchSprite3(sp1,
a2c, 1). 1.1 IsLocomotionTargetReached(sp1) (vslot 0x524) != 1 -> step 0 (return). 1.2 sp1 a pet
(vslot 0x270) whose active goal token (its GoalManager vslot 0xC) runs this plan id (+0x44) at the
same step (+0x78 / 4) -> reward + success; else step ticks/14 > 5 -> reward + success, else step 1
(return). Tail: phase 1: sp1 in a container and not rooted -> fail; plan ticks/14 >= +0x50 ->
reward + success; phases 2 / 3 standard.

**PlanPickUpSprite 0x004FFEC0** (plan 0x41; byte table 0x005009C8, dword table 0x0050096C, step
fields 0..0x30; a28 the hold stack -> +0x3CC4, a2c == 1: forget the sprite once held). Status 0:
status 1, +0x6C = 0. 0.0 sp1 g_EmptySprite -> fail; sp1 on a Ledge (sp1+0x367C): a cat, or a dog
younger than GetJuvenileAge (GetPetBiorhythm2(self, 8)) -> fail, plan ledge (+0xC0) = it, its
+0x28 set (the Ledge ctor's first bool, not "high": goalledge.md) -> step 9; holding sp1 at MapFromUBall(3) -> step 7, at MapFromUBall(0x14) -> step 5;
DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3D74 = crand(100) < 10, asleep -> +0x3D84 =
0, a2c == 0 -> +0x3D88 = 1, +0x3DA8 = 1, (not CanISnagHang and sp1 held -> +0x3D6C = 0x20), +0x6C
and IsShelfHere0 and the shelf edge between -> +0x3D78 = 1, +0x3D70 = 2, LocomoteToSprite1(sp1).
0.1 +0x3D8C == 1 and sp1's speed 0 -> step 1. 0.2 (not CanISnagHang and sp1 held by another ->
+0x58 = 0, step 6); speed > 5 -> step 4 (CanIPounce) / 2, else step 2. 1.0 goto 0,
ResetDockingVariables0, +0x3C7C = 1, BlendDockToSprite1(sp1). 1.2 -> 7. 1.3 -> 0. 2.0 goto 0,
ResetDockingVariables0, +0x3C74 = 0x4A, BounceDockToSprite2(sp1, -1). 2.3 +0x6C = 1, step 0. 3.0
sp1 empty -> fail; ResetPickUpVariables0, +0x3CC4 = a28, the a2c rule (a2c == 1 and sp1 a
CharacterSprite (vslot 0xC GetIsChrz) -> a2c = 0; still 1: the active goal's sp1 (when it is the
plan's) and the plan's sp1 become g_EmptySprite; else +0x4C = 0), PickUpSprite4(sp1, 0x4C, NULL, a2c
!= 0). 3.2 -> 7. 4.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1). 4.3 +0x6C = 1, step 0.
5.0 as 3.0 (no empty test) with UAction 0x5B for a dog in a lie-down neutral
(IsThisADogLieDownNeutral(+0x302C) 0x0051A710: 8, 0x19, 0x59, 0x5A), else 0x5A. 5.2 -> 7. 6.0
PlayUAction4(0x262, 0, sp1, sp2, 1). 6.1 sp1 held and within 2 * +0x3E08: ++(+0x58) > 14 *
MapTraitToRange(2, 8, 2) -> ResetStack(0, 5) + fail; else ResetStack(0, 5), step 0. 6.2 -> 6. 7.0
reward + success. 9.0 goto 0, +0x4AF0 at (sp1.x - 0x19, GetHorizonAt + 5), ResetLocomoteVariables0,
+0x3D64 = 100, +0x3D68 = -100, +0x3DDC = sp1, LocomoteToSprite1(+0x4AF0). 10.0 goto 0,
ResetDockingVariables0, +0x3CB8 = MapFromUBall(6), +0x3C88 = 0x80, BounceDockToSprite2(+0x4AF0, -1).
10.3 step ticks/14 > 10 -> fail, else step 10. 11.0 goto 0, LeanOnLedge2(plan ledge, sp1). 12.0
reward + success. Tail: phase 1 and sp1 non-NULL: held by this pet -> `step < 0x10 and step >=
0x18` (never true: dead reward); else sp1 in a container -> fail, held by someone (CanISnagHang
always true) -> fail; phases 2 / 3 standard.

**PlanBringSpriteToSprite 0x004F1C70** (plan 6; byte table 0x004F1EA4, dword table 0x004F1E88).
Status 0: status 1; +0x3310 == MapFromUBall(3) (already in the mouth) -> step 1. 0.0
ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A, NULL, 0). 1.0 ResetLocomoteVariables0, +0x3D6C =
0x20, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp2). 2.0 goto 4; not holding sp1 -> step 3, else
DropSprite2(0x4E, NULL). 3.0 WaitAndWatchSprite3(sp2, 1, 0). 3.2 crand(100) < 75 and a28 == 0 ->
step 3. 4.0 reward + success. Tail: phase 1 before step 2 and not holding sp1 -> fail; phases 2 / 3.

**PlanChewOnSprite 0x004F44C0** (plan 0x10; byte table 0x004F4A4C, dword table 0x004F4A20, steps
0..0x16). Status 0: status 1, +0xB4 = 0 (the chew UAction), +0x58 = 0. 0.0 ResetLocomoteVariables0,
+0x3D74 = crand(100) < 25, LocomoteToPoint2(rand2(L, R), rand2(T, B)) with **y drawn first**. 0.2
plan ticks/14 = 0; the quadrant of the own location against the screen centre (L + (R-L)/2,
T + (B-T)/2; `<=` / `>=` tests in the order left-above -0x20, right-above 0x20, left-below -0x40,
else 0x40) -> +0x50; |heading - +0x50| < 0x20 -> step 2, else +0x50 = rand2(+0x50 - 0x20, +0x50 +
0x20). 1.0 LookForward, BounceToRotation1(+0x50). 1.3 step ticks/14 > 10 -> fail, else step 1. 2.0
+0xB4 != 0 and crand(100) >= 10 -> step 4 (keep chewing as before; no draw on the first pass).
shl+0x30 and a dog: crand(100) < MapTraitToRange(0, 10, 50) -> +0xB4 = 0xA0, +0x5C =
MapFromUBall(3), held there (+0x3310) -> step 4, else +0xB0 = 0x5A. Otherwise (also a dog whose
draw failed): no shl+0x30 -> +0xB4 = 0x25C; else +0xB4 = 0xA1 + (crand(100) < (sp1 adj 7 == 0xC ? 90 :
50)); +0x5C = MapFromUBall(0x14); held there -> step 4, else +0xB0 = 0x5C. 3.0 goto 0,
ResetPickUpVariables0, +0x3CC8 = +0x5C, PickUpSprite4(sp1, +0xB0, NULL, 0). 4.0 goto 0,
PlayUAction4(+0xB4, 0, sp1, sp2, **0**). 4.2 plan ticks/14 < 45 -> step 2; crand(100) <
MapTraitToRange(0, 75, 25) -> step 2; held at MapFromUBall(3) -> reward + success; else on. 5.0
ResetPickUpVariables0, +0x3CC8 = MapFromUBall(3), PickUpSprite4(sp1, 0x5A, NULL, 0). 5.2 reward +
success. Tail: phase 1: sp1 in a container or not held (AmIAttachedToSprite1) -> fail; 2 / 3.

**PlanCaptureSprite 0x004F2660** (plan 9; byte table 0x004F2AA8, dword table 0x004F2A80, steps
0..0x30). Status 0: status 1; AmIAttachedToSprite1(sp1) (result unused); sp1 adj 8 == 100 -> fail.
0.0 sp1 on a ledge (+0x367C): not a dog or younger than GetJuvenileAge -> fail; plan +0xC0 = the
ledge; its +0x28 set -> step 9. ResetLocomoteVariables0, crand(100), +0x3DA8 = 1, +0x3D6C =
0x40, +0x3D70 = 2, +0x3D74 = draw < 10, LocomoteToSprite1(sp1). 1.0 goto 0, ResetDockingVariables0,
PounceOnSprite1(sp1). 1.3 step 0. 2.0 reward + success. 9.0..12.0: PlanPickUpSprite's ledge steps
(+0x4AF0 at (x - 0x19, horizon + 5), walk with +0x3D64 = 100 / +0x3D68 = -100, BounceDock with ball
6 at 0x80, 10.3 step ticks/14 > 10 -> fail else step 10, 11.0 LeanOnLedge2(ledge, sp1), 12.0
reward + success). Tail: phase 1: sp1 in a container, or held by another -> fail; 2 / 3.

**PlanPlayWithCapturedSprite 0x00501CD0** (plan 0x43, no table). Status 0: status 1; +0x3310 ==
MapFromUBall(0x14) -> step 1 (return). 0.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(0x14),
PickUpSprite4(sp1, 0x5C, NULL, 0). 1.0 PlayUAction4(a28, 0, sp1, sp2, 1). 2.0 reward + success.
Tail: phase 1 and not holding sp1 -> fail; 2 / 3. No draws.

**PlanSharpenClawsOnSprite 0x00504990** (plan 0x4F; byte table 0x00504F88, dword table
0x00504F70, steps 0..0xC). Status 0: status 1, +0x58 = 0. 0.0 ResetLocomoteVariables0; sp1 the point
sprite +0x4AF0: target its GetDrawPoint + (0, 0x32), window (100, -100) (facing away); else +0xA0..
+0xAC = sp1's draw rect, sp1's Ledge (+0x3678) NULL -> fail, +0xBC = TryToTargetAnEdge6(8, 0, ..)
(0 -> fail), x = edge 6 ? r.L - +0x3E08 : r.R + +0x3E08, y = r.B, window = its a / b. +0x3D64 /
+0x3D68 = window, +0x3D74 = crand(100) < 50, +0x3DDC = sp1, LocomoteToPoint2. 1.0 point sprite: rot
0x80; else +0x3B8C = sp1, +0x3B90 = 3, x = (sp1 adj 2 == 0x17 ? loc.x -/+ 10 : r.L / r.R), y = r.T +
0x14, rot = -0x40 / 0x40, +0x4AF0 at GetBallPointAfterSimulation(ball 4, UAction 0x4B, -1, rot, (x,
y), ball 6) with y raised to r.B - 0x14 at least. ResetDockingVariables0, +0x3CB8 = MapFromUBall(4),
+0x3C88 = rot, BounceDockToSprite2(+0x4AF0, -1). 1.3 ++(+0x58) > 2 -> step 3 (success without
scratching), else step 1. 2.0 PlayUAction4(0x1A3, 1, sp1, sp2, 1). 3.0 sp1 not the point sprite ->
own PushEvent(0x15, sp1, g_EmptySprite); reward + success. Tail: phase 1 and a real sp1: not the
case and in a container -> fail; its rect's left / right / top moved -> ResetStack(0, 5), step 0;
2 / 3.

**PlanChaseSprite 0x004F41D0** (plan 0xF; dword table 0x004F4444, steps 0..0xC). Status 0: status
1; sp1 a pet and a28 == 1 -> step 0, else step 1 (return either way). 0.0 sp1->PushEvent(0x22,
g_EmptySprite, this), LookAtSprite1(sp1), PlayUAction4(0x1CF, 0, sp1, sp2, 1). 0.1 sp1's active goal
is 0x52 RunAwayFromSprite -> ResetStack(1, 5), step 1. 0.2 step ticks/14 > 5 -> fail, else step 0.
1.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D76 = 1, +0x3D78 = 1, +0x3D84 = 0x19,
LocomoteToSprite1(sp1), PushUAction(0x61). 2.0 PlayUAction4(0x1CF, 0, sp1, sp2, 1); plan unchanged
-> LookAtSprite1(sp1). 2.1 GetDistanceToSprite1(sp1) < a28 -> fail. 3.0 reward + success. Tail:
phase 1: sp1 in a container -> fail; 2 / 3. No draws.

**PlanSniffSprite 0x00506720** (plan 0x56; byte table 0x005069A0, dword table 0x00506984, steps
0..0xC). Status 0: status 1. 0.0 sp1 g_EmptySprite -> fail; ResetLocomoteVariables0, +0x3D60 =
0x32, +0x3D6C = 0x20, +0x3D88 = 5, +0x3D75 = 0, +0x3D70 = 2, LocomoteToSprite1(sp1). 1.0
PlayUAction4(0x1A2, 0, sp1, sp2, 1). 1.2 crand(100) < 80 -> step 3. 2.0 goto 0,
ResetLocomoteVariables0, +0x3D88 = 4, +0x3D75 = 0, +0x3D7C = -1, +0x3D78 = 1, LookForward,
LocomoteToSprite1(sp1, or +0x4AF0 for g_EmptySprite). 2.2 plan ticks/14 < 15 -> step 2; crand(100)
< 20 -> step 2; else on. 3.0 reward + success. Tail: phase 1 and sp1 not g_EmptySprite: in a
container or held by another -> fail; 2 / 3.

**PlanPushWithNose 0x00502120** (plan 0x46; byte table 0x00502580, dword table 0x00502550).
Status 0: status 1, +0x4BA4 = 0 (tries; StateSpinOnAFoot's angle field), sp1 adj 8 == 100 -> fail.
0.0 DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3DA8 = 1, +0x3D6C = 0x20,
LocomoteToSprite1(sp1). 1.0 goto 0, ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x4AF0 at
sp1, +0x3CB8 = MapFromUBall(0x18), SetHeadTracking(1, sp1, 1, 0x9C4, 0), BounceDockToSprite2(+0x4AF0,
-1). 1.2 +0x4BA4 = 0. 1.3 +0x4BA4 < 3 -> ++, step 0; else step 6. 2.0 +0x4B9A = 1, LookForward;
farther than +0x3E08 -> step 6; else PlayUAction4(0x56, 0, sp1, sp2, 1), +0x58++. 3.0
LookAtSprite1(sp1), WaitAndWatchSprite3(sp1, PickFrom2(0x1B, 2), 1). 3.1 sp1's GetSpeed (vslot
0x280, a double) == 0 -> step 4; step ticks/14 >= 10 -> step 6. 3.2 -> 3. 4.0 +0x4B9A = 0; sp2 NULL
/ g_EmptySprite and +0x58 < 4: crand(100) < (16 - +0x58) * 5 -> step 0. 5.0 reward + success. 6.0
fail. Tail: phase 1: sp1 held by someone or in a container -> fail; phases 2 / 3.

Groom uses petbrain's PlanMetascript (0x36) / StateMetascript unchanged.

## 4. States and helpers

**StateBounceDock 0x004975E0 (0x13).** Enter: +0x4924 = 0; crand(100) whose test is `< 0` (never:
MapFromUNeutral(5) -> UAction 0x48 is dead code, but the draw is made); hop UAction +0x4B34: shl+0x30
and (adult or crand(100) >= 50) -> 0x45, else 0x46 (no draw without shl+0x30 or when adult). Dock
point +0x3CCC = GetBounceDockPoint(+0x4B20, +0x3C84) + (+0x3C8C, +0x3C90). Shelf crossing
(IsShelfHere and juxtaposition of self vs +0x4B20 differ) or dock point above the horizon -> UAction 1
only. Else rotation: +0x3C88 != -999 -> (+0x4B30 a pet ? Normalize(its rotation + +0x3C88) :
+0x3C88); else dock y - horizon(dock) < 50 -> own rotation r: 0 <= r < 0x60 -> rand2(0x60, 0x7F),
-0x60 < r < 0 -> rand2(-0x7F, -0x60), else r; else GetAngleBetweenSprites2(+0x4B20, self);
Normalize. Then GetBallPointAfterSimulation(MapFromUBall(6), MapFromUAction(+0x3C74), -1, rot,
dock, +0x3CB8) -> +0x4B80; script elements setFudgerRate(0, 2000) setFudgerTarget(0, rot)
alignBallToPtSetup(MapFromUBall(6), x, y). PushUAction(+0x4B34). Exit: +0x4924 = 1. Tick (not
popped): cue 0 -> SetDrawRect shifted so ball 6 is at +0x4B80, and +0x4B20 adj 2 == 0x16 -> its
SetUsed. Script end: round(|+0x3CCC - dock now|) <= +0x3C78 and round(|+0x4B80 - ball 6|) <= 15 and
+0x4B34 != 1 -> step status 3, else 4. (Rounding = half-up of the double, like RoundHalfAway.)

**StateCatStalking 0x00491A00 (0x1F).** Enter: SetHeadTracking(1, +0x4B20, 0, 0x9C4, 0),
PushTransitionToNeutralPos(MapFromUNeutral(0xC)), +0x4954 = -1, Fudger +0x4C0 lower limit 0. Exit:
SetTargetSprite(0), Fudger +0x1E0 Reset, +0x4C0 lower limit PetzInfo+0x49CC. Tick, only at a script
end (bit 0): a = PtToPtAngle(me, target) (0x7FFF -> 0), diff = a - rotation (kept raw for the
0xAE / 0xAF test), d = Normalize(diff), dist = RoundHalfAway. |d| > 100: cat actions 0x103, 0x350,
PopScript, return. Target ScreenArea != 3, -0x28 < d < 0x28, dist <= 3 x +0x3E08: trait 3 <= 20 and
crand(100) < 50 -> 0x102; else target above the horizon -> stuck; else step status 3 (pounce) and
return. Own rect off screen -> +0x31F8 = PtToPtAngle(me, target) + log 0x006238A0. crand(100) < 25,
target adj 0xC == 100, shl+0x30 -> layered UAction 0x20B. crand(100) < 90 and not stuck: +0x4B78 =
0; crand(100) >= 80 and shl+0x30 -> +0x4954 = -1, 0xAF (diff < 0) / 0xAE + PetGetsTiredAndHungry(1, 1);
else +0x4954 = PickFrom4(0x69, 0x14B, 0x14B, 0x14B) if -1, Fudger aim rate 100, targetSprite(token of
the target, or of +0x4AE0 put on the horizon below it, 5, 5, 3), cat action +0x4954,
PetGetsTiredAndHungry(1, 1). Else (stuck, or the 90 % failed): stuck: +0x4B78++ (old > 2 and
crand(100) < 50 -> step status 4, return); cat action 0x16, +0x4954 = -1. PopScript.

**StateSnagPouncing 0x004925F0 (0x21).** Enter: SetupPounce (vslot 0x48C: a cat not crouched:
from MapFromUNeutral(0xD) cat action 0x353, else log 0x00623938); target location; start pose
MapFromUNeutral(0xE) -> transition to (1) first; alignBallToPtSetup(paw = cat MapFromUBall(0x14) /
dog (3), location); transition to (0xE); PetGetsTiredAndHungry(5, 1). Script end:
IsSafeToAttachSprite(+0x4B20, paw, 0x1E) -> NewState(0x22), else step status 4.

**StateSnagHanging 0x00492840 (0x22).** Enter: enableSwing(token), +0x214 = 0, force feedback
0x004CB9F0(0.8f). Exit: throwMe, +0x358 = +0x2A0 = 0, Fudger +0x1E0 drift 0, +0x214 = 1, force
feedback 0x004CB9F0(1.0f) + 0x004CBB10; +0x4970 -> CleanUpAfterTugging(0). Tick: the hang goes on
while IsSafeToAttachSprite(+0x4B20, paw, 0x1E) is **false**, +0x4B20 is in no container, the mouse
button is down (shl+0x2DA) and the cursor's draw point is on screen: script end -> crand(100) < 10 ->
step status 3 (+0x4B20 is the cursor) / 4; else drift rand2(-5, 5), UAction 0x91, PopScript;
SnagHangDraw (rect moved so the paw ball is at the mouse + half the ball size down). Otherwise
(safe = the paw box overlaps the sprite: the cat takes it): AttachSprite(+0x4B20, paw, 0, -1, 0,
1, 0) + SetUsed when in no container, cursor on screen and not held by a pet / mouse and adj 8 !=
100; ResetStack(2, 5); +0x4970 -> CleanUpAfterTugging(1), return; status 4 (container / off screen)
else 3. (Snagging a toy the cursor holds: while hanging the toy is cursor-grabbed, so not "safe";
releasing the button ends the hang and the cat attaches the toy.)

**StatePreStalking 0x004917A0 (0x1E).** Enter: SetHeadTracking(1, +0x4B20, 0, 0x9C4, 0),
PushUAction(0x61), cat action 0x13A. Tick (not popped): target nearer than 3 x +0x3E08
(RoundHalfAway of the locations) -> ResetStack(1, 5); script end -> step status 3. No draws.

**StatePouncing 0x00492020 (0x20).** Enter: landing point p: +0x4B20 held by the cursor -> its
location (`off` when outside the screen g_ShlGlobals+0x2AC..); a mouse -> ProjectPoint(location,
+0x31F8, 0x32) (PORT); else GetAndrewFuturePoint(n, GetSpriteDrawPointLog(+0x4B20, 0), (.., 1)), n
= 0xB for a cat; a dog: n = 0xE (0x11 from start pose MapFromUNeutral(5)), + 0xC from (9), + 0xF
from (10), ball MapFromUBall(0x14) instead of (6). Farther than 3 x +0x3E08 -> off. p above the
horizon or off -> UAction 1 only. Else SetupPounce; script elements setFudgerRate(0, 2000)
setFudgerTarget(0, angle to p) alignBallToPtSetup(ball, p); UAction: shl+0x30 and a cat: dist <= 200
-> 0x8E + (crand >= 50), else 0x90 when both the own rotation and the angle to p are sideways (0x20 <
|a| < 0x60), else 0x8D; a dog or no shl+0x30 -> 0x8D; PetGetsTiredAndHungry(5, 1). Tick: cue 2 and
IsSafeToAttachSprite(+0x4B20, MapFromUBall(0x14), 0x1E) -> AttachSprite(.., 0, -1, 0, 1, 0) +
SetUsed; script end -> step status 3 if +0x330C is +0x4B20 (caught), else 4.

**StatePickUpSprite 0x00498840 (0x18).** Enter: LookForward; a dependent being carried (word +0x4904
!= -1) that is +0x4B20, unless the active plan is 0x24 -> +0x4B34 = 0x4D; PushUAction(+0x4B34). Tick:
cue 2: GetIsDependent and +0x4B20 adj 8 >= 0x1E -> SetUsed, step status 4; +0x4B30 set ->
MoveAlpoToHere(+0x4B20, -1) + its SetDrawPoint(own ball +0x3CC8); IsSafeToAttachSprite(+0x4B20,
+0x3CC8, 0x1E): a pet -> AttachSprite(.., +0x3CC8, 0, 0x24 cat / 0x36 dog, 0, 1, 0) +
SetPetIAmCarrying; else (+0x4B98 cleared for a pet or mouse) +0x4B98 -> +0x4914 = 1, IngestSprite;
else AttachSprite(+0x4B20, +0x3CC8, +0x3CC4, -1, 0, 1, 0) + SetUsed. Script end: +0x330C or +0x3EF8
is +0x4B20, or +0x4B98 -> 3, else 4. No draws.

**StateThrowSprite 0x00498E60 (0x1A).** Enter: PushUAction(+0x4B34). Tick: cue 3: held = +0x330C,
DetachSprites(-1, 0x29A), held -> SetVelocity(ProjectPoint((0, 0), rand2(0x60,
0x80) * PickFrom2(1, -1), 0x50 mouse / 0x32)). Script end -> 3.

**StateSkidorJumpDock 0x00498360 (0x14).** The dog's catch. Enter: alignBallToPtSetup(+0x3CB8,
+0x3CCC) endPos; PushUAction(+0x4B34); t5 = GetTraitValue2(self, 5); young = GetPetBiorhythm2(self,
8) < PetzInfo::GetAdultAge (0x1E) and t5 < 75; +0x4B98 = +0x4B34 == 0x39 and (crand < 10 or (t5 <
20 and crand < 90) or young); +0x4B98 and t5 > 25 -> +0x4B98 = crand < MapTraitToRange(5, 100, 0);
+0x4B98 -> PushUAction(0x3A) and young -> IncrementTraitValue3(self, 5, rand2(1, 3)) (a no-op, the
draw is made). Tick: cue 2, IsSafeToAttachSprite(+0x4B20, +0x3CB8, 0x32) and not +0x4B98 ->
AttachSprite(+0x4B20, +0x3CB8, 0, -1, 0, 1, 0), SetUsed, step status 3; script end -> 4.

**StateDropSprite 0x00498BF0 (0x19).** Enter: +0x4904 != -1: the g_PetSpriteList pet with that
dependent id (NULL if none) == GetPetIAmCarrying (+0x3EF8) -> +0x4B34 = 0x4F; PushUAction(+0x4B34).
Tick: cue 3: held = GetControlSprite; +0x3EF8 -> SetPetIAmCarrying(0) + PlaySoundIndex(0x132 cat /
0x165 dog + crand(7), 0, 0x5A, 0, 0); DetachSprites(-1, 0x29A); +0x4B30 and held -> (+0x4B30
+0x3430) vslot 0x14(held, 0). Script end -> 3.

Primitives (each `+0x4B20 = sp ... ResetStack(k, 5), NewState(n)`): PreStalkSprite1 0x0048F880 (0x1E),
PounceOnSprite1 0x0048F810 (0x20), PickUpSprite4 0x0048F330 (sp, ua, sp2, flag -> 0x18),
ThrowSprite1 0x0048FD70 (ua -> 0x1A), SkidorJumpDockToSprite2 0x0048FB30 (sp, ua; ResetStack(1, 5) ->
0x14), DropSprite2 0x0048E840 (ua, sp -> +0x4B30; 0x19), SwatSprite1 0x0048FD00 (0x3E), PlayDogAction4
0x0048F4E0 (a, flag, sp1, sp2 -> NewState(1)), WaitAndWatchSprite3 0x00490000 (the cursor: 90 %
LookAtUser, else head tracking; NewState(1)). ResetPickUpVariables0 0x00490360 (+0x3CC4 = 0, +0x3CC8 =
MapFromUBall(3)). TargetACornerToAvoidSprite 0x004C5F60 (the screen corner away from sp, inset by
half the pet's size; sp NULL: two percentChance(50)). GetSpriteSpeed1 0x0052E830, CanIPounce
0x0052F230 (true; no breed overrides it), GetSwatCone 0x0054C3A0 (0x1E), IsSpriteBeingHeldBySprite2
0x0052EC20 / ...ThisPetOrMouse2 0x0052EC50, GetGoalInfo5 0x0052F310 (goal +4, plan +0x44, sprites
+0x54 / +0x64 of the active goal token). AttachSprite 0x0052FE90 / DetachSprites 0x005300E0 (§1).

Helpers: BounceDockToSprite2 0x0048E3D0 (+0x4B20 = +0x4B30 = sp, ResetStack(0, 5), +0x3C84 = ball,
NewState(0x13)); ResetDockingVariables0 0x004902C0 (+0x3C74 = 1, +0x3C7C = 0, +0x3C80 =
MapFromUBall(0x16), +0x3C84 = MapFromUBall(0x11), +0x3C88 = -999, +0x3C8C = +0x3C90 = 0, +0x3CB8 =
MapFromUBall(3), +0x3C78 = 2, +0x4B30 = NULL); EyeTrackSprite1 0x0048E990; CatStalkSprite1 0x0048E690
/ SnagPounceOnSprite1 0x0048FBB0 (+0x4B20 = sp, ResetStack(0, 5), NewState 0x1F / 0x21);
GetBounceDockPoint 0x00499130 (ball -1: location, moved to horizon + 1 when above it and the rect
reaches it; MapFromUBall(0x1D): +0x4AF0's location; else sp's ball point);
GetBallPointAfterSimulation 0x0051B100; IsSafeToAttachSprite 0x0052FD20 (false: held by pet / mouse
(vslot 0x330), adj 8 == 100, a mouse in states 1/2; non-mice: in a container, or grabbed by the
cursor while this pet is not in state 0x21; else IsPositionSafeToAttachSprite 0x0052FDD0: own ball
point +- d overlaps GetSpriteDrawRect1(sp), an empty rect grown by 1); GetStrongestTerritoryMarking
0x00530C00 (other pets' markings: strength / max(round(dist) / 10, 1), at least 1, first strictly
best); SetTerritoryMarking 0x00530D90 (first free of the 2 static slots at 0x00643430, else its
"oldest" scan, which compares a kept time with the next slot's token word: an original bug, kept);
PickFrom4 0x0046BF80 (one draw, % 4).

**StateSwatting 0x00515CE0 (0x3E)** (cat byte-indexed jump table 0x005168A8 on the target height
1..8; dog dword table 0x005168C8 / byte table 0x005168D0). Enter: +0x4948 = 0, +0x4B7C = 0; held =
IsSpriteBeingHeldByCursor1(+0x4B20); crand(100) < 50 and (the target is the cursor or held) ->
LookAtUser, else SetHeadTracking(1, +0x4B20, 0, 0x9C4, 0); d = crand(100); +0x494C = 0, +0x4950 = 1,
+0x4B78 = 0, +0x4944 = (d >= 50). Tick: PopScript; cue 7 (the paw's contact frame):
GetOrientationInfo(MapFromUBall(4)) (0x00530860), head tracking again; miss = GetSwatMissDistance
(0x00516CB0). Miss (>= 50; hit < 50): +0x4948 set -> NewState(0x3F); else +0x4944 = (+0x4944 != 1),
+0x4948 = 1, crand(100) < 25 -> UAction 0x61, else crand(100) < 25 -> UAction 0x62; then the
script-end code. Hit (0x005160B3..0x005165DA): +0x4B7C = 1; shelf = IsShelfHere0 and the target in
it; minimized / over the case (own rect overlaps the case rect and the case bottom - own bottom >
10); in a container (not shelf, not rooted) -> its host; d = crand(50); angle = rotation +- d
(normalized); the target is the cursor and the cursor's f3CC4 < 0x16F8 -> SetCursorPosition (to
ProjectPoint(angle, 0x32)) and end; else a shelf negates the angle; minimized / over the case ->
the case gets velocity 25 plus sound 5 + crand(7); else (shelf and the target is not the case) or
in a container: velocity 10 on the case (+ sound) / host (+ SetUsed), and unless the goal is 0x67,
0x2A or 0x3E, crand(100) >= 50 skips the rest; adj 0 == 6 (not shelf, not container): v = 100 -
adj 8 / 2; in a container: MoveAlpoToHere(target) and v = 10; not rooted and not shelf ->
SetVelocity(angle, v); shelf -> SpurtFromShelf(0x1E, ((rand() >> 2) & 0xFF) - 0x80); SetUsed; adj 2
== 0x20 -> PlayFoleySound(1, -1); log "### SWATTED TARGET ..." (0x00629FDC); shelf -> step status
3, return. End: +0x4B7C and crand(100) < 75 -> plan step status 3 (GoalManager vslot 0x5C), else
NewState(0x3E). Script end: h = GetTargetHeight(+0x4B20, MapFromUBall(4)); cat: no shl+0x30 turns 8
/ 6 into 7; 2 -> (0x54, 0x59) / (0x4B, 0x4F) when +0x4950 == 1; 3 -> (0x52, 0x57) / (0x4A, 0x4E);
7 -> crand(100) < biorhythm 8 / 4 -> 0x225, else (0xF3, 0xF4); 8 -> (0x5E, 0x5F), and when +0x494C
was already 8: crand(100) < MapValue(10, 60, 100 - biorhythm 8) -> PushCatAction(0x135), crand(100)
< 75 -> step status 4, else NewState(0x3E), return; 1 / 4 / 5 / 6 -> (0x5B, 0x5C) / 0x62 / 0x65 /
(0x53, 0x58). Dog: no shl+0x30 -> 3; 1, 2 -> (0x137, 0x138); 3..8 -> (0x239, 0x23C). The action is
the paw-7 one when +0x4944 else the paw-6 one; crand(100) < 75 -> MapAndPlayPetSound(0x1F); push the
action; PetGetsTiredAndHungry(1, 1); h != +0x494C -> +0x494C = h, +0x4948 = 0; +0x4B78 += 2 (h 8) /
1; crand(100) < 30 and shl+0x30 -> +0x4944 = crand(100) >= 50, else crand(100) < 20 and shl+0x30 ->
+0x4950 = 1 + (crand(100) >= 50); +0x4B78 > biorhythm 0 / 20 and crand(100) < 50 -> NewState(0x3F);
a mouse in mouse state 1 (caught) -> NewState(0x3F); else PopScript.

**StateMayEndSwatting 0x005169A0 (0x3F)** (cat table 0x00516C8C). Enter: +0x4B78 = 0, +0x4B7C =
(miss < 50). Tick: PopScript; caught = mouse state 1; miss < 50 and (not +0x4B7C or crand(100) < 20)
and not caught -> ResetStack(1, 5), head tracking, NewState(0x3E). Script end: +++0x4B78 > biorhythm
0 / 20 -> (miss <= 50 and not caught -> head tracking, NewState(0x3E); else step status 4); else
+0x4B78 > 1 and crand(100) < 25 -> LookAtRandomPoint; cat by +0x494C: 1 -> 0x16; 2..6 -> paw 6:
+0x4950 == 1 ? (0x125, 0xD2 without shl+0x30) : (crand(100) >= 50 ? 0x124 : 0x255), paw 7: +0x4950
== 1 ? (0x128 / 0xD2) : (crand >= 50 ? 0x127 : 0x256) (only the chosen paw's draw is made); 7, 8 ->
0x3F; dog +0x494C 1..8 -> dog action 0x368 + (+0x4944 != 0); PopScript.

**StateBlendDock 0x00497300 (0x12).** Enter: +0x3CCC/+0x3CD0 = GetSpriteLocation1(+0x4B20);
+0x3C7C -> PushLayeredUAction(0x209, 1, 0); PushTransitionToNeutralPos(MapFromUNeutral(1)). Tick:
PopScript; +0x3C7C and (script end, cue 2 or layer cue 2 (IsLayerCued 0x004591D0: bit of +0x306C))
and IsSafeToAttachSprite(+0x4B20, +0x3CB8, 0x1E): a pet -> AttachSprite(.., 0, 0x24 cat / 0x36 dog,
0, 1, 0) + SetPetIAmCarrying; else AttachSprite(.., 0, -1, 0, 1, 0) + SetUsed. Script end: holding
nothing and not carrying +0x4B20: +0x3C7C -> step status 4; else IsPositionSafeToAttachSprite(
+0x4B20, +0x3CB8, 0x1E) -> 3 / 4; holding -> 3. No draws. BlendDockToSprite1 0x0048E2E0 (+0x4B20 =
sp, ResetStack(1, 5), NewState(0x12)).

**StateLeanOnLedge 0x00499830 (0x1D, dogs).** Enter: +0x4B7C = 0, LookForward, PushDogAction(0x355).
Tick: PopScript; cue 2 and IsSafeToAttachSprite(+0x4B20, MapFromUBall(3), 0x46) -> AttachSprite(..,
MapFromUBall(3), 0, -1, 0, 1, 0) + SetUsed. Script end, first: +0x4B7C = 1; the box (ball 3 point
+ (-10, -0x1E, 10, 0x46)) overlaps GetSpriteDrawRect1(+0x4B20) -> LookForward, +0x4B98 = 1,
PushDogAction(0x63F); else +0x4B98 = 0, PushDogAction(0x63E); PopScript. Later: +0x4B98 -> step
status 3 if holding +0x4B20 else 4; else crand(100) < 80 -> PushDogAction(crand(100) < 80 ? 0x63E :
0x63D) + PopScript, else step status 4. LeanOnLedge2 0x0048EFD0 (ledge, sp): the ledge argument is
not read; +0x4B20 = sp, ResetStack(0, 5), NewState(0x1D).

**StateBounceToRotation 0x00498650 (0x17).** Enter: setFudgerRate(0, 2000) setFudgerTarget(0,
+0x3CD4); +0x4B34 = 0x45 when shl+0x30 and (GetIsAdult or crand(100) >= 50), else 0x46 (no draw
without shl+0x30 or when adult); PushUAction(+0x4B34). Exit: Fudger +0x1E0 Reset. Tick (also on
enter): PopScript; script end -> step status 3 if +0x31F8 == +0x3CD4, else 4. BounceToRotation1
0x0048E550 (rot): +0x3CD4 = rot, ResetStack(0, 5), NewState(0x17).

**TryToTargetAnEdge6 0x004905A0** (EdgeName, flag, &pt, &a, &b, ledge), case 8 (0x004906DF): no
ledge -> 0; ledge rect L +0xC, T +0x10, R +0x14; h = +0x3E08 / 2; left usable: L - h > screen L + h
and (T > screen T + 0x14 or !flag); right: R + h < screen R - h and the same; both ->
percentChance(50) ? 6 : 7; one -> it; none -> 0. 6: pt (L - +0x3E08, T + (dog 0x32 / 0x96)), a =
-0x80, b = 0; 7: pt (R + +0x3E08, same y), a = 0, b = 0x80. Cases 1 / 2 / 5 not transcribed.

Swat helpers: GetOrientationInfo 0x00530860 (ball point, own location, a direction 0..3 from the
own rotation, shelf / non-shelf tables; delta = location - ball point); GetSwatMissDistance
0x00516CB0 (round distance from the paw ball (6 / 7 by +0x4944) to the +0x4B20 location; 0 when the
paw is in GetSpriteDrawRect1(target); 1000 when the shelf is here, AlpoSprite::GetIsBehind (vslot
0x1BC) of the case and the paw is in the case rect); GetTargetHeight 0x00516E20 (h = -delta.y, m =
+0x3E08: h > int(m * 0.8) -> 8, 0.45 -> 7, 0.3 -> 6, 0.2 -> facing 1 and dx > 0 -> 4, facing 1 and
dx < -0x28 -> 5, else 3; else h > int(m * -0.2) -> 2, else 1; doubles 0x0059C360 / 0x0059C358 /
0x0059A7C8 / 0x0059C350 / 0x0059C348); MapValue 0x0046C080 (a + (b - a) * v / 100); Oberon
MoveAlpoToHere 0x0054A5D0 (the hosted sprite leaves its host: RemAlpoExtraCode / RemInHostExtraCode,
then into the area).

## 5. rand() draws, in order

- Groom, MarkTerritory Execute: none. AffectionToCursor Execute: crand(100) [+ crand(100)] [dog:
  + crand(100)].
- Plan 2: 2.2 crand(100) only after 10 step-ticks/14. Plan 0x34 start: rand2 x, rand2 y (when no
  marking and the screen is >= 200 x 200); 0.0 crand(100); 1.0 rand2(1, 10). Plan 0x54 0.0
  crand(100). Plan 0x6C: 2.2 as plan 2.
- BounceDock enter: crand(100) (dead), [crand(100) when shl+0x30 and not adult], [rand2 near the
  horizon], then whatever the simulated pops draw. CatStalking tick: [crand(100) trait test],
  crand(100) (ear), crand(100) (90 %), [crand(100) (80 %)], [PickFrom4], [crand(100) stuck],
  PetGetsTiredAndHungry's 1-3. SnagPouncing enter: PetGetsTiredAndHungry. SnagHanging tick:
  crand(100) per script end, then rand2(-5, 5).
- StalkAttackSprite Execute: none. Plan 0x5D: 0.0 crand [+ crand (+0x3D74)] (+ TargetACorner's two
  percentChance only for a NULL sp1); 3.3 crand (only when biorhythm 0 > 50); 4.0 [crand (Eat)],
  crand, ...; 5.0 [PickFrom3]; 9.0 crand [+ crand]; 9.2 crand; 11.0 crand, rand2 **y**, rand2 x;
  11.2 crand; 12.2 crand [+ crand]. Pouncing enter: [crand (cat, shl+0x30, near)],
  PetGetsTiredAndHungry. ThrowSprite cue 3: DetachSprites' angle draw, rand2(0x60, 0x80),
  PickFrom2. DetachSprites with a = -1: no draw (the 0x29A angle is drawn only for a != -1).
- PlayFetch Execute: none. Plan 0x42 status 0: crand (+0x6D). 1.0 none. 4.2 / 6.2 / 16.2: crand only
  after 15 ticks/14. 5.2 [crand when +0x6D]. 7.0 [crand when shl+0x30], [PickFrom2]. 7.2 [crand from
  the second pass]. 8.1 [crand]. 11.1 [crand]. 14.0 rand2. SkidorJumpDock enter: [crand], [crand],
  [crand], [rand2(1, 3)]. DropSprite cue 3: [crand(7) when carrying a pet]. Plan 0x61 status 0:
  rand2, or crand + rand2.
- Swatting enter: crand(100) (look), crand(100) (paw). Cue 7 miss (first): crand [+ crand]. Hit:
  crand(50) (angle), [crand(7) case sound], [crand(100) the 50 % skip], [rand() & 0xFF spurt],
  crand(100) (75 % end). Script end: [cat h 7: crand], [cat h 8 repeated: crand, crand], crand
  (sound), PetGetsTiredAndHungry's, crand [+ crand] (paw switch, shl+0x30 only after the first
  test), [crand [+ crand] style], [crand (50 %) when tired]. MayEndSwatting tick: [crand (20 %)];
  script end: [crand (25 %)], [crand (paw style, +0x4950 != 1)].
- GiveGiftSolo Execute: status 3 in mode 2 only: crand(100). Plan 0x41 0.0: crand(100) (+0x3D74);
  then the walk's. Plan 6 3.2: crand(100). Plan 0x46 3.0: PickFrom2; 4.0: [crand when sp2 is
  empty and +0x58 < 4]. LeanOnLedge script end: crand [+ crand]. BlendDock: none.
- FollowSprite Execute: none. Plan 0x1E status 0: rand2(10, 20); 0.0 [crand when ticks/14 == 0
  and a2c != 0x1CF].

- ChewOnSprite Execute: none (status 3 in mode 2: DetachSprites(10, ..)'s angle draw). Plan 0x10:
  0.0 crand(100), rand2 y, rand2 x; 0.2 [rand2 when not facing]; 2.0 [crand(100) when +0xB4 != 0],
  [dog + shl+0x30: crand(100)], [shl+0x30: crand(100)]; 4.2 [crand(100) after 45 ticks/14].
  BounceToRotation enter: [crand(100) when shl+0x30 and not adult].
- PlayWithSprite Execute: held -> crand(100) (mode 2 / 3); mode 1: [crand(100) adj 2 == 0xC],
  [crand(100) cat], [crand(100) dog]; mode 2: PickFrom4 or crand(100); status 3 in mode 2 / 3:
  DetachSprites' angle draw. Plan 9 0.0: crand(100) (+0x3D74). Plan 0x43: none.
- SharpenClawsOnSprite: plan 0x4F 0.0 [TryToTargetAnEdge6's percentChance(50) when both edges
  fit], crand(100) (+0x3D74). ChaseSprite, SniffSprite Execute and plan 0xF: none. Plan 0x56: 1.2
  crand(100); 2.2 [crand(100) after 15 ticks/14].

## 6. Decoded but not ported (next goals)

- **5 BeOnLedge** (below) needs PlanBeOnLedge 0x004F1570 (503 lines: JumpToLedge2 / JumpToSpriteLedge2
  / SitOnSpriteLedge1 / TryToTargetAnEdge6 / BeOnLedge1, Ledge objects) and states 43..49
  (StateBeOnLedge 0x004BFBF0 alone is 5521 bytes): not started.

- **33 GravityGame** Execute 0x004DCA80 (decoded, not ported: its mode 2 pushes plan 5 BeOnLedge,
  i.e. the whole ledge subsystem above): +0x139 = 1; status 0: sp1 in a strong container -> 5; mode
  +0x3C = 0 (in a container) / 2 (+0x330C == sp1) / 1; 0: +0x138 = 0, plan 0x61; 1: plan 0x54 when
  CanISnagHang and sp1 held by the cursor and shl+0x30, else 0x41, a28 = a2c = 0; 2: +0x138 = 1,
  plan 5, plan a28 = 0, plan sp1 = g_EmptySprite. Status 3: mode >= 2: crand(100) >= 80 -> 5, else
  restart; mode < 2 -> restart (status 0 + UpdateGoals). 4 -> 5.

- **5 BeOnLedge** Execute 0x004D52B0: **+0x139 = 0** (every other goal here writes 1); status 0:
  +0x138 = 1, plan 5, plan sp2 = goal sp1, a2c = 1, a28 = goal a28; 3 -> 5; 4: active plan step == 3
  -> 5, else +0x134++ <= 3 -> status 0 + UpdateGoals, else 5.

## 7. PORT stand-ins, TBD, findings

### 7.1 PORT
- Save/RestoreEnvironment (Clone 0x004570F0 / RestoreFromClone): deep copy of the ScriptSprite VM's
  own state (sprite references kept), the pet's rect and +0x31F8; the simulation's VM events dropped.
  Its global rand() draws are kept (as in the original).
- Territory: the marking's token is the pet's sprite id (locomote's sprite_token is 2 for every pet);
  the marking time is g_ShlGlobals+0x360 if the run has one, else run.tick.
- Force feedback, CleanUpAfterTugging, fudgers, +0x358 / +0x2A0: events. AttachSprite / SetUsed of
  a non-dict sprite (the cursor, a point sprite): events.
- The cursor's rect is petbrain's `cursor_rect` (all 0); the self-test puts a 32 x 32 one at (600,
  560). The cursor's token is 0 (enableSwing / targetSprite argument).
- No mice (the mouse branches are transcribed but never taken); GetIsDependent false; GetSpriteHoldingSprite1 NULL (goalfilters); other pets: their
  PushEvent / GetGoalInfo5 / control sprite are events or "not held".
- Holding (tools/hold.py): AttachSprite's GetFreeBallToAttachTo (adj5 == 100) is the given ball;
  a 3D toy's hold point / zero draw rect are toybeh's stand-ins (the held Stick is invisible); a
  held pet is not shifted (ScriptSprite::Shift 0x0045A0C0); SetPetIAmCarrying and DropSprite's Host
  vslot 0x14 callback, and the g_Case's SetVelocity, are events; Sprite_Chew::SetUsed 0x00572980
  (Parrot_Plush) and Sprite_FBug::SetUsed 0x00578260 (Red_Butterfly: +0x3C8C = 1) are
  transcribed (an exe override left untranscribed would name itself in its behaviour's
  `SET_USED_TBD`: a `setUsed` event). IngestSprite is tools/goalsolo.py's `ingest_sprite`.
  GetGrabable (+0x3667) is taken as true.
- GetSpriteSpeed1: the cursor's motion is 0; a scene toy's speed is its toyphys `s3BD8` (truncated).
- spritesearch's cursor point (GetDistanceToSprite1(cursor)) is the run's click point, (0, 0)
  between clicks, while GetSpriteLocation1(cursor) uses `cursor_rect`: PlanPlayFetch 8.1's "thrower
  moved and nearer than 200" never holds in the port, so the dog's 8.1 ends on its 5 % (fetch-dog
  seed 4).
- Swatting: SetCursorPosition (`setCursorPosition` event, nothing moves), the case's / host's
  velocity and sounds, SpurtFromShelf, SetUsed, SetVelocity: events (PlayFoleySound: a toy's own, tools/goalmisc.py). The case is
  `g_case_ptr()` (None in every playscene, so the shelf / case branches are never taken).
  AlpoSprite::GetIsBehind (vslot 0x1BC) false. A mouse's state is `vars['mouse_state']`, rooted
  `vars['rooted']` (no sprite sets either). MoveAlpoToHere (`move_sprite_to_here`) really takes a
  toy-hosted sprite out of its host's `vars['hosted']` into the area (that is what lets PlayFetch
  restart as a fetch); the host's extra-code callbacks are events. A pet-held toy goes through
  tools/hold.py (real Rem/AddInHostExtraCode).
- PlanPickUpSprite: a sprite's Ledge (+0x367C) is `vars['ledge']` (no toy has one: the ledge
  branch, steps 9..12 and LeanOnLedge are transcribed but not reached); GetSpriteHoldingSprite1 is
  goalfilters' NULL, so the holder tests never fire.
- PlanFollowSprite 1.2: another pet's active goal token is read from its `pet.brain.gm` when it has
  one, else None (a lone pet never follows a pet).
- A sprite's own Ledge (+0x3678, a scratching post's) is `vars['own_ledge']` (`_own_ledge_of`; no toy
  has one): PlanSharpenClawsOnSprite on a toy fails at 0.0; only the point-sprite branch runs.
  TryToTargetAnEdge6: case 8 only (an event for the others).
- PlanChaseSprite 0.0: sp1->PushEvent(0x22, ..) on another pet is goalexec's `push_event_to`
  event; LookAtSprite1 is petbrain's unported event. The chased pet runs away only if it has a
  brain that picks RunAwayFromSprite (the self-test's second pet has none; goal 0x52 has no
  Execute in the port, so even a brain pet never runs it). Hence `chase-pet` stays in state 1
  (UAction 0x1CF) and never walks: 0.1 needs sp1's active goal == 0x52 (0x004F42F7..0x004F4309);
  otherwise 0.2 loops SetupGoToStep(0) (same step number: step ticks keep counting, 0x004BA436)
  until step ticks/14 > 5 (0x004F432D) fails the plan (~95 ticks), and GoalChaseSprite status 4
  restarts it until ++(+0x134) > 3: four rounds, goal done at t359. Faithful for a target that
  does not run away; the walk (step 1) needs RunAwayFromSprite 0x004E7650 and pet-to-pet
  PushEvent (petsensors' push_event on the other pet's brain).
- Self-test only: toys are moved onto the floor in front of the pet and their toyphys vars reset;
  the fetch variants start with the toy in the mouth (see TBD: pounces miss).

### 7.2 Bugs found in existing code
- **Fixed** `tools/locomote.py` make_vocal_sound: petbrain merges goalfilters' GetSpriteRelationship
  (a Relationship record) over locomote's int stand-in, so `rel >= 0x19` raised TypeError for any
  non-pet sprite (e.g. walking to the cursor). MakeVocalSound reads the record's +0
  (0x0050B3E0 `mov edx, [esp+0x34]`): now `getattr(rel, 'f0', rel)`. Runs that used to finish are
  unchanged.
- **Not fixed** (would change lone-pet fixtures): in petbrain the merge order gives Brain
  petsensors.SensorsWorld's `is_sprite_being_held_by_cursor1 -> False` stand-in instead of
  goalfilters.FilterMixin's transcription (true for the cursor itself). PlanSnagHangFromSprite needs
  the real one (steps 0.1 / 1.1), hence it is in OVERRIDES; wiring it changes every caller (Filters
  included).

- **Not fixed** (would change existing runs): `petbrain.Brain.play_dog_action4(a, flag)` leaves the
  sprites out, but PlayDogAction4 0x0048F4E0 takes (a, flag, sp1, sp2) and sets +0x4B20 = sp1, +0x4B30
  = sp2 before PushDogAction / NewState(1). goalexec uses its own `play_dog_action4_full`.
- **Fixed** `tools/petsensors.py` run_sensors_pre: clearing +0x4940's +0x3B8C / +0x3B90 did
  `o.f3B8C = None`, which raises for a scene toy (a dict). Now a dict gets `vars['s3B8C'] = None`,
  `vars['s3B90'] = -1`. +0x4940 is only ever set by goalexec's DetachSprites, so runs without the
  mixin are unchanged. **faithful/petsensors.js may need the same change** once it mirrors +0x4940.
- **Fixed** (goalexec's own SaveEnvironment, needed since the fudgers are on by default, commit
  6f4d148): `vm.fudge` (petfudge.PetFudge) holds the pet / VM and its `__getattr__` proxy breaks
  `copy.deepcopy`, so every simulation (GetBallPointAfterSimulation: BounceDock and the docks)
  raised. Now save_environment copies the PetFudge's own fields (deep) except its `pet` / `vm` /
  `rng` back-references, and restore_environment puts them back into the same object (the
  fudgers are part of the cloned ScriptSprite). **faithful/goalexec.js needs the same** if it clones the
  VM.
- Self-test under the fudgers: the walks differ, so the seeds of the new variants were picked with
  fudgers on; `fetch-dog` seed 1 (an older variant) no longer ends within 1500 ticks (the committed
  goalexec.py does the same). Runs where a pet picks GiveGiftSolo (0x1E) or FollowSprite (0x1D) by
  itself now execute them (e.g. `fetch-dog` seed 4 picks GiveGiftSolo before the forced goal, so its
  AddGoal draw differs from the committed file's).
- **Changed existing behaviour**: `bounce_to_rotation1` is now in OVERRIDES (BounceToRotation1
  0x0048E550 + StateBounceToRotation, state 0x17). locomote's stand-in logged `bounceToRotation1`,
  did not set +0x3CD4 and entered state 0x17, which had no Execute (so the step never ended).
  Callers: PlanGoToSprite 2.0 (a28 == -3) and 3.0 (a28 == -4, point above the horizon). No
  default self-test run nor petsprite fixture case reaches them (runs compared with / without).
  **faithful/locomote.js / goalexec.js need the same.**
- Adding Executes for 14 / 15 / 71 / 84 / 91 changes free brain runs: these goals are now picked
  (GenerateNewGoal skips goals without an Execute) and run. During the self-test's 3 warm-up ticks a
  Bulldog with seed 1 picks SniffSprite and a calico with seed 2 (or with the pillow,
  goalsolo `sleep-pillow`) ChewOnSprite, so the forced goal starts from another pose and RNG
  state: affection-dog, stalk 6, fetch-dog, fetch-swat-dog, follow-cursor, gift-dog and gift-held
  2 differ; fetch-swat-dog 2 and gift-dog 1 no longer end (now 9 and 4), stalk-far 20 no longer
  reaches PreStalking (now 22), fetch-dog 4 no longer takes step 8 (now 13). goalsolo:
  `sleep-dog` ends later, `sleep-pillow` seed 1 sleeps past its 2500 ticks (seeds 2 / 5 / 6 / 7
  end; seed 1 ends at t2911: the scripts are that long, goalsolo.md §5, SOLO_TICKS now 4000). Petsprite fixture cases whose runs change: 'calico brain in the family room' (ChewOnSprite
  at t125), 'calico brain out of the case (waits)' (ChewOnSprite at t38), 'bulldog brain out of
  the case (pushes it)' (PlayWithSprite at t33, SniffSprite at t210).
- **Label error** (labels.csv, already merged): `PlanStalkAttackSprite_StepBytes` at
  0x00508638 and `_StepJumps` at 0x00508690 are swapped: 0x00508690 is the byte table
  (`mov cl, [eax+0x508690]`), 0x00508638 the dword jump table. New rows with the right names were
  appended; the old two should be dropped from labels.csv at the next merge.

### 7.3 TBD
- **Pounces miss in the port**: setFudgerTarget / the steering fudgers are not ported and the
  pounce's alignBallToPtSetup does not bring the paw onto the target, so the cat leaps along its
  facing (often hundreds of px, off screen). In StalkAttackSprite seed 1 every pounce misses (seed 6
  catches); a PlayFetch started with the toy on the floor loops 3 -> 12 (pounce, miss) -> 0 -> 3
  for every seed tried (1..12), hence the self-test starts with the toy in the mouth. The original
  must be checked (Unicorn or a run) once the fudgers / align are ported.
- Hanging from the cursor itself: AttachSprite refuses the cursor (0x0052FE90's gate), so the snag
  on the bare cursor ends with status 3 without a hold. What the real cursor's adj 8 / GetGrabbing /
  rect are decides whether the snag on it hangs, ends at once, or (adj 8 == 100) fails in
  SnagPouncing.
- Swat reach: the walk to the Coal Bag at (440, 610) mostly circles (state 7) around it. With
  fudgers on (6f4d148), seeds 1..8: the cat swats for seeds 2, 5, 7, 8 (5 knocks the coal out:
  in `gift-swat` it then picks it up and carries it, plans 0x61 -> 0x41 -> 6, but not within 1500
  ticks), the Bulldog for seeds 2 (knocks it out at t65) and 6. Fudgers off, the cat hit with seeds
  3 / 5 / 6 / 7. Whether the original reaches the bag this badly is unknown (walk / steering).
- PlanSharpenClawsOnSprite / PlanCaptureSprite 9.0 walk with the arrival heading window (100,
  -100): arrival needs heading 100..156 (facing away). The port's walk runs back and forth across the
  room without ever turning that way (the point at 700,560: 1500 ticks of state 4), hence the
  `sharpen-here` variant turns the cat first (test-only). Whether the original's walk turns into
  such a window must be checked.
- **Faithful (OB-320, loops.md): PlanSniffSprite's step 2 walk never arrives, in the original
  too.** 0x005068C1 `mov dword [esi+0x3d7c], 0xffffffff` (with +0x3D88 = 4, +0x3D78 = 1). The
  only SetPlanStepStatus in StatePerformLocomote is 0x004C33F4 (status 3), gated by bl at
  0x004C33E0; bl = (+0x3D7C >= target vslot 0x280) at 0x004C31AB..0x004C31BE. vslot 0x280 is
  AlpoSprite::GetSpeed 0x00520CC0 (`fld qword [ecx+0x3BD8]`) in every sprite vtable (AlpoSprite,
  Sprite_Util, ToySprite, Sprite_Ball, PetSprite), and every +0x3BD8 writer stores a magnitude
  (sqrt), a scaled speed or 0. Unicorn run of 0x004C319D..0x004C31C0 (scratch emu_slow.py): with
  -1, bl is 1 only for speeds <= -1.0. Mode 4 only changes the gait (SetAimRate 100, gait 8 at
  0x004C3663) and the head (DoLocomoteHeadTracking 0x004C6F00: LookForward). So 2.2 / 2.3 are
  reached only through StateWaitBelowHorizon's SetPlanStepStatus(4) (-> 2.3, the standard tail
  fails the plan) or never; the plan's phase-1 tail fails it if sp1 goes into a container or is
  held by another. What ends the sniffing is the goal stack: SniffSprite comes in at 0x4B
  without +0x138, and the next 0x4B goal (HandleBiorhythms' SearchAndAddGoal: free Bulldog
  Family_Room seed 3, Groom at t2467) demotes it (FilterGoal) and takes slot 0. In the port's
  free runs it lasts 41..663 ticks. (PlanMarkTerritory 1.0 also walks with -1 and ends that walk
  with its own 1.1 timer; SniffSprite has none.) The self-test's priority-100 goal is never
  displaced, so `sniff` seeds 13 / 15 / 19 / 20 run out the 1500 ticks: test artefact.
- PlanChaseSprite 2.1 compares GetDistanceToSprite1(sp1) with a28, which the Execute set to
  IsThisAPet (0 / 1): practically never true (a leftover?).
- PlayWithSprite / GiveGiftSolo mode 3 (plan 6 to the cursor): these walks do end, some after the
  self-test's 1500 ticks (behave.md).
- StateBlendDock is reached only when the walk found a blend align (+0x3D8C == 1) on a toy that
  is not moving: no self-test run gets there.
- Clone's exact contents (what the simulation restores beyond the ScriptSprite).
- Fudger +0x4C0 / +0x1E0 and PetzInfo+0x49CC; vslot 0x38 of +0x4AE0 (locomote's TBD).
- The force-feedback object at g_ShlGlobals+0x2CC.

### 7.4 ../brain.md
The addresses of every goal / plan / state row used here match (§2, §3.6, §3.7). Missing there:
GoalBeOnLedge writes +0x139 = 0 (the others 1); StateBounceDock's first draw is dead code but drawn;
PlanMarkTerritory's random spot ignores the screen's left / top. locomote.md §6 lists
ResetDockingVariables0 / BounceDockToSprite2 / state 0x13 as unported: they are here now. Also
missing there: PlanStalkAttackSprite's step 11 draws its random point's y before x; PlanPlayFetch
11.1 jumps straight to phase 2 of step 11 (SetupGoToStep(0x2E)); GoalPlayFetch status 3 restarts
the goal after a swat (+0x3C == 0). StateSwatting's miss branch toggles the paw only on the
first miss (+0x4948) and goes to MayEndSwatting on the second; PlanFollowSprite's 1.2 ends early
when the followed pet runs the same plan at the same step. locomote.md lists BounceToRotation1
as a stand-in: it is here now (with state 0x17). Missing in ../brain.md: PlanChewOnSprite's
random walk draws y before x; its 4.0 plays the chew with reset 0 (every other PlayUAction4 here
uses 1); PlanCaptureSprite's status-0 AmIAttachedToSprite1 call is unused; GoalPlayWithSprite
status 3's `mode == 1` draw is dead code; PlanChaseSprite 2.1's distance < a28 (0 / 1).
