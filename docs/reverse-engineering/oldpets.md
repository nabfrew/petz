# Pets of the older games

What Petz 4 reads of Petz II, Dogz 1.0 and Catz 1.0. No old file is at hand: everything here is what Petz 4's readers
accept, from the disassembly, checked by running the original's code on made-up files (`tools/emu_oldpets.py`,
`python tools/emu_tests.py oldpets`). What the old games themselves wrote into the fields nobody reads is not known.
Code: `tools/oldpets.py` = `faithful/oldpets.js`; `make_v2` builds a Petz II file. How it was checked: notes/oldpets.md.

## 1. A Petz II .pet file

| Offset | Size | What |
|---|---|---|
| 0 | 0x320 | LoadInfo as in Petz 4's files (session id +0, name +4, breed +0x104, path +0x204, type +0x310: 1 dog, 0 cat, flags +0x314), but the version +0x318 is 0x4D3 and **no GUID follows** |
| 0x31C | 2 | sum of the LoadInfo's bytes, this word taken as 0 |
| 0x31E | 2 | sum of the block's bytes |
| 0x320 | 0x81C4 | the block |
| 0x84E4 | | the picture: an XDib (a length, that many bytes); missing or bad: no picture |

The block (LoadAV2Pet 0x005563C0):

| Offset | What | Petz 4's PetzInfo |
|---|---|---|
| 0 | 19 dwords: a flag, 5 numbers, the neglect limit, +0x20, +0x24, the runaway limit, a flag, 7 times, the coat's seed | +4 .. +0x4C in the same order (+0x20 is not kept in a Petz 4 file) |
| 0x4C | 200 attitudes of 0x1C bytes | **lost** (OB-451) |
| 0x450C | the tricks, 300 bytes each (15 rows of 5 dwords) | rows 0x14, 0x15, 0x16, 0x17, 0xF, 0xE, 0x11, 0x10 become tricks 0 .. 7 |
| 0x7C98 | 6 biorhythms; 3 more at 0x7CD0 | 0 .. 8, each cut to 0 .. 100; the last, the age, + 12 |
| 0x7CDC | 14 dwords | +0x5BC04: only the mark "a Petz II pet, still to be fixed up" |
| 0x7D14 | dword | +0x9BC |

The sex (`(rand() >> 2) % 100 < 50` -> female) and the number +0x5BBBC are drawn, in this order. The adopter is this game's user. The
breed's name may be in English, German, French or Italian (TranslateBreedName 0x0053EEF0, table 0x0062E8D8); it must
then be the exact name of an installed breed.

**Fixing up** (FixUpVersionIIPetz 0x005568B0): a Petz II pet has no genome, no attitudes and no sex. Each is made
once behind the scenes (InitPetSprite on its PetzInfo, a new head shot). LoadInfo+0x314 bit 0x400 male, 0x800 female: that is
its sex, the bits go. With neither, both are set, and DIALOG 167 asks when the pet is first wanted. Run at the end of the start-up (the
pet saves itself) and by UpdateAdoptedPets (it does not: its file has no LNZ text until its next save).

**Ways in**
- A file in `\Adopted Petz\` at the start (LoadAPet 0x00553D90): breed missing -> moved to `\Petz Missing Breedz\`, warning
  0x44; block's sum wrong -> WarnErr 9, the file stays.
- A file put there during the game (UpdateAdoptedPets 0x0048C180): CheckForValidV2Pet 0x00555C90 first: bad -> moved to
  `\Invalid Petz II Petz\`, warning 0x45; breed missing -> as above, 0x44.
- Petz > Import > Petz II (ImportAPetzII 0x00540DA0): boxes 7167 (no Petz II file), 7174 (its breed is missing), 7168 (the
  other product's); DIALOG 171 asks the sex; the file is copied with the bit set, "%s%d.pet" from 1. 65000 bytes or more:
  WarnErr 0x12 (OB-453).

## 2. Dogz 1.0 (ImportADog 0x00540820)

Searched for: `dogz.exe`; read: `dogz.ini` beside it, section `[Dogz]`: `Pet Name`, `age` (default 1), `Your Pet` = a path ending in one of

| Dogz 1.0 | Petz 4 | Catz 1.0 | Petz 4 |
|---|---|---|---|
| bigdog.lnz | Great Dane | Aclown.lnz | Calico |
| Bulldog.lnz | Bulldog | Ahunter.lnz | B+W Shorthair |
| Chiua.lnz | Chihuahua | Apersian.lnz | Persian |
| Scotty.lnz | Scottie | Asiamese.lnz | Siamese |
| Terrier.lnz | Mutt | Ascaredy.lnz | Orange Shorthair |

No name, or another file: 7104. The coat: `saved.lnz` in the same folder (sections `[256 Eyelid Color]`: one number;
`[256 Ball Color]`: 0x43 lines starting with a number, 0x41 used) against the breed's own `Data\<breed>.lnz`: what is
the same is "not coloured". Neither file is needed.

## 3. Catz 1.0 (ImportACat 0x0053FE50)

Searched for: `*.cat`, an .ini file, section `[Catz]`: `petName`, `Age1` (default 1), `Cat1` = the path (table above), `saved Cat 256
color` = 0x43 numbers on one line, `saved Cat 256 eyelid color`. The breed's own colours: `PTZFILES\CAT\RESOURCE\<breed>.lnz`. No name or
breed: 7105.

## 4. What is built (CreatePet 0x00542310)

DIALOG 171 (sex; Cancel: nothing). Age 12 + the old years, 1 .. 99. The name loses trailing blanks and `\ / : * ? < > | "` (box 7118); taken: DIALOG
170 asks for another until it is free (that one is not cleaned). Hourglass 0x00542577, DIALOG 178 "Please wait". The breed is not installed: 7113.
Then a new pet of the breed, made and saved like an adopted one; 7101 (dog) / 7102 (cat).

The coat: each colour becomes the start of a colour ramp (ramp tables 0x0059E148 Catz, 0x0059E158 Dogz) and is put into
the pet's saved colours, where Petz 4 never shows it (OB-457). So an imported Dogz or Catz 1.0 pet has the breed's ordinary look.

.ini files are read by GetPrivateProfileString / Int. PORT: as Windows 11's kernel32 does it (tried out); Windows 9x may differ
in odd files; no UTF-16.

## 5. In the browser

Petz > Import opens the file dialog. PORT: for Dogz 1.0 pick `dogz.ini` (and `saved.lnz`, `Data\*.lnz`) instead of
`dogz.exe`: a page cannot look beside a file. Auto Search looks through the files given to the page. The two folders for files moved
away are IndexedDB stores of the same names; nothing reads them.
