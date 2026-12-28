# Personality, genome and the emotion readers (tools/personality.py, faithful/personality.js)

The pet's inner state as the brain reads it: the genome a new pet is given, the sprite and goal
attitudes built from it, the Personality readers (traits, sprite attitudes, GetSpriteRelationship,
GetAttitudeTowardsGoal) and the emotion values. Transcribed from the disassembly of `Petz 4.exe`
and the 22 breed DLLs; the base genome (looks part included), `Allele::Combine` and
`BehaviorDescriptor::Similarity` are checked against the original under Unicorn
(`python tools/personality.py --emu`), every breed override with
`python tools/breedgenome.py --check`.,
labels.csv (the AssociationMatrix, the learning, the breed overrides).

## What replaced which stand-in

| stand-in (before) | now |
|---|---|
| `get_behavioral_attitude` / `genome_behavior_attitude` / `trait_center` / `get_trait_value(2)` / `map_trait_to_range`: DataValue(50, 0) / 50 / the middle (goalfilters, petsensors, locomote, petcase, petbrain) | the pet's GoalDescriptor entry (PetzInfo+0x5BB84) |
| `get_sprite_attitude(n)`: DataValue(50, 0) | the pet's SpriteDescriptor entry (PetzInfo+0x5BB80) |
| `pick_sprite_attitude_state` / locomote `sprite_attitude_state`: 0 | `Allele::PickState` of that entry (no draw) |
| `sprite_attitude_value` (MatchAttitude(dv, sprite)): 50 | clamp(Similarity(pet SpriteDescriptor, SpriteDescriptor(sp)) + association, 0, 100) |
| `get_sprite_relationship` / `sensor_relationship`: (50, 0, 0, 0) / locomote 0x32 | `GetSpriteRelationship` 0x00512030: (GetAttitudeTowardsSprite, known 1, 1, 0) |
| `attitude_towards_goal`: 50 | `GetAttitudeTowardsGoal` 0x004CD290 (50 + the goal's association) |
| every association 0, `petsensors.assoc` | the AssociationMatrix (PetzInfo+0x5BB7C), fed by LearnByReinforcement / HandleDisciplined / LearnAboutSprite |
| `Brain.emotion` (vslot 0x2EC): 0 | `GetOverallEmotionValue` 0x004D2FD0 (petsensors; 50 with no tokens) |
| locomote `emotion_toward`: 0 | EmotionManager slot 0x1C `GetEmotionValueTowardsSprite` 0x0049B5D0 |

`PersonalityMixin` is merged last into `petbrain.Brain` (and `installPersonality` into the JS
Brain), so it overrides every older stand-in of these names. Another pet's traits stay
DataValue(50, 0) (PORT: no other pets in the free runs).

## Allele / DataValue

- `Allele` (0x14 bytes, vtable 0x0059DA24): +4 value (-1 = DontCare; for the bool kind a bit set),
  +8 spread, +0xC weight, +0x10 byte (2 = inverted weight), +0x11 byte, +0x12 bool kind.
  `Allele()` 0x00539B90 = (-1, 0, 100, 1, 0, numeric); `Allele(int v, int spread, int w, u8, u8)`
  0x00539BE0; `Allele(bool, int w, u8)` 0x00539C20 (value -1); copy 0x00539C60 and `operator=`
  0x00539D40 skip +8 for the bool kind. `Center` 0x005388D0 = value. `DontCare` 0x00539CB0.
  `AddState(n)` 0x00539CD0: -1 becomes 0, then `|= 1 << n`. `HasState` 0x00539CF0 (-1: true).
  **`PickState` 0x00539D20 draws nothing**: -1 -> -1, else the index of the lowest set bit (a value
  of 0 loops forever: never reached from a built genome). `GetAdjustedWeight(x)` 0x0053A040:
  w = +0xC; 0 -> 0; t = w*x/100; +0x10 == 2 ? w - t : t.
- `DataValue` (0x20 bytes, vtable 0x0059DA3C) = Allele + +0x14 offset, +0x18 rate 60, +0x1C time.
  `Center` 0x0053A020 = Update + offset + value. `Update` 0x0053A290 only moves a nonzero offset
  of a numeric value toward 0. Nothing gives a pet's attitudes an offset (Increment /
  DecrementTraitValue3, vslots 0x41C / 0x420, are CharacterSprite's `ret 0xC` in PetSprite's
  vtable too), so Center = value. `Overlap` 0x0053A330 (goalfilters.DataValue): 50 if either is
  -1; bool: 100 if a bit is shared else 0; else max(0, 100 - |ca - cb|*100 / (sa + sb + 1)).
- `Allele::Combine(a, b)` 0x00539DF0 (cdecl, returns a DataValue: kind = a's, +0x11 = 0):
  bool: a -1 -> b.value, b -1 -> a.value, else a|b (spread left unset). Numeric: a -1 -> b.Center()
  and b.spread; b -1 -> a's; a.+0x11 -> (-1, 0); else with d() = (rand() >> 2) % 100:
  `d() < 50 ? (d() < 50 ? ca : cb) : (d() < 25 ? rand2(min, max) : (ca + cb) / 2)`, spread
  (sa + sb)/2. Always last: weight (wa + wb)/2, `+0x10 = d() < 50 ? a.+0x10 : b.+0x10`. So every
  entry draws at least once.

## The genome and its draws

`Genome::Genome` 0x00538570: set A (+0) and set B (+0xC), each [SpriteChromosome (41 alleles;
0x0053A5A0: 0..7 and 37..39 `Allele(bool true, 100, 1)` with value -1), BehaviorChromosome (22),
LooksChromosome (25)]. InitPetSprite, for a pet without a genome (PetzInfo+0x5BB88 NULL, a new
pet): `CreateGenome` 0x0053AE50 (vslot 0x480 = ConstructGenome), then PetzInfo+0x5BB80 =
`Genome::CreateSpriteAttitudes` 0x00538E80 (SpriteDescriptor(A0, B0) 0x004CFD00: entry i =
Combine(A0[i], B0[i]) via `Chromosome::MapToPhenotype` 0x00539960, i = 0..40) and +0x5BB84 =
`CreateBehaviorAttitudes` 0x00538F20 (GoalDescriptor, 22 entries). `PetzInfo::StreamIn` 0x00557090
reads genome, descriptors and AssociationMatrix back from the .pet file afterwards.

`PetSprite::ConstructGenome` 0x0053AEA0, in draw order (pc = percentChance, EZG / EZS =
`EZSetGeneGoalTrait` 0x0051E280 vslot 0x96C / `EZSetGeneSpriteTrait` 0x0051E3B0 vslot 0x970:
v by level (0 -> 0, 1 rand2(0,20), 2 rand2(30,70), 3 rand2(80,100), 4 50, 5 100, 6 rand2(0,100)),
then A[i] = (v, rand2(0,50), 100, b10, 0) and B[i] the same with a fresh spread draw; b10 0 for
goal traits, 1 for sprite traits; dog = GetAdjValue(1), no draw):

1. sprite 8, 9, 10, 12, 14, 21, 22 = (50, 0, **w 0**, 1, 0) in A and B (no draw; weight 0 keeps
   them out of Similarity).
2. EZS(0xB,5) EZS(0xD,5) EZS(0xF, pc(50)?0:5) EZS(0x10,0) EZS(0x11,6).
3. sprite 18 per set: spread rand2(0,25), then value pc(90)?0:100 (b10 0).
4. pc(90): sprite 19 per set = (dog ? rand2(50,100) : rand2(0,25), rand2(0,25)); else (dog ?
   rand2(0,25) : rand2(75,100), rand2(0,25)).
5. pc(90): sprite 20 per set = (dog ? rand2(50,100) : 0, rand2(0,25)); else (dog ? rand2(0,25) : 0, ...).
6. EZS 0x17..0x24: (0x17,5) (0x18, cat 3 / dog 1) (0x19,5) (0x1A,5) (0x1B, 3/1) (0x1D,0) (0x1C,2)
   (0x1E,0) (0x1F, 3/1) (0x20, pc(cat 90 / dog 20)?0:5) (0x21,5) (0x22,5) (0x23, pc(50)?3:1)
   (0x24, pc(cat 95 / dog 75)?5:0).
7. bool sprite alleles (A = B): 6 = 1 << (pc(95) ? PickFrom4(4,5,2,3) : PickFrom6(7,9,0,1,8,11));
   7 = 1 << ((dog ? pc(95) || pc(5) : pc(5)) ? PickFrom6(1,1,1,1,11,7) : PickFrom6(0,2,2,3,7,4));
   37 = pc(15) ? 1 << (pc(50) ? rand2(1,7) : rand2(8,24)) : 1; 38 = pc(50) ? 1 << r (r = rand2(1,6),
   a dog's 6 -> 0) : 1; 39 = 1.
8. sprite 40 per set = (100, rand2(25,75), 100, 1).
9. behaviour 0..6 = (50, 0, 100, 0) (no draw); EZG (7,3) (8,3) (9, cat 1 / dog 0) (0xA,2) (0xB,1)
   (0xC, pc(15)?1:0) (0xD,0) (0xE,2) (0xF,2) (0x10: dog 5, cat pc(10)?5:0); behaviour 17 =
   (1, 0, 100, 0); EZG (0x12,5) (0x13,0) (0x14,2) (0x15,4).
10. The looks part 0x0053BD4F (GetIsDogz / GetIsCatz, vslots 0x18 / 0x14, true for a real pet):
    `Linez::Linez` 0x00448530, `LnzInfo::LoadAdultSexLinez` 0x00543A80 (the LnzInfo+0x1E274 adult
    Linez, or `raw_<name>` through LoadSexLinezFileIfExists 0x0044AF40 when it exists), then
    looks alleles from `XPhenotype::GetTraitValueFromLnz` 0x004512B0 for traits 0xC, 0xD,
    0xE..0x12 (allele offsets 0x118..0x168), 0x13, 0x14, 0x17, 0x18. **Only case 2 (the fur
    colour traits 0xE..0x11) draws**: XFurInfo at Linez+0x3214, trait k's base ball at +4+8k;
    when that is < 0, the list of traits 0..4 whose base ball is >= 0; non-empty (and T < 0x12):
    one rand(), list[(rand()>>2) % n]. So a breed draws once per missing fur ball 0..3 when it has
    any (Calico 0, Bulldog 3, Pig 0: none at all). The breeds' fur balls (the adult LNZ's
    [Fur] base balls) are in faithful/breedgenome.js `looks`. The looks alleles themselves are not
    built (only breeding reads them; PORT).

Then the 41 + 22 Combines. A base genome is 273..276 draws (no fur info), 296..346 with a breed.

Breed overrides of vslot 0x480 (each calls the base first). **All 22 are ported as data**:
`python tools/breedgenome.py --write` runs a symbolic x86 interpreter over each DLL's override
(found as the function that calls the exe's ConstructGenome import) and writes an op list
(`base`, `ezg`, `ezs`, `pc`, `rand2`, `if`, `let`, `bool` / `num` / `copy` allele temporaries,
`addstate`, `assign`) into faithful/breedgenome.js; `personality.run_ops` / `runOps` interpret it.
`--check N` re-extracts the table from the DLLs and then runs every override in the original
under Unicorn (the DLL mapped at 0x20000000 with its exe-ordinal imports bound, the looks part
with that breed's fur balls) for N seeds and compares every allele and the draw count: **all 22
breeds OK on 12 seeds**. G = EZG (goal / behaviour trait, level), S = EZS (sprite trait, level):

| breed | VA | overrides after the base |
|---|---|---|
| Alley_Cat | 0x100011C0 | G(0,3)(1,1)(2,3)(3,3)(4,3)(5,3)(6,1)(7,1)(8,1)(10,6)(20,3)(11,5)(12,3)(14,1)(15,3); S(15,3)(17,3)(19,3)(23,1)(31,1)(28,0)(32,3)(33,1); sprite 7 = bool AddState(2); sprite 37 = bool AddState(rand2(8,24)) |
| B+W_Shorthair | 0x10001230 | G(0,3)(1,1)(2,3)(3,5)(4,1)(5,3)(6,1)(7,1)(14,3)(15,3); S(31,1)(28,1); sprite 7 = A[7] + states 14, 10 |
| Bunny | 0x100017C0 | G(0,1)(1,1)(2,1)(3,1)(4,1)(5,0)(6,3)(7,3)(14,2)(15,2); S(31,1)(28,3); sprite 7 = A[7] |
| Calico | 0x10001190 | G(0,3)(1,3)(2,1)(3,3)(4,1)(5,3)(6,3); G(16, pc(25)?5:0); pc(10) tail: sprite 40 = (pc(50)?5:rand2(10,30), 0, 100, 1), sprite 39 = bool AddState(pc(90)?1:rand2(1,4)) |
| Chinchilla_Persian | 0x100011D0 | G(0,2)(1,3)(2,1)(3,3)(4,1)(5,6)(6,2)(7,5)(12,6)(13,3); S(18,3)(28,5); sprite 7 = A[7] + 10; the pc(10) tail |
| Maine_Coon | 0x10001190 | G(0,3)(1,1)(2,1)(3,3)(4,1)(5,3)(6,3)(10,5)(14,3)(15,3)(16,3); S(19,3)(32,3)(35,3) |
| Orange_Shorthair | 0x10001230 | G(0,3)(1,3)(2,1)(3,1)(4,1)(5,1)(6,3)(14,1)(15,3); S(15,3)(18,3)(35,1)(36,1); sprite 7 = A[7] + 4, 6; the pc(10) tail |
| Persian | 0x10001230 | G(0,1)(1,3)(2,1)(3,2)(4,6)(5,1)(6,1)(15,1); S(15,3)(17,3)(19,3)(27,1)(34,1)(35,1); sprite 7 = A[7] + 6; the tail behind pc(20) |
| Russian_Blue | 0x100011D0 | G(0,3)(1,3)(2,1)(3,3)(4,6)(5,6)(6,3) |
| Siamese | 0x10001200 | G(0,1)(1,1)(2,3)(3,3)(4,6)(5,3)(6,1)(7,1)(8,1)(9,3)(10,3)(15,3); S(15,1)(17,1)(29,3)(31,3)(34,1)(35,1)(36,1); the tail behind pc(90) |
| Tabby | 0x100011C0 | G(0,3)(1,5)(2,1)(3,3)(4,6)(5,6)(6,3)(15,3); G(16, pc(50)?5:0) |
| Bulldog | 0x10001260 | G(0,1)(1,1)(2,3)(3,5)(4,6)(5,1)(6,3)(10,6)(15,1); S(28,3); sprite 7 = A[7] + 11 |
| Chihuahua | 0x100011F0 | G(0,3)(1,3)(2,1)(3,2)(4,3)(5,2)(6,1)(7,6)(8,6)(15,3); S(36,1); sprite 7 = A[7] + 11 |
| Dachshund | 0x100011C0 | G(0,3)(1,3)(2,2)(3,3)(4,1)(5,1)(6,1) |
| Dalmatian | 0x10001190 | G(0,3)(1,3)(2,1)(3,2)(4,6)(5,6)(6,2)(10,1)(14,1)(15,1) |
| Great_Dane | 0x10001190 | G(0,1)(1,3)(2,1)(3,2)(4,1)(5,1)(6,3)(10,1)(15,1); S(32,1)(35,1) |
| Labrador | 0x100011A0 | G(0,3)(1,3)(2,1)(3,3)(4,1)(5,3)(6,3)(10,5) |
| Mutt | 0x100011C0 | G(0,3)(1,5)(2,1)(3,2)(4,1)(5,3)(6,3)(10,3); S(15,1)(32,1)(28,5) |
| Pig | 0x10001C30 | G(0,1)(1,2)(2,6)(3,6)(4,2)(5,0)(6,6)(10,3)(14,1)(15,1); S(12,5)(11,5); sprite 7 = A[7] + 11, 8, 9, 12, 27 |
| Poodle | 0x10001190 | G(0,1)(1,1)(2,3)(3,3)(4,6)(5,1)(6,1)(7,1)(9,3)(10,3); pc(70) ? (pc(50) ? v 5 : v rand2(10,30); state 1) : (pc(50) ? (rand2(5,15), 3) : (rand2(15,30), 2)); sprite 39 = bool AddState(state), sprite 40 = (v, ...); S(19,1)(20,1)(24,3)(29,3)(31,3)(32,1)(34,1)(35,1)(36,1); sprite 6 = bool AddState(7), sprite 7 = bool AddState(0) |
| Scottie | 0x100011A0 | G(0,5)(1,5)(2,3)(3,3)(4,3)(5,2)(6,6)(20,3)(14,3) |
| Sheepdog | 0x10001250 | G(0,2)(1,3)(2,1)(3,2)(4,6)(5,0)(6,3)(10,0)(14,1) |

"The pc(10) tail" is Calico's: pc(N): v = pc(50) ? 5 : rand2(10,30); sprite 40 = num(v, 0, 100, 1, 0)
in A and B; sprite 39 = bool AddState(pc(90) ? 1 : rand2(1,4)). "A[7] + n" = a copy of set A's
sprite allele 7 with AddState(n), assigned to both sets. Every `pc` / `rand2` is a draw on the
genome stream, in the listed order.

## The readers

- `GetBehavioralAttitude(trait)` 0x004CD900 = copy of GoalDescriptor[trait] (DataValue(50, 0) only
  when the descriptor is NULL); `GetTraitValue2` 0x00531BB0 = its value + offset; `MapTraitToRange`
  0x00531A50; `MatchAttitude(dv, trait)` 0x004CE060 = Overlap(GoalDescriptor[trait], dv).
- `GetSpriteAttitude(n)` 0x004CD990 = copy of SpriteDescriptor[n] (no NULL check).
- `SpriteDescriptor(sp)` 0x004CFF00: 41 default DataValues; **only i = 0..36** are set from
  sp->GetAdjValue(i): i < 8 a bool DataValue with AddState(adj) (DontCare for -1), else
  DataValue(adj, 0) (DontCare for -1). Entries 37..40 stay DontCare.
- `BehaviorDescriptor::Similarity(other)` 0x004CFA80 over entries with weight != 0 and neither
  side DontCare: o = this[i].Overlap(other[i]), aw = this[i].GetAdjustedWeight(o); sum aw*o /
  sum aw, or 50 when nothing counted.
- `GetAttitudeTowardsSprite` 0x004CD140 (via 0x004CD110 with time(NULL)): empty / NULL -> 50
  (no clamp); a pet -> 50 + association; else Similarity(pet, SpriteDescriptor(sp)) +
  association; clamp 0..100. `MatchAttitude(dv, sprite)` 0x004CE0E0 = Overlap(DataValue(that, 0), dv).
- **`GetAttitudeTowardsGoal` 0x004CD290 / 0x004CD2C0 ignores the goal's descriptor**: it builds a
  local GoalDescriptor of 22 default DataValues (all DontCare), so the Similarity is always 50;
  the result is clamp(50 + `AssociationMatrix::GetAssociation(goal)` 0x004CEED0, 0, 100).
- `GetSpriteRelationship(sp, &rel, flag)` 0x00512030 (vslot 0x74C): rel+4 = DoIKnowOfSprite;
  known and g_ShlGlobals+0x2B == 0: rel+0 = GetAttitudeTowardsSprite, rel+8/+0xC = (1, 0)
  (a pet: `AssociationMatrix::GetAffinity` 0x004CEA60, (1, 0) for a GUID not in its table); else
  rel+0 = 50, (1, 0), and when !flag, sp not a pet nor a trainable treat, +0x2B == 0 and sp's adj
  2 != 12: percentChance(MapTraitToRange(3, 50, 10)) -> PushEvent(0x16, sp, empty).

## The AssociationMatrix and the learning that feeds it

`AssociationMatrix` (PetzInfo+0x5BB7C; ctor 0x004CE250, created empty by InitNewPetSprite
0x0051B7B0): sprite keys (+0xC data, +0x10 count; 0x24 bytes: an IntVector of value indices + a
SpriteIdentifier = GUID and class word +0x20), goal keys (+0x18 / +0x1C; 0x14 bytes: IntVector +
class word +0x10), values (+0x24 / +0x28), timestamps (+0x30), affinities (+0x3C / +0x40). A value
belongs to one sprite key and one goal key.

- `SpriteIdentifier(sp)`: GUID +0x39B8 when sp is a pet (vslot 0x270), else zero; class =
  GetClassID (vslot 0x188: cursor 0x64, case 0xC9, a pet / toy its +0x3696 word, set from its
  LoadInfo in `AlpoSprite::SetLoadInfo` 0x00521010); NULL -> (0, 0xFFFF); all props 0xD1, g_EmptySprite and the target points 0xD3.
- Goal word: the registered Goal's +0x28 (`Goal::Goal` 0x004B8520's first argument): **0x4E21 + i
  for the exe's goals 0..77, 0x4E22 + i for 78..108** (0x4E6F unused; read from all 109
  constructors); a DLL goal's RegisterGoal class word; goal -1 -> 0x4E20.
- `ReinforceAssociation(sp, word, amount)` 0x004CE710: finds or appends both keys; their shared
  value += amount, clamped -100..100, stamped time(NULL); no shared value -> a new one (amount
  clamped) pushed onto both keys.
- `GetAssociation(sprite)` 0x004CED90: the C-division mean of the sprite key's values (0 without).
  Readers: GetAttitudeTowardsSprite, GetFavoriteSprite, IsAfraidOf, IsAttractedTo, MatchAttitude.
- `GetAssociation(GoalToken)` 0x004CEED0: sp1 NULL or Empty -> the mean of the goal key's values;
  else the value the sprite key and the goal key share, or 0. Reader: GetAttitudeTowardsGoal.
- `Personality::ReinforceAssociation(tok, b1, b2)` 0x004CDB30: sp1 and sp2 each become NULL when
  Empty or the pet itself (session id +0x3698); amount = `CalcReinforcementStrength(b1, b2)`
  0x004CDA10 = b2 ? 1 : GoalDescriptor[10] / 25 + 1, negated when !b1; reinforces (sp1, word) and
  then (sp2, word), **NULL included** (the (0, 0xFFFF) key collects every token without a sprite).
- `PetSprite::LearnByReinforcement(tok, b1, b2, b3)` 0x00518220 (vslot 0x8AC): goal -1 or the
  goal's byte +0x16 -> ReinforceAssociation(tok, b1, b2) (+ the banner BEvent when b1 && !b2 &&
  b3); then the control sprite (vslot 0x100), when set and not the token's plan sp1 (+0x54):
  ReinforceAssociation(GoalToken() with sp1 = control, b1, b2), i.e. goal word 0x4E20.
- Callers a lone pet in a playscene reaches: `HandleRewarded` (pethand.handle_rewarded4; the plans'
  rewards with (sp, Empty, 1, 0), petting with (.., cursor, 0, 1)) and `HandleDisciplined`
  0x00517990 (vslot 0x8A8; the watering can's EventWateringCan in the port; EventAphrodisiac /
  EventDisciplineToy are not ported).
- `LearnAboutSprite` 0x004CD730: a non-NULL, non-Empty sprite that is no key yet ->
  ReinforceAssociation(sp, 0x4E20, 0). InitPetSprite calls it for the pet itself, the cursor and
  g_Case_ptr (0x0054DBB3 / 0x0054DC73 / 0x0054DD4C), PlanInvestigateSprite at 0x004FB1CE.
- `Personality` ctor 0x004CCEE0: +0 = time(NULL), +4 = GoalDescriptor[10] + 10;
  `RelaxAssociations` 0x004CDAC0 (each RunUpdate): ftol(difftime(now, +0)) > +4 -> every negative
  value += 1, +0 = now.
- No draws anywhere in the matrix.

`HandleDisciplined(sp1, sp2, flag)` 0x00517990, in order: flag and pc(0x5F) -> nothing. tok = the
active goal, or the GoalManager's saved goal when the active one's sp1 is sp1 and the saved one is
at most 5 s old. LearnByReinforcement(tok, 0, flag, 1); LearnByReinforcement(GoalToken(sp1, sp2),
0, flag, 1); flag -> return. Vet record 'DISC' (trait 4, 0x3C); DecrementTraitValue3(3, 3)
(no-op); biorhythm 4 -= 0x14, 6 -= 0x32. f = (!pc(MapTraitToRange(1, 0x46, 0xA)) and !AmINeverAfraid)
or trait 0xD > 0x14. tok's goal 0x3E (Naughty), or a dog with !f and pc(0x19): a cat returns here
(no tail), a dog gets EmotionToken(0xA, plan sp1, plan sp2, 0, 100). Else f: EmotionToken(6, sp1,
sp2', 0, pc(0x4B) ? MapTraitToRange(3, 100, 0x5F) : 0x61) and (6, control sprite or plan sp1, plan
sp2, 0, 0x63) (the plan sp1 only when it is not the pet); !f: EmotionToken(4, sp1, sp2', 0, 100)
(sp2' = the cursor when sp2 is the pet). Tail: PushEventToAllPetz(0x2C, Empty, this, this); the
ten-frame discipline history +0x3E50 (newest first): the 6th within 0x1A4 frames -> +0x4918 (the
PushEvent(0x17) EventOverDisciplined request); sp2 the cursor, not dependent, +0x4904 == -1 and a
whole day since PetzInfo+0x40 -> biorhythm 7 += PetzInfo+0x14 and (>= PetzInfo+0x1C) PetzInfo+0x44
= 0; the 10th within 0x9D8 frames -> history cleared, +0x3E78 += 1, at 3 PetzInfo+0x40 = time(NULL).

## Emotions

`GetOverallEmotionValue` 0x004D2FD0 and the EmotionManager are petsensors' (petsensors.md);
the brain's `emotion` (GoalPause, StateLocomote / StatePerformLocomote) now reads them. With no
tokens the value is 50 (pair sum 0 + 50), not the old stand-in's 0: GoalPause still picks UAction
0x1E9 and the locomote tests (> 50 / <= 50) take the same branches. The free runs make no emotion
tokens (probe: 3 brains x 3000 ticks, 0 tokens); they come from user interaction (HandleRewarded
b3 false, petting, ...).

EmotionFear 0x004D3420 and EventLoudNoise 0x0049E170 are transcribed (petsensors.md, with
the token makers' VAs). Fear's ladder: <= 75 decays only; the neglected pet leaves (EnterPetDoor
or, as host char, GoToSprite off the edge) and keeps the value; else percentChance(trait 13 mapped
0..100) -> Insanity; else 76..85 and far from sp1 -> nothing, else RunAwayFromSprite (0x62, or
0x63 with a28 = 1 at 100).

### Events (this slice)

The scene's events now reach the brain: `deliver_scene_event` (petsensors) turns the run's logged
PushEventToAllPetz calls (and the Beach wave's direct PushEvent 0xE on the pets it overlaps) into
PushEvents as they are logged, and the brain's own PushEventToAllPetz /
pet-to-pet PushEvent deliver instead of only logging. End to end: the Kitchen tap (a click on
KnobA at tick 5) -> Sprite_Sink pushes 0x11 -> the pet's HandleEvents at tick 6 ->
SearchAndAddGoal(0, 0x11, sink, Empty, sp_flag) -> GoalSinkDrink's Filter adds SinkDrink (98)
-> the cat jumps onto the counter and drinks (0x665 at tick 153, as with the old manual goal).

## Validation

- `python tools/personality.py --emu`: Combine (41 allele pairs x 3 seeds), Genome::Genome +
  ConstructGenome + CreateSprite/BehaviorAttitudes (cat and dog, seeds 1, 2, 3, 99; every
  descriptor entry and the draw count) and Similarity (3 cases) against the original under
  Unicorn (fake pet: vslots 0x18C, 0x2BC, 0x96C, 0x970 point at the exe's own functions,
  `__RTDynamicCast` returns its argument). The looks part runs too (GetIsCatz / GetIsDogz true,
  a fake Linez whose XFurInfo holds the base balls; `FUR_CASES`: none, all missing, Calico's,
  Bulldog's, Alley Cat's, only ball 4), with Linez::Linez / LoadAdultSexLinez / ~Linez patched.
- `python tools/breedgenome.py --check 12`: the table re-extracted from all 22 DLLs equals
  faithful/breedgenome.js, and each override run in the original under Unicorn (the DLL mapped with
  its exe imports bound, that breed's fur balls) equals `make_personality` on 12 seeds (every
  allele of both sets, the descriptors, the draw count): all 22 OK.
- Python = JS: the genome / descriptors / Similarity for 4 breeds x 5 seeds, and tick for tick on
  the free brains (Family_Room, Kitchen, Back_Yard x Calico, Bulldog x seeds 1..3, 3000 ticks,
  fudgers on): all 18 match.
- AssociationMatrix slice: Python = JS tick for tick, the matrix (values, sprite keys, goal keys)
  in every record: Family_Room, Kitchen (tap), Back_Yard, Back_Yard + DistantDog, Snow_Scene x
  Calico, Bulldog x 3 seeds, Beach x 5 seeds (3000 ticks); Alley Cat and Poodle in Family_Room and
  Back_Yard x 3 seeds, Tabby and Dalmatian in the Kitchen (3000 ticks); a discipline spec
  (Family_Room x 2 breeds x 3 seeds, 2500 ticks: HandleRewarded with and without the cursor,
  HandleDisciplined with and without sp1, flag 1, and 11 disciplines 15 ticks apart, which trip
  the +0x4918 over-discipline event); and the injected specs (events, event goals, fear,
  Insanity, InvestigateSprite + snowballs): all match.

## Goal choice (the same 18 free brains, before / after)

The scene stream diverges at tick 0 (the Filters' draws now depend on the traits), so per-seed
sequences are not comparable; over all 18 brains (ticks in the goal, goal starts):

| goal | ticks before | after | starts before | after |
|---|---|---|---|---|
| Groom | 13390 | 9463 | 38 | 25 |
| PlayWithSprite | 4801 | 14655 | 12 | 41 |
| ChewOnSprite | 6031 | 7150 | 20 | 14 |
| GravityGame | 1718 | 5882 | 12 | 15 |
| BeOnLedge | 4134 | 2830 | 7 | 2 |
| PlayFetch | 3317 | 2980 | 10 | 8 |
| AffectionToCursor | 3264 | 2684 | 16 | 12 |
| StalkAttackSprite | 3738 | 1222 | 18 | 5 |
| Pause | 2737 | 1868 | 91 | 64 |
| MarkTerritory | 4126 | 184 | 15 | 2 |
| LookAroundAtToys | 1770 | 1080 | 25 | 16 |
| GiveGiftSolo | 621 | 2052 | 6 | 7 |
| Idle | 2199 | 0 | 14 | 0 |
| SniffSprite | 1371 | 746 | 9 | 3 |
| FollowSprite | 0 | 1052 | 0 | 10 |
| RunAround | 501 | 141 | 3 | 1 |
| SharpenClawsOnSprite | 191 | 0 | 1 | 0 |
| RollOnGround | 91 | 11 | 1 | 2 |

Why: every `MatchAttitude(DataValue(v, s), trait)` used to overlap the placeholder DataValue(50, 0)
perfectly whenever v was 50. Idle and MarkTerritory weigh (MA((50,50), 2) + MA((50,50), 7)) / 2:
trait 7 is now 80..100 (EZG level 3) and trait 2 is 0..20 (Calico) or 80..100 (Bulldog), so their
weight falls from 100 to roughly 30..60 and they almost never win. PlayWithSprite weighs
MA((0,50), 2) and MA((100,75), 0 / 1), which a Calico (traits 0, 1 = 80..100, trait 2 = 0..20)
matches well, plus the toy's sprite attitude (Similarity); Groom weighs MA((100,75), 9) and trait
9 is 0..20 (cat) / 0 (dog). The sprite attitudes also feed StateLocomote's gait (allele 0x25:
UAction 0x23C + state for states 8..24) and the walk's catnip test (0x26).

## Goal choice, the AssociationMatrix slice (Python, HEAD before / after)

- Calico: the genome is unchanged (its fur has base balls 0..3, so the looks part draws nothing).
  17 of its 20 free brains are identical; 3 diverge late (Family_Room s2 at tick 2985, Beach s4
  at 924, Snow_Scene s3 at 1387), each after a plan's HandleRewarded: the reward's sprite and goal
  keys (and the (0, 0xFFFF) key, and the control sprite under 0x4E20) move to +1 / +2, which moves
  GetAttitudeTowardsGoal / GetAttitudeTowardsSprite for that toy and so the Filters' draws.
- Bulldog: the looks part adds 3 draws (fur balls 1..3 missing), so every Bulldog genome and
  every Bulldog brain changes from tick 1 (tick 11 where the first draws do not read a moved
  trait). Over the 38 free brains, ticks in the goal before / after: Groom 27513 / 29013,
  PlayWithSprite 30018 / 22640, ChewOnSprite 12560 / 14690, PlayFetch 5393 / 8171, WatchClouds
  7937 / 4282, FollowSprite 2123 / 3977, MarkTerritory 185 / 2246, GiveGiftSolo 6711 / 7519; the
  rest within ~10 %.
- Discipline spec: before, HandleDisciplined was a log; now the tokens 4 / 6 / 0xA start
  Emotional (0 -> 4705 ticks, 17 starts) and RunAwayFromSprite (0 -> 664), Groom and
  PlayWithSprite fall, and the 6th discipline within 0x1A4 frames pushes 0x17
  (EventOverDisciplined, 18 times).
- The other breeds (Alley Cat, Poodle, Tabby, Dalmatian) now get their own genome (before: the
  base genome): every brain diverges at tick 1; RollOnGround and SniffSprite vanish, GravityGame
  and Idle grow, Pause halves.

## PORT / TBD

- PORT: the genome is built when the Brain is made, on a rand() stream of its own seeded with
  the scene stream's state at that moment (the scene stream is not drawn). The original builds it
  at adoption (after LNZ loading's Randomize clock reseed) and reads it back from the .pet file.
- PORT: the looks chromosome's alleles are not built (only breeding reads them); its draws are
  made. The fur balls are the adult LNZ's (faithful/breedgenome.js `looks`); LoadAdultSexLinez's
  `raw_` file (Alley Cat RAW_AC, Poodle RAW_PD) comes with a Randomize clock reseed
  (srand(timeGetTime()/17)) in the original, which the port's genome stream does not model.
- PORT: the matrix's sprite keys: the class id is a stand-in string (tools/personality.py
  `sprite_ident`): the cursor 0x64 and the case 0xC9 are the original's; a toy is keyed by its
  name (the original: its +0x3696 class word from its LoadInfo, AlpoSprite::SetLoadInfo
  0x00521010, so two toys of one class would share a key); a pet by its id (GUID). Timestamps are
  the port's clock (time_now), not time(NULL).
- DoIKnowOfSprite reads the matrix (behave.md).
- PORT: the matrix is not read back from or written to a .pet file (StreamIn / StreamOut
  0x004D1870 / 0x004D1660); a new pet starts empty, as InitNewPetSprite's does. Affinities
  (GetAffinity / SetAffinity, other pets) and ForgetAboutSprite (EventPet) are not ported.
- TBD: HandleDisciplined's other callers (EventAphrodisiac, EventDisciplineToy), the
  vet record's storage (goalsolo.vet_record logs it). DecrementTraitValue3 (vslot 0x420) is
  CharacterSprite's `ret 0xC` 0x00531C40 for a PetSprite too: a no-op in the original.
- PORT: another pet's traits / relationship are DataValue(50, 0) / (50, 0, 0, 0) (no other pets).
- TBD: EventPet 0x0049EB80 (pet-to-pet emotion tokens), Jack O'Lantern's tokens; the other
  Event* handlers. Emotion tokens in the port come only from pethand (StateHeld, HandleRewarded /
  Disciplined); a free lone pet makes none.
- Butterflies (Flowers.toy InitToyExtraCode) mean every pet in the area to LearnAboutSprite, then ReinforceAssociation, but
  hand it the pet itself (OB-580): the NULL key gets 2 + 2, nothing is learned. Personality::LearnAboutSprite 0x004CD730 = ReinforceAssociation(sp, 0x4E20, 0), which adds
  a 0 value under the sprite (it dilutes that sprite's mean association). goalevent's
  learn_about_sprite (PlanInvestigateSprite 5.0) now does reach the matrix.
- PetSprite +0x3310 (the attached sprite's ball) starts at -1 (ScriptSprite::ScriptSprite
  0x00456972; EndControlSprite 0x00459F50 resets it to -1); petbrain started it at 0. Fixed in both
  languages; no run changed (MapFromUBall never returns 0 or -1 in the compared runs).

## Errors fixed in other docs

- ../brain.md §3.2 said GetAttitudeTowardsGoal is "genome BehaviorDescriptor::Similarity +
  AssociationMatrix": the Similarity is against a default (all-DontCare) descriptor, so 50 for
  every goal; only the association varies.
- ../brain.md §3.3 / petsensors.md TBD "PickState may draw rand()": it does not.
- This note said goal associations stay 0 for a new pet "until LearnByReinforcement" and that
  LearnAboutSprite is ReinforceAssociation(sp, 1, 0): LearnAboutSprite is (sp, 0x4E20, 0), and every
  reward also reinforces the NULL / Empty key (0, 0xFFFF) and, through the control sprite, goal
  word 0x4E20, so GetAttitudeTowardsGoal(token without sp1) moves after the first reward.
- pethand.learn_by_reinforcement compared the control sprite with `tok.pt.f14` (no such field,
  always None, so the second reinforcement ran whenever there was a control sprite); the original
  compares with the plan token's sp1 (+0x54). Fixed in both languages.
- alignreq.Clone deep-copied the VM's smart pointers (`tracked`, `target`, `swing`): Python
  crashed when the tracked sprite was a pet (a host character), and JS's restore overwrote the
  tracked sprite's own fields with the copy's. CloneCopy copies the pointers: they are now kept
  and restored by reference (both languages); no earlier run changed.
- tools/hostchar.py BREEDS names some LNZ files that do not exist (Dalmatian DA.lnz, Poodle PO.lnz,
  Labrador LB.lnz, Orange Shorthair OS.lnz, Persian PE.lnz; the files are DM, PD, LR, OR, PR):
  harmless, only the directory is used.

## Fixtures and self-tests

- AssociationMatrix slice: petsprite cases.json: the 6 Bulldog brain cases change (the genome's
  looks draws), each still shows its name (out of the case, 0x34 petting, 0x3B tug, 0x40 sprayed);
  the 18 others are unchanged. sceneanim cases.json: the 8 cases with a host character change
  (the hosts' breeds now have their own genome); the 75 others are unchanged. goalmanager
  selftest.json unchanged. `npm test` 249/249 on HEAD + this slice. goalexec / goalsolo /
  goalledge / goalevent self-tests OK; `personality.py` and `--emu` OK; `breedgenome.py --check`.

- `fixtures/petsprite/cases.json` regenerated (22 cases): the 6 SCP-action cases and
  'calico brain behind the case door (goes back)' are unchanged; the 15 other brain cases changed
  (the traits move the Filters' draws). Each still shows what its name says (case exits, pick-up /
  drop, petting 0x34, tug 0x3B, drop onto the shelf 0x31 / 0x30, SinkDrink's drink 0x665 at tick
  154 instead of 194), except 'calico brain looks at the toys' (seed 17), whose first goal is now
  PlayWithSprite instead of Groom.
- `python tools/goalexec.py`, `goalsolo.py`, `goalledge.py`: OK with the default seeds (no re-pick
  needed).
- Fixed on the way: `IsSpriteJuxtaposedWithShelf1` (petsensors.py) read `sp['rect']`, which fails
  for a PointSprite (StateBounceDock's +0x4B20 target, which the new goal choices reach while
  the petsprite fixtures are generated); it now takes the PointSprite's rect, as the JS (`sp.rect`)
  already did.
- Event slice: 'calico jumps onto the sink and drinks' no longer adds GoalSinkDrink by hand at
  tick 10 (the PORT test setup): the sink's event 0x11 adds it at tick 6 (drink 0x665 at tick 153,
  as before); the only petsprite case that changed. `npm test` 238/238.
- Event slice validation (on 3db3469): Python = JS tick for tick on Family_Room, Kitchen (warm tap
  clicked on at 5, off at 1200, on at 1800), Back_Yard (with butterflies) x Calico, Bulldog x
  seeds 1..3; Back_Yard with +0x941 (DistantDog 0xD) and Snow_Scene x 3 seeds; Beach x 5 seeds
  (the wave's 0xE); Family_Room with injected fear tokens (100 / 90 / 80) and loud noises (5
  seeds x 2 breeds): all match, 3000 ticks, fudgers on. `python tools/petsensors.py` adds the
  EmotionFear, EventLoudNoise and Kitchen routing checks.
- Goal choice, before / after the event slice: Family_Room and Back_Yard unchanged (no events
  reach those pets in a free run). Kitchen: every brain diverges at tick 6 (tick 1201 for Calico
  seed 3), where the 0x11 Filters draw; the Calicos start SinkDrink (3 of 3, 982 ticks), the
  Bulldogs never do in these runs. Beach: the wave's 0xE reached 3 of 10 brains (Calico seeds
  1, 2, 5) and changed what followed. Back_Yard + DistantDog / Snow_Scene: the 0xD events (124)
  are queued and handled but no Filter takes them, so nothing changes.
