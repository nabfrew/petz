#!/usr/bin/env python3
"""Dump resources of the breed/toy/clothing/area DLLs to res/<kind>/<file stem>/<TYPE>/<NAME>.<ext>.

  python tools/extract_breeds.py [GLOB ...]   default: Catz/*.cat Dogz/*.dog
"""
import glob
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pe import PE  # noqa: E402
from extract_resources import EXT, bitmap_file, string_table  # noqa: E402


def dump(path, outbase):
    pe = PE(path)
    n = 0
    for r in pe.resources():
        typ, name = str(r[0]), str(r[1])
        data = pe.resource_data(r)
        od = os.path.join(outbase, typ)
        os.makedirs(od, exist_ok=True)
        if typ == 'STRING':
            with open(os.path.join(od, name + '.txt'), 'w', encoding='utf-8') as f:
                f.write('\n'.join(string_table(int(name), data)) + '\n')
            continue
        if typ == 'BITMAP':
            data = bitmap_file(data)
        with open(os.path.join(od, name + '.' + EXT.get(typ, 'bin')), 'wb') as f:
            f.write(data)
        n += 1
    return n


def main(argv):
    pats = argv or ['game/catz4/Catz/*.cat', 'game/dogz4/Dogz/*.dog']
    for pat in pats:
        for path in sorted(glob.glob(pat)):
            kind = os.path.basename(os.path.dirname(path))
            stem = os.path.splitext(os.path.basename(path))[0].replace(' ', '_')
            n = dump(path, os.path.join('res', kind, stem))
            print('%-40s %4d -> res/%s/%s' % (path, n, kind, stem))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
