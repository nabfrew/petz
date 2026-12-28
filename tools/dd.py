#!/usr/bin/env python3
"""Dump data from Petz 4.exe at a VA as dwords (default), words or bytes, with labels
for dwords that point at labelled addresses (jump tables, vtables, pointer tables).

  python tools/dd.py ADDR|LABEL [COUNT] [-w|-b|-s] [--signed]
    -w  16-bit words   -b  bytes   -s  C string
"""
import struct
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from image import Image  # noqa: E402


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('-')]
    flags = [a for a in sys.argv[1:] if a.startswith('-')]
    if not args:
        print(__doc__)
        return
    img = Image()
    va = img.resolve(args[0])
    n = int(args[1], 0) if len(args) > 1 else 16
    signed = '--signed' in flags
    if '-s' in flags:
        print(repr(img.pe.cstr_va(va)))
        return
    size, fmt = 4, ('<i' if signed else '<I')
    if '-w' in flags:
        size, fmt = 2, ('<h' if signed else '<H')
    elif '-b' in flags:
        size, fmt = 1, ('<b' if signed else '<B')
    data = img.pe.read_va(va, n * size)
    per = {4: 4, 2: 8, 1: 16}[size]
    for i in range(0, n, per):
        vals = []
        for j in range(i, min(n, i + per)):
            v = struct.unpack_from(fmt, data, j * size)[0]
            if size == 4:
                s = '%08X' % (v & 0xFFFFFFFF) if not signed else str(v)
                name = img.labels.get(v)
                if name is None and img.is_code(v):
                    name = img.func_name(v)
                if name:
                    s += ' <%s>' % name
            else:
                s = str(v) if signed else ('%0*X' % (size * 2, v))
            vals.append(s)
        print('%08X  %s' % (va + i * size, '  '.join(vals)))


if __name__ == '__main__':
    main()
