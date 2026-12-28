# Love: courtship, mating, pregnancy

Code: `tools/goallove.py` / `faithful/goallove.js` (goals, plans, StateConceive, the PetSprite members),
`tools/breeding.py` / `faithful/breeding.js` (the genetics, PetSprite::Mate, IsOffspringDue), the
PetzInfo fields in `tools/petinit.py` / `faithful/petinit.js`. Merged after goalrival in petbrain (both
languages). Every function's docstring carries its VA and its
rand() draws; this note is the overview.

## How two pets get here

`ModifyCourtshipStage` (tools/goalsocial.py) moves the pair's temporary affinity (2, stage 0..4);
the courtship goals' filters (tools/goalfilters.py, MCIFilter rr) let them through by stage:
BattEyes / LookAtLover (2,1,2,3), ChaseFlirt / CircleTogether / RunAwayFlirt (2,1,2,2),
LickNoses / LoveEyes (2,2,2,3), Mate (2,4,2,4) plus its own gates (cursor, not pregnant, +0x4904,
not the host, cat or dog). The sexes (PetzInfo+0x5BBA0) must differ and neither may be neutered
(+0x5BBA1) for the courtship predicates; the scene pets of the surveys run on petbrain's
`_PetzInfo` stand-in (all 0: same sex), so courtship is never reached there. The self-test and the
harness use `make_lovers(b1, b2, stage)`: b1 male, b2 female, stage 2 both ways.

## Courtship (all pairs of goals)

The pet whose goal has a28 1 is the initiator: its plan's status 0 gives the other pet the matching
goal through that pet's GoalManager vslot 0x10 AddGoal, with the initiator's active priority;
each Goal::Execute flips a28 (a2c for BattEyes) when the partner's active goal is the same goal with
the same value, so the two sides differ.

| goal | plan | initiator gives | notes |
|---|---|---|---|
| 4 BattEyes 0x004D4C20 | 4 0x004F10B0 | BattEyes(1, 0, 0), sp1 Empty (only with a2c 1) | a2c 0 alone fails at the first phase-1 tail unless the partner already runs PlanBattEyes; no draws |
| 0x51 RunAwayFlirt 0x004E6DF0 | 0x4C 0x005036D0 | ChaseFlirt | corner runs (TargetACornerToAvoidSprite), crand(100) < 0x28 / 0x19 repeats while +0x58 <= 2 |
| 0xD ChaseFlirt 0x004D78C0 | 0xE 0x004F3E50 | - | follows; fails unless the partner's plan is RunAwayFlirt; PickFrom3(0x1B, 8, 0x1F) |
| 0x35 LookAtLover 0x004E0200 | 0x31 0x004FC2B0 | LookAtLover | PickFrom2(0x1B, 1) for the wait |
| 0x10 CircleTogether 0x004D88A0 | 0x11 0x004F4AB0 | CircleTogether(0, a2c) | rand2(8, 12) for a2c -1; up to three rounds, crand(100) < (4 - rounds) * 20 |
| 0x36 LoveEyes 0x004E03F0 | (face to face) | - | StandardFaceToFaceGoalLogic(g, 0x149, 0x14A, 0x14) |
| 0x32 LickNoses 0x004DFEB0 | (face to face) | - | StandardFaceToFaceGoalLogic(g, 0x135, 0x136, 0) |

Quirks kept: PlanCircleTogether 0.0 draws PickFrom2(0x1B, 8) into +0x3D84 and overwrites it with
5 at once; PlanLookAtLover's initiator looks with PlayUAction4(0x1D6, 0, sp2, sp2) (sp2 twice).

`GimmeSpace0` (vslot 0x67C, 0x0048E9B0: ResetStack(0, 5), NewState(0xB)) replaces petbrain's
'unported' stub (it is an OVERRIDE): PlanMetascript step 8 (a30 1: GoalInsanity mode 1, the rival
goals) now enters StateGimmeSpace too. StateGimmeSpace's `AmITooCloseToSprite` 0x004A78C0 (vslot
0x4C8, tools/pethand.py) is ported with it: sp's +0x3B68 must be an Area (port: in no Host list);
the two draw rects overlap with its bottom - my top > 0x32; then my centre, else its centre, must be
inside the screen (g_ShlGlobals+0x2AC..+0x2B8, right / bottom exclusive). No draws.

## Mating (goal 0x39, plan 0x35 0x004FCFF0)

Initiator (a28 1): gives the partner Mate(0, 0, 0); 0.0 walks to the mate spot (screen centre x,
halfway between the horizon there and the screen's middle y) with +0x4BA4 = PickFrom2(0x40, -0x40);
1.0 turns to it (BounceToRotation1 with the *difference*, sic); 2.x waits until the partner is in
steps 2..4; 3.0 PlayMaltoUAction4(0x14F, 0x150); 4.0 picks the facing again, the partner gets the
opposite; 6.0 walks to the spot again; 7.0 turns (to the angle itself this time); 10.x waits for the
partner to reach 11.0; 11.0 +0x4BA0 = 1, Conceive2(0x1D8, sp2); 12.0 success.
Partner (a28 0): 13.0 GimmeSpace; 14.x watches (0x185) until the initiator is at 2.0..2.2; 15.0
walks to it; 16.0 / 17.0 docks nose first (the initiator's GetNosePointIfFacingForward projected
0xF ahead); 18.0 BounceDockToSprite2 (rand2(0x78, 0x88)); then 3.0 with the initiator; 5.x waits
for its step to reach 9.0 (in practice 10.0); 6.0 / 7.0 as above; 10.0 straight to 11.0 Conceive2 (+0x4BA0 = 0).
Any phase-1 tick where the partner's active plan is not PlanMate, and every phase 3, resets the
partner's stack and fails. GoalPostMating / PlanPostMating are empty (`ret 8`).

StateConceive (state 0x48, 0x004C71E0; Conceive2 0x0048E700 enters it): on entry the initiator
calls PetSprite::Mate(this, partner). On conception: both pets' biorhythm 0 -= 20, the cursor's
sound 3, the heart point (midpoint of the two, the partner's +-rand2(-10, 10) twice), and
Sprite_Hart::Start with the parents' names and "kitten" / "puppy". On tick 7 both pets are hidden
(+0x491C = 0) and moved to the heart point. The initiator's step ends when the Hart is no longer in
the current area. On exit: drawn again, ResetStack(2, 5), PushUAction(4).

## Genetics (tools/breeding.py, checked under Unicorn)

`PetSprite::Mate` 0x0051C1D0 (static): same species, cat or dog, sexes differ, neither neutered,
both at breedable age (biorhythm 8 >= 30); the mother (the female) not already pregnant and
+0x4904 == -1. Then, in this order:

1. the **father's** gamete, then the **mother's**: `Genome::GetGamete` 0x005393E0, per chromosome
   (sprite 41, behaviour 22, looks 25) `(rand() >> 2) % 100 < 50` picks which set is cloned, then
   `rand2(0, n)` is the crossover point: alleles from there to the end come from the other set
   (Allele::operator=, so a bool allele keeps spread 0). Six draws per gamete.
2. `Genome(mother's gamete, father's gamete)` 0x00538A10: set A = the mother's, B = the father's.
3. +0x5BB98 (the offspring is **female**: DeliverOffspring copies it to the newborn's +0x5BBA0) =
   the mother's percentChance(50).
4. +0x5BB94 = time(NULL); LnzInfo::Mate 0x00543E40: +0x5A75C = (rand() >> 2) + 1 (the newborn's
   PetzInfo+0x4C), the breed DLL vslots 0x474 / 0x478 and DoLnzMate (the looks: **not ported**).
5. the offspring's AncestryInfo(female, purebred) (+0x31 / +0x30), the parents adopted as parent0
   (mother) and parent1 (father).
6. VeterinaryHistory::Record('MATE', 1, 0x3C) on both, the mother's SavePetToDisk, the
   "Number Conceptions" counter.

`python tools/breeding.py --check` runs GetGamete (twice) and the Genome ctor of the original
under Unicorn (tools/emu.py; `__RTDynamicCast` stubbed to return its argument) on the fixed test
genomes and on two breed genomes: zygote and draw count (12) agree for every seed.
`tests/breeding.test.mjs` pins faithful/breeding.js to the Python output.
Chromosome::CrossoverAndMutate 0x005399A0 does the same per-chromosome pick + crossover but has no
callers.

`PetSprite::IsOffspringDue` 0x0051BB60: whole days since +0x5BB94 >= 2; checked by
InitPetSprite_LearnAboutSelf when the pet is loaded, which then calls DeliverOffspring 0x0051BBA0.

## .pet mapping

`petzinfo_from_saved` now fills +0x5BB8C (the zygote as a Genome), +0x5BB90, +0x5BB94, +0x5BB98,
+0x5BB9C and `lovers` (the +0x5BBCC records: GUID, time_t at +0x10; AmILoyalToSomeoneElse reads the
last one). `to_petzinfo` writes the pregnancy block back from those fields (the saved block itself
when the zygote is still the loaded one). `python tools/petinit.py --selftest` has a pregnant
round-trip case.

## Not ported (TBD)

- DeliverOffspring 0x0051BBA0 (1216 bytes): the newborn built from the zygote / ancestry / LnzInfo,
  named, saved as `Adopted Petz\<name><n>.pet`, the mother's fields cleared. Needs the
  petmodule / adoption save path.
- LnzInfo::Mate's looks (breed vslots 0x474 / 0x478, DoLnzMate): any draws there are not made.
- Sprite_Hart (the heart animation and its trip to the Crib).
- Nesting 0x3F, Mothering 0x3B / MotheringGroom 0x3C, Nurse 0x43 / SuckleSprite 0x63, NewbornWriggle
  0x40, FierceInfant 0x1C, AdultAndChildTogether 0x2, PutToBed 0x4B, growing up.
