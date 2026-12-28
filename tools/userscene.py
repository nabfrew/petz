"""A Playscene Editor scene as a place to go to (mirror: faithful/userscene.js; docs/reverse-engineering/notes/menus.md "Custom
scenes", docs/reverse-engineering/shell.md 3.5).

"\\Resource\\Area\\<name>.env" is not a DLL but a file the Playscene Editor wrote.  For each one
(tools/shell.py find_user_areas) Oberon::InitOberon asks Editor.env for another Area_Editor
(CreateSiblingArea 0x1000BD20: mode +0xA74 = 0x16, "play"); all addresses 0x1000xxxx here are Editor.env's.
RealInitArea 0x1000BDA0: a SurfaceMap of zeros (0x60 x 0x80 cells of 8), Area::RealInitArea, one
Sprite_Lair off the screen.  The file is read at every entry and forgotten at every exit:

  InitTempAlpo 0x1000C460: the Horizon outline, ReadFile 0x10010170 -> StreamIn 0x1000D860, the
    background 0x1000F2E0, the switched-on pictures 0x1000C8D0, the horizon map 0x10003990;
  KillTempAlpo 0x1000C690: the switches saved 0x1000C7E0, every outline deleted 0x1000BB80;
  RunUpdate 0x1000BF90: clicks on the interactions, the paths, the timed sounds.

The outlines (Horizon, Ledge, Mousehole, Surface_Below, Surface_Above, Path, Interaction) are
AlpoSprites that are in no host while playing; making and deleting one writes a debug line with a
"random included coordinate": two real rand() calls each time (`log_draws`).

PORT: GetTickCount = the session's tick x 30.  A file that cannot be read raises exception 9 at
the entry and ends the program (docs/reverse-engineering/shell.md 1.13); here the scene stays unbuilt (tools/oberon.py)
and going there is the event 'unported'.  Sounds and pictures the file does not carry itself are
looked for on the user's disk in the original: here they are missing (no picture; the sound event
still says the name).  A JPEG background is not decoded (plain).  PlayFootstep 0x1000EE60:
tools/footstep.py.
"""
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.append(HERE)
import x87  # noqa: E402
import ledges as LG  # noqa: E402
import toyphys as TP  # noqa: E402
from exeareas import AreaHooks  # noqa: E402
from scenebeh._engine import armed, cdiv, get_draw_point, set_draw_point  # noqa: E402
from shell import EDITOR_COPYRIGHT  # noqa: E402

XMEM_MAGIC = 0x15AA7                # XMemory::StreamIn 0x004175C0
VERSION = 0x44000007                # 4.00's; 4.2 writes 0x44000004 (shell.SCENE_VERSIONS)
SOUND_DIR = '\\resource\\playscene editor\\'   # +0xC58, STRING 8259 (0x1000AB83): before each sound's name in the file
# seconds: the timed sounds' rates (+0xBA8, 0x1000AD53..) and the paths' intervals (+0xBB4, 0x1000AFA4..)
RATES = (1, 2, 5, 10, 20, 30, 40, 50, 60, 120, 180, 240, 300, 360, 420, 480, 540, 600, 900, 1200, 1500, 1800)
INTERVALS = (0,) + RATES
FILL = 0xF8                         # the colour around / instead of the picture (0x1000F4CC)
STATE_KEY = 'Playscene State_%s_%d_%d'   # 0x1000C861 "%s_%s_%d_%d"
ADVANCED_KEY = 'Playscene Editor Advanced'
LAIR = {'id': 'lair', 'class': 'Sprite_Lair', 'created': 'RealInitArea 0x1000BDA0',
        'alpo': {'name': 'Lair', 'etype': 3, 'adj': [[6, 1], [7, -1], [8, 0], [9, 0], [25, 60]]},
        'filmstrip': None, 'frame': None, 'rect': {'rect': [0x44C, 0x113, 0x44D, 0x114]}, 'z': -50000,
        'sortFlag': True, 'stacked': True, 'draw': []}


class BadScene(Exception):
    """XApex error 9, "%s" cannot be read."""


# ----------------------------------------------------------------------------- the file
class Reader:
    def __init__(self, data):
        self.d = bytes(data)
        self.o = 0

    def raw(self, n):
        if n < 0 or self.o + n > len(self.d):
            raise BadScene('short file')         # PORT: istream::read leaves the variable as it was
        b = self.d[self.o:self.o + n]
        self.o += n
        return b

    def i32(self):
        return struct.unpack('<i', self.raw(4))[0]

    def byte(self):
        return self.raw(1)[0]

    def string(self):
        """mystring::StreamIn 0x0046C8E0: the length, the characters."""
        return self.raw(self.i32()).split(b'\0')[0].decode('latin-1')

    def strings(self):
        return [self.string() for _ in range(self.i32())]

    def memory(self):
        """XMemory::StreamIn 0x004175C0: 0x15AA7, the size, the bytes."""
        if self.i32() != XMEM_MAGIC:
            raise BadScene('XMemory')
        return self.raw(self.i32())

    def outline(self):
        """Outline StreamIn (vslot 0x2E4): the points, +0x3CBC."""
        pts = [(self.i32(), self.i32()) for _ in range(self.i32())]
        return {'pts': pts, 'flag': self.byte()}

    def count(self):
        """An outline list's count: another number of items read than it says is error 9."""
        n = self.i32()
        if n < 0:
            raise BadScene('count')
        return n


def _surface(r):
    """The fields of a Surface_Below (+0x3CC8) and of the scene's default one (+0x924)."""
    return {'foot': r.i32(), 'hole': r.i32(), 'b8': r.byte(), 'b9': r.byte(), 'bounce': r.i32(), 'sounds': r.strings()}


def _interaction(r):
    """Interaction StreamIn 0x10008790 and its Sprite_BMP's 0x100095B0."""
    q = r.outline()
    q.update(colour=r.i32(), sounds=r.strings(), kind=r.i32(), bmp=None)
    if r.byte():
        b = {'rect': [r.i32() for _ in range(4)], 'speed': r.i32(), 'names': r.strings()}
        b['frames'] = [r.memory() for _ in range(r.i32())]
        q['bmp'] = b if b['names'] else None         # no name: deleted (0x100088C7)
    return q


def _path(r):
    """Path StreamIn 0x10005F60."""
    q = r.outline()
    q.update(speed=r.i32(), interval=r.i32(), mode=r.i32(), names=r.strings(), anim=r.i32(), pingpong=r.byte(),
             colour=r.i32())
    q['frames'] = [r.memory() for _ in range(r.i32())]
    return q


def read_scene(data):
    """StreamIn 0x1000D860 on the whole file -> the scene (a dict).  Raises BadScene."""
    r = Reader(data)
    version = r.i32()                            # IsValidUserArea 0x00536FF0: the version, the copyright (shell.py)
    if r.string().encode('latin-1') != EDITOR_COPYRIGHT:
        raise BadScene('header')
    h = {'b4': r.byte(), 's0': r.string(), 'sC': r.string()}
    h['preview'] = r.memory() if r.byte() else None
    h.update(s8=r.string(), s10=r.string(), id=r.i32())
    s = {'version': version, 'header': h, 'b984': r.byte(), 's9E0': r.string(), 'background': r.string(), 'surface': _surface(r)}
    s['above_default'] = [r.byte(), r.byte()]    # +0x920, +0x921
    s['layout'] = r.i32()                        # +0x98C
    s['horizon'] = r.outline()
    s['ledges'] = [r.outline() for _ in range(r.count())]
    s['holes'] = [r.outline() for _ in range(r.count())]
    s['below'] = [dict(_surface(r), **r.outline()) for _ in range(r.count())]
    s['above'] = [dict(kind=[r.byte(), r.byte()], **r.outline()) for _ in range(r.count())]
    s['interactions'] = [_interaction(r) for _ in range(r.count())]
    s['paths'] = [_path(r) for _ in range(r.count())]
    s['timed'] = [r.strings() for _ in range(4)]
    s['rates'] = [r.i32() for _ in range(4)]
    s['picture'] = r.memory() if r.byte() else None      # +0xA3C
    s['sounds'] = {}                                     # +0xA24 / +0xA30
    while True:
        w = r.string()
        if w == 'done':
            return s
        if w != 'more':
            raise BadScene(w)
        name = r.string()
        if name:                                 # the first of a name is found (0x1000EC6B)
            s['sounds'].setdefault(name, r.memory())


def write_scene(s):
    """The inverse of read_scene (StreamOut's order), for the tests' made-up scenes."""
    out = []

    def i32(*v):
        out.append(struct.pack('<%di' % len(v), *v))

    def byte(*v):
        out.append(bytes(v))

    def string(t):
        b = t.encode('latin-1')
        i32(len(b))
        out.append(b)

    def strings(ts):
        i32(len(ts))
        for t in ts:
            string(t)

    def memory(b):
        i32(XMEM_MAGIC, len(b))
        out.append(bytes(b))

    def outline(q):
        i32(len(q['pts']), *[v for p in q['pts'] for v in p])
        byte(q.get('flag', 0))

    def surface(q):
        i32(q['foot'], q['hole'])
        byte(q.get('b8', 0), q.get('b9', 0))
        i32(q['bounce'])
        strings(q.get('sounds', []))

    def outlines(qs, before=None, after=None):
        i32(len(qs))
        for q in qs:
            if before:
                before(q)
            outline(q)
            if after:
                after(q)

    def interaction(q):
        i32(q['colour'])
        strings(q['sounds'])
        i32(q['kind'])
        b = q.get('bmp')
        byte(1 if b else 0)
        if b:
            i32(*b['rect'], b['speed'])
            strings(b['names'])
            i32(len(b['frames']))
            for f in b['frames']:
                memory(f)

    def path(q):
        i32(q['speed'], q['interval'], q['mode'])
        strings(q['names'])
        i32(q['anim'])
        byte(q['pingpong'])
        i32(q['colour'], len(q['frames']))
        for f in q['frames']:
            memory(f)

    h = s.get('header', {})
    i32(s.get('version', VERSION))
    string(EDITOR_COPYRIGHT.decode('latin-1'))
    byte(h.get('b4', 0))
    string(h.get('s0', ''))
    string(h.get('sC', ''))
    byte(1 if h.get('preview') else 0)
    if h.get('preview'):
        memory(h['preview'])
    string(h.get('s8', ''))
    string(h.get('s10', ''))
    i32(h.get('id', 1))
    byte(1)
    string(s.get('s9E0', ''))
    string(s['background'])
    surface(s['surface'])
    byte(*s.get('above_default', (0, 0)))
    i32(s['layout'])
    outline(s['horizon'])
    outlines(s['ledges'])
    outlines(s['holes'])
    outlines(s['below'], surface)
    outlines(s.get('above', []), lambda q: byte(*q['kind']))
    outlines(s['interactions'], None, interaction)
    outlines(s['paths'], None, path)
    for t in s['timed']:
        strings(t)
    i32(*s['rates'])
    byte(1 if s.get('picture') else 0)
    if s.get('picture'):
        memory(s['picture'])
    for name, b in s.get('sounds', {}).items():
        string('more')
        string(name)
        memory(b)
    string('done')
    return b''.join(out)


# ----------------------------------------------------------------------------- the geometry
def bounds_of(pts):
    """Outline bounds 0x10001BF0: the box of the points that are not (0, 0), 9 more on each side."""
    ps = [p for p in pts if p[0] or p[1]] or [(0, 0)]
    return [min(p[0] for p in ps) - 9, min(p[1] for p in ps) - 9, max(p[0] for p in ps) + 9, max(p[1] for p in ps) + 9]


def inner_rect(pts):
    """A Ledge's (0x10007FD0) and a Mousehole's lair's (0x10005130) rect: the bounds 8 smaller, at
    least one pixel."""
    l, t, r, b = bounds_of(pts)
    l, t, r, b = l + 8, t + 8, r - 8, b - 8
    return [l, t, r if r > l else l + 1, b if b > t else t + 1]


def inside(pts, px, py):
    """Outline::GetIsInside 0x10001A70 (vslot 0x2EC): the crossings to the right and to the left of
    the point counted, inside if either is odd.  The line back from the last point to the first is
    not there unless the outline has it as a segment.  [ORIG-BUG OB-292]"""
    right = left = 0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        if (y1 > py) == (y2 > py):
            continue

        def cross():
            return cdiv((x2 - x1) * (py - y1), y2 - y1) + x1
        if x1 > px and x2 > px:
            right += 1
        elif (x1 > px or x2 > px) and cross() > px:
            right += 1
        if x1 < px and x2 < px:
            left += 1
        elif (x1 < px or x2 < px) and cross() < px:
            left += 1
    return bool(right & 1 or left & 1)


def horizon_map(pts):
    """Horizon -> SurfaceMap 0x10003990: each segment going right, column by column; every 8th kept.
    Two adjoining segments: the later one's value.  PORT: a column no segment covers is what the stack held
    in the original (the array is never cleared): 0 here.  [ORIG-BUG OB-293]"""
    ys = [0] * 1024
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        for k in range(max(x2 - x1, 0)):
            if 0 <= x1 + k < 1024:
                ys[x1 + k] = cdiv((y2 - y1) * k, x2 - x1) + y1
    return ys[::8]


def ftol_round(v):
    """0x10019800: the nearest integer, halves away from zero."""
    n = int(v)
    return n + (1 if v - n >= 0.5 else -1 if n - v >= 0.5 else 0)


def seg_len(p, q):
    return ftol_round(math.sqrt((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2))


# ----------------------------------------------------------------------------- the pictures
class MemStrip:
    """The one-frame Filmstrips made of BMPs in memory (LoadBMPFilmstrip(XMemory *, -1, false)
    0x00441C40), as one strip.  colour: the transparent argument of DrawFilmstripImage 0x00440020."""

    def __init__(self, frames, colour):
        import palette as P
        import sprite_pict as SP
        self.pics = [SP.parse_picture(b) for b in frames]
        if not all(isinstance(p, tuple) for p in self.pics):
            raise BadScene('picture')            # PORT: not an 8-bit BMP
        self.keys = [colour if colour in (-1, -2) else 0 for _ in self.pics]
        if colour == -2:
            self.keys = [p[2][0][0] for p in self.pics]
        elif colour != -1:
            pal = P.game_palette('8bpp')
            it = P.build_itable(pal)
            if colour < -2:                      # an RGB value (CXRGBColor_ToIndex 0x0046C400)
                k = it[P.itable_key(colour & 0xFF, colour >> 8 & 0xFF, colour >> 16 & 0xFF)]
            else:
                k = P.build_translate(pal, it)[{255: 0xF4, 0: 0xF5, 8: 7, 9: 0xF8}.get(colour, colour & 0xFF)]
            self.keys = [k] * len(self.pics)
        self.where = None                        # the size of a rect smaller than the frame it shows

    def __len__(self):
        return len(self.pics)

    def key(self, i):
        """The index not drawn (-1: none), read by tools/scene.py blit."""
        return self.keys[i]

    def bounds(self, i):
        return [0, 0, self.pics[max(i, 0)][0], self.pics[max(i, 0)][1]]

    def rows(self, i):
        w, h, rows = self.pics[i]
        if self.where is None:
            return w, h, rows
        w, h = min(w, self.where[0]), min(h, self.where[1])      # DrawFilmstripImage 0x00440081: cut on the right / below
        return w, h, [r[:w] for r in rows[:h]]

    def comment_index(self, group):
        return -1

    def comment(self, i):
        return ''


def background(sc):
    """LoadBackground 0x1000F2E0: 1024 x 768 of 0xF8, the picture over it as the layout says."""
    import scene as S
    import sprite_pict as SP
    W, H = S.W, S.H
    port = bytearray([FILL]) * (W * H)
    pic = SP.parse_picture(sc['picture']) if sc['background'] and sc['picture'] is not None else None
    if not isinstance(pic, tuple):
        return bytes(port)                       # no name, or no such file (0x1000F3E3: the name is dropped)
    w, h, rows = pic
    k = sc['layout']
    if k == 0:                                   # DrawFilmstripImageScaled 0x00440BA0
        img = [bytearray([FILL]) * W for _ in range(H)]
        SP.draw_scaled(img, pic, [0, 0, W, H])
        return b''.join(bytes(r) for r in img)
    cx, cy = W // 2 - w // 2, H // 2 - h // 2
    if k == 1:
        at = [(x, y) for y in range(0, H, h) for x in range(0, W, w)]
    else:
        at = {2: [(cx, cy)], 3: [(cx, H - h)], 4: [(cx, 0)], 5: [(0, 0)], 6: [(W - w, 0)], 7: [(0, H - h)],
              8: [(W - w, H - h)]}.get(k, [])
    for x0, y0 in at:
        a, b = max(x0, 0), min(x0 + w, W)
        for y in range(max(y0, 0), min(y0 + h, H)):
            port[y * W + a:y * W + b] = rows[y - y0][a - x0:b - x0]
    return bytes(port)


# ----------------------------------------------------------------------------- the area
class UserSurface(TP.SurfaceMap):
    """The area's SurfaceMap (cells all 0: ESurface 0, the horizon the outline's) and what
    Area_Editor asks its own outlines instead."""

    def __init__(self, user, pp):
        super().__init__({'cellSize': 8, 'cols': 0x80, 'rows': 0x60, 'map': [0] * (0x80 * 0x60),
                          'horizon': [0] * 0x80, 'wall': [0] * 0x80}, pp)
        self.user = user

    def bouncey(self, x, y, d):
        """GetBounceyAt 0x1000EBD0: (bounce + 1) / 101 of d x 0.01."""
        return (self.user.below_at(x, y)['bounce'] + 1) * 0.0099009900990099 * (d * 0.01)


class BmpBeh:
    """An interaction's picture (Sprite_BMP, z -90000): in the area only while it is switched on."""

    def __init__(self, user, q, sprite):
        self.q = q
        self.s = sprite
        self.first = list(q['bmp']['rect'])      # +0x3C68
        self.n = len(sprite['strip'])
        self.step = 1                            # +0x3C8C
        self.count = -1                          # +0x3CA0
        self.user = user

    def toggle(self, run):
        """0x1000C09B..: out again if it is there, else in from its first frame."""
        self.count = 0x65
        if run.in_area(self.s):
            self.step = -1
        else:
            self.step = 1
            self.s['frame'] = -1
            self.show(run)
            _set_rect(self.s, self.first)
        self.animate(run)

    def show(self, run):
        run.beh[self.s['id']] = self
        run.props[self.s['id']] = self.s
        run.move_to_area(self.s)

    def hide(self, run):
        """0x100091F0: Oberon::RemAlpo."""
        if run.in_area(self.s):
            if run.xstage is not None:
                run.xstage.fix_stage(self.s)
            run.area_remove(self.s)

    def animate(self, run):
        """0x10009DC0."""
        if self.count < 0:
            return
        self.count += 1
        if self.count < cdiv(100 - self.q['bmp']['speed'], 5):
            return
        s = self.s
        s['frame'] += self.step
        self.count = 0
        if s['frame'] < 0 or s['frame'] >= self.n:
            self.count = -1
            if s['frame'] < 0:
                s['frame'] = 0
                self.hide(run)
            if s['frame'] >= self.n:
                s['frame'] = self.n - 1
                if self.q['kind'] == 2:
                    self.hide(run)
        x, y = get_draw_point(s)
        _centre_rect(s, x, y)

    def update(self, run, p):
        self.animate(run)


def _set_rect(s, r):
    s['rect'] = list(r)
    s['xs_dirty'] = s['xs_whole'] = True


def _centre_rect(s, x, y):
    """The shown frame's bounds with their centre on (x, y) (SetDrawRect)."""
    l, t, r, b = s['strip'].bounds(s['frame'])
    s['strip'].where = None
    dx, dy = x - cdiv(l + r, 2), y - cdiv(t + b, 2)
    _set_rect(s, [l + dx, t + dy, r + dx, b + dy])


class PathBeh:
    """A Path outline: a picture (Sprite_StaticBMP, z -70000) that goes along it now and then."""

    def __init__(self, user, run, q, k):
        self.q = q
        self.user = user
        self.dir = -1 if run.rand() % 2 else 1   # +0x3D24 (ctor 0x10005790)
        user.log_draws(run, [-9, -9, 9, 9])
        self.s = None                            # +0x3CF8
        self.seg = 0                             # +0x3D00
        self.dist = 0.0                          # +0x3D18
        self.leaving = False                     # +0x3D20
        self.count = 0                           # +0x3D28
        self.step = 1                            # +0x3D2C
        self.strip = MemStrip(q['frames'], q['colour']) if q['frames'] else None
        self.k = k
        self.next = run.rand() % (1000 * self.interval() + 1) + user.now(run)    # +0x3CFC

    def interval(self):
        return INTERVALS[cdiv(len(INTERVALS) * self.q['interval'], 101)]

    def turn(self, run, same):
        """The direction of the next trip (+0x3CD0: there, back, by turns, random)."""
        m = self.q['mode']
        if m == 0:
            return 1
        if m == 1:
            return -1
        if m == 2:
            return -self.dir
        if m == 3:
            return -1 if run.rand() % 2 else 1
        return same

    def on_edge(self, run, p):
        L, T, R, B = run.playpen
        return p[0] in (L, R) or p[1] in (T, B)

    def at(self, a, b):
        """The point dist along the line a -> b (x87: the angle's cosine and sine)."""
        t = x87.atan2(float(b[1] - a[1]), float(b[0] - a[0]))
        return int(x87.cos_mul(t, float(self.dist)) + a[0]), int(x87.sin_mul(t, float(self.dist)) + a[1])

    def start(self, run):
        """0x100069E3..0x10006CF7.  PORT: a path with fewer than two points or no picture of its own
        never starts (the original reads past the array)."""
        pts = self.q['pts']
        self.dir = self.turn(run, self.dir)
        s = {'id': 'path:%d' % self.k, 'strip': self.strip, 'frame': 0, 'rect': self.strip.bounds(0), 'z': -70000,
             'flag': True, 'draw': None, 'zfix': None, 'zmode': None, 'stacked': False}
        run._prep(s)
        run.move_to_area(s)
        self.s = s
        p = pts[0] if self.dir == 1 else pts[-1]
        set_draw_point(s, p[0], p[1])
        self.seg = 0 if self.dir == 1 else len(pts) - 2
        self.dist = 0.0 if self.dir == 1 else float(seg_len(pts[-2], pts[-1]))
        self.leaving = False
        if self.on_edge(run, p):                 # from outside the window until it touches it
            l, t, r, b = s['rect']
            self.dist -= ftol_round(math.sqrt((l - r) ** 2 + (t - b) ** 2)) * self.dir
            a, c = pts[self.seg], pts[self.seg + 1]
            L, T, R, B = run.playpen
            while True:
                self.dist += self.dir
                set_draw_point(s, *self.at(a, c))
                l, t, r, b = s['rect']
                if L - 1 < r and T - 1 < b and R + 1 > l and B + 1 > t:
                    break

    def update(self, run):
        """0x10006940."""
        q, pts = self.q, self.q['pts']
        if self.s is None:
            if self.strip is None or len(pts) < 2 or self.next + 1000 * self.interval() >= self.user.now(run):
                return
            self.start(run)
        s = self.s
        a, b = pts[self.seg], pts[self.seg + 1]
        length = seg_len(a, b)
        v = (q['speed'] + 1) * 0.02
        self.dist += v * v * 5.0 * self.dir
        x, y = self.at(a, b)
        done = False
        if self.dir > 0 and seg_len(a, (x, y)) > length:
            if self.seg < len(pts) - 2:
                self.dist -= length
                self.seg += 1
            elif self.on_edge(run, pts[-1]):
                self.leaving = True
            else:
                done = True
        if self.dir < 0 and seg_len(pts[self.seg + 1], (x, y)) > length:
            if self.seg > 0:
                self.dist += seg_len(pts[self.seg - 1], pts[self.seg])
                self.seg -= 1
            elif self.on_edge(run, pts[0]):
                self.leaving = True
            else:
                done = True
        c = self.count
        self.count += 1
        if c >= cdiv(100 - q['anim'], 5):
            self.count = 0
            n = len(self.strip)
            f = s['frame'] + self.step
            if self.step > 0 and f >= n:
                if q['pingpong']:
                    self.step = -self.step
                    f = n - 2
                else:
                    f = 0
            if self.step < 0 and f < 0:
                self.step = -self.step
                f = 1
            s['frame'] = min(max(f, 0), n - 1)
            _centre_rect(s, x, y)
        if tuple(get_draw_point(s)) != (x, y):
            set_draw_point(s, x, y)
        L, T, R, B = run.playpen
        l, t, r, b2 = s['rect']
        shown = L < r and T < b2 and R > l and B > t
        if not (self.leaving and not shown) and not done:
            return
        self.leaving = False
        if self.interval() == 0 and seg_len(pts[0], pts[-1]) <= 12:      # a loop: round again
            d = self.turn(run, 0)
            if d != self.dir:
                self.dir = d
            elif d == 1:
                self.dist -= seg_len(pts[self.seg], pts[self.seg + 1])
                self.seg = 0
            else:
                self.seg = len(pts) - 2
                self.dist += seg_len(pts[self.seg], pts[self.seg + 1])
            return
        self.delete(run)
        self.next = self.user.now(run)

    def delete(self, run):
        s, self.s = self.s, None
        if s is not None:
            if run.xstage is not None:
                run.xstage.fix_stage(s)
            run.area_remove(s)
            run.props.pop(s['id'], None)
            run.free_sprite(s)


class UserScene(AreaHooks):
    """One Area_Editor in mode 0x16: the SceneRun's behaviour module (`run.mod`, `run.user`)."""

    grow = (0, -1000, 0)                         # GetWorldBoundary 0x1000EFF0
    indoor = False
    stops_sound = True                           # a DownloadArea

    def __init__(self, name, data):
        self.name = name                         # +0x322, +0xA5C: the file's name without ".env"
        self.data = bytes(data)
        self.sc = {'scene': name, 'background': '', 'sprites': [LAIR], 'ledges': [], 'toys': [], 'adjRegion': [],
                   'flags': {}, 'random': {}}
        self.file = read_scene(self.data)        # PORT: tried now, so that a bad file is known before the entry
        for q in [i['bmp'] or {'frames': []} for i in self.file['interactions']] + self.file['paths']:
            MemStrip(q['frames'], -1)
        self.holes = []                          # +0x9A0: [outline, its Sprite_Lair]
        self.bmps = []                           # [BmpBeh or None] by interaction
        self.paths = []
        self.ledges = []
        self.last = 0                            # +0xBD0
        self.pressed = None                      # +0xC18
        self.made = 0

    def now(self, run):
        import petinit
        return petinit.time_get_time(run)        # GetTickCount

    def log_draws(self, run, rect):
        """The debug line's "random included coordinate" (0x100031E0, 0x100178F0): a rand() for x unless the
        rect's right edge is 0, one for y unless its bottom is; the numbers go nowhere."""
        for v in rect[2:]:
            if v:
                run.rand()

    def ctor_draws(self, run):
        self.log_draws(run, [-9, -9, 9, 9])      # the empty outline's rect

    # -- what other modules ask the area ---------------------------------------------------
    def lairs(self, run):
        """+0x674: the default Sprite_Lair, then the mouseholes'."""
        return [run.props['lair']] + [h[1] for h in self.holes]

    def has_mice(self):
        """GetHasMice 0x1000B380: a mousehole."""
        return bool(self.holes)

    def move_mice(self, ses, run):
        """MoveMice 0x1000F010: every mouse into the first lair; no draws."""
        import mice as MI
        for m in ses.mice:
            MI.move_into_lair(ses, m, run.props['lair'])

    def below_at(self, x, y):
        """0x1000E460: the first Surface_Below the point is in, else the scene's own surface."""
        for q in self.file['below']:
            if inside(q['pts'], x, y):
                return q
        return self.file['surface']

    def hole_type(self, x, y):
        """GetHoleTypeName 0x1000E3C0: "%c1" of "\\0SDG"[the surface's second number]."""
        return {1: 'S1', 2: 'D1', 3: 'G1'}.get(self.below_at(x, y)['hole'])

    # -- the hooks of a scenebeh module ------------------------------------------------------
    def surface(self, run):
        return UserSurface(self, run.playpen)

    def init_area(self, run):
        """RealInitArea 0x1000BDA0 after Area::RealInitArea: the lair is run.sc's."""

    def init_temp_alpo(self, run):
        """InitTempAlpo 0x1000C460, mode 0x16."""
        import caseshelf as CS
        import sceneanim as SA
        self.ctor_draws(run)                     # new Horizon
        self.log_draws(run, [-9, 247, 1033, 265])    # its points (0, 256), (1024, 256) (0x10014EE0)
        f = self.file = read_scene(self.data)
        for q in f['ledges']:
            self.ctor_draws(run)
            self.add_ledge(run, inner_rect(q['pts']))
        for q in f['holes']:
            self.ctor_draws(run)
            r = inner_rect(q['pts'])
            self.made += 1
            s = {'id': 'hole:%d' % self.made, 'strip': None, 'frame': -1, 'rect': r, 'z': -50000, 'flag': True, 'draw': [],
                 'zfix': None, 'zmode': None, 'stacked': True}
            run._prep(s)
            SA.init_alpo(s, LAIR['alpo'])
            SA.give_sid(run.session, s)
            run.move_to_area(s)
            CS.init_lair_host(run.session, s)    # 0x10004ADB
            self.holes.append([q, s])
        for q in f['below'] + f['above']:
            self.ctor_draws(run)
        self.bmps = []
        for i, q in enumerate(f['interactions']):
            self.ctor_draws(run)
            b = None
            if q['bmp'] is not None and q['bmp']['frames']:
                strip = MemStrip(q['bmp']['frames'], q['colour'])
                s = {'id': 'switch:%d' % i, 'strip': strip, 'frame': len(strip) - 1, 'rect': list(q['bmp']['rect']),
                     'z': -90000, 'flag': True, 'draw': None, 'zfix': None, 'zmode': None, 'stacked': False}
                run._prep(s)
                run.props.pop(s['id'])           # in no host yet
                b = BmpBeh(self, q, s)
            self.bmps.append(b)
        self.paths = [PathBeh(self, run, q, k) for k, q in enumerate(f['paths'])]
        run.sc = dict(run.sc, background=f['background'])
        if run.session.stage is not None:
            run.bg = background(f)
            run.session.load_tile_port(run)
        for i, b in enumerate(self.bmps):        # 0x1000C8D0
            if b is not None and run.session.reg.get(self.state_key(i), 0):
                b.s['frame'] = b.n - 1           # in the first frame's rect until it is switched again
                r = b.first
                b.s['strip'].where = (r[2] - r[0], r[3] - r[1])
                b.show(run)
        run.surface.srf['horizon'][:] = horizon_map(f['horizon']['pts'])

    def state_key(self, i):
        return STATE_KEY % (self.name, self.file['header']['id'], i)

    def add_ledge(self, run, rect):
        """0x100079D0 / 0x10007FD0: the area's first one-pixel-wide Ledge (one left by an earlier
        visit) is given the rect, else a new Ledge(rect, 1, 1) is added."""
        for L in LG.run_ledges(run):
            if L.rect[2] - L.rect[0] == 1:
                L.set_bounds(rect)
                break
        else:
            L = LG.new_ledge(run, rect, 1, 1)
            LG.add_ledge(run, L)
        self.ledges.append(L)

    def kill_temp_alpo(self, run):
        """KillTempAlpo 0x1000C690: 0x1000C7E0, then 0x1000BB80."""
        reg, f = run.session.reg, self.file
        for i, b in enumerate(self.bmps):
            if b is not None:
                reg.set(self.state_key(i), int(run.in_area(b.s)))
        reg.set(ADVANCED_KEY, reg.get(ADVANCED_KEY, 0))
        self.log_draws(run, bounds_of(f['horizon']['pts']))
        R, B = run.playpen[2:]
        for q, L in zip(f['ledges'], self.ledges):       # ~Ledge outline: one pixel in the corner
            L.set_bounds([R - 1, B - 1, R, B])
            self.log_draws(run, bounds_of(q['pts']))
        self.ledges = []
        for q in f['below'] + f['above']:
            self.log_draws(run, bounds_of(q['pts']))
        for p in self.paths:
            p.delete(run)
            self.log_draws(run, bounds_of(p.q['pts']))
        self.paths = []
        for q, b in zip(f['interactions'], self.bmps):
            if b is not None:
                b.hide(run)
                run.beh.pop(b.s['id'], None)
                run.props.pop(b.s['id'], None)
            self.log_draws(run, bounds_of(q['pts']))
        self.bmps = []
        self.kill_holes(run)
        self.pressed = None

    def kill_holes(self, run):
        """~Mousehole 0x10004D60: its lair out of the list, every mouse of the game that would come out of a
        hole past the end given another (GetNewMouseholeIndex) and one rand() more, the lair deleted
        with what is in it: Host::~Host 0x0053CB20 has SetShouldIBeDeleted(1) called on each child, so a
        mouse that is at home in the hole when the scene is left is gone from the game.  [ORIG-BUG OB-294]"""
        ses, dead = run.session, []
        while self.holes:
            q, lair = self.holes.pop(0)
            n = len(self.holes) + 1
            for m in ses.mice:
                if m.f3D68 >= n:
                    m.f3D68 = m.get_new_mousehole_index()
                run.rand()
            for s in lair['vars'].get('hosted') or []:
                dead.append(s)
            lair['vars']['hosted'] = []
            run.area_remove(lair)
            if not ses.shl.f2D:                  # ~Host in play: InitFillOnce's key deleted
                ses.reg.delete("Host Lair %d's OnceOnly" % lair['sid'])
            run.beh.pop(lair['id'], None)
            run.props.pop(lair['id'], None)
            self.log_draws(run, bounds_of(q['pts']))
        for s in dead:                           # AlpoSprite::SetShouldIBeDeleted 0x00522760: into the Crib,
            s['vars']['delete'] = True           # freed by Oberon::FixShouldIBeDeleted
            s['vars']['host_toy'] = None
            run.crib.append(s)
            ses.mice[:] = [m for m in ses.mice if m.s is not s]

    def update(self, run):
        """RunUpdate 0x1000BF90 after Area::RunUpdate."""
        f = self.file
        if armed(run):
            for q, b in zip(f['interactions'], self.bmps):
                if inside(q['pts'], *run.mouse):
                    if q['sounds']:
                        self.play(run, q['sounds'][run.rand() % len(q['sounds'])])
                    if b is not None:
                        b.toggle(run)
                    self.pressed = (q, b)
        if not run.button and run.button_prev and self.pressed is not None:
            q, b = self.pressed
            if q['kind'] == 1 and b is not None:     # on while the button is held
                b.toggle(run)
            self.pressed = None
        for p in self.paths:
            p.update(run)
        ms = self.now(run) - self.last
        if ms > 1000:
            self.last += ms // 1000 * 1000
            for names, rate in zip(f['timed'], f['rates']):
                n = max(RATES[cdiv((len(RATES) - 1) * rate, 100)], 1)
                if run.rand() % n == 0 and names and run.session.shl.f381:
                    self.play(run, names[run.rand() % len(names)])

    def play(self, run, name):
        """0x1000EC00: the file's own copy of the sound (`sound`), else the file on the disk."""
        run.event(None, 'user_sound', name)

    def sound(self, name):
        """The WAV of a sound's name: +0xA24 has them as SOUND_DIR + name (strcmp, 0x1000EC31..0x1000ECB6)."""
        return self.file['sounds'].get(SOUND_DIR + name)


def _self_test():
    q = [(10, 10), (30, 10), (30, 30), (10, 30), (10, 10)]
    assert inside(q, 20, 20) and not inside(q, 5, 20) and not inside(q, 40, 20) and not inside(q, 20, 40)
    assert inside(q[:4], 20, 20) and inside(q[:4], 5, 20)        # OB-292: the open side
    assert inner_rect([(100, 50), (180, 52)]) == [99, 49, 181, 53]
    assert bounds_of([]) == [-9, -9, 9, 9]
    assert [ftol_round(v) for v in (2.5, 2.4, -2.5, -2.4, 0.0)] == [3, 2, -3, -2, 0]
    h = horizon_map([(0, 256), (512, 300), (1024, 256)])
    assert h[0] == 256 and h[64] == 300 and h[32] == 278 and len(h) == 128
    import fixtures_menus as FM
    d = FM.made_up_scene()
    s = read_scene(d)
    assert write_scene(s) == d
    for n in (8, 100, len(d) - 1):
        try:
            read_scene(d[:n])
        except BadScene:
            continue
        raise AssertionError(n)
    assert len(background(s)) == 1024 * 768
    import shell as SH
    lab = FM.made_up_lab()                       # 4.2's number, and what the real scenes have
    q = read_scene(lab)
    n = len(write_scene(q))
    assert q['version'] == 0x44000004 and write_scene(q) == lab[:n] and len(lab) == 50000 and not any(lab[n:])
    assert inner_rect(q['ledges'][0]['pts']) == [234, 173, 473, 175]
    files = {'Lab.env': lab, 'Meadow.env': d, 'Other.env': FM.other_version()}
    assert read_scene(files['Other.env'])['version'] == 0x44000005
    assert SH.find_user_areas(files) == ['Lab', 'Meadow']
    u = UserScene('Lab', lab)
    assert u.sound('ping.wav')[:4] == b'RIFF' and u.sound('Ping.wav') is None and u.sound('none.wav') is None
    print('userscene self-test: ok, %d bytes' % len(d))
    return 0


if __name__ == '__main__':
    sys.exit(_self_test())
