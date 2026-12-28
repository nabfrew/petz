# The carrying case, its pet door, and a pet coming out (tools/petcase.py)

All from the disassembly of `Petz 4.exe` (decompiler output was only a reading aid; two misreadings:
InitCase's spot y uses (t+b)/2, and PreExit's `local_28._0_1_` is the bVar2 byte at [esp+0x54]).

## Functions

| VA | what | port |
|---|---|---|
| 0x00549150 | Oberon::InitOberon: `new Sprite_Case(1)` (0x3D8C bytes) → g_Case_ptr, InitCase(GetNewSessionID(1000)), at start-up | `add_case` |
| 0x0055C150 | Sprite_Case ctor (9 rand draws, below) | `Case._ctor` |
| 0x0055C6C0 | InitCase | `Case.init_case` |
| 0x0055D9F0 | Sprite_Case::FixRects | `Case.fix_rects` |
| 0x0055D310 | Sprite_Case::RunUpdate = AlpoSprite::RunUpdate, door's Host slot 8, FixRects(0) | `Case.update` |
| 0x0055CE30 | Sprite_Case::RunClicks: the door, then the five buttons (below) | `Case.click` |
| 0x00521210 | AlpoSprite::RunClicks (the case's part: Host::RunClicks, s_UserStop claim, grab) | `Case.alpo_run_clicks` |
| 0x0055E650 | Sprite_Case::PickPetz (vslot 0x2DC): +0x3D2C = slot, the pet menu | `Case.pick_petz` (menu: event) |
| 0x00561DA0 | Sprite_Door::RunClicks: a press opens the door (SetOpen(2, 0)) or toggles the lock | `Door.run_clicks` |
| 0x0055F200 | Sprite_Case::Draw | `Case.draw_ops` |
| 0x0055E4B0 | AreaMoveCode (from Oberon::MoveCase 0x0054A650 ← Area::RealGoToArea when GetMoveCase) | `Case.area_move_code` |
| 0x0055E620 | PickLoadPetz: first empty pet button slot → +0x3D2C | `Case.pick_load_petz` |
| 0x0055E9E0 | Sprite_Case::LoadPetz (vslot 0x2E0) | `load_petz` |
| 0x00561A60 / 0x00561BD0 | Sprite_Door ctor / InitDoor | `Door`, `Door.init_door` |
| 0x00561F50 | Sprite_Door::RunUpdate | `Door.run_update` |
| 0x00562230 | Sprite_Door::FixRects | `Door.fix_rects` |
| 0x00562570 | Sprite_Door::SetOpen | `Door.set_open` |
| 0x005624C0 | Sprite_Door::SetDone | `Door.set_done` |
| 0x00562210 → 0x0053E1E0 | MoveAlpoInside → Oberon::MoveAlpoToHost(pet, door host, -1) | `Door.move_alpo_inside` |
| 0x005626A0 | Sprite_Door::Draw: pets inside, door frame, lock frame (shut, stack empty) | `Door.draw_ops` |
| 0x004A15B0 | StatePreExitPetDoor (0xE) | `state_pre_exit_pet_door` |
| 0x004A22E0 | StateWaitBehindPetDoor (0xF) | `state_wait_behind_pet_door` |
| 0x004A2DC0 | StateExitPetDoor (0x10) | `state_exit_pet_door` |
| 0x0054CF90 tail | InitPetSprite: +0x491B = 0, +0x4912 = param 6, MoveAlpoToHere, GM+0x20 = 0, NewState(0xE) | `init_pet_sprite_tail` |
| 0x0056EC60 | PetModule::CheckForPetToComeOut (+ 0x0056E600/E790/E830/EA00/EAE0) | `check_for_pet_to_come_out` |

## Fields

Case: +0x3C68 Case Size (ctor 1), +0x3C6C+0x10i button rects (ButtA..ButtE), +0x3CBC+4i button
state (0 up, 1 held, 2 released on it), +0x3CD0+4i button press (frame offset), +0x3CE4+i held with
the cursor off it, +0x3CEC/+0x3CFC icon rects, +0x3D0C two pet smart pointers (+0x3D18, +0x3D28),
+0x3D2C picked slot (-1), +0x3D30..+0x3D3C icon strips CaseIcon_CatF/CatM/DogF/DogM,
+0x3D40 door, +0x3D44 ToyzA rect, +0x3D54/58/5C cols 3 / rows 3 / slots 9, +0x3D60/64 slot w/h,
+0x3D68 slot rects, +0x3D74 slot points, +0x3678 ledge, +0x3BB4 grab rect, host +0x3430
(InitHost(2, true, 10); state +0x353C = size ? 2 : 0). SetAdjValue (6,4) (7,8) (8,100) (9,100)
(10,70) (0x16,20). Sounds `Sounds_Case.txt`.

Door: +0x3C68 state (0 shut, 1 forwards, 2 backwards), +0x3C6D hold, +0x3C6E locked
(= g_ShlGlobals+0x386 "Want Door Locked" every RunUpdate), +0x3C70 door rect, +0x3C80 lock rect,
+0x3C90 lock frame, +0x3C94/+0x3C98 LockA first/last (64/73). Adj 0 = 2 (DoorMatch). Not
clipable/physical. Host InitHost(3, false, 0): EOpen 3 so its pets get RunUpdate from it. Sounds
`Sounds_Door.txt`: 0-7 DoorBump, 8-15 DoorOpen, 16-19 DoorSwat, 20-22 LockOpen, 23-25 LockShut.

Pet: +0x4912 = InitPetSprite param 6 = !LoadPetz param 2 (param 2 = "was in the playpen at the
last exit", idx != -1 in CheckForPetToComeOut); +0x491B setup done; +0x491C (ctor 1);
+0x4B78 tick counter; +0x4B7C; +0x4B80/84 door centre; +0x4B98 "goes straight out";
+0x4B99 / +0x4B9A (0xF); +0x3E10 (no horizon, set during the exit); +0x3B70 z bias = 50;
+0x32A0 clip on, +0x32A4 / +0x32B8, +0x32A8..+0x32B4 clip rect; +8 (0x56 in 0xF, 0x64 on its exit; meaning TBD).

## Default geometry (fresh install: size 1, SizeBA, not a travel env; frame offset (20,400))

- case rect (41,412,297,634), centre (169,523) = SizeBA frame centre + (20,400); z bias 0, re-sort 1
- grab rect +0x3BB4 (129,412,209,437) = (l + (w-80)/2, t, r - (w-80)/2, t+25)
- ledge +0x3678: InitCase sets (l,t,r,t+1), then ToyzA's raw bounds (119,51,267,223) after its
  FixRects(1) (QUIRK); every later FixRects with moved/force: (41,437,297,462) = (l, t+25, r, t+50)
- ToyzA (139,451,287,623), slots 49 × 57, 3 × 3
- buttons ButtA (50,499,133,520), ButtB (50,477,133,498), ButtC (94,452,118,473), ButtD (50,452,93,473),
  ButtE (119,452,133,473) drawn with frame ButtE+2 for size 1; icons (51,501,70,519), (51,479,70,497)
- door rect (50,524,134,622), centre (92,573); lock rect (41,589,83,617)
- pet on its PreExit setup tick: SetDrawPoint(142,553); script target alignBallToPt(ball 7,
  door.l + 10 = 60, door.b - 10 = 612) when not waiting (door.l + 40 when +0x274 == 0), else
  (ball 10, 92, 578)

## rand() draws, in order

1. Case ctor: 9 × `(rand()>>2)%6 - 3` (slot points x) — at start-up in the original.
2. CheckForPetToComeOut (when it runs): GetMostNeglectedPet `%100 < 50` only for a pet not better
   than the best so far; `%100 < 30` (sets PetzInfo+0x44 = time()); GetRandomPetToComeOut `%100 <
   (pets out ? 5 : 20)` then `% len(not out)`; Case::LoadPetz `(%30 + 15)*14` → +0x368; then the
   breed's InitPetSprite draws (not ported); last the reschedule `(%30 + 30)*14` (normal) or
   `(%8 + 2)*14` (+0x274 == 0 or screen saver), which overwrites LoadPetz's.
3. Every call of 0xE / 0xF / 0x10 (enter and exit calls included): `% doorCount` door pick (none
   when no door: the state returns at once).
4. 0xE: tick 2 another door pick (MoveAlpoInside); pets with +0x491C == 0: another pick + MoveAlpoInside
   every tick; setup tick: wait gamble `%100` (one draw; only with +0x4912 and not locked).
5. Door SetOpen: `%8 + 8` (also from a click on the door: RunClicks' SetOpen(2, 0)). Door RunUpdate
   shutting: `%8 + 8`; lock steps `%3 + 0x14` / `%3 + 0x17` (after a click on the lock too).
   Case RunClicks: one draw, only for a release on ButtE (the size toggle): sound
   `(size == 1 ? 1 : 3) + (rand()>>2) % 2`. The door click, the lock click and the other buttons draw nothing.
6. 0xF enter: PickFrom2(0x10,0x11) when bio7 ≥ PetzInfo+0x1C. Tick: gamble `%100` (each tick
   it is reached: +0x4B99 with the door open, i.e. after a user click); cue 7 (+0x274): `%100` then `%4` or `%8`; script end: `%100` (≥ 60 and not
   +0x4B9A → look again), then `%100` (< 25 → 0x8B) on the go-back path.
7. 0x10 enter: BEvent `% count` (mixed breeds only); exit action `%100` gates (bio0 > 50 / > 20);
   tick: from the 7th call `%100 < 10` → MakeVocalSound (which draws more; not ported).

## Brain / SceneRun interface needed (petcase `CaseMixin` provides stand-ins)

Brain: `pet` (.s, .run, .update), `rng`, `vm` (.push_script_elements, .suppress), `sm`, `gm`
(.set_goal_processing, .processing), `shl` (f1C f2B f30 f274 f278 f2C8 f348 f360 f364 f368 f386 f4D8 f4DC),
`petzinfo.f1C`, `sprite`, `f4904`, `f4B20`, `f4B30`, `f4B78`, `f4B80`, `f4B98`, `newborn`, `infant`,
`adj_species`, `new_state`, `pop_script`, `cued`, `reset_stack`, `push_uaction`, `push_layered_uaction`,
`set_head_tracking`, `look_at_user`, `look_at`, `push_event`, `get_pet_biorhythm2`, `map_from_uball`,
`vm_sprite_330C`, `ev`, plus CaseMixin (`case_init_fields` to call in the ctor). `pet_id` (+0x3698).
SceneRun: `rng`, `tick`, `area`, `crib`, `props`, `beh`, `playpen`, `mouse`, `sound`, `event`, and new
`case`, `brains` (the pets), `shl` (ShlGlobals; `run_shl`). The case's draw needs `s['case_draw']`
(draw ops) in scene.draw_sprite; the pets inside the door are not in `run.area` (drawn and
updated by the case).

## Clicks (how a mouse click reaches the case and its door)

1. `PetzApp::DoWndProc` 0x00472D90: WM_LBUTTONDOWN sets PetzApp+0x2C = 1 (and SetCapture),
   WM_LBUTTONUP clears it (WM_LBUTTONDBLCLK: +0x2E = 1, +0x2C = 0; the right button: +0x2D / +0x2F).
2. Every 30 ms frame `PetzApp::DoDrawFrame` 0x004728D0 calls `PetzApp::PrepareDrawFrame(1)` 0x00472BC0:
   the 10-frame histories shift, `g_ShlGlobals+0x2DA` = PetzApp+0x2C (only with +0x28 or +0x274 == 5
   and +0x4D8 / +0x4DC clear), the cursor +0x2F8/+0x2FC = GetCursorPos in the client. So +0x2DA is
   the button **level** this frame and +0x2DB the last frame's: `+0x2DA && !+0x2DB` = pressed,
   `!+0x2DA && +0x2DB` = released. A press and release inside one frame is never seen.
3. `PetModule::DoDrawFrame` 0x0056F3C0 → `Oberon::Run` 0x0054A260: the area's Host vslot 0 RunClicks
   (`Host::RunClicks` 0x0053D0E0: the children in reverse list order, i.e. front-most first), then
   RunAlways, RunUpdate, FixZOrder, DrawSprites, and last it clears `AlpoSprite::s_UserStop`.
4. The case is an area child: `Sprite_Case::RunClicks` 0x0055CE30. Case host state +0x353C == 0
   (Case Size 0): it calls the door's RunClicks itself; then `AlpoSprite::RunClicks` 0x00521210 →
   `Host::RunClicks` on the case host (state 2: the door in slot 9) → `Sprite_Door::RunClicks`
   0x00561DA0 → `AlpoSprite::RunClicks` (door) → `Host::RunClicks` on the door host (the pets
   behind it: PetSprite::RunClicks 0x0054E510). Back in the case's AlpoSprite::RunClicks: the case is
   grabable (+0x3667 = 1), so with the cursor on it it claims s_UserStop (dynamic_cast<Area> of its
   parent succeeds) and a press on its handle (GetGrabRect, +0x3BB4) picks it up.
5. The door: bails if GetGrabbing (+0x3C40), s_UserGrab or s_UserStop is set or the cursor is off
   its draw rect; its parent is the case, so it never claims s_UserStop. On a press: +0x49C = 10;
   nothing while its frame stack plays; in the lock rect: g_ShlGlobals+0x386 = !locked and +0x3C6E
   = !locked (RunUpdate then steps the lock frames); elsewhere PushTransitionToNeutral(7) and
   SetOpen(2, 0): opens backwards, no hold, so RunUpdate shuts it when the animation ends unless the
   button is still held on the door (0x00561FB8 reads +0x2DA, the level).
6. A waiting pet (0xF, +0x4B99) sees the open door at its next tick and gambles; failing it goes
   out (0x10) through the open door (calico seed 1: the click on tick 20 is followed by 0x10 at
   once; the door shuts at tick 28 with the pet still inside it, as SetOpen(2, 0) holds nothing).
7. The buttons (after the door, unless s_UserGrab or another sprite's s_UserStop: then every held
   button lets go, 0x0055D29B): press on a button → +0x3CBC++ and +0x3CD0++ (drawn pressed);
   while held, the drawn frame follows the cursor (+0x3CE4); the release on it → +0x3CBC = 2 and the
   action at once (0x0055D071, table 0x0055D2F4):
   - ButtA / ButtB (the pet buttons): adopted pets and an empty button → PickPetz(i): +0x3D2C = i,
     a popup menu of the adopted pets not out (breed text, icon; dependent / runaway ones
     filtered) pushed to the shell (`PetzApp::CommandList::Push`, TrackPopupMenu); the pick loads
     the pet (Sprite_Case::LoadPetz). A button that has a pet → WarningMessageWithShutoff(0x13,
     0x1586, 0x1589). No adopted pets → GoToAreaByName("Adoption Center"). Then sound 0 (CaseButt01).
   - ButtC: the camera. Shell request 5 (`PetzApp::HandleShlRequests` 0x00472950) ->
     HandleShlRequest_Photo 0x00475A90: the photo dialog (g_DlgGlobals+0x24) to the front if it is
     up, else g_DlgGlobals+0x29 = 1; the next PetzApp_TimerFrame (0x00473B9B) then opens
     DoPhotoDialog(g_DlgGlobals+0x38) 0x004880F0 (DIALOG 135). The port (tools/oberon.py
     do_photo_dialog) logs a 'photo' event; faithful/index.html shows the canvas as an image (PORT).
   - ButtD: `Oberon::PickArea` 0x0054B050 at ButtD's (right, top): the Go To menu (request 9).
   - ButtE: Case Size toggle (open / closed case), host state 2 / 0, PushGroup(size group) +
     UpdateFilmstripAndRect, sound CaseOpen01/02 (opening) or CaseShut01/02 (closing): one draw.

Ported (tools/sceneanim.py `prepare_draw_frame` / `press` / `release` / `click`, faithful/sceneanim.js; the page
sends pointer down / up / move): steps 2-7 except what is listed below.

## PORT stand-ins

- Case created at add time (its 9 ctor draws come from the run's stream, not at start-up).
- Case Size / Case Spot: a session's registry (input.md), elsewhere a fresh install. Travel env flag is a parameter.
- Clicks: the cursor is unknown until the first click / move; +0x2DA's sampling and the
  case dragged by its handle: input.md; `SceneRun.click` is a press for one frame (+0x2DB
  read as up) released the next. Pets picked up: hand.md. Outside a session (tools/oberon.py) the PickPetz menu, the warning, the
  camera, ButtD's Go To menu and the PostMessage 0x85D are events; in a session they are the
  shell's (tools/oberon.py, tools/gotomenu.py); ButtA / ButtB count the run's pets as the adopted pets.
  SetDirty is not modelled. g_ShlGlobals+0x49C is stored (meaning TBD).
- Without a door click a pet that waits behind the shut door (0xF, +0x4B99) never comes out: it
  scratches / calls until its go-back roll, then EnterBackyard (fixture seed 1).
- Pet icon/name text drawing. The shelf toys (RealFillOnce, LoadToyz / SaveToyz, MoveAwayFrameTo,
  GetDropTest / MoveAlpoInside) are ported in a session (tools/caseshelf.py); a playscene run on
  its own has an empty shelf.
- PetSprite::SetShouldIBeDeleted: ResetPet (vslot 0x914), DetachSprites(-1, 0x29A) and the Crib
  move are ported (CaseMixin.reset_pet, set_should_i_be_deleted).
- collect_doors = run.case's door when the case is in the area (DoorMatch over GetHostList recursive).
- GetOtherPetSprites (0x00531C50) / GetOtherSuitablePet (0x00531EA0) = the run's other brains.
- MapTraitToRange (0x00531A50) = middle of the range (personality not ported).
- Biorhythms (vslot 0x718) are petbrain's 0x32; PetzInfo+0x1C is 0.
- MakeVocalSound (0x0050B260), SetFudgerNow (0x00443F50), SetControlSprite (vslot 0xFC),
  BannerAble BEvent copies, PostMessage 0x85D, ImportConfirmDlg, Sprite_Adpt::LoadPetz: events.
- The pet clip rect (+0x32A0..+0x32B8) is stored, not applied (its reader, the pet clipping, is not ported).
- CheckForPetToComeOut: adopted pets are dicts; days since out (difftime*c_SecondsToDays) is given; screen-saver branches and GetPetsNotOut's runaway test are flags.

## TBD

- Pet +8 (0x56 / 0x64) meaning; +0x32A4 / +0x32B8 use in the clipping (0x00460F20 or ClipToPlaypen).
- The case's GetAddH (+0x3C18; taken 0) and where the case's Ledge reaches the area's ledge list.
- HandleCaseZSort (pet vslot 0x4DC) and the z order of a pet just out vs the case.
- g_ShlGlobals+0x49C (set to 10 by every click on a sprite).
- The closed case (Case Size 0, SizeAA): what the door and the pet exit do there (the port keeps
  drawing and running the door as the code reads; not compared with the original).
- InitPetSprite's own draws before NewState(0xE) and the screen-saver placement.

## Errors in ../brain.md §4

1. CheckForPetToComeOut: it runs the bring-out first and reschedules after (both branches), and
   it also runs before the countdown expires at ticks 1/0x38 for pets left in the playpen
   (+0x348) and at tick 0xE on a first run. Case::LoadPetz's `(%30+15)*14` is then overwritten.
   LoadPetz param 2 is "was in the playpen at the last exit", not "brought out by the user".
   Max 2 pets out; a free case pet slot is needed; nothing comes out while the first pet out has +0x3E10.
2. 0xE: newborn/infant go to the Crib (MoveAlpoToHost(GetArea("Crib"))), ResetStack(2,5),
   SupressNextAutoTransition — not "carried". Clip rect = the door rect exactly with
   +0x32A4 = −32000, +0x32B8 = 0 (not top −20). SetDrawPoint is (door cx **+ 50**, cy − 20).
   Also SetFudgerNow(0x40), PushScriptElements (fudger rate 2000/target 0, alignBallToPtSetup
   ball 7 at (door.l+10, door.b−10) or ball 10 at (cx, cy+5)), SetHeadTracking(self), LookAtUser.
   0x189 is the normal pet's; 0x89 only for +0x491C == 0 pets (re-pushed at every script end:
   they never leave 0xE by themselves). The wait gamble: one draw, thresholds 95/75 by tick
   0x4EC when bio7 < PetzInfo+0x1C, else 75; only with +0x4912 (and not locked). The door opens
   (SetOpen(1,1)) on cue 3 when not waiting.
3. 0xF: UAction 0x87 when bio7 ≥ PetzInfo+0x1C, 0x88 below; the PickFrom2 banner draw is only
   on the 0x87 path. Not waiting (+0x4B99 clear) and unlocked → 0x10 (SetOpen(1,1) when shut).
   Waiting (+0x4B99) with the door shut: the pet stays until the user clicks the door
   (Sprite_Door::RunClicks 0x00561DA0 → SetOpen(2,0), no hold); waiting with the door open:
   ResetStack(0,5) + MapTraitToRange gamble every tick (0x004A27AA: `[esp+0x6C]` is door +0x3C68
   == 0, `jne 0x004A28E1` skips the gamble while the door is shut), failing goes to 0x10 through
   the open door. (An earlier reading of this note, and the port until 2026-12-18, had the test
   inverted: the gamble with the door shut, the pet walking out through it.) +0x4B7C (going back)
   and the pet off the door rect → EnterBackyard: PetSprite::SetShouldIBeDeleted 0x0054F750 →
   AlpoSprite::SetShouldIBeDeleted 0x00522760 moves the pet to the Crib (out of the door, no longer
   updated or drawn). Cue 7 door sounds (DoorSwat/DoorBump) only with +0x274.
4. 0x10: the big-window branch is rect height **> 0x82** and +0x30 set: cat && bio0 > 50 && 50 %
   → 0x18A, else **0x18D** (missing from the doc); small: 0x18A / 0x18B / 0x18C as the doc says.
   The BEvent is random only for mixed breeds. The vocal-sound counter starts at the 7th call.
   Cue 0 clip: +0x32A4 = −20, +0x32B8 = 0 (carried pet: 0 / −20). Exit: SetOpen(0,1) releases the
   hold so the door shuts on its next RunUpdate.
5. Sprite_Door::SetOpen pushes the nonexistent group "OpenA" (QUIRK).
6. Not §4 but related: petbrain's `_Shl.f274 = 0` is the adoption-centre mode; playscenes run with
   GetShlMode 2 (Area 0x00527090; LoadGlobals sets 2).
