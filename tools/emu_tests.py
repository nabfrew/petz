#!/usr/bin/env python3
"""Differential tests: the original's functions (Petz 4.exe under Unicorn, tools/emu.py) against
the Python reference tools and the JS port (faithful/*.js through node tools/emu_js.mjs).

    python tools/emu_tests.py                 all tests, default sizes
    python tools/emu_tests.py circles lines   only these
    python tools/emu_tests.py --n 5000        cases per randomised test
    python tools/emu_tests.py --no-js         skip the JS side

Each test prints `name: N compared, M mismatches` and the first few mismatches.  Exit code 1 if
anything mismatched.  See docs/reverse-engineering/emulation.md.
"""
import argparse
import base64
import json
import math
import os
import random
import re
import struct
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
from emu import Emu, EmuError  # noqa: E402

import numpy as np  # noqa: E402
import render_ballz as RB  # noqa: E402
import ballz_pose as BP  # noqa: E402

ROOT = os.path.dirname(HERE)

# ----------------------------------------------------------------------------- VAs
INIT_MATH = 0x0046BAB0
COS_BASE, SIN_BASE = 0x0064127C, 0x00640E78       # theCosTable / theSinTable (257 ints)
NORMALIZE_ANGLE = 0x0046BC80
ROUND_HALF_AWAY = 0x00430D00
RAND2, RAND_NONINCL2 = 0x0046C0E0, 0x0046C110
S_ROTATE_POINT = 0x0042B7B0
S_ROTATE_POINT_RP = 0x0042E4D0
DO_HEAD_ROTATION = 0x0042B8B0
INIT_CIRCLE_LOOKUP = 0x0043A2C0
XFILL_CIRCLE_EX = 0x0043C8A0
DRAWPORT_VTABLE = 0x005990D4
DELTA_OFFSET_MEM = 0x0063B250                     # 8 x pfvector<char> {ptr, size, cap}
WIDTH_MEM = 0x0063B458                            # u8[8385]
TRANSLATE = 0x0063B2B0                            # u8[256]


class Result:
    def __init__(self, name):
        self.name, self.n, self.bad, self.notes = name, 0, [], []

    def check(self, ok, what):
        self.n += 1
        if not ok:
            self.bad.append(what)

    def report(self, show=int(os.environ.get('SHOW', 8))):
        print('%-28s %7d compared, %d mismatches' % (self.name + ':', self.n, len(self.bad)))
        for b in self.bad[:show]:
            print('    MISMATCH', b)
        for n in self.notes:
            print('    note:', n)
        return not self.bad


def run_js(jobs):
    """Run jobs through node tools/emu_js.mjs; returns the result list."""
    for _ in range(4):
        p = subprocess.run(['node', os.path.join(HERE, 'emu_js.mjs')], input=json.dumps(jobs),
                           capture_output=True, text=True, encoding='utf-8', cwd=ROOT)
        if 'UNKNOWN: unknown error' not in p.stderr:     # Windows short of resources: again
            break
        time.sleep(2)
    if p.returncode:
        raise RuntimeError('node failed: ' + p.stderr[-2000:])
    out = json.loads(p.stdout)
    for o in out:
        if isinstance(o, dict) and 'error' in o:
            raise RuntimeError('JS error: ' + o['error'])
    return out


def s32(v):
    return v - (1 << 32) if v & 0x80000000 else v


# ============================================================================= a. RNG
def test_rand(args):
    r = Result('rand (MSVCRT/rand2)')
    seeds = [0, 1, 2, 12345, 0x7FFFFFFF, 0xFFFFFFFF, 0xDEADBEEF] + [random.Random(7).getrandbits(32) for _ in range(5)]
    N = 2000
    # 1. the harness's rand handler vs the real msvcrt.dll of this machine (Windows only)
    real = None
    if sys.platform == 'win32':
        import ctypes
        real = ctypes.cdll.msvcrt
    js = run_js([{'kind': 'rand', 'seed': s, 'n': N} for s in seeds]) if args.js else None
    for si, seed in enumerate(seeds):
        e = Emu(seed=seed)
        emu_seq = []
        for _ in range(N):                              # direct handler sequence
            e.holdrand = (e.holdrand * 214013 + 2531011) & 0xFFFFFFFF
            emu_seq.append((e.holdrand >> 16) & 0x7FFF)
        py = RB.MsvcRand(seed)
        py_seq = [py.rand() for _ in range(N)]
        r.check(emu_seq == py_seq, 'seed %d: harness vs render_ballz.MsvcRand' % seed)
        if real is not None:
            real.srand(ctypes.c_uint(seed))
            r.check([real.rand() for _ in range(N)] == py_seq, 'seed %d: msvcrt.dll vs MsvcRand' % seed)
        if js is not None:
            r.check(js[si] == py_seq, 'seed %d: faithful/petmath.js MsvcRand' % seed)
    if real is None:
        r.notes.append('msvcrt.dll not available: harness LCG not checked against the real CRT')
    # 2. rand2 / randNonInclusive2 (original code) vs a reference formula
    e = Emu(seed=1)
    py = RB.MsvcRand(1)
    rng = random.Random(11)
    for i in range(args.n):
        lo = rng.randint(-50, 50)
        hi = lo + rng.choice([rng.randint(-5, 0), rng.randint(0, 10), rng.randint(0, 40000)])
        got = e.call_s(RAND2, lo, hi)
        exp = lo if hi - lo <= 0 else lo + (py.rand() >> 2) % (hi - lo + 1)
        r.check(got == exp, 'rand2(%d,%d) = %d, ref %d' % (lo, hi, got, exp))
    r.check(e.holdrand == py.s, 'rand state after rand2 run')
    r.notes.append('rand2(lo,hi) returns lo without calling rand() when hi <= lo (docs/reverse-engineering/render.md section 11 omits this)')
    return r


# ============================================================================= b. trig & rotation
def init_math_emu(seed=1):
    e = Emu(seed=seed)
    e.init_math()
    return e


def test_phrases(args):
    """VoicePhraseHistory::PushPhrase 0x0056C1E0 and VoicePhraseVector_Get 0x0056C310: the list of
    words a pet remembers, newest first, against petsensors.push_phrase."""
    import petsensors as PS
    r = Result('phrases (PushPhrase)')
    rng = random.Random(5)
    for _ in range(50):
        e = Emu()
        vec, tok, out = e.alloc(16), e.alloc(16), e.alloc(16)
        pet = type('P', (), {})()
        pet.voice = []
        frame = 0
        for _k in range(rng.randrange(1, 12)):
            frame += rng.randrange(1, 300)
            phrase = rng.randrange(-2, 130)
            e.call(0x0056C130, phrase, frame, this=tok)
            e.call(0x0056C1E0, tok, this=vec)
            pet.frame = lambda f=frame: f
            PS.SensorsMixin.push_phrase(pet, phrase)
            p = e.u32(vec)
            orig = [(e.s32(p + 16 * i + 4), e.s32(p + 16 * i + 8)) for i in range(e.u32(vec + 4))]
            r.check(orig == [(v.phrase, v.frame) for v in pet.voice], 'the list after a push')
            got = e.call(0x0056C310, 0, out, this=vec) & 0xFF
            r.check((got, e.s32(out + 8)) == (1, pet.voice[0].frame), 'the first is the newest')
    return r


def test_trig(args):
    r = Result('InitMath sin/cos tables')
    e = init_math_emu()
    cos = e.s32s(COS_BASE, 257)
    sin = e.s32s(SIN_BASE, 257)
    for name, C, S in (('ballz_pose', BP.COS, BP.SIN), ('render_ballz', RB.COS, RB.SIN)):
        for i in range(257):
            r.check(cos[i] == C[i - 128], '%s cos[%d]: orig %d ref %d' % (name, i - 128, cos[i], C[i - 128]))
            r.check(sin[i] == S[i - 128], '%s sin[%d]: orig %d ref %d' % (name, i - 128, sin[i], S[i - 128]))
    if args.js:
        j = run_js([{'kind': 'trig'}])[0]
        for i in range(257):
            r.check(cos[i] == j['cos'][i], 'petmath.js cos[%d]' % (i - 128))
            r.check(sin[i] == j['sin'][i], 'petmath.js sin[%d]' % (i - 128))
    # the same tables at 64-bit x87 precision (FPCW 0x37F): does the precision mode matter?
    e2 = Emu(fpcw=0x037F)
    e2.init_math()
    if e2.s32s(COS_BASE, 257) != e.s32s(COS_BASE, 257) or e2.s32s(SIN_BASE, 257) != e.s32s(SIN_BASE, 257):
        r.notes.append('tables differ between 53-bit and 64-bit x87 precision')
    else:
        r.notes.append('tables identical at 53-bit and 64-bit x87 precision')
    return r


def test_angles(args):
    r = Result('NormalizeAngle/RoundHalfAway')
    e = init_math_emu()
    rng = random.Random(3)
    xs = list(range(-1100, 1101)) + [rng.randint(-2 ** 31, 2 ** 31 - 1) for _ in range(args.n)]
    xs += [-2 ** 31 + 1, 2 ** 31 - 1 - 0x7F]
    js = run_js([{'kind': 'normAngle', 'xs': xs}])[0] if args.js else None
    for i, a in enumerate(xs):
        got = e.call_s(NORMALIZE_ANGLE, a)
        exp = BP.norm_angle(a)
        r.check(got == exp, 'NormalizeAngle(%d) = %d, ballz_pose %d' % (a, got, exp))
        if -2 ** 24 < a < 2 ** 24:          # render_ballz/petmath use Python/JS ints: only sane ranges
            r.check(got == RB.normalize_angle(a), 'NormalizeAngle(%d): render_ballz %d' % (a, RB.normalize_angle(a)))
            if js is not None:
                r.check(got == js[i], 'NormalizeAngle(%d): petmath.js %d' % (a, js[i]))
    ds = [k * 0.5 for k in range(-400, 401)] + [k * 0.25 for k in range(-40, 41)]
    ds += [rng.uniform(-1e6, 1e6) for _ in range(args.n)] + [rng.uniform(-3, 3) for _ in range(args.n)]
    ds += [0.49999999999999994, -0.49999999999999994, 1e-300, -1e-300, 2.5000000000000004, 1e9 + 0.5]
    js = run_js([{'kind': 'xround', 'xs': ds}])[0] if args.js else None
    for i, x in enumerate(ds):
        got = e.call_s(ROUND_HALF_AWAY, ('d', x))
        r.check(got == BP.xround(x), 'RoundHalfAway(%r) = %d, ballz_pose %d' % (x, got, BP.xround(x)))
        r.check(got == RB.round_half_away(x), 'RoundHalfAway(%r): render_ballz' % x)
        if js is not None:
            r.check(got == js[i], 'RoundHalfAway(%r): petmath.js %d' % (x, js[i]))
    return r


def test_rotate(args):
    r = Result('sRotatePoint/DoHeadRotation')
    e = init_math_emu()
    rng = random.Random(5)
    v = e.alloc(12)
    hp = e.alloc(12)
    cen = e.alloc(10)
    rp = e.alloc(16)
    this = e.alloc(0x100)
    cases = []
    for i in range(args.n):
        big = rng.random() < 0.2
        lim = 2 ** 22 if big else 3000
        vec = [rng.randint(-lim, lim) for _ in range(3)]
        angs = [rng.choice([0, rng.randint(-128, 128)]) for _ in range(4)]
        cases.append((vec, angs))
    jsr = run_js([{'kind': 'rotate', 'cases': [[c[0]] + c[1] for c in cases]}])[0] if args.js else None
    for i, (vec, angs) in enumerate(cases):
        e.write(v, struct.pack('<3i', *vec))
        e.call(S_ROTATE_POINT, v, *angs)
        got = list(struct.unpack('<3i', e.read(v, 12)))
        exp = list(vec)
        BP.rotate_point(exp, *angs)
        r.check(got == exp, 'sRotatePoint(%s, %s) = %s, ballz_pose %s' % (vec, angs, got, exp))
        exp2 = RB.s_rotate_point(list(vec), *angs)
        r.check(got == exp2, 'sRotatePoint(%s, %s): render_ballz %s' % (vec, angs, exp2))
        if jsr is not None:
            r.check(got == jsr[i], 'sRotatePoint(%s, %s): pose.js %s' % (vec, angs, jsr[i]))
        # RotateParams overload: (rot, tilt, roll, after) -> sRotatePoint(v, rp0, rp2, rp1, rp3)
        e.write(v, struct.pack('<3i', *vec))
        e.write(rp, struct.pack('<4i', *angs))
        e.call(S_ROTATE_POINT_RP, v, rp)
        got = list(struct.unpack('<3i', e.read(v, 12)))
        exp = list(vec)
        BP.rotate_point(exp, angs[0], angs[2], angs[1], angs[3])
        r.check(got == exp, 'sRotatePoint(RotateParams %s) on %s = %s, ref %s' % (angs, vec, got, exp))
    hcases = []
    for i in range(args.n):
        vec = [rng.randint(-3000, 3000) for _ in range(3)]
        h = [rng.choice([0, rng.randint(-128, 128)]) for _ in range(3)]
        c = [rng.randint(-500, 500) for _ in range(3)] if rng.random() < 0.5 else None
        hcases.append((vec, h, c))
    jsh = run_js([{'kind': 'headRotation', 'cases': [list(c) for c in hcases]}])[0] if args.js else None
    for i, (vec, h, c) in enumerate(hcases):
        e.write(v, struct.pack('<3i', *vec))
        e.write(hp, struct.pack('<3i', *h))
        if c is not None:
            e.write(cen, struct.pack('<3h', *c) + b'\0\0\0\0')
        e.call(DO_HEAD_ROTATION, v, hp, cen if c is not None else 0, this=this)
        got = list(struct.unpack('<3i', e.read(v, 12)))
        exp = list(vec)
        BP.head_rotation(exp, h, c)
        r.check(got == exp, 'DoHeadRotation(%s, %s, %s) = %s, ballz_pose %s' % (vec, h, c, got, exp))
        if c is None:
            exp2 = RB.do_head_rotation(list(vec), h)
            r.check(got == exp2, 'DoHeadRotation(%s, %s): render_ballz %s' % (vec, h, exp2))
        if jsh is not None:
            r.check(got == jsh[i], 'DoHeadRotation(%s, %s, %s): pose.js %s' % (vec, h, c, jsh[i]))
    return r


# ============================================================================= c. circles
class EmuDraw:
    """The original's XDrawPort on emulated memory.  One emulated port object per row-bytes value
    (the per-port offset tables depend only on rb); bits, size and origin are set per case."""
    GUARD = 0x4000

    def __init__(self, seed):
        self.e = e = Emu(seed=seed)
        e.init_math()                       # srand(0); InitMath does not call rand
        e.holdrand = seed & 0xFFFFFFFF
        self.ports = {}
        self.buf_size = 0
        self.buf = None
        self.crb = e.alloc(0x40)
        self.clip = e.alloc(0x40)
        self.texoff = e.alloc(8)
        self.tex = e.alloc(0x200)
        self.tiled = e.alloc(0x200)
        self.texmem = e.alloc(256 * 260 + 2 * self.GUARD)
        self.port(64)                       # builds the static tables (58695 rand() calls)
        self.rand_calls_tables = e.rand_calls

    def port(self, rb):
        if rb not in self.ports:
            e = self.e
            p = e.alloc(0x100)
            e.w32(p, DRAWPORT_VTABLE)
            e.w32(p + 8, 8)
            e.w32(p + 0x14, rb)
            e.w32(p + 0x18, 1)
            e.w32(p + 0x1C, rb)
            e.call(INIT_CIRCLE_LOOKUP, this=p)
            self.ports[rb] = p
        return self.ports[rb]

    def static_tables(self):
        e = self.e
        ind = []
        for k in range(8):
            ptr = e.u32(DELTA_OFFSET_MEM + 12 * k)
            ind.append([b - 256 if b >= 128 else b for b in e.read(ptr, RB.NROWS)])
        return ind, list(e.read(WIDTH_MEM, RB.NROWS))

    def port_offsets(self, rb):
        p = self.port(rb)
        return [self.e.s16s(self.e.u32(p + 0x2C + 12 * k), RB.NROWS) for k in range(8)]


def crb_bytes(c, tex, texoff, clip):
    return struct.pack('<iiiiIiB3xi4iIiiI', c['mode'], c['color'], c['outline'], c['fuzz'], tex,
                       c['add'], 1 if c['flag'] else 0, c['type'], *c['rect'], texoff,
                       c['angle'], c['cut'], clip)


def read_crb(e, a):
    f = struct.unpack('<iiiiIiB3xi4iIiiI', e.read(a, 0x40))
    return dict(mode=f[0], color=f[1], outline=f[2], fuzz=f[3], add=f[5], flag=f[6], type=f[7],
                rect=list(f[8:12]), angle=f[13], cut=f[14])


def gen_circle_case(rng, with_tex=True):
    W, H = rng.randint(8, 220), rng.randint(8, 220)
    org = (rng.choice([0, 0, rng.randint(-20, 20)]), rng.choice([0, 0, rng.randint(-20, 20)]))
    d = rng.choice([rng.randint(0, 12), rng.randint(0, 70), rng.randint(60, 140)])
    if rng.random() < 0.8:                  # inside the port (mostly)
        L = rng.randint(-org[0], max(-org[0], W - org[0] - d - 1))
        T = rng.randint(-org[1], max(-org[1], H - org[1] - d - 1))
    else:
        L, T = rng.randint(-org[0] - 30, W), rng.randint(-org[1] - 30, H)
    ty = rng.choice([-5, -4, -3, -2, -1, -1, 0, 1, 1, 2, 2, 3, 4, 6, 9, 40])
    c = dict(mode=0, color=rng.choice([0, 8, 9, 255, rng.randint(0, 255), rng.randint(10, 149)]),
             outline=rng.choice([0, 255, rng.randint(0, 255)]), fuzz=rng.choice([-1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 9]),
             add=0, flag=False, type=ty, rect=[L, T, L + d + 1, T + d + 1], angle=0, cut=0,
             texoff=None, tex=False, clip=None)
    if ty == -4:
        c['angle'] = rng.choice([0, 1, 2, 3, 64, -64, 125, 126, -126, 128, -128, rng.randint(-400, 400)])
        c['cut'] = rng.randint(-1, d + 4)
    tex = None
    if with_tex and ty not in (-4, -3) and rng.random() < 0.35:
        tw, th = rng.choice([(256, 256), (128, 128), (200, 160), (64, 96)])
        rb = (tw + 3) & ~3
        mem = bytes(rng.randint(0, 255) if rng.random() < 0.5 else rng.randint(0, 12) for _ in range(rb * th))
        tex = dict(w=tw, h=th, rb=rb, tile_w=rng.choice([tw // 2, tw // 4, 37]),
                   tile_h=rng.choice([th // 2, th // 4, 41]), mem=mem)
        c['tex'] = True
        c['add'] = rng.choice([0, 0, 10, 20, 130, rng.randint(0, 255)])
        c['flag'] = rng.random() < 0.5
        if rng.random() < 0.6:
            c['texoff'] = [rng.choice([0, rng.randint(-400, 400)]), rng.choice([0, rng.randint(-400, 400)])]
    if rng.random() < 0.15 and ty not in (-3,):
        dc = rng.randint(2, 60)
        cx, cy = (L + L + d) // 2 + rng.randint(-10, 10), (T + T + d) // 2 + rng.randint(-10, 10)
        c['clip'] = dict(mode=0, color=rng.randint(0, 255), outline=rng.randint(0, 255),
                         fuzz=rng.randint(0, 7), add=0, flag=False, type=rng.choice([-1, 1, 2, 3, 5]),
                         rect=[cx - dc // 2, cy - dc // 2, cx - dc // 2 + dc + 1, cy - dc // 2 + dc + 1],
                         angle=0, cut=0)
        if rng.random() < 0.3:
            c['outline'] = -1
    return dict(W=W, H=H, origin=org, fill=rng.randint(0, 255), crb=c, tex=tex)


def py_circle(tables, cs, translate):
    port = RB.Port(cs['W'], cs['H'], cs['fill'], cs['origin'])
    port.init_circle_lookup(tables)
    port.translate = list(translate)
    c = cs['crb']
    crb = RB.new_crb(**{k: (list(v) if isinstance(v, list) else v) for k, v in c.items()
                        if k not in ('tex', 'clip')})
    if c['clip']:
        crb['clip'] = RB.new_crb(**{k: (list(v) if isinstance(v, list) else v) for k, v in c['clip'].items()})
    if cs['tex']:
        t = cs['tex']
        crb['tex'] = RB.Texture(__import__('numpy').frombuffer(t['mem'], 'uint8').copy(), t['w'], t['h'],
                                t['rb'], t['tile_w'], t['tile_h'])
    ok = RB.fill_circle_ex(port, crb)
    return dict(ok=bool(ok), mem=port.mem.tobytes(), rect=list(crb['rect']), fuzz=crb['fuzz'],
                angle=crb['angle'], texoff=list(crb['texoff']) if crb.get('texoff') else None)


def emu_circle(ed, cs):
    e = ed.e
    W, H = cs['W'], cs['H']
    rb = (W + 3) & ~3
    p = ed.port(rb)
    n = rb * H
    G = ed.GUARD
    if ed.buf is None or ed.buf_size < n:
        ed.buf = e.alloc(n + 2 * G + 0x10000)
        ed.buf_size = n + 0x10000
    bits = ed.buf + G
    e.write(ed.buf, b'\xCD' * G + bytes([cs['fill']]) * n + b'\xCD' * G)
    e.w32(p + 0x0C, cs['origin'][0])
    e.w32(p + 0x10, cs['origin'][1])
    e.w32(p + 0x14, W)
    e.w32(p + 0x18, H)
    e.w32(p + 0x20, n)
    e.w32(p + 0x94, bits)
    c = cs['crb']
    tex = texoff = clip = 0
    if cs['tex']:
        t = cs['tex']
        tex = ed.tex
        e.w32(tex, DRAWPORT_VTABLE)
        e.w32(tex + 0x14, t['w'])
        e.w32(tex + 0x18, t['h'])
        e.w32(tex + 0x1C, t['rb'])
        e.w32(tex + 0x94, ed.texmem + G)
        e.w32(tex + 0x134, ed.tiled)
        e.w32(ed.tiled + 0x17C, t['tile_w'])
        e.w32(ed.tiled + 0x180, t['tile_h'])
        e.write(ed.texmem, b'\0' * G + t['mem'] + b'\0' * G)
    if c['texoff'] is not None:
        texoff = ed.texoff
        e.write(texoff, struct.pack('<2i', *c['texoff']))
    if c['clip']:
        clip = ed.clip
        e.write(clip, crb_bytes(c['clip'], 0, 0, 0))
    e.write(ed.crb, crb_bytes(c, tex, texoff, clip))
    ok = e.call(XFILL_CIRCLE_EX, ed.crb, this=p) & 0xFF
    out = read_crb(e, ed.crb)
    raw = e.read(ed.buf, n + 2 * G)
    guard_hit = raw[:G] != b'\xCD' * G or raw[G + n:] != b'\xCD' * G
    return dict(ok=bool(ok), mem=raw[G:G + n], rect=out['rect'], fuzz=out['fuzz'], angle=out['angle'],
                texoff=list(struct.unpack('<2i', e.read(texoff, 8))) if texoff else None,
                guard=guard_hit)


def first_diff(a, b, rb):
    for i in range(min(len(a), len(b))):
        if a[i] != b[i]:
            return 'byte %d (row %d col %d): orig %d ref %d' % (i, i // rb, i % rb, a[i], b[i])
    return 'length'


def test_circles(args):
    r = Result('circle tables + XFillCircleEx')
    seed = 1
    ed = EmuDraw(seed)
    r.check(ed.rand_calls_tables == 58695, 'static tables used %d rand() calls, docs say 58695'
            % ed.rand_calls_tables)
    tables = RB.CircleTables(RB.MsvcRand(seed))
    ind, width = ed.static_tables()
    for k in range(8):
        got, exp = ind[k], [int(v) for v in tables.ind[k]]
        bad = [i for i in range(RB.NROWS) if got[i] != exp[i]]
        r.check(not bad, 'ind[%d]: %d rows differ, first row %s' % (k, len(bad), bad[:1]))
    bad = [i for i in range(RB.NROWS) if width[i] != int(tables.width[i]) & 0xFF]
    r.check(not bad, 'width: %d rows differ, first %s' % (len(bad), bad[:1]))
    if args.js:
        j = run_js([{'kind': 'circleTables', 'seed': seed}])[0]
        r.check(j['ind'] == [[int(v) for v in tables.ind[k]] for k in range(8)], 'render.js CircleTables ind')
        r.check(j['width'] == [int(v) for v in tables.width], 'render.js CircleTables width')
    for rb in (8, 64, 200, 224):
        got = ed.port_offsets(rb)
        p = RB.Port(rb, 1)
        p.init_circle_lookup(tables)
        for k in range(8):
            exp = [int(v) for v in p.off[k][:RB.NROWS]]
            bad = [i for i in range(RB.NROWS) if got[k][i] != exp[i]]
            r.check(not bad, 'port offsets rb=%d k=%d: %d differ, first %s' % (rb, k, len(bad), bad[:1]))
    # random fills
    rng = random.Random(1234)
    translate = list(range(256))
    rng.shuffle(translate)
    ed.e.write(TRANSLATE, bytes(translate))
    cases = [gen_circle_case(rng) for _ in range(args.n)]
    js = None
    if args.js:
        jcases = []
        for cs in cases:
            jc = dict(cs, translate=translate)
            if cs['tex']:
                jc['tex'] = dict(cs['tex'], mem=base64.b64encode(cs['tex']['mem']).decode())
            jcases.append(jc)
        js = run_js([{'kind': 'circles', 'seed': seed, 'cases': jcases}])[0]
    guard = ub = 0
    for i, cs in enumerate(cases):
        c = cs['crb']
        if c['clip'] and c['type'] - 1 < 0:
            L, T, R, B = c['rect']
            f = min(max(c['fuzz'], 0), 7)
            d = R - L - 1 if (R - L) + f - 1 <= 0x7F else 0x80 - f - 1
            if d - 2 * (c['type'] - 1) > RB.MAXD and R - L > 1:
                # XDrawClipCircle with t = type-1 < 0 reads the widths of diameter d-2t > 129:
                # past the end of sCircleWidthMemory (other globals).  Undefined for the port.
                ub += 1
                continue
        o = emu_circle(ed, cs)
        try:
            p = py_circle(tables, cs, translate)
        except Exception as ex:             # noqa: BLE001
            p = dict(ok='%s: %s' % (type(ex).__name__, ex), mem=b'', rect=None, fuzz=None, angle=None,
                     texoff=None)
        guard += o['guard']
        rb = (cs['W'] + 3) & ~3
        desc = 'case %d (W=%d H=%d org=%s crb=%s tex=%s)' % (
            i, cs['W'], cs['H'], cs['origin'], {k: v for k, v in cs['crb'].items() if k != 'tex'}, bool(cs['tex']))
        same = (o['ok'] == p['ok'] and o['mem'] == p['mem'] and o['rect'] == p['rect'] and o['fuzz'] == p['fuzz']
                and o['angle'] == p['angle'] and o['texoff'] == p['texoff'])
        if not same:
            why = []
            if o['ok'] != p['ok']:
                why.append('ok %s/%s' % (o['ok'], p['ok']))
            if o['mem'] != p['mem']:
                why.append(first_diff(o['mem'], p['mem'], rb) + ' (%d px)' % sum(
                    1 for a, b in zip(o['mem'], p['mem']) if a != b))
            for k in ('rect', 'fuzz', 'angle', 'texoff'):
                if o[k] != p[k]:
                    why.append('%s %s/%s' % (k, o[k], p[k]))
            r.check(False, desc + ': ' + '; '.join(why))
        else:
            r.check(True, '')
        if js is not None:
            jm = base64.b64decode(js[i]['mem'])
            jsame = (js[i]['ok'] == o['ok'] and jm == o['mem'] and js[i]['rect'] == o['rect']
                     and js[i]['fuzz'] == o['fuzz'] and js[i]['angle'] == o['angle']
                     and (js[i]['texoff'] or None) == o['texoff'])
            r.check(jsame, 'render.js ' + desc + (': ' + first_diff(o['mem'], jm, rb) if jm != o['mem'] else ''))
    if ub:
        r.notes.append('%d clip cases skipped: inner diameter d-2t > 129 reads past the circle tables '
                       '(undefined in the original, see docs/reverse-engineering/emulation.md)' % ub)
    if guard:
        r.notes.append('%d cases wrote outside the port buffer in the original (dropped by the port)' % guard)
    return r


# ============================================================================= d. lines, whiskers
XDRAW_LINE_LRB = 0x0043D800
XDRAW_LINE_1PX = 0x0043CF90
XDRAW_WHISKER = 0x0043D170


def lrb_bytes(l, tex):
    return struct.pack('<iiiiIiB3x8i', l['mode'], l['colour'], l['left'], l['fuzz'], tex, l['tex_base'],
                       1 if l['tex_low'] else 0, l['x1'], l['y1'], l['x2'], l['y2'], l['w1'], l['w2'],
                       l['right'], l['outline'])


def gen_line_case(rng):
    W, H = rng.randint(6, 200), rng.randint(6, 200)
    org = (rng.choice([0, 0, rng.randint(-15, 15)]), rng.choice([0, 0, rng.randint(-15, 15)]))

    def pt():
        return [rng.randint(-org[0] - 20, W - org[0] + 20) if rng.random() < 0.2 else rng.randint(-org[0], W - org[0] - 1),
                rng.randint(-org[1] - 20, H - org[1] + 20) if rng.random() < 0.2 else rng.randint(-org[1], H - org[1] - 1)]
    p1 = pt()
    p2 = pt() if rng.random() < 0.9 else [p1[0] + rng.randint(-2, 2), p1[1] + rng.randint(-2, 2)]
    l = dict(mode=rng.choice([0, 0, 0, 0, 3]), colour=rng.choice([0, 8, 9, 255, rng.randint(0, 255)]),
             left=rng.choice([-1, 0, 8, 9, 255, rng.randint(0, 255)]),
             right=rng.choice([-1, 0, 8, 9, 255, rng.randint(0, 255)]),
             fuzz=rng.choice([-2, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]), tex_base=0, tex_low=False,
             x1=p1[0], y1=p1[1], x2=p2[0], y2=p2[1],
             w1=rng.choice([1, 1, 2, 3, rng.randint(1, 40), rng.randint(1, 127)]),
             w2=rng.choice([1, 1, 2, 3, rng.randint(1, 40), rng.randint(1, 127)]),
             outline=rng.choice([-1, -1, 0, 0, 1, 1, 2]))
    tex = None
    if rng.random() < 0.3:
        tw, th = rng.choice([(256, 256), (64, 64), (100, 40), (31, 200)])
        pix = bytes(rng.randint(0, 255) if rng.random() < 0.5 else rng.randint(0, 12) for _ in range(tw * th))
        tex = dict(w=tw, h=th, pix=pix)          # top-down rows of tw bytes
        l['tex_base'] = rng.choice([0, 0, 10, 30, rng.randint(0, 255)])
        l['tex_low'] = rng.random() < 0.5
    return dict(W=W, H=H, origin=org, fill=rng.randint(0, 255), lrb=l, tex=tex)


def setup_port(ed, W, H, origin, fill):
    e = ed.e
    rb = (W + 3) & ~3
    p = ed.port(rb)
    n = rb * H
    G = ed.GUARD
    if ed.buf is None or ed.buf_size < n:
        ed.buf = e.alloc(n + 2 * G + 0x10000)
        ed.buf_size = n + 0x10000
    e.write(ed.buf, b'\xCD' * G + bytes([fill]) * n + b'\xCD' * G)
    e.w32(p + 0x0C, origin[0])
    e.w32(p + 0x10, origin[1])
    e.w32(p + 0x14, W)
    e.w32(p + 0x18, H)
    e.w32(p + 0x20, n)
    e.w32(p + 0x94, ed.buf + G)
    return p, n


def read_port(ed, n):
    G = ed.GUARD
    raw = ed.e.read(ed.buf, n + 2 * G)
    return raw[G:G + n], raw[:G] != b'\xCD' * G or raw[G + n:] != b'\xCD' * G


def emu_line(ed, cs):
    e = ed.e
    p, n = setup_port(ed, cs['W'], cs['H'], cs['origin'], cs['fill'])
    tex = 0
    if cs['tex']:
        t = cs['tex']
        rb = (t['w'] + 3) & ~3
        mem = b''.join(t['pix'][(t['h'] - 1 - k) * t['w']:(t['h'] - k) * t['w']] + b'\0' * (rb - t['w'])
                       for k in range(t['h']))
        tex = ed.tex
        e.w32(tex, DRAWPORT_VTABLE)
        e.w32(tex + 0x0C, 0)
        e.w32(tex + 0x10, 0)
        e.w32(tex + 0x14, t['w'])
        e.w32(tex + 0x18, t['h'])
        e.w32(tex + 0x1C, rb)
        e.w32(tex + 0x94, ed.texmem + ed.GUARD)
        e.write(ed.texmem + ed.GUARD, mem)
    e.write(ed.crb, lrb_bytes(cs['lrb'], tex))
    e.call(XDRAW_LINE_LRB, ed.crb, this=p)
    mem, guard = read_port(ed, n)
    return dict(mem=mem, guard=guard, fuzz=e.s32(ed.crb + 0xC), rand=e.holdrand)


def py_line(cs, translate, statics, rng):
    import numpy as np
    port = RB.Port(cs['W'], cs['H'], cs['fill'], cs['origin'])
    l = dict(cs['lrb'])
    if cs['tex']:
        t = cs['tex']
        l['texture'] = dict(pixels=np.frombuffer(t['pix'], np.uint8).reshape(t['h'], t['w']))
    else:
        l['texture'] = None
    RB.draw_line_lrb(port, l, translate, statics, rng)
    return dict(mem=port.mem.tobytes(), fuzz=l['fuzz'], rand=rng.s)


def test_lines(args):
    r = Result('XDrawLine(LineRenderBlock)')
    seed = 77
    ed = EmuDraw(seed)
    py_rng = RB.MsvcRand(seed)
    RB.CircleTables(py_rng)                     # same rand() consumption as the emulated port setup
    rng = random.Random(4321)
    translate = list(range(256))
    rng.shuffle(translate)
    ed.e.write(TRANSLATE, bytes(translate))
    statics = RB.LineStatics()
    cases = [gen_line_case(rng) for _ in range(args.n)]
    js = None
    if args.js:
        jc = [dict(cs, tex=dict(cs['tex'], pix=base64.b64encode(cs['tex']['pix']).decode()) if cs['tex'] else None)
              for cs in cases]
        js = run_js([{'kind': 'lines', 'seed': seed, 'translate': translate, 'cases': jc}])[0]
    guard = 0
    for i, cs in enumerate(cases):
        o = emu_line(ed, cs)
        desc = 'case %d (W=%d H=%d org=%s lrb=%s tex=%s)' % (
            i, cs['W'], cs['H'], cs['origin'], cs['lrb'], (cs['tex']['w'], cs['tex']['h']) if cs['tex'] else None)
        try:
            p = py_line(cs, translate, statics, py_rng)
        except IndexError as ex:
            r.check(False, desc + ': reference raised IndexError %s' % ex)
            py_rng.s = o['rand']
            continue
        guard += o['guard']
        rb = (cs['W'] + 3) & ~3
        for side, q in (('', p), ('render.js ', js[i] if js else None)):
            if q is None:
                continue
            mem = q['mem'] if isinstance(q['mem'], bytes) else base64.b64decode(q['mem'])
            why = []
            if o['mem'] != mem:
                why.append(first_diff(o['mem'], mem, rb) + ' (%d px)' % sum(
                    1 for a, b in zip(o['mem'], mem) if a != b))
            if o['fuzz'] != q['fuzz']:
                why.append('fuzz %d/%d' % (o['fuzz'], q['fuzz']))
            if o['rand'] != q['rand']:
                why.append('rand state %08X/%08X' % (o['rand'], q['rand']))
            r.check(not why, side + desc + ': ' + '; '.join(why))
        if o['rand'] != p['rand']:
            py_rng.s = o['rand']
    if guard:
        r.notes.append('%d cases wrote outside the port buffer in the original' % guard)
    return r


def test_whiskers(args):
    r = Result('XDrawWhiskerLine/XDrawLine')
    seed = 99
    ed = EmuDraw(seed)
    py_rng = RB.MsvcRand(seed)
    RB.CircleTables(py_rng)
    rng = random.Random(555)
    e = ed.e
    cases = []
    for i in range(args.n):
        W, H = rng.randint(4, 160), rng.randint(4, 160)
        org = (rng.choice([0, rng.randint(-10, 10)]), rng.choice([0, rng.randint(-10, 10)]))

        def pt():
            return [rng.randint(-org[0] - 3, W - org[0] + 2), rng.randint(-org[1] - 3, H - org[1] + 2)]
        p1, p2 = pt(), pt()
        if rng.random() < 0.05:
            p2 = list(p1)
        cases.append(dict(W=W, H=H, origin=org, fill=rng.randint(0, 255), p1=p1, p2=p2,
                          colour=rng.randint(0, 0x1FF), whisker=rng.random() < 0.7,
                          tick=rng.choice([0, 6, -6, 12, rng.randint(-50, 50)])))
    js = run_js([{'kind': 'whiskers', 'seed': seed, 'cases': cases}])[0] if args.js else None
    for i, cs in enumerate(cases):
        W, H, org, p1, p2, colour = cs['W'], cs['H'], cs['origin'], cs['p1'], cs['p2'], cs['colour']
        p, n = setup_port(ed, W, H, org, cs['fill'])
        port = RB.Port(W, H, cs['fill'], org)
        if cs['whisker']:
            e.write(ed.crb, struct.pack('<6i', cs['tick'], p1[0], p1[1], p2[0], p2[1], colour))
            e.call(XDRAW_WHISKER, ed.crb, this=p)
            RB.draw_whisker(port.view(), dict(tick=cs['tick'], x1=p1[0], y1=p1[1], x2=p2[0], y2=p2[1],
                                              colour=colour), py_rng, org)
            what = 'whisker tick=%d' % cs['tick']
        else:
            e.write(ed.crb, struct.pack('<4i', p1[0], p1[1], p2[0], p2[1]))
            e.call(XDRAW_LINE_1PX, ed.crb, ed.crb + 8, colour, this=p)
            RB.draw_line_1px(port.view(), p1, p2, colour, org)
            what = 'XDrawLine'
        mem, guard = read_port(ed, n)
        desc = 'case %d %s W=%d H=%d org=%s %s->%s colour=%d' % (i, what, W, H, org, p1, p2, colour)
        for side, m2, rs in (('', port.mem.tobytes(), py_rng.s),
                             ('render.js ', base64.b64decode(js[i]['mem']) if js else None, js[i]['rand'] if js else None)):
            if m2 is None:
                continue
            why = []
            if mem != m2:
                why.append(first_diff(mem, m2, (W + 3) & ~3))
            if guard:
                why.append('original wrote outside the buffer')
            if e.holdrand != rs:
                why.append('rand state')
            r.check(not why, side + desc + ': ' + '; '.join(why))
        py_rng.s = e.holdrand
    return r


# ============================================================================= e. ZOrder
ZORDER = 0x0042D9C0


def gen_zorder_case(rng):
    nb = rng.randint(1, 70)
    nadd = rng.choice([0, 0, rng.randint(1, 12)])
    add_active = [rng.choice([-1, 0, 50, 100]) for _ in range(nadd)]
    nact = rng.randint(0, nadd)
    n = nb + nact

    def kb():
        return rng.randrange(n) if rng.random() < 0.85 else -1
    key = [kb() for _ in range(10)]
    eyes = [kb(), kb()]
    zr = rng.choice([0, rng.randint(1, 40), rng.randint(40, 400)])
    z0 = [rng.randint(-200, 200) for _ in range(n)]
    frames = []
    for f in range(rng.randint(1, 6)):
        z = [max(-0x8000, min(0x7FFF, v + rng.randint(-15, 15))) for v in (z0 if f == 0 else frames[-1]['z'])]
        if rng.random() < 0.3:                     # ties and near-ties
            for _ in range(n // 3):
                i, j = rng.randrange(n), rng.randrange(n)
                z[i] = z[j] + rng.randint(-4, 4)
        frames.append(dict(z=z, zrange=zr if rng.random() < 0.9 else rng.randint(0, 300),
                           tol=0 if f == 0 else rng.choice([4, 4, 4, 0])))
    # Linez computes the chain bytes from [Key Balls] (docs/reverse-engineering/lnz.md): +0x89D = tongue1, tongue2 and
    # chin >= 0; +0x89E = tongue1, tongue2 and jaw >= 0.  (A chain with a -1 ball would read the
    # original's stack below its pos[] array.)
    tongue = key[4] >= 0 and key[5] >= 0
    return dict(nb=nb, n=n, addActive=add_active, nact=nact, key=key, eyes=eyes,
                slope=rng.choice([0, 0, rng.randint(-60, 60)]), hasJaw=tongue and key[3] >= 0,
                hasChin=tongue and key[6] >= 0, frames=frames)


class _FakeLinez:
    pass


def test_zorder(args):
    r = Result('XBallz::ZOrder')
    e = Emu()
    rng = random.Random(2468)
    cases = [gen_zorder_case(rng) for _ in range(max(1, args.n // 2))]
    js = run_js([{'kind': 'zorder', 'cases': cases}])[0] if args.js else None
    xb = e.alloc(0xB300)
    lz = e.alloc(0x3300)
    fx = e.alloc(0x600)
    recs = e.alloc(10 * 512)
    frames = 0
    for ci, cs in enumerate(cases):
        n, nb = cs['n'], cs['nb']
        e.write(xb, b'\0' * 0xB300)
        e.write(lz, b'\0' * 0x3300)
        e.write(xb + 0x9A20, struct.pack('<512i', *range(512)))
        e.write(xb + 0xAA20, struct.pack('<512i', *([9999] * 512)))
        e.w32(xb + 0x150, nb)
        e.w32(xb + 0x10C0, cs['nact'])
        e.w32(xb + 0x184, lz)
        for k, a in enumerate(cs['addActive']):
            e.w32(xb + 0x9CC + 4 * k, a)
        for k in range(10):
            e.w32(lz + 0x874 + 4 * k, cs['key'][k])
        e.w32(lz + 0x8A0, cs['eyes'][0])
        e.w32(lz + 0x8A4, cs['eyes'][1])
        e.w8(lz + 0x89D, cs['hasChin'])
        e.w8(lz + 0x89E, cs['hasJaw'])
        e.w32(lz + 0x3230, cs['slope'])
        e.w32(fx + 0x544, recs)
        # reference states
        st = RB.BallzDrawState()
        bx = object.__new__(BP.XBallz)
        L = _FakeLinez()
        K = cs['key']
        L.keyBalls = dict(head=K[0], chest=K[1], neck=K[2], jaw=K[3], tongue1=K[4], tongue2=K[5], chin=K[6], butt=K[8])
        L.eyes = dict(rightEye=cs['eyes'][0], leftEye=cs['eyes'][1])
        L.zShadeSlope, L.hasJaw, L.hasChin = cs['slope'], cs['hasJaw'], cs['hasChin']
        bx.L, bx.nb, bx.add_active = L, nb, cs['addActive']
        bx.order, bx.shade, bx.prev_dz = list(range(512)), [0] * 512, [9999] * 512
        active = [i < nb or cs['addActive'][i - nb] > 0 for i in range(n)]
        for fi, fr in enumerate(cs['frames']):
            frames += 1
            z = fr['z']
            e.write(recs, b''.join(struct.pack('<3h4x', 0, 0, v) for v in z))
            e.w32(fx + 0x12C, fr['zrange'])
            e.call(ZORDER, fx, fr['tol'], this=xb)
            got = dict(order=e.s32s(xb + 0x9A20, n), shade=e.s32s(xb + 0xA220, n), last=e.s32s(xb + 0xAA20, n))
            bx.zorder(dict(total=n, balls=[[0, 0, v] for v in z], depth=fr['zrange']), fr['tol'])
            st.force_sort = fr['tol'] == 0
            RB.zorder(st, z, n, active, K, cs['eyes'], fr['zrange'], cs['slope'], cs['hasJaw'] and cs['hasChin'])
            refs = [('ballz_pose', dict(order=bx.order[:n], shade=bx.shade[:n], last=bx.prev_dz[:n])),
                    ('render_ballz', dict(order=st.order[:n], shade=st.zshade[:n], last=st.zlast[:n]))]
            if js is not None:
                refs += [('pose.js', js[ci]['pose'][fi]), ('render.js', js[ci]['rend'][fi])]
            for name, ref in refs:
                bad = [k for k in ('order', 'shade', 'last') if got[k] != ref[k]]
                r.check(not bad, '%s case %d frame %d (n=%d nb=%d key=%s eyes=%s tol=%d zrange=%d): %s differ'
                        % (name, ci, fi, n, nb, K, cs['eyes'], fr['tol'], fr['zrange'], bad))
    r.notes.append('%d cases, %d frames' % (len(cases), frames))
    return r


# ============================================================================= f. LNZ variations
PARSE_FILE = 0x0040F0F0                 # LinezCache::_parseFile(char*) -> [Default Linez File] line
LINEZDICT_CTOR = 0x00401510


def emu_lnz_chain(e, texts, seed):
    """Run LinezCache::_parseFile over the chain of texts with one emulated LinezCache.
    Returns ({section: [lines]}, [return value per file])."""
    mark = e.heap_mark()
    lc = e.alloc(0x400)
    e.w32(lc + 0x104, seed)
    e.holdrand = (seed + 1) & 0xFFFFFFFF         # SetupCache 0x0040F820: letter seeds, i = 25..0
    for i in range(25, -1, -1):
        e.holdrand = (e.holdrand * 214013 + 2531011) & 0xFFFFFFFF
        e.w32(lc + 0x108 + 4 * i, ((e.holdrand >> 16) & 0x7FFF) >> 2)
    e.call(LINEZDICT_CTOR, this=lc + 0x17C)
    # +0x198 pfvector<int> randlist {ptr, size, cap} (built by the Linez ctor, not isolated here)
    e.w32(lc + 0x198, e.alloc(4 * 8))
    e.w32(lc + 0x1A0, 8)
    rets = []
    for t in texts:
        buf = e.alloc_bytes(t.encode('latin-1') + b'\0')
        v = e.call(PARSE_FILE, buf, this=lc)
        rets.append(e.read_cstr(v).decode('latin-1') if v else None)
    sections = {}
    ent, cnt = e.u32(lc + 0x17C), e.s32(lc + 0x180)
    for k in range(cnt):
        name = e.read_cstr(e.u32(ent + 0x14 * k)).decode('latin-1')
        lp, ln = e.u32(ent + 0x14 * k + 4), e.s32(ent + 0x14 * k + 8)
        sections[name] = [e.read_cstr(e.u32(lp + 4 * j)).decode('latin-1') for j in range(ln)]
    e.heap_release(mark)
    return sections, rets


def test_lnz(args):
    import glob
    import lnz as LZ
    r = Result('LinezCache::_parseFile')
    files = sorted(glob.glob(os.path.join(ROOT, 'res', '**', '*.lnz'), recursive=True))
    if not files:
        r.notes.append('no LNZ files under res/ (run tools/extract_resources.py)')
        return r
    e = Emu()
    rng = random.Random(97)
    seeds = [1, 2, 7, 12345] + [rng.getrandbits(31) for _ in range(max(0, args.n // 250))]
    nchoices = 0
    for path in files:
        for seed in seeds:
            cache = LZ.load_cache(path, seed=seed)
            texts = []
            for fname in cache.chain:
                texts.append(LZ.read_lnz_text(os.path.join(ROOT, fname)))
            secs, rets = emu_lnz_chain(e, texts, seed)
            nchoices += len(cache.choices)
            rel = os.path.relpath(path, ROOT)
            r.check(list(secs) == list(cache.sections),
                    '%s seed %d: section list differs (%d/%d)' % (rel, seed, len(secs), len(cache.sections)))
            bad = [k for k in cache.sections if secs.get(k) != cache.sections[k]]
            r.check(not bad, '%s seed %d: %d sections differ, first %s' % (rel, seed, len(bad), bad[:1]))
            r.check(e.holdrand == cache.rng.state, '%s seed %d: rand state after parsing' % (rel, seed))
    r.notes.append('%d files x %d seeds, %d variation blocks picked' % (len(files), len(seeds), nchoices))
    return r


def test_average(args):
    """Linez::Average 0x0044E080 (Linez::Copy and its Average* helpers) on Linez objects built from the shipped
    adult / child LNZs and random ones (tools/emu_growth.py) against tools/lnz.py and faithful/lnz.js average."""
    import emu_growth as EG
    r = Result('Linez::Average')
    cs = EG.cases(max(24, args.n // 20))
    js = run_js([{'kind': 'average', 'cases': [c[1:] for c in cs]}])[0] if args.js else None
    e = Emu()
    seed, nadd, npaint, nmove, nproj = e.holdrand, 0, 0, 0, 0
    for i, (name, a, b, w) in enumerate(cs):
        want = EG.run_average(e, a, b, w)
        work = EG.LZ.Linez(None, 1)
        work.average(EG.linez_of(a), EG.linez_of(b), w)
        got = EG.fields(work)
        nadd += a['numAddBallz'] != b['numAddBallz']
        npaint += any(len(p) != len(q) for p, q in zip(a['paint'], b['paint']))
        nmove += len(a['moves']) != len(b['moves'])
        nproj += [p[:2] for p in a['projectBalls']] != [p[:2] for p in b['projectBalls']]
        for k in want:
            r.check(want[k] == got[k], '%s w %d lnz.py %s' % (name, w, k))
            if js is not None:
                r.check(want[k] == js[i][k], '%s w %d lnz.js %s' % (name, w, k))
    r.check(e.holdrand == seed, 'rand() drawn')
    r.notes.append('%d cases (%d with other add balls, %d paint lists, %d moves, %d projections); no rand()'
                   % (len(cs), nadd, npaint, nmove, nproj))
    return r


def test_growth(args):
    """PetSprite::UpdateLinezFileStuff 0x0051AA30: per age the calls it makes, in order, with their
    arguments, against petsensors growth_of (Python and JS)."""
    import emu_growth as EG
    import petsensors as PSN
    r = Result('UpdateLinezFileStuff')
    ages = list(range(-3, 131))
    js = run_js([{'kind': 'growth', 'ages': ages}])[0] if args.js else None
    e = Emu()
    for i, age in enumerate(ages):
        log = []
        mark = e.heap_mark()
        pet, info = EG.run_update(e, age, log)
        fudge, blend = PSN.growth_of(age)
        w, f = (100 - blend) & 0xFFFFFFFF, -fudge & 0xFFFFFFFF
        L = info + 0x1414
        want = [('Average', 0x1414, [L + 0x1E274, L + 0x3C4E8, w]), ('SetFudgerNow', 0xED0, [f]), ('SetFudgerNow', 0xE18, [f]),
                ('ReloadLinezFile', 0, [L]), ('LoadChangedColors', 0, [info + 0x9C0])]
        r.check(log == want, 'age %d: %r, expected %r' % (age, log, want))
        r.check((e.u32(pet + 0x31CC), e.u32(pet + 0x31F4)) == (111, 222), 'age %d: the scales' % age)
        if js is not None:
            r.check(js[i] == [fudge, blend], 'age %d: petsensors.js %r' % (age, js[i]))
        e.heap_release(mark)
    return r


def test_istream(args):
    """MSVCIRT operator>>(double&) / (int&) with MSVCRT's strtod / strtol (the game's own DLLs, tools/emu_istream.py)
    against tools/lnz.py and faithful/lnz.js IStream: every number token of the shipped LNZ / CLZ text, every string
    of up to 5 grammar characters, and random longer ones."""
    import itertools
    import emu_istream as EI
    r = Result('istream >> double / int')
    files, ntok, toks = EI.shipped_tokens()
    cases = [(t, 'd') for t in toks] + [(t, 'i') for t in toks] + [(t, 'didi') for t in toks]
    nship = len(cases)
    for k in range(6):
        cases += [(''.join(c), 'dd') for c in itertools.product('1.e-,', repeat=k)]
    rng = random.Random(780)
    for _ in range(args.n * 5):
        t = ''.join(rng.choice('0123456789012345678901234567890123456789..eE+-, \tx') for _ in range(rng.randrange(1, 45)))
        cases.append((t, 'ddid'))
    for _ in range(args.n * 5):             # well-formed numbers up to the 28-char cap and over it
        t = '%s%d.%0*de%d' % (rng.choice(['', '-', '+']), rng.randrange(10 ** rng.randrange(1, 12)),
                              rng.randrange(1, 18), rng.randrange(10 ** 9), rng.randrange(-330, 312))
        cases.append((t, 'd'))
    cases += [(t, 'ddd') for t in ('', ' ', '\t\t', '\xff', '1\xff2', '1e\xff', '\xa01', 'nan', 'inf', '0x10', '1d5', '-0', '-0.0',
                                   '1e400', '-1e400', '1e-400', '4.9e-324', '1e99999999999', '0e5', '9' * 27, '9' * 28, '9' * 29,
                                   '1' * 27 + 'e', '1' * 26 + 'e+', '1' * 26 + 'e5', '1' * 25 + 'e+5', '.' + '1' * 27)]
    js = run_js([{'kind': 'istream', 'cases': cases}])[0] if args.js else None
    e = EI.IoEmu()
    putback, stale, known = 0, 0, set()

    def last_bit(a, b):
        """The PORT difference of strtod (tools/lnz.py): 1 ulp, or the sign of a zero."""
        x, y = int(a[0], 16), int(b[0], 16)
        return a[1:] == b[1:] and (abs(x - y) <= 1 or {x, y} == {0, 1 << 63})
    for i, (t, ops) in enumerate(cases):
        want = [[struct.pack('>d', v).hex(), p, s] for v, p, s in e.run_ops(t, ops, 0x5A)]
        if e.overwritten:
            putback += 1
            stale += i < nship
        for name, got in (('lnz.py', [[struct.pack('>d', v).hex(), p, s] for v, p, s in EI.py_ops(t, ops)]),
                          ('lnz.js', js[i] if js else want)):
            if i >= nship and want != got and all(map(last_bit, want, got)) and re.search(r'[0-9.]{18}|[eE]-?[0-9]{4}', t):
                known.add(t)                    # never for shipped text
                continue
            r.check(want == got, '%s %r %s: emu %s got %s' % (name, t, ops, want, got))
    r.notes.append('%d LNZ / CLZ files, %d number tokens (%d distinct texts); %d cases' % (files, ntok, len(toks), len(cases)))
    r.notes.append('strtod last bit / sign of a zero (PORT, synthetic numbers only): %d cases %r' % (len(known), sorted(known)[:3]))
    r.notes.append('OB-150 (an e put back as another byte): %d cases, %d of them shipped text' % (putback, stale))
    return r


# ============================================================================= g. toy physics
def test_toyphys(args):
    """AlpoSprite::DoDefaultPhysics 0x00523C50 on a fake sprite / area / g_ShlGlobals (see
    tools/emu_toyphys.py) against tools/toyphys.py and faithful/toyphys.js."""
    import emu_toyphys as ET
    r = Result('DoDefaultPhysics')
    rng = random.Random(97531)
    cases = [ET.gen_case(rng) for _ in range(args.n * 2)]
    js = run_js([{'kind': 'toyphys', 'cases': cases}])[0] if args.js else None
    h = ET.EmuHarness(Emu())
    states, ulps = {}, {'toyphys.py': 0, 'toyphys.js': 0}
    for i, c in enumerate(cases):
        want = h.run(c)
        k = (c['vars']['s3C18'], want['s3C18'])
        states[k] = states.get(k, 0) + 1
        refs = [('toyphys.py', ET.py_run(c))]
        if js is not None:
            refs.append(('toyphys.js', js[i]))
        for name, got in refs:
            d = ET.diff(want, got)
            # Unicorn's x87 fsin / fcos / fpatan run through the host CRT libm, toyphys.py
            # (tools/fdlibm.py) and toyphys.js through V8's fdlibm: doubles may differ in the last bit
            ulp = [x for x in d if isinstance(want[x], float) and isinstance(got.get(x), float)
                   and abs(want[x] - got[x]) <= 1e-12 * max(1.0, abs(want[x]))]
            ulps[name] += bool(ulp)
            d = [x for x in d if x not in ulp]
            r.check(not d, '%s case %d (state %d, param %s): %s emu %s got %s'
                    % (name, i, c['vars']['s3C18'], c['param'], d, [want[x] for x in d], [got.get(x) for x in d]))
    r.notes.append('%d cases; state before->after: %s' % (len(cases), ', '.join(
        '%d->%d: %d' % (a, b, n) for (a, b), n in sorted(states.items()))))
    r.notes.append('cases with doubles off by <= 1e-12 relative (fdlibm vs the CRT under Unicorn), counted '
                   'as matching: ' + ', '.join('%s %d' % kv for kv in ulps.items() if kv[0] != 'toyphys.js' or js))
    return r


def test_toyphys2d(args):
    """AlpoSprite::Do2DPhysics 0x00523600 against tools/toyphys.py and faithful/toyphys.js."""
    import emu_toyphys as ET
    r = Result('Do2DPhysics')
    rng = random.Random(13579)
    cases = [ET.gen_case(rng) for _ in range(args.n)]
    js = run_js([{'kind': 'toyphys2d', 'cases': cases}])[0] if args.js else None
    h = ET.EmuHarness(Emu())
    ulps = {'toyphys.py': 0, 'toyphys.js': 0}
    for i, c in enumerate(cases):
        want = h.run(c, ET.D2P)
        refs = [('toyphys.py', ET.py_run_2d(c))]
        if js is not None:
            refs.append(('toyphys.js', js[i]))
        for name, got in refs:
            d = ET.diff(want, got)
            ulp = [x for x in d if isinstance(want[x], float) and isinstance(got.get(x), float)
                   and abs(want[x] - got[x]) <= 1e-12 * max(1.0, abs(want[x]))]
            ulps[name] += bool(ulp)
            d = [x for x in d if x not in ulp]
            r.check(not d, '%s case %d: %s emu %s got %s' % (name, i, d, [want[x] for x in d], [got.get(x) for x in d]))
    r.notes.append('cases with doubles off by <= 1e-12 relative, counted as matching: '
                   + ', '.join('%s %d' % kv for kv in ulps.items() if kv[0] != 'toyphys.js' or js))
    return r


def test_surface(args):
    """SurfaceMap::GetLowestHorizonAt 0x00567770 and GetBounceyAt 0x00567640 on every scene's
    real SRF map against tools/toyphys.py and faithful/toyphys.js SurfaceMap."""
    import glob
    import toyphys as TP
    from area import read_srf
    from emu_toyphys import G_SHL
    r = Result('SurfaceMap')
    rng = random.Random(24680)
    e = Emu()
    files = sorted(glob.glob(os.path.join(ROOT, 'res', 'Area', '*', 'SRF', '*.bin')))
    maps = []
    for f in files:
        srf = read_srf(f)
        pp = (0, 0, 1024, 768) if rng.random() < 0.5 else (rng.randrange(0, 40), rng.randrange(0, 40), rng.randrange(900, 1025), rng.randrange(600, 769))
        q = []
        for _ in range(max(1, args.n // len(files))):
            l = rng.randrange(-200, 1200)
            q.append(('h', l, l + rng.randrange(-50, 300)))
            q.append(('b', rng.randrange(-100, 1150), rng.randrange(-100, 900), rng.choice([100.0, 1.0, rng.uniform(-50, 300)])))
        maps.append((f, srf, pp, q))
    js = run_js([{'kind': 'surface', 'maps': [{'srf': srf, 'pp': pp, 'q': q} for _, srf, pp, q in maps]}])[0] if args.js else None
    for mi, (f, srf, pp, q) in enumerate(maps):
        mark = e.heap_mark()
        sm = e.alloc(0x20)
        e.w32(sm + 0x08, e.alloc_bytes(bytes(srf['map'])))
        e.w32(sm + 0x0C, srf['rows'])
        e.w32(sm + 0x10, srf['cols'])
        e.w32(sm + 0x14, srf['cellSize'])
        e.w32(sm + 0x18, e.alloc_words([h & 0xFFFFFFFF for h in srf['horizon']]))
        shl = e.alloc(0x400)
        e.w32(G_SHL, shl)
        for i, v in enumerate(pp):
            e.w32(shl + 0x2AC + 4 * i, v)
        py = TP.SurfaceMap(srf, pp)
        pt = e.alloc(8)
        for k, a in enumerate(q):
            if a[0] == 'h':
                want = TP.s32(e.call(0x00567770, a[1] & 0xFFFFFFFF, a[2] & 0xFFFFFFFF, this=sm))
                got = py.lowest_horizon(a[1], a[2])
            else:
                e.w32(pt, a[1] & 0xFFFFFFFF)
                e.w32(pt + 4, a[2] & 0xFFFFFFFF)
                want = e.call(0x00567640, pt, ('d', a[3]), this=sm, ret_double=True)
                got = py.bouncey(a[1], a[2], a[3])
            r.check(want == got, '%s %r: emu %r py %r' % (os.path.basename(f), a, want, got))
            if js is not None:
                r.check(want == js[mi][k], '%s %r: emu %r js %r' % (os.path.basename(f), a, want, js[mi][k]))
        e.heap_release(mark)
    r.notes.append('%d SRF maps' % len(files))
    return r


# ============================================================================= i. ballz toys
class _ToyXBallz:
    """A scripted XBallz for toy3d: ball i's point = its base point stretched by the BallState's
    stretch ((100 + s) / 100, C division), its bounds constant."""

    def __init__(self, balls, bounds):
        self.balls, self.bounds = balls, bounds

    def point(self, i, s):
        x, y = self.balls[i]
        return [int(x * (100 + s) / 100), int(y * (100 + s) / 100)]

    def get_cartesian(self, nbs):
        nbs['bounds'] = list(self.bounds)
        return {'balls': [self.point(i, nbs['scale_xyz'][2]) for i in range(len(self.balls))], 'bbox': [0, 0]}


def _jmp(e, va, stub):
    """The function at va replaced by a jump to a stub."""
    e.write(va, b'\xe9' + struct.pack('<i', stub - (va + 5)))


def test_toy3d(args):
    """ToySprite3D: XRotation (AxisRotate 0x00450980 + XRotation 0x0044FD40, Orthogonalize 0x0044FE70,
    ConvertTo 0x004501C0: the Auto-Rolling Ball's roll); AlignToPoints 0x00569AA0 and AlignHeldToyToPet
    0x005696B0 on scripted ballz (GetCartesianCoordinates, GetBallPoint, GetBallOffset, SetAimTarget and
    the vslots stubbed) against tools/toybeh/ and faithful/toybeh/."""
    import importlib
    import toyphys as TP
    ball = importlib.import_module('toybeh.Auto-Rolling_Ball')
    import toybeh._toy_sprite3d as T3
    r = Result('toy3d')
    rng = random.Random(8642)
    e = init_math_emu()
    # -- the rotation
    cases = [[[rng.uniform(-1, 1), 0.0, rng.uniform(-1, 1)], rng.choice([0.0, 0.00005, rng.uniform(-1, 1), rng.uniform(-9, 9)])]
             for _ in range(args.n)]
    js = run_js([{'kind': 'toy3dRot', 'cases': cases}])[0] if args.js else None
    ax, rot, out, vec = e.alloc(0x20), e.alloc(0x48), e.alloc(16), e.alloc(24)
    close = lambda a, b: all(abs(x - y) <= 1e-12 for p, q in zip(a, b) for x, y in zip(p, q))   # noqa: E731
    mat = lambda p: [[e.f64(p + 24 * i + 8 * j) for j in range(3)] for i in range(3)]            # noqa: E731
    m, ms = ball.identity(), []
    for i, (axis, ang) in enumerate(cases):
        for k in range(3):
            e.wf64(vec + 8 * k, axis[k])
        e.call(0x00450980, vec, ('d', ang), this=ax)
        e.call(0x0044FD40, ax, this=rot)
        a = mat(rot)
        r.check(close(a, ball.axis_rotate(axis, ang)), 'axis_rotate %d %r' % (i, (axis, ang)))
        if js is not None:
            r.check(js[i][0] == ball.axis_rotate(axis, ang), 'axisRotate js != py %d' % i)
        m = ball.mul_am(a, m)
        if i % 7 == 0:                               # (drift off orthogonal, as 50 ticks of products do)
            m = [[x * (1 + 1e-4 * rng.uniform(-1, 1)) for x in row] for row in m]
        for p in range(3):
            for q in range(3):
                e.wf64(rot + 24 * p + 8 * q, m[p][q])
        e.call(0x004501C0, out, this=rot)
        want = [e.s8(out + 6), e.s8(out + 7), e.s8(out + 8)]
        r.check(want == list(ball.convert_to(m)), 'convert_to %d: emu %r py %r' % (i, want, ball.convert_to(m)))
        e.call(0x0044FE70, 2, this=rot)
        o = mat(rot)
        r.check(o == ball.orthogonalize(m, 2), 'orthogonalize %d' % i)
        ms.append(m)
        m = o
    if args.js:
        for i, (m, (c, o)) in enumerate(zip(ms, run_js([{'kind': 'toy3dMat', 'ms': ms}])[0])):
            r.check(c == list(ball.convert_to(m)) and o == ball.orthogonalize(m, 2), 'js != py matrix %d' % i)
    # -- AlignToPoints / AlignHeldToyToPet
    from emu_toyphys import G_SHL
    st = {}
    toy, vt, pet, pvt = e.alloc(0x4000), e.alloc(0x400), e.alloc(0x4000), e.alloc(0x400)
    p1p, p2p, sp, shl = e.alloc(8), e.alloc(8), e.alloc(0x20), e.alloc(0x400)
    e.w32(G_SHL, shl)
    CART = 0x0042BBF0
    e.w32(toy, vt)
    e.w32(pet, pvt)
    NBS = toy + 0x31B8

    def w2(p, xy):
        e.w32(p, xy[0] & 0xFFFFFFFF)
        e.w32(p + 4, xy[1] & 0xFFFFFFFF)
        return p

    def cart(em, a):
        for k, v in enumerate(st['xb'].bounds):
            em.w32(NBS + 0x104 + 4 * k, v & 0xFFFFFFFF)
        return 0

    def ballpoint(em, a):                            # (out, bs, rect, ball)
        x, y = st['xb'].point(TP.s32(a[3]), em.s32(NBS + 0x10))
        w2(a[0], (x + em.s32(a[2]), y + em.s32(a[2] + 4)))
        return a[0]

    def aim(em, a):
        st['aims'].append([em.reg('ecx') - toy, TP.s32(a[0])])
        return 0

    def setrect(em, a):
        st['rect'] = em.s32s(a[0], 4)
        return 0

    def handrect(em, a):
        st['hand'] = True
        return 0

    def petball(em, a):
        w2(a[0], st['petpt'])
        return a[0]
    _jmp(e, CART, e.stub(cart, 1, 'thiscall'))
    _jmp(e, 0x0042A8D0, e.stub(ballpoint, 4, 'thiscall'))
    _jmp(e, 0x0042A880, e.stub(petball, 4, 'thiscall'))
    _jmp(e, 0x00444020, e.stub(aim, 1, 'thiscall'))
    _jmp(e, 0x00426970, e.stub(lambda em, a: 0, 1, 'thiscall'))
    e.w32(vt + 0x2C, e.stub(setrect, 1, 'thiscall'))
    e.w32(vt + 0x318, e.stub(lambda em, a: 3, 0, 'thiscall'))
    e.w32(vt + 0x300, e.stub(handrect, 0, 'thiscall'))
    e.w32(pvt + 0xE8, e.stub(lambda em, a: a[0], 1, 'thiscall'))
    e.w32(pvt + 0x28, e.stub(lambda em, a: pet + 0x140, 0, 'thiscall'))
    FIELD = {0x298: 1, 0x350: 2, 0x1DE8: 39, 0x1EA0: 40, 0x1F58: 41}
    classes = [('SpriteBone', T3.SpriteBone), ('SpriteStic', T3.SpriteStic), ('SpriteTugs', T3.SpriteTugs), ('SpriteMilk', T3.SpriteMilk)]
    cases = []
    for _ in range(args.n):
        k, cls = rng.choice(classes)
        c = {'cls': k, 'balls': [[rng.randrange(-60, 60), rng.randrange(-60, 60)] for _ in range(20)],
             'bounds': [-70, -65, rng.randrange(20, 90), rng.randrange(20, 90)],
             'p1': [rng.randrange(0, 1024), rng.randrange(0, 768)], 'scale': rng.randrange(40, 160),
             'st': [rng.randrange(2) for _ in range(4)], 'rot': rng.randrange(-128, 129)}
        d = rng.choice([1, 8, 60, 300])
        c['p2'] = [c['p1'][0] + rng.randrange(-d, d + 1), c['p1'][1] + rng.randrange(-d, d + 1)]
        cases.append(c)
    js = run_js([{'kind': 'toy3dAlign', 'cases': cases}])[0] if args.js else None
    for i, c in enumerate(cases):
        cls = getattr(T3, c['cls'])
        xb = st['xb'] = _ToyXBallz(c['balls'], c['bounds'])
        for off, v in ((0x3C70, cls.MOUTH_BALL), (0x3C74, cls.HAND_BALL), (0x3C7C, cls.MAX_STRETCH),
                       (0x3C80, cls.AIMS_1F58[0]), (0x3C8C, cls.AIMS_1DE8[0]), (0x3C98, cls.AIMS_1EA0[0]),
                       (0x31C8, 0), (0x31CC, c['scale']), (0x31F8, c['rot']), (0x3200, 0)):
            e.w32(toy + off, v & 0xFFFFFFFF)
        e.write(sp, bytes(c['st'][:2]) + bytes(2) + struct.pack('<ii', -1, -1) + bytes(c['st'][2:]) + bytes(2)
                + struct.pack('<iiii', -0x81, -0x81, -0x81, -1))
        st.update(aims=[], rect=None, hand=False)
        e.call(0x00569AA0, 0, w2(p1p, c['p1']), w2(p2p, c['p2']), sp, this=toy)
        want = [st['rect'], e.s32(toy + 0x31C8), e.s32(toy + 0x3200), [[FIELD[f], v] for f, v in st['aims']]]
        st.update(aims=[], petpt=c['p1'])
        w2(shl + 0x2F8, c['p2'])
        e.call(0x005696B0, pet, this=toy)
        want.append([[FIELD[f], v] for f, v in st['aims']])
        got = _toy3d_py(T3, cls, xb, c)
        r.check(want == got, 'align %d %r: emu %r py %r' % (i, c, want, got))
        if js is not None:
            r.check(want == js[i], 'align %d %r: emu %r js %r' % (i, c, want, js[i]))
    return r


def _toy3d_py(T3, cls, xb, c):
    """One toy3d case on tools/toybeh/_toy_sprite3d.py -> [rect, stretch, roll, aims, held aims]."""
    from types import SimpleNamespace as NS
    aims, out = [], {}
    nbs = {'scale_xyz': [0, 0, 0], 'pet_scale': c['scale'], 'roll': 0, 'rot': c['rot'], 'bounds': None}
    body = NS(vm=NS(nbs=nbs, cbs=None, fudgers=[NS(aim_off=1) for _ in range(59)]), xb=xb,
              aim=lambda i, v: aims.append([i, v]), set_draw_rect=lambda r: out.update(rect=list(r)))
    b = cls.__new__(cls)
    t = {'ballz': body, 'vars': {}}
    import scriptvm as VM
    copy, VM._copy_bs = VM._copy_bs, lambda s: s
    try:
        b.align_to_points(None, t, c['p1'], c['p2'], T3.align_struct(*c['st']))
    finally:
        VM._copy_bs = copy
    res = [out.get('rect'), nbs['scale_xyz'][2], nbs['roll'], list(aims)]
    del aims[:]
    b.pet_snap_point = lambda t, pet: c['p1']
    b.put_toy_in_hand = lambda run, t: None
    b.align_held_toy_to_pet(NS(chist=[c['p2']]), t, None)
    return res + [aims]


XDRAW_CURVE_HACK = 0x0043E2F0


def test_curve(args):
    """XDrawPort::XDrawCurveHack (the Yellow Cat Dancer's string) against scene.py draw_curve and its JS twin."""
    import scene as SC
    r = Result('XDrawPort::XDrawCurveHack')
    ed = EmuDraw(3)
    ed.e.write(TRANSLATE, bytes(range(256)))
    rng = random.Random(8)
    cases = []
    for i in range(min(args.n, 300)):
        # near the middle, near the port's edges, and long ones (the 32-bit products wrap)
        m = i % 3
        b = [rng.randint(-20, 1043), rng.randint(-20, 787)] if m else [rng.randint(200, 800), rng.randint(200, 500)]
        k = 130 if m < 2 else 1000
        cases.append([[b[0] + rng.randint(-k, k), b[1] + rng.randint(1, k)], b])
    js = run_js([{'kind': 'curve', 'cases': cases}])[0] if args.js else None
    pa, pb = ed.e.alloc(8), ed.e.alloc(8)
    for i, (a, b) in enumerate(cases):
        p, n = setup_port(ed, SC.PW, SC.PH, (SC.MARGIN, SC.MARGIN), 7)      # the stage's draw port
        for q, v in ((pa, a), (pb, b)):
            ed.e.write(q, struct.pack('<2i', *v))
        ed.e.call(XDRAW_CURVE_HACK, pa, pb, 0xF4, this=p)
        mem, guard = read_port(ed, n)
        port = bytearray([7]) * (SC.W * SC.H)
        SC.draw_curve(port, a, b, 0xF4)
        top = [port.find(b'\xF4')] if b'\xF4' in port else []
        shown = b''.join(mem[(SC.PH - 1 - SC.MARGIN - y) * SC.PW + SC.MARGIN:][:SC.W] for y in range(SC.H))
        r.check(not guard and bytes(port) == shown,
                'case %d %s %s (first dot %s)' % (i, a, b, top))
        if js is not None:
            r.check(js[i] == [k for k, c in enumerate(port) if c != 7], 'scene.js case %d %s %s' % (i, a, b))
    return r


def _behave(name, module='emu_behave'):
    def run(args):
        return __import__(module).TESTS[name](args, Result, run_js)
    return run


def _filters(name):
    """The goal choice (tools/emu_filters.py)."""
    def run(args):
        import emu_filters as EF
        return EF.TESTS[name](args, Result, run_js)
    return run


def test_text(args):
    """The case's, the Adoption Center's and the heart's texts (tools/emu_text.py)."""
    import emu_text
    r = Result('text')
    emu_text.compare(r, args.n, run_js if args.js else None)
    return r


def test_diary(args):
    """The Travel Diary's dialog, file and pictures (tools/emu_diary.py)."""
    import emu_diary
    r = Result('diary')
    emu_diary.compare(r, max(args.n // 5, 20), run_js if args.js else None)
    if sys.platform == 'win32':
        emu_diary.gdi(r, 24)
    return r


def test_banner(args):
    """The tips bar (tools/emu_banner.py)."""
    import emu_banner
    r = Result('banner')
    emu_banner.compare(r, max(args.n * 10, 4000))
    return r


XSTAGE_INIT, INIT_PLATFORM_PORT = 0x004691F0, 0x00412590
SHL_GLOBALS, MAX_BALL_SIZE = 0x00640A40, 0x00640E20


def test_stageport(args):
    """XStage::InitStage 0x004691F0 run for a few window rects: the sizes of its save (+8) and draw (+0xC)
    ports against RB.StagePort.  InitPlatformPort (the DIB section) is a stub."""
    r = Result('XStage::InitStage')
    ed = EmuDraw(1)
    e = ed.e
    e.write(INIT_PLATFORM_PORT, b'\xC2\x0C\x00')                  # ret 0xC (nothing has run it yet)
    r.check(e.s32(MAX_BALL_SIZE) == RB.STAGE_MARGIN, '_c_XStage_MaxBallSize %d' % e.s32(MAX_BALL_SIZE))
    for w, h in ((1024, 768), (640, 480), (801, 603)):
        shl, stage = e.alloc(0x800), e.alloc(0x100)
        e.w32(SHL_GLOBALS, shl)
        e.write(shl + 0x288, struct.pack('<4i', 0, 0, w, h))
        e.call(XSTAGE_INIT, 1, 1, this=stage)
        save, draw = e.u32(stage + 8), e.u32(stage + 0xC)
        want = RB.StagePort(w, h)
        r.check((e.s32(save + 0x14), e.s32(save + 0x18)) == (w, h), 'save port of %d x %d' % (w, h))
        r.check((e.s32(draw + 0x14), e.s32(draw + 0x18), e.s32(draw + 0x1C)) == (want.W, want.H, want.rb),
                'draw port of %d x %d' % (w, h))
        r.check(want.window().shape == (h, w), 'StagePort.window')
    return r


def _linez_checks(r, name, ep, pd):
    """The Linez the original loaded against tools/lnz.py's: the fields of tools/emu_growth.py and the flags,
    eyelid colours and XFurInfo; the textures against render_ballz.GameTexture's; the XBallz's rotating
    textures, which start at the identity."""
    import emu_growth as EG
    e, L = ep.e, pd.L
    got, want = EG.read_linez(e, ep.lz), EG.fields(L)
    del want['paint']                                  # (whole records below, as the renderer has them)
    for k in want:
        r.check(got[k] == want[k], '%s Linez %s: %s' % (name, k, _first_field(got[k], want[k])))
    r.check(list(e.read(ep.lz + 0x89D, 2)) == [bool(L.hasChin), bool(L.hasJaw)], '%s hasChin / hasJaw' % name)
    r.check(e.s32s(ep.lz + 0x35C0, 3) == list(L.eyelidColor), '%s eyelid colours' % name)
    r.check(e.s32(ep.lz + 0x70) == EB_head_total(pd), '%s head total' % name)
    for b, ball in enumerate(pd.scene['balls']):
        mine = [[q.pct, q.color, q.color, q.crb['outline'], q.base_fuzz, q.crb['type'], q.group, q.texture, q.front] + q.dir
                for q in ball['paints']]
        r.check(ep.paints(b) == mine, '%s ball %d paint balls: %s' % (name, b, _first_field(ep.paints(b), mine)))
    tex, ref = ep.textures(), pd.scene['_textures']
    r.check(len(tex) == len(ref), '%s: %d textures, port %d' % (name, len(tex), len(ref)))
    for k, (t, g) in enumerate(zip(tex, ref)):
        if t is None or g is None:
            r.check(t is None and g is None, '%s texture %d missing' % (name, k))
            continue
        r.check(t[:5] == (g.w, g.h, g.rb, g.tile_w, g.tile_h), '%s texture %d: %s' % (name, k, t[:5]))
        r.check(t[5] == g.tiled[::-1].tobytes(), '%s texture %d pixels' % (name, k))
    rot = ep.rot0
    r.check(all(rot[13 * b:13 * b + 13] == [0, 0, 0, 0, 256, 0, 0, 0, 256, 0, 0, 0, 256] for b in range(512)),
            '%s: rotating textures at the start' % name)


def _texrot_diff(ep, pd):
    """XBallz +0x10E8 (dx, dy, accX, accY, R[9] per ball) against the renderer's texrot."""
    v = ep.e.s32s(ep.xb + 0x10E8, 13 * 512)
    out = []
    for b in range(512):
        s = pd.dstate.texrot.get(b)
        want = [s['dx'], s['dy']] + s['acc'] + sum(s['R'], []) if s else [0, 0, 0, 0, 256, 0, 0, 0, 256, 0, 0, 0, 256]
        if v[13 * b:13 * b + 13] != want:
            out.append((b, v[13 * b:13 * b + 13], want))
    return out


def EB_head_total(pd):
    import emu_ballz as EB
    return EB.head_total(pd)


def _first_field(a, b):
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return 'lengths %d, %d' % (len(a), len(b))
        return next(('[%d] %s, port %s' % (i, x, y) for i, (x, y) in enumerate(zip(a, b)) if x != y), '')
    return '%s, port %s' % (a, b)


def _ballz(args, title, pets, frames, kind, rng_seed):
    """The frames of `ballzframe` (kind 'plain': a third of the pets in a stage port, a quarter of the frames
    with the clip on), `ballzclothes` (dressed pets, taken off and put on again on the way) and
    `ballzstacked` (sprites on the balls, in a port of the stage's size)."""
    import emu_ballz as EB
    import clothes
    import hashlib
    from types import SimpleNamespace
    r = Result(title)
    rf = Result('XBallzData::GetRawFramePtr')
    rl = Result('Linez / XTexture as loaded')
    seed = 1
    ed = EmuDraw(seed)
    e = ed.e
    rng = random.Random(rng_seed)
    prng = RB.MsvcRand(seed)
    shared = (prng, RB.CircleTables(prng), RB.LineStatics())
    r.check(prng.s == e.holdrand, 'rand stream after the circle tables')
    jobs, want, off, seen = [], [], dict(all=0, lit=0, stage=0, shown=0), dict(clip=0, cut=0, one=0, arr=0, omitted=0)
    for k_pet, (path, ls, items) in enumerate(pets):
        pd = EB.new_drawer(path, ls, shared)
        ep = EB.EmuPet(ed, pd, ls)
        name = '%s seed %d%s' % (os.path.basename(path), ls, ' in ' + ', '.join(items) if items else '')
        _linez_checks(rl, name, ep, pd)
        pet = SimpleNamespace(drawer=pd)
        if items:
            clothes.dress_for_test(pet, items)
            ep.dress(items)
        size = rng.choice([(320, 240), (320, 240), (301, 200)])
        origin = rng.choice([(0, 0), (0, 0), (rng.randint(-20, 20), rng.randint(-20, 20))])
        stage = k_pet % 3 == 2
        if kind == 'stacked':
            import scene as S
            size, stage = (S.W, S.H), True
        frs = EB.gen_frames(rng, pd, frames, size)
        win = size
        if stage:
            m = RB.STAGE_MARGIN
            size, origin = (win[0] + 2 * m, win[1] + 2 * m), (m, m)
        for f in rng.sample(EB.lnz_frames(pd), 12):
            rf.check(ep.raw(f) == pd.xb.raw_frame(f)['balls'], '%s raw frame %d' % (name, f))
        for k, fr in enumerate(frs):
            if kind != 'plain' and k == 0:
                fr['at'] = ['in', 'in']
            fr['want_clip'] = rng.random() < 0.3
            fr['want_stk'] = kind == 'stacked'
            if items and k in (frames // 2, frames // 2 + 2):
                fr['dress'] = 'off' if k == frames // 2 else 'on'
                if fr['dress'] == 'off':
                    clothes.take_off_all(pd.L.clothing)
                    ep.undress()
                else:
                    clothes.put_on_all(pd.L.clothing, pd)
                    ep.put_on_all()
            for f in (fr['st']['frame'], fr['st'].get('blend_frame', 0)):
                rf.check(ep.raw(f) == pd.xb.raw_frame(f)['balls'], '%s raw frame %d' % (name, f))
            ref, st = EB.py_frame(pd, fr, size, origin, win if stage else None, rng)
            clip, stk = fr.get('clip'), fr.get('stk')
            p, n = setup_port(ed, size[0], size[1], origin, fr['fill'])
            st0 = pd.default_state(fr['st']['frame'], **{q: v for q, v in fr['st'].items() if q != 'frame'})
            ep.frame(p, fr['rect'], st0, fr['r'], fr['tick'], clip, stk)
            got, guard = read_port(ed, n)
            pose, fx = ep.pose(), pd.xb.cache[pd.xb.cache_idx][1]
            bad = [q for q in ('bbox', 'radii', 'balls') if [list(v) if isinstance(v, (list, tuple)) else v for v in fx[q]] != pose[q]]
            bad += ['order'] if pd.xb.order[:fx['total']] != pose['order'] else []
            r.check(not bad, '%s frame %d: pose %s' % (name, k, bad))
            rb = (size[0] + 3) & ~3
            if stk:                                  # the port draws the held sprites into the window only
                m = RB.STAGE_MARGIN
                got, ref = [np.frombuffer(q, np.uint8).reshape(size[1], rb)[m:-m, m:m + win[0]].tobytes() for q in (got, ref)]
                rb = win[0]
                seen['one'] += stk['one'] is not None
                seen['arr'] += len(stk['arr'])
                seen['omitted'] += sum(bool(pd.L.omit[int(b)]) for b in stk['arr'])
            bad = [i for i in range(len(got)) if got[i] != ref[i]] if got != ref else []
            r.check(not bad, '%s frame %d (%s%s%s at %s) python: %d pixels, %s' % (
                name, k, fr['st'], ' clip %s' % clip if clip else '', ' stacked %s' % stk if stk else '',
                fr['rect'], len(bad), first_diff(got, ref, rb) if bad else ''))
            r.check(e.s32(ep.bs + 0x4C) == st['after_tilt'] and e.holdrand == prng.s,
                    '%s frame %d: after tilt / rand stream' % (name, k))
            bad = _texrot_diff(ep, pd)
            r.check(not bad, '%s frame %d: rotating textures (ball, original, port) %s' % (name, k, bad[:4]))
            for b, ball in enumerate(pd.scene['balls']):
                mine = [[q.pct, q.texture] + q.scroll for q in ball['paints']]
                e_ = [[v[0], v[7], v[8], v[9]] for v in ep.paints(b, True)]
                r.check(mine == e_, '%s frame %d ball %d: paint ball scrolls %s' % (name, k, b, _first_field(e_, mine)))
                # (a record not drawn yet: only that it is not)
                mine, e_ = [[v if v['cached'] >= 0 else -1 for v in q] for q in
                            ([q.mem for q in ball['paints']], ep.paint_mem(b))]
                r.check(mine == e_, '%s frame %d ball %d: paint balls\' diameter and rect %s' % (name, k, b, _first_field(e_, mine)))
            if clip:
                seen['clip'] += 1
                zs = [b[2] for b in fx['balls'][:fx['total']]]
                seen['cut'] += min(zs) < clip['top'] + clip['bottom'] <= max(zs)
            if 'offlo' in fr['at'] or 'offhi' in fr['at']:
                if stage and not stk:
                    off['stage'] += 1
                    a = np.frombuffer(got, np.uint8).reshape(size[1], rb)[m:-m, m:m + win[0]]
                    off['shown'] += bool((a != fr['fill']).any())
                elif not stage:
                    off['all'] += 1
                    off['lit'] += any(b != fr['fill'] for b in got)
            want.append((name, k, fr['at'], hashlib.md5(got).hexdigest()))
            e.holdrand = prng.s
        jobs.append(dict(lnz=path, seed=ls, clothes=items, size=size, win=win if kind == 'stacked' else None,
                         origin=origin, frames=frs))
    if args.js:
        js = run_js([{'kind': 'ballzframe', 'seed': seed, 'pets': jobs, 'toys': [t for t, _ in EB.TOYS],
                      'strips': [EB.strip_name(t) for t, _ in EB.TOYS]}])[0]
        if isinstance(js, dict):
            r.check(False, 'js: %s' % js)
            js = []
        for w, g in zip(want, js):
            r.check(w[3] == g, 'js %s frame %d at %s' % w[:3])
        r.check(len(js) == len(want), 'js frame count')
    r.notes.append('%d pets, %d frames; the clip on in %d, its threshold between the balls in %d' % (
        len(jobs), len(want), seen['clip'], seen['cut']))
    if kind == 'stacked':
        r.notes.append('stacked: a head sprite in %d frames, %d ball sprites (%d on omitted balls)' % (
            seen['one'], seen['arr'], seen['omitted']))
    if off['all'] or off['stage']:
        r.notes.append('%d frames wholly outside the port, %d of them leave pixels in it' % (off['all'], off['lit']))
        r.notes.append('%d frames wholly outside the window of a stage port, %d of them show' % (off['stage'], off['shown']))
    for q in (rf, rl):
        ok = q.report()
        r.check(ok, q.name)
    return r


def test_ballzframe(args):
    """Whole pet frames: DisplayBallzFrame and all below it (tools/emu_ballz.py), the draw rect inside the
    port, over each edge and wholly outside it.  A third of the pets draw into a port made like the stage's
    (RB.StagePort: 128 pixels more than the window on every side), placed about the window's edges.  The pets
    are loaded by the original's own code."""
    import emu_ballz as EB
    return _ballz(args, 'XBallz::DisplayBallzFrame', [(p, s, []) for p in EB.PETS for s in (1, 12345)],
                  max(4, args.n // 40), 'plain', 31010)


def test_ballzclothes(args):
    """The same for dressed pets: each item loaded and put on by the original (InitFromFile, Clothing::AddTo,
    DoPutOn, ClothesAddBallzChanged), drawn, all taken off (TakeOffAll), drawn, put on again (PutOnAll)."""
    import emu_ballz as EB
    return _ballz(args, 'a dressed pet\'s frames', EB.DRESSED + EB.NO_TEXTURE, max(12, args.n // 60), 'clothes', 33000)


def test_ballzstacked(args):
    """The same with sprites stacked on the pet (BallState +0xE4): on balls (mode 0, omitted ones too) and at
    the head (modes 1 and 2), drawn by the original's AlpoSprite::Draw / Sprite_Bowl::Draw."""
    import emu_ballz as EB
    return _ballz(args, 'a pet with stacked sprites', [(p, 1, []) for p in EB.PETS], max(4, args.n // 80),
                  'stacked', 33100)


TESTS = {'phrases': test_phrases, 'filters': _filters('filters'), 'finders': _filters('finders'), 'goalpick': _filters('goalpick'), 'ballzframe': test_ballzframe, 'ballzclothes': test_ballzclothes, 'ballzstacked': test_ballzstacked, 'stageport': test_stageport, 'arrive': _behave('arrive'), 'catch': _behave('catch'), 'carrydock': _behave('carrydock'),
         'shelfdock': _behave('shelfdock'), 'walkend': _behave('walkend'), 'hopturn': _behave('hopturn'), 'goaltail': _behave('goaltail'),
         'planbody': _behave('planbody', 'emu_plans'), 'goalbody': _behave('goalbody', 'emu_plans'),
         'statebody': _behave('statebody', 'emu_plans'), 'methodbody': _behave('methodbody', 'emu_methods'), 'worldbody': _behave('worldbody', 'emu_world'), 'mindbody': _behave('mindbody', 'emu_mind'), 'doorstate': _behave('doorstate', 'emu_petdoor'), 'petcase': _behave('petcase', 'emu_case'), 'petdraw': _behave('petdraw', 'emu_petdraw'), 'statewhole': _behave('statewhole', 'emu_states'), 'methodwide': _behave('methodwide', 'emu_wide'), 'scriptvm': _behave('scriptvm', 'emu_script'),
         'petnew': _behave('petnew', 'emu_family'), 'family': _behave('family', 'emu_family'), 'oldpets': _behave('oldpets', 'emu_oldpets'),
         'standins': _behave('standins', 'emu_standins'),
         'livingpet': _behave('livingpet', 'emu_pet'), 'birthlive': _behave('birthlive', 'emu_birth'), 'petsession': _behave('petsession', 'emu_petsession'),
         'petexe': _behave('petexe', 'emu_petexe'), 'scr': _behave('scr', 'emu_scr'),
         'toybody': _behave('toybody', 'emu_toys'), 'scenebody': _behave('scenebody', 'emu_scenes'),
         'dllplan': _behave('dllplan', 'emu_dllplans'), 'dllfilter': _behave('dllfilter', 'emu_dllplans'),
         'pettoy': _behave('pettoy', 'emu_pettoy'), 'sessionbody': _behave('sessionbody', 'emu_session'),
         'xcursor': _behave('xcursor', 'emu_hand'), 'hartlive': _behave('hartlive', 'emu_hand'), 'diglive': _behave('diglive', 'emu_hand'),
         'micelive': _behave('micelive', 'emu_hand'), 'cursorlive': _behave('cursorlive', 'emu_hand'), 'dresshand': _behave('dresshand', 'emu_hand'),
         'banner': test_banner, 'curve': test_curve, 'text': test_text, 'diary': test_diary, 'toy3d': test_toy3d, 'rand': test_rand, 'trig': test_trig, 'angles': test_angles, 'rotate': test_rotate,
         'circles': test_circles, 'lines': test_lines, 'whiskers': test_whiskers,
         'zorder': test_zorder, 'lnz': test_lnz, 'toyphys': test_toyphys,
         'toyphys2d': test_toyphys2d, 'surface': test_surface, 'istream': test_istream,
         'average': test_average, 'growth': test_growth}


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('tests', nargs='*', help='subset of: ' + ', '.join(TESTS))
    ap.add_argument('--n', type=int, default=1000, help='cases per randomised test (default 1000)')
    ap.add_argument('--no-js', dest='js', action='store_false', help='skip the faithful/*.js side')
    args = ap.parse_args(argv)
    names = args.tests or list(TESTS)
    ok = True
    for n in names:
        try:
            ok &= TESTS[n](args).report()
        except EmuError as ex:
            print('%-28s EMULATION ERROR: %s' % (n + ':', ex))
            ok = False
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
