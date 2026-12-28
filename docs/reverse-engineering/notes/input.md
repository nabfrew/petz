# Mouse input, the case dragged by its handle

Port: `tools/sceneanim.py` (`press`, `release`, `dblclick`, `activate`, `modal`, `prepare_draw_frame`,
`release_user_grab`), `tools/petcase.py` (`CaseSlots`, `run_update_grabbed`, `do_default_physics`, `save`) and
their JS twins; the page's events: `faithful/mouseinput.js`. Cases: `tools/fixtures_input.py`,
`tests/mouseinput.test.mjs`. Everything here is read from the disassembly.

## How a click gets in

1. Messages. `PetzApp::RegisterWindowClass` 0x00475E90 sets CS_DBLCLKS. `PetzApp::DoWndProc` 0x00472D90 keeps
   latches in the PetzApp, and does nothing while `shl+0x4D8` (modal dialogs) or `shl+0x4DC` (a popup menu):

   | message | at | does |
   |---|---|---|
   | WM_LBUTTONDOWN | 0x004734B8 | already down (its UP never came): +0x2C = 0 and a `DoDrawFrame` at once (0x004734F3); then +0x2C = 1, SetCapture |
   | WM_LBUTTONUP | 0x0047351B | +0x2C = 0; ReleaseCapture unless the right one is down |
   | WM_LBUTTONDBLCLK | 0x0047347F | +0x2E = 1, **+0x2C = 0** |
   | WM_RBUTTONDOWN / UP / DBLCLK | 0x00473540 / 0x0047359B / 0x00473672 | the same with +0x2D and +0x2F |

   (`PetzApp::DoWM_*` 0x00475290..0x004753B0 are out-of-line copies.)
2. Sampling. `PetzApp::PrepareDrawFrame(1)` 0x00472BC0, once per frame before `PetModule::DoDrawFrame`: the
   10-frame histories shift; `shl+0x2DA` (left), `+0x2D0` (right), `+0x2EE` / `+0x2E4` (double clicks) = the
   latches if `(shl+0x28 or shl+0x274 == 5) and not +0x4D8 and not +0x4DC`, else 0; then +0x2E = +0x2F = 0.
   The cursor is GetCursorPos at that moment, never gated. GetAsyncKeyState is asked for keys only (0x00416560).
3. A press is `+0x2DA and not +0x2DB`. Frames come from WM_TIMER (30 ms), which Windows delivers only when no
   other message waits: DOWN and UP within one frame leave +0x2C at 0. **The original loses such clicks too**
   [ORIG-BUG OB-260].

`shl+0x28` = the application is active: `PetzApp_DoWM_ACTIVATEAPP` 0x00473D30 sets it from wParam (and on
activation runs `XCursor::JumpCutToCursor(0, 0)` 0x00434B10). `+0x2EE` has one reader, `CursorSprite::RunUpdate`
0x00533570: a sound, cursor strip 0xF, event 0x2F to all pets. `+0x2E4` has none.

Consequences kept:
- OB-261: a button let go while a dialog or menu is up stays down; the first frame after it samples a fresh
  press. The Paint Can's colour menu opens on the right press, so its release is always lost: with the cursor still
  on the can when the menu goes, the menu opens again; the right button then counts as held until the next right
  click (which runs one frame with it up first).
- OB-262: the second press of a double click picks nothing up.

PORT: `faithful/mouseinput.js` is Windows' part: the double click (500 ms, 4x4 px, same button), activation from the
page's focus / blur, no message while `ob.ui` is up. "Only Sound in Front" (+0x382) and the warnings held back
until activation (0x00473D30): leftovers.md 3.

## s_UserGrab let go

The end of `Oberon::Run` 0x0054A260 (0x0054A370..0x0054A3CC, after FixShouldIBeDeleted): no button down and
`AlpoSprite::s_UserGrab_ptr` 0x00643204 set → its SetGrabbing(NULL, NULL) (vslot 0x224), cleared. It fires when
the holder's own RunClicks did not run: its area was left with the button down (Ctrl+letter). s_UserGrab is one global,
so a session carries it over a change of area. (`Oberon::FixUglyAlpoUserGrab` 0x0054A8C0: an unused copy.)

## The case

Sprite_Case, vtable 0x005A1700; the slots not named here are AlpoSprite's, as for a toy.

- Grab: `AlpoSprite::RunClicks` 0x00521210 on the handle; RunClicksGrabbed 0x0055D350 = event 2, no sound.
  SetGrabbing 0x00522860: z 10000.
- Move: RunUpdateGrabbed 0x00521910, by the cursor's movement (+0x3BB0 = 0), then ClipToPlaypen 0x00522540 shifts
  the whole case into `shl+0x2AC`.
- Let go: RunClicksDropped 0x0055D370: event 3 below speed 30.0 (0x005A16A0), else 5.
- After: **the case is physical** (+0x3669 stays 1; earlier notes said otherwise). `AlpoSprite::DoDefaultPhysics`
  0x00523C50 has its own branches for g_Case: launch speed at most 15, it never lands on a sprite, no ledges (+0x3663 = 0),
  it falls while its bottom is above the lowest horizon + 20. Each bounce is a PlayFoleySound(4) (one draw).
  At its default place it stands below every scene's floor line. A pet's push (SetVelocity 0x00522B70) goes on
  through the same code. Checked against the original by `tools/emu_toyphys.py` (`'case': 'self'`).
- What moves with it: Sprite_Case::FixRects 0x0055D9F0 (buttons, icons, shelf toys, ledge, handle),
  Sprite_Door::FixRects 0x00562230 (the pets behind the door).
- Toys see it: a toy in front of the case can lie on it (the port's toy physics had no g_Case before).
- Saved: `~Sprite_Case` 0x0055C4C0 writes "Case Size" (+0x3C68) and "Case Spot" (the rect's centre); InitCase
  0x0055C6C0 reads them (0x0055C76E, 0x0055C8B8; no spot: the frame's centre at (20, 400)). The place is clipped on
  entering an area (AreaMoveCode 0x0055E4B0).
- Dropped on something: AlpoSprite::RunClicks 0x005215C2 asks GetDropTest of the sprites under it. The closets
  refuse it (not saveable, no toy). The Xmas Tree with the cursor over it throws it off (0x100023E0 → ThrowOff 0x10002310:
  speed 50 / 30, angle pi / 2).

## A pet dropped on the Xmas Tree: settled

Nothing happens. GetDropTest (vslot 0x1A8) is called from AlpoSprite::RunClicks 0x005215C2 (toys, the case) and, in the
DLLs, only by the Xmas light (`Xmas Light Box.toy` 0x10001A45) and ornament (`Xmas Ornament Box.toy` 0x100019AF)
with themselves. PetSprite::RunClicks 0x0054E510 and MouseSprite::RunClicks 0x00547CE0 never ask.
