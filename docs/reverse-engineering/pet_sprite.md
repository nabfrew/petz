# A pet in a playscene: the sprite rect

How a `PetSprite` sits in a scene: its draw rect, how the script VM moves it each tick, and how it is drawn and sorted against the props. Port: `tools/petsprite.py` (reference) = `faithful/petsprite.js`, with hooks in the VM (`tools/scriptvm.py` / `faithful/scriptvm.js`, `ScriptSprite.sprite`). Checked JS against Python by `tests/petsprite.test.mjs` (fixtures from `tools/gen_petsprite_fixtures.py`): per tick rect, frame, rand state, events, and the composed port's md5.

Everything below is VERIFIED by disassembly unless marked otherwise.

## The rect

The pet's position is its draw rect `+0x140` (`XSprite::GetDrawRect` vslot 0x28, `AlpoSprite::SetDrawRect` vslot 0x2C). It is the padded bbox of the drawn frame (`BallState +0x104..+0x110`, ballz_geometry.md §2.3) placed on screen: `DisplayBallzFrame` draws ball `b` at `rect.left − bbox.minx + b.x`, `rect.top − bbox.miny + b.y`.

`ScriptSprite::PopScript` 0x0045D830 copies the rect into a local at its start. The local is changed in three places, then stored:

| where | call | effect |
|---|---|---|
| alignScripts pending, a frame element (0x0045FA2A) | `MoveFrameRect(rect, next, cur)` **before** the new frame is stored, then `MoveFrameRectBall(rect, next, cur, GetGlueBall(-1))` after `CheckAlignment` | the next script starts with the glue ball where it was |
| frame end, glue ball set (`0 ≤ glue < numBallz`, 0x00460311) | `MoveFrameRectBall(rect, next, cur, glue)` | the planted ball stays put: locomotion |
| frame end, no glue (0x0046032B) | `MoveFrameRect(rect, next, cur)` | the frame origin stays put |
| then | `ProcessAlignRequest(rect)` if `+0x2DC4` | PORT: logged only |
| then | y then x offset fudgers `0xB38` / `0xA80` (`Fudger::InternalUpdate`, input 0) added to top/bottom and left/right; never initialised (BUG), they move only after a throw request | PORT: idle, 0 |
| then | `GetDrawPoint` (vslot 0x34) → `+0x1D0/+0x1D4` | the old centre, read elsewhere |
| unless `+0x32EC` | `DoLocationClipping(rect)` (vslot 0xE4) | below |
| then | `CheckForFootstepCues`, `SetDrawRect(rect)` | `+0x140` = rect, `+0x3BD0` = 1, grab rect cleared, `SetDirty`, `ClipToPlaypen` |

`next` is the BallState being built (`+0x31B8`), `cur` the previous one (`+0x3084`).

### `XBallz::MoveFrameRect(rect, next, cur)` 0x0042A290

1. If the first 0x39 dwords (bytes 0..0xE3) of `next` and `cur` are equal, nothing happens. They rarely are, because `AdvanceToNextBallState` increments the whisker tick `+4` of `next`.
2. If `next +0xA0` ≥ 0, go to `MoveFrameRectBall` with that ball. `+0xA0` is where the frame end stores the VM's pivot ball (`[0x3258] = [0x304c]`).
3. `GetCartesianCoordinates(next)`. Then `cur` gets `next`'s rotation `+0x40..+0x4C` (rotation, tilt, roll, after-tilt) with the after-tilt fixed (`+0x50 = 1`), and `GetCartesianCoordinates(cur)`.
4. `rect` moves by `next.min − cur.min` (x and y), and its size becomes `next`'s bbox size.
5. `cur`'s rotation is restored and `+0x50` cleared (set to 0, not restored). `cur +0x104..` keeps the result of step 3.

The frame origin `rect.left − bbox.min` is therefore the same before and after, measured at the new rotation. Root motion baked into a BDT animation (the walk cycles drift several hundred units in z within a cycle) shows up on screen through the after-tilt (−7…−19): walking toward the viewer moves the pet down the screen.

### `XBallz::MoveFrameRectBall(rect, next, cur, ball)` 0x0042A3C0

Same equality test. Then the ball's offset from the padded s16 bbox corner (`BallFrameEx +0`, `+0x544` records) in `cur` (its own rotation) is kept: `rect.left = left0 + (cur.ball.x − cur.minx) − (next.ball.x − next.minx)`, same for y, and the size from `next`'s `+0x104..+0x110`. If `cur +0xE8` or `next +0xE8` (the pet clip: the door states, DoBasketClipping), `next +0x100 += cur.ball.z − next.ball.z` (the port: the brain's `clip_on` / `clip_bottom`, as AdvanceToNextBallState's copy gives `cur` the same `+0xE8`).

At the end of an action the VM pushes `alignScripts` (`0x40000003`), so the next action's first frame goes through the alignScripts path with the default glue ball. That keeps a walk going across loop seams: the cycle restarts at its first frame, but the planted paw holds the position.

### `ScriptSprite::DoLocationClipping(rect)` 0x00460F20

Only for an Alpo sprite (vslot 8) whose host `+0x3B68` is an `Area` (RTTI dynamic cast).

1. **Horizon** (Chrz sprites, vslot 0xC, when `GetShouldIDoHorizon` vslot 0x5C):
   - `c` = the rect's centre (C division by 2). If `rect.top < area.GetHorizonAt(c)` (area vslot 0x6C):
   - `must` = `GetMustIDoHorizon()` (vslot 0x60) or `rect.right − playpen.left < 5` or `playpen.right − rect.left < 5`.
   - For the four paws `(EBFF mask, UBall)` = (0x08, 6), (0x10, 7), (0x20, 8), (0x40, 9): if the paw is on the ground (`GetIfPawIsInAir(mask)` 0x00461240 = the next frame's header flags `& mask` is 0) or `must`, take its screen point `GetBallPoint(MapFromUBall(u))` and `d = GetHorizonAt(point) − point.y`. `push` = the largest such `d` (starting at 0).
   - **Quirk:** `GetBallPoint` 0x00459C80 measures the paw with the sprite's stored rect `+0x140`, i.e. where the pet was **before** this frame's `MoveFrameRect`, not the rect being clipped.
   - If `push > 0` the rect moves down by `push`.
2. **Playpen** (`g_ShlGlobals +0x2AC..+0x2B8`): a rect entirely outside is shifted (not resized) to touch it: right < L → right = L; bottom < T → bottom = T; left > R → left = R; top > B → top = B, in that order.

`PetSprite::MapFromUBall` 0x0051A6E0: `GetAdjValue(1) == 0` → table 0x0062C0FC (cat: paws 22, 23, 34, 35), else 0x0062C178 (dog: 13, 37, 12, 36). Each table has 31 entries (UBall 0 = −1, 1 = head 24 / 52, …).

`PetSprite::GetShouldIDoHorizon` 0x0051AF60 is false while `g_ShlGlobals[0x2B]`, `+0x3E10`, or the brain state `+0x3D0C` is one of 0x0A, 0x0D, 0x10, 0x11, 0x2B..0x32, 0x41. `GetMustIDoHorizon` 0x0051AFD0 is true only in state 4, when the pose is not 0x6F/0xBE for adj(1) = 1 and vslot 0x378 returns more than ±0x50.

### `AlpoSprite::SetDrawRect` 0x005221C0 → `ClipToPlaypen` 0x00522540

Pets use AlpoSprite's (`CatSprite` vtable 0x0059FA30 slots 0x2C and 0x20C). ClipToPlaypen shifts the rect into the area's `GetWorldBoundary` (the playpen ± 200, toy_physics.md).

## Drawing and sorting

- `PetSprite::Draw` 0x0054EEB0: skipped in brain states 0x0E and 0x48 unless `+0x491C`; else `ScriptSprite::Draw` 0x0045C730 → `DisplayBallzFrame(port, +0x140, +0x31B8)`. `XStage::Draw` 0x0046ABA0 passes the rect `+0x140`.
- `Host::FixZOrder` key = `rect.bottom + GetAddH() + z bias +0x3B70`. A pet's AlpoSprite state `+0x3C18` stays 1, so GetAddH is 0. The z bias is 50 once the pet is out of the case: `PetSprite::HandleMiscEnvironment` 0x004BB060 sets it from −30000 (behind the case) to 50. Other states set 50 or 20000 (StateDropped, StatePreExitPetDoor, StateWrestler, ILoveYouMom).
- The re-sort byte `+0x3B7C` is 0 from the AlpoSprite ctor.

## Port stand-ins (PORT:)

- With the brain (`brain=True`, brain.md §3.8) the states pop the script. Without it the pet plays the chosen SCP actions, pushed again when the stack runs out, one `PetSprite::PopScript` per tick (as a `State::Execute` would).
- `GetShouldIDoHorizon` / `GetMustIDoHorizon` follow the brain state as in the original (`GetSpriteRotation1` reads 0 until walking is ported); without the brain they are true / false.
- Scales: `+0x14` / `+0x3C` = the working Linez's `[Default Scales]`, the pet's child and adult LNZ mixed for its age (notes/growth.md; a pet without a brain: the adult's). The scale fudgers sizeDiff17 / 18 get `SetFudgerNow(−growth)` once from InitPetSprite's UpdateLinezFileStuff 0x0051AA30 (growth = ftol(2·(juvenile age − age)) while young, else 0), and `UpdateFudgers` 0x00460A60 adds the defaults back.
- First placement: the first PopScript runs without a rect (with the brain: an empty rect at the point, so IfOffscreenThenAnimateOnscreen sees the pet on screen), then the chosen frame's padded bbox is centred on the given point. The case / pet-door entry (`Sprite_Case::LoadPetz` 0x0055E9E0 → the new pet's vslot 0x444, then vslot 0x8C4(0x265, 1, 2)) is not modelled yet.
- The drawer's circle tables come from their own rand() stream (the original fills them once at start-up from the one global stream). The pet's VM and renderer share the scene's stream.
- Offset fudgers, ProcessAlignRequest / InitializeAlignRequest / throw requests, stacked sprites: not modelled. The pet clip (`+0xE8`, PetSprite `+0x32A0..+0x32B8`) is: `petsprite.ball_clip` (render.md §3.1).
