#!/usr/bin/env python3
"""tools/x87.py against the CPU's own fsin / fcos / fpatan, and faithful/x87.js against tools/x87.py.

  python tools/x87_check.py [N]

The instructions are run in this process from a few bytes of machine code (Windows, x64), under the game's
control word 0x027F.  Integer velocities, random angles, multiples of pi / 128 and values near them."""
import ctypes
import json
import math
import os
import random
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import x87  # noqa: E402

SET, END = 'd97948 d96940', 'dd5920 d96948 c3'    # fnstcw [rcx+48] fldcw [rcx+40] ... fstp qword [rcx+20] fldcw [rcx+48] ret
CODE = {'sin_mul': 'dd01 d9fe dc4908', 'cos_mul': 'dd01 d9ff dc4908', 'sin': 'dd01 d9fe', 'cos': 'dd01 d9ff',
        'atan2': 'dd01 dd4108 d9f3', 'cos_atan2': 'dd01 dd4108 d9f3 d9ff'}


def machine():
    k = ctypes.windll.kernel32
    k.VirtualAlloc.restype = ctypes.c_void_p
    k.VirtualAlloc.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.c_uint32]
    buf = ctypes.create_string_buffer(0x60)

    def make(code):
        code = bytes.fromhex((SET + code + END).replace(' ', ''))
        p = k.VirtualAlloc(None, 4096, 0x3000, 0x40)
        ctypes.memmove(p, code, len(code))
        f = ctypes.CFUNCTYPE(None, ctypes.c_void_p)(p)

        def call(a, b=0.0):
            struct.pack_into('<2d', buf, 0, a, b)
            struct.pack_into('<H', buf, 0x40, 0x27F)
            f(ctypes.addressof(buf))
            return struct.unpack_from('<d', buf, 0x20)[0]
        return call
    return {n: make(c) for n, c in CODE.items()}


def cases(n):
    rng = random.Random(1)
    for y in range(-40, 41):
        for x in range(-40, 41):
            yield 'atan2', float(y), float(x)
            yield 'cos_atan2', float(y), float(x)
            s, a = math.sqrt(x * x + y * y), math.atan2(y, x)
            yield 'sin_mul', a, s
            yield 'cos_mul', a, s
    for y in (0.0, -0.0, 1.0, -1.0, 5e-324, -1e-300):
        for x in (0.0, -0.0, 2.0, -2.0, 1e300, -5e-324):
            yield 'atan2', y, x
    for i in range(-512, 513):
        for d in (0.0, 1e-9, -1e-15):
            yield 'sin', i * math.pi / 128 + d, 0.0
            yield 'cos', i * math.pi / 128 + d, 0.0
    for _ in range(n):
        a, b = rng.uniform(-7, 7), rng.uniform(-300, 300)
        yield 'sin_mul', a, b
        yield 'cos_mul', a, b
        yield 'atan2', rng.uniform(-900, 900), b
        yield 'sin', rng.uniform(-1, 1) * 2.0 ** -rng.randrange(60), 0.0


def main():
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 20000
    hw = machine()
    mine = {k: getattr(x87, k) for k in CODE if k != 'cos_atan2'}
    mine['cos_atan2'] = lambda y, x: x87.cos(x87.fpatan(y, x))
    one = ('sin', 'cos')
    bad, done, out = {}, 0, []
    for f, a, b in cases(n):
        got = mine[f](a) if f in one else mine[f](a, b)
        want = hw[f](a, b)
        done += 1
        if got != want:
            bad.setdefault(f, []).append((a, b, got, want))
        out.append([f, a, b, got])
    for f, v in bad.items():
        print('%s: %d differ from the CPU, e.g. %s' % (f, len(v), v[:3]))
    print('x87.py: %d compared with the CPU, %d differ' % (done, sum(map(len, bad.values()))))
    js = ("import * as X from %s; import { readFileSync } from 'node:fs'; const v = JSON.parse(readFileSync(0, 'utf8')); let bad = 0;"
          "const F = { sin_mul: X.sinMul, cos_mul: X.cosMul, sin: X.sin, cos: X.cos, atan2: X.atan2, cos_atan2: (y, x) => X.cos(X.fpatan(y, x)) };"
          "const t = performance.now(); for (const [f, a, b, w] of v) if (F[f](a, b) !== w && bad++ < 5) console.log(f, a, b, F[f](a, b), w);"
          "console.log(`x87.js: ${v.length} compared with x87.py, ${bad} differ (${((performance.now() - t) / v.length * 1000).toFixed(1)} us each)`); process.exit(bad ? 1 : 0);"
          % json.dumps('file:///' + os.path.join(os.path.dirname(HERE), 'faithful', 'x87.js').replace('\\', '/')))
    r = subprocess.run(['node', '--input-type=module', '-e', js], input=json.dumps(out), text=True).returncode
    return 1 if bad or r else 0


if __name__ == '__main__':
    sys.exit(main())
