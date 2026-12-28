# Pet behaviour layer ("brain") above the SCP script VM

Survey for planning the port (not a full transcription). Classes from the exe's exports
(`labels_exports.csv`) and RTTI (`labels_rtti.csv`); labels in `labels.csv`.
Status words: **VERIFIED** (read in the disassembly), **TBD** (not decoded / not confirmed).
Offsets `+0xNNNN` are into the full `PetSprite` object (main vtable at +0) unless stated.

Layering, top to bottom:

```
PetSprite::RunUpdate (Host vslot +8, once per frame)
  ├─ Handle* sensors (events, petting, biorhythms, social, layering ...)
  ├─ EmotionManager::UpdateEmotions          (+0x3D58)
  ├─ GoalManager::UpdateGoals                (+0x3D54)   goal -> plan -> step
  │     └─ Goal::Execute / Plan::Execute  ── plan primitives (PlayUAction4, LocomoteToPoint2 ...)
  │                                              └─ PetSprite::NewState(id)
  ├─ GlobalPetStateMachine::UpdateState      (+0x3D4C)   bookkeeping only (Dispatch is a no-op)
  └─ StateMachine::UpdateState (sub-object +0x3D08) -> State::Execute(pet, enter, exit)
                                                        └─ PetSprite::PopScript (SCP VM, scp.md)
```

## 1. Per-tick entry (VERIFIED)

`Oberon::Run` 0x0054A260 runs the area's Host children (areas.md "Scene animation"). A pet is
a Host child like any prop; its **Host sub-object is at +0x3430** (vtable `PetSprite::vftable_13360`
0x0059EF94, same 12 slots for Cat/Dog 0x0059F9FC / 0x005A0414):

| Host slot | target | |
|---|---|---|
| +0 RunClicks | `PetSprite::RunClicks` 0x0054E510 | the user's hand: over a ball (XBallz::HitTest) claims s_UserStop; a right press near ball MapFromUBall(2) with GetOkToBeGrabbed -> SetGrabbing(cursor) and StateHeld 9 (tools/pethand.py, notes/hand.md) |
| +4 RunAlways | `AlpoSprite::RunAlways` 0x00521680 | not overridden |
| +8 RunUpdate | **`PetSprite::RunUpdate` 0x0054E9A0** | the brain tick, below |

Other PetSprite sub-objects: +0x364C (vtable 0x0059EF84, 3 slots), **+0x3D08 StateMachine**
(vtable `PetSprite::vftable_15624` 0x0059EF60, 8 slots: `PetSprite::Dispatch` 0x0054EE60 overrides
slot +4), +0x4BE0 (0x0059EF50, 3 slots). `CatSprite`'s main vtable 0x0059FA30 (611 slots) differs
from PetSprite's 0x0059EFC8 only in a few slots (TBD: list).

`PetSprite::RunUpdate` 0x0054E9A0 (`this` = Host sub-object; offsets below converted to the full
object). Order:

1. `AlpoSprite::RunUpdate` 0x005217F0 (grab/physics, see areas.md).
2. `+0x3E20`++ (pet's own tick counter), clear bytes `+0x4916/+0x4917`, decrement `+0x3ED4`
   (clamped at 0); if `+0x3ED8` set: clear it, vslot 0x4F4 `HandleCatnipped`; clear `+0x491A` unless
   `g_ShlGlobals+0x2DA`.
3. If `+0x4940` (a sprite pointer) is set: refresh a smart pointer to it (TBD purpose).
4. vslot 0x780 **`HandleEvents`** 0x0049BE40 (drains the event queue, `PushEvent` 0x0049BD30).
5. If the countdown `+0x492C` > 0: decrement; when it reaches 0 and `CarryBaby()`, add
   `GoalToken(10 = GoalCarryPet, 99)`. **Nothing below runs while it is > 0** (TBD: who sets it).
6. Else, in order (vslots of the main vtable):
   0x610 `HandleVoiceRecognition` 0x0056C3D0, 0x4D8 `HandleMiscEnvironment` 0x004BB060,
   0x4F0 `HandleMiscLayering` 0x004BAD70, 0x5E0 `HandleSocialAwareness` 0x00513B30,
   0x4E4 `HandleUserTugging` 0x004BBD70, 0x4E8 `HandlePetting` 0x004BBFC0,
   0x4E0 `HandleBiorhythms` 0x004BB870, 0x780 `HandleEvents` again,
   **`EmotionManager::UpdateEmotions`** 0x0049B3D0 (`[+0x3D58]` slot 8),
   **`GoalManager::UpdateGoals`** 0x004B8C50 (`[+0x3D54]` slot 0x14),
   `GlobalPetStateMachine` (`[+0x3D4C]`) slot 0x10 = `StateMachine::UpdateState` (its Dispatch
   0x0054BC40 is an empty function, so this does nothing),
   **`StateMachine::UpdateState`** on the sub-object +0x3D08 (the pet's behaviour state, below),
   0x4DC `HandleCaseZSort` 0x004BB0D0, `SliderWindow::UpdateSliders` if `+0x3D50` (debug window),
   0x108 `ScriptSprite::UpdateShiftSprite` 0x0045A050, then a check on the sprite at `+0x330C`
   (if its adj value 0 is 6 and adj 5 is 100: call its slot 0x2F4 with whether this pet's state
   `+0x3D0C` is not 0x18/0x1B — TBD), and clear `+0x4910`.

There is no PopScript call in RunUpdate itself: the SCP VM is advanced by the current
`State::Execute` (via `PetSprite::PopScript` 0x0054F090, at most once per global frame:
`+0x3E1C` holds the `g_ShlGlobals+0x360` value of the last pop that did *not* end the script).

## 2. StateMachine (VERIFIED)

`StateMachine` (ctor 0x0046B070, vtable 0x0059A2BC, 8 slots). Fields (relative to the sub-object):

| Off | Meaning |
|---|---|
| +4 | current state (`GetCurState` 0x0046B380) |
| +8 | next state (`GetNextState` 0x0046B390), set before the exit dispatch |
| +0xC..+0x30 | history of the last 10 states, newest at +0xC |
| +0x34 | `timeGetTime() / 17` when the state was entered (only on the normal path, see below) — wall clock, not frame count |
| +0x38/+0x3C | `XMemory` handles of the debug state-name table (`LoadStateNames`) |
| +0x40 | "entering" flag, +0x41 "exiting" flag |

Slots: +0 dtor, +4 `Dispatch(enter, exit)`, +8 GetCurState, +0xC GetNextState, +0x10
`UpdateState` 0x0046B1F0 = `Dispatch(+0x40, +0x41)` (normally (0,0)), +0x14 `BaseNewState`
0x0046B110, +0x18 `LoadStateNames(resId, count)` 0x0046B210, +0x1C `ClearTransitioningFlags`.

`BaseNewState(s)` 0x0046B110:
- normal path (+0x40 == 0): `+0x41 = 1, next = s, Dispatch(0, 1)` (old state's **exit**), `+0x41 = 0`,
  shift history, `+0xC = s`, `+0x34 = timeGetTime()/17`, `cur = s`, `+0x40 = 1`,
  `Dispatch(1, +0x41 = 0)` (new state's **enter**, executed immediately), `+0x40 = 0`.
- re-entrant path (BaseNewState called from inside an enter): `+0x40 = 0, +0x41 = 1, next = s,
  Dispatch(0, 1)` (exits the state being entered), `+0x41 = 0, +0x40 = 1`, history, `cur = s`,
  `Dispatch(+0x40 = 1, +0x41 = 0)`, `+0x40 = 0`. **No timestamp update** on this path.
- Both paths first `XUnlock` the name tables if loaded.

`PetSprite::NewState(PetState)` 0x0054ED90 = `BaseNewState(s)` on +0x3D08; then, unless s is 9
(Held), 10 (Dropped), 0x11 (DroppedInBasket) or 0x22 (SnagHanging), if `+0x31FC` or `+0x3200` is
set: log "Doing extra special tilt/roll reset", clear the smart pointer at +0x3358, and re-align the
Fudgers at +0x350 (`+0x31FC`) and +0x298 (`+0x3200`) to 0 over 5 steps.

`PetSprite::Dispatch(enter, exit)` 0x0054EE60 = `SBehaviorRegistry::DispatchState(pet, enter, exit,
MapState(cur))` 0x004A8A60 → `s_registeredStates[id]->Execute(pet, enter, exit)` (vslot +4; null
entries are skipped). `PetSprite::MapState` 0x0054EEA0 is the identity.

`State::Execute(pet, enter, exit)` is the whole state: one call with `enter = true` when entered,
one per frame with (false, false), one with `exit = true` when left. State objects: +8 registry id,
+0xC 4-char tag (`'DEF '` = 0x44454620 for all built-ins), +0x10 class id (short; equals the
registry index for every built-in checked), vtable: +0 dtor, +4 Execute, +8 Clone. Base
`State::Execute` 0x004C2160 logs "Not a state!!!".

`GlobalPetStateMachine` (vtable 0x0059F988, 11 slots; allocated in `InitPetSprite`, at +0x3D4C):
same base, Dispatch is empty, adds `NewState(PetGlobalState)` 0x0054BC20 (= BaseNewState),
`InitPetGlobalState(pet)` 0x0054BBC0 (stores the pet, `LoadStateNames(3000, 2)`), `GetState`
0x0054BC30. `InitPetSprite` calls `InitPetGlobalState` then `NewState(1)`. It is a labelled value
(the `eCatGS_*` names in STBL 3000 are its debug names) that other code reads with GetState (TBD:
who reads/sets it).

**STBL resources** (`res/Petz_4/STBL/`): 1000 = 102 `eCatState_*` names, 2000 `eMouseState_*`,
3000 = 44 `eCatGS_*`, 4000 `eMouseGS_*`. They are **debug names only** (LoadStateNames(1000, 0x56)
in `InitPetSprite` 0x0054D0A1; used for log output) and are **stale** (Petz 3-era lists: they do
not match the Petz 4 registry below, e.g. 1 = `preStalking` but registry state 1 is Metascript).
Use the registry table, not the STBL names.

### Registered states (VERIFIED: SBehaviorRegistry::RegisterDefaultStates 0x004B43D0)

`SBehaviorRegistry::Initialize` 0x004A85D0 creates the three arrays (`s_registeredGoals` 0x642888
/ count 0x64288C, `s_registeredPlans` 0x6428A0 / 0x6428A4, `s_registeredStates` 0x6428B0 /
0x6428B4) and calls RegisterDefaultGoals 0x004A8CF0, RegisterDefaultPlans 0x004AE7A0,
RegisterDefaultStates 0x004B43D0. Registration order = registry index = the `PetState` /
`PetGoalName` / `PetPlanName` value (a duplicate, compared by class id + tag, is not registered
twice; DLLs can `Register*`/`Replace*` later). 86 states (matches `LoadStateNames(1000, 0x56)`).
"bytes" = rough Execute size (to the last instruction `tools/x86dis.py --func` finds).

| id | class | vtable | Execute | bytes |
|---|---|---|---|---|
| 0 | State | 0x0059BF9C | 0x004C2160 | 37 |
| 1 | StateMetascript | 0x0059ACC8 | 0x004A0490 | 2728 |
| 2 | StateMaltoscript | 0x0059ACD8 | 0x004A1020 | 823 |
| 3 | StateLocomote | 0x0059BDB8 | 0x004C2210 | 1037 |
| 4 | StatePerformLocomote | 0x0059BDA8 | 0x004C26A0 | 8187 |
| 5 | StateNewbornCrawl | 0x0059BD98 | 0x004C4720 | 1622 |
| 6 | StateSpinOnAFoot | 0x0059BD88 | 0x004C4E00 | 223 |
| 7 | StateTripAndSkid | 0x0059BD78 | 0x004C4F70 | 261 |
| 8 | StateWaitBelowHorizon | 0x0059BD68 | 0x004C5100 | 349 |
| 9 | StateHeld | 0x0059AD54 | 0x004A4040 | 4164 |
| 10 | StateDropped | 0x0059AD78 | 0x004A5170 | 6054 |
| 11 | StateGimmeSpace | 0x0059AD88 | 0x004A6A00 | 1580 |
| 12 | StateSleepWalk | 0x0059BD58 | 0x004C52E0 | 2179 |
| 13 | StateEnterPetDoor | 0x0059AD44 | 0x004A3720 | 2094 |
| 14 | StatePreExitPetDoor | 0x0059ACF8 | 0x004A15B0 | 2886 |
| 15 | StateWaitBehindPetDoor | 0x0059AD24 | 0x004A22E0 | 2551 |
| 16 | StateExitPetDoor | 0x0059AD34 | 0x004A2DC0 | 2164 |
| 17 | StateDroppedInBasket | 0x0059A964 | 0x004934E0 | 1465 |
| 18 | StateBlendDock | 0x0059AAFC | 0x00497300 | 505 |
| 19 | StateBounceDock | 0x0059AB0C | 0x004975E0 | 1414 |
| 20 | StateSkidorJumpDock | 0x0059AB3C | 0x00498360 | 515 |
| 21 | StateBounceContactDock | 0x0059AB1C | 0x00497C50 | 732 |
| 22 | StateCarryPetDock | 0x0059AB2C | 0x00498010 | 609 |
| 23 | StateBounceToRotation | 0x0059AB4C | 0x00498650 | 262 |
| 24 | StatePickUpSprite | 0x0059AB5C | 0x00498840 | 717 |
| 25 | StateDropSprite | 0x0059AB6C | 0x00498BF0 | 399 |
| 26 | StateThrowSprite | 0x0059AB7C | 0x00498E60 | 259 |
| 27 | StateRegrabSprite | 0x0059AB8C | 0x00499050 | 206 |
| 28 | StateJumpOnAndRideSprite | 0x0059AB9C | 0x00499300 | 1089 |
| 29 | StateLeanOnLedge | 0x0059ABB4 | 0x00499830 | 568 |
| 30 | StatePreStalking | 0x0059A8C0 | 0x004917A0 | 378 |
| 31 | StateCatStalking | 0x0059A8D8 | 0x00491A00 | 1335 |
| 32 | StatePouncing | 0x0059A8E8 | 0x00492020 | 1251 |
| 33 | StateSnagPouncing | 0x0059A8F8 | 0x004925F0 | 364 |
| 34 | StateSnagHanging | 0x0059A908 | 0x00492840 | 865 |
| 35 | StateLookAroundAtToys | 0x0059ADA8 | 0x004A7580 | 825 |
| 36 | StateEatCapturedSprite | 0x0059ABE4 | 0x00499C40 | 284 |
| 37 | StateEatDrinkFromBowl | 0x0059ABF4 | 0x00499E40 | 1320 |
| 38 | StateEatFromHand | 0x0059AC04 | 0x0049A450 | 350 |
| 39 | StateJumpIntoBasket | 0x0059A954 | 0x00492FC0 | 1068 |
| 40 | StatePeekFromBasket | 0x0059A998 | 0x00493E70 | 856 |
| 41 | StateEndPeekFromBasket | 0x0059A9A8 | 0x004942B0 | 468 |
| 42 | StateJumpOutOfBasket | 0x0059A9B8 | 0x00494570 | 443 |
| 43 | StatePrepareForJump | 0x0059BF04 | 0x004BE8E0 | 430 |
| 44 | StateJumpToEdge | 0x0059BF14 | 0x004BEB60 | 513 |
| 45 | StateCrawlUpEdge | 0x0059BF24 | 0x004BEE30 | 1311 |
| 46 | StateCrawlAlongCeiling | 0x0059BF34 | 0x004BF420 | 802 |
| 47 | StateJumpToLedge | 0x0059BF4C | 0x004BF810 | 723 |
| 48 | StateBeOnLedge | 0x0059BF5C | 0x004BFBF0 | 5521 |
| 49 | StateDroppedOntoLedge | 0x0059BF6C | 0x004C1580 | 939 |
| 50 | StateCatJumpToCeiling | 0x0059C224 | 0x00512710 | 896 |
| 51 | StateCatMoment | 0x0059AD98 | 0x004A7110 | 900 |
| 52 | StatePetting | 0x005A0E20 | 0x0054FFC0 | 3855 |
| 53 | StateMayEndPetting | 0x005A0E30 | 0x00550F90 | 568 |
| 54 | StateAfterPetting | 0x005A0E40 | 0x005512A0 | 164 |
| 55 | StateUpsetPetting | 0x005A0E50 | 0x00551410 | 119 |
| 56 | StateTuggingToSnagging | 0x0059C3E4 | 0x00519570 | 171 |
| 57 | StateStealToyAttempt | 0x0059C3F4 | 0x005196E0 | 438 |
| 58 | StateTugger | 0x0059C3B4 | 0x00518660 | 917 |
| 59 | StateTuggee | 0x0059C3C4 | 0x00518AC0 | 2154 |
| 60 | StateTugEnd | 0x0059C3D4 | 0x005193F0 | 185 |
| 61 | StateUserTugToyTugging | 0x0059C404 | 0x00519960 | 1551 |
| 62 | StateSwatting | 0x0059C32C | 0x00515CE0 | 3010 |
| 63 | StateMayEndSwatting | 0x0059C33C | 0x005169A0 | 745 |
| 64 | StateSprayed | 0x0059C234 | 0x00512B60 | 407 |
| 65 | StatePotatoBug | 0x0059C25C | 0x00512F50 | 2595 |
| 66 | StatePainted | 0x0059C24C | 0x00512DC0 | 200 |
| 67 | StateSucklingStand | 0x0059C2EC | 0x00515320 | 1224 |
| 68 | StateSucklingOnBack | 0x0059C2FC | 0x005158B0 | 630 |
| 69 | StateMounter | 0x0059AA7C | 0x00496220 | 456 |
| 70 | StateSniffer | 0x0059AA8C | 0x004964D0 | 387 |
| 71 | StateContactee | 0x0059AA9C | 0x00496740 | 975 |
| 72 | StateConceive | 0x0059BFCC | 0x004C71E0 | 864 |
| 73 | StateWrestler | 0x0059C47C | 0x0051F290 | 880 |
| 74 | StateWrestlee | 0x0059C48C | 0x0051F6D0 | 725 |
| 75 | StateWrestleSwitch | 0x0059C49C | 0x0051FA70 | 656 |
| 76 | StateNipper | 0x0059C03C | 0x004CBE80 | 982 |
| 77 | StateNippee | 0x0059C04C | 0x004CC320 | 968 |
| 78 | StateNipToWrestle | 0x0059C05C | 0x004CC7B0 | 681 |
| 79 | StateTosser | 0x0059AAAC | 0x00496C00 | 310 |
| 80 | StateTossee | 0x0059AABC | 0x00496E20 | 253 |
| 81 | StateTosseeCatch | 0x0059AACC | 0x00497000 | 297 |
| 82 | StateCatFighter | 0x0059AA0C | 0x00495040 | 925 |
| 83 | StateCatFightee | 0x0059AA1C | 0x004954C0 | 1486 |
| 84 | StateCatFightEnd | 0x0059AA2C | 0x00495B80 | 194 |
| 85 | StateFailSafeState | 0x0059ACE8 | 0x004A1440 | 133 |

Execute is slot +4 of each vtable; ctor VAs are in the same address range (e.g. StateMetascript
ctor 0x004A03B0).

## 3. Brain: goals, plans, emotions

Three registries, three token types. A **GoalToken** (0x140 bytes, vtable 0x0059A980) is one
entry of the pet's goal stack; it embeds a **PlanToken** (vtable 0x0059A974) at +0x40. A Goal
object (registry) decides *whether* to want something (`Filter`) and *which plan* to use
(`Execute`); a Plan object runs the plan **steps** and calls plan primitives that set a State.

### 3.1 GoalManager (VERIFIED; vtable 0x0059BE24, 27 slots; pet `+0x3D54`)

Fields: +4/+8 to-do list (array of 0x3C-byte `GoalRequestToken`s / count), +0x10 the pet,
+0x14 **goal stack**: 10 GoalTokens (0x140 each, slot 0 = the active goal), +0x1C capacity 10,
**+0x20 goal processing enabled** (`SetGoalProcessing` 0x004B95F0), +0x24.. a saved copy of an
interrupted goal, +0x164 `time(NULL)` at construction.

GoalToken fields used here: +4 goal id (-1 = empty slot), +0x14 / +0x24 the two sprite arguments
(XTSmartPtr pointer fields), +0x28/+0x2C/+0x30 int arguments, **+0x34 goal status**, **+0x38
priority**, +0x40 PlanToken; +0x134 repeat counter; +0x138 byte "replace in place" (AddGoal,
SetGoalProcessing); +0x139 byte written by Goal::Execute and read by ReactToVoiceInterpretation
0x0056C510, **never copied by operator= / CopyGoal and never reset by Initialize** (it belongs to
the stack slot, not the goal); +0x13C FilterGoal's counter. Field-by-field tables:
notes/goalmanager.md.
PlanToken fields (relative to the PlanToken; +0x40 in the GoalToken): +4 **plan id**, +0x14/+0x24
sprites, +0x28/+0x2C/+0x30 args (e.g. the UAction for PlanMetascript), **+0x34 plan status**,
**+0x38 step index** (`step * 4 + phase`), +0x3C total ticks / 14, +0x40 ticks in step / 14,
+0x44 total ticks, +0x48 ticks in step, +0x4C pending "go to step" (-1 = none). The initial step
is **-1**. PlanToken::operator= 0x004B7770 does not copy the two XTSmartPtr<Ledge> (+0xC0/+0xD0).

Goal status (+0x34): 0 new, 1 running, 2 interrupted/resumed, 3/4 (set by Goal::Execute paths),
5 finished. Plan status (+0x34 of the PlanToken): 0 start, 1 running, 2 go-to-step pending,
3 step succeeded, 4 step failed, 5 advance to the next step. Phase (step & 3): 0 enter the step
(run once), 1 running, 2 success, 3 failure.

**`GoalManager::UpdateGoals` 0x004B8C50** (vslot 0x14; once per tick from RunUpdate, and
re-entered from AddGoal, SetPlanStepStatus, PlanSuccess / PlanFailure, SetGoalProcessing, goals'
own Execute and itself). Does nothing unless +0x20.
1. If the active goal id is -1: pet vslot 0x2DC **`PetSprite::GenerateNewGoal`** 0x004BCC70 (below).
   Else if the active priority is 0x3C or 0x32, it becomes 0x4B.
2. A downloaded-action removal check (pet `+0x338C` > 0, vslot 0x134) — TBD, toy add-ons only.
3. status 0: `PlanToken::Initialize` 0x004B76F0 (vfunc +4), plan sprites = goal sprites,
   `SetGoalHistory(goal, time(NULL))` (wall clock; also with goal -1).
   status 2: status = 1, plan step = pending (PlanToken +0x4C = GoalToken +0x8C) if set, plan
   status = 2.
4. status != 1: pet vslot 0x2F8 `DispatchGoals` 0x004EFCD0 → `s_registeredGoals[MapGoal(id)]`
   vslot 4 **`Goal::Execute(pet, token)`** (chooses the plan: writes PlanToken +4 and args);
   then `PrintOutGoals` (debug log).
5. status 0 → 1.
6. status 5: `DeleteGoal(0, true)`, pet vslot 0x2E0 `MaybeAddPauseGoal(oldGoal)` 0x004EFD10
   (0, 1 or 2 percentChance draws; below), then **UpdateGoals again** (recursion: the next goal
   starts in the same tick).
7. status 1: `UpdatePlan(token + 0x40)`.

**`GoalManager::UpdatePlan(PlanToken&)` 0x004BA290** (vslot 0x50; Ghidra mislabels it
SetPlanStepStatus): ticks++ (+0x44, +0x48, /14 into +0x3C/+0x40); by plan status: 0 → step 0;
2 → status 1, step = pending (or `MoveToPhase(0)`); 3 → `MoveToPhase(2)`; 4 → `MoveToPhase(3)`;
5 → `AdvanceToNextStep` 0x004BA3B0 (step = (step & ~3) + 4, step ticks 0), status 1, pending -1.
Then pet vslot 0x2FC `DispatchPlans` 0x0050B130 → `s_registeredPlans[MapPlan(id)]` vslot 4
**`Plan::Execute(pet, planToken)`**. If the phase is 0 afterwards, `MoveToPhase(1)`, on whatever
plan sits at that PlanToken by then (slot 0's, possibly another goal's). Status 0 stays 0: every
Plan::Execute sets 1 itself on entry. Status 2 does not clear the pending step.
`SetupGoToStep(pt, step)` 0x004BA410 sets step, status 2, and calls UpdatePlan at once.

**A new goal runs UpdatePlan twice in its first tick**: the outer UpdateGoals sees an empty slot 0
→ GenerateNewGoal → AddGoal → the nested UpdateGoals runs Execute and UpdatePlan (step 0.0 → 0.1);
then the outer UpdateGoals carries on with slot 0, now at status 1, and calls UpdatePlan again.

**`SetGoalProcessing(on)` 0x004B95F0** (vslot 0x2C), on a change to true: slot 0 with +0x138 set →
DeleteGoal(0) + UpdateGoals; else a goal in slot 0 → SetPlanStepStatus(2) (the plan resumes).

**`GoalManager::SetPlanStepStatus(s)` 0x004B9290** (vslot 0x5C): active PlanToken status = s,
then **UpdateGoals** (re-entrant). This is how a State reports back: e.g. StateMetascript calls
`SetPlanStepStatus(3)` when PopScript returns bit0 (the script ended), StateCatMoment likewise.
`PlanSuccess` 0x004B92B0 / `PlanFailure` 0x004B92E0 (vslots 0x54/0x58) finish the goal.

So one tick can run: script ends → SetPlanStepStatus(3) → UpdateGoals → UpdatePlan → Plan::Execute
success phase → status 5 → … → the goal finishes → UpdateGoals → GenerateNewGoal → new goal →
Goal::Execute → Plan::Execute step 0 → plan primitive → `NewState` (exit old + enter new state,
which pushes the new action) — and because `PetSprite::PopScript` does not stamp the frame when it
returns bit0, the new state can pop its first frame in the same tick (StateCatMoment does this
explicitly).

### 3.2 Choosing a goal (VERIFIED unless marked)

Goal searches (`SearchAndAddGoal(context, event, sprite1, sprite2, flag)` 0x004B9940, vslot 0x3C):
returns at once if the active goal's registry entry has byte +0x17 set (non-interruptible) or a
sprite argument is unknown to the Personality (sp1 is not checked when `flag` is set); else `NewResetToDoList` (vslot 0x4C),
**`SearchGoals`** (vslot 0x40), **`NewAddGoalFromToDoList(false)`** (vslot 0x48).

| context | caller | when |
|---|---|---|
| 0 | `PetSprite::HandleEvents` 0x0049BE40 (at 0x0049C9CC) | once per queued event (`+0x4B4C`/`+0x4B50`), with the event and its sprites |
| 1 | `PetSprite::HandleBiorhythms` 0x004BB870 | every 0x8C = 140 ticks (countdown `+0x3E44`) unless the active goal is non-interruptible |
| 2 / 3 | `PetSprite::GenerateNewGoal` 0x004BCC70 | when the goal stack is empty: `percentChance(50)` is always drawn; 3 if it passes or slot 0 is (still) empty, else 2 |

**`SearchGoals` 0x004B9B30**: a sprite argument equal to the pet itself becomes g_EmptySprite
first. For every registered goal i (in registry order): `w =
goal->Filter(pet, context, event, &prio, sp1, sp2, &a, &b, &c)` (vslot 0xC). If w != 0:
`att = Personality::GetAttitudeTowardsGoal(GoalToken(i, prio))` 0x004CD290 (clamped 0..100:
`BehaviorDescriptor::Similarity` of the pet's GoalDescriptor against a local one of 22 default
(DontCare) DataValues, so always 50 whatever the goal, + `AssociationMatrix::GetAssociation(goal)`
0x004CEED0 with `time(NULL)`, 0 until LearnByReinforcement teaches the pet; notes/emotions.md),
`f = ftol((att - 50) * 0.02 + 1.0)` — **integer 0, 1 or 2** (att < 50 → 0, 50..99 → 1, 100 → 2;
a faithful quirk: half the attitude range drops the goal), weight = `f * w`; append a
GoalRequestToken(weight, Goal+0x20 (= i for the built-in goals), prio, sprites, a, b, c) to the
to-do list (logged "##### %d Adding %s (%d) to ToDoList"). The Filter's sprite arguments are
in/out: a Filter may replace sp1 / sp2.

**`NewAddGoalFromToDoList` 0x004B9FE0**: if the weight sum S > 0: `r = rand2(0, S)` 0x0046C0E0
(one `rand()` draw unless S == 0), pick the first entry with `r <= w` and `w != 0`, else
`r -= w` (so r = S never falls off; entry weights are not exactly proportional: r ranges over
S + 1 values); build a GoalToken (priority from the Filter) and **`AddGoal`** it.

**`AddGoal` 0x004B8EF0** (vslot 0x10):
- rejects anything but priority exactly 100 while asleep (pet vslot 0x314 AreWeAsleep), priority 0,
  and a slot with the same goal id and sp1 at ≥ the *unfiltered* priority;
- pet vslot 0x2E8 `FilterGoal` 0x004BD4C0 may change the priority (below);
- a second scan deletes lower-priority duplicates (same id and sp1), **except CarryPet (0x0A)**;
  after a delete the scan skips the slot shifted into that index; a duplicate at ≥ the filtered
  priority rejects;
- inserts before the first slot of lower priority (priority ≥ 0x62: lower *or equal*); no such slot
  → a warning and nothing is added;
- a running goal at that slot gets status 2 and, if its registry entry has +0x16, is saved at
  GoalManager+0x24 with `time(NULL)` at +0x164;
- at slot 0 with +0x138 set the new goal **replaces it in place** (the old goal is dropped, not
  pushed down); otherwise slots move down (slot 9 is lost);
- then `TrimGoals(50, 2)`, `TrimGoals(25, 2)`, and if the goal landed in slot 0:
  CleanUpAfterPreviousGoal (vslot 0x2E4) and UpdateGoals; on the replace path
  **MaybeAddPauseGoal(the new goal's id)** first, and UpdateGoals is skipped if that added a goal.

**`TrimGoals(prio, keep)` 0x004B9720 is buggy**: with n = the slots 1..9 at `prio` and `first` =
the first of them, it calls DeleteGoal(i) for i = first .. first+n-keep-1; each delete shifts the
stack up, so it removes every other slot from `first` on, whatever their priority (the
tools/goalmanager.py self-test deletes a 0x19 goal with TrimGoals(0x32, 2) and keeps three 0x32 ones).

**`FilterGoal` 0x004BD4C0** (only for priority 0x4B): bumps +0x13C of the first lower-priority slot
with the same goal and sprites; then for every slot at 0x4B it demotes the slot (0x3C, and later
0x3C slots to 0x32) unless the new goal is Eat (0x18) or InvestigateSprite (0x30) and the cursor
case does not apply, in which case the **new** goal drops to 0x32 instead. UpdateGoals puts 0x3C /
0x32 back to 0x4B when such a goal reaches slot 0.

**`MaybeAddPauseGoal(old)` 0x004EFD10** (pet vslot 0x2E0) → bool: false (no draw) after Pause
(0x45) or LookAroundAtToys (0x34), for a newborn, or while the active goal is non-interruptible;
DetachSprites(-1) if `+0x3310 != MapFromUBall(3)`; no pause when the active goal has priority
≥ 0x62, Goal byte +0x15, or is GreetUser / RunAwayFromSprite / SuckleSprite / TugOnSprite /
StalkAttackSprite; if the active goal involves the cursor or the user drags a sprite within
2·`+0x3E08`, `percentChance(90)` cancels it; then `percentChance(20)` → **LookAroundAtToys (0x34)
at 0x4B**, else **Pause (0x45) at 0x63**. 0, 1 or 2 draws.

DeleteAllGoalsWithSprite 0x004B9640 also matches the plan sprites; it restarts the scan after each
delete and stops at an empty slot or after 11 deletes. It and DeleteAllGoalsBeyondIndex do nothing
while `IsSpriteInContainer1(pet)` (vslot 0x35C) unless forced.

**`GenerateNewGoal` 0x004BCC70** special cases before the search (each a GoalToken + AddGoal).
The blocks are **not exclusive**: each may add a goal (and every AddGoal landing in slot 0 runs a
nested UpdateGoals at once), and the search still runs after them; only the dependent-pet block
returns early.
- screen saver (`g_ShlGlobals+0x2B`): prop = `MyGet1AlpoByAdj(type 6)`; with a prop,
  `percentChance(30)` must pass; unless the active goal is SSBringProp already: goal 0x5F
  `SSBringProp` (priority 0x63), a28 = 1 when there is **no** prop, else 0.
- `g_ShlGlobals+0x274` set, not screen saver, biorhythm 7 ≥ PetzInfo+0x1C, and
  `ftol(difftime(now, PetzInfo+0x44) / 86400) > 0` (days, wall clock): `percentChance(bio7/5)`
  → host character: `GoToSprite` (0x23, 0x63) at an off-edge point; else `EnterPetDoor` (0x1A,
  0x63); a failed draw → `ActNeglected` (0, priority **0x63**). (Neglect: the pet leaves.)
- `g_ShlGlobals+0x274 == 0` and `percentChance(3)` and `g_ShlGlobals+0x4D8 == 0` →
  `EnterPetDoor` (0x1A, priority 98): **a 3 % chance per goal generation that the pet leaves**.
- carrying a dependent pet (word `+0x4904` != -1, `+0x3EF8`, `+0x3E20` < 0x46) → **CarryPet
  (0x0A, 0x63, sp1 empty, sp2 = FindPetByDependentID 0x0049F6F0(+0x4904), a28 = 1)** and return;
  else, unless the active goal is non-interruptible, the normal **`SearchAndAddGoal(3 or 2, -1,
  empty, empty, 0)`**.

RNG summary for the brain (MSVCRT `rand()`, the one global stream, scp.md §4): every
`percentChance(p)` (= `(rand()>>2) % 100 < p`, vslot 0x2BC 0x00520D10) and `rand2` is a draw.
Draw sites on the per-tick path (lower bounds: counted `call [rand]`/`percentChance`/`rand2`
sites, not counting `call esi` reuse): HandleEvents ≥3, HandleMiscLayering ≥4, HandleSocialAwareness
≥4, HandleUserTugging ≥2, HandlePetting ≥1, HandleBiorhythms ≥4, HandleCaseZSort ≥2,
GenerateNewGoal 4, NewAddGoalFromToDoList 1, MaybeAddPauseGoal 0..2, the goal Filters (direct
sites in BeOnLedge, ChaseSprite, FollowSprite, GiveGiftSolo, Groom, Hairball, LureMouse, PropUsed,
RunAround, RunAwayFromSprite, SharpenClawsOnSprite, SinkDrink, Sleep, SniffSprite, SpraySprite,
SwitchSprite, TossSpriteWithPet, TugOnSprite, WatchObject; Eat's Filter has none, the draw at
0x004DA321 is GoalEat::Execute's; many more through callees: AmIOKToDoStuff in 36 Filters and the
23 MCIFilter users, IFeelOKAbout / IFeelFinickyAbout, the toy finders; all transcribed in
`tools/goalfilters.py`, notes/goalfilters.md has the lone-pet draw table), plus the states
(StatePerformLocomote ≥14, StateExitPetDoor ≥6, Pre/WaitBehindPetDoor ≥4 each, StateCatMoment,
StateMetascript, GoalIdle::Execute 1). Most are conditional; the order is the call order above.

**Wall clock** (cannot be reproduced exactly; PORT stand-ins needed): `XBrain::Update` 0x00431140
(biorhythms; `timeGetTime()/17` ticks: type 2 steps toward the centre every N s, 3 sine wave,
4 square wave), `StateMachine` +0x34, goal history / `GetAttitudeTowardsGoal` / AddGoal
(`time(NULL)`), GenerateNewGoal's neglect test (`difftime`).

### 3.3 Emotions, biorhythms, personality (survey)

- `EmotionManager` (vtable 0x0059AC40; pet `+0x3D58`): `UpdateEmotions` 0x0049B3D0 runs every
  14 ticks (countdown +0x10): each of ≤ 30 emotion tokens (0x30 bytes at +4) with +0x2C < 1 is
  deleted, the others go to pet vslot 0x300 `DispatchEmotions` 0x004D2EF0; then PrintOutEmotions.
- Biorhythms: 9 `XBrain` objects (0x2C bytes, vtable 0x00598344) at `PetzInfo(+0x4B74)+0x9B0`,
  updated every tick by HandleBiorhythms (index 2 at +0x58 drives `XBallz::SetFatness`, index 8
  at +0x160 is the age: checked against +0x3E48; a counter reset at >= 0x127500 ticks adds 6).
  Pets use only XBrain types 1 and 2 (no sine / square). LoadPetBiorhythms re-rolls b0, b1, b3..b6
  when the pet was saved more than 30 **minutes** ago. The biorhythm goal search counts down
  from 70, then 140. Increment/DecrementTraitValue3 do nothing (`ret 0xC`). Read by
  `GetPetBiorhythm2` 0x00490390 (vslot 0x718). Transcribed in `tools/petsensors.py`
  (notes/petsensors.md).
- `Personality` (pet vslot 0x2F0 `GetPersonality`): attitudes toward sprites and goals from the
  genome (`Genome::CreateSpriteAttitudes/CreateBehaviorAttitudes` in InitPetSprite) and an
  `AssociationMatrix` (learned). Transcribed in `tools/personality.py` / `faithful/personality.js`
  (notes/emotions.md): `PetSprite::ConstructGenome` 0x0053AEA0 + the breed overrides,
  `Allele::Combine` 0x00539DF0, `BehaviorDescriptor::Similarity` 0x004CFA80, the readers.
  `Allele::PickState` 0x00539D20 (StateLocomote's gait from sprite attitude 0x25, the walk's
  catnip test 0x26) draws nothing: the index of the lowest set bit.
- `StochasticsManager` (pet `+0x3C30`), `CharacterDebugManager` (`+0x3D5C`), `WatchWindow`s,
  `SliderWindow` (`+0x3D50`): debug / tuning, TBD.

### 3.4 Plan primitives → states (VERIFIED for the ones listed)

Plans never touch the VM directly: they call pet vslots 0x628..0x73C, named `<Verb><nargs>`
(exports), which store their arguments in pet fields, usually `ResetStack(0, 5)` (vslot 0x84),
and call `NewState(id)`:

| primitive | vslot | VA | state |
|---|---|---|---|
| `PlayUAction4(ua, flag, sp1, sp2, reset)` | 0x6CC | 0x0048F6A0 | 1 Metascript (UAction at `+0x4B34`, sprites `+0x4B20/+0x4B30`, flag `+0x4B98`) |
| `PlayCatAction4` / `PlayDogAction4` / `PlayMaltoUAction4` | 0x6C0/0x6C4/0x6D0 | 0x0048F400/0x0048F4E0/0x0048F780 | 1 / 1 / 2 Maltoscript |
| `LocomoteToPoint2(x, y)` | 0x6A0 | 0x0048F040 | 3 Locomote (target `+0x3CCC/+0x3CD0`) |
| `LocomoteToSprite1(sp)` | 0x6A4 | 0x0048F0B0 | 3 Locomote |
| `CatMoment0()` | 0x654 | 0x0048E670 | 0x33 CatMoment |
| `EnterPetDoor0()` | 0x674 | 0x0048E970 | 0xD EnterPetDoor |
| `GimmeSpace0()` | 0x67C | 0x0048E9B0 | 0xB GimmeSpace |
| `LookAroundAtToys1(sp)` | 0x6A8 | 0x0048F120 | 0x23 LookAroundAtToys |

(Full list: `python tools/vtslots.py 0x0059EFC8 611 | grep -E "[0-9]$"`; the NewState callers are
`python tools/xref.py 0x0054ED90 --calls`, 132 sites.)

Example plans:
- **PlanMetascript** (54) `Execute` 0x004FDAD0: step 0 phase 0: UAction < 100000 →
  `PlayUAction4(args +0x28, +0x2C != 0, sp1, sp2, true)`; ≥ 100000 (downloaded) →
  PlayCatAction4/PlayDogAction4 by species (`GetAdjValue(1)`); step 1: `HandleRewarded` +
  PlanSuccess; step 2: `GimmeSpace0`; phase 2 → plan status 5 + UpdatePlan; phase 3 → PlanFailure.
- **PlanCatMoment** (12) `Execute` 0x004F37C0: step 0: `CatMoment0()`; step 1: HandleRewarded +
  PlanSuccess; same phase 2/3 handling.

Example goal: **GoalIdle** (44). `Filter` 0x004DE730: only in context 3 with no sprite
arguments (and not a newborn/infant special case): priority 0x4B, weight **0x32**.
`Execute` 0x004DE980: status 0: if cat (`GetAdjValue(1) == 0`) and `(rand()>>2) % 100 < 50` →
plan 12 CatMoment; else plan 54 Metascript with UAction 0x259 (if `g_ShlGlobals+0x30 == 0`), else
0x185 (token +0x28 == 0) or 0x186; status 3: repeat while +0x134 < +0x28, else status 5;
status 4 → 5. (Cat actions: 0x259 → 1148, 0x185 → 816, 0x186 → 1565, all "idle" metascripts that
loop `playAction`/`lookAtRandomPt`; UAction → species action tables 0x0062A954 (cat) /
0x0062B4B4 (dog), UActions 0x26C..0x2D7 go to the breed DLL via vslot 0x8D0; `MapFromUAction`
0x0051A470.)

### 3.5 States used by idle / walking (survey)

- **StateMetascript** (1) `Execute` 0x004A0490: enter: `+0x3EA4 = +0x4B98`, `PushUAction(+0x4B34)`
  (vslot 0x8B4). Exit: stop a held/social diversion (vslot 0x5E4), Fudger +0x1E0 drift 0. Tick:
  `IfOffscreenThenAnimateOnscreen` (vslot 0x4CC), `PopScript`; if it returned true (already popped
  this frame) return; else handle the script **cues** (`ScriptSprite::IsCued(n)` for n = 3..0x12:
  look at user / sprite, eat, pick up …; 0xE/0xF/0x10 play pet sounds with rand gates 50 %/20 %/10 %);
  if the pop result has bit0 → `SetPlanStepStatus(3)`.
- **StateCatMoment** (0x33) `Execute` 0x004A7110: enter: counters, `n = rand%3 + 1`, a random
  look box (4 draws over the screen rect `g_ShlGlobals+0x2AC..0x2B8`, sizes `rand%90`). Exit:
  StopAnySocialDiversion, head-tilt Fudger +0x578 reset. Tick: PopScript; offscreen → success;
  every `rand%40 + 9` ticks a new look target (75 %: random point in the box, else look at user),
  70 %: head tilt `rand%20 - 10`; after 5 looks, 40 %: alternate UAction 2 ↔ 0x1B; when the
  action ends: done (→ SetPlanStepStatus(3)) once counter > n with chance 25 % (90 % after 4),
  else push UAction (1 if done else 2/0x1B) and **PopScript again in the same tick**.
- **StateLocomote** (3) `Execute` 0x004C2210 (≈1 KB): enter: pick the gait (Personality sprite
  attitude → `Allele::PickState`, rand), push the start action; when the script ends →
  `NewState(4)`.
- **StatePerformLocomote** (4) `Execute` 0x004C26A0 (≈8 KB, ≥14 rand sites): the walk loop
  (target reached `IsLocomotionTargetReached` 0x004C5B70, custom conditions 0x004C6460, head
  tracking 0x004C6F00, trips 7 / spins 6, jumps 43–47). The largest single piece.
- **StateFailSafeState** (0x55) `Execute` 0x004A1440: `PetSprite::FailSafe` 0x0051B540 =
  DetachSprites, ClearTransitioningFlags, NewState(0x55).

### 3.6 Goal registry (109 goals; id = registry index, class id 0x4E21 + id)

`Filter` returns the weight (0 = not wanted) for a search context; goals whose Filter is a 2-byte
stub are only ever added explicitly (by GenerateNewGoal, other goals, events, the UI). "Filter
bytes" is the gap to the next function, not the Filter's size (Eat's Filter is 1360 bytes).
WatchObject's Filter has no gate, so its goal bytes are never applied.

| id | goal | Execute | Filter | Filter bytes |
|---|---|---|---|---|
| 0 | ActNeglected | 0x004D3FB0 | 0x004D3FA0 | 2 (stub: returns 0, explicit only) |
| 1 | AdoptionKitFaceoff | 0x004D40E0 | 0x004D40D0 | 2 (stub: returns 0, explicit only) |
| 2 | AdultAndChildTogether | 0x004D4270 | 0x004D4160 | 262 |
| 3 | AffectionToCursor | 0x004D4910 | 0x004D43F0 | 1311 |
| 4 | BattEyes | 0x004D4C20 | 0x004D4B10 | 269 |
| 5 | BeOnLedge | 0x004D52B0 | 0x004D4D00 | 1455 |
| 6 | BondWithBuddy | 0x004D5510 | 0x004D5400 | 262 |
| 7 | BringSpriteToSprite | 0x004D55B0 | 0x004D55A0 | 2 (stub: returns 0, explicit only) |
| 8 | BringToyInShame | 0x004D5740 | 0x004D5730 | 2 (stub: returns 0, explicit only) |
| 9 | BurySprite | 0x004D5ED0 | 0x004D5870 | 1631 |
| 10 | CarryPet | 0x004D60C0 | 0x004D60B0 | 2 (stub: returns 0, explicit only) |
| 11 | CatFight | 0x004D62A0 | 0x004D6150 | 328 |
| 12 | CatNap | 0x004D6780 | 0x004D6440 | 820 |
| 13 | ChaseFlirt | 0x004D78C0 | 0x004D77B0 | 265 |
| 14 | ChaseSprite | 0x004D7EB0 | 0x004D79A0 | 1280 |
| 15 | ChewOnSprite | 0x004D85A0 | 0x004D8060 | 1332 |
| 16 | CircleTogether | 0x004D88A0 | 0x004D8790 | 265 |
| 17 | ClimbWall | 0x004D8CA0 | 0x004D8980 | 783 |
| 18 | Clothed | 0x004D8DA0 | 0x004D8D90 | 2 (stub: returns 0, explicit only) |
| 19 | ComfortPet | 0x004D91C0 | 0x004D90B0 | 262 |
| 20 | DealWithEnemy | 0x004D93D0 | 0x004D92C0 | 254 |
| 21 | DefendMe | 0x004D94B0 | 0x004D94A0 | 2 (stub: returns 0, explicit only) |
| 22 | DefendToy | 0x004D9750 | 0x004D9580 | 453 |
| 23 | DigUpSprite | 0x004D9C90 | 0x004D97E0 | 1196 |
| 24 | Eat | 0x004DA270 | 0x004D9D20 | 2066 |
| 25 | Emotional | 0x004DA5B0 | 0x004DA5A0 | 2 (stub: returns 0, explicit only) |
| 26 | EnterPetDoor | 0x004DA8C0 | 0x004DA8B0 | 2 (stub: returns 0, explicit only) |
| 27 | ExploreOceanWaves | 0x004DA990 | 0x004DA980 | 2 (stub: returns 0, explicit only) |
| 28 | FierceInfant | 0x004DAC60 | 0x004DA9F0 | 607 |
| 29 | FollowSprite | 0x004DB5E0 | 0x004DAD10 | 2251 |
| 30 | GiveGiftSolo | 0x004DBE30 | 0x004DB720 | 1801 |
| 31 | GivingGiftsTogether | 0x004DC1E0 | 0x004DC0D0 | 261 |
| 32 | GoToOpenFullscreenArea | 0x004DC300 | 0x004DC2F0 | 2 (stub: returns 0, explicit only) |
| 33 | GravityGame | 0x004DCA80 | 0x004DC510 | 1391 |
| 34 | GreetPet | 0x004DCDD0 | 0x004DCCA0 | 293 |
| 35 | GoToSprite | 0x004DC3A0 | 0x004DC390 | 2 (stub: returns 0, explicit only) |
| 36 | GreetNewSpecies | 0x004DCF60 | 0x004DCF50 | 2 (stub: returns 0, explicit only) |
| 37 | GreetUser | 0x004DD040 | 0x004DD030 | 2 (stub: returns 0, explicit only) |
| 38 | Groom | 0x004DD470 | 0x004DD1C0 | 673 |
| 39 | GroomCapturedSprite | 0x004DD7B0 | 0x004DD540 | 611 |
| 40 | GroomOther | 0x004DDB10 | 0x004DDA00 | 265 |
| 41 | Hairball | 0x004DDEE0 | 0x004DDBA0 | 818 |
| 42 | HoardSprites | 0x004DE210 | 0x004DDF90 | 628 |
| 43 | HostPassThrough | 0x004DE4D0 | 0x004DE4C0 | 2 (stub: returns 0, explicit only) |
| 44 | Idle | 0x004DE980 | 0x004DE730 | 574 |
| 45 | IdleWithPet | 0x004DEC00 | 0x004DEAF0 | 258 |
| 46 | InBasket | 0x004DF110 | 0x004DED00 | 1024 |
| 47 | Insanity | 0x004DF270 | 0x004DF260 | 2 (stub: returns 0, explicit only) |
| 48 | InvestigateSprite | 0x004DF710 | 0x004DF700 | 2 (stub: returns 0, explicit only) |
| 49 | JumpThroughHoop | 0x004DFC90 | 0x004DF860 | 1071 |
| 50 | LickNoses | 0x004DFEB0 | 0x004DFDA0 | 265 |
| 51 | Lonely | 0x004DFF50 | 0x004DFF40 | 2 (stub: returns 0, explicit only) |
| 52 | LookAroundAtToys | 0x004E0060 | 0x004E0050 | 2 (stub: returns 0, explicit only) |
| 53 | LookAtLover | 0x004E0200 | 0x004E00F0 | 269 |
| 54 | LoveEyes | 0x004E03F0 | 0x004E02E0 | 265 |
| 55 | LureMouse | 0x004E09A0 | 0x004E0480 | 1311 |
| 56 | MarkTerritory | 0x004E0E10 | 0x004E0B50 | 694 |
| 57 | Mate | 0x004E1030 | 0x004E0EA0 | 387 |
| 58 | Metascript | 0x004E1100 | 0x004E10F0 | 2 (stub: returns 0, explicit only) |
| 59 | Mothering | 0x004E1430 | 0x004E11C0 | 614 |
| 60 | MotheringGroom | 0x004E17B0 | 0x004E1540 | 614 |
| 61 | MountSprite | 0x004E18A0 | 0x004E1890 | 2 (stub: returns 0, explicit only) |
| 62 | Naughty | 0x004E1CC0 | 0x004E1A30 | 643 |
| 63 | Nesting | 0x004E2260 | 0x004E1D90 | 1231 |
| 64 | NewbornWriggle | 0x004E2750 | 0x004E2470 | 728 |
| 65 | NipAtPet | 0x004E29E0 | 0x004E28B0 | 291 |
| 66 | Nudged | 0x004E2B00 | 0x004E2AF0 | 2 (stub: returns 0, explicit only) |
| 67 | Nurse | 0x004E2E40 | 0x004E2BA0 | 669 |
| 68 | Painted | 0x004E2F30 | 0x004E2F20 | 2 (stub: returns 0, explicit only) |
| 69 | Pause | 0x004E3000 | 0x004E2FF0 | 2 (stub: returns 0, explicit only) |
| 70 | PlayFetch | 0x004E37E0 | 0x004E3190 | 1615 |
| 71 | PlayWithSprite | 0x004E4010 | 0x004E3910 | 1774 |
| 72 | PostMating | 0x004E44D0 | 0x004E44C0 | 2 (stub: returns 0, explicit only) |
| 73 | PropUsed | 0x004E4910 | 0x004E4530 | 989 |
| 74 | PushWithNose | 0x004E4F30 | 0x004E4A70 | 1215 |
| 75 | PutToBed | 0x004E56B0 | 0x004E51B0 | 1279 |
| 76 | ReactToSound | 0x004E59C0 | 0x004E59B0 | 2 (stub: returns 0, explicit only) |
| 77 | ReactToYesNo | 0x004E5B90 | 0x004E5B80 | 2 (stub: returns 0, explicit only) |
| 78 | RideOnSprite | 0x004E62B0 | 0x004E5CF0 | 1465 |
| 79 | RollOnGround | 0x004E6720 | 0x004E63C0 | 863 |
| 80 | RunAround | 0x004E6C50 | 0x004E67B0 | 1167 |
| 81 | RunAwayFlirt | 0x004E6DF0 | 0x004E6CE0 | 265 |
| 82 | RunAwayFromSprite | 0x004E7650 | 0x004E6ED0 | 1919 |
| 83 | ScarePet | 0x004E7980 | 0x004E7870 | 254 |
| 84 | SharpenClawsOnSprite | 0x004E8020 | 0x004E7A10 | 1551 |
| 85 | ShowOff | 0x004E81C0 | 0x004E80B0 | 261 |
| 86 | SinkDrink | 0x004E8720 | 0x004E8250 | 1215 |
| 87 | Sleep | 0x004E8E50 | 0x004E8840 | 1546 |
| 88 | SleepTogether | 0x004E9610 | 0x004E9500 | 265 |
| 89 | SleepWalk | 0x004E96C0 | 0x004E96B0 | 2 (stub: returns 0, explicit only) |
| 90 | SniffPet | 0x004E9C00 | 0x004E9AF0 | 265 |
| 91 | SniffSprite | 0x004EA1A0 | 0x004E9C90 | 1287 |
| 92 | SnubSprite | 0x004EA660 | 0x004EA220 | 1087 |
| 93 | Sprayed | 0x004EA7A0 | 0x004EA790 | 2 (stub: returns 0, explicit only) |
| 94 | SpraySprite | 0x004EADE0 | 0x004EA840 | 1429 |
| 95 | SSBringProp | 0x004EAF80 | 0x004EAF70 | 2 (stub: returns 0, explicit only) |
| 96 | SSIdle | 0x004EB150 | 0x004EB140 | 2 (stub: returns 0, explicit only) |
| 97 | StalkAttackSprite | 0x004EB850 | 0x004EB1D0 | 1654 |
| 98 | StealToy | 0x004EBC80 | 0x004EB8D0 | 943 |
| 99 | SuckleSprite | 0x004ECDD0 | 0x004EC740 | 1679 |
| 100 | SunYourself | 0x004EC1B0 | 0x004EBEC0 | 748 |
| 101 | SwitchSprite | 0x004EC5B0 | 0x004EC240 | 879 |
| 102 | TossSpriteWithPet | 0x004ED3F0 | 0x004ECE50 | 1424 |
| 103 | TrainTricks | 0x004ED5A0 | 0x004ED590 | 2 (stub: returns 0, explicit only) |
| 104 | TugOnSprite | 0x004EE140 | 0x004ED940 | 2030 |
| 105 | VoiceBringSprite | 0x004EE300 | 0x004EE2F0 | 2 (stub: returns 0, explicit only) |
| 106 | WatchClouds | 0x004EE880 | 0x004EE530 | 845 |
| 107 | WatchObject | 0x004EEFF0 | 0x004EE910 | 1759 |
| 108 | WrestlePet | 0x004EF280 | 0x004EF160 | 284 |

### 3.7 Plan registry (111 plans; id = registry index)

| id | plan | Execute | bytes |
|---|---|---|---|
| 0 | ActNeglected | 0x004F0300 | 504 |
| 1 | AdoptionKitFaceoff | 0x004F0540 | 524 |
| 2 | AffectionToCursor | 0x004F07C0 | 972 |
| 3 | AmbushPet | 0x004F0C20 | 994 |
| 4 | BattEyes | 0x004F10B0 | 1069 |
| 5 | BeOnLedge | 0x004F1570 | 1659 |
| 6 | BringSpriteToSprite | 0x004F1C70 | 533 |
| 7 | BringToyInShame | 0x004F1F00 | 378 |
| 8 | BounceOffShelf | 0x004F20F0 | 1275 |
| 9 | CaptureSprite | 0x004F2660 | 1051 |
| 10 | CarryPet | 0x004F2B20 | 2107 |
| 11 | CatFight | 0x004F3540 | 497 |
| 12 | CatMoment | 0x004F37C0 | 200 |
| 13 | CatNap | 0x004F38D0 | 1230 |
| 14 | ChaseFlirt | 0x004F3E50 | 752 |
| 15 | ChaseSprite | 0x004F41D0 | 623 |
| 16 | ChewOnSprite | 0x004F44C0 | 1373 |
| 17 | CircleTogether | 0x004F4AB0 | 906 |
| 18 | ClimbWall | 0x004F4EA0 | 768 |
| 19 | ComfortPet | 0x004F5210 | 780 |
| 20 | DefendMe | 0x004F55D0 | 769 |
| 21 | DefendToy | 0x004F5920 | 234 |
| 22 | Dig | 0x004F5A50 | 2149 |
| 23 | DropZone | 0x004F6370 | 399 |
| 24 | EatCapturedSprite | 0x004F6570 | 326 |
| 25 | EatDrinkFromBowl | 0x004F6700 | 1404 |
| 26 | Emotional | 0x004F6D50 | 803 |
| 27 | EnterPetDoor | 0x004F70E0 | 1200 |
| 28 | ExploreOceanWaves | 0x004F7620 | 0 |
| 29 | FierceInfant | 0x004F7670 | 1492 |
| 30 | FollowSprite | 0x004F7D10 | 716 |
| 31 | GetFaceToFace | 0x004F8040 | 2120 |
| 32 | GivingGifts | 0x004F8950 | 1931 |
| 33 | GoToOpenArea | 0x004F91D0 | 369 |
| 34 | GoToOpenFullscreenArea | 0x004F9390 | 385 |
| 35 | GoToSprite | 0x004F9560 | 1270 |
| 36 | GroomCapturedSprite | 0x004F9AD0 | 300 |
| 37 | GuardSprites | 0x004F9C70 | 334 |
| 38 | Hairball | 0x004F9E30 | 515 |
| 39 | HideBehindSprite | 0x004FA0B0 | 737 |
| 40 | HoardSprites | 0x004FA400 | 323 |
| 41 | InBasket | 0x004FA5B0 | 716 |
| 42 | Insanity | 0x004FA8F0 | 988 |
| 43 | InvestigateSprite | 0x004FAD60 | 1969 |
| 44 | JumpThroughHoop | 0x004FB5D0 | 1175 |
| 45 | JumpToCeiling | 0x004FBAF0 | 204 |
| 46 | LeanOnLedge | 0x004FBC00 | 0 |
| 47 | Lonely | 0x004FBC50 | 1229 |
| 48 | LookAroundAtToys | 0x004FC1A0 | 202 |
| 49 | LookAtLover | 0x004FC2B0 | 650 |
| 50 | LureMouse | 0x004FC5B0 | 1296 |
| 51 | Maltoscript | 0x004FCBA0 | 221 |
| 52 | MarkTerritory | 0x004FCCC0 | 696 |
| 53 | Mate | 0x004FCFF0 | 2505 |
| 54 | Metascript | 0x004FDAD0 | 378 |
| 55 | Mothering | 0x004FDCB0 | 1013 |
| 56 | MountSprite | 0x004FE120 | 2148 |
| 57 | NaughtyHideAllToys | 0x0050D520 | 1801 |
| 58 | NaughtyMetascript | 0x0050E2A0 | 442 |
| 59 | NaughtyMakeAMess | 0x0050DD10 | 1216 |
| 60 | NewbornCrawl | 0x004FEA50 | 1099 |
| 61 | NipAtPet | 0x004FEF20 | 435 |
| 62 | Nudged | 0x004FF160 | 491 |
| 63 | Nurse | 0x004FF3C0 | 2153 |
| 64 | Painted | 0x004FFD00 | 345 |
| 65 | PickUpSprite | 0x004FFEC0 | 2729 |
| 66 | PlayFetch | 0x00500A40 | 4415 |
| 67 | PlayWithCapturedSprite | 0x00501CD0 | 358 |
| 68 | PostMating | 0x00501E80 | 0 |
| 69 | PotatoBug | 0x00501ED0 | 481 |
| 70 | PushWithNose | 0x00502120 | 1069 |
| 71 | PutToBed | 0x005025E0 | 1261 |
| 72 | ReactToSound | 0x00502B60 | 578 |
| 73 | RideOnSprite | 0x00502E10 | 484 |
| 74 | RollOnGround | 0x00503060 | 479 |
| 75 | RunAround | 0x00503290 | 959 |
| 76 | RunAwayFlirt | 0x005036D0 | 1652 |
| 77 | RunAwayFromSprite | 0x00503E00 | 978 |
| 78 | ScarePet | 0x00504250 | 1643 |
| 79 | SharpenClawsOnSprite | 0x00504990 | 1498 |
| 80 | SinkDrink | 0x00504FE0 | 332 |
| 81 | SleepOnSprite | 0x005051A0 | 1020 |
| 82 | SleepTogether | 0x00505630 | 1739 |
| 83 | SleepWalk | 0x00505DC0 | 296 |
| 84 | SnagHangFromSprite | 0x00505F50 | 466 |
| 85 | SniffPet | 0x00506190 | 1242 |
| 86 | SniffSprite | 0x00506720 | 609 |
| 87 | SnubSprite | 0x005069F0 | 899 |
| 88 | SnubSpriteFinicky | 0x00506E00 | 1248 |
| 89 | Sprayed | 0x00507380 | 369 |
| 90 | SpraySprite | 0x00507540 | 512 |
| 91 | SSBringProp | 0x005077B0 | 1237 |
| 92 | SSIdle | 0x00507D20 | 404 |
| 93 | StalkAttackSprite | 0x00507F20 | 1811 |
| 94 | StealToy | 0x00508710 | 599 |
| 95 | SuckleSprite | 0x005089F0 | 1120 |
| 96 | SunYourself | 0x00508EE0 | 524 |
| 97 | SwatSprite | 0x00509160 | 739 |
| 98 | SwitchSprite | 0x005094F0 | 1049 |
| 99 | TossSpriteWithPet | 0x00509CC0 | 1370 |
| 100 | TrickBounceOnSprite | 0x0050BC70 | 849 |
| 101 | TrickFetchSprite | 0x0050C040 | 720 |
| 102 | TrickPerformLeftOrRight | 0x0050C380 | 502 |
| 103 | TrickPerformMetascript | 0x0050C5C0 | 400 |
| 104 | TrickPreWait | 0x0050C7A0 | 1254 |
| 105 | TrickSlideOnWall | 0x0050CD30 | 1110 |
| 106 | TrickToyBalance | 0x0050D200 | 722 |
| 107 | TugOnSprite | 0x0050A2E0 | 995 |
| 108 | WantAttention | 0x0050A780 | 614 |
| 109 | WatchClouds | 0x0050AA60 | 440 |
| 110 | WrestlePet | 0x0050AC60 | 504 |

### 3.8 Ported slice (tools/petbrain.py, faithful/petbrain.js; VERIFIED in the disassembly)

`StateMachine` (+0x3D08) exactly as §2, `PetSprite::NewState`, `PopScript`'s frame stamp; states
**StateMetascript** and **StateCatMoment**; plans **PlanMetascript** and **PlanCatMoment**; goals
**GoalIdle** (Filter + Execute) and **GoalPause** (Execute); the UAction plumbing. Details beyond §3.4/3.5:

- A state's `enter` call (`Dispatch(1, 0)`) also runs the tick body: both states pop a frame on entry.
- Plan step field +0x38 is `step * 4 + phase`; PlanMetascript compares it with 0 (play), 4
  (HandleRewarded + PlanSuccess), 8 (GimmeSpace0), **10** (step 2 success → `SetupGoToStep(0)`,
  i.e. loop); its first call with arg +0x30 == 1 jumps to step 8 instead. PlanCatMoment: 0 → `CatMoment0`,
  4 → HandleRewarded + PlanSuccess. Both end with: if the plan id is unchanged, phase 2 → status 5 +
  `UpdatePlan`, phase 3 → `PlanFailure`.
- **PlayCatAction4** 0x0048F400 / **PlayDogAction4** 0x0048F4E0 (downloaded actions ≥ 100000):
  `+0x4B98 = flag`, `ResetStack(0, 5)`, `+0x4B34 = 0` (StateMetascript pushes nothing on entry),
  sprites (cat only), `PushCatAction`/`PushDogAction` (vslots 0x8BC/0x8C0), `NewState(1)`.
  **PushCatAction** 0x0051A4D0: dogs: nothing; an id outside the pet's actions (+0x339C) and the
  library (100000 + `+0x33B0`) plays `g_UActionToCatAction[1]` (210) instead.
- **PushUAction** 0x0051A410: an unmapped UAction (-1) logs and plays action 0x14A (cat) / 0x111 (dog).
- **MapFromUAction**: UActions 0x26C..0x2D7 go to the breed DLL's override of vslot 0x8D0 (pure
  virtual in the exe). In all 22 breeds it is a table lookup `[ua*4 + T]` (Sheepdog first sets a
  one-shot byte +0x4BE0 that nothing else reads); the tables differ per breed (e.g. UAction 0x2D7:
  Calico 1683, Bunny 1686, Russian Blue 1684). `petbrain.breed_uaction_table` extracts them;
  `export_web_assets.py` writes them to `data/breed_uactions.json`.
- **Pet sounds are layered actions.** `MapAndPlayPetSound(type)` 0x0050B640 (vslot 0x81C): if layer
  0 still has a frame ahead (`GetLayeredFramesRemaining(0)` 0x0045B0F0, which resolves rand tokens on
  the way) only types 2, 0x11, 0x18, 0x1E, 0x20 play, after `ResetLayeredAction(0)` 0x0045B1F0;
  then `PushLayeredUAction(MapPetSound(type), 1, 0)` 0x0051A5B0 → `PushLayeredAction(a, -1, 1, 0, -1)`.
  `MapPetSound` 0x0050B6C0: a jump table over types 1..0x39 (`pet_sound_table`), each a UAction
  or a pair chosen by `HandleCallbacks(1)` = CanISoundAdult (adult 0x26C..0x2D2, else 0x28B..0x2D6;
  type 1 = 0x26A, 5 = 0x26F, 11..14 = 0x275..0x278 for both); other types → UAction 0. So the
  sounds come from the breed's own layered scripts, which `soundPlay` from the pet's banks.
- **GoalIdle** bytes (ctor 0x004DE6E0): +0x16 = 0, +0x19 = 1, +0x1B = 1, so its Filter only
  refuses a newborn (+0x1A = 0), not a pet carrying another or an infant. The Filter returns
  weight 0x32 with priority 0x4B and resets both sprite arguments to g_EmptySprite.
- **GoalIdle::Execute** status 3 with repeats left: status 0, +0x134++, `UpdateGoals`, then status
  5 (GoalPause returns after UpdateGoals without the 5).
- **IfOffscreenThenAnimateOnscreen** 0x004A7A10: the draw rect shrunk by 10 per side (if > 20)
  against the playpen; `+0x4B7C` (also StateCatMoment's "done" flag) makes it a one-shot per
  state; adult not newborn: `ResetStack(2, 5)`, `SupressNextAutoTransition`, then PushUAction(0x13
  adult / 0x14 not) unless a sleeping dog.

- **LookAroundAtToys** (the one goal MaybeAddPauseGoal adds besides Pause; its Filter returns 0):
  GoalLookAroundAtToys::Execute 0x004E0060 (status 0: +0x138 = 1, plan 48; status 3/4 → 5),
  PlanLookAroundAtToys::Execute 0x004FC1A0 (step 0 → `LookAroundAtToys1(1)` 0x0048F120 =
  `+0x4B34 = ua`, ResetStack(0, 5), NewState(0x23); step 4 → HandleRewarded + PlanSuccess),
  StateLookAroundAtToys::Execute 0x004A7580: on entry `GetAllToys` (vslot 0x388; the case's when
  the shelf is here and `rand % 100 <= 49` and not minimized) into +0x48E4, index +0x4BA0 = 0,
  push `+0x4B34`, head-track the first toy or `LookAtRandomPoint` 0x00530540 (two `rand() >> 2`
  draws over its own draw rect); each pop that is not stamped: +0x4B78 counts, after 8 a 10 % draw
  moves to the next toy; when the script ends: unless the index is past the toys a
  `rand % 100 >= min(3·index + 5, 100)` draw replays the UAction, else a random toy gets
  `PushEvent(0x15, toy)` (if the active priority < 0x4C) and `SetPlanStepStatus(3)`.
- **Per tick** (`Brain.run_update`): `PetSprite::RunUpdate` in §1's order (AlpoSprite::RunUpdate
  is not run for pets): +0x3E20++, the catnip / +0x491A / +0x492C checks, then the handlers,
  `GoalManager::UpdateGoals`, `StateMachine::UpdateState`. Ported handlers:
  - `HandleMiscEnvironment` 0x004BB060: +0x3B70 = 0x32 when it is -30000, +0x3F08 is null, the shelf
    is here and the pet does not overlap the case; a +0x4918 request becomes `PushEvent(0x17)`.
  - `HandleMiscLayering` 0x004BAD70: `HandleBlinking`; the layered requests +0x3DC0 (layer 1) and
    +0x3EA0 (UAction 0x267 / 0x268, layer 0) when that layer is idle; the countdown +0x3E9C (42 at
    first): at 0, if layer 0 is idle, `percentChance(25)`, +0x3E84 != 100 and awake, then
    `percentChance(50)` and (a dog or g_ShlGlobals+0x30) → UAction 0x20B on layer 0, else with the
    head tilt (BallState+0x58) at 0 → 0x20C on layer 2; then +0x3E9C = 60 + rand % 200. A +0x4914
    request pushes 0x263 (repeat rand2(1, 2)) and 0x264 on layer 0.
  - `HandleBlinking` 0x004BAF00: both eyelids (BallState +0x70 / +0x74) go to 100 for 2 + rand % 2
    ticks, then both take the saved left one; the next blink is 30 + rand % 100 ticks later. With
    +0x3E39, g_ShlGlobals+0x30 and awake: pet sound 10, `percentChance(50)` doubles the wait,
    `percentChance(5)` clears +0x3E39; otherwise biorhythm 1 >= 98 or 2 >= 90 → `percentChance(10)`
    → pet sound 4.
  - Tugging (`HandleUserTugging` 0x004BBD70 -> StateTuggee 0x3B / StateTugEnd 0x3C /
    StateTuggingToSnagging 0x38) and petting (`HandlePetting` 0x004BBFC0 -> StatePetting 0x34 ..
    StateUpsetPetting 0x37) are tools/pethand.py's (notes/hand.md); the other sensors are
    tools/petsensors.py's (notes/petsensors.md), with its listed PORT stand-ins.
  `PetzInternals::Init` 0x0054CD80 (PetzInternals at +0x3E08, from the PetSprite ctor) gives the
  initial values: +0x3E08 = 0x82, +0x3E0C = 0x46, +0x3E44 = 0x46, +0x3E48 / +0x3E4C = -1,
  +0x3E9C = 0x2A, the rest 0; +0x3ED9 = `percentChance(5)` (a draw in the ctor). `Brain.start` stands for
  the end of the pet-door entry: state 0x10 (unported, a no-op) and `SetGoalProcessing(true)`.
  A goal whose Execute is not transcribed ends at once (status 5): only Idle, Pause and
  LookAroundAtToys run, and only GenerateNewGoal (context 2/3) adds goals, so the pet cycles
  Idle (Metascript 0x259 / CatMoment) → Pause or LookAroundAtToys → Idle.
- **Walking** (`tools/locomote.py`, notes/locomote.md, merged into `Brain`; Python only so far):
  states 3 Locomote, 4 PerformLocomote, 6 SpinOnAFoot, 7 TripAndSkid, 8 WaitBelowHorizon,
  PlanGoToSprite (35), GoalGoToSprite, LocomoteToPoint2 / LocomoteToSprite1 /
  ResetLocomoteVariables0 and the PetSprite / CharacterSprite helpers they call. No goal that the
  ported Filters add reaches GoToSprite yet. Steering while a gait plays comes from the rotation
  fudger (0x1E0) aimed by the gait scripts; with the fudgers idle (PORT) a pet keeps its heading
  for the whole gait and overshoots, so walks wander until the fudgers are ported.
- The GoalManager itself (every vslot, GenerateNewGoal, MaybeAddPauseGoal, FilterGoal, ...) is
  `tools/goalmanager.py` / `faithful/goalmanager.js` (notes/goalmanager.md).

PORT: the personality is tools/personality.py's (notes/emotions.md), personality calls
(`MapTraitToRange` in the purr cue) are events, fudgers and head tracking are events, newborn/carrying offscreen paths and
GimmeSpace0 / HandleRewarded are not ported; the sprite searches are `tools/spritesearch.py` /
`faithful/spritesearch.js` (notes/spritesearch.md; their own PORT list), the attitude towards every
goal is 50, `time(NULL)` is the tick count × 30 ms, unported goals end at once.

## 4. How a pet enters a scene (VERIFIED unless marked)

1. **`CheckForPetToComeOut` 0x0056EC60** runs every frame from the shell (transcribed in
   `tools/petcase.py` `check_for_pet_to_come_out`): countdown `g_ShlGlobals+0x368`; it also runs
   before the countdown expires at frames 1 / 0x38 for the pets left in the playpen at the last exit
   (`+0x348`) and at frame 0xE on a first run. It brings a pet out first and reschedules after (both
   branches): `+0x274 == 0` → `Sprite_Adpt::LoadPetz(id + 3000)` (adoption centre); else the case
   (`g_Case_ptr` 0x00643E2C) vslot 0x2E0 **`Sprite_Case::LoadPetz` 0x0055E9E0**, which sets
   `+0x368 = ((rand()>>2)%30 + 15) * 14` (then overwritten by the reschedule), `XDownload::DLLNew`s
   the breed, calls breed vslot **0x444** (pure virtual in the exe; e.g. Calico.cat 0x10001120 =
   `InitPetSprite(LoadInfo, 0, "ca.lnz", "cat.scp", "ca.scp", …)`) and, when the pet was in the
   playpen at the last exit (LoadPetz param 2; InitPetSprite param 6 = its negation → `+0x4912`),
   vslot 0x8C4 `(0x265, 1, 2)` (UAction 0x265 → cat action 1489 = `soundPlay2(144, 145)`, dog
   1455). The reschedule: `((rand()>>2)%8 + 2) * 14` frames (if `+0x274 == 0` or screen saver)
   else `((rand()>>2)%30 + 30) * 14`. At most 2 pets out, a free case pet slot is needed
   (PickLoadPetz), and nothing comes out while the first pet out still has `+0x3E10`.
2. **`PetSprite::InitPetSprite` 0x0054CF90** ends with `Oberon::AddAlpo` and
   `Oberon::MoveAlpoToHere(pet, -1)` 0x0054A5D0 (into the current area's Host). Not screen saver:
   **GoalManager+0x20 = 0 (brain off)** and **`NewState(0xE)` StatePreExitPetDoor**. Screen saver:
   brain on, random placement (`rand2` across the screen, percentChance 50/95) — TBD details.
3. The "pet door" is the **case's door**: `Sprite_Case::InitCase` 0x0055C6C0 creates a
   `Sprite_Door` (ctor 0x00561A60, `InitDoor(2, "Case")` 0x00561BD0, filmstrip, rect at door
   +0x3C70..+0x3C7C) stored at case+0x3D40 and moved into the case host. Doors are found with
   `DoorMatch` (adj 0 == 2; `DoorMatch::Test` 0x004A21E0) over the current area.
4. **StatePreExitPetDoor** (0xE) `Execute` 0x004A15B0 (`tools/petcase.py`): **every call**
   (enter and exit calls included) collects the matching doors and picks one with
   `(rand()>>2) % count` (none when there is no door: the state returns at once). On its 2nd tick
   another pick and the door's Host vslot 0x14 `Sprite_Door::MoveAlpoInside(pet)`. Newborn/infant →
   `MoveAlpoToHost(GetArea("Crib"))`, `ResetStack(2,5)`, SupressNextAutoTransition. Pets with
   `+0x491C == 0` get another pick + MoveAlpoInside every tick. The setup (once, `+0x491B`):
   `+0x3E10 = 1`; wait-or-exit decision `+0x4B98` (one `%100` draw, thresholds 95/75 by frame
   0x4EC when biorhythm 7 < PetzInfo+0x1C, else 75; only with `+0x4912` and the door not locked);
   z bias `+0x3B70 = 50`; clip `+0x32A0` on with `+0x32A8..+0x32B4` = the door rect exactly,
   `+0x32A4 = −32000`, `+0x32B8 = 0`; SetFudgerNow(0x40); `SetDrawPoint(door centre x + 50, door
   centre y − 20)`; `ResetStack(2,5)`; PushScriptElements (fudger rate 2000 / target 0,
   alignBallToPtSetup ball 7 at (door.l + 10, door.b − 10), or ball 10 at (cx, cy + 5) when
   waiting); SetHeadTracking(self); LookAtUser; `PushUAction(0x189)` (cat 887 / dog 989), 0x89
   (cat 1662 / dog 1610) only for `+0x491C == 0` pets (re-pushed at every script end: they never
   leave 0xE by themselves). The door opens (`SetOpen(1,1)`) on cue 3 when not waiting. Script
   end → `NewState(0xF)` WaitBehindPetDoor or `0x10` ExitPetDoor.
5. **StateWaitBehindPetDoor** (0xF) `Execute` 0x004A22E0: same per-tick door draw; enter: UAction
   0x261 (looks at a sprite) without `g_ShlGlobals+0x30`, else 0x87 when biorhythm 7 ≥
   PetzInfo+0x1C (with a BannerAble event 0x10/0x11 via `PickFrom2`, a draw only on this path),
   0x88 below. Not waiting (`+0x4B99` clear) and unlocked, or another pet with `+0x3E10` → 0x10
   (`SetOpen(1,1)` when shut); locked with the door open → 0x10. Waiting (`+0x4B99`) with the door
   **shut**: nothing, the pet waits for the user (a click on the door: `Sprite_Door::RunClicks`
   0x00561DA0 → `SetOpen(2,0)`). Waiting with the door **open**: `ResetStack(0,5)` + the
   `%100 < vslot 0x414(3,100,0)` gamble every tick it is reached (pass: keep waiting, `+0x4B9A`);
   failing goes to 0x10 through the open door. Cue 7 door sounds (DoorSwat /
   DoorBump; `%100` then `%4` or `%8`) only with `+0x274`. Script end: `%100` (≥ 60 and not
   `+0x4B9A` → look again), then `%100` (< 25 → 0x8B) on the go-back path; `+0x4B7C` (going back)
   with the pet off the door rect → `EnterBackyard` (the pet is deleted).
6. **StateExitPetDoor** (0x10) `Execute` 0x004A2DC0: same per-tick door draw; enter: sets
   `g_ShlGlobals+0x2C8 = pet`, `+0x4913`, copies a BEvent (random only for mixed breeds),
   dependent-pet check (warning 0x15A7), then pushes the exit action: `+0x274 == 0` → 0x18B; rect
   height **> 0x82** and `g_ShlGlobals+0x30`: cat, biorhythm 0 > 50 and 50 % → 0x18A, else
   **0x18D**; small: 0x18A / 0x18B / 0x18C by biorhythm 0 (> 50 / > 20) with 50 % / 75 % gates.
   Tick: counter `+0x4B78`; from the 7th call `%100 < 10` → vslot 0x818 MakeVocalSound(0) (more
   draws); PopScript; on **script cue 0** (the pet is through): `+0x4B7C = 1`, clip `+0x32A4 = −20`,
   `+0x32B8 = 0` (a carried pet: 0 / −20), `+0x3E10 = 0`, `MoveAlpoToHere(pet, -1)` (out of the
   door, into the area), post 0x85D to the dialog, carried baby moved to the pet's host; tracks
   door movement (re-applies the offset if the door rect moved); **script end (bit0) →
   `GoalManager::SetGoalProcessing(true)`** — the brain starts; the next UpdateGoals sees an empty
   stack → GenerateNewGoal. Exit: `SetOpen(0,1)` releases the door's hold (it shuts on its next
   RunUpdate), clip off, `+0x3B90 = -1`.
7. From then on: §3 (goal search every time the stack empties, event searches, biorhythm
   searches every 140 ticks).

So a pet's first seconds are fully scripted (door actions 0x189/0x89 → 0x18A..0x18C), and the
brain's first goal comes after the exit action ends. With `g_ShlGlobals+0x274 == 0` (the adoption
centre), every goal generation has a 3 % chance to choose `EnterPetDoor`. Playscenes run with
`+0x274 = 2` (Area::GetShlMode 0x00527090). `Sprite_Door::SetOpen` pushes the group "OpenA",
which CASEDOOR.flm does not have (QUIRK). The port: `tools/petcase.py` (case, door, the three
states, CheckForPetToComeOut); `SceneRun(case=True)` puts the case in the scene and a brain pet
comes out of its door (Python only so far; notes/petcase.md has its PORT list).

## 5. Recommended porting order

Sizes are the original's code bytes (a rough proxy for port effort).

| step | piece | VAs | size | notes |
|---|---|---|---|---|
| 1 | StateMachine + state registry dispatch, `PetSprite::NewState`, `PopScript` frame stamp | 0x0054ED90, 0x0054F090, §2 | < 1 KB | timestamps: PORT tick clock |
| 2 | **StateMetascript** (enter/exit/tick, cue handling; cues can start as no-ops) | 0x004A0490 | 2.7 KB | everything ends up here |
| 3 | `PlayUAction4` + UAction → action tables (cat 0x0062A954 / dog 0x0062B4B4), breed UActions | 0x0048F6A0, 0x0051A470 | small + tables | tables are data: extract |
| 4 | GoalManager core: UpdateGoals, UpdatePlan, AdvanceToNextStep, SetPlanStepStatus, PlanSuccess/Failure, AddGoal, DeleteGoal, TrimGoals | 0x004B8C50.. | ≈ 2.5 KB | the re-entrancy matters for same-tick behaviour |
| 5 | Search: SearchAndAddGoal, SearchGoals, NewAddGoalFromToDoList, `GetAttitudeTowardsGoal` | 0x004B9940, 0x004B9B30, 0x004B9FE0, 0x004CD290 | ≈ 2 KB | attitude = Similarity against a default descriptor (always 50) + AssociationMatrix (0 until learning, not ported) → factor 1 |
| 6 | GenerateNewGoal (normal branch; neglect/screen saver later) | 0x004BCC70 | ≈ 2 KB | |
| 7 | **GoalIdle** + PlanMetascript + PlanCatMoment + StateCatMoment | 0x004DE730/0x004DE980, 0x004FDAD0, 0x004F37C0, 0x004A7110 | ≈ 2.2 KB | first visible "pet lives": idle loops |
| 8 | Door entry: StatePreExitPetDoor, StateWaitBehindPetDoor, StateExitPetDoor, Sprite_Door | 0x004A15B0, 0x004A22E0, 0x004A2DC0, 0x00561A60.. | ≈ 2.9 + 2.5 + 2.2 KB | gives the correct start; until then PORT: place the pet and enable the brain |
| 9 | Walking: StateLocomote, StatePerformLocomote, LocomoteTo*, GoalGoToSprite/PlanGoToSprite | 0x004C2210, 0x004C26A0 | 1 + 8 KB | largest single function |
| 10 | Filters of the commonest context-3 goals (Sleep, Groom, Eat, RunAround, ChaseSprite, PlayWithSprite …), one at a time | §3.6 | 0.3–1 KB each | each adds rand draws: port whole Filters, not parts |
| 11 | Sensors: HandleEvents (event searches), HandleBiorhythms (XBrain, context-1 searches), Petting/Tugging/SocialAwareness/MiscLayering/CaseZSort | §1 | ≈ 2–4 KB each | stub with PORT: until needed |
| 12 | Emotions, Personality learning, neglect, screen saver, babies | §3.3 | large | later |

RNG faithfulness: the single `rand()` stream is shared with the SCP VM (scp.md), so any
unported draw on the tick path (a Filter, a sensor) shifts all later script randomness. Until the
whole tick path is ported, exact RNG replay against the original is not possible; mark the
stand-ins `PORT:`.
