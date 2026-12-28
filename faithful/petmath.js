// Integer / x87 helpers shared by lnz.js, pose.js and render.js (mirrors the helpers of
// py).
// All values stay far below 2^53, so plain JS numbers reproduce the int32 arithmetic of the
// original as long as every C division goes through tdiv() and every 16-bit store through s16().

// MSVCRT rand() (IAT 0x0059741C): holdrand = holdrand*214013 + 2531011; (holdrand>>16) & 0x7FFF.
// srand (0x0059740C) sets holdrand.  One instance = one thread's RNG stream.
export class MsvcRand {
  constructor(seed = 1) { this.s = seed >>> 0; }
  srand(seed) { this.s = seed >>> 0; }
  rand() {
    this.s = (Math.imul(this.s, 214013) + 2531011) >>> 0;
    return (this.s >>> 16) & 0x7fff;
  }
}

// timeGetTime(): a session's start (oberon.js `uptime`, ms) and 30 ms a frame (PORT)
export const timeGetTime = (run) => (run.session?.uptime ?? 0) + run.tick * 30;
export const s16 = (v) => ((v + 0x8000) & 0xffff) - 0x8000;
export const s8 = (v) => ((v + 0x80) & 0xff) - 0x80;
export const s32 = (v) => v | 0;

// x86 idiv / magic-number division: truncate toward zero. Never -0 (an integer has no sign of zero:
// XBallz texture rotation's atan2(o7, o8) of a 0 quotient must be +pi for a negative o8).
export function tdiv(a, b) {
  const q = Math.trunc(Math.abs(a) / Math.abs(b));
  return ((a >= 0) === (b > 0) ? q : -q) + 0;
}

// Round half away from zero: RoundHalfAway 0x00430D00 and the inline x87 pattern
// (_ftol 0x00585200 truncates, then +-1 if the dropped fraction is >= 0.5; 0 -> 0).
export function xround(x) {
  if (x > 0) { const i = Math.trunc(x); return x - i < 0.5 ? i : i + 1; }
  if (x < 0) { const i = Math.trunc(x); return i - x < 0.5 ? i : i - 1; }
  return 0;
}

// NormalizeAngleFunc 0x0046BC80: wrap into [-128, 128] (256 units per turn).
export function normAngle(a) {
  if (a < -0x80) a += ((0x7f - a) >>> 8) << 8;
  if (a > 0x80) a -= ((a + 0x7f) >>> 8) << 8;
  return a;
}

// InitMath 0x0046BAB0: theCosTable/theSinTable, centred pointers (index -128..128),
// value = round(cos|sin((i-128) * pi * (1/128)) * 256).
const PI = 3.141592653589793;   // 0x0059A2E0
export const COS = new Int32Array(257);
export const SIN = new Int32Array(257);
for (let i = 0; i < 257; i++) {
  const a = (i - 0x80) * PI * 0.0078125;
  COS[i] = xround(Math.cos(a) * 256.0);
  SIN[i] = xround(Math.sin(a) * 256.0);
}
export const cosT = (a) => COS[a + 128];
export const sinT = (a) => SIN[a + 128];

export const TWO_PI = 6.283185307179586;
// round(atan2(y, x) * 256 / 2pi), 0 when both are 0 (callers test this themselves where needed).
export const atanAngle = (y, x) => xround(Math.atan2(y, x) * 256.0 / TWO_PI);
