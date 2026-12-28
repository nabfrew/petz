#!/usr/bin/env python3
"""Ghidra's pseudo-C of functions in a game DLL (.env / .toy / .cat / .dog), a reading aid beside tools/dlldis.py.

  python tools/dlldecomp.py DLL VA...        -> work/decomp_dll/<DLL name>/<VA>.c, printed too

The DLL's exe imports (by ordinal) get the exe's names, and a virtual call through a register the name of that slot in PetSprite's vtable
(a guess: the object may be another class).  The Ghidra project is a temporary one, made anew for every call (about a minute)."""
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import dlldis  # noqa: E402
import ghidra_run as G  # noqa: E402
from vtslots import names  # noqa: E402

PETSPRITE, SLOTS = 0x0059EFC8, 611


def main(argv):
    dll, vas = argv[0], argv[1:]
    img, _ = dlldis.load(dll)
    out = os.path.join(G.ROOT, 'work', 'decomp_dll', os.path.basename(dll).replace(' ', '_'))
    tmp = tempfile.mkdtemp(prefix='petz4-dll-')
    try:
        src = os.path.join(tmp, 'in.dll')
        shutil.copy(dll, src)
        env = dict(os.environ, JAVA_HOME=G.JDK, PATH=os.path.join(G.JDK, 'bin') + os.pathsep + os.environ['PATH'])
        for var in ('XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'TEMP', 'TMP'):
            env[var] = os.path.join(tmp, var)
            os.makedirs(env[var])
        r = subprocess.run([os.path.join(G.GHIDRA, 'support', 'analyzeHeadless.bat'), tmp, 'p', '-import', src, '-max-cpu', '2', '-scriptPath', G.SCRIPTS,
                            '-postScript', 'DumpDecomp.java', out, '2', *vas], env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True)
        if 'DumpDecomp: wrote' not in r.stdout:
            print(r.stdout[-3000:], r.stderr[-1000:])
            return 1
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    exe = dlldis._exe()
    ords = dlldis.exe_ordinals()
    nm = names()
    slot = {4 * k: nm.get(struct.unpack('<I', exe.pe.read_va(PETSPRITE + 4 * k, 4))[0], '?') for k in range(SLOTS)}
    for va in vas:
        p = os.path.join(out, '%08X.c' % int(va, 16))
        s = open(p).read()
        s = re.sub(r'(?:\(undefined \*\)0x|_?DAT_|&?UNK_)8000([0-9a-f]{4})\b', lambda m: exe.labels.get(ords.get(int(m[1], 16)), m[0]), s)     # an IAT slot's value: 0x80000000 + the ordinal
        s = re.sub(r'(\(\*\*\(code \*\*\)\([^()]* \+ (0x[0-9a-f]+)\)\))', lambda m: '%s/*%s*/' % (m[1], slot.get(int(m[2], 16), '?').replace('PetSprite::', '')), s)
        open(p, 'w').write(s)
        print(s)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
