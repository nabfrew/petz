# The goal choice under emulation: Goal::Filter, the searches, GoalManager

Checks: `python tools/emu_tests.py filters finders goalpick` (../emulation.md): the original's code against both
twins. Harness: `tools/emu_filters.py`, `tools/emu_goalpick.py`, `tools/emu_filters.mjs`.

## 1. How it works

- Fake sprites (three pets, three toys, cursor, point, case) with private vtables. A pet method, sensor or random
  helper the body calls is a stub: it logs name and arguments, takes its draws from the shared `rand`, and
  returns a value chosen by the case, sprites included. The port runs with a mock pet that gives the same answers.
- Compared: weight, priority, both sprites, the three arguments, fields written, the calls in order with their
  arguments, the number of draws.
- The cases are searched for, not listed: a case that reaches a new block edge is kept and mutated; contexts, events,
  adjectives and thresholds come from the body's own immediates. The report names the instructions never reached.
- `goalpick` keeps GoalManager and the pet's own goal functions real and asks only Filter, Execute and Plan::Execute.
- NULL and g_EmptySprite are one value in the port; the cases where only NULL makes the difference are not compared.

## 2. Port bugs found (fixed in both twins)

| Where | What was wrong | What the player saw |
|---|---|---|
| GoalComfortPet's copy constructor 0x004D9080 | Clone 0x004AB546 registers a copy, and the copy constructor also sets the bytes +0x19 and +0x1B; the port had the plain constructor's | kittens, puppies and pets carrying one never comforted another pet |
| PetSprite::FindTossToy 0x00511640 | a stand-in, None. It is GenericFindToyMatch(adj 8 <= 0x28), then (<= 0x50) | a dog never started a tossing game with another pet by itself |
| Sprite_Danc::GetPPom 0x005763E0 | a stand-in, None. It returns the pom-pom, +0x3C70 | the pet played with the Yellow Cat Dancer's stick, not its pom-pom |
| GoalMate::Filter 0x004E0EA0 | g_CursorSprite+0x3CC4 (> 0x20D0 frames without a cursor movement) and PetzInfo+0x5BB8C (pregnant) read as 0 | pets mated though the female was pregnant, or with nobody at the mouse |
| GoalIdle::Filter 0x004DE730 | also wants an empty sp2 | nothing seen |

GOAL_BYTES of the other 108 goals equal what the constructors write.

## 3. Bugs of the original (kept)

- **OB-360** FierceInfant (28) is never chosen: its filter wants a carried dependent, its byte +0x19 refuses one.
- OB-361 ("no pet has a favourite toy") was wrong: 0x00643B0C is g_Oberon+0x4C, every sprite of the game, not the
  pets alone; the harness here had only pets in it.
- NULL dereferences, left out of the comparison: GroomCapturedSprite 0x004DD6DE, Nurse 0x004E2D6E, PutToBed 0x004E5604,
  SinkDrink 0x004E834B, Sleep 0x004E8D22, MatchRelationships 0x004EFAD8 (sp2 NULL). The port returns there.

## 4. Not covered

- 33 of the 109 Filters are `xor eax, eax`: nothing to compare.
- GreetPet (34) never gave a weight, not with `LONG=12` either: only its refusals were compared. All its instructions were
  reached; the weight is MCIFilter's 0x004EF5A0, compared through the other goals that call it. CatFight (11) and LookAtLover
  (53) gave none at `--n 1000`, but some at `FILTERS=2,11,34,53 LONG=12 ... --n 2000 --no-js` (Python only). FierceInfant (28) can't give one (OB-360). GoToSprite (35) is listed too, but its Filter is empty.
- Not reached instructions: mostly smart-pointer detaches and GetIsDogz fallbacks after adj 1 == 0; AffectionToCursor
  4D46FB-4D47BC is dead code. The report lists all of them.
- Python only: get_close_toy (its GetAllToys is a module function in JS).
- Not emulated: IsSpriteInContainer, IsSpriteInStrongContainer, MeetFoodFinickiness, GetHoleToDigUp,
  GetSpriteRelationship, MapTraitToRange, GetTraitValue2, and the above-horizon geometry. In the tests their answers are chosen.
- The climbable walls' test (Area vslot 0xA0) stays false: only Area_Playpen has them.
- `goalpick`: PrintOutGoals (a debug window) is a no-op; the entry before the registries' first is NULL, since the original dispatches
  goal -1 from there; a goal -1 that reaches AddGoal faults at 0x004B9059 and is left out.

## 5. Fixtures moved

- petsprite "bulldog and poodle mate, the heart is clicked away" (GoalMate). At its old seed 4 the heart no longer came at all, in
  main's fixture either: now seed 11 and 800 ticks, heart from 627, clicked at 697, gone at 699.
  `gen_petsprite_fixtures.py --only` now replaces the named cases in the file and keeps the others.
