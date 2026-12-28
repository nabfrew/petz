# Importing the older games' pets

Formats: ../oldpets.md. Bugs kept: OB-450 .. OB-459, OB-590.

## The check

`python tools/emu_tests.py oldpets [--n N]` (`tools/emu_oldpets.py`; JS side `old` / `oldreaders` in `tools/emu_family.mjs`; `SEED=n` the first case, `CASES=78,85` only these).
The original's code runs on made-up files on a disk in memory, with the 22 breed DLLs: LoadAdoptedPets, FixUpVersionIIPetz, UpdateAdoptedPets,
ImportAPetzII, ImportADog, ImportACat with CreatePet, as wholes; the answers to the dialogs come from the case. Compared after each step:
every LoadInfo and PetzInfo, the files in the three folders, the boxes with their texts, the rand state. Files: good ones, with
each checksum wrong, short, long (65000), of missing breeds, of other versions, with every translated name; .ini files with odd spacing, quotes, sections, numbers.
The colour readers, TranslateBreedName, the ramp and the name cleaner also run alone (1112 calls).

## Port bugs found on the way (fixed in both twins)

- A purebred's .pet had empty LNZ texts. The original writes its LNZ too (LnzInfo::StreamOut 0x005439C0, every pet that is alive).
  So a purebred is loaded from its own text from then on.
- PetzInfo+4 (set for a loaded pet on a new day) was ignored: LoadPetBiorhythms 0x0051AB40 then rolls the biorhythms again.
- A loaded pet kept the file's +4; LoadAnAdoptedPet clears it (0x00554B05).
- A pet that saves nothing (~PetSprite, +0x39AC & 0x200) still got its head shot and its save.
- "\r" in the warnings' texts was shown as two characters.

- OB-459's pet kept its file's values and was saved; the original makes it anew and does not save it (case 517; ids 1 to 99, a new kind of case).

Faults of the test itself, not of the port: the numbers given to GUIDs followed the order of the state's keys, which JS writes otherwise
(case 43: only the numbering, `canonical` in `tools/emu_family.py` now has one order); the files' times were left at 0 where the port has PetzInfo+0x48
(two files with one id: cases 3011, 4022). Run after these with the seeds 0 (--n 60), 500, 1000, 2000, 3000, 4000, 5000, 6000 (--n 40 each): 35624 values, none different.

- OB-459's pet in a playscene, when it is not adult and so does not crash (cases 78, 85, 150, 165): the port made it from its own coat seed (+0x4C).
  LoadLinezFileStuff 0x0051A940 asks GetMyAdoptedPetIndex 0x0051B3B0 at 0x0051A967; it is -1 (FixSessionID 0x00521190, called at 0x0052116B, has changed +0x3698),
  so the seed is +0x3E14 = 0 (0x0051A973) and ReallyLoadLinezFile draws one (0x0044B198); LoadPetzInfo 0x0051BA2E puts it in +0x4C. LnzInfo +0x5A75C and the two
  looks alleles' spread are that seed. `first_seed` = `firstSeed`. The Adoption Center (+0x274 == 0) had it right already (OB-452).

- One product installed, a .pet file that ends inside its header (case 40170): the original says nothing of it when the file before it is of the other product: OB-590.
  One LoadInfo for all files (made at 0x00554E0E / 0x0048C1C2 with the type -1); its type +0x310 is asked at 0x00553F36, before the failed read counts.
  `CASES` below 0 (`cut_case`, a fifth as many as the others in every run) are such files, cut at 0 to 0x31F.

- Run with --n 250, both twins: SEED 0, 10000, 20000, 30000 before OB-590 (none different), 40000 and 50000 with it (none different).

## Findings

- OB-459 is a crash a player could meet: a Petz II file with an id below 100 in the folder (with -1: only when it is put there during the game). With the Adoption Center on
  screen there is no crash: the pet becomes a new one but for its name, breed and biorhythms (found by a wider run, case 517; the port kept its old values), and its file
  stays a Petz II one until something else saves it (cases 13 and 49).
- LoadAdoptedPets leaves a file with a bad block where it is and says so; the next change in the folder moves it to `\Invalid Petz II Petz\`.
- FixUpVersionIIPetz sets the bits for DIALOG 167 after the pet has saved itself: a game that dies before the next save asks no more, and the drawn sex stays.
- Relative names (`Data\..`, `PTZFILES\..`) are looked up from the current directory, which the file dialog or the search has set to the picked file's folder.

## Smaller things done with it

- `doorstate`: the cases left out were the original's own crash: the carried pet's id +0x4904 is in no list, FindPetById gives NULL, read at
  0x004A17F7, 0x004A31A3, 0x004A32DB, 0x0053048B (OB-38). Now compared up to there. In StatePreExitPetDoor and StateExitPetDoor both ports fail at the same place, in EnterBackyard they go on.
  One more kind was the test's (its g_EmptySprite has no vslot 0x77C). ResetPet 0x0051B5F0 is in the same group.
- `family`: files copied by hand (equal ids and GUIDs: FixUpGuids 0x00554BA0) and a birth with the father out.

## In the page (headless Edge, made-up files)

Petz > Import of a good, a spoilt and a breedless Petz II file, of Dogz 1.0 (dogz.ini and saved.lnz) and of a Catz 1.0 .cat, each to its last box;
the pets in the Adopted Petz store after Quit. A Petz II file put into that store: made a pet at the start, DIALOG 167 before its Profile; one
without its breed: the box, and the file in the store `Petz Missing Breedz`.

## Not covered, or assumed

- No real file of any of the three games has been read.
- Files whose version is neither 0x4D3 nor Petz 4's, in the game's folder: the original reads them as Petz 4 files with any counts; not run.
- UuidCreate, QueryPerformanceCounter and the file times are stand-ins (PORT); FixUpGuids is compared with the file's time equal to PetzInfo+0x48.
- OB-459's crash path itself: what the port does then (a new pet's values, no more adult tests) is made up. The pet that stays a Petz II file and is taken out later
  (its sprite gets another id each time) is only run as far as the next change in the folder, not in a playscene.
- A Petz 4 file with an id below 100 other than -1 would meet the same test (FixSessionID) each time the pet comes out; not looked into.
- After OB-459's crash the port goes on; nothing to compare with. OB-455's endless loop: the port ends the reading.
- The drive search (PetzFindFiles) is `ob.disk` in sorted order; DIALOG 169 (its progress) does not come up, and 178 is an event.
- FormatMessage's texts in WarnErr 0x12 are fixed English ones.
