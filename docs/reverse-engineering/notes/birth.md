# Whole pets from mating to birth

`tools/emu_birth.py` (+ `.mjs`; group `birthlive` of `tools/emu_tests.py`): two pets out of their own `.pet` files live in a scene of the original and of
both ports. Nothing between their parts is replaced. After every tick: rand() state, rect, state, goals, plan steps, script machine, balls, fudgers,
biorhythms, emotions, associations, clothes, the heart, pushes, sounds; at the end the `.pet` files, the adopted list's names and the pets' own names.

    python tools/emu_birth.py Catz/Calico Catz/Tabby --ticks 1600 --js     the mating (seed 1: tick 1352, the heart's Enter 1423)
    python tools/emu_birth.py --pregnant | --birth | --baby AGE  [--seed0 N --n N --ticks N --js --trace]

The lives: two adults at stage 4 of their courtship; the mother a day after the mating; two days after (DeliverOffspring, the birth dialog); she and
the baby at a given age; age 12 (the growing-up dialog, once with
its name taken: DIALOG 187). Reached by the pets themselves: Mothering 0x3B, MotheringGroom 0x3C, NewbornWriggle 0x40, Nurse 0x43.
Nesting 0x3F is never reached: its Filter 0x004E1D90 looks for a bed in an empty list (OB-14), so it needs one passed in.

## Fixed in the port
- PetSprite::Mate's conception time +0x5BB94 (0x0051C3F4) came from the machine's clock, IsOffspringDue's from the session's.
- The conception's sound, PlaySoundIndex(3) of the cursor (0x004C72C5), was logged but not played.
- The mother's AddAlpo (0x0054DF02) comes after the baby's InitPetSprite: the baby is before her in g_PetSpriteList.
- The name of DoBirthDialog (0x00481909..0x00481938), DoGrowingUpDialog (0x00480CF0..0x00480D28) and DeliverOffspring (0x0051BEB0) is a strcpy: the
  original's list holds `Kit\0body2` after "Homebody2". The dialogs write the list's LoadInfo only; the live pet's own (+0x369A) keeps the old name,
  and the case's label shows that one (0x0055F348): OB-510.
- A baby loaded from a file and renamed by the growing-up dialog (187, its name taken): AncestryInfo::SetName (0x00480CEB) changes the name only. The
  Python port crashed for want of the adopter, the port emptied adopter and time.

## The Adoption Center has no case, g_Case_ptr is still set
`run.case` is None there; the original's pointer never is, only IsShelfHere0 is false. `spritesearch.the_case` / `theCase` gives the session's case.
- StateEnterPetDoor 0x004A3BA9..0x004A3C50 pushes g_Case unasked: a pet at the locked door of the Adoption Center crashed the port (reproduced, gone).
- HandlePetting 0x004BC03E: g_Adpt's rect when g_ShlGlobals+0x274 == 0, else g_Case's. The port always took the case's.
- The other unguarded reads (PlanHideBehindSprite, PlanBounceOffShelf 0x3C, PlanNaughtyMakeAMess status 0, StateSwatting) go through the same pointer.
  From the disassembly; not run against the original in the Adoption Center.

## The harness
- Not compared: +0x4B58 on a tick where LnzInfo::Mate's temporary pets go (only PrintOutGoals reads it), event 0xB of those pets, the value of
  PetzInfo+0x9BC (QueryPerformanceCounter), +0x5BC00 (a pointer against an id).
- Replaced: windows and fonts (DialogBoxParamA gives the answer, not the dialog's proc; AdoptFonts::Init), the placeholder case's FixIconList.
- A pet coming out with a baby is put in place by hand (CarryBaby called again): the pet door is not part of these lives.
