#!/usr/bin/env python3
"""Print an exe vtable's slots with their names (labels.csv, labels_exports.csv, labels_rtti.csv).

  python tools/vtslots.py 0x0059C550 188          AlpoSprite's main vtable (slot offset, target, name)
  python tools/vtslots.py 0x0059C51C 12           its Host sub-object vtable (RunClicks, RunAlways, RunUpdate ...)
  python tools/vtslots.py 0x0059C550 188 --grep Sound

Slot offsets are what `call dword ptr [reg + off]` uses; DLL subclasses: tools/dllvtbl.py.
"""
import csv
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
from pe import PE  # noqa: E402

ROOT = os.path.dirname(HERE)
LABELS = os.path.join('docs', 'reverse-engineering', 'labels.csv')


def names():
    out = {}
    for f in (LABELS, 'labels_exports.csv', 'labels_rtti.csv'):      # first wins
        p = os.path.join(ROOT, f)
        if not os.path.exists(p):
            continue
        with open(p, encoding='utf-8') as fh:
            for row in csv.reader(fh):
                if row and row[0].startswith('0x'):
                    out.setdefault(int(row[0], 16), row[1])
    return out


def main(argv):
    grep = None
    if '--grep' in argv:
        i = argv.index('--grep')
        grep = re.compile(argv[i + 1], re.I)
        argv = argv[:i] + argv[i + 2:]
    vt = int(argv[0], 16)
    n = int(argv[1]) if len(argv) > 1 else 64
    pe = PE(os.path.join(ROOT, 'game', 'catz4', 'Petz 4.exe'))
    nm = names()
    for k in range(n):
        t = struct.unpack('<I', pe.read_va(vt + 4 * k, 4))[0]
        line = '+%03X %08X %s' % (4 * k, t, nm.get(t, '?'))
        if grep is None or grep.search(line):
            print(line)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
