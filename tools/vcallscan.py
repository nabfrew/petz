"""Every indirect call / jmp through [reg + OFF] in a PE's code sections (linear capstone sweep).

  python tools/vcallscan.py "game/catz4/Petz 4.exe" 6b4        who calls pet vslot 0x6B4
  python tools/vcallscan.py game/dogz4/Dogz/Bulldog.dog 96c,970

A virtual call names only the slot offset, so this finds the callers of a virtual method that
xref.py (direct calls and relocated pointers) cannot. A linear sweep can misread data inside
code; check each hit with tools/x86dis.py. Used for docs/reverse-engineering/dead_goals.md.
"""
import os
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
import capstone  # noqa: E402
sys.path.insert(0, _here)
from pe import PE  # noqa: E402
offs = [int(x, 16) for x in sys.argv[2].split(',')]
needles = [('+ 0x%x]' % o) for o in offs]
pe = PE(sys.argv[1])
md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
for sec in pe.sections:
    if not sec.is_code:
        continue
    data = pe.data[sec.raw_off:sec.raw_off + min(sec.vsize, sec.raw_size)]
    va0 = pe.image_base + sec.vaddr
    i = 0
    while i < len(data):
        ins = next(md.disasm(data[i:i + 15], va0 + i, 1), None)
        if ins is None:
            i += 1
            continue
        if ins.mnemonic in ('call', 'jmp') and any(n in ins.op_str for n in needles):
            print('%s %08X %s %s' % (sys.argv[1].split('/')[-1], ins.address, ins.mnemonic, ins.op_str))
        i += ins.size
