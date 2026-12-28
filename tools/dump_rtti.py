#!/usr/bin/env python3
"""MSVC 6 RTTI scanner for `Petz 4.exe`: names every vtable.

Layout (x86): vtable[-1] -> RTTICompleteObjectLocator
  {u32 sig(0), u32 offset, u32 cdOffset, TypeDescriptor*, ClassHierarchyDescriptor*}
TypeDescriptor {void* pVFTable(type_info vtable), void* spare, char name[] ".?AVName@@"}
ClassHierarchyDescriptor {u32 sig, u32 attributes, u32 numBases, BaseClassDescriptor** }
BaseClassDescriptor {TypeDescriptor*, u32 numContained, PMD{mdisp,pdisp,vdisp}, u32 attr}

  python tools/dump_rtti.py              print classes, bases, vtables (+ slot count)
  python tools/dump_rtti.py --csv        also write labels_rtti.csv (vtables + unnamed slots)
  python tools/dump_rtti.py --class X    vtable slots of class X with labels
"""
import csv
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from image import Image  # noqa: E402

UND = {}


def demangle_type(name):
    """'.?AVFoo@@' -> 'Foo', '.?AVBar@Foo@@' -> 'Foo::Bar' (templates left raw)."""
    s = name[4:] if name.startswith('.?A') else name
    if s.endswith('@@'):
        s = s[:-2]
    if '?' in s or '$' in s:
        return name[4:-2] if name.endswith('@@') else name
    return '::'.join(reversed(s.split('@')))


def scan(img):
    pe = img.pe
    rd = next(s for s in pe.sections if s.name == '.rdata')
    dt = next(s for s in pe.sections if s.name == '.data')
    d = pe.data
    tds = {}
    # TypeDescriptors live in .data (MSVC6): find ".?AV"/".?AU" names
    for sec in (dt, rd):
        blob = d[sec.raw_off:sec.raw_off + sec.raw_size]
        for tag in (b'.?AV', b'.?AU'):
            i = blob.find(tag)
            while i >= 0:
                end = blob.find(b'\0', i)
                td = pe.image_base + sec.vaddr + i - 8
                tds[td] = blob[i:end].decode('latin-1')
                i = blob.find(tag, i + 1)
    # COLs: in .rdata, sig 0, 3rd dword is a TD
    cols = {}
    blob = d[rd.raw_off:rd.raw_off + rd.raw_size]
    base = pe.image_base + rd.vaddr
    for i in range(0, len(blob) - 20, 4):
        sig, off, cdo, ptd, pchd = struct.unpack_from('<IIIII', blob, i)
        if sig == 0 and ptd in tds and pchd:
            cols[base + i] = (off, cdo, ptd, pchd)
    relocs = set(img.relocs())
    vtables = []
    for r in relocs:
        v = pe.u32(r)
        if v in cols and rd.vaddr <= r - pe.image_base < rd.vaddr + rd.vsize:
            vt = r + 4
            # count slots: consecutive relocated dwords pointing into .text
            n = 0
            while (vt + 4 * n) in relocs and img.is_code(pe.u32(vt + 4 * n)):
                n += 1
                if n > 1 and (vt + 4 * n - 4) != vt and pe.u32(vt + 4 * n) in cols:
                    break
            off, cdo, ptd, pchd = cols[v]
            vtables.append((vt, demangle_type(tds[ptd]), off, n, pchd))
    return tds, cols, sorted(vtables), relocs


def bases(img, pchd, tds):
    pe = img.pe
    sig, attr, nb, pbca = struct.unpack('<IIII', pe.read_va(pchd, 16))
    out = []
    for k in range(min(nb, 64)):
        bcd = pe.u32(pbca + 4 * k)
        ptd, ncont, mdisp, pdisp, vdisp, battr = struct.unpack('<IIiiiI', pe.read_va(bcd, 24))
        out.append((demangle_type(tds.get(ptd, '?')), mdisp))
    return out


def main(argv):
    if '--csv' in argv and os.path.exists('labels_rtti.csv'):
        os.remove('labels_rtti.csv')            # the list leaves out what has a name already: not its own of last time
    img = Image()
    tds, cols, vtables, relocs = scan(img)
    if '--class' in argv:
        want = argv[argv.index('--class') + 1]
        for vt, name, off, n, pchd in vtables:
            if name == want:
                print('%s vtable %08X (subobject offset %d), %d slots' % (name, vt, off, n))
                for k in range(n):
                    f = img.pe.u32(vt + 4 * k)
                    print('  +%03X %08X %s' % (4 * k, f, img.labels.get(f, '')))
        return 0
    print('%d type descriptors, %d COLs, %d vtables' % (len(tds), len(cols), len(vtables)))
    rows = []
    for vt, name, off, n, pchd in vtables:
        bl = bases(img, pchd, tds)
        print('%08X %-40s off %3d slots %3d  : %s' % (vt, name, off, n,
                                                      ', '.join(b for b, _ in bl[1:])))
        suffix = '' if off == 0 else '_%d' % off
        rows.append(('0x%08X' % vt, '%s::vftable%s' % (name, suffix),
                     'RTTI; %d slots; bases: %s' % (n, ', '.join(b for b, _ in bl[1:]))))
        for k in range(n):
            f = img.pe.u32(vt + 4 * k)
            if f not in img.labels:
                rows.append(('0x%08X' % f, '%s::vf%02X' % (name, 4 * k), 'virtual slot +%X (RTTI)' % (4 * k)))
    if '--csv' in argv:
        seen = set()
        with open('labels_rtti.csv', 'w', newline='', encoding='utf-8') as f:
            w = csv.writer(f, lineterminator='\n')
            w.writerow(['addr', 'name', 'comment'])
            for r in rows:
                if r[0] not in seen:
                    seen.add(r[0])
                    w.writerow(r)
        print('wrote %d rows to labels_rtti.csv' % len(seen))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
