#!/usr/bin/env python3
"""The Yarn Ball's thread: its Draw 0x100017A0 (Toyz/Yarn Ball.toy) run under Unicorn on random trails
against scene.py draw_thread, and with --js against faithful/scene.js drawThread.

  python tools/emu_yarn.py [N] [--js]

Outside the DLL's code: __RTDynamicCast (the host is an Area) and the draw port's virtual functions and
GetSize are stubs over a bottom-up buffer the size of the stage's draw port (the window and 128 pixels
more on every side, origin (128, 128)); its window is compared; +0x3C2C is NULL, so no DrawFilmstripImage."""
import json
import os
import random
import struct
import subprocess
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
from unicorn import Uc, UC_ARCH_X86, UC_MODE_32  # noqa: E402
from unicorn.x86_const import UC_X86_REG_ECX, UC_X86_REG_ESP  # noqa: E402
sys.path.insert(0, _here)
import scene as S  # noqa: E402

ROOT = os.path.dirname(_here)
DLL = os.path.join(ROOT, 'game', 'catz4', 'Toyz', 'Yarn Ball.toy')
W, H, M = S.PW, S.PH, S.MARGIN
THIS, PORT, STUB, BITS, STACK, STOP = 0x20000000, 0x20010000, 0x20020000, 0x30000000, 0x40000000, 0x20030000


def machine():
    uc = Uc(UC_ARCH_X86, UC_MODE_32)
    with open(DLL, 'rb') as f:
        b = f.read()
    e = struct.unpack_from('<I', b, 0x3C)[0]
    n, opt = struct.unpack_from('<H', b, e + 6)[0], struct.unpack_from('<H', b, e + 20)[0]
    uc.mem_map(0x10000000, 0x20000)
    for i in range(n):
        va, rs, rp = struct.unpack_from('<III', b, e + 24 + opt + 40 * i + 12)
        uc.mem_write(0x10000000 + va, b[rp:rp + rs])
    uc.mem_map(THIS, 0x40000)
    uc.mem_map(BITS, (W * H + 0xFFFF) & ~0xFFF)
    uc.mem_map(STACK, 0x10000)
    stub, at = {}, STUB

    def add(name, code):
        nonlocal at
        uc.mem_write(at, code)
        stub[name] = at
        at += 0x40
    out = b'\x8b\x44\x24\x04'                                  # mov eax, [esp+4]

    def ret_ints(*v):                                         # (thiscall, the result's address) -> it
        return out + b''.join(b'\xc7\x40' + bytes([4 * i]) + struct.pack('<I', x) for i, x in enumerate(v)) + b'\xc2\x04\x00'
    add('bits', b'\xb8' + struct.pack('<I', BITS) + b'\xc3')
    add('release', b'\xc3')
    add('bounds', ret_ints(0, 0, W, H))
    add('row', b'\xb8' + struct.pack('<I', W) + b'\xc3')
    add('origin', ret_ints(M, M))
    add('size', ret_ints(W, H))
    add('cast', b'\xb8\x01\x00\x00\x00\xc3')
    vt = STUB + 0x1000
    uc.mem_write(vt, struct.pack('<6I', 0, *(stub[k] for k in ('bits', 'release', 'bounds', 'row', 'origin'))))
    uc.mem_write(PORT, struct.pack('<I', vt))
    uc.mem_write(PORT + 0x20, struct.pack('<I', W * H))
    uc.mem_write(0x10003384, struct.pack('<I', stub['size']))
    uc.mem_write(0x10001F18, b'\xe9' + struct.pack('<i', stub['cast'] - 0x10001F1D))
    return uc


def draw(uc, th):
    uc.mem_write(BITS, bytes(W * H))
    uc.mem_write(THIS + 0x3B68, struct.pack('<I', 1))
    uc.mem_write(THIS + 0x3C2C, bytes(4))
    uc.mem_write(THIS + 0x3C7C, b''.join(struct.pack('<ii', *p) for p in th['pts']))
    uc.mem_write(THIS + 0x3CCC, bytes(th['colours']))
    uc.mem_write(THIS + 0x3CD0, struct.pack('<ii', th['cap'], th['phase']))
    uc.mem_write(STUB + 0x2000, struct.pack('<8i', *th['clip'], *th['rect']))
    sp = STACK + 0x8000
    uc.mem_write(sp, struct.pack('<5I', STOP, STUB + 0x2000, STUB + 0x2010, PORT, 0))
    uc.reg_write(UC_X86_REG_ESP, sp)
    uc.reg_write(UC_X86_REG_ECX, THIS)
    uc.emu_start(0x100017A0, STOP)
    m = bytes(uc.mem_read(BITS, W * H))
    return b''.join(m[(H - 1 - M - y) * W + M:][:S.W] for y in range(S.H))


def cases(n):
    r = random.Random(5)
    for k in range(n):
        x, y = r.randrange(-40, S.W + 10), r.randrange(-40, S.H + 10)
        rect = [x, y, x + r.randrange(20, 60), y + r.randrange(20, 60)]
        m = r.choice((3, 20, 60, 200))
        clip = [max(rect[0] - 50, 0), max(rect[1] - 50, 0), rect[2] + 50, rect[3] + 50]
        if k % 8 == 0:
            clip = [rect[0] - 14, rect[1] - 14, rect[2] + 14, rect[3] + 14]
        yield {'rect': rect, 'pts': [[r.randint(-m, m), r.randint(-m, m)] for _ in range(10)],
               'phase': r.randrange(2), 'cap': 300, 'colours': [0x50, 0x59], 'clip': clip}


def main(argv):
    n = next((int(a) for a in argv if a.isdigit()), 60)
    uc = machine()
    cs = list(cases(n))
    js = None
    if '--js' in argv:
        code = ("import { drawThread, W, H } from %s; import fs from 'fs'; import { createHash } from 'crypto';"
                "const cs = JSON.parse(fs.readFileSync(0)); console.log(JSON.stringify(cs.map((c) => {"
                "const p = { W, H, img: new Uint8Array(W * H) }; drawThread(p, c, c.clip);"
                "return createHash('md5').update(p.img).digest('hex'); })));"
                % json.dumps('file:///' + os.path.join(ROOT, 'faithful', 'scene.js').replace('\\', '/')))
        js = json.loads(subprocess.run(['node', '--input-type=module', '-e', code], input=json.dumps(cs),
                                       capture_output=True, text=True, check=True).stdout)
    import hashlib
    bad = drawn = 0
    for i, c in enumerate(cs):
        want = draw(uc, c)
        port = bytearray(S.W * S.H)
        S.draw_thread(port, c, c['clip'])
        drawn += any(want)
        if bytes(port) != want or (js and js[i] != hashlib.md5(want).hexdigest()):
            bad += 1
            print('case', i, c, 'differs')
    print('%d trails, %d with a thread drawn, %d differ%s' % (n, drawn, bad, ' (JS too)' if js else ''))
    return bad != 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
