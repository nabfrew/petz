#!/usr/bin/env python3
"""The game's own mouse pointers: the 98 GROUP_CURSOR / CURSOR resources of `Petz 4.exe` (docs/reverse-engineering/notes/cursors.md).

XCursor::ChangeCursorImage 0x00434D10 asks LoadCursorA for GROUP_CURSOR 1000 + type; the group names the
CURSOR.  All of them are one 32 x 32 picture of 1 bit: a hot spot (2 u16), a BITMAPINFOHEADER of twice the
height, two colours (black, white), then the XOR and the AND bitmap, both bottom up, 4 bytes a row.  A pixel:
AND 0 -> its colour (XOR 0 black, 1 white), AND 1 -> the screen shows (XOR 0) or is inverted (XOR 1: no
picture of the game has such a pixel).

  python tools/cursors.py              the types, their resources and hot spots
  python tools/cursors.py --check      against what Windows itself makes of them (LoadCursorA, GetIconInfo)
  python tools/cursors.py --sheet OUT.png

data/cursors.json (extract/extract.py, or alone with --cursors): {type: [hot x, hot y, AND, XOR]},
the bitmaps top down as hex.
"""
import os
import struct
import sys

RES = os.path.join('res', 'Petz_4')
FIRST = 1000                             # GROUP_CURSOR of type 0
SIZE = 32


def load(root=RES):
    """{type: (hot x, hot y, AND bytes, XOR bytes)}, both bitmaps top down, 4 bytes a row."""
    out = {}
    for fn in os.listdir(os.path.join(root, 'GROUP_CURSOR')):
        gid = int(os.path.splitext(fn)[0])
        with open(os.path.join(root, 'GROUP_CURSOR', fn), 'rb') as f:
            g = f.read()
        zero, kind, n = struct.unpack_from('<3H', g)
        w, h, planes, bits, size, cid = struct.unpack_from('<4HIH', g, 6)
        with open(os.path.join(root, 'CURSOR', '%d.bin' % cid), 'rb') as f:
            c = f.read()
        hx, hy, bi, bw, bh, bp, bc, comp = struct.unpack_from('<2HIii2HI', c)
        if (zero, kind, n, w, h, planes, bits, size) != (0, 2, 1, SIZE, 2 * SIZE, 1, 1, len(c)) or \
                (bi, bw, bh, bp, bc, comp) != (40, SIZE, 2 * SIZE, 1, 1, 0) or c[44:52] != b'\0\0\0\0\xff\xff\xff\0':
            raise ValueError('GROUP_CURSOR %d: not a 32 x 32 cursor of 1 bit' % gid)
        rows = [c[52 + 4 * i:56 + 4 * i] for i in range(2 * SIZE)]
        out[gid - FIRST] = hx, hy, b''.join(rows[:SIZE - 1:-1]), b''.join(rows[SIZE - 1::-1])
    return dict(sorted(out.items()))


def rgba(cur):
    """The pointer as 32 x 32 RGBA; an inverted pixel (AND 1, XOR 1) is an error: the game has none."""
    _hx, _hy, a, x = cur
    out = bytearray()
    for i in range(SIZE * SIZE):
        bit = 0x80 >> (i & 7)
        m, v = a[i >> 3] & bit, x[i >> 3] & bit
        if m and v:
            raise ValueError('an inverted pixel')
        out += b'\0\0\0\0' if m else b'\xff\xff\xff\xff' if v else b'\0\0\0\xff'
    return bytes(out)


def to_json(curs):
    return {str(t): [hx, hy, a.hex(), x.hex()] for t, (hx, hy, a, x) in curs.items()}


def check(curs):
    """Windows' own reading of the exe (mapped as data, nothing of it runs): hot spot, AND and XOR bitmaps."""
    import ctypes as C
    from ctypes import wintypes as W

    class ICONINFO(C.Structure):
        _fields_ = [('fIcon', W.BOOL), ('x', W.DWORD), ('y', W.DWORD), ('mask', W.HANDLE), ('color', W.HANDLE)]
    k, u, g = C.WinDLL('kernel32'), C.WinDLL('user32'), C.WinDLL('gdi32')
    k.LoadLibraryExW.restype = u.LoadImageW.restype = C.c_void_p
    k.LoadLibraryExW.argtypes = [C.c_wchar_p, C.c_void_p, W.DWORD]
    u.LoadImageW.argtypes = [C.c_void_p, C.c_void_p, W.UINT, C.c_int, C.c_int, W.UINT]
    u.GetIconInfo.argtypes = [C.c_void_p, C.POINTER(ICONINFO)]
    g.GetBitmapBits.argtypes = [C.c_void_p, C.c_long, C.c_void_p]
    h = k.LoadLibraryExW(os.path.abspath(os.path.join('game', 'catz4', 'Petz 4.exe')), None, 2)   # LOAD_LIBRARY_AS_DATAFILE
    bad = 0
    for t, (hx, hy, a, x) in curs.items():
        cur = u.LoadImageW(h, FIRST + t, 2, SIZE, SIZE, 1)                  # IMAGE_CURSOR, LR_MONOCHROME
        ii, buf = ICONINFO(), C.create_string_buffer(256)
        ok = cur and u.GetIconInfo(cur, C.byref(ii)) and g.GetBitmapBits(ii.mask, 256, buf) == 256
        if not ok or (ii.x, ii.y, buf.raw) != (hx, hy, a + x):
            bad += 1
            print('type %d differs' % t, ok, (ii.x, ii.y), (hx, hy))
    print('%d cursors, %d differ from Windows' % (len(curs), bad))
    return bad


def main(argv):
    curs = load()
    if '--check' in argv:
        return int(bool(check(curs)))
    if '--sheet' in argv:
        from PIL import Image
        sh = Image.new('RGB', (16 * 36, 7 * 36), (90, 140, 90))
        for i, c in enumerate(curs.values()):
            im = Image.frombytes('RGBA', (SIZE, SIZE), rgba(c))
            sh.paste(im, (i % 16 * 36 + 2, i // 16 * 36 + 2), im)
        sh.save(argv[argv.index('--sheet') + 1])
        return 0
    for t, c in curs.items():
        rgba(c)
        print('type %3d  GROUP_CURSOR %d  hot spot %2d, %2d' % (t, FIRST + t, c[0], c[1]))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
