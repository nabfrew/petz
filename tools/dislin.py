#!/usr/bin/env python3
"""Linear-sweep disassembly of a VA range of `Petz 4.exe` (for grepping struct offsets).

  python tools/dislin.py START END > out.txt

Same line format and annotations as tools/x86dis.py; undecodable bytes are skipped one at a
time (`db`), so the sweep never stops early. Labels are printed as `name:` lines.
"""
import os
import sys

here = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, here)
import capstone  # noqa: E402
from image import Image, annotate  # noqa: E402


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 1
    img = Image()
    img.pe.imports()
    start, end = img.resolve(argv[0]), img.resolve(argv[1])
    code = img.pe.read_va(start, end - start)
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    off = 0
    out = sys.stdout
    while off < len(code):
        progressed = False
        for ins in md.disasm(code[off:], start + off):
            if ins.address in img.labels:
                out.write('\n%s:\n' % img.labels[ins.address])
            out.write('  %08X  %-7s %s\n' % (ins.address, ins.mnemonic, annotate(img, ins.op_str)))
            off = ins.address + ins.size - start
            progressed = True
        if off < len(code):
            if not progressed or True:
                out.write('  %08X  db      0x%02x\n' % (start + off, code[off]))
                off += 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
