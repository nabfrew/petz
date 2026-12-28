#!/usr/bin/env python3
"""Dump every resource of the game PEs to res/<module>/<TYPE>/<NAME>.<ext>.

  python tools/extract_resources.py [game/catz4 game/dogz4 ...]

STRING tables are decoded into res/<module>/STRING/<block>.txt.  BITMAP resources
get a BMP file header prepended so they open as .bmp.  Custom PF.Magic types
(BHD, BDT, LNZ, SCP, FLH, FLM, TXT, WAV, BMP, STBL, OUT) are written raw.
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pe import PE  # noqa: E402

MODULES = ['Petz 4.exe', 'Petz 4 Rez.dll', 'Petz 4 Snd.dll', 'Intro Retail.dll',
           'Catz 4 Rez.dll', 'Catz 4 Snd.dll', 'Dogz 4 Rez.dll', 'Dogz 4 Snd.dll']
EXT = {'WAV': 'wav', 'BMP': 'bmp', 'BITMAP': 'bmp', 'LNZ': 'lnz', 'TXT': 'txt',
       'SCP': 'scp', 'BHD': 'bhd', 'BDT': 'bdt', 'FLH': 'flh', 'FLM': 'flm'}


def bitmap_file(dib):
    hsz, = struct.unpack_from('<I', dib, 0)
    bpp, = struct.unpack_from('<H', dib, 14)
    clr, = struct.unpack_from('<I', dib, 32) if hsz >= 36 else (0,)
    ncol = clr or (1 << bpp if bpp <= 8 else 0)
    off = 14 + hsz + 4 * ncol
    return b'BM' + struct.pack('<IHHI', 14 + len(dib), 0, 0, off) + dib


def string_table(block, data):
    out = []
    p = 0
    for i in range(16):
        n, = struct.unpack_from('<H', data, p)
        p += 2
        if n:
            s = data[p:p + 2 * n].decode('utf-16-le')
            out.append('%d\t%s' % ((block - 1) * 16 + i, s.replace('\n', '\\n').replace('\r', '\\r')))
        p += 2 * n
    return out


def main(argv):
    dirs = argv or ['game/catz4', 'game/dogz4']
    done = set()
    for d in dirs:
        for m in MODULES:
            path = os.path.join(d, m)
            if not os.path.exists(path) or m in done:
                continue
            done.add(m)
            pe = PE(path)
            base = os.path.join('res', os.path.splitext(m)[0].replace(' ', '_'))
            n = 0
            for r in pe.resources():
                typ, name = str(r[0]), str(r[1])
                data = pe.resource_data(r)
                od = os.path.join(base, typ)
                os.makedirs(od, exist_ok=True)
                if typ == 'STRING':
                    with open(os.path.join(od, name + '.txt'), 'w', encoding='utf-8') as f:
                        f.write('\n'.join(string_table(int(name), data)) + '\n')
                else:
                    if typ == 'BITMAP':
                        data = bitmap_file(data)
                    fn = name + '.' + EXT.get(typ, 'bin')
                    with open(os.path.join(od, fn), 'wb') as f:
                        f.write(data)
                n += 1
            print('%-20s %5d resources -> %s' % (m, n, base))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
