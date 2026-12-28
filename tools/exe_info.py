#!/usr/bin/env python3
"""PE summary.  python tools/exe_info.py FILE [--imports] [--exports] [--resources [TYPE]]"""
import collections
import datetime
import sys

sys.path.insert(0, __file__.rsplit('/', 1)[0].rsplit('\\', 1)[0])
from pe import PE  # noqa: E402


def main(argv):
    if not argv:
        print(__doc__)
        return 1
    pe = PE(argv[0])
    ts = datetime.datetime.utcfromtimestamp(pe.timestamp)
    print('%s: PE32 machine %04X, built %s UTC, linker %d.%02d, subsystem %d, OS %d.%d' % (
        argv[0], pe.machine, ts, pe.linker[0], pe.linker[1], pe.subsystem, *pe.os_ver))
    print('image base %08X, entry %08X, size %X, %d bytes on disk' % (
        pe.image_base, pe.entry, pe.size_image, len(pe.data)))
    for s in pe.sections:
        print('  %-8s VA %08X vsize %08X  raw %08X size %08X  ch %08X' % (
            s.name, pe.image_base + s.vaddr, s.vsize, s.raw_off, s.raw_size, s.chars))
    if '--imports' in argv:
        by = collections.defaultdict(list)
        for va, (dll, nm) in sorted(pe.imports().items()):
            by[dll].append((va, nm))
        for dll, lst in by.items():
            print('%s (%d)' % (dll, len(lst)))
            for va, nm in lst:
                print('    %08X %s' % (va, nm))
    else:
        by = collections.Counter(dll for dll, _ in pe.imports().values())
        print('imports:', ', '.join('%s(%d)' % kv for kv in by.items()))
    if '--exports' in argv:
        for va, nm in sorted(pe.exports().items()):
            print('  export %08X %s' % (va, nm))
    if '--resources' in argv:
        i = argv.index('--resources')
        want = argv[i + 1] if i + 1 < len(argv) and not argv[i + 1].startswith('--') else None
        res = pe.resources()
        cnt = collections.Counter(str(r[0]) for r in res)
        print('resources:', ', '.join('%s x%d' % kv for kv in cnt.items()))
        for r in res:
            if want is None or str(r[0]) == want:
                print('  %-12s %-28s lang %5s rva %08X size %d' % (r[0], r[1], r[2], r[3], r[4]))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
