#!/usr/bin/env python3
"""The text the game draws into its own picture (XDrawPort::XDrawText; mirror: faithful/textdraw.js;
docs/reverse-engineering/notes/draw_text.md).

The original has no bitmap font: it is GDI text, DrawTextA into the port's 8-bit DIB section, by
three functions (all VERIFIED in the disassembly, tools/emu_text.py runs them):

  XDrawPort::GetHFont(flags, size) 0x00414A90: CreateFontA(height, 0, 0, 0, flags & 1 ? 700 : 400,
    flags & 2 (italic), 0, 0, 0, 0, 0, 0, 0, face): size 0..3 -> FONTS below; a negative size: height
    -size, "MS Sans Serif" up to 16, "Times New Roman" above.  The heights are positive (the cell's).
  XDrawPort::GetTextRect(text, flags, size) 0x00415340: (0, 0, GetTextExtentPoint32A's cx, cy).
  XDrawPort::XDrawText(text, rect, colour, background, flags, size, max) 0x00414CF0: SetTextColor(the
    game palette's entry `colour`); background < 0 -> SetBkMode(TRANSPARENT), else SetBkColor; the
    format: flags & 8 -> DT_CENTER, & 0x10 -> DT_RIGHT, nothing else (no DT_NOPREFIX: OB-200); max != 0
    -> CutTextToLength(.., flags, text, max), its result added to the rect's top and bottom; then
    DrawTextA(text, -1, rect, format), which clips to the rect.
  XDrawPort::CutTextToLength 0x00414B30: not wider than max -> 0.  Else the font becomes GetHFont(flags,
    0) and, still wider, the text is cut to the longest prefix (at least 1 character shorter) not
    wider than max - (width "MM.." - width "MM"), + ".."; -> 2 either way.

Callers (5): Sprite_Case::Draw 0x0055F200 and Sprite_Adpt::Draw 0x0055A550 (`button_text`),
Sprite_Hart::Draw 0x00563670 twice (`line_text`), BannerSprite::Draw 0x0052E0B0 (the tips bar:
tools/banner.py).

What is exact here: the font asked for, the text (after the cut), the rect, the clip and the
colour index.  What depends on Windows is behind two things:

  WIDTHS / CELL   PORT: GetTextExtentPoint32A's numbers for the FONTS' bold faces, measured on Windows 11
                  at 96 dpi (`--measure` compares them with the machine it runs on).  "MS Sans Serif" is
                  the raster font SSERIFE.FON (its smallest cell, 13, for both 10 and 15);
                  "SmallFonts" is no installed face ("Small Fonts" is): the mapper gives Arial.
  PAINTER         PORT: painter(port, call), which sets the glyph pixels, or None: nothing is drawn.
                  Here gdi_painter (Windows only: GDI itself, as the original); on the web page
                  faithful/textdraw.js canvasPainter.  The tools and tests leave it None, so that the
                  fixtures' pictures (md5) hold no glyphs and depend on no machine's fonts: they compare the
                  calls instead (`texts`: text, font, rect, colour, per frame).

A call is a dict: text (latin-1 str), rect [l, t, r, b], color, bg, format, font {face, height,
weight, italic, size}.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

# 0x00414A93..0x00414AD1: (height, face) by size
FONTS = ((12, 'SmallFonts'), (10, 'MS Sans Serif'), (15, 'MS Sans Serif'), (28, 'Times New Roman'))
DT_CENTER, DT_RIGHT = 1, 2
TRANSPARENT = -1


def port_size():
    """tools/scene.py W, H (which imports this module)."""
    import scene
    return scene.W, scene.H
WHITE = 0xF5                      # every caller's colour but the banner's
# per size: (cell height, ascent, descent)
CELL = ((12, 10, 2), (13, 11, 2), (13, 11, 2), (26, 21, 5))
# per size: the width of each character code (cp1252; codes under 32: 0, not in names)
_W1 = (
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    4, 4, 6, 8, 7, 9, 7, 3, 4, 4, 5, 7, 4, 4, 4, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 4, 4, 7, 7, 7, 7,
    12, 8, 8, 8, 9, 8, 7, 9, 9, 4, 6, 8, 7, 10, 9, 9, 8, 9, 9, 8, 8, 9, 8, 12, 8, 8, 8, 4, 6, 4, 7, 7,
    4, 7, 7, 7, 7, 7, 4, 7, 7, 3, 3, 7, 3, 9, 7, 7, 7, 7, 4, 6, 4, 7, 7, 9, 6, 6, 6, 5, 3, 5, 8, 4,
    7, 0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0, 4, 0, 0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0, 4, 4,
    4, 4, 7, 7, 7, 7, 3, 7, 4, 10, 5, 7, 7, 4, 9, 7, 5, 7, 4, 4, 4, 7, 7, 4, 4, 4, 5, 7, 9, 9, 9, 7,
    8, 8, 8, 8, 8, 8, 11, 8, 8, 8, 8, 8, 4, 4, 4, 4, 9, 9, 9, 9, 9, 9, 9, 7, 9, 9, 9, 9, 9, 8, 8, 7,
    7, 7, 7, 7, 7, 7, 11, 7, 7, 7, 7, 7, 3, 5, 5, 5, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 6, 7, 6)
WIDTHS = (
    (
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        3, 3, 5, 6, 6, 9, 7, 2, 3, 3, 4, 6, 3, 3, 3, 3, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 3, 3, 6, 6, 6, 6,
        10, 7, 7, 7, 7, 7, 6, 8, 7, 3, 6, 7, 6, 9, 7, 8, 7, 8, 7, 7, 5, 7, 7, 9, 7, 7, 6, 3, 3, 3, 6, 6,
        3, 6, 6, 6, 6, 6, 3, 6, 6, 3, 4, 6, 3, 9, 6, 6, 6, 6, 4, 6, 3, 6, 7, 9, 6, 5, 5, 4, 3, 4, 6, 8,
        6, 0, 3, 6, 5, 10, 6, 6, 3, 10, 7, 3, 10, 0, 6, 0, 0, 3, 3, 5, 5, 4, 6, 10, 3, 10, 6, 3, 9, 0, 5, 7,
        3, 3, 6, 6, 6, 6, 3, 6, 3, 7, 4, 6, 6, 3, 7, 6, 4, 5, 3, 3, 3, 6, 6, 3, 4, 3, 4, 6, 8, 8, 8, 6,
        7, 7, 7, 7, 7, 7, 10, 7, 7, 7, 7, 7, 3, 3, 3, 3, 7, 7, 8, 8, 8, 8, 8, 6, 8, 7, 7, 7, 7, 7, 7, 6,
        6, 6, 6, 6, 6, 6, 9, 6, 6, 6, 6, 6, 3, 3, 3, 3, 6, 6, 6, 6, 6, 6, 6, 5, 6, 6, 6, 6, 6, 6, 6, 6),
    _W1, _W1,
    (
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        6, 7, 13, 12, 12, 25, 20, 7, 8, 8, 12, 14, 6, 8, 6, 7, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 8, 8, 14, 14, 14, 12,
        22, 17, 16, 17, 17, 16, 15, 18, 19, 9, 12, 19, 16, 23, 17, 19, 15, 19, 17, 13, 15, 17, 17, 23, 16, 17, 15, 8, 7, 8, 14, 12,
        8, 12, 13, 11, 13, 11, 7, 12, 13, 7, 8, 13, 7, 19, 13, 12, 13, 13, 11, 9, 8, 13, 11, 17, 12, 12, 9, 9, 6, 9, 12, 19,
        12, 0, 8, 12, 12, 24, 11, 13, 8, 25, 13, 8, 24, 0, 15, 0, 0, 8, 8, 12, 12, 9, 12, 24, 9, 24, 9, 8, 17, 0, 9, 17,
        6, 7, 12, 12, 12, 12, 6, 12, 8, 18, 7, 12, 14, 8, 18, 12, 10, 13, 7, 7, 8, 14, 13, 8, 8, 7, 8, 12, 18, 18, 18, 12,
        17, 17, 17, 17, 17, 17, 24, 17, 16, 16, 16, 16, 9, 9, 9, 9, 17, 17, 19, 19, 19, 19, 19, 14, 19, 17, 17, 17, 17, 17, 15, 13,
        12, 12, 12, 12, 12, 12, 17, 11, 11, 11, 11, 11, 7, 7, 7, 7, 12, 13, 12, 12, 12, 12, 12, 13, 12, 13, 13, 13, 13, 12, 13, 12))
# The tips bar's fonts (BannerSprite, tools/banner.py): flags 0 (weight 400), sizes -12..-24.  PORT: measured
# like the others.  Per size: the cell, the row of _PLAIN: a base-36 digit per character code from 32 on
PLAIN_CELL = ((13, 11, 2), (13, 11, 2), (13, 11, 2), (13, 11, 2), (16, 13, 3), (17, 13, 4), (17, 13, 4), (19, 15, 4), (20, 16, 4), (21, 16, 5), (22, 17, 5), (23, 18, 5), (23, 18, 5))
PLAIN_ROW = (0, 0, 0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 7)
_PLAIN = (
    '33576862334633356666666666336666b7778768835769887887787b77735366366666366226286666353668555424736033333333333030'
    '033333333333303333666626394663864633366333468886777777a7777733338888888688888776666666a6666624446666666666666565',
    '33577c93445734347777777777337777e999a98aa3787baa9aa99a9d898444774887883873373b7888473779676535947044444444444040'
    '033444444444404433777737485774874744477344579997999999d9999933339aaaaaa7aaaaa998888888d7888833338788888787777787',
    '45587dc3557835447777777777348887ebaab98ab56b9dbb9ba89bbeab9545684777775773373b777756477b7767378c70576f775f85d090'
    '0556758f5f65b06b458888385b4785b8685547754547bbb7bbbbbbda99995555cbbbbbb8bbbbbb98777777a7777733338777777887777787',
    '45588dc3558946448888888888349997fbabb99bb56c9ecc9ca99bbfbb9545885787874773483b788856477b7767389c80586g875g95e090'
    '0556668g5g65b06b458888385c5796c8695557754557ccc7bbbbbbdb99995555bcccccc9cbbbbba8777777b7777733338788888987777787',
    '56799fe4669a5655999999999945aaa8gcccdbadd67dbgddbdcacdchddb656896898986894594e999967599d898939ae90698i9a6ia6g0b0'
    '0668869i6j76d08d569999387e5aa6e97a556a86656aeee8ddddddgcbbbb6666dddddddadddddda9888888c8888855559999999a99999999',
    '568a9gf4669b5655999999999945bbb8hdcddbbed67dbgdebedbcddiddb6568a68a9a86994494e9aaa68599d998939af90698jaa6jb6h0b0'
    '077987aj6k86e08d569aaa397e5ab6ea8a656b96666afee8ddddddidbbbb6666edeeeeebedddddb9888888d988886666a9aaaaaaa99999a9',
    '568aahf4779b5756aaaaaaaaaa65bbb9ieddecbee68ebheebedbcddieeb7578a69a9a96996696e9aaa7859af998a3abga07a9kaa6kb7i0b0'
    '077997ak7k87f08e56aaaa397f5ab7fa8b666b97667afff8eeeeeejdcccc7777eeeeeeebeeeeeeba999999d999996666aaaaaaabaaaaaaba',
    '568bbig477ac5756bbbbbbbbbb65cccajeeefdcff68fciffcfebcffjefc767ab69a9a97aa66a6gabaa786bafa99a3abgb07b9lbb7lb7j0c0'
    '077997bl7m87f09f56aabb3b7g5bc7gb8c666ca7667bgggaeeeeeejedddd6666gffffffcffffffda999999e999996666babbbbbcbbbbb9b9',
)
PLAIN = tuple((0,) * 32 + tuple(int(c, 36) for c in r) for r in _PLAIN)
PAINTER = None                    # painter(port, call): see above


def c_div2(n):
    """cdq; sub eax, edx; sar eax, 1."""
    return (n + 1) >> 1 if n < 0 else n >> 1


def get_hfont(flags, size):
    if size < 0:
        h = -size
        face = FONTS[1 if h <= 16 else 3][1]
    else:
        h, face = FONTS[size]
    return {'face': face, 'height': h, 'weight': 700 if flags & 1 else 400, 'italic': bool(flags & 2),
            'size': size}


def metrics(font):
    """-> (the width of each code, (cell height, ascent, descent)) (PORT: the measured tables; bold with sizes
    0..3 and plain with -12..-24 only: all the ported callers ask for)."""
    i, bold = font['size'], font['weight'] == 700
    if not font['italic'] and bold and i >= 0:
        return WIDTHS[i], CELL[i]
    if not font['italic'] and not bold and -24 <= i <= -12:
        return PLAIN[PLAIN_ROW[-i - 12]], PLAIN_CELL[-i - 12]
    raise NotImplementedError('no width table for %r' % (font,))


def text_extent(text, font):
    """GetTextExtentPoint32A."""
    w, cell = metrics(font)
    return sum(w[ord(c)] for c in text), cell[0]


def get_text_rect(text, flags, size):
    cx, cy = text_extent(text, get_hfont(flags, size))
    return [0, 0, cx, cy]


def cut_text_to_length(font, flags, text, most):
    """-> (font, text, what the rect moves down)."""
    if text_extent(text, font)[0] <= most:
        return font, text, 0
    font = get_hfont(flags, 0)
    if text_extent(text, font)[0] <= most:
        return font, text, 2
    room = most - (text_extent('MM..', font)[0] - text_extent('MM', font)[0])
    n = len(text) - 1
    while n > 0 and text_extent(text[:n], font)[0] > room:
        n -= 1
    if n > 0:
        text = text[:n]
    return font, text + '..', 2                   # (nothing fits: the whole text + "..")


def x_draw_text(text, rect, color, bg, flags, size, most):
    """XDrawText up to its DrawTextA: -> the call."""
    fmt = (DT_CENTER if flags & 8 else 0) | (DT_RIGHT if flags & 0x10 else 0)
    font = get_hfont(flags, size)
    dy = 0
    if most:
        font, text, dy = cut_text_to_length(font, flags, text, most)
    return {'text': text, 'rect': [rect[0], rect[1] + dy, rect[2], rect[3] + dy], 'color': color, 'bg': bg,
            'format': fmt, 'font': font}


def centre_on(r, area):
    """XTRect_Offset(r, XTRect_Centre(area) - XTRect_Centre(r))."""
    dx = c_div2(area[0] + area[2]) - c_div2(r[0] + r[2])
    dy = c_div2(area[1] + area[3]) - c_div2(r[1] + r[3])
    return [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]


def button_text(name, butt, icon, press):
    """A pet button's text (Sprite_Case::Draw 0x0055F325..0x0055F45E, Sprite_Adpt::Draw
    0x0055A625..0x0055A764): `name`, a pet's, right of its icon (whose right edge and the button's do
    not move with the press), or None: "Pick A Pet" on the whole button moved by the press both ways.
    Bold, size 1, centred, not left of that area, cut to its width."""
    if name is not None:
        area = [icon[2], butt[1] + press, butt[2], butt[3] + press]
    else:
        name = 'Pick A Pet'                       # 0x00630098
        area = [v + press for v in butt]
    r = centre_on(get_text_rect(name, 1, 1), area)
    if r[0] < area[0]:
        d = area[0] - r[0]
        r[0] += d
        r[2] += d
    return x_draw_text(name, r, WHITE, TRANSPARENT, 1, 1, area[2] - area[0])


def line_text(text, rect, up):
    """A line of the heart (Sprite_Hart::Draw 0x005636B9..0x00563935): bold, size 3, or 2 when that is
    wider than the sprite's rect, centred on it and moved `up`; the right edge the sprite's (a line
    still too wide is clipped there, not cut)."""
    size = 3
    r = get_text_rect(text, 1, 3)
    if r[2] - r[0] > rect[2] - rect[0]:
        size = 2
        r = get_text_rect(text, 1, 2)
    r = centre_on(r, rect)
    r[2] = rect[2]
    r[1] -= up
    r[3] -= up
    return x_draw_text(text, r, WHITE, TRANSPARENT, 1, size, 0)


def pet_name(b):
    """A pet's LoadInfo name (+0x369A).  PORT: '' for a harness pet without a LoadInfo."""
    li = getattr(b, 'loadinfo', None)
    return bytes(li['name']).split(b'\0', 1)[0].decode('latin1') if li is not None else ''


def prefix(text):
    """DrawTextA's prefix characters (no DT_NOPREFIX): "&x" -> x underlined, "&&" -> "&".
    -> (the text drawn, the index underlined or -1: the last one).  [ORIG-BUG OB-200]"""
    out, under, i = '', -1, 0
    while i < len(text):
        if text[i] == '&':
            i += 1
            if i == len(text):
                break
            if text[i] != '&':
                under = len(out)
        out += text[i]
        i += 1
    return out, under


def fill_rect(port, rect, color):
    """XDrawPort::XFillRect 0x00413FD0, clipped to the port."""
    W, H = port_size()
    l, t, r, b = max(rect[0], 0), max(rect[1], 0), min(rect[2], W), min(rect[3], H)
    if l < r:
        for y in range(t, b):
            port[y * W + l:y * W + r] = bytes((color,)) * (r - l)


def fill_background(port, call):
    """The painters': DrawTextA's opaque background (SetBkColor) under the text's cells, inside the rect."""
    if call['bg'] >= 0:
        cx, cy = text_extent(prefix(call['text'])[0], call['font'])
        l, t, r, b = call['rect']
        fill_rect(port, [l, t, min(r, l + cx), min(b, t + cy)], call['bg'])


def draw_call(port, call):
    """The scene's text op (tools/scene.py draw_sprite, tools/xstage.py)."""
    if PAINTER is not None:
        PAINTER(port, call)


def texts(run):
    """The calls of the area's sprites, in drawing order (for the fixtures)."""
    out = []
    for p in run.area:
        if p.get('case_draw'):
            out += [op[1] for op in p['case_draw']() if op[0] == 'text']
        elif p['id'] == 'hart' and p.get('toy_draw'):
            out += [it[1] for it in p['toy_draw']() if it[0] == 'text']
    return [[c['text'], c['font']['size'], c['rect'], c['color']] for c in out]


# ---------------------------------------------------------------------------------- GDI (Windows)
class Gdi:
    """gdi32 as the original calls it, on an 8-bit DIB section with the game palette."""
    W = H = 0

    def __init__(self):
        import ctypes as C
        from ctypes import wintypes as T
        self.C, self.T = C, T
        g = self.g = C.WinDLL('gdi32')
        u = self.u = C.WinDLL('user32')
        P = C.c_void_p
        for f, res, args in (('CreateCompatibleDC', P, [P]), ('SelectObject', P, [P, P]), ('DeleteObject', C.c_int, [P]),
                             ('CreateFontA', P, [C.c_int] * 5 + [T.DWORD] * 8 + [C.c_char_p]),
                             ('GetTextExtentPoint32A', C.c_int, [P, C.c_char_p, C.c_int, P]),
                             ('GetTextMetricsA', C.c_int, [P, P]), ('GetTextFaceA', C.c_int, [P, C.c_int, C.c_char_p]),
                             ('SetTextColor', T.DWORD, [P, T.DWORD]), ('SetBkMode', C.c_int, [P, C.c_int]),
                             ('CreateDIBSection', P, [P, P, C.c_uint, P, P, T.DWORD]), ('GdiFlush', C.c_int, [])):
            fn = getattr(g, f)
            fn.restype, fn.argtypes = res, args
        u.DrawTextA.restype, u.DrawTextA.argtypes = C.c_int, [P, C.c_char_p, C.c_int, P, C.c_uint]
        self.dc = g.CreateCompatibleDC(None)
        self.bits = None

    def font(self, f):
        return self.g.CreateFontA(f['height'], 0, 0, 0, f['weight'], int(f['italic']) * 2, 0, 0, 0, 0, 0, 0, 0,
                                  f['face'].encode())

    def measure(self, f):
        """-> (the face GDI gives, (height, ascent, descent), 256 widths, extent function)."""
        C, g = self.C, self.g
        h = self.font(f)
        old = g.SelectObject(self.dc, h)
        face = C.create_string_buffer(64)
        g.GetTextFaceA(self.dc, 64, face)
        tm = C.create_string_buffer(64)
        g.GetTextMetricsA(self.dc, tm)
        m = tuple(int.from_bytes(tm.raw[4 * i:4 * i + 4], 'little') for i in range(3))

        def ext(s):
            z = (C.c_int * 2)()
            g.GetTextExtentPoint32A(self.dc, s, len(s), z)
            return z[0], z[1]
        w = [ext(bytes([c]))[0] for c in range(256)]
        probe = b'Pick A Pet, Tom AVAWA & Tigger.. fijl'
        assert ext(probe)[0] == sum(w[c] for c in probe), 'extents are not sums of widths'
        g.SelectObject(self.dc, old)
        g.DeleteObject(h)
        return face.value.decode(), m, w

    def paint(self, port, call):
        """DrawTextA on the port (a bytearray, top-down)."""
        import struct
        import palette
        C, g = self.C, self.g
        if (self.W, self.H) != port_size():
            self.W, self.H = port_size()
            pal = b''.join(bytes((c[2], c[1], c[0], 0)) for c in palette.game_palette())
            bmi = struct.pack('<IiiHHIIiiII', 40, self.W, -self.H, 1, 8, 0, 0, 0, 0, 256, 256) + pal
            p = C.c_void_p()
            bm = g.CreateDIBSection(self.dc, bmi, 0, C.byref(p), None, 0)
            g.SelectObject(self.dc, bm)
            self.bits = p.value
            self.pal = palette.game_palette()
        n = self.W * self.H
        C.memset(self.bits, 0, n)                     # a mask: the glyph pixels are the ones set
        h = self.font(call['font'])
        old = g.SelectObject(self.dc, h)
        c = self.pal[call['color']]
        g.SetTextColor(self.dc, c[0] | c[1] << 8 | c[2] << 16)
        g.SetBkMode(self.dc, 1)
        rect = (C.c_int * 4)(*call['rect'])
        fill_background(port, call)
        self.u.DrawTextA(self.dc, call['text'].encode('latin1'), -1, rect, call['format'])
        g.GdiFlush()
        got = C.string_at(self.bits, n)
        for i in range(max(call['rect'][1], 0) * self.W, min(call['rect'][3], self.H) * self.W):
            if got[i]:
                port[i] = call['color']
        g.SelectObject(self.dc, old)
        g.DeleteObject(h)


_GDI = []


def gdi_painter(port, call):
    if not _GDI:
        _GDI.append(Gdi())
    _GDI[0].paint(port, call)


def measure_check():
    """The committed tables against this Windows' GDI."""
    g, bad = Gdi(), 0
    for i in range(4):
        face, m, w = g.measure(get_hfont(1, i))
        diff = [c for c in range(32, 256) if w[c] != WIDTHS[i][c]]
        ok = m == CELL[i] and not diff
        bad += not ok
        print('size %d: %r -> %r, cell %s: %s' % (i, FONTS[i], face, m, 'same' if ok else 'DIFFERENT %s %s' % (CELL[i], diff[:20])))
    for i in range(-12, -25, -1):
        f = get_hfont(0, i)
        face, m, w = g.measure(f)
        want, cell = metrics(f)
        diff = [c for c in range(32, 256) if w[c] != want[c]]
        ok = m == cell and not diff
        bad += not ok
        print('size %d: %r -> %r, cell %s: %s' % (i, f['face'], face, m, 'same' if ok else 'DIFFERENT %s %s' % (cell, diff[:20])))
    return bad


def self_test():
    f1 = get_hfont(1, 1)
    assert get_text_rect('Pick A Pet', 1, 1) == [0, 0, text_extent('Pick A Pet', f1)[0], 13]
    c = button_text(None, [100, 50, 200, 71], [0, 0, 0, 0], 1)
    w = c['rect'][2] - c['rect'][0]
    assert c['text'] == 'Pick A Pet' and c['rect'][0] == 151 - w // 2 and c['rect'][1] == 61 - 6
    c = button_text('W' * 40, [100, 50, 200, 71], [102, 52, 121, 70], 0)
    assert c['rect'][0] == 121 and c['font']['size'] == 0 and c['text'].endswith('W..')
    assert text_extent(c['text'], c['font'])[0] <= 79 and c['rect'][1] == 54 + 2
    assert prefix('Tom & Jerry') == ('Tom  Jerry', 4) and prefix('R&&B') == ('R&B', -1) and prefix('A&') == ('A', -1)
    assert line_text('puppy', [100, 100, 300, 300], 0)['font']['size'] == 3
    assert line_text('W' * 30, [100, 100, 300, 300], 0x3C)['font']['size'] == 2
    assert text_extent('Tips & more', get_hfont(0, -24))[1] == 23
    print('textdraw self-test OK')


if __name__ == '__main__':
    if '--measure' in sys.argv:
        sys.exit(1 if measure_check() else 0)
    self_test()
