#!/usr/bin/env python3
"""Where the browser plug-in puts the toys: the plug-in's own code (disc/*/PetzPlayer/npPetz.dll, Area_Plugin 0x100DFA80
with 0x100DF9A0 and its rand 0x100E6140) under Unicorn against tools/publisher.py place_toys.

  emu_plyplayer.py [N]       N random windows, toys, seeds

Needs PetzPlayer/npPetz.dll of the Catz 4 CD, copied to disc/catz4/PetzPlayer/ (tools/unpack.py does not do that).
"""
import os
import random
import struct
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
import inspect                                         # noqa: E402,F401
sys.path.append(_here)
import publisher as P                                  # noqa: E402
from image import ROOT                                 # noqa: E402
from pe import PE                                      # noqa: E402

DLL = os.path.join(ROOT, 'disc', 'catz4', 'PetzPlayer', 'npPetz.dll')   # (what is loose on the CD: game/'s copy has the wrong bytes)
PLACE, GETPTD, GETHOST, MOVETO, SHL = 0x100DFA80, 0x100EAE50, 0x1004BE50, 0x1004B950, 0x1014DFE0
HEAP, STACK, END = 0x20000000, 0x30000000, 0x40000000
AREA, SHLGLOBALS, PTD, OWNER, PET, TOYS, VT, CODE = (HEAP + 0x1000 * k for k in range(8))


def rng(seed):
    """MSVCRT's rand, and how often it was called"""
    s = [seed, 0]

    def rand():
        s[0], s[1] = (s[0] * 214013 + 2531011) & 0xFFFFFFFF, s[1] + 1
        return s[0] >> 16 & 0x7FFF
    return rand, s


class Plugin:
    def __init__(self):
        import unicorn as U
        import unicorn.x86_const as X
        self.X, pe = X, PE(DLL)
        u = self.u = U.Uc(U.UC_ARCH_X86, U.UC_MODE_32)
        u.mem_map(pe.image_base, (pe.size_image + 0xFFF) & ~0xFFF)
        for s in pe.sections:
            u.mem_write(pe.image_base + s.vaddr, pe.data[s.raw_off:s.raw_off + s.raw_size])
        for at, n in ((HEAP, 0x10000), (STACK, 0x10000), (END, 0x1000)):
            u.mem_map(at, n)
        # stubs: GetDrawRect of a toy, SetDrawPoint (logged), GetIsCatz, GetIsDogz
        self.rect, self.point, self.cat, self.dog = (CODE + 16 * k for k in range(4))
        u.mem_write(self.rect, b'\x8d\x41\x10\xc3')                       # lea eax, [ecx + 10h]; ret
        u.mem_write(self.point, b'\xc2\x0c\x00')
        for at, k in ((self.cat, 4), (self.dog, 8)):
            u.mem_write(at, bytes([0x8B, 0x41, k, 0xC3]))                 # mov eax, [ecx + k]; ret
        u.mem_write(GETPTD, b'\xb8' + struct.pack('<I', PTD) + b'\xc3')
        u.mem_write(GETHOST, b'\x8b\x44\x24\x04\xc2\x08\x00')             # the area's name stands for the area
        u.mem_write(MOVETO, b'\xc2\x08\x00')
        self.w(VT + 0x14, self.cat, self.dog)
        self.w(VT + 0x28, self.rect)
        self.w(VT + 0x34, self.point)
        self.w(SHL, SHLGLOBALS)
        u.hook_add(U.UC_HOOK_CODE, self.log, begin=self.point, end=self.point)
        u.hook_add(U.UC_HOOK_CODE, self.log, begin=MOVETO, end=MOVETO)

    def w(self, at, *v):
        self.u.mem_write(at, struct.pack('<%dI' % len(v), *[x & 0xFFFFFFFF for x in v]))

    def log(self, u, at, size, data):
        sp = u.reg_read(self.X.UC_X86_REG_ESP)
        _, a, b, c = struct.unpack('<4i', u.mem_read(sp, 16))
        if at == MOVETO:
            self.moved.append([(a - TOYS) // 0x40, bytes(u.mem_read(b, 6)).split(b'\0')[0].decode()])
        else:
            self.placed.append([(u.reg_read(self.X.UC_X86_REG_ECX) - TOYS) // 0x40, b, c])

    def run(self, area, toys, dog, seed):
        self.moved, self.placed = [], []
        self.w(SHLGLOBALS + 0x2AC, *area)
        self.w(PTD + 0x14, seed)
        self.w(AREA + 0x5A0, OWNER)
        self.w(OWNER + 0x18, PET)
        self.w(PET, VT, not dog, dog)
        for k, (r, at) in enumerate(zip(toys, (0x5B0, 0x5C0, 0x5D0))):
            self.w(TOYS + 0x40 * k, VT, 0, 0, 0, *r)
            self.w(AREA + at, TOYS + 0x40 * k)
        self.w(STACK + 0x8000, END)
        self.u.reg_write(self.X.UC_X86_REG_ESP, STACK + 0x8000)
        self.u.reg_write(self.X.UC_X86_REG_ECX, AREA)
        self.u.emu_start(PLACE, END)
        assert [k for k, _, _ in self.placed] == [0, 1, 2]
        return [[x, y] for _, x, y in self.placed], struct.unpack('<I', self.u.mem_read(PTD + 0x14, 4))[0]


def cases(n=300, seed=20044):
    """-> [{area, toys, seed, want, draws}]: the port's answers, for the JS twin"""
    g, out = random.Random(seed), []
    for k in range(n):
        area = [0, 0, *(g.choice([(400, 400), (500, 500), (600, 600), (300, 200)]) if k % 3 else (g.randint(1, 1024), g.randint(1, 768)))]
        toys = []
        for at in (20, 40, 60):
            toys.append([at, at, at + g.randint(1, 120), at + g.randint(1, 120)])
        s = g.getrandbits(32)
        rand, st = rng(s)
        out.append({'area': area, 'toys': toys, 'seed': s, 'want': P.place_toys(area, toys, rand), 'draws': st[1]})
    return out


def main(argv):
    p, some = Plugin(), set()
    cs = cases(int(argv[0]) if argv else 5000, 1)
    for k, c in enumerate(cs):
        dog = k & 1
        got, s = p.run(c['area'], c['toys'], dog, c['seed'])
        rand, st = rng(c['seed'])
        for _ in range(c['draws']):
            rand()
        assert (got, s) == (c['want'], st[0]), (c, got)
        assert p.moved == [[1, 'Plugin' if dog else 'Crib'], [2, 'Crib' if dog else 'Plugin']], p.moved
        some.add(c['draws'])
    assert some == {0, 2, 4, 6}, some                   # windows too small for a toy too
    print('emu_plyplayer.py: %d cases as the plug-in places its toys, OK' % len(cs))


if __name__ == '__main__':
    main(sys.argv[1:])
