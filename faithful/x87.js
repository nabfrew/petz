// The x87's fsin / fcos / fpatan as the original uses them: results of 64-bit mantissa, the arithmetic after them
// rounded to 53 bits.  which says why and how.  An "ext" (a result kept on the FPU stack)
// is {m, e}: m (BigInt) * 2^e.
const PI66 = 0xC90FDAA22168C234Cn;
const P = 400;

const fdiv = (a, b) => { const q = a / b; return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q; };   // rounded down
const abs = (a) => (a < 0n ? -a : a);
const bits = (a) => { const s = a.toString(16); return (s.length - 1) * 4 + 32 - Math.clz32(parseInt(s[0], 16)); };

function atanInv(n) {
  let t = (1n << BigInt(P + 32)) / n, x = t, k = 3n, s = -1n;
  while (t) { t /= n * n; x += s * (t / k); k += 2n; s = -s; }
  return x;
}
const PI = (4n * (4n * atanInv(5n) - atanInv(239n))) >> 32n;

const F64 = new Float64Array(1), U64 = new BigUint64Array(F64.buffer);
function split(x) {
  if (typeof x !== 'number') return [x.m, x.e];
  F64[0] = x;
  const u = U64[0], ex = Number((u >> 52n) & 0x7FFn);
  let m = u & 0xFFFFFFFFFFFFFn;
  if (ex) m |= 1n << 52n;
  return [u >> 63n ? -m : m, (ex || 1) - 1075];
}

// m * 2^e rounded to n bits, half to even
function round(m, e, n) {
  const a = abs(m), k = a === 0n ? 0 : bits(a) - n;
  if (k <= 0) return { m, e };
  const b = BigInt(k), r = a & ((1n << b) - 1n), h = 1n << (b - 1n);
  let q = a >> b;
  if (r > h || (r === h && q & 1n)) q += 1n;
  return { m: m < 0n ? -q : q, e: e + k };
}

function scale(v, e) {                         // ldexp
  while (e < -1000) { v *= 2 ** -1000; e += 1000; }
  while (e > 1000) { v *= 2 ** 1000; e -= 1000; }
  return v * 2 ** e;
}

// fstp qword
export function toDouble(x) {
  if (typeof x === 'number') return x;
  const r = round(x.m, x.e, 53);
  return scale(Number(r.m), r.e);
}

const fixed = (m, e, p) => (p + e >= 0 ? m << BigInt(p + e) : m >> BigInt(-p - e));

function sincos(x, pi, prec) {
  const p = BigInt(prec), half = pi >> 1n;
  const n = fdiv(2n * x + half, 2n * half);
  const r = x - n * half, r2 = (r * r) >> p;
  const series = (t, k) => {
    let s = t;
    while (t) {
      t = fdiv(-((t * r2) >> p), k * (k + 1n));
      if (t === -1n) break;
      s += t;
      k += 2n;
    }
    return s;
  };
  const s = series(r, 2n), c = series(1n << p, 1n);
  switch (Number(n & 3n)) {
    case 0: return [s, c];
    case 1: return [c, -s];
    case 2: return [-s, -c];
    default: return [-c, s];
  }
}

const piAt = (p) => PI66 << BigInt(p - 66);
const finite = (x) => typeof x !== 'number' || Number.isFinite(x);

export function fsin(x) {
  if (!finite(x)) return NaN;
  const [m, e] = split(x);
  if (m === 0n) return x;
  const p = 200 + Math.max(0, -(e + bits(abs(m))));
  return round(sincos(fixed(m, e, p), piAt(p), p)[0], -p, 64);
}

export function fcos(x) {
  if (!finite(x)) return NaN;
  const [m, e] = split(x), p = 200;
  return round(sincos(fixed(m, e, p), piAt(p), p)[1], -p, 64);
}

// fpatan with st(1) = y, st(0) = x
export function fpatan(y, x) {
  const dy = toDouble(y), dx = toDouble(x), a = Math.atan2(dy, dx);
  if (!Number.isFinite(dy) || !Number.isFinite(dx) || a === 0) return a;
  if (dy === 0 && dx === 0) return round(a < 0 ? -PI : PI, -P, 64);   // x = -0: +-pi
  const prec = Math.abs(a) > 1e-30 ? P : P * 3, p = BigInt(prec);
  const pi = PI << BigInt(prec - P);
  const [am, ae] = split(a), af = fixed(am, ae, prec);
  const [s, c] = sincos(af, pi, prec);
  let [ym, ye] = split(y), [xm, xe] = split(x);
  const lo = Math.min(ye, xe);
  ym <<= BigInt(ye - lo); xm <<= BigInt(xe - lo);
  const d = fdiv((ym * c - xm * s) << p, xm * c + ym * s);
  return round(af + d - fdiv((((d * d) >> p) * d) >> p, 3n), -prec, 64);
}

// fmul: an ext (or a double) times a double, 53 bits
export function mul(x, v) {
  if (typeof x === 'number') return x * v;
  if (!Number.isFinite(v)) return toDouble(x) * v;
  const [m, e] = split(v);
  if (m === 0n || x.m === 0n) return toDouble(x) * v;
  return toDouble({ m: x.m * m, e: x.e + e });
}

// fadd: an ext plus a double, 53 bits
export function add(x, v) {
  if (typeof x === 'number' || !Number.isFinite(v)) return toDouble(x) + v;
  const [n, f] = split(v), lo = Math.min(x.e, f);
  const s = (x.m << BigInt(x.e - lo)) + (n << BigInt(f - lo));
  return s ? toDouble({ m: s, e: lo }) : toDouble(x) + v;
}

export const sinMul = (a, v) => mul(fsin(a), v);
export const cosMul = (a, v) => mul(fcos(a), v);
export const sin = (a) => toDouble(fsin(a));
export const cos = (a) => toDouble(fcos(a));
export const atan2 = (y, x) => toDouble(fpatan(y, x));
