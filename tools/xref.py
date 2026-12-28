#!/usr/bin/env python3
"""Find references to an address in `Petz 4.exe`.

  python tools/xref.py ADDR|LABEL [--calls]

Finds (1) E8/E9 rel32 calls/jumps in .text, (2) relocated absolute dwords
(from the .reloc table: pushes of string/data addresses, vtables, jump tables,
`call [iat]`) anywhere in the image.  For each hit it prints the containing
function (nearest preceding label) when known.
"""
import bisect
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from image import Image  # noqa: E402


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    img = Image()
    target = img.resolve(argv[0])
    calls_only = '--calls' in argv
    pe = img.pe
    labs = sorted(img.labels)
    hits = []
    t = img.text
    code = pe.data[t.raw_off:t.raw_off + t.vsize]
    base = img.text_lo
    i = code.find(b'\xe8')
    for op in (b'\xe8', b'\xe9'):
        i = code.find(op)
        while i >= 0:
            if i + 5 <= len(code):
                rel, = struct.unpack_from('<i', code, i + 1)
                if base + i + 5 + rel == target:
                    hits.append((base + i, 'call' if op == b'\xe8' else 'jmp'))
            i = code.find(op, i + 1)
    if not calls_only:
        for r in img.relocs():
            if pe.u32(r) == target:
                hits.append((r, 'abs'))
    for va, kind in sorted(hits):
        fn = img.func_name(va) if img.is_code(va) else ''
        sec = pe.section_of_rva(va - pe.image_base)
        print('%08X %-4s %-6s %s' % (va, kind, sec.name if sec else '?', fn))
    print('%d refs to %08X' % (len(hits), target))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
