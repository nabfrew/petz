#!/usr/bin/env python3
"""fixtures/exeareas.json for tests/exeareas.test.mjs: Petz 4.scr's own side as tools/exeareas.py has it --
how the program starts (activate_ssv: Showcase, Slide Show, RANDOM, no pet), its Slide Show with the inputs that end
it or not, the "no pet adopted" dialog's places, and the options dialog's answers.

  python tools/gen_exeareas_fixtures.py"""
import json
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import exeareas as X  # noqa: E402
import shell as SH  # noqa: E402

AT = (300, 200)
SIZES = {'petz1.bmp': (320, 240), 'petz10.bmp': (100, 80), 'Petz2.BMP': (900, 700), 'big.bmp': (2000, 1500)}


def bmp(n):
    """A file of that name: the header alone (8 bits a pixel), or too short to be one."""
    if n not in SIZES:
        return b'BM'
    return b'BM' + struct.pack('<IHHI', 54 + 1024, 0, 0, 54 + 1024) + struct.pack('<IiiHHIIiiII', 40, *SIZES[n], 1, 8, 0, 0, 0, 0, 0, 0)


class Ob:
    """What of tools/oberon.py the screen saver's program uses."""

    def __init__(self, now, reg, pix, password):
        self.now, self.reg, self.slideshow, self.gone = now, SH.Registry(reg), None, []
        self.store_pix = {n: b'BM' + bytes(16) + struct.pack('<ii', *SIZES[n]) + bytes(8) if n in SIZES else b'BM' for n in pix}
        self.verify_password = (lambda: True) if password else None
        self.shl, self.ssv = SH.ShlGlobals(), SH.SSvGlobals()
        self.shl.f2C = 1
        self.ssv.load_globals(self.reg)

    def time_now(self):
        return self.now

    def go_to_area_by_name(self, name):
        self.gone.append(name)


def drain(gen, answer=None):
    ask = next(gen, None)
    if ask is not None:
        try:
            gen.send(answer)
        except StopIteration:
            pass
    return ask


def case(r):
    reg = {'SSV Mode': r.randrange(3), 'SSV Slide Delay': r.choice((1, 3, 20, 300)), 'SSV Use Wallpaper': r.randrange(2),
           'SSV Num Adopted': r.choice((0, 0, 1, 5)), 'Playpen Wallpaper': r.choice(('Logo', 'BONES.BMP'))}
    if r.random() < 0.2:
        del reg['SSV Slide Delay'], reg['SSV Mode']
    pix = r.choice(([], ['petz1.bmp'], ['petz10.bmp', 'petz1.bmp', 'Petz2.BMP', 'x.txt'], ['big.bmp', 'short.bmp']))
    win = r.choice(([1024, 768], [1376, 808], [640, 480], [500, 700], [420, 410], [152, 112]))
    c = {'now': r.randrange(1 << 31), 'reg': dict(reg), 'pix': pix, 'sizes': [SIZES.get(n) for n in pix], 'win': win,
         'password': r.random() < 0.3, 'ops': [], 'out': []}
    ob = Ob(c['now'], reg, pix, c['password'])
    drain(X.activate_ssv(ob))
    s = ob.slideshow
    c['start'] = {'gone': ob.gone, 'show': s is not None, 'nag': bool(s and s.nag), 'fA': ob.ssv.fA}
    ms, x, y = r.randrange(1 << 20), *AT
    if s is not None:
        s.at = AT                                    # where the pointer is at the start
    held = None
    while s is not None and (len(c['ops']) < 40 or held) and not s.done:
        k = r.random()
        if held is not None:                         # the picture after space, at once
            op, held = held, None
            res = [s.draw(ms, *win), None]
        elif k < 0.7:
            ms += r.choice((50, 50, 1000, 9000, 25000))
            op = ['draw', ms]
            res = [s.draw(ms, *win), s.nag_place(ms, *win, 299, 200) if s.nag else None]
        elif k < 0.8:
            op = ['key', 0x20, 0]
            if not s.nag and any(o[0] == 'draw' for o in c['ops']):
                held = ['draw', ms]
        elif k < 0.95:
            x, y = x + r.randint(-1, 1), y + r.randint(-1, 1)
            if r.random() < 0.1:
                x, y = AT[0] + r.randint(-4, 4), AT[1] + r.randint(-4, 4)
            op = ['move', x, y]
        else:
            op = r.choice((['key', 0x41, 0], ['button', 0, 0]) + (['nag', 0, 0],) * s.nag)
        if op[0] != 'draw':
            res = s.message(*op)
        c['ops'].append(op)
        c['out'].append(res)
    c['rand'] = s.rng.rand() if s is not None else None
    ans = r.choice((None, {'id': 2}, {'id': 1, 'mode': r.randint(-1, 3), 'seconds': r.choice((-5, 0, 1, 77, 300, 301)),
                                      'sound': r.random() < 0.5, 'wallpaper': r.random() < 0.5}))
    c['answer'] = ans
    c['ask'] = drain(X.do_ssv_options(ob), ans)
    c['saved'] = {k: ob.reg.get(k, None) for k in ('SSV Mode', 'SSV Slide Delay', 'SSV Play Sound', 'SSV Use Wallpaper')}
    c['live'] = [ob.ssv.f0, ob.ssv.f4, ob.ssv.f8, ob.ssv.f9]
    return c


def main():
    r = random.Random(4)
    out = [case(r) for _ in range(400)]
    fn = os.path.join('fixtures', 'exeareas.json')
    with open(fn, 'w') as f:
        json.dump(out, f)
    n = sum(1 for c in out for o in c['ops'] if o[0] == 'draw')
    print('%d cases (%d slide shows, %d with the dialog), %d frames -> %s' % (
        len(out), sum(c['start']['show'] for c in out), sum(c['start']['nag'] for c in out), n, fn))
    return 0


if __name__ == '__main__':
    sys.exit(main())
