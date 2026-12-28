# Differential tests under emulation

The port is checked against the
original's **own code**: single functions of `Petz 4.exe` run under the Unicorn CPU emulator
with crafted arguments, and their results are compared with the Python reference tools and the
JS port.

- `tools/emu.py`: the harness (`Emu` class).
- `tools/emu_tests.py`: the tests. `python tools/emu_tests.py [names...] [--n N] [--no-js]`.
- `tools/emu_js.mjs`: runs the port's modules on the same inputs (`node`, JSON over stdin/stdout).

The full run takes about 10 minutes. It exits with 1 if anything mismatches.

## Harness (`tools/emu.py`)

Memory map:

| VA | contents |
|---|---|
| 0x00400000 | the PE image, mapped at its preferred base (no relocation), bss zeroed |
| 0x10000000 | heap: bump allocator for malloc/calloc/new; free is a no-op |
| 0x7E000000 | stack, 1 MiB |
| 0x7F000000 | import traps: one 16-byte slot per IAT entry; the IAT is patched to point at them |
| 0x7F100000 | sentinel return address for top-level calls, plus helper code |
| 0x7F200000 | TEB (FS base) |

- **Calls.** `e.call(va_or_label, *args, this=None, ret_double=False)`. cdecl by default; `this=` puts the pointer in ECX (`__thiscall`, the callee pops). Labels come from `labels.csv` here and the generated `labels_*.csv`.
- **Imports.** Integer-only CRT/Win32 functions are Python handlers that run on a code hook at the trap slot (rand/srand, malloc/calloc/free, memmove/memset, str*, ctype, atoi, timeGetTime...). The slot holds `ret` (cdecl) or `ret 4n` (stdcall). `_ftol`, `floor`, `_CIasin` and `_CIacos` are hand-assembled x87 stubs that run on the emulated FPU, with the same rounding-control changes as MSVCRT. Any other import raises `EmuError` naming it.
- **XMemory, resources, streams.** `tools/emu_load.py` (`LoadEnv`) lets the original's own loading code run: it maps the game's MSVCIRT.DLL and MSVCRT.DLL and binds the exe's stream imports to them, serves FindResource / LoadResource from `res/`, and stubs GlobalAlloc, sprintf and the few GDI calls (`StretchBlt` copies 8-bit bitmaps and stops the run outside their bounds). `CShlGlobals::LoadAndCheckLibrary` 0x00453FD0 and `XDownload::GetOldEntry` 0x00439060 are replaced. C++ exceptions are not dispatched: a throw (e.g. a texture that no module has) stops the run. Patch data (vtables) or functions that have not run yet: Unicorn keeps the translated block.
- **Toy DLLs.** `tools/emu_toys.py` (`ToyEnv`) maps a game DLL (`*.toy`) from 0x20000000 up, applies its relocations, binds its imports (`Petz 4.exe` by ordinal through the exe's export table, the CRT to the same traps) and calls its DllMain.
- **rand.** The handler is the MSVCRT LCG (`holdrand*214013 + 2531011`, `>>16 & 0x7FFF`). The `rand` test checks it against this machine's real `msvcrt.dll` through ctypes.
- **Static initializers.** `Emu()` runs the CRT `_initterm` tables (C++ 0x00617000..0x00618C38, C 0x00618C3C..0x00618C40) in table order, as the startup code does. These fill constants such as `g_MathPi` (0x0046C440) and `g_TwoPi` (0x0043CB50) and run static constructors. atexit registrations are accepted but never run. An initializer that reaches an unimplemented import is abandoned at that point.
- **x87 control word.** Unicorn starts the FPU at 0x037F (64-bit precision). A Win32 process starts at 0x027F (53-bit precision), and MSVCRT keeps it, so the harness sets FPCW = 0x027F before every call.
- **x87 transcendentals.** Unicorn (QEMU softfloat) computes fsin/fcos/fptan/fpatan through the host's double-precision libm, not with real x87 microcode. Results that depend on the last bit of these could differ from real hardware. None of the tested functions do: the `InitMath` tables come out identical at 53-bit and 64-bit precision. The Python references call `tools/fdlibm.py` (bit for bit V8's Math, so the JS mirrors match them exactly), which is not the host's UCRT libm either: the emulator checks of toy physics and the fudgers allow doubles 1e-12 relative apart.

## Tests (`tools/emu_tests.py`)

The results: 0 mismatches in every group, for Python and for JS.

| name | original function(s) | compared with | cases |
|---|---|---|---|
| `rand` | MSVCRT rand, `rand2` 0x0046C0E0 | `MsvcRand` (py, `faithful/petmath.js`), real msvcrt.dll | 12 seeds × 2000 draws, 1000 `rand2` |
| `trig` | `InitMath` 0x0046BAB0 → theCosTable/theSinTable | `COS`/`SIN` tables | 257 + 257 entries, two precisions |
| `angles` | `NormalizeAngle` 0x0046BC80, `RoundHalfAway` 0x00430D00 | `normAngle`, `xround` | 16k values |
| `rotate` | `sRotatePoint` 0x0042B7B0 / 0x0042E4D0, `DoHeadRotation` 0x0042B8B0 | `rotatePoint`, `headRotation` | 6.5k |
| `circles` | `InitCircleLookup` 0x0043A2C0, `XFillCircleEx` 0x0043C8A0 (thiscall on a fake XDrawPort) | `fill_circle_ex` / `fillCircleEx` | 2000 random CircleRenderBlocks (fuzz, outline, texture, clip circle, port origin) |
| `lines` | `XDrawPort::XDrawLine(LineRenderBlock*)` 0x0043D800 | `draw_line_lrb` / `drawLineLrb` | 2000 |
| `whiskers` | `XDrawWhiskerLine` 0x0043D170, `XDrawLine(p,p,c)` 0x0043CF90 | `draw_whisker` / `drawWhisker` | 2000 |
| `zorder` | `XBallz::ZOrder` 0x0042D9C0 | `zorder` | 500 pets, 1808 frames (z-shade hysteresis carried across frames) |
| `lnz` | `LinezCache::_parseFile` | `lnz.py` / `lnz.js` variation picking | 78 LNZ files × 8 seeds, 5240 variation blocks |
| `toy3d` | `XRotation::AxisRotate`, `ConvertTo` 0x004501C0, `Orthogonalize` 0x0044FE70, `TransposeTimes` 0x004510B0, `operator*` 0x00450F90, `ToySprite3D::AlignToPoints` 0x00569AA0, `AlignHeldToyToPet` 0x005696B0 (run with `--n 5000`) | `toybeh/_toy_sprite3d`, `toybeh/Auto-Rolling_Ball` (py, js) | 35000 |
| `istream` | the game's MSVCIRT.DLL `istream >> double` 0x780A44C0 / `>> int` 0x780A51FF with MSVCRT.DLL's `strtod` / `strtol` (`tools/emu_istream.py` maps both DLLs) | `IStream` in `lnz.py` / `lnz.js`: value bits, position, state | every number token of the 246 LNZ / CLZ texts, all strings of up to 5 grammar characters, random numbers |
| `arrive` | IsLocomotionTargetReached (`tools/emu_behave.py`) | locomote.py / .js | 4000 states × 2 |
| `phrases` | VoicePhraseHistory::PushPhrase 0x0056C1E0, VoicePhraseVector_Get 0x0056C310 | petsensors.py push_phrase | 50 lists |
| `catch` | ComputeCatchToyStuff 0x004C66B0 | locomote.py / .js | 4000 × 2 |
| `carrydock` | StateCarryPetDock 0x00498010's first tick | goalinfant.py / .js | 500 × 2 |
| `walkend` | StatePerformLocomote 0x004C26A0 at the end of a gait: step status 3, state 8 or the next gait; PlanSniffSprite 0x00506720 steps 2.0 / 2.1 (`tools/emu_behave.py`) | locomote.py / .js | 1000 × 2, 306 of the plan |
| `hopturn` | Fudger::InternalUpdate 0x004448E0 over a hop's aimed frames | fudger.py / .js | 257 turns × 3 lengths × 2 |
| `goaltail` | every ported Goal::Execute at status 1..5, mode 0..5; cases that call a virtual the stub lacks are left out | the goal modules (py, js) | 2530 of 3000, × 2 |
| `filters` | the 76 Goal::Filter bodies that are not `xor eax, eax`, on fake sprites; every pet method they call is a stub that logs its arguments and returns a chosen value; cases are kept and mutated when they reach new code (`tools/emu_filters.py`, notes/filters.md). `FILTERS=5,12`: these goals only; `LONG=8`: search longer for code not reached; `SHOW=n`: mismatches printed | `goalfilters.py` / `.js`: weight, priority, sprites, arguments, calls in order, draws | `--n 1000`, py and js |
| `finders` | 30 functions the filters call: FindPlayToy, FindTossToy, GenericFindToyMatch, MatchAdjectives, moods ... (`FILTERS=regex`) | `goalfilters.py`, `petbrain.py` / js | `--n 1000`: 60361 compared |
| `goalpick` | a real GoalManager (18 operations: AddGoal, SearchGoals, SearchAndAddGoal, the to-do list, UpdateGoals, UpdatePlan ...), GenerateNewGoal, MaybeAddPauseGoal; Filter, Execute and Plan::Execute answered from the case (`tools/emu_goalpick.py`) | `goalmanager.py` / `.js`: 10 slots, saved goal, to-do list, history, pet fields, calls, draws | `--n 600`: 7442 compared |
| `planbody` | every ported Plan::Execute at every step field, the pet's methods answered or logged by traps (`tools/emu_plans.py` / `.mjs`) | the goal modules (py, js): log, token and pet fields, rand stream | `--n 500`: 116338 of 117850, x 2; 11 plans have a step with no compared case |
| `goalbody` | every ported Goal::Execute at status 0..5, the same harness | the goal modules (py, js) | `--n 500`: 31879 of 32500, x 2 |
| `statebody` | State::Execute, one enter tick, tick or exit, the same harness; 76 of 80 states, the pet door's four in `doorstate` | the state functions (py, js) | `--n 3000`: 54833 of 68400, x 2; 25 states lack one of the three |
| `methodbody` | the methods the plan, goal and state bodies call, each one's own code with its callees answered or logged (`tools/emu_methods.py` / `.mjs`) | the Brain's methods (py, js): return value, fields, calls, rand stream | 197 of 301 methods with cases, `--n 200`: 20721 compared |
| `worldbody` | 31 questions about sprites (containers, holding, distance, facing, location, rotation, speed) on real sprites with their genuine vtables (`tools/emu_world.py` / `.mjs`) | the same | `--n 150`: 8996 compared |
| `mindbody` | sequences on the biorhythms, the association matrix, traits, emotions, the event list, the last-noticed table, territory marks, tricks; whole HandleBiorhythms / LoadPetBiorhythms ticks (`tools/emu_mind.py` / `.mjs`) | the same | `--n 150`: 97838 compared |
| `toybody` | every toy of the Toyz folder living in an area: the DLL's own code, its ctor, `InitToy`, `Host`, physics, `Oberon::Run` 0x0054A260 tick by tick (`tools/emu_toys.py` / `.mjs`, notes/toybodies.md) | `SceneRun` with the same toys and input (py, js): rects, z, filmstrips, fields, host lists, sounds and events in order, rand stream | 145 DLLs x 6 random sessions of 150 ticks; `EMU_TOYS="Cheese,Sled"` for some |
| `xcursor` | `XCursor`: its animation stack, Update and ChangeCursorImage (Windows' cursor calls stubbed) by random calls (`tools/emu_hand.py` / `.mjs`, notes/handmice.md) | `XCursor` of cursorsprite (py, js): fields, stack, rand stream | `--n 1200`: 18000 |
| `hartlive` | `Sprite_Hart` living in an area: ctor, InitHart, Start, clicks (`tools/emu_hand.py`) | `hart` (py, js) | `--n 1000`: 7525 frames |
| `diglive` | `Sprite_Hole` and `Sprite_Dirt` with toys buried and taken out by hand (`tools/emu_hand.py`) | `digsprites` and the toys' host (py, js) | default 10 sessions of 250 ticks; `--n 2500`: 6275 frames |
| `micelive` | the five mice made by `InitPetModule`'s calls, their lairs, toys and the cursor sprite, ticked by `Oberon::Run`; the mouse takes them by the tail; one session in four the Kitchen with its cockroaches (`tools/emu_hand.py`) | `mice` (py, js): fields, states, script VM with fudgers, lairs, area list, events, rand stream | default 6 sessions of 500 ticks; prints the seeds it leaves early |
| `cursorlive` | `CursorSprite::RunUpdate` 0x00533570 with wiggles, stillness, double clicks, held toys and mice (`tools/emu_hand.py`) | `cursorsprite` (py, js) | default 10 sessions of 400 ticks |
| `dresshand` | on a dressed pet drawn by the original: the four hit tests, `RemoveItemFromPet`, `PutOnNearestEmptySlot`, `WhichRegionBeingPet` (`tools/emu_hand.py`) | `pethand`, `clothes` (py, js), the picture too | default 16 sessions of 14 frames, 16 points each |
| `scenebody` | the ten playscene DLLs' own code: `GetSprite`, `RealInitArea`, `RealGoToArea`, `InitTempAlpo`, then `Oberon::Run` tick by tick with the mouse on the props (`tools/emu_scenes.py`, notes/toybodies.md) | `SceneRun` without a session (py, js): as `toybody`, and the area's own fields | 10 scenes x 6 random sessions of 400 ticks |
| `sessionbody` | a whole session with toys: `InitOberon` 0x00549150, the case, both closets, areas changed (every 10th seed and `--exe`: the Playpen, the Desktop and the screen saver, notes/playpen.md), `KillOberon` 0x00549AF0, then a second session on what was saved (`tools/emu_session.py` / `.mjs`, `--mess` for damaged registries, notes/toysession.md) | `Oberon` sessions (py, js): toys, host lists, sounds, events, registry, `rand()` state | `--n 600`: 1440 ticks (6 cases); seeds 0..69 of 340 ticks |
| `pettoy` | every toy with a stand-in pet: attach, detach, carry, SetUsed, Eat, medicine, a toy taken out of its mouth (`tools/emu_pettoy.py` / `.mjs`, notes/toysession.md) | the toys, `hold` and `goalexec` (py, js): as `toybody`, and the goals and emotions the toy gives | 145 toys, seeds of 150 to 200 ticks |
| `dllplan` | the goals, plans and states the toy DLLs register (Music Box, plush toys, Sled, Snowballz), in the world of `planbody` (`tools/emu_dllplans.py` / `.mjs`; `PLAN=2204` for one) | tools/toybeh/ (py, js) | `--n 300`: 48868 |
| `dllfilter` | their Goals' Filters, in the world of `filters` | tools/toybeh/ (py, js) | `--n 3000`: 33756 |
| `doorstate` | the pet door's states 0x0D..0x10, with the door, the case, the DoorList and a carried baby (`tools/emu_petdoor.py` / `.mjs`) | the state functions of petcase (py, js) | `--n 100`: 32098, `--n 3000`: 141176; every case counts, the original's crashes (OB-38) up to there: default 84000 (py and js together) |
| `petcase` | the door's and the case's RunUpdate, RunClicks, FixRects, SetOpen, SetDone; who comes out by itself: GetPetsNotOut, PickLoadPetz, LoadPetz; LoadPetz from the menu, with its messages (product or breed file missing) (`tools/emu_case.py` / `.mjs`) | `Door`, `Case`, `check_for_pet_to_come_out`, `load_petz` (py, js) | `--n 400`: 8000 |
| `petdraw` | HandleBlinking, HandleCaseZSort (with the original's own hand-point methods), SnagHangDraw, over many ticks each (`tools/emu_petdraw.py` / `.mjs`) | the Brain's methods (py, js) | `--n 1200`: 187800 ticks |
| `statewhole` | 80 states and 10 plans: one state object from enter over at most 30 ticks (new answers and cues each) to its exit (`tools/emu_states.py` / `.mjs`; alone: `python tools/emu_states.py 0A p20 --n 300`) | the state functions (py, js), every tick compared | `--n 100`: states 105876, plans 97246 |
| `methodwide` | 23 methods `methodbody` cannot provide a world for: ledge jumps, DetachSprites, SetGrabbing, the hole / basket / pillow searches (`tools/emu_wide.py` / `.mjs`) | the Brain's methods (py, js) | `--n 1500`: 38368 |
| `petnew` | a new pet as the Adoption Center makes it: DLLNew and InitPetSprite as a whole in the 22 breed DLLs' own code, `SEED=n` (`tools/emu_family.py` / `.mjs`) | `petinit`, `breeding`, `petfile` (py, js): the PetzInfo's bytes, rand stream, haul point | `--n 22`: 88 compared (py and js together) |
| `family` | two pet files loaded, both brought out, Mate, saved; the birth; the baby older or grown up; the grown child mated; a pair Mate refuses; files copied by hand (equal ids); `SEED=n` the first family (the same harness) | `petmodule`, `goallove`, `born`, `genetics`, `petfile`, `draw_pet` (py, js): every LoadInfo and PetzInfo, .pet file (pictures too), posts, rand stream | default 4 families: 1066 compared (py and js together); `SEED=21 --n 20`: 4793 |
| `oldpets` | the older games' pets: LoadAdoptedPets, FixUpVersionIIPetz, UpdateAdoptedPets, ImportAPetzII, ImportADog, ImportACat with CreatePet on made-up files, damaged ones too, dialogs answered by the case; the colour readers alone; `SEED=n`, `CASES=a,b` (`tools/emu_oldpets.py`, JS side in `tools/emu_family.mjs`, notes/oldpets.md) | `oldpets`, `petimport`, `petmodule` (py, js): every LoadInfo and PetzInfo, the files of the three folders, boxes with their texts, rand stream | `--n 40`: 4320 (py and js together) |
| `scriptvm` | two real ScriptSprites of a breed: ctor, InitScriptSprite, LoadScripts, then random pushes and PopScript; nothing answered by a hash (`tools/emu_script.py` / `.mjs`) | `scriptvm` + `petfudge` (py, js): fields, BallStates, stacks, fudgers byte for byte, rects, rand stream | `SESSIONS=8 SEED=30 --n 200`: 8806 |
| `livingpet` | whole pets made by the original's own code (ctor, breed DLL, BHD, SCP, LNZ, PetzInfo) living in a scene, `Oberon::Run` tick by tick, with the mouse, toys, a second pet, a nursling; nothing between their parts replaced (`tools/emu_pet.py` / `.mjs`) | `SceneRun` with the same pets, toys, mouse and seed (py, js): fields, goals, plans, state, script VM, BallStates, fudgers, biorhythms, events, sounds, area order, rand stream | `--n 1000`: 10 lives of 500 ticks; more alone: `python tools/emu_pet.py Catz/Calico --mode mouse --ticks 1000 --js`; sweeps to 2026-12-24 in notes/livingpet.md; other toys, clothes, growth: `--mode more,moretwo,dress,dresstwo,grow,growfamily` (notes/livingpet2.md) |
| `petsession` | whole pets in a whole session: `LoadAdoptedPets` 0x00554DD0, called out through the pet door, put back, taken along by Go To, the travel scenes with their hosts, `DoDrawFrame` 0x0056F3C0 frame by frame; drawing replaced, so redraws are not counted (`tools/emu_petsession.py` / `.mjs`) | `Oberon` sessions with pets (py, js) | `--n 250`: one life each of `door`, `edge`, `go`, `travel`, `grow`, `family`, `menu`; more alone: `python tools/emu_petsession.py Dogz/Labrador --mode go --pets 2 --ticks 300 --trace` |
| `petexe` | whole pets in the areas inside the exe: lives in the Playpen and the Desktop, the screen saver going on and off with the pets out or at home, all three in turn with the Kitchen (`tools/emu_petexe.py`, its loop is `petsession`'s; notes/playpen.md); GetNewSSProp, ReturnSSProp, the saver's copies of a pet, climbs counted; odd seeds on a 1600 x 900 screen with the Playpen resized | `oberon.py`, `exeareas.py`, `goalssv.py` and the brain (py + JS) | 4 lives (`--n 250`), `TICKS=n`, `SEED=n` |
| `scr` | Petz 4.scr's window procedures 0x004060AF, 0x00401000, 0x00402636, 0x0040275C with Windows' messages, registry, files and GDI answered in Python (`tools/emu_scr.py`): how it starts, the Slide Show, what ends it, the options | `exeareas.py` (the JS by the fixtures of the same cases, `tests/exeareas.test.mjs`) | `--n` cases |
| `average` | `Linez::Average` 0x0044E080 with `Linez::Copy` 0x0044DC80 and the Average* helpers, on Linez objects built in memory (`tools/emu_growth.py`; `LinezCache::Set` replaced by a `ret 4`) | `Linez.average` (`lnz.py` / `lnz.js`): every mixed and copied field | 8 adult / child LNZ pairs (Calico, Bunny, Dalmatian, Labrador, Bulldog, three hosts) × 2 seeds × weights 0, 1, 20, 50, 80, 99, 100, and random pairs with other list lengths |
| `growth` | `PetSprite::UpdateLinezFileStuff` 0x0051AA30, its callees replaced by recorders | `growth_of` (`petsensors.py` / `petsensors.js`), the calls' order and arguments | ages -3..130 |
| `ballzframe` | `XBallz::DisplayBallzFrame` 0x0042E810 and all below it, a quarter of the frames or more with the clip (BallState +0xE8..+0x100) on; the pet loaded by `Linez::LoadLinezFile` 0x0044AF10, the XBallz ctor 0x00428F30, `InitBallz` 0x00429530, `LoadBreedFrames` 0x00428B80 (`tools/emu_ballz.py`, `tools/emu_load.py`; 2026-12-23) | `PetDrawer` (`draw_pet.py`, `faithful/pet.js`): pose, z order, the whole port, `after_tilt`, the rand stream, the rotating textures' and paint balls' scroll; `lnz.py`: the Linez's fields, paint records, textures (Python; the JS side is compared by the port memory) | 6 LNZ x 2 seeds, rects inside, over and outside each edge |
| `ballzclothes` | the same with clothes: `ClothingInfo::InitFromFile`, `Clothing::AddTo`, `TakeOffAll`, `PutOnAll`, `XBallz::ClothesAddBallzChanged` | the same, with `clothes.py` / `faithful/clothes.js` | 6 pets in 2 to 4 items, 96 frames: on, off, on again |
| `ballzstacked` | the same with sprites on BallState +0xE4: `SetStackedSprite` 0x0042A080, `XSprite::DrawStacked` 0x00468690, `AlpoSprite::Draw`, `Sprite_Bowl::Draw`, `Filmstrip::DrawFilmstripImage` | the same, with `hold.py` / `faithful/hold.js`; the window's pixels | 6 pets, 72 frames, 53 with a head sprite, 151 ball sprites |
| `stageport` | `XStage::InitStage` 0x004691F0, the DIB section a `ret` | `render_ballz.StagePort`'s size | 3 window sizes |
| `curve` | `XDrawPort::XDrawCurveHack` 0x0043E2F0 in a stage port | `scene.draw_curve` / `scene.js drawCurve` | 300 |
| `diary` | `TravelDiaryDlgProc` 0x00484770 whole, `TravelDiary::StreamIn` 0x00484310, `DiaryInfo` StreamIn / Out, `DrawDiaryBitmap` 0x00484400, the window's calls stubbed (`tools/emu_diary.py`); this computer's GDI | `diary.py` / `diary.js`: page numbers, texts, pictures, buttons, the file; the scaled pixels (Python) | `--n 1000`: 200 runs, 200 sizes, 24 pictures |
| (`tools/emu_plyplayer.py`, a script of its own) | the browser plug-in npPetz.dll: Area_Plugin 0x100DFA80 with 0x100DF9A0 and its rand; the sprites' virtuals stubbed | `publisher.py` place_toys (the JS by the same cases, `tests/publishweb.test.mjs`): places, order, draws | 5000 |
| `text` | `Sprite_Case::Draw` 0x0055F200, `Sprite_Adpt::Draw` 0x0055A550, `Sprite_Hart::Draw` 0x00563670 down to `XDrawText` 0x00414CF0, GDI stubbed (`tools/emu_text.py`) | `textdraw.py` / `textdraw.js`: text, font, rect, format, colour | `--n 3000`: 6001 compared |

Comparisons cover the whole port memory, not just the drawn rectangle, plus the block fields the original writes back (rect, fuzz, angle, texture offset).

## Findings

- **`rand2(lo, hi)` with `hi <= lo` returns `lo` and does not call `rand()`** (`jg` at 0x0046C0EE). Any port caller must skip the draw too, or the shared stream shifts. `Stack::ResolveRand` 0x00468B50 (SCP rand2 tokens) is a different function and always draws.
- **Line spans spill into the next memory row.** `XDrawLine(LineRenderBlock*)` clamps the vertices rather than clipping the spans, so a span near the right edge runs past the row end into the neighbouring row of the bottom-up port memory (of the stage's draw port, 128 pixels past the window's edge: not seen). Only writes outside the whole buffer fall outside memory. Python and JS now write to flat port memory in the same bottom-to-top row order. Before this fix they clipped per row.
- **Circles with a clip circle whose inner diameter `d − 2t` is over 129** index past the circle lookup tables in the original. What gets drawn then depends on whatever memory follows the tables, so the test skips those cases (2 of 2000).
- **Out-of-buffer writes.** About 1% of the random circle cases write outside the port buffer in the original. In the game that memory belongs to someone else; the port drops those pixels. Compare inside the buffer only.

## Adding a test

1. Find the function's arguments and the globals it reads in the disassembly. Build them with `e.alloc*` / `e.w32`.
2. Write the reference call (Python) and a `kind` handler in `tools/emu_js.mjs` (JS).
3. Add a `test_<name>(args)` that returns a `Result`, and register it in `main`.
4. When the test turns up a difference, fix it in the Python reference and in the JS port identically, then note the finding here.
