"""The x87's fsin / fcos / fpatan as the original uses them: results of 64-bit mantissa, the arithmetic after
them rounded to 53 bits (the MSVCRT's control word 0x027F).  faithful/x87.js is the twin.

Why: ftol(sin(a) * v) with a = atan2(5, 1), v = sqrt(26) is 5 on the x87 and 4 with doubles (V8's Math, fdlibm):
a quarter of the integer velocities up to 40 truncate to another step.  Checked against the
CPU's own instructions, tools/x87_check.py.

A result kept on the FPU stack is an "ext": (m, e), the value m * 2^e, |m| < 2^64.  fsin / fcos / fpatan take
doubles or exts and give exts; to_double stores one (fstp qword); mul is fmul with a double (rounded to 53 bits).
sin_mul, cos_mul and atan2 are the usual pairs."""
import math

PI66 = 0xC90FDAA22168C234C               # fsin / fcos reduce by this pi (66 bits, * 2^-66)
# pi * 2^400, by Machin's formula
P = 400


def _atan_inv(n):
    x = t = (1 << P + 32) // n
    k, s = 3, -1
    while t:
        t //= n * n
        x += s * (t // k)
        k, s = k + 2, -s
    return x


PI = (4 * (4 * _atan_inv(5) - _atan_inv(239))) >> 32


def _split(x):
    """A double or an ext -> (m, e)."""
    if isinstance(x, tuple):
        return x
    f, e = math.frexp(x)
    return int(f * 9007199254740992.0), e - 53


def _round(m, e, bits):
    """m * 2^e rounded to `bits` bits, half to even -> (m, e)."""
    a = -m if m < 0 else m
    n = a.bit_length() - bits
    if n <= 0:
        return m, e
    q, r = a >> n, a & ((1 << n) - 1)
    h = 1 << n - 1
    if r > h or r == h and q & 1:
        q += 1
    return (-q if m < 0 else q), e + n


def to_double(x):
    """fstp qword."""
    if not isinstance(x, tuple):
        return x
    m, e = _round(x[0], x[1], 53)
    return math.ldexp(float(m), e)


def _fixed(m, e, p):
    """m * 2^e as a fixed-point number of p fraction bits."""
    s = p + e
    return m << s if s >= 0 else m >> -s


def _sincos(x, pi, p):
    """(sin, cos) of the fixed-point x (p bits), reduced by pi."""
    half = pi >> 1
    n = (2 * x + half) // (2 * half)
    r = x - n * half
    r2 = (r * r) >> p
    s = t = r
    k = 2
    while t:
        t = -((t * r2) >> p) // (k * (k + 1))
        if t == -1:
            break
        s += t
        k += 2
    c = t = 1 << p
    k = 1
    while t:
        t = -((t * r2) >> p) // (k * (k + 1))
        if t == -1:
            break
        c += t
        k += 2
    n &= 3
    return ((s, c), (c, -s), (-s, -c), (-c, s))[n]


def _pi_at(p):
    return PI66 << p - 66


def _finite(x):
    return isinstance(x, tuple) or math.isfinite(x)


def fsin(x):
    if not _finite(x):
        return math.nan
    m, e = _split(x)
    if m == 0:
        return x
    p = 200 + max(0, -(e + abs(m).bit_length()))
    return _round(_sincos(_fixed(m, e, p), _pi_at(p), p)[0], -p, 64)


def fcos(x):
    if not _finite(x):
        return math.nan
    m, e = _split(x)
    p = 200
    return _round(_sincos(_fixed(m, e, p), _pi_at(p), p)[1], -p, 64)


def fpatan(y, x):
    """fpatan with st(1) = y, st(0) = x."""
    dy, dx = to_double(y), to_double(x)
    a = math.atan2(dy, dx)
    if not math.isfinite(dy) or not math.isfinite(dx) or a == 0.0:
        return a
    # a is right to about 2^-52; the rest: atan((y cos a - x sin a) / (x cos a + y sin a)), its first two terms
    if dy == dx == 0.0:                          # x = -0: +-pi
        return _round(-PI if a < 0.0 else PI, -P, 64)
    p = P if abs(a) > 1e-30 else P * 3
    pi = PI << p - P
    am, ae = _split(a)
    af = _fixed(am, ae, p)
    s, c = _sincos(af, pi, p)
    (ym, ye), (xm, xe) = _split(y), _split(x)
    lo = min(ye, xe)
    ym, xm = ym << ye - lo, xm << xe - lo
    d = ((ym * c - xm * s) << p) // (xm * c + ym * s)
    return _round(af + d - (((d * d) >> p) * d >> p) // 3, -p, 64)


def mul(x, v):
    """fmul: an ext (or a double) times a double, 53 bits."""
    if not isinstance(x, tuple):
        return x * v
    if not math.isfinite(v):
        return to_double(x) * v
    m, e = _split(v)
    if m == 0 or x[0] == 0:
        return to_double(x) * v                  # (the sign of a zero)
    return to_double((x[0] * m, x[1] + e))


def add(x, v):
    """fadd: an ext plus a double, 53 bits."""
    if not isinstance(x, tuple) or not math.isfinite(v):
        return to_double(x) + v
    (m, e), (n, f) = x, _split(v)
    lo = min(e, f)
    s = (m << e - lo) + (n << f - lo)
    return to_double((s, lo)) if s else to_double(x) + v


def sin_mul(a, v):
    return mul(fsin(a), v)


def cos_mul(a, v):
    return mul(fcos(a), v)


def sin(a):
    return to_double(fsin(a))


def cos(a):
    return to_double(fcos(a))


def atan2(y, x):
    return to_double(fpatan(y, x))
