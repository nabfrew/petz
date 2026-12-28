#!/usr/bin/env python3
"""Search a PE's sections for a byte pattern (`Petz 4.exe` unless --module is given).

  python tools/search_bytes.py "8b 0d ?? ?? 64 00"      hex bytes, spaced or not; ?? = any byte
  python tools/search_bytes.py --str "TOO MANY" [--wide]   text (--wide: UTF-16LE, as in dialogs / string tables)
  options: --module PATH   another PE, e.g. "game/catz4/Toyz/Arrowhead.toy"
           --section NAME  only this section (.text, .rdata, .data, .rsrc, ...)
           --context N     also show N bytes either side of the hit
           --disasm [N]    disassemble N instructions from the hit (default 5; code sections only)
           --max N         stop printing after N hits (default 100; the total is still counted)

Each hit: VA, section, file offset, containing function or label.  Absolute addresses are in the
file as VAs at the preferred base (little-endian), but xref.py is the better way to look for those.
Overlapping hits are all reported.
"""
import argparse
import os
import re
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
import capstone  # noqa: E402,F401
sys.path.insert(0, _here)
import dlldis  # noqa: E402
import x86dis  # noqa: E402
from image import Image  # noqa: E402


def open_module(path=None):
    """The exe with its labels, or another PE with its own exports (and exe imports) named."""
    if path is None:
        return Image()
    if not os.path.isfile(path):
        raise SystemExit('no such file: %s' % path)
    return dlldis.load(path)[0]


def parse_pattern(s):
    """'8b 0d ?? 00' or '8b0d??00' -> compiled regex (a lookahead, so overlapping hits count)."""
    t = re.sub(r'[\s,]+', '', s)
    toks = [t[i:i + 2] for i in range(0, len(t), 2)]
    if not toks or not all(re.fullmatch(r'\?\?|[0-9a-fA-F]{2}', x) for x in toks):
        raise SystemExit('bad pattern %r: want hex byte pairs, ?? for any byte' % s)
    return compile_bytes([None if x == '??' else int(x, 16) for x in toks]), len(toks)


def compile_bytes(vals):
    body = b''.join(b'.' if v is None else re.escape(bytes([v])) for v in vals)
    return re.compile(b'(?=' + body + b')', re.S)


def search(img, rx, section=None):
    """Yield (va, section, file offset) of every hit, section by section."""
    for sec in img.pe.sections:
        if section and sec.name != section:
            continue
        data = img.pe.data[sec.raw_off:sec.raw_off + sec.raw_size]
        for m in rx.finditer(data):
            yield img.pe.image_base + sec.vaddr + m.start(), sec, sec.raw_off + m.start()


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('pattern', nargs='?')
    ap.add_argument('--str', dest='text')
    ap.add_argument('--wide', action='store_true')
    ap.add_argument('--module')
    ap.add_argument('--section')
    ap.add_argument('--context', type=int, default=0)
    ap.add_argument('--disasm', type=int, nargs='?', const=5, default=0)
    ap.add_argument('--max', type=int, default=100)
    a = ap.parse_args(argv)
    if (a.pattern is None) == (not a.text):
        ap.error('give either a hex pattern or --str TEXT')
    if a.text:
        raw = a.text.encode('utf-16-le' if a.wide else 'latin-1')
        rx, n = compile_bytes(list(raw)), len(raw)
    else:
        rx, n = parse_pattern(a.pattern)
    img = open_module(a.module)
    names = [s.name for s in img.pe.sections]
    if a.section and a.section not in names:
        raise SystemExit('no section %s (have: %s)' % (a.section, ' '.join(names)))
    total = 0
    for va, sec, off in search(img, rx, a.section):
        total += 1
        if total > a.max:
            continue
        where = img.func_name(va) if img.is_code(va) else img.labels.get(va, '')
        print('%08X %-8s file+0x%06X  %s' % (va, sec.name, off, where))
        if a.context:
            lo = max(sec.raw_off, off - a.context)
            hi = min(sec.raw_off + sec.raw_size, off + n + a.context)
            d = img.pe.data
            print('    %s [%s] %s' % (d[lo:off].hex(' '), d[off:off + n].hex(' '), d[off + n:hi].hex(' ')))
        if a.disasm and sec.is_code:
            print('\n'.join('  ' + s for s in x86dis.disasm(img, va, a.disasm)))
    print('%d hits%s' % (total, ', first %d shown' % a.max if total > a.max else ''))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
