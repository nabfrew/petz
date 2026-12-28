#!/usr/bin/env python3
"""Print Ghidra's decompiled C for the function containing ADDR (or a label).

  python tools/decomp.py ADDR|LABEL [--fresh]
  python tools/decomp.py --grep REGEX        search all dumped functions

Reads work/decomp/<VA>.c produced by `python tools/ghidra_run.py dump`.  --fresh (or a
missing file) re-decompiles just that function first (~30 s Ghidra start-up), e.g. after
`ghidra_run.py labels` renamed things.  Decompiler output is a reading aid: anything the port
depends on is still checked against the disassembly (`tools/x86dis.py`).

A function whose start disagrees with funcs.csv gets a warning here;
the cure is `ghidra_run.py` import, fixbounds, labels, dump.
"""
import bisect
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from image import Image  # noqa: E402

ROOT = os.path.dirname(HERE)
DECOMP = os.path.join(ROOT, 'work', 'decomp')


def index():
    out = []
    p = os.path.join(DECOMP, 'index.tsv')
    if os.path.exists(p):
        with open(p) as f:
            for line in f:
                parts = line.rstrip('\n').split('\t')
                if len(parts) == 3 and parts[2].isdigit():  # skip a line still being written
                    out.append((int(parts[0], 16), parts[1], int(parts[2])))
    return sorted(out)


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    if argv[0] == '--grep':
        rx = re.compile(argv[1])
        for fn in sorted(os.listdir(DECOMP)):
            if not fn.endswith('.c'):
                continue
            with open(os.path.join(DECOMP, fn), encoding='utf-8', errors='replace') as f:
                lines = f.read().splitlines()
            for i, line in enumerate(lines):
                if rx.search(line):
                    print('%s:%d: %s' % (fn[:-2], i + 1, line.strip()[:160]))
        return 0
    img = Image()
    va = img.resolve(argv[0])
    idx = index()
    start = va
    if idx:
        k = bisect.bisect_right([e[0] for e in idx], va) - 1
        if k >= 0 and idx[k][0] <= va < idx[k][0] + max(idx[k][2], 1) + 16:
            start = idx[k][0]
    starts = img.func_starts()
    if img.is_code(start) and hasattr(img, 'eh_parent'):    # funcs.csv is there
        k = bisect.bisect_right(starts, start) - 1
        nxt = starts[k + 1] if k + 1 < len(starts) else img.text_hi
        cut = [e[0] for e in idx if starts[k] < e[0] < nxt]
        if starts[k] != start:
            print('// WARNING: %08X is not a function start but %s: this dump is from an unfixed project '
                  '(see tools/decomp.py), read tools/x86dis.py %08X --func' % (start, img.func_name(start), starts[k]))
        elif cut:
            print('// WARNING: this dump is from an unfixed project (see tools/decomp.py), which splits the '
                  'function at %s: parts may be missing, check tools/x86dis.py'
                  % ' '.join('%08X' % c for c in cut))
    path = os.path.join(DECOMP, '%08X.c' % start)
    if '--fresh' in argv or not os.path.exists(path):
        subprocess.call([sys.executable, os.path.join(HERE, 'ghidra_run.py'), 'dump', '%X' % va],
                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if not os.path.exists(path):
            print('no decompilation for %08X (run tools/ghidra_run.py import + dump)' % va)
            return 1
    with open(path, encoding='utf-8', errors='replace') as f:
        sys.stdout.write(f.read())
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
