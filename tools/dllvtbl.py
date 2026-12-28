#!/usr/bin/env python3
"""Dump a vtable in a game DLL (.env/.toy/...) slot by slot, next to the exe base class's
vtable, so overridden slots stand out.

  python tools/dllvtbl.py DLL VTABLE_VA [N] [--base EXE_VTABLE_VA]
  python tools/dllvtbl.py DLL --find EXE_VTABLE_VA [N] [--host]   find the DLL's vtables derived from it

Each DLL slot is shown as: its target, and if the target is an import thunk
(`jmp [IAT]`) the exe function it forwards to. `--base` prints the exe's own slot
(e.g. DownloadArea::vftable 0x0059CA94) in a third column; '*' marks an override.
`--find` scans the DLL's data sections for runs of N dwords of which at least half
forward to the same exe function as the base vtable's slot, and lists each hit with
its overridden slots only (e.g. `--find 0x0059CA94 77` = the Area subclasses,
`--find 0x0059C550 183` = AlpoSprite subclasses).  `--host` also compares the Host sub-object
vtable (12 slots ending 4 bytes before the main one: RunClicks +0, RunAlways +4, RunUpdate +8),
where per-tick behaviour is overridden.
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dlldis  # noqa: E402
from image import Image  # noqa: E402


def thunk_target(img, imp, va):
    """If va is `jmp dword ptr [iat]` with iat an exe import, return (name, exe_va)."""
    try:
        b = img.pe.read_va(va, 6)
    except Exception:
        return None
    if b[:2] == b'\xff\x25':
        iat = struct.unpack_from('<I', b, 2)[0]
        if iat in imp:
            nm, eva, _ = imp[iat]
            return nm, eva
        if iat in img.imports:
            return '%s!%s' % img.imports[iat], None
    return None


def slot_line(img, imp, exe, vt, k, base):
    t = img.pe.u32(vt + 4 * k)
    th = thunk_target(img, imp, t)
    desc = ('-> %s @%08X' % (th[0], th[1] or 0)) if th else img.labels.get(t, '(dll)')
    bcol, same = '', True
    if base is not None:
        bt = exe.pe.u32(base + 4 * k)
        bn = exe.labels.get(bt, 'sub_%08X' % bt)
        same = th is not None and th[1] == bt
        bcol = '%s base %08X %s' % (' ' if same else '*', bt, bn)
    return '+%03X  %08X  %-60s %s' % (4 * k, t, desc, bcol), same


def thunk_map(img, imp):
    """{thunk_va: exe_va} for every `jmp dword ptr [iat]` in the DLL's code."""
    out = {}
    ib = img.pe.image_base
    for s in img.pe.sections:
        if not s.is_code:
            continue
        code = img.pe.data[s.raw_off:s.raw_off + min(s.vsize, s.raw_size)]
        i = code.find(b'\xff\x25')
        while i >= 0:
            iat = struct.unpack_from('<I', code, i + 2)[0] if i + 6 <= len(code) else 0
            if iat in imp:
                out[ib + s.vaddr + i] = imp[iat][1]
            i = code.find(b'\xff\x25', i + 1)
    return out


def find(img, imp, exe, base, n):
    bslots = [exe.pe.u32(base + 4 * k) for k in range(n)]
    tm = thunk_map(img, imp)
    hits = []
    ib = img.pe.image_base
    for s in img.pe.sections:
        if s.is_code:
            continue
        raw = img.pe.data[s.raw_off:s.raw_off + min(s.vsize, s.raw_size)]
        words = struct.unpack_from('<%dI' % (len(raw) // 4), raw)
        k0 = 0
        while k0 + n <= len(words):
            same = sum(1 for k in range(n) if tm.get(words[k0 + k]) == bslots[k])
            if same * 2 >= n:
                hits.append(ib + s.vaddr + 4 * k0)
                k0 += n
            else:
                k0 += 1
    return hits


HOST_SLOTS = 12


def main(argv):
    base = None
    host = '--host' in argv
    argv = [a for a in argv if a != '--host']
    if '--base' in argv:
        i = argv.index('--base')
        base = int(argv[i + 1], 16)
        argv = argv[:i] + argv[i + 2:]
    img, imp = dlldis.load(argv[0])
    exe = Image()
    if argv[1] == '--find':
        base = int(argv[2], 16)
        n = int(argv[3]) if len(argv) > 3 else 77
        for vt in find(img, imp, exe, base, n):
            print('vtable %08X' % vt)
            for k in range(n):
                line, same = slot_line(img, imp, exe, vt, k, base)
                if not same:
                    print('  ' + line)
            if host:
                # MSVC emits a class's vtables back to back, each after its RTTI locator: the
                # 12-slot Host sub-object vtable (+0x3430: RunClicks, RunAlways, RunUpdate...)
                # ends 4 bytes before the main one.
                hv, hb = vt - 4 - 4 * HOST_SLOTS, base - 4 - 4 * HOST_SLOTS
                print('  Host vtable %08X (sub-object +0x3430)' % hv)
                for k in range(HOST_SLOTS):
                    line, same = slot_line(img, imp, exe, hv, k, hb)
                    if not same:
                        print('    ' + line)
        return 0
    vt = int(argv[1], 16)
    n = int(argv[2]) if len(argv) > 2 else 80
    for k in range(n):
        try:
            print(slot_line(img, imp, exe, vt, k, base)[0])
        except Exception:
            break
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
