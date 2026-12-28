#!/usr/bin/env python3
"""Disassemble code in a game DLL (.env/.toy/.clo/.cat/.dog) with its imports from
`Petz 4.exe` (imported by ordinal) resolved to the exe's undecorated export names.

  python tools/dlldis.py DLL ADDR|EXPORT [N] [--func]
  python tools/dlldis.py DLL --exports      list exports
  python tools/dlldis.py DLL --imports      list exe imports with names
"""
import functools
import os
import struct
import sys

_here = os.path.dirname(os.path.abspath(__file__))
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
import capstone  # noqa: E402,F401
sys.path.insert(0, _here)
from image import Image, EXE  # noqa: E402
from pe import PE  # noqa: E402
import x86dis  # noqa: E402


def exe_ordinals():
    """{ordinal: va} of Petz 4.exe exports."""
    pe = PE(EXE)
    rva, _ = pe.dirs[0]
    p = pe.rva2off(rva)
    (_, _, _, _, _, base, nfunc, _, afun, _, _) = struct.unpack_from('<IIHHIIIIIII', pe.data, p)
    funcs = struct.unpack_from('<%dI' % nfunc, pe.data, pe.rva2off(afun))
    return {base + i: pe.image_base + f for i, f in enumerate(funcs) if f}


@functools.lru_cache(maxsize=None)
def _exe():
    return Image()


def load(path):
    exe = _exe()
    img = Image(path)
    img.labels = {}
    img.comments = {}
    ords = exe_ordinals()
    imp = {}
    for iat, (dll, nm) in img.pe.imports().items():
        if dll.lower().startswith('petz 4') and nm.startswith('ord_'):
            va = ords.get(int(nm[4:]))
            full = exe.labels.get(va, nm)
            img.imports[iat] = ('Petz4', '%s@%08X' % (full, va or 0))
            imp[iat] = (full, va, exe.comments.get(va, ''))
    for va, nm in img.pe.exports().items():
        img.labels[va] = nm
    img.by_name = {n: [v] for v, n in img.labels.items()}
    return img, imp


def main(argv):
    path = argv[0]
    img, imp = load(path)
    if argv[1] == '--exports':
        for va, nm in sorted(img.pe.exports().items()):
            print('%08X %s' % (va, nm))
        return 0
    if argv[1] == '--imports':
        for iat, (nm, va, com) in sorted(imp.items()):
            print('%08X -> %08X %s   %s' % (iat, va or 0, nm, com))
        return 0
    a = argv[1]
    va = img.by_name[a][0] if a in img.by_name else int(a, 16)
    func = '--func' in argv
    n = int(argv[2]) if len(argv) > 2 and argv[2].isdigit() else 60
    print('\n'.join(x86dis.disasm(img, va, n, func)))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
