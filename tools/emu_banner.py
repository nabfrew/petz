#!/usr/bin/env python3
"""BannerSprite under Unicorn against tools/banner.py (tools/emu_tests.py `banner`): AddBannerDataToBArray
0x0052D5F0 on every BEVENT / BCYCLE file of the game and made-up ones (sscanf: this Windows' msvcrt), then
RunAlways 0x0052D7F0, RunUpdate 0x0052DB40 and Draw 0x0052E0B0 frame by frame, with random events and changes of
the shell's mode, product and retail flag and of the playpen.  Stubbed: AlpoSprite::RunAlways / RunUpdate, SetDirty,
SetDrawRect, GetSysColor, XFillRect, GDI (tools/emu_text.py)."""
import ctypes
import glob
import os
import random
import struct

import banner as BN
import palette
import textdraw as TD
from emu_text import EmuText, G_SHL
from render_ballz import MsvcRand

ALPO_RUN_ALWAYS, ALPO_RUN_UPDATE = 0x00521680, 0x005217F0
ADD_DATA, RUN_ALWAYS, RUN_UPDATE, DRAW = 0x0052D5F0, 0x0052D7F0, 0x0052DB40, 0x0052E0B0
BCYCLE, BCYCLE_N, BEVENT = 0x006433D0, 0x006433D4, 0x0062CFC0
SCREEN_PORT, ITABLE = 0x0063B428, 0x0063D534       # XDrawPort::theirScreenDrawPort, sITable (pointers)
STRUCT = 0x240


def pack(b):
    return b['text'].encode('latin1').ljust(0x104, b'\0') + b['lib'].encode('latin1').ljust(0x104, b'\0') + struct.pack('<14i', *b['n'])


def unpack(d):
    s = [d[o:o + 0x104].split(b'\0')[0].decode('latin1') for o in (0, 0x104)]
    return {'text': s[0], 'lib': s[1], 'n': list(struct.unpack('<14i', d[0x208:0x240]))}


class EmuBanner(EmuText):
    def __init__(self, seed):
        super().__init__()
        e = self.e
        self.fills, self.dirty = [], 0
        crt = ctypes.cdll.msvcrt

        def sscanf():
            sp = e.reg('esp')
            a = [e.u32(sp + 4 + 4 * i) for i in range(18)]
            out = [ctypes.create_string_buffer(e.read(v, n), n) for v, n in zip(a[2:], [0x104, 0x104] + [4] * 14)]
            n = crt.sscanf(e.read_cstr(a[0]), e.read_cstr(a[1]), *out)
            for v, b in zip(a[2:], out):
                e.write(v, b.raw)
            return n
        slot = e.slot_of['sscanf']
        e.uc.mem_write(slot, b'\xc3')
        e.handlers[slot] = sscanf
        self.imp('time', 0, lambda a: 0)              # GetCanIShowThis calls it three times and drops the results
        self.imp('GetSysColor', 1, lambda a: (lambda c: c[0] | c[1] << 8 | c[2] << 16)(
            dict(zip((10, 2, 9), BN.SYS_COLORS))[a[0]]))
        e.w32(ITABLE, e.alloc_bytes(bytes(palette.build_itable(palette.game_palette('8bpp')))))
        for va in (ALPO_RUN_ALWAYS, ALPO_RUN_UPDATE):
            self.patch(va, e.stub(lambda _e, a: 0, 0, 'thiscall'))
        vt = e.alloc(0x400)
        e.w32(self.obj, vt)

        def set_dirty(_e, a):
            self.dirty = 1
            return 0

        def set_rect(_e, a):
            e.write(self.obj + 0x140, e.read(a[0], 16))
            return 0
        e.w32(vt + 0x4C, e.stub(set_dirty, 1, 'thiscall'))
        e.w32(vt + 0x2C, e.stub(set_rect, 1, 'thiscall'))
        e.w32(vt + 0x28, e.stub(lambda _e, a: self.obj + 0x140, 0, 'thiscall'))
        pvt = e.alloc(0x40)
        e.w32(self.port, pvt)
        e.w32(pvt + 0x18, e.stub(lambda _e, a: self.fills.append(['fill', list(e.s32s(a[0], 4)), a[1]]) or 0, 2, 'thiscall'))
        e.w32(SCREEN_PORT, self.port)
        e.holdrand = seed

    def parse(self, text):
        e = self.e
        m = e.heap_mark()
        vec, src = e.alloc(16), e.alloc_bytes(text + b'\0')
        e.write(vec, bytes(16))
        # the stack Banner's garbage: zero, as tools/banner.py has it
        sp = e.reg('esp')
        e.write(sp - 0x1800, bytes(0x1800))
        e.call(ADD_DATA, src, vec, this=self.obj)
        p, n = e.u32(vec), e.u32(vec + 4)
        out = [unpack(e.read(p + STRUCT * i, STRUCT)) for i in range(n)]
        e.heap_release(m)
        return out


class Shl:
    f385, f30, f278, f274, r2AC = 1, 1, 2, 2, (0, 0, 1024, 768)


class Owner:
    def __init__(self):
        self.shl, self.crib = Shl(), []


class Run:
    def __init__(self, seed):
        self.rng = MsvcRand(seed)

    def rand(self):
        return self.rng.rand()


def files():
    out = []
    for pat in ('*/TXT/BEVENT*', '*/*/TXT/BEVENT*', '*/TXT/BCYCLE*'):
        out += glob.glob(os.path.join(BN.RES, pat))
    return sorted(out)


def compare(r, frames, seed=5):
    eb = EmuBanner(seed)
    e, o = eb.e, eb.obj
    lines = 0
    made = [b'a b\tX\t0\t1\n\r\n\nb\t\tY\t2\t-3\nlast\tZ\t1', b'', b'\n\n', b'one\n', b'x\ty\n\tz\t1\nq\tw\t5\t6\n', b'\r\nm\tn\t+4\tx\t5\n']
    every = []
    for name, text in [(os.path.basename(p), open(p, 'rb').read()) for p in files()] + [('made %d' % i, t) for i, t in enumerate(made)]:
        text = text.replace(b'\r', b'') if not name.startswith('made') else text
        want = BN.parse_events(text.decode('latin1'))
        got = eb.parse(text)
        r.check(got == want, '%s: %s, not %s' % (name, got[:2], want[:2]))
        lines += len(want)
        every += want
    r.notes.append('%d lists, %d tips parsed' % (len(files()), lines))

    ow, run = Owner(), Run(seed)
    b = BN.Banner(ow, 0x3E8)
    s = b.s
    vt = e.u32(o)
    e.write(o + 4, bytes(0x3FFC))
    e.w32(o, vt)
    e.write(o + 0x3C68, pack(BN.NOTHING))
    e.w32(o + 0x3EB8, 24)
    cyc = e.alloc(STRUCT * len(b.cycle))
    for i, c in enumerate(b.cycle):
        e.write(cyc + STRUCT * i, pack(c))
    e.w32(BCYCLE, cyc)
    e.w32(BCYCLE_N, len(b.cycle))
    e.write(BEVENT, pack(BN.NOTHING))
    rng = random.Random(seed)
    shl = e.u32(G_SHL)
    tips = [t for t in every if t['n'][0] != 1]
    # long and short texts too: the sizes 12..24
    tips += [dict(rng.choice(tips), text=''.join(rng.choice('abc defgh WMil&') for _ in range(rng.randint(60, 220)))) for _ in range(60)]
    sizes, taken = set(), 0
    for f in range(frames):
        if f % 200 == 0:
            ow.shl.f274, ow.shl.f278, ow.shl.f30 = rng.choice((0, 1, 2)), rng.choice((0, 1, 2)), rng.choice((1, 1, 0))
            ow.shl.r2AC = rng.choice(((0, 0, 1024, 768), (0, 0, 1024, 768), (0, 20, 800, 600), (0, 0, 640, 480)))
        for off, v in ((0x274, ow.shl.f274), (0x278, ow.shl.f278), (0x30, ow.shl.f30)):
            e.w32(shl + off, v)
        e.write(shl + 0x2AC, struct.pack('<4i', *ow.shl.r2AC))
        if rng.random() < .01:
            t = rng.choice(tips)
            b.s_bevent = t
            e.write(BEVENT, pack(t))
        eb.dirty = 0
        s['xs_dirty'] = False
        index = b.index
        e.call(RUN_ALWAYS, this=o + 0x3430)
        b.run_always(run, s)
        taken += index != b.index
        e.call(RUN_UPDATE, this=o + 0x3430)
        b.update(run, s)
        ints = [e.s32(o + 0x3EAC + 4 * i) for i in range(4)]
        got = [unpack(e.read(o + 0x3C68, STRUCT)), ints, e.holdrand, bool(eb.dirty), list(e.s32s(o + 0x140, 4)),
               unpack(e.read(BEVENT, STRUCT)), e.s32(o + 0x3B70), e.u8(o + 0x3B7C)]
        want = [b.cur, [b.index, b.timer, b.blink, b.size], run.rng.s, bool(s['xs_dirty']), s['rect'], b.s_bevent, s['z'], int(s['flag'])]
        r.check(got == want, 'frame %d: %s, not %s' % (f, got, want))
        sizes.add(b.size)
        eb.fills, eb.calls, eb.cur = [], [], 0
        e.call(DRAW, 0, o + 0x140, eb.port, 0, this=o)
        got = eb.fills + eb.calls
        want = []
        for op in b.draw_ops():
            if op[0] == 'fill':
                want.append(list(op))
            else:
                c = op[1]
                ft = c['font']
                want.append([c['text'], c['rect'], c['format'], ft['height'], ft['face'], ft['weight'], eb.calls[0][6] if eb.calls else None,
                             0x2000000 | c['color']])
        r.check(got == want, 'frame %d Draw: %s, not %s' % (f, got, want))
        if got != want or len(r.bad) > 5:
            break
    r.notes.append('%d frames, %d tips of the cycle, sizes %s' % (frames, taken, sorted(sizes)))
