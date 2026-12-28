#!/usr/bin/env python3
"""The original's text drawing under Unicorn against tools/textdraw.py and faithful/textdraw.js
(tools/emu_tests.py `text`): Sprite_Case::Draw 0x0055F200, Sprite_Adpt::Draw 0x0055A550 and
Sprite_Hart::Draw 0x00563670 run whole, down through XDrawPort::GetTextRect, XDrawText, GetHFont and
CutTextToLength, on made-up sprites.  Stubbed: AlpoSprite::Draw, GetCommentIndex,
DrawFilmstripImage, the pets' and the door's virtuals, and GDI: CreateFontA keeps its arguments,
GetTextExtentPoint32A answers from textdraw's tables for the font selected, DrawTextA's text, rect,
format, font, colour and background mode are what is compared."""
import random
import struct

import textdraw as TD
from emu import Emu

ALPO_DRAW, COMMENT_INDEX, DRAW_IMAGE = 0x00526550, 0x0043F8F0, 0x00440020
CASE_DRAW, ADPT_DRAW, HART_DRAW = 0x0055F200, 0x0055A550, 0x00563670
G_SHL = 0x00640A40
PALETTE = 0x0063ABB8


class EmuText:
    def __init__(self):
        e = self.e = Emu()
        self.fonts, self.cur, self.mode, self.color, self.calls = {}, 0, None, None, []
        n = [0x1000]

        def create(a):
            n[0] += 4
            self.fonts[n[0]] = (a[0], a[4], a[5], e.read_cstr(a[13]))
            assert not any(a[i] for i in (1, 2, 3, 6, 7, 8, 9, 10, 11, 12)), a
            return n[0]

        def select(a):
            old = self.cur
            if a[1] in self.fonts or a[1] == 0:
                self.cur = a[1]
            return old

        def extent(a):
            f = self.fonts[self.cur]
            if f[1] == 700:
                font = TD.get_hfont(1, next(i for i, x in enumerate(TD.FONTS) if x == (f[0], self.s(f[3]))))
            else:                                     # the tips bar's (tools/emu_banner.py)
                font = TD.get_hfont(0, -f[0])
            assert (f[0], self.s(f[3]), f[1], bool(f[2])) == (font['height'], font['face'], font['weight'], font['italic'])
            t = e.read(a[1], a[2]).decode('latin1')
            e.write(a[3], struct.pack('<2i', *TD.text_extent(t, font)))
            return 1

        def draw(a):
            f = self.fonts[self.cur]
            self.calls.append([self.s(e.read_cstr(a[1])), list(e.s32s(a[3], 4)), a[4], f[0], self.s(f[3]), f[1], self.mode, self.color])
            return 1

        def setter(name):
            def h(a):
                setattr(self, name, a[1])
                return 1
            return h

        def offset(a):
            r = e.s32s(a[0], 4)
            dx, dy = (struct.unpack('<i', struct.pack('<I', v))[0] for v in a[1:3])
            e.write(a[0], struct.pack('<4i', r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy))
            return 1
        for name, k, fn in (('CreateFontA', 14, create), ('SelectObject', 2, select), ('GetTextExtentPoint32A', 4, extent),
                            ('DrawTextA', 5, draw), ('SetBkMode', 2, setter('mode')), ('SetTextColor', 2, setter('color')),
                            ('GetBkMode', 1, lambda a: 2), ('SetBkColor', 2, lambda a: 0), ('SetMapMode', 2, lambda a: 1),
                            ('DeleteObject', 1, lambda a: 1), ('OffsetRect', 3, offset),
                            ('lstrlenA', 1, lambda a: len(e.read_cstr(a[0])))):
            self.imp(name, k, fn)
        self.imp('sprintf', 0, self.sprintf)
        for va, k in ((ALPO_DRAW, 4), (COMMENT_INDEX, 1), (DRAW_IMAGE, 6)):
            self.patch(va, e.stub(lambda _e, a: 0, k, 'thiscall'))
        g = e.alloc(0x1000)
        e.w32(G_SHL, g)
        e.w32(g + 0x298, 8)
        for i in range(256):                          # g_PetzPalette: colour i = RGB(i, 0, 0), so DrawTextA's colour is it
            e.write(PALETTE + 4 * i, bytes((0, 0, i, 0)))
        self.port = e.alloc(0x100)
        self.strip = e.alloc(0x200)
        self.stack = e.alloc(0x200)
        e.w32(self.strip + 0x14, self.stack)
        nop = e.stub(lambda _e, a: 0, 2, 'thiscall')
        icon = e.stub(lambda _e, a: self.strip, 0, 'thiscall')
        self.vt = e.alloc(0x800)
        e.w32(self.vt + 0x70, nop)
        e.w32(self.vt + 0x454, icon)
        e.w32(self.vt + 0x458, icon)
        self.door = e.alloc(0x100)
        e.w32(self.door, self.vt)
        self.pets = [e.alloc(0x4000) for _ in range(2)]
        for p in self.pets:
            e.w32(p, self.vt)
        self.obj = e.alloc(0x4000)
        self.rect = e.alloc(16)
        self.hvt = e.alloc(0x100)
        e.w32(self.hvt + 0x28, e.stub(lambda _e, a: self.rect, 0, 'thiscall'))

    @staticmethod
    def s(b):
        return b.decode('latin1') if isinstance(b, bytes) else b

    def imp(self, name, nargs, fn):
        e = self.e
        slot = e.slot_of[name]
        e.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * nargs) if nargs else b'\xc3')
        e.handlers[slot] = lambda: fn([e.u32(e.reg('esp') + 4 + 4 * i) for i in range(nargs or 6)])

    def patch(self, va, to):
        self.e.write(va, b'\xe9' + struct.pack('<i', to - (va + 5)))

    def sprintf(self, a):
        """The heart's two formats."""
        e = self.e
        fmt = self.s(e.read_cstr(a[1]))
        args = [self.s(e.read_cstr(v)) for v in a[2:2 + fmt.count('%s')]]
        assert fmt.replace('%s', '') in ('', ' and '), fmt
        out = (fmt % tuple(args)).encode('latin1')
        e.write(a[0], out + b'\0')
        return len(out)

    def buttons(self, adpt, names, butts, icons, press):
        """-> the DrawTextA calls of a Case (Case Size 0: no shelf) / Adpt Draw."""
        e, o = self.e, self.obj
        e.write(o, bytes(0x4000))
        e.w32(o + 0x3C2C, self.strip)
        b0, p0, i0, s0 = (0x3C68, 0x3CB8, 0x3CCC, 0x3CF8) if adpt else (0x3C6C, 0x3CD0, 0x3CEC, 0x3D18)
        e.w32(o + (0x3D24 if adpt else 0x3D40), self.door)
        for i in range(2):
            e.write(o + b0 + 16 * i, struct.pack('<4i', *butts[i]))
            e.write(o + i0 + 16 * i, struct.pack('<4i', *icons[i]))
            e.w32(o + p0 + 4 * i, press[i])
            if names[i] is not None:
                e.write(self.pets[i] + (0x39C8 if adpt else 0x369A), names[i].encode('latin1') + b'\0')
                e.w32(o + s0 + 16 * i, self.pets[i])
        return self.run(ADPT_DRAW if adpt else CASE_DRAW)

    def heart(self, names, rect, done):
        e, o = self.e, self.obj
        e.write(o, bytes(0x4000))
        e.w32(o, self.hvt)
        e.w32(o + 0x3C2C, self.strip)
        e.w32(o + 0x3C84, 1)
        e.w32(self.stack + 0x90, 5)
        e.w32(self.stack + 0x98, 5 if done else 4)
        e.write(self.rect, struct.pack('<4i', *rect))
        for a, n in zip((0x3C88, 0x3D88, 0x3E88), names):
            e.write(o + a, n.encode('latin1') + b'\0')
        return self.run(HART_DRAW)

    def run(self, va):
        self.calls = []
        self.cur = 0
        m = self.e.heap_mark()
        self.e.call(va, 0, 0, self.port, 0, this=self.obj)
        self.e.heap_release(m)
        return self.calls


def as_call(c):
    """textdraw's call in the form EmuText records."""
    f = c['font']
    return [c['text'], c['rect'], c['format'], f['height'], f['face'], f['weight'], 1, 0x2000000 | c['color']]


def cases(n, seed=11):
    rng = random.Random(seed)
    letters = 'abcdefghilmnoprstuwyABCDEGMPSTW .&\'-\xe9\xfc'
    out = []
    for i in range(n):
        def name(most):
            return ''.join(rng.choice(letters) for _ in range(rng.randint(1, most)))
        x, y = rng.randint(-60, 500), rng.randint(-10, 400)
        if i % 3 < 2:
            w = rng.choice((8, 30, 92, 98, 130))           # (8: narrower than any cut)
            butts = [[x, y, x + w, y + 21], [x, y + 22, x + w, y + 43]]
            iw = rng.choice((0, 19, 24))
            icons = [[x + 1, b[1] + 1, x + 1 + iw, b[1] + 19] for b in butts]
            out.append(['adpt' if i % 3 else 'case', [None if rng.random() < .25 else name(rng.choice((3, 10, 24))) for _ in range(2)],
                        butts, icons, [rng.randint(0, 1) for _ in range(2)]])
        else:
            w, h = rng.randint(60, 420), rng.randint(60, 300)
            out.append(['hart', [name(15), name(15), rng.choice(('kitten', 'puppy'))], [x, y, x + w, y + h], rng.random() < .9])
    return out


def expected(c):
    if c[0] == 'hart':
        n1, n2, w = c[1]
        return [TD.line_text(t, c[2], up) for t, up in ((n1 + ' and ' + n2, 0x3C), (w, 0))] if c[3] else []
    return [TD.button_text(c[1][i], c[2][i], c[3][i], c[4][i]) for i in range(2)]


def compare(r, n, run_js):
    """Adds the checks to the Result r; run_js: tools/emu_tests.py's, or None."""
    et = EmuText()
    cs = cases(n)
    js = run_js([{'kind': 'text', 'cases': cs}])[0] if run_js else None
    cut = 0
    for i, c in enumerate(cs):
        got = et.heart(*c[1:]) if c[0] == 'hart' else et.buttons(c[0] == 'adpt', *c[1:])
        want = expected(c)
        cut += sum(w['text'].endswith('..') for w in want)
        r.check(got == [as_call(w) for w in want], 'case %d %s: %s, not %s' % (i, c, got, [as_call(w) for w in want]))
        if js is not None:
            r.check(js[i] == want, 'textdraw.js case %d %s: %s' % (i, c, js[i]))
    r.notes.append('%d of %d texts cut' % (cut, 2 * len(cs)))
    if js is not None:                                    # the two copies of the tables
        r.check(run_js([{'kind': 'textTables'}])[0] == [[list(c) for c in TD.CELL], [list(w) for w in TD.WIDTHS]], 'tables')
