# Petz 4: the game shell

What surrounds the pet, the playscenes and the brain: start-up, the main window, the menus, the
carrying case and the closets, area switching, the Adoption Center, pets coming and going, the
`.pet` file and the dialogs. Mapped from the disassembly of `Petz 4.exe` (R4.00.01) and the
resources (`res/Petz_4`, `res/Intro_Retail`); nothing of it is ported yet except the case and its
pet door (`tools/petcase.py`, notes/petcase.md) and the `.pet` reader / writer `tools/petfile.py`.

Every address is a VA. Marks: **[V]** / **VERIFIED** = read instruction by instruction in the
disassembly (`tools/x86dis.py`); **[D]** / **decomp** = read from the Ghidra pseudo-C
(`tools/decomp.py`) with at most spot checks. Port work has to transcribe the [D] parts from the
disassembly first. `%N` = `(rand()>>2) % N` (MSVCRT `rand`), `rand2(lo,hi)` 0x0046C0E0 =
`lo + (rand()>>2) % (hi-lo+1)` (no draw when hi <= lo), `pc(p)` = `percentChance` 0x00520D10 =
`%100 < p`.

The serial-number check (`GetSerialNumber` 0x0047BC30, DIALOG 130 / 131) was deliberately not
analysed: only its place in the start-up order is noted (§1.3 step 30, §1.12). The port has no
registration step.

## 0. Overview

Globals: `g_PetzApp` 0x00641A38 (static; `app+N` below), `g_ShlGlobals` 0x00640A40 →
CShlGlobals (0x6E8 bytes, `shl+N`), `g_SSvGlobals` 0x00640A44 → CSSvGlobals (0x18, `ssv+N`),
`g_DlgGlobals` 0x00640A48 → CDlgGlobals (0x178, `dlg+N`), `g_Oberon` 0x00643AC0 (areas; +0x10
current area = `g_CurrentArea` 0x00643AD0, +0x20 pending 0x00643AE0, +0x30 previous 0x00643AF0,
+0x4C = `g_PetSpriteList` 0x00643B0C every live AlpoSprite), `g_Case_ptr` 0x00643E2C (the carrying
case), `g_Adpt` 0x00643D88 (the Adoption Center UI sprite), `PetzInfo::s_AdoptedPetLoadInfo`
0x00643CC8 / `s_AdoptedPetPetzInfo` 0x00643CD8 (the adopted pets, all of them in memory for the
whole session), `DownloadInfo::s_DownloadedArea` 0x006437E8 / `s_DownloadedToyz` 0x006435B8 /
`s_DownloadedPetz` 0x00643808 (the installed scenes, toys + clothes, breeds).

The shell at a glance:

1. **Start-up** (§1): WinMain → `PetzApp::Init` → globals and registry → resource DLLs → window
   (an ordinary resizable window with a menu bar, client 560×440 .. 1024×768; never exclusive
   full-screen) → splash with a progress bar → `InitPetModule` → `Oberon::InitOberon` builds
   **every** installed area once, the case, and enters the saved area (`"Oberon's Area"`, default
   Family Room) → the adopted pets were loaded from `Adopted Petz\*.pet` by `LoadGlobals` → intro
   pages on a first run → serial dialog → with no adopted pet, a switch to the Adoption Center is
   requested → 30 ms timer → message loop.
2. **Each frame** (architecture_exe.md "Per-frame tick"): `Oberon::RunTransitions` performs a
   pending area switch (and skips the rest of that frame); `CheckForPetToComeOut` lets a pet come
   out of the door by itself; `Oberon::Run` runs and draws the current area.
3. **The player's controls**: the menu bar (MENU 120, §2), the accelerators (Ctrl+letter, §2.6),
   and inside the scene the **carrying case** (§3): ButtA/ButtB bring adopted pets out (a popup
   of names), ButtC is the camera, ButtD opens the owner-drawn **Go To** menu
   of areas, ButtE opens / closes the case; its 3×3 shelf carries toys between areas. The **Toy
   Closet** and **Clothes Closet** are areas whose shelves give a fresh copy of any installed toy
   or clothing item. Clicks on toys and pets go to the sprites (`AlpoSprite::RunClicks`, the hand,
   notes/hand.md).
4. **Area switch** (§4): `Oberon_GoToAreaByName` only sets the pending area; the next frame's
   `RunTransitions` runs the old area's `RealExitArea` (pets reset and listed in
   `Area::s_PetzList`) and the new one's `RealGoToArea` (backdrop, props, the case moved in, the
   listed pets moved in at the left edge). Travel scenes go through their `*Trn` transition area.
5. **Adoption** (§5): the Adoption Center brings random breeds out of its own door one at a time
   (at most two), or the player picks a breed from a menu; "Adopt" names the pets out
   (DIALOG 163 + the pledge 164), saves `Adopted Petz\<name>.pet` and goes to the Family Room.
6. **Pets** (§6): at most two non-dependent pets out at once. A pet is saved whenever its sprite
   is destroyed (put away, deleted, quit) and all adopted pets again at quit; the pets out at quit
   come back out at the next start.
7. **Saving** (§7): one binary `.pet` per adopted pet (LoadInfo + PetzInfo stream + thumbnail),
   the options and a few counters in the registry, the toys of every area and of the case in the
   registry (`Host::SaveToyz`), the Travel Diary in `Travel Diary.dat`, photos in `PetzPix\`.

## 1. Start-up and the main window

### 1.1 WinMain 0x00471AA0 [V]

1. `CheckPrevVersionsOfPetz(cmdline)` 0x004755C0. If it returns true, return 0. [D]
   - It handles a command line that is a quoted path ending in `.CAT`, which is a Catz 1.0 adoption file.
   - It reads `GetPrivateProfileString("Catz","Cat1")` from that file, builds `<dir>\catz.exe <file>`, calls `WinExec` and returns true.
   - The effect is to hand old .CAT files to Catz 1.
2. `PetzApp_CheckAlreadyRunning` 0x00475770. If it returns non-zero, return 0. [D]
   - It calls `CreateSemaphore("PFM_Petz4_RunningSemaphore")`.
   - If the semaphore already exists, it tries `FindWindow("Petz 4 Shell Window Class by PF.Magic")` up to 50 times with `Sleep(100)` between tries.
   - It then calls `PostMessage(hwnd, 0x860, 0x84A50000, 0)` and returns 1.
   - The running instance restores itself or comes to the foreground (see the 0x860 handler in §2.3).
3. `PetzApp::Init(hInst, cmdline, nCmdShow)` 0x00471F30.
4. `SetTimer(shl+0x4CC, 0x3EB, 30)`. This is the 30 ms frame timer; WM_TIMER goes to `PetzApp_TimerFrame` 0x00473B30.
5. Message loop: `GetMessage` → `IsDialogMessage(dlg+0x24, ...)` (the modeless photo dialog) → `TranslateAccelerator(shl+0x4CC, app+0x5C = haccel 125)` → `TranslateMessage`/`DispatchMessage`.
6. `PetzApp::Cleanup` 0x00472560 at exit.
   - The C++ catch handlers at 0x00471BB8 / 0x00471BC7 set the error flag 0x00641A4C.

### 1.2 Command line: ParseCommandLine 0x00475CF0 [D]

Returns an `ECMDLine` value: 0 = normal, 1 = screen saver, 2 = Desktop ("Fullscreen").

| Switch | Effect |
|---|---|
| `/s` or `-s` (length > 3, no space) | Screen saver. Sets `ssv+0x10 = 1`. Sets `ssv+0x0A = 1` if the argument starts with `/sp` (preview). `ssv+0x0C = atol(arg+3)` (parent HWND). Returns 1. |
| `/k` | `shl+0x2E = 1` (meaning not examined). |
| `/f` or `/a` | Returns 2, so the game starts in the Desktop area. |
| anything else | Returns 0. |

### 1.3 PetzApp::Init 0x00471F30 (call order [V])

1. `app+0x18 = GetCurrentThreadId()`.
2. `NewGlobals` 0x00455700 creates CShlGlobals (ctor 0x004536A0), CSSvGlobals (built inline) and CDlgGlobals (ctor 0x00455170). Defaults are in §1.6.
3. If `shl+0x298` (BITSPIXEL) < 8: fatal error 0x23 (string 5634, "needs 256 colours").
4. `ParseCommandLine` (§1.2).
5. `LoadIcon(100)` → `shl+0x4BC`.
6. Window class, registered inline. `PetzApp::RegisterWindowClass` 0x00475E90 is an unreferenced duplicate.
   - style `CS_DBLCLKS|CS_HREDRAW|CS_VREDRAW` (0xB).
   - wndproc `PetzApp_WndProcThunk` 0x00471C20: calls `PetzApp::DoWndProc` inside SEH. On a caught error it sets 0x00641A49 = 1, logs `"#### CAUGHT error %d in WndProc"` and calls `PostQuitMessage`.
   - brush `COLOR_BTNSHADOW+1` (0x10).
   - class name `"Petz 4 Shell Window Class by PF.Magic"`.
7. Hidden helper window: `CreateWindowEx(0, class, " FOO", WS_POPUP, -100,-100, 80,80)` → `app+0x58` (0x00641A90).
   - It is retitled `" " + title` later.
   - It is shown instead of the shell while no area window is up. `Area::ShowMyWindow` 0x00527B30 hides it.
8. The exe file name must be `Petz 4.exe`, otherwise fatal error 0x35 (string 5652). `PetzApp::CheckAppFileName` 0x00475C60 is an unreferenced duplicate.
9. `XDrawPort::CreatePalette` 0x00412AE0 (identity palette from `\Art\palette.bmp`; see the palette docs). In screen-saver mode `shl+0x6DD = 1`.
10. `CreateSplashScreen` 0x004864E0 (§1.8).
11. **Ctrl+Shift held at start-up**: `MessageBox` with strings 5522/5521 ("Restart Petz Registry", flags 0x2131).
    - On IDOK, `CDataFile::ZapKeys` 0x00452820 deletes `HKLM\Software\PF.Magic\Petz 4` and its subkeys.
    - This is a hidden reset of all settings.
12. `BeginInitGasGuage` 0x004557D0 (§1.9).
13. `LoadMenu(120)` → `shl+0x4C0`.
14. `new WinMenu` (0x84 bytes, ctor 0x00476750) → `WinMenu::s_Self` 0x00641B10. This is the owner-drawn menu machinery.
15. `CShlGlobals::LoadGlobals` 0x00454110, `CSSvGlobals::LoadGlobals` 0x00454F90, `CDlgGlobals::LoadGlobals` 0x00455260 (§1.6).
16. `app+0x0C = 1` (init stage 1: globals loaded).
17. `XSystem::CheckACMAvail` 0x004176B0. If it fails, return false and quit.
18. If "Start in Fullscreen" (`shl+0x387`) is set and cmdline == 0, then cmdline = 2.
19. `LoadAccelerators(125)` → `app+0x5C` (0x00641A94).
20. `CreateMainWindow` 0x00475F60 (§1.4), then `PetzApp::InitMenus` 0x00476090 (§2.5).
21. Voice recognition (IBM ViaVoice). The port keeps the game's side and replaces only the engine.
    - `new VoiceRec(0x28)` → ctor 0x0046E4C0 → `g_VoiceRec` 0x006419B0.
    - 0x0046E6F0 adds the vocabulary and menu entries.
    - `VoiceRec_Enable(1)` 0x0046EB90 loads ViaVoice through `Ordinal_1011`.
    - On failure it calls `WarnErr::WarningMessageWithShutoff` 0x00471460 with error 0x4E ("no ViaVoice", "don't show again" flag `dlg+0x175`) or 0x4A ("no family model", `dlg+0x176`), and retries with 0.
    - **This is the "ViaVoice missing" box the user sees first.**
    - If the engine came up: 0x00534930, then the menu is enabled, and if pets are adopted, 0x0046F2C0 (rebuilds the pet-name vocabulary). Otherwise `VoiceRec_Disable` 0x0046F670.
22. `XDrawPort::OpenScreenDrawPort`, then `InitGlobalPetzData` 0x0056DB90 (XCursor, InitMath, the screen XDrawPort, XStage, InitStage).
23. `new PetModule` 0x0056DCE0 → `app+0x1C`, then `PetModule::InitPetModule` 0x0056E390 (loads breeds and behaviours; not covered here), then `CloseScreenDrawPort`.
24. `DirSpyTask::CreateAllThreads` 0x0048B850 (§1.10).
25. If `shl+0x2CC` is set: 0x004CB8A0(0). `shl+0x2CC` is a 0x20-byte object (ctor 0x004CB820); WM_ACTIVATEAPP also calls 0x004CBAF0/0x004CBB10 on it. Probably the CD-audio / Songz player; not examined.
26. `EndInitGasGuage` 0x004558C0. `DestroySplashScreen` 0x00486D10, unless in screen-saver mode.
27. If `shl+0x274 == 3` (Desktop mode active): `RedrawAllWindowsNow`, `FillStage(3)`.
28. `Area::s_WMWinPosNoUpdate = 1`.
29. **Intro pages**: if cmdline != 1 and either `shl+0x1C` "First Time Run" is set or `shl+0x278` (product) != `shl+0x27C` (Last Run Mode):
    - `ShowWindow(shell, SW_MINIMIZE)`; `app+0x60 = 1`.
    - `DoIntroExitDialogs(1, shl+0x30 != 0, false)` (§1.11).
    - `app+0x60 = 0`.
30. **Serial number**: `GetSerialNumber` 0x0047BC30 (§1.12).
31. `shl+0x350` (Number Times Run) += 1.
32. Start area, through `Oberon_GoToAreaByName` 0x0054AF90 (`PetzApp::SetInitArea` 0x004761C0 is the unreferenced out-of-line copy):
    - cmdline 0: `"Adoption Center"`, but only when `PetzInfo_s_AdoptedPetCount` 0x00643CCC == 0. Otherwise Init names no area: the area is the one `Oberon::InitOberon` already entered, `"Oberon's Area"` (default Family Room, §4.1).
    - cmdline 1: `"Screen Saver"`; Number Times Run is decremented again.
    - cmdline 2: `"Fullscreen"` (the Desktop area).
33. If `shl+0x4C8 == shl+0x4CC`: `ShowWindow(nCmdShow)`, `UpdateWindow`, `BringWindowToTop`.
34. `shl+0x4D8 = 0` (modal counter), `dlg+0x34 = 0`, `ShowWindow(shl+0x4C8, SW_RESTORE)`, `s_WMWinPosNoUpdate = 0`.
35. Current area vslot 0x90 `ShowMyWindow`.
36. `app+0x0C = 2` (fully initialised); `shl+0x2C = 1` (init done; gates SaveGlobals).
37. `PetzInfo::FixUpVersionIIPetz(false)` 0x005568B0.

### 1.4 Main window: CreateMainWindow 0x00475F60 [V]

- **Title**: `"Dogz 4"` if `shl+0x278 == 1`, `"Catz 4"` if it is 0, otherwise `"Petz 4"`. Built as `GetFilenameWOExtension("X 4.exe")`.
- `CreateWindowEx(0, class, title, 0x02CF0000 = WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN, 0, 0, 375, 300, NULL, hMenu = shl+0x4C0 (MENU 120), hInst)`.
  - The handle is stored in both `shl+0x4CC` (timer / accelerator target) and `shl+0x4C8` (current area window). They are the same window.
- `SetWindowLong(GWL_USERDATA, 0x3ACBBCA3)` (a tag).
- `SetShlRect(&shl+0x29C)` (the work area). The hidden window is renamed `" " + title`.

**SetShlRect 0x00453CE0** [V]:
- `shl+0x2AC..0x2B8` = the rect moved to (0,0).
- The screen XDrawPort width and height become the rect size; row bytes = `(w+3)&~3`; the size is recomputed.

**Window size and mode** [V]. Window positions per area: `Area::LoadAreaLoc` 0x00527CB0, `s_AreaLoc` 0x00643240.
- Normal areas: a resizable overlapped window with the MENU 120 menu bar.
  - `Area::GetMinWindowSizeAbsolute` 0x005270A0 = 560×440. `GetMinWindowSize` 0x005278B0 clamps it to the work area.
  - `Area::GetMaxWindowSize` 0x00527920 = min(work width, 1024 + 2·SM_CXFRAME) × min(work height, 768 + 2·SM_CYFRAME + SM_CYMENU + SM_CYCAPTION). So the client is at most 1024×768.
  - Area_Playpen and Area_Transitory GetMaxWindowSize = the whole work area. `AdjustMaximizedOrigin` 0x005279E0 centres the window.
- **Desktop ("Fullscreen") mode**, `Area_Transitory::SetUpMyWindow` 0x0052AE80:
  - style `0x82000000 = WS_POPUP|WS_CLIPCHILDREN`, `SetMenu(NULL)`, `MoveWindow` to the work area, `SetShlRect(work area)`.
  - The pets walk on the Windows desktop, with no menu and no frame.
  - `Area_Transitory::RealExitArea` 0x0052AE10 puts back style 0x02CF0000 and the menu bar.
- **The game is never exclusive full-screen.** The display mode is not changed. 256 colours are required (step 3).

### 1.5 EShlMode and the init-stage fields

- `shl+0x274` is the current `EShlMode` (from `GetShlMode`):
  - 0 Adoption Center
  - 1 closets
  - 2 normal area
  - 3 Area_Fullscreen (Desktop, 0x00549960)
  - 4 Area_ScreenSaver (0x0052BB90)
  - 5 is also tested in DoWndProc (space key, popup menus); its meaning is not established.
- `app+0x0C` is the init stage: 0, then 1 (globals loaded), then 2 (running). `shl+0x2C` = init done. `shl+0x2D` = shutting down.
- `shl+0x4D8` = modal-dialog nesting counter. While it is non-zero, mouse buttons and most WM_COMMANDs are ignored and nearly every dialog refuses to open.
- `dlg+0x34` = "skip timer frames" counter, bumped before each modal dialog.

### 1.6 Registry: CDataFile / g_DataFile 0x0063D878 [V]

- **Key**: static init 0x00452580. Key = `HKLM\Software\PF.Magic\Petz 4\` + `MakeVersionString(0x4000007)` = `...\Petz 4\4.00.00`. The format is `%d.%02d.%02d`, with a letter suffix only on builds whose high nibble is set.
- **Value types**:
  - `GetInstData(name, buf, size, type, ...)` stores most values as REG_BINARY (type 3), with the raw bytes of the field.
  - Values over 0x800 bytes are stored in a file under `<exe>\Resource\Keys\`, and the registry value holds the file path.
  - `GetInstPFBool` 0x00452D20, `GetInstPFInt` 0x00452D70, `GetInstCString` 0x00452DC0 (REG_SZ).

**CShlGlobals::LoadGlobals 0x00454110**. Defaults come from the ctor 0x004536A0 unless noted. Order:

1. `shl+0x4DD` = version string.
2. `"Playpen Wallpaper"` → +0x388 (char[]). Default `GetPetzString(7002)` = `"Logo"`.
3. Writes `"Petz Root Path"` (+0x38, the exe directory) and `"Petz Full Program Name"` (+0x13C).
4. `+0x28 = 1` (app active); `+0x274 = 2`.
5. `LoadResourcesAndInitMode` 0x004546E0 [D]:
   - Loads `\Resource\Petz 4 Rez.dll` (missing → error 6), `Dogz 4 Rez.dll`, `Catz 4 Rez.dll` (handles at +0x4A4) and the three `Snd` DLLs (+0x4B0).
   - **Product** `shl+0x278`: 0 = Catz only, 1 = Dogz only, 2 = both. Both breed DLLs missing → error 6.
6. `PetzIcons::Init`, `UpdatePettingCursor`.

Registry values (`shl` offsets):

| Value | shl offset | Size | Default |
|---|---|---|---|
| First Time Run | +0x1C | 1 | 1 |
| Number Conceptions | +0x20 | 4 | 0 |
| Time First Launched | +0x24 | 4 | time() |
| Number Times Run | +0x350 | 4 | 0 |

If First Time Run is set, `+0x368 = 14`. Otherwise the ctor value `((rand()>>2)%10+15)*14` stays (meaning not examined).

The next block is loaded only `if (shl+0x30)`. That flag is set to 1 in the ctor and never cleared; it is the retail flag. A `shl+0x30 == 0` build would be the trial version, and every branch for it is dead in retail.

| Value | shl offset | Size | Default | UI |
|---|---|---|---|---|
| Auto Save Photos | +0x378 | 1 | 0 | Options 1018, Photo 1051 |
| Photo Has Background | +0x379 | 1 | 0 | Options 1026, Photo 1055 |
| Camera Movie Mode | +0x37A | 1 | 0 | none found |
| Max Number Movies | +0x37C | 4 | 210 | none found |
| Play Sound Effects | +0x380 | 1 | 1 | Options 1016 |
| Play Area Sounds | +0x381 | 1 | 1 | Options 1025 |
| Only Sound in Front | +0x382 | 1 | 0 | Options 1027 |
| Cover Mouse Hole | +0x383 | 1 | 0 | Options 1019 |
| No Hosts in Scene | +0x384 | 1 | 0 | Options 1017 |
| Want Banner Help | +0x385 | 1 | 1 | Options 1021 |
| Want Door Locked | +0x386 | 1 | 0 | Options 1028 |
| Start in Fullscreen | +0x387 | 1 | 0 | Options 1024 |
| Pets in Playpen | +0x348 | 8 | 0 | 4 × u16 pet ids left out at exit |
| Last User Name Entered | +0x240 | 50 | `GetPetzString(0x1C02)` | owner name |
| Run Mode (written) | = +0x278 | | | |
| Last Run Mode (read) | → +0x27C | | -1 | |

Debug values (`GetInstPFBool`, all default false unless noted):
- `Debug To Mono` +1 (default true), `Fast Render` +2, `Very Fast Render` +3, `Keypress Debug Stuff` +4, `VRec Test Data` +5.
- `Profile Info` +6, `Debug Screen Saver` +7, `Test Exceptions` +8, `Hyper Mode` +9.
- `Show Slider Brain` +0xA, `Show Goals` +0xB, `Show Emotions` +0xC, `Show Palette Ramp` +0xD, `Longevity` +0xE.
- `No Pets in SSV` +0xF, `No XCursor` +0x11.
- `Search Files First` +0x19, `Search Resources First` +0x1A, `Search Default` +0x1B (default true). Exactly one of the three is kept, otherwise Default; `+0x18` = Files First.
- `Cprintf Channels` +0x14 (int, default -1).

Then:
1. `DownloadInfo::LoadAll`.
2. `"Time Last Launched"` → +0x358. `+0x35C` = "new day" (tm_yday differs).
3. `PetzInfo::LoadAdoptedPets`.
4. Writes `"Time Last Launched"` = +0x354 (now).

**CSSvGlobals::LoadGlobals 0x00454F90**:

| Value | ssv offset | Default |
|---|---|---|
| SSV Mode | +0 | 0 |
| SSV Slide Delay | +4 | 20 |
| SSV Play Sound | +8 | 1 |
| SSV Use Wallpaper | +9 | 0 |
| SSV Showcase Msg | +0x11 | 1 |
| SSV Num Adopted | +0x14 | computed from the adopted pets and written back |

`CSSvGlobals::SaveGlobals` is 0x004550A0; it writes Num Adopted and Showcase Msg. `CShlGlobals::LoadGlobalsNeededForSSV` is 0x004540A0. Ghidra swaps these two names; the exports are right.

**CDlgGlobals ctor 0x00455170 / LoadGlobals 0x00455260 / SaveGlobals 0x00455530**:

| Value | dlg offset | Default |
|---|---|---|
| Max Auto Save Photos | +0x2C | 256 |
| Photo Dialog Position | +0x3C | 16-byte RECT |
| Make Starter Position | +0x4C | 16-byte RECT |
| Family Tree Position | +0x14 | (100,100,600,600) |
| Confirm Web Launch | +0x166 | 1 |
| Warn Used Nametag | +0x167 | 1 |
| Warn About Monitor | +0x16B | 1 |
| Warn About Sound Init | +0x16C | 1 |
| Warn About No ACM | +0x16D | 1 |
| Warn About Bad ACM | +0x16E | 1 |
| Warn About 8Bit Sound | +0x16F | 1 |
| Warn About Making Pet | +0x170 | 1 |
| Warn About Performance | +0x171 | 1 |
| Warn About Workspace | +0x172 | 1 |
| Warn About No Breed | +0x173 **and** +0x174 | 1 |
| Warn About No Voice Rec | +0x175 | 1 |
| Warn About No Family Model | +0x176 | 1 |

Notes:
- **BUG [V]**: `"Warn About No Breed"` is the same value name for two fields. On save, +0x174 overwrites +0x173; on load, both get the same value. Keep this in the port.
- `+0x168..+0x16A` = 0: pending-warning flags (not registry). They are shown on WM_ACTIVATEAPP.
- If `shl+0x30` is set: `LoadLibrary("\Resource\Intro Retail.dll")` → `dlg+0x5C`. The DLL version must be 0x4000000; if it is missing → error 6.
- `dlg+0x62` = `<exe>\PetzPix\` (the photo folder).

**CShlGlobals::SaveGlobals 0x004549E0** [D]. Called from Cleanup and from General Options OK:
1. Root path and program name.
2. First Time Run is cleared only under a serial-validity condition (not examined).
3. Number Conceptions, Time First Launched, Number Times Run.
4. If `+0x30 && +0x2C`: every option above, Playpen Wallpaper, Last User Name, Last Run Mode = +0x278, then `SavePetsLeftOut` 0x00454CC0.
   - SavePetsLeftOut runs only if `!shl+0x2D`.
   - It stores up to 4 on-stage pets' `+0x3698` u16 ids, skipping pets whose vslot 0x138 or 0x13C returns true.

### 1.7 Palette

`XDrawPort::CreatePalette` 0x00412AE0 builds the 256-colour game palette. It is realised on WM_QUERYNEWPALETTE. On WM_PALETTECHANGED, `shl+0x6DD` = (the changer is our own thread) and `stage+0x11 = 1` (redraw). `tools/palette.py` already covers the colours.

### 1.8 Splash screen: CreateSplashScreen 0x004864E0 [D] / DestroySplashScreen 0x00486D10

1. Product from which Rez DLLs exist: Catz bit 1, Dogz bit 2.
   - `shl+0x280` = 0 Catz, 1 Dogz, 2 both.
   - Bitmap resource 502 (Catz), 501 (Dogz) or 503 (both), loaded with the game palette into 0x00641B90.
2. Splash text: a random line from `resource\catzsplash.txt` / `dogzsplash.txt` / `petzsplash.txt`.
   - The first line of the file is the line count.
   - Registry `"Splash Screen Text Count"` steps through the lines in order on successive runs. After the last line it is set to -1, and from then on lines are random.
   - Font MS Sans Serif, shrunk (SmallFonts) until it fits.
   - The line is drawn over the progress bar, centred in the same rect (0x00641D50; SplashDlgProc 0x00486DF0, DrawText 0x25).
3. Modeless dialog 174 (0xAE), proc `SplashDlgProc` 0x00486DF0 → `dlg+0`. Centred in the work area. Title `Petz 4` / `Catz 4` / `Dogz 4`. Wait cursor.

### 1.9 Gas gauge (the progress bar on the splash)

- `BeginInitGasGuage` 0x004557D0: `shl+0x36C = 1`, `+0x374 = 0`, `+0x370 = registry "Num Inits"` (default 506 for one product, 578 for both).
- `UpdateInitGasGuage` 0x00455910 is called from the loaders.
  - `+0x374++`. The bar is filled from x = 21 to 21 + 359·count/total, y 372..385, splash coordinates (rect 0x00641D50).
  - In screen-saver mode, a key or mouse press aborts the start-up.
- `EndInitGasGuage` 0x004558C0 writes `"Num Inits"` = the real count, so the bar is exact on the next run.
- SplashDlgProc 0x00486DF0 rounds the ends: with a bar of any width a yellow column at x = 20, and with a
  full one another at x = 380, both y 373..384 (exclusive).

### 1.10 DirSpyTask::CreateAllThreads 0x0048B850 [D]

- One `FindFirstChangeNotification`-style thread per folder (thread proc 0x0048BEC0):
  - `<exe>\Adopted Petz` (`DirSpyTask::g_MonitorPetDir`)
  - `\Resource\Toyz`, `\Resource\Clothes`, `\Resource\Dogz`, `\Resource\Catz`, `\Resource\Area`
- Each thread creates its folder and two events. On a change it posts WM_USER 0x85F (wParam 0x84A50000) → `DirSpyTask::Handle_WM_USER_DIRCHANGE` 0x0048BC80 (reloads the adopted pets, `DirSpyTask::UpdateAdoptedPets` 0x0048C180; the closet lists, §3.3; the areas, §4.1).
- Global kill event `s_AllThreadsShouldDie`.
- Code that moves .pet files itself (Return, Copy) brackets the move with `g_MonitorPetDir[0x14] = 1; ResetEvent` … `SetEvent`.

### 1.11 Intro / How-To-Order pages: DoIntroExitDialogs 0x004891F0 [D + partial V]

- Uses `Intro Retail.dll` (dlg+0x5C). If it is not loaded, the function returns 1 at once.
- **Anti-tamper check**: DLL string 1000 must equal `"(c) 1999 The Learning Company Inc"`, otherwise the function returns 0x2711.
- The page lists are DLL strings of dialog ids:

| Mode | DLL strings | Pages |
|---|---|---|
| 1 start-up | 1005 Dogz `"2001 2003"`, 1006 Catz `"2004 2005"`, 1007 both `"2006 2007"` | product pages |
| 0 exit | 1008–1010 | these strings do not exist, so there are no exit dialogs; mode 0 is never called anyway [V, xref] |
| 2 Help > Startup Screens | 1011–1013 | the same pages plus 2000 |
| 3 How To Order | string 1004 = `"2000"` | that page only |
| 4 | | 2000 with flag 4 (changes the title) |

- `shl+0x4D8++` while the pages are up.
- Each page: `DialogBoxParam(IntroDLL, id, shell, IntroDlgProc 0x00488AC0, flags)`.
  - Flags: 2 = first (Previous disabled), 1 = last, 8 = the How-To-Order page, 4 = mode 4.
  - Result 10001 Next → next page; 10000 Prev → previous page; 10002 Exit → stop. An index past the end makes DialogBoxParam fail (-1), which also stops.
- `IntroDlgProc` 0x00488AC0 [V]:
  - WM_PAINT draws the bitmap whose id is the text of static 6000 (e.g. "2010") with `PaintDIBToDlgItemHANDLE` 0x00489CB0.
  - Argument 2 renames Exit to "Done" (DLL strings 1001 → 1002). Argument 3 disables Exit.
  - The init parameter's bits: 1 last page (Next disabled, Exit the default), 2 first page (Previous disabled), 4 title from string 1051 / 1052, 8 the Product.ID page.
  - The How-To-Order page reads `\Adoption Kit\Dogz\Product.ID` / `\Catz\Product.ID`.
- Callers [V]:
  - Init, mode 1.
  - WM_COMMAND 20021, mode 3. WM_COMMAND 20022, mode 2.
  - The "Retail Only Feature" dialogs (172) in DoHelpThing, General Options, DoPhotoDialog and GetSerialNumber call mode 3 when their button returns 0x419. Those dialogs are dead in retail.

### 1.12 What the user sees at start-up

1. ViaVoice warning (WarnErr 0x4E / 0x4A, with a "don't show again" box; Init step 21).
2. Splash with the gas gauge (it overlaps step 1 in time; the splash is up from step 10 to step 26).
3. If this is the first run, or the installed product set changed since the last run: the intro pages from Intro Retail.dll. Both products installed: 2006 "Welcome to Petz 4" → 2007 "Great Gifts". The main window is minimised meanwhile.
4. Serial number dialog, only while the stored serial does not validate:
   - DIALOG **130** "Enter Dogz 4 Serial Number and User Name" when Dogz is installed (`shl+0x278 != 0`).
   - DIALOG **131** (the Catz one) when Catz is installed (`shl+0x278 != 1`).
   - Proc 0x0047B930. Control ids: 1 OK, 2 Cancel, 8 Exit, 9 Help (`DoHelpThing(0)`).
   - On success it stores `"Serial Number Dogz"` / `"Serial Number Catz"` and `"Last User Name Entered"`.
5. The first area: the Adoption Center if no pet is adopted. Otherwise the saved `"Oberon's Area"` (default Family Room), entered by `InitOberon` (§4.1). With no pet adopted, the first frame is a switch frame: `InitOberon` entered the saved area, then Init requested the Adoption Center.

### 1.13 Quit and shutdown

- `WM_CLOSE` on the shell window (menu Exit 20003, popup Exit 11021, the close box):
  - It is refused while `g_CurrentArea+0x534` bit 5 is set.
  - Otherwise: hide, `app+0x11 = 1`, `PostQuitMessage`, `DestroyWindow` [V].
- `PetzApp::SetWantToQuit` 0x00471C10 [V]: `app+0x11 = 1; PostQuitMessage`. Its only caller is `Area_ScreenSaver::EndScreenSaver`.
- `PetzApp::Cleanup` 0x00472560 [D]:
  1. `app+0x11 = 1`; KillTimer; stop the DirSpy threads; DestroySplashScreen; wait up to 250 ms on `app+0x10` (re-entrancy).
  2. If not screen saver and `app+0x0C == 2`: `CShlGlobals::SaveGlobals` (options and Pets in Playpen), `PetzInfo::SaveAdoptedPets` (the .pet files), `DontSavePetsInPetSpriteDestructor`, `CSSvGlobals::SaveGlobals`.
  3. If `app+0x0C > 0`: `CDlgGlobals::SaveGlobals`.
  4. `shl+0x2D = 1`; delete PetModule; DeleteGlobalPetzData; free icons, text and DLLs; voice cleanup 0x0046F700.
  5. If there was an error (`app+0x14`): `WarnErr::CantRunMessage`.
  6. Destroy the windows; UnregisterClass.
- **There are no exit dialogs or nag screens in retail.**
- WM_QUERYENDSESSION / WM_ENDSESSION are not handled: a Windows shutdown saves nothing [V].
- Port: `Oberon.quit` / `wm_close` (tools/oberon.py = faithful/oberon.js); the whole order in notes/quit.md.

## 2. Window procedure and menus

### 2.1 PetzApp::DoWndProc 0x00472D90 (dispatch [V] via its jump tables)

**Pre-dispatch**, unless quitting (`app+0x11`): `Oberon::HandleWindozMessage` 0x0054AAB0. If it handles the message, its result is returned. It handles:
- WM_GETMINMAXINFO, from area vslots 0xE8/0xEC/0xF0 (min / max / max-origin).
- WM_COMMAND 3000–3999 = "bring out pet #id-3000":
  - In the Adoption Center: `Sprite_Adpt::LoadPetz`. Otherwise: the case sprite vslot 0x2E0.
  - Before that, `ThisPetIsStillHere` 0x00485D40 shows DIALOG 180 "Runaway Petz" (proc 0x00485BF0) for a runaway pet (§6.6).
- Everything else goes to the current area's vslot 0x11C `HandleWindozMessage`. Per-area menus such as the Editor's MENU 200–220 are handled there; their ids overlap 20047/20048/20063… of the main menu.

**Messages handled by DoWndProc itself**:

| Msg | Handling |
|---|---|
| 0x0001 WM_CREATE | `dlg+0x34 = 0` |
| 0x0002 WM_DESTROY | DestroyIcon/DestroyMenu; `shl+0x4CC = 0`; PostQuitMessage |
| 0x0005 WM_SIZE (not while `shl+0x2D`) | If hwnd == shl+0x4C8: `SetShlRect(0,0,w,h)`; `shl+0x29 = (wParam == SIZE_MINIMIZED)`; `XSound::XSoundPauseAll(minimized)` 0x00467C60; if restored and init is done: `Oberon::FixSpritesOffscreen` 0x0054A9A0. Then DefWindowProc. |
| 0x0008 WM_KILLFOCUS | If wParam is the WinMenu helper window (WinMenu+0x38): SetFocus back |
| 0x000F WM_PAINT | BeginPaint; `rcPaint` offset by −(shl+0x2BC, shl+0x2C0) (0x00476360); `XStage::SetDirty(rect, false)`; EndPaint. The stage redraws on the next timer frame. |
| 0x0010 WM_CLOSE | §1.13 |
| 0x0014 WM_ERASEBKGND | Hidden window: fill black. Returns "erased" without painting once `app+0x0C == 2`. |
| 0x0015 / 0x002B / 0x002C / 0x011F | `WinMenu::DoHandleEvents` 0x00476930 (owner-drawn menu items: SYSCOLORCHANGE, DRAWITEM, MEASUREITEM, MENUSELECT) |
| 0x001A WM_SETTINGCHANGE | `SPI_SETWORKAREA` → refresh `shl+0x29C` |
| 0x001C WM_ACTIVATEAPP | `PetzApp_DoWM_ACTIVATEAPP` 0x00473D30 (§2.2) |
| 0x007E WM_DISPLAYCHANGE | `shl+0x290 = shl+0x288 + w`; **BUG [V]: `shl+0x294 += h`** (adds instead of `= +0x28C + h`, so the height grows with each change); work area refresh; `XStage::RedoStage`; `AdoptFonts+8 = 1`; `WinMenu::BuildGotoMenu` 0x00478DB0; area vslot 0xB4 |
| 0x0100 WM_KEYDOWN, VK_SPACE only | Camera key, §3.2 |
| 0x0101 WM_KEYUP, VK_SPACE | `dlg+0x29 = 0` |
| 0x0111 WM_COMMAND | `PetzApp_DoWM_COMMAND` 0x004740A0 (§2.4) |
| 0x0113 WM_TIMER id 0x3EB | `PetzApp_TimerFrame` 0x00473B30 (main loop; see labels.csv) |
| 0x0117 WM_INITMENUPOPUP | `PetzApp_DoWM_INITMENUPOPUP` 0x00473E70 (§2.5) |
| 0x0201–0x0206 mouse buttons | Ignored while `shl+0x4D8` (modal) or `shl+0x4DC` (popup tracking). Otherwise they set latches read by the frame: `app+0x2C` L down, `app+0x2D` R down (with SetCapture/ReleaseCapture), `app+0x2E` L double-click, `app+0x2F` R double-click. A down while already down → `DoDrawFrame` first. notes/input.md. |
| 0x030F WM_QUERYNEWPALETTE | Select and realize `XDrawPort::theirPalette` |
| 0x0311 WM_PALETTECHANGED | §1.7 |
| 0x085E | Log "DEADTHREAD" |
| 0x085F | `DirSpyTask::Handle_WM_USER_DIRCHANGE` 0x0048BC80 |
| 0x0860 | From a second instance: restore if iconic, else `SetForegroundWindow` |
| 0x0861 | Breed-folder events / `DirSpyTask::Unlock` 0x00473AF0 |
| 0x0862, lParam 1/2/3 | Deferred warnings (monitor, no breed) |
| 0x0863 | No-op |
| 0x0864 | `DoBirthDialog(lParam)` 0x00481800 (DIALOG 188, proc 0x00480E80; not mapped) |
| 0x0865 | `DoGrowingUpDialog(lParam)` 0x00480BC0 (§3.6) |

Every WM_USER message (0x85E–0x865) must carry wParam 0x84A50000, otherwise it is passed to DefWindowProc. 0x85D was not seen in DoWndProc; it may be handled in the areas.

Keyboard: apart from space, all keys reach the game only through accelerators (§2.6) and the areas' own HandleWindozMessage.

### 2.2 WM_ACTIVATEAPP 0x00473D30 [D]

1. `shl+0x2CC` (CMouseTrap, the force feedback mouse) → 0x004CBAF0 On (activate) / 0x004CBB10 (deactivate).
2. `shl+0x28 = active`.
3. If "Only Sound in Front": `XSound::XSoundMuteAll(!active)` 0x00467C70 → `CDxSound::MuteAll` 0x0040CF20: every
   buffer's volume to -10000, on return to 0 (full), not to its own (OB-350).
4. On activation: `XCursor::JumpCutToCursor`.
5. Shows any pending warnings `dlg+0x168/0x169/0x16A` (boxes 0x2F, 0x45, 0x44), each cleared first. They wait here when
   `UpdateAdoptedPets` (0x0048CFAB) found another window in front; else it posts 0x862 (0x004737AD), which does the same
   at once (1 → 0x2F, but not after a WarnErr 0x34; 2 → 0x45; 3 → 0x44).

### 2.3 Instance activation (0x860)

See §1.1 step 2. Its port equivalent is focusing an existing tab, which is not needed.

### 2.4 WM_COMMAND 0x004740A0 (ids [V])

Ranges:

| Ids | Handler |
|---|---|
| 26500–27499 | `DoRestorePetColor(id-26500)` 0x0047C3B0 |
| 28000–28999 | `DoPetProfileDialog(id-28000)` 0x004840B0 |
| 22000–22999 | `DoRenamePetDialog` 0x0047EFE0 |
| 23500–24499 | `DoReturnPetDialog` 0x0047D3A0 |
| 25000–25999 | `DoCopyPetDialog` 0x0047C850 |
| 29500–30499 | `DoSpayPetDialog` 0x0047D0C0 |
| 11100–13999 | `WinMenu::SetAreaByMenuText` 0x00479800 (custom / downloaded scenes in the Goto popup) |
| 100–113 | `(shl+0x498 sprite)->vslot 0x2F4(id-100)`, then `shl+0x498 = 0` (a sprite's popup items: the paint can's 14 colours, §3.4) |

Single ids:

| Id | Item | Handler |
|---|---|---|
| 999 | voice | 0x0046F780 |
| 11000 | Adoption Center | `Oberon_GoToAreaByName` |
| 11001 / 11002 / 11003 | Clothes Closet / Toy Closet / Editor | `Oberon_GoToAreaByName` |
| 11009–11017 | Beach, Back Yard, Kitchen, Family Room, Wild West, Arabia, South Seas Island, Snow Scene, Gypsy Circus | `Oberon_GoToAreaByName` |
| 11018 / 11019 | Playpen / "Fullscreen" (Desktop) | `Oberon_GoToAreaByName` |
| 11020, 20048 | www.petz.com | `GoToWeb(7855)` |
| 11021, 20003 | Exit | `PostMessage(shl+0x4C8, WM_CLOSE)` |
| 11022, 20044 | Petz Publisher | `PetzApp::DoIDM_WEB_PUBLISHER` 0x00474B50 |
| 20001 | Activate Screen Saver Now | `Area_ScreenSaver::DoIDM_FILE_ACTIVATESSV` 0x0052C130 |
| 20010 | General Options | `DoGeneralDialog` 0x0047A1D0 |
| 20012 | Screen Saver Options | `DoIDM_OPTIONS_SCREENSAVER` 0x0052C2A0 |
| 20013 | Clear Supply Case | `g_Case` 0x00643E2C vslot 0x2F4 |
| 20014 | Cleanup Area | `g_Case` vslot 0x2F0(1) |
| 20020 | Help | `DoHelpThing(false)` 0x0047A050 |
| 20021 | How To Order | `DoIntroExitDialogs(3, true, false)` |
| 20022 | Startup Screens | `DoIntroExitDialogs(2, true, false)` |
| 20024 | About | `DoAboutDialog` 0x0047B450 |
| 20025 | About Area | `DoAboutAreaDialog` 0x0047B8C0 |
| 20034 | Travel Diary | `DoTravelDiary` 0x00485910 |
| 20035 | Adopt Now | only if shl mode == 0: `dlg+0x60 = 1` (§5.7) |
| 20036 / 20037 | Import Dogz 1.0 / Catz 1.0 | `ImportAnyPetz(0/1)` 0x00541540, then 0x0046F2C0 |
| 20038 / 20039 | Import Petz II / 3 | `ImportAnyPetz(2/3)`, `DoImportPetzIIWaitDialog` 0x005422C0, `DirSpyTask::UpdateAdoptedPets` 0x0048C180 |
| 20040–20043 | Voice Enable / Disable / Mic On / Mic Off | 0x0046EB90 / 0x0046F670 / 0x0046F530 / 0x0046F5D0 |
| 20045 | Cleanup Toy Closet | `Sprite_TClo::NukeToyz` 0x00566890 |
| 20046 | Cleanup Clothes Closet | `Sprite_CClo::NukeClot` 0x00560F60 |
| 20047 | Web Fun Pack | `PetzApp::DoIDM_WEB_FUNPACK` 0x00474D10 |
| 20063 / 20065 | ViaVoice setup / options | 0x00474A30 |
| 20067 | Voice practice | 0x0047FAE0 (DIALOG 242, proc 0x0047F770) |

### 2.5 Menus

**MENU 120** is the menu bar. It is visible in every normal area and absent in Desktop and screen-saver mode.
- `&File`: Activate Screen Saver Now 20001, Exit 20003.
- `&Options`: General Options 20010, Screen Saver Options 20012, —, Cleanup Area 20014, Cleanup Toy Closet 20045, Cleanup Clothes Closet 20046, Clear Supply Case 20013.
- `&Petz`:
  - Submenus Profile 28000, Rename 22000, Return 23500, Copy 25000, Spay/Neuter 29500, Restore Original Colors 26500. Each holds a placeholder item, and the real pet list is built on WM_INITMENUPOPUP.
  - Travel Diary 20034, Adopt Petz Now (Ctrl+N) 20035.
  - Import Dogz 1.0 20036, Import Catz 1.0 20037, Import Petz II 20038, Import Petz 3 20039.
- `&Web`: Petz Publisher 20044, Web Fun Pack 20047, www.petz.com 20048.
- `&Help`: Help 20020, How To Order 20021, Startup Screens 20022, About Area 20025, About 20024.
- `&Voice Rec` (submenu index 5): Enable / Disable / Mic On / Mic Off / ViaVoice Setup / Options / Practice.

**PetzApp::InitMenus 0x00476090** [D]:
- `app+0x30` File, `+0x34` Options, `+0x38` Petz, `+0x3C` Voice Rec.
- `+0x40..+0x54` are the Petz submenus at positions 5..0: `+0x40` Restore Colors, `+0x44` Spay, `+0x48` Copy, `+0x4C` Return, `+0x50` Rename, `+0x54` Profile.
- With a single product installed, 20038 is renamed through string 0x1C01 (`"Import %s II..."`, with "Dogz" or "Catz").
- Always deletes the Voice Rec Enable / Disable items (20040, 20041). The audio meter is a 7th top-level menu-bar item (0x4E85), always present, disabled until VoiceRec's MicLevelCB enables it (voice.md).

**WM_INITMENUPOPUP 0x00473E70** [D]:
- Options:
  - 20014 is enabled iff the area's vslot 0x8C `GetPetzMenuEnabled` allows it.
  - 20045 and 20013 only in "Toy Closet"; 20046 only in "Clothes Closet".
- Petz:
  - Position 5 is enabled per GetPetzMenuEnabled.
  - 20035 only in "Adoption Center".
  - 20037 is grayed if Dogz-only; 20036 is grayed if Catz-only.
- The pet submenus are filled from the adopted-pet list:
  - Restore Colors: `PreparePopupMenuOnStage(26500)` (only pets on stage).
  - Profile: `PreparePopupMenu(28000, true)`.
  - Rename 22000, Return 23500, Copy 25000, Spay 29500.

**Popups**:
- MENU 122 is the "Go To" popup. It holds the area shortcuts plus www.petz.com, Petz Publisher and Exit. Despite appearances it is **not** a right-click menu: its only opener is `Oberon::PickArea` 0x0054B050 (the case's ButtD, the Adoption Center's ButtD; §3.5).
  - `WinMenu::BuildGotoMenu` 0x00478DB0 rebuilds it as an owner-drawn icon menu, with "Home Scenes" / "Travel Scenes" submenus and downloaded areas (§3.5).
- `PetzApp::HandleTrackPopupMenu` 0x00475B30 [D]:
  - `shl+0x4DC = 1`.
  - Request type 8 → plain `TrackPopupMenu(GetSubMenu(menu,0))` at `(shl+0x48C + shl+0x2BC, shl+0x490 + shl+0x2C0)`.
  - Otherwise, if `shl+0x494` is set and mode != 5 → `WinMenu::PFTrackPopupMenu` (owner-drawn); else `TrackPopupMenu`.
  - Then clears `+0x48C/+0x490/+0x494`.
- MENU 200–220 belong to the Editor area. MENU 20081 is the Travel Diary page popup (§3.4).

### 2.6 Accelerators 125 (Ctrl+letter → WM_COMMAND)

| Key | Id | Key | Id | Key | Id |
|---|---|---|---|---|---|
| ^A | 11000 Adoption Center | ^P | 11018 Playpen | ^T | 11002 Toy Closet |
| ^E | 11003 Editor | ^C | 11001 Clothes Closet | ^B | 11009 Beach |
| ^Y | 11010 Back Yard | ^K | 11011 Kitchen | ^F | 11012 Family Room |
| ^N | 20035 Adopt Now | ^W | 11013 Wild West | ^R | 11014 Arabia |
| ^O | 11015 South Seas | ^S | 11016 Snow Scene | ^G | 11017 Gypsy Circus |

Port (`tools/gotomenu.py` ACCELERATORS, `Oberon.accelerator(code)`; `faithful/index.html` keydown): the
control code goes through the same WM_COMMAND path as a menu pick (HandleWindozMessage, then
PetzApp_DoWMCommand); it is ignored while a modal task (dialog / menu) is up. PORT: the browser keeps
Ctrl+T, Ctrl+W and Ctrl+N for itself (new tab, close tab, new window), so ^T Toy Closet, ^W Wild West
and ^N Adopt Now cannot be typed in `faithful/index.html`; the fixtures reach them through
`Oberon.accelerator`.

### 2.7 GoToWeb 0x00475920 [D]

1. If `dlg+0x166` "Confirm Web Launch" is set: `GetWebConfirmationDialog` 0x0047C340 (DIALOG 175 "Confirm Web Connection", proc 0x0047C220; it has a "don't ask again" option).
2. `ShellExecute("open", <exe dir> + GetPetzString(id))`, with id 7852–7855 = `\Resource\Online\pfmnews.url`, `pfmadopt.url`, `pfmtoys.url`, `pfmpetz.url`.
3. Errors are shown with strings 5505/5506.

Related handlers:
- `DoIDM_WEB_PUBLISHER` 0x00474B50: a running Publisher (window title string 7801) to the front, else ShellExecute `<exe>\publisher.exe` (string 7859). PORT: `faithful/publisher.html` in a tab of its own (one tab: a second time it comes to the front); without its data the original's message for a program that is not there. The program itself: `publisher.md`.
- `DoIDM_WEB_FUNPACK` 0x00474D10 [V], ported: opens `<exe>\Web Fun Pack\intro.htm` in the browser (the path stands under HKLM App Paths `Petz 4 Fun Pack`, written by the installer). Error 0x3E (strings 5551 / 5552 / 5661) if it is not there.
  - The pages are 62 plain HTML files with 491 pictures: clip art, animations, buttons, backgrounds, banners for one's own web page, and help. No scripts, frames or forms; all links relative but 44 to three company sites. The same on both discs.
  - PORT: `data/Web Fun Pack/`, in a tab of its own; the company links are off (`notes/funpack.md`).
- 0x00474A30: reads `HKLM\Software\IBM\VoiceType Engine Di...` and runs `smart.exe`, `enroll.exe` or `rundll32 shell32.dll,Control_RunDLL` (ViaVoice tools).

## 3. The toolbar and drawers

The player's "toolbar" is the carrying case (`Sprite_Case`, the supply case) plus two areas that work
as drawers: the Toy Closet and the Clothes Closet. There is no other toy menu. A toy reaches a scene
in one of three ways: it is a scene default (the area's `RealFillOnce`), the player carries it in the
case, or the player takes a fresh copy from a closet. Areas are picked from the owner-drawn "Go To"
popup (the case's ButtD), from the accelerators, or by a transition scene.

### 3.1 Globals

| VA | name | what |
|---|---|---|
| 0x00643AC0 | `g_Oberon` | +0x10 current area (`g_CurrentArea` 0x00643AD0), +0x20 pending area (0x00643AE0), +0x30 previous area (0x00643AF0); each is an `XTSmartPtr` node (+4/+8/+0xC around the pointer). +0x34/+0x38 the area table (0x00643AF4 / 0x00643AF8), 16-byte smart pointers with the `Area*` at +0xC. An area's name is at `area+0x322`. |
| 0x00643E2C | `g_Case_ptr` | the case (one for the whole session, made by `Oberon::InitOberon` 0x00549150) |
| 0x00643FD0 / 0x00643E80 | `g_TClo` / `g_CClo` | the closet sprites, set by the closet DLLs' RealInitArea |
| 0x006437E8 / 0x006437EC | `DownloadInfo::s_DownloadedArea` / count | installed `Area/*.env`, LoadInfo entries of 0x430 bytes |
| 0x006435B8 / 0x006435BC | `DownloadInfo::s_DownloadedToyz` / count | installed `Toyz/*.toy` **and** `Clothes/*.clo` (LoadAll puts both in one list) |
| 0x006435D0 / 0x006435D8 | `s_DownloadedUserArea` / count | the user's custom scenes (Editor output) |
| 0x00641B10 | `WinMenu::s_Self` | +0x5C Go To popup, +0x60 MENU 122, +0x64 Custom Scenes submenu, +0x6C/+0x70 the item-text list (`itemData` indexes it) |
| 0x00643260 / 0x00643288 | `Area::s_PetzList` / `Area::s_IconList` | pets and case pet-button icons carried across a switch |

LoadInfo (ctor 0x005455A0; filled by `XDownload::GetDefaultLoadInfoFromDLL` 0x004392F0, VERIFIED):
+0 `short` id (RCDATA 1003 record 0's +0x44), +2 the DLL's **STRING 1000** (the area / toy / breed
name, e.g. "Family Room"; not the class name), +0x102 STRING 1001 (must equal the file name),
+0x202 DLL path, +0x308 class index, +0x310 1 for a `.dog`, +0x314 flags (record 0's `kind`,
areas.md; plus 0x100 = "still present" used by DirSpyTask), +0x330 STRING 1004, else 1001
(the display text). An entry is kept when `kind` bit 0 is set or `g_ShlGlobals+0x30` (always,
retail); equal ids are dropped; a toy DLL's further records become entries of their own
(`LoadInfo::ExtraToyDllItem`). `tools/shell.py` / `faithful/shell.js` `Downloads`.

`DownloadInfo::LoadAll` 0x005375E0 (decomp) fills the lists with `FindDownloadedFile`
(`\Resource\Toyz\*.toy` and `\Resource\Clothes\*.clo` into the toy list, `\Resource\Area\*.env`
into the area list, `.cat` / `.dog` into the pet list). Then it sorts them with qsort. The area list
is sorted by `_stricmp` of LoadInfo+2, the area name (comparator 0x005377C0, VERIFIED): Adoption
Center, Arabia, ArabiaTrn, Back Yard, Beach, Clothes Closet, Editor, Family Room, Gypsy Circus,
Gypsy CircusTrn, Kitchen, Snow Scene, Snow SceneTrn, South Seas Island, South Seas IslandTrn, Toy
Closet, Wild West, Wild WestTrn. The toy list is sorted by the short id, **descending** (0x00537840,
VERIFIED: `arg2.id - arg1.id`; both CDs: 343 entries, 15190 .. 10000).

### 3.2 The carrying case (`Sprite_Case`, tools/petcase.py)

Geometry, buttons and door: notes/petcase.md. The case belongs to no area. `InitOberon` makes it
once. Each `Area::RealGoToArea` appends it to the new area's host list (Oberon::MoveCase, below),
except in the Adoption Center and the screen saver.

| button | action on release (`Sprite_Case::RunClicks` 0x0055CE30, table 0x0055D2F4) |
|---|---|
| ButtA / ButtB | the two pet slots. A slot with no pet opens `PickPetz` 0x0055E650, a popup of the adopted pets not out; picking one runs `LoadPetz` 0x0055E9E0. A slot that has a pet gives a warning. No adopted pets at all: `GoToAreaByName("Adoption Center")`. §6. |
| ButtC | **the camera**: shell request 5 (`PetzApp::HandleShlRequests` 0x00472950 case 5 [D]): sets `dlg+0x29` (a snap at the next frame, §8.2), or, when the Petz Photo dialog `dlg+0x24` is open and the shell window is in front, "take another" through it |
| ButtD | **Go To**: `Oberon::PickArea` 0x0054B050 at (ButtD.right, ButtD.top), below |
| ButtE | opens / closes the case (Case Size 1 / 0) |

**Port** (`tools/caseshelf.py` / `faithful/caseshelf.js`, in a session only; a playscene run
on its own keeps an empty shelf): InitCase's InitHost + InitFillOnce + RealFillOnce, the shelf in
FixRects / Draw, the take-out grab (`toybeh/_grab` run_clicks, the MoveAlpoToHere branch), the drop
on the shelf (`GetDropTest` → `MoveAlpoInside`), `Host::SaveToyz` at quit (`Oberon.quit`) and
`LoadToyz` (the case at InitCase's end, each area at its RealInitArea). The toys made before any area
exists are DLLNew'd in a SceneRun over the Crib (`Oberon.crib_run`); a toy taken off the shelf moves
to the current area's run. The case's host name is "Case <session id>" (`InitHost`'s `"%s %d"`): the
first session id from 1000, so "Host Case 1000's OnceOnly / ListSize / AlpoInfo". PORT:
- the container passes of MoveAlpoInside (+0x3670 / +0x3674) serve the Paint Can and its brush, the Surprise and its
  lid, the only classes that set them; `GetCaseable` is the class ctor's flag (toybeh/_flags); `GetContainsPet` looks
  for a pet in the toy's host; the +0x39AC & 0x200 save filter always passes for toys (only pets get the flag);
- AlpoInfo is a JSON list of {toy, name, index, sid, rect, adj[37]} under the same value names, not
  the 0x2B4-byte records; Sprite_Dirt (a dig's passing dirt) is not saved; a hole's buried toys
  are not saved (the original saves them and never reads them: OB-301);
- the session's ids are per area run: a toy moved into a run that already has its id gets a `~k`
  suffix;
- SetUsed 0x0055DF20 (a pet using the case) is an event `setUsed`: no case of the fixtures reaches it.

Since the shelf is populated, pets now see its toys through `GetHostList(F_OPEN)` (the case host is
EOpen 2), as in the original: the session fixtures' brain choices changed with it.

**ToyzA, the 3x3 supply shelf.** The case's Host (+0x3430, `InitHost(2, true, 10)` with save = true)
holds up to 9 toys in slots: +0x3D54 cols 3, +0x3D58 rows 3, +0x3D5C 9 slots, +0x3D68 slot rects,
+0x3D74 slot points. Each toy is drawn with its `_Away` strip through `MoveAwayFrameTo` /
`DrawAwayFrameTo`.

- **What fills it.**
  - Start-up order (VERIFIED, `Sprite_Case::InitCase` 0x0055C6C0): `Host::InitHost` 0x0053CC90,
    whose last call is `InitFillOnce`, then Host vslot 0x0C `Host::LoadToyz` 0x0053DB60. LoadToyz
    restores the toys saved at the last exit under the case host's `"Host %s's ListSize/AlpoInfo"`.
  - Defaults: `Sprite_Case::RealFillOnce` 0x0055CCC0 (VERIFIED). Each toy is placed with
    `InitFillToyz(name, 0, slot)` (Host vslot 0x24, 0x0053CEC0), then `FixRects(1)`.
  - First fill only (refill == false):
    - slot 0 "Paint Can"
    - slot 1 "Music Box"
    - slot 2 "Water Spray Bottle"
  - By run mode (`g_ShlGlobals+0x278`). These are also placed on a refill after the installed
    product changed (Host::InitFillOnce, areas.md):

    | slot | Catz only (0) | Dogz only (1) | both (2) |
    |---|---|---|---|
    | 3 | Tulip Seeds | Daisy Seeds | Daisy Seeds |
    | 4 | Wood Cat Brush | Tug Toy | Wood Cat Brush |
    | 5 | Catnip Plant | Wool Chew Doll | Jingle Ball |
    | 6 | Auto-Rolling Ball | Red Boomerang | Tug Toy |
    | 7 | Jingle Ball | Bone Treat Box | Wool Chew Doll |
    | 8 | — | — | Bone Treat Box |

  - After that the case holds whatever the player drops in. The case's own toys are saved per
    session (Host::~Host 0x0053CB20 → `SaveToyz`), not per area.
- **Dropping a toy into the case.**
  - On a release the dropping sprite's `AlpoSprite::RunClicks` 0x00521210 scans the candidate hosts
    from the front (VERIFIED, 0x005215A0..0x005215EE). It skips itself and the hosts it contains
    (`GetIsInside` vslot 0x1C0), and asks each one `GetDropTest(dropped)` (vslot 0x1A8):
    - 2: the candidate's Host vslot 0x14 `MoveAlpoInside(dropped, g_CursorSprite)`, then stop;
    - 1: stop, nothing happens;
    - 0: try the next host.
  - `Sprite_Case::GetDropTest` 0x0055D3B0 (decomp) first needs the dropped sprite's draw point or
    the cursor inside the case rect. Then it returns 2 when the sprite is `GetCaseable` (vslot 0x144),
    `!GetContainsPet` (0x214), and its point or the cursor is in ToyzA (+0x3D44..+0x3D50). Otherwise
    it returns 1 when the case's parent is an Area, else 0.
  - `Sprite_Case::MoveAlpoInside` 0x0055D510 (decomp, spot-checked). The distance used throughout is
    from each slot centre to the toy's draw point (`sqrt`). It tries, in order:
    1. Toy +0x3670 != -1: a slot whose occupant has adj 2 == toy+0x3670 and `GetMoreRoom` (0x1AC).
       The toy goes into that occupant's host (a treat into its treat box).
    2. Toy +0x3674 != -1 and the toy has `GetMoreRoom`: the nearest occupant with adj 2 ==
       toy+0x3674 goes into the toy, and the toy takes that slot.
    3. The nearest empty slot.
  - If no slot is found: the log "ShelfSprite::MoveAlpoInside...". A basket-like toy (`IsBasketLike`
    0x244) gets `SpurtFromShelf(30, (rand()>>2)%256 - 128)` (vslot 0x1F4). The call returns false.
  - On success:
    - `MoveAlpoToHost(toy, case, slot)`;
    - pet event 1;
    - slot point x = `(rand()>>2)%6 - 3`;
    - `MoveAwayFrameTo(slot/cols - rows + 5, slotRect, slotPoint)`;
    - `PutStuffInShelf` (vslot 0x1D0).
- **Taking a toy out.** The case host's children get `RunClicks` through `Host::RunClicks`. A press
  on a toy runs `AlpoSprite::RunClicks`, which:
  - calls `SetGrabbing(g_CursorSprite)` (0x224);
  - calls `JumpCutToCursor` and `PushTransitionToNeutral(GetGrabCurs)`;
  - moves the toy out of its host into the current area with `Oberon::MoveAlpoToHere` (0x0052142B).

  The toy stays a single object. No copy is made.
- `Sprite_Case::RunClicksGrabbed` 0x0055D350 sends pet event 2. `RunClicksDropped` 0x0055D370 sends
  pet event 3, or 5 when the speed +0x3BD8 is ≥ 30 (decomp). These run when the case itself is
  grabbed by its handle or dropped.
- `Sprite_Case::SetUsed` 0x0055DF20 (decomp) runs when a pet uses the case. It plays sound
  `(rand()>>2)%7 + 5`. With the case open (+0x3C68 == 1) there is a 10 % chance that a random toy
  from the case is thrown into the area: `MoveAlpoToHere` then `SetVelocity((rand()>>2)%11-5,
  (rand()>>2)%11-5)`. Then the case gets `SetVelocity((rand()>>2)%3-1, (rand()>>2)%3-1)`.
- `Sprite_Case::AddAlpoExtraCode` 0x0055F140: cleanup order 1 → 0 and adj 0xE 1 → 0 for what enters.
- **Options > Clear Supply Case (IDM 20013).** The WM_COMMAND handler calls the case's vslot 0x2F4
  `Sprite_Case::DestroyAllToys` 0x0055E380 (VERIFIED). It acts only when the current area is the
  **Toy Closet**: `GetArea("Toy Closet")` at 0x0055E3B7. It then `SetShouldIBeDeleted(1)`s every toy
  in the case (ToyzMatch). The menu item is also greyed outside the Toy Closet (0x00473F01, below).
- **Options > Cleanup Area (IDM 20014).** The case's vslot 0x2F0 `Sprite_Case::CleanUpPlaypen(true)`
  0x0055E0B0 (decomp):
  1. Every pet in the current area that is held by a sprite, or has +0x330C, and has no +0x3E10
     gets `ResetPet` (0x914).
  2. The area's toys (ToyzMatch) go through 4 passes, one per cleanup order 0..3 (vslot 0x1C8).
     - A toy in the current pass that is caseable and not inside the case goes into the case
       (`MoveAlpoInside`; it stays out when the case is full).
     - Separately, any toy with adj 2 == 0x10 is deleted.
  3. With `true`, every toy that is not `GetSaveable` (0x178) is deleted.
  4. The case's host state, frame (SizeA*/SizeAB*) and rect are reset. When the state changed it
     posts 0x85D to the Petz Photo dialog (`dlg+0x24`), which recounts the pets on stage for its Other / Both buttons [V 0x00487982].

  The item is enabled when the area's `GetPetzMenuEnabled` (vslot 0x8C) is true.

### 3.3 The Toy Closet and the Clothes Closet (`Sprite_TClo`, `Sprite_CClo`)

Both closets are areas (kind 5, built at start-up). Their DLLs only create the shelf sprite.
`Area_ToyCloset::RealInitArea` ToyCloset!0x100012C0 (VERIFIED) runs the base RealInitArea, then
`new Ledge(600,300,715,305)` into the ledge list, then `new Sprite_TClo` (a DLL subclass that only
overrides the dtor) → `g_TClo`. It then calls `InitTClo(GetNewSessionID(1000), area libs)` and
`MoveAlpoInside(area, g_TClo)`. The Clothes Closet (ClothesCloset!0x100012B0) is the same with
`Sprite_CClo` / `g_CClo`. Layout numbers are in `extract/scenes/Toy_Closet.json` "shelf" (cols, rows,
slot rects, buttons). The two classes are line for line the same code. The differences:

| | Sprite_TClo | Sprite_CClo |
|---|---|---|
| ctor / Init | 0x005650C0 / 0x00565550 | 0x0055F790 / 0x0055FC20 |
| strip | `\Art\Sprites\Area\ToyCloset\TClo.flm` | `\Art\Sprites\Area\ClothesCloset\...` (0x00630654) |
| list built by | `LoadToyzData` 0x005662E0 | `LoadClotData` 0x005609B0 |
| entries | `s_DownloadedToyz` with flags bit 1 and **not** `LoadInfo::IsClothingSpec` 0x00545760 | bit 1 and **is** clothing |
| saved names | `"Toy Closet's ListSize"` / `"Toy Closet's NameInfo"` | `"Clothes Closet's ..."` |
| per-row bottom inset (Draw) | 0x005A2C18 = {7, 8, 10, 10, 10} | 0x005A1A80 = {10, 10, 10, 11, 12} |
| RunClicks / RunAlways / RunUpdate | 0x00565840 / 0x00565730 / 0x00565E10 | 0x0055FF10 / 0x0055FE00 / 0x005604E0 |
| FixRects / Draw | 0x00565E30 / 0x005669E0 | 0x00560500 / 0x00561140 |
| GetDropTest / MoveAlpoInside | 0x00566080 / 0x00566180 | 0x00560750 / 0x00560850 |
| KillData / Nuke | 0x00566830 / `NukeToyz` 0x00566890 | 0x00560F00 / `NukeClot` 0x00560F60 |

Init (VERIFIED for TClo):
- LoadInfo with the closet's name, then `InitAlpoSprite`.
- z −50000 and re-sort set; stacked (+0x136) with dirty / whole.
- SetAdjValue (6, 9), (7,12), (8,100), (9,100), (10,100).
- The strip: JumpCut to `SizeA`, then `SetDrawRect(GetBounds(SizeA))`.
- `Sounds_Case.txt` (the case's sounds), `Oberon::AddAlpo`, `InitHost(0, false, 0)` (no save, but
  its `InitFillOnce` still writes `"Host Toy Closet 1000's OnceOnly"`), `FixRects(false)`.

Ctor: cols +0x3CF8 = 8, rows +0x3CFC = 5, cell rect vector +0x3D08 (40 cells), reload flag
+0x3CD0 = 1.

Fields (sprite offsets; inside RunClicks / RunAlways the code uses the Host part, so subtract 0x3430):

| field | what |
|---|---|
| +0x3C68 / +0x3C78 | ButtA / ButtB rects (scroll left / right) |
| +0x3C88[2] | button state (0 up, 1 held, 2 released) |
| +0x3C90[2] | pressed-frame offset |
| +0x3C98[2] | held off the button |
| +0x3C9C | auto-repeat tick |
| +0x3CAC / +0x3CB0 | the closet's LoadInfo list / count |
| +0x3CB8 | byte vector, "new" badge per entry |
| +0x3CC4 / +0x3CC8 | the entries' `_Away` filmstrips (`DLLNew(3, path, index)`: type 3 = filmstrip, so only the shelf image is loaded, not the toy) |
| +0x3CD0 | reload request |
| +0x3CD4 | scroll column |
| +0x3CD8 | shelf rect (`ToysA` bounds moved by drawRect.tl − frame bounds.tl) |
| +0x3CE8 | shelf dirty rect (bottom + 20) |
| +0x3D00 / +0x3D04 | cell width (w/(cols−1)+1) / cell height (h/rows+1) |
| +0x3D14 | per-cell "just taken" countdown |
| +0x3D20 / +0x3D24 | session ids of the toys put back (`MoveAlpoInside`) |

- **What is on the shelves.** Every installed toy (or clothing item) whose LoadInfo flags have
  bit 1: all `kind` 3 entries plus the Milk Bottle (131); never `kind` 1 / 0 sub-items (Paint Brush,
  the flowers, treats). It is not "what the player owns". The closet is an unlimited supply, and the
  same toy can be taken again and again. `LoadToyzData` (decomp; the found / not-found split is
  VERIFIED at 0x00566493..0x005664A3):
  1. Wait cursor.
  2. Read the saved name list (0x104-byte file names).
  3. Split the qualifying entries (in `s_DownloadedToyz` order, id descending) into *known* (name
     already saved) and *new*.
  4. The list is: the first `(known+1)/2` known entries (badge 0), then each new entry (its name is
     appended to the saved list; badge = `!(flags & 1)`, so only a downloaded toy without bit 0
     shows the `NewsA` badge, never a CD toy), then the rest of the known ones.
  5. Save the names, load each `_Away` strip.
  6. Scroll = `(n/rows)/2 − cols/2` (the middle, where the new ones are).
  7. `g_ShlGlobals+0x2C4` = 1 (JumpCutToCursor at the end of the frame).
- **Reload.** `RunAlways` (Host +4) handles +0x3CD0: clear the countdowns and lists, then
  `LoadToyzData`, then `SetDirty(true)`. The ctor sets the flag, so the first RunAlways after
  start-up loads (the closet areas are run only while current, so in practice on the first visit).
  `DirSpyTask::Handle_WM_USER_DIRCHANGE` 0x0048BC80 sets it on `g_TClo` / `g_CClo` when the Toyz or
  Clothes folder changes.
- **Cells.**
  - Cell i (0..39) is column `i/5`, row `i%5`, and shows entry `scroll*5 + i` when that is in range.
    The left edge is `area.left + cw*col − cw/2 − 2`, so columns 0 and 7 are half cut.
  - Draw (VERIFIED 0x005669E0): the closet's own `SizeA` frame is **not** drawn (the shelf is part
    of the background bitmap). The entry's `_Away` frame `AwayA + row`, centred on the cell. Its
    bottom is the cell bottom minus the per-row inset, drawn when it overlaps Draw's clip, clipped
    to the shelf dirty rect, colour key 0xFD.
  - A cell whose countdown is not 0 is drawn empty.
  - Then the `NewsA + row` badge from the closet strip, on the interior columns only, its **top**
    at the cell bottom minus the inset.
  - Then ButtA / ButtB (frame + pressed offset).
  - A taken item's cell stays empty for 14 frames: RunAlways counts each cell down, and at 1 it
    plays case sound 1 and `SetDirty(true)`.
- **Scrolling.** Not paging: holding ButtA / ButtB scrolls one column every 4th tick. The clamps are
  `[2 − cols, n/rows − 1]`. Sound 0 plays when it moves; the shelf rect is dirtied and all
  countdowns are cleared. With `s_UserGrab` or another sprite's `s_UserStop`, held buttons let go.
- **Taking a toy (VERIFIED 0x0056593F..0x00565A75, the same calls in CClo 0x00560041..0x00560145).**
  The test is a press edge (`+0x2DA && !+0x2DB`) with the cursor inside the shelf rect and a cell,
  the cell's countdown 0 and the entry index in range. Then:
  1. `XDownload::DLLNew(2, entry.path, entry.index)`, `dynamic_cast<ToySprite>` (NULL → next cell);
  2. `InitToy(1, NULL)` (first = true, so InitToyExtraCode's rand() draws run);
  3. its banner event (+0x3650, 0x90 dwords) is copied to `BannerAble::s_BEvent`;
  4. `SetGrabbing(g_CursorSprite, 0)`, `PlayFoleySound(0, −1)`, `JumpCutToCursor(0,0)`,
     `PushTransitionToNeutral(GetGrabCurs())`;
  5. `MoveAlpoToHost(toy, closet, −1)`, then `MoveAlpoToHere(toy, −1)` (into the current area, on
     the cursor);
  6. `g_ShlGlobals+0x49C = 10`; the cell countdown = 14; the entry's badge cleared;
     `SetDirty(true)`.

  The player drags it away. It is an ordinary toy of the closet area from then on, until dropped
  back or carried off in the case.
- **Putting back.**
  - `GetDropTest` 0x00566080 (decomp): the point or the cursor in the shelf rect, and
    `(GetCaseable || !GetSaveable) && !GetContainsPet` → 2. Otherwise 1 when the closet's parent is
    an Area, else 0.
  - `MoveAlpoInside` 0x00566180 (VERIFIED): toys only (`GetIsToyz`). It records the toy's session
    id +0x3698 in +0x3D20 if new, then `SetShouldIBeDeleted(1)`, and `PlayFoleySound(1, −1)` only
    when the second argument (the mover: the cursor on a drop, NULL from Nuke*) is not NULL. The
    toy is destroyed; the shelf entry was never removed.
- **Cleanup Toy Closet / Cleanup Clothes Closet (IDM 20045 / 20046, VERIFIED dispatch).**
  - `Sprite_TClo::NukeToyz` 0x00566890 / `Sprite_CClo::NukeClot` 0x00560F60 (decomp): every toy of
    the current area (GetHostList flag 8) with adj 4 == −1 and `!GetContainsPet` goes through the
    closet's MoveAlpoInside, i.e. is deleted.
  - Each item is enabled only while the current area is that closet (`PetzApp_OnInitMenuPopup`
    0x00473E70, VERIFIED).
- **GetShlMode.** The Toy Closet DLL overrides it (ToyCloset!0x100011E0: 1); the Clothes Closet keeps
  Area's 2.
- **Port** (`tools/closet.py` / `faithful/closet.js`, `tools/scenebeh/Toy_Closet.py` /
  `Clothes_Closet.py` and their mirrors; notes/closet.md). One `Closet` class for both: the list,
  the registry names, the grid, RunClicks (scroll buttons, take), RunAlways (countdowns), Draw (as
  `case_draw` `'clipframe'` ops: `tools/scene.py blit_clip`, `tools/xstage.py`), GetDropTest /
  MoveAlpoInside (wired into `toybeh/_grab.py` drop_test) and Nuke* (WM_COMMAND 20045 / 20046 in
  `gotomenu.do_wm_command`; `Oberon.command` picks a menu item). PORT: the items taken out get the
  AlpoSprite RunClicks defaults when their class has no port (`caseshelf.grabbable`); a clothing item
  is a generic toy (no `Sprite_Clot_*`, no dressing); the cursor looks are not
  modelled. The JS loads every item's kit with the area (the scene module's `preload`).
- **Dressing a pet (brief).**
  - A clothes item taken from the Clothes Closet is a `Sprite_Clot_Flat` or a `Sprite_Clot_More` (a 3D one).
    Both are `Clot` + ToySprite; their `Clot`-part vtables are 0x005A5E6C / 0x005A621C.
  - `Sprite_Clot_Flat::RunClicksDropped` 0x00573D60 / `_More` 0x00574140 (decomp):
    1. `Clot::DropOnPet(drawPoint)` 0x00573840: only while the current area is the **Clothes
       Closet** (0x0057385E, VERIFIED). It finds the first pet in the area whose draw rect contains
       the point and that is not behind the case there. Then
       `Clothing::PutOnNearestEmptySlot` 0x00405940 (pet `+0x4B74 → +0x462C`, the species'
       ClothingInfo list: `Clot+8` for dogs (`+0x142C == 2`), else `Clot+0x14`). Success → pet
       vslot 0x450 (0xF3) and `Clot+4` = pet.
    2. On success the pet gets `PushEvent(0xF, clot, cursor)` (vslot 0x77C), then
       `PlayFoleySound(1)` and the item sprite is deleted (the clothes now exist only as the pet's
       ballz).
    3. Otherwise it is the plain toy drop.
  - The rest (`Clothing::PutOnAll` 0x004042D0, `TakeOffAll` 0x004045C0,
    `RemoveItemFromPet` 0x00405B50, `ClothingInfo::PutOn` 0x00402360) belongs to the pet / .pet
    sections.

### 3.4 Supplies (toy classes in the exe)

All are ToySprite subclasses created like any toy (DLLNew + InitToy). The DLLs add InitToyExtraCode
and foley. Where they come from: the case defaults above, the closet shelves (all of them, kind 3),
scene defaults (scene JSON `toys`), and their own sub-items.

| class (vtable) | player sees | key methods | port |
|---|---|---|---|
| `Sprite_PCan` (0x005A97CC) | Paint Can, in the case (slot 0) and closet | `RealFillOnce` 0x0057B540 (first fill: vslot 0x2FC, pure in the exe, the DLL makes the **Paint Brush**, `InitToy(1,0)`, into its host); `RunClicksClicked` 0x0057B5E0 (owner-drawn popup of 14 colours, ids 100..113, shell request 9, `g_ShlGlobals+0x498` = the can); WM_COMMAND 100..113 → `[+0x498]` vslot 0x2F4 `SetColor(id−100)` 0x0057B940 (RemapColor 0x50.. in can and away strip, recolours its brush, adj 2 == 0x13); `Paint` 0x0057BAB0; `GetDropTest` 0x0057B7B0; `MoveAlpoInside` 0x0057B890; `SetUsed` 0x0057B910; `RunUpdate` 0x0057B590 | missing (only cited by `_grab.py`) |
| `Sprite_PBru` (0x005A9468) | Paint Brush (kind 1, comes in the can) | `RunUpdate` 0x0057AC00, `SetUsed` 0x0057AC70, `SetColor` 0x0057ACA0, `Paint` 0x0057ACF0, `AddInHostExtraCode` 0x0057B010 | missing |
| `Sprite_Bowl` (0x005A49E0) | food / water bowls, Catnip Plant, Flowers, Plate of Leftovers | `RunAlways` 0x005718A0, `RunUpdate` 0x00571A00, `SetUsed` 0x00571AD0, `Eat` 0x00571C00, `Draw` 0x00571E10 | **ported** `toybeh/_sprite_bowl` (+ 4 bowls, Flowers) |
| `Sprite_Milk` (0x005A9070, ToySprite3D) | Milk Bottle (kind 131, Adoption Center) | `RunUpdate` 0x0057A690, `GetHoldPoint` 0x0057A710, `GetFreeBallToAttachTo` 0x0057A780 | **ported** `toybeh/Milk_Bottle`, `_toy_sprite3d` |
| `Sprite_Spra` (0x005ABA98) | Water / Flea / Perfume spray bottles, Love Potion | `InitToyHostStuff` 0x00580A60; `RunClicksDropped` 0x00580AB0 (base drop, then its mist child +0x3C70 is put in the area at the bottle's point + offset with `UsedA`, foley 1 when speed ≥ 30); `SetShouldIBeDeleted` 0x00580BC0; `GetDontBringToScreenSaver` 0x00580990 | missing |
| `Sprite_TBox` (0x005AC8B8) | treat boxes (Bone, Beef, Fish, Chicken, Candy Hearts, Olive Treat Dish...) | `GetNewTrea` 0x00582130 (vslot 0x2F0; 0x2F4 pure = the DLL's treat); `GetDropTest` 0x00581DD0; `MoveAlpoInside` 0x00581EB0; `RemAlpoExtraCode` 0x00581F40; `FixRects` 0x00581F70 | **partly**: `toybeh/Olive_Treat_Dish` (notes/toys_D.md), `Coal_Bag` |
| `Sprite_SBox` (0x005AB040) | seed packets (Tulip, Daisy, Rose, Violet, Carnation, Carrot) | `GetNewSeed` 0x0057FCA0 (0x2F4 pure); `GetDropTest` 0x0057F940; `MoveAlpoInside` 0x0057FA20; `FixRects` 0x0057FAE0 | missing |
| `Sprite_Seed` (0x005AACD8) | the planted flower / carrot (kind 1/0) | `RunAlways` 0x0057EFF0 (reads adj region 2), `SetUsed` 0x0057F3C0, `SetLive` 0x0057F520 / `SetDead` 0x0057F580, `Eat` 0x0057F5A0, `GetRooted` 0x0057F6F0 | missing |
| `Sprite_Bask` (0x005A3F08) | Wicker Basket (holds toys / a pet) | `IsBasketLike` 0x0056FFA0, `GetInBasketPoint` 0x0056FFC0, `InitToyHostStuff` 0x005700E0, `RunUpdate` 0x00570100, `GetDropTest` 0x00570150, `MoveAlpoInside` 0x00570230, `PutStuffInShelf` 0x00570260, `Draw` 0x00570810 | missing |
| `Sprite_Pres` (0x005AA954) + `Sprite_PLid` (0x005AA5F8) | "Surprise" present box and its lid | `RealFillOnce` 0x0057DE20 (first fill: vslot 0x2F8, pure = the DLL's lid, `InitToy(1,0)`, 50 px above, into its host); `RunClicks` 0x0057DE90 (the lid's clicks first while the host state is 0); `RunUpdate` 0x0057DF80; `SetUsed` 0x0057E940; `Draw` 0x0057EA20; lid `RemInHostExtraCode` 0x0057DB00 | missing |

### 3.5 The area picker ("Go To" menu, MENU 122)

MENU 122 is not opened by a right-click: `WM_RBUTTONDOWN` only records the button (PetzApp+0x2D).
Its only openers are `Oberon::PickArea` 0x0054B050. Its only callers are the case's ButtD (0x0055D150)
and the Adoption Center's `Sprite_Adpt::RunClicks` (0x00559501).

`PickArea(pt)` (decomp, short): `WinMenu::SetGotoMenuEnableState` 0x00479920, ClientToScreen, then
shell request {9, `WinMenu+0x5C`} with `g_ShlGlobals+0x48C/+0x490` = the point and +0x494 = 0.
`PetzApp::HandleShlRequests` 0x00472950 runs it after this frame's DoDrawFrame:
`PetzApp::HandleTrackPopupMenu` 0x00475B30 → `TrackPopupMenu` (modal). The pick is a WM_COMMAND.

**Building it: `WinMenu::BuildGotoMenu` 0x00478DB0** (decomp; the area filter VERIFIED at
0x00479059..0x004790B1). It is called by InitOberon, `WM_DISPLAYCHANGE` (0x004732BB), the sys-colour
change, DirSpyTask (area folder change) and the web fun pack.

1. `max = (work area height (g_ShlGlobals+0x2A8 − +0x2A0) − 350) / 30`; half = max/2, rest = max −
   half. String 7176 "More " is kept for later.
2. Load MENU 122. Each existing item becomes owner-drawn (`MFT_OWNERDRAW`), with its text saved in
   the WinMenu list and an icon from `Oberon::LoadAreaIcon(text)` 0x0054AC80.
   - That function calls the named area's vslot 0x118 `LoadAreaIcon` (`DownloadArea::LoadAreaIcon`
     0x005295C0: `\Art\Sprites\Area\<base>\Icon_<base>.bmp`).
   - When no area has that name it uses the **Crib**'s (`Area::LoadAreaIcon` 0x00527E80): "Exit",
     "Playpen", "Home Scenes"...
   - 11008 "Custom Scenes" gets the submenu (+0x64).
   - Separators become disabled id 0x2AFC. The first separator gives the insertion points.
3. Each `s_DownloadedArea` entry (sorted by area name, §3.1) is classified (Oberon::GetArea must succeed:
   every installed area exists, see below):
   - skipped if `GetIsNeeded()` (vslot 0x38, `DownloadArea::GetIsNeeded` 0x00528960 = flags bit 2,
     i.e. `kind` 5: Adoption Center, closets, Editor), **except Family Room**;
   - skipped if flag 0x20 (`kind` 33, the `*Trn` scenes);
   - else flag 0x40 (`kind` 65) → **travel** group, otherwise → **home** group.
4. Group sizes are capped:
   - home > half and travel ≤ rest → home = max − travel;
   - home > half and travel > rest → home = half, travel = rest;
   - home ≤ half → travel ≤ max − home.
   Home items get ids 11100 + position, travel 11500 + position. Each is inserted after the first
   separator block, in list order.
5. A capped group's last item is replaced by "More Home Scenes..." (id 11498, icon "Home Scenes") or
   "More Travel Scenes..." (id 11998).
6. Custom Scenes submenu: none → a disabled "There are no Custom Scenes" (string 7180, id 20116);
   else up to `max` user areas with ids 12000 + i, and "More Custom Scenes..." (id 13998) when there
   are more.

Resulting order with both CDs and a tall enough screen:

1. Adoption Center, Clothes Closet, Toy Closet
2. — then the home group: Back Yard, Beach, Family Room, Kitchen
3. — then the travel group: Arabia, Gypsy Circus, Snow Scene, South Seas Island, Wild West
4. — then Editor, Custom Scenes ▸
5. — then Playpen, Desktop
6. — then www.petz.com, Petz Publisher
7. — then Exit

At 600 px (max 8) the travel group is cut to 3 + "More Travel Scenes..."; at 480 (max 4) both
groups are.

**Drawing:** `WinMenu::DoWMMeasureItem` 0x00476B10 / `DoWMDrawItem` 0x00476DE0 →
`DoWMDrawItemGotoMenu` 0x00477570 for ids 11000..13999 (icon + text; not transcribed).

**Enable state: `WinMenu::SetGotoMenuEnableState` 0x00479920** (decomp), run before each popup.
The current area's name, with "Fullscreen" and "Active Background" read as "Desktop", is greyed
(state 3). Every other item that was disabled is re-enabled, except id 20116. Nothing else is locked:
every travel scene is always offered.

**Commands (`PetzApp_DoWMCommand` 0x004740A0, the WM_COMMAND handler; switch VERIFIED):**

| id | from | action |
|---|---|---|
| 11000 / 11001 / 11002 / 11003 | menu, Ctrl+A / Ctrl+C / Ctrl+T / Ctrl+E | `GoToAreaByName` "Adoption Center" / "Clothes Closet" / "Toy Closet" / "Editor" |
| 11008 | "Custom Scenes" | a submenu, no command (falls through, returns 0) |
| 11009..11017 | accelerators only: Ctrl+B Beach, Ctrl+Y Back Yard, Ctrl+K Kitchen, Ctrl+F Family Room, Ctrl+W Wild West, Ctrl+R Arabia, Ctrl+O South Seas Island, Ctrl+S Snow Scene, Ctrl+G Gypsy Circus | `GoToAreaByName(name)` **directly**: the accelerators skip the travel transition (QUIRK) |
| 11018 / 11019 | menu, Ctrl+P (Playpen) | "Playpen" / "Fullscreen" (= Desktop) |
| 11020 / 11022 / 11021 | menu | `PetzApp::GoToWeb(0x1EAF)` 0x00475920 / `DoIDM_WEB_PUBLISHER` 0x00474B50 / `PostMessage(WM_CLOSE)` |
| 11100..13999 | the dynamic items | `WinMenu::SetAreaByMenuText(id)` 0x00479800 |
| 100..113 | the paint-can colour popup | `[g_ShlGlobals+0x498]` vslot 0x2F4 (SetColor), then +0x498 = 0 |
| 20013 / 20014 / 20045 / 20046 | Options | DestroyAllToys / CleanUpPlaypen(1) / NukeToyz / NukeClot (above) |

The accelerator keys in table 125 are ASCII control codes (flags 0x02 = FNOINVERT, not VIRTKEY).
Ctrl+N is 20035 (Adopt Petz Now).

`SetAreaByMenuText(id)` (decomp):
- 11498 / 11998 / 13998 → `DoGotoMoreScenesDialog` 0x004804F0 (DIALOG 215 "Goto Custom Scene",
  listbox 1256). Its proc is 0x0047FB90 and it is filled inline at 0x0048029D: home = flags & 0x60 == 0,
  travel = 0x40 without 0x20 (both leave out a needed area, flag 4, other than "Family Room"), custom = the user areas. OK → `GetArea` then `GoToAreaByName`
  (0x00480225).
- Otherwise: take the item's text and append **"Trn"** (0x0062296C). If `Oberon::GetArea` finds
  that area, go to it, otherwise cut the suffix back off. Then `GoToAreaByName`. So a travel scene
  picked from the menu goes through its transition scene, the others go straight.

`Oberon_GoToAreaByName` 0x0054AF90 (VERIFIED): finds the area by name in the table and **sets the
pending area** (+0x20) to it, or to NULL when there is none. An unknown name thus cancels any pending
switch. Nothing else happens until the next frame.

**Port**: BuildGotoMenu
at InitOberon (no draws) into a `WinMenu` (its items, the Custom Scenes submenu, the +0x6C text list);
PickArea from the case's ButtD and Sprite_Adpt's ButtD pushes request 9 with the menu as UI
(`{'kind': 'menu', 'menu': 'goto', 'items': [{id, text, disabled, sep, sub}], 'at'}`); the answer
(an id or None) goes through HandleWindozMessage then PetzApp_DoWMCommand, as a real WM_COMMAND.
DIALOG 215 is a UI request `{'kind': 'dialog', 'id': 215, 'title', 'list'}` answered with the list
index or None (`faithful/dialogs.js` draws it with its listbox 1256). With the work area 738 pixels high
(the port's default, `WORK_AREA_H`) the ids are Back Yard 11104, Beach 11105, Family Room 11106,
Kitchen 11107, Arabia 11505, Gypsy Circus 11509, Snow Scene 11511, South Seas Island 11512, Wild
West 11513. No rand() draws. PORT: the work area height is a parameter (`faithful/index.html`:
`screen.availHeight`); no owner-drawn icons; DIALOG 215's OK without a selection acts as Cancel.

**Custom scenes: how far the exe goes** (VERIFIED: 0x00536DB0, 0x00536F80, 0x004794BB, 0x0054AEB0;
`tools/shell.py` find_user_areas). A custom scene is a plain file `\Resource\Area\<name>.env` that the Editor
wrote: a dword 0x44000007 (`g_ShlGlobals+0x34`), then a mystring (dword length, characters) equal to
"Playscene Editor (c) 1999 PF. Magic / Mindscape / TLC / Mattel", then the Editor's own data. The exe tests
only that header (`UserAreaFindFiles::FoundAFile`; the game's `.env` files are DLLs, "MZ", and fail it), takes
the file name as the scene's name, lists it in the submenu and in DIALOG 215, and hands the name to
`g_PlaysceneEditor` vslot 0x34 CreateSiblingArea (Editor.env 0x1000BD20): a second `Area_Editor` of 0xCCC
bytes that loads the file at each entry. So the scene itself, its bitmap, surfaces, ledges and sounds, is Editor.env
code and data. Ported in `tools/userscene.py` = `faithful/userscene.js`: `user_env` / `userEnv` {file name: bytes} of
`Oberon`, one `SceneRun` per file; the format, the addresses and what is left out are in `notes/menus.md` "Custom
scenes". PORT, a deliberate difference: the
4.00 exe takes only its own number (`cmp` at 0x00536E90 and 0x00537048); the port also takes 0x44000004, which Ubi Soft's 4.2 writes
(`SCENE_VERSIONS` in `tools/shell.py` / `faithful/shell.js`). Any other number is refused. Only that dword differs; five real 4.2 scenes load
and play. PORT: a file that cannot be read has no run, a Go To there is an 'unported' event (the original ends the program);
the Editor itself is not ported. The tests' scenes are made up, one of them after the real ones.

## 4. Area switching

### 4.1 Every area exists for the whole session

`Oberon::InitOberon` 0x00549150 (decomp, call order VERIFIED by the callees):
1. Crib (`Area_Crib`, InitArea).
2. The case, `Sprite_Hart` (g_Hart), the cursor sprite, the banner sprite, "Empty" `Sprite_Util`.
3. `DLLNew(4, …)` of Family Room, Adoption Center, Clothes Closet, Toy Closet and Editor
   (`g_PlaysceneEditor`).
4. `Area_ScreenSaver` 0x0052BA30, `Area_Fullscreen` (the "Desktop" area, an `Area_Transitory`) and
   `Area_Playpen` 0x0052B320, each InitArea.
5. **`Oberon::LoadArea` 0x0054AD90**: every other `s_DownloadedArea` entry not yet in the table
   gets `DLLNew(4, path)`. Each DLL's `RealInitArea` runs `Oberon::AddArea` 0x00549BC0 and
   `InitHost` → `InitFillOnce` → `LoadToyz`. Then each custom scene through the Editor's vslot 0x34
   `CreateSiblingArea`.
6. `BuildGotoMenu`.
7. `"Oberon's Area"` (instance string, default "Family Room") becomes both current and pending, and
   its vslot 0xF8 `GoToArea` is called directly. There is no ExitArea or RunTransitions. Both pointers
   are set through the smart-pointer assign 0x0054B530 (`XTSmartPtr<Area>::operator=`). If that
   GoToArea throws, the catch block at 0x00549811 sets current/pending again from a local
   ([ebp−0x14]), the **Family Room** entry, and retries. The name lookup is a case-sensitive
   `strcmp`; a name that matches no area also ends in the Family Room.
8. After InitOberon (`InitPetModule`): `MouseSprite::InitMouseSprite`, whose Linez load reseeds
   the stream (`Randomize`), then PetzApp::Init's Number Times Run + 1 and, with no adopted pet,
   `GoToAreaByName("Adoption Center")`: the first frame is then a switch frame.

rand() before the first frame: the CShlGlobals ctor's `+0x368` (always 210, §11 Q3), InitMath's
`srand(timeGetTime() / 17)`, draws in XStage's circle lookup (0x0043A64B) and the PlanSwitchSprite
ctor (0x0050948B), then InitOberon: the case ctor (9), each area's DLL ctor / RealInitArea draws in
the table order, the first area's RealGoToArea / InitTempAlpo (Family Room: the window's
percentChance(25)). No rand() in GetNewSessionID, Area::Area / InitArea / RealInitArea, the exe
areas, LoadArea, RunTransitions, Area::RealGoToArea / RealExitArea, MoveCase or AreaMoveCode.

So every area's toys, props and flags are built at start-up and live in memory until exit:
- An area keeps its loose toys, prop state and timers between visits. Its RunUpdate does not run
  while it is not current: only `g_Oberon+0x10` is run.
- At exit `Oberon::KillOberon` 0x00549AF0 runs the current area's `ExitArea`. It saves
  `"Oberon's Area"` unless the area is "Screen Saver", then destroys the areas. Each area's
  `Host::~Host` 0x0053CB20 calls `SaveToyz` (host +8 save flag), which writes
  `"Host <name>'s ListSize/AlpoInfo"` for `GetSaveable` toys without flag 0x200. Area-flag saves are
  per DLL (scene JSON `flags`). `DownloadArea::~DownloadArea` 0x00528BF0 saves
  `"DownloadArea's AreaRect"`.
- The next start-up's `LoadToyz` restores them (areas.md "Toys in a scene").
- `TransitionArea::LoadToyz/SaveToyz` 0x0052A000/0x0052A010 and `Area_Crib`'s 0x005498C0/0x005498D0
  are empty: transition scenes keep nothing.
- `Oberon::NewArea` 0x0054B0E0 and both `Oberon::RemArea` (0x00549CF0, 0x00549EA0) have no
  callers. `LoadArea` runs again from `DirSpyTask::Handle_WM_USER_DIRCHANGE` when an area DLL is
  installed.

### 4.2 The switch (VERIFIED: RunTransitions, MoveCase, Area::RealGoToArea / RealExitArea call order)

Request: `GoToAreaByName` sets pending (+0x20). It can come from a WM_COMMAND (between frames),
from a transition scene's RunUpdate, from ButtA/B with no pets, or from the screen saver's end.
It is acted on at the start of the next `PetModule::DoDrawFrame` 0x0056F3C0.

`Oberon::RunTransitions` 0x0054A090:
1. pending == NULL or == current → return the minimized flag (`g_ShlGlobals+0x29`); the frame goes on.
2. old->vslot 0xFC `ExitArea` (`Area::ExitArea` 0x005270D0 = jump to vslot 0x104 `RealExitArea`).
3. `Oberon::FixShouldIBeDeleted` 0x0054A690 (frees what the exit deleted).
4. previous (+0x30) = old; current (+0x10) = pending (pending stays equal to it).
5. new->vslot 0xF8 `GoToArea` (0x005270C0 = jump to vslot 0x100 `RealGoToArea`).
6. `FixShouldIBeDeleted`; return true.

DoDrawFrame then returns at once: no frame-counter increment, no RunClicks / RunUpdate, no
DrawSprites in the switch frame. The new area is first run and drawn one 30 ms tick later.

`Area::RealExitArea` 0x005282D0 (`DownloadArea::RealExitArea` 0x005299B0 first calls
`XSoundStopAll` on the area's sounds):
1. vslot 0x114 `KillTempAlpo`.
2. Every sprite in the area, recursively (`GetHostList(…, Match(), 2)`):
   - `FixSound` (0x1B4);
   - a pet (`GetIsPetz`) gets **`ResetPet`** (0x914);
   - a mouse (`GetIsMice`) gets its vslot 0x46C;
   - a toy (`GetIsToyz`) with adj 5 == 100 gets +0x3CA8 = 0.
3. `g_Hart` → `MoveAlpoToHost(GetArea("Crib"))`.
4. vslot 0x108 **`Area::HidePetz`** 0x00528440 (VERIFIED): `GetHostSize(PetzMatch, 0)` counts
   the area's direct children that are pets and not to be deleted (`Match::ScreenAlpo` 0x00545980
   skips vslot 0x68 GetShouldIBeDeleted). None → return: `s_PetzList` is kept. Else the old
   list's pets get vslot 0x6C `SetShouldIBeDeleted(1)`, the list is refilled with the area's
   pets (`GetHostList(PetzMatch, 0x10)`: cleared first, direct children). `g_Sprite_643D94`
   (Sprite_Adpt) in this area: its vslot 0x2DC GetIconList; the case in this area: its vslot
   0x2E4 `GetIconList(&s_IconList)` (`Sprite_Case::GetIconList` 0x0055EF30: the two pet buttons
   +0x3D18, +0x3D28). **The pets are not moved**: they stay in the old area's host, which is no
   longer run.

`Area::RealGoToArea` 0x005280D0:
1. `g_ShlGlobals+0x274` = vslot 0xE4 `GetShlMode`.
2. `s_WMWinPosNoUpdate` = 1.
3. vslot 0x44 `LoadBackground` (the BMP → stage tile port: a full redraw).
4. `MoveAlpoToHost(g_CursorSprite, this, −1)`.
5. vslot 0xD4 `MoveMyWindow(maximized)`; if `GetShowWind` (0xD0), `ShowMyWindow` (0x90).
6. vslot 0x110 `InitTempAlpo`.
7. if `GetMoveCase` (0xC8): **`Oberon::MoveCase` 0x0054A650**: `Host::RemAlpo` from its old
   parent, `Host::AddAlpo(current, case, −1)` (appended last), `Oberon_NumberSprites` 0x0054A160,
   `Sprite_Case::AreaMoveCode` 0x0055E4B0. The case's toys and the pets behind its door travel
   inside it.
8. if `GetMovePetz` (0xCC): vslot 0x10C **`Area::MovePetz`** 0x005285F0 (decomp). Each pet of
   `s_PetzList` gets `Oberon::MoveAlpoToHere(pet, −1)` and `PetSprite::SwitchToNewEnvironment`
   0x0051B700 (vslot 0x918: position at the left edge −500 / horizon, areas.md "Host
   characters"). The case's vslot 0x2E8 `SetIconList(&s_IconList)`. Both lists are released.
9. vslot 0xD8 `MoveMice`; `Oberon::FixSpritesOffscreen` 0x0054A9A0; `Host::FixZOrder(true)`.
10. The Petz Photo dialog (`g_DlgGlobals+0x24`) is re-shown and sent 0x85D when +0x28 and +0x30 are
    set; +0x30 = 0; `s_WMWinPosNoUpdate` = 0.
11. The window-size check (GetMinWindowSize vs GetMinWindowSizeAbsolute) → warning 0x43 / 0x15A3 /
    0x15B1.

Overrides:
- `GetMoveCase` / `GetMovePetz` are false in the **Adoption Center** (AdoptionCenter!0x10001220 /
  0x10001230) and the screen saver (0x0052BB50 / 0x0052BB60). The case and the pets stay in the
  previous area, and `s_PetzList` keeps them until the next MovePetz.
- **`TransitionArea::RealGoToArea` 0x0052A2A0** (decomp; the `*Trn` scenes):
  - GetShlMode;
  - counter +0x910 = 0;
  - visit length +0x91C = +0x914 on the first visit of the program run (flag +0x90C, set by the ctor,
    cleared here; LoadArea makes the object once), else +0x918
    (56 / 28 updates, scenebeh/_transition);
  - hides the Petz Photo dialog (`g_DlgGlobals+0x30` = 1);
  - LoadBackground, the cursor, MoveMyWindow / ShowMyWindow, InitTempAlpo, FixSpritesOffscreen,
    FixZOrder(true).
  - **No MoveCase, no MovePetz**: the transition scene shows no case and no pets.
  - `TransitionArea::RealExitArea` 0x0052A3B0: KillTempAlpo, g_Hart to the Crib. No ResetPet, no
    HidePetz (the DLL override, e.g. ArabiaTrn!0x100012A0, chains to it).
  - `TransitionArea::RunUpdate` 0x0052A210 asks for the destination (its name minus "Trn") every
    update from 57 / 29 on. So a menu trip to Wild West is: Family Room → (switch frame) Wild
    WestTrn for 56 or 28 updates → (switch frame) Wild West. Family Room's pets stay in
    `s_PetzList` from the first exit until Wild West's MovePetz.
- `Area_Transitory::RealGoToArea` 0x0052ADB0 stores the previous area (+0x30) in its own smart
  pointer +0x690 (to return to), then calls `Area::RealGoToArea`. `Area_Fullscreen::RealGoToArea`
  0x0052AFE0 also destroys the Petz Photo dialog, `EnumWindows`, `Sleep(200)` and `FillStage(GetShlMode)`.
  `Area_Playpen::RealGoToArea` 0x0052B540 un-maximises the shell window first.

### 4.3 Playpen, Desktop, Screen Saver (what they are)

- **Playpen** (`Area_Playpen`, ctor 0x0052B320, name "Playpen"): the classic Petz windowed mode.
  The shell window is a normal, movable and resizable window (`"Playpen's AreaRect"`, RealInitArea
  0x0052B4C0). `UsesBackground` is true (0x0052B3C0) and `Area::LoadBackground` 0x005273F0 tiles a
  `\Resource\Wallpaper\` image. It has no playscene DLL, no surface map and no props. Its own
  `DoPhysics` is 0x0052B910 and `GetHasClimbableWalls` 0x0052B3D0. The port can emulate it as a
  wallpaper scene in a resizable box. `Area::LoadBackground` (VERIFIED; `tools/shellmenu.py`
  wallpaper_tile / load_background): the file `shl+0x388` through `LoadBMPFilmstrip(.., 0xFA, true)`; when it
  is not there (always for "Logo") BITMAP 508 of the exe and the name "Logo" again. `XStage::LoadTilePort`
  0x004693D0 makes the tile port (256 / w + 1) x (256 / h + 1) copies big; `CopyTilePort` 0x00469580 repeats it
  from the screen's origin `shl+0x2BC` / +0x2C0. Only the Playpen and the Screen Saver (SSV option +9) use a
  background, so in the playscenes a newly picked wallpaper shows nowhere, in the original too. Ported
  (`tools/exeareas.py`, notes/playpen.md); PORT: its window keeps the size 1024 x 768.
- **Desktop** (`Area_Fullscreen`, an `Area_Transitory`, `RealGoToArea` 0x0052AFE0, area name
  "Fullscreen"): the pets live directly on the Windows desktop (a full-screen stage over the other
  windows). Ported (`tools/exeareas.py`, notes/playpen.md); PORT: a plain colour stands in for the desktop,
  the stage over the whole browser window.
- **Screen Saver** (`Area_ScreenSaver` 0x0052BA30, `RealGoToArea` 0x0052C6D0, `EndScreenSaver`
  0x0052CB20 → the area before): ported with Petz 4.scr's Slide Show and options (`tools/exeareas.py`,
  `tools/goalssv.py`, notes/playpen.md).
- `Area_Crib` (RealInitArea 0x005498F0): the off-stage host for removed / parked sprites. It is
  never current.

### 4.4 What the port has and lacks

- **Has.**
  - `tools/oberon.py` / `faithful/oberon.js`: the session. Every installed area is a
    SceneRun built once at start-up in InitOberon's order and kept; current / pending / previous,
    `GoToAreaByName`, `RunTransitions` with the skipped switch frame, the exits (XSoundStopAll,
    the DLL's, KillTempAlpo, ResetPet, the adj-5 toys, HidePetz → `s_PetzList` / `s_IconList`) and
    entries (GetShlMode, LoadBackground = a full redraw, InitTempAlpo, MoveCase, MovePetz with
    `SwitchToNewEnvironment`, FixSpritesOffscreen, FixZOrder), the Adoption Center and transition
    overrides, "Oberon's Area", the first-run switch to the Adoption Center, and the frame as
    `DoDrawFrame` (RunTransitions, the counter, CheckForPetToComeOut, XCursor::Update (no draws),
    `Oberon::Run`). A SceneRun in a session shares the session's rand(), events, frame counter,
    Crib and stage; each scenebeh module has the parts its DLL overrides:
    `init_area` (once, at start-up) / `real_go_to_area` / `init_temp_alpo` (every entry) /
    `real_exit_area` / `kill_temp_alpo` (every exit); per scene: notes/sceneinit.md.
    Fixtures: the `session:` cases of `tools/gen_sceneanim_fixtures.py`; page: `faithful/index.html`.
  - `tools/shell.py` / `faithful/shell.js`: the registry, `ShlGlobals` / `DlgGlobals`
    with LoadGlobals, `Downloads` (DownloadInfo::LoadAll's lists and orders), GetNewSessionID.
  - `tools/petcase.py` / web: the case (geometry, door, buttons, `AreaMoveCode`). Outside a
    session the Go To menu, the camera and `goToArea('Adoption Center')` are only events; in a
    session the PickPetz menu, the Go To menu (§3.5) and the camera are shell requests (§6.9).
  - The shell around the frame (§5.10): `PetzApp_TimerFrame` (`timer_frame` / `timerFrame`: the
    skipped timer messages, the photo check), `HandleShlRequests` (requests 4, 5 and 9), the modal
    loops as tasks that yield UI requests (`ui`, `answer`), the WarnErr boxes, `time(NULL)` from the
    start-up time.
  - `tools/gotomenu.py` / `faithful/gotomenu.js`: BuildGotoMenu, SetGotoMenuEnableState,
    PickArea, the WM_COMMAND ids, SetAreaByMenuText + "Trn", the accelerators, DIALOG 215.
  - `tools/caseshelf.py` / `faithful/caseshelf.js`: the case shelf, `Host::SaveToyz` /
    `LoadToyz` for the case and every area (§3.2 "Port").
  - `tools/scene.py` / `sceneanim.py`: one area alone (the playscene workbench).
  - `scenebeh/_transition`: the Trn timing and its `goToArea` event.
  - The scene code follows `goToArea` by building a **new** SceneRun of the destination (the
    workbench; `faithful/index.html` is the session).
  - `toybeh/`: Sprite_Bowl, Milk Bottle, Olive Treat Dish, many scene toys.
  - `extract/scenes/Toy_Closet.json` / `Clothes_Closet.json`: the closet geometry.
  - `tools/closet.py` / `faithful/closet.js`: both closets (§3.3 "Port"): the list and its
    registry names, Draw, scrolling, taking an item out, putting one back, Nuke* (WM_COMMAND 20045 /
    20046); the Toy Closet's GetShlMode 1.
- **Missing.**
  - In the session: the Editor is a table
    entry without a run; Sprite_Hart, the cursor sprite, FixSound, MoveMice,
    FixUglyAlpoUserGrab, the Petz Photo dialog (the camera is an event: `faithful/index.html` shows the
    canvas), the window checks; user (custom) areas, the menu's owner-drawn icons.
  - The supply classes of the default shelf toys, the case's SetUsed.
  - Dressing (the `Sprite_Clot_*` classes, `Clot::DropOnPet`, the clothes on the pet's ballz,
    the ClothingSpecs in the .pet: notes/closet.md); the closets' DirSpy reload; the Options menu's
    enable state.
  - PCan / PBru / Spra / SBox / Seed / Bask / Pres / PLid, and the rest of TBox.

## 5. The Adoption Center

### 5.1 Overview

The Adoption Center is an area DLL, `Resource\Area\Adoption Center.env`; its DLL facts are in
areas.md and extract/scenes/Adoption_Center.json. All of its UI is one exe sprite,
**`Sprite_Adpt`**, held by the smart pointer `g_Adpt` 0x00643D88 (the pointer itself is at
+0xC = 0x00643D94). The UI has four buttons, two "pet slots", a pet door (`Sprite_Door`), and
the pets.

There is **no litter**. Each pet offered is one breed file, drawn at random from the list of
installed breeds and brought out through the door. "Adopt" turns the pets currently out into
adopted pets.

`Area::GetShlMode` is overridden by the DLL to return **0**. `Area::RealGoToArea` 0x005280D0
copies that into `g_ShlGlobals+0x274`, so `+0x274 == 0` means "adoption mode" everywhere in the
exe:
- CheckForPetToComeOut;
- the 3 % EnterPetDoor goal (brain.md 3.2);
- StatePreExitPetDoor's target `door.l + 40`;
- StateExitPetDoor's exit action 0x18B;
- the Adopt Petz Now menu.

The DLL's `GetMovePetz` and `GetMoveCase` return false: neither the case nor the pets of the
previous area come in.

### 5.2 Area DLL entry points (areas.md; VERIFIED there)

- **RealInitArea 0x10001320**:
  - `new Sprite_Adpt` (0x3D34 bytes), stored in `g_Adpt`;
  - `InitAdpt(GetNewSessionID(1000))`;
  - area vslot 0x14 `MoveAlpoInside(adpt)`;
  - birds `+0x90C = pc(25)`; butterfly timer `+0x910 = tick + 0x690`.
- **RealGoToArea 0x10001C20**:
  - `g_ShlGlobals+0x368` (the come-out countdown) = 14 if `g_ShlGlobals+0x1C` (first run) and
    frame `+0x360 == 0`;
  - else `(%5 + 15) * 14` (one draw);
  - then `g_Adpt->LoadPetzBMPs` 0x00559E80, `g_Adpt->AreaGoToCode` 0x005597B0, and
    `Area::RealGoToArea`.
- **RealExitArea 0x10001CA0**: `g_Adpt->KillPetz` 0x00559C80, then `Area::RealExitArea`
  0x005282D0 (which calls `HidePetz` 0x00528440: the pets still in the area go into
  `Area::s_PetzList` 0x00643260, count 0x00643264, for the next area's `MovePetz` 0x005285F0).
- GetShlMode = 0; GetMovePetz = GetMoveCase = false.

### 5.3 Sprite_Adpt (exe class; DLL subclass vtable 0x10003718 overrides only the dtor)

**Ctor 0x00558B50 (VERIFIED). Fields:**

| offset | meaning |
|---|---|
| +0x3C2C | main filmstrip (ADPT) |
| +0x3C68 | 4 button rects, 0x10 each: ButtA, ButtB, ButtC, ButtD (names table 0x0062FF40) |
| +0x3CA8 | button state per button: 0 up, 1 held, 2 released on it |
| +0x3CB8 | press offset per button (0 / 1: frame +1 while pressed) |
| +0x3CC8 | byte per button: held with the cursor off the button |
| +0x3CCC | 2 icon rects: IconA, IconB (names table 0x0062FF50) |
| +0x3CEC | 2 pet slots, `XTSmartPtr<PetSprite>`, stride 0x10 (the pointers are at +0x3CF8 / +0x3D08) |
| +0x3D0C | picked slot (-1) |
| +0x3D10 / +0x3D14 / +0x3D18 / +0x3D1C | icon filmstrips CatF / CatM / DogF / DogM |
| +0x3D20 | HBITMAP array, one per offered breed (menu bitmaps) |
| +0x3D24 | the `Sprite_Door` |

**InitAdpt 0x00558E60 (VERIFIED):**
1. z bias `+0x3B70 = -40000`; `+0x3B7C = 1`.
2. SetAdjValue calls: (6, 9) (VERIFIED, §5.10), (7, 0xC), (8, 100), (9, 100), (10, 100).
3. Loads `\Art\Sprites\Adpt\Adpt.flm` and sets the frame field `+0x1A` = product
   (`g_ShlGlobals+0x278`: 0 Catz, 1 Dogz, 2 both). ADPT frames 0..2 are the three "SizeA"
   backdrops. Then `SetDrawRect(GetBounds)`.
4. Loads `AdptIcon_CatF/CatM/DogF/DogM.flm` and `Sounds_Adpt.txt` (0x005590D0).
5. `Oberon::AddAlpo`; `InitHost(2, true, 1)`.
6. `new Sprite_Door` (0x3CAC bytes) → `InitDoor(GetNewSessionID(...))` → `MoveAlpoToHost(door, adpt)`.
7. `FixRects(0)`.

**Screen layout.** These are the ADPT.flh comment-frame bounds in filmstrip coordinates. FixRects
offsets each one by the draw rect minus the filmstrip bounds (decomp).

| element | bounds |
|---|---|
| SizeA (Catz / Dogz / both) | (175,0,557,329) / (171,0,553,329) / (175,0,557,329) |
| ButtA (slot 0) | (182,228,280,249), pressed frame 4 |
| ButtB (slot 1) | (182,250,280,271) |
| ButtC (Adopt) | (449,228,547,249) |
| ButtD (Go To) | (449,250,547,271) |
| IconA / IconB | (186,230,205,248) / (186,252,205,270) |
| DoorA | (310,207,421,316) |

ADPTDOOR.flh holds the door: DoorA, OpenForwA..ForwA (0..9), ShutForwA (10..42), OpenBackA (43..).
The sex icons are ADPTICON_{CAT,DOG}{F,M}.flh (gfx also has NEWBREED and PG variants: unused here?).

**RunUpdate 0x005595B0:** `AlpoSprite::RunUpdate`, then the door host's slot 8, then `FixRects(0)`.

**FixRects 0x005595F0 (decomp):**
- the button rects come from frames ButtA..D;
- the icon rects come from IconA/B;
- the door rect comes from the ADPTDOOR bounds plus the same offset, then the door's own FixRects.

**AreaGoToCode 0x005597B0:** `Sprite_Door::SetDone(door)` 0x005624C0, then `FixRects(1)`.

**Draw 0x0055A550 (VERIFIED; jump table 0x0055A7F4 = A5BF, A5BF, A777, A777).** For each
button, frame `GetButtIndex` 0x0055A500 (comment index + press offset) is drawn in its rect with
transparent colour 0xFD.

Buttons A/B (the slots) also draw:
- a pet in the slot → the pet's adoption icon, pet vslot 0x458 `GetAdptIcon(press)`, in the icon
  rect, with the text = the breed's (`pet+0x39C8`, LoadInfo+0x330; the case draws the name, `pet+0x369A`);
- an empty slot → the text "Pick A Pet" (0x00630098).

The text is centred, colour 0xF5 (`XDrawPort::GetTextRect` / `XDrawText`: notes/draw_text.md). Last, the door's
vslot 0x70 (DrawStacked).

**RunClicks 0x005591A0 (VERIFIED).** `this` is the Host subobject (`Sprite_Adpt = this - 0x3430`).
The press/hold/release mechanics are the case's (notes/petcase.md). If `g_DlgGlobals+0x60` is
set, it is cleared and ButtC's state becomes 2: a simulated Adopt release from the menu. The
release actions:

- **ButtA / ButtB (slot i):**
  - empty slot → `PickPetz(i)`;
  - else `WarningMessageWithShutoff(0x13, 0x1586, 0x1589, g_DlgGlobals+0x167)` ("put this Petz
    away or use the other name tag", 5618);
  - then the sound, vslot 0x2A8.
- **ButtC (Adopt):**
  - no slot holds a pet with `+0x3E10 == 0` (fully out of the door) → sound +
    `0x00470B50(0x14, 0x1587 "No Petz to Adopt!", 0x1589, 0x84A50000, 1)`;
  - else push shell request 4 → `PetzApp::HandleShlRequests` 0x00472950 →
    `Sprite_Adpt::RunAdoptCertificate` (call at 0x00472A0B).
- **ButtD:** `Oberon::PickArea` (rect +0x870 / +0x86C): the Go To area menu, then the sound.

**PickLoadPetz 0x005597D0 (VERIFIED):** `+0x3D0C` = the first empty slot of 2; returns false when
both are full.

**PickPetz 0x00559800 (decomp):**
1. `+0x3D0C = slot`. Builds the popup menu `g_ShlGlobals+0x6E0` with one item per
   `DownloadInfo::s_DownloadedPetz` entry:
   - id 3000+i;
   - bitmap `+0x3D20[i]`;
   - icon `PetzIcons::GetIcon`;
   - text = LoadInfo+0x330 (the breed display text).
2. Position = the button's (l,t) → ClientToScreen → `g_ShlGlobals+0x48C / +0x490`; `+0x494 = 1`.
3. Shell request 9 (TrackPopupMenu). DirSpy monitors paused.

The `WM_COMMAND` comes back to `Oberon::HandleWindozMessage` 0x0054AAB0 (VERIFIED). For ids
3000..3999 while the current area is "Adoption Center", it calls
`g_Adpt->LoadPetz(id, true, true)`; in other areas the id goes to `ThisPetIsStillHere` and the
case's LoadPetz.

**LoadPetz 0x005599C0 (int menuId, bool user, bool errors) (VERIFIED).** It fills slot `+0x3D0C`:
1. A local LoadInfo; SetDirty (vslot 0x4C(1)).
2. **draw** `g_ShlGlobals+0x368 = (%30 + 15) * 14`; `+0x364 = +0x360`.
3. Copies `s_DownloadedPetz[menuId - 3000]` (0x430 bytes); its id = `GetNewSessionID(3000)`;
   `0x00447870` on LoadInfo+0x320 = **XGUID create** (VERIFIED: `UuidCreate`; only if the result
   equals `XGUID::c_InvalidID` does it fill the 16 bytes with `rand()>>2`, i.e. 16 draws, normally
   none).
4. `XDownload::DLLNew(path +0x202, entry +0x308)` → dynamic_cast PetSprite → the slot pointer.
5. Breed vslot 0x444 `(&loadinfo, !user)` = the breed's `InitPetSprite` call (see below; InitPetSprite
   param 6 → `pet+0x4912`).
6. `pet+0x39AC |= 0x200`: "do not save" (a pet on approval is never written to disk).
7. If `user`: vslot 0x8C4 `PushLayeredUAction(0x265, 1, 2)` (brain.md 4.1).
8. On failure with user && errors: error 0x00470D60 "%s%s or %sX%s" (.dog / .cat).

**KillPetz 0x00559C80:** each slot's pet gets `SetShouldIBeDeleted(1)` (vslot 0x6C); the slot is
cleared. **LoadPetzBMPs 0x00559E80 / KillPetzBMPs 0x0055A0E0:** for each offered breed:
- load the DLL and `LoadStringA(0x3EA)`;
- open `"%s%s%s.bmp"` = `\PtzFiles\Dog\` or `\PtzFiles\Cat\` (by LoadInfo+0x310) + that string +
  LoadInfo+2;
- `XOpenDIB`, `XRemapDibColor(0xFD → 0xF3)`, `XBitmapFromDib` → `+0x3D20[i]`.

### 5.4 The pets offered (VERIFIED)

**`DownloadInfo::LoadAll` 0x005375E0** fills `s_DownloadedPetz` (0x00643808; count 0x0064380C;
entries are 0x430-byte LoadInfos):
- `\Resource\Dogz\*.dog` unless Catz-only (product 0);
- `\Resource\Catz\*.cat` unless Dogz-only (product 1);
- each via `FindDownloadedFile` 0x00537110 → `XDownload::GetLoadInfoFromDLL`.

It then sorts with qsort and comparator 0x005377E0:
1. entries without the flag value 8 (bit 3) in LoadInfo+0x314 first (Bunny and Pig, `kind` 25,
   have it);
2. then, when neither has it, LoadInfo+0x310 descending (dogs, 1, before cats, 0); two entries
   that both have it skip this compare;
3. then `_stricmp` on the display text +0x330.

Both CDs (VERIFIED with `tools/shell.py`): Bulldog, Chihuahua, Dachshund, Dalmatian, Great Dane,
Labrador, Mutt, Poodle, Scottie, Sheepdog, Alley Cat, B+W Shorthair, Calico, Chinchilla Persian,
Maine Coon, Orange Shorthair, Persian, Russian Blue, Siamese, Tabby, Bunny, Pig.

**PetModule::CheckForPetToComeOut 0x0056EC60** in adoption mode (`+0x274 == 0`), every frame:
1. `+0x368 -= 1`. The left-out-pet indices (`+0x348`) are only looked at when `+0x274 != 0`, so
   `local_1c` stays -1. While `+0x368 > 0` it returns, except on the first run
   (`g_ShlGlobals+0x1C`) at frame 0xE.
2. `GetNonDependentPetsArray` 0x0056E600: the pets in the area (PetzMatch, vslot 0x138
   GetIsDependent false).
3. `GetIsFreeToTakeOutPet` 0x0056E790, all of these:
   - fewer than 2 pets;
   - `+0x4DC` and `+0x4D8` (dialog up) clear;
   - **`Sprite_Adpt::PickLoadPetz` has a free slot** (this sets `+0x3D0C`);
   - not "the first pet still has `+0x3E10 == 1`" (still in the door).
4. The not-out list and GetMostNeglectedPet are **skipped** (0x0056ED8C `je 0x56EFCB`
   → 0x0056EDD4: the neglected index stays -1, so no neglect draws).
5. **`GetRandomPetToComeOut` 0x0056EAE0**, adoption branch (0x0056EB4E):
   - **draw A**: `%100 < (pets out ? 5 : 50)` (0x0056EB5F; `and esi,-45; add esi,0x32`);
   - fail → no pet;
   - pass and `s_DownloadedPetz` count > 0 → **draw B**: `idx = rand2(0, count - 1)`, no draw
     when there is only one breed.
6. A pet chosen → `Sprite_Adpt::LoadPetz(idx + 3000, local_1c != -1 → false, false)`
   (0x0056F1C7). So a random visitor gets `+0x4912 = 1` (it may wait behind the door) and no
   0x265 action.
7. **Reschedule** (0x0056F131 → 0x0056F248, VERIFIED): `+0x368 = (%8 + 2) * 14` in adoption mode
   (or the screen saver); otherwise `(%30 + 30) * 14`. This overwrites the value LoadPetz set.

The random-breed pick is **uniform over the installed breed files**, in the sorted order above.
Product 2 (both CDs) offers dogs and cats.

### 5.5 rand() draws when a pet comes out in the Adoption Center, in order

1. CheckForPetToComeOut: draw A `%100` (only once the countdown has expired and the free-slot
   gate passes).
2. draw B `rand2(0, count-1)` (only on success, and only with count >= 2).
3. Sprite_Adpt::LoadPetz: `(%30 + 15) * 14` → `+0x368`.
4. (XGUID create: normally no draw.)
5. Breed vslot 0x444 → `PetSprite::InitPetSprite` 0x0054CF90. **Every draw, VERIFIED by emulation**
   (Unicorn: a CatSprite / DogSprite from the exe's ctor, InitPetSprite with srand / rand /
   timeGetTime traced; the area stubbed, which stops the run in `Oberon::AddAlpo` at the very end).
   Ported as `tools/petinit.py` / `faithful/petinit.js` (`NewPet`, hooked into the PetSprite ctor):
   1. *(the PetSprite ctor itself, at `DLLNew`)* `PetzInternals::Init` 0x0054CD80:
      `+0x3ED9 = percentChance(5)`: **1 draw**;
   2. `PetzInternals::Init` again (0x0054CFC3): **1 draw**;
   3. GlobalPetStateMachine (STBL 3000 / 1000), `InitScriptSprite` 0x004575A0 (0x0054D0FE): the
      ScriptRand table, **150 draws**;
   4. 3 × Sprite_Util / GetNewSessionID, fudgers, then **`GetHaulToPoint`** 0x0051D380 (vslot 0x944,
      0x0054D5D5) → `+0x4908`: **2 draws**;
   5. **`LoadLinezFileStuff`** 0x0051A940 (vslot 0x8E8, 0x0054D5FA): `LnzInfo::Load` with the seed
      `+0x3E14` (a new pet or a host: 0) or, in a playscene, the adopted PetzInfo's `+0x4C`;
      `Linez::ReallyLoadLinezFile` 0x0044B0F0: seed 0 → `max(rand(), 1)` (**1 draw**, ret
      0x0044B19E); `LinezCache::SetupCache` `srand(seed + 1)` + 26 letter draws, `_parseFile`
      `srand(seed)` per file, then **`Randomize` 0x0046BA90 = `srand(timeGetTime() / 17)`**. The
      kitten / puppy LNZ ([Little one]) is loaded the same way and ends in a second Randomize.
      **The clock reseed falls here, before LoadScripts and LoadPetzInfo**: everything below runs
      on the clock-seeded stream. (`XTexture::XTiled::InitAndTile` and `XSoundInit` follow, no
      draws.)
   6. `ScriptSprite::LoadScripts` 0x004584C0 (0x0054D662): the ScriptRand index, **1 draw**;
   7. **LoadPetzInfo** (vslot 0x908(param 7 = female %), call at 0x0054D66F; 0x0051BA00,
      VERIFIED): `GetMyAdoptedPetIndex(0) == -1` (a new pet) → **InitNewPetSprite** vslot 0x988
      0x0051B7B0, VERIFIED (and the port's values equal the emulation's), in order:
      1. `PetzInfo+8 = rand2(1,3)`;
      2. `+0xC = 10`, `+0x10 = 10`, `+0x14 = 1`, `+0x18 = 10`;
      3. `+0x1C = rand2(30,50)` (the biorhythm-7 neglect threshold);
      4. `+0x28 = rand2(80,100)` (the runaway threshold, see GetIsRunaway);
      5. `+0x20 = +0x24 = 0x65`;
      6. **breed vslot 0x448** (table below; `faithful/breedinit.js`);
      7. vslot 0x888 `InitTrickMemory` 0x00517020: 8 passes × gestures 0..4 × 3 calls of vslot
         0x894 **`GetRandomNewTrickForThisGesture`** 0x00517200, each `rand2(0, n - 1)` over a
         table at 0x0062A158..0x0062A57C (per gesture: dog / dog-adult-in-a-playscene / cat; n =
         2,3,4,3,3 for a dog, 1,5,3,3,3 for a cat, so **120 draws for a dog, 96 for a cat**); the
         row's 4 dwords + 10 go to `PetzInfo+0x50 + 0x14k`. The dog-adult tables need
         `+0x274 != 0`, not a host, `GetIsAdult` and `percentChance(MapTraitToRange(5, 25, 75))`:
         never for a new pet (the age biorhythm is not loaded yet);
      8. `+0x2C = 0`, `+0x30 = +0x34 = +0x3C = time(NULL)`, `+0x38 = +0x40 = +0x44 = +0x48 = 0`,
         `+4 = 0`, `+0x9C0 = +0x9C1 = 0`, VeterinaryHistory, AssociationMatrix, `+0x5BB94 = 0`;
      9. **`PetzInfo+0x5BBA0` (female) = pc(female %)**;
      10. `+0x5BBA1 = 0` (this clobbers the 1 that Bunny's and Pig's vslot 0x448 wrote: a bug,
          kept);
      11. if `+0x5BBA2 == 0`: the LNZ `[Force To Female]` (`PetzInfo+0x4648` = Linez +0x3234) → 1,
          `[Force To Male]` (`+0x464C`) → 0. The draw is made either way;
      12. `+0x5BBBC = rand2(100000, 999999)`; `+0x5BBC0 = +0x5BBC4 = +0x5BBC8 = +0x5BBF0 = 0`.

      Then `PetzInfo+0x4C = Linez::GetRandSeed` (the seed of step 5, no draw), then
      `XBallz::LoadChangedColors(PetzInfo+0x9C0)`.
   8. **CreateGenome** 0x0053AE50 (0x0054D6C8, new pets only): the breed's ConstructGenome override
      (`faithful/breedgenome.js`), whose looks part loads the adult LNZ; when a `raw_` file exists (Alley
      Cat, Poodle) it is loaded with the pet's seed (no draw) and ends in **another Randomize**,
      before the fur-trait draws. Then CreateSpriteAttitudes (0x0054D6D9) and
      CreateBehaviorAttitudes (0x0054D6F0). The emulated base ConstructGenome made 109 / 111 draws
      (cat / dog) + 101 + 66; the port's `make_personality` on the scene stream gives the same
      values in the same order.
   9. TextInfo, CommentInfo, AncestryInfo, Personality ctor: no draws.
   10. **`LoadPetBiorhythms`** (vslot 0x8E4, 0x0054D8BE): 2 to 4 draws (`tools/petsensors.py`).
   11. No other draw up to `MoveAlpoToHere`: 0x0054FC00, GoalManager / EmotionManager /
       StochasticsManager / CharacterDebugManager ctors and their vslot 4, StateMachine vslot 0x20
       (timeGetTime only), UpdateLinezFileStuff (vslot 0x8EC: a ReloadLinezFile, no reseed),
       `DoIKnowOfSprite` / `LearnAboutSprite` ×2 (+1 with a shelf), `time()` → `+0x5BBC4` /
       `+0x5BBC0`, 0x0054FCB0, InitDramaManager (vslot 0x4B4), ComputeMatchmakerID (vslot 0x584 →
       `+0x5BBF0`), the female / pregnancy branch (no pregnancy for a new pet).
   12. `Oberon::AddAlpo` 0x0054DF02, `MoveAlpoToHere`. Not the screen saver: brain off,
       `NewState(0xE)` (0x0054E47D) → StatePreExitPetDoor (brain.md section 4, door draws
       included).

**The breeds' InitPetSprite overrides (`tools/breedinit.py` → `faithful/breedinit.js`, read from the
DLLs, the 0x448 ops checked under Unicorn for every breed):**

- vslot 0x444 `InitPet` (0x10001120 in every breed but Bunny 0x10001330): InitPetSprite(li,
  EChrz, the breed LNZ, the species SCP, the breed SCP, the bool, **female %**), then the
  BEvent list. **Female % is 50 for all 22 breeds except Calico, 75 (0x4B).**
- vslot 0x440 `InitBreedSprite` (the travel hosts, `CreateHostCharacter`): the exe's
  0x0054C300 is an empty `ret 0x10`; Alley Cat, Chinchilla Persian, Russian Blue, Siamese (SCP
  `si\sb.scp`), Tabby, Bulldog, Chihuahua, Dachshund, Mutt and Sheepdog override it with
  InitPetSprite(..., **flag ? 100 : 0**): the host's sex is the area's flag, the draw is made.
- vslot 0x448 (the exe's is `_purecall`):

| breed | vslot 0x448 | draws |
|---|---|---|
| Calico, Chinchilla Persian, Maine Coon, Russian Blue, Tabby, Dachshund, Dalmatian, Great Dane, Labrador, Mutt, Scottie, Sheepdog | `ret` | 0 |
| Alley Cat 0x10001420 | `+0x1C = rand2(60,70)`, `+0x28 = 0x65` | 1 |
| B+W Shorthair, Bulldog | `pc(90)` → `+0x1C = rand2(50,70)`, `+0x28 = 100` | 1-2 |
| Orange Shorthair | `pc(90)` → `+0x1C = rand2(30,50)`, `+0x28 = rand2(70,100)` | 1-3 |
| Persian | `pc(90)` → `+0x1C = rand2(10,30)`, `+0x28 = 100` | 1-2 |
| Siamese, Poodle | `pc(90)` → `+0x1C = rand2(50,60)`, `+0x28 = rand2(80,100)` | 1-3 |
| Chihuahua | `pc(90)` → `+0x1C = rand2(30,40)` | 1-2 |
| Bunny 0x10001910 | `+0x5BBA1 = 1` (overwritten by InitNewPetSprite) | 0 |
| Pig 0x10001DB0 | `pc(90)` → `+0x1C = rand2(50,70)`, `+0x28 = 100`; either way `+0x5BBA1 = 1` (overwritten) | 1-2 |

### 5.6 What the pets do there

- They come out through the Adoption Center's `Sprite_Door` (notes/petcase.md and brain.md
  section 4 hold the door states). In adoption mode:
  - the PreExit target is `door.l + 40`;
  - the exit action is 0x18B;
  - the door-sound cue 7 is silent (`+0x274` only).
- A random visitor (`+0x4912 = 1`) can make the "wait behind the door" gamble. A pet the user
  picked from the menu (`user = true`) cannot, and it plays the layered UAction 0x265.
- The brain then runs normally, with one adoption-only rule: each goal generation, `pc(3)`
  (with `+0x4D8 == 0`) → **EnterPetDoor**. The pet walks back into the door, `EnterBackyard`
  deletes it (`+0x200` set: not saved), and its slot is free again for the next CheckForPetToComeOut.
- Leaving the area: KillPetz deletes the pets in the slots (not adopted).

### 5.7 Adopting

The entry points are ButtC, or menu **IDM 20035 "Adopt Petz Now" (Ctrl+N)**. Its handler, case
0x4E43 in the frame-window command switch 0x004740A0 (decomp), sets `g_DlgGlobals+0x60 = 1`
only when `+0x274 == 0`, and is otherwise ignored. The next `Sprite_Adpt::RunClicks` turns that
into a ButtC release. Menu enabling: 0x00473E70 enables 0x4E43 when the current area is the
Adoption Center (decomp).

**Sprite_Adpt::RunAdoptCertificate 0x0055A140 (decomp; the call order is checked against the
callee names).** For each of the 2 slots whose pet is out (`+0x3E10 == 0`):
1. Copy the pet's LoadInfo (`pet+0x3698`, 0x430 bytes).
2. **`DoNameAndAdoptPetDialog`(&li, PetzInfo = `pet+0x4B74`, &bool) 0x0047F2A0** (below).
3. On accept:
   1. the name → `pet+0x369A`; `CreateHeadShot` (vslot 0x450(0xF3));
   2. `PetzInfo+0x5BBA2 = 0`; `PetzInfo+0x9BC = QueryPerformanceCounter` low dword;
   3. `AncestryInfo(PetzInfo+0x5BBA4)+0x18 = time(NULL)` (the adoption date);
   4. `TextInfo::AdoptText(PetzInfo+0x5BBA8, g_ShlGlobals+0x240 user name, -1)`;
   5. the age biorhythm (`PetzInfo+0x9B0` +0x160) vslot 0x10 `= GetJuvenileAge()`;
   6. LoadInfo+0x314 bit 3 → `PetzInfo+0x5BBA1 = 1`;
   7. **clear `pet+0x39AC & 0x200`** (now saveable);
   8. append the LoadInfo to `PetzInfo::s_AdoptedPetLoadInfo` (0x00643CC8, count 0x00643CCC, cap
      0x00643CD0) and the PetzInfo smart pointer to `s_AdoptedPetPetzInfo` (0x00643CD8, count
      0x00643CDC, cap 0x00643CE0);
   9. `PetzInfo::SaveAnAdoptedPet(li, pi, true)` 0x005556E0 with `DirSpyTask::g_MonitorPetDir`
      paused.
4. After both slots, if any pet was adopted:
   1. the non-adopted slot's pet gets `SetShouldIBeDeleted(1)`, and both slots are cleared;
   2. `Oberon_GoToAreaByName("Family Room")` 0x0054AF90. The adopted pets reach the Family Room
      through `Area::RealExitArea → HidePetz` → `s_PetzList` → the Family Room's `MovePetz`
      (decomp; §4.2);
   3. `CSSvGlobals::SetNumAdoptedPetz`; **0x0046F2C0** (decomp: a ViaVoice / SMAPI update,
      `SMAPI!ord_1025 / 1016`, presumably the pet-name vocabulary).

**DoNameAndAdoptPetDialog 0x0047F2A0 (decomp):**
1. Return false if there is no PetzInfo or `g_ShlGlobals+0x4D8` (a dialog is up); then
   `+0x4D8 = 1`. Creates `g_AdoptFonts` 0x006422C0.
2. **Adopted count > 2** → DIALOG 177 "Petz Care Alert!" (proc 0x0047E630); cancel → false.
3. Sets the dialog globals:
   - `0x00641CB8 = -1` (the index excluded from the duplicate test);
   - name buffer `0x00641BA0` = LoadInfo+2 (the default name);
   - breed text `0x00641E84` = LoadInfo+0x330;
   - user name `0x006421A4` = the TextInfo text, or `g_ShlGlobals+0x240`.
4. **DIALOG 163 "Name Your %s %s"**, proc 0x0047DEB0, lParam = (`PetzInfo+0x5BBA0` female ? 3 : 1).
5. On OK:
   1. LoadInfo+2 = the name. TextInfo is created if missing, then `AdoptText(user)`.
      `AncestryInfo::SetName / SetAdopter`. `g_ShlGlobals+0x240 = user`.
   2. Find the PetSprite in `g_PetSpriteList` with the same id → `CreateHeadShot(0xF3)`; cursor
      vslot 0x2AC(0x10, -1).
   3. **DIALOG 164 the Adoption Pledge** (Adopt = IDOK / Don't Adopt), proc 0x0047E8E0, lParam =
      the headshot (`PetzInfo+0x1404` XDib). The pledge text (1118..1124) includes "Adopted this
      %d%s day of %s, %d.". Returns `IDOK != 0`.

**Name dialog proc 0x0047DEB0 (VERIFIED):**
- WM_INITDIALOG:
  - cursor 0x2AC(0x14, -1);
  - both edits subclassed by 0x0047DE50, which rejects `\ / : * ? < > | "` and `&`;
  - title 1108 = `sprintf("Name Your %s %s", GetPetzString(lParam & 2 ? 7140 Female : 7141 Male),
    breed)`;
  - edit 1102 = the default name; `PushEventToAllPetz(0x33, g_EmptySprite, g_CursorSprite, 0)`;
  - edit 1103 = the user name; lParam & 1 → static 1104 "Now that you have decided to adopt this
    %s..." with the breed.
- IDOK:
  1. Validator **0x0047DD80**(hwnd, [0x00641CB8]):
     - strips trailing blanks;
     - empty → message 0x1C (5515 "Please Choose Another Name");
     - case-insensitive equal to an adopted pet's name (any index but the excluded one) → message
       0x1D (Duplicate Name, DIALOG 170 / 5510 "Name Tag In Use");
     - a failure resets the text and refocuses.
  2. The user name: `StripTrailingBlanksAndNonLegalChars`; empty → message 0x1C / 0x158B; else
     `CleanEndDialog(1)`.
- IDCANCEL (2): the same cleanup path.

**The save (VERIFIED where marked):**
- **PetzInfo::SaveAnAdoptedPet 0x005556E0:**
  - path `"\Adopted Petz\%s.pet"` (0x0062FCF0) + LoadInfo+2 (the name);
  - with b = true: the pet in `g_PetSpriteList` with the id → `SavePetzInfo` (vslot 0x90C(0));
  - `+0x9BC = QPC` if 0;
  - **`PetzInfo::SaveAPet` 0x00554520**, with a retry dialog. The format is §7
    (`tools/petfile.py`).
- The PetzInfo is the live pet's: the pet stays out, unchanged, and the brain keeps running.

**Adoption Kit (DIALOG 179 "Create Adoption Kit", strings 5534, 5638, 7120..7127):** no code
reference was found in the decomp (no DialogBoxParam 0xB3, no menu id). It looks **dead in
R4.00.01**. GoalAdoptionKitFaceoff 0x004D40E0 / PlanAdoptionKitFaceoff 0x004F0540 are stubs
(brain.md: Filter returns 0, explicit only).

### 5.8 LoadInfo (0x430 bytes; ctor 0x005455A0, VERIFIED)

| offset | meaning |
|---|---|
| +0 | s16 session id (3000.. pets) |
| +2 | name[0x100] |
| +0x102 | breed[0x100] |
| +0x202 | DLL path[0x104] |
| +0x308 | DLL entry |
| +0x30C | -1 in every LoadInfo (its ctor; nothing sets it); the breed of a saved pet is known by the DLL path |
| +0x310 | 1 = dog |
| +0x314 | flags: bit 0; bit 3 = value 8 (→ PetzInfo+0x5BBA1 at adoption; the sort key, §5.4); 0xC00 = import pending |
| +0x318 | version 0x0ACB0002 |
| +0x31C / +0x31E | checksums |
| +0x320 | GUID[16] |
| +0x330 | display text[0x100] |

The label `PetzInfo_s_AdoptedPetCount` (labels.csv) says "0x330-byte" entries: the stride is
**0x430**. The on-disk LoadInfo is 0x320 bytes + the GUID (petfile.py).

### 5.9 PetzInfo fields used here (ctor 0x00553800, VERIFIED; Ghidra names it PetzIcons::Clear)

| offset | meaning |
|---|---|
| +4 | flag byte (LoadAdoptedPets: "aged this session") |
| +8 | rand2(1,3) |
| +0xC..+0x18 | 10, 10, 1, 10: biorhythm steps; +0x14 is the discipline step to biorhythm 7, +0x18 the play step |
| +0x1C | neglect threshold for biorhythm 7 |
| +0x20 / +0x24 | 0x65: caps for the two wall-clock biorhythm-7 (neglect) increments in LoadAdoptedPets |
| +0x28 | runaway threshold |
| +0x30 / +0x34, +0x38 / +0x3C | time_t pairs used by LoadAdoptedPets |
| +0x40 / +0x44 / +0x48 | discipline / last-out / last-saved times |
| +0x4C | LNZ rand seed |
| +0x9B0 | 9 biorhythm XBrain objects (0x2C each; index 7 is at +0x134, index 8 age at +0x160) |
| +0x9BC | QueryPerformanceCounter id |
| +0x9C0 | changed colours |
| +0x1404 | headshot XDib |
| +0x1414 | LnzInfo (forceToFemale +0x4648, forceToMale +0x464C) |
| +0x5BB78 | VeterinaryHistory |
| +0x5BB7C | AssociationMatrix |
| +0x5BB88 | Genome |
| +0x5BBA0 | female |
| +0x5BBA1 | |
| +0x5BBA2 | dependent flag: set at birth (DeliverOffspring), cleared at grow-up and at adoption |
| +0x5BBA4 | AncestryInfo (+0x18 adoption time, +0x1C GUID) |
| +0x5BBA8 | TextInfo (adopter) |
| +0x5BBAC | CommentInfo |
| +0x5BBBC | rand2(100000, 999999) |
| +0x5BC00 | the dependent (baby) PetzInfo |

### 5.10 The port

- Sprite_Adpt takes over the scene's 'adpt' sprite in a session (`scenebeh/Adoption_Center`
  RealInitArea); InitAdpt's SetAdjValue pairs are (6, 9), (7, 0xC), (8, 100), (9, 100), (10, 100)
  (the disassembly; the first was misread before). FixRects 0x005595F0 is VERIFIED (open question
  15): buttons = bounds(name + press) moved by (draw rect - main frame bounds), the icons likewise,
  the door's draw rect = its current frame's bounds moved the same way.
- Frames run while a dialog or menu is up: the modal loops of DialogBoxParam / TrackPopupMenu keep
  dispatching WM_TIMER; `PetzApp_TimerFrame` 0x00473B30 first consumes `g_DlgGlobals+0x34`
  (DoNameAndAdoptPetDialog adds 2 for the Care Alert, 1 for the name dialog, 1 for the pledge;
  every WarnErr box 1). `shl+0x4D8` (a dialog up) and `+0x4DC` (a popup tracking) keep pets from
  coming out. `HandleShlRequests` 0x00472950 runs after the frame: request 4 =
  RunAdoptCertificate (ButtC), 9 = TrackPopupMenu (PickPetz).
- The name dialog, VERIFIED (NamePetDlgProc 0x0047DEB0): WM_INITDIALOG plays the cursor's foley
  0x14, subclasses both edits with NameEditSubclassProc 0x0047DE50 (drops `\ / : * ? < > | "` and
  `&` with a beep), 1108 = sprintf(text, STRING (lParam & 2 ? 7140 Female : 7141 Male), breed),
  1104 = sprintf(text, breed) when lParam & 1, PushEventToAllPetz(0x33, empty, cursor). OK:
  ValidateNewPetName 0x0047DD80 (trailing blanks stripped; empty -> WarnErr 0x1C, the same name
  (length + _strnicmp) -> 0x1D), the user name stripped of trailing blanks / illegal characters
  (empty -> 0x1C).
- The pledge (AdoptPledgeDlgProc 0x0047E8E0): BITMAP 511 as background (the window resized to
  571 x 454), the headshot in 1125, the lines 1118..1122 read from their hidden statics and
  painted in g_AdoptFonts after a centring pad of spaces (1118: pad, user; the others: pad, name,
  breed), 1123 = name, breed, 1124 = GetLocalTime: day, suffix (st 1/21/31, nd 2/22, rd 3/23,
  else th), the month name (table 0x00622A96), year.
- RunAdoptCertificate: the adopted pet's PetzInfo+0x5BBA2 = 0, +0x9BC = QPC, the ancestry time,
  bio 8 = GetJuvenileAge 0x00556BD0 = 12, LoadInfo flags & 8 -> +0x5BBA1 = 1, no-save cleared,
  appended and saved; the pets not adopted are deleted; GoToAreaByName("Family Room").
- Fixture: `session: adoption: a Siamese named and adopted, quit and reload with the pet out`.

## 6. Pets in and out

### 6.1 The case and the door (summary of notes/petcase.md)

The playscenes run with `+0x274 = 2`. Pets come out of the **case's** `Sprite_Door`. ButtA/ButtB
on the case open `Sprite_Case::PickPetz` 0x0055E650, a popup of the adopted pets not out
(dependent and runaway pets filtered; GetIsRunaway is called at 0x0055E8B5). With no adopted pets
it goes to "Adoption Center". The `WM_COMMAND` (3000..3999) reaches `Oberon::HandleWindozMessage`
0x0054AAB0, then `ThisPetIsStillHere(id)` 0x00485D40 (the runaway check, below), then the case's
vslot 0x2E0 `Sprite_Case::LoadPetz(id, true, true, true)` 0x0055E9E0.

The door states 0xE / 0xF / 0x10, the case fields, and every case and door draw are in
notes/petcase.md and brain.md section 4. All are ported in `tools/petcase.py` and
`faithful/petcase.js`.

**Sprite_Case::LoadPetz 0x0055E9E0 (decomp; ported as `petcase.load_petz`):**
1. Refuses if the id is already in `g_PetSpriteList`.
2. Draws `(%30 + 15) * 14` → `+0x368`.
3. Finds the id in `s_AdoptedPetLoadInfo`. A product mismatch (a dog with product 0, a cat with
   product 1) → error.
4. Import flags 0xC00 → DIALOG 167 `ImportConfirmDlgProc` 0x00541E00 → female = (ret == 7), and
   `Ancestry+0x31 = female`.
5. `DLLNew` → attach the PetzInfo from `s_AdoptedPetPetzInfo` → vslot 0x444(li, !was_out) → if
   was_out, `PushLayeredUAction(0x265, 1, 2)`.

For an adopted pet, LoadPetzInfo finds the index, so **InitNewPetSprite and CreateGenome do not
run** (no sex/genome draws): the stored PetzInfo is used.

### 6.2 Who is out: g_PetSpriteList and the limit

- **`g_PetSpriteList` 0x00643B0C (count 0x00643B10) = `g_Oberon+0x4C`**: every AlpoSprite
  (`Oberon::AddAlpo` 0x0054A3D0); pets are picked out with `PetzMatch`. Removal:
  `Oberon::FixShouldIBeDeleted` 0x0054A690.
- **At most 2 pets out**, dependents (carried babies) not counted:
  - the case slots `+0x3D18 / +0x3D28`;
  - the Sprite_Adpt slots `+0x3CEC`;
  - `GetIsFreeToTakeOutPet` requires `< 2`.
- Menu text: 5655 "two Petz out at once", 5657 (two mothers with dependents).

### 6.3 PetModule (the per-frame pet scheduler)

| function | VA | notes |
|---|---|---|
| InitPetModule | 0x0056E390 | SBehaviorRegistry::Initialize, Oberon::InitOberon, mice, `+0x368 = 14` on a first run |
| GetPetToComeOutOnStartup | 0x0056E5A0 | `g_ShlGlobals+0x348`, 2 shorts = ids of the pets left out; used in mode != 0 at frame 1 or 0x38 |
| GetNonDependentPetsArray | 0x0056E600 | |
| GetIsFreeToTakeOutPet | 0x0056E790 | screen saver: count < 2 and adopted > 0 |
| GetPetsNotOut | 0x0056E830 | Ghidra mislabels it `pfvector_base<VoicePhraseToken>::_construct`; skips runaways (GetIsRunaway at 0x0056E8E3), dependents, and in screen saver pets with a baby or +0x5BB8C |
| GetMostNeglectedPet | 0x0056EA00 | |
| GetRandomPetToComeOut | 0x0056EAE0 | VERIFIED; screen saver: `%100 < (out ? 50 : 100)`, `% n`; adoption: above; playscene: notes/petcase.md |
| CheckForPetToComeOut | 0x0056EC60 | VERIFIED for the adoption path. Playscene path: `%100 < 30` → PetzInfo+0x44 = time() at 0x0056EDDD (VERIFIED), ported in petcase.py |

### 6.4 Putting pets away, saving

- **`PetSprite::SavePetToDisk` 0x0051C720** (vslot 0x910): requires `g_ShlGlobals+0x30 != 0`,
  `+0x2C`, and not `0x200` → `SaveAnAdoptedPet(GetMyAdoptedPetIndex(1), ..., true)`.
- **`PetSprite::SavePetzInfo` 0x0051C7D0**: for ids 3000..3999 and not `0x200`:
  - `PetzInfo+0x48 = time()`;
  - stores the 9 biorhythms (vslot 0x718);
  - `SaveChangedColors`;
  - attaches to `s_AdoptedPetPetzInfo[idx]`.
- **`PetSprite::~PetSprite`** (save tail near 0x0054C88C .. 0x0054C9DF): deletes the dependent pet
  (`+0x4906` id) found in `g_PetSpriteList`. If `g_ShlGlobals+0x2C` and `+0x30`:
  - not dependent → `CreateHeadShot(0xF3)`;
  - `SavePetzInfo(0)`;
  - not dependent → `SavePetToDisk`.

  So **a pet is saved when its sprite is destroyed**: put away (into the case / through the door,
  `SetShouldIBeDeleted`), area exit kills, or shutdown.
- **Shutdown, `PetzApp::Cleanup`** (around 0x00472640):
  1. `CShlGlobals::SaveGlobals` → **`SavePetsLeftOut` 0x00454CC0** (decomp): the PetzMatch pets
     in `g_PetSpriteList` that are neither dependent (vslot 0x138) nor behind the pet door (vslot
     0x13C) → their ids into `g_ShlGlobals+0x348` (4 shorts, zero-filled), written to the data
     file as "Pets in Playpen" (0x0061E120, `CDataFile::SetInstData`, 8 bytes). This happens only
     with `+0x2D == 0`, `+0x30`, `+0x2C`.
  2. → **`PetzInfo::SaveAdoptedPets` 0x00555AA0**: gate `UpdatePetsStuff` 0x005558C0;
     `CreateDirectory "\Adopted Petz\"`; `SaveAnAdoptedPet(..., false)` for each with
     `+0x5BBA2 == 0`; shrinks the arrays.
  3. → **`PetzApp::DontSavePetsInPetSpriteDestructor` 0x00475820** (sets `0x200` on every pet so
     the destructors don't save again).
  4. → `CSSvGlobals::SaveGlobals`.
- **Start-up, `CShlGlobals::LoadGlobals`** calls **`PetzInfo::LoadAdoptedPets` 0x00554DD0** (call
  at 0x00454623; decomp). For each `\Adopted Petz\*.pet` (FindFiles):
  1. `new PetzInfo` (0x5BC08 bytes) → **`LoadAnAdoptedPet` 0x005548C0** (→ LoadAPet 0x00553D90;
     the file format is §7).
  2. Duplicate session ids: QPC tie-break; the loser's id becomes -1 and gets a fresh `+0x9BC`.
  3. **`FixUpGuids` 0x00554BA0**.
  4. Name = the file name without its extension (`AncestryInfo::SetName`), then appended to both
     arrays.
  5. A carried baby (`PetzInfo+0x5BC00`) gets its own LoadInfo, built from the ancestry
     (`ConstructDNameFromBName`, `+0x5BBA2 = 1`, FixUpGuids), and is appended too.

  Then for every entry:
  - id -1 → `GetNewSessionID(3000)`; resaved if not dependent;
  - the two wall-clock neglect increments (`difftime` of +0x30/+0x34 and +0x38/+0x3C against
    `time()`): when the result is positive and biorhythm 7 (XBrain at `+0x9B0`+0x134) is below
    +0x20 / +0x24, biorhythm 7 vslot 0x14 (+= +0xC / +0x10) for non-dependent pets without a
    baby, and +0x30 = +0x34 / +0x38 = +0x3C (decomp: the difftime argument order is garbled);
  - `PetzInfo+4 = 0`;
  - with `g_ShlGlobals+0x35C`: the age (+0x160) += 3 (< 13) or 6, capped at 100, and `+4 = 1`.

  The arrays are shrunk, then 0x0046F2C0 runs if `DAT_006419B0` (ViaVoice).

### 6.5 Return a Petz (DIALOG 161 / 162)

**`DoReturnPetDialog(int idx)` 0x0047D3A0 (decomp).** Called from the "Return Petz..." popup
(menu ids map to adopted indices).
1. Skips dependents.
2. DIALOG 161 (proc 0x0047D250), then the confirmation DIALOG 162 (same proc). Cancel (2) at
   either → nothing.
3. If the pet is in `g_PetSpriteList` → message 0x49 / 0x15B4 / 0x15B5 (5672 "can't return while
   out") and return.
4. Else `CreateDirectory "%s\Returned Petz\"` and `MoveFileA` `"%s\Adopted Petz\%s.pet"` →
   `"%s\Returned Petz\%s.pet"`. On `ERROR_ALREADY_EXISTS` (0xB7) it tries `"%s%d.pet"` from 2
   upward until there is a free name. DirSpy is paused.
5. A pet with a dependent also removes the dependent's entry (UuidEqual on the GUID).
6. Both arrays are compacted (memmove / rebuild).

### 6.6 Runaways (DIALOG 180)

- **`PetzInfo::GetIsRunaway` 0x00556D50 (VERIFIED):**
  - biorhythm 7 (XBrain `+0x9B0`+0x134, vslot 0xC) **>= PetzInfo+0x28** (the `rand2(80,100)`
    threshold);
  - and `+0x5BBA2 == 0` and no dependent (`+0x5BC00 == 0`) → **true**;
  - if it would be a runaway but is dependent or carries a baby, the biorhythm is **reset to 0**
    (vslot 0x10(0)) and false is returned (side effect!);
  - below the threshold → false.

  Biorhythm 7 is the neglect level: it rises by `PetzInfo+0x14` per day of discipline and falls
  by `+0x18` when played with (notes/emotions.md, brain.md).
- Callers: 0x00481E52 (sub_00481D30, a menu builder?), `ThisPetIsStillHere` 0x00485D9E,
  `Sprite_Case::PickPetz` 0x0055E8B5, `GetPetsNotOut` 0x0056E8E3.
- **`ThisPetIsStillHere(short id)` 0x00485D40 (decomp):**
  - not adopted or not a runaway → true;
  - else, if no dialog is up, **DIALOG 180 "Runaway Petz"** (proc 0x00485BF0, lParam = idx);
  - then `CreateDirectory "%s\RunAway Petz\"` (0x00623038) and `MoveFileA` `"%s\Adopted Petz\%s.pet"`
    → `"%s\RunAway Petz\%s.pet"` (0x00623020), with the `%s%d.pet` retry (0x00623004);
  - both arrays are compacted; returns false (the pet does not come out).

  So a runaway is found when the user tries to take it out of the case: it is never offered by
  CheckForPetToComeOut (GetPetsNotOut skips it).

### 6.7 Pregnancy and newborns

Mapped and ported: conception in notes/goallove.md (tools/goallove.py, tools/breeding.py), the birth, the family branch and growing up in notes/newborn.md (tools/born.py). The pointers below are the original list.

`PetzInfo+0x5BC00` (the carried dependent), `GetIsDependent`, `CarryPet` goal, `Crib` area
(StatePreExitPetDoor), `LoadInfo::ConstructDNameFromBName`, DIALOGs 186/187 "Growing Up", strings
7158 "Newborn Infant Kitten Adult", 5657. `GoalCarryPet`, `FindPetByDependentID` 0x0049F6F0
(brain.md).

### 6.8 What the port has vs what is missing

Has:
- `tools/petcase.py` / `faithful/petcase.js`:
  - the case, the door states, Sprite_Case::LoadPetz;
  - CheckForPetToComeOut for playscenes (`+0x274 != 0`), with `Sprite_Adpt::LoadPetz` as an event.
- `tools/personality.py` `make_personality` and `faithful/breedgenome.js`: ConstructGenome for all 22
  breeds (on the scene stream for a pet made through `petinit`; on a stream of its own otherwise:
  PORT).
- `tools/petinit.py` / `faithful/petinit.js`: InitPetSprite's draws and InitNewPetSprite (every breed's
  vslot 0x448 and female %, `faithful/breedinit.js`), the live pet ↔ PetzInfo mapping; used by the
  travel hosts (`hostchar`).
- `tools/scenebeh/Adoption_Center.py`: the area's birds / butterflies and the RealGoToArea
  `(%5+15)*14` draw.
- `tools/scene.py`: only the ADPT backdrop frame by product.
- `tools/petfile.py`: the .pet reader and writer.

- *(since)* `tools/adoption.py` / `faithful/adoption.js` (Sprite_Adpt, RunAdoptCertificate and the
  dialogs) and `tools/petmodule.py` / `faithful/petmodule.js` (the adopted-pets arrays, the case's menu,
  runaways, saving and loading): §5.10, §6.9.  Items 1, 3, 5 and 6 below are done.

Missing (as first listed):
1. *(done)* **Sprite_Adpt** itself: buttons, slots, icons, "Pick A Pet", Draw, RunClicks, PickPetz menu,
   LoadPetz, KillPetz, the door host.
2. *(done: `shell.Downloads`)* **`DownloadInfo::LoadAll`** and the breed list and its sort order.
3. *(done)* The adoption branch of CheckForPetToComeOut: `petcase` makes draw A and draw B
   (`downloaded_petz_count`: PORT, the 22 breeds of both CDs filtered by `+0x278`) and asks a
   `run.adpt` (Sprite_Adpt::PickLoadPetz) when there is one (PORT: none yet, the slot is free).
4. *(done)* `InitNewPetSprite`: `tools/petinit.py`. The Adoption Center still has to call it
   : `NewPet(breed, BREED_INIT[breed].initPet.female)`.
5. *(done; Return a Petz has no menu yet)* The naming / pledge dialogs, `RunAdoptCertificate`, the `s_AdoptedPet*` arrays as a real model,
   `SaveAnAdoptedPet` / `LoadAdoptedPets`, `SavePetsLeftOut`, Return a Petz, Runaways
   (`GetIsRunaway` with its reset side effect).
6. *(done: Sprite_Adpt's door is a `petcase.Door` on ADPTDOOR, placed by FixRects)* Adoption-mode door specifics (target `door.l + 40`, exit 0x18B) exist in petcase.py only as
   `+0x274` branches; the Adoption Center's own door (ADPTDOOR, rect from FixRects) is not placed.

### 6.9 The port

- The arrays `PetzInfo::s_AdoptedPetLoadInfo` / `s_AdoptedPetPetzInfo` are `ob.adopted`: one entry
  per adopted pet (session id, name, breed module, the LoadInfo and PetzInfo dicts of
  `petfile`, the live brain while out). The pet's biorhythms ARE its PetzInfo's (+0x9B0): an entry
  whose pet is out reads and writes the live values.
- `ob.store` is the `Adopted Petz\` folder (file name -> bytes; IndexedDB in `faithful/index.html`);
  runaways and returned pets move to `store_runaway` / `store_returned`.
- Saving: `SavePetzInfo` (vslot 0x90C, 0x0051C7D0: PetzInfo+0x48 = time, ids 3000..3999, not when
  +0x39AC & 0x200), `SaveAPet` 0x00554520 (seal + write, with the portrait: `tools/headshot.py`), `SaveAnAdoptedPet`
  0x005556E0 (+0x9BC = QueryPerformanceCounter when 0), `~PetSprite`'s save tail
  (0x0054C88C..0x0054C9DF: CreateHeadShot, SavePetzInfo, SaveAnAdoptedPet unless dependent or
  no-save) when the freed sprite's XDLink fires (`FixShouldIBeDeleted`).
- At quit (`Oberon.quit`, notes/quit.md): `CShlGlobals::SaveGlobals` with `SavePetsLeftOut` 0x00454CC0 (Pets in
  Playpen), `SaveAdoptedPets` 0x00555AA0, every pet no-save, `CDlgGlobals::SaveGlobals`, `shl+0x2D = 1`, KillOberon.
- At start-up (before InitOberon): "Time Last Launched" -> `shl+0x358`, `shl+0x35C` = a new day
  (tm_yday differs, local time), `LoadAdoptedPets` 0x00554DD0 (files sorted by name: PORT for
  FindFirstFile's order; duplicate ids -> GetNewSessionID; FixUpGuids not modelled), then "Time
  Last Launched" = now.
- The neglect at load, VERIFIED (0x005552BA..0x005554B2): for (+0x30, +0x34, cap +0x20, step +0x0C)
  then (+0x38, +0x3C, cap +0x24, step +0x10): when `trunc((t1 - t0) / 86400) > 0` and
  `trunc((now - t1) / 86400) > 0` and bio 7 < cap: bio 7 += step (not for a dependent or a pet with
  a baby), t0 = t1. Then +0x04 = 0; on a new day the age (bio 8) += 3 (<= 12) or 6, capped at 100,
  +0x04 = 1.
- `Sprite_Case::PickPetz` 0x0055E650, VERIFIED: the items are the non-dependent adopted pets,
  `wID` = the pet's session id (not an index), text "%s the %s" (STRING 7001) + " and child" (7007)
  with a baby, checked when out, the bitmap index 4 + runaway + 2·female; TrackPopupMenu at
  (right, top) of the button (`HandleShlRequests` request 9, `shl+0x4DC` while tracking).
  `Oberon::HandleWindozMessage` 0x0054AAB0 sends 3000..3999 to `Sprite_Adpt::LoadPetz` in the
  Adoption Center, else `ThisPetIsStillHere` 0x00485D40 (a runaway: DIALOG 180, the file moves to
  RunAway Petz, the entry goes) then `Sprite_Case::LoadPetz`.
- `GetIsRunaway` 0x00556D50, VERIFIED: bio 7 >= +0x28: a dependent or a pet with a baby has bio 7
  reset to 0 (the side effect) and is not a runaway. The port evaluates it each frame for
  CheckForPetToComeOut's entries (PORT: the original calls it where the menu / GetPetsNotOut ask).
- `GetMostNeglectedPet`: days = `trunc(difftime(now, PetzInfo+0x44) / 86400)`.
- Putting away: the hand's StateDropped over a door -> state 0xD EnterPetDoor (pethand) -> the
  sprite's delete -> the save tail above. Fixture: `session: adoption, put away at the case door,
  quit, a day later taken out with the menu`.

## 7. The .pet file format

An adopted pet lives in `<game dir>\Adopted Petz\<name>.pet`, one file per pet. A dependent pet
(a puppy/kitten still with its parent, PetzInfo+0x5BC00) is stored inside its parent's file.
No `.pet` ships on either CD, so everything below comes from the disassembly. The PetzInfo and
LoadInfo streams were also run through the original's own code under Unicorn (see
"Verification"). Reader/writer: `tools/petfile.py` (`python tools/petfile.py FILE.pet`).

### 7.1 When it is written and read

| What | VA | Notes |
|---|---|---|
| PetzInfo::SaveAPet(LoadInfo&, PetzInfo&, const char* name) | 0x00554520 | Builds the path with sprintf `"\Adopted Petz\%s.pet"` (0x0062FCF0) and CShlGlobals::MakeFullPath 0x00453E90. Opens an `ofstream` in mode 0x82 (out, binary). Writes a debug line `"<--- Writing Pet to Disk file %-42s --->"` (0x0062FCB0) through 0x00411440. |
| PetzInfo::SaveAnAdoptedPet(LoadInfo&, PetzInfo&, bool refresh) | 0x005556E0 | With `refresh` set, it finds the live sprite whose +0x3698 equals the session id and calls vslot 0x90C (SavePetzInfo(0)). If +0x9BC is 0 it stores QueryPerformanceCounter's low part there. Then it calls SaveAPet. On failure it shows the retry dialog 0x00470CB0(0x33, name, 0x15A0, 0x1589, 0x15, 1), unless 0x00641A48 is set; an answer of 4 retries. |
| PetzInfo::SaveAdoptedPets | 0x00555AA0 | Runs on quit (PetzApp::Cleanup 0x004726A4) and from DirSpyTask::UpdateAdoptedPets 0x0048CFA6. It first calls UpdatePetsStuff 0x005558C0: for each live pet, VeterinaryHistory::RecordBiorhythms and SavePetzInfo(0), and +0x34/+0x3C = now once now > +0x30/+0x38. Then it creates `\Adopted Petz\` (0x0062EC90) and calls SaveAnAdoptedPet(..., false) for every pet whose +0x5BBA2 (dependent) is 0. |
| PetSprite::SavePetToDisk (vslot 0x910) | 0x0051C720 | Called when a pet is put away (PetSprite::~PetSprite 0x0054C9DF) and from PetSprite::Mate 0x0051C1D0. Requires g_ShlGlobals+0x30 and +0x2C, and pet +0x39AC bit 0x200 clear. Index = vslot 0x8F8 GetMyAdoptedPetIndex(1). Wraps SaveAnAdoptedPet(s_AdoptedPetLoadInfo[i], s_AdoptedPetPetzInfo[i], true) in a Reset/SetEvent of DirSpyTask::g_MonitorPetDir 0x00642564. |
| PetSprite::SavePetzInfo (vslot 0x90C) | 0x0051C7D0 | Session ids 3000..3999 only. Sets PetzInfo+0x48 = time(NULL). Copies the 9 live biorhythms (vslot 0x718) into the PetzInfo XBrains (SetVal, vslot 0x10). XBallz::SaveChangedColors 0x0042CE70 fills PetzInfo+0x9C0. Stores the pointer in s_AdoptedPetPetzInfo[i]. |
| Other SaveAnAdoptedPet callers | | DoRenamePetDialog 0x0047F25F, sub_00480BC0 at 0x00480D6E, sub_00542310 at 0x00542D08 (a new pet is made), LoadAdoptedPets 0x005552A1 (duplicate id), Sprite_Adpt::RunAdoptCertificate 0x0055A430 (adoption). |
| PetzInfo::LoadAdoptedPets | 0x00554DD0 | Called from CShlGlobals::LoadGlobals 0x00454623. FindFiles `\Adopted Petz\*.pet`; for each file: new PetzInfo (0x5BC08) and LoadAnAdoptedPet. If two files share a session id, the later one gets id -1, then GetNewSessionID 0x00526690 (from 3000), and is re-saved. Sets +0x9BC = QPC low and calls FixUpGuids 0x00554BA0. **The LoadInfo name (+2) is replaced by the file name minus its extension.** For a dependent (+0x5BC00), a LoadInfo is built from its AncestryInfo (GUID +0x1C, name +8, breed +0xC), +0x5BBA2 is set to 1, and it is added to the adopted list. |
| PetzInfo::LoadAnAdoptedPet | 0x005548C0 | Opens an `ifstream` in mode 0xA1 (in, nocreate, binary). After a successful full load: PetzInfoPOD+4 = 0, and the out time = max of the fstat times. A Petz II file's missing breed (LoadAPet does not look for a Petz 4 file's) moves the file to `\Petz Missing Breedz\` (0x0062349C) with warning 0x1588/0x15B2. Other errors go through 0x00470CB0 (codes 6, 9). |
| PetzInfo::LoadAPet | 0x00553D90 | The core reader; see "Load-time checks and rebuilds". |
| Globals | | s_AdoptedPetLoadInfo 0x00643CC8 (0x430 stride), count 0x00643CCC, capacity 0x00643CD0. s_AdoptedPetPetzInfo 0x00643CD8 (0x10 stride, PetzInfo* at +0xC), count 0x00643CDC, capacity 0x00643CE0. |

### 7.2 File layout

The file is binary throughout. Every field goes through `ostream::write(ptr, n)` (IAT 0x0059729C)
or `istream::read` (0x00597298) as a raw memory image: little-endian, with no padding between
fields. Fixed-size structures carry their in-memory padding. Strings are a `u32` length
followed by the bytes, with no NUL. The one exception is the embedded LNZ text: NUL-terminated
LF text followed by AA CC BB 03.

| # | Type | Content | Writer |
|---|---|---|---|
| 1 | 0x320 bytes | LoadInfo, raw | LoadInfo::StreamOut 0x005457C0 |
| 2 | 16 bytes | LoadInfo+0x320 GUID (only when +0x318 == 0x0ACB0002, which SaveAPet always sets) | same |
| 3 | var | PetzInfo stream | PetzInfo::StreamOut 0x00556DA0 |
| 4 | 15 bytes | `"PFMAGICPETZIII\0"` (0x005A0EB4) | SaveAPet |
| 5 | u32 + n | thumbnail: n = GlobalSize(hDib), then the packed DIB (BITMAPINFOHEADER, palette, bits). GlobalSize can round up, so slack bytes may follow the DIB. | XDib::Write 0x00435270 (PetzInfo+0x1404) |
| 6 | u32 + n | the dependent pet's thumbnail, only if +0x5BC00 is set | same |

If the XDib has no hDib, XDib::Write writes nothing and returns false, and SaveAPet fails.
SaveAPet temporarily clears PetzInfo+0x1404 (and the dependent's) so that the pointer field in
the stream is written as 0.

#### Checksums (SaveAPet)

Both checksums are the u16 sum of every byte sent to a `chksum_ostream`. That stream's
chksum_streambuf (ctor 0x00554890, vtable 0x005A0F24) has a 512-byte put area at +0x4C and an
accumulator at +0x24C. overflow (vf1C 0x00553240) adds the full buffer to the accumulator;
0x00553220 sums what is left. The result equals PetzInfo::CheckSum 0x00553C70 (a byte sum).

SaveAPet streams PetzInfo once into the checksum stream and stores the result at LoadInfo+0x31E.
It then sets +0x31C = 0, streams LoadInfo into the checksum stream, and stores that result at
+0x31C. All of this is done on a 0x430-byte copy of LoadInfo with +0x318 = 0x0ACB0002, and the
copy is what gets written. LoadAPet repeats both sums (+0x31C zeroed for the LoadInfo one).

#### LoadInfo (0x430 bytes in memory, ctor LoadInfo(short, const char*) 0x005455A0)

| Offset | Type | Field |
|---|---|---|
| +0x000 | s16 | session id (-1; adopted pets 3000+, GetNewSessionID 0x00526690) |
| +0x002 | char[0x100] | pet name (replaced at load by the file name) |
| +0x102 | char[0x100] | breed name |
| +0x202 | char[0x104] | breed file path, ConstructDNameFromBName 0x00545770: `\Resource\Catz\` or `\Dogz\` + breed + `.cat`/`.dog` |
| +0x306 | 2 | padding (written as-is) |
| +0x308 | s32 | DLL index (-1) |
| +0x30C | s32 | always -1 |
| +0x310 | s32 | ELoadType (0 cat, 1 dog; compared with g_ShlGlobals+0x278) |
| +0x314 | u32 | flags (FixUpVersionIIPetz clears 0xC00) |
| +0x318 | u32 | version: 0x0ACB0002 (Petz 4), 0x4D3 (Petz II) |
| +0x31C | u16 | LoadInfo checksum |
| +0x31E | u16 | PetzInfo checksum |
| +0x320 | 16 | GUID (version 0x0ACB0002 only) |
| +0x330 | char[0x100] | **not saved**: at load, the breed display name from DownloadInfo::s_DownloadedPetz 0x00643808 (0x00537470, falls back to +0x102) |

LoadInfo::StreamIn 0x00545800 reads 0x320 bytes. For version 0x4D3 it makes a new GUID with
0x00447870 (UuidCreate, falling back to 16 × `rand()>>2` bytes); for 0x0ACB0002 it reads the
16-byte GUID.

#### PetzInfo stream (PetzInfo 0x5BC08 bytes, ctor 0x00553800, vtable 0x005A0F08)

| # | Type | Field (PetzInfo offset) | Writer / reader |
|---|---|---|---|
| a | var | PetzInfoPOD, see below (+0 .. +0x1403) | PetzInfoPOD::StreamOut 0x00557A20 / StreamIn 0x00557B40 |
| b | u32 | +0x1404 XDib* thumbnail, always 0 in the file (read into a local) | (PetzInfoPODandThumb::StreamOut 0x00557C60 / StreamIn 0x00557C90 do the same) |
| c | 17 | `"p.f.magicpetzIII\0"` (0x005A0EA0) | checked on read |
| d | var | LnzInfo +0x1414 | LnzInfo::StreamOut 0x005439C0 / StreamIn 0x00543780 |
| e | 17 | magic | checked |
| f | 4 × u8 | +0x5BBA0 **female** (ctor 1; InitNewPetSprite `pc(breed female %)`, the LNZ force-female flag sets 1; ImportConfirmDlgProc's Female answer 7 → 1; in PetSprite::Mate the 1 one conceives), +0x5BBA1 neutered, +0x5BBA2 dependent, pregnant = (+0x5BB8C != 0) | |
| g | var | VeterinaryHistory *+0x5BB78 (always written; a NULL pointer crashes, checked in emulation) | 0x0056AEF0 / 0x0056AF80 |
| h | var | Genome *+0x5BB88 (written if non-NULL, always read) | Genome::StreamOut 0x00539310 / StreamIn 0x00538FD0 |
| i | var | if pregnant: offspring Genome *+0x5BB8C, LnzInfo *+0x5BB9C (0x5A764), AncestryInfo *+0x5BB90, s32 +0x5BB94 conception time_t, u8 +0x5BB98 offspring female (DeliverOffspring copies it to the newborn's +0x5BBA0) | |
| j | 17 | magic | checked |
| k | var | SpriteDescriptor *+0x5BB80 (41 DataValues), GoalDescriptor *+0x5BB84 (22), AssociationMatrix *+0x5BB7C: each written if non-NULL, always read | BehaviorDescriptor::StreamOut 0x004D10E0 / StreamIn 0x004D1130; AssociationMatrix 0x004D1660 / 0x004D1870 |
| l | 15 | `"PfMaGiCpEtZIII\0"` (0x005A0EC4) | checked |
| m | s32 | +0x5BBF0 | |
| n | var | AncestryInfo *+0x5BBA4 (IsAdopted 0x00555C70: its +0 == 0) | 0x0056B700 / 0x0056B870 |
| o | var | TextInfo *+0x5BBA8 (StreamIn always constructs one, 0x00532930) | vslot 4 0x00532B60 / vslot 8 0x00532B90 |
| p | var | CommentInfo *+0x5BBAC (ctor 0x00532BE0) | 0x00532E90 / 0x00532ED0 |
| q | u32 + n × var | CommentInfo* vector: data +0x5BBB0, count +0x5BBB4, cap +0x5BBB8 | |
| r | u8 [+ var] | has-dependent (+0x5BC00 != 0), then that pet's whole PetzInfo stream (recursive). StreamIn news a PetzInfo and links an XTSmartPtr (+0x5BBF4, vtable 0x0059A7D4) through +0x1408. | |
| s | s32, s32, s32, u8 | +0x5BBBC, +0x5BBC0 and +0x5BBC4 (courtship time_t values), +0x5BBC8 | |
| t | 3 × (u32 n + n × 24) | record vectors (data, count, cap) at +0x5BBCC/D0/D4, +0x5BBD8/DC/E0, +0x5BBE4/E8/EC. Record = 16 bytes (zero by default, a GUID?) + time_t (+0x10, default time(NULL)) + 4 bytes. Helpers: 0x00558070 / 0x005580B0 (reallocate), 0x00557F00 (record default: 16 zero bytes, +0x10 = time(NULL)). | |

PetzInfo::StreamIn checks the three 17-byte magics and the 15-byte one (memcmp). A mismatch sets
failbit 2 and the load fails. The POD's own leading magic is read but not checked. Element counts
are read as `int` and looped with `i < n`, so a negative count reads nothing.

#### PetzInfoPOD (+0 .. +0x1403; ctor 0x005532D0, vtable 0x005A0ED8)

Order: 17-byte magic; u8 +4; s32 +8, +0xC, +0x10, +0x14, +0x18, +0x1C, +0x24, +0x28 (**+0x20 is
not saved**); u8 +0x2C; s32 +0x30, +0x34, +0x38, +0x3C, +0x40, +0x44, +0x48, +0x4C; 0x960 raw
bytes +0x50; 9 × XBrain value (XBrain::StreamOut 0x00431310 vslot 0x38 / StreamIn 0x00431330
vslot 0x3C, writes XBrain+4; array +0x9B0, stride 0x2C); u32 +0x9BC; PetSavedColorInfo +0x9C0.

Defaults set by InitNewPetSprite 0x0051B7B0:

| Field | Default |
|---|---|
| +8 | (call result) |
| +0xC, +0x10, +0x18 | 10 |
| +0x14 | 1 |
| +0x1C | rand2(…) |
| +0x28 | rand2(…, 0x50) |
| +0x20, +0x24 | 0x65 (+0x20 reverts to the ctor's 0 after a reload) |
| +0x2C | 0 |
| +0x30, +0x34, +0x3C | time(NULL) |
| +0x38, +0x40, +0x44, +0x48 | 0 |
| +4 | 0 |
| +0x9C0, +0x9C1 | 0 |

Known uses:

| Field | Use |
|---|---|
| +0x18 | GotPlayedWith 0x004BD910 does b7.Decrement(+0x18) |
| +0x1C | neglect limit (b7 >= it) |
| +0x28 | runaway limit |
| +0x30 | last played |
| +0x48 | last save time_t |
| XBrain 7 | neglect |
| XBrain 8 | age |

PetSavedColorInfo (0xA44): StreamOut 0x0042D260 writes u8 +0, u8 +1, u32 +4, then three counted
arrays: u32 0x200 + 0x200 bytes (+8), u32 0xF + 0xF × u32 (+0x208), u32 0x200 + 0x200 × u32
(+0x244). StreamIn 0x0042D180 trusts the counts (an overflow bug on a crafted file).

#### LnzInfo (0x5A764; ctor 0x00543560)

Layout: +0 the working Linez (Linez::Linez 0x00448530, **not saved**), +0x1E274 and +0x3C4E8
two more Linez, +0x5A75C u32, +0x5A760 → 0xD14 block (pfarray<ClothingSpec,17>: 17 × 0xC4 =
0xD04 bytes, then a vector at +0xD08, count +0xD0C, cap +0xD10).

StreamOut writes, in order:

1. Linez::StreamOutCache(+0x1E274).
2. Linez::StreamOutCache(+0x3C4E8).
3. u32 +0x5A75C.
4. The 0xD04 raw ClothingSpec bytes.
5. u32 count, then count × (s16 rec+0, mystring rec+4).

Before writing, Clothing::SaveClothingSpec 0x00405780 refreshes the array from the worn clothes
when XSpeciesInfo::IsValid 0x004662E0 and +0x3218 hold. LnzInfo::StreamIn uses the vector helpers
0x00545330 (reallocate), 0x00545260 (construct n) and 0x00544D90 (free a mystring).

Linez::StreamOutCache 0x0044A050 writes the pet's LNZ as text. If a cached ostrstream exists
(+0x8B4), it writes that cache's str(). Otherwise Linez::MakeCachedByteStream 0x00449DB0 creates
a 0x1400-byte ostrstream, and Linez::StreamOut 0x0044A100 generates the LNZ text into it
(`[Texture List]`, `[Head Shot]`, `[Add Ball]`, `[Move]` and so on, through XSpeciesInfo::StreamOut
0x004665B0, XFurInfo::StreamOut 0x00445AD0 and Clothing::StreamOut 0x00405640; endl = LF). Then
it puts a NUL and writes the 4-byte magic 0x03BBCCAA (0x00599288). If the species is invalid, it
writes only the NUL and the magic.

Linez::StreamInCache 0x00449EB0 reads up to the NUL with `get(streambuf&, '\0')`, consumes the
NUL, then reads the magic and fails if it does not match. An empty text drops the cache, so the
next save regenerates it.

mystring::StreamOut 0x0046C950 / StreamIn 0x0046C8E0: u32 strlen + bytes.

#### VeterinaryHistory (0x18; ctor 0x0056A600)

- u32 n, then n × VeterinaryInfo (0x20 bytes; StreamOut 0x0056AD40 / In 0x0056ADD0): u32 tag
  fourcc (+0, default `'    '`), s32 +4 (the most entries it keeps, 0x1E), u32 n + n × s32 (+8
  vector, the times), u32 m + m × s32 (+0x14 vector, the values). Record 0x0056A970 (tag, value, n)
  adds one, unless the tag's last one is at most n seconds old.
- u32 m, then m × BiorhythmInfo (0x28 bytes): 9 × s32 (+4), then the time_t (+0). This is the
  same layout as BiorhythmInfo::StreamOut 0x0056A590 / In 0x0056A5C0. The vector is at +0xC,
  count +0x10.

#### Genome, Allele, DataValue

- Genome (0x18; ctor 0x00538570): set A (vector +0) and set B (vector +0xC), each with 3
  chromosomes. For each chromosome: u32 count, then count × Allele.
- On read, set A is SpriteChromosome 0x0053A5A0 (41), Chromosome(0x16) 0x005396F0 and
  Chromosome(0x19); set B is SpriteChromosome, BehaviorChromosome 0x0053A910 and
  LooksChromosome 0x0053ABB0, read through Chromosome::StreamIn 0x00539AB0.
- Chromosome::StreamOut 0x00539A60 uses the same format.
- Allele (15 bytes; StreamOut 0x0053A080 / In 0x0053A0D0): s32 +4 value, s32 +8 spread (one
  8-byte write), u8 +0x12 bool, s32 +0xC weight, u8 +0x10, u8 +0x11.
- DataValue (23 bytes; StreamOut 0x0053A4D0 / In 0x0053A530): the Allele fields + s32 +0x14
  offset + s32 +0x18 rate. +0x1C (the update time) is **not saved**. StreamOut first calls
  DataValue::Update 0x0053A290, which decays a nonzero offset using timeGetTime.
- BehaviorDescriptor: u32 count (+8), then count × DataValue (data +4, stride 0x20). StreamIn
  reads each into a temporary DataValue and assigns it with **DataValue::operator= 0x0053A3E0,
  which copies the spread (+8) only when the bool (+0x12) is 0**. A loaded descriptor value with
  the bool set keeps the fresh element's spread: 0, from DataValue::DataValue 0x0053A130.
  Confirmed in emulation; this is an original bug, so a file does not round-trip byte-for-byte
  through the game. `petfile.as_loaded()` models it.

#### AssociationMatrix (0x48; ctor 0x004CE250)

| Part | Format |
|---|---|
| sprite keys (+0xC data, +0x10 count, 0x24 stride) | u32 n; per key: u32 k + k × s32 indices, GUID 16 (+0x10), u16 class (+0x20). Same format as SpriteKey::StreamOut 0x004D13C0 / In 0x004D1420 and AssociationKey 0x004D12B0 / 0x004D1300. |
| goal keys (+0x18, +0x1C, 0x14 stride) | u32 n; per key: u32 k + k × s32 indices, u16 (+0x10). Same as GoalKey 0x004D14D0 / 0x004D1530. |
| values (+0x24, +0x28) | u32 n + n × s32 |
| timestamps (+0x30, +0x34) | u32 n + n × s32 |
| affinities (+0x3C, +0x40, 0x24 stride) | u32 n; per entry 33 bytes: GUID 16, s32 +0x10, +0x14, +0x18, +0x1C, u8 +0x20. Same as One2OneDescriptor 0x004D1BB0 / 0x004D1C00; AffinityDescriptor 0x004D1B50 / 0x004D1B80 is 2 × s32; SpriteIdentifier 0x004D1600 / 0x004D1630 is GUID + u16. |

#### AncestryInfo (0x34; ctor 0x0056B160)

Fields in order: GUID 16 (+0x1C); name (+8), breed (+0xC) and adopter (+0x10), each as u32 len +
bytes (NULL is written as len 0); s32 +0x18; s32 +0x14; s32 +0x2C; u8 flags (bit 0 = +0x30, bit
1 = +0x31; other bits are lost); u8 has-parent-0, followed by a recursive AncestryInfo (+0) when
set; u8 has-parent-1, followed by a recursive AncestryInfo (+4) when set.

#### TextInfo, CommentInfo

- TextInfo: u32 len (+8) + bytes (+4 char*).
- CommentInfo: the same, plus s32 +0xC.

### 7.3 Load-time checks and rebuilds (LoadAPet 0x00553D90)

1. Deletes the old thumbnail. Calls LoadInfo::StreamIn, recomputes the LoadInfo sum (+0x31C
   zeroed) and compares it with +0x31C.
2. Species check: if g_ShlGlobals+0x278 differs from +0x310, it sets the "wrong species" out-flag
   and fails. Catz 4 does not load dog files, and Dogz 4 does not load cat files.
3. In header-only mode it returns whether the checksum matched.
4. Version 0x4D3: see "Petz II files". Otherwise it calls PetzInfo::StreamIn (vslot 8), streams
   the result back out into a checksum stream, and compares that sum with +0x31E. The check runs
   on the re-serialised object, not on the file bytes.
5. days = ftol(difftime(time(NULL), +0x48) × c_SecondsToDays 0x0059BED8). If days > 1, it calls
   VeterinaryHistory::SynchTime 0x0056ACB0 with days × 86400 − 86400, and shifts +0x5BB94 (if
   nonzero) by the same amount.
6. If +0x5BC04 == 0, it reads the 15-byte file magic without checking it. It then calls
   XDib::Load 0x00435140: u32 size, GlobalAlloc, read, a check that gcount == size, and
   BitmapFromDibWithRemap 0x00411DC0 onto theirPalette 0x0063A4B0 (0xFD, 0xF3). A thumbnail
   failure is tolerated for V2 files. Then it loads the dependent's thumbnail.

Not saved, rebuilt or reset on load:

- LoadInfo+0x330.
- The LoadInfo name, which comes from the file name.
- PetzInfoPOD+0x20.
- PetzInfoPOD+4, set to 0.
- PetzInfo+0x1404, the thumbnail object, loaded separately.
- DataValue+0x1C.
- The working Linez (LnzInfo+0) and every live sprite state. A pet is rebuilt from the breed
  file + LnzInfo + genome when it is taken out (outside this section).
- +0x9BC, which LoadAdoptedPets overwrites with QPC.

### 7.4 Petz II files (version 0x4D3)

File = LoadInfo (0x320 bytes, no GUID) + a raw 0x81C4-byte V2 block (its byte sum is +0x31E) +
the DIB, with no 15-byte magic.

- CheckForValidV2Pet 0x00555C90 returns an ELoadType or -1/5. Callers: DirSpyTask::
  UpdateAdoptedPets 0x0048C2E3, PetzFindFiles vf04 0x0053FA3B, sub_00540DA0.
- LoadAV2Pet 0x005563C0 reads the block and builds a PetzInfo: XBrain SetVals,
  VeterinaryHistory, AssociationMatrix::Load 0x004CE700, rand/rand2(100000, 999999) draws and
  TextInfo 0x00532990. It sets +0x5BC04.
- LoadAPet first looks up the breed (FindLoadInfo 0x00537250 with _MatchByName). If the breed is
  missing, it sets the missing-breed out-flag. Otherwise it copies path, +0x308, +0x30C and
  flags from the breed. Then it makes an AncestryInfo (0x34) at +0x5BBA4 from the GUID, name,
  breed and adopter (g_ShlGlobals+0x240).
- FixUpVersionIIPetz 0x005568B0 runs from PetzApp::Init 0x00472534 and DirSpyTask 0x0048CF4A.
  For each pet with +0x5BC04 set, it loads the breed DLL with XDownload::DLLNew and calls vslot
  0x444 InitPet. It clears flags 0xC00 and sets the version to 0x0ACB0002, so the next save
  writes a Petz 4 file.
- The V2 block layout is not decoded; petfile.py keeps it as bytes.

FixUpGuids 0x00554BA0 runs after all pets are loaded.

### 7.5 Verification

The scratch scripts (emu_pet.py, emu_chksum.py, emu_fresh.py; not kept in the repo: an `emu_tests.py` group is a follow-up) each
subclasses `tools/emu.py`'s Emu and replaces these MSVCIRT imports with Python byte buffers:

- `ostream::write`, `put`, `istream::read`
- `get(streambuf&, char)`, `get()`
- `ostrstream()`, `strstreambuf::str`, `freeze`
- `_mtlock`, `_mtunlock`, `time`
- `__RTDynamicCast` (identity)

| Part | Status |
|---|---|
| LoadInfo::StreamIn / StreamOut | Verified under Unicorn. 20 random LoadInfos: memory image == bytes, StreamOut == petfile bytes, CheckSum 0x00553C70 == petfile.checksum. |
| PetzInfo::StreamIn → memory → StreamOut, including the POD, PetSavedColorInfo, XBrains, LnzInfo (both Linez caches + ClothingSpec bytes + clothing list), VeterinaryHistory, Genome/Allele, both BehaviorDescriptors/DataValue, AssociationMatrix, AncestryInfo (recursive), TextInfo, CommentInfo + vector, the 24-byte record vectors, pregnancy block, dependent pet (recursive) | Verified under Unicorn. 22 random petfile-written pets (seeds 1 and 7; 16 pregnant, 5 with a dependent; about 475 KB): the original StreamIn consumed exactly all bytes with no failbit. Every field landed at the in-memory offset given above (checked field by field). The original StreamOut produced exactly `petfile.petzinfo_out(as_loaded(x))`. |
| DataValue::operator= drops the spread when the bool is set | Found and verified under Unicorn (682 dropped spreads seen) |
| chksum_streambuf overflow + tail sum | Verified under Unicorn for lengths 0 to 40000 (fed with a sputn-like loop) |
| A freshly constructed PetzInfo cannot be streamed: VeterinaryHistory NULL → crash at 0x0056AF01 | Verified under Unicorn |
| File-level order (SaveAPet / LoadAPet), the 15-byte file magic, XDib::Write / Load, checksum placement in SaveAPet, the time sync, LoadAdoptedPets name replacement, duplicate-id handling, V2 path, FixUpGuids | Unverified (static only) |
| Linez::StreamOut text generator 0x0044A100 (used when there is no cache) | Not ported, unverified (static only). The tests always carried cached text. |
| Field meanings in the tables | Static only (from InitNewPetSprite and notes/) |

`python tools/petfile.py --selftest N` checks petfile against itself: read(write(x)) == x and
write(read(b)) == b for random pets, with both checksums valid.

## 8. Other dialogs

All of these are modal `DialogBoxParam(shl+0x4A0 = exe hInst, id, shl+0x4C8, proc, param)`. Each launcher first bumps `shl+0x4D8`, `dlg+0x34` and clears 0x00641A64/0x00641A65, and undoes the counter afterwards. Most refuse to open if `shl+0x4D8` is already non-zero. Dialog procs end with `CleanEndDialog` 0x004717E0. The palette is set with `InitPetzDialogPalette` 0x00479E90.

### 8.1 General Options: DIALOG 128, DoGeneralDialog 0x0047A1D0 → proc `GeneralDlgProc` 0x0047A9E0 [V]

**WM_INITDIALOG**:
- Each checkbox is set from its field (table below).
- 1023 (Start with Windows) is set from `StartupShortcut(0)` 0x0047A390.
- **Dogz-only** (`shl+0x278 == 1`): group box 1030 "Play Scenes" and checkbox 1019 "Mouse Holes Closed" are disabled (mouse holes exist only for cats).
- If Sound is off, 1025 and 1027 are disabled.

Wallpaper list:
- `FindFirstFile("<exe>\Resource\Wallpaper\*.bmp")`, counted into 0x00641D20.
- The names are copied into a `GlobalAlloc` table of 260-byte entries (0x006422BC) and `qsort`ed (compare 0x0047A9C0).
- One extra last entry is appended: `GetPetzString(7002)` = `"Logo"`, the built-in default that is not a file.
- The current entry is the one equal to `shl+0x388`; the last entry if none matches. It is kept in 0x00641D44, and the original in 0x00641CD8.
- Scrollbar 1020 range 0..count-1 (`SetScrollInfo`). Static 1022 shows the name. The preview box 1029 is drawn by 0x0047A240 (the file, or BITMAP 508 for the last entry, through `PaintDIBToDlgItemHANDLE(.., 1, 0)`: on white, 2 pixels inside the box, not stretched, centred, a larger one cut to its middle; the name in 1022 without its extension, lower case with a capital first letter) on WM_PAINT and after each scroll (WM_HSCROLL → 0x00479FA0, which steps the index).

| Ctrl | Text | Field | Registry |
|---|---|---|---|
| 1028 | Petz Door Locked | shl+0x386 | Want Door Locked |
| 1019 | Mouse Holes Closed | shl+0x383 | Cover Mouse Hole |
| 1017 | No Host Characters in Scene | shl+0x384 | No Hosts in Scene |
| 1021 | Show On-screen Tips | shl+0x385 | Want Banner Help |
| 1016 | Petz 4 Sounds On | shl+0x380 | Play Sound Effects |
| 1025 | Play Environment Sounds | shl+0x381 | Play Area Sounds |
| 1027 | Play Sound Effects Only if Front Window | shl+0x382 | Only Sound in Front |
| 1018 | Auto Save Photos | shl+0x378 | Auto Save Photos |
| 1026 | Include Background In Photos | shl+0x379 | Photo Has Background |
| 1023 | Start Petz 4 When Windows Starts | not stored | `.LNK` in the user's Startup folder |
| 1024 | Startup in Desktop Mode | shl+0x387 | Start in Fullscreen |
| 1020/1022/1029 | Playpen Wallpaper | shl+0x388 | Playpen Wallpaper |

Commands:
- **1018 / 1019** (clicked, 0x0047B2EF): only with `shl+0x30 == 0` (the trial build; the ctor's 1 is never cleared) the click is
  undone and DIALOG 172 shows string 7080 "You cannot modify that option until ...". Dead in this release, not ported.
- **1016 Sounds On** (clicked): enables or disables 1025 and 1027 to match.
- **1139 Reset** ("Turn All Warnings & Confirmations On") [V]:
  - Sets `ssv+0x11` (SSV Showcase Msg) and `dlg+0x166, 0x167, 0x16B, 0x16C, 0x16D, 0x16E, 0x16F, 0x170` to 1.
  - **Not** `0x171–0x176` (Performance, Workspace, No Breed, No Voice Rec, No Family Model); faithful port: leave them.
  - Nothing is saved until exit (`CDlgGlobals::SaveGlobals` in Cleanup).
- **IDOK (1)**:
  1. All checkboxes are read back into their fields.
  2. Start-with-Windows: if it changed, `StartupShortcut(1)` creates it or `StartupShortcut(2)` deletes it.
     - `StartupShortcut` 0x0047A390 [D]: `IShellLink` via CoCreateInstance, folder from `HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Shell Folders\Startup`. Mode 0 = query whether a link to the exe exists; mode 2 = delete. PORT, settled: a web page has no counterpart (nothing of the game reads the link), so 1023 is always unchecked at first and a change is only an 'unported' event.
  3. The chosen wallpaper name is copied into `shl+0x388`.
  4. If it changed and is not the last ("Logo") entry: `OpenDIB("<exe>\Resource\Wallpaper\<name>")`. If the file is not an 8-bit single-plane BMP: error 0x1B (strings 5514/5513), and the previous name is restored.
  5. `CShlGlobals::SaveGlobals`.
  6. If the wallpaper changed and the current area vslot 0x40 `UsesBackground` returns true: vslot 0x44 `LoadBackground` (live reload).
  7. `CleanEndDialog(0)`.
- **IDCANCEL (2)**: `CleanEndDialog(0)`; fields are untouched.
- **9 Help**: `DoHelpThing(0)`.
- **WM_DESTROY**: frees the wallpaper table.
- Trial-build branch (dead in retail): the ids 1021/1023/1024/1028 jump to a handler that, if `shl+0x30 == 0`, unchecks the box and shows DIALOG 172 "Retail Only Feature" (proc 0x0047C050, string 0x1BA8). An answer of 0x419 opens How To Order.

### 8.2 Photos: camera key, DoPhotoDialog 0x004880F0, Petz Photo DIALOG 135 [V]

**Triggers**:
- Space-bar WM_KEYDOWN in DoWndProc 0x004732EB (each repeat too, the bit in lParam is not read), or `PetzApp::HandleShlRequest_Photo` 0x00475A90 (shell request from a sprite: the camera toy / photo button). Both run the same logic (the button without the test of mode 5):
  - If mode != 5 and `!dlg+0x30`:
    - If the photo dialog is up (`dlg+0x28`), the main window is in front, and `dlg+0x24` is set: bring the dialog forward and `SendMessage(0x400)` = DM_GETDEFID. A reply with HIWORD 0x534B (DC_HASDEFID) posts a WM_COMMAND of its LOWORD, the default button: 1052 from the template (BS_DEFPUSHBUTTON), then the last of 1052 / 1053 / 1054 pressed (their DM_SETDEFID), i.e. "take another" of the last kind.
    - Otherwise `dlg+0x29 = 1` (snap request).
- Space-bar WM_KEYUP 0x004733AF: `dlg+0x29 = 0`. A key let go before the next frame takes no photo.
- With the photo dialog in front, WinMain's IsDialogMessage has the key: it presses the button with the focus. A menu or a modal box has its own message loop.
- `dlg+0x30` = in a transition scene (XxxTrn, the journey): set by `TransitionArea::RealGoToArea` (0x0052A2F9), which also hides the photo dialog; cleared by `Area::RealGoToArea` (0x00528207), which shows it again and posts 0x85D to it. The Adoption Center does not set it: there the key gives warning 0x26 (below).
- Ported: `Oberon.spaceBar` (`faithful/oberon.js`, `space_bar` in `tools/oberon.py`), the key itself in `faithful/index.html` (`spaceKey`).
- `PetzApp_TimerFrame` [V at 0x00473B9B]: if `dlg+0x29` is set and `!dlg+0x28`, it calls `DoPhotoDialog(dlg+0x38)`. `dlg+0x38` = the last photo kind.

**DoPhotoDialog(EPhotoType t)**: t = 0 the current subject, 1 the next pet, 2 all pets together.
1. Trial build only: DIALOG 172 (dead in retail).
2. Collect the pets on stage: `Match_FindInHosts(g_CurrentArea, &vec, 8, PetzMatch)`.
3. No pet in the vector: warning 0x20, or 0x47 when `Host::GetHostSize(2)` is non-zero (pets exist but are elsewhere). Shown only if `shl+0x4D8 == 0`.
4. In the Adoption Center: warning 0x26, no photo.
5. The subject is `shl+0x2C8`. If it is not one of the pets on stage, the first one is used.
6. t == 1 with more than one pet: the next pet, in adoption order, after the current subject among pets whose vslot 0x92C returns true. It wraps around.
7. `g_CursorSprite` vslot 0x2AC(0xF, -1) (camera-flash cursor).
8. Rect = the subject's bounds (vslot 0x28). For t == 2, the union of every pet's bounds.
9. 0x00487E60(subject vslot 0x100(rect, &buf)) adjusts the frame.
10. The capture: `XDrawPort::OpenScreenDrawPort`; `g_Stage` 0x00469F90(&buf, &rect, &shl+0x379 "Photo Has Background") returns a packed-DIB `HGLOBAL` → 0x006424E8 (the current photo); `CloseScreenDrawPort`.
11. `PushEventToAllPetz(0x30, g_EmptySprite, g_CursorSprite, 0)`: the camera event (`PetSprite::EventCamera` 0x0049D1D0 reacts).
12. No DIB: warning 0x1E.
13. **Auto Save Photos** (`shl+0x378`):
    - `CreateDirectory("<exe>\PetzPix")`.
    - Find the first free `"<exe>\PetzPix\petz%d.bmp"`, d = 0, 1, 2 … (probed with `fopen "rb"`; d is a 16-bit counter).
      - The intended cap `d == Max Auto Save Photos + 50` never triggers [V]: it compares a register that was zeroed just before. Faithful port: no cap on the search.
    - If d < `dlg+0x2C` (Max Auto Save Photos, 256): `WritePhoto(path, dib)` 0x00487190 and free the DIB. **No dialog is shown.**
    - Otherwise: warning 0x21 with %d = Max+1 (string 5632 "You cannot Auto Save more than %s Petz 4 photos…"), then fall through to the dialog.
14. Otherwise, if the photo dialog is already open (`dlg+0x28`): `BringWindowToTop(dlg+0x24)` and invalidate the picture control 1110.
15. Otherwise: `CreateDialogParam(135, proc PhotoDlgProc 0x00487690)` → `dlg+0x24` (modeless; WinMain's IsDialogMessage uses it).

**PhotoDlgProc 0x00487690, DIALOG 135 "Petz Photo"**:
- Static 1109 = string 7006 `"Do you want to save this photo?\n It will take %dK of disk space."`, with `GlobalSize(dib)/1024`.
- Picture 1110 painted with `PaintDIBToDlgItemHANDLE`.
- Checkboxes 1051 Auto Save (shl+0x378) and 1055 Include Background (shl+0x379).
- Window position from / to `"Photo Dialog Position"` (dlg+0x3C; saved on WM_DESTROY, which also frees the DIB).
- The "Other" (1053) and "Both" (1054) buttons are enabled only when more than one pet is on stage (its own `Match_FindInHosts`).

| Button | Action |
|---|---|
| 1052 Take Another Photo | Save 1055 → registry "Photo Has Background"; `dlg+0x38 = 0`; `DoPhotoDialog(0)`; refresh the text |
| 1053 Take Other Petz Photo | Same with kind 1 |
| 1054 Take Both Petz Photo | Same with kind 2 |
| 1 Save | Store 1051 / 1055 into shl+0x378 / 0x379 and write both registry values immediately; `PhotoSaveAs` 0x00487470; on OK, `WritePhoto`; DestroyWindow |
| 2 Cancel | DestroyWindow (the photo is discarded; the check boxes are not read, nor by Help) |
| 9 Help | `DoHelpThing(0)` |

**PhotoSaveAs 0x00487470**:
- `GetSaveFileName`, title "Select Photo Destination", filter "Windows Bitmap" `*.bmp`.
- Initial folder `<exe>\PetzPix`, created if needed. Default name = the first free `petz%d.bmp`.

**WritePhoto 0x00487190** [V partly]:
- `GetDriveType` of the target. For fixed and remote drives it checks `GetDiskFreeSpace` and warns with string 5679 when space is low.
- `WriteDIB` 0x004117D0 writes a standard `.bmp`: BITMAPFILEHEADER + the stage's packed DIB, i.e. 8-bit palettised in the game palette as the stage captured it (bit depth not checked separately).
- Errors go through FormatMessage.

### 8.3 Petz Profile: DIALOG 183, DoPetProfileDialog(i) 0x004840B0 → proc `ProfileDlgProc` 0x00483110 [D, ids V]

- Opens only if i < the adopted count and `shl+0x4D8 == 0`.
- If the pet's LoadInfo flags `& 0xC00` are set (an imported pet whose import is not confirmed):
  - DIALOG 167 first, `ImportConfirmDlgProc` 0x00541E00 (§6.1; Male 6, Female 7, "Don't Know" `%100 > 49` + 6: a draw).
  - The result sets `PetzInfo+0x5BBA0 = (result == 7)`, which is copied into the ancestry record. The flags are then cleared.
- Controls:
  - 1182: the pet's picture (`XDib::GetBitmap` + 0x004899C0).
  - 1183: `"%s the %s"` (string 7001; name, breed from `PetzInfo::GetBreedText`).
  - 1184 "Your Comments": edit box, up to 0x7FFF chars. Saved into the pet's comment `TextInfo` (`TextInfo::AdoptText`) on OK and when switching pets.
  - 1185 "Petz Info": read-only, built from string 7133. Fields: Owner, Breed, Gender, the age stage label (newborn / infant / juvenile / adult from `PetzInfo::GetIsNewborn/GetIsInfant/GetIsReallyJuvenile/GetIsReallyAdult`), Age, birthday (`strftime("%B %#d, %#Y")`), MatchStatus, plus strings 0x1BDD–0x1BE9.
  - 1186 "Pick A Pet": an owner-drawn pet menu (`WinMenu::PFTrackPopupMenu`). Ids 3000–3999 switch the dialog to that pet, running the DIALOG 167 check again.
  - 1187 "Family Tree": a popup of the generations (ids 22000 + i; strings 7004 "No Family History", 7005 "%d Generations"), then `DoFamilyTree` 0x00482C80: a window (`TreeWndProc` 0x00482670, position `dlg+0x14` "Family Tree Position"). See `notes/petdialogs.md`.
  - 1188 "Do Not Press": created hidden (no WS_VISIBLE), with a subclassed proc (`SetWindowLong` on 1186). An easter egg; not examined.
  - OK / Cancel / Help (9 → DoHelpThing).

### 8.4 Travel Diary: DIALOG 191, DoTravelDiary 0x00485910 → proc `TravelDiaryDlgProc` 0x00484770 [V]

Ported: `tools/diary.py` = `faithful/diary.js`. Addresses and how it was checked: `notes/diary.md`.

**File** `<exe>\Travel Diary.dat`, little-endian, binary, no header or version:
- `int32 nPairs`, then 2 × nPairs pages. Page 1 is the left one of the first pair.
- A page is two strings, each `int32 len` + `len` bytes without a NUL: **first the picture's path, then the comment**. Text is in the system's ANSI code page (1252 in the port), line ends are `\r\n`, len 0 is an empty string.
- The picture is only a path (`C:\...\PetzPix\petz3.bmp`): the file holds no pixels, so a moved or deleted BMP is lost. PORT: the path is `PetzPix\<name>` for a photo of the game, or a bare name for a picture given to the page. A path of the original ending in `\PetzPix\<name>` finds the photo of that name.
- Exactly 2 × nPairs pages are written.
- No file: one empty pair. An empty file or nPairs 0 crashes the original (OB-620).

**The dialog** (570 × 504 pixels on BITMAP 512) shows one pair:
- Pictures 1223 / 1225 (225 × 195), comments 1224 / 1226 (multiline, Enter makes a line), "Page %d of %d" 1227 / 1277 (string 7008), `<-- Prev` 10000 and `Next -->` 10001 (off at the ends), OK, Cancel, Help. OK has the focus each time a pair is shown.
- No limit on pages. A comment is read back up to 32766 bytes.

**Pictures**: any BMP. Larger than the item: scaled down to fit into 221 × 191, the ratio kept, by StretchBlt's default mode (dropped pixels are ANDed: darker). Otherwise the natural size, centred; never enlarged. No picture chosen: BITMAP 514 "Right Click to Select Image". File missing or unreadable: BITMAP 513.

**Right click** → MENU 20081. Change Picture, Insert Page and Delete Page are on only when the pointer is on a picture, and act on that page; the pair commands act on the pair shown.

| Command | What it does |
|---|---|
| Prev / Next | keeps the edited comments, turns to the other pair |
| Change Picture 20082 | "Select a Picture" (`*.BMP`), from the page's own picture or the last folder; at once on the page |
| Insert Page 20083 | an empty page before that one: all later pages move one side on; pairs = (pages + 1) / 2, rounded down |
| Delete Page 20084 | the page goes, all later ones move back; the very last page is only emptied |
| Insert Pair 20085 | two empty pages before the pair shown, which are then shown |
| Delete Pair 20086 | the pair goes and the next is shown (the previous one at the end); the only pair is just emptied. What was typed on it is not read |
| Add Pair at End 20087 | an empty pair at the end; the pair shown stays (OB-622: one page too many when the number of pages is even; it is not saved, but the next Insert Page counts it) |

**What counts as changed**: every menu command but Change Picture, and turning a page after typing or choosing a picture on it.
- **OK**: always saves.
- **Cancel, Esc, the close box**: with such a change, the question of string 7175, Yes / No; Yes saves, No closes. There is no way back to the diary. A change made only on the pair shown is dropped **without a question**.
- The question's title is string 5560, which the exe does not have: it is empty (OB-624).

**Opened again in the same run** (OB-623): the dialog shows the diary of the first opening, with everything done to it (also what was cancelled), at the page where it was. But OK writes the one just read from the file. So **only what is done in the first opening of a run is ever saved**; later changes are lost at the end of the run. A modern version should read and write one diary.

**Errors**: only a failed allocation, warning 0x14 (strings 5558 / 5559). A file that cannot be written is not noticed.

**PORT**: the file is in the browser's IndexedDB (database `petz4 files`, store `Files`, key `Travel Diary.dat`), saved at OK; "Forget the saved pets" leaves it. Help does nothing (as in the other dialogs). There is no way yet to give the page an original `Travel Diary.dat`.

### 8.5 Rename / Return / Copy / Spay-Neuter / Restore Colors (Petz menu)

These act on adopted-pet index i (the menu id minus the base). Their file effects touch the .pet store (§6, §7).

**Rename**: DIALOG 160, `DoRenamePetDialog` 0x0047EFE0, proc 0x0047DEB0 [D].
- Edits 1102 (pet name) and 1103 (owner name; defaults to "Last User Name Entered" `shl+0x240`). The title is `"Rename Your Pet %s %s"`.
- On OK: renames `<exe>\Adopted Petz\<name>.pet` and updates the pet's name `TextInfo` (PetzInfo+0x5BBA8).

**Return**: DIALOGs 161 then 162 (two confirmations, both proc 0x0047D250), `DoReturnPetDialog` 0x0047D3A0 [D].
- Not for dependants (offspring).
- If the pet is out on stage: warning 0x49, abort.
- Otherwise `MoveFile("Adopted Petz\<n>.pet" → "<exe>\Returned Petz\<n>.pet")`. If that name exists: `<n>2.pet`, `<n>3.pet` … The move is wrapped in a DirSpy pause.
- Its dependent child's entry is removed from the adopted arrays too.

**Copy**: `DoCopyPetDialog` 0x0047C850 [D].
- No resource dialog: `GetSaveFileName` titled "Select Petz Destination", filter "Petz File", default `<name>.pet`.
- Copying into the Adopted Petz folder asks first (WarningMessageWithShutoff 0x34, Yes / No); the copy becomes a new pet
  (DirSpyTask::UpdateAdoptedPets 0x0048C180). Ported: `tools/petimport.py` = `faithful/petimport.js`, `notes/menus.md`.
- `CopyFile`, wrapped in a DirSpy pause.

**Spay/Neuter**: DIALOGs 184 (proc 0x0047CCA0) then 185 (confirmation, proc 0x0047CEE0), `DoSpayPetDialog` 0x0047D0C0 [D].
- Refused with warning 0x3B if PetzInfo+0x5BB8C is set (pregnant / dependant).
- Refused with warning 0x3C (strings 0x1BEC/0x1BED by sex) if it is already done (PetzInfo+0x5BBA1).
- On confirmation: `PetzInfo+0x5BBA1 = 1`, in memory only until the next save. Ported: `tools/petdialogs.py` = `faithful/petdialogs.js`, with the Family Tree and the pet menus' owner drawing (`notes/petdialogs.md`).

**Restore Original Colors**: `DoRestorePetColor` 0x0047C3B0. Not examined.

### 8.6 Event dialogs (posted messages)

- **Growing Up**: DIALOG 186, or **187** when the pet's name duplicates another adopted pet's (it then asks for a new name). `DoGrowingUpDialog(i)` 0x00480BC0, proc 0x004808A0, posted as WM_USER 0x865 [D].
  - Afterwards `AncestryInfo::SetName` with the new name (0x00641BA0).
- **Birth**: DIALOG 188, `DoBirthDialog` 0x00481800, proc 0x00480E80, WM_USER 0x864 (shell request 10). Not mapped.
- **Runaway Petz**: DIALOG 180, proc 0x00485BF0, from `ThisPetIsStillHere` 0x00485D40 (§2.1).
- **Petz Care Alert!**: DIALOG 177, proc 0x0047E630. Shown by `DoNameAndAdoptPetDialog` 0x0047F2A0 when more than 2 pets are adopted (§5.7); returning 0 aborts.
  - WM_INITDIALOG plays cursor foley 0x13.
  - It shows min(count, limit) names and headshots. The limit is 9; on a work area lower than 750 px it is
    6 with large fonts (g_AdoptFonts+9: the GUI font is over 12 px high), and 3 less under 580 px.
  - AdjustHaveYouHuggedDialog 0x0047E4A0: for each free row of three (67 dialog units) the texts and
    buttons move up, the window gets lower, and the unused names and headshots are hidden.
  - count ≤ limit: 1162, 1163 and 1167 are hidden and 1160 is its own text. count > limit: 1161 and 1166
    are hidden and 1160 is string 7117. Both texts take the count.
- **Create Adoption Kit**: DIALOG 179. No `DialogBoxParam` / `CreateDialogParam` site with 179 was found in `Petz 4.exe` (scan of every call site and every `push 179`); probably unused. The How-To-Order page reads `\Adoption Kit\*\Product.ID`.

### 8.7 Import

DIALOGs 167 (confirm, `ImportConfirmDlgProc` 0x00541E00), 168 (proc 0x0053FC50), 169 (modeless progress, proc 0x0053FE30), 170 (proc 0x00541C50), 171 (proc 0x00541E00), 178 (Petz II wait, 0x00542200 / 0x00542180), 192 (proc 0x00542030).
- Entry points: `ImportAnyPetz` 0x00541540, `DoImportPetzIIWaitDialog` 0x005422C0.
- Petz 3 files and DIALOG 167 are ported (`tools/petimport.py` = `faithful/petimport.js`), and so are Petz II, Dogz 1.0 and Catz 1.0
  (oldpets.md). All of it is described in `notes/menus.md`.

### 8.8 About and About Area

**About**: DIALOG 129, `DoAboutDialog` 0x0047B450 → proc 0x0047B4C0 [D].
- Listbox 1079 is filled by `LoadString` from a base id upwards until it fails (the credits; string ids around 1400–1522). Then "Version: %s" (static 165) with `MakeVersionString`.
- WM_PAINT realizes the palette.

**About Area**: DIALOG 190, `DoAboutAreaDialog` 0x0047B8C0 → proc 0x0047B6A0 [D].
- Icon 1214 = `Oberon::LoadAreaIcon` (painted by 0x004899C0).
- Edit 1212 = the current area's vslot 0xB8 text (e.g. `DownloadArea::LoadAreaAboutText` 0x00529670; for the Playpen, string 7860).
- Static 1213 = `"Information about the %s Area."`, with the area name; string 7861 `" Transition"` is appended for transitory areas.

### 8.9 Help

`DoHelpThing(bool quit)` 0x0047A050 [D]:
- Help file = `<exe>` + string 7857 (Catz) / 7856 (Dogz) / 7858 (both). All three are `\petz4.hlp`.
- `WinHelp(main, file, HELP_FORCEFILE=9)`. If that fails, `HELP_CONTENTS=3`. `quit == true` sends `HELP_QUIT=2`.
- Trial build: DIALOG 172 instead (dead).

### 8.10 Warning boxes

These are not dialogs of their own.
- `WarnErr::WarningMessageWithShutoff` 0x00471460 / `EngineWarningWithShutoff` (DIALOG 176 (0xB0), proc 0x00470E20) has a "don't show this again" checkbox bound to a `dlg+0x16x` flag.
- Plain message boxes: 0x00470B50 (ErrorType, two string ids, MB flags, …), 0x00470BF0 (+ an %d parameter), 0x00470CB0 (+ one string), 0x00470D60 (+ two strings).
- The ErrorType → text mapping is the WarnErr string tables (strings 5505–5679).

## 9. The port

### 9.1 The modules

| module | what it gives the shell |
|---|---|
| `faithful/sceneanim.js` `SceneRun` (+ `scenebeh/*`, `toybeh/*`, `scene.js`) | one area: its props, toys, timers, the scene tick (`Oberon::Run` phases), `addPet`, `dll_new` / `init_toy`; `goToArea` events from the transition scenes (`scenebeh/_transition`) |
| `faithful/xstage.js` | the dirty-rect stage of one area (its tile port = the area's backdrop) |
| `faithful/xsound.js` | sound banks and WebAudio |
| `faithful/petsprite.js`, `faithful/pet.js`, `faithful/scriptvm.js`, `faithful/fudger.js`, `faithful/petfudge.js`, `faithful/alignreq.js` | a pet's body, script VM and drawing in a scene |
| `faithful/petbrain.js` + `goalmanager.js`, `goalfilters.js`, `goalexec.js`, `goalsolo.js`, `goalevent.js`, `goalledge.js`, `locomote.js`, `petsensors.js`, `spritesearch.js` | the brain |
| `faithful/personality.js` + `faithful/breedgenome.js` | `makePersonality`: the genome of a new pet for all 22 breeds, the attitudes, the AssociationMatrix and learning |
| `faithful/petcase.js` | the case (`Case`, geometry, buttons, `RunClicks`), the pet door (`Door`), states 0xE / 0xF / 0x10, `loadPetz` (0x0055E9E0), `checkForPetToComeOut` (playscene branch) |
| `faithful/oberon.js` / `tools/oberon.py` | the session: every area, switching, the case and pets moving, the `DoDrawFrame` frame (§4.4) |
| `faithful/shell.js` / `tools/shell.py` | the registry, `ShlGlobals`, `DlgGlobals`, the DownloadInfo lists, GetNewSessionID |
| `faithful/pethand.js` | the user's hand: grab, drop, petting, tugging |
| `faithful/hostchar.js` | `createHostCharacter`: builds a host's PetSprite + Brain through `petinit` |
| `faithful/petinit.js` / `tools/petinit.py` | `NewPet`: InitPetSprite 0x0054CF90's draws around the PetSprite ctor (new or loaded pet), InitNewPetSprite, live pet ↔ PetzInfo |
| `faithful/breedinit.js` / `tools/breedinit.py` | every breed's vslot 0x444 / 0x440 / 0x448 and the trick-memory tables, from the DLLs |
| `faithful/petfile.js` / `tools/petfile.py` | the `.pet` format |

### 9.2 Where it differs (PORT:)

- No serial dialog (130 / 131): intentional omission.
- ViaVoice: the engine is replaced by a phrase-injection interface (typed / clicked phrases, optionally browser speech recognition); the game's side (the vocabulary, the pet-name vocabulary 0x0046F2C0, the Voice Rec menu, the phrases to pets) is ported.
- Registry → `localStorage` (value names kept); `Adopted Petz\*.pet` → IndexedDB blobs (byte
  format kept, so files can be imported / exported as real `.pet`); `Returned Petz\` /
  `RunAway Petz\` → separate stores; `Travel Diary.dat` (§8.4), `PetzPix\petz%d.bmp` likewise.
- (Desktop mode and the screen saver: ported, notes/playpen.md.) "Start with Windows", www.petz.com, WinHelp,
  DirSpy folder watching: dropped or stubbed.
- The window: a canvas between 560×440 and 1024×768 (the original's client limits); the playpen
  rect then follows the canvas (today PORT 1024×768 everywhere).
- The clock: `time(NULL)` and `timeGetTime` from the browser clock in the shell (the brain's
  fixtures keep their tick-derived clocks); the session's `rand()` seeded from the clock as the
  original (`srand` at LNZ loads: see open question 1).

## 11. Open questions

Start-up and window
1. `shl+0x2CC` (ctor 0x004CB820, 0x004CB8A0 at start-up, 0x004CBAF0 / 0x004CBB10 on activate):
   CD audio / the Songz player?
2. EShlMode 5 (tested by the space key and HandleTrackPopupMenu; no area seen sets it) and the
   `/k` switch (`shl+0x2E`).
3. *(answered)* `shl+0x368` at start-up: the ctor's `((rand()>>2)%10+15)*14` (0x00453A43) runs
   before InitMath's `srand`, as the process's first rand() (CRT seed 1 → 41), so it is always
   **210**; LoadGlobals sets 14 on a first run. It is not a draw of the session's stream.
4. "Camera Movie Mode" / "Max Number Movies": saved and loaded, no user found.
5. The photo's bit depth and the rect adjustment 0x00487E60 / `XStage` 0x00469F90.

Drawers and switching
7. `Sprite_Case::MoveAlpoInside` 0x0055D510, `CleanUpPlaypen` 0x0055E0B0, `SetUsed` 0x0055DF20 and
   the closets' GetDropTest / MoveAlpoInside / Nuke* / Draw / LoadToyzData are [D] readings:
   transcribe before porting.
8. *(answered, §3.3)* LoadInfo +0x314 bit 0: every closet entry on the two CDs has it (flags 3 or
   131), so the closets never show a "new" badge without downloaded items.
9. `InitFillToyz(name, 0, slot)` on a refill into an occupied slot.
10. A toy held by the cursor during a switch (`Oberon::FixUglyAlpoUserGrab` 0x0054A8C0).
11. *(partly answered, §3.3)* `GetHostList` flag 8 (NukeToyz) is the recursive pass through the
   EOpen-3 hosts (`spritesearch.F_AREAS`). adj 4 is -1 for every toy that never set it, so Cleanup
   takes any such toy of the closet area, not only the closet's own; which toys set adj 4: notes/sceneleft.md (6).
12. Which area "Active Background" is. *(answered)* The InitOberon catch path (0x00549811) retries
    with the Family Room (§4.1).

Adoption and pets
13. *(answered, §5.5)* The draws inside `InitPetSprite` 0x0054CF90: after LoadPetzInfo only
    CreateGenome + the attitudes and LoadPetBiorhythms draw; the LNZ `Randomize` clock reseed is
    in LoadLinezFileStuff (0x0054D5FA), **before** LoadScripts and LoadPetzInfo (and again in
    CreateGenome for a breed with a `raw_` LNZ). Before it: 2 PetzInternals draws, 150
    ScriptRand, 2 GetHaulToPoint, 1 LNZ seed.
14. *(answered, §5.5)* Female % is 50 for every breed but Calico (75); hosts use `flag ? 100 : 0`.
    The vslot 0x448 overrides are tabulated in §5.5 and extracted by `tools/breedinit.py`.
15. *(answered, §5.10: FixRects 0x005595F0 VERIFIED)* `Sprite_Adpt::FixRects`' exact offset.
16. Whether an approval pet that walks back through the door frees its `Sprite_Adpt` slot
    (XTSmartPtr unlink on delete).
17. *(partly answered, §5.10: the pledge texts and date)* The pledge dialog proc 0x0047E8E0 and the Care Alert proc 0x0047E630 (the date text "%d%s day
    of %s, %d").
18. *(answered, §4.2)* The `s_PetzList` hand-over through the Adoption Center: `KillPetz`
    0x00559C80 sets SetShouldIBeDeleted on the unadopted pets before `HidePetz`, whose
    `GetHostSize(PetzMatch, 0)` skips them (`Match::ScreenAlpo`); with no pet left it returns
    at once and the previous area's list survives. VERIFIED in the disassembly.
19. 0x0046F2C0 (SMAPI ord 1025 / 1016: the ViaVoice pet-name vocabulary?) and `shl+0x35C` (the
    "new day" flag: an extra age-up at load).
20. DIALOG 179 "Create Adoption Kit": no reference found; dead in R4.00.01?

The `.pet` file
21. The 0x960-byte block at PetzInfoPOD+0x50 (InitTrickMemory fills `+0x50..` with records: the
    trick memory?) and the meaning of POD +8, +0xC, +0x10, +0x24, +0x2C, +0x34, +0x3C, +0x4C,
    +0x9BC, and of PetzInfo +0x5BBBC, +0x5BBC8, +0x5BBF0.
22. The three 24-byte record vectors at +0x5BBCC / D8 / E4 and who fills them.
23. The Petz II block (0x81C4 bytes) in `LoadAV2Pet` 0x005563C0.
24. *(answered: notes/shellbits.md; 108 x 80 (a carried baby 72 x 53 beside it), 8 bits, 13704 bytes with 4000 zero bytes at the end.)* The thumbnail. Left: whether GlobalSize rounds that size up.
25. The file-level parts (magic, thumbnails, checksum placement, the load-time clock shift) need a
    real `.pet` from a registered install to be checked byte for byte.
