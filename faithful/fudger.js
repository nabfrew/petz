// Fudger (Petz 4.exe 0x00443E70..0x00444B24) and ScriptSprite::UpdateFudgers 0x00460A60: A Fudger is a 0xB8-byte per-channel smoother: every frame end ScriptSprite::UpdateFudgers feeds it
// one BallState field (rotation, head angles, eyelids, eye target, scales, ...) and writes back what
// InternalUpdate returns. A ScriptSprite holds 59 of them at +0x1E0 (stride 0xB8); the scripts'
// fudger verbs (setFudgerTarget, setFudgerRate, ...) and the look / eye / head code steer them.
//
// x87 control word 0x027F (53-bit precision): + - * / are JS doubles. fsin / fcos /
// fpatan are the x87's (x87.js). Integers are int32
// (`| 0`), never -0. Bugs of the original are kept (BUG lines).
//
// Ball state: updateFudgers() takes either an object / Map keyed by BallState byte offset (numbers)
// or a pose.js ballState() object (keys in BS_FIELDS; 'lid_tilt' and 'eye_target' are added
// when missing).
import * as X87 from './x87.js';

// ------------------------------------------------------------------------------------------------
// integer / x87 helpers

export const s32 = (x) => x | 0;

// C int division (idiv): truncates toward zero. b == 0 raises (#DE in the exe).
export function tdiv(a, b) {
  if (b === 0) throw new RangeError('integer division by zero');
  const q = Math.trunc(Math.abs(a) / Math.abs(b));
  return ((a < 0) === (b < 0) ? q : -q) | 0;
}

// MSVCRT _ftol 0x00585200 (thunk): fistp qword with truncation, low dword.
// NaN / out of int64 range -> integer indefinite 0x8000000000000000 -> 0.
export function ftol(x) {
  if (x !== x || x >= 9.223372036854775808e18 || x < -9.223372036854775808e18) return 0;
  return Math.trunc(x) | 0;
}

export const gt = (a, b) => a > b;              // fcom a,b; test ah,0x41; je  -> ordered a > b
export const ltUn = (a, b) => !(a >= b);        // fcom a,b; test ah,1; jne    -> a < b or unordered
export const eqUn = (a, b) => !(a < b || a > b); // fcom a,b; test ah,0x40; jne -> a == b or unordered

// x87 fdiv with masked exceptions: x/0 -> +-inf, 0/0 -> NaN (IEEE division does exactly that)
export const fdiv = (a, b) => a / b;

// The inlined round-half-away-from-zero pattern (DoFudgeModeAim 0x0044449E, Decay, Swing,
// SetTargetLocation): x > 0: i = ftol(x), x - i < 0.5 ? i : i + 1; x == 0: 0;
// x < 0 or NaN: i = ftol(x), i - x < 0.5 (or NaN) ? i : i - 1.
export function rnd(x) {
  if (gt(x, 0.0)) {
    const i = ftol(x);
    return ltUn(x - i, 0.5) ? i : (i + 1) | 0;
  }
  if (!ltUn(x, 0.0)) return 0;
  const i = ftol(x);
  return ltUn(i - x, 0.5) ? i : (i - 1) | 0;
}

// NormalizeAngleFunc 0x0046BC80: wrap a 256-unit angle into [-128, 128].
export function normAngle(a) {
  a |= 0;
  if (a < -128) a = (a + ((127 - a) >>> 8) * 256) | 0;
  if (a > 128) a = (a - ((a + 127) >>> 8) * 256) | 0;
  return a;
}

// MinDiffAngle 0x0046BC50(a, b): b - a wrapped to (-?, 128].
export function minDiffAngle(a, b) {
  a |= 0; b |= 0;
  let e = b;
  if (b < a) e = (((a - b + 255) >>> 8) * 256 + b) | 0;
  let r = (e - a) | 0;
  if (r > 128) r = (r - 256) | 0;
  return r;
}

// rand2 0x0046C0E0: hi - lo <= 0 returns lo without drawing; else lo + (rand() >> 2) % (hi - lo + 1).
export function rand2(rng, lo, hi) {
  if (hi - lo <= 0) return lo;
  return lo + ((rng.rand() >> 2) % (hi - lo + 1));
}

// C % (idiv remainder: sign of the dividend)
export const cmod = (a, b) => (a % b) + 0;

export const TWO_PI = 6.283185307179586;               // 0x00599178 (also 0x00599578 -> g_TwoPi 0x00640AB0)
export const K_RAD_TO_ANGLE = 256.0 / TWO_PI;          // 0x0063D5B8, static init 0x00444BE0 (fdiv)
export const K_ANGLE_TO_RAD = TWO_PI * (1.0 / 256.0);  // 0x0063D5C8, static init 0x00444C00
export const NO_TARGET = 0x7FFFFFFF;                   // +0x30 "no default target"

// Fudger::state (+0x08)
export const IDLE = 0, SUSPENDED = 1, AIM = 2, DRIFT = 3, ALIGN = 4, DECAY = 5, SWING = 6, SWING_B = 7;
export const STATE_NAMES = ['idle', 'suspended', 'aim', 'drift', 'align', 'decay', 'swing', 'swingB'];

// ------------------------------------------------------------------------------------------------
// Fudger

// [offset, attr, kind] with kind 'i' int32, 'B' byte, 'd' double
export const LAYOUT = [
  [0x00, 'fudgeMode', 'i'], [0x04, 'now', 'B'], [0x08, 'state', 'i'], [0x0C, 'savedState', 'i'],
  [0x10, 'target', 'i'], [0x14, 'lo', 'i'], [0x18, 'hi', 'i'], [0x1C, 'prev', 'i'],
  [0x20, 'value', 'i'], [0x24, 'f24', 'i'], [0x28, 'vel', 'd'], [0x30, 'defTarget', 'i'],
  [0x34, 'aimOff', 'B'], [0x38, 'accel', 'd'], [0x40, 'defAccel', 'd'], [0x48, 'maxvel', 'd'],
  [0x50, 'defMaxvel', 'd'], [0x58, 'friction', 'd'], [0x60, 'defFriction', 'd'],
  [0x68, 'steps', 'i'], [0x6C, 'stopSteps', 'i'], [0x70, 'hasDefaults', 'B'], [0x74, 'drift', 'i'],
  [0x78, 'alignTarget', 'i'], [0x7C, 'alignArmed', 'B'], [0x80, 'alignN', 'i'],
  [0x84, 'alignI', 'i'], [0x88, 'alignAcc', 'd'], [0x90, 'alignStep', 'd'], [0x98, 'decay', 'i'],
  [0x9C, 'swingPrev', 'i'], [0xA0, 'swingVel', 'd'], [0xA8, 'swingLen', 'i'], [0xB0, 'swingDamp', 'd'],
];
export const FUDGER_SIZE = 0xB8;

const hex64 = (dv, off) => dv.getBigUint64(off, true).toString(16).padStart(16, '0');

// One Fudger (0xB8 bytes). +0x24 is never written by
// the exe (kept as f24 for byte round trips).
export class Fudger {
  // Fudger::Fudger 0x00443E70
  constructor() {
    this.fudgeMode = 0;          // +0x00 0 linear, 1 angle (MinDiffAngle), 2 angle (plain diff)
    this.now = 0;                // +0x04 byte: next InternalUpdate returns target
    this.state = IDLE;           // +0x08
    this.savedState = 0;         // +0x0C Suspend/Resume
    this.target = 0;             // +0x10
    this.lo = -0x80000000;       // +0x14
    this.hi = 0x7FFFFFFE;        // +0x18
    this.prev = 0;               // +0x1C value before the last InternalUpdate
    this.value = 0;              // +0x20
    this.f24 = 0;                // +0x24 uninitialised in the exe
    this.vel = 0.0;              // +0x28 double
    this.defTarget = NO_TARGET;  // +0x30
    this.aimOff = 0;             // +0x34 byte: Aim passes the input through
    this.accel = 0.0;            // +0x38
    this.defAccel = 0.0;         // +0x40
    this.maxvel = 0.0;           // +0x48
    this.defMaxvel = 0.0;        // +0x50
    this.friction = 0.0;         // +0x58 (velocity multiplier per tick)
    this.defFriction = 0.0;      // +0x60
    this.steps = 0;              // +0x68
    this.stopSteps = -1;         // +0x6C
    this.hasDefaults = 0;        // +0x70 byte (written, never read here)
    this.drift = 0;              // +0x74
    this.alignTarget = 0;        // +0x78
    this.alignArmed = 0;         // +0x7C byte
    this.alignN = 0;             // +0x80
    this.alignI = 0;             // +0x84
    this.alignAcc = 0.0;         // +0x88
    this.alignStep = 0.0;        // +0x90
    this.decay = 0;              // +0x98
    this.swingPrev = 0;          // +0x9C
    this.swingVel = 0.0;         // +0xA0
    this.swingLen = 0x93;        // +0xA8
    this.swingDamp = 0.2;        // +0xB0 (0x00599180)
    this.name = '';              // not stored by the exe (InitFudger ignores it)
  }

  // -------------------------------------------------------------- serialisation (emu checks)
  toBytes() {
    const b = new Uint8Array(FUDGER_SIZE);
    const dv = new DataView(b.buffer);
    for (const [off, k, c] of LAYOUT) {
      const v = this[k];
      if (c === 'i') dv.setUint32(off, v >>> 0, true);
      else if (c === 'B') b[off] = v & 0xFF;
      else dv.setFloat64(off, v, true);
    }
    return b;
  }

  static fromBytes(b, name = '') {
    const f = new Fudger();
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (const [off, k, c] of LAYOUT) {
      if (c === 'i') f[k] = dv.getInt32(off, true);
      else if (c === 'B') f[k] = b[off];
      else f[k] = dv.getFloat64(off, true);
    }
    f.name = name;
    return f;
  }

  // Comparable field list (doubles as 16-hex-digit bit patterns, so -0.0 compares exactly; ints as
  // u32 / byte)
  fields() {
    const dv = new DataView(new ArrayBuffer(8));
    return LAYOUT.map(([, k, c]) => {
      const v = this[k];
      if (c === 'd') { dv.setFloat64(0, v, true); return hex64(dv, 0); }
      return c === 'i' ? v >>> 0 : v & 0xFF;
    });
  }

  toString() {
    const st = this.state >= 0 && this.state < 8 ? STATE_NAMES[this.state] : this.state;
    return `<Fudger ${this.name} fm${this.fudgeMode} ${st} v=${this.value} T=${this.target} vel=${this.vel}>`;
  }

  // -------------------------------------------------------------- setup
  _normIfAngle(v) { return this.fudgeMode === 1 || this.fudgeMode === 2 ? normAngle(v) : v; }

  // Fudger::InitFudger 0x00443F40(char const *, FudgeMode): stores only the mode.
  initFudger(name, fudgeMode) {
    this.name = name;
    this.fudgeMode = fudgeMode | 0;
  }

  // Fudger::SetFudgerNow 0x00443F50: state idle, now flag, target = value = v.
  setFudgerNow(v) {
    this.state = IDLE;
    this.now = 1;
    this.target = v | 0;
    this.value = v | 0;
  }

  setLowerLim(v) { this.lo = v | 0; }      // Fudger::SetLowerLim 0x00443F70
  setUpperLim(v) { this.hi = v | 0; }      // Fudger::SetUpperLim 0x00443F80

  // Fudger::Suspend 0x00443F90
  suspend() {
    if (this.state !== SUSPENDED) {
      this.savedState = this.state;
      this.state = SUSPENDED;
    }
  }

  // Fudger::Resume 0x00443FB0
  resume() {
    if (this.state === SUSPENDED) this.state = this.savedState;
  }

  // Fudger::Reset 0x00443FC0: restore the default rates; aim at the default target (or idle when
  // there is none). now / vel / value are untouched.
  reset() {
    this.maxvel = this.defMaxvel;
    this.accel = this.defAccel;
    this.friction = this.defFriction;
    if (this.defTarget === NO_TARGET) {
      this.state = IDLE;
      return;
    }
    this.target = this.defTarget;
    this.state = AIM;
    this.target = this._normIfAngle(this.target);
  }

  // Fudger::SetAimTarget 0x00444020
  setAimTarget(t) {
    this.target = t | 0;
    this.state = AIM;
    this.target = this._normIfAngle(this.target);
  }

  // Fudger::SetDefaultAimRate 0x00444050(rate, steps, friction%, stopSteps): negative steps /
  // friction / stopSteps keep the current value. maxvel = rate * 0.01; accel = maxvel / steps
  // (fdiv), 1.0 when < 1 or NaN; also the defaults Reset restores.
  setDefaultAimRate(rate, steps, frictionPct, stopSteps) {
    this.hasDefaults = 1;
    if (steps >= 0) this.steps = steps | 0;
    if (frictionPct >= 0) this.friction = frictionPct * 0.01;
    if (stopSteps >= 0) this.stopSteps = stopSteps | 0;
    const m = rate * 0.01;
    this.maxvel = m;
    const a = fdiv(m, this.steps);
    this.accel = ltUn(a, 1.0) ? 1.0 : a;
    this.defMaxvel = m;
    this.defAccel = this.accel;
    this.defFriction = this.friction;
  }

  // Fudger::SetAimRate 0x004440D0: maxvel = rate * 0.01, accel = maxvel / steps (>= 1.0).
  setAimRate(rate) {
    const m = rate * 0.01;
    this.maxvel = m;
    const a = fdiv(m, this.steps);
    this.accel = ltUn(a, 1.0) ? 1.0 : a;
  }

  // Fudger::SetDriftTarget 0x00444110: state drift, value = input + d each tick.
  setDriftTarget(d) {
    this.state = DRIFT;
    this.drift = d | 0;
  }

  // Fudger::SetupAlign 0x00444130: arm AlignOverStepsGo towards t.
  setupAlign(t) {
    this.alignArmed = 1;
    this.alignTarget = t | 0;
  }

  // Fudger::AlignOverStepsGo 0x00444140(n): only when armed. d = value - align_target (fm 0 / 2) but
  // MinDiffAngle(value, align_target) = align_target - value (fm 1)  BUG: the two signs differ; any [ORIG-BUG OB-01]
  // other mode 0. step = d / n (fidiv: n == 0 -> inf / NaN).
  alignOverStepsGo(n) {
    if (!this.alignArmed) return;
    this.alignAcc = 0.0;
    this.alignN = n | 0;
    this.alignArmed = 0;
    this.alignI = 0;
    let d;
    if (this.fudgeMode === 0 || this.fudgeMode === 2) d = (this.value - this.alignTarget) | 0;
    else if (this.fudgeMode === 1) d = minDiffAngle(this.value, this.alignTarget);
    else d = 0;
    this.state = ALIGN;
    this.alignStep = fdiv(d, this.alignN);
  }

  // Fudger::DecayToTarget 0x004441C0(long unused, long v, long decel): state decay, vel = v,
  // decay = decel (the first argument is ignored).
  decayToTarget(unused, v, decel) {
    this.state = DECAY;
    this.decay = decel | 0;
    this.vel = v | 0;
  }

  // Fudger::SetSwingTarget 0x004441E0(long, bool, int, double): state 6 + (flag != 0);
  // swing_len = max(5, length) (0x00599188); swing_damp = max(0.001, damp) (0x00599190, NaN kept);
  // a state change zeroes swing_vel and sets swing_prev = target.
  setSwingTarget(target, flag, length, damp) {
    const old = this.state;
    this.swingPrev = this.target;
    const nw = SWING + (flag ? 1 : 0);
    this.target = target | 0;
    this.state = nw;
    this.swingLen = 5 > (length | 0) ? 5 : length | 0;
    this.swingDamp = gt(0.001, damp) ? 0.001 : damp;
    if (old !== nw) {
      this.swingVel = 0.0;
      this.swingPrev = this.target;
    }
  }

  // -------------------------------------------------------------- per-tick modes
  // Fudger::DoFudgeModeAim 0x00444280: accelerate towards target, decelerate in time to stop on it
  // (stop distance from a simulated decel run / (stop_steps + 1)), clamp speed to maxvel,
  // value = round(inp + vel), vel *= friction, then lo/hi (vel 0 on a limit).
  doFudgeModeAim(inp) {
    inp |= 0;
    if (this.aimOff) {
      this.value = inp;
      return;
    }
    const fm = this.fudgeMode;
    const T = this.target;
    let diff;
    if (fm === 1) diff = minDiffAngle(inp, T);
    else if (fm === 0 || fm === 2) diff = (T - inp) | 0;
    else diff = 0;
    const vel = this.vel;
    const a = this.accel;
    const pos = gt(vel, 0.0);
    let s = 0.0;
    if (!eqUn(vel, 0.0)) {
      let w = vel;
      let n = 0;
      for (;;) {                                           // 0x00444315, at most 10000 passes
        s = s + w;
        w = w + (pos ? -a : a);
        if (gt(w, 0.0) !== pos) break;
        n += 1;
        if (n >= 10000) break;
      }
    }
    const stop = fdiv(s, (this.stopSteps + 1) | 0);        // BUG: stop_steps -1 (never set) -> /0 [ORIG-BUG OB-02]
    const fin = inp, fT = T;
    let snap = false;
    if (!gt(vel, a) && !gt(-a, vel)) {                     // |vel| <= accel: maybe snap onto target
      const x1 = (fin + vel) - a;
      const x2 = (fin + a) + vel;
      if (!gt(x1, fT) && !gt(fT, x2)) snap = true;
      else if (ltUn(x2, fT) || ltUn(fT, x1)) snap = false;
      else snap = true;
    }
    if (snap) {
      this.value = T;
      this.vel = 0.0;
    } else {
      let accel;
      if (inp > T) accel = gt(fin + stop, fT);             // 0x0044443A
      else if (!ltUn(fin + stop, fT)) accel = false;
      else if (inp < T) accel = true;
      else accel = gt(fin + stop, fT);
      let v;
      if (accel) {                                         // 0x004444EA
        const acc = diff > 0 ? a : -a;
        v = acc + this.vel;
      } else {                                             // 0x00444454
        const acc = gt(this.vel, 0.0) ? a : -a;
        v = this.vel - acc;
      }
      this.vel = v;
      if (gt(v, this.maxvel)) this.vel = this.maxvel;
      if (gt(-this.maxvel, this.vel)) this.vel = -this.maxvel;
      this.value = rnd(fin + this.vel);
    }
    this.vel = this.friction * this.vel;                   // 0x004445A4
    this.value = this._normIfAngle(this.value);
    if (this.value <= this.lo) {
      this.vel = 0.0;
      this.value = this.lo;
    }
    if (this.value >= this.hi) {
      this.vel = 0.0;
      this.value = this.hi;
    }
  }

  // Fudger::DoFudgeModeDrift 0x00444600: value = drift + inp.
  doFudgeModeDrift(inp) {
    this.value = this._normIfAngle((this.drift + inp) | 0);
  }

  // Fudger::DoFudgeModeAlign 0x00444630 (inlined in InternalUpdate): value = inp + this tick's
  // integer step of the accumulator; idle after align_n ticks.
  doFudgeModeAlign(inp) {
    const a0 = ftol(this.alignAcc);
    this.alignAcc = this.alignStep + this.alignAcc;
    let v = (inp + ((ftol(this.alignAcc) - a0) | 0)) | 0;
    v = this._normIfAngle(v);
    this.alignI = (this.alignI + 1) | 0;
    if (this.alignI >= this.alignN) this.state = IDLE;
    this.value = v;
  }

  // Fudger::DoFudgeModeDecay 0x004446A0 (inlined): r = round(inp + vel); vel moves towards 0 by
  // decay; idle when vel changes sign; value = drift + r.
  doFudgeModeDecay(inp) {
    const r = this._normIfAngle(rnd((inp | 0) + this.vel));
    const oldPos = gt(this.vel, 0.0);
    const step = oldPos ? -this.decay | 0 : this.decay;
    this.vel = step + this.vel;
    if (gt(this.vel, 0.0) !== oldPos) this.state = IDLE;
    this.value = (this.drift + r) | 0;
  }

  // Fudger::DoFudgeModeSwing 0x004447B0(long, bool): a damped pendulum of length swing_len (the
  // bool is unused). th = inp in radians; if the target moved (d = target - swing_prev != 0):
  // th = atan2(sin th * L + d, cos th * L); then dv = -sin th * 10 / L - damp * svel;
  // value = round((dv/2 + svel + th) in angle units); svel += dv.
  doFudgeModeSwing(inp, flag = 0) {
    const L = this.swingLen;
    const d = (this.target - this.swingPrev) | 0;
    const k = fdiv(10.0, L);
    let th = (inp | 0) * K_ANGLE_TO_RAD;
    if (d !== 0) th = X87.fpatan(X87.sinMul(th, L) + d, X87.cosMul(th, L));   // stays on the FPU stack
    const dv = -X87.sinMul(th, k) - this.swingDamp * this.swingVel;
    const newTh = X87.add(th, dv * 0.5 + this.swingVel);
    this.swingVel = dv + this.swingVel;
    this.value = rnd(newTh * K_RAD_TO_ANGLE);
  }

  // Fudger::InternalUpdate 0x004448E0: prev = value; now flag -> value = target (once); else per
  // state (jump table 0x00444B04); then clamp to [lo, hi]; returns value.
  internalUpdate(inp) {
    inp |= 0;
    this.prev = this.value;
    if (this.now) {
      this.now = 0;
      this.value = this.target;
    } else {
      switch (this.state) {
        case IDLE: case SUSPENDED: this.value = inp; break;
        case AIM: this.doFudgeModeAim(inp); break;
        case DRIFT: this.doFudgeModeDrift(inp); break;
        case ALIGN: this.doFudgeModeAlign(inp); break;
        case DECAY: this.doFudgeModeDecay(inp); break;
        case SWING: this.doFudgeModeSwing(inp, 0); break;
        case SWING_B: this.doFudgeModeSwing(inp, 1); break;
        default: break;                                    // unsigned > 7: value untouched
      }
    }
    if (this.value < this.lo) this.value = this.lo;
    if (this.value > this.hi) this.value = this.hi;
    return this.value;
  }

  // UpdateFudgers' gate: InternalUpdate runs only when state != 0 or the now flag is set.
  active() { return this.state !== IDLE || this.now !== 0; }

  // One UpdateFudgers step for this fudger: value = inp, then InternalUpdate if active.
  feed(inp) {
    this.value = inp | 0;
    return this.active() ? this.internalUpdate(inp) : inp | 0;
  }
}

// ------------------------------------------------------------------------------------------------
// the 59 fudgers of a ScriptSprite (+0x1E0, stride 0xB8)

export const NUM_FUDGERS = 59;
export const FUDGER_BASE = 0x1E0;

export const foff = (i) => FUDGER_BASE + FUDGER_SIZE * i;            // ScriptSprite offset of fudger i
export const fidx = (off) => Math.floor((off - FUDGER_BASE) / FUDGER_SIZE);

export const R1000 = [1000, 3, 90, 0];
// [index, name, fudge mode, SetDefaultAimRate args or null, default target or null,
//  [lo, hi] or null, BallState offset fed by UpdateFudgers / role]
// From ScriptSprite::InitScriptSprite 0x00457710 (0x004578A5..0x00457E52). null rate = never
// initialised (ctor defaults: steps 0, stop -1, friction 0, no default target).
export const FUDGERS = [
  [0, 'rotation', 1, R1000, null, null, 0x40],     // aim_off = 1 ([0x214]); limits meant for it go to roll
  [1, 'roll', 1, R1000, 0, [-70, 70], 0x48],       // BUG: lo/hi via ebp = 0x298 (roll), not rotation [ORIG-BUG OB-03]
  [2, 'tilt', 1, R1000, 0, [-70, 70], 0x44],
  [3, 'head rotation', 2, R1000, 0, [-80, 80], 0x54],
  [4, 'head tilt', 1, R1000, 0, [-75, 75], 0x58],
  [5, 'head cock', 1, R1000, 0, [-70, 70], 0x5C],
  [6, 'rEyelid height', 0, [5000, 3, 90, 0], 30, null, 0x70],
  [7, 'lEyelid height', 0, [5000, 3, 90, 0], 30, null, 0x74],
  [8, 'rEyelid tilt', 0, R1000, 0, null, 0x64],
  [9, 'lEyelid tilt', 0, R1000, 0, null, 0x60],    // also gets XTrans' (4000) and YTrans' init (BUG) [ORIG-BUG OB-04]
  [10, 'eyeTargetX', 0, [1000, 1, 90, 0], 0, null, 0x80],
  [11, 'eyeTargetY', 0, [1000, 1, 90, 0], 0, null, 0x84],
  [12, 'XTrans', 0, null, null, null, 'rect.x'],   // BUG: InitFudger/SetDefaultAimRate hit 0x858 [ORIG-BUG OB-04]
  [13, 'YTrans', 0, null, null, null, 'rect.y'],
  [14, 'sizeDiff14', 0, R1000, 0, null, 0x08],
  [15, 'sizeDiff15', 0, R1000, 0, null, 0x0C],
  [16, 'sizeDiff16', 0, R1000, 0, null, 0x10],
  [17, 'sizeDiff17', 0, R1000, 0, null, '0x3C-Linez[0x11900]'],
  [18, 'sizeDiff18', 0, R1000, 0, null, '0x14-Linez[0x118FC]'],
  [19, 'sizeDiff19', 0, R1000, 0, null, 0x6C],
  [20, 'sizeDiff20', 0, R1000, 0, null, 0x68],
  ...Array.from({ length: 9 }, (_, k) => [21 + k, '', 0, null, null, null, null]),
  [30, 'Body Extend', 0, R1000, 0, null, null],
  [31, 'Front Leg Extend', 0, R1000, 0, null, 0x1C],
  [32, 'hind Leg Extend', 0, R1000, 0, null, null],        // +0x20 is never fed
  [33, 'Face Extend', 0, R1000, 0, null, null],
  [34, 'Head Enlarge', 0, R1000, 0, null, null],
  [35, 'Head Enlarge Balance', 0, R1000, 0, null, null],
  [36, 'Ear Extend', 0, R1000, 0, null, null],
  [37, 'Foot Enlarge', 0, R1000, 0, null, null],
  [38, 'Foot Enlarge Balance', 0, R1000, 0, null, null],
  [39, 'PreRotation', 1, R1000, 0, null, 0xA4],
  [40, 'PreRoll', 1, R1000, 0, null, 0xAC],
  [41, 'PreTilt', 1, R1000, 0, null, 0xA8],
  ...Array.from({ length: 16 }, (_, k) => [42 + k, `addBallz${42 + k}`, 0, R1000, 0, null,
    42 + k > 42 ? `morph${k}` : null]),
  [58, 'Morph', 0, null, null, null, 'self'],      // InitFudger only; input = own value, output dropped
];
if (FUDGERS.length !== NUM_FUDGERS || !FUDGERS.every((e, i) => e[0] === i)) throw new Error('FUDGERS table');

export const F_ROTATION = 0, F_ROLL = 1, F_TILT = 2, F_HEAD_ROT = 3, F_HEAD_TILT = 4, F_HEAD_COCK = 5;
export const F_REYELID_H = 6, F_LEYELID_H = 7, F_REYELID_T = 8, F_LEYELID_T = 9, F_EYE_X = 10, F_EYE_Y = 11;
export const F_XTRANS = 12, F_YTRANS = 13, F_BALL_SCALE = 17, F_PET_SCALE = 18, F_FRONT_LEG = 31, F_MORPH = 58;

// The fudger part of ScriptSprite::InitScriptSprite 0x00457710 (0x004578A5..0x00457E52), in the
// exe's call order (no rand()). Ends with Reset on all 59 (0x00457E44).
export function initScriptSpriteFudgers(F) {
  const ini = (i, name, fm, rate) => {
    F[i].initFudger(name, fm);
    if (rate !== null) F[i].setDefaultAimRate(...rate);
  };
  for (const i of [0, 1, 2, 39, 40, 41, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    const e = FUDGERS[i];
    ini(i, e[1], e[2], e[3]);
    if (i === 0) F[0].aimOff = 1;                                   // [0x214] = 1
    else if (e[4] !== null) F[i].defTarget = e[4];
  }
  ini(9, 'XTrans', 0, [4000, 3, 90, 0]);                            // BUG: edi still = 0x858 (lEyelid tilt) [ORIG-BUG OB-04]
  ini(9, 'YTrans', 0, [1000, 3, 90, 0]);
  F[9].defTarget = 0;
  F[9].name = 'lEyelid tilt';
  for (const i of [31, 30, 32, 33, 34, 35, 36, 37, 38]) {
    const e = FUDGERS[i];
    ini(i, e[1], e[2], e[3]);
    F[i].defTarget = 0;
  }
  F[58].initFudger('Morph', 0);
  for (const [i, lo, hi] of [[1, -70, 70], [2, -70, 70], [3, -80, 80], [4, -75, 75], [5, -70, 70]]) {
    F[i].setLowerLim(lo);
    F[i].setUpperLim(hi);
  }
  for (let k = 14; k < 21; k++) {
    ini(k, `sizeDiff${k}`, 0, R1000);
    F[k].defTarget = 0;
  }
  for (let k = 42; k < 58; k++) {
    ini(k, `addBallz${k}`, 0, R1000);
    F[k].defTarget = 0;
    F[k].value = 0;
    if (F[k].state !== IDLE || F[k].now) F[k].internalUpdate(0);   // never true here
  }
  for (const f of F) f.reset();
  FUDGERS.forEach((e, i) => { if (!F[i].name) F[i].name = e[1] || `fudger${i}`; });
}

// The fudger part of ScriptSprite::ResetParams 0x00459900 (vslot 0x88): SetEyesTarget(null)
// (= eyeTargetX / Y SetAimTarget(0)) then Reset on all 59.
export function resetParams(fudgers) {
  fudgers[F_EYE_X].setAimTarget(0);
  fudgers[F_EYE_Y].setAimTarget(0);
  for (const f of fudgers) f.reset();
}

// The 59 fudgers as a sprite has them after its ctor + init.
// kind 'script': ScriptSprite ctor 0x004566F0 + InitScriptSprite 0x00457710 + ResetParams.
// kind 'pet': then PetSprite::InitPetSprite 0x0054CF90's fudger calls, in order:
//   SetFudgerNow(sizeDiff18, pet.pet_scale)  0x0054D2A7  (bs+0x14 at that time)
//   SetFudgerNow(sizeDiff17, pet.ball_scale) 0x0054D2B9  (bs+0x3C)
//   roll / tilt SetDefaultAimRate(2000, 2, 90, 4); head rotation / head tilt (2000, 2, 90, 0)
//   addBallz43 SetFudgerNow(100)             0x0054D426
//   UpdateLinezFileStuff 0x0051AA30 (vslot 0x8EC): sizeDiff18 / sizeDiff17 SetFudgerNow(-growth)
//     (growth = ftol(2 * (juvenile age - age)) while young, else 0)
//   head rotation lo/hi = LNZ [Head Rotation Limits], head tilt lo/hi = [Head Tilt Limits]
// pet keys (all optional): pet_scale, ball_scale, growth, head_rot_limits,
// head_tilt_limits.
export function makeFudgers(kind = 'script', pet = null) {
  const F = Array.from({ length: NUM_FUDGERS }, () => new Fudger());
  initScriptSpriteFudgers(F);
  resetParams(F);
  if (kind === 'pet') {
    const p = { ...(pet || {}) };
    F[F_PET_SCALE].setFudgerNow(p.pet_scale ?? 0);
    F[F_BALL_SCALE].setFudgerNow(p.ball_scale ?? 0);
    F[F_ROLL].setDefaultAimRate(2000, 2, 90, 4);
    F[F_TILT].setDefaultAimRate(2000, 2, 90, 4);
    F[F_HEAD_ROT].setDefaultAimRate(2000, 2, 90, 0);
    F[F_HEAD_TILT].setDefaultAimRate(2000, 2, 90, 0);
    F[43].setFudgerNow(100);
    F[43].reset();                          // LoadScripts' ResetParams (0x0054D667) comes after it
    const g = p.growth ?? 0;
    F[F_PET_SCALE].setFudgerNow(-g);
    F[F_BALL_SCALE].setFudgerNow(-g);
    if ('head_rot_limits' in p) {
      F[F_HEAD_ROT].setLowerLim(p.head_rot_limits[0]);
      F[F_HEAD_ROT].setUpperLim(p.head_rot_limits[1]);
    }
    if ('head_tilt_limits' in p) {
      F[F_HEAD_TILT].setLowerLim(p.head_tilt_limits[0]);
      F[F_HEAD_TILT].setUpperLim(p.head_tilt_limits[1]);
    }
    resetParams(F);                    // LoadScripts' (0x0054D662): addBallz43's 100 is gone before the first frame
  } else if (kind !== 'script') {
    throw new Error(`makeFudgers: kind ${kind}`);
  }
  return F;
}

// ScriptSprite::UpdateRequestedFudgerList 0x0045BF40(FudgerType): the fudger indices a fudger verb
// acts on ([0x2C48], 59 pointers, cleared first). t < 59: [t] (PORT: a negative t writes before the
// array in the exe; here: nothing); 59 eyelid heights; 60 eyelid tilts; 61 eye sizes
// (sizeDiff19/20); 72 all; 62..71 and > 72: none (byte table 0x0045C020).
export function updateRequestedFudgerList(t) {
  t |= 0;
  if (t < 59) return t >= 0 ? [t] : [];
  if (t === 59) return [6, 7];
  if (t === 60) return [8, 9];
  if (t === 61) return [19, 20];
  if (t === 72) return Array.from({ length: 59 }, (_, i) => i);
  return [];
}

// ------------------------------------------------------------------------------------------------
// BallState access and UpdateFudgers

export const BS_FIELDS = {  // BallState offset -> [ballState key, index or null]
  0x08: ['scale_xyz', 0], 0x0C: ['scale_xyz', 1], 0x10: ['scale_xyz', 2], 0x14: ['pet_scale', null],
  0x1C: ['leg', 0], 0x3C: ['ball_scale', null], 0x40: ['rot', null], 0x44: ['tilt', null],
  0x48: ['roll', null], 0x54: ['head', 0], 0x58: ['head', 1], 0x5C: ['head', 2],
  0x60: ['lid_tilt', 0], 0x64: ['lid_tilt', 1],          // +0x60 lEyelid tilt, +0x64 rEyelid tilt
  0x68: ['eye_size', 1], 0x6C: ['eye_size', 0], 0x70: ['lids', 0], 0x74: ['lids', 1],
  0x80: ['eye_target', 0], 0x84: ['eye_target', 1],
  0xA4: ['pre', 0], 0xA8: ['pre', 1], 0xAC: ['pre', 2],
};

// a Map, an empty object or one with numeric keys is keyed by offset; else by name
export class BS {
  constructor(bs) {
    this.bs = bs;
    if (bs instanceof Map) this.byOff = true;
    else {
      const keys = Object.keys(bs);
      this.byOff = keys.length === 0 || keys.some((k) => /^\d+$/.test(k));
    }
    if (!this.byOff) {
      if (!('lid_tilt' in bs)) bs.lid_tilt = [0, 0];
      if (!('eye_target' in bs)) bs.eye_target = [0, 0];
    }
  }

  get(off) {
    const bs = this.bs;
    if (this.byOff) {
      const v = bs instanceof Map ? bs.get(off) : bs[off];
      return (v ?? 0) | 0;
    }
    const [k, i] = BS_FIELDS[off];
    return (i === null ? bs[k] : bs[k][i]) | 0;
  }

  set(off, v) {
    const bs = this.bs;
    if (this.byOff) {
      if (bs instanceof Map) bs.set(off, v);
      else bs[off] = v;
      return;
    }
    const [k, i] = BS_FIELDS[off];
    if (i === null) bs[k] = v;
    else bs[k][i] = v;
  }
}

// ScriptSprite::UpdateFudgers 0x00460A60 (vslot 0x124, no PetSprite override; called at frame end
// 0x00460262 after trackSprite / UpdateSwing / layers, before heading [0x32DC] is computed).
// Every step: f.value = input; out = InternalUpdate(input) if state != 0 or now else input.
// spriteFields: mode = [0x2D5C] (InitScriptSprite mode: 0 pet, 2 ToySprite3D),
//   linez118fc / linez11900 = Linez default scales ([[[+0x3080]+0xC]+0x184]+0x118FC/+0x11900),
//   morph = 15 ints XBallz[+0x98C + 4k] (morph group 1 + k, -1 = none).
// Mutates ballstate; returns the XBallz::MorphAddedBallz 0x00429D20 calls [[group, v, 0]].
export function updateFudgers(spriteFields, F, ballstate) {
  const bs = new BS(ballstate);
  const mode = spriteFields.mode ?? 0;
  const through = (i, off) => bs.set(off, F[i].feed(bs.get(off)));
  through(F_ROTATION, 0x40);
  through(F_ROLL, 0x48);
  through(F_TILT, 0x44);
  const L1 = (spriteFields.linez11900 ?? 0) | 0;
  bs.set(0x3C, (F[F_BALL_SCALE].feed((bs.get(0x3C) - L1) | 0) + L1) | 0);
  const L0 = (spriteFields.linez118fc ?? 0) | 0;
  bs.set(0x14, (F[F_PET_SCALE].feed((bs.get(0x14) - L0) | 0) + L0) | 0);
  if (mode === 2) {
    through(39, 0xA4);
    through(40, 0xAC);
    through(41, 0xA8);
  }
  if (mode === 0 || mode === 2) {
    through(14, 0x08);
    through(15, 0x0C);
    through(16, 0x10);
  }
  const calls = [];
  if (mode === 0) {
    for (const [i, off] of [[3, 0x54], [4, 0x58], [5, 0x5C], [9, 0x60], [8, 0x64], [7, 0x74], [6, 0x70],
      [10, 0x80], [11, 0x84], [31, 0x1C]]) through(i, off);
    F[F_MORPH].feed(F[F_MORPH].value);                               // output discarded
    through(19, 0x6C);
    through(20, 0x68);
    const m0 = spriteFields.morph;                                 
    const morph = m0 && m0.length ? m0 : new Array(15).fill(-1);
    for (let k = 0; k < 15; k++) {
      const f = F[43 + k];
      const m = morph[k] | 0;
      if (m === f.target || m === -1) continue;
      calls.push([1 + k, f.feed(m), 0]);
    }
  }
  return calls;
}

// Frame end 0x00460346 (after ProcessAlignRequest): YTrans then XTrans are fed 0;
// rect top/bottom += dy, left/right += dx. Returns [dx, dy].
export function moveRectOffsets(fudgers) {
  const dy = fudgers[F_YTRANS].feed(0);
  const dx = fudgers[F_XTRANS].feed(0);
  return [dx, dy];
}

// ------------------------------------------------------------------------------------------------
// the sprite-side callers (ScriptSprite / CharacterSprite), on a small context object

// The ScriptSprite fields the fudger callers use. Geometry the port computes elsewhere is supplied by
// callables: neckOffset() / bellyOffset() -> [x, y] = XBallz::GetBallOffset of Linez[0x87C] /
// Linez[0x898] on the next ball state; spritePoint(s) -> [x, y] = s's GetDrawPoint (vslot 0x34);
// spriteSide(s) -> 1 GetIsBehind / -1 GetIsBefore / 0.
// new FudgerSprite({ fudgers, kind, ballstate, rng, ...fields }).
export class FudgerSprite {
  constructor({ fudgers = null, kind = 'pet', ballstate = null, rng = null, ...kw } = {}) {
    this.fudgers = fudgers !== null ? fudgers : makeFudgers(kind);
    this.bs = ballstate !== null ? ballstate : {};
    this.rng = rng;
    this.mode2d5c = 0;
    this.acuteness = 0x18;           // [0x303C] head-track acuteness
    this.acutenessDefault = 0x18;    // [0x3040]
    this.eyesOnly = 0;               // [0x3034]
    this.headTrackMode = 0;          // [0x3044]
    this.reverse = 0;                // [0x3048]
    this.lookState = 0;              // [0x3240] 1 head/eyes target, 2 user
    this.f3230 = 0;                  // [0x3230]
    this.tracked = null;             // [0x3384]
    this.heading = 0;                // [0x32DC]
    this.swingFlagRoll = 0;          // [0x2D38]
    this.swingFlagTilt = 0;          // [0x2D39]
    this.swingAutoLen = 0;           // [0x2D3A] (PetSprite ctor 0x0054C0DC sets 1)
    this.swingLen = 0x93;            // [0x2D3C]
    this.swingDamp = 0.2;            // [0x2D40] (0x00599580)
    this.alignKind = 0;              // [0x2DC8]
    this.alignSetup = 0;             // [0x2DC5]
    this.drawRect = [0, 0, 0, 0];    // vslot 0x28 GetDrawRect (left, top, right, bottom)
    this.xballz9a1c = 6;             // XBallz+0x9A1C: round(1 / sin(7 * 2pi / 256)) (ctor 0x00429159); UpdateSwing's tilt divisor
    this.neckOffset = () => [0, 0];
    this.bellyOffset = () => [0, 0];
    this.spritePoint = (s) => [0, 0];
    this.spriteSide = (s) => 0;
    this.log = [];
    Object.assign(this, kw);
  }

  F(i) { return this.fudgers[i]; }

  // ---------------------------------------------------------- ScriptSprite
  // ScriptSprite::ResetHeadEyes 0x004592C0
  resetHeadEyes() {
    this.acuteness = this.acutenessDefault;
    this.lookState = 1;
    this.f3230 = 0;
    this.eyesOnly = 0;
    this.setEyesTarget(null);
  }

  // ScriptSprite::ResetEyes 0x004592F0
  resetEyes() {
    this.lookState = 1;
    this.f3230 = 0;
  }

  // ScriptSprite::SetEyesTarget 0x0045B740 (vslot 0xC8): null -> eye X / Y aim 0; else
  // d = neck ball offset - pt (negated when [0x3048]), eye X / Y aim d / -10 (truncated); [0x3240] = 1.
  setEyesTarget(pt) {
    const F = this.fudgers;
    if (pt === null) {
      F[F_EYE_X].setAimTarget(0);
      F[F_EYE_Y].setAimTarget(0);
    } else {
      const [ox, oy] = this.neckOffset();
      let fx = (ox - pt[0]) | 0, fy = (oy - pt[1]) | 0;
      if (this.reverse) { fx = -fx | 0; fy = -fy | 0; }
      F[F_EYE_X].setAimTarget(tdiv(fx, -10));
      F[F_EYE_Y].setAimTarget(tdiv(fy, -10));
    }
    this.lookState = 1;
  }

  // ScriptSprite::SetHeadTarget 0x0045B850 (vslot 0xC4). null: head rotation / tilt and eye X / Y
  // aim 0. Else fx, fy = float32(neck offset - pt) (x -1 when [0x3048]); eyes as SetEyesTarget;
  // fx == fy == 0 -> rot = tilt = 0 (no heading term); else th = atan2(fy, fx),
  // e = 6 * (ftol(hypot) / acuteness) clamped +-64, rot = ftol(cos th e), tilt = ftol(sin th e);
  // mode 1: side < 0 -> N(0x80 - heading - rot), side > 0 -> N(rot - heading), side 0 picks by
  // |heading| > 0x40; other modes rot -= heading. Mode 0 only: beyond +-130 pull back to hi / lo
  // when the limit is behind. head rotation aim N(rot), head tilt aim tilt.
  setHeadTarget(pt, side = 0) {
    const F = this.fudgers;
    const lo = F[F_HEAD_ROT].lo, hi = F[F_HEAD_ROT].hi;
    if (pt === null) {
      for (const i of [F_HEAD_ROT, F_HEAD_TILT, F_EYE_X, F_EYE_Y]) F[i].setAimTarget(0);
      this.lookState = 1;
      return;
    }
    const [ox, oy] = this.neckOffset();
    let fx = Math.fround((ox - pt[0]) | 0);
    let fy = Math.fround((oy - pt[1]) | 0);
    if (this.reverse) { fx = -fx; fy = -fy; }
    F[F_EYE_X].setAimTarget(tdiv(ftol(fx), -10));
    F[F_EYE_Y].setAimTarget(tdiv(ftol(fy), -10));
    this.lookState = 1;
    const h = this.heading;
    let rot, tilt;
    if (eqUn(fx, 0.0) && eqUn(fy, 0.0)) {
      rot = tilt = 0;
    } else {
      const th = X87.fpatan(fy, fx);
      const dist = ftol(Math.sqrt(fy * fy + fx * fx));
      let e = (tdiv(dist, this.acuteness) * 6) | 0;          // BUG: acuteness 0 -> #DE in the exe [ORIG-BUG OB-05]
      e = e > 64 ? 64 : (e < -64 ? -64 : e);
      rot = ftol(X87.cosMul(th, e));
      tilt = ftol(X87.sinMul(th, e));
      if (this.headTrackMode === 1) {
        if (side < 0 || (side === 0 && Math.abs(h) > 0x40)) rot = normAngle(0x80 - h - rot);
        else rot = normAngle(rot - h);
      } else {
        rot = (rot - h) | 0;
      }
    }
    if (this.headTrackMode === 0) {
      if (rot > hi) {
        if (rot > 0x82 && normAngle(hi - h) < -0x40) rot = hi;
      } else if (rot < hi && rot < -0x82 && normAngle(lo - h) > 0x40) {
        rot = lo;
      }
    }
    F[F_HEAD_ROT].setAimTarget(normAngle(rot));
    F[F_HEAD_TILT].setAimTarget(tilt);
  }

  // ScriptSprite::SetTargetLocation 0x0045B610: d = belly ball offset - pt; both 0 -> nothing;
  // rotation aim N(round(atan2(dy, dx) * 256 / 2pi) + 0x40) (rotation has aim_off = 1 from init, so
  // this only shows once enableFudgeAim ran).
  setTargetLocation(pt) {
    const [ox, oy] = this.bellyOffset();
    const dx = (ox - pt[0]) | 0, dy = (oy - pt[1]) | 0;
    if (dx === 0 && dy === 0) return;
    const a = fdiv(X87.mul(X87.fpatan(dy, dx), 256.0), TWO_PI);
    this.fudgers[F_ROTATION].setAimTarget(normAngle((rnd(a) + 0x40) | 0));
  }

  // ScriptSprite::SetHeadTracking 0x0045C5C0 (vslot 0xDC)
  setHeadTracking(on, sprite, mode, rate, eyesOnly) {
    const F = this.fudgers;
    this.acuteness = this.acutenessDefault;
    this.lookState = 1;
    this.f3230 = 0;
    this.eyesOnly = 0;
    this.setEyesTarget(null);
    this.eyesOnly = eyesOnly;
    this.acuteness = this.acutenessDefault;
    this.reverse = 0;
    if (sprite !== null && on) {
      F[F_HEAD_ROT].setAimRate(rate);
      F[F_HEAD_TILT].setAimRate(rate);
      this.headTrackMode = mode;
      this.tracked = sprite;
      F[F_HEAD_COCK].setAimTarget(0);
    } else {
      this.setHeadTarget(null, 0);
      F[F_HEAD_ROT].reset();
      F[F_HEAD_TILT].reset();
      this.tracked = null;
      F[F_HEAD_COCK].setAimTarget(0);
    }
  }

  // ScriptSprite::SetXYZRotation 0x0045A0E0: tilt = x, rotation = y, roll = z, each only when in
  // [-128, 128]; now -> SetFudgerNow, else aim_off = 0 + SetAimTarget.
  setXyzRotation(x, y, z, now) {
    for (const [i, v] of [[F_TILT, x], [F_ROTATION, y], [F_ROLL, z]]) {
      if (v >= -128 && v <= 128) {
        if (now) this.fudgers[i].setFudgerNow(v);
        else {
          this.fudgers[i].aimOff = 0;
          this.fudgers[i].setAimTarget(v);
        }
      }
    }
  }

  // Frame end, tracked sprite [0x3384]: GetDrawPoint; eyes only -> SetEyesTarget; else side =
  // GetIsBehind -> 1, GetIsBefore -> -1, SetHeadTarget(pt, side).
  trackSprite(sprite) {
    const pt = this.spritePoint(sprite);
    if (this.eyesOnly) this.setEyesTarget(pt);
    else this.setHeadTarget(pt, this.spriteSide(sprite));
  }

  // ScriptSprite::UpdateSwing 0x0045D660 (vslot 0x128): (x, y) = swing sprite's draw point;
  // [0x2D3A] -> swing_len = max(swing_len, draw height / 2); roll swing target -x,
  // tilt swing target -(y / XBallz[0x9A1C]).
  updateSwing(sprite) {
    const [x, y] = this.spritePoint(sprite);
    if (this.swingAutoLen) {
      const [, t, , b] = this.drawRect;
      const h2 = tdiv((b - t) | 0, 2);
      if (!(this.swingLen > h2)) this.swingLen = h2;
    }
    this.fudgers[F_ROLL].setSwingTarget(-x | 0, this.swingFlagRoll, this.swingLen, this.swingDamp);
    this.fudgers[F_TILT].setSwingTarget(-tdiv(y, this.xballz9a1c) | 0, this.swingFlagTilt,
      this.swingLen, this.swingDamp);
  }

  // enableSwing verb 0x0045EFC1: link the swing sprite; [0x2D3A] -> swing_len = draw height / 2.
  enableSwing(sprite) {
    if (this.swingAutoLen) {
      const [, t, , b] = this.drawRect;
      this.swingLen = tdiv((b - t) | 0, 2);
    }
  }

  // ScriptSprite::InitializeAlignRequest 0x0045C320, fudger part: n = frames to the next actionStart
  // / actionDone / alignStop (alignreq.js counts them); n > 0 -> AlignOverStepsGo(n) on all 59
  // (only armed ones act).
  initializeAlignRequest(n) {
    if (n > 0) for (const f of this.fudgers) f.alignOverStepsGo(n);
  }

  // ScriptSprite::InitializeThrowRequest 0x0045C030, fudger part. n < 1: Reset tilt and roll and
  // return (0x0045C104..0x0045C122); else SetupAlign(0) + AlignOverStepsGo(n) on both, XTrans drift
  // 0, YTrans drift 20, then DecayToTarget(0, vx / vy, [0x3038]). vx / vy: alignreq.js
  // throwVelocity.
  initializeThrowRequest(n, vx, vy, decel) {
    const F = this.fudgers;
    if (n < 1) {
      F[F_TILT].reset();
      F[F_ROLL].reset();
      return;
    }
    for (const i of [F_TILT, F_ROLL]) {
      F[i].setupAlign(0);
      F[i].alignOverStepsGo(n);
    }
    F[F_XTRANS].setDriftTarget(0);
    F[F_YTRANS].setDriftTarget(20);
    F[F_XTRANS].decayToTarget(0, vx, decel);
    F[F_YTRANS].decayToTarget(0, vy, decel);
  }

  // ---------------------------------------------------------- CharacterSprite (pets)
  // CharacterSprite::ResetEyelids 0x005304D0: Reset the 4 lid fudgers; heights aim 20, tilts 0.
  resetEyelids() {
    const F = this.fudgers;
    for (const i of [F_REYELID_H, F_LEYELID_H, F_REYELID_T, F_LEYELID_T]) F[i].reset();
    F[F_LEYELID_H].setAimTarget(20);
    F[F_REYELID_H].setAimTarget(20);
    F[F_LEYELID_T].setAimTarget(0);
    F[F_REYELID_T].setAimTarget(0);
  }

  // CharacterSprite::LookAtRandomPoint 0x00530540: SetHeadTracking(0, null, 0, 2500, 0);
  // rect = vslot 0x32C (left, top, right, bottom); 2 rand(): x = left + (rand() >> 2) %
  // (right - left or 1), y likewise; SetHeadTarget(pt, 0).
  lookAtRandomPoint(rect) {
    this.setHeadTracking(0, null, 0, 2500, 0);
    const [l, t, r, b] = rect;
    const w = ((r - l) | 0) || 1;
    const x = (l + cmod(this.rng.rand() >> 2, w)) | 0;
    const h = ((b - t) | 0) || 1;
    const y = (t + cmod(this.rng.rand() >> 2, h)) | 0;
    this.setHeadTarget([x, y], 0);
  }

  // CharacterSprite::LookAtUser 0x00530630: SetHeadTracking(0, null, 0, 2500, 0); head rotation aim
  // -bs.rot; head tilt / cock aim 0; [0x3240] = 2, [0x3230] = 0.
  lookAtUser() {
    this.setHeadTracking(0, null, 0, 2500, 0);
    const F = this.fudgers;
    F[F_HEAD_ROT].setAimTarget(-new BS(this.bs).get(0x40) | 0);
    F[F_HEAD_TILT].setAimTarget(0);
    F[F_HEAD_COCK].setAimTarget(0);
    this.lookState = 2;
    this.f3230 = 0;
  }

  // CharacterSprite::LookForward 0x00530690: SetHeadTracking(0, null, 0, 2500, 0); head rotation /
  // tilt / cock aim 0.
  lookForward() {
    this.setHeadTracking(0, null, 0, 2500, 0);
    for (const i of [F_HEAD_ROT, F_HEAD_TILT, F_HEAD_COCK]) this.fudgers[i].setAimTarget(0);
  }

  // CharacterSprite::Eyes* 0x005306E0..0x00530820 (the base EyesNormal; breeds override it, see
  // eyesNormalBreed): lid heights (left, right) then tilts (left, right).
  eyes(preset) {
    const [h, t] = EYE_PRESETS[preset];
    const F = this.fudgers;
    F[F_LEYELID_H].setAimTarget(h);
    F[F_REYELID_H].setAimTarget(h);
    if (t !== null) {
      F[F_LEYELID_T].setAimTarget(t);
      F[F_REYELID_T].setAimTarget(t);
    }
  }

  // Breed override of EyesNormal (vslot 0x3BC; e.g. Calico.cat 0x100013C0; every breed but
  // Siamese / Chihuahua / Scottie): 4 rand2 draws, lEyelid height, rEyelid height, lEyelid tilt,
  // rEyelid tilt = rand2(20, 50), rand2(20, 50), rand2(5, 25), rand2(5, 25).
  eyesNormalBreed() {
    const F = this.fudgers;
    F[F_LEYELID_H].setAimTarget(rand2(this.rng, 20, 50));
    F[F_REYELID_H].setAimTarget(rand2(this.rng, 20, 50));
    F[F_LEYELID_T].setAimTarget(rand2(this.rng, 5, 25));
    F[F_REYELID_T].setAimTarget(rand2(this.rng, 5, 25));
  }
}

export const EYE_PRESETS = {  // CharacterSprite 0x005306E0.. : [lid height, lid tilt or null]
  normal: [20, 10], closed: [100, null], wide_open: [0, null], sad: [30, 40],
  mean: [30, -40], pleased: [65, 20], tired: [70, 10],
};

// ------------------------------------------------------------------------------------------------
// SCP verb events (scriptvm.js) -> Fudger calls

// verb -> [handler VA, method] applied to every fudger in UpdateRequestedFudgerList(f)
export const LIST_VERBS = {
  setFudgerTarget: [0x0045EA83, (f, a) => f.setAimTarget(a[0])],
  setFudgerNow: [0x0045EB0B, (f, a) => f.setFudgerNow(a[0])],
  setFudgerDrift: [0x0045EB93, (f, a) => f.setDriftTarget(a[0])],
  setFudgerRate: [0x0045EC1B, (f, a) => f.setAimRate(a[0])],
  stopFudging: [0x0045ECA3, (f) => { f.state = IDLE; }],                // now flag untouched
  resetFudger: [0x0045ECF6, (f) => f.reset()],
  suspendFudging: [0x0045ED49, (f) => f.suspend()],
  resumeFudging: [0x0045ED9C, (f) => f.resume()],
  disableFudgeAim: [0x0045EDEF, (f) => { f.aimOff = 1; }],
  enableFudgeAim: [0x0045EE41, (f) => { f.aimOff = 0; }],
  setFudgeAimDefaults: [0x0045EE93, (f, a) => f.setDefaultAimRate(...a.slice(0, 4))],
  alignFudgeBallToPtSetup: [0x0045F801, (f, a) => f.setupAlign(a[0])],
};

// Apply one scriptvm.js event (verb, ...args) to the fudgers. Fudger verbs take the FudgerType
// first (UpdateRequestedFudgerList). The look / track / swing / align events need a FudgerSprite ctx
// (its .fudgers should be `fudgers`). Returns true when handled.
export function applyVerb(fudgers, verb, args, ctx = null) {
  args = [...args];
  if (Object.prototype.hasOwnProperty.call(LIST_VERBS, verb)) {
    const fn = LIST_VERBS[verb][1];
    if (verb === 'alignFudgeBallToPtSetup' && ctx !== null) {
      ctx.alignKind = -12;                                     // [0x2DC8]
      ctx.alignSetup = 1;                                      // [0x2DC5]
    }
    for (const i of updateRequestedFudgerList(args[0])) fn(fudgers[i], args.slice(1));
    return true;
  }
  if (verb === 'fudgers.resetAll') {                           // ResetParams' Reset loop
    for (const f of fudgers) f.reset();
    return true;
  }
  if (verb === 'fudger.reset') {                               // PetSprite::ResetStack 0x0051C900
    fudgers[fidx(args[0])].reset();
    return true;
  }
  if (verb === 'fudger.setAimTarget') {                        // lookAtUser upkeep (head rotation)
    fudgers[fidx(args[0])].setAimTarget(args[1]);
    return true;
  }
  if (ctx === null) return false;
  switch (verb) {
    case 'setEyesTarget': ctx.setEyesTarget(args[0]); break;
    case 'resetHeadEyes': ctx.resetHeadEyes(); break;
    case 'resetEyes': ctx.resetEyes(); break;
    case 'lookAtLocation': case 'lookAtRandomPt':             // 0x0045F14D.. : SetHeadTarget(pt, 0)
      ctx.setHeadTarget([args[0], args[1]], 0);
      ctx.tracked = null;
      break;
    case 'lookAtLocationEyes': case 'lookAtRandomPtEyes':
      ctx.setEyesTarget([args[0], args[1]]);
      ctx.tracked = null;
      break;
    case 'lookAtSprite': case 'lookAtSpriteEyes':
      ctx.tracked = args[0];
      ctx.eyesOnly = verb === 'lookAtSpriteEyes' ? 1 : 0;
      break;
    case 'lookAtUser': {                                       // 0x0045F2C6
      const F = ctx.fudgers;
      F[F_HEAD_ROT].setAimTarget(-new BS(ctx.bs).get(0x40) | 0);
      F[F_HEAD_TILT].setAimTarget(0);
      ctx.tracked = null;
      ctx.lookState = 2;
      break;
    }
    case 'lookFoward':
      ctx.setHeadTarget(null, 0);
      ctx.tracked = null;
      break;
    case 'lookFowardEyes':
      ctx.setEyesTarget(null);
      ctx.tracked = null;
      break;
    case 'trackSprite':
      ctx.eyesOnly = args[1] === 'eyes' ? 1 : 0;
      ctx.trackSprite(args[0]);
      break;
    case 'updateSwing': ctx.updateSwing(args[0]); break;
    case 'enableSwing': ctx.enableSwing(args[0]); break;
    case 'disableSwing': break;                                // unlinks only; the swing state stays
    case 'initializeAlignRequest':
      // args: the VM's alignArgs; the frame count n must be supplied by the caller as
      // ctx.alignFrames (PORT: the VM does not count it yet).
      ctx.initializeAlignRequest(ctx.alignFrames ?? 0);
      break;
    default: return false;
  }
  return true;
}
