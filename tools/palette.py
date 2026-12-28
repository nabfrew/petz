#!/usr/bin/env python3
"""Petz 4 game palette, as built by XAbstractDraw::CreatePetzPalette (0x00425A20),
plus the inverse colour table of XDrawPort::CreateITable (0x0043A720).

  python tools/palette.py            # compare BMP PALETTE / OUT PAL, write gfx/palette/
  import palette; pal = palette.game_palette()   # list of 256 (r, g, b)

Sources (resources of Petz 4.exe, file names as the game asks for them):
  "\\Art\\palette.bmp" = BMP PALETTE: 8-bit BMP, colour table at file+0x36 (RGBQUAD x 256).
  "\\Art\\pal.out"     = OUT PAL: text, 3 header lines then 256 lines "  'RR GG BB 00'".
The BMP wins; pal.out is only read if the BMP is missing.

CreatePetzPalette then patches the table (g_Palette RGBQUAD[256] at 0x0063ABB8):
  * entries 8, 9, 246, 247 <- the system palette (GetSystemPaletteEntries)
  * entry 0 <- black, entry 255 <- white
  * if the display is > 8 bpp: entries 8,9,229..243,246,247,255 <- GetSysColor(0..19)
  * always: entry 243 <- GetSysColor(COLOR_HIGHLIGHT), entry 231 <- GetSysColor(COLOR_MENU)
The system colours are not knowable offline; `game_palette(mode=...)` applies the
Windows 95/98 defaults ("Windows Standard" scheme) as a PORT stand-in.
"""
import json
import os
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BMP_PALETTE = os.path.join(ROOT, 'res', 'Petz_4', 'BMP', 'PALETTE.bmp')
OUT_PAL = os.path.join(ROOT, 'res', 'Petz_4', 'OUT', 'PAL.bin')

# Windows default static palette entries 8, 9, 246, 247 (what GetSystemPaletteEntries returns
# for the 4 "changeable" static colours on a default 8-bit display).
SYSPAL_DEFAULT = {8: (192, 220, 192), 9: (166, 202, 240), 246: (255, 251, 240), 247: (160, 160, 164)}

# GetSysColor(0..19), Windows 95/98 "Windows Standard" scheme. PORT: theme dependent.
SYSCOLOR_W98 = [
    (192, 192, 192),  # 0 COLOR_SCROLLBAR
    (0, 128, 128),    # 1 COLOR_BACKGROUND
    (0, 0, 128),      # 2 COLOR_ACTIVECAPTION
    (128, 128, 128),  # 3 COLOR_INACTIVECAPTION
    (192, 192, 192),  # 4 COLOR_MENU
    (255, 255, 255),  # 5 COLOR_WINDOW
    (0, 0, 0),        # 6 COLOR_WINDOWFRAME
    (0, 0, 0),        # 7 COLOR_MENUTEXT
    (0, 0, 0),        # 8 COLOR_WINDOWTEXT
    (255, 255, 255),  # 9 COLOR_CAPTIONTEXT
    (192, 192, 192),  # 10 COLOR_ACTIVEBORDER
    (192, 192, 192),  # 11 COLOR_INACTIVEBORDER
    (128, 128, 128),  # 12 COLOR_APPWORKSPACE
    (0, 0, 128),      # 13 COLOR_HIGHLIGHT
    (255, 255, 255),  # 14 COLOR_HIGHLIGHTTEXT
    (192, 192, 192),  # 15 COLOR_BTNFACE
    (128, 128, 128),  # 16 COLOR_BTNSHADOW
    (128, 128, 128),  # 17 COLOR_GRAYTEXT
    (0, 0, 0),        # 18 COLOR_BTNTEXT
    (192, 192, 192),  # 19 COLOR_INACTIVECAPTIONTEXT
]
# palette index receiving GetSysColor(i) on a > 8 bpp display (table built at 0x00425C74)
SYSCOLOR_SLOTS = [8, 9] + list(range(0xE5, 0xF4)) + [0xF6, 0xF7, 0xFF]


def bmp_colour_table(data):
    """RGB list from an 8-bit BMP file (colour table right after the 40-byte BITMAPINFOHEADER)."""
    hsize = struct.unpack_from('<I', data, 14)[0]
    bpp = struct.unpack_from('<H', data, 28)[0]
    ncol = struct.unpack_from('<I', data, 46)[0] or (1 << bpp)
    off = 14 + hsize
    return [(data[off + 4 * i + 2], data[off + 4 * i + 1], data[off + 4 * i]) for i in range(ncol)]


def load_bmp_palette(path=BMP_PALETTE):
    with open(path, 'rb') as f:
        data = f.read()
    # The game copies 256 RGBQUADs from file+0x36 regardless of biClrUsed.
    return [(data[0x36 + 4 * i + 2], data[0x36 + 4 * i + 1], data[0x36 + 4 * i]) for i in range(256)]


def load_pal_out(path=OUT_PAL):
    """pal.out: skip 3 lines, then 256 lines; sscanf(line + 3, "%x%x%x") -> R G B."""
    with open(path, 'rb') as f:
        lines = f.read().decode('latin-1').splitlines()
    out = []
    for ln in lines[3:3 + 256]:
        r, g, b = (int(x, 16) for x in ln[3:].split()[:3])
        out.append((r, g, b))
    return out


def game_palette(mode='8bpp', raw=None):
    """The palette the game actually installs.
    mode '8bpp'  : 256-colour display (the original target): only 0/255/8/9/246/247/231/243 patched.
    mode 'hicolor': > 8 bpp display (what a modern PC runs): SYSCOLOR_SLOTS also patched.
    mode 'raw'   : the BMP colour table untouched."""
    pal = list(raw or load_bmp_palette())
    if mode == 'raw':
        return pal
    for i, c in SYSPAL_DEFAULT.items():
        pal[i] = c
    pal[0] = (0, 0, 0)
    pal[255] = (255, 255, 255)
    if mode == 'hicolor':
        for i, slot in enumerate(SYSCOLOR_SLOTS):
            pal[slot] = SYSCOLOR_W98[i]
    pal[243] = SYSCOLOR_W98[13]   # COLOR_HIGHLIGHT
    pal[231] = SYSCOLOR_W98[4]    # COLOR_MENU
    return pal


def itable_key(r, g, b):
    """12-bit key used by XDrawPort::sITable: B4<<8 | G4<<4 | R4."""
    return ((b & 0xF0) << 4) | (g & 0xF0) | (r >> 4)


def build_itable(pal):
    """XDrawPort::CreateITable 0x0043A720: 4096-entry nearest-colour table over entries 1..254
    (squared RGB distance, first minimum wins, start 0x30000, default 0xFF), then the 20 static
    colours 0..9 and 238..247 are forced onto their own keys (later ones win)."""
    it = bytearray(4096)
    for k in range(4096):
        r = (k & 0xF) * 17
        g = ((k >> 4) & 0xF) * 17
        b = ((k >> 8) & 0xF) * 17
        best, bi = 0x30000, 0xFF
        for i in range(1, 255):
            pr, pg, pb = pal[i]
            d = (pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2
            if d < best:
                best, bi = d, i
        it[k] = bi
    for i in list(range(10)) + list(range(0xEE, 0xF8)):
        it[itable_key(*pal[i])] = i
    return it


def build_translate(pal, it):
    """XDrawPort::sColorIndexTranslateTable 0x0063B2B0: t[i] = it[key(pal[i])], then t[10..149] = i."""
    t = [it[itable_key(*pal[i])] for i in range(256)]
    for i in range(10, 150):
        t[i] = i
    return t


def remap_bmp_index(c, bmp_pal, pal, it):
    """Filmstrip BMP loader (0x00442640): keep index c if c not in (0, 255) and the BMP's colour
    equals the game palette's colour at c; otherwise use sITable[key(bmp colour)]."""
    if c not in (0, 255) and bmp_pal[c] == pal[c]:
        return c
    return it[itable_key(*bmp_pal[c])]


def main():
    bmp = load_bmp_palette()
    out = load_pal_out()
    diff = [i for i in range(256) if bmp[i] != out[i]]
    print('BMP PALETTE vs OUT PAL: %d differing entries %s' % (len(diff), diff[:40]))
    for i in diff[:20]:
        print('  %3d  bmp %-15s out %s' % (i, bmp[i], out[i]))
    od = os.path.join(ROOT, 'gfx', 'palette')
    os.makedirs(od, exist_ok=True)
    res = {}
    for mode in ('raw', '8bpp', 'hicolor'):
        pal = game_palette(mode, bmp)
        it = build_itable(pal)
        tr = build_translate(pal, it)
        res[mode] = {'palette': ['#%02x%02x%02x' % c for c in pal], 'translate': tr}
        nonid = [(i, tr[i]) for i in range(256) if tr[i] != i]
        print('%-8s translate non-identity: %s' % (mode, nonid))
        print('%-8s translate[0xFD]=%d (filmstrip transparent key)' % (mode, tr[0xFD]))
        if mode == '8bpp':
            with open(os.path.join(od, 'itable_8bpp.bin'), 'wb') as f:
                f.write(it)
    res['pal_out'] = ['#%02x%02x%02x' % c for c in out]
    with open(os.path.join(od, 'palette.json'), 'w') as f:
        json.dump(res, f, indent=1)
    try:
        from PIL import Image
        for mode in ('raw', '8bpp', 'hicolor'):
            pal = game_palette(mode, bmp)
            img = Image.new('RGB', (16 * 16, 16 * 16))
            for i, c in enumerate(pal):
                x, y = (i % 16) * 16, (i // 16) * 16
                img.paste(c, (x, y, x + 16, y + 16))
            img.save(os.path.join(od, 'palette_%s.png' % mode))
    except ImportError:
        pass
    print('wrote', od)
    return 0


if __name__ == '__main__':
    sys.exit(main())
