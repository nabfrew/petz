# The renderer's open items

## The edges of the window

- The stage draws the pets into `XStage` +0xC. `InitStage` 0x004691F0 makes that port from the shell rect grown by
  `_c_XStage_MaxBallSize` 0x00640E20 = 128 on every side (0x004692E9..0x00469317), `DrawSprites` sets its origin to
  (128, 128) (0x0046983E), and `XCopyBits` 0x004132E0 takes only the +0x48 rects, in window coordinates, to the
  window. The save port +8 is exactly the window. Emulated: `emu_tests.py stageport`.
- Nothing before the renderer tests a pet's rect against the window: `XStage::Draw` 0x0046ABA0 draws a sprite with
  +0x138 whole, `ScriptSprite::Draw` 0x0045C730 hands the rect on, `DisplayBallzFrame` 0x0042E810 rejects only an
  empty one (0x0042E8DE).
- At the port's own edge the renderer drops a ball not entirely inside (`XFillCircleEx` 0x0043C8A0), clamps the
  corners of lines (`XDrawLine` 0x0043D800, 0x0043DA15..0x0043DA71) and lets spans and jittered circles run into the
  next memory row. With the 128 pixel margin none of this shows, but for a line reaching further out (OB-311).
- The port (Python and JS) drew into a buffer of the window's size, so all of it did show: streaks at x 0..4, pixels
  at x 1023, missing balls and bent limbs on a pet partly out of the window. Now `StagePort`.
- The number of rand() calls changes too: a line taller than any before it extends the fuzz tables with rand()
  (`CalcOffsetTable` 0x0043D510), and a clamped line is shorter. So a pet crossing an edge moves everything random
  after it.
- The same port takes the Yellow Cat Dancer's string (`XDrawCurveHack` 0x0043E2F0) and the Yarn Ball's thread (Yarn
  Ball.toy 0x100017A0): both add the origin and are limited by the port's memory only. The thread is also gated by
  its clip rect lying inside `GetBounds`, which knows no origin (OB-310).

## Whole frames under Unicorn

`tools/emu_ballz.py` has the original load a pet and runs `DisplayBallzFrame` on it; `emu_tests.py ballzframe`,
`ballzclothes` and `ballzstacked` compare pose, z order, port memory, tilt and rand stream with both twins. What they
cover, found and leave out: ballzemu.md.

## Fixtures that moved

94 cases (71 sceneanim, 23 petsprite). By elimination each has something ballz-drawn over an edge at some frame, or comes later in
the same rand stream. 477 random frames wholly inside the window are drawn the same with and without the margin. Six
sceneanim cases no longer showed what they are for and got another `reseed`: the Water Spray Bottle (1), the Milk Bottle (14),
the Sled (2), the Yellow Cat Dancer (5), the mouse taken by the tail (4, its drag now at frame 240) and the stalked mice (42; its
throw came back with a click).
