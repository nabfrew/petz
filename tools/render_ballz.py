#!/usr/bin/env python3
"""Reference rasterizer for Petz 4 "ballz" (pets), bit-exact intent.  See docs/reverse-engineering/render.md.

Re-implements, from the disassembly of Petz 4.exe:
  XBallz::DisplayBallzFrame 0x0042E810 (per-ball driver, from the per-ball screen data on)
  XBallz::ZOrder 0x0042D9C0 (draw order + Z shade), SetBallTextureInfo 0x0042DDF0
  XDrawPort::XFillCircleEx 0x0043C8A0 + Normal/Emboss/Outline/Rotated/HackSpecular/ClipCircle
  circle + fuzz tables (_initStaticCircleLookup 0x0043A390, MSVCRT rand)
  XBallz::DoDrawLine 0x0042FCA0 / XDrawPort::XDrawLine(LineRenderBlock*) 0x0043D800
  XBallz::DrawAllWhiskers 0x0042E5D0 / XDrawPort::XDrawWhiskerLine 0x0043D170
  XBallz::DrawPaintBallz 0x0042E240, XBallz::DrawEyeball 0x0042F2D0 (iris + eyelid)
  palette / ITable / sColorIndexTranslateTable (CreateITable 0x0043A720), textures
  (XTexture::SetRemap 0x0046DB50, CreateRemap 0x0046DE00, XTiled::InitAndTile 0x0046D180)

Usage (from the repo root):
  python tools/render_ballz.py SCENE.json OUT.png [--scale N]
  python tools/render_ballz.py --demo            -> gfx/debug/render_demo.png (+ _x4 preview)

Output: 8-bit PNG (palette = game runtime palette, PALETTE.bmp + CreatePetzPalette fix-ups).

Scene JSON (all colours are RAW LNZ values: the LNZ parser fix-up 0->244, 255->245, 8->248,
9->7 is applied here, unless "colors_fixed": true):
{
  "width": 200, "height": 150, "background": 246, "seed": 1, "tick": 0,
  "options": {"z_shade_slope": 0, "circle_render_mode": 0, "line_render_mode": 0,
              "draw_linez_before_ballz": 1, "default_linez_thickness": 100,
              "very_fast_render": false, "chain_on": false},
  "key_balls": [-1]*10,          # [Key Balls] = Linez+0x874.. (1: 0x878 and 8: 0x894 = Z-shade
                                 #   reference pair, 0: 0x874 eye-order ref, 3..6: 0x880..0x88C chain)
  "eyes": [eye0, eye1], "irises": [iris0, iris1], "eyelid_color": 244,   # [Eyes], [256 Eyelid Color]
  "textures": [{"file": "\\art\\textures\\hair10.bmp", "t": 1, "w": 256, "h": 256}],  # [Texture List]
  "balls": [ {                   # index = ball number; one entry per ball of the frame
      "x": 50, "y": 40,          # screen centre = BallFrameEx+0x544 rec.x/y + origin (port coords)
      "z": 0,                    # rec.z (larger = farther)
      "r": 12,                   # BallFrameEx+0x144 radius (rect = centre +- r, diameter 2r-1)
      "color": 45, "outline": 0, "fuzz": 1, "type": 2,   # [Ballz Info] cols 1,2,4,5
      "texture": -1, "extra_fuzz": 0, "area": 1, "omit": false, "active": true,
      "rot": [0, 0, 0],          # rec r6, r7, r8 (per-ball rotation, 256/turn; eyes, paint balls)
      "tex_rotate": 1 } ],       # TextureInfo+4 ([No Texture Rotate] clears it)
  "lines": [ {"start": 0, "end": 1, "fuzz": 0, "color": -1, "left": 0, "right": 0,
              "thick1": 100, "thick2": 100, "outline": null, "after": null} ],   # [Linez]
  "whiskers": [ {"start": 5, "end": 6} ],          # [Whiskers]; colour = end ball's colour
  "paint": [ {"ball": 0, "pct": 30, "dx": 0, "dy": 0, "dz": -1, "color": 75, "outline": 0,
              "fuzz": 0, "type": -1, "group": -1, "texture": -1, "front": 1} ],   # [Paint Ballz]
  "state": {"rot": [0,0,0,0], "lid0": 0, "lid1": 0, "lidoff0": 0, "lidoff1": 0,
            "look": [0, 0], "look_mode": 0, "eye_grow": 0}     # BallState fields
}
"""
import json
import math
import os
import struct
import sys

import numpy as np

import fdlibm  # PORT: fdlibm (= V8 Math) instead of the x87 fsin/fcos/fpatan

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PALETTE_BMP = os.path.join(ROOT, 'res', 'Petz_4', 'BMP', 'PALETTE.bmp')
EXE = os.path.join(ROOT, 'game', 'catz4', 'Petz 4.exe')


# =============================================================================== helpers
class MsvcRand:
    """MSVCRT rand() (IAT 0x0059741C): holdrand = holdrand*214013 + 2531011 (mod 2^32);
    return (holdrand >> 16) & 0x7FFF.  srand (0x0059740C) sets holdrand.  The game seeds it with
    srand(timeGetTime()/17) (InitMath 0x0046BAB0, Randomize 0x0046BA90)."""

    def __init__(self, seed=1):
        self.s = seed & 0xFFFFFFFF

    def srand(self, seed):
        self.s = seed & 0xFFFFFFFF

    def rand(self):
        self.s = (self.s * 214013 + 2531011) & 0xFFFFFFFF
        return (self.s >> 16) & 0x7FFF


def cdiv(a, b):
    """C / x86 idiv: truncate toward zero."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def round_half_away(x):
    """0x00430D00: _ftol (truncate) then +-1 if the dropped fraction is >= 0.5; 0 -> 0."""
    if x > 0.0:
        i = int(x)
        return i if x - i < 0.5 else i + 1
    if x < 0.0:
        i = int(x)
        return i if i - x < 0.5 else i - 1
    return 0


def normalize_angle(a):
    """NormalizeAngleFunc 0x0046BC80: wrap into [-128, 128] (256 units per turn)."""
    if a < -0x80:
        a += ((0x7F - a) >> 8) << 8
    if a > 0x80:
        a -= ((a + 0x7F) >> 8) << 8
    return a


def lnz_color_fixup(c):
    """LNZ parser ([Ballz Info] 0x0044C0D5, [Linez] 0x0044D898, [Paint Ballz] 0x0044EDB0)."""
    return {0: 0xF4, 0xFF: 0xF5, 8: 0xF8, 9: 7}.get(c, c)


def draw_color_fixup(c):
    """Fill routines / XDrawLine(LRB) / XRemapColor (e.g. 0x0043B249): NB opposite pairing."""
    return {0xFF: 0xF4, 0: 0xF5, 8: 7, 9: 0xF8}.get(c, c)


def shade_color(c, shade):
    """Z shade inside a 10-entry ramp (DisplayBallzFrame 0x0042ECCB, DoDrawLine, DrawPaintBallz):
    colours 10..149 = 14 ramps of 10 (light->dark); clamp 0x00430E10."""
    if 10 <= c < 150:
        g = (c - 10) // 10
        lo, hi = g * 10 + 10, g * 10 + 19
        v = c + shade
        return lo if v < lo else (hi if v > hi else v)
    return c


def bresenham(x0, y0, x1, y1):
    """1-px line walk of 0x0043CF90 / CalcOffsetTable 0x0043D510: steps +-1 (+1 if delta >= 0);
    x-major iff 2|dx| > 2|dy|; d0 = 2|minor| - |major|; minor step when d >= 0 (d -= 2|major|);
    d += 2|minor| each step; both ends plotted."""
    dx, dy = x1 - x0, y1 - y0
    adx2, ady2 = 2 * abs(dx), 2 * abs(dy)
    sx = 1 if dx >= 0 else -1
    sy = 1 if dy >= 0 else -1
    x, y = x0, y0
    out = [(x, y)]
    if adx2 > ady2:
        d = ady2 - (adx2 >> 1)
        while x != x1:
            if d >= 0:
                y += sy
                d -= adx2
            x += sx
            d += ady2
            out.append((x, y))
    else:
        d = adx2 - (ady2 >> 1)
        while y != y1:
            if d >= 0:
                x += sx
                d -= ady2
            y += sy
            d += adx2
            out.append((x, y))
    return out


# =============================================================================== palette
# Windows 8-bit static colours used by CreatePetzPalette 0x00425A20 for entries 8, 9, 246, 247
# (GetSystemPaletteEntries) and 243/231 (GetSysColor).  PORT: machine dependent (see docs).
WIN_STATIC = {8: (192, 220, 192), 9: (166, 202, 240), 246: (255, 251, 240), 247: (160, 160, 164)}
WIN_SYSCOLOR = {243: (0, 0, 128), 231: (192, 192, 192)}


def read_bmp_palette(path):
    d = open(path, 'rb').read()
    hs = struct.unpack_from('<I', d, 14)[0]
    return [(d[14 + hs + 4 * i + 2], d[14 + hs + 4 * i + 1], d[14 + hs + 4 * i]) for i in range(256)]


def load_game_palette(path=PALETTE_BMP):
    """Runtime palette 0x0063ABB8: PALETTE.bmp (Mac order) + fix-ups (0 := black, 255 := white,
    system entries)."""
    pal = list(read_bmp_palette(path))
    for i, c in WIN_STATIC.items():
        pal[i] = c
    pal[0] = (0, 0, 0)
    pal[255] = (255, 255, 255)
    for i, c in WIN_SYSCOLOR.items():
        pal[i] = c
    return pal


def itable_index(r, g, b):
    """12-bit inverse-table index (CreateITable 0x0043A720): B nibble high, G mid, R low."""
    return ((b & 0xF0) << 4) | (g & 0xF0) | (r >> 4)


def build_itable(pal):
    """sITable 0x0063D534: nearest (squared RGB distance, first wins) of entries 1..254 to each
    12-bit colour (nibble*17), then the 20 system entries 0..9, 238..247 stamped on their cells."""
    i = np.arange(4096)
    tgt = np.stack([(i & 15) * 17, ((i >> 4) & 15) * 17, ((i >> 8) & 15) * 17], 1)
    cand = np.array(pal[1:255], np.int64)
    dist = ((tgt[:, None, :] - cand[None, :, :]) ** 2).sum(2)
    it = (np.argmin(dist, 1) + 1).astype(np.uint8)
    for j in list(range(0, 10)) + list(range(0xEE, 0xF8)):
        it[itable_index(*pal[j])] = j
    return it


def build_translate_table(pal, itable):
    """XDrawPort::sColorIndexTranslateTable 0x0063B2B0: t[c] = ITable[pal[c]], identity on 10..149."""
    t = [int(itable[itable_index(*pal[c])]) for c in range(256)]
    for c in range(10, 150):
        t[c] = c
    return t


# =============================================================================== circle tables
NROWS = 8385          # sum_{d=1}^{129} d (0x20C1)
MAXD = 129


def tbase(d):
    """First table row of diameter d: (d-1)*d/2."""
    return (d - 1) * d // 2


def _arc_integral(x, r):
    """0x0043A6E0: sqrt(r*r-x*x)*(x*0.5) + asin(x/r)*r*r*0.5."""
    return math.sqrt(r * r - x * x) * (x * 0.5) + fdlibm.asin(x / r) * r * r * 0.5


class CircleTables:
    """XDrawPort::_initStaticCircleLookup 0x0043A390 (once per process, first XInitPort with circles).
    ind[k]: sCircleDeltaOffsetMemory[k] 0x0063B250 (signed char row indents; k=0 exact, 1..7 fuzz)
    width : sCircleWidthMemory 0x0063B458 (row widths of the EXACT circle).
    Consumes 7*8385 = 58695 rand() calls (order: d, row, k)."""

    def __init__(self, rng):
        ind0 = [0] * NROWS
        w = 1
        for d in range(2, MAXD + 1):
            r = d * 0.5
            half = (d + 1) // 2
            start = w
            for i in range(1, half + 1):
                dy = r - i
                nw = -math.sqrt(r * r - dy * dy)
                x = int(math.floor(nw + r))
                if not (dy < 0.0):
                    cov = (_arc_integral((x + 1) - r, r) - _arc_integral(nw, r)) - dy
                    while cov < 0.5:
                        x += 1
                        cov = (_arc_integral((x + 1) - r, r) - _arc_integral(x - r, r)) - dy
                ind0[w] = x
                w += 1
            src = start + d - half - 1          # mirror 0x0043A5B1
            for _ in range(d - half):
                ind0[w] = ind0[src]
                w += 1
                src -= 1
        assert w == NROWS
        self.ind = [np.zeros(NROWS, np.int16) for _ in range(8)]
        self.width = np.zeros(NROWS, np.int16)
        g = 0
        for d in range(1, MAXD + 1):
            lim = (d + 1) // 2 - 1
            for _row in range(d):
                b = ind0[g]
                self.ind[0][g] = b
                self.width[g] = (d - 2 * b) & 0xFF
                for k in range(1, 8):
                    m = lim if lim < k else k
                    v = (b + (rng.rand() >> 2) % (m + 1) - m // 2) & 0xFF
                    self.ind[k][g] = v - 256 if v >= 128 else v
                g += 1


# =============================================================================== port
class Texture:
    """What the circle code sees of an XTexture: flat bottom-up memory (rb bytes/row), bounds
    w x h, wrap steps tile_w/tile_h (XTiled+0x17C/+0x180)."""

    def __init__(self, mem, w, h, rb, tile_w, tile_h):
        self.mem, self.w, self.h, self.rb = mem, w, h, rb
        self.tile_w, self.tile_h = tile_w, tile_h

    def topdown(self):
        return self.mem.reshape(self.h, self.rb)[::-1, :self.w]


class Port:
    """XDrawPort: bottom-up 8-bit DIB.  Port pixel (x, y) is at (H-1-(y+oy))*rb + x+ox,
    rb = (W+3)&~3 (XInitPort 0x00439E80).  Writes outside the buffer are dropped."""

    def __init__(self, w, h, fill=0, origin=(0, 0)):
        self.W, self.H = w, h
        self.rb = (w + 3) & ~3
        self.ox, self.oy = origin
        self.mem = np.full(self.rb * h, fill, np.uint8)
        self.translate = list(range(256))
        self.off = None
        self.tables = None

    def init_circle_lookup(self, tables):
        """_initCircleLookup 0x0043A2C0: port+0x2C+12k short tables: first row of a diameter =
        indent, later rows = rb + ind[j] - ind[j-1] (int16)."""
        self.tables = tables
        self.off = []
        first = np.zeros(NROWS, bool)
        for d in range(1, MAXD + 1):
            first[tbase(d)] = True
        for k in range(8):
            ind = tables.ind[k].astype(np.int32)
            o = ind.copy()
            o[1:] += np.where(first[1:], 0, self.rb - ind[:-1])
            o = ((o + 0x8000) & 0xFFFF) - 0x8000
            o[first] = ind[first]
            self.off.append(np.append(o, 0).astype(np.int64))

    def window(self):
        """Writable top-down view of what is shown of the port: all of it (StagePort: the window)."""
        return self.view()

    def view(self):
        """Writable top-down (H, W) view (for the line/whisker code)."""
        return self.mem.reshape(self.H, self.rb)[::-1, :self.W]

    def image(self):
        return self.view().copy()

    def fill(self, addr, n, c):
        if n <= 0:
            return
        a, b = max(addr, 0), min(addr + n, self.mem.size)
        if a < b:
            self.mem[a:b] = c

    def put(self, addr, c):
        if 0 <= addr < self.mem.size:
            self.mem[addr] = c

    def tex_copy(self, dst, tex, src, n, add, flag):
        """Texel copy of every fill routine: flag: add to texels < 10 only; else add if add != 0."""
        for i in range(n):
            s = src + i
            v = int(tex.mem[s]) if 0 <= s < tex.mem.size else 0   # TBD: out-of-texture reads
            if flag:
                if v < 10:
                    v = (v + add) & 0xFF
            elif add:
                v = (v + add) & 0xFF
            self.put(dst + i, v)

    def color(self, c):
        return self.translate[draw_color_fixup(c) & 0xFF]

    def calc_init_offset(self, crb, d):
        """_calcInitOffset 0x0043B1F0: address of the circle's BOTTOM row at x = L."""
        L, T = crb['rect'][0], crb['rect'][1]
        return (self.H - T - self.oy - d) * self.rb + L + self.ox


STAGE_MARGIN = 128                # _c_XStage_MaxBallSize 0x00640E20


class StagePort(Port):
    """The stage's draw port (XStage +0xC) for a w x h window: XStage::InitStage 0x004691F0 makes it 128
    pixels larger on every side (0x004692E9), DrawSprites sets its origin to (128, 128) (0x0046983E) and
    XCopyBits takes only rects of the window from it.  A pet draws unclipped, its lines are clamped into
    the port (draw_line_lrb) and a jittered circle runs on into the next memory row: at the edges of
    this port, out of sight.  The margin is never read, so it needs no contents.
    The stage has the desktop's size (g_ShlGlobals+0x288..+0x294, GetDeviceCaps), not the window's: a pet out
    of the window is still drawn, and its whiskers and line fuzz take their rand().  desktop: its size
    (tools/scene.py DESKTOP; None: the window's)."""

    def __init__(self, w, h, desktop=None):
        self.win = (w, h)
        dw, dh = desktop or (w, h)
        super().__init__(dw + 2 * STAGE_MARGIN, dh + 2 * STAGE_MARGIN, 0, (STAGE_MARGIN, STAGE_MARGIN))

    def window(self):
        m = STAGE_MARGIN
        return self.view()[m:m + self.win[1], m:m + self.win[0]]


# =============================================================================== circles
def new_crb(**kw):
    """CircleRenderBlock (0x40 bytes).  RenderBlock ctor 0x0042EF00 + DisplayBallzFrame clears."""
    crb = dict(mode=0,          # +0x00 RenderMode (0 software, 1/2 GDI)
               color=0xF4,      # +0x04 fill colour
               outline=0xF4,    # +0x08 outline colour
               fuzz=0,          # +0x0C fuzz (0..7 after clamp)
               tex=None,        # +0x10 XTexture* (here: Texture of the remapped bits)
               add=0,           # +0x14 GetTextureOffset
               flag=False,      # +0x18 add only to texels < 10
               type=-1,         # +0x1C circle type
               rect=[0, 0, 0, 0],   # +0x20 L,T,R,B (diameter = R-L-1)
               texoff=None,     # +0x30 int* texture scroll (1/128 of (d+fuzz))
               angle=0,         # +0x34 rotated-circle angle
               cut=0,           # +0x38 rotated circle: rows kept + 1
               clip=None)       # +0x3C clip CRB
    crb.update(kw)
    return crb


def init_texture_drawing(port, crb, d):
    """_initTextureDrawing 0x00439F10 -> (source address in tex.mem, delta = texRb - portRb)."""
    tex = crb['tex']
    delta = tex.rb - port.rb
    dd = crb['fuzz'] + d
    x = cdiv(tex.w - dd, 2)
    y = cdiv(tex.h - dd, 2)
    p = crb.get('texoff')
    if p is not None and (p[0] != 0 or p[1] != 0):
        x0, y0 = x, y
        sx, sy = cdiv(p[0] * dd, 128), cdiv(p[1] * dd, 128)
        x += sx
        y += sy
        if x < 0:
            while True:
                x += tex.tile_w
                if x >= 0:
                    break
        while x + dd > tex.w:
            x -= tex.tile_w
        if y < 0:
            while True:
                y += tex.tile_h
                if y >= 0:
                    break
        while dd + y > tex.h:
            y -= tex.tile_h
        if x != x0 + sx or y != y0 + sy:          # wrapped: write the offset back
            p[0] = cdiv((x - x0) << 7, dd)
            p[1] = cdiv((y - y0) << 7, dd)
    return tex.rb * y + x, delta


def fill_normal(port, crb):
    """XFillNormalCircle 0x0043B230 (type -1)."""
    L, T, R, B = crb['rect']
    d = R - L - 1
    c = port.color(crb['color'])
    W, offs, g = port.tables.width, port.off[crb['fuzz']], tbase(d)
    dst = port.calc_init_offset(crb, d)
    tex = crb.get('tex')
    if tex is not None:
        src, delta = init_texture_drawing(port, crb, d)
        dst += int(offs[g])
        src += int(offs[g])
        for j in range(d):
            port.tex_copy(dst, tex, src, int(W[g + j]), crb['add'], crb['flag'])
            o = int(offs[g + j + 1])
            dst += o
            src += o + delta
    else:
        for j in range(d):
            dst += int(offs[g + j])
            port.fill(dst, int(W[g + j]), c)


def fill_emboss(port, crb):
    """XFillEmbossCircle 0x0043B440: type 0 = 1-px outline at each row's left end, -2 = right end."""
    L, T, R, B = crb['rect']
    d = R - L - 1
    cf, co = port.color(crb['color']), port.color(crb['outline'])
    left = crb['type'] == 0
    W, offs, g = port.tables.width, port.off[crb['fuzz']], tbase(d)
    p = port.calc_init_offset(crb, d)
    tex = crb.get('tex')
    if tex is not None:
        src, delta = init_texture_drawing(port, crb, d)
        p += int(offs[g])
        src += int(offs[g])
        for j in range(d):
            w = int(W[g + j])
            if left:
                port.put(p, co)
                p += 1
                if w - 1 > 0:
                    port.tex_copy(p, tex, src, w - 1, crb['add'], crb['flag'])
                o = int(offs[g + j + 1])
                p += o - 1
            else:
                n = w - 1
                if n > 0:
                    port.tex_copy(p, tex, src, n, crb['add'], crb['flag'])
                port.put(p + max(n, 0), co)
                o = int(offs[g + j + 1])
                p += o
            src += o + delta
    else:
        for j in range(d):
            p += int(offs[g + j])
            w = int(W[g + j])
            if left:
                port.put(p, co)
                port.fill(p + 1, w - 1, cf)
            else:
                port.fill(p, w - 1, cf)
                port.put(p + w - 1, co)


def fill_outline(port, crb):
    """XFillOutlineCircle 0x0043B7C0: outline thickness t = type-1 (fuzzy: inner and outer rows
    have independent jitter)."""
    L, T, R, B = crb['rect']
    d = R - L - 1
    cf, co = port.color(crb['color']), port.color(crb['outline'])
    tb = port.tables
    W, offs, g = tb.width, port.off[crb['fuzz']], tbase(d)
    ind = tb.ind[crb['fuzz']]
    p = port.calc_init_offset(crb, d)
    t = crb['type'] - 1
    tex = crb.get('tex')
    if d <= 2 * t:
        for j in range(d):
            p += int(offs[g + j])
            port.fill(p, int(W[g + j]), co)
        return
    if tex is not None:
        src, delta = init_texture_drawing(port, crb, d)
        p += int(offs[g])
        src += int(offs[g])
    gi = tbase(d - 2 * t)
    ii = 0
    for j in range(d):
        if tex is None:
            p += int(offs[g + j])
        w = int(W[g + j])
        if t <= 0:
            if tex is not None:
                port.put(p, co)
                q = p + 1
                n = w - 2
                if n > 0:
                    port.tex_copy(q, tex, src + 1, n, crb['add'], crb['flag'])
                    q += n
                port.put(q, co)
            else:
                port.put(p, co)
                port.fill(p + 1, max(w - 2, 0), cf)
                port.put(p + w - 1, co)
        else:
            counter = d - j
            if t < counter <= d - t:
                wi = int(tb.width[gi + ii])
                diff = w - wi
                lw0 = int(ind[gi + ii]) - int(ind[g + j]) + t
                lw = 1 if lw0 < 1 else (diff if lw0 > diff else lw0)
                rw = diff - lw
                port.fill(p, lw, co)
                if tex is not None:
                    port.tex_copy(p + lw, tex, src + lw, wi, crb['add'], crb['flag'])
                else:
                    port.fill(p + lw, wi, cf)
                port.fill(p + w - rw, rw, co)
                ii += 1
            else:
                port.fill(p, w, co)
        if tex is not None:
            o = int(offs[g + j + 1])
            p += o
            src += o + delta


def _round_cut(B):
    if B > 0:
        c = int(B)
        return c if (B - c) < 0.5 else c + 1
    if B < 0:
        c = int(B)
        return c if (c - B) < 0.5 else c - 1
    return 0


def fill_rotated(port, crb):
    """XFillRotatedCircle 0x0043AD50 (type -4, eyelids): flat disc cut by a line; angle already
    NormalizeAngle(0x80 - angle) (done by fill_circle_ex)."""
    L, T, R, B = crb['rect']
    d = R - L - 1
    c = port.color(crb['color'])
    W, offs, g = port.tables.width, port.off[crb['fuzz']], tbase(d)
    ebp = port.calc_init_offset(crb, d)
    row_start = ebp
    hcut = crb['cut'] - 1
    if hcut < 1:
        return False
    a = crb['angle']
    if abs(a) < 3 or hcut >= d:
        for j in range(hcut):                      # hcut may exceed d (reads the next diameter)
            ebp += int(offs[g + j])
            port.fill(ebp, int(W[g + j]), c)
        return True
    if abs(a) > 0x7D:
        s = d - hcut
        for j in range(s):
            ebp += int(offs[g + j])
        for j in range(s, d):
            ebp += int(offs[g + j])
            port.fill(ebp, int(W[g + j]), c)
        return True
    x = normalize_angle(a + 0x40) * (2 * math.pi) * (1.0 / 256)
    slope = -fdlibm.tan(x)
    r = d * 0.5
    m = -(hcut - r)
    Bv = (((m * fdlibm.sin(x) - r) * slope) + -(m * fdlibm.cos(x))) + r
    path1 = 0 < crb['angle'] <= 0x80
    for j in range(d):
        ebp += int(offs[g + j])
        w = int(W[g + j])
        cc = _round_cut(Bv)
        if path1:
            if cc > d:
                pass
            elif cc < 0:
                port.fill(ebp, w, c)
            else:
                q = cc + row_start
                if q > ebp:
                    port.fill(q, w - q + ebp, c)
                else:
                    port.fill(ebp, w, c)
        else:
            if cc < 0:
                pass
            elif cc > d:
                port.fill(ebp, w, c)
            else:
                n = cc - ebp + row_start
                if n > 0:
                    port.fill(ebp, w if w < n else n, c)
        row_start += port.rb
        Bv += slope
    return True


def _mulhi_div(x, magic, shift):
    """MSVC signed division by a constant (imul magic; sar; add sign bit)."""
    if magic >= 0x80000000:
        magic -= 1 << 32
    q = ((x * magic) >> 32) >> shift
    return q + (1 if q < 0 else 0)


SPECULAR_COLOURS = [0x1B, 0x14, 0x13, 0x11, 0x0E, 0x0C, 0x0A]


def draw_hack_specular(port, crb):
    """XDrawHackSpecular 0x0043C700 (type -3): 0xF4 disc + 7 shrinking discs drifting up-left."""
    loc = new_crb(rect=list(crb['rect']))
    fill_circle_ex(port, loc)
    L, T, R, B = loc['rect']
    q = _mulhi_div(R - L, 0x99999999, 2)            # (R-L)/-10
    R += q; L += q; T += q; B += q                  # noqa: E702
    q = _mulhi_div(R - L, 0x99999999, 1)            # (R-L)/-5
    L -= q; T -= q; R += q; B += q                  # noqa: E702
    for col in SPECULAR_COLOURS:
        q = _mulhi_div(R - L, 0xD5555555, 1)        # (R-L)/-12
        R += q; L += q; T += q; B += q              # noqa: E702
        q = _mulhi_div(R - L, 0xD5555555, 0)        # (R-L)/-6
        B += q; L -= q; T -= q; R += q              # noqa: E702
        loc['rect'] = [L, T, R, B]
        loc['color'] = loc['outline'] = col
        if B - T > 1:
            fill_circle_ex(port, loc)
            L, T, R, B = loc['rect']


def draw_clip_circle(port, crb):
    """XDrawClipCircle 0x0043BEF0: draw crb only inside crb['clip'] (shrunk by its outline)."""
    tb = port.tables
    A, Bc = crb, crb['clip']
    L, T, R, Bt = A['rect']
    d = R - L - 1
    cf = port.color(A['color'])
    co = cf if A['outline'] < 0 else port.color(A['outline'])
    W = tb.width
    gA = tbase(d)
    offsA = port.off[A['fuzz']]
    rowA = port.calc_init_offset(A, d)
    t = A['type'] - 1
    dB = Bc['rect'][2] - Bc['rect'][0] - 1
    gB = tbase(dB)
    offsB = port.off[Bc['fuzz']]
    rowB = port.calc_init_offset(Bc, dB)
    rows_end, top_skip = d, 0
    tB = max(Bc['type'] - 1, 0)
    bl, bt = Bc['rect'][0] + tB, Bc['rect'][1] + tB
    br, bb = Bc['rect'][2] - tB, Bc['rect'][3] - tB
    if bt - T > 0:
        top_skip = bt - T
    if Bt - bb > 0:
        rows_end = d - (Bt - bb)
    if rows_end <= top_skip or L >= br or T >= bb or R <= bl or Bt <= bt:
        return False
    iB, oB = gB, gB
    n0 = Bc['rect'][3] - Bt - rows_end + d
    if n0 > 0:
        for i in range(n0):
            rowB += int(offsB[gB + i])
        iB += n0
        oB += n0

    def span(rowA, rowB, wa, wb):
        rel = tB - rowA + rowB
        if rel > 0:
            return min(wa - rel, wb - 2 * tB), rel
        return min(wa, wb - 2 * tB + rel), 0

    tex = A.get('tex')
    if tex is not None:
        src, delta = init_texture_drawing(port, A, d)
        rowA += int(offsA[gA])
        src += int(offsA[gA])
        oA = gA + 1
        counter, iA = d, gA
        while counter > top_skip:
            if counter <= rows_end:
                rowB += int(offsB[oB])
                n, st = span(rowA, rowB, int(W[iA]), int(W[iB]))
                if n > 0:
                    port.tex_copy(rowA + st, tex, src + st, n, A['add'], A['flag'])
                iB += 1
                oB += 1
            o = int(offsA[oA])
            oA += 1
            rowA += o
            src += o + delta
            iA += 1
            counter -= 1
        return True
    if d <= 2 * t or A['type'] == -1:
        col = cf if A['type'] == -1 else co
        counter, iA, oA = d, gA, gA
        while counter > top_skip:
            rowA += int(offsA[oA])
            oA += 1
            if counter <= rows_end:
                rowB += int(offsB[oB])
                n, st = span(rowA, rowB, int(W[iA]), int(W[iB]))
                if n > 0:
                    port.fill(rowA + st, n, col)
                iB += 1
                oB += 1
            iA += 1
            counter -= 1
        return True
    ind = tb.ind[A['fuzz']]
    gi = tbase(d - 2 * t)
    wIi = indIi = gi
    indOi = gA
    counter, iA, oA = d, gA, gA
    while counter > top_skip:
        rowA += int(offsA[oA])
        oA += 1
        inner = t < counter <= d - t
        if counter <= rows_end:
            rowB += int(offsB[oB])
            wa = int(W[iA])
            rem, skip = span(rowA, rowB, wa, int(W[iB]))
            if rem > 0:
                if inner:
                    wi = int(W[wIi])
                    diff = wa - wi
                    lw0 = int(ind[indIi]) - int(ind[indOi]) + t
                    lw = 1 if lw0 < 1 else (diff if lw0 > diff else lw0)
                    rw = diff - lw
                    p = rowA + skip
                    k = lw - skip
                    if k > 0:
                        n1 = min(rem, k)
                        port.fill(p, n1, co)
                        rem -= n1
                        p += n1
                        sk = 0
                    else:
                        sk = skip - lw
                    if rem > 0:
                        k2 = wa - rw - lw - sk
                        if k2 > 0:
                            n2 = min(rem, k2)
                            port.fill(p, n2, cf)
                            p += n2
                            rem -= n2
                        if rem > 0:
                            port.fill(p, min(rem, rw), co)
                else:
                    port.fill(rowA + skip, rem, co)
            iB += 1
            oB += 1
        if inner:
            wIi += 1
            indIi += 1
        iA += 1
        indOi += 1
        counter -= 1
    return True


def fill_circle_ex(port, crb):
    """XDrawPort::XFillCircleEx 0x0043C8A0.  Mutates crb like the original.  Returns its bool."""
    L, T, R, B = crb['rect']
    if R - L <= 1:
        return False
    f = min(max(crb['fuzz'], 0), 7)
    crb['fuzz'] = f
    if (R - L) + f - 1 > 0x7F:                     # max diameter 127-fuzz, centre kept
        s = 0x80 - f
        h = cdiv(s, 2)
        dx = cdiv(R + L, 2) - h
        dy = cdiv(T + B, 2) - h
        crb['rect'] = [dx, dy, s + dx, s + dy]
        L, T, R, B = crb['rect']
    if crb.get('clip') is None:                    # off-port circles are not drawn at all
        if L < -port.ox or R > port.W - port.ox or T < -port.oy or B > port.H - port.oy:
            return False
    mode = crb['mode']
    if mode in (1, 2):
        raise NotImplementedError('GDI XFillSystemCircle 0x00414670 (Circle Render Mode 1/2)')
    if mode != 0:
        return False
    if crb.get('clip') is not None:
        return draw_clip_circle(port, crb)
    ty = crb['type']
    if ty == -4:
        crb['angle'] = normalize_angle(0x80 - crb['angle'])
        return fill_rotated(port, crb)
    if ty == -3:
        draw_hack_specular(port, crb)
    elif ty in (-2, 0):
        fill_emboss(port, crb)
    elif ty == -1:
        fill_normal(port, crb)
    else:
        fill_outline(port, crb)
    return True


# =============================================================================== textures
def _remap_tables():
    """10x10 shade remap tables: REMAP_A 0x006218E0 ([Texture List] t == 1), REMAP_B 0x00621944."""
    sys.path.insert(0, os.path.join(ROOT, 'tools'))
    from pe import PE
    pe = PE(EXE)
    a, b = pe.read_va(0x6218E0, 100), pe.read_va(0x621944, 100)
    return [list(a[i * 10:i * 10 + 10]) for i in range(10)], [list(b[i * 10:i * 10 + 10]) for i in range(10)]


def find_texture_file(name, own_dirs=()):
    """'\\art\\textures\\hair10.bmp' -> res/<module>/BMP/HAIR10.bmp (or a path that exists).
    own_dirs: the pet's own module dir(s) (e.g. res/Catz/Bunny), searched first: Bunny's COTTONGREY.bmp
    lives only in its breed file.  Then the order of XMemory::XFindNamedResource 0x00417010
    (ballz.REZ_ORDER): the exe, Petz 4 Rez, Dogz 4 Rez, Catz 4 Rez (the pet's XLibraryList, LnzInfo
    0x005432E0: its breed DLL(s) then the current area's, comes first: own_dirs).  No BMP name is
    in more than one of those modules, so the order only matters for the own dirs.  PORT: the
    current area's DLL (the list's tail) is not searched; a name no module has falls back to the
    other res/ dirs (sorted)."""
    base = os.path.splitext(os.path.basename(name.replace('\\', '/')))[0].upper()
    for d in own_dirs:
        q = os.path.join(d, 'BMP', base + '.bmp')
        if os.path.exists(q):
            return q
    if os.path.exists(name):
        return name
    p = os.path.join(ROOT, name)
    if os.path.exists(p):
        return p
    base = os.path.splitext(os.path.basename(name.replace('\\', '/')))[0].upper()
    resdir = os.path.join(ROOT, 'res')
    from ballz import REZ_ORDER
    for mod in list(REZ_ORDER) + [m for m in sorted(os.listdir(resdir)) if m not in REZ_ORDER]:
        q = os.path.join(resdir, mod, 'BMP', base + '.bmp')
        if os.path.exists(q):
            return q
    raise FileNotFoundError(name)


def load_texture_bmp(path, pal, itable):
    """Filmstrip 8-bit DIB loader 0x00442640: pixel p kept if p not in (0,255) and the BMP colour p
    equals game palette entry p, else ITable[BMP colour p].  Returns top-down (h, w)."""
    d = open(path, 'rb').read()
    off = struct.unpack_from('<I', d, 10)[0]
    hs = struct.unpack_from('<I', d, 14)[0]
    w, h, _, bpp = struct.unpack_from('<iiHH', d, 18)
    assert bpp == 8 and struct.unpack_from('<I', d, 30)[0] == 0, path
    bpal = [(d[14 + hs + 4 * i + 2], d[14 + hs + 4 * i + 1], d[14 + hs + 4 * i]) for i in range(256)]
    lut = np.zeros(256, np.uint8)
    for p in range(256):
        lut[p] = p if (p not in (0, 255) and bpal[p] == tuple(pal[p])) else itable[itable_index(*bpal[p])]
    stride = (w + 3) & ~3
    raw = np.frombuffer(d, np.uint8, abs(h) * stride, off).reshape(abs(h), stride)[:, :w]
    img = lut[raw]
    return np.ascontiguousarray(img[::-1] if h > 0 else img)


class GameTexture:
    """XTexture + shared XTexture::XTiled.  [Texture List] `file t [w [,] h]` (ParseTexture
    0x00448B30): remap = t > 0 (+0x11C); ramp = t>1 ? (10<=t<150 ? (t-10)/10 : 0) : -1 (+0x120)."""

    REMAP = None

    def __init__(self, path, t, w=256, h=256, pal=None, itable=None):
        if GameTexture.REMAP is None:
            GameTexture.REMAP = _remap_tables()
        self.t, self.w, self.h = t, w, h
        self.remap = t > 0
        self.ramp = ((t - 10) // 10 if 10 <= t < 150 else 0) if t > 1 else -1
        img = load_texture_bmp(path, pal, itable)
        ih, iw = img.shape
        self.rb = (w + 3) & ~3
        buf = np.zeros((h, self.rb), np.uint8)          # InitAndTile 0x0046D180: tiles from (0,0)
        for y in range(0, h, ih):
            for x in range(0, w, iw):
                hh, ww = min(ih, h - y), min(iw, w - x)
                buf[y:y + hh, x:x + ww] = img[:hh, :ww]
        self.tiled = buf
        n = w // iw
        self.tile_w = iw * (n // 2) if (n >= 2 and n * iw == w) else w // 2   # XTiled+0x17C
        n = h // ih
        self.tile_h = ih * (n // 2) if (n >= 2 and n * ih == h) else h // 2   # XTiled+0x180
        self.shade = self.cramp = -1                    # +0x13C / +0x140
        self.cache = {}                                 # XTiled+0x154[shade]

    def set_remap(self, c):
        """XTexture::SetRemap 0x0046DB50."""
        if 10 <= c < 150:
            self.shade = (c - 10) % 10
            self.cramp = (c - 10) // 10 if self.remap else 0
        else:
            self.shade = self.cramp = -1

    def offset(self):
        """XTexture::GetTextureOffset 0x0042E200."""
        v = (self.cramp + 1) * 10
        return v - 10 if self.ramp < 0 else v

    def bits(self):
        """GetBits 0x0046DC00 / CreateRemap 0x0046DE00 -> top-down (h, rb) array (cached by shade)."""
        if self.shade < 0 or self.cramp < 0:
            return self.tiled
        if self.shade not in self.cache:
            A, B = GameTexture.REMAP
            lut = np.arange(256, dtype=np.int32)
            for v in range(10, 150):
                s, r = (v - 10) % 10, (v - 10) // 10
                if self.remap and self.ramp < 0:
                    lut[v] = A[self.shade][s] + 10
                else:
                    o = B[self.shade][s]
                    lut[v] = o if r == self.ramp else o + 10 * r + 10
            self.cache[self.shade] = lut.astype(np.uint8)[self.tiled]
        return self.cache[self.shade]

    def as_circle_texture(self):
        """Flat bottom-up memory for the circle code: XTexture memory is a bottom-up DIB like the
        port (Filmstrip::DrawFilmstripImage 0x004405A2..0x0044060D addresses the destination row as
        bits + rb*(H - oy - bottom), for any XAbstractDraw), and InitAndTile tiles in top-down rect
        coordinates from (0,0); so memory row 0 is the tiled image's bottom row."""
        return Texture(self.bits()[::-1].ravel().copy(), self.w, self.h, self.rb, self.tile_w, self.tile_h)


# =============================================================================== lines, whiskers
class LineStatics:
    """Vertex4List::s_vinfo 0x0063B3B0 (size) and s_fuzzTables 0x0063B3C8 (8 x pfvector<int>):
    process-lifetime; the fuzz tables are extended lazily with rand()."""

    def __init__(self):
        self.vinfo_size = 0
        self.fuzz = {f: [] for f in range(8)}


def line_statics(statics):
    """The one LineStatics of a process.  s_vinfo / s_fuzzTables are class statics: set up by the
    static ctors 0x0043D330 / 0x0043D3B0, read and grown only by CalcOffsetTable 0x0043D510
    (absolute refs 0x0063B3B4, 0x0063B3C8 + 12*fuzz), never reset; so every XBallz of a run (each
    pet, a pet put away and made again) shares them.  statics: the dict of a session's process
    statics (tools/oberon.py Oberon.statics, a SceneRun's .statics); keyed 'Vertex4List'."""
    st = statics.get('Vertex4List')
    if st is None:
        st = statics['Vertex4List'] = LineStatics()
    return st


def draw_line_1px(buf, p1, p2, colour, origin=(0, 0)):
    """XDrawLine(p, p, int) 0x0043CF90: dropped if an end is off-port; colour stored raw."""
    H, W = buf.shape
    ox, oy = origin
    for (x, y) in (p1, p2):
        if x < -ox or x >= W - ox or y < -oy or y >= H - oy:
            return
    for (x, y) in bresenham(p1[0] + ox, p1[1] + oy, p2[0] + ox, p2[1] + oy):
        buf[y, x] = colour & 0xFF


def draw_whisker(buf, wrb, rng, origin=(0, 0)):
    """XDrawWhiskerLine 0x0043D170.  wrb: tick (+0, BallState+4), x1,y1 (+4,+8), x2,y2 (+0xC,+0x10),
    colour (+0x14)."""
    x1, y1, x2, y2 = wrb['x1'], wrb['y1'], wrb['x2'], wrb['y2']
    if x1 == x2 and y1 == y2:
        return
    if wrb['tick'] - cdiv(wrb['tick'], 6) * 6 == 0:
        k = ((rng.rand() >> 2) % 6) - 3
        dx, dy = x1 - x2, y2 - y1
        two_len = 2.0 * math.sqrt(float(dx * dx + dy * dy))
        a = round_half_away((dx * k) / two_len)
        b = round_half_away((dy * k) / two_len)
        x2 += b
        y2 += a
    draw_line_1px(buf, (x1, y1), (x2, y2), wrb['colour'], origin)


def draw_line_lrb(buf, lrb, tables, statics, rng, origin=(0, 0)):
    """XDrawPort::XDrawLine(LineRenderBlock*) 0x0043D800 (software mode 0).
    buf: the Port (pixels go to its flat bottom-up memory, like the original: a span that runs past
    a row end continues in the neighbouring memory row; only writes outside the buffer are dropped),
    or a top-down (H, W) array (writes outside it are dropped).  origin: the port origin (taken
    from the Port when one is given).  The corners are clamped into the port, not clipped [ORIG-BUG OB-311].
    lrb: mode +0, colour +4, left +8, fuzz +0xC, texture +0x10 (dict pixels/top-down), tex_base +0x14,
    tex_low +0x18, x1,y1 +0x1C/+0x20, x2,y2 +0x24/+0x28, w1,w2 +0x2C/+0x30, right +0x34, outline +0x38."""
    if isinstance(buf, Port):
        port = buf
        H, W = port.H, port.W
        ox, oy = port.ox, port.oy

        def put(x, y, c):                               # x, y: buffer column / top-down row
            port.put((H - 1 - y) * port.rb + x, c)
    else:
        H, W = buf.shape
        ox, oy = origin

        def put(x, y, c):
            if 0 <= x < W and 0 <= y < H:
                buf[y, x] = c
    fuzz = min(max(lrb['fuzz'], 0), 7)
    lrb['fuzz'] = fuzz
    x1, y1, x2, y2 = lrb['x1'], lrb['y1'], lrb['x2'], lrb['y2']
    if x1 == x2 and y1 == y2:
        return
    dx, dy = x1 - x2, y2 - y1
    two_len = 2.0 * math.sqrt(float(dx * dx + dy * dy))
    w1, w2 = lrb['w1'], lrb['w2']
    rx1, ry1 = round_half_away(((w1 - 1) * dx) / two_len), round_half_away(((w1 - 1) * dy) / two_len)
    rx2, ry2 = round_half_away(((w2 - 1) * dx) / two_len), round_half_away(((w2 - 1) * dy) / two_len)
    v = [[x1 - ry1, y1 - rx1], [x1 + ry1, y1 + rx1], [x2 + ry2, y2 + rx2], [x2 - ry2, y2 - rx2]]
    half = fuzz >> 1
    minX, maxX = half - ox, (half - fuzz) + (W - ox) - 1
    minY, maxY = -oy, H - oy - 1
    for p in v:                                         # vertex clamp, not clipping
        p[0] = minX if p[0] < minX else (maxX if p[0] > maxX else p[0])
        p[1] = minY if p[1] < minY else (maxY if p[1] > maxY else p[1])
    xs, ys = [p[0] for p in v], [p[1] for p in v]       # Vertex4List::CalcBounds 0x0043D440
    bx0, bx1, by0, by1 = min(xs), max(xs), min(ys), max(ys)
    width, height = bx1 - bx0 + fuzz + 1, by1 - by0 + 1
    top, left = by0, bx0 - half
    if bx1 - bx0 <= 0 and by1 - by0 <= 0:
        return
    if lrb.get('mode', 0) != 0:
        return                                          # GDI Polygon (XFill4SystemPoly 0x00414400)
    loc = [[p[0] - left, p[1] - top] for p in v]
    tex = lrb.get('texture')
    if tex is not None:
        th, tw = tex['pixels'].shape
        if width > tw or height > th:
            return                                      # "Polygon too big for given texture"
    if statics.vinfo_size < height:                     # CalcOffsetTable 0x0043D510
        statics.vinfo_size = max(height, 2 * statics.vinfo_size)
    xl, xr = [0x7FFF] * height, [-0x8000] * height
    for i in (3, 2, 1, 0):
        j = i - 1 if i > 0 else 3
        for (px, py) in bresenham(loc[i][0], loc[i][1], loc[j][0], loc[j][1]):
            if px < xl[py]:
                xl[py] = px
            if px > xr[py]:
                xr[py] = px
    if fuzz > 0:
        T = statics.fuzz[fuzz]
        if len(T) < height:
            while len(T) < statics.vinfo_size:
                T.append(((rng.rand() >> 2) % (fuzz + 1)) - half)
        for r in range(height):
            xl[r] += T[r]
            xr[r] += T[r]
    base = tables[draw_color_fixup(lrb['colour']) & 0xFF]
    lc = tables[draw_color_fixup(lrb['left']) & 0xFF] if lrb['left'] >= 0 else base
    rc = tables[draw_color_fixup(lrb['right']) & 0xFF] if lrb['right'] >= 0 else base
    oc = lrb['outline']

    def texel(r, xloc):
        pix = tex['pixels']
        th_, tw_ = pix.shape
        k = (th_ - height) // 2 + (height - 1 - r)      # bottom-up texture memory row
        t = int(pix[th_ - 1 - k, (tw_ - width) // 2 + xloc])
        b = lrb.get('tex_base', 0)
        if lrb.get('tex_low'):
            return (b + t) & 0xFF if t < 10 else t
        return (b + t) & 0xFF if b != 0 else t

    for r in range(height - 1, -1, -1):                 # bottom row first (memory order): spans that
        y = top + r + oy                                # spill past a row end overlap the next row
        a, b_ = xl[r], xr[r]
        n = b_ - a + 1
        X = left + ox
        if oc == -1 or oc == 1:
            for xx in range(a, b_ + 1):
                put(X + xx, y, texel(r, xx) if tex is not None else base)
        elif oc == 0:
            if n > 2:
                put(X + a, y, lc)
                for xx in range(a + 1, b_):
                    put(X + xx, y, texel(r, xx) if tex is not None else base)
                put(X + b_, y, rc)
            else:
                for xx in range(a, a + max(n, 0)):
                    put(X + xx, y, lc)
    if oc == 1:
        for (px, py) in bresenham(v[0][0] + ox, v[0][1] + oy, v[3][0] + ox, v[3][1] + oy):
            put(px, py, lc)
        for (px, py) in bresenham(v[1][0] + ox, v[1][1] + oy, v[2][0] + ox, v[2][1] + oy):
            put(px, py, rc)


def make_lrb(line, s, e, mode=0, no_textures=False):
    """XBallz::DoDrawLine 0x0042FCA0: LinezInfo -> LineRenderBlock (None = not drawn).
    s, e = start/end ball dicts (x, y screen, r, color (fixed LNZ), shade, recoloured, tex)."""
    for b in (s, e):
        if not b.get('active', True) or b.get('omit') or b['r'] <= 0:
            return None
    x1, y1 = s['x'] - 1, s['y'] - 1                    # NB -1 (whiskers have none)
    x2, y2 = e['x'] - 1, e['y'] - 1
    if x1 == x2 and y1 == y2:
        return None
    w1 = cdiv(line['thick1'] * min(2 * s['r'] - 1, 127), 100)
    w2 = cdiv(line['thick2'] * min(2 * e['r'] - 1, 127), 100)
    if w1 < 1 and w2 < 1:
        return None
    w1, w2 = max(w1, 1), max(w2, 1)
    lrb = dict(mode=mode, colour=0xF4, left=line['left'], fuzz=line['fuzz'], texture=None,
               tex_base=0, tex_low=False, x1=x1, y1=y1, x2=x2, y2=y2, w1=w1, w2=w2,
               right=line['right'], outline=line['outline'])
    shade = cdiv(s['shade'] + e['shade'], 2)
    c = line['color']
    if c >= 0 and not s.get('recoloured') and not e.get('recoloured'):
        lrb['colour'] = shade_color(c, shade)
    else:
        ball = s if c == -1 else e
        cc = shade_color(ball['color'], shade)
        lrb['colour'] = cc
        t = ball.get('tex')
        if t is not None and 10 <= cc < 150:
            t.set_remap(cc)
            lrb['texture'] = dict(pixels=t.bits()[:, :t.w])
            lrb['tex_base'] = t.offset()
            lrb['tex_low'] = t.ramp >= 0
    if no_textures:
        lrb['texture'] = None
    return lrb


# =============================================================================== rotation
# InitMath 0x0046BAB0: theCosTablePtr/theSinTablePtr, i = -128..128, round(cos/sin(i*pi/128)*256)
COS = {i: round_half_away(fdlibm.cos(i * math.pi * 0.0078125) * 256.0) for i in range(-128, 129)}
SIN = {i: round_half_away(fdlibm.sin(i * math.pi * 0.0078125) * 256.0) for i in range(-128, 129)}


def s_rotate_point(v, a, b, c, d):
    """XBallz::sRotatePoint 0x0042B7B0: about Y by a, Z by b, X by c then d; >>8 = sar."""
    x, y, z = v
    if a:
        x, z = (z * SIN[a] + x * COS[a]) >> 8, (z * COS[a] - x * SIN[a]) >> 8
    if b:
        x, y = (y * SIN[b] + x * COS[b]) >> 8, (y * COS[b] - x * SIN[b]) >> 8
    if c:
        y, z = (y * COS[c] + z * SIN[c]) >> 8, (z * COS[c] - y * SIN[c]) >> 8
    if d:
        y, z = (y * COS[d] + z * SIN[d]) >> 8, (z * COS[d] - y * SIN[d]) >> 8
    v[0], v[1], v[2] = x, y, z
    return v


def do_head_rotation(v, hp):
    """XBallz::DoHeadRotation 0x0042B8B0 with center NULL: Z by hp[2] (cock, +0x5C), X by hp[1]
    (tilt, +0x58), Y by hp[0] (rotation, +0x54); each skipped when 0."""
    x, y, z = v
    if hp[2]:
        c, s = COS[hp[2]], SIN[hp[2]]
        x, y = (y * s + x * c) >> 8, (y * c - x * s) >> 8
    if hp[1]:
        c, s = COS[hp[1]], SIN[hp[1]]
        y, z = (y * c + z * s) >> 8, (z * c - y * s) >> 8
    if hp[0]:
        c, s = COS[hp[0]], SIN[hp[0]]
        x, z = (z * s + x * c) >> 8, (z * c - x * s) >> 8
    v[0], v[1], v[2] = x, y, z
    return v


def rotate_ball_point(v, ball, state):
    """XBallz::RotateBallPoint 0x0042BB60: the ball's own bytes (r7, r8, r6), then DoHeadRotation
    (BallState+0x54) if the ball is an ACTIVE head ball (ball['head']: area isHead && (base ball ||
    addActive > 0)), then the global RotateParams BallState+0x40."""
    r6, r7, r8 = ball.get('rot', [0, 0, 0])
    s_rotate_point(v, r7, r8, r6, 0)
    if ball.get('head'):
        do_head_rotation(v, state.get('head', [0, 0, 0]))
    r = state.get('rot', [0, 0, 0, 0])
    s_rotate_point(v, r[0], r[2], r[1], r[3])
    return v


# =============================================================================== driver
class BallzDrawState:
    """Per-XBallz state kept between frames (XBallz ctor 0x00428F30)."""

    def __init__(self, n=512):
        self.order = list(range(n))         # +0x9A20
        self.zshade = [0] * n               # +0xA220
        self.zlast = [9999] * n             # +0xAA20
        self.force_sort = True              # +0x78E8
        self.texrot = {}                    # +0x10E8 + 52*ball {dx, dy, acc[2], R[3][3]}
        self.lines = LineStatics()


def zorder(st, z, n, active, key, eyes, zrange, slope, chain_on):
    """XBallz::ZOrder 0x0042D9C0 (tol 0 after a reset, else 4)."""
    tol = 0 if st.force_sort else 4
    st.force_sort = False
    order = st.order
    a, b = key[1], key[8]                       # Linez+0x878, +0x894
    have_ref = a >= 0 and b >= 0 and zrange != 0
    refz = cdiv(z[b] + z[a], 2) if have_ref else 0
    swapped = n > 1
    while swapped:                              # bubble sort, far (large z) first
        swapped = False
        for i in range(n - 1):
            p, q = order[i], order[i + 1]
            if z[q] - z[p] > tol:
                order[i], order[i + 1] = q, p
                swapped = True
    if have_ref:
        D = slope * 0.02 + 2.2                  # [Z Shade Slope] (0x00598310, 0x00598308)
        for i in range(n):
            if not active[i]:
                continue
            zr = z[i] - refz
            if abs(zr - st.zlast[i]) > 10:
                s = round_half_away(float(zr * 6) * D / zrange)
                st.zshade[i] = max(-6, min(6, s))
                st.zlast[i] = zr
    k874, k880 = key[0], key[3]
    e0, e1 = eyes
    if k874 < 0 or e0 < 0 or e1 < 0 or k880 < 0:
        return
    pos = [0] * len(order)
    for i in range(n):
        pos[order[i]] = i
    for e in (e1, e0):
        if z[e] < z[k874] and pos[e] < pos[k874]:
            order[pos[e]], order[pos[k874]] = k874, e
            pos[e], pos[k874] = pos[k874], pos[e]
    if chain_on:
        arr = [key[3], key[6], key[4], key[5]]  # Linez+0x880, +0x88C, +0x884, +0x888
        for k in range(4):
            for j in range(k):
                p, q = arr[j], arr[j + 1]
                if pos[p] > pos[q]:
                    order[pos[p]], order[pos[q]] = q, p
                    pos[p], pos[q] = pos[q], pos[p]


def set_ball_texture_info(crb, st, bi, ball, state, very_fast):
    """XBallz::SetBallTextureInfo 0x0042DDF0 (+ Very Fast Render kill at 0x0042ED6F)."""
    tex = ball.get('tex')
    c = crb['color']
    if tex is None or not (10 <= c < 150):
        crb['tex'], crb['add'], crb['flag'] = None, 0, False
        return                                  # +0x30 left as is
    tex.set_remap(c)
    crb['tex'] = tex.as_circle_texture()
    crb['add'] = tex.offset()
    crb['flag'] = tex.ramp >= 0
    if not ball.get('tex_rotate', 1):
        crb['texoff'] = None
    else:
        s = st.texrot.setdefault(bi, dict(dx=0, dy=0, acc=[0, 0], R=[[256, 0, 0], [0, 256, 0], [0, 0, 256]]))
        R = [rotate_ball_point(list(u), ball, state) for u in ([256, 0, 0], [0, 256, 0], [0, 0, 256])]
        old = s['R']                            # the identity at first: the ctor's loop over the 512
        # records (0x00429056..0x00429105)
        out = [[cdiv(sum(old[k][i] * R[k][j] for k in range(3)), 256) for j in range(3)] for i in range(3)]
        o6, o7, o8 = out[2]
        s['dx'] = 0 if (o6 == 0 and o8 == 0) else round_half_away(fdlibm.atan2(o6, o8) * 256.0 / (2 * math.pi))
        s['dy'] = 0 if (o7 == 0 and o8 == 0) else round_half_away(fdlibm.atan2(o7, o8) * 256.0 / (2 * math.pi))
        s['acc'][0] += s['dx']
        s['acc'][1] += s['dy']
        s['R'] = R
        crb['texoff'] = s['acc']
    if very_fast:
        crb['tex'] = None


def new_paint_mem():
    """PaintBallInfo +0x1C..+0x33 and +0x6C..+0x7B before the first Update."""
    return {'cached': -1, 'r': 0, 'size': -1, 'off': [0, 0, 0], 'rect': [0, 0, 0, 0]}


class PaintBall:
    """PaintBallInfo (0x90 bytes; Parse 0x0044EDB0, Update 0x0044F1C0, CalcBounds 0x0044F450)."""

    def __init__(self, p, fix):
        if 'dir' in p:                          # already normalised by the LNZ parser (tools/lnz.py)
            self.dir = [float(c) for c in p['dir']]
        else:                                   # Parse 0x0044F015: k = 1/sqrt((x*x+y*y)+z*z); d *= k
            dx, dy, dz = float(p.get('dx', 0)), float(p.get('dy', 0)), float(p.get('dz', -1))
            k = 1.0 / math.sqrt((dx * dx + dy * dy) + dz * dz)
            self.dir = [k * dx, k * dy, k * dz]
        self.pct = int(p.get('pct', 30))
        # what Update and CalcBounds leave in the record (+0x1C diameter, +0x20 r, +0x24 size, +0x28 offset,
        # +0x6C its circle's rect): the Linez's own dict, as `scroll`
        self.mem = p['mem'] if 'mem' in p else new_paint_mem()
        self.texture = int(p.get('texture', -1))
        self.color = fix(int(p['color']))
        self.scroll = p.get('scroll', [0, 0])   # +0x3C / +0x40: the Linez's own list (tools/draw_pet.py)
        self.front = bool(p.get('front', 1))
        self.group = int(p.get('group', -1))
        ctype = int(p.get('type', -1))
        outline = fix(int(p.get('outline', 0)))
        if ctype in (-1, -4, -3):
            outline = -1
        self.crb = new_crb(mode=0, color=self.color, outline=outline, fuzz=int(p.get('fuzz', 0)), type=ctype,
                           rect=list(self.mem['rect']))
        self.base_fuzz = self.crb['fuzz']

    def update(self, diam):
        m = self.mem
        if diam != m['cached']:
            m['size'] = cdiv(self.pct * diam, 100)
            self.set_rect([0, 0, m['size'] + 1, m['size'] + 1])
            m['cached'] = diam
            m['r'] = cdiv(diam, 2)
            d0, d1, d2 = self.dir
            k = m['r'] / math.sqrt(d2 * d2 + d1 * d1 + d0 * d0)
            m['off'] = [round_half_away(k * d0), round_half_away(k * d1), round_half_away(k * d2)]
        self.crb['texoff'] = self.scroll
        self.crb['tex'] = None
        self.crb['color'] = self.color
        return self.crb, list(m['off'])

    def set_rect(self, rect):
        self.crb['rect'] = self.mem['rect'] = rect

    def calc_bounds(self, v, prect):
        """Without `front` the rect is centred again from where the last frame left it (Update sets it to 0
        only for a new diameter), and its centre (L + R) / 2 truncates toward 0: the pixel depends on that
        [ORIG-BUG OB-530]."""
        crb, r, size = self.crb, self.mem['r'], self.mem['size']
        if self.front:
            if v[2] >= 0:
                return False
            m = r if r < -v[2] else -v[2]
            s = cdiv(size * m, r)
            if s <= 1:
                return False
            self.set_rect([0, 0, s + 1, s + 1])
        L, T, R, B = crb['rect']
        ox = cdiv(prect[0] + prect[2], 2) - cdiv(L + R, 2)
        oy = cdiv(prect[1] + prect[3], 2) - cdiv(T + B, 2)
        L, T, R, B = L + ox, T + oy, R + ox, B + oy
        self.set_rect([L, T, R, B])                     # in place, before the test for 0, 0 (0x0044F51A)
        if v[2] > 0:
            x, y = v[0], v[1]
            if x == 0 and y == 0:
                return False
            d = math.sqrt(float(x * x + y * y))
            R2 = r + v[2]
            nx, ny = round_half_away(float(x * R2) / d), round_half_away(float(y * R2) / d)
            self.set_rect([L + nx, T + ny, R + nx, B + ny])
        else:
            self.set_rect([L + v[0], T + v[1], R + v[0], B + v[1]])
        return True


def draw_paint_ballz(port, bi, ball, parent, st, state, textures, very_fast, groups=None):
    """XBallz::DrawPaintBallz 0x0042E240 (last [Paint Ballz] entry first; parent's Z shade).
    `groups`: XBallz +0x7AEC, the colour-group overrides a paint sets (tools/paint.py): a paint
    ball's group >= 0 with an override >= 0 takes it (0x0042E352)."""
    diam = parent['rect'][2] - parent['rect'][0] - 1
    paints = ball.get('paints', [])
    if diam < 4 or not paints:
        return
    for pb in reversed(paints):
        crb, v = pb.update(diam)
        rotate_ball_point(v, ball, state)
        crb['fuzz'] = pb.base_fuzz
        if groups is not None and 0 <= pb.group < len(groups) and groups[pb.group] >= 0:
            crb['color'] = groups[pb.group]
        crb['color'] = shade_color(crb['color'], st.zshade[bi])
        if pb.texture >= 0:
            tex = textures[pb.texture] if pb.texture < len(textures) else None
            c = crb['color']
            if tex is None or not (10 <= c < 150):
                crb['tex'], crb['add'], crb['flag'] = None, 0, False
            else:
                tex.set_remap(c)
                crb['tex'] = None if very_fast else tex.as_circle_texture()
                crb['add'], crb['flag'] = tex.offset(), tex.ramp >= 0
                s = st.texrot.get(bi)
                if parent.get('texoff') is not None and crb['texoff'] is not None and s:
                    crb['texoff'][0] += s['dx']
                    crb['texoff'][1] += s['dy']
        if pb.calc_bounds(v, parent['rect']):            # PaintBallInfo::DrawIt 0x0044F6B0
            crb['clip'] = parent
            fill_circle_ex(port, crb)
            pb.set_rect(crb['rect'])                     # (a circle over 127 is made smaller, for good)
            crb['clip'] = None


def draw_eyeball(port, bi, scene, parent, size, center, state, render_mode):
    """XBallz::DrawEyeball 0x0042F2D0: iris (clipped to the eye) + eyelid (rotated circle)."""
    balls = scene['balls']
    e0, e1 = scene['eyes']
    i0, i1 = scene['irises']
    iris = i1 if bi == e1 else i0
    lid = state.get('lid1', 0) if bi == e1 else state.get('lid0', 0)
    lid = max(0, min(100, lid))
    ri, re_ = balls[iris], balls[bi]
    dx, dy = ri['x'] - re_['x'], ri['y'] - re_['y']
    mode = state.get('look_mode', 0)
    if mode == 2:
        dx = dy = 0
    else:
        if mode == 1:
            dx += state['look'][0]
            dy += state['look'][1]
        if dx != 0 or dy != 0:
            d = math.sqrt(float(dy * dy + dx * dx))
            if d > float(size):
                k = float(size) / d
                dx, dy = int(dx * k), int(dy * k)        # _ftol truncation
    isz = ri['r']
    cx, cy = center[0] + dx, center[1] + dy
    crb = new_crb(mode=render_mode, type=ri['type'], color=ri['color'], outline=ri['outline'],
                  fuzz=ri['fuzz'], rect=[cx - isz, cy - isz, cx + isz, cy + isz], clip=parent)
    if lid == 0:
        fill_circle_ex(port, crb)
        return

    def rot(v, e):
        return rotate_ball_point(v, balls[e], state)

    def avg(a, b):
        return [cdiv(a[i] + b[i], 2) for i in range(3)]

    def ang(y, x):
        return 0 if (y == 0 and x == 0) else round_half_away(fdlibm.atan2(y, x) * 256.0 / (2 * math.pi))
    up = avg(rot([0, 256, 0], e1), rot([0, 256, 0], e0))
    rt = avg(rot([256, 0, 0], e1), rot([256, 0, 0], e0))
    tilt4 = ang(up[2], round_half_away(math.sqrt(float(up[0] * up[0] + up[1] * up[1])))) * 4
    w = abs(tilt4)
    if w <= 64:
        angle = -ang(up[0], up[1])
    elif w >= 192:
        angle = ang(rt[1], rt[0])
    else:
        angle = cdiv(ang(rt[1], rt[0]) * w - (256 - w) * ang(up[0], up[1]), 256)
    lo = state.get('lidoff1', 0) if bi == e1 else -state.get('lidoff0', 0)
    lo = cdiv(lo * (100 - lid), 100)
    if abs(lo) > 9:
        angle += lo
    else:
        t = ang(rt[2], round_half_away(math.sqrt(float(rt[1] * rt[1] + rt[0] * rt[0]))))
        adj = cdiv(((t if lo > 0 else -t) + 27) * lo, 27) - cdiv(t, 3)
        angle += adj
        if adj > 0:
            x = abs(3 * adj) * (100 - lid) * (100 - lid)
            lid = round_half_away((float(x) * 1.5624999605279300e-06 + 1.0) * lid)   # float32 0x00598320
    lid2 = lid + cdiv((100 - lid) * tilt4, 256)
    lid2 = 1 if lid2 < 1 else (100 if lid2 > 100 else lid2)
    angle = normalize_angle(angle)
    h = cdiv((parent['rect'][3] - parent['rect'][1]) * lid2, 100)
    th = angle * (2 * math.pi * 0.00390625)
    sn, mcs = fdlibm.sin(th), -fdlibm.cos(th)
    D = -(((float(h) - size) + dy * mcs) + dx * sn)
    if D < 0.0:
        ox, oy = round_half_away(D * sn), round_half_away(D * mcs)
        L, T, R, B = crb['rect']
        crb['rect'] = [L + ox, T + oy, R + ox, B + oy]
    fill_circle_ex(port, dict(crb))
    lidc = dict(crb)
    lidc.update(rect=list(parent['rect']), color=scene.get('eyelid_color', 244), fuzz=0, clip=None,
                cut=h, outline=0xF4, type=-4, angle=angle)
    fill_circle_ex(port, lidc)


# =============================================================================== scene
def load_scene(scene, pal, itable):
    """Normalise a scene dict (defaults, LNZ colour fix-up, textures, per-ball lists)."""
    fix = (lambda c: c) if scene.get('colors_fixed') else lnz_color_fixup
    opt = dict(z_shade_slope=0, circle_render_mode=0, line_render_mode=0, draw_linez_before_ballz=1,
               default_linez_thickness=100, very_fast_render=False, chain_on=False)
    opt.update(scene.get('options', {}))
    scene['options'] = opt
    scene.setdefault('key_balls', [-1] * 10)
    scene['key_balls'] = (list(scene['key_balls']) + [-1] * 10)[:10]
    scene.setdefault('eyes', [-1, -1])
    scene.setdefault('irises', [-1, -1])
    scene.setdefault('state', {})
    texs = []
    for t in scene.get('textures', []):
        if t is None:                           # a NULL TextureLookup (tools/clothes.py)
            texs.append(None)
            continue
        try:
            f = find_texture_file(t['file'], t.get('dirs') or scene.get('texture_dirs', ()))
        except FileNotFoundError:
            # PORT: a texture no module has (TA-SOUTHHOST.lnz's \art\textures\PolkaTry3.bmp, no ball
            # uses it): left out; a ball drawing with it would fail
            texs.append(None)
            continue
        texs.append(GameTexture(f, int(t.get('t', 1)), int(t.get('w', 256)), int(t.get('h', 256)), pal, itable))
    scene['_textures'] = texs
    for b in scene['balls']:
        b['color'] = fix(int(b['color']))
        b['outline'] = fix(int(b.get('outline', 0)))
        b.setdefault('fuzz', 1)
        b.setdefault('type', 2)
        b.setdefault('extra_fuzz', 0)
        b.setdefault('area', 1)
        b.setdefault('texture', -1)
        b['tex'] = texs[b['texture']] if 0 <= b['texture'] < len(texs) else None
        b['line_list'], b['whisker_list'], b['paints'] = [], [], []
        b['after_lines'] = False
    lines = []
    for i, ln in enumerate(scene.get('lines', [])):
        L = dict(start=int(ln['start']), end=int(ln['end']), fuzz=int(ln.get('fuzz', 0)),
                 thick1=int(ln.get('thick1', opt['default_linez_thickness'])),
                 thick2=int(ln.get('thick2', opt['default_linez_thickness'])))
        raw = [int(ln.get('color', -1)), int(ln.get('left', 0xF4)), int(ln.get('right', 0xF4))]
        o = ln.get('outline')
        L['outline'] = (-1 if raw[1] == -1 and raw[2] == -1 else 0) if o is None else int(o)
        a = ln.get('after')
        L['after'] = (opt['draw_linez_before_ballz'] == 0) if a is None or a == -1 else bool(a)
        L['color'], L['left'], L['right'] = [c if c < 0 else fix(c) for c in raw]
        balls = scene['balls']
        if balls[L['start']].get('omit') or balls[L['end']].get('omit'):
            continue                            # "drawing line to omited ball"
        lines.append(L)
        for bb in (L['start'], L['end']):       # Linez::AddLineSpec 0x0044D930 (u8 indices)
            balls[bb]['line_list'].append((len(lines) - 1) & 0xFF)
            if L['after']:
                balls[bb]['after_lines'] = True
    scene['_lines'] = lines
    for w in scene.get('whiskers', []):
        s, e = int(w['start']), int(w['end'])
        col = int(w['color']) if 'color' in w else scene['balls'][e]['color']   # whisker +8 (parse time)
        scene['balls'][s]['whisker_list'].append(dict(start=s, end=e, colour=col))
    for p in scene.get('paint', []):
        scene['balls'][int(p['ball'])]['paints'].append(PaintBall(p, fix))
    return scene


# XSpeciesInfo::IsAHeadBall's table 0x005998A0 (tools/ballz_pose.py HEAD_AREAS)
_HEAD_AREAS = frozenset([8, 11, 12, 14, 15, 16, 17, 18, 20])


def clip_bands(rect, inner):
    """XBallz::Clip 0x0042E710's four XCopyBits rects (the save port back onto the drawing port):
    the draw rect r outside the clip rect c (BallState +0xF0..+0xFC): (r.l, r.t, r.r, c.t),
    (r.l, c.b, r.r, r.b), (r.l, c.t, c.l, c.b), (c.r, c.t, r.r, c.b).  The save port is the draw
    rect's size (DisplayBallzFrame 0x0042E907..0x0042E9AD: XInitPort(w, h), origin -l, -t, XCopyBits
    of the rect), so each band is cut to the draw rect; an inverted band copies nothing."""
    L, T, R, B = rect
    cl, ct, cr, cb = inner
    out = []
    for l, t, r, b in ((L, T, R, ct), (L, cb, R, B), (L, ct, cl, cb), (cr, ct, R, cb)):
        l, t, r, b = max(l, L), max(t, T), min(r, R), min(b, B)
        if l < r and t < b:
            out.append((l, t, r, b))
    return out


def render(scene, port, rng, st):
    """XBallz::DisplayBallzFrame 0x0042E810 from the per-ball screen data on (added-ball
    bookkeeping omitted).  scene['clip'] (BallState +0xE8 set; None: off) = {'threshold': +0x100 +
    +0xEC, 'fn': the Clip}: the first drawn ball (after the r <= 0 / area 14 skips) whose frame z
    (+0x544 record +4) is below the threshold calls Clip before it is drawn (0x0042EB73: farther
    balls, drawn earlier, are cut to the clip rect; nearer ones are not); none -> Clip after the
    loop (0x0042EE9D).  The caller saved the port under the draw rect before (petsprite.draw).
    scene['stacked'] (tools/hold.py stacked_hook,
    the BallState +0xE4 sprites a pet holds; None: nothing stacked): per ball in Z order, before
    the skip tests, a head-area ball counts (0x0042EA50, table 0x005998A4): the first one draws
    the mode-1 sprite with DrawStacked(port, 1) (0x0042EA8A), the one that makes the count
    XSpeciesInfo +0x70 (the head-ball total) with (port, 2) (0x0042EAB5); an omitted ball
    (Linez+0x35CC) draws the mode-0 sprite stacked at its index (DrawStacked(port, 0), 0x0042EB48)
    instead of itself; a drawn ball draws it after its fill (and whatever the fill returned) and
    before its after-lines (0x0042EE3B).  The irises, r <= 0 and area 14 draw none."""
    balls, opt, state = scene['balls'], scene['options'], scene['state']
    n = len(balls)
    z = [b['z'] for b in balls]
    active = [b.get('active', True) for b in balls]
    zs = [b['z'] for b in balls if b.get('active', True)]
    zrange = scene.get('z_range', (max(zs) - min(zs)) if zs else 0)   # BallFrameEx+0x12C
    if scene.get('order') is not None:          # ZOrder already run by the owner (ballz_pose.XBallz)
        st.order = list(scene['order'])
        st.zshade = list(scene['zshade'])
        n = len(st.order)
    else:
        zorder(st, z, n, active, scene['key_balls'], scene['eyes'], zrange, opt['z_shade_slope'],
               opt['chain_on'])
    for i, b in enumerate(balls):
        b['shade'] = st.zshade[i]
    lines = scene['_lines']
    line_done, drawn = set(), [False] * len(balls)
    buf = port.view()
    statics = st.lines
    e0, e1 = scene['eyes']
    i0, i1 = scene['irises']

    def draw_all_lines(bi):                      # XBallz::DrawAllLines 0x0042E500
        for li in reversed(balls[bi]['line_list']):
            if li in line_done or li >= len(lines):
                continue
            ln = lines[li]
            if ln['after'] and not (drawn[ln['start']] and drawn[ln['end']]):
                continue
            lrb = make_lrb(ln, balls[ln['start']], balls[ln['end']], opt['line_render_mode'],
                           opt['very_fast_render'])
            if lrb is not None:
                draw_line_lrb(port, lrb, port.translate, statics, rng)
            line_done.add(li)

    stk = scene.get('stacked')
    heads, first_head = 0, False

    def stacked0(bi):                            # mode-0 entry bi (array +0, count +4)
        arr = stk['arr']
        if bi < len(arr) and arr[bi] is not None:
            stk['draw'](port, arr[bi], 0)

    crb = new_crb(mode=opt['circle_render_mode'])
    clip = scene.get('clip')
    clipped = False
    for k in range(n):
        bi = st.order[k]
        b = balls[bi]
        if stk is not None and b.get('area', 1) in _HEAD_AREAS:
            heads += 1
            if not first_head:
                first_head = True
                if stk['one'] is not None:
                    stk['draw'](port, stk['one'], 1)
            if heads == stk['head_total'] and stk['one'] is not None:
                stk['draw'](port, stk['one'], 2)
        if not active[bi]:
            continue
        is_eye = bi in (e0, e1) and bi >= 0
        if bi in (i0, i1):
            continue
        if b.get('omit'):
            if stk is not None:
                stacked0(bi)
            continue
        r = b['r']
        if r <= 0 or b['area'] == 14:
            continue
        if clip is not None and not clipped and b['z'] < clip['threshold']:
            clipped = True
            clip['fn']()
        cx, cy = b['x'], b['y']
        crb['rect'] = [cx - r, cy - r, cx + r, cy + r]
        if b['line_list']:
            draw_all_lines(bi)
        g = state.get('eye_grow', 0)
        if is_eye and g:
            L, T, R, B = crb['rect']
            crb['rect'] = [L - g, T - g, R + g, B + g]
        crb['type'] = b['type']
        crb['color'] = b['color'] if is_eye else shade_color(b['color'], st.zshade[bi])
        crb['outline'] = b['outline']
        crb['fuzz'] = b['fuzz'] + b['extra_fuzz']
        set_ball_texture_info(crb, st, bi, b, state, opt['very_fast_render'])
        if fill_circle_ex(port, crb):
            draw_paint_ballz(port, bi, b, crb, st, state, scene['_textures'], opt['very_fast_render'],
                             scene.get('group_color'))
            if is_eye:
                draw_eyeball(port, bi, scene, crb, r, (cx, cy), state, opt['circle_render_mode'])
            for w in reversed(b['whisker_list']):   # XBallz::DrawAllWhiskers 0x0042E5D0
                e = balls[w['end']]
                draw_whisker(buf, dict(tick=scene.get('tick', 0), x1=cx, y1=cy, x2=e['x'], y2=e['y'],
                                       colour=w['colour']), rng, (port.ox, port.oy))
        drawn[bi] = True
        if stk is not None:
            stacked0(bi)
        if b['after_lines'] and b['line_list']:
            draw_all_lines(bi)
    if clip is not None and not clipped:
        clip['fn']()


def render_scene(scene, out=None, scale=1):
    pal = load_game_palette()
    itable = build_itable(pal)
    scene = load_scene(scene, pal, itable)
    rng = MsvcRand(scene.get('seed', 1))
    tables = CircleTables(rng)                   # first circle-enabled XInitPort: 58695 rand()
    port = Port(int(scene['width']), int(scene['height']), int(scene.get('background', 246)))
    port.translate = build_translate_table(pal, itable)
    port.init_circle_lookup(tables)
    st = BallzDrawState(max(512, len(scene['balls'])))
    render(scene, port, rng, st)
    img = port.image()
    if out:
        from PIL import Image
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        flat = [v for c in pal for v in c]
        im = Image.fromarray(img, 'P')
        im.putpalette(flat)
        im.save(out)
        if scale > 1:
            big = im.resize((im.width * scale, im.height * scale), Image.NEAREST)
            root, ext = os.path.splitext(out)
            big.save('%s_x%d%s' % (root, scale, ext))
    return img


# =============================================================================== demo
DEMO = {
    "width": 240, "height": 170, "background": 246, "seed": 1, "tick": 0,
    "options": {"z_shade_slope": 0},
    "key_balls": [-1, 0, -1, -1, -1, -1, -1, -1, 1, -1],
    "eyes": [6, 7], "irises": [8, 9], "eyelid_color": 45,
    "textures": [{"file": "\\art\\textures\\hair10.bmp", "t": 1}],
    "balls": [
        {"x": 60, "y": 95, "z": 40, "r": 34, "color": 45, "outline": 0, "fuzz": 3, "type": 2},     # 0 body
        {"x": 115, "y": 70, "z": 0, "r": 30, "color": 45, "outline": 0, "fuzz": 4, "type": 3,
         "texture": 0},                                                                             # 1 head
        {"x": 175, "y": 120, "z": 20, "r": 22, "color": 75, "outline": 0, "fuzz": 7, "type": -1},  # 2 fuzzy
        {"x": 30, "y": 140, "z": -20, "r": 14, "color": 105, "outline": 0, "fuzz": 1, "type": 0},  # 3 emboss
        {"x": 200, "y": 40, "z": -10, "r": 20, "color": 0, "outline": 0, "fuzz": 0, "type": -3},   # 4 specular
        {"x": 135, "y": 150, "z": 10, "r": 10, "color": 125, "outline": 0, "fuzz": 2, "type": 2},  # 5 line end
        {"x": 103, "y": 62, "z": -30, "r": 8, "color": 255, "outline": 0, "fuzz": 0, "type": 2},   # 6 eye
        {"x": 127, "y": 62, "z": -30, "r": 8, "color": 255, "outline": 0, "fuzz": 0, "type": 2},   # 7 eye
        {"x": 105, "y": 64, "z": -31, "r": 4, "color": 0, "outline": 0, "fuzz": 0, "type": -1},    # 8 iris
        {"x": 129, "y": 64, "z": -31, "r": 4, "color": 0, "outline": 0, "fuzz": 0, "type": -1},    # 9 iris
        {"x": 115, "y": 82, "z": -32, "r": 4, "color": 75, "outline": 0, "fuzz": 0, "type": 2},    # 10 nose
        {"x": 165, "y": 78, "z": -40, "r": 1, "color": 0, "area": 14},                              # 11 whisker tip
        {"x": 168, "y": 92, "z": -40, "r": 1, "color": 0, "area": 14},                              # 12 whisker tip
    ],
    "lines": [
        {"start": 0, "end": 5, "fuzz": 2, "color": -1, "left": 0, "right": 0, "thick1": 60, "thick2": 90},
        {"start": 2, "end": 5, "fuzz": 0, "color": 55, "left": 0, "right": 0, "thick1": 40, "thick2": 100,
         "outline": 1, "after": 1},
    ],
    "whiskers": [{"start": 10, "end": 11}, {"start": 10, "end": 12}],
    "paint": [{"ball": 0, "pct": 40, "dx": 0.3, "dy": -0.2, "dz": -1, "color": 15, "outline": 0,
               "fuzz": 2, "type": -1},
              {"ball": 2, "pct": 50, "dx": -0.4, "dy": 0.3, "dz": -1, "color": 95, "outline": 0,
               "fuzz": 1, "type": 2}],
    "state": {"lid0": 30, "lid1": 45},
}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    scale = 1
    if '--scale' in sys.argv:
        scale = int(sys.argv[sys.argv.index('--scale') + 1])
        args = [a for a in args if a != str(scale)]
    if '--demo' in sys.argv:
        out = os.path.join(ROOT, 'gfx', 'debug', 'render_demo.png')
        render_scene(json.loads(json.dumps(DEMO)), out, scale=max(scale, 4))
        print('wrote', out)
        return
    if len(args) < 2:
        print(__doc__)
        return
    with open(args[0]) as f:
        scene = json.load(f)
    render_scene(scene, args[1], scale)
    print('wrote', args[1])


if __name__ == '__main__':
    main()
