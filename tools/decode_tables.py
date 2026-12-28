#!/usr/bin/env python3
"""Decode a table or an array of structs in a PE (`Petz 4.exe` unless --module is given).

  python tools/decode_tables.py ADDR|LABEL COUNT FMT
  python tools/decode_tables.py ADDR|LABEL COUNT struct:SIZE:F1,F2,...    SIZE = stride in bytes (0x.. or decimal)
  python tools/decode_tables.py ADDR|LABEL COUNT ptr --follow N FMT2      N entries of FMT2 at each pointer
  option: --module PATH    another PE, e.g. "game/catz4/Toyz/Arrowhead.toy" (addresses are its own VAs)

FMT:    u8 s8 u16 s16 u32 s32 x32 (hex) f32 f64 ptr nullstr hex16 (a row of 16 bytes)
Fields: any FMT except hex16, packed in order; F@OFF puts a field at that offset in the struct.
ptr shows the label, import, function or string it points to.  FMT2 may be a struct too.

Only what is in the file is decoded: a table in bss (zero on disk, filled at run time) or one that
runs past its section's file data is an error, not zeros.
"""
import argparse
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from search_bytes import open_module  # noqa: E402
from image import string_at  # noqa: E402

SCALAR = {'u8': '<B', 's8': '<b', 'u16': '<H', 's16': '<h', 'u32': '<I', 's32': '<i', 'x32': '<I',
          'f32': '<f', 'f64': '<d', 'ptr': '<I'}


class Bad(Exception):
    pass


def read(img, va, n):
    """n bytes at va, all inside one section's file data."""
    pe = img.pe
    sec = pe.section_of_rva(va - pe.image_base)
    if sec is None:
        raise Bad('%08X is not in any section' % va)
    d = va - pe.image_base - sec.vaddr
    if d + n > sec.raw_size:
        raise Bad('%08X+%X is past the file data of %s (bss: only filled at run time)' % (va, n, sec.name))
    return pe.data[sec.raw_off + d:sec.raw_off + d + n]


def show_ptr(img, v):
    if not v:
        return 'NULL'
    nm = img.name(v)
    if nm is None and img.is_code(v):
        nm = img.func_name(v)
    if nm is None:
        s = string_at(img, v, 1)
        nm = '"%s"' % s if s else None
    return '%08X' % v + (' <%s>' % nm if nm else '')


def scalar(img, va, fmt):
    """(text, size, raw value) of one fmt at va."""
    if fmt == 'nullstr':
        off = img.pe.va2off(va)
        end = img.pe.data.find(b'\0', off) if off is not None else -1
        n = (end - off if end >= 0 else 0) + 1
        return repr(read(img, va, n)[:-1].decode('latin-1')), n, None
    if fmt == 'hex16':
        return read(img, va, 16).hex(' '), 16, None
    f = SCALAR.get(fmt)
    if f is None:
        raise Bad('unknown format %r' % fmt)
    n = struct.calcsize(f)
    v, = struct.unpack(f, read(img, va, n))
    if fmt == 'ptr':
        return show_ptr(img, v), n, v
    return {'x32': '0x%08X', 'f32': '%.9g', 'f64': '%.17g'}.get(fmt, '%d') % v, n, v


def parse_struct(fmt):
    """'struct:SIZE:f,f@off' -> (stride, [(offset or None, fmt)])"""
    try:
        _, size, fields = fmt.split(':', 2)
        out = []
        for f in fields.split(','):
            name, _, off = f.strip().partition('@')
            out.append((int(off, 0) if off else None, name))
        return int(size, 0), out
    except ValueError:
        raise Bad('bad struct %r: want struct:SIZE:F1,F2@OFF,...' % fmt)


def entry(img, va, fmt):
    """(text, bytes to the next entry, raw value)"""
    if not fmt.startswith('struct:'):
        return scalar(img, va, fmt)
    size, fields = parse_struct(fmt)
    out, q = [], 0
    for off, f in fields:
        q = q if off is None else off
        s, n, _ = scalar(img, va + q, f)
        if q + n > size and f != 'nullstr':
            raise Bad('field %s at +0x%X runs past the struct size 0x%X' % (f, q, size))
        out.append('+%X:%s' % (q, s))
        q += n
    return '  '.join(out), size, None


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('addr')
    ap.add_argument('count', type=lambda s: int(s, 0))
    ap.add_argument('fmt')
    ap.add_argument('--follow', nargs=2, metavar=('N', 'FMT2'))
    ap.add_argument('--module')
    a = ap.parse_args(argv)
    if a.follow and a.fmt != 'ptr':
        ap.error('--follow needs FMT ptr')
    img = open_module(a.module)
    try:
        va = img.resolve(a.addr)
    except ValueError:
        raise SystemExit('no such address or label (or it is ambiguous): %s' % a.addr)
    try:
        for i in range(a.count):
            s, n, v = entry(img, va, a.fmt)
            lab = img.labels.get(va)
            print('%08X [%3d] %s%s' % (va, i, s, '   ; ' + lab if lab else ''))
            if a.follow and v:
                q = v
                for _ in range(int(a.follow[0], 0)):
                    try:
                        s2, m, _v = entry(img, q, a.follow[1])
                    except Bad as e:       # one bad pointer does not end the table
                        print('      -> %s' % e)
                        break
                    print('      -> %08X %s' % (q, s2))
                    q += m
            va += n
    except Bad as e:
        raise SystemExit('error: %s' % e)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
