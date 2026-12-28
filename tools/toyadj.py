#!/usr/bin/env python3
"""Read a toy DLL's InitToyExtraCode adj table by symbolic execution of its straight-line code.

  python tools/toyadj.py "game/catz4/Toyz/Wood Cat Brush.toy" [VA] [--host]
  python tools/toyadj.py --all          every Toyz DLL of both CDs: each class's table

Most toy DLLs' InitToyExtraCode (vslot 0x2E8) is one pattern (docs/reverse-engineering/notes/toys_C.md): `first` false ->
return; else per adj value a `push value; push index; call [vtbl + 0x190]` (SetAdjValue), the
value either an immediate or `((rand() >> 2) % n) + base` (`sar eax, 2; cdq; mov ecx, n; idiv ecx;
add edx, base`).  This reads that code with a tiny symbolic x86 (registers hold immediates, `this`,
the vtable, rand results or `rand % n + base` terms; the stack the pushes) and prints the table in
the toybeh/White_Pillow.py init_adj format: (index, value) or (index, base, n), in call order,
with the rand() draws checked to be consumed in the order they were drawn.  Anything outside the
subset stops the read and is reported with its address, so a table is either exact or flagged:
it is a reading aid for the port, each DLL's code is still read by hand (tools/dlldis.py).

Known shapes it handles: `push ecx` after `mov ecx, n; idiv ecx` (the divisor reused as the index,
e.g. Olive Treat Dish 0x100013B9), the vtable / rand pointer kept in ebx / edi, the base call
(`call [imp]` to ToySprite::InitToyExtraCode or a class's own, reported as 'call NAME').
"""
import glob
import os
import struct
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
import capstone  # noqa: E402
sys.path.insert(0, _here)
import dlldis  # noqa: E402

ROOT = os.path.dirname(_here)


class Rand:
    def __init__(self, k):
        self.k, self.sar, self.mod, self.base = k, 0, None, 0

    def __repr__(self):
        return 'rand%d>>%d%%%s+%d' % (self.k, self.sar, self.mod, self.base)


def find_vtables(path):
    """The DLL's ToySprite-derived vtables (dllvtbl.find over 0x005A3388, 188 slots) and the
    target of each one's slot 0x2E8 (InitToyExtraCode)."""
    import dllvtbl
    from image import Image
    img, imp = dlldis.load(path)
    out = []
    for vt in dllvtbl.find(img, imp, Image(), 0x005A3388, 188):
        out.append((vt, img.pe.u32(vt + 0x2E8)))
    return img, imp, out


def read(img, imp, va, limit=400):
    """Symbolically run from va to the first ret.  -> (entries, notes)."""
    md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    md.detail = False
    code = img.pe.read_va(va, 0x1000)
    regs = {'ecx': 'this', 'esp': 0}
    stack = []
    entries, notes = [], []
    nrand = [0]
    consumed = []
    first_skip = None
    for ins in md.disasm(code, va):
        if limit <= 0:
            notes.append('limit')
            break
        limit -= 1
        m, ops = ins.mnemonic, ins.op_str
        a = [o.strip() for o in ops.split(',')] if ops else []

        def val(o):
            if o.startswith('0x') or o.lstrip('-').isdigit():
                return int(o, 0)
            if o in regs:
                return regs[o]
            if o.startswith('byte ptr [esp + 4]') or o.startswith('byte ptr [esp + 8]'):
                return 'first'
            if o.startswith('dword ptr ['):
                inner = o[len('dword ptr ['):-1]
                if inner in ('esi', 'ecx', 'eax', 'edi', 'ebx', 'edx') and regs.get(inner) == 'this':
                    return 'vtbl'
                try:
                    addr = int(inner, 16)
                except ValueError:
                    return None
                if addr in img.imports:
                    return ('imp', img.imports[addr][1])
            return None

        if m == 'mov':
            v = val(a[1])
            if v is None and not a[1].startswith('dword ptr [esp'):
                notes.append('%08X stop: %s %s' % (ins.address, m, ops))
                break
            regs[a[0]] = v
        elif m == 'test' and a[0] == a[1] and a[0] in ('al', 'cl', 'dl', 'bl'):
            pass
        elif m in ('je', 'jz') and first_skip is None:
            first_skip = int(a[0], 16)
            notes.append('first only (else -> %08X)' % first_skip)
        elif m == 'push':
            stack.append(val(a[0]))
        elif m == 'pop':
            if stack:
                stack.pop()
        elif m == 'call':
            t = val(a[0])
            if a[0].startswith('dword ptr [') and '+ 0x190]' in a[0]:
                idx, v = stack.pop(), stack.pop()
                if isinstance(v, Rand):
                    consumed.append(v.k)
                    if v.sar != 2 or v.mod is None:
                        notes.append('%08X odd rand term %r' % (ins.address, v))
                    entries.append((idx, v.base, v.mod))
                else:
                    entries.append((idx, v))
                regs['eax'] = regs['ecx'] = regs['edx'] = None
            elif isinstance(t, tuple) and t[0] == 'imp' and 'rand' in t[1] and 'srand' not in t[1]:
                regs['eax'] = Rand(nrand[0])
                nrand[0] += 1
                regs['ecx'] = regs['edx'] = None
            elif isinstance(t, tuple) and t[0] == 'imp':
                notes.append('%08X call %s' % (ins.address, t[1]))
                regs['eax'] = regs['ecx'] = regs['edx'] = None
            else:
                notes.append('%08X stop: call %s' % (ins.address, ops))
                break
        elif m == 'sar' and isinstance(regs.get(a[0]), Rand):
            regs[a[0]].sar += int(a[1], 0)
        elif m == 'cdq':
            regs['edx'] = ('sign', regs.get('eax'))
        elif m == 'idiv':
            q = regs.get('eax')
            n = regs.get(a[0])
            if not isinstance(q, Rand) or not isinstance(n, int):
                notes.append('%08X stop: idiv %r / %r' % (ins.address, q, n))
                break
            r = Rand(q.k)
            r.sar, r.mod = q.sar, n
            regs['edx'] = r
            regs['eax'] = None
        elif m == 'add' and isinstance(regs.get(a[0]), Rand) and isinstance(val(a[1]), int):
            regs[a[0]].base += val(a[1])
        elif m == 'lea' and a[1].startswith('[') and '+' in a[1]:
            src, off = a[1][1:-1].split('+')
            src, off = src.strip(), int(off.strip(), 0)
            v = regs.get(src)
            if isinstance(v, Rand):
                r = Rand(v.k)
                r.sar, r.mod, r.base = v.sar, v.mod, v.base + off
                regs[a[0]] = r
            else:
                notes.append('%08X stop: %s %s' % (ins.address, m, ops))
                break
        elif m == 'ret':
            break
        elif m in ('xor',) and a[0] == a[1]:
            regs[a[0]] = 0
        else:
            notes.append('%08X stop: %s %s' % (ins.address, m, ops))
            break
    if consumed != sorted(consumed):
        notes.append('rand draws consumed out of order %r' % consumed)
    return entries, notes


def fmt(entries):
    return '[' + ', '.join('(%s)' % ', '.join(str(x) for x in e) for e in entries) + ']'


def main(argv):
    if argv and argv[0] == '--all':
        seen = {}
        for f in sorted(glob.glob(os.path.join(ROOT, 'game', '*', 'Toyz', '*.toy'))):
            n = os.path.basename(f)
            if n in seen:
                continue
            seen[n] = f
            try:
                img, imp, vts = find_vtables(f)
            except Exception as e:
                print('%-28s error %s' % (n, e))
                continue
            for vt, va in vts:
                if not (img.pe.image_base <= va < img.pe.image_base + 0x100000):
                    print('%-28s vt %08X 0x2E8 -> %08X (exe)' % (n, vt, va))
                    continue
                e, notes = read(img, imp, va)
                print('%-28s vt %08X 0x2E8 %08X %s %s' % (n, vt, va, fmt(e), '; '.join(notes)))
        return 0
    path = argv[0]
    img, imp = dlldis.load(path)
    if len(argv) > 1 and not argv[1].startswith('--'):
        e, notes = read(img, imp, int(argv[1], 16))
        print(fmt(e))
        for n in notes:
            print('  ' + n)
        return 0
    img, imp, vts = find_vtables(path)
    for vt, va in vts:
        e, notes = read(img, imp, va) if img.pe.image_base <= va < img.pe.image_base + 0x100000 else ([], ['exe'])
        print('vt %08X 0x2E8 %08X %s' % (vt, va, fmt(e)))
        for n in notes:
            print('  ' + n)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
