#!/usr/bin/env python3
"""Headless Ghidra driver for `Petz 4.exe` (project in work/ghidra_proj/, gitignored).

  python tools/ghidra_run.py import        create the project, import + full auto-analysis (slow, once)
  python tools/ghidra_run.py labels        apply labels_rtti.csv + docs/reverse-engineering/labels.csv (names, class namespaces)
  python tools/ghidra_run.py fixnoreturn   clear the wrongly inferred no-return of OperatorNew 0x00439A60
                                            (and NORETURN_FIXES) and repair the flow after their call sites
  python tools/ghidra_run.py fixbounds     make the functions exactly those of tools/gen_funcs.py: remove
                                            the others, re-disassemble what they cut, add the missing
  python tools/ghidra_run.py dump          decompile every function to work/decomp/<VA>.c + index.tsv
  python tools/ghidra_run.py dump VA...    decompile only these (refresh after renaming)

GHIDRA_CPUS limits the threads of import and dump (default: all; at most 8 decompilers).

New project: import, fixbounds (does what fixnoreturn did, for every function), labels, dump.

Then read code with `python tools/decomp.py ADDR|LABEL`.  GHIDRA_HOME and GHIDRA_JDK are the
folders of Ghidra 12 and of the JDK 25 it needs (default: where the installer Scoop puts them). Windows only.
"""
import os
import struct
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pe import PE  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.path.expanduser('~')
GHIDRA = os.environ.get('GHIDRA_HOME', os.path.join(HOME, 'scoop', 'apps', 'ghidra', 'current'))
JDK = os.environ.get('GHIDRA_JDK', os.path.join(HOME, 'scoop', 'apps', 'temurin25-jdk', 'current'))
# (Ghidra refuses project paths with a '.'-prefixed element)
PROJ_DIR = os.path.join(ROOT, 'work', 'ghidra_proj')
PROJ = 'petz4'
SRC_EXE = os.path.join(ROOT, 'game', 'catz4', 'Petz 4.exe')
# analyzeHeadless.bat mangles arguments with spaces: import a space-free copy
EXE = os.path.join(ROOT, 'work', 'ghidra_in', 'Petz4.exe')
PROG = 'Petz4.exe'
SCRIPTS = os.path.join(ROOT, 'tools', 'ghidra')
DECOMP = os.path.join(ROOT, 'work', 'decomp')
# Functions Ghidra's analysis marks no-return wrongly (only an error branch throws): every
# decompiled caller stopped at the call ("Subroutine does not return").
NORETURN_FIXES = ['0x00439A60']   # OperatorNew: calloc, on failure XApex error + throw


def write_exe():
    """SRC_EXE -> EXE with the COFF symbols' values made section-relative, as Ghidra expects
    (PE.coff_symbols): unpatched, every name lands 0x1000 too high in .text and starts a function there."""
    pe = PE(SRC_EXE)
    data = bytearray(pe.data)
    tab, n = struct.unpack_from('<II', data, pe.pe_off + 12)
    i = 0
    while i < n:
        off = tab + 18 * i
        val, sec, _, _, aux = struct.unpack_from('<IhHBB', data, off + 8)
        if sec > 0:
            struct.pack_into('<I', data, off + 8, val - pe.sections[sec - 1].vaddr)
        i += 1 + aux
    with open(EXE, 'wb') as f:
        f.write(data)


def cpus():
    return int(os.environ.get('GHIDRA_CPUS') or os.cpu_count() or 4)


def headless(*args):
    env = dict(os.environ, JAVA_HOME=JDK)
    env['PATH'] = os.path.join(JDK, 'bin') + os.pathsep + env['PATH']
    # Ghidra's settings, cache and temporary files stay in work/ too
    home = os.path.join(ROOT, 'work', 'ghidra_home')
    for var, sub in (('XDG_CONFIG_HOME', 'config'), ('XDG_CACHE_HOME', 'cache'), ('TEMP', 'tmp'), ('TMP', 'tmp')):
        env[var] = os.path.join(home, sub)
        os.makedirs(env[var], exist_ok=True)
    exe = os.path.join(GHIDRA, 'support', 'analyzeHeadless.bat')
    cmd = [exe, PROJ_DIR, PROJ] + list(args)
    print(' '.join('"%s"' % a if ' ' in a else a for a in cmd), flush=True)
    return subprocess.call(cmd, env=env, stdin=subprocess.DEVNULL)    # the .bat pauses on an error


def label_files():
    # later files win: generated RTTI names, then those made by hand
    files = [os.path.join(ROOT, 'labels_rtti.csv'), os.path.join(ROOT, 'docs', 'reverse-engineering', 'labels.csv')]
    return [f for f in files if os.path.exists(f)]


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    os.makedirs(PROJ_DIR, exist_ok=True)
    cmd = argv[0]
    if cmd == 'import':
        os.makedirs(os.path.dirname(EXE), exist_ok=True)
        write_exe()
        return headless('-import', EXE, '-overwrite', '-max-cpu', str(cpus()))
    if cmd == 'labels':
        lst = os.path.join(os.path.dirname(EXE), 'labels.txt')
        with open(lst, 'w', encoding='utf-8') as f:
            f.write('\n'.join(label_files()))
        return headless('-process', PROG, '-noanalysis', '-scriptPath', SCRIPTS,
                        '-postScript', 'ImportLabels.java', os.path.join(ROOT, 'funcs.csv'), lst)
    if cmd == 'fixbounds':
        import gen_funcs
        bounds = os.path.join(os.path.dirname(EXE), 'bounds.tsv')
        os.makedirs(os.path.dirname(EXE), exist_ok=True)
        f = gen_funcs.Finder(gen_funcs.Image())
        gen_funcs.write_ghidra(f, f.run(), bounds)
        return headless('-process', PROG, '-noanalysis', '-scriptPath', SCRIPTS,
                        '-postScript', 'FixBounds.java', bounds)
    if cmd == 'fixnoreturn':
        vas = ['0x%08X' % int(a, 16) for a in argv[1:]] or NORETURN_FIXES
        return headless('-process', PROG, '-noanalysis', '-scriptPath', SCRIPTS,
                        '-postScript', 'FixNoReturn.java', *vas)
    if cmd == 'dump':
        vas = ['0x%08X' % int(a, 16) for a in argv[1:]]
        return headless('-process', PROG, '-noanalysis', '-readOnly', '-scriptPath', SCRIPTS,
                        '-postScript', 'DumpDecomp.java', DECOMP, str(min(cpus(), 8)), *vas)
    print(__doc__)
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
