# Fudger and ScriptSprite::UpdateFudgers (tools/fudger.py)

A transcription of `Fudger` (0x00443E70..0x00444B24, 0xB8 bytes) and of the ScriptSprite code that
owns 59 of them at `ScriptSprite+0x1E0` (stride 0xB8): InitScriptSprite's set-up, UpdateFudgers
0x00460A60, the frame-end offset fudgers, UpdateRequestedFudgerList and the SCP fudger verbs, the
head / eye / swing / align callers. Every formula was read in the disassembly; the Ghidra
decompile was only a reading aid.

`python tools/fudger.py` runs the self-test: the scripted single-fudger sequences (aim, wrap,
drift, decay, swing, align, suspend / resume / reset), the pet's initial state, a breed
EyesNormal + lookAtLocation + 8 UpdateFudgers ticks with MSVCRT `rand()` seed 1, and the rand()
draw counts. `--emu` also runs the same sequences through the real code under Unicorn
(tools/emu.py) and compares every Fudger field (doubles bit for bit) after every call: 159 calls,
0 mismatches. It also runs UpdateFudgers 0x00460A60 itself on a fake ScriptSprite (XBallz, Linez
and MorphAddedBallz stubbed) for 2 modes x 12 ticks: 59 fudgers + 23 BallState fields + the
MorphAddedBallz calls, 0 mismatches. A deliberately perturbed transcription does mismatch, so the
check has teeth.

## Fudger layout (ctor 0x00443E70)

| off | field | ctor |
|---|---|---|
| +0x00 | fudge mode: 0 linear, 1 angle (diff by MinDiffAngle, value normalised), 2 angle (plain diff, normalised) | 0 |
| +0x04 | byte now: the next InternalUpdate returns target once | 0 |
| +0x08 | state: 0 idle, 1 suspended, 2 aim, 3 drift, 4 align, 5 decay, 6 swing, 7 swing (bool set) | 0 |
| +0x0C | saved state (Suspend / Resume) | 0 |
| +0x10 | target | 0 |
| +0x14 / +0x18 | lo / hi limits | 0x80000000 / 0x7FFFFFFE |
| +0x1C | prev value (set by InternalUpdate, never read here) | 0 |
| +0x20 | value | 0 |
| +0x24 | never written (uninitialised) | - |
| +0x28 | double vel | 0 |
| +0x30 | default target (0x7FFFFFFF = none) | 0x7FFFFFFF |
| +0x34 | byte aim_off: Aim passes the input through | 0 |
| +0x38 / +0x40 | double accel / default | 0 |
| +0x48 / +0x50 | double maxvel / default | 0 |
| +0x58 / +0x60 | double friction (vel multiplier per tick) / default | 0 |
| +0x68 | steps (accel = maxvel / steps) | 0 |
| +0x6C | stop_steps | -1 |
| +0x70 | byte has_defaults (written only) | 0 |
| +0x74 | drift (drift / decay offset) | 0 |
| +0x78 / +0x7C | align target / byte armed | 0 |
| +0x80 / +0x84 | align n / i | 0 |
| +0x88 / +0x90 | double align accumulator / step | 0 |
| +0x98 | decay (int decel per tick) | 0 |
| +0x9C | swing_prev (previous swing target) | 0 |
| +0xA0 | double swing_vel | 0 |
| +0xA8 | swing_len | 0x93 |
| +0xB0 | double swing_damp | 0.2 (0x00599180) |

## Methods

- `InitFudger` 0x00443F40(name, mode): stores the mode only; the name is dropped.
- `SetFudgerNow` 0x00443F50(v): state 0, now = 1, target = value = v.
- `SetLowerLim` / `SetUpperLim` 0x00443F70 / 0x00443F80. `Suspend` 0x00443F90 (unless already 1:
  saved = state, state = 1). `Resume` 0x00443FB0 (state 1 → saved).
- `Reset` 0x00443FC0: maxvel / accel / friction = defaults; default target none → state 0, else
  target = default (normalised for fm 1/2), state 2. Leaves now, vel and value alone.
- `SetAimTarget` 0x00444020(t): target = t (normalised for fm 1/2), state 2.
- `SetDefaultAimRate` 0x00444050(rate, steps, friction%, stopSteps): negative steps / friction /
  stopSteps keep the current value; friction = f * 0.01; maxvel = rate * 0.01; accel = maxvel /
  steps (fdiv), 1.0 when < 1 or NaN; copies all three to the defaults.
- `SetAimRate` 0x004440D0(rate): maxvel and accel as above; the defaults are kept.
- `SetDriftTarget` 0x00444110(d): state 3, drift = d.
- `SetupAlign` 0x00444130(t) arms; `AlignOverStepsGo` 0x00444140(n) acts only when armed:
  d = value − target for fm 0/2 but MinDiffAngle(value, target) = target − value for fm 1
  (**BUG**: opposite signs, so fm 0 aligns move *away*; the self-test shows 10 → 13 16 20);
  step = d / n (fidiv: n = 0 gives inf / NaN), state 4.
- `DecayToTarget` 0x004441C0(unused, v, decel): state 5, vel = v, decay = decel.
- `SetSwingTarget` 0x004441E0(target, bool, len, damp): swing_prev = old target; state 6 + bool;
  len = max(5, len) (0x00599188); damp = max(0.001, damp) (0x00599190, a NaN damp is kept);
  when the state changes, swing_vel = 0 and swing_prev = the new target.

### Per tick: InternalUpdate 0x004448E0(in)

prev = value. If now: now = 0, value = target. Else, jump table 0x00444B04 on the state
(unsigned; > 7 leaves value alone): 0/1 value = in; 2 Aim; 3 Drift; 4 Align; 5 Decay; 6 / 7
Swing. Then value = clamp(value, lo, hi). Returns value. Align and Decay are inlined copies of
DoFudgeModeAlign / DoFudgeModeDecay.

- **Aim** 0x00444280: aim_off → value = in (no clamp in Aim, the caller's clamp still applies).
  diff = MinDiffAngle(in, T) (fm 1), T − in (fm 0/2), else 0. Stop distance: if vel ≠ 0, simulate
  braking (s += w; w −= a·sign(vel)) until w changes sign, at most 10000 passes, then
  stop = s / (stop_steps + 1) (fdiv; **BUG**: stop_steps −1 = never initialised gives 0/0 or ±inf).
  Snap: when |vel| ≤ accel and in + vel − a ≤ T ≤ in + a + vel (unwrapped, fm 1 too): value = T,
  vel = 0. Otherwise accelerate (acc = ±a by the sign of diff; vel += acc) or decelerate
  (vel −= ±a by the sign of vel). The choice: in > T → accel iff in + stop > T; in < T → accel iff
  in + stop < T (NaN: accel); equal → as in > T. Then vel is clamped to ±maxvel and
  value = round(in + vel). Tail, for both: vel *= friction; normalise for fm 1/2; value ≤ lo →
  value = lo, vel = 0; value ≥ hi → value = hi, vel = 0.
- **Drift** 0x00444600: value = drift + in (normalised for fm 1/2).
- **Align** 0x00444630: a0 = ftol(acc); acc += step; value = in + ftol(acc) − a0 (normalised);
  ++i ≥ n → state 0. With feedback (in = the previous output), this walks d over n ticks.
- **Decay** 0x004446A0: r = round(in + vel) (normalised); vel += decay·(−sign(vel)) (int step);
  vel changing sign → state 0; value = drift + r.
- **Swing** 0x004447B0 (the bool argument is unused): L = len, d = target − swing_prev,
  θ = in·2π/256; d ≠ 0 → θ = atan2(sin θ·L + d, cos θ·L); dv = −sin θ·10/L − damp·svel;
  value = round((dv/2 + svel + θ)·256/2π); svel += dv. A damped pendulum whose pivot is moved
  by d each call (UpdateSwing re-targets every frame).

round() is the inlined half-away-from-zero pattern: x > 0: i = ftol(x), x − i < 0.5 ? i : i + 1;
x = 0: 0; x < 0 or NaN: i = ftol(x), i − x < 0.5 ? i : i − 1 (NaN → 0). ftol truncates; NaN and
out-of-range give 0 (low dword of the integer indefinite).

## The 59 fudgers (InitScriptSprite 0x00457710, 0x004578A5..0x00457E52)

All rates are SetDefaultAimRate(rate, steps, friction%, stop). "def" is the default target that
Reset aims at. "in" is what UpdateFudgers feeds (BallState = ScriptSprite+0x31B8).

| # | off | name | fm | rate | def | limits | in |
|---|---|---|---|---|---|---|---|
| 0 | 0x1E0 | rotation | 1 | 1000,3,90,0 | none | - | +0x40 (aim_off = 1) |
| 1 | 0x298 | roll | 1 | 1000,3,90,0 | 0 | −70..70 (**BUG**, meant for rotation) | +0x48 |
| 2 | 0x350 | tilt | 1 | 1000,3,90,0 | 0 | −70..70 | +0x44 |
| 3 | 0x408 | head rotation | 2 | 1000,3,90,0 | 0 | −80..80 | +0x54 (mode 0) |
| 4 | 0x4C0 | head tilt | 1 | 1000,3,90,0 | 0 | −75..75 | +0x58 (mode 0) |
| 5 | 0x578 | head cock | 1 | 1000,3,90,0 | 0 | −70..70 | +0x5C (mode 0) |
| 6 | 0x630 | rEyelid height | 0 | 5000,3,90,0 | 30 | - | +0x70 (mode 0) |
| 7 | 0x6E8 | lEyelid height | 0 | 5000,3,90,0 | 30 | - | +0x74 (mode 0) |
| 8 | 0x7A0 | rEyelid tilt | 0 | 1000,3,90,0 | 0 | - | +0x64 (mode 0) |
| 9 | 0x858 | lEyelid tilt | 0 | 1000,3,90,0 (+ XTrans/YTrans' inits) | 0 | - | +0x60 (mode 0) |
| 10 | 0x910 | eyeTargetX | 0 | 1000,1,90,0 | 0 | - | +0x80 (mode 0) |
| 11 | 0x9C8 | eyeTargetY | 0 | 1000,1,90,0 | 0 | - | +0x84 (mode 0) |
| 12 | 0xA80 | XTrans | ctor (**BUG**, never initialised) | - | none | - | frame-end rect dx, input 0 |
| 13 | 0xB38 | YTrans | ctor (**BUG**) | - | none | - | frame-end rect dy, input 0 |
| 14..16 | 0xBF0.. | sizeDiff14..16 | 0 | 1000,3,90,0 | 0 | - | +0x08/+0x0C/+0x10 (mode 0 or 2) |
| 17 | 0xE18 | sizeDiff17 | 0 | 1000,3,90,0 | 0 | - | +0x3C − Linez[0x11900], output + Linez[0x11900] |
| 18 | 0xED0 | sizeDiff18 | 0 | 1000,3,90,0 | 0 | - | +0x14 − Linez[0x118FC], output + Linez[0x118FC] |
| 19 | 0xF88 | sizeDiff19 | 0 | 1000,3,90,0 | 0 | - | +0x6C right eye size (mode 0) |
| 20 | 0x1040 | sizeDiff20 | 0 | 1000,3,90,0 | 0 | - | +0x68 left eye size (mode 0) |
| 21..29 | 0x10F8..0x16B8 | (never initialised, never used) | - | - | - | - | - |
| 30 | 0x1770 | Body Extend | 0 | 1000,3,90,0 | 0 | - | not applied |
| 31 | 0x1828 | Front Leg Extend | 0 | 1000,3,90,0 | 0 | - | +0x1C (mode 0) |
| 32..38 | 0x18E0..0x1D30 | hind Leg Extend, Face Extend, Head Enlarge, Head Enlarge Balance, Ear Extend, Foot Enlarge, Foot Enlarge Balance | 0 | 1000,3,90,0 | 0 | - | not applied |
| 39 | 0x1DE8 | PreRotation | 1 | 1000,3,90,0 | 0 | - | +0xA4 (mode 2) |
| 40 | 0x1EA0 | PreRoll | 1 | 1000,3,90,0 | 0 | - | +0xAC (mode 2) |
| 41 | 0x1F58 | PreTilt | 1 | 1000,3,90,0 | 0 | - | +0xA8 (mode 2) |
| 42 | 0x2010 | addBallz42 | 0 | 1000,3,90,0 | 0 | - | not applied |
| 43..57 | 0x20C8..0x2AD8 | addBallz43..57 | 0 | 1000,3,90,0 | 0 | - | MorphAddedBallz group 1..15 (mode 0) |
| 58 | 0x2B90 | Morph | 0 | none | none | - | its own value, output dropped (mode 0) |

The init order: rotation, roll, tilt, PreRotation, PreRoll, PreTilt, head rotation / tilt /
cock, the eyelids, eye targets, then "XTrans" and "YTrans" (**BUG**: `edi` still points at 0x858,
so lEyelid tilt is initialised three times: rates 1000, 4000, 1000; the real 0xA80 / 0xB38 keep
the ctor defaults: no rates, stop_steps −1, no default target), the extends, Morph, the limits
(**BUG**: `ebp` = 0x298, so roll gets the −70..70 meant for rotation), the sizeDiff14..20 loop, the
addBallz42..57 loop, then `Reset` on all 59 and vslot 0x88 ResetParams 0x00459900 (SetEyesTarget
(null) and Reset on all 59 again). No rand(). After it: rotation, 12, 13, 21..29 and Morph are
idle; everything with a default target aims at it (state 2).

PetSprite::InitPetSprite 0x0054CF90 calls `InitScriptSprite(path, linez, ..., 0x4BEC, mode 0)`
(cat 0x0054D0E5 and dog 0x0054D0C6 both push 0 → `[0x2D5C]` = 0 for pets; ToySprite3D pushes 2 at 0x005687D9), then:
SetFudgerNow(sizeDiff18, bs+0x14), SetFudgerNow(sizeDiff17, bs+0x3C); roll / tilt
SetDefaultAimRate(2000, 2, 90, 4); head rotation / tilt (2000, 2, 90, 0); addBallz43
SetFudgerNow(100); vslot 0x8E8 (LoadLinezFileStuff) → 0x8EC UpdateLinezFileStuff 0x0051AA30: sizeDiff18 / 17
SetFudgerNow(−growth) (growth = ftol(2·(juvenile age − age)) while young, else 0); head rotation
limits = LNZ [Head Rotation Limits], head tilt = [Head Tilt Limits]; last LoadScripts (0x0054D662)
→ ResetParams 0x00459900: addBallz43's 100 is gone again, add group 1 stays out (seen in the running game). `make_fudgers('pet', ...)` replays this.

## UpdateFudgers 0x00460A60 (vslot 0x124, not overridden by PetSprite)

Called at frame end 0x00460262 after the tracked-sprite Set*Target, UpdateSwing (vslot 0x128 when
`[0x3364]`) and the layers; the heading `[0x32DC]` is computed after it. Each step:
`f.value = in; out = (state ≠ 0 || now) ? InternalUpdate(in) : in; field = out`. Order:
rotation, roll, tilt; sizeDiff17 (ball scale, Linez offset), sizeDiff18 (pet scale); mode 2:
PreRotation, PreRoll, PreTilt; mode 0 or 2: sizeDiff14..16; mode 0: head rotation / tilt / cock,
lEyelid tilt (+0x60), rEyelid tilt (+0x64), lEyelid height (+0x74), rEyelid height (+0x70), eye
target X / Y, Front Leg Extend (+0x1C), Morph (own value), eye sizes (+0x6C, +0x68), then
k = 0..14: m = XBallz[0x98C + 4k]; if m ≠ addBallz(43+k).target and m ≠ −1: value = m,
v = active ? InternalUpdate(m) : m, XBallz::MorphAddedBallz(1 + k, v, 0).

Never written: +0x20 (hind leg), +0x78, +0xB0. Fudgers 21..30, 32..38, 42 are never applied.

Frame end 0x00460346 (after ProcessAlignRequest): YTrans then XTrans fed 0; rect top / bottom +=
dy, left / right += dx (`move_rect_offsets`). They only move after a throw request (drift + decay).

## rand() draws

None in Fudger or UpdateFudgers. The callers that draw: breed EyesNormal overrides (vslot 0x3BC;
e.g. Calico.cat 0x100013C0, all breeds but Siamese / Chihuahua / Scottie): 4 rand2 draws (lEyelid
height rand2(20,50), rEyelid height rand2(20,50), lEyelid tilt rand2(5,25), rEyelid tilt
rand2(5,25)); CharacterSprite::LookAtRandomPoint 0x00530540: 2; the VM's lookAtRandomPt(Eyes): 2
(already drawn in tools/scriptvm.py); ToySprite3D::RunUpdate's roll drift: 2 (not transcribed).
The base CharacterSprite::EyesNormal 0x005306E0 draws nothing.

## SCP verb events (tools/scriptvm.py) → `apply_verb`

FudgerType first, through UpdateRequestedFudgerList 0x0045BF40 (59 pointers at `[0x2C48]`, cleared
first): t < 59 → [t]; 59 → eyelid heights (6, 7); 60 → eyelid tilts (8, 9); 61 → eye sizes
(19, 20); 72 → all; 62..71 → none (byte table 0x0045C020, jump table 0x0045C00C).

| event | handler | call |
|---|---|---|
| setFudgerTarget f x | 0x0045EA83 | SetAimTarget(x) |
| setFudgerNow f x | 0x0045EB0B | SetFudgerNow(x) |
| setFudgerDrift f x | 0x0045EB93 | SetDriftTarget(x) |
| setFudgerRate f x | 0x0045EC1B | SetAimRate(x) |
| stopFudging f | 0x0045ECA3 | state = 0 (now kept) |
| resetFudger f | 0x0045ECF6 | Reset |
| suspendFudging / resumeFudging f | 0x0045ED49 / 0x0045ED9C | Suspend / Resume |
| disableFudgeAim / enableFudgeAim f | 0x0045EDEF / 0x0045EE41 | aim_off = 1 / 0 |
| setFudgeAimDefaults f a b c d | 0x0045EE93 | SetDefaultAimRate(a, b, c, d) |
| alignFudgeBallToPtSetup f t | 0x0045F801 | [0x2DC8] = −12, [0x2DC5] = 1, SetupAlign(t) (t is the align target) |
| fudgers.resetAll | ResetParams 0x00459900 | Reset all 59 |
| fudger.reset 0x1828 | PetSprite::ResetStack 0x0051C900 | Reset Front Leg Extend |
| fudger.setAimTarget 0x408 x | lookAtUser upkeep | head rotation SetAimTarget(x) |
| setEyesTarget pt / resetHeadEyes / resetEyes | 0x0045B740 / 0x004592C0 / 0x004592F0 | ctx |
| lookAtLocation(RandomPt) x y | | SetHeadTarget(pt, 0), untrack |
| lookAtLocation(RandomPt)Eyes x y | | SetEyesTarget(pt), untrack |
| lookAtSprite(Eyes) s | | track s, [0x3034] = eyes |
| lookAtUser | 0x0045F2C6 | head rotation aim −bs.rot, head tilt aim 0, [0x3240] = 2 |
| lookFoward / lookFowardEyes | | SetHeadTarget(null, 0) / SetEyesTarget(null) |
| trackSprite s kind | frame end | eyes → SetEyesTarget(pt), else SetHeadTarget(pt, side) |
| updateSwing s | 0x0045D660 | roll SetSwingTarget(−x, [0x2D38], len, damp), tilt (−y / XBallz[0x9A1C], [0x2D39]) |
| enableSwing s | 0x0045EFC1 | [0x2D3A] → len = draw height / 2 |
| initializeAlignRequest | 0x0045C320 | AlignOverStepsGo(n) on all 59 when n > 0 |

The head / eye callers (`FudgerSprite`): SetEyesTarget 0x0045B740, SetHeadTarget 0x0045B850,
SetTargetLocation 0x0045B610, SetHeadTracking 0x0045C5C0, SetXYZRotation 0x0045A0E0,
InitializeThrowRequest 0x0045C030 (fudger part), CharacterSprite ResetEyelids / LookAtRandomPoint
/ LookAtUser / LookForward / Eyes* 0x005304D0..0x00530820 (EyesNormal 20/10, Closed 100, WideOpen
0, Sad 30/40, Mean 30/−40, Pleased 65/20, Tired 70/10: heights then tilts, left then right).
LookAtUser / LookForward / LookAtRandomPoint first call SetHeadTracking(0, null, 0, 2500, 0).

SetHeadTarget: fx, fy = float32(neck ball offset − pt), negated when `[0x3048]`; eye targets
trunc(fx / −10), trunc(fy / −10); fx = fy = 0 → rot = tilt = 0 with no heading term; else
θ = atan2(fy, fx), e = 6·(ftol(hypot) / acuteness `[0x303C]`) clamped ±64, rot = ftol(cos θ·e),
tilt = ftol(sin θ·e); mode `[0x3044]` 1: side < 0 (or side 0 and |heading| > 0x40) →
N(0x80 − heading − rot), else N(rot − heading); other modes: rot −= heading. Mode 0 only: rot > hi
and > 130 with N(hi − heading) < −64 → hi; rot < hi and < −130 with N(lo − heading) > 64 → lo.

## Which fudgers matter for a pet (`[0x2D5C]` = 0)

rotation (idle with aim_off unless enableFudgeAim / SetXYZRotation), roll and tilt (swing,
throw align, script targets), head rotation / tilt / cock (head tracking, lookAtUser), the four
lid fudgers (Eyes* presets, breed EyesNormal), eye target X / Y, sizeDiff14..16 / 17 / 18
(scales: growth), 19 / 20 (eye sizes), Front Leg Extend, addBallz43..57 (morph), XTrans / YTrans
(throw only). The Pre* fudgers are toys only (mode 2).

## PORT / TBD

- fsin / fcos / fpatan are the x87's own, bit for bit (tools/x87.py = faithful/x87.js, checked against the CPU by
  tools/x87_check.py). The Unicorn check runs them through the host CRT libm, which can differ in the last bit.
- PORT: UpdateRequestedFudgerList with a negative FudgerType writes before the array in the exe
  (here: no fudger); SetHeadTarget with acuteness 0 raises #DE in the exe.
- The frame count n: InitializeAlignRequest 0x0045C320 counts it itself (frames up to the next
  alignBallToPtStop / actionDone / actionStart; rand2 frames draw), see tools/alignreq.py.
- TBD: InitializeThrowRequest's vx / vy (mouse deltas ×0.4, clamped ±125, g_ShlGlobals+0x2F8..
  0x30C) and the [0x3038] decel; MouseSprite::InitMouseSprite and ToySprite3D's fudger set-up
  (limits ±128, RunUpdate's 2-draw roll drift) are not transcribed.
- TBD: ProcessAlignRequest (the non-fudger part of alignBallToPt*).
- Not checked dynamically: the look / head callers (they need GetBallOffset / GetDrawPoint);
  their Fudger calls are checked through the methods.

## Doc errors found

- ../ballz_geometry.md §BallState: the names come from InitScriptSprite 0x00457710, not the
  ctor; "sizeDiff0..2" are sizeDiff14..16; "sizeDiff6 0x1040 / sizeDiff5 0xF88" are sizeDiff20 /
  sizeDiff19; +0x20 (hind leg), +0x78 and +0xB0 are not fed by any fudger; head / eye / lid /
  eye-size / front-leg / morph fudgers run only when `[0x2D5C]` = 0, sizeDiff14..16 when 0 or 2;
  the −70..70 limits are on roll, not rotation.
- ../scp.md §verbs: "the 59 fudgers at [0x2c48]": the fudgers are at +0x1E0; `[0x2C48]` is the
  59-pointer request list UpdateRequestedFudgerList fills.
- ../pet_sprite.md: the scale fudgers are not always 0: InitPetSprite's UpdateLinezFileStuff
  sets them (SetFudgerNow) to −growth for young pets, applied once through the now flag; the
  frame-end offset order is YTrans then XTrans; the offset fudgers are never initialised (BUG) and
  only move after a throw request.
