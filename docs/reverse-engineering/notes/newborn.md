# Births, newborns, mothering and growing up

Port: `tools/born.py` / `faithful/born.js` (line for line), session fixtures `tools/fixtures_born.py`. Everything below was read in the disassembly (`tools/x86dis.py`);
the decompiler was only a reading aid.

## 1. The birth

`InitPetSprite_LearnAboutSelf`'s family branch (0x0054DDD1 .. 0x0054E26E) runs inside vslot
0x444 InitPetSprite, for a female (`PetzInfo+0x5BBA0`) only, before `Oberon::AddAlpo` /
`MoveAlpoToHere` (0x0054DEFC). No rand() draws of its own (MapTraitToRange draws none).

* Pregnant (`+0x5BB8C`, the zygote): `PetzInfo+4` (a new day) -> biorhythm 2 += 400 /
  MapTraitToRange(0xF, 0x32, 0x19), biorhythm 0 += 250 / MapTraitToRange(0, 0x32, 0x19) (C
  divisions). `IsOffspringDue` 0x0051BB60 (whole days since `+0x5BB94` >= 2) -> `DeliverOffspring`;
  newborn `+0x491C = 0`; her biorhythm 0 -= 0x14, 2 -= 0x32; the link; her CreateHeadShot(0xF3).
* `PetSprite::DeliverOffspring` 0x0051BBA0:
  1. FindLoadInfo in s_DownloadedPetz by the offspring ancestry's breed (`+0xC`) -> a copy of the
     LoadInfo (its `+2` is the breed's default pet name: "Jester" for the Calico). None: error 6.
  2. DLLNew -> the PetSprite ctor: **draw 1** (PetzInternals::Init percentChance(5)).
  3. The newborn PetzInfo: genome `+0x5BB88` = her `+0x5BB8C`, ancestry `+0x5BBA4` = her
     `+0x5BB90`, LnzInfo::StreamIn(her `+0x5BB9C`), `+0x4C` = her LnzInfo `+0x5A75C`; her
     `+0x5BB8C` / `+0x5BB90` / `+0x5BB9C` / `+0x5BB94` cleared; `+0x5BB80` =
     Genome::CreateSpriteAttitudes, `+0x5BB84` = CreateBehaviorAttitudes (**the Combine draws**).
  4. The ancestry's GUID `+0x1C` (made by Mate, 0x0051C4B5) -> LoadInfo `+0x320`; `+0` = GetNewSessionID(3000); the
     name from n = 2: `"\Adopted Petz\%s%d.pet"` exists -> n + 1; `"%s%d"` _stricmp-equal to an
     adopted pet's LoadInfo `+2` -> n + 1 (both tested again) -> LoadInfo `+2`, SetName,
     SetAdopter(g_ShlGlobals+0x240), ancestry `+0x14` = time(NULL).
  5. `+0x5BBA2` = 1 (dependent); the LoadInfo and PetzInfo appended to s_AdoptedPet*.
  6. InitNewPetSprite(0x32) (**its draws**, tools/petinit.py), then InitPetSprite(LoadInfo, 0) on
     the loading path (**draws**: percentChance(5), GetHaulToPoint 2, the LoadScripts draws; no
     genome: `+0x4C` is the seed, nonzero).
  7. `+0x5BBA0` = her `+0x5BB98` (the offspring's sex); `+0x3EA5` = 1; her `+0x5BB98` = 0, her
     `+0x4C` = Linez::GetRandSeed; her `+0x5BBF4` XTSmartPtr (`+0x5BC00`) = the newborn's PetzInfo;
     UpdatePetsStuff; the newborn's CreateHeadShot(0xF3); VoiceRec_RebuildPetNames;
     GetMyAdoptedPetIndex(1); g_NoSaveRetryDialog ? CommandList::Push(0xA, i) : PostMessage(0x864).
* The link: her `+0x4904` = the baby's `+0x3698`, the baby's `+0x4906` = hers;
  g_ShlGlobals+0x30 and `+0x274` -> `PetSprite::CarryBaby` 0x0051DDF0 (the baby's draw point at
  her MapFromUBall(3) ball, IsSafeToAttachSprite(0x1E), AttachSprite(.., cat 0x24 / dog 0x36),
  SetPetIAmCarrying 0x00490440).
* `DoBirthDialog` 0x00481800 (WM_USER 0x864, shell request 10): DIALOG 188 (proc 0x00480E80;
  strings 0x1BF0..0x1BF4, female -> text 3 else 2): the pet's name and yours; ValidateNewPetName
  excludes the newborn's own index; StripTrailingBlanksAndNonLegalChars of yours (empty ->
  WarnErr 0x1C). SetName runs **also after Cancel** (whatever g_DlgPetName holds: the bug is
  kept). The pet out with that id gets `+0x491B = 0`, `+0x491C = 1`: the pet door lets it out.

A dependent is never saved to a file of its own (SaveAdoptedPets skips `+0x5BBA2`): its PetzInfo
rides in the mother's ('r' block, `dependent_pet`). LoadAdoptedPets (0x00555170 ..) appends an
entry for it: the mother's LoadInfo with `+0x320` = the baby ancestry's GUID, `+0` = -1, the name
and breed from the ancestry.

## 2. Coming out with its mother, growing up

Not pregnant, `+0x5BC00` set: the s_AdoptedPetLoadInfo entry whose `+0x320` UuidEquals the baby
ancestry's GUID (none: the index is the count, sic); DLLNew (ctor draw), its PetzInfo replaced by
the adopted one, `+0x491C = 0`, InitPetSprite (draws), CreateHeadShot. Age (biorhythm 8) >=
GetJuvenileAge (12): grown up -- baby `+0x3EA5 = 0`, `+0x491C = 0`; her `+0x5BC00` = NULL,
`+0x4904 = -1`; baby `+0x5BBA2 = 0`; UpdatePetsStuff; her CreateHeadShot; 0x865
(DoGrowingUpDialog); `g_Case` vslot 0x2EC `FixIconList(her, baby)`; her SetShouldIBeDeleted(1);
then `jmp 0x0054DEFC`: AddAlpo / MoveAlpoToHere **on her** -- she leaves the Crib again with
`+0x1C8` set and is freed by Oberon::FixShouldIBeDeleted, which scans every AddAlpo'd sprite
(g_Oberon+0x4C), not just the Crib. Under age: baby `+0x3EA5 = 1`, `+0x491C = 1`, the link
(no head shot), CarryBaby.

`Sprite_Case::LoadPetz` stores DLLNew's pet in the slot's XTSmartPtr **before** InitPetSprite
(0x0055EC79), so FixIconList re-points the slot to the baby; the was-out
PushLayeredUAction(0x265, 1, 2) at 0x0055ED76 re-reads the slot, so it goes to the baby.

`DoGrowingUpDialog` 0x00480BC0: DIALOG 186, or 187 when another adopted pet has the same name (a
new name, validated excluding its index); SetName also after Cancel; SaveAnAdoptedPet(.., true);
the pet out: `+0x491B = 0`, `+0x491C = 1`.

Age stages (PetzInfo): newborn 0..5 (0x00556B60), infant 6..11 (0x00556BA0), juvenile from 12;
GetIsAdult 0x00556C80 draws one rand() between 12 and 29 (sic: older is less adult).

## 3. Mothering and the newborn's goals

| goal | Execute | plan | draws |
|---|---|---|---|
| 0x3B Mothering | 0x004E1430 | 0x37 PlanMothering 0x004FDCB0 | a28 = crand(100) < 50 ? 0 : -2 |
| 0x3C MotheringGroom | 0x004E17B0 | 0x37 (a28 -2, a2c 0x1B1) | none |
| 0x43 Nurse | 0x004E2E40 | 0x3F PlanNurse 0x004FF3C0 | none (active priority < 100 -> 100) |
| 0x40 NewbornWriggle | 0x004E2750 | 0x36 Metascript / 0x3C PlanNewbornCrawl 0x004FEA50 | age > 0: crand(100) < 2 age, then crand(100) < 25 |
| 0x3F Nesting | 0x004E2260 | 0x61 / 0x51 / 0x52 by `+0x3C` | 0x52: crand(100) < 0x46 |
| 2 AdultAndChildTogether | 0x004D4270 | StandardFaceToFaceGoalLogic, priority 0x4B | rand2(1, 5), cats: PickFrom3 |

Mothering, MotheringGroom, Nurse: status 3 or 4 -> 5, others stay (loops.md). The plans' step-by-step bodies and their draws are in the tools/born.py docstrings.
PlanNurse adds GoalNurse to the baby (sp2) with the active priority; the baby's half (8.0 ..)
crawls (CrawlToSprite1 -> StateNewbornCrawl, not ported) and suckles.

`StateHeld` (0x004A4040) for a newborn: carried (`+0x3EE8`) and the carrier's `+0x3310` !=
MapFromUBall(3) -> PushUAction(0x75), else 0x77 (0x004A434A); its enableSwing follows the
carrier when carried, else the cursor (0x004A43A6).

## Findings

* tools/petbrain.py's `newborn` / `infant` were constants (False); the original calls vslots
  0x45C / 0x460 (the age). born.py makes them the age (no draw); `adult` stays a constant though
  GetIsAdult draws for ages 12..29 (goalexec 1117 / 2004 read `b.adult`).
* PetzInfo `+0x5BBA2` is the dependent flag: set at the birth, cleared when grown up (not "cleared
  at adoption").
* tools/petsensors.py event 0x13 (DefendMe) read the other pet's GoalToken where the original
  calls vslot 0x904 GetActiveGoal (the registry Goal, `+0x17`); fixed in py and js.
* breeding.py's docstring names InitPetSprite_LearnAboutSelf 0x0054DBB0; labels.csv has it at
  0x0054DBB3 (a block inside InitPetSprite 0x0054CF90).

## Not ported (TBD)

* LnzInfo::Mate's looks (breed vslots 0x474 / 0x478, DoLnzMate 0x00465030): ported since
  (genetics.md).
* UpdateLinezFileStuff's growth: ported since (growth.md).
* StateHeld's carried rect (0x004A4FC9) and its other baby branches (`+0x3EF8` on enter, "carrying
  a baby" at a script end), so a carried baby stays where it was put; AttachSprite following.
* Goals 0xA CarryPet (plan 0xA 0x004F2B20), 0x1C FierceInfant (plan 0x1D 0x004F7670), 0x4B PutToBed
  (plan 0x47 0x005025E0), 0x63 SuckleSprite (plan 0x5F 0x005089F0), plan 0x52 SleepTogether
  0x00505630; states 5 StateNewbornCrawl 0x004C4720, 0x16 StateCarryPetDock 0x00498010, 0x43 /
  0x44 (suckling).
* XGUID_Create: PORT, a hash (no draw).
* Oberon::FixShouldIBeDeleted's `+0x4904` partner lookup (0x0054A700).
