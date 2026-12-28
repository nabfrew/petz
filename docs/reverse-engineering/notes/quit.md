# Quitting: PetzApp::Cleanup and Oberon::KillOberon

Port: `tools/oberon.py` wm_close / quit / kill_oberon = `faithful/oberon.js`; `tools/caseshelf.py` save_all /
kill_children = `faithful/caseshelf.js`; `tools/shellmenu.py` save_globals = `faithful/shellmenu.js`; the page's guard
`faithful/toyguard.js`.  Cases: `tools/fixtures_quit.py` ("session: quit:").  Static only: the original was not run.

## The way out

1. WM_CLOSE in DoWndProc 0x00472D90: refused while `g_CurrentArea+0x534` bit 5 is set (LoadInfo flag 32: a transition
   scene, "...Trn").  Else ShowWindow(0), +0x11 = 1, PostQuitMessage, DestroyWindow.
2. WM_QUERYENDSESSION / WM_ENDSESSION: neither DoWndProc nor Oberon::HandleWindozMessage 0x0054AAB0 (only 0x24 and
   0x111, the rest to the area) knows them.  A Windows shutdown ends the program without a save, as a crash.
3. A caught error in the window procedure (0x00471C75) or in WinMain (0x00471BE5) still reaches Cleanup: it does save.
4. PetzApp::Cleanup 0x00472560, if the start was complete (+0x0C == 2) and no screen saver:
   - CShlGlobals::SaveGlobals 0x004549E0: root path, program name, First Time Run (only with valid serial numbers,
     0x00454A21), Number Conceptions (+0x20), Time First Launched (+0x24), Number Times Run (+0x350); with +0x30 and +0x2C
     the options, Playpen Wallpaper, Last User Name, Last Run Mode, SavePetsLeftOut 0x00454CC0.  The options dialog
     (0x0047B19B) calls the same function, so it writes Pets in Playpen too.
   - PetzInfo::SaveAdoptedPets, DontSavePetsInPetSpriteDestructor 0x00475820, CSSvGlobals::SaveGlobals (not ported).
   - CDlgGlobals::SaveGlobals; g_ShlGlobals+0x2D = 1; ~PetModule 0x0056DEC0 -> KillOberon.
   The pets are written before the last ExitArea: what it does to them (ResetPet) is not in their files.
5. Oberon::KillOberon 0x00549AF0: the current area's ExitArea (vslot 0xFC) as when leaving it, without the
   FixShouldIBeDeleted that RunTransitions has; "Oberon's Area" = its name (0x00549B66) unless "Screen Saver"; the
   areas deleted from the first of the table on (0x0054B680): Crib, Family Room, Adoption Center, closets, Editor, the rest.
6. Host::~Host 0x0053CB20 with +0x2D set: SaveToyz(true) 0x0053DE60, then every child's destructor in the list's order.
   GetHostList leaves out sprites to be deleted (Match::ScreenAlpo 0x00545980).  The case is destroyed where it
   stands in its area's list (in the Crib in a session that never left the Adoption Center): ~Sprite_Case 0x0055C4C0 writes
   Case Size and Case Spot, its Host the shelf.  The order only matters for the numbered records (Carrot, Coal, Xmas Tree).
   ~AlpoSprite pushes event 0xB only with +0x2D clear (0x00520E33).

What the last ExitArea changes in the registry: a toy a pet holds is dropped (ResetPet 0x0051B6EB) and so is in the
area's list (the port lost it before); a custom scene's switch states; the props KillTempAlpo deletes; crab, shells,
western and beach toys go and are not in the list; the wagon shelves are deleted with +0x2D set (their toys die with
them).  Random draws at a quit: those of ExitArea only, and nothing keeps them.

"Oberon's Area" has one reader, InitOberon 0x00549150 (unknown name: Family Room).  With no adopted pet Init then asks for the
Adoption Center.  Started in the Adoption Center (no MoveCase) the case stays in the Crib until another area is entered.

## A crash (OB-300)

The original ends the same way.  InitFillOnce 0x0053CDE0 writes "Host %s's OnceOnly" to the registry
at the start; "ListSize" / "AlpoInfo" are written only by ~Host.  LoadToyz 0x0053DB60 only reads.
- Dead before any clean quit: every key is there, no list: rooms and shelf stay empty for good (another product mode
  fills a part; the Toy Closet still has every toy).
- Dead after a clean quit: the lists of that quit are still there and are loaded.  Coal and Xmas Trees read their records
  from "... IDCurrent Key" on, which the loads advance and only the destructors set back to 0: after a crash the numbers
  go on from where they were, so what they held may be lost.
The engine keeps this.  The page (PORT) keeps a snapshot of what the destructors would write now, every 1000 frames, when the page is
hidden and after a start, as the single localStorage item "petz4 guard", outside the registry.  A quit removes it, a start that
finds one applies it first.  During the start itself the item is the registry as it was, so a page that dies while loading leaves
nothing half made.  Not in it: the pets (their files, Pets in Playpen) and the area.  A toy that only lives for a visit
(crab, western toy), saveable, is in it and may be found lying there after a crash.

## Other hosts

- Sprite_Lair::InitLair 0x0057A040: InitHost(3, false, 0) at 0x0057A1FC, RealFillOnce empty.  Every caller gives it
  GetNewSessionID(1000): each lair its own id, the next one free (the original's registry has "Host Lair 1006's OnceOnly", 1007, 1012 to
  1019; an earlier version of this note said they all share 1000).  A
  custom scene's mouseholes (0x10004ADB) delete it at the exit (~Host in play).  Nobody else reads it.  Ported.
- The Wicker Basket (Sprite_Bask, Host vtable 0x005A3ED4: Host's own LoadToyz / SaveToyz): its toys are its own list.  Ported; before,
  toys in a basket were lost at a quit.
- Treat boxes, seed packets, the spray's mist, the Xmas boxes' items: +0x366A saveable = 0, so nothing to save.
- Holes (OB-301): the area's list keeps a hole as a "Hole" record, LoadToyz answers with MakeHoleHere (0x0053DD7B) and
  does not call the new hole's LoadToyz; InitHole 0x00578E60 does not either.  What is buried is written under
  "Host Hole 2000's AlpoInfo" (0x7D0: every hole the same) and never read.  The port does not write that list.
- A pet's Host (InitPetSprite) is empty by then: ResetPet.  Its OnceOnly key is not written by the port.
- SetHostCharacterInfo (Arabia 0x10001F30, Snow Scene 0x10004300, Circus 0x10004330, South Seas 0x10002780, Wild West
  0x10004460) writes 4 bytes, the PetzInfo pointer (pet+0x4B74); no travel DLL reads the key: a dead write.

## Open

- The Circus Cannon with a ball loaded at a quit (its Host's list, its MoveAlpoInside at the load) is not kept.
- "DownloadArea's AreaRect" (~DownloadArea 0x00528BF0, the window's place) and CSSvGlobals are not modelled.

## Fixture cases that moved, old against new

All from the frame of the restart on, all because InitOberon now enters the last area first.  Most of these sessions have no
adopted pet, so the first frame still goes to the Adoption Center; the last area has then been entered and left once.
- Gypsy Circus: the shelves...; toys9: the wagon shelves...: the shelves are made, saved, deleted and made again (one draw per toy; the second Short Stool's id).
- Goldfish Bowl and Treasure Chest; sceneleft: Wild West...: a visit's own toys (Purple Feather, Rattlesnake Tail) come and go once more; the list's order and
  the draws of the next visit follow.
- Toy Closet (with and without the banner): the list's order. case shelf, Paint Can, Carrot Seeds, coal: the mice's events of that one frame only.
- menus: a made-up Playscene Editor scene: starts in the meadow, before in the Family Room.
Every other quit case is unchanged: it was left in the Family Room.
banner: the tips bar off and on in General Options; menu bar: General Options...: only `reg`: OK writes Pets in Playpen (SaveGlobals whole).
