# Toy physics: `AlpoSprite::DoDefaultPhysics` / `Do2DPhysics`

Every `AlpoSprite` (toys, props, the toy case; not pets) moves through one of two physics
functions each tick:

`AlpoSprite::RunUpdate` 0x005217F0 → `AlpoSprite::DoPhysics` 0x005235E0 → current area
`[0x643AD0]` vslot 0xAC `DoPhysics(sprite)`:

| Area | vslot 0xAC | calls |
|---|---|---|
| `Area` 0x00527000, `DownloadArea` (every playscene) | | `DoDefaultPhysics(false)` (sprite vslot 0x2C4) |
| `Area_Playpen` 0x0052B910, `Area_ScreenSaver` 0x0052BB40, `Area_Fullscreen` 0x00549970 | | `Do2DPhysics()` (sprite vslot 0x2C8) |

None of the Area DLLs overrides vslot 0xAC, 0x50 (`GetLedgeList`) or 0x70 (`GetLowestHorizonAt`). The editor overrides 0x7C (`GetBounceyAt`). Several overrides of 0xA4 (`GetWorldBoundary`) exist: Adoption Center, Arabia, Back Yard, Beach, Gypsy Circus, Snow Scene, South Seas Island, Wild West and Editor. DoDefaultPhysics calls it, but the result is dead (see below).

Port: `tools/toyphys.py` (reference) and `faithful/toyphys.js` (mirror):
- `do_default_physics(sprite, svc, param)` / `doDefaultPhysics`;
- `do_2d_physics(sprite, svc)` / `do2DPhysics`.

Validation is against the original under Unicorn: `python tools/emu_tests.py toyphys toyphys2d`, with fixtures from `tools/emu_toyphys.py`.
- **0 mismatches** over 3000 random DoDefaultPhysics and 3000 Do2DPhysics cases. Every state and branch is reached; the only line never hit is an unreachable empty-rect skip.
- The 414 fixture cases of `python tools/gen_toyphys_fixtures.py --emu` also match, including 120- and 150-tick sequences fed back tick by tick.
- The JS mirror matches the Python exactly, doubles included: the Python calls `tools/fdlibm.py`, a bit-exact port of V8's `Math.atan2/sin/cos`. Unicorn computes `fsin`/`fcos`/`fpatan` with the host's UCRT libm (emulation.md), so against the emulator the doubles can differ by about 1 ulp (the emulator checks allow 1e-12 relative). Neither libm is guaranteed to be real x87 microcode; see TBD.
- `tests/toyphys.test.mjs` replays the fixtures with a 1e-12 relative tolerance on doubles.

## Sprite fields

AlpoSprite offsets. The port keeps them in `sprite.vars` under `sXXXX`, the same convention as `smooth_polar_offset` in `tools/scenebeh/_engine.py`. Defaults are set by the ctor `AlpoSprite::AlpoSprite` 0x00520110.

| field | port key | type | ctor | meaning |
|---|---|---|---|---|
| +0x140 | `rect` | rect | | draw rect (`GetDrawRect` vslot 0x28; `SetDrawRect` vslot 0x2C writes it) |
| +0x3AC8 | `adj[37]` | int | -1; adj[21] = 50, adj[22] = 0 (0x0052055D) | `GetAdjValue(n)` vslot 0x18C; `InitAlpoSprite` sets adj[0] = EType (6 for toys); adj[21] is the gravity percent |
| +0x3BB4 | `s3BB4` | rect | 0 | grab rect (`GetGrabRect` vslot 0x22C returns it if non-empty, else the draw rect); `SetDrawRect` clears it |
| +0x3BD8 | `s3BD8` | double | 0 | speed, px/tick (`GetSpeed` vslot 0x280) |
| +0x3BE0 | `s3BE0` | double | 0 | heading, radians, screen y down (0 = right, +π/2 = down) |
| +0x3BE8/+0x3BF0 | `s3BE8`/`s3BF0` | double | 0 | sub-pixel x/y remainders (states 1 and 2, Do2DPhysics) |
| +0x3BF8 | `s3BF8` | double | 0 | depth: how far in front of the "back plane" a flying toy is, >= 0 |
| +0x3C00 | `s3C00` | double | 0 | depth velocity: +1 (coming forward) or -1 (receding), bounces at depth 0 |
| +0x3C08 | `s3C08` | rect | 0 | ground rect: where the toy would be at depth 0. In flight the draw rect is this rect projected forward by the depth |
| +0x3C18 | `s3C18` | int | **1** | state (below) |
| +0x3C1C | `s3C1C` | byte | **1** | "init ground rect" (cleared by the first tick, which sets ground = draw rect) |
| +0x3C20 | `s3C20` | pfvector of 5 rects | 0 | last 5 draw rects at floor bounces (newest first) |
| +0x367C | `s367C` | Ledge* | 0 | the ledge the toy sits on (port: a ledge id) |
| +0x3680 | `s3680` | rect | 0 | that ledge's rect as of the last tick (the bottom may be the landing depth, see state 2) |
| +0x3BA0 | `s3BA0` | byte | 0 | "has bounced" this frame (set on a floor bounce or ledge landing; cleared by AlpoSprite::RunAlways 0x00521680 before each RunUpdate) |
| +0x3BA1 | `s3BA1` | byte | 0 | foley pending: set on floor contact / ledge landing, played at the start of the next tick |
| +0x3BA2 | `s3BA2` | byte | 0 | = (state was 0 or 3) at the start of the tick |
| +0x3663 | `s3663` | byte | 1 | can land on ledges |
| +0x3664 | `s3664` | byte | 0 | no off-screen rescue (set by e.g. Sprite_Crab) |
| +0x3B98 | `s3B98` | int | -1 | z order key used by `GetIsBefore` 0x00521AD0 (this.+0x3B98 > other.+0x3B98) |
| +0x3C40 / +0x3C50 | `dropped` | | | `GetDropped` 0x00520800 = not grabbed (`GetGrabbing` +0x3C40 == 0) and +0x3C50 (last grabber) != 0 |

States (+0x3C18):

| state | meaning |
|---|---|
| 0 | thrown / falling (3D flight with gravity and depth) |
| 1 | on the floor: sliding with friction, or at rest (ctor default) |
| 2 | on a ledge (rides the ledge when it moves) |
| 3 | flying while over another sprite (a pet or toy lower on screen): floor contact does not bounce it |

Adjustment values read:

| adj | use | ctor | Beach Ball (InitToyExtraCode 0x100012C0) |
|---|---|---|---|
| 0 | EType: 4/5 (pet types) skip the "sprites under me" search and are skipped by it | -1 | 6 |
| 7 | foley flavour (PlayFoleySound's default) | -1 | 8 |
| 10 | friction %: keep = (100 - adj10) / 100 of the speed per tick | -1 (keep 1.01: a sliding toy at speed ≥ 1 speeds up 1 % per tick) | 10 |
| 0x15 | gravity scale: g = adj21 · gravity · 6.5 / 100 · 0.02 px/tick²; also, speeds of toys with adj21 < 50 are scaled by adj21 · 0.02 at launch | -1 (g < 0: floats up) | 30 (g = 0.39) |
| 0x16 | floor offset added to the horizon | -1 | not set (-1) |
| 0x1A | bounce damping %: on a bounce vy ·= bouncey · adj26 / 100 (negative → 0) | -1 → 0 | 95 |

`gravity` is the instance data `CDataFile::GetInstData(&g_DataFile, "gravity", &v, 4, 4, 0)` 0x00452B70 (default 100).

## DoDefaultPhysics(bool relaunch) 0x00523C50

`relaunch` (the bool): the reset block below runs if it or `GetDropped()` is true.
- The function sets it itself in the same pass when a toy is shaken off a ledge or its ledge is resized away.
- It jumps back to its own start at 0x00523CA1 (fresh draw rect and every derived value) in three places:
  - from state 1 with relaunch = true;
  - from the two state 0/3 floor-contact exits ("onto a sprite", "settle") with relaunch false.

Per pass:

1. **Setup** 0x00523CA1:
   - `nr` = `r0` = draw rect; `pp` = playpen (g_ShlGlobals+0x2AC..+0x2B8).
   - `horizon` = area.GetLowestHorizonAt(nr.l, nr.r) (vslot 0x70).
   - area.GetWorldBoundary (vslot 0xA4) is called, but its result is overwritten at 0x00524BC1.
   - `keep` = (100 - adj10)·0.01.
   - `floorY` = horizon + adj22.
2. **Ledge riding** (ledge set and the ledge's rect ≠ saved):
   - Same size (moved):
     - m1, a1 = magnitude and atan2 of g_ShlGlobals (+0x308 - +0x310, +0x30C - +0x314); m2, a2 = the same for the cursor (+0x2F8 - +0x300, +0x2FC - +0x304).
     - If |m2·(cos a2, sin a2) - m1·(cos a1, sin a1)| < 20: move nr with the ledge and save the new rect.
     - Else (0x00523FB1, shaken off): drop the ledge, state 0, speed = (rand() % 2000)·0.001 + m1·0.6, angle = wrap((rand() % 600)·0.001 + a1 - 0.3), relaunch.
   - Resized: if nr's centre x is outside the ledge: drop it, speed 0, state 0, angle π/2, relaunch. Otherwise follow the ledge's bottom.
3. floorY = min(floorY, pp.b - 4).
4. **U** = union of the levitate rects (vslot 0x30) of the area's other sprites q, gathered with 0x0048B340 → Host::GetHostList. A sprite q counts when all of these hold:
   - q is not this and not g_CursorSprite;
   - this.GetIsBefore(q) (vslot 0x1B8);
   - q.GetSpeed() < 1 (asked of q: the Red Toy Car answers 10.0, a bubble and a flower 1.0, whatever their +0x3BD8);
   - q's adj0 is not 4/5, unless q is the case;
   - q is not s_UserGrab;
   - q's rect intersects this toy's rect;
   - q's rect is non-empty.

   The whole search is skipped for adj0 4/5 sprites (not the case). "**Over**" below means Intersects(U, rect) and U.b > rect.b + 10: another sprite sticks out more than 10 px below the toy.
   A toy that reaches the floor line too fast (|vy| >= 15) while over a sprite neither settles nor bounces: it stays at the floor line and its speed converges on the terminal 216.67 (vy·0.97 + gravity). That is the original's behaviour (the inputs of such a case run on DoDefaultPhysics under Unicorn give the same numbers), so a sprite's EType (adj 0, InitAlpoSprite's second argument) matters: the Kitchen cabinets are EType 5 and stay out of U.
5. damp = max(adj26, 0)·0.01. bouncey = area.GetBounceyAt(centre of nr, 100.0) (vslot 0x7C; Area returns 0, DownloadArea the surface map); 0 → 1.0. If g_ShlGlobals+0x385, pp.b -= 35. Set +0x3BA2. If +0x3C1C is set: clear it and set ground = rect. Wrap the angle. If +0x3BA1 is set: clear it and call **PlayFoleySound(4, -1)** (vslot 0x2AC).
6. **Launch / reset** 0x00524562 (if dropped or relaunch):
   - Reset: clear the remainders, the ledge, depth and +0x3BA1; depthVel = 1; ground = rect; history = 5× rect.
   - Clamp the speed: the case gets at most 15; if adj21 < 50, speed ·= adj21·0.02.
   - Then pick the state:
     - **In the air** (rect.b < floorY): state 3 if speed < 15, not the case and over; else state 0. In the state-0 case, if ledges are allowed and speed < 15 and not (not the case and over), the toy takes the first ledge with l > L.l - w/4, r < L.r + w/4, L.t - 27 < b < L.b + 15 → state 2.
     - **On the floor, over a sprite** (not the case): state 3; depthVel 1; depth = ftol((ground.b - floorY)/2.7) + (U.b - rect.b)/3; place the ground rect; squash.
     - **On the floor, heading down** (0 ≤ a ≤ π): state 1.
     - **On the floor, thrown upward**: state 0; depthVel -1; depth = ftol((ground.b - floorY)/2.7); place; squash. If the new speed < 2: state 1 and ground = rect.
   - "Place": the ground rect moves up by ftol(depth·2.7) and its centre x to ftol((cx + ppcx·k)/(k + 1)) with k = depth·0.006, which undoes the flight projection.
   - "Squash": vx ·= 0.4, then speed and angle are recomputed.
7. **Bounds** B = playpen ± 100 (0x00524BC1).
8. **State 1** 0x00524C24 (on the floor; nr = rect):
   - Reflect off B: bottom while heading down, top while heading up, right/left (a → -π - a).
   - If above the floor line and heading up: reflect down.
   - If below the floor line (t > floorY) and heading up-ish (-π + 0.15 < a < -0.15): bend the heading toward horizontal by d = (13/(t - floorY + 10) + |sin a·speed|/700)·sin(-a).
   - Move by speed with the sub-pixel remainders; ground = nr. If speed < 1: zero it and the remainders. Then speed ·= keep.
   - At rest (saved ledge rect empty, speed 0, nr == r0) and rect.b < floorY (in the air): the case gets state 0. Any other toy takes the first ledge whose bottom == nr.b (state 2), else state 0 (falls next tick).
   - Not the case, at rest, rect.b > floorY and over: relaunch (restart).
9. **States 0 and 3** 0x005253B2 (flight):
   - depth += depthVel (a negative depth flips depthVel and sets depth to 0). Align nr's centre x and bottom to the ground rect.
   - Ledge candidate: the first ledge with l > L.l - w/3, r < L.r + w/3, nr.b ≤ L.t. "On top" if rect.b ≤ L.t.
   - **Floor contact** (heading down and nr.b ≥ floorY): +0x3BA1 = 1.
     - If |sin a·speed| < 15:
       - (not the case, over, state 0): state 3, ground = rect, depth = ftol((ground.b - floorY)/2.7) + (U.b - rect.t)/4, place, restart.
       - Else **settle** (0x00525866): state 1, ground = rect. The heading is set from the first history rect whose centre is more than 25 px away (RoundHalfAway(sqrt)) to the current one (or history[4]). speed ·= |cos a·0.7| + 0.05, at least 2. Restart.
     - Else **bounce**: unless (not the case and over), a = -a and +0x3BA0 = 1.
   - **Move** (0x00525B2E):
     - Reflect off B left/right.
     - vx = cos·speed; vy = sin·speed·0.97 + g; on a bounce vy ·= bouncey·damp. New speed and heading from (vx, vy).
     - ground += (ftol(cos·speed), ftol(sin·speed)). In state 0, once the ground's bottom reaches floorY it is set to floorY + 1 (no such clamp in state 3).
     - Draw rect = ground aligned (centre x, bottom), then moved down by ftol(depth·2.7) and sideways by ftol(xoff·2.7), with xoff = ((ground cx - playpen cx)·ftol(depth))/450 (perspective).
     - On a bounce the history shifts and history[0] = nr.
   - **Ledge landing** (0x00525FD9). Needs a candidate that was "on top", not over another sprite, nr.b ≥ L.t and L.l < cx < L.r. Then:
     - a = -a; speed ·= 0.7; +0x3BA0 = +0x3BA1 = 1.
     - The bottom is set to Lb - (rand() >> 2) % ((Lb - L.t)/4), where Lb = max(L.b, L.t + 4).
     - If speed < 12: state 2; ground = nr; depth = depthVel = 0; saved ledge rect = (L.l, L.t, L.r, Lb).
10. **State 2** 0x00525A27: nr.x += ftol(cos·speed); bottom = saved ledge bottom; speed = keep·speed·0.5 (below 1 → 0, remainders 0).
11. **Off-screen rescue** 0x005260E9 (unless +0x3664). Applies when the grab rect is not (r > pp.l and l < pp.r and t < pp.b) and speed == 0:
    - drop the ledge;
    - target x = (rand() >> 2) % (hi - lo) + lo in [pp.l + 150, pp.r - 150], then y the same in [floorY + 150, pp.b - 150] (an empty range is widened by (lo - hi + 2)/2 each way);
    - angle = -atan2(drawPoint.y - y, x - drawPoint.x) (GetDrawPoint vslot 0x34; XSprite: rect centre);
    - speed = max(0, (1 - keep)·70 + 2);
    - nr is shifted back into the playpen, state 1.
12. If nr ≠ r0: **SetDrawRect(nr)** (vslot 0x2C, 0x005221C0). It also clears +0x3BB4, calls SetDirty and ClipToPlaypen 0x00522540.

### rand() draws (MSVCRT rand, IAT 0x0059741C)

| where | draw |
|---|---|
| 0x00523FDD, 0x00524007 | shaken off a ledge: `rand() % 2000` (speed), `rand() % 600` (angle) |
| 0x00526010 | ledge landing: `(rand() >> 2) % ((Lb - L.t)/4)` |
| 0x005261DC, 0x005261F5 | off-screen rescue: target x, then y, `(rand() >> 2) % (hi - lo)` |

Every PlayFoleySound call also draws, because the default 0x00522EC0 picks a random sound per flavour. In the port that draw belongs to the `foley` service (TBD).

### Sounds, filmstrip

- **Foley**: only PlayFoleySound(4 = bounce, -1 = flavour from adj[7]), at 0x00524543. It fires at the start of the tick after a floor contact or ledge landing (+0x3BA1). Toy DLLs may override vslot 0x2AC.
- **No filmstrip group is pushed** and no frame is changed. Animation is the toy DLL's business (RunUpdate overrides), after physics.

### Do2DPhysics 0x00523600 (playpen, screensaver, fullscreen)

Flat 2D bouncing, with no gravity, floor, depth, ledges or rand.
- If dropped, zero the remainders. Wrap the heading; vx, vy = cos/sin·speed.
- Hitting a playpen edge while heading out flips vx (left/right) or vy (top/bottom). Each edge hit plays PlayFoleySound(4, -1) if speed > 0.
- The heading becomes atan2(vy, vx); speed = |v|·keep (below 1 → 0).
- Move with the sub-pixel remainders. SetDrawRect if moved.

## A freshly placed toy

`InitToy` → `InitToyResources` sets the filmstrip frame (+0x1A) to 0, no group pushed; `Oberon::AddAlpo` puts the toy in the Crib host. `SetDrawPoint` makes the draw rect zero-size at the point. Moving it into the scene (`MoveAlpoInside` → `Oberon::MoveAlpoToHost`) first takes it out of the Crib: `Host::RemAlpo` 0x0053E760 ends with the toy's `RemInHostExtraCode(host, NULL, NULL)` (vslot 0x204). ToySprite's 0x00568140, with a main strip, +0x3666 set (ctor 1) and adj[4] == adj[5] == -1, does `Filmstrip::Reset(false)` and `PushGroup("RestingA")` (`"GrabbedA"` when the cursor holds it). `Host::AddAlpo` then calls `AddInHostExtraCode` (vslot 0x200, 0x005680E0), which runs `UpdateFilmstripAndRect` only for a host whose EOpen (+0x10C) is not 3; every Area is `InitHost(3, ..)`, so nothing happens there.

On the first tick `UpdateFilmstripAndRect` (armed by the ctor and by RunAlways) takes RestingA's first frame: as no frame was shown since the Reset, the rect becomes the frame's bounds centred on the draw point (`SetDrawRect`: +0x3BD0 moved = 1, ClipToPlaypen), then the toy's FixRects(0). DoDefaultPhysics, which ran just before:
- does not move a ctor-state toy (state 1, speed 0);
- sets ground = rect;
- leaves state 1 if rect.b ≥ floorY. If the toy is in the air it sets state 0 (or 2 when a ledge's bottom equals rect.b).

A toy left in state 0 in the air falls under adj21 = 50 from the ctor (the DLLs rarely change it; Beach Ball sets 30). A toy whose adj21 were -1 would drift **up** (fixture "placed toy in the air": 1 px up by tick 9, 2 px/tick by tick 21); the port's first toy runs did exactly that until the ctor's adj21 = 50 was found.

Fixture timelines (`python tools/gen_toyphys_fixtures.py` prints them):
- A Beach Ball dropped from y = 100 to 160 with floorY = 311:
  - it falls 9 ticks and bounces at the floor line 3 times (ticks 9, 22, 32);
  - its depth grows by 1 per tick, so the drawn ball drifts toward the front by 2.7 px per tick;
  - on the 4th contact it settles (tick 40, state 1) and stops at y = 371..431 a few ticks later.
- A Beach Ball thrown up-right from the floor at speed 25:
  - the launch scales the speed by adj21·0.02 = 0.6, and the squash cuts vx by 0.4, giving 8.95;
  - its depth is 91, receding by 1 per tick;
  - it lands after 5 ticks; |vy| < 15, so it settles instead of bouncing;
  - it slides with 10 % friction and stops at tick 21.

## Port interface

`Services` (Python `tools/toyphys.py`, JS `faithful/toyphys.js`):

| service | original |
|---|---|
| `rand()` | MSVCRT rand |
| `horizon(l, r)` | area vslot 0x70 |
| `bouncey(x, y, 100.0)` | area vslot 0x7C |
| `ledges()` | area vslot 0x50: `[(id, rect)]` in list order |
| `others` | host list |
| `is_before`, `dropped`, `levitate_rect`, `speed`, `adj0` | sprite vslots |
| `foley(p, 4, -1)` | vslot 0x2AC |
| `set_draw_rect(p, r)` | vslot 0x2C |
| `playpen`, `taskbar`, `mouse`, `mouse2`, `gravity`, `case`, `cursor`, `user_grab` | globals |

The plain `Services` stand in for an `Area`: `set_draw_rect` without ClipToPlaypen, `foley` logged, `horizon`/`bouncey` 0, no ledges. In a playscene `toybeh._toy.ToyServices` supplies the real ones: the surface map (`SurfaceMap`), the scene's Ledges (the scene JSON `ledges`, all of them: the physics calls `GetLedgeList(list, .., true)`, which skips the Ledge +0x29 flag test), `toybeh/_foley` (PlayFoleySound 0x00522EC0, SetDrawRect + ClipToPlaypen 0x00522540).

`GetDropped` (+0x3C50) holds for one frame: every AlpoSprite::RunClicks (0x00521253) sets it to the grabber (+0x3C40) of the frame before.

## TBD

- **x87 transcendentals**: fsin/fcos/fpatan on real hardware compute in 64-bit mantissa precision; Unicorn, Python and V8 use double libms. A last-bit difference can flip an `_ftol` only at exact integer boundaries. None was seen, and the real-hardware behaviour is unverified.
- g_ShlGlobals+0x308..+0x314: a second point pair (current/previous), used with the cursor pair to decide whether a moving ledge shakes its toy off. It is probably the previous-frame cursor or a grabbed sprite's motion; not traced.
- Ledge objects: `Area::GetLedgeList` 0x00527670 entries are XTSmartPtr<Ledge> (16 bytes, Ledge* at +0xC; ledge rect at Ledge+0xC; `Ledge::Ledge(rect, a, b)` 0x00542FC0 stores b at +0x29). The Area DLLs' RealInitArea Ledges are in the scene JSONs; the only sprites that add one to an area are the stools and tables (Sprite_Stol, tools/ledges.py; notes/sceneleft.md).

## Playscene surface queries

`DownloadArea` (every playscene) answers the two area queries from its `SurfaceMap` (+0x8C8,
`SRF/<background>.bin`, areas.md): `GetLowestHorizonAt(l, r)` 0x00528AA0 →
`SurfaceMap::GetLowestHorizonAt` 0x00567770 (l and r clamped into `[pp.l, pp.r - 1]`, the largest
column horizon between them, -1 if none) and `GetBounceyAt(pt, d)` 0x00528B30 → SurfaceMap vslot 8
0x00567640 (the point clamped into the playpen, right / bottom edge minus 1; the cell's ESurface 1,
2, 5 → `d * 0.005`, 3, 8 → `d * 0.01`, else 0.0, which DoDefaultPhysics turns into a bounce
factor of 1.0). `toyphys.SurfaceMap` / `SceneServices`; `python tools/emu_tests.py surface`
compares both against the original on all 18 SRF maps.
