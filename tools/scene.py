#!/usr/bin/env python3
"""Compose a playscene as it looks on entry: background + the Area DLL's prop sprites.

  python tools/scene.py Family_Room                         -> gfx/scene/Family_Room.png
  python tools/scene.py Kitchen --flag cabinetAOpen --flag windowBOpen
  python tools/scene.py Snow_Scene --choice smoke=false --product 0
  python tools/scene.py --all

Inputs: extract/scenes/<Scene>.json (layouts transcribed from each DLL's code, docs/reverse-engineering/areas.md) and
the extracted resources under res/Area/<Scene>/.  Output: an indexed 1024x768 PNG in the game
palette (8bpp mode), pixel values = what the stage's draw port would hold.

What is modelled (docs/reverse-engineering/areas.md "Scene composition"):
  1. Background: DownloadArea::LoadBackground 0x00529110 -> Filmstrip::LoadBMPFilmstrip with the
     BMP remap 0x00442640 (tools/area.py), copied opaque (XStage::LoadTilePort, transparent -1).
  2. Sprites in creation order (the JSON order), each with its z bias (+0x3B70), re-sort flag
     (+0x3B7C, "sortFlag") and draw rect (+0x3C0?, "rect").  Sprites that are not created
     (`when` false), have no rect, or are not moved into the area take no part.
  3. Host::FixZOrder 0x0053E260: bubble sort, n passes over adjacent pairs; a pair is compared
     when either sprite has its re-sort flag set or their rects do not overlap; it is swapped
     when key(next) < key(prev), key = rect.bottom + GetAddH() + z bias.  GetAddH 0x00523B60 is
     0 unless the sprite state +0x3C18 is 0 or 3 (props keep the constructor's 1).
  4. XStage::DrawSprites 0x00469830 draws the stacked sprites (XSprite +0x136, "stacked" in the
     JSON) first, then the rest, each layer in list order: AlpoSprite::Draw 0x00526550 / the
     DLL's Draw override, each frame through Filmstrip::DrawFilmstripImage 0x00440020 with
     transparent index 0xFD.

State: product (g_ShlGlobals+0x278: 0 Catz, 1 Dogz, 2 both; default 2 = both CDs installed),
persistent flags (`flags`, default from the JSON) and random outcomes (`choices`, default from
the JSON).  Not modelled yet: pets, toys (`toys`, `randomToys`, hosts), the dirty-rect redraw,
animation (Filmstrip::Update), the area's window offset (s_AreaLoc).
"""
import argparse
import glob
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import area as A  # noqa: E402
import filmstrip as F  # noqa: E402
import palette as P  # noqa: E402
import textdraw as TD  # noqa: E402

ROOT = os.path.dirname(HERE)
SCENES = os.path.join(os.path.dirname(HERE), 'extract', 'scenes')
W, H = 1024, 768
TRANSPARENT = 0xFD


# ----------------------------------------------------------------------------- filmstrips
class Strip:
    """FLH header + FLM pixels of one filmstrip (tools/filmstrip.py)."""

    def __init__(self, res_dir, name):
        with open(os.path.join(res_dir, 'FLH', name + '.flh'), 'rb') as f:
            self.hdr = F.parse_flh(f.read())
        with open(os.path.join(res_dir, 'FLM', name + '.flm'), 'rb') as f:
            self.flm = f.read()
        self.name = name

    def comment_index(self, group):
        """Filmstrip::GetCommentIndex 0x0043F8F0: first frame whose comment equals (strcmp)."""
        for fr in self.hdr['frames']:
            if fr['comment'] == group:
                return fr['index']
        return -1

    def comment_count(self, i):
        """Filmstrip::GetCommentCount 0x0043FA30: frames from i up to and including the first
        with the end-of-group flag (bit 2); 1 when none follows."""
        fr = self.hdr['frames']
        for j in range(i, len(fr)):
            if fr[j]['flags'] & 4:
                return j - i + 1
        return 1

    def comment(self, i):
        """Filmstrip::GetComment 0x0043F9C0."""
        return self.hdr['frames'][max(i, 0)]['comment']

    def bounds(self, i):
        """Filmstrip::GetBounds 0x0043F770: i <= 0 reads frame 0 (no upper clamp)."""
        return list(self.hdr['frames'][max(i, 0)]['bounds'])

    def rows(self, i):
        return F.frame_pixels(self.hdr, self.flm, i)


def toy_dir(name):
    """res/Toyz/<display name, spaces as _> (tools/extract_resources.py); a clothing item's DLL
    (`\\Resource\\Clothes\\<name>.clo`, the same ToySprite layout) is under res/Clothes/."""
    d = os.path.join(ROOT, 'res', 'Toyz', name.replace(' ', '_'))
    if not os.path.isdir(d):
        c = os.path.join(ROOT, 'res', 'Clothes', name.replace(' ', '_'))
        if os.path.isdir(c):
            return c
    return d


def toy_base(name):
    """String 1002 (0x3EA) of the toy DLL, the base name ToySprite::InitToyResources 0x00567C10
    builds its paths from (\\Art\\Sprites\\Toyz\\<base>\\<base>.flm, <base>_Away.flm)."""
    with open(os.path.join(toy_dir(name), 'STRING', '63.txt'), encoding='latin-1') as f:
        for line in f:
            k, _, v = line.rstrip('\r\n').partition('\t')
            if k == '1002':
                return v
    raise KeyError('%s: no string 1002' % name)


def away_frame_rect(strip, frame, cell, pt):
    """ToySprite::MoreAwayFrameTo 0x00567F50: the away frame's bounds centred on the cell's centre
    (C /2 both), moved by pt.x, its bottom put at cell.bottom + pt.y, then pushed back inside the
    cell's right and left edges (right first); the result is the toy's draw rect."""
    b = strip.bounds(frame)
    dx = cdiv(cell[0] + cell[2], 2) - cdiv(b[0] + b[2], 2)
    dy = cdiv(cell[1] + cell[3], 2) - cdiv(b[1] + b[3], 2)
    l, t, r, bt = b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy
    d = pt[1] - bt + cell[3]
    t, bt = t + d, bt + d
    l, r = l + pt[0], r + pt[0]
    if cell[2] < r:
        d = cell[2] - r
        l, r = l + d, r + d
    if l < cell[0]:
        d = cell[0] - l
        l, r = l + d, r + d
    return [l, t, r, bt]


def draw_shelf(port, s, st):
    """A shelf host's Draw (Circus Sprite_WagonShelves 0x10002050): each slot's toy, in slot order,
    by ToySprite::DrawAwayFrameTo 0x00568080 (away strip frame +0x1A at its draw rect), after the
    FixRects 0x10001E40 layout: MoveAwayFrameTo(i / cols - rows + 5) = AwayA + that, into cell i
    (row-major cells of the sprite rect, C division) at point (jitter[i], -5)."""
    sh = s['shelf']
    cols, rows = sh['cols'], sh['rows']
    l, t, r, b = s['rect']
    cw, ch = cdiv(r - l, cols), cdiv(b - t, rows)
    jitter = st['choices'].get(sh.get('jitter'), None) or [0] * (cols * rows)
    for i in range(cols * rows):
        strip = sh['toys'].get(i)
        if strip is None:
            continue
        row, col = cdiv(i, cols), i % cols
        cell = [l + cw * col, t + ch * row, l + cw * (col + 1), t + ch * (row + 1)]
        frame = strip.comment_index('AwayA') + (cdiv(i, cols) - rows + 5)
        x0, y0, _, _ = away_frame_rect(strip, frame, cell, (jitter[i], -5))
        blit(port, strip, frame, x0, y0)


def blit(port, strip, i, left, top):
    """DrawFilmstripImage(frame i, port, where = rect with top-left (left, top), clip = port,
    transparent 0xFD, mirror false): source pixels equal to 0xFD are skipped (a custom scene's
    picture: tools/userscene.py MemStrip.key); the frame is clipped to the port."""
    w, h, rows = strip.rows(i)
    key = strip.key(i) if hasattr(strip, 'key') else TRANSPARENT
    for y in range(h):
        py = top + y
        if py < 0 or py >= H:
            continue
        row = rows[y]
        o = py * W
        for x in range(w):
            px = left + x
            if 0 <= px < W:
                c = row[x]
                if c != key:
                    port[o + px] = c


def blit_clip(port, strip, i, left, top, clip):
    """DrawFilmstripImage(frame i, port, where = rect with top-left (left, top), clip, 0xFD): blit
    with only the pixels inside `clip` (and the port) written."""
    w, h, rows = strip.rows(i)
    key = strip.key(i) if hasattr(strip, 'key') else TRANSPARENT
    x0, x1 = max(clip[0], 0, left), min(clip[2], W, left + w)
    for y in range(max(clip[1], 0, top), min(clip[3], H, top + h)):
        row = rows[y - top]
        o = y * W
        for px in range(x0, x1):
            c = row[px - left]
            if c != key:
                port[o + px] = c


def _s32(v):
    return ((v + 0x80000000) & 0xFFFFFFFF) - 0x80000000


def curve_points(a, b, height):
    """XDrawPort::XDrawCurveHack(a, b, colour) 0x0043E2F0, a below b: the points (x, memory row in a port of that height; the port
    is a bottom-up DIB) where its 2 x 2 dots go.  A quarter of an ellipse, by the midpoint algorithm, from b
    down to a's height: its centre (b.x, a.y), the half axes |a.x - b.x| and a.y - b.y; every fourth step a
    dot.  The integers wrap at 32 bits (imul); the decision variable is a double."""
    left = a[0] < b[0]
    dx = abs(a[0] - b[0])
    h = a[1] - b[1]
    A, N = _s32(dx * dx), _s32(h * h)
    d = float(_s32(cdiv(A, 4) - _s32(A * h) + N))
    x, y, n = 0, h, 0
    out = []

    def plot(px):
        out.append((px, y - a[1] + height))

    if (h - 0.5) * A > N:                         # the flat part: a step in x each time
        inc, e, acc = _s32(3 * N), _s32((2 - 2 * h) * A), N
        while True:
            if d < 0.0:
                d += inc
            else:
                y -= 1
                d += _s32(e + inc)
                e = _s32(e + 2 * A)
            x += 1
            acc = _s32(acc + N)
            inc = _s32(inc + 2 * N)
            n += 1
            if n % 4 == 0:
                plot(b[0] - n if left else b[0] + n)
            if not acc < (y - 0.5) * A:
                break
    d = (x + 0.5) * N * (x + 0.5) + _s32(_s32((y - 1) * (y - 1)) * A) - _s32(N * A)
    xr, xl = b[0] + x, b[0] - x
    g, e = _s32(2 * _s32((x + 1) * N)), _s32((3 - 2 * y) * A)
    while y > 0:                                  # the steep part: a step in y
        if d < 0.0:
            d += _s32(e + g)
            g = _s32(g + 2 * N)
            xl -= 1
            xr += 1
        else:
            d += e
        y -= 1
        e = _s32(e + 2 * A)
        n += 1
        if n % 4 == 0:
            plot(xl if left else xr)
    return out


MARGIN = 128                             # the stage's draw port: tools/render_ballz.py StagePort
# PORT: the desktop, whose size the stage has: the smallest usual one with room for a window with 1024 x 768 inside
DESKTOP = (1280, 1024)
PW, PH = DESKTOP[0] + 2 * MARGIN, DESKTOP[1] + 2 * MARGIN


def set_stage_size(w=1024, h=768, desktop=None):
    """The window's client size, of a session in the areas inside the exe (tools/exeareas.py set_shl_rect): W and H of this
    module, which every other one asks for when it needs them; `desktop`: the screen's, None = as it is."""
    global W, H, DESKTOP, PW, PH
    W, H = w, h
    if desktop is not None:
        DESKTOP = tuple(desktop)
        PW, PH = DESKTOP[0] + 2 * MARGIN, DESKTOP[1] + 2 * MARGIN


def put_stage(port, q, c):
    """Byte q of the draw port's (bottom-up, PW wide) bits, when the window shows it."""
    x, y = q % PW - MARGIN, PH - 1 - q // PW - MARGIN
    if 0 <= x < W and 0 <= y < H:
        port[y * W + x] = c


def draw_curve(port, a, b, colour):
    """The dots of curve_points in the port (top-down here: the window's W x H).  The original's only clip is
    the memory of the stage's draw port, the desktop and 128 pixels on every side (render_ballz.StagePort): the byte
    offset stays below (PH - 1) * PW - 1, and a dot past that port's right edge goes on in the next row,
    out of sight.
    `colour` goes through the fix-ups (0xFF -> 0xF4, 0 -> 0xF5, 8 -> 7, 9 -> 0xF8) and
    sColorIndexTranslateTable; the one caller passes 0xF4, which both leave alone."""
    for x, row in curve_points(a, b, DESKTOP[1]):
        o = (row + MARGIN) * PW + x + MARGIN
        if 0 <= o < (PH - 1) * PW - 1:
            for q in (o, o + 1, o + PW, o + PW + 1):
                put_stage(port, q, colour)


def draw_thread(port, th, clip):
    """The Yarn Ball's thread (its Draw 0x100017A0 up to 0x10001C89): the clip rect Draw got must lie
    inside the port's bounds (edges included), else no thread at all.  The bounds are GetBounds', (0, 0) to
    the size of the draw port, 256 more than the desktop's, and the clip is not moved by its origin: a
    clip over the left or top edge has no thread, one over the right or bottom edge has [ORIG-BUG OB-310].  From the draw rect's middle along
    the trail points, until the running |x| + |y| reaches the cap; each in two straight-ish walks: to the
    'knee' (the half-way point pushed sideways by a quarter, the side by phase + i), then to the end.
    A walk's step is in x when s % (what is left of both spans) < what is left of the x span, else in y,
    s = (s * 32154 + 1) % 12345 (from 0 at each Draw), then 4 pixels, each colours[s & 1] with a new s.
    The only other clip is the port's memory (bottom-up: a pixel past the right edge goes on in the row
    above); a dot at screen y is written in the row above it, y - 1."""
    if not (0 <= clip[0] <= PW and 0 <= clip[1] <= PH and 0 <= clip[2] <= PW and 0 <= clip[3] <= PH):
        return
    r = th['rect']
    x, y = cdiv(r[2] - r[0], 2), cdiv(r[3] - r[1], 2)
    base = (PH - MARGIN - r[1]) * PW + MARGIN + r[0]
    s = total = 0
    for i, (dx, dy) in enumerate(th['pts']):
        total += abs(dx) + abs(dy)
        if total >= th['cap']:
            break
        end = (x + dx, y + dy)
        kx, ky = cdiv(dx, 2) + x, cdiv(dy, 2) + y
        if (th['phase'] + i) & 1:
            kx, ky = kx + cdiv(dy, 4), ky - cdiv(dx, 4)
        else:
            kx, ky = kx - cdiv(dy, 4), ky + cdiv(dx, 4)
        for tx, ty in ((kx, ky), end):
            sx, sy = -1 if x >= tx else 1, -1 if y >= ty else 1
            while (x, y) != (tx, ty):
                s = (s * 32154 + 1) % 12345
                rx = (tx - x) * sx
                if s % ((ty - y) * sy + rx) < rx:
                    x += sx
                else:
                    y += sy
                o = base + x - y * PW
                if 0 <= o < PW * PH - 4:
                    for q in range(o, o + 4):
                        s = (s * 32154 + 1) % 12345
                        put_stage(port, q, th['colours'][s & 1])


# ----------------------------------------------------------------------------- state
def default_state(sc, product=2):
    return {'product': product,
            'flags': {k: v.get('default', False) for k, v in sc.get('flags', {}).items()},
            'choices': {k: v['default'] for k, v in sc.get('choices', {}).items()}}


def holds(cond, st):
    """A `when` condition of the scene JSON (see docs/reverse-engineering/areas.md)."""
    if cond is None:
        return True
    if 'not' in cond:
        return not holds(cond['not'], st)
    if 'product' in cond:
        return st['product'] in cond['product']
    if 'flag' in cond:
        return bool(st['flags'].get(cond['flag'], False))
    if 'choice' in cond:
        return st['choices'].get(cond['choice']) == cond['is']
    if 'refill' in cond:                     # RealFillOnce(mode, refill): toys only; default the first fill
        return cond['refill'] == st.get('refill', False)
    raise ValueError('unknown condition %r' % cond)


def frame_index(strip, spec, st):
    """{"group": G[, "plus": cond]} -> GetCommentIndex(G) (+1 if cond), {"index": i} -> i,
    {"byProduct": [c, d, both]} -> the entry for the installed product (Sprite_Adpt),
    {"byFlag": f, "groups": [...]} -> the first frame of groups[flag f] (Wild West trough)."""
    if 'index' in spec:
        return spec['index']
    if 'byProduct' in spec:
        return spec['byProduct'][st['product']]
    group = spec['groups'][st['flags'][spec['byFlag']]] if 'byFlag' in spec else spec['group']
    i = strip.comment_index(group)
    if i < 0:
        raise ValueError('%s: no group %r' % (strip.name, group))
    if 'plus' in spec and holds(spec['plus'], st):
        i += 1
    return i


# ----------------------------------------------------------------------------- composition
def build_sprites(sc, res_dir, st, strips=None):
    """The sprites that exist in the area on entry, in creation order: dicts with id, strip,
    frame, rect, z, flag, draws."""
    strips = {} if strips is None else strips
    out = []
    for sp in sc.get('sprites', []):
        if not holds(sp.get('when'), st):
            continue                               # never created
        rs = sp.get('rect')
        if rs is None or sp.get('z') is None:
            continue                               # not moved into the area (Crib only)
        strip = None
        if sp.get('filmstrip'):
            name = sp['filmstrip']
            if name not in strips:                 # filmstripDir: a strip of another module
                d = os.path.join(ROOT, 'res', sp['filmstripDir']) if sp.get('filmstripDir') else res_dir
                strips[name] = Strip(d, name)
            strip = strips[name]
        fi = frame_index(strip, sp['frame'], st) if strip is not None and sp.get('frame') else -1
        if rs == 'bounds':
            rect = strip.bounds(fi)
        elif 'topLeft' in rs:
            b = strip.bounds(fi)
            x, y = rs['topLeft']
            rect = [x, y, x + b[2] - b[0], y + b[3] - b[1]]
        elif 'centre' in rs:
            rect = centred(strip.bounds(fi), rs['centre'])
            if 'computed' in rs and rect != rs['computed']:
                raise ValueError('%s: centred rect %s != JSON %s' % (sp['id'], rect, rs['computed']))
        elif 'origin' in rs:
            ox, oy = st['choices'][rs['origin']]
            rect = centred(strip.bounds(fi), (ox + rs['centreOffset'][0], oy + rs['centreOffset'][1]))
            if 'computedOffset' in rs:
                l, t, r, b = rs['computedOffset']
                if rect != [l + ox, t + oy, r + ox, b + oy]:
                    raise ValueError('%s: relative rect %s != JSON %s' % (sp['id'], rect, rs['computedOffset']))
        else:
            rect = list(rs['rect'])
        shelf = None
        if sp.get('shelf'):
            sh = sp['shelf']
            toys = {}
            for slot, name in sh['toys']:
                key = 'Toyz/%s/_AWAY' % name          # not SceneRun.dll_new's 'Toyz/<name>' (main, away)
                if key not in strips:
                    strips[key] = Strip(toy_dir(name), toy_base(name).upper() + '_AWAY')
                toys[slot] = strips[key]
            shelf = {'cols': sh['cols'], 'rows': sh['rows'], 'jitter': sh.get('jitter'), 'toys': toys}
        out.append({'id': sp['id'], 'strip': strip, 'frame': fi, 'rect': rect, 'z': sp['z'],
                    'flag': bool(sp.get('sortFlag')), 'draw': sp.get('draw'),
                    'zfix': (sp.get('zFix') or {}).get('target'), 'zmode': (sp.get('zFix') or {}).get('mode'),
                    'stacked': bool(sp.get('stacked')), 'shelf': shelf})
    return out


def cdiv(a, b):
    """C integer division (truncates toward zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def centred(b, pt):
    """AlpoSprite::SetDrawPoint 0x00522220 on the zero rect, then the first Filmstrip::Update
    0x0043FC30 (no frame shown yet): the frame's bounds centred on pt, C division."""
    dx, dy = pt[0] - cdiv(b[0] + b[2], 2), pt[1] - cdiv(b[1] + b[3], 2)
    return [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]


def overlap(a, b):
    """The rect test of Host::FixZOrder 0x0053E31E..0x0053E353 (half-open rects)."""
    return a[0] < b[2] and a[1] < b[3] and a[2] > b[0] and a[3] > b[1]


def fix_zfixes(L, i):
    """Host::FixZFixes 0x0053E870, every mode: L[i]'s z-fix target (+0x3B8C, the XTSmartPtr at
    +0x3B80) is looked up in L (t, -1 when absent); nothing when t is -1 or i; else by the mode
    +0x3B90 (jump table 0x0053E99C, `ja` = unsigned: -1 and > 3 do nothing):
      0  only when i > t: moved to t (directly before the target)
      1  directly before the target (i < t: to t - 1, unless already there; i > t: to t)
      2  directly after the target (i < t: to t; i > t: to t + 1, unless already there)
      3  only when i < t: moved to t (directly after the target)
    A move is the pfvector memmove + store (0x0053E9E0 for mode 0) = del L[i]; L.insert(k, s).
    The scenes' own z-fixes are mode 2; PetSprite::HandleCaseZSort 0x004BB0D0 sets modes 0 and 3
    on a pet against the case."""
    s = L[i]
    t = next((k for k, o in enumerate(L) if o['id'] == s['zfix']), -1)
    if t == i or t == -1:
        return
    m = s['zmode']
    if m == 0:
        k = t if i > t else None
    elif m == 1:
        k = t if i > t else (None if i == t - 1 else t - 1)
    elif m == 2:
        k = t if i < t else (None if i == t + 1 else t + 1)
    elif m == 3:
        k = t if i < t else None
    else:
        k = None
    if k is None:
        return
    del L[i]
    L.insert(k, s)


def fix_zorder(sprites, force=False, add_h=lambda s: 0):
    """Host::FixZOrder 0x0053E260: the bubble sort, then the z-fixes.  Returns the sorted list
    and clears the re-sort flags, as the original does.  add_h: AlpoSprite::GetAddH 0x00523B60 (0
    but for what flies: SceneRun.add_h)."""
    L = list(sprites)
    n = len(L)
    for _ in range(n):
        for j in range(1, n):
            p, q = L[j - 1], L[j]
            if force or p['flag'] or q['flag'] or not overlap(p['rect'], q['rect']):
                if q['rect'][3] + add_h(q) + q['z'] < p['rect'][3] + add_h(p) + p['z']:
                    L[j - 1], L[j] = q, p
    # sprites whose z-fix target is in this host get +0x3B94; each one marked is fixed and the
    # scan restarts (at index 1: i = 0 then i++), at most count + 1 times
    ids = {s['id'] for s in L}
    marked = {s['id'] for s in L if s['zfix'] in ids}
    count = len(marked)
    i = done = 0
    while i < n:
        if count < done:
            break
        if L[i]['id'] in marked:
            marked.discard(L[i]['id'])
            fix_zfixes(L, i)
            i = 0
            done += 1
        i += 1
    for s in L:
        s['flag'] = False
    return L


def draw_sprite(port, s, st):
    """AlpoSprite::Draw (frame at the rect's top-left) or the DLL override, per `draw`."""
    if s.get('pet_draw'):                        # PetSprite::Draw (tools/petsprite.py)
        r = s['rect']
        if r[2] > r[0] and r[3] > r[1]:          # an empty rect has no dirty region
            s['pet_draw'](port)
        return
    if s.get('case_draw'):                       # Sprite_Case::Draw / Sprite_Door::Draw (tools/petcase.py)
        for op in s['case_draw']():
            if op[0] == 'frame':
                blit(port, op[1], op[2], op[3][0], op[3][1])
            elif op[0] == 'clipframe':           # Sprite_TClo / CClo::Draw (tools/closet.py)
                blit_clip(port, op[1], op[2], op[3][0], op[3][1], op[4])
            elif op[0] == 'pet':
                draw_sprite(port, op[1], st)
            elif op[0] == 'text':                # XDrawPort::XDrawText (tools/textdraw.py)
                TD.draw_call(port, op[1])
            elif op[0] == 'fill':                # XDrawPort::XFillRect (tools/banner.py)
                TD.fill_rect(port, op[1], op[2])
        return
    if s.get('shelf') and any('hostedToys' in d for d in (s['draw'] or [])):
        draw_shelf(port, s, st)
        return
    for strip, fi, x, y, _own in sprite_items(s, st):
        if strip == 'pet':                       # a pet a toy hosts (the Wicker Basket): its own Draw
            draw_sprite(port, fi, st)
        elif strip == 'curve':                   # the Yellow Cat Dancer's string
            draw_curve(port, fi, x, y)
        elif strip == 'thread':                  # the Yarn Ball's
            draw_thread(port, fi, fi['clip'])
        elif strip == 'text':                    # the heart's lines (tools/textdraw.py)
            TD.draw_call(port, fi)
        else:
            blit(port, strip, fi, x, y)


def sprite_items(s, st):
    """The images a filmstrip sprite's Draw draws, in order: [(strip, frame, left, top, own)].
    `own`: drawn with its own rect as the clip (DrawFilmstripImage(.., where, clip = where, ..):
    the Family Room fire's / Kitchen sink's knobs, the cuckoo clock's pendulum and hands), so the
    stage's clip rect (XStage::Draw 0x0046ABA0) does not cut it; else clipped by the stage.
    A toy Draw's ('pet', sprite) item (the Wicker Basket's pet, its PetSprite::Draw) comes padded:
    strip 'pet', frame the pet sprite.  ('curve', a, b, colour): XDrawCurveHack from a up to b (the
    Yellow Cat Dancer's string), which knows no clip.  ('text', call): tools/textdraw.py.
    ('thread', dict): the Yarn Ball's (draw_thread)."""
    if s['strip'] is None or s['frame'] < 0:
        return []                                # AlpoSprite::Draw skips a NULL filmstrip
    r = s['rect']
    if r[2] <= r[0] or r[3] <= r[1]:
        return [] # XStage::DrawSprites 0x00469830 clips each draw to the dirty region built from
                  # the rect (+0x140): an empty rect (a toy before its first frame) draws nothing
    if s.get('toy_draw'):                        # a toy DLL's Draw override (tools/toybeh draw_items)
        return [tuple(it) + (False,) * (5 - len(it)) for it in s['toy_draw']()]
    out = []
    items = s['draw'] if s['draw'] is not None else [{'main': True}]
    main_b = s['strip'].bounds(s['frame'])
    for d in items:
        if not holds(d.get('when'), st):
            continue
        if d.get('main'):
            out.append((s['strip'], s['frame'], s['rect'][0], s['rect'][1], False))   # AlpoSprite::Draw
        elif 'picture' in d:
            out.append(picture_item(s) + (False,))   # Sprite_Pict::Draw's picture (the stage clip)
        elif 'hostedToys' in d:
            # only a sprite with a `shelf` has this item (draw_shelf); the closets' shelves are
            # tools/closet.py draw_ops, empty until the first RunAlways loads their list
            raise ValueError('%s: hostedToys without a shelf' % s['id'])
        else:
            fi = frame_index(s['strip'], d['frame'], st)
            b = s['strip'].bounds(fi)
            if d.get('at') != 'bounds':
                raise ValueError('unknown draw position %r' % d.get('at'))
            # FixRects: the frame's bounds shifted by rect.tl - current frame's bounds.tl; the DLL
            # Draw passes that rect as the clip too (Family Room 0x10001A4D, Kitchen 0x10002331)
            out.append((s['strip'], fi, b[0] + s['rect'][0] - main_b[0], b[1] + s['rect'][1] - main_b[1], True))
    return out


def picture_item(s):
    """A scene sprite's Sprite_Pict picture (the only one: the Wild West's wanted poster,
    Sprite_WantedPoster, tools/scenebeh/Wild_West.py): the canvas of the picture rect's size
    centred on it (tools/sprite_pict.py draw_item).  The picture rect is the sprite's vars['face']
    (its FixRects, kept by the scene code), else (the static composition) the poster's FixRects
    0x10002D50 at the composed frame: bounds(frame + 1) moved like the frame.  The picture:
    the default one (\\Art\\AutoBuild\\Picture.bmp) unless the user has picked another (vars['pict'])."""
    import sprite_pict as SP
    face = (s.get('vars') or {}).get('face')
    if face is None:
        face = SP.picture_rect(s['strip'], s['frame'], s['rect'], 1)
    return SP.draw_item(face, SP.canvas_of((face[2] - face[0], face[3] - face[1]), (s.get('vars') or {}).get('pict')))


def draw_sprites(port, order, st):
    """XStage::DrawSprites 0x00469830: the stacked sprites (XSprite +0x136) into the save port,
    then the others on top, each layer in list order."""
    for s in order:
        if s.get('stacked'):
            draw_sprite(port, s, st)
    for s in order:
        if not s.get('stacked'):
            draw_sprite(port, s, st)


def background(res_dir, base, pal, it):
    w, h, ct, rows, _ = A.read_bmp8(os.path.join(res_dir, 'BMP', base.upper() + '.bmp'))
    rows, _ = A.remap_rows(rows, ct, pal, it)
    port = bytearray(W * H)                       # LoadTilePort: 1024x768 -> one opaque copy
    for y in range(min(h, H)):
        port[y * W:y * W + min(w, W)] = rows[y][:W]
    return port


def compose(scene, st=None, pal=None, it=None):
    """-> (port bytearray W*H top-down, sorted sprite list, state)."""
    sc = load_scene(scene)
    st = st or default_state(sc)
    res_dir = os.path.join(ROOT, 'res', 'Area', scene)
    if pal is None:
        pal = P.game_palette('8bpp')
        it = P.build_itable(pal)
    port = background(res_dir, sc['background'], pal, it)
    order = fix_zorder(build_sprites(sc, res_dir, st))
    draw_sprites(port, order, st)
    return port, order, st


def load_scene(scene):
    with open(os.path.join(SCENES, scene + '.json'), encoding='utf-8') as f:
        return json.load(f)


def parse_value(v):
    """A CLI value: true/false, an integer, else the string."""
    if v.lower() in ('true', 'false'):
        return v.lower() == 'true'
    try:
        return int(v)
    except ValueError:
        return v


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('scenes', nargs='*')
    ap.add_argument('--all', action='store_true')
    ap.add_argument('--product', type=int, default=2)
    ap.add_argument('--flag', action='append', default=[], help='set a persistent flag true')
    ap.add_argument('--choice', action='append', default=[], help='KEY=VALUE random outcome')
    ap.add_argument('--out', default=os.path.join(ROOT, 'gfx', 'scene'))
    a = ap.parse_args(argv)
    names = a.scenes or []
    if a.all:
        names = sorted(os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(SCENES, '*.json')))
    pal = P.game_palette('8bpp')
    it = P.build_itable(pal)
    os.makedirs(a.out, exist_ok=True)
    for name in names:
        sc = load_scene(name)
        if not sc.get('background'):
            print('%-20s no background, skipped' % name)
            continue
        st = default_state(sc, a.product)
        for f in a.flag:
            st['flags'][f] = True
        for c in a.choice:
            k, v = c.split('=', 1)
            st['choices'][k] = parse_value(v)
        port, order, _ = compose(name, st, pal, it)
        A.save_indexed(os.path.join(a.out, name + '.png'), W, H,
                       [bytes(port[y * W:(y + 1) * W]) for y in range(H)], pal)
        print('%-20s %d sprites in the area, order: %s' % (
            name, len(order), ' '.join(s['id'] for s in order)))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
