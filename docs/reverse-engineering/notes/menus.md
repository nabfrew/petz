# The Petz menu's last commands, custom scenes, shell leftovers

`tools/petimport.py` = `faithful/petimport.js`; the cases are `tools/fixtures_menus.py` ("session: menus: ...").
[V] = read in the disassembly, [D] = decompiled only.

## Petz > Copy (25000 + index) [V]

DoCopyPetDialog 0x0047C850, from DoWMCommand 0x00474143 (25000 <= id < 26000; index >= count: nothing).
- GetSaveFileName: "Select Petz Destination", filter `Petz File (*.pet)`, `<name>.pet`, folder = the exe's,
  default extension pet, Flags 0x80E (asks before it replaces a file). One format only: the .pet file.
- `CopyFile("\Adopted Petz\<name>.pet", destination, FALSE)`: the file as last saved; a pet that is out is not
  saved first.
- Onto itself (`_stricmp` of the paths): WarnErr 0xD. The CopyFile fails: WarnErr 0x12 with `"%d = "` + FormatMessage.
- Into `\Adopted Petz\`: **not refused** (../shell.md said so) but asked: 0x34 Yes / No, flag "Warn About Making
  Pet" (g_DlgGlobals+0x170); shut off (-1), it copies without a word. No "done" box; the folder's watch then makes
  a new pet of the file.
- Elsewhere: 0x37 "You have successfully copied your Petz", with "Dogz 4" / "Catz 4".

WarnErr::WarningMessageWithShutoff 0x00471460 [V]: the check box counts on every button, No included; flag clear
-> -1; XApex::lastClearedError 0x006416CC = err on both ways.

## The watch on the folder: DirSpyTask::UpdateAdoptedPets 0x0048C180

(comparisons 0x0048C45E .. 0x0048C4C9 [V], the rest [D]; see the docstring of `update_adopted_pets`.) A file whose
session id or GUID belongs to a pet of another name is a copy: a new pet, new id, new GUID. One nobody has: a new pet
with its own id ("%s%d" from 2 when the name is taken). A pet without its file gets it written again. Then
g_DlgGlobals+0x168 -> message 0x862/1 -> warning 0x2F ("A file was unexpectedly ..."), but not right after the
game's own question 0x34 (lastClearedError == 0x34, set back to 0).
- [ORIG-BUG OB-290] Pet A copied over pet B's file: the new pet is also called B, both save into B.pet, B is lost.
- [ORIG-BUG OB-291] A mother put in with her child: the child's entry shows the mother's breed until the next start.
- Petz II files there: moved to `\Invalid Petz II Petz` or `\Petz Missing Breedz` (+0x169 / +0x16A, warnings 0x45 /
  0x44). oldpets.md.

## Imports: ImportAnyPetz 0x00541540(type, manual) [D]

| Command | Type | Searched for | Taken by |
|---|---|---|---|
| 20036 | 0 Dogz 1.0 | dogz.exe | ImportADog 0x00540820 |
| 20037 | 1 Catz 1.0 | *.cat | ImportACat 0x0053FE50 |
| 20038 | 2 Petz II | *.pet | ImportAPetzII 0x00540DA0 |
| 20039 | 3 Petz 3 | *.pet | ImportAPetz3 0x00541210 |

Pets out: box 7116. The user's name if there is none (DIALOG 189, 0x00480770 / 0x00480560). DIALOG 168: Auto Search (drives
C .. Z; 1134 skips network drives; DIALOG 169 meanwhile), Manual Search (GetOpenFileName) or Cancel; nothing found: 7110,
Yes = manual. Types 2 and 3 end with UpdateAdoptedPets and no 0x2F warning.

Petz 3 (ported): "Petz 3" files are the game's own format (version 0x0ACB0002), so files made with Copy come in this
way. CheckForValidV3Pet 0x00555FB0 gives 5 (breed missing) before -1 (bad file), so a file that is no pet at all is
usually reported as a missing breed (7174). DIALOG 192 asks; the file is copied into `\Adopted Petz\` ("%s%d.pet" from 1).

Petz II, Dogz 1.0 and Catz 1.0 (from the readers: no such file is at hand): ../oldpets.md.

## DIALOG 167 [V]

ImportConfirmDlgProc 0x00541E00: "Male / Female / Don't Know", none preset; OK without one: WarnErr 0x3D; Don't
Know: `(rand() >> 2) % 100 > 49` -> female; Esc -> male. It comes up while LoadInfo+0x314 & 0xC00: before the pet comes out
(0x0055EB68), before its Profile (0x00484109), after Pick A Pet (0x00483A45). It sets PetzInfo+0x5BBA0 and
AncestryInfo+0x31 and clears the bits. The bits are set only by FixUpVersionIIPetz, for a Petz II file the player
put into the folder himself (Petz II pets have no sex).

## The interface to the player's files

`ob.disk` {path: bytes}, the requests 'savefile' and 'openfile' (`to: 'disk'`), the event 'fileSaved', `files_changed`
/ `filesChanged`: the docstring of `tools/petimport.py`. The page: a download, and a file input. Auto Search
finds only what the page put into `ob.disk`, so in `faithful/index.html` it is the Manual Search that is of use.

## Custom scenes (Editor.env, 0x1000xxxx) [V by reading; tried with real 4.2 files]

`tools/userscene.py` = `faithful/userscene.js`. An Area_Editor in mode 0x16 (+0xA74) reads its file at every entry and forgets it
at every exit; between visits it keeps the loose toys and the Ledge objects.

The file (StreamIn 0x1000D860; numbers are dwords, "string" = length + characters, "memory" = 0x15AA7, size, bytes):

1. version 0x44000007 (4.2: 0x44000004), the copyright string; a byte, 2 strings, a byte (1: a memory, the preview), 2 strings, the scene's id
2. a byte (+0x984), a string (+0x9E0), the background's name, the scene's own surface, 2 bytes, the background layout (+0x98C)
3. the Horizon outline, then lists (count, items): Ledges, Mouseholes, Surface_Below, Surface_Above, Interactions, Paths
4. the 4 lists of timed sound names, their 4 rates, a byte (1: a memory, the background BMP)
5. "more", name, memory (a WAV) ... "done". The name has the folder before it, `\resource\playscene editor\` (STRING 8259, +0xC58;
   written at 0x1000D3B8); the lists have it without. 0x1000EC00 puts the folder before the name it plays and compares with strcmp.

PORT, a deliberate difference: the 4.00 exe refuses every version but its own; the port takes 4.2's too (../shell.md 3.5).

The real files: zeros after "done" up to a round size (800,000; 950,000), ledges of no height, drawn upwards or past the right edge, a
horizon that ends at 1022, a 1024 x 768 BMP with a colour table of its own, names with whole paths. `made_up_lab` in
`tools/fixtures_menus.py` has these.

An outline: count, points, a byte. A surface: footstep kind, hole kind (1 S, 2 D, 3 G), 2 bytes, bounce, footstep sound names.
An interaction: outline, colour, sounds, kind (0 on / off, 1 on while held, 2 plays once), a byte (1: rect, speed, names,
BMPs). A path: outline, speed, interval, mode (0 there, 1 back, 2 by turns, 3 random), names, animation speed, ping-pong byte,
transparent colour, BMPs.

Playing: clicks (0x1000BF90) play one of the sounds and switch the picture; "Playscene State_<name>_<id>_<n>" keeps the switches.
A switch restored at entry is drawn in the first frame's rect until it is clicked. Paths start after `rand() % (interval + 1)`
ms; at a window edge they come in from outside. Timed sounds: once a second, `rand() % rate == 0`, only with Play Environment
Sounds on. Outlines' ctor and dtor debug lines use two `rand()` each, whose numbers go nowhere; all draws here are plain
`rand() % N`, not `>> 2`. Every mouse goes into the first (off-window) lair at entry; GetHasMice = there is a mousehole.
The layouts: 0 scaled (proportions kept), 1 tiled, 2 centre, 3 bottom, 4 top, 5..8 the corners; the rest is colour 0xF8.

PORT / open: GetTickCount = tick x 30; sounds and BMPs not in the file, and JPEG backgrounds, are missing; the BMP must be 8-bit;
the Editor itself.  (PlayFootstep 0x1000EE60: `tools/footstep.py`.) A quit runs the ExitArea (quit.md): the switches set
in that visit are saved, and the next start is in the scene.

The page: a `.env` dropped on `faithful/index.html` is kept in the IndexedDB database "petz4 scenes" and found at the next start.

## Smaller things [V]

- Age words of the Profile: PetzText::GetText 0x00552DC0 (type 0 female, 1 male). LoadInfo+0x314 bit 3, or bits 0 and 4: the
  breed DLL's STRING 1100 / 1101 (PetzExtraDownloadInfo::Find 0x005525A0, once per breed), unless empty; else 7157 / 7158. Only
  the Bunny ("Baby-Bunny") and the Pig ("Piglet") have one.
- Dates are local: `localtime` in the Profile (0x004837C5), the family tree (0x004824D7), the day change (0x004545F7), the vet
  record (0x0056AB4E); GetLocalTime in the pledge (0x0047EECA). The port: `tz`(t), seconds ahead of UTC. With a `tz` the clock
  toys show the session's time too; without one 12:00, as before.
- Sprite_Adpt::InitAdpt 0x00558E60: InitHost(2, true, 1) at 0x005590F5 writes "Host Adpt 1000's OnceOnly" = the run mode; its
  RealFillOnce is Host's empty 0x00520580.
- General Options 1018 / 1019: the trial branch 0x0047B2EF is dead in this release (../shell.md 8.1).
- A test pet without a PetzInfo (`make_lnz_pet`) now has a new one's fields: its Profile crashed in both ports.
