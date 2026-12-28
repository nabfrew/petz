# Petz 4 — executable architecture

Binary: `Petz 4.exe` (PE32, MSVC 6, image base 0x400000). Addresses are VAs. Names come from the exe's own C++ exports (`labels_exports.csv`), RTTI (`labels_rtti.csv`) and hand labels (`labels.csv`).

## Layers

| Layer | Classes (examples) | Notes |
|-------|--------------------|-------|
| Win32 shell | `PetzApp` (`g_PetzApp` 0x641A38), `WinMenu`, `CShlGlobals` (`g_ShlGlobals` 0x640A40), `CDlgGlobals` (`g_DlgGlobals` 0x640A48), `CSSvGlobals`, `CDataFile` (registry/INI) | Own window class "Petz 4 Shell Window Class by PF.Magic"; not MFC's CWinApp (MFC42 is linked for dialogs/strings) |
| X engine | `XDrawPort` (8-bit offscreens), `XStage` (`g_Stage` 0x640E30), `XSprite`, `XCursor` (`theirCursor` 0x63B138), `XSound`/`CDxSound`/`CWave`, `XMemory`, `XLibraryList` (resource lookup across DLLs), `XTexture`, `XBallz*` (ball animation + renderer), `Filmstrip` | "Alpo" engine, source under `C:\Petz\Alpo\Source\Engine\` |
| World | `Oberon` (`g_Oberon` 0x643AC0: scheduler, areas, transitions), `Host`, `Area` + `Area_*` (playscenes), `Ledge`, `PetModule` | |
| Sprites | `AlpoSprite` → `ScriptSprite` → `CharacterSprite` → `PetSprite` → `CatSprite`/`DogSprite`; `ToySprite`, `ToySprite3D`, `Sprite_*` (scene props), `MouseSprite`, `CursorSprite`, `BannerSprite` | `PetSprite` has 611 virtual slots |
| Brain | `XBrain`, `GoalManager`, `Personality`, `AssociationMatrix`, `SBehaviorRegistry` (goals/plans/states), `StateMachine`, `Fudger` | behaviour scripts (`SCP`) drive animation choices |
| Genetics | `XPhenotype`, `Allele`, `XSex`, `PetzInfo` | breeding |

## Startup (VERIFIED by disassembly)

`0x005852C6` MSVCRT `WinMainCRTStartup` → **`0x00471AA0` WinMain**:
1. `PetzApp::CheckPrevVersionsOfPetz` 0x4755C0 (quit if it says so), `0x475770` (?: second single-instance/version check).
2. **`PetzApp::Init` 0x471F30**: `NewGlobals`, `ParseCommandLine`, register the window class + `CreateWindowExA`, check the exe file name, `XDrawPort::CreatePalette`, `CreateSplashScreen`, `CDataFile::ZapKeys`, gas gauge, `WinMenu`, `CShlGlobals/CSSvGlobals/CDlgGlobals::LoadGlobals`, `XSystem::CheckACMAvail`, accelerators, `CreateMainWindow`, `InitMenus`, …, `InitGlobalPetzData` 0x56DB90, `PetModule::PetModule` + `InitPetModule` 0x56E390, `DirSpyTask::CreateAllThreads`, `DestroySplashScreen`, `XStage::FillStage`, **`DoIntroExitDialogs`** 0x4891F0 (the "Welcome to Petz 4" / "Great Gifts" pages), **`GetSerialNumber`** 0x47BC30, show/bring the window to the top, `PetzInfo::FixUpVersionIIPetz`.
3. `SetTimer(hwnd, 0x3EB, 30 ms)`, then a `GetMessage` / `IsDialogMessage` (modeless dialog in `g_DlgGlobals+0x24`) / `TranslateAccelerator` / `DispatchMessage` loop. (`PetzApp::Run` 0x472810 is an unreferenced copy of the same loop.)

## Per-frame tick (VERIFIED by disassembly)

**Pacing.** One frame per `WM_TIMER` 0x3EB (30 ms, set by WinMain). There is no catch-up and no
frame-time measurement: Windows coalesces timer messages, so a late frame is simply lost and the game
runs slower (55 ms granularity on Windows 95, ~16 ms on NT, so the 30 ms timer fires every ~31-47 ms).
`PetzApp::DoWndProc` 0x472D90 case `WM_TIMER` (0x004731C0: the shell window `g_ShlGlobals+0x4CC`, `IsWindowVisible(+0x4C8)`,
wParam 0x3EB) → **0x00473B30** (`PetzApp_TimerFrame`):
1. minimized (`g_ShlGlobals+0x29`, set by `WM_SIZE` `SIZE_MINIMIZED`) → `Oberon::RunTransitions` only;
2. quitting (`PetzApp+0x11`) → nothing;
3. `g_DlgGlobals+0x34` > 0 ("Skipping WM_TIMER m_SkipTimerMs") → decrement it, skip the frame;
4. else, unless a frame is already being drawn (`PetzApp+0x10`): the photo dialog (`g_DlgGlobals+0x29/+0x28`,
   `DoPhotoDialog`), **`PetzApp::DoDrawFrame` 0x4728D0**, then the `PetzApp` task list (+0 array, +4 count,
   vslot 0 of each), `HandleShlRequests` when `+0x24` > 0, and with "Fast Render" (`g_ShlGlobals+9`,
   registry bool read by `CShlGlobals::LoadGlobals` 0x454110, default off) and no message pending, a
   `PostMessage(WM_TIMER, 0x3EB)` to itself (run flat out).

Other `DoDrawFrame` callers: `WM_LBUTTONDOWN` / `WM_RBUTTONDOWN` while the button is already down
("never got WM_LBUTTONUP", 0x004734F3 / 0x00473573) and `DoIDM_WEB_FUNPACK` (0x004752FB / 0x0047535B).
`WM_PAINT` only marks the paint rect (minus the shell offset `+0x2BC/+0x2C0`) dirty on the stage
(`XStage::SetDirty(rect, false)` 0x474A00 → region +0x48); it is redrawn at the next frame.

**`PetzApp::DoDrawFrame` 0x4728D0**: re-entrancy guard (`this+0x10`) → `PrepareDrawFrame(1)` 0x472BC0 →
`XDrawPort::OpenScreenDrawPort` → **`PetModule::DoDrawFrame` 0x56F3C0** → `CloseScreenDrawPort`.

`PetModule::DoDrawFrame` 0x56F3C0:
1. `g_CursorSprite` vslot 0x2DC (cursor position `g_ShlGlobals+0x2F8/0x2FC`); `0x532320(0x6434B0)`
   (drops a global smart pointer 140 frames after it was set; TBD what holds it).
2. `Oberon::RunTransitions` 0x54A090: no transition pending → returns the minimized flag; else the old
   area's vslot 0xFC, `FixShouldIBeDeleted`, the switch, the new area's vslot 0xF8, `FixShouldIBeDeleted`,
   and true. True skips the rest of the frame (the counter does not advance).
3. `g_ShlGlobals+0x360` += 1 (**the global frame counter**).
4. `PetModule::CheckForPetToComeOut` 0x56EC60, `XCursor::Update`, the voice events (ViaVoice: a phrase
   (`0x6419B0`+0xC != -1) → `PushEventToAllPetz(0x35)`; else 3+ and the counter past the last time
   (`0x6441A0`) + 28 → 0x34).
5. **`Oberon::Run` 0x54A260**:
   1. `0x54A160`: `GetHostList(area, Match(), 2)` (every sprite in the area and, depth first, what they
      host; `Match` drops the deleted ones) and each one's `+0x3B98` = its index (`GetIsBefore`
      0x521AD0 / `GetIsBehind` 0x521C00 compare it);
   2. the area (`this+0x10`) Host vslots +0 RunClicks, +4 RunAlways, +8 RunUpdate (areas.md "Scene
      animation"), `Host::FixZOrder(false)`;
   3. `0x54B930(Oberon+0x58, 0x10)` = `GetHostList(area, Match(), clear)` → **`XStage::DrawSprites`
      0x469830** (`g_Stage`) on that list; then `AlpoSprite::s_UserStop` (0x643214) cleared,
      `FixShouldIBeDeleted`, and if no mouse button is down (`g_ShlGlobals+0x2DA/+0x2D0`) but
      `s_UserGrab` (0x643204) is set: the log "For some reason something thought...", its vslot
      0x224(0, 0), `s_UserGrab` cleared.
6. voice phrase reset (`0x6419B0`+0xC = -1); `g_ShlGlobals+0x2C4` set → clear it, `XCursor::JumpCutToCursor`.

Draw-time state: the sprites' `Draw` runs inside `DrawSprites`, after every sprite's update. A pet's
`Draw` draws `rand()` (the whiskers, `render_ballz.draw_whisker`, every 6th tick; line fuzz tables), so
the rand() stream depends on which pets are drawn each frame. A pet is drawn whenever a screen-dirty
rect touches it (and then whole: `+0x138`, set by `ScriptSprite::LoadScripts` 0x4584C0); its
`PopScript` calls `SetDrawRect` (→ `SetDirty(true)`) every tick, so in practice every frame.

Port (`tools/sceneanim.py` / `faithful/sceneanim.js` `SceneRun.step`): cursor point (PrepareDrawFrame),
`+0x360`++, `number_sprites` (0x54A160), RunClicks, RunAlways, RunUpdate, FixZOrder, `draw_stage`
(DrawSprites, `stage='dirty'`), FixShouldIBeDeleted (`SceneRun.run_frame` is the part from
`number_sprites` on). In a session (`tools/oberon.py` / `faithful/oberon.js` `Oberon.step`, shell.md
§4) the frame is `PetModule::DoDrawFrame`'s: PrepareDrawFrame, RunTransitions (a switch ends the
frame before the counter), `+0x360`++, CheckForPetToComeOut, `XCursor::Update` (no draws: the
port's cursor plays no stored animation), then the current area's `run_frame`. Not modelled (PORT): the voice events, `0x532320`, `JumpCutToCursor`,
"Fast Render", the skip-timer count.

## Copy protection / registration

`GetSerialNumber` 0x47BC30 shows the "Enter Dogz 4 Serial Number and User Name" dialog on first run. The port does not reproduce product registration (out of scope, and not part of the game's behaviour).

## Stage composition: XStage::DrawSprites (VERIFIED by disassembly; port `tools/xstage.py`, `faithful/xstage.js`)

`XStage` (`g_Stage` 0x640E30; ctor 0x468F50, `InitStage` 0x4691F0 from the shell rect
`g_ShlGlobals+0x288..0x298`): +4 **tile port** (the backdrop, `LoadTilePort` 0x4693D0), +8 **save port**
(backdrop + "stacked" sprites), +0xC **draw port** (save + the other sprites;
128 pixels larger than the window on every side, origin (128, 128), render.md §6.1), the window
(`XDrawPort::theirScreenDrawPort` 0x63B428); `XRegion`s +0x14 (save-dirty), +0x48 (screen-dirty),
+0x7C (restore); +0x10 "full redraw requested" (ctor, `LoadTilePort`), +0x11 "full screen pass" (ctor,
`FillStage` 0x4693A0), +0xB0 fill colour 0xF4 / +0xB4 fill flag (`FillSavePort` 0x469760, unused by
playscenes). `XStage::SetDirty(rect, b)` 0x474A00: b → +0x14, else +0x48.

Sprite fields (`XSprite` ctor 0x468080): +0x136 stacked (drawn into the save port: `Sprite_Cabn`,
`Sprite_CClo`, `Sprite_TClo`, `Sprite_Lair`, Gypsy Circus), +0x137 dirty, +0x138 always redraw whole
(pets via `ScriptSprite::LoadScripts` 0x4584C0; `Sprite_PPom`, `Sprite_Danc`, Yarn Ball), +0x13C whole,
+0x13D erase (1; `Sprite_Prop::InitProp` clears it: playscene props), +0x140 rect, +0x150 old rect,
+0x160 new region, +0x194 old region. `XSprite::SetDirty(b)` 0x45D300: b → +0x137; +0x13C = 1;
every rect writer (`SetDrawRect` 0x45D140 / 0x5221C0, `SetDrawPoint`, `SetHoldPoint`) calls
`SetDirty(true)`; `Filmstrip::JumpCut` alone does not. `SetDirty(rect|region, b)` 0x45D330 / 0x45D360
add to the new region. `SetClean` 0x468460: flags off, old = rect, old region = new region, new region
cleared. `FixStage` 0x468570 (when a sprite leaves the area, `Area::RemAlpoExtraCode` 0x5286B0): its
old rect and old region → +0x48 (+0x14 when stacked), cleared.

`DrawSprites(list)` 0x469830 (the list in z order; `XRegion::RealAppend` 0x455C00 merges rects):
- A, each sprite: rect != old → old region += old; +0x138 or +0x13C → new region += rect.
- B: +0x10 → +0x11 = 1, +0x10 = 0, +0x14 = +0x7C = the save port's bounds; else +0x7C cleared, each
  dirty stacked sprite's old and new regions → +0x14 (and +0x7C when +0x13D).
- C (+0x14 not empty): +0x7C rects `CopyTilePort` 0x469580 → save; stacked sprites `XStage::Draw` into
  the save port against +0x14.
- D: +0x11 → cleared, +0x48 = +0x7C = the playpen (`g_ShlGlobals+0x2AC`); else +0x48 += +0x14,
  +0x7C = copy of +0x48, each dirty sprite's old and new regions → +0x48 (and +0x7C when +0x13D).
- E (+0x48 not empty): +0x7C rects `CopySavePort` 0x469710 → draw port; the other sprites `XStage::Draw`
  into it against +0x48; +0x48 rects `XCopyBits` 0x4132E0 → the window. +0x14 and +0x48 cleared.

`XStage::Draw` 0x46ABA0: bounds = rect ∪ new region's bound (+0x17C, `XRegion` +0x1C, 0x455FD0);
+0x13C → the sprite's `Draw` (vslot 0x74) clipped to the bounds; else for each region rect, the
half-open overlap with the bounds: +0x138 or overlap == bounds → draw the bounds and stop, else draw
clipped to the overlap; then `SetClean`.

The clip reaches only what a `Draw` passes it on: `AlpoSprite::Draw` 0x526550 gives it to
`DrawFilmstripImage`; `ScriptSprite::Draw` 0x45C730 (pets) ignores it (`DisplayBallzFrame` at the rect,
unclipped); DLL overrides draw extra images with their own rect as the clip (the Family Room fire's
knob 0x10001A4D, the Kitchen sink's knobs 0x10002331, the cuckoo clock's pendulum, the wagon shelves'
toys via `ToySprite::DrawAwayFrameTo` 0x568080). Such images reach the window only where a dirty
rect covers them, so the DLLs dirty them themselves: `SetDirty(rect, true)` (vslot 0x48,
`AlpoSprite::SetDirty` 0x520890 → `XSprite::SetDirty` 0x45D330: +0x137, rect into +0x160) for the
knob after a click (Family Room 0x10001791, Kitchen 0x10001DA9 / 0x10001EB2), the clock face
(`Sprite_Cloc::RunUpdate` 0x572E10) and pendulum (0x10001486); `SetDirty(true)` (vslot 0x4C) for the
windows' and cabinets' clicks (Family Room 0x10002A02, Kitchen 0x10001651, `Sprite_Cabn` 0x55B0E3).

Where the window differs from a whole redraw (the original's look): a prop's (+0x13D = 0) new frame is
drawn over its old one without restoring the backdrop (transparent pixels keep the old frame: the Beach
wave, which `Sprite_Wave::Start` sets back to 1 at 0x10001B91; the Back Yard props are opaque); a
sprite whose image changes without a rect write or `SetDirty` keeps its old image (logged by
`tools/xstage.py` as "undirtied"); a stacked sprite that leaves the area is restored in the save port
only where +0x7C covers it; what a sprite draws outside its rect (a pet's pixels off its rect, the
knobs while the sink's rect is empty) shows only where a dirty rect covers it; two overlapping
sprites that swap places in the z order without being dirtied keep the old stacking on screen (the
Gypsy Circus band's drum and snare drum). A sprite that is neither whole (+0x13C) nor +0x138 gets
one `Draw` per overlapping region rect: a host that draws its children (the carrying case) draws a
pet inside it once per rect, and the pet's draw state advances each time (texture scroll
`XBallz+0x10E8`, the whiskers' rand() on every 6th tick).

Window: class "Petz 4 Shell Window Class by PF.Magic", style 0x02CF0000 (overlapped, clip children), created 375×300 then sized by `CShlGlobals::SetShlRect`; title = "Catz 4" / "Dogz 4" / "Petz 4" by `g_ShlGlobals+0x278` (product 0/1/2: Catz only, Dogz only, both).
