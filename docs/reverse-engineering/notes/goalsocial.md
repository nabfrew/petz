# Two pets together (tools/goalsocial.py, faithful/goalsocial.js)

A survey of two brain pets left alone (cat+cat Calico / Tabby, dog+dog Bulldog / Poodle, cat+dog
Calico / Bulldog; Family Room, Back Yard, Kitchen; seeds 1-3; 3000 ticks: 27 runs) ranked what
two pets reach that the port did not transcribe:

| before (HEAD 206f94e) | runs | events |
|---|---|---|
| `EventPet` (the pet-to-pet events, all logged) | 27 | 2049 |
| `StopAnySocialDiversion target` | 27 | 795 |
| goal 0x6C WrestlePet | 27 | 739 |
| `ModifyCourtshipStage` | 27 | 108 |
| (not social) Back Yard `sprite330C.vslot2F4` | 9 | 16687 |
| (not social) `GetFreeBallToAttachTo` | 9 | 70 |

WrestlePet is reached in every scene (goalmisc.md said the Back Yard only). The events come
from bumping (0x26 Nudged: locomote and goalevent), PushEventToAllPetz (0x2C), the hand (0x2B, 1)
and the case (0, 0x2E). See SURVEY below for the numbers after.

tools/goalsocial.py transcribes, from the disassembly, the WrestlePet chain, Nudged (goal, both plans, the
dock and the three wrestle states and their helpers), EventPet, GetSpriteRelationship's pet
branch with the affinity table, everything one pet reads of another, ModifyCourtshipStage with
its predicates, StopAnySocialDiversion, AlreadyInvolvedWith and IsPetInAnAlignmentGoal.
faithful/goalsocial.js mirrors it function for function and draw for draw. Both are installed last,
after personality (petbrain.py `_GSO.merge_into`, petbrain.js `installGoalSocial`): their
GetSpriteRelationship / GetBehavioralAttitude replace personality's.

## Goal 0x6C WrestlePet (0x004EF280)

Filter 0x004EF160: a28 = 1 for event 0x13. GoalToken: a28 1 = the one who starts it; a2c 1 = asked
by event 0x28 (it wrestles from underneath); +0x3C mode. +0x139 = 0 each call.

- Status 0: +0x138 = 1; a28 0, a2c != 0 and mode 0 -> mode 1. Mode 0: plan 3 AmbushPet; sp2 not a
  pet (vslot 0x270) or this pet -> 5; sp2's active goal a WrestlePet with this a28 -> 5; else plan
  a28 / a2c = the goal's. Mode 1: plan 0x6E WrestlePet, plan a28 = a28.
- Status 3: mode != 0 -> 5; the plan's a2c 0 (the ambush ended without a wrestle) -> 5; else the
  active goal restarts (status 0) in mode 1, UpdateGoals. Status 4 -> 5. No draws.

## Plans

**3 PlanAmbushPet (0x004F0C20; byte table 0x004F1038, dword table 0x004F1008).** Status 0:
status 1; byte +0x6C = (GetSpriteRelationship(sp2).+8 == 0); ResetStack(0, 5); a28 0 (the one
ambushed) -> 10.0.

| step | does |
|---|---|
| 0.0 | +0x58 = 0, ResetLocomoteVariables0; +0x3D74 = (plan +0x3C (ticks / 14) == 0 and **crand(100)** < 50: the draw only when +0x3C == 0), +0x3D6C = 0x40, +0x3D75 = 0; LocomoteToSprite1(sp2); +0x6C -> UAction 0x61 |
| 1.0 | the same without the draw, +0x3D6C = 0x20 |
| 2.0 | pose != MapFromUNeutral(5) -> 7.0; ResetDockingVariables0, +0x3C80 = MapFromUBall(0x14), +0x3C84 = sp2's MapFromUBall(0x10), +0x3C88 = -999, LookForward, BounceContactDockToSprite2(sp2, 0xE0) |
| 2.2 | **crand(100)** < 80, or this pet and sp2 both cats (adj 1 == 0) -> a2c 1, 8.0; else sp2 PushEvent(0x27, Empty, this), a2c 0, 3.0 |
| 2.3 | PlanFailure |
| 3.0 / 3.2 | UAction 0xE1 (PlayUAction4); then 8.0 |
| 7.0 / 7.2 | UAction 0x29; then 2.0 |
| 8.0 / 11.0 | HandleRewarded(active sp1) + PlanSuccess |
| 10.0 | ResetStack(2, 5), SupressNextAutoTransition, LookAtSprite1(sp2), UAction 0xE3 |

The decompiler inverts 2.2's test; the disassembly (`jl 0x4F0E3F` at 0x004F0E14: d < 80 -> the
a2c = 1 store) is what is ported. Tail (both plans, plan unchanged): phase 1 and sp2 in a container (vslot 0x35C),
held by the cursor (0x334) or behind the pet door (its +0x3E10) -> PlanFailure; phase 2 -> status
5 + UpdatePlan; phase 3 -> PlanFailure.

**0x6E PlanWrestlePet (0x0050AC60; byte 0x0050AE6C, dword 0x0050AE5C).** Status 0: status 1,
+0x4989 = 1 (wrestling); a28 0 -> 10.0. 0.0: pose != MapFromUNeutral(0x10) -> PlanFailure;
+0x4989 0 -> 1.0; goto 0; sp2 PushEvent(0x28, Empty, this); WrestlePet2(sp2, 1). 1.0 / 11.0:
reward + success. 10.0: +0x4989 0 -> 11.0; goto 0x28; WrestlePet2(sp2, 0). No draws.

**0x3E PlanNudged (0x004FF160; jump table 0x004FF350, steps 0..8)** for **goal 0x42 Nudged
(0x004E2B00**: +0x139 = 1; status 0: +0x138 = 1, plan 0x3E; status 3 / 4 -> 5), added by EventPet
0x26 (a pet bumped by another, sp2). Status 0 -> 1 and on. 0.0: the ball held (+0x3310) not the
mouth (MapFromUBall(3)) -> DetachSprites(-1, 0x29A); ResetStack(2, 5), SupressNextAutoTransition;
d = GetSpriteRotation1(sp2) - GetSpriteRotation1(this) (not normalised): |d| < 0x20 -> UAction
0x1EC, -0x60 < d < -0x20 -> 0x1EE, 0x20 < d < 0x60 -> 0x1EF, else 0x1ED; PlayUAction4(it, 0, sp2,
sp2, 1); a cat then LookAtSprite1(sp2) (plan unchanged). 0.2: a cat -> 2.0. 1.0 (dogs):
LookAtSprite1(sp2), UAction 0x1F0. 2.0: reward + success. No draws.

## States

- **0x15 StateBounceContactDock (0x00497C50)**, entered by BounceContactDockToSprite2 0x0048E350
  (+0x4B20 = sp, +0x4B34 = UAction, ResetStack(0, 5)). Enter: +0x3CA0 = the target's location,
  +0x3CA8 = its ball +0x3C84's point; a shelf here with the two on different sides of it -> +0x4B34
  = 1; else the rotation script (+0x3C88 != -999), Fudger +0x20C8 SetFudgerNow(100) when +0x3C80 is
  ball 0x16, alignBallToPtSetup(+0x3C80, +0x3CA8); PushUAction(+0x4B34); +0x4B80 = +0x3CA8.
  Every tick: the target moved more than 30 (UAction 0xE0) / 15 from +0x3CA0 -> step status 4;
  cue 0 snaps the draw rect by +0x4B80 - GetBallPoint(this, +0x3C84) (this pet's ball with the
  target's index: sic); script end -> status 3 (4 when +0x4B34 == 1). Exit: Fudger 0x1E0 Reset.
- **0x49 StateWrestler (0x0051F290)**, the pet on top (WrestlePet2 0x00490110 with flag 1). Enter:
  +0x3EA4 = 0, z-fix cleared, +0x4B98 = 0, LookForward; the first time (+0x4B7C 0)
  ResetStack(2, 5), SupressNextAutoTransition, AttachSprite(partner, ball 0x14, 0, its ball 0x10)
  and UAction 0xE4, else GetWrestlerAction; +0x4B7C = 1, counters cleared, **+0x4B9C = rand2(-1,
  1)**; UAction 0x61 (relationship +8 == 0) or 0x5D, then +0x4B34. Tick (not the enter tick): the
  partner in 0x4B -> 0x4B; not in 0x4A -> CleanUpAfterWrestling(1). PopScript; UAction 0xE8 with
  +0x4B9C != 0 and **crand(100)** < 50 -> +0x498C = **rand2(1, 5)** * +0x4B9C and a rotation
  (SetFudgerNow 0x1E0), else +0x498C = 0; **crand(100)** < (0xE8 ? 10 : 2) -> sound 9; script end:
  the draw rect outside the playpen -> +0x4BA0++; (**crand(100)** < 5 and +0x4B78 > 1) or +0x4BA0
  -> CleanUpAfterWrestling(1); else GetWrestlerAction (**crand(101)**), +0x4B9C != 0 ->
  **PickFrom2(-1, 1)**, PushUAction, PopScript not done -> +0x4B78++. Exit: next 0x4B -> nothing,
  else CleanUpAfterWrestling(0).
- **0x4A StateWrestlee (0x0051F6D0)**, underneath. Enter: the first time UAction 0xE5 and the
  rotation partner +0x31F8 - 0x40; else MapWrestlerMasterToSlave(partner) (0 when the partner
  has no new action: no UAction). Every tick: the partner not in 0x49 / 0x4B / 0x4E ->
  CleanUpAfterWrestling(1); the partner's +0x498C turns this pet too; **crand(100)** < (0xE9 ? 10
  : 2) -> sound 9; script end: **crand(100)** < 5 and +0x4B78 > 2 -> CleanUp(1); the slave action;
  **crand(100)** < (GetIsAdult ? 25 : 80) and an action -> 0x4B; else PushUAction (+0x4B78++
  unless PopScript is done at once).
- **0x4B StateWrestleSwitch (0x0051FA70)**: enter by pose: MapFromUNeutral(0x11) / (0x13) (on
  top: +0x498A 1, MapWrestlerSlaveToMaster), (0x12) (**crand(100)** >= (adult 25 : 80) ? 0xFC :
  0xEB), (0x14) (0xF9); no action -> CleanUp(1). Cue 2 (bottom) re-attaches: partner
  DetachSprites(-1, 0x29A), AttachSprite(partner, ...). The partner not in 0x4B / 0x4E / 0x49 /
  0x4A (not on the enter tick) -> CleanUp(1); top and partner 0x49 -> 0x4A; **crand(100)** < 10 ->
  sound 9; script end (bottom) -> 0x49.

CleanUpAfterWrestling 0x0051FD10: +0x4989 -> cleared, the control sprite a pet -> DetachSprites(-1,
0x29A), flag -> ResetStack(0, 5) and SetPlanStepStatus(3). GetWrestlerAction 0x0051FD80 and the
two maps 0x0051FE40 / 0x0051FF10: see labels.csv.

## Events: EventPet 0x0049EB80

GetSpriteRelationship(sp2) first; sp2 this pet and id not 0 / 4 -> nothing. 0: GreetUser (+0x4904
-1) / CarryPet (FindPetByDependentID) / GreetPet; 1: Emotional 0x1FD (rel +8 <= 0) / 0x1F5 (>= 2)
under priority 0x62, then (shell mode +0x274 == 0) Personality::ForgetAboutSprite; 4: +0x4915;
0x26 Nudged (priority 100 unless the active goal is 100 already); 0x27 / 0x28 WrestlePet (a2c 0 /
1); 0x29 CatFight; 0x2B emotion 8 at 100 toward sp2 (rel +8 > 0: only on
**percentChance(MapTraitToRange(2, 25, 0))**); 0x2C Emotional 0x1FC (rel +8 <= 0); 0x2E
AdoptionKitFaceoff(sp1, sp2).

## Relationships and affinity

GetSpriteRelationship 0x00512030 (personality's transcription) now has its pet branch: +8 / +0xC
= Personality::GetAffinity(sp's GUID) (AssociationMatrix +0x3C table, 0x24 each: GUID, +0x10
descriptor, +0x18 temporary, +0x20 flag; a GUID not there reads (1, 0)). SetFreshPetAffinity
0x00512250: **rand2(1, 16)**: same species 1 / 2 / 0 for 1-8 / 9-13 / 14-16, else 1-6 / 7-9 /
10-16; LearnAboutSprite; SetAffinity. Only ModifyCourtshipStage, PlanGetFaceToFace
(0x004F810E / 0x004F85BE), PlanTugOnSprite (0x0050A4F6), MakeVocalSound (0x0050B384) and
StartFaceToFaceMaltoscript 0x004EF4C0 touch the table.

## Courtship: ModifyCourtshipStage 0x004C7B70

From HandleBiorhythms for every other pet: n 0 when its counter +0x3E40 % 0x9D8 == 0, else n 1
when % 0x690 == 0. n 0 waits 20
minutes from PetzInfo+0x5BBC4, then sets temporary affinities (2, x) both ways from rel +0xC (3 ->
2, 2 -> 1, parents -> 1, 1 -> 0, else ResetAffinity both ways). n 1: same species, sexes differ,
both at breedable age (>= 30), not loyal elsewhere, both fertile, no parents and (destined and not
incestuous, free love and compatible, or MutualHorniness (**percentChance**) and not incestuous),
then GetCourtshipRate minutes since +0x5BBC0 (its own MutualHorniness draw) -> temporary (2,
stage) both ways and biorhythms 0 / 1 = 80 on both. Both n first call **SetFreshPetAffinity**
(its rand2) when the other pet is not in the table: in the port's playscenes that is the first
n 1 call (the HandleBiorhythms counter +0x3E40 at 1680), n 0 returning before it for 20 minutes. AreWeDestinedToBeInLove's divisor goes 1, 10, 20, 30 (acc += 10 from 0, with
max(acc, 1)): sic.

## StopAnySocialDiversion 0x00514550, AlreadyInvolvedWith 0x004BD440, IsPetInAnAlignmentGoal 0x0051B430

StopAnySocialDiversion clears the diversion target (+0x48D0) and then compares the head-tracking
sprite +0x3384 with the just-cleared pointer (a bug: a NULL test in effect): +0x3384 NULL ->
SetHeadTracking(1, +0x48E0, 0, 0x9C4, 0) or LookForward. AlreadyInvolvedWith: events 0x18..0x25
or flag -> false; IsPetInAnAlignmentGoal(sp) -> true; a goal slot (not empty, not Nudged,
priority >= 0x62) with sp as sp1 / sp2 -> true. IsPetInAnAlignmentGoal: sp's goal slots up to the
first empty one, sp2 a pet, the goal's byte +0x14 set and (slot 0 or priority >= 0x62).

## Other pets

GetBehavioralAttitude (and so GetTraitValue2 / MapTraitToRange on another pet) reads that pet's
genome; GetPetBiorhythm2, GetActiveGoal, GetSpriteRelationship, AmIAnAdultToYou and GetIsNewborn
called on another pet are that pet's.

## Face to face (tools/goalface.py, faithful/goalface.js)

The goals that bring two pets nose to nose: 0x2D IdleWithPet (0x004DEC00), 0x14 DealWithEnemy
(0x004D93D0), 0x22 GreetPet (0x004DCDD0), 6 BondWithBuddy (0x004D5510) all end in
**StandardFaceToFaceGoalLogic 0x004EF3A0** (vslot 0x800)(goal, ua1, ua2, n); 0x41 NipAtPet
(0x004E29E0) inlines it with its own plan.

- Status 0, mode 0: DetachSprites(-1, 0x29A), **SetupFaceToFaceMaltoscript 0x004EF450** (vslot
  0x804)(g, n, 0x1A, 0x33) (NipAtPet: (g, 0x14, 0x1B, 0x3D)): plan 0x1F GetFaceToFace; when sp2
  already runs this goal with a28 != 0 this pet is the partner (a28 0, a30 -1); plan a28 = a28,
  a2c = the plan that ends the contact; the initiator (a28 != 0) sets plan a30 = n and pushes the
  event to sp2, whose MCIFilter (ev2, or -1 with events 0x18..0x25: sp2's active goal must be this
  goal) gives it the same goal with a28 0.
- Mode 1: **StartFaceToFaceMaltoscript 0x004EF4C0** (vslot 0x808): affinity set up when unknown
  (SetFreshPetAffinity, a rand2(1, 16) draw), plan 0x33 with (ua1, ua2) from the initiator, the
  partner copies them from the initiator's plan; +0x138 = 1. NipAtPet: plan 0x3D, plan a28 = a28.
- Status 3, mode 0 (GetFaceToFace done): the active goal's status 0, mode 1, UpdateGoals; any other
  status 3, and status 4 -> 5.
- Draws: IdleWithPet rand2(1, 5) and DealWithEnemy rand2(1, 3) on every call (jump table
  0x004DEC9C for IdleWithPet's pairs); GreetPet crand(100) only for an enemy that is neither adult
  nor child to sp2.

**0x1F PlanGetFaceToFace (0x004F8040; byte table 0x004F88C8, dword 0x004F888C).** The initiator
walks up (0.x, GetOnscreenIfNeeded 0x004C5E20 first), waits for the partner to reach state 0x47
(1.x), walks to its nose (5.0: GetNosePointIfFacingForward 0x0051B060 on the partner, then
ProjectPointGivenRotation 0x00530A10 (0, d)) and docks (6.0); the partner (from 10.0) gets
onscreen, near and turned, then **BeContactedBySprite4 0x0048E020** -> **0x47 StateContactee
(0x00496740)** until the initiator's plan becomes a2c. 12.0 (sic): t = crand(100) < (L > mid) ?
0x20 : -0x20 (the comparison's result is the threshold); 13.0: ua = f0 <= 25 ? 0x1D4 : 0x10A (a
byte-only `and bl, 0x36`).

**0x33 PlanMaltoscript (0x004FCBA0)**: 0.0 **PlayMaltoUAction4 0x0048F780** (a28, a2c, a30 != 0,
sp2) -> **state 2 StateMaltoscript (0x004A1020)**: each pet plays the half the other did not take
(+0x4B34 = partner's +0x4B34 == ua1 ? ua2 : ua1), synchronised through the script VM's dialog
state [0x1d8] (startBlockDialogSynch / startBlockListen / doneTalking, and
**ScriptSprite::StopWaitingForOtherPet 0x00459A40**, tools/scriptvm.py). doneTalking sets *its own*
[0x1d8] to 0 and then calls the other pet's StopWaitingForOtherPet (../scp.md and the x86dis.py
comment at 0x0045DF95 said the other pet's [0x1d8]). 1.0: reward + PlanSuccess.

A Maltoscript can fail on its own: action 1100 script 1 (IdleWithPet pair 0x137 / 0x138 in the
Calico / Tabby run) has `doneTalking0; lookFoward0; playAction2(1162)` before `startBlockListen`,
so the talker's dialog is 0 when the woken listener checks it (StateMaltoscript: partner dialog
not 1 / 2 and +0x4911 == 0 -> status 4). Faithful.

**A partner without a half (OB-610).** StartFaceToFaceMaltoscript does not ask whether the
initiator is still at this goal. If it has just begun another whose plan has no numbers yet (seen:
goal 51, plan 47), the partner copies -1 / -1. MapFromUAction 0x0051A470 has no bounds check and reads
the int before its table: for a dog 0x0062B4B0, the last of the cat table, 0 = DOG.scp's action 0 (startPos,
endPos: it stands and the plan succeeds); for a cat 0x0062A950, the last pointer of
_AffinityModifierStrings, 0x00621F78: PushStoredAction 0x0045B400 takes it for a downloaded action and
reads about 200 MB past +0x33AC (0x0045B443), a fault. The port ends the cat's plan there with status 4.
Read from the code and the exe's data, not seen in the running original. Test: tests/crashes.test.mjs.

**Nipping.** **0x3D PlanNipAtPet (0x004FEF20; byte table 0x004FF0E8)**, the twin of
PlanWrestlePet with +0x4990 (nipping) for +0x4989: 0.0 **NipAtPet2 0x0048F2B0** (vslot 0x6B8)(sp2,
1), 10.0 NipAtPet2(sp2, 0) (a28 0), 1.0 / 11.0 reward + success; no pose check, no event.
- **0x4C StateNipper (0x004CBE80)**: enter: LookForward, EyeTrackSprite1, |own rotation| > 0x40 ->
  this pet's z-fix on the partner (+0x3B90 2), the partner's cleared; +0x4B34 =
  **GetNipperAction 0x004CCAC0** (crand(101) always; facing (|NormalizeAngle(-0x80 - partner
  rot + own rot)| <= 0x1E) and not just 0x102 / 0x104 / 0x106 -> < 10 0x106, < 20 0x102, < 30
  0x104, < 0x41 0xFE, else 0x100; otherwise walk to 0x19 in front of the partner's nose, heading
  partner rot + rand2(0x78, 0x88), 0x47); greeting UAction rel.+8 == 0 ? 0x61 : (crand(100) < 50 ?
  0x61 : 0x5D). Tick: the partner 0x4C -> swap to 0x4D; not 0x4D -> CleanUpAfterNipping(1); the
  2nd / 3rd PopScript of a nip (0xFE / 0x100, resp. 0x102 / 0x104 / 0x106 / 0x47) sets +0x4B9A
  (the partner may answer); script end: give up when (crand(100) < 5 and 2 <= rounds <= 4) or
  (crand(100) < 10 and rounds > 4); next GetNipperAction; crand(100) < 25, neither adult nor
  child to the other, rounds > 1 -> +0x4B99 = 1, **0x4E StateNipToWrestle**.
- **0x4D StateNippee (0x004CC320)**: **MapNipperMasterToSlave 0x004CCC50** (master +0x4B9A 0 -> 1
  (wait); 0x47 -> PickFrom2(1, 0xFF); 0xFE..0x108 -> +1; else a warning that names
  MapWrestlerMasterToSlave, sic) when the nipper's +0x4B9A is set (it clears it); the same give-up
  draws; crand(100) < 25 -> the partner DetachSprites, this pet becomes the nipper (0x4C).
- **0x4E StateNipToWrestle (0x004CC7B0)**: +0x4989 = 1, +0x4990 = 0; the grabber (+0x4B99) aligns
  ball 0x14 to the partner's ball 0x10 (UAction 0x108; the other 0x109), cue 2 -> the partner's
  rotation fudger, AttachSprite; script end -> 0x49 Wrestler / 0x4A Wrestlee.
- **CleanUpAfterNipping 0x004CCA60** (vslot 0x598): as CleanUpAfterWrestling with +0x4990, and it
  reads +0x330C directly (not GetControlSprite).

**Why a partner rarely answers (NipAtPet from event 0x1B, IdleWithPet in idle-dogs).** Not a
port error in the filters. MCIFilter's MatchRelationships 0x004EFAA0 with rr.lo1 >= 1 (IdleWithPet
(1,0,1,0), NipAtPet (1,0,2,0), ...) needs `!IFeelFinickyAbout(sp2)`; IFeelFinickyAbout 0x004BD7B0
is false for a pet whose own trait 9 <= 50, and for a pet sp2 it is `sp2's trait 9 <= 50`
(dynamic_cast<PetSprite>, GetTraitValue2(sp2, 9), confirmed in the disassembly). In the self-test
pair the port's Poodle has trait 9 = 95 and the Bulldog 0: the Poodle is finicky about the
Bulldog and refuses every such MCIFilter, the Bulldog (trait 9 0) never is. The values come from
the port's genome (personality: the Poodle gets the base ConstructGenome, its breed override is not
transcribed, and the genome is built on the port's own stream), so whether the original's Poodle
answers depends on that PORT. With the roles swapped (the Poodle initiating) the Bulldog answers.

StateMetascript cue 6 (the PlanPushWithNose push, +0x4B9A) and cue 0x12 are in tools/petbrain.py
(below, Rivals).

## Rivals (tools/goalrival.py, faithful/goalrival.js)

Merged after goalface (petbrain: `_GRI.merge_into`, `installGoalRival`).

**0x53 ScarePet (GoalScarePet::Execute 0x004E7980**: +0x139 = 1; status 0 -> +0x138 = 1, plan
0x4E, plan a28 = a28; 3 / 4 -> 5). **0x4E PlanScarePet (0x00504250; byte table
0x0050490C, dword 0x005048C0)**: the scarer (a28 1) pushes event 0x1E to sp2 at status 0; its
MCIFilter (ev2 -1: sp2's active goal must be ScarePet) gives the other pet ScarePet a28 0
(SetupGoToStep(0x28)). Scarer: 0.0 to a top corner of the playpen (crand(100) < 50 ? L + 0x32 :
R - 0x32, T + 0x14; EyesMean), 1.x WaitAndWatchSprite3 until the other's plan step >= 0x30 (and
crand(100) < 50, drawn only then), 2.0 fails when the other faces the viewer (|rot| > 0x32),
sneaks up (walk mode +0x3D88 6, then 7 at 3.0), fails if it gets in front (own y > the other's),
3.1 rects touching -> 4.0 PlayUAction4(0x1D5), 5.0 runs to a corner (+0x3D76 = 1, the same corner
draw), 6.0 reward. Scared: 10.0 a random point in the lower half (crand(100) < 0x19 for +0x3D74,
rand2 y then rand2 x), 10.2 turns away (rand2(-0x20, 0x20) unless |rot| < 0x20), 11.x BounceTo
Rotation (fails after 10 step ticks / 14), 12.0 PlayUAction4(0x1BE) until the scarer's step >=
0x14, 13.x WaitAndWatch, crand(100) < 50 -> again, 14.0 reward. Phase 1 tail: sp2 in a container,
held, +0x3E10, or (step > 0) sp2's active plan not 0x4E -> PlanFailure.

**0xB CatFight (GoalCatFight::Execute 0x004D62A0**, +0x139 = 0): mode 0 PlanAmbushPet (as
WrestlePet; ends when sp2 is not a pet, is g_EmptySprite, or already runs CatFight with the same
a28), mode 1 (priority 100) **PlanCatFight 0x004F3540** (byte table 0x004F3744; +0x499C = 1 at
status 0; 0.0 pose check, event 0x29 to sp2 (EventPet: CatFight a28 0, a2c 1), CatFight2(sp2, 1);
10.0 CatFight2(sp2, 0); no draws), mode 2 (priority 0x62, DeleteAllGoalsBeyondIndex(0, 0))
Metascript 0x194. **CatFight2 0x0048E5F0** -> **0x52 StateCatFighter (0x00495040)** /
**0x53 StateCatFightee (0x004954C0)** / **0x54 StateCatFightEnd (0x00495B80)**:
- Fighter: AttachSprite(partner, ball 0x14 to its ball 0x10) and a hiss (PickFrom2(0x20, 0x18))
  on the first state; **GetCatFighterAction 0x00495CC0** (+0x4B98 = 1; crand(101) < 30 0x10B,
  < 60 0x10C, else 0x10D), +0x4B9C = rand2(-1, 1); each tick crand(100) < 10 -> a growl
  (PickFrom3(0x37, 0x38, 0x18)); script end: rounds out of the playpen (+0x4BA0), crand(100) <
  50 or > 2 such rounds, after 3 rounds -> FightEnd; both above the horizon -> FightEnd; else the
  next action (+0x4B9C != 0 -> PickFrom2(-1, 1)). Partner 0x52 -> swap to 0x53; not 0x53 -> 0x54.
- Fightee: rotation fudger 0x1E0 to the partner's rotation + 0x40, follows +0x49A0;
  **MapCatFighterMasterToSlave 0x00495D00** (0x10B/C/D -> 0x10E/F/0x110 when the master's +0x4B98
  is set); holding something: crand(100) < 25 -> DetachSprites(0x12C, ...); script end with
  nothing held: a toy in the union of both rects is grabbed (from the shelf: MoveAlpoToHere, the
  case's velocity rand2(-20, 20) x2 and its sound crand(7) + 5); crand(100) < 25 with a slave
  action -> the roles swap (AttachSprite the other way, 0x52).
- FightEnd: DetachSprites, UAction 0x111, a hiss; **CleanUpAfterCatFighting 0x00495C50** (flag 1:
  ResetStack, SetPlanStepStatus(3)) at its script end / exit.

**0x62 StealToy (GoalStealToy::Execute 0x004EBC80**, +0x139 = 1; status 4 -> 5 and, unless the
toy is held by the cursor, AddGoal(ChewOnSprite 0xF, its priority, the toy)). **0x5E PlanStealToy
0x00508710** (byte table 0x00508998 from step 8; no draws): 2.0 walk to the toy (Fudger 0x20C8 =
100, +0x3CB8 = ball 0x17, +0x3D6C = 0x40), blend align -> 3.0 BlendDockToSprite1(+0x4AE0), else
5.0 **BounceDockToSpriteHeldBySprite2 0x0048E490** (toy, holder), 6.0 **StealToyFromSprite1
0x0048FC20** -> **0x39 StateStealToyAttempt (0x005196E0)**: +0x4AC0 = the holder's +0x330C
(none -> status 4), head tracking, UAction 0xD6; the holder still holds it at script end and
IsPositionSafeToAttachSprite -> the holder lets go, AttachSprite(toy, ball 3, 1, -1, holder),
SetUsed, event 0x2A to the holder, **0x3A StateTugger (0x00518660)**: SetGoalProcessing(0),
+0x4970 = 1, UActions 0x61 / 0xCD, sound 0x26 (crand(100) < 25 each tick); the partner in 0x3A ->
this pet becomes the tuggee (0x3B, UAction 0xCF); the partner not in 0x3B -> +0x4B34 = crand(100)
< 50 ? 0xD5 : 1 and **StateTugEnd** (tools/pethand.py); script end: 0xD9 / 0xDA answering the
partner's 0xDB / 0xDC, else crand(100) < 50 ? 0xCE : 0xCD. The robbed dog's side (event 0x2A in
EventPet, TugOnSprite 0x68, StateTuggee's pet-tugger branch, TuggeeBecomesTugger, TuggeeDraw) is
TBD, so in the port the tugger always ends in TugEnd at once. A StealToy forced with priority 100
(rather than its Filter's 0x62) leaves goal processing off: HandleUserTugging sees a goal of
priority >= 100 while +0x4970 is set and calls CleanUpAfterTugging(0) (faithful).

**GreetUser (GoalGreetUser::Execute 0x004DD040**, goal 0x25): mode 0 plan 0x23 GoToSprite to
g_CursorSprite (a28 0, a2c +0x3E08, a30 1), mode 1 Metascript a28 = g_ShlGlobals+0x30 ? 0x18E :
0x258 (sic: `neg; sbb; and dl, 0x36; add 0x258` keeps the high bytes of -1), a2c = a30 = 1.
**Transcribed but not registered** (goalrival HELD_BACK_GOALS; the goal still ends at once): with it
a pet taken out (EventPet event 0) walks to the cursor, and the session fixture "adoption, put away
at the case door, quit, a day later taken out with the menu" (tools/oberon.py FIXTURES) right-drags at frame 90 where the pet no longer is; the put-away never happens, the
menu answer at frame 182 finds no dialog and gen_sceneanim_fixtures.py stops (`no dialog or menu is
up`). Register it once that drag is re-picked.
**AdoptionKitFaceoff (goal 1, 0x004D40E0; plan 1 0x004F0540**, byte table 0x004F0768): 0.0 walk to
sp2's location + (0xC8, 0x64) (+0x3D6C 0x80) and LookAtSprite1, 1.0 to sp2 (+0x3D6C 0x40), 2.0
PlayUAction4(0x261), 2.2 crand(100) < 0x4B -> 2.0 again, 3.0 reward.

**StateMetascript cue 6 (0x004A05FD, petbrain)** with +0x4B9A (PlanPushWithNose 2.0): +0x4B30 a
pet: newborn -> its ResetStack(2, 5), SupressNextAutoTransition, PushUAction(0x20) and on; else
(not AmIAChildToYou -> its AddGoal(Nudged 0x42, 100, Empty, this)) SetPlanStepStatus(3) and the
Execute returns. Not a pet: +0x4B20 SetSpeed(rand2(5, 0x14)), SetAngle(NormalizeAngle(rot < 0 ?
rot + 0x80 : 0x80 - rot)), SetUsed. **Cue 0x12 (0x004A0848)**: +0x4B30 a pet in state 1
(StateMetascript) -> its ResetStack(2, 5), SupressNextAutoTransition, PushUAction(0x1FE).

**Freed sprites (task: XTSmartPtr).** ~AlpoSprite 0x00520D90 pushes event 0xB to every other pet
(PushEventToAllPetz(0xB, it, it, it), unless g_ShlGlobals+0x2D), whose EventList::PushEvent calls
**PetSprite::HandleSpriteDestroyed 0x004BC400** (DeleteAllGoalsWithSprite(sp, 1),
**EmotionManager::DeleteAllEmotionsWithSprite 0x0049B700**, +0x48E0 / +0x48D0 ->
StopAnySocialDiversion, the head-tracked +0x3384 -> LookForward, +0x3F38 emptied); then
**XSmartObject::~XSmartObject 0x004291E0** calls vslot 0 of each XDLink on the sprite's list:
**XTSmartPtr<AlpoSprite>::vf00 0x004910D0** = Detach, vslot 0xC (a no-op), pointer = NULL. So
every smart pointer to a freed sprite reads NULL. sceneanim's FixShouldIBeDeleted (both
languages) now frees every flagged Crib sprite (not only `dlinks` ones): event 0xB, `dlinks`,
then each brain's `sprite_freed` (PORT: every reference in the brain, its ScriptSprite and its
tokens is emptied, smart or raw).

Self-test: `python tools/goalface.py [variant ...] [seed ...]` (prints OK): idle-cats, idle-dogs,
idle-cat-dog, greet-cats, enemy-dogs, buddy-dog-cat (the goal forced on the first pet, a28 1);
nip-dogs, nip-dogs-by (NipAtPet is dogs only; the partner is given the goal too, a28 0, since the
port's partner rarely picks it from event 0x1B on its own). A variant passes when the goal ends
on both pets and none of this module's goals / plans / states logs `unported`.

## PORT / TBD

- A pet's GUID (+0x39B8) is its LoadInfo's (pets3.md §2); a test pet without one: the sprite id
  ('pet:N') padded to 16 bytes.
- DoIKnowOfSprite reads the AssociationMatrix (behave.md).
- +0x3384 (the head-tracking sprite) is only what petsensors maintains: StopAnySocialDiversion
  may LookForward / SetHeadTracking where the original does nothing.
- PetzInfo's +0x5BBDC and +0x5BBBC are not kept
  (read as empty / 0); sex +0x5BBA0 and neutered +0x5BBA1 as petinit sets them (the stub PetzInfo
  of a test pet reads 0).
- Area::GetLoveMood (Area +0x668) is 0, in the original too (only the constructor writes it).
- Personality::ForgetAboutSprite (AssociationMatrix::DeleteSpriteKey 0x004CF360) is logged
  (`unported`), reached only with shell mode 0 (never in a playscene).
- CarryPet (EventPet) and SwitchSprite are not transcribed yet: they end at once
  (`goal.unported`). The robbed dog's side of the tug (event 0x2A, TugOnSprite 0x68, StateTuggee
  with a pet tugger) is TBD. StateTugger's held toy is really turned.
- Freed sprites: Brain.sprite_freed empties every reference to the sprite (the original empties
  only its XTSmartPtr ones; a raw pointer would dangle). A deleted pet's +0x4904 partner (deleted
  with it by FixShouldIBeDeleted) is not modelled.
- StateMetascript cue 6's toy push: SetSpeed / SetAngle go to hold.set_speed / set_angle for a
  scene toy, else they are events.

## Self-test

`python tools/goalsocial.py [variant ...] [seed ...]` (prints OK): two brain pets, WrestlePet
forced on the first with the second as sp2: wrestle-cats (Family Room), wrestle-dogs (Family
Room), wrestle-cat-dog (Back Yard: its seeds behave alike, the Bone's srand(0)), wrestle-dog-cat
(Kitchen), wrestle-asked (a28 0, a2c 1: mode 1 at once, underneath), wrestle-ambushed (a28 0,
a2c 0: PlanAmbushPet 10.0), nudged-cat / nudged-dog (goal 0x42 with the other pet as sp2). A
variant passes when WrestlePet ends and none of this module's
goal / plans / states logs `unported`.

`python tools/goalrival.py [variant ...] [seed ...]` (prints OK): scare-cats (seeds 1, 3, 4),
scare-dogs, scare-cat-dog (seeds 3, 4: on the others the pet is busy with a goal of higher
priority and the forced goal never reaches slot 0), catfight, catfight-asked (both given
CatFight, the second a28 0 a2c 1), steal-dogs (the Poodle chews the Blue Dog Brush; the variant
forced with its Filter's priority 0x62), greet-user, kit-faceoff.
