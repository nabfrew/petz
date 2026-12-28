# The Plush toys' pet side (Catz / Dogz / Parrot Plush: SBehaviorRegistry goal / plan / state)

Port: `tools/toybeh/_plush_pet.py` = `faithful/toybeh/_plush_pet.js` (the goal, plan, state,
PatchDownloadedScripts and FindAFoodProp), wired into the toys in `tools/toybeh/_plush.py` =
`faithful/toybeh/_plush.js` (Catz / Dogz Plush: `CFG`, InitToyExtraCode's `register`,
`patch_downloaded_scripts`, the JS `preload` of the .scp files) and `tools/toybeh/Parrot_Plush.py`
= `faithful/toybeh/Parrot_Plush.js`. Fixtures: `tools/fixtures_plush.py`
(sceneanim sessions). The mechanism (register_goal / plan / state, reg_list, DLL states
dispatched by the Brain, LoadDownloadedScripts) is mbox.md's.

## One body, three DLLs

The three DLLs share this code instruction for instruction: tools/dlldis.py output of each function,
addresses normalised, compared pairwise (and against the Music Box's goal). The differences are
constants:

| | Catz Plush | Dogz Plush | Parrot Plush |
|---|---|---|---|
| Goal (RTTI, name) | 0x4E91 GoalCatPlushToy "catPlushToy_behavior" | 0x4E92 GoalDogPlushToy "dogPlushToy_behavior" | 0x4E97 GoalParrotPlushToy "parrotPlushToy_behavior" |
| Filter / Execute | 0x10001CA0 / 0x100020D0 | 0x10001B70 / 0x10001FA0 | 0x10001B90 / 0x10001FC0 |
| Goal vslot 0x10 / 0x14 | 0x100021F0 / 0x100022C0 | 0x100020C0 / 0x10002190 | 0x100020E0 / 0x100021B0 |
| Plan | 0x6F PlanCatPlushToy "catPlushToy_plan" 0x10002B10 | 0x70 PlanDogPlushToy "DogPlushToy_plan" 0x100029E0 | 0x73 PlanParrotPlushToy "parrotPlushToy_plan" 0x10002A00 |
| Plan vslot 0xC | 0x10002DF0 | - | - |
| State | 0x61FE StateCatPlushToyDropSprite 0x10002ED0 | - | - |
| PatchDownloadedScripts | 0x10001A80 | 0x10001950 | 0x10001970 |
| the toy's adj 2 (the Filter's test) | 0x26 | 0x27 | 0x47 |
| dl_time[4] / dl_pet / dl_idx | +0x3C84 / +0x3C94 / +0x3C98 | +0x3C80 / +0x3C90 / +0x3C94 | +0x3C80 / +0x3C90 / +0x3C94 |
| the scripts | _CAT/_DOG_CHEW_C1.scp | .._CHEW_D1.scp | .._CHEW_P1.scp |
| plan 3.0's low action | 100000 | 100000 | 100002 |

InitToyExtraCode 0x100012C0 registers on every init: Plan -> RegisterPlan -> +0x3C70; (Catz)
State -> RegisterState -> +0x3C74; Goal with byte +0x18 = 1 -> RegisterGoal (index not kept). No
rand(). The Catz Plush's +0x3C74 is the State id (its bump counter is +0x3C78); the Dogz / Parrot
Plush keep their bump counter at +0x3C74 and register no State.

## The goal

- **Filter**: the Music Box's (tools/toybeh/Music_Box.py goal_filter) except:
  - the toy's adj 2 (above) instead of 0x11;
  - the priority: events 0x14 / 5 / 6 / 0x15 / 4 / 0xD give 0x62 when sp2 is the cursor, else 0x4B
    (`sub; neg; sbb; and al, 0xE9; add 0x62`); other events 0x19;
  - the history: `ftol(difftime(now, last) * (1 / 60.0))` (the double 0x100058B8) `< 1`, i.e. the
    goal ended less than a minute ago (the box: 30 s), -> 95 % (one draw) 0.
- **Execute**: the Music Box's with `rand % 100 < 50` (the box 30) and loadFrames always 0 (`push
  0`): no frames for either species, so no OB-69 here.
- **vslot 0x10**: the Music Box's, byte for byte (imported from Music_Box.py).
- **vslot 0x14** (pet, sp, prio): `a = trait 2 >= 50 and r < 90`; trait 3 < 50 and r < 90 ->
  RunAwayFromSprite (0, -1, -1); a: a cat -> r < 50 SnubSprite, else StalkAttackSprite; a dog ->
  r < 20 BurySprite, else ChaseSprite; neither: `food = FindAFoodProp()` (pet vslot 0x830) and r <
  50 -> BringSpriteToSprite GoalToken(7, prio, food, sp, 0, -1, -1) (the food brought to the plush),
  else PlayWithSprite. No trait 9 / snub draw (the box has one).
- **PetSprite::FindAFoodProp 0x0050E7E0** (new): MyGet1AlpoByAdj over the area for adj 0xC == 100;
  not IsShelfHere0 -> NULL; the case for 0xC == 100, not in a strong container -> it; the area for
  0xC >= 50; the case for 0xC >= 50 (in a strong container -> NULL). One draw per search that finds
  something.

## The plan

Step = major * 4 + phase. Status 0 -> status 1, and unless the pet holds sp1 (GetSpriteHoldingSprite1
== the pet) SetupGoToStep(4).

| step | |
|---|---|
| 0.0 | the pet holds the plush: Catz: vslot 0xC (ResetStack, +0x4B34 = UAction 0x4E, +0x4B30 = NULL, NewState(the plush's State)); Dogz / Parrot: DropSprite2(0x4E, NULL) (the exe's StateDropSprite) |
| 1.0 | ResetLocomoteVariables0, +0x3D60 = +0x3E08, +0x3D75 = 0, +0x3D6C = 0x28, LocomoteToSprite1(sp1); GetAttitudeTowardsSprite_Now(sp1) <= 50 -> EyesMean |
| 1.2 | r < 90 -> SetupGoToStep(3.0); else the tail's phase 2 (-> 2.0) |
| 2.0 | PlayCatAction4(0x47D, 0, sp1, sp2) / a dog PlayDogAction4(0x461, ..) |
| 3.0 | hi = trait 2 >= 50 and r < 90; PlayCat / DogAction4(hi ? 100001 : 100000 (Parrot 100002), 0, sp1, sp1): the downloaded chew scripts |
| 4.0 | HandleRewarded(the goal's sp1) + PlanSuccess |

Tail (the plan unchanged): phase 1 and sp1 held by someone else (not NULL, not the pet) ->
ResetStack(0, 5), the reward and PlanSuccess; phase 2 -> status 5 + UpdatePlan; phase 3 ->
PlanFailure.

## The Catz Plush's state

StateCatPlushToyDropSprite (0x61FE, Execute 0x10002ED0) is StateDropSprite::Execute 0x00498BF0
without the carried pet's sound (its pet list g_Oberon+0x4C is g_PetSpriteList 0x00643B0C).

## Version checks

The scripts agree with the base files: _CAT_CHEW_X1.scp's header (227 poses, start 79) is CAT.scp's
and _DOG_CHEW_X1.scp's (193, 28, anyPose 1) DOG.scp's; the base actions they play (cat 1171 / 210 /
215 / 220 / 1130, dog 320 / 305 / 276 / 277 / 987) and the plan's 0x47D (cat) / 0x461 (dog) exist.
The Parrot's .scp has a dummy 100000 (an empty script) and the plan uses 100001 / 100002. No
mismatch like the Music Box dog's OB-69; no new ORIG-BUG.

## Every session now registers the Parrot's goal

The port builds every area at session start, and South Seas Island's RealFillOnce makes its Parrot
Plush (InitToyExtraCode registers its plan and goal), so with the Crib's Music Box the DLL goals of
any session are MusicBox_behavior (109), parrotPlushToy_behavior (110), then a Catz / Dogz Plush
taken out of the Toy Closet (111); plans 111 / 112 / 113; states 86 (the box's) / 87 (Catz). Each
registered Filter runs on every search. Checked: the 43 existing session fixtures regenerated
with the plush registrations on and off are identical (why the extra filters
draw nothing there is unchecked), so no other fixture was re-timed. The baseline data fixtures were stale against
HEAD (genetics, petsprite, South_Seas_Island, 5 sessions): regenerated, they pass.

## Stand-ins (PORT)

- `dl_pet` keeps the pet's sprite id (as the Music Box's).
- The State's cue-3 MoveAlpoInside on +0x4B30 is never reached (the plan passes NULL); logged as
  'unported'.

## Fixtures

`tools/fixtures_plush.py` (wired into gen_sceneanim_fixtures.py):
- A Calico (860 frames): the Toy Closet, the Catz Plush taken out and dropped; the plush squeaks
  (event 0xD) at 772, the goal 111 taken, the scripts loaded, the plan walks and plays the chew
  dance (3.0) until goal Pause takes over (810); the removal / unload at 844.
- A Bulldog (830 frames): the plush's requests mostly lose to the dog's own goals (an event's
  0x4B / 0x62 not above an active goal of the same priority; while the user holds the plush the
  plan's phase-1 test sees the cursor holding it: reward + PlanSuccess at once). The plush picked
  up and put down at once (720..722, 800..802): the squeak at 755 (0xD, 0x4B) wins the to-do draw,
  the goal runs at 781, _DOG_CHEW_D1.scp loaded, the plan walks (1.0); PlayFetch at 782; unload at
  812. The dog's chew dance (3.0) is not reached in a fixture.
