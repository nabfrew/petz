# ScriptSprite align and throw requests (tools/alignreq.py)

The rect side of the SCP verbs `alignBallToPtSetup` 0x04, `alignBallToPtGo` 0x05,
`alignBallToPtStop` 0x06, `alignFudgeBallToPtSetup` 0x07 and `throwMe` 0x62, which
tools/scriptvm.py only records as events (`processAlignRequest`, `initializeAlignRequest`,
`initializeThrowRequest`). Transcribed from the disassembly; the Ghidra decompile was a reading
aid only. Not wired into tools/scriptvm.py / tools/petsprite.py yet (see "Wiring").

`python tools/alignreq.py` runs the self-test: ProcessAlignRequest walks, the frame counts
(rand2 draws), the throw velocity, InitializeAlignRequest / InitializeThrowRequest on fake VMs,
and the pet-door case: the VM is patched at runtime (`install`) and the ball pushed by
tools/petcase.py `_pre_exit_setup` (`alignBallToPtSetup(37, 92, 578)` for the Calico) reaches
(92, 579) after the 10 aligned frames (without the patch it ends at (181, 729)). `--emu` runs the
real code under Unicorn (tools/emu.py): ProcessAlignRequest 0x0045C270 (60 random walks, 1289
calls, rect / float32 accumulators / i / flag), InitializeAlignRequest 0x0045C320 (40 cases:
the count with rand2 frames and arguments, all 59 fudgers, the -12 / -11 / ball / other branches,
the float32 steps, the Clone / Restore calls; PopScript patched to `ret`, GetBallOffset hooked,
vslots 0x7C / 0x80 / 0x28 stubbed) and InitializeThrowRequest 0x0045C030 (40 cases: count, rand2
draws, mouse history, heft, all 59 fudgers): 0 mismatches. Perturbed transcriptions (sum read
back as float32, no 0.1 term, no actionStart stop) give 227 / 34 / 2 mismatches.

## Fields

| offset | VM attribute | what |
|---|---|---|
| [0x2D60] | `align_pending` (scriptvm) | alignScripts 0x03: MoveFrameRect on the next frame element. Unrelated to the requests below |
| [0x2DC4] byte | `align_request` (scriptvm) | ProcessAlignRequest runs at every frame end while set |
| [0x2DC5] byte | `align_setup` (scriptvm) | Setup done, waiting for Go |
| [0x2DC8] | `align_args[0]` | ball (>= 0), -11 = the draw rect's centre, -12 = fudgers only (0x07); anything else aligns (0, 0) |
| [0x2DCC] / [0x2DD0] | `align_args[1..2]` | target point (screen) |
| [0x2DD4] / [0x2DD8] float | `align_step` (new) | dx / n, dy / n |
| [0x2DDC] / [0x2DE0] float | `align_acc` (new) | accumulators |
| [0x2DE4] | `align_i` (new) | frames done |
| [0x2DE8] | `align_n` (new) | frames of the request |
| [0x3038] | `heft` (new) | SetHeft 0x0045D490 (vslot 0xD4): ctor 6, PetSprite 8 (InitPetSprite 0x0054D31A), MouseSprite 3; no breed DLL calls vslot 0xD4. The throw decel |
| [0x32EC] | `env.env_saved` (scriptvm) | the clone pointer: non-zero during a dry run |
| [0x3364] | `swing` (scriptvm) | the swing sprite; a throw unlinks it |

The ctor 0x004566F0 does not initialise [0x2DD4..0x2DE8]; they are written before they are read.

## The verbs (ScriptSprite::PopScript 0x0045D830 element loop)

- alignBallToPtSetup 0x0045F741 (b, x, y): [0x2DC8] = b, [0x2DCC] = x, [0x2DD0] = y (three reads,
  rand2 resolved), PopScript's local "align go" [esp+0x12] = 0, [0x2DC5] = 1.
- alignBallToPtGo 0x0045F7E2: if [0x2DC5]: "align go" = 1, [0x2DC5] = 0.
- alignBallToPtStop 0x06: a no-op in PopScript; it only ends InitializeAlignRequest's count.
- alignFudgeBallToPtSetup 0x0045F801 (f, t): [0x2DC8] = -12, [0x2DC5] = 1, then
  UpdateRequestedFudgerList(f) and **Fudger::SetupAlign(t)** on each listed fudger, inline (the
  second argument is the align target, not a count). It does not touch "align go".
- throwMe 0x0045F086: the local [esp+0x13] = 1.

## Frame end (0x0045FB67..0x00460458)

1. MoveFrameRectBall(glue) / MoveFrameRect on the local rect [esp+0x50] (0x0046030B / 0x0046032B).
2. 0x00460330: if [0x2DC4]: **ProcessAlignRequest(&rect)**.
3. 0x00460346: YTrans 0xB38, XTrans 0xA80 fed 0, rect += (dx, dy) (tools/fudger.py `move_rect_offsets`).
4. GetDrawPoint → [0x1D0]; unless [0x32EC]: DoLocationClipping (vslot 0xE4), cues (vslot 0xF0).
5. SetDrawRect(rect) (vslot 0x2C), then the alignScripts push when the stack ran out.
6. 0x0046042F: if "align go": **InitializeAlignRequest(&rect)**; 0x00460443: if throwMe:
   **InitializeThrowRequest(&rect)**. Both ignore the rect argument.

## ProcessAlignRequest 0x0045C270 (rect)

```
a0x = ftol(accx); a0y = ftol(accy)
sx = stepx + accx; accx = float32(sx)      ; fst: the unrounded sum stays on the x87 stack
sy = stepy + accy; accy = float32(sy)
dy = ftol(sy - a0y); dx = ftol(sx - a0x)
rect.left/right += dx; rect.top/bottom += dy
if ++i >= n: [0x2DC4] = 0
```
The moves telescope to ftol(n·step) in float32 sums, so the total can be one pixel short of d
(faithful): d = 100 over 3 moves 99, 486 over 10 moves 485, -151 over 10 moves -150 (the door
case ends at y 579 for 578).

## InitializeAlignRequest 0x0045C320

1. n (0x0045C32B): push the current stack's cursor; do { v = next element (a rand2 token is
   resolved: **rand() draws**, in order); stop at alignBallToPtStop / actionDone / actionStart;
   v < 0x40000000 (signed) → n++; else Stack::Skip(theVerbInfo nargs) (a rand2 argument counts as
   one, no draw) } while count > cursor; pop the cursor. The frame that ended this PopScript is
   already consumed, so n = the frames after it. The VM does not count anything: the function
   does (doc error in fudger.md TBD).
2. n ≤ 0: return.
3. Fudger::AlignOverStepsGo(n) on all 59 (only the armed ones act).
4. [0x2DC8] == -12: return.
5. [0x32EC] == 0 → [0x32EC] = Clone(true) (vslot 0x7C, ScriptSprite::Clone 0x004570F0).
6. The dry run: **ScriptSprite::PopScript (direct call) n times**. The sprite really plays the next
   n frames: MoveFrameRect*, SetDrawRect (AlpoSprite::SetDrawRect: dirty flag, ClipToPlaypen),
   rand() draws, fudger verbs, layers. [0x32EC] skips DoLocationClipping, the cues, soundPlay
   (HandleSoundVerb 0x00460650) and removeDownloadedScripts (0x0045DB8B).
7. rect = GetDrawRect (vslot 0x28: +0x140 after the dry run); pt = ball ≥ 0:
   XBallz::GetBallOffset 0x0042A880(&pt, next BallState [0x31B8], rect, ball) = ball.xy −
   bbox.min + rect.left/top (ball not range-checked); −11: ((l + r) / 2, (t + b) / 2) (C
   division); else (0, 0).
8. [0x32EC] ≠ 0: RestoreFromClone (vslot 0x80), delete it (vslot 0, flag 1), [0x32EC] = 0.
9. dx = [0x2DCC] − pt.x, dy = [0x2DD0] − pt.y; [0x2DC4] = 1; acc = 0; i = 0; n stored;
   step = float32(dx / n), float32(dy / n) (fild / fdiv / fstp dword).

So the ball (or rect centre) reaches the target at the end of the n-th following frame, as far
as the dry run predicted it.

### Clone / RestoreFromClone (0x004570F0 / 0x00457170 → CloneCopy 0x00457180)

Clone(true): `new ScriptSprite(1)`, [0x134] = 1 (is a clone), [0x135] = true, CloneCopy(src):
XSprite::CloneCopy 0x00468280 (+0x136..+0x1C8, the draw rect +0x140 included), the 0xBA9 dwords
+0x1CC..+0x3070 (XSound, the 59 fudgers, every VM field below 0x3070), XBallz [0x3080], the two
BallStates (operator=), [0x32FC] (0x0045CC50), the smart pointers [0x3300..0x3384] (swing,
target, tracked), [0x3418] and the 6 + 5 stack **pointers**; then, as [0x135] is set, the
source's current stack pushes its cursor (0x00457450). RestoreFromClone: CloneCopy back
([0x134] = 0) and, since the clone's [0x135] is set, the current stack pops its cursor
(0x004574AC). With [0x135] = 0 it would SaveState / RestoreState all 11 stacks instead.

Consequences (faithful, BUGs): the stack objects are shared, so only the current stack's cursor
is rewound: the 5 **layer stacks advance by n frames** during the dry run and stay there, and
anything the dry run pushes / compresses into the stacks stays. rand() draws are not undone.
AlpoSprite fields (+0x3BB4 grab rect, +0x3BD0 dirty) changed by the dry run's SetDrawRect stay.
A nested request in the dry run uses the outer clone, restores and deletes it; the outer one then
restores nothing.

## InitializeThrowRequest 0x0045C030

1. [0x3364] (swing sprite) → XDLink::Detach, 0.
2. n = frames to the next **actionDone** only (same loop, rand2 draws), minus 1 (0x0045C0F4).
3. n < 1: Fudger::Reset tilt (0x350) then roll (0x298), **return** (no offsets, no mouse read).
4. tilt SetupAlign(0), roll SetupAlign(0), tilt AlignOverStepsGo(n), roll AlignOverStepsGo(n).
5. Cursor history g_ShlGlobals+0x2F8 (this frame), +0x300 (last), +0x308 (before): written by
   PetzApp::PrepareDrawFrame 0x00472BC0 (10 (x, y) entries shifted up to +0x340; +0x2F8 =
   GetCursorPos − client origin − g_ShlGlobals+0x2BC / +0x2C0).
   vx = ftol((x0 − x1)·0.4) + ftol((x1 − x2)·0.1) (k_d0_4 0x00599728, k_d0_1 0x00599720), vy
   likewise; each clamped to [−125, 125].
6. XTrans 0xA80 SetDriftTarget(0), YTrans 0xB38 SetDriftTarget(20), XTrans DecayToTarget(0, vx,
   [0x3038]), YTrans DecayToTarget(0, vy, [0x3038]). The frame end then moves the rect by drift +
   round(vel) per frame while the decay runs (state 5); YTrans' +20 per frame is the fall.

## API (tools/alignreq.py)

- `ensure_fields(vm, heft=None)`: adds `align_step`, `align_acc`, `align_i`, `align_n`, `heft`
  (pets: `HEFT_PET` = 8), `align_dry_events`.
- `count_align_frames(vm)`, `count_throw_frames(vm)`: the look-ahead counts (draw rand()).
- `process_align_request(vm, rect)` → (dx, dy); rect is the frame end's local [l, t, r, b] list,
  changed in place.
- `initialize_align_request(vm, fudgers=None, get_ball_offset=ball_offset)` → n. Uses
  `vm.pop_script()` (ScriptSprite::PopScript, not `pet_pop_script`), `vm.sprite.get_draw_rect()`,
  `vm.env.env_saved`, `vm.fd.xb.get_cartesian(vm.nbs)`. `fudgers` = the 59-list
  (`fudger.make_fudgers('pet', ...)`); they get AlignOverStepsGo and are cloned / restored.
- `Clone(vm, fudgers)` / `restore_from_clone(vm, clone, fudgers)`: every VM attribute except the
  shared ones (`stacks`/`layers` contents, `events`, `rng`, `env`, `fd`, `sprite`, `actions`,
  `pool`, `matrix`, `script_rand`, `last_script`, `last_tick`) is deep-copied and restored in
  place (lists / dicts keep their identity: `vm.nbs` stays the same dict); the stack pointer
  lists and `cur` are restored; the sprite rect is put back with `sprite.restore_draw_rect(r)`
  if it exists, else `sprite.s['rect'] = r` (petsprite) - no SetDrawRect side effects.
- `throw_velocity(mouse)`, `initialize_throw_request(vm, fudgers, mouse, heft=None)` → (n, (vx, vy) | None).
- `align_fudge_setup(vm, fudgers, f, t)`: the SetupAlign half of verb 0x07.
- `install(vm, fudgers=None, mouse=None, heft=None)`: patches one VM instance (wraps
  `vm.pop_script` to remember the rect PopScript got from `get_draw_rect`, and `vm.ev` to run the
  functions at the events). For the self-test / experiments only.

## Wiring (into tools/scriptvm.py pop_script; faithful/scriptvm.js mirrors)

- 0x00460330: replace `self.ev('processAlignRequest')` with (keeping the event if fixtures want it)
  `if sp is not None: alignreq.process_align_request(self, rect)`; it must come after the
  MoveFrameRect step and before the offset fudgers / location_clipping / set_draw_rect.
- 0x0046042F: `alignreq.initialize_align_request(self, self.fudgers)` where the
  `initializeAlignRequest` event is raised (after set_draw_rect and the alignScripts push).
- 0x00460443: `alignreq.initialize_throw_request(self, self.fudgers, env.mouse_history, self.heft)`.
- verb 0x07: apply SetupAlign **inside the verb** (`align_fudge_setup`), not after the pop:
  AlignOverStepsGo runs at this frame's end and only acts on armed fudgers.
- Fudger verbs and UpdateFudgers must act on the fudgers as they happen (not from `vm.events`
  after the tick), or the dry run's fudger effects (restored by the clone) and the
  align/throw order are wrong.
- PetSprite: `ensure_fields(vm, HEFT_PET)` (SetHeft(8) in InitPetSprite).
- The first PopScript of a pet coming out of the case runs inside InitPetSprite's tail
  (StatePreExitPetDoor), and it raises the door's align request. tools/petsprite.py attaches
  `vm.sprite` only after the first tick (PORT first placement), so that request would see no rect
  (here: (0, 0, 0, 0) → a wild offset). Attach the sprite before `brain.start()` for the case
  path, as the self-test does (the rect then is the zero-size SetDrawPoint rect, as in the exe).

## PORT / TBD

- PORT: the events the VM raises during a dry run are dropped from `vm.events` (kept in
  `vm.align_dry_events`); in the exe their effects on the sprite are undone by the clone, but
  effects on other sprites (doneTalking, the other pet's dialog state, a lookAt target) stay.
- PORT: x87 precision control taken as 53-bit (0x027F, as tools/fudger.py): f32(dx / n) is
  double-rounded exactly like fdiv + fstp dword then.
- PORT: no sprite → rect (0, 0, 0, 0) for GetDrawRect (cannot happen in the exe).
- PORT: GetBallOffset with an out-of-range ball raises IndexError here (garbage in the exe).
- TBD: what else uses a ball −11 or other negative [0x2DC8] values (no SCP seen yet); which
  scripts use throwMe and who feeds the mouse history in the port (g_ShlGlobals+0x2F8.. is the
  cursor, updated per frame by PrepareDrawFrame).
- Not checked under emulation: the dry run itself (PopScript, Clone / CloneCopy are stubbed in
  the Unicorn test); Clone / Restore were read in the disassembly only.

## Doc errors found (all fixed since: fudger.py / fudger.md / scp.md, 06e8d6a)

- tools/fudger.py `FudgerSprite.initialize_throw_request`: for n < 1 the exe only Resets tilt and
  roll and returns (0x0045C104..0x0045C122).
- fudger.md: the align frame count is InitializeAlignRequest's own, not the VM's.
- verb 0x07 `alignFudgeBallToPtSetup f t`: the second argument is SetupAlign's target t.
- ../scp.md: alignBallToPtStop also ends InitializeAlignRequest's count.
- Wiring: tools/petfudge.py (petsprite FUDGE).
