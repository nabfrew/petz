#!/usr/bin/env python3
"""Dump RCDATA 1003 (LoadInfo table read by XDownload::GetDefaultLoadInfoFromDLL 0x004392F0)
and the STRING ids 1000-1004 of game DLLs extracted under res/.

  python tools/rc1003.py [GLOB]      default res/{Area,Toyz,Clothes}/*
Layout: u32 count, then count x 72-byte records:
  char[32] className, char[32] displayName, s32 id, s32 kind
"""
import glob
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def records(path):
    d = open(path, 'rb').read()
    n = struct.unpack_from('<I', d, 0)[0]
    out = []
    for i in range(n):
        o = 4 + 72 * i
        cls = d[o:o + 32].split(b'\0')[0].decode('latin-1')
        disp = d[o + 32:o + 64].split(b'\0')[0].decode('latin-1')
        rid, kind = struct.unpack_from('<ii', d, o + 64)
        out.append((cls, disp, rid, kind))
    return n, len(d), out


def strings(folder):
    out = {}
    for p in glob.glob(os.path.join(folder, 'STRING', '*.txt')):
        for ln in open(p, encoding='utf-8'):
            if '\t' in ln:
                k, v = ln.rstrip('\n').split('\t', 1)
                out[int(k)] = v
    return out


def main(argv):
    pats = argv or [os.path.join(ROOT, 'res', k, '*') for k in ('Area', 'Toyz', 'Clothes')]
    for pat in pats:
        for folder in sorted(glob.glob(pat)):
            p = os.path.join(folder, 'RCDATA', '1003.bin')
            if not os.path.exists(p):
                continue
            n, size, recs = records(p)
            s = strings(folder)
            print('%-32s n=%d %s' % (os.path.basename(folder), n,
                  ' | '.join('%s=%s' % (k, s[k]) for k in (1000, 1001, 1002, 1004) if k in s)))
            for r in recs:
                print('    %-28s %-28s id=%d kind=%d' % r)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
