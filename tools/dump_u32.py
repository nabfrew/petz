"""Dump u32 values (and, optionally, pointed-to C strings / doubles) from Petz 4.exe.

usage: python tools/dump_u32.py VA COUNT [--stride N] [--str] [--double]
  --stride N : bytes between entries (default 4); prints all u32 in each entry
  --str      : also print the C string each u32 points to (first word only)
  --double   : interpret the data at VA as COUNT little-endian doubles
"""
import argparse
import struct

from image import Image


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('va')
    ap.add_argument('count', type=int)
    ap.add_argument('--stride', type=int, default=4)
    ap.add_argument('--str', action='store_true')
    ap.add_argument('--double', action='store_true')
    a = ap.parse_args()
    img = Image()
    va = int(a.va, 16)
    if a.double:
        data = img.pe.read_va(va, 8 * a.count)
        for i in range(a.count):
            print('0x%08X %r' % (va + 8 * i, struct.unpack_from('<d', data, 8 * i)[0]))
        return
    for i in range(a.count):
        e = va + i * a.stride
        words = [img.pe.u32(e + 4 * k) for k in range(max(1, a.stride // 4))]
        line = '0x%08X [%3d] ' % (e, i) + ' '.join('%08X(%d)' % (w, w if w < 0x80000000 else w - (1 << 32)) for w in words)
        if a.str:
            try:
                line += '  ' + repr(img.pe.cstr_va(words[0]))
            except Exception:
                pass
        print(line)


if __name__ == '__main__':
    main()
