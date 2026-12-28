# HandleCaseZSort: the pet against the carrying case (Petz 4.exe)

`PetSprite::HandleCaseZSort` 0x004BB0D0 (vslot 0x4DC, ends 0x004BB6A6), run by
`PetSprite::RunUpdate` after the StateMachine. Port: `tools/petsensors.py`
`SensorsMixin.handle_case_z_sort` / `_case_z_sort`; the case side in `tools/petcase.py`
(`Case.get_draw_point` / `set_draw_point` / `set_velocity`, `fix_zfixes`). Labels:
`labels.csv`.

It is not "the pet riding the shelf" (the old docstring and petsensors.md): the pet's hand
meets the case's **bottom edge**, the pet **pushes the case** in the direction its hand moves, and
the pet is z-fixed in front of or behind the case.

## Flow

1. `+0x4928 = 0`; `hp = GetHandBorderPoint()` (vslot 0x4F8, call #1); `held =
   IsSpriteBeingHeldByCursor1(g_Case_ptr)` (vslot 0x334) -> `+0x4930 = 0`.
2. Gate: IsShelfHere0 (vslot 0x354), byte `+0x4924`, not held, not `g_ShlGlobals+0x2B` (screen
   saver), not byte `+0x3E10`, state (`+0x3D0C`) not 0x10/0xD/9/0xA/0x2C/0x2F/0x30, not (state 0x41
   and GetGrabbing (vslot 0x220, `+0x3C40`) != NULL), and
   `__RTDynamicCast(+0x3B68, Host -> AlpoSprite)` (type descriptors 0x00620838 `.?AVHost@@`,
   0x00623D50 `.?AVAlpoSprite@@`) == NULL: the pet is not inside a sprite host (the door).
3. Case branch, c = case GetDrawRect (vslot 0x28):
   - `near = c.l - 25 < hp.x < c.r + 25 and (down or up)`; `down = hp.y >= c.b - 2 and
     +0x3DF0 <= c.b + 2`, `up = hp.y <= c.b + 2 and +0x3DF0 >= c.b - 2` (`+0x3DF0` = last tick's
     hand y).
   - `+0x4930 == 0 and not near`: if `(+0x3DFC, +0x3E00) != (0, 0)` the case's
     `AlpoSprite::SetVelocity` 0x00522B70 (vslot 0x29C) with them; `+0x3DFC = +0x3E00 = +0x3E04 =
     0`.
   - else: near -> `+0x4928 = up ? 1 : 2`, also `+0x4930` when it was 0. `rot =
     GetSpriteRotation1(this)` (vslot 0x378). Strength `s`: 0 when GetIsNewborn / GetIsInfant
     (vslots 0x45C / 0x460); else **percentChance(25)** (vslot 0x2BC) ? 1 : `GetPetBiorhythm2(this,
     8) / 50` (vslot 0x718, the age; imul 0x51EB851F, sar 4); `s = 0` when `c.b -
     GetHorizonAt(c centre) < 75` (g_CurrentArea vslot 0x6C: `Area::GetHorizonAt` 0x00526F20 = 0,
     `DownloadArea::GetHorizonAt` 0x00528A30 the surface map; the port's
     `locomote.area_horizon_at` / `toybeh._foley.horizon_at`, the same as
     ScriptSprite::DoLocationClipping's). `dx = hp.x - +0x3DEC` clamped to `+-min(s, |+0x3DFC| +
     1)`, `dy = hp.y - +0x3DF0` to `+-min(s, |+0x3E00| + 1)` (so the push accelerates by 1 px a
     tick up to s); `dy = 0` if `dy > 0 and +0x4930 == 1` or `dy < 0 and +0x4930 == 2`; `dx = 0`
     if `dx > 0 and rot > 0` or `dx < 0 and rot <= 0`.
     Case: `SetDrawPoint(GetDrawPoint + (dx, dy))` (vslots 0x34 / 0x38, `AlpoSprite::SetDrawPoint`
     0x00522220, clipped to the playpen), `Sprite_Case::FixRects(0)` 0x0055D9F0 (vslot 0x1B0).
     `(dx > 0 or dy > 0) and g_ShlGlobals+0x360 % 5 == 0`: `adj = GetAdjValue(1)` then **r =
     (rand() >> 2) % 7**, `PlaySoundIndex(r + (adj == 0 ? 0x132 : 0x165), 0, 90, 0, 0)` on the pet
     (vslot 0x2A8; cats 0x132..0x138, dogs 0x165..0x16B). No sound when pulling (dx or dy < 0).
     `SetHandBorderPoint(hp, dx, dy)` (vslot 0x4FC); `+0x3DFC = dx`, `+0x3E00 = dy`.
4. Tail (0x004BB504, both paths): c again; the pet's draw rect not overlapping c -> `+0x4930 = 0`;
   `near or overlap`: the pet's z-fix smart pointer (`XTSmartPtr` at `+0x3B80`, target `+0x3B8C`,
   relinked onto the case's list `+0x130` when it changes) = g_Case_ptr and `+0x3B90` = **0**
   (before the case: behind it) when `+0x4930 == 2`, **3** (after it: in front) when 1, and when 0
   by GetHandBorderPoint call #2: `hp.y < c.b` -> 0 else 3; -1 only for a NULL g_Case_ptr
   (unreachable after IsShelfHere0). `+0x3B7C = 1` (re-sort byte).
5. Always: `+0x3DEC/+0x3DF0 = GetHandBorderPoint()` (call #3), `+0x3DF4/+0x3DF8 =
   GetDrawPoint()`.

`+0x4928` (1 = the hand met the edge from below / in front, 2 = from above / behind) is what
GoToSprite (tools/locomote.py) reads to walk around the case (1: target 60 px above c.b).

## Callees

- `PetSprite::GetHandBorderPoint` 0x004BB6B0 (vslot 0x4F8): `j =
  IsSpriteJuxtaposedWithShelf1(this, false)`; p1 = GetBallPoint(MapFromUBall(j and
  GetIfPawIsInAir(8) ? 8 : 6)), p2 = GetBallPoint(MapFromUBall(j and GetIfPawIsInAir(0x10) ? 9 :
  7)) (vslots 0xEC, 0xE8, 0xF8); `r = GetSpriteRotation1(this)`; `-0x40 <= r <= 0x40` -> the
  lower point (p1 if p1.y > p2.y else p2), otherwise the upper one (p1 if p1.y < p2.y else p2). No
  rand(); GetBallPoint goes through XBallz::GetCartesianCoordinates (the 4-slot cache).
- `CharacterSprite::IsSpriteJuxtaposedWithShelf1` 0x0052EDA0 (vslot 0x358) (sp, flag): NULL sp or
  no case -> false; r = sp rect, c = case rect; `x = c.l <= r.l <= c.r or c.l <= r.r <= c.r`, `y =
  c.t - (r.b - r.t) / 2 < r.b < c.b`; flag -> `x and y`; else `x and y or GetDrawPoint(sp).y > (c.t
  + c.b) / 2`.
- `PetSprite::SetHandBorderPoint` 0x004BB7B0 (vslot 0x4FC) (pt, dx, dy; dx/dy unused): `d = c.b -
  pt.y`; unless `(+0x4930 == 2 and d > 0 and |rot| > 0x60)` or `(+0x4930 == 1 and d < 0 and |rot| <
  0x20)`: the pet's SetDrawPoint(draw point + (0, d)), i.e. the hand is put back on the edge.
- `AlpoSprite::SetVelocity` 0x00522B70 (case vslot 0x29C): `+0x3BD8 = sqrt(x^2 + y^2)`, `+0x3BE0 =
  atan2(y, x)` ((0, 0) -> 0.0f at 0x00598318), `+0x3BE8..+0x3BF4 = 0`. The case is physical:
  DoDefaultPhysics carries it on (input.md).
- `Host::FixZFixes` 0x0053E870, all modes (jump table 0x0053E99C, unsigned `ja`): 0 = before the
  target if after it; 1 = directly before; 2 = directly after; 3 = after the target if before it;
  other values nothing. 0x0053E9E0 = the pfvector element move (mode 0).

## rand() draws

In the case branch (not the release path): percentChance(25) once a tick unless newborn/infant,
then `rand() % 7` when the case moved right/down on a frame % 5 == 0 (after GetAdjValue). The
GetHandBorderPoint calls draw nothing. No case (every fixture): no draws, nothing changes (checked
with `gen_petsprite_fixtures.py`: the output is identical with the old stand-in).

## PORT / TBD

- PORT: `tools/scene.py fix_zfixes` raised for modes other than 2; `tools/petcase.py fix_zfixes`
  (every mode) replaces it at import (`S.fix_zfixes = fix_zfixes`). It belongs in scene.py and its
  JS twin (faithful/scene.js) needs modes 0/1/3 too.
- PORT: the pet's z-fix is mirrored into the scene dict (`zfix` = target id, `zmode`) once a
  tick by `_sync_zfix` at the end of HandleCaseZSort. The port has two names for the one pointer
  (`f3B80` in tools/petcase.py, `f3B8C` in petbrain / petsensors); HandleCaseZSort sets both and
  a later mismatch counts as cleared.
- PORT: IsSpriteBeingHeldByCursor1 (no user input: false), GetGrabbing (`+0x3C40`, nothing sets it:
  None), the pet's host cast (`host_alpo`, None).
- `+0x3E04` and `+0x3DF4/+0x3DF8` have no reader in the exe (decomp grep: only written here and
  zeroed by InitPetSprite 0x0054CF90 and 0x0054D180 / 0x0054D2C0); TBD whether a DLL reads them.
- TBD: XTPoint<double> rounding: SetVelocity's sqrt is x87 extended then stored as double (the
  port: Python double sqrt; can differ in the last bit).
- Exercised in the port by
  `python tools/petsprite.py Family_Room res/Catz/Calico/LNZ/CA.lnz --brain --case --ticks 600`
  (the pet just out overlaps the case: z-fix mode 3) and a scratch scenario moving the case's
  bottom edge to the pet's hand and sliding the pet (push down with sounds 0x132 + r, mode 0; push
  up, mode 3; release -> SetVelocity).
