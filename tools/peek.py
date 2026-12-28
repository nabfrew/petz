#!/usr/bin/env python3
"""Read typed values from Petz 4.exe at VAs.
  python tools/peek.py TYPE ADDR [COUNT]    TYPE: d (double) f (float) i (s32) I (u32) h (s16) H (u16) b (s8) B (u8)
"""
import os
import struct
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from image import Image  # noqa: E402


def main(argv):
    t, addr = argv[0], int(argv[1], 16)
    n = int(argv[2]) if len(argv) > 2 else 1
    img = Image()
    sz = struct.calcsize('<' + t)
    data = img.pe.read_va(addr, sz * n)
    vals = struct.unpack('<%d%s' % (n, t), data)
    for i, v in enumerate(vals):
        print('%08X: %r' % (addr + i * sz, v))


if __name__ == '__main__':
    main(sys.argv[1:])
