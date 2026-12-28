# The areas inside Petz 4.exe: Playpen, Desktop, screen saver

Port: `tools/exeareas.py` = `faithful/exeareas.js` (the areas, Petz 4.scr's own side; faithful/areahooks.js the defaults),
`tools/goalssv.py` = `faithful/goalssv.js` (goals and plans met only here), `faithful/index.html`, `faithful/dialogs.js`.

## What they have in common
They derive from `Area` / `Area_Transitory`, not from DownloadArea: no DLL, playscene, SRF map, ledges, lairs or mice.
Surface 0 and horizon 0 everywhere, `DoPhysics` = `AlpoSprite::Do2DPhysics` (a flat field, four walls, no gravity).
Oberon makes them in InitOberon (0x005495A4 on): Screen Saver, Fullscreen, Playpen, in that order, before the areas of
the DLLs are gone to.

| | Playpen | Desktop ("Fullscreen") | Screen Saver |
|---|---|---|---|
| GetShlMode (shl+0x274) | 2 | 3 | 4 |
| background | the wallpaper shl+0x388 | a copy of the screen | colour 0xF4, or the wallpaper (SSV +9) |
| case, pets come along | yes | yes | no: pets by CheckForPetToComeOut |
| walls can be climbed | yes (0x0052B3D0) | no | no |
| menu bar, window frame | yes | no | no; the pointer hidden |
| area kept as "Oberon's Area" | yes | yes | no |

Nothing writes shl+0x274 = 5; the code that asks for it (sound with "Only Sound in Front", PrepareDrawFrame) belongs to
a mode that is not in this build.

## Playpen
- Its window can be resized; the rect and two flags (minimized, maximized) are "Playpen's AreaRect" (0x14 bytes, read by
  RealInitArea 0x0052B4C0, written by the destructor 0x0052B420). See "Sizes".
- Climbing (goal 0x11, plan 0x12 PlanClimbWall 0x004F4EA0): the only area where it, JumpToCeiling 0x2D and
  TryToTargetAnEdge6's edges 1, 2, 5 can happen.
- PORT: the page fetches the wallpaper ahead (at the start and at General Options' OK): the original reads it on the spot.

## Desktop
- RealGoToArea 0x0052AFE0: photo dialog closed, popup window, all windows redrawn (200 ms), `XStage::FillStage(3)` copies
  the screen into the save port, then Area's; event 0x32 to every pet (KillTempAlpo / HandleWindozMessage as in
  tools/exeareas.py). Another program in front (WM_ACTIVATEAPP 0) minimises it; back again, the picture is taken anew.
- "Startup in Desktop Mode" (shl+0x387) starts there. No menu: the case's map button or Ctrl+letter leaves it.
- Outside interface: `ob.desktop_picture()` / `ob.desktopPicture()` -> W x H palette indices. PORT: none given, the
  colour 0xF4 (`DESKTOP_FILL`); the page shows the stage over the whole browser window.
- [ORIG-BUG OB-460] a stacked sprite drawn into the save port is never taken out again.

## Sizes
- Every window's size ends in SetShlRect 0x00453CE0: g_ShlGlobals+0x2AC = (0, 0) to it, the playpen rect of all goals, physics and
  clipping. An ordinary area's is its picture's 1024 x 768 (Area::GetMaxWindowSize 0x00527920); the Playpen's any size up to the
  work area (0x0052B6E0); the Desktop's the work area +0x29C (Area_Transitory::SetUpMyWindow 0x0052AE80); the screen saver's
  **the whole screen** +0x288 (its own SetUpMyWindow 0x0052BCC0), and at its end the rect before (+0x6AC, 0x0052C850).
- Resized by the user: PetzApp::DoWM_SIZE 0x004751A0: SetShlRect, +0x29 = minimised, FixSpritesOffscreen unless minimised.
- Port: `set_desktop` / `setDesktop` (or `desktop` at the session's start), `resize_playpen` / `resizePlaypen`; tools/scene.py W, H are
  the window's now. Without them all is 1024 x 768 as before. The page gives the browser's window (at least 1024 x 768, at
  most about 1920 x 1200, scaled to fit), and the Playpen has a corner to drag. "Playpen's AreaRect" is only written once it was
  resized, as [0, 0, width, height]: no place, no flags (PORT: there is no window to put anywhere).
- Not ported: PetzApp::DoWM_DISPLAYCHANGE 0x00474FC0 (another screen mode while the game runs). It sets the screen's bottom to its old
  *bottom* + the new height (0x294 += h, not 0x28C + h), so a saver started later is that much too high. The page takes a new
  size as if the game had been started with it, and only outside the Desktop and the saver.

## Screen saver
- Two programs. **Petz 4.scr** is what Windows starts; it has the options, the Slide Show and the idle side. **The game**
  has the Showcase, an area. File > Activate (0x0052C130) starts the SCR with `/s`, which finds the running game and
  posts 0x857 (DoWM_USER_SSVACTIVATE 0x0052C000).
- No idle timer in either program: Windows'. So the port has none, and only the menu starts it.
- Start of the SCR (0x004012EF): mode 0 Showcase, 1 Slide Show, 2 one of them by its own `rand()` (srand(time)). Showcase
  without a pet that may come ("SSV Num Adopted" 0): the Slide Show with DIALOG 10067, moved every 10 s.
- "SSV Num Adopted" = SetNumAdoptedPetz 0x004550E0: adopted pets less 2 per baby (it and its mother), less 1 per expecting one.
- RealGoToArea 0x0052C6D0: pointer hidden (not with "Debug Screen Saver"), its place kept, password read, stage filled,
  then shl+0x2B = 1 and shl+0x368 = 0. CheckForPetToComeOut 0x0056EC60 then lets out up to two: a pet that is out in the game
  comes itself, any other as a copy that is never saved. They come from outside one of the edges (0x0054DF2C), idle (goal 0x60, plans
  0x5C) and fetch any installed toy, not only caught ones (goal 0x5F, plan 0x5B; GetNewSSProp 0x00531490).
- It ends (0x0052C4B0) by WM_KEYDOWN, WM_SYSKEYDOWN, a button, or the pointer 2 pixels or more from where it was. Windows' own
  SC_SCREENSAVE is swallowed. EndScreenSaver 0x0052CB20: password, then the area before (+0x690), else the Family Room.
  RealExitArea 0x0052C850 deletes the toys and the copies.
- Password: only with ssv+0xA and PASSWORD.CPL's VerifyScreenSavePwd. Outside interface: `ob.verify_password()` /
  `ob.verifyPassword()` -> bool. PORT: none given, no password. Changing one ("/a") is not ported.
- Slide Show (0x00401E59): the *.bmp of PetzPix and the default picture, drawn at random places every "SSV Slide Delay" x 60
  units of 17 ms. The default picture is Petz 4.scr's BITMAP 503 with both products, Petz 4.exe's 501 (Dogz) or 502 (Catz)
  with one; all are 406 x 396. Alone it has STRING 5303 under it. Space: the next picture.
- Options (DIALOG 2003, 0x0040275C): mode 3128, seconds 3123 / 3122 (1..300; off in Showcase), sound 3125 (off in
  Slide Show), wallpaper 3124. PORT: the original writes SYSTEM.INI and opens Display Properties, whose button shows this
  dialog; here it comes at once. Help does nothing. The Settings preview ("fake showcase" 0x004019C8) is not ported.
- PORT: the SCR ends when the game takes over, so the Slide Show is `ob.slideshow`, an object the page draws over
  everything; the game goes on behind it as another program would be in front (sound muted if so set).
- PORT: the files of all installed toys are loaded at the start (GetNewSSProp makes one inside a frame): 1.6 % more
  requests.

## Checked
- `tools/emu_session.py` (`sessionbody`; `--exe` for these areas only): the original's InitOberon with the three areas, RunTransitions,
  RealGoToArea / RealExitArea, HandleWindozMessage and KillOberon against Python and JS: toys, case, hosts, sounds, events, `rand()`,
  registry, shl+0x274 / +0x2B / +0x368, fill flag, pointer. **Without pets.** Windows' calls, the drawing and
  the wallpaper's file are stubs there.
- The pets' side, each function by itself in the made-up worlds of `../emulation.md`, Python and JS: goals 0x11, 0x5F, 0x60 (`goalbody`)
  and their filters (`filters`); plans 0x12, 0x5B, 0x5C (`planbody`; found: the walk-outs write +0x3D74 = 0 too);
  TryToTargetAnEdge6's edges 1, 2, 5, PutUtilityAtClosestEdge, JumpToClosestEdgeAndClimb0 (`methodbody`); CheckForPetToComeOut in the
  saver and SetNumAdoptedPetz (`petcase`; found: the leaving sprite of the same PetzInfo, 0x0056EE46, is looked for before the saver is asked).
- Four session cases (`tools/fixtures_playpen.py`) with pets: Python against JS, frame by frame, screens included.
- Petz 4.scr's side: `tools/gen_exeareas_fixtures.py` / tests/exeareas.test.mjs, 400 cases, Python against JS only.
- The page, in headless Edge: Playpen, Desktop (also "Start in Fullscreen"), Showcase with and without the wallpaper, ended by a mouse
  move, a key and a click, Slide Show, the box without pets, options. Its assets of `Petz 4.scr` (`data/Petz_4_scr/`) are made by
  `python extract/extract.py --scr`, needed once in every checkout.
- Found on the way, no matter of these areas: the Auto-Rolling Ball's ClipToPlaypen asks for no host, so it is clipped on the case's shelf
  too (`sessionbody` seed 29; tools/caseshelf.py).

## Whole pets, and Petz 4.scr, under emulation
- `petexe` (tools/emu_petexe.py): tools/emu_petsession.py's whole pets, one or two, cat and dog, living in the Playpen and the Desktop,
  or with the saver going on and off (from there or the Family Room, the pets out or at home), or going round all of them; every
  second seed on a 1600 x 900 screen with the Playpen resized. The original's CheckForPetToComeOut, the copies' InitPetSprite,
  GetNewSSProp, ReturnSSProp, climbs and walk-outs run as they are, against Python and JS, state by state, `rand()` by `rand()`.
- `scr` (tools/emu_scr.py): Petz 4.scr's window procedure, painting and exit against tools/exeareas.py's Slide Show.
- Found and mended, both twins: +0x3E10 is not set while the saver runs (0x0054DAD7); a copy is born with +0x4912 = 1
  (0x0056F0AE); a copy shares the adopted pet's PetzInfo, so its hunger and the rest go on in it. The Slide Show: CShlGlobals' ctor
  draws one rand() first (0x0040528D); the default picture has no 20 pixels at the top (0x004020C0); a window under 640 x 480 is
  scaled, without border and text, the wallpaper's tiles whole but closer together (0x004015BA, 0x00401DDE); it ends when
  |dx| + |dy| > 4 (0x004155DC). In JS only: a toy taken to another area lost its strips.
- [ORIG-BUG OB-570] the WM_CLOSE after a tiny mouse move is dropped. [ORIG-BUG OB-571] the saver's prop may be one of the 35 clothes only hosts
  wear: an ErrorType nobody catches, and the game quits (it saves first: quit.md).

## Not covered
- Nothing here was compared with the running original. Whether Windows sends a WM_MOUSEMOVE when the Slide Show's window appears (then
  OB-570 swallows the first key) is not known. WM_ACTIVATEAPP 0 ends the Slide Show too; the page has no such moment.
- The Desktop's stand-in picture (palette 0xF4) is black: a page cannot see the screen behind it.
- The SCR's preview, a small child window in Windows' Display Properties (`/p`; the Slide Show at that size is ported, the "fake
  showcase" 0x004019C8 / 0x00402490 is not): there is no such window for a page to draw in. Password change (`/a`) and several
  monitors: likewise Windows'.
