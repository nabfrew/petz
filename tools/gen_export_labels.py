#!/usr/bin/env python3
"""Generate labels_exports.csv from the C++ exports of `Petz 4.exe`, labels_coff.csv from its COFF symbols.

`Petz 4.exe` exports ~5700 MSVC-decorated symbols (the breed/toy DLLs link against
them), which gives us class and method names for much of the engine.  Names are
undecorated with Visual Studio's undname.exe (path below, or $UNDNAME).

  python tools/gen_export_labels.py [EXE]

labels_coff.csv: the functions and named data the exe does not export (pe.py coff_symbols: the
linker left the whole symbol table in), minus string literals and RTTI records.

Output columns: addr,name,comment  -- addr = VA (0x00XXXXXX), name = short
`Class::method` (overloads keep the same name), comment = full undecorated
signature.  Hand-made labels go in labels.csv, which takes precedence.
"""
import csv
import glob
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pe import PE  # noqa: E402

DEFAULT_EXE = 'game/catz4/Petz 4.exe'


def find_undname():
    if os.environ.get('UNDNAME'):
        return os.environ['UNDNAME']
    pats = [r'C:/Program Files/Microsoft Visual Studio/*/*/VC/Tools/MSVC/*/bin/Hostx64/x86/undname.exe',
            r'C:/Program Files (x86)/Microsoft Visual Studio/*/*/VC/Tools/MSVC/*/bin/Hostx86/x86/undname.exe']
    for p in pats:
        hits = sorted(glob.glob(p))
        if hits:
            return hits[-1]
    raise SystemExit('undname.exe not found; set UNDNAME')


def undecorate(names):
    exe = find_undname()
    out = {}
    for i in range(0, len(names), 200):
        batch = names[i:i + 200]
        r = subprocess.run([exe] + batch, capture_output=True, text=True, errors='replace')
        cur = None
        for line in r.stdout.splitlines():
            m = re.match(r'Undecoration of :- "(.*)"', line)
            if m:
                cur = m.group(1)
                continue
            m = re.match(r'is :- "(.*)"', line)
            if m and cur is not None:
                out[cur] = m.group(1)
                cur = None
    return out


def short_name(full, raw):
    """'public: virtual void __thiscall PetSprite::Update(void)' -> 'PetSprite::Update'"""
    if full == raw:
        return raw
    s = re.sub(r'\(.*$', '', full)  # drop parameter list
    while True:                     # `pfvector<class XTSmartPtr<class Ledge *>,char const *>`: no spaces
        t = re.sub(r'(<[^<>]*?)(?:(?:class|struct|enum) | )(?=[^<>]*>)', r'\1', s)
        t = re.sub(r'<([^<> ]*)>', '\x01\\1\x02', t)
        if t == s:
            break
        s = t
    s = s.replace('\x01', '<').replace('\x02', '>')
    s = re.sub(r"`(\w+) deleting destructor'", r'\1_deleting_destructor', s)
    s = s.replace("`vftable'", 'vftable').replace("`vbtable'", 'vbtable')
    # data symbols: 'public: static int Foo::bar' -> last token
    toks = s.split(' ')
    name = toks[-1]
    if name.startswith('operator') or toks[-2:-1] == ['operator']:
        m = re.search(r'([\w:~]+::)?operator.*$', s)
        name = m.group(0) if m else name
    return name.strip()


def write(path, syms, und):
    rows = []
    for va, nm in sorted(syms.items()):
        full = und.get(nm, nm)
        rows.append(('0x%08X' % va, short_name(full, nm), full))
    with open(path, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, lineterminator='\n')
        w.writerow(['addr', 'name', 'comment'])
        w.writerows(rows)
    print('wrote %d labels to %s (%d undecorated)' % (len(rows), path, len(und)))


def main(argv):
    exe = argv[0] if argv else DEFAULT_EXE
    pe = PE(exe)
    exps = pe.exports()
    raw = sorted(set(exps.values()))
    und = undecorate(raw)
    write('labels_exports.csv', exps, und)
    coff = {}
    for va, nm, _, cls in pe.coff_symbols():
        if va not in exps and cls in (2, 3) and re.match(r'\?(?!\?_[CR])|_(?!_real@)|\$E', nm):
            coff.setdefault(va, nm)
    write('labels_coff.csv', coff, undecorate(sorted(n for n in set(coff.values()) if n[0] == '?')))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
