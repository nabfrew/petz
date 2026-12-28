# GoalManager and pet-side goal generation (tools/goalmanager.py)

A transcription of `GoalManager` (vtable 0x0059BE24, 27 slots, the pet's at `+0x3D54`) and the
PetSprite virtuals it calls: GenerateNewGoal, MaybeAddPauseGoal, CleanUpAfterPreviousGoal,
FilterGoal, DispatchGoals/Plans, AreWeAsleep, GetActiveGoal. Every function was read in the
disassembly of `Petz 4.exe`. CatSprite (vtable 0x0059FA30) and DogSprite (0x005A0448) override
none of the PetSprite slots used here. Checked slots: 0x134, 0x2BC, 0x2DC, 0x2E0, 0x2E4, 0x2E8,
0x2F0, 0x2F8, 0x2FC, 0x314, 0x318, 0x35C, 0x3A4, 0x45C, 0x718, 0x7F4, 0x7F8, 0x904.

`python tools/goalmanager.py` runs the self-test. It uses a fake pet (`PetStub`), a fake
registry and MSVCRT `rand()` with seed 1, and prints a trace of three cases:
1. The tick loop from an empty stack.
2. AddGoal ordering and pre-emption.
3. The TrimGoals quirk.

## Design notes for the JS mirror

- **The stack slots never move.** CopyGoal and DeleteGoal copy *fields* from one slot object
  into another, as the original copies bytes. A reference kept across a call therefore aliases
  exactly as the original pointer does. Examples: UpdatePlan's `pt`, a Goal::Execute's `g`, and
  UpdateGoals' `g` after a nested AddGoal. Never replace array elements.
- **Sprites** are compared by reference (`is`). `EMPTY_SPRITE` stands for `g_EmptySprite`
  (0x00644018, a real Sprite_Util). It is `None` by default, as in petbrain, so NULL and
  g_EmptySprite are merged. The code tests them the way the original does:
  - `_is_empty` where the original accepts both;
  - `is EMPTY_SPRITE` where it accepts only g_EmptySprite (FilterGoal).

  Setting it to a sentinel object makes the port exact.
- **Re-entrancy** follows the original call for call:
  - UpdateGoals → GenerateNewGoal → AddGoal → UpdateGoals (nested);
  - goal status 5 → UpdateGoals (recursion);
  - SetPlanStepStatus / PlanSuccess / PlanFailure / SetGoalProcessing → UpdateGoals;
  - SetupGoToStep → UpdatePlan.
- **time(NULL)** is `GoalManager.clock`. It is a PORT stand-in: the wall clock cannot be
  reproduced. Its readers are SetGoalHistory, DidGoalRecently, the AddGoal save, and
  GenerateNewGoal's days-since test.

### Where the interface differs from the coordinator's note

- `dispatch_plans(pet, pt)` takes one argument, as the original: pet vslot 0x2FC is
  `DispatchPlans(PlanToken&)`, and the plan id is `pt.plan`.
- Goal filters may return either of two forms (`_call_filter`):
  - `(weight, priority)`: the sprites stay as passed in and a/b/c stay -1;
  - `(weight, priority, sp1, sp2, a28, a2c, a30)`: the original's in/out reference arguments.
    Several real filters change the sprites and set the args.

  `None` means weight 0.
- PlanToken tick fields are named `ticks` (+0x44), `step_ticks` (+0x48), `ticks14` (+0x3C) and
  `step_ticks14` (+0x40). The scratch fields are `f50`..`fBC`, plus `fE0`, `sp3` (+0xF0) and
  `ledge1` / `ledge2`.
- GoalToken has two more fields:
  - `f3C` (+0x3C): copied and reset, never read here;
  - `f13C` (+0x13C): incremented by FilterGoal.
- `petbrain.Brain` lacks the following pet members, which this module reads (PORT defaults are
  in `PetStub`):
  - methods: `sprite`, `shl`, `petzinfo`, `cursor_sprite`, `user_grab_sprite`,
    `attitude_towards_goal`, `do_i_know_of_sprite`, `is_sprite_in_container1`, `map_from_uball`,
    `detach_sprites`, `get_distance_to_sprite1`, `get_what_this_sprite_is_holding1`,
    `my_get1_alpo_by_adj`, `get_pet_biorhythm2`, `am_i_host_char`, `get_any_off_edge_point`,
    `target_sprite_vslot38`, `find_pet_by_dependent_id`;
  - fields: `f3EF8`, `f3E20`, `f3E08`, `f3310`, `f4AF0`, `f4B80`, `f338C`, `f3388`, `f3389`,
    `f3CE8`, `f3B8C`, `f3B90`, `f3F08`.

  Brain already has `rng`, `ev`, `newborn`, `f4904`, `f4B9A` and `gm`.
- **Plan status 0 is never changed by UpdatePlan.** Jump table 0x004BA398: case 0 sets only
  `step = 0`. Every Plan::Execute sets status 1 itself on entry, as petbrain's two plans do. A plan
  that forgets to do so re-enters step 0 on every tick.

## GoalManager layout (constructor 0x004B88A0)

| off | field | notes |
|---|---|---|
| +0x00 | vtable 0x0059BE24 | |
| +0x04/+0x08/+0x0C | to-do list (GoalRequestToken data, count, capacity) | `todo` |
| +0x10 | pet | InitGoalManager 0x004B8C40 |
| +0x14/+0x18/+0x1C | goal stack: 10 GoalTokens (0x140 each), size 10, capacity 10 | zeroed, then constructed |
| +0x20 | byte: goal processing | 0 at construction; SetGoalProcessing |
| +0x24 | GoalToken: saved copy of a pushed-down running goal | AddGoal, if the Goal's byte +0x16 is set |
| +0x164 | time_t | at construction and when +0x24 is written |
| +0x168/+0x16C/+0x170 | history pfvector of GoalHistoryToken (0xC bytes: vtable 0x0059BE1C, +4 id, +8 time_t) | Get 0x004B9780, Set 0x004B97D0, DidGoalRecently 0x004B98D0 |

## Token tables

**InteractionToken** (ctor 0x004B6900; Initialize 0x004B6B90):

| off | field |
|---|---|
| +0x04 | id (-1) |
| +0x08 | XTSmartPtr sp1, pointer at +0x14 |
| +0x18 | XTSmartPtr sp2, pointer at +0x24 |

An XTSmartPtr<AlpoSprite> is 0x10 bytes: vtable, next, prev, and the pointer at +0xC. It links
into the sprite's list at +0x130.

**BehaviorToken** (vtable 0x0059A9DC):
- adds +0x28 / +0x2C / +0x30, the args a / b / c, default -1;
- ctor 0x004B6DA0, Initialize 0x004B6F90, operator= 0x004B7000.

**PlanToken** (vtable 0x0059A974, 0xF4 bytes, at GoalToken +0x40). Its methods:
- ctor 0x004B70C0;
- InternalInitialize 0x004B7540;
- Initialize 0x004B76F0 (vtable slot 1 = "vfunc +4" in brain.md): resets id, sprites and args,
  then InternalInitialize;
- operator= 0x004B7770.

| off | py | init | notes |
|---|---|---|---|
| +0x04 | plan | -1 | PetPlanName |
| +0x14 / +0x24 | sp1 / sp2 | NULL | UpdateGoals copies them from the goal at status 0 |
| +0x28/+0x2C/+0x30 | a28/a2c/a30 | -1 | |
| +0x34 | status | 0 | 0 start, 1 run, 2 go-to, 3 ok, 4 fail, 5 advance |
| +0x38 | step | **-1** | step*4 + phase |
| +0x3C | ticks14 | 0 | ticks/14 (magic 0x92492493) |
| +0x40 | step_ticks14 | 0 | |
| +0x44 | ticks | 0 | |
| +0x48 | step_ticks | 0 | |
| +0x4C | goto | -1 | UpdateGoals status 2 and UpdatePlan status 2 use it; UpdatePlan status 2 does **not** clear it |
| +0x50..+0x68, +0x70..+0xBC | fXX | 0 | per-plan scratch |
| +0x6C/+0x6D/+0x6E | bytes | 0 | |
| +0xC0 / +0xD0 | XTSmartPtr<Ledge> (ptr +0xCC / +0xDC) | NULL | **not copied by operator=** |
| +0xE0 | fE0 | -1 | |
| +0xE4 | XTSmartPtr<AlpoSprite> (ptr +0xF0) | NULL | sp3 |

**GoalToken** (vtable 0x0059A980, 0x140 bytes). Its methods:
- ctors: default 0x004B7980; (id, prio, sp1, sp2, a, b, c) 0x004B7AF0; (GoalRequestToken&)
  0x004B7C60 (drops the weight);
- Initialize 0x004B7F10 = ClearGoal;
- InternalInitialize 0x004B7FA0;
- operator= 0x004B7FD0 = CopyGoal.

| off | py | init | notes |
|---|---|---|---|
| +0x04 | goal | -1 | -1 = empty slot |
| +0x14 / +0x24 | sp1 / sp2 | NULL | |
| +0x28/+0x2C/+0x30 | a28/a2c/a30 | -1 | |
| +0x34 | status | 0 | 0 new, 1 run, 2 interrupted, 3 plan ok, 4 plan failed, 5 done |
| +0x38 | priority | 0 | |
| +0x3C | f3C | 0 | copied and reset; no reader found |
| +0x40 | pt | | PlanToken |
| +0x134 | f134 | 0 | repeat counter |
| +0x138 | f138 | 0 | byte: replace in place (AddGoal, SetGoalProcessing) |
| +0x139 | f139 | (0) | byte: **never copied by operator=/CopyGoal, never reset by Initialize**. It belongs to the slot, not the goal. Written by Goal::Execute; read by ReactToVoiceInterpretation 0x0056C510. |
| +0x13C | f13C | 0 | FilterGoal counter |

**GoalRequestToken** (0x3C bytes):
- the BehaviorToken part, then +0x34 weight (default -1) and +0x38 priority (default 0);
- ctor 0x004B8200;
- Initialize 0x004B83D0 and InternalInitialize 0x004B83E0 reset only the weight and priority.

**Goal** (registry entry; Goal::Goal(short classid, name, bool, tag) 0x004B8520):
- +0x14..+0x1B bytes; +0x16 = the constructor's bool;
- +0x1C name, +0x20 registry index, +0x24 tag, +0x28 class id;
- vslot 4 Execute, vslot 0xC Filter.

`GOAL_BYTES` holds +0x14..+0x1B for all 109 goals, extracted from each constructor. The ones used
here are +0x15 (no pause after it), +0x16 (save when pushed down) and +0x17 (non-interruptible).

## Confirmed behaviour that ../brain.md gets wrong or leaves out

1. **ActNeglected** is added at priority **0x63**, not 0.
2. **SSBringProp** is added when there is **no** prop: a28 = 1, and nothing is drawn. When a prop
   exists, it needs `percentChance(30)` and gets a28 = 0. It is not added if the active goal is
   already SSBringProp. (The draw happens anyway.)
3. GenerateNewGoal's blocks are **not exclusive**. The screen-saver, neglect and pet-door blocks
   can each add a goal, and the search still runs after them. Only the dependent-pet block
   returns early. Every AddGoal that lands in slot 0 runs a nested UpdateGoals at once.
4. The dependent-pet branch adds **CarryPet (0x0A), priority 0x63, sp1 = empty, sp2 = the
   dependent pet** (FindPetByDependentID 0x0049F6F0 on GetDependentID, word +0x4904), a28 = 1.
   It is not "a goal toward its parent".
5. The context choice: `percentChance(50)` is **always drawn**. The context is 3 if the draw
   passes or slot 0 is still empty, else 2.
6. **MaybeAddPauseGoal** in full:
   - It returns false (no draw) after Pause or LookAroundAtToys, for a newborn, or when the
     active goal is non-interruptible.
   - It calls DetachSprites(-1) if `+0x3310 != MapFromUBall(3)`.
   - No pause when the active goal has priority ≥ 0x62, has Goal byte +0x15 set, or is one of
     GreetUser, RunAwayFromSprite, SuckleSprite, TugOnSprite or StalkAttackSprite.
   - If the active goal involves the cursor, or the user is dragging a sprite within
     2·`+0x3E08`, `percentChance(90)` cancels the pause.
   - Otherwise `percentChance(20)` picks **LookAroundAtToys (0x34) at 0x4B**; else **Pause
     (0x45) at 0x63**.

   It makes 0, 1 or 2 draws (brain.md says "≥ 2").
7. **AddGoal**:
   - While asleep it rejects every priority except exactly 100.
   - The first duplicate test uses the *unfiltered* priority and compares id + sp1 only.
   - `FilterGoal(id, &prio, sp1, sp2)` runs next.
   - A second scan deletes lower-priority duplicates. It **exempts CarryPet**, and it skips the
     slot shifted into the deleted index.
   - Insertion: priority ≥ 0x62 inserts before equal priorities; otherwise only before strictly
     lower ones. With no lower slot it logs a warning and adds nothing.
   - If slot 0 has +0x138 set, the new goal **replaces it in place**: the old goal is dropped,
     not pushed down.
   - When the goal lands in slot 0, AddGoal itself calls CleanUpAfterPreviousGoal and then
     UpdateGoals. On the replace path it first calls **MaybeAddPauseGoal(the new goal's id)**,
     and if that adds a goal, UpdateGoals is skipped. (MaybeAddPauseGoal's own AddGoal has run
     it already.)
8. **TrimGoals(prio, keep)** is buggy. With n = the number of slots 1..9 at that priority and
   `first` = the first of them, it calls DeleteGoal(i) for i = first .. first+n-keep-1. Each
   delete shifts the stack up, so it removes every other slot counting from `first`, whatever
   that slot's priority. The self-test shows a 0x19 goal being deleted by TrimGoals(0x32, 2) while
   three 0x32 goals stay.
9. The GoalRequestToken id is `Goal+0x20` (GetRegistryIndex 0x004B9F40), not the loop index.
   They are equal for the built-in goals.
10. The Filter sprite arguments are in/out references: a Filter can replace sp1/sp2. A sprite
    argument equal to the pet itself becomes g_EmptySprite before the loop.
11. The PlanToken's initial step is **-1**. "PlanToken vfunc +4" is `PlanToken::Initialize`.
12. **A new goal runs UpdatePlan twice in its first tick.** The sequence is:
    1. The outer UpdateGoals sees an empty slot 0.
    2. GenerateNewGoal → AddGoal → the nested UpdateGoals runs Execute and UpdatePlan
       (step 0.0 → phase 1).
    3. The outer UpdateGoals carries on with slot 0, now at status 1, and calls UpdatePlan
       again (step 0.1).

    The self-test trace shows this ("plan 54 step 0.0 ticks 1/1" then "0.1 ticks 2/2").
13. UpdateGoals is also re-entered from AddGoal, PlanSuccess, PlanFailure and the goals' own
    Execute (petbrain `_goal_repeat_tail`), besides SetPlanStepStatus, SetGoalProcessing and
    itself.
14. SetGoalProcessing(true) on a change: if slot 0 has +0x138 set, it calls DeleteGoal(0) and
    UpdateGoals; otherwise, if there is a goal, SetPlanStepStatus(2), which resumes the plan.
15. DeleteAllGoalsWithSprite also matches the plan sprites (+0x54/+0x64 of the GoalToken). It
    restarts the scan after each delete and stops at an empty slot or after 11 deletes. It and
    DeleteAllGoalsBeyondIndex do nothing while `IsSpriteInContainer1(pet)` (vslot 0x35C) is true,
    unless forced.
16. FilterGoal (only for priority 0x4B):
    - It first bumps +0x13C of the first lower-priority slot that has the same goal and sprites.
    - Then, for every slot at 0x4B, it demotes the slot (to 0x3C, and later 0x3C slots to 0x32)
      unless the new goal is Eat (0x18) or InvestigateSprite (0x30) and the cursor case does not
      apply. In that case the **new** goal drops to 0x32 instead.
    - UpdateGoals puts 0x3C and 0x32 back to 0x4B when such a goal reaches slot 0.

## rand() draw sites, in call order

All draws come from the one MSVCRT stream:
- `percentChance(n)`: `(rand()>>2) % 100 < n`;
- `rand2(lo, hi)`: `lo + (rand()>>2) % (hi-lo+1)`, with no draw if hi ≤ lo.

**UpdateGoals** makes no draws itself. With an empty slot 0, **GenerateNewGoal** draws in this
order:
1. Screen-saver block: `percentChance(30)`, only if `shl+0x2B` is set and a prop exists.
2. Neglect block: `percentChance(bio7 / 5)`, only if `shl+0x274` is set, there is no screen
   saver, bio7 ≥ PetzInfo+0x1C and the days count is > 0.
3. Pet-door block: `percentChance(3)`, only if `shl+0x274 == 0`. It is evaluated before the
   `+0x4D8` test.
4. Dependent-pet block: no draw, and it returns.
5. Context choice: `percentChance(50)`, unless the active goal is non-interruptible.
6. SearchGoals: each Filter, in registry order, may draw (20 goal Filters draw directly; see
   brain.md 3.2). GetAttitudeTowardsGoal has no direct draw (TBD, below).
7. NewAddGoalFromToDoList: `rand2(0, S)`, one draw, since S > 0 there.

Each AddGoal along the way that lands in slot 0 runs, before the next site above:
- CleanUpAfterPreviousGoal (no draw);
- the nested UpdateGoals → Goal::Execute (may draw) → UpdatePlan → Plan::Execute (may draw).

**Goal finished** (status 5), in UpdateGoals: DeleteGoal, then MaybeAddPauseGoal draws:
1. `percentChance(90)`, only when "near" and none of the early exits applied;
2. `percentChance(20)`.

The AddGoal of Pause or LookAroundAtToys then runs that goal's Execute and plan. Then comes the
recursive UpdateGoals; if the stack is now empty, GenerateNewGoal follows as above.

AddGoal, FilterGoal, TrimGoals, DeleteGoal, the history functions and UpdatePlan make no draws
themselves.

## TBD

- **DispatchGoals(-1)**: `SBehaviorRegistry::DispatchGoal` 0x004A8A90 indexes
  `s_registeredGoals[id]` with no bounds check. Goal -1 reaches it when slot 0 is empty at
  status 0 and GenerateNewGoal added nothing. The original then reads the dword before the
  array (heap) and, if it is non-NULL, calls through it. The port emits `goal.dispatch_out_of_range`
  and does nothing. The same applies to **DispatchPlans** with plan -1, which a goal that set no
  plan can reach: `plan.dispatch_out_of_range`.
- **AddGoal on an empty slot at status 1**: the original reads byte +0x16 of a NULL Goal* and
  crashes. The port treats the flag as 0 and emits `goal.null_registry`. The same applies to
  MaybeAddPauseGoal's +0x15 read.
- **NewAddGoalFromToDoList with no pick**: only possible with negative weights. The original
  reads entry -1. The port adds nothing (`todo.no_pick`).
- **GenerateNewGoal host-leaves path**: what `(+0x4AF0)->vslot 0x38(&tmp, x, y)` does. It is
  probably a placement of the pet's own target sprite at the off-edge point; its result is
  unused. The port calls `pet.target_sprite_vslot38(x, y)`.
- The meaning of `g_ShlGlobals+0x274` and `+0x4D8` (probably game-mode / options flags),
  `PetzInfo+0x1C` (a threshold for biorhythm 7) and `PetzInfo+0x44` (a time_t, probably "last
  visit"). Their behaviour is transcribed; the names are not known.
- **GetAttitudeTowardsGoal** 0x004CD290 → 0x004CD2C0 with time(NULL): `clamp(Similarity(genome
  descriptor at PetzInfo+0x5BB84, GoalDescriptor(token)) + GetAssociation(PetzInfo+0x5BB7C, token,
  now), 0, 100)`. No direct rand() calls were seen in Similarity, GetAssociation or 0x004D1C90.
  The virtual calls at 0x270 and 0x188 inside them were not followed (TBD). The module only calls
  `pet.attitude_towards_goal(token)`; PetStub returns 50 (factor 1).
- The time(NULL) stand-in (PORT), and the screen saver, neglect, biorhythm, dependent-pet and
  downloaded-action subsystems: the control flow is transcribed, and the values come through
  `pet.` members with PORT defaults (PetStub).
- PrintOutGoals 0x004B93C0 writes the stack to the debug WatchWindow only, and the log calls
  0x004063E0 and 0x00411440 are plain `ret`. The port turns both into the optional `trace`.
