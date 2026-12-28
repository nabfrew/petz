# Ballz geometry: raw BDT frame to per-ball screen data

This document covers everything between a raw BDT animation frame and the per-ball screen centre, radius and depth that `render.md` draws. Text in an LNZ file maps to the `Linez` fields named here as described in `lnz.md`.

The reference implementation is `tools/ballz_pose.py` (class `XBallz`). It is built on `tools/ballz.py` (BHD/BDT), `tools/lnz.py` (Linez) and `tools/ballz_shape.py` (breed shape edits). Labels are in `labels.csv`.

All arithmetic below is int32 unless a step says otherwise:
- `>>` is `sar` (rounds toward −∞).
- `/` is `idiv` or a magic-number division (truncates toward 0).
- "s16" means a 16-bit store (wraps).
- `round` is round half away from zero. The inline x87 pattern (`fcom 0`, `_ftol` 0x00585200, compare with 0.5) and `RoundHalfAway` 0x00430D00 both do this.

The x87 runs at the MSVCRT default precision (53-bit), so JS doubles reproduce every FP step except that `sin`, `cos` and `atan2` may differ by 1 ulp. This only matters when a result lands on exactly .5, which no table entry does.

Status: everything below is read from the disassembly. It has **not** been compared against the running game.

## 1. Angles and trig tables

**Angle unit.** 256 units = one turn. Angles are signed: 0 means no rotation and +64 is a quarter turn.

**InitMath (0x0046BAB0)** fills two tables of 257 ints for i = 0..256:
- `theSinTable` at 0x00640E78: `sin[i] = round(sin((i−128)·π/128) · 256)`
- `theCosTable` at 0x0064127C: `cos[i] = round(cos((i−128)·π/128) · 256)`

Constants used: π is the double at 0x0059A2E0 (copied to 0x00641690), 1/128 is 0x0059A2F8, 256.0 is 0x005977F0.

Code indexes the tables through centred pointers, so an index runs −128..128:
- `theCosTablePtr` 0x00641698 points to 0x0064147C (cos[0]).
- `theSinTablePtr` 0x006416B8 points to 0x00641078 (sin[0]).

**NormalizeAngleFunc (0x0046BC80)** maps an angle to [−128, 128]:
```
if a < -128: a += ((unsigned)(127 - a) >> 8) << 8
if a >  128: a -= ((unsigned)(a + 127) >> 8) << 8
```

**Radian ↔ angle conversions.** Each object file has its own copy of the 2π constant:
- 0x0063D740 = 256/2π
- 0x0063B118 = 2π (cat code)
- 0x0063B1E0 = 2π (dog code)
- 0x0063B090 = 2π (XBallz code)

Every radian-to-angle conversion is `round(atan2(..) · 256 / 2π)`.

## 2. Data layouts

### 2.1 `XPointRot3_16`: one ball (10 bytes)

| off | type | field |
|---|---|---|
| +0 | s16[3] | x, y, z (y points down the screen; a larger z is farther away and drawn first) |
| +6 | s8 | b6: rotation about X |
| +7 | s8 | b7: rotation about Y |
| +8 | s8 | b8: rotation about Z |
| +9 | u8 | pad (always 0) |

`XRotation::ConvertTo` 0x004501C0 writes b6/b7/b8 from Euler angles: `round(angle · 256/2π)`, with 128 clamped to −128 and b7 negated.

A ball's own orientation is always applied as `sRotatePoint(v, b7, b8, b6, 0)` (§3).

Cat frames have non-zero rotation bytes on 903,190 balls.

### 2.2 `BallFrame`: one BDT frame

The frame size is variable. The layout was checked against all 16,040 cat frames and all 279 mouse frames by `tools/ballz_stats.py`.

| off | type | field |
|---|---|---|
| +0 | s16[6] | bbox: minx, miny, minz, maxx, maxy, maxz (contains every ball centre) |
| +12 | u16 | EBFF flags: a set bit = that paw is in the air. `ScriptSprite::GetIfPawIsInAir` 0x00461240 (vslot 0xEC) tests the frame's `flags & mask`; its only callers (DoLocationClipping 0x0046100B.., the case z-sort 0x004BB6D3 / 0x004BB722; no DLL calls vslot 0xEC) pass 0x08, 0x10, 0x20, 0x40 with UBall 6, 7, 8, 9 (`MapFromUBall` 0x0051A6E0): **0x08 = UBall 6** (cat ball 22 / dog 13, a front paw), **0x10 = UBall 7** (cat 23 / dog 37, the other front paw), **0x20 = UBall 8** (cat 34 / dog 12, a back paw), **0x40 = UBall 9** (cat 35 / dog 36, the other back paw). The data agrees: over all cat / dog frames a paw whose bit is clear sits 12..17 units above the frame's lowest ball on average; when set, 137..169 (cat) and 77..95 (dog). Bits 0x01, 0x02, 0x04 (cat values 1, 2, 4, 5, 6, ...; with 0x04 every paw is near the ground) are never tested: unused. Cat values seen: 0, 2, 5, 6, 8, 16, 24, 32, 48, 64, 72, 120 (the most common). |
| +14 | XPointRot3_16[numBallz] | balls |
| … | s16 n | number of size modifiers |
| … | {s16 ball, s16 delta}[n] | per-frame radius modifiers. The most common are cat balls 55/56 (tongue). |

The BDT group a frame lives in is loaded in one piece and then edited in place (§4). The shape edits never update the header bbox, so it goes stale; the bbox is not used for drawing.

### 2.3 `BallState` (0x134 bytes)

`BallState::Clear` 0x004267D0 zeroes 0x4D dwords, keeps the +0xE4 pointer and sets +0xA0 = −2.

The `ScriptSprite`'s BallState is at `ScriptSprite+0x31B8`. Its fields are fed by the fudgers in `ScriptSprite::UpdateFudgers` 0x00460A60; the fudger names come from InitScriptSprite 0x00457710 (0x004578A5..). Head, eye, lid, eye-size, front-leg and morph fudgers run only when ScriptSprite+0x2D5C == 0 (pets), sizeDiff14..16 when it is 0 or 2 (notes/fudger.md, tools/fudger.py). The table gives each fudger's offset inside ScriptSprite.

| off | field |
|---|---|
| +0x00 | frame number |
| +0x04 | whisker tick: `AdvanceToNextBallState(true)` 0x00459210 increments it (the VM, once per script frame), PopScriptLight 0x0045D7B6 copies it to the current state; 0 after Clear. Read only by the whisker twitch (render.md §10) |
| +0x08/+0x0C/+0x10 | per-axis scale deltas x/y/z (fudgers "sizeDiff14..16", 0xBF0/0xCA8/0xD60) |
| +0x14 | pet scale = `[Default Scales]` 1 (Linez+0x118FC) + fudger 0xED0 |
| +0x18 | BallMods. +0x1C = front-leg extend (fudger 0x1828 "Front Leg Extend"), +0x20 = hind-leg extend (no fudger writes it) |
| +0x3C | ball scale = `[Default Scales]` 2 (Linez+0x11900) + fudger 0xE18 |
| +0x40 | rotation: Y axis (fudger 0x1E0 "rotation") |
| +0x44 | tilt: X axis (0x350) |
| +0x48 | roll: Z axis (0x298) |
| +0x4C | after-tilt: X axis, second pass. Computed by CalcAfterTilt unless the +0x50 byte is set |
| +0x50 | byte: after-tilt is fixed (set by MoveFrameRect 0x0042A290) |
| +0x54/+0x58/+0x5C | head rotation (Y, 0x408), head tilt (X, 0x4C0), head cock (Z, 0x578) (HeadTrackParams) |
| +0x60/+0x64 | left/right eyelid tilt (0x858 / 0x7A0): drawing only, but part of GetCartesianCoordinates' cache key, as is all of +0..+0xE3 (the tick +0x04 too) |
| +0x68/+0x6C | left/right eye radius delta (s16 is used; sizeDiff20 0x1040 / sizeDiff19 0xF88) |
| +0x70/+0x74 | right/left eyelid height (0x630 / 0x6E8), drawing and cache key only |
| +0x78 | eye circle rect grow (DisplayBallzFrame). Never non-zero: every store in the exe writes 0 (ResetEyes 0x004592F0, ResetHeadEyes, ResetParams, SetEyesTracking, SetHeadTracking, lookAtUser, LookAtUserEarCock, CharacterSprite::LookAtUser: `[ScriptSprite+0x3230]`), no fudger feeds it and no DLL touches it: the eye grow is dead |
| +0x80/+0x84 | eye target x/y (0x910 / 0x9C8), drawing and cache key only |
| +0x8C | blend-from frame |
| +0x90 | blend weight of the current frame, 0..100. 0 = no blend |
| +0x94..+0x9C | blend offset dx, dy, dz |
| +0xA0 | −2 after Clear (sprite-ball index used by MoveFrameRect) |
| +0xA4/+0xA8/+0xAC/+0xB0 | PreRotation (0x1DE8), PreTilt (0x1F58), PreRoll (0x1EA0), pre-after-tilt (+0xB0: the 4th `sRotatePoint` angle, a second X pass like +0x4C; GetCartesianCoordinates 0x0042C20B / 0x0042C2C6 reads it, nothing writes it: always 0, unused). The Pre* fudgers are updated only when ScriptSprite+0x2D5C == 2 |
| +0xB4 | int diffA[5] |
| +0xC8 | int diffB[5] |
| +0xDC | byte noRotate[5] |
| +0xE4 | pointer to the state's own stacked-sprite table (0x1C bytes, new'd by the ctor 0x00426850: a `pfvector<XTSmartPtr<XSprite>>` {data, count, cap} and one `XTSmartPtr<XSprite>` at +0xC; `operator=` 0x00426970 deep-copies it and keeps the pointer). The cache compare stops before this field |
| +0xE8 | bool clip; +0xEC.. clip data, +0x100 clip z threshold (stacked sprites, render) |
| +0x104..+0x110 | out: int minx, miny, maxx, maxy (padded bbox, §5 step 14) |
| +0x114/+0x118/+0x11C | out: minz, maxz, maxz − minz |

`ScriptSprite::SetXYZRotation(X, Y, Z)` sets tilt (X), rotation (Y) and roll (Z).

### 2.4 `BallFrameEx` (ctor 0x00426BD0; GetCartesianCoordinates' output)

| off | field |
|---|---|
| +0 | s16[6] bbox: minx, miny, minz, maxx, maxy, maxz (padded, as in state+0x104) |
| +0xC | sprite list helper (0x00430540) |
| +0x10 | copy of the BallState (0x134 bytes) used as the cache key. Inside it, +0x114..+0x128 = int bbox / minz / maxz, +0x12C = depth range, **+0x130 = cache valid** |
| +0x144 | s16 radius[512] |
| +0x544 | `pfvector<XPointRot3_16>` {ptr, count, cap}: per-ball x, y, z in screen units relative to the sprite origin, plus the rotation bytes |

### 2.5 XBallz / XBallzData fields used here

| off | field |
|---|---|
| +0x0C | owning XBallz (data objects chain at +0x04, one per frame range) |
| +0x138 | frame → BDT group |
| +0x144 | int align[frame] (9998 = not computed, 9999 = none) |
| +0x150 / +0x154 / +0x158 | numBallz / numFrames / firstFrame |
| +0x184 | Linez* |
| +0x188 | int baseSize[512]: BHD ballSize[i] (s16 at BHD+0x26), then add-ball sizes at [numBallz + k] |
| +0x988 | int morph[16]: per add group, −1 = group absent |
| +0x9CC | int addActive[k]: the morph % of add ball k's group |
| +0x10C0 | numActiveAdd |
| +0x10C4/+0x10C8 | active-group bitmask |
| +0x10CC | BallFrameEx* cache[4] |
| +0x7B28/+0x7B2C | cache index (last hit / round-robin) |
| +0x7B34 | diff/blend frame buffer |
| +0x7B38 | add-ball offsets, 3 ints each |
| +0x78E8 | re-zorder flag |
| +0x9214 | fatness |
| +0x9218 | int fatDelta[512] |
| +0x9A18 | after-tilt base, −7 (ctor 0x00429116) |
| +0x9A20 | int zorder[512] (identity at init; **persists across frames**) |
| +0xA220 | int zshade[512] |
| +0xAA20 | int prevDz[512] (init 9999) |

The Linez offsets used are listed in `lnz.md`. The ones that matter here:
- +0x18 species (0 critter, 1 cat, 2 dog); +0x74 bodyArea[i]
- key balls: +0x874 head, +0x878 chest, +0x87C neck, +0x880 jaw, +0x884/+0x888 tongue1/2, +0x88C chin, +0x894 butt
- +0x89C..+0x89E hasTongue / hasChin / hasJaw
- +0x8A0/+0x8A4 right/left eye; +0x8A8/+0x8AC right/left iris
- +0x3230 Z Shade Slope; +0x323C Draw Small Balls; +0x35CC omit[]
- +0x118D8.. shape values; +0x118FC/+0x11900 Default Scales
- +0x11904 thin[], +0x12104 fat[]; +0x12904/+0x12908 [Move]
- +0x15108 addBallSizeBaseUsed; +0x1510C numAddGroups; +0x15110 add-ball records (0x38 bytes each)
- +0x1B268 projectUsesAddBalls; +0x1B26C/+0x1B270 [Project Ball]
- +0x1D270 sizeDiff[]

**Head balls.** A ball is a head ball when its body area is a head area. The body-area table is at 0x005998A0 (`{char* name; bool isHead}`), and `XSpeciesInfo::IsAHeadBall` 0x004303C0 reads it. Head areas are 8, 11, 12, 14, 15, 16, 17, 18, 20. Area 14 = whiskers (never drawn as circles); area 16 = tongue.

## 3. Rotation primitives

**`XBallz::sRotatePoint(XTVector3<long>& v, a1, a2, a3, a4)`** 0x0042B7B0 (cdecl). `C = cos[a]`, `S = sin[a]`, and each step is skipped when its angle is 0:
```
a1 (Y): x' = (x*C + z*S) >> 8 ; z' = (z*C - x*S) >> 8
a2 (Z): x' = (x*C + y*S) >> 8 ; y' = (y*C - x*S) >> 8
a3 (X): y' = (y*C + z*S) >> 8 ; z' = (z*C - y*S) >> 8
a4 (X): same as a3, with a4
```
- The `RotateParams` overload 0x0042E4D0 `(v, rp)` calls `sRotatePoint(v, rp[0], rp[2], rp[1], rp[3])`.
- With `rp = state+0x40` this applies rotation (Y), then roll (Z), then tilt (X), then after-tilt (X).

**`XBallz::DoHeadRotation(v, HeadTrackParams* hp, XPointRot3_16* center)`** 0x0042B8B0:
- If `center` is given, `v -= center` first and `v += center` at the end.
- In between: Z by `hp[8]` (cock), then X by `hp[4]` (tilt), then Y by `hp[0]` (rotation), using the same formulas as above.

**`XBallz::CalcAfterTilt(rp, frame)`** 0x0042B9E0:
```
base = XBallz+0x9A18 (-7); if base == 0: return 0
a = rp.rotation
if chest >= 0: v = (0,0,100); sRotatePoint(v, b7,b8,b6,0 of frame ball[chest]);
               if v.x || v.z: a += round(atan2(v.x, v.z) * 256/2pi)
a = NormalizeAngle(a)
return a > 0 ? base + |64 - a| / -10 : base + |a + 64| / -10        # trunc division
```
Effect: −7 when the pet's body faces sideways (a = ±64), down to −19 when it faces the camera or away from it.

**`XBallz::RotateBallPoint(v, state, ball, rec)`** 0x0042BB60 is used for points attached to a ball:
1. Rotate by the record's own bytes.
2. If the ball is an active head ball, `DoHeadRotation(v, state+0x54, NULL)`.
3. `sRotatePoint(v, state+0x40 RotateParams)`.

## 4. Load-time state

All of these run once per pet, or once per BDT group as it is loaded.

**Base sizes.** `LoadBallzHeader` 0x00428620 / `DoInitBallz` sets `base[i]` = BHD s16 ballSize[i].

**`XBallzDataBase::FirstTimeBallMods`** 0x00426260:
- If `k = headEnl[0] + headEnl[1]` is not 100: every head-area ball gets `base = base*k/100`.
- If `k = feetEnl[0] + feetEnl[1]` is not 100: every ball in areas 4..7 (feet) is scaled the same way.
- Quirk: the shape position code (§4.1) uses `[0] − [1]`; sizes use `[0] + [1]`.

**`XBallz::InitAddedBallz`** 0x00429680. Runs after `Linez::InitAddedBallz` 0x0044D400 has copied the add-ball fields; numAddGroups = max(addGroup) + 1.
1. Set `morph[0] = 100` and every other group to −1.
2. For each add-ball record k:
   - if `addGroup == 0`: `offset[k] = (x, y, z)` and `base[nb+k] = ballSize`;
   - otherwise: offset 0, size 0, and `morph[addGroup] = 0`.
3. Set the z-order to identity, call `MorphAddedBallz(0, 100, force)`, then `SetFatness(50, force)`.

**`XBallz::MorphAddedBallz(group, pct, force)`** 0x00429D20:
1. Return if `morph[group] == -1`, or if it already equals `pct` and `force` is false.
2. `morph[group] = pct` and `f = pct * 0.01`.
3. For each record k:
   - if it belongs to `group`: `offset[k] = round(xyz * f)`, and `base[nb+k] = round(ballSize * f)` if `sizeBaseBall < 0`;
   - for every k: `addActive[k] = morph[rec.addGroup]`.
4. `numActiveAdd` = 1 + the last k whose `addActive > 0` **or whose body area is a head area**.
5. If the active-group bitmask changed: set the re-zorder flag, and swap entries so that the first `nb + numActiveAdd` z-order slots hold only indices below that count.

**`XBallz::SetFatness(fat, force)`** 0x0042C670:
```
fatDelta[i] = sizeDiff[i]                                # i < numBallz + numAddBallz
if fat != 50: fatDelta[i] += fat < 50 ? thin[i] - thin[i]*fat/50
                                      : fat[i] - (100-fat)*fat[i]/50
```
Neither SetFatness nor MorphAddedBallz invalidates the GetCartesian cache (§5).

**`FixupAddBalls`** 0x0044CDB0 (clothing add balls) works as follows:
- `realBase = (base[b] + sizeDiff[b]) / 2`.
- `sp = attach+4 / defScalePet`, `sb = attach+8 / defScaleBall`, `k = realBase / (attach+0xC · sb)` (× the Linez+0x3210 table entry +0x10 if one is present).
- Each record then gets `xyz = round(xyz·k·sp) + table offset` and `ballsize = round(size·k·sb)`.
- Omissions are cleared.

Clothing then calls `ClothesAddBallzChanged` 0x00429CB0, which invalidates the cache.

### 4.1 Per-group raw edits: `XBallzData::ModifyRawBallzData` 0x004261E0

This runs when `GetRawFramePtr` 0x00427630 first loads a BDT group. It edits every frame of the group in place. The steps depend on species:
- **Critters (species 0):** MoveBallz (if count > 0), then ProjectBallz (if count > 0).
- **Cats and dogs:** `Catz/DogzModifyRawBallzData` 0x00431440 / 0x00436100, which runs:
  1. Update the alignment list.
  2. Body, Leg, Face, Head, Ears and Feet shape edits.
  3. Move.
  4. Project.

**`Catz/DogzUpdateAlignmentList`** 0x00431550 / 0x00436210. For each frame:
- `d = ball[3] − ball[36]` (dog: 49 − 54), using x and z only.
- `align = round(atan2(dz, dx)·256/2π)`.
- `align = 9999` if `dx == dz == 0`, or if `dx² + dz² < 500`.
- This runs **before** the shape edits.

**`XBallzData::MoveBallz`** 0x00426520. For each `[Move]` entry `{ball, dx, dy, dz, ref (default = ball)}`:
- `v = (dx, dy, dz)`;
- `sRotatePoint(v, b7, b8, b6, 0 of ball[ref])`;
- `ball += v` (s16).

**`XBallzData::ProjectBallz`** 0x00426370. For each `[Project Ball]` entry `{A, B, pct}` where both balls are below numBallz:
- `B = A + (B − A)·pct/100` (s16).

The breed shape edits (steps 2..7 of `Catz/DogzModifyRawBallzData`) and the dynamic leg extension are described in §8.

## 5. `XBallz::GetCartesianCoordinates(BallState* st)` 0x0042BBF0

Let `n = numBallz + numActiveAdd`.

**Cache.** For each of the 4 cached BallFrameEx with the valid flag set, compare the first 0x39 dwords (bytes 0x00..0xE3) of `st` with the cached copy at FrameEx+0x10.
- **Hit:** set `st+0x104/108/10C/110` from the cached s16 bbox [0], [1], [3], [4] and return the cached frame. Nothing else is recomputed, not even minz/maxz/depth.
- **Miss:** advance the round-robin index (+0x7B2C), copy the whole 0x134-byte state into that slot, set valid = 1 and recompute. The copy is taken **before** step 9 writes +0x4C, so the first call with a computed after-tilt never matches its own slot; the second identical call creates a second slot, and the third one hits.
- Only `XBallz::InvalidateCache` 0x00429CF0, `ReloadLinezFile` 0x00429BF0 and `ClothesAddBallzChanged` 0x00429CB0 clear the cache.

**Steps after a miss:**
1. `frame = GetRawFramePtr(st[0])` (an already-edited group, §4.1).
2. For each layer i = 0..4 with `diffA[i] ≥ 0`, `diffB[i] ≥ 0` and `diffA ≠ diffB`: `frame = GenerateDiffFrame(frame, diffA[i], diffB[i], noRotate[i])` (§6).
3. If `st+0x90 ≠ 0`: `frame = GenerateBlendFrame(frame, st)` (§6).
4. Zero `radius[]` (0x004306B0). Copy numBallz records into FrameEx+0x544.
5. `DoSpeciesSpecificMods(FrameEx, st+0x18)` 0x00426680. For a cat or dog with `mods+4 ≠ 0 || mods+8 ≠ 0`, it calls the BallFrameEx versions of `Catz/DogzExtendLegLength(front = st+0x1C, back = st+0x20)` (§8).
6. **Add balls.** For each `k < numActiveAdd`, ball `nb + k`:
   - if `addActive[k] ≤ 0`: x = y = z = 0x5000;
   - otherwise: copy the whole record of `base = rec.base`. If `offset[k] ≠ 0`: `v = offset[k]`, `sRotatePoint(v, b7, b8, b6, 0 of base)`, then `xyz += v` (s16).
7. If `Linez+0x1B268` is set: for each `[Project Ball]` entry with A or B ≥ numBallz: `B = A + (B − A)·pct/100` (s16).
8. **Head.** For `i < n` that is active and a head ball: `DoHeadRotation(int v, st+0x54, &rec[neck])`, then store as s16.
9. If the `st+0x50` byte is 0: `st+0x4C = CalcAfterTilt(st+0x40, frame)`. The chest orientation comes from the frame after diff/blend but **before** the leg/add/head steps.
10. `sx = st+8 + st+0x14`, `sy = st+0xC + st+0x14`, `sz = st+0x10 + st+0x14`. `pre` = (st+0xA4..+0xB0); noPre = all four are 0.
11. For each `i < n`:
    - **Inactive add ball:** x = y = 0x5000 and radius 0. z is **not** rewritten; it keeps the previous loop iteration's local value.
    - **Otherwise:**
      - `v = (x·sx >> 8, y·sy >> 8, z·sz >> 8)`;
      - if !noPre: `sRotatePoint(v, pre0, pre2, pre1, pre3)`;
      - `sRotatePoint(v, st.rot, st.roll, st.tilt, st.afterTilt)`;
      - `radius[i] = CalcHalfWidth(st+0x3C, base[i] + fatDelta[i], Linez+0x323C)` (inlined; see §7);
      - store xyz as s16 (the rotation bytes stay).
12. `DoDynamicBallSizeMods(st, frame, radius)` (§7). It uses the post-diff/blend frame's size modifiers.
13. **Bbox.** Over balls `i < n` that are active and not omitted: min/max of `x ± r`, `y ± r`, `z ± r`. It starts from 9999 / −9999.
14. Pad: `minx −= 5`, `miny −= 5`, `maxx += 5`, `maxy += 5`; z is not padded. Write the result to FrameEx+0 (s16) and +0x114.., and to `st+0x104..+0x11C` (+0x11C = maxz − minz).
15. `ReleaseRawFramePtr`. Return the FrameEx.

**Other users of GetCartesianCoordinates:**
- `GetBallOffset` 0x0042A880 returns `ball − bbox.min + point`.
- `GetCenterOffset` 0x0042A220 returns half the difference of two states' rects.
- `MoveFrameRect` 0x0042A290 shifts the rect by the bbox delta, computing the second state with the first state's rotation parameters and a fixed after-tilt.

## 6. Diff and blend frames (buffer XBallz+0x7B34)

**`GenerateDiffFrame(in, fa, fb, noRot)`** 0x0042B060 starts from `out = in` (copied unless `in` already is the buffer), `A = raw(fa)`, `B = raw(fb)`.

Size modifiers:
1. `S[b] = B.mods[b] − A.mods[b]`.
2. If hasJaw: `S[t1] = max(S[t1], 0)` and `S[t2] = max(S[t2], 0)`; `U[t] = S[t]` and `T[t] = 0` for both tongue balls.
3. For each modifier `(b, d)` of `in`:
   - if area[b] == 16 (tongue): `T[b] = max(d, 0)` and `S[b] = max(S[b], T[b])`;
   - otherwise: `S[b] += d`.

Positions:
- For every ball, `d = B − A`. If `d ≠ 0`: unless noRot, `sRotatePoint(d, b7, b8, b6, 0 of out[i])`; then `out[i] += d` (s16).

Tongue placement, done when hasJaw and `S[t1] > 0 || S[t2] > 0`. It is effectively dog-only, because the cat jaw is −1. For `i = t1, t2`:
```
v1 = in[i] - in[jaw]
d  = B[i] - A[jaw]   (rotated by out[jaw]'s bytes unless noRot)
w = U[i] + T[i]; if w > 0: k = U[i]*100/w; d = v1 + (d - v1)*k/100
out[i] = whole record of in[jaw]; out[i].xyz += d
```
Finally, the output size modifiers are every `(i, S[i])` with `S[i] ≠ 0`.

**`GenerateBlendFrame(in, st)`** 0x0042AC60:
```
out = in; out.modCount = 0                       # size modifiers dropped
A = raw(st[0]); B = raw(st+0x8C); w = st+0x90; off = st+0x94..
ang = NormalizeAngle(CheckAlignment(st[0], st+0x8C))   # 0x00427F60: align[f1]-align[f2], 0 if either is 9999
for i < numBallz:
    b = B[i].xyz; if ang: rotate b about Y (x'=(x*C+z*S)>>8, z'=(z*C-x*S)>>8)
    out[i].xyz = ((b + off)*(100 - w) + A[i].xyz*w) / 100        # per component, trunc
```
**Quirk:** the blend mixes the **raw** current frame A, not `in`. When a blend is active, the diff layers' position changes are thrown away; only their rotation bytes, header and size modifiers survive, and the size modifiers are then zeroed.

## 7. Ball sizes

- **`XBallz::CalcHalfWidth(scale, size, drawSmall)`** 0x0042EF50: `r = (scale·size) >> 9`. If `drawSmall && r ≤ 0 && size > 0`, then `r = 1`.
- **`XBallz::GetBallSize(st, i)`** 0x0042A050: `((base[i] + fatDelta[i]) · st+0x3C) >> 8`. This is the diameter, used by callers outside drawing.
- **`XBallz::DoDynamicBallSizeMods(st, frame, r)`** 0x0042C750:
  1. For each frame size modifier `(b, d)`: `r[b] = CalcHalfWidth(st+0x3C, base[b] + fatDelta[b] + d, drawSmall)`.
  2. `r[rightEye] += (s16)st+0x6C` and `r[leftEye] += (s16)st+0x68`.
  3. If `Linez+0x15108` (addBallSizeBaseUsed): for each `k < numActiveAdd` with `sizeBaseBall ≥ 0`: `r[nb+k] = (base[nb+k]·st+0x3C >> 8) + r[sizeBaseBall]`. Note: this is not `>> 9`, and it is added on top of the source radius.
  4. Clamp every r to [0, 64].

## 8. Breed shape edits and dynamic leg extension

These are implemented in `tools/ballz_shape.py`, with a self-test in `python tools/ballz_shape.py`.

### Driver: `Catz/DogzModifyRawBallzData` 0x00431440 / 0x00436100

Linez = `XBallzData+0xC → +0x184`. Each step is a full pass over the group's frames, in this order:

| # | Call (cat / dog) | Guard | Source |
|---|---|---|---|
| 1 | `UpdateAlignmentList` 0x00431550 / 0x00436210 | always | (§4.1) |
| 2 | `ExtendBody(ext)` 0x004332D0 / 0x00438030 | `Linez+0x118D8 != 0` | [Body Extension] |
| 3 | `ExtendLegLength(a, b)` 0x004324C0 / 0x004371F0 | `+0x118E4 != 0 \|\| +0x118E8 != 0` | [Leg Extension] |
| 4 | `ExtendFace(ext)` 0x00433610 / 0x00438360 | `+0x118DC != 0` | [Face Extension] |
| 5 | `EnlargeHead(pct)` 0x004338E0 / 0x004385E0 | `+0x118EC != 100` | [Head Enlargement] |
| 6 | `ExtendEars(pct)` 0x00433A80 / 0x00438780 | `+0x118E0 != 100` | [Ear Extension] |
| 7 | `EnlargeFeet(pct)` 0x00433C10 / 0x00438A20 | `+0x118F4 != 100` | [Feet Enlargement] |
| 8 | `MoveBallz` 0x00426520 | `Linez+0x12904 > 0` | [Move] |
| 9 | `ProjectBallz` 0x00426370 | `Linez+0x1B26C > 0` | [Project Ball] |

### Helpers

All are cdecl, operate on s16 vectors, and are bit-exact in `ballz_shape.py`:
- `Vec3s_Sub` 0x00434220 / `Vec3s_Add` 0x004341F0 / `BallzAddVec` 0x004341C0 / `BallzAddVecPf` 0x00434180: 16-bit wrapping add/sub.
- `Vec3s_Mid` 0x00434280: `(a+b)/2` (trunc).
- `Vec3s_Div` 0x00434250: if n, `v = v/n`.
- `Vec3s_Len` 0x004342D0: `_ftol(sqrt(x²+y²+z²))` (truncated).
- `Vec3s_Scale` 0x00434320: if den, `v = v·num/den`.
- `BallzScaleAbout(balls, c, b, pct)` 0x004340E0: `b = c + (b − c)·pct/100`.

### ExtendBody / ExtendFace (per frame)

```
d = s16(ball[A] - ball[B]); L = Len(d)
if L: d = s16(d * (-ext) / L)
for i in LIST: ball[i] += d
(Body only) d = d/2; ball[HALF] += d
```
| | A, B | LIST | HALF |
|--|--|--|--|
| Cat body | 6, 3 | 3, 43..48, 26, 25, 33, 32, 1, 0, 42, 41, 52, 53, 54, 49, 50, 51, 34, 35 | 2 |
| Dog body | 50, 49 | 49, 57..62, 0, 24, 12, 36, 19, 43, 20, 21, 22, 44, 45, 46, 40, 16 | 48 |
| Cat face | 29, 37 | 37, 40, 7, 31, 30, 55, 56, 4, 5, 57..62, 65, 65 | - |
| Dog face | 53, 55 | 55, 56, 51, 39, 15, 63, 64, 17, 41, 65, 65 | - |

Quirks:
- If `L == 0`, the unscaled `d` is added.
- Ball 65 is listed twice, in both face lists and in both front-leg lists, so it moves by 2d.

### EnlargeHead, ExtendEars, EnlargeFeet

**EnlargeHead.** `k = pct − Linez+0x118F0`. Every base ball in a head area is scaled with `ScaleAbout(center, i, k)`; center = ball 24 (cat) / 52 (dog). The guard tests only the first value, so (100, x) is a no-op and (106, 6) scales by 100.

**ExtendEars.** Uses `pct` directly:
- Cat: `ScaleAbout(24, 9)`, `ScaleAbout(24, 11)`.
- Dog: `(52, 5)`, `(52, 29)`, then `(5, 6)`, `(29, 30)`, with the already-moved 5 and 29 as centres.

**EnlargeFeet.** `k = pct − Linez+0x118F8`. `ScaleAbout(center, ball, k)` runs in this order:
- Cat: (23: 19, 20, 21), (22: 16, 17, 18), (42: 52, 53, 54), (41: 49, 50, 51).
- Dog: (37: 33, 34, 35), (13: 9, 10, 11), (36: 44, 45, 46), (12: 20, 21, 22).

### ExtendLegLength

There are two versions: raw (0x004324C0 cat / 0x004371F0 dog) and BallFrameEx (0x004316F0 cat / 0x004363B0 dog). Arguments `(front, back)` are the [Leg Extension] lines (raw version) or `st+0x1C` / `st+0x20` (BallFrameEx version). The two versions differ only in when the belly add is done, which commutes. `hf = front/5`, `hb = back/5`.
```
chain(root, j1, j2, j3, h, leg):
    v1 = j1-root; v2 = j2-j1; v3 = j3-j2
    v1 = Scale(v1, |v1|+h, |v1|); v2 = Scale(v2, |v2|+leg, |v2|); v3 = Scale(v3, |v3|+leg, |v3|)
    j1 = root+v1; j2 = j1+v2; j3 = j2+v3
old = Mid(BM); chain(back R, hb, back); chain(back L, hb, back); Db = s16(Mid(BM) - old); BACK_LIST += Db
old = Mid(FM); chain(front R, hf, front); chain(front L, hf, front); Df = s16(Mid(FM) - old); FRONT_LIST += Df
ball[BELLY] += Mid(Df, Db)
```
| | cat | dog |
|--|--|--|
| BM (hips) | 26, 25 | 43, 19 |
| back chains | (42,1,33,26), (41,0,32,25) | (36,24,40,43), (12,0,16,19) |
| BACK_LIST | 3, 43..48 | 49, 57..62 |
| FM (shoulders) | 39, 38 | 42, 18 |
| front chains | (42,64,13,39), (41,63,12,38) | (37,47,31,42), (13,23,7,18) |
| FRONT_LIST | 10, 11, 8, 9, 15, 28, 14, 27, 24, 29, 7, 40, 31, 30, 55, 56, 36, 37, 6, 4, 5, 57..62, 65, 65 | 1, 2, 3, 25, 26, 27, 4, 5, 6, 28, 29, 30, 32, 38, 8, 14, 52, 53, 51, 56, 39, 15, 63, 64, 54, 55, 50, 17, 41, 65, 65 |
| BELLY | 2 | 48 |

Quirk (cat only): the cat front chains are rooted at the **back** paws 42/41 (0x00432D2E, 0x00432F2A, 0x00432F5B). The first segment is therefore the back-paw→front-paw vector, and `hf` pushes the front paws along the body axis. The dog code roots its front chains at its front paws 37/13.

## 9. `XBallz::DisplayBallzFrame(port, rect, st)` 0x0042E810: the handoff to rendering

1. `fx = GetCartesianCoordinates(st)`. The projection is **orthographic**: `screen = (rect.left − bbox.minx + x, rect.top − bbox.miny + y)`, using the padded s16 bbox from FrameEx+0. The sprite rect itself comes from `state+0x104..+0x110`.
2. `ZOrder(fx, tol)` 0x0042D9C0, where `tol = 0` if the re-zorder flag +0x78E8 is set (the flag is then cleared) and 4 otherwise:
   - `midZ = (z[butt] + z[chest]) / 2` if chest ≥ 0, butt ≥ 0 and depthRange ≠ 0.
   - Bubble sort over the **persistent** `zorder[0..n−1]`: swap neighbours `a, b` while `z[b] − z[a] > tol`. Larger z (farther) comes first.
   - Shade: `f = zShadeSlope·0.02 + 2.2`. For each active ball when midZ is known: `dz = z − midZ`; if `|dz − prevDz| > 10`: `zshade = clamp(round(dz·6·f / depthRange), −6, 6)` and `prevDz = dz`. This hysteresis means the shade lags small motions.
   - Only if head, both eyes and jaw are ≥ 0 (dogs; the cat jaw is −1):
     - each eye nearer than the head (smaller z) that is drawn before the head swaps places with the head;
     - if hasJaw && hasChin, 3 bubble passes order jaw < chin < tongue1 < tongue2.
3. Walk `zorder[0..n−1]`. Skip a ball if:
   - it is an inactive add ball;
   - it is an iris (drawn with its eye);
   - it is omitted (`Linez+0x35CC`; its stacked sprite is drawn here instead);
   - `radius ≤ 0`;
   - its area is 14 (whiskers).
4. Circle rect = `(x − r, y − r, x + r, y + r)`. For the two eye balls, the rect grows by `st+0x78` on every side.
5. Pass the circle to the render stage. Colour, `zshade`, `XFillCircleEx` 0x0043C8A0, paint balls, eyes, whiskers and lines are covered in `render.md`.

**Per-ball record handed to rendering** (what `ballz_pose.py` `display()` returns): ball index, screen x, y, z, r, rect, zshade, eye flag, colour index, and the ball's rotation bytes. The rotation bytes are needed by paint balls and lines.

**Paint balls** (`DrawPaintBallz` 0x0042E240). Paint balls are drawn from the last to the first; each record is 0x90 bytes. The position chain is:
- `PaintBallInfo::Update` gives v (render.md);
- rotate by the ball's bytes (b7, b8, b6, 0);
- if it is a head ball, `DoHeadRotation(v, st+0x54, NULL)`;
- `sRotatePoint(v, st+0x40 RotateParams)`.

**Quirk:** paint balls get neither PreRotation nor the pet scale.

## 10. Quirks the port must keep

1. GenerateBlendFrame mixes the raw current frame: diff layers are ignored while blending, and the size modifiers are dropped.
2. The GetCartesian cache compares only BallState bytes 0..0xE3. SetFatness and MorphAddedBallz do not invalidate it, so a fatness or morph change shows only once the state changes. A hit does not refresh `st` minz/maxz/depth.
3. The z-order persists between frames: a bubble sort with tolerance 4, which is 0 only on the frame after a morph changed the active groups. Shade has a 10-unit hysteresis.
4. The eye/head and jaw/chin/tongue z-order fixups run only when jaw ≥ 0 (dogs).
5. Head and feet sizes use `[0] + [1]`; head and feet positions use `[0] − [1]`; the guards test only `[0]`.
6. Radii are clamped to 64. An add ball's size from `sizeBaseBall` uses `>> 8` (a diameter) plus the source radius.
7. Inactive add balls sit at x = y = 0x5000 with a stale z. `numActiveAdd` also counts head-area add balls.
8. The after-tilt base is −7, so a pet is always tilted by −7..−19.
9. Paint balls skip PreRotation and scale.
10. The cat front-leg chains are rooted at the back paws. Ball 65 moves twice in the face and front-leg lists. A zero length adds unscaled. The BDT header bbox goes stale after the shape edits.
11. Alignment is computed before the shape edits.

## 11. TBD

- ~~The EBFF bit → paw mapping~~ (§2.2: 0x08/0x10 front paws, 0x20/0x40 back paws; 0x01..0x04 unused).
- ~~BallState +0x04, +0x78, +0xB0~~ (§2.3: the whisker tick; +0x78 and +0xB0 are never non-zero).
- ~~LNZ defaults when a shape section is missing~~: `Linez::SetDefaults` 0x00449650..0x004496A6 stores body/face extension 0, ear extension 100, leg extension (0, 0), head and feet enlargement (100, 0), default scales (100, 130), the values tools/lnz.py starts from (lnz.md §4); `XSex::ResetBeforeMixTraits` 0x00461ACF.. stores the same.
- PaintBallInfo::Update (render).
- Not checked against the running game.
