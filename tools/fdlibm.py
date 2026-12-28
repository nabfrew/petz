"""fdlibm in Python, bit for bit as V8's Math functions (v8 src/base/ieee754.cc, FreeBSD msun /
Sun fdlibm 5.3 lineage; node 22 = V8 12.4, built without V8_USE_LIBM_TRIG_FUNCTIONS).

Why: the JS mirrors in faithful/ call Math.sin / cos / tan / asin / atan / atan2 / pow, the Python
references used to call the Windows CRT through math.*, and the two differ in the last bit on a
few percent of inputs, enough to flip a round() / ftol() and break a fixture.  The Python tools
call these instead, so a Python-generated fixture is what V8 computes.  Neither is the original's
x87 fsin / fcos / fptan / fpatan (64-bit mantissa): that stays a PORT stand-in.

Functions (JS semantics, never raise): sin, cos, tan, asin, atan, atan2, pow.  sqrt is IEEE
correctly rounded on both sides (math.sqrt).  Everything is plain double arithmetic (Python
floats are IEEE binary64, round to nearest even, no extended precision on x64), the word
manipulation goes through struct, C int32 conversions truncate toward zero.

Verified against node over millions of inputs per function (random bit patterns, all
magnitudes, subnormals, +-0, NaN, +-inf, near multiples of pi/2 up to 2^1023 for the
__kernel_rem_pio2 path, the game's k*2pi/256 grids): 0 mismatches.

The algorithms are fdlibm's:
  Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
  Developed at SunSoft, a Sun Microsystems, Inc. business.
  Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is preserved.
"""
import math
import struct

_D = struct.Struct('<d')
_Q = struct.Struct('<Q')


def _words(x):
    """EXTRACT_WORDS: (high as int32, low as uint32)."""
    u = _Q.unpack(_D.pack(x))[0]
    hi = u >> 32
    return (hi - 0x100000000 if hi & 0x80000000 else hi), u & 0xFFFFFFFF


def _high(x):
    hi = _Q.unpack(_D.pack(x))[0] >> 32
    return hi - 0x100000000 if hi & 0x80000000 else hi


def _low(x):
    return _Q.unpack(_D.pack(x))[0] & 0xFFFFFFFF


def _insert(hi, lo):
    """INSERT_WORDS."""
    return _D.unpack(_Q.pack(((hi & 0xFFFFFFFF) << 32) | (lo & 0xFFFFFFFF)))[0]


def _set_low(x, lo):
    u = _Q.unpack(_D.pack(x))[0]
    return _D.unpack(_Q.pack((u & 0xFFFFFFFF00000000) | (lo & 0xFFFFFFFF)))[0]


def _set_high(x, hi):
    u = _Q.unpack(_D.pack(x))[0]
    return _D.unpack(_Q.pack(((hi & 0xFFFFFFFF) << 32) | (u & 0xFFFFFFFF)))[0]


def _i32(x):
    """(int32_t) of a double in range: truncation toward zero."""
    return int(x)


_NAN = float('nan')

# ------------------------------------------------------------------------------------------------
# __ieee754_rem_pio2 / __kernel_rem_pio2

# 2/pi in 24-bit chunks (1584 bits)
_TWO_OVER_PI = (
    0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62,
    0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7, 0x246E3A,
    0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129,
    0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C, 0x7026B4, 0x5F7E41,
    0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8,
    0x97FFDE, 0x05980F, 0xEF2F11, 0x8B5A0A, 0x6D1F6D, 0x367ECF,
    0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5,
    0xF17B3D, 0x0739F7, 0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08,
    0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3,
    0x91615E, 0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880,
    0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
)

# high words of n*pi/2, n = 1..32
_NPIO2_HW = (
    0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C,
    0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A, 0x4031475C, 0x4032D97C,
    0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A,
    0x403DD85A, 0x403F6A7A, 0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C,
    0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB,
    0x404858EB, 0x404921FB,
)

# pi/2 in 24-bit pieces
_PIO2 = (
    _insert(0x3FF921FB, 0x40000000), _insert(0x3E74442D, 0x00000000),
    _insert(0x3CF84698, 0x80000000), _insert(0x3B78CC51, 0x60000000),
    _insert(0x39F01B83, 0x80000000), _insert(0x387A2520, 0x40000000),
    _insert(0x36E38222, 0x80000000), _insert(0x3569F31D, 0x00000000),
)
_INIT_JK = (2, 3, 4, 6)

_TWO24 = 1.67772160000000000000e+07     # 0x41700000 00000000
_TWON24 = 5.96046447753906250000e-08    # 0x3E700000 00000000

_INVPIO2 = _insert(0x3FE45F30, 0x6DC9C883)   # 6.36619772367581382433e-01
_PIO2_1 = _insert(0x3FF921FB, 0x54400000)    # first 33 bits of pi/2
_PIO2_1T = _insert(0x3DD0B461, 0x1A626331)   # pi/2 - pio2_1
_PIO2_2 = _insert(0x3DD0B461, 0x1A600000)    # second 33 bits
_PIO2_2T = _insert(0x3BA3198A, 0x2E037073)   # pi/2 - (pio2_1 + pio2_2)
_PIO2_3 = _insert(0x3BA3198A, 0x2E000000)    # third 33 bits
_PIO2_3T = _insert(0x397B839A, 0x252049C1)   # pi/2 - (pio2_1 + pio2_2 + pio2_3)


def _kernel_rem_pio2(x, e0, nx, prec, ipio2):
    """__kernel_rem_pio2: returns (n & 7, [y0, y1(, y2)])."""
    jk = _INIT_JK[prec]
    jp = jk
    jx = nx - 1
    jv = int((e0 - 3) / 24)            # C division (truncation); clamped below
    if jv < 0:
        jv = 0
    q0 = e0 - 24 * (jv + 1)

    f = [0.0] * 20
    q = [0.0] * 20
    fq = [0.0] * 20
    iq = [0] * 20
    j = jv - jx
    m = jx + jk
    for i in range(m + 1):
        f[i] = 0.0 if j < 0 else float(ipio2[j])
        j += 1
    for i in range(jk + 1):
        fw = 0.0
        for j in range(jx + 1):
            fw += x[j] * f[jx + i - j]
        q[i] = fw

    jz = jk
    while True:   # recompute:
        i = 0
        j = jz
        z = q[jz]
        while j > 0:
            fw = float(_i32(_TWON24 * z))
            iq[i] = _i32(z - _TWO24 * fw)
            z = q[j - 1] + fw
            i += 1
            j -= 1
        z = math.ldexp(z, q0)
        z -= 8.0 * math.floor(z * 0.125)
        n = _i32(z)
        z -= float(n)
        ih = 0
        if q0 > 0:
            i = iq[jz - 1] >> (24 - q0)
            n += i
            iq[jz - 1] -= i << (24 - q0)
            ih = iq[jz - 1] >> (23 - q0)
        elif q0 == 0:
            ih = iq[jz - 1] >> 23
        elif z >= 0.5:
            ih = 2

        if ih > 0:
            n += 1
            carry = 0
            for i in range(jz):
                j = iq[i]
                if carry == 0:
                    if j != 0:
                        carry = 1
                        iq[i] = 0x1000000 - j
                else:
                    iq[i] = 0xFFFFFF - j
            if q0 > 0:
                if q0 == 1:
                    iq[jz - 1] &= 0x7FFFFF
                elif q0 == 2:
                    iq[jz - 1] &= 0x3FFFFF
            if ih == 2:
                z = 1.0 - z
                if carry != 0:
                    z -= math.ldexp(1.0, q0)

        if z == 0.0:
            j = 0
            for i in range(jz - 1, jk - 1, -1):
                j |= iq[i]
            if j == 0:
                k = 1
                while iq[jk - k] == 0:
                    k += 1
                for i in range(jz + 1, jz + k + 1):
                    f[jx + i] = float(ipio2[jv + i])
                    fw = 0.0
                    for j in range(jx + 1):
                        fw += x[j] * f[jx + i - j]
                    q[i] = fw
                jz += k
                continue
        break

    if z == 0.0:
        jz -= 1
        q0 -= 24
        while iq[jz] == 0:
            jz -= 1
            q0 -= 24
    else:
        z = math.ldexp(z, -q0)
        if z >= _TWO24:
            fw = float(_i32(_TWON24 * z))
            iq[jz] = _i32(z - _TWO24 * fw)
            jz += 1
            q0 += 24
            iq[jz] = _i32(fw)
        else:
            iq[jz] = _i32(z)

    fw = math.ldexp(1.0, q0)
    for i in range(jz, -1, -1):
        q[i] = fw * float(iq[i])
        fw *= _TWON24

    for i in range(jz, -1, -1):
        fw = 0.0
        k = 0
        while k <= jp and k <= jz - i:
            fw += _PIO2[k] * q[i + k]
            k += 1
        fq[jz - i] = fw

    y = [0.0, 0.0, 0.0]
    if prec == 0:
        fw = 0.0
        for i in range(jz, -1, -1):
            fw += fq[i]
        y[0] = fw if ih == 0 else -fw
    elif prec in (1, 2):
        fw = 0.0
        for i in range(jz, -1, -1):
            fw += fq[i]
        y[0] = fw if ih == 0 else -fw
        fw = fq[0] - fw
        for i in range(1, jz + 1):
            fw += fq[i]
        y[1] = fw if ih == 0 else -fw
    else:
        for i in range(jz, 0, -1):
            fw = fq[i - 1] + fq[i]
            fq[i] += fq[i - 1] - fw
            fq[i - 1] = fw
        for i in range(jz, 1, -1):
            fw = fq[i - 1] + fq[i]
            fq[i] += fq[i - 1] - fw
            fq[i - 1] = fw
        fw = 0.0
        for i in range(jz, 1, -1):
            fw += fq[i]
        if ih == 0:
            y[0], y[1], y[2] = fq[0], fq[1], fw
        else:
            y[0], y[1], y[2] = -fq[0], -fq[1], -fw
    return n & 7, y


def rem_pio2(x):
    """__ieee754_rem_pio2: (n, y0, y1) with x = n*pi/2 + y0 + y1, |y0 + y1| <= pi/4."""
    hx = _high(x)
    ix = hx & 0x7FFFFFFF
    if ix <= 0x3FE921FB:                       # |x| ~<= pi/4
        return 0, x, 0.0
    if ix < 0x4002D97C:                        # |x| < 3pi/4, n = +-1
        if hx > 0:
            z = x - _PIO2_1
            if ix != 0x3FF921FB:               # 33+53 bits of pi are fine
                y0 = z - _PIO2_1T
                return 1, y0, (z - y0) - _PIO2_1T
            z -= _PIO2_2                       # near pi/2: 33+33+53 bits
            y0 = z - _PIO2_2T
            return 1, y0, (z - y0) - _PIO2_2T
        z = x + _PIO2_1
        if ix != 0x3FF921FB:
            y0 = z + _PIO2_1T
            return -1, y0, (z - y0) + _PIO2_1T
        z += _PIO2_2
        y0 = z + _PIO2_2T
        return -1, y0, (z - y0) + _PIO2_2T
    if ix <= 0x413921FB:                       # |x| ~<= 2^19 * (pi/2), medium size
        t = math.fabs(x)
        n = _i32(t * _INVPIO2 + 0.5)
        fn = float(n)
        r = t - fn * _PIO2_1
        w = fn * _PIO2_1T                      # first round, good to 85 bits
        if n < 32 and ix != _NPIO2_HW[n - 1]:
            y0 = r - w                         # quick check no cancellation
        else:
            j = ix >> 20
            y0 = r - w
            i = j - ((_high(y0) >> 20) & 0x7FF)
            if i > 16:                         # second iteration, good to 118 bits
                t = r
                w = fn * _PIO2_2
                r = t - w
                w = fn * _PIO2_2T - ((t - r) - w)
                y0 = r - w
                i = j - ((_high(y0) >> 20) & 0x7FF)
                if i > 49:                     # third iteration, 151 bits
                    t = r
                    w = fn * _PIO2_3
                    r = t - w
                    w = fn * _PIO2_3T - ((t - r) - w)
                    y0 = r - w
        y1 = (r - y0) - w
        if hx < 0:
            return -n, -y0, -y1
        return n, y0, y1
    if ix >= 0x7FF00000:                       # inf or NaN
        return 0, x - x, x - x
    # large: z = scalbn(|x|, ilogb(x) - 23), split into 3 24-bit pieces
    low = _low(x)
    e0 = (ix >> 20) - 1046
    z = _insert(ix - (e0 << 20), low)
    tx = [0.0, 0.0, 0.0]
    for i in range(2):
        tx[i] = float(_i32(z))
        z = (z - tx[i]) * _TWO24
    tx[2] = z
    nx = 3
    while tx[nx - 1] == 0.0:
        nx -= 1
    n, y = _kernel_rem_pio2(tx, e0, nx, 2, _TWO_OVER_PI)
    if hx < 0:
        return -n, -y[0], -y[1]
    return n, y[0], y[1]


# ------------------------------------------------------------------------------------------------
# kernels on [-pi/4, pi/4]

_S1 = _insert(0xBFC55555, 0x55555549)   # -1.66666666666666324348e-01
_S2 = _insert(0x3F811111, 0x1110F8A6)   #  8.33333333332248946124e-03
_S3 = _insert(0xBF2A01A0, 0x19C161D5)   # -1.98412698298579493134e-04
_S4 = _insert(0x3EC71DE3, 0x57B1FE7D)   #  2.75573137070700676789e-06
_S5 = _insert(0xBE5AE5E6, 0x8A2B9CEB)   # -2.50507602534068634195e-08
_S6 = _insert(0x3DE5D93A, 0x5ACFD57C)   #  1.58969099521155010221e-10


def _kernel_sin(x, y, iy):
    ix = _high(x) & 0x7FFFFFFF
    if ix < 0x3E400000:                        # |x| < 2^-27
        if _i32(x) == 0:
            return x
    z = x * x
    v = z * x
    r = _S2 + z * (_S3 + z * (_S4 + z * (_S5 + z * _S6)))
    if iy == 0:
        return x + v * (_S1 + z * r)
    return x - ((z * (0.5 * y - v * r) - y) - v * _S1)


_C1 = _insert(0x3FA55555, 0x5555554C)   #  4.16666666666666019037e-02
_C2 = _insert(0xBF56C16C, 0x16C15177)   # -1.38888888888741095749e-03
_C3 = _insert(0x3EFA01A0, 0x19CB1590)   #  2.48015872894767294178e-05
_C4 = _insert(0xBE927E4F, 0x809C52AD)   # -2.75573143513906633035e-07
_C5 = _insert(0x3E21EE9E, 0xBDB4B1C4)   #  2.08757232129817482790e-09
_C6 = _insert(0xBDA8FAE9, 0xBE8838D4)   # -1.13596475577881948265e-11


def _kernel_cos(x, y):
    ix = _high(x) & 0x7FFFFFFF
    if ix < 0x3E400000:                        # |x| < 2^-27
        if _i32(x) == 0:
            return 1.0
    z = x * x
    r = z * (_C1 + z * (_C2 + z * (_C3 + z * (_C4 + z * (_C5 + z * _C6)))))
    if ix < 0x3FD33333:                        # |x| < 0.3
        return 1.0 - (0.5 * z - (z * r - x * y))
    if ix > 0x3FE90000:                        # |x| > 0.78125
        qx = 0.28125
    else:
        qx = _insert(ix - 0x00200000, 0)       # x/4
    hz = 0.5 * z - qx
    a = 1.0 - qx
    return a - (hz - (z * r - x * y))


_T = (
    _insert(0x3FD55555, 0x55555563),   #  3.33333333333334091986e-01
    _insert(0x3FC11111, 0x1110FE7A),   #  1.33333333333201242699e-01
    _insert(0x3FABA1BA, 0x1BB341FE),   #  5.39682539762260521377e-02
    _insert(0x3F9664F4, 0x8406D637),   #  2.18694882948595424599e-02
    _insert(0x3F8226E3, 0xE96E8493),   #  8.86323982359930005737e-03
    _insert(0x3F6D6D22, 0xC9560328),   #  3.59207910759131235356e-03
    _insert(0x3F57DBC8, 0xFEE08315),   #  1.45620945432529025516e-03
    _insert(0x3F4344D8, 0xF2F26501),   #  5.88041240820264096874e-04
    _insert(0x3F3026F7, 0x1A8D1068),   #  2.46463134818469906812e-04
    _insert(0x3F147E88, 0xA03792A6),   #  7.81794442939557092300e-05
    _insert(0x3F12B80F, 0x32F0A7E9),   #  7.14072491382608190305e-05
    _insert(0xBEF375CB, 0xDB605373),   # -1.85586374855275456654e-05
    _insert(0x3EFB2A70, 0x74BF7AD4),   #  2.59073051863633712884e-05
)
_PIO4 = _insert(0x3FE921FB, 0x54442D18)     # 7.85398163397448278999e-01
_PIO4LO = _insert(0x3C81A626, 0x33145C07)   # 3.06161699786838301793e-17


def _kernel_tan(x, y, iy):
    """tan(x + y) for iy = 1, -1/tan(x + y) for iy = -1."""
    hx = _high(x)
    ix = hx & 0x7FFFFFFF
    if ix < 0x3E300000:                        # |x| < 2^-28
        if _i32(x) == 0:
            low = _low(x)
            if ((ix | low) | (iy + 1)) == 0:
                return 1.0 / math.fabs(x)
            if iy == 1:
                return x
            w = x + y                          # -1 / (x + y) carefully
            z = _set_low(w, 0)
            v = y - (z - x)
            a = -1.0 / w
            t = _set_low(a, 0)
            s = 1.0 + t * z
            return t + a * (s + t * v)
    if ix >= 0x3FE59428:                       # |x| >= 0.6744
        if hx < 0:
            x = -x
            y = -y
        z = _PIO4 - x
        w = _PIO4LO - y
        x = z + w
        y = 0.0
    z = x * x
    w = z * z
    T = _T
    r = T[1] + w * (T[3] + w * (T[5] + w * (T[7] + w * (T[9] + w * T[11]))))
    v = z * (T[2] + w * (T[4] + w * (T[6] + w * (T[8] + w * (T[10] + w * T[12])))))
    s = z * x
    r = y + z * (s * (r + v) + y)
    r += T[0] * s
    w = x + r
    if ix >= 0x3FE59428:
        v = float(iy)
        return float(1 - ((hx >> 30) & 2)) * (v - 2.0 * (x - (w * w / (w + v) - r)))
    if iy == 1:
        return w
    z = _set_low(w, 0)                         # -1 / (x + r) accurately
    v = r - (z - x)
    a = -1.0 / w
    t = _set_low(a, 0)
    s = 1.0 + t * z
    return t + a * (s + t * v)


# ------------------------------------------------------------------------------------------------
# sin, cos, tan

def sin(x):
    """Math.sin"""
    x = float(x)
    ix = _high(x) & 0x7FFFFFFF
    if ix <= 0x3FE921FB:
        return _kernel_sin(x, 0.0, 0)
    if ix >= 0x7FF00000:
        return x - x if x == x else x
    n, y0, y1 = rem_pio2(x)
    n &= 3
    if n == 0:
        return _kernel_sin(y0, y1, 1)
    if n == 1:
        return _kernel_cos(y0, y1)
    if n == 2:
        return -_kernel_sin(y0, y1, 1)
    return -_kernel_cos(y0, y1)


def cos(x):
    """Math.cos"""
    x = float(x)
    ix = _high(x) & 0x7FFFFFFF
    if ix <= 0x3FE921FB:
        return _kernel_cos(x, 0.0)
    if ix >= 0x7FF00000:
        return x - x if x == x else x
    n, y0, y1 = rem_pio2(x)
    n &= 3
    if n == 0:
        return _kernel_cos(y0, y1)
    if n == 1:
        return -_kernel_sin(y0, y1, 1)
    if n == 2:
        return -_kernel_cos(y0, y1)
    return _kernel_sin(y0, y1, 1)


def tan(x):
    """Math.tan"""
    x = float(x)
    ix = _high(x) & 0x7FFFFFFF
    if ix <= 0x3FE921FB:
        return _kernel_tan(x, 0.0, 1)
    if ix >= 0x7FF00000:
        return x - x if x == x else x
    n, y0, y1 = rem_pio2(x)
    return _kernel_tan(y0, y1, 1 - ((n & 1) << 1))


# ------------------------------------------------------------------------------------------------
# asin

_PIO2_HI = _insert(0x3FF921FB, 0x54442D18)   # 1.57079632679489655800e+00
_PIO2_LO = _insert(0x3C91A626, 0x33145C07)   # 6.12323399573676603587e-17
_PIO4_HI = _insert(0x3FE921FB, 0x54442D18)   # 7.85398163397448278999e-01
_PS0 = _insert(0x3FC55555, 0x55555555)   #  1.66666666666666657415e-01
_PS1 = _insert(0xBFD4D612, 0x03EB6F7D)   # -3.25565818622400915405e-01
_PS2 = _insert(0x3FC9C155, 0x0E884455)   #  2.01212532134862925881e-01
_PS3 = _insert(0xBFA48228, 0xB5688F3B)   # -4.00555345006794114027e-02
_PS4 = _insert(0x3F49EFE0, 0x7501B288)   #  7.91534994289814532176e-04
_PS5 = _insert(0x3F023DE1, 0x0DFDF709)   #  3.47933107596021167570e-05
_QS1 = _insert(0xC0033A27, 0x1C8A2D4B)   # -2.40339491173441421878e+00
_QS2 = _insert(0x40002AE5, 0x9C598AC8)   #  2.02094576023350569471e+00
_QS3 = _insert(0xBFE6066C, 0x1B8D0159)   # -6.88283971605453293030e-01
_QS4 = _insert(0x3FB3B8C5, 0xB12E9282)   #  7.70381505559019352791e-02


def asin(x):
    """Math.asin"""
    x = float(x)
    hx, lx = _words(x)
    ix = hx & 0x7FFFFFFF
    if ix >= 0x3FF00000:                       # |x| >= 1
        if ((ix - 0x3FF00000) | lx) == 0:      # asin(+-1) = +-pi/2
            return x * _PIO2_HI + x * _PIO2_LO
        return _NAN                            # |x| > 1 or NaN
    if ix < 0x3FE00000:                        # |x| < 0.5
        if ix < 0x3E400000:                    # |x| < 2^-27
            return x
        t = x * x
        p = t * (_PS0 + t * (_PS1 + t * (_PS2 + t * (_PS3 + t * (_PS4 + t * _PS5)))))
        q = 1.0 + t * (_QS1 + t * (_QS2 + t * (_QS3 + t * _QS4)))
        w = p / q
        return x + x * w
    w = 1.0 - math.fabs(x)                     # 1 > |x| >= 0.5
    t = w * 0.5
    p = t * (_PS0 + t * (_PS1 + t * (_PS2 + t * (_PS3 + t * (_PS4 + t * _PS5)))))
    q = 1.0 + t * (_QS1 + t * (_QS2 + t * (_QS3 + t * _QS4)))
    s = math.sqrt(t)
    if ix >= 0x3FEF3333:                       # |x| > 0.975
        w = p / q
        t = _PIO2_HI - (2.0 * (s + s * w) - _PIO2_LO)
    else:
        w = _set_low(s, 0)
        c = (t - w * w) / (s + w)
        r = p / q
        p = 2.0 * s * r - (_PIO2_LO - 2.0 * c)
        q = _PIO4_HI - 2.0 * w
        t = _PIO4_HI - (p - q)
    return t if hx > 0 else -t


# ------------------------------------------------------------------------------------------------
# atan, atan2

_ATANHI = (
    _insert(0x3FDDAC67, 0x0561BB4F),   # atan(0.5) hi 4.63647609000806093515e-01
    _insert(0x3FE921FB, 0x54442D18),   # atan(1.0) hi 7.85398163397448278999e-01
    _insert(0x3FEF730B, 0xD281F69B),   # atan(1.5) hi 9.82793723247329054082e-01
    _insert(0x3FF921FB, 0x54442D18),   # atan(inf) hi 1.57079632679489655800e+00
)
_ATANLO = (
    _insert(0x3C7A2B7F, 0x222F65E2),   # 2.26987774529616870924e-17
    _insert(0x3C81A626, 0x33145C07),   # 3.06161699786838301793e-17
    _insert(0x3C700788, 0x7AF0CBBD),   # 1.39033110312309984516e-17
    _insert(0x3C91A626, 0x33145C07),   # 6.12323399573676603587e-17
)
_AT = (
    _insert(0x3FD55555, 0x5555550D),   #  3.33333333333329318027e-01
    _insert(0xBFC99999, 0x9998EBC4),   # -1.99999999998764832476e-01
    _insert(0x3FC24924, 0x920083FF),   #  1.42857142725034663711e-01
    _insert(0xBFBC71C6, 0xFE231671),   # -1.11111104054623557880e-01
    _insert(0x3FB745CD, 0xC54C206E),   #  9.09088713343650656196e-02
    _insert(0xBFB3B0F2, 0xAF749A6D),   # -7.69187620504482999495e-02
    _insert(0x3FB10D66, 0xA0D03D51),   #  6.66107313738753120669e-02
    _insert(0xBFADDE2D, 0x52DEFD9A),   # -5.83357013379057348645e-02
    _insert(0x3FA97B4B, 0x24760DEB),   #  4.97687799461593236017e-02
    _insert(0xBFA2B444, 0x2C6A6C2F),   # -3.65315727442169155270e-02
    _insert(0x3F90AD3A, 0xE322DA11),   #  1.62858201153657823623e-02
)


def atan(x):
    """Math.atan"""
    x = float(x)
    hx = _high(x)
    ix = hx & 0x7FFFFFFF
    if ix >= 0x44100000:                       # |x| >= 2^66
        if x != x:
            return x
        if hx > 0:
            return _ATANHI[3] + _ATANLO[3]
        return -_ATANHI[3] - _ATANLO[3]
    if ix < 0x3FDC0000:                        # |x| < 0.4375
        if ix < 0x3E400000:                    # |x| < 2^-27
            return x
        id_ = -1
    else:
        x = math.fabs(x)
        if ix < 0x3FF30000:                    # |x| < 1.1875
            if ix < 0x3FE60000:                # 7/16 <= |x| < 11/16
                id_ = 0
                x = (2.0 * x - 1.0) / (2.0 + x)
            else:                              # 11/16 <= |x| < 19/16
                id_ = 1
                x = (x - 1.0) / (x + 1.0)
        else:
            if ix < 0x40038000:                # |x| < 2.4375
                id_ = 2
                x = (x - 1.5) / (1.0 + 1.5 * x)
            else:                              # 2.4375 <= |x| < 2^66
                id_ = 3
                x = -1.0 / x
    z = x * x
    w = z * z
    s1 = z * (_AT[0] + w * (_AT[2] + w * (_AT[4] + w * (_AT[6] + w * (_AT[8] + w * _AT[10])))))
    s2 = w * (_AT[1] + w * (_AT[3] + w * (_AT[5] + w * (_AT[7] + w * _AT[9]))))
    if id_ < 0:
        return x - x * (s1 + s2)
    z = _ATANHI[id_] - ((x * (s1 + s2) - _ATANLO[id_]) - x)
    return -z if hx < 0 else z


_TINY = 1.0e-300
_PI_O_4 = _insert(0x3FE921FB, 0x54442D18)   # 7.8539816339744827900e-01
_PI_O_2 = _insert(0x3FF921FB, 0x54442D18)   # 1.5707963267948965580e+00
_PI = _insert(0x400921FB, 0x54442D18)       # 3.1415926535897931160e+00
_PI_LO = _insert(0x3CA1A626, 0x33145C07)    # 1.2246467991473531772e-16


def atan2(y, x):
    """Math.atan2(y, x)"""
    y = float(y)
    x = float(x)
    if x != x or y != y:
        return _NAN
    hx, lx = _words(x)
    ix = hx & 0x7FFFFFFF
    hy, ly = _words(y)
    iy = hy & 0x7FFFFFFF
    if ((hx - 0x3FF00000) | lx) == 0:          # x = 1.0
        return atan(y)
    m = ((hy >> 31) & 1) | ((hx >> 30) & 2)    # 2 * sign(x) + sign(y)
    if (iy | ly) == 0:                         # y = 0
        if m <= 1:
            return y                           # atan(+-0, +anything) = +-0
        if m == 2:
            return _PI + _TINY                 # atan(+0, -anything) = pi
        return -_PI - _TINY                    # atan(-0, -anything) = -pi
    if (ix | lx) == 0:                         # x = 0
        return -_PI_O_2 - _TINY if hy < 0 else _PI_O_2 + _TINY
    if ix == 0x7FF00000:                       # x = inf
        if iy == 0x7FF00000:
            return (_PI_O_4 + _TINY, -_PI_O_4 - _TINY,
                    3.0 * _PI_O_4 + _TINY, -3.0 * _PI_O_4 - _TINY)[m]
        return (0.0, -0.0, _PI + _TINY, -_PI - _TINY)[m]
    if iy == 0x7FF00000:                       # y = inf
        return -_PI_O_2 - _TINY if hy < 0 else _PI_O_2 + _TINY
    k = (iy - ix) >> 20
    if k > 60:                                 # |y/x| > 2^60
        z = _PI_O_2 + 0.5 * _PI_LO
        m &= 1
    elif hx < 0 and k < -60:                   # 0 > |y|/x > -2^-60
        z = 0.0
    else:
        z = atan(math.fabs(y / x))
    if m == 0:
        return z
    if m == 1:
        return -z
    if m == 2:
        return _PI - (z - _PI_LO)
    return (z - _PI_LO) - _PI


# ------------------------------------------------------------------------------------------------
# pow

_BP = (1.0, 1.5)
_DP_H = (0.0, _insert(0x3FE2B803, 0x40000000))   # 5.84962487220764160156e-01
_DP_L = (0.0, _insert(0x3E4CFDEB, 0x43CFD006))   # 1.35003920212974897128e-08
_TWO53 = 9007199254740992.0
_HUGE = 1.0e300
_L1 = _insert(0x3FE33333, 0x33333303)   # 5.99999999999994648725e-01
_L2 = _insert(0x3FDB6DB6, 0xDB6FABFF)   # 4.28571428578550184252e-01
_L3 = _insert(0x3FD55555, 0x518F264D)   # 3.33333329818377432918e-01
_L4 = _insert(0x3FD17460, 0xA91D4101)   # 2.72728123808534006489e-01
_L5 = _insert(0x3FCD864A, 0x93C9DB65)   # 2.30660745775561754067e-01
_L6 = _insert(0x3FCA7E28, 0x4A454EEF)   # 2.06975017800338417784e-01
_P1 = _insert(0x3FC55555, 0x5555553E)   #  1.66666666666666019037e-01
_P2 = _insert(0xBF66C16C, 0x16BEBD93)   # -2.77777777770155933842e-03
_P3 = _insert(0x3F11566A, 0xAF25DE2C)   #  6.61375632143793436117e-05
_P4 = _insert(0xBEBBBD41, 0xC5D26BF1)   # -1.65339022054652515390e-06
_P5 = _insert(0x3E663769, 0x72BEA4D0)   #  4.13813679705723846039e-08
_LG2 = _insert(0x3FE62E42, 0xFEFA39EF)    # 6.93147180559945286227e-01
_LG2_H = _insert(0x3FE62E43, 0x00000000)  # 6.93147182464599609375e-01
_LG2_L = _insert(0xBE205C61, 0x0CA86C39)  # -1.90465429995776804525e-09
_OVT = 8.0085662595372944372e-17          # -(1024 - log2(ovfl + .5ulp))
_CP = _insert(0x3FEEC709, 0xDC3A03FD)     # 9.61796693925975554329e-01 = 2/(3 ln2)
_CP_H = _insert(0x3FEEC709, 0xE0000000)   # 9.61796700954437255859e-01
_CP_L = _insert(0xBE3E2FE0, 0x145B01F5)   # -7.02846165095275826516e-09
_IVLN2 = _insert(0x3FF71547, 0x652B82FE)    # 1.44269504088896338700e+00 = 1/ln2
_IVLN2_H = _insert(0x3FF71547, 0x60000000)  # 1.44269502162933349609e+00
_IVLN2_L = _insert(0x3E54AE0B, 0xF85DDF44)  # 1.92596299112661746887e-08


def pow(x, y):  # noqa: A001
    """Math.pow / ** (JS: NaN exponent -> NaN, (+-1) ** +-inf -> NaN; never raises)."""
    x = float(x)
    y = float(y)
    if y != y:
        return _NAN
    if math.isinf(y) and (x == 1.0 or x == -1.0):
        return _NAN
    hx, lx = _words(x)
    hy, ly = _words(y)
    ix = hx & 0x7FFFFFFF
    iy = hy & 0x7FFFFFFF

    if (iy | ly) == 0:                         # x ** 0 = 1
        return 1.0
    if x != x:
        return _NAN

    # yisint: 0 not an integer, 1 odd, 2 even (only when x < 0)
    yisint = 0
    if hx < 0:
        if iy >= 0x43400000:
            yisint = 2
        elif iy >= 0x3FF00000:
            k = (iy >> 20) - 0x3FF
            if k > 20:
                j = ly >> (52 - k)
                if ((j << (52 - k)) & 0xFFFFFFFF) == ly:
                    yisint = 2 - (j & 1)
            elif ly == 0:
                j = iy >> (20 - k)
                if (j << (20 - k)) == iy:
                    yisint = 2 - (j & 1)

    if ly == 0:
        if iy == 0x7FF00000:                   # y = +-inf
            if ((ix - 0x3FF00000) | lx) == 0:
                return y - y                   # (-1) ** +-inf (caught above)
            if ix >= 0x3FF00000:               # (|x| > 1) ** +-inf = inf, 0
                return y if hy >= 0 else 0.0
            return -y if hy < 0 else 0.0       # (|x| < 1) ** -,+inf = inf, 0
        if iy == 0x3FF00000:                   # y = +-1
            if hy < 0:
                return _div(1.0, x)
            return x
        if hy == 0x40000000:                   # y = 2
            return x * x
        if hy == 0x3FE00000:                   # y = 0.5
            if hx >= 0:
                return math.sqrt(x)

    ax = math.fabs(x)
    if lx == 0:
        if ix == 0x7FF00000 or ix == 0 or ix == 0x3FF00000:   # x = +-0, +-inf, +-1
            z = ax
            if hy < 0:
                z = _div(1.0, z)
            if hx < 0:
                if ((ix - 0x3FF00000) | yisint) == 0:
                    z = _NAN                   # (-1) ** non-int
                elif yisint == 1:
                    z = -z
            return z

    n = ((hx & 0xFFFFFFFF) >> 31) - 1
    if (n | yisint) == 0:                      # (x < 0) ** non-int
        return _NAN
    s = 1.0
    if (n | (yisint - 1)) == 0:                # (-ve) ** odd int
        s = -1.0

    if iy > 0x41E00000:                        # |y| > 2^31
        if iy > 0x43F00000:                    # |y| > 2^64: must over/underflow
            if ix <= 0x3FEFFFFF:
                return _HUGE * _HUGE if hy < 0 else _TINY * _TINY
            if ix >= 0x3FF00000:
                return _HUGE * _HUGE if hy > 0 else _TINY * _TINY
        if ix < 0x3FEFFFFF:
            return s * _HUGE * _HUGE if hy < 0 else s * _TINY * _TINY
        if ix > 0x3FF00000:
            return s * _HUGE * _HUGE if hy > 0 else s * _TINY * _TINY
        # |1 - x| <= 2^-20: log(x) by x - x^2/2 + x^3/3 - x^4/4
        t = ax - 1.0
        w = (t * t) * (0.5 - t * (0.3333333333333333333333 - t * 0.25))
        u = _IVLN2_H * t
        v = t * _IVLN2_L - w * _IVLN2
        t1 = _set_low(u + v, 0)
        t2 = v - (t1 - u)
    else:
        n = 0
        if ix < 0x00100000:                    # subnormal x
            ax *= _TWO53
            n -= 53
            ix = _high(ax)
        n += (ix >> 20) - 0x3FF
        j = ix & 0x000FFFFF
        ix = j | 0x3FF00000
        if j <= 0x3988E:                       # |x| < sqrt(3/2)
            k = 0
        elif j < 0xBB67A:                      # |x| < sqrt(3)
            k = 1
        else:
            k = 0
            n += 1
            ix -= 0x00100000
        ax = _set_high(ax, ix)

        u = ax - _BP[k]
        v = _div(1.0, ax + _BP[k])
        ss = u * v
        s_h = _set_low(ss, 0)
        t_h = _insert(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0)
        t_l = ax - (t_h - _BP[k])
        s_l = v * ((u - s_h * t_h) - s_h * t_l)
        s2 = ss * ss
        r = s2 * s2 * (_L1 + s2 * (_L2 + s2 * (_L3 + s2 * (_L4 + s2 * (_L5 + s2 * _L6)))))
        r += s_l * (s_h + ss)
        s2 = s_h * s_h
        t_h = _set_low(3.0 + s2 + r, 0)
        t_l = r - ((t_h - 3.0) - s2)
        u = s_h * t_h
        v = s_l * t_h + t_l * ss
        p_h = _set_low(u + v, 0)
        p_l = v - (p_h - u)
        z_h = _CP_H * p_h
        z_l = _CP_L * p_h + p_l * _CP + _DP_L[k]
        t = float(n)
        t1 = _set_low(((z_h + z_l) + _DP_H[k]) + t, 0)
        t2 = z_l - (((t1 - t) - _DP_H[k]) - z_h)

    y1 = _set_low(y, 0)
    p_l = (y - y1) * t1 + y * t2
    p_h = y1 * t1
    z = p_l + p_h
    j, i = _words(z)
    if j >= 0x40900000:                        # z >= 1024
        if ((j - 0x40900000) | i) != 0:
            return s * _HUGE * _HUGE
        if p_l + _OVT > z - p_h:
            return s * _HUGE * _HUGE
    elif (j & 0x7FFFFFFF) >= 0x4090CC00:       # z <= -1075
        if (j & 0xFFFFFFFF) != 0xC090CC00 or i != 0:
            return s * _TINY * _TINY
        if p_l <= z - p_h:
            return s * _TINY * _TINY

    i = j & 0x7FFFFFFF
    k = (i >> 20) - 0x3FF
    n = 0
    if i > 0x3FE00000:                         # |z| > 0.5: n = [z + 0.5]
        n = j + (0x00100000 >> (k + 1))
        k = ((n & 0x7FFFFFFF) >> 20) - 0x3FF
        t = _insert(n & ~(0x000FFFFF >> k), 0)
        n = ((n & 0x000FFFFF) | 0x00100000) >> (20 - k)
        if j < 0:
            n = -n
        p_h -= t
    t = _set_low(p_l + p_h, 0)
    u = t * _LG2_H
    v = (p_l - (t - p_h)) * _LG2 + t * _LG2_L
    z = u + v
    w = v - (z - u)
    t = z * z
    t1 = z - t * (_P1 + t * (_P2 + t * (_P3 + t * (_P4 + t * _P5))))
    # V8's own parenthesisation (fdlibm: (z*t1)/(t1-two) - (w+z*w)); kept, it is what Math.pow does
    r = _div(z * t1, (t1 - 2.0) - (w + z * w))
    z = 1.0 - (r - z)
    j = _high(z)
    j += n << 20
    if (j >> 20) <= 0:
        z = _scalbn(z, n)                      # subnormal output
    else:
        z = _set_high(z, j)
    return s * z


def _div(a, b):
    """IEEE division (Python raises on / 0)."""
    if b == 0.0:
        if a != a or a == 0.0:
            return _NAN
        neg = (math.copysign(1.0, a) < 0) != (math.copysign(1.0, b) < 0)
        return -math.inf if neg else math.inf
    return a / b


def _scalbn(x, n):
    """fdlibm scalbn (round to nearest on underflow, like ldexp)."""
    try:
        return math.ldexp(x, n)
    except OverflowError:
        return math.copysign(math.inf, x)


__all__ = ['sin', 'cos', 'tan', 'asin', 'atan', 'atan2', 'pow', 'rem_pio2']
