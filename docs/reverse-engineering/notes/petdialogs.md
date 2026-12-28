# Pet dialogs: Spay/Neuter, Family Tree, the Profile's pet menu, owner-drawn pet menus

Code: `tools/petdialogs.py` = `faithful/petdialogs.js`; page side `faithful/petmenus.js` (canvas menu, tree window) and
`faithful/dialogs.js` (DIALOG 183, 184, 185). Bugs: OB-241, OB-242, OB-243.
Everything below was read in the disassembly; nothing was run in the original or emulated.

## Spay/Neuter: DoSpayPetDialog 0x0047D0C0 (WM_COMMAND 29500..30499)
- Pregnant (PetzInfo+0x5BB8C): warning 0x3B. Already done (+0x5BBA1): warning 0x3C with STRING 7148 / 7149.
- Then, if `shl+0x4D8 == 0`, DIALOG 184 and DIALOG 185. "No" in either stops. Yes twice: `+0x5BBA1 = 1`.
- Nothing is written to disk here: the flag reaches the .pet with the next save (pet put away, quit).

## Profile (DIALOG 183), buttons 1186 and 1187
- 1186 Pick A Pet (ProfilePickPet 0x00481D30): every adopted pet, dependents too, none greyed. A pick runs
  WM_INITDIALOG again for the new pet, so the match code draws rand() four more times. Changed comments are kept
  per pet and all written on OK, none on Cancel. An open tree window is destroyed first.
- 1187 Family Tree: a popup with ids 22000 + i: "No Family History" (greyed) for a pet with one generation, else
  " 2 Generations" up to min(AncestryInfo+0x2C, 8). These ids are not a rename (../shell.md said so before).

## Family Tree window: DoFamilyTree 0x00482C80, TreeWndProc 0x00482670
- Generations shown = min(+0x2C, asked). Size: width gens * 209 - 21, height 2^(gens-1) * 2 * c_HalfGenY + 120.
- A node whose GUID equals an adopted pet's (LoadInfo+0x320) shows that pet's current name, GetBreedText and
  portrait; any other shows its record's name, breed and adopter with "No Picture Available" (BITMAP 509).
  An empty name or adopter prints "(null)": the pointer is NULL.
- Date: born (+0x14), else adopted (+0x18). Pink frame for females, blue for males; mother above, father below.
- Scrolling: a line is 3 px, a page the client area. The position is stored in "Family Tree Position" on closing.
- OB-241: only the first WM_SIZE sets the scroll position; later ones change the ranges only.
- OB-242: a mixed ancestor that is no longer adopted shows its primary breed, not "Mixed Breed".

## Owner-drawn menu items 3000..3999: DoWMMeasureItem 0x00476B10, DoWMDrawItem 0x00476DE0
- Icon (PetzIcons::GetIcon 0x00552CE0): BITMAP 504 dog, 505 cat, or the breed DLL's own 1050 (Bunny, Pig).
- dwItemData: 4 = an adopted pet (draw the ground), +2 female (pink, else blue), +1 runaway (BITMAP 507 in red
  over the selected item). The Adoption Center's items have 0: no ground; the picture is the breed's own bitmap.
- Only the selected item is tall and shows its picture. Greyed and selected: every other pixel black.
- A greyed item (MFS 3) beeps when clicked and the menu stays: the case menu's pet already out.
- OB-243: the selected item is measured without the margin of 10.
- The Adoption Center bitmaps' 0xFD ground becomes 0xF3 (XRemapDibColor): the highlight colour.

## Fields behind them
- AncestryInfo+0x2C (generations), the flags (purebred, female), breed and GUID were not set by the port for new
  pets. InitPetSprite 0x0054CF90 gives 1 generation, purebred; a child has max(parents) + 1.
  `breeding.new_ancestry` now does this; name, adopter and time go in when the record is read or saved.
- GetBreedText 0x00556AF0: "Mixed Breed" (STRING 7173) for a mixed pet, else the breed. Used by the menus and
  dialogs 161, 162 and 180.
- FixUpGuids 0x00554BA0: two loaded pets with one GUID: the later one (+0x9BC) gets a new GUID, also in its
  baby's record of the mother.

## PORT
- GUIDs are hashes (no rand() draw). Dates: local time (Oberon `tz`). A missing father is left out (the original reads NULL).
- `petmodule.repair_ancestry` completes .pet files written by earlier versions of the port.
- Menu metrics (19 / 13 / 13), the System font's height 16, the colours and the window frame are Windows 98
  standard-scheme stand-ins. A menu taller than the page scrolls.
- DIALOG 167 (imported pet) does not occur: imports are not ported.
- LoadAdoptedPets' tie-break for duplicate session ids: pets3.md §3.
