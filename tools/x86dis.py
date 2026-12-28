#!/usr/bin/env python3
"""Disassemble `Petz 4.exe` (x86-32, capstone) with labels.

  python tools/x86dis.py ADDR|LABEL [N]      N instructions (default 60)
  python tools/x86dis.py ADDR|LABEL --func   until the first ret followed by padding/next label

Operands that hit a label, an IAT import or an ASCII string are annotated.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import capstone  # noqa: E402
from image import Image, annotate  # noqa: E402


def disasm(img, va, n=60, func=False):
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    md.detail = True
    code = img.pe.read_va(va, 0x4000 if func else n * 16)
    out = []
    count = 0
    max_jump = va
    for ins in md.disasm(code, va):
        if ins.address != va and ins.address in img.labels:
            out.append('')
            out.append('%s:' % img.labels[ins.address])
            if func and ins.address > max_jump:
                break
        elif ins.address == va and va in img.labels:
            out.append('%s:' % img.labels[va])
            if va in img.comments:
                out.append('  ; ' + img.comments[va])
        ops = annotate(img, ins.op_str)
        line = '  %08X  %-24s %-7s %s' % (ins.address, ins.bytes.hex(' ')[:24], ins.mnemonic, ops)
        if ins.address in img.comments and ins.address != va:
            line += '   ; ' + img.comments[ins.address]
        out.append(line)
        count += 1
        if func:
            if ins.mnemonic.startswith('j') and ins.operands and ins.operands[0].type == capstone.x86.X86_OP_IMM:
                max_jump = max(max_jump, ins.operands[0].imm)
            if ins.mnemonic == 'ret' and ins.address >= max_jump:
                break
            if count > 3000:
                break
        elif count >= n:
            break
    return out


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    img = Image()
    va = img.resolve(argv[0])
    func = '--func' in argv
    n = int(argv[1]) if len(argv) > 1 and argv[1].isdigit() else 60
    img.pe.imports()
    for line in disasm(img, va, n, func):
        print(line)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
