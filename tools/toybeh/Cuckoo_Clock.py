"""Cuckoo Clock.toy (Cloc_C1; Family Room, every product).  Mirror: faithful/toybeh/Cuckoo_Clock.js.

The exe class Sprite_Cloc (ctor 0x00572AD0: physical +0x3669 = 0, +0x365C/+0x365D/+0x365E/+0x3660
= 1, +0x366C = 5, the face rect +0x3C70..+0x3C7C = 0) with the DLL's own fields (DLL ctor
0x10001120): HangingA index +0x3C80, TimeA index +0x3C82, pendulum phase +0x3C84 (words), TimeA
frame count +0x3C88, pendulum rect +0x3C8C, cuckoo-hour armed byte +0x3C9C = 1, cuckoo countdown
+0x3CA0 = 0.  DLL vtable 0x100024B0 (Host sub-object 0x1000247C):
  +0x2E8 InitToyExtraCode 0x10001240   adj (3 rand() when `first`), the group indices, then
                                       Sprite_Cloc::InitToyExtraCode 0x00572D70
  +0x1B0 FixRects -> Sprite_Cloc::FixRects 0x005730A0         the face rect
  Host +0x008 RunUpdate 0x10001350                             pendulum, cuckoo on the quarter hour
  +0x074 Draw 0x10001610                                       Sprite_Cloc::Draw 0x00573530 (frame,
                                                               DrawFace 0x005731F0 hands) + pendulum
  +0x2AC PlayFoleySound 0x10001590                             kinds 5 and 7
  +0x1A0 RunClicksDropped 0x10001560: Sprite_Cloc::RunClicksDropped 0x00572E20, phase = 0 (cursor)
  +0x204 RemInHostExtraCode -> Sprite_Cloc 0x005731A0 (case/closet)
Both read the wall clock (MSVCRT time + localtime: tm_min, tm_hour).  PORT: local_time(run).
"""
import x87

from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj
from toybeh._toy_host import fix_session_id
import sprite_pict as SP
import toyphys as TP
from xstage import set_dirty_rect

ADJ = [(2, 8), (6, 9), (7, 12), (8, 100), (9, 90, 11), (10, 28, 5), (26, 15, 11)]
Z_WALL = -50000                 # 0xFFFF3CB0
HAND = 0xF4                     # DrawFace's XDrawLine colour
PI = 3.141592653589793          # 0x006443B8 (static init 0x005729F0 from 0x005A5760)
HALF_PI = 1.5707963267948966    # 0x006443A8 (0x00572A10 from 0x005A5768)
K_60 = 0.016666666666666666     # 0x0059BFD8
K_12 = 0.08333333333333333      # 0x005A5AE8
K_3 = 3.0                       # 0x0059C110


def local_time(run):
    """time(0) + localtime -> (tm_hour, tm_min).  PORT: the wall clock is outside the model: a
    run's `clock` (a callable returning (hour, minute)) if set, else 12:00 (fixtures)."""
    c = getattr(run, 'clock', None)
    return tuple(c())[:2] if c else (12, 0)     # (a clock may give the seconds third: Art_Deco_Clock.py)


def offset(b, dx, dy):
    return [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]


def line_points(x0, y0, x1, y1):
    """XDrawPort::XDrawLine 0x0043CF90's Bresenham (the port is bottom-up; the pixel set is the
    same as stepping top-down): x-major when 2|dx| > 2|dy|, error 2|minor| - |major|, plot, stop at
    the end, step the minor axis when error >= 0."""
    dx, dy = x1 - x0, y1 - y0
    ax, ay = abs(dx) * 2, abs(dy) * 2
    sx, sy = (1 if dx >= 0 else -1), (1 if dy >= 0 else -1)
    x, y, pts = x0, y0, []
    if ax > ay:
        e = ay - (ax >> 1)
        while True:
            pts.append((x, y))
            if x == x1:
                return pts
            if e >= 0:
                y += sy
                e -= ax
            x += sx
            e += ay
    e = ax - (ay >> 1)
    while True:
        pts.append((x, y))
        if y == y1:
            return pts
        if e >= 0:
            x += sx
            e -= ay
        y += sy
        e += ax


class Line:
    """A draw item for one XDrawLine: blit()s like a one-frame strip (0xFD = not set)."""

    def __init__(self, pts, color):
        self.x0 = min(p[0] for p in pts)
        self.y0 = min(p[1] for p in pts)
        w = max(p[0] for p in pts) - self.x0 + 1
        h = max(p[1] for p in pts) - self.y0 + 1
        rows = [bytearray([0xFD]) * w for _ in range(h)]
        for x, y in pts:
            rows[y - self.y0][x - self.x0] = color
        self.size = (w, h, [bytes(r) for r in rows])

    def rows(self, i):
        return self.size


def draw_line(p0, p1, color):
    """XDrawLine(p0, p1, colour): nothing unless both ends are inside the port.  PORT: the port is
    taken as the 1024x768 stage with origin 0 (+0x0C/+0x10 offsets 0)."""
    import scene as S
    for x, y in (p0, p1):
        if not (0 <= x < S.W and 0 <= y < S.H):
            return []
    ln = Line(line_points(p0[0], p0[1], p1[0], p1[1]), color)
    return [(ln, 0, ln.x0, ln.y0)]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Cloc ctor 0x00572B88

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['physical'] = False           # Sprite_Cloc ctor: +0x3669 = 0
        v['moved'] = True               # AlpoSprite ctor: +0x3BD0 = 1
        v['f365E'] = True               # +0x365E holeable (0x00572B7A)
        v['face'] = [0, 0, 0, 0]        # +0x3C70
        v['hang'] = 0                   # +0x3C80
        v['time'] = 0                   # +0x3C82
        v['phase'] = 0                  # +0x3C84
        v['count'] = 0                  # +0x3C88
        v['pend'] = [0, 0, 0, 0]        # +0x3C8C
        v['armed'] = True               # +0x3C9C
        v['cuckoo'] = 0                 # +0x3CA0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001240: adj when `first`; then always the HangingA / TimeA indices
        and TimeA's count (GetCommentIndex / GetCommentCount); then Sprite_Cloc::InitToyExtraCode
        0x00572D70: CDataFile::GetInstData("<name> <id>'s Physical") into +0x3669 (registry; never
        saved: the ctor's 0 stays) and, not physical, PushGroup("HangingA"), z +0x3B70 =
        -50000, re-sort +0x3B7C = 1."""
        if first:
            init_adj(self, run, t, ADJ)
        st, v = t['strip'], t['vars']
        v['hang'] = st.comment_index('HangingA')
        v['time'] = st.comment_index('TimeA')
        v['count'] = st.comment_count(v['time'])
        fix_session_id(run, t)
        SP.load_physical(getattr(run, 'session', None), t)
        if not v['physical']:
            t['player'].push_group('HangingA')
            t['z'] = Z_WALL
            t['flag'] = True

    def destroy(self, ob, run, t):
        """~Sprite_Cloc 0x00572BF0 at shutdown."""
        SP.save_values(ob, t, False)

    def freed(self, ob, run, t):
        """~Sprite_Cloc in play."""
        SP.save_values(ob, t, False)

    def fix_rects(self, run, t, flag):
        """Sprite_Cloc::FixRects 0x005730A0: GetMoved (vslot 0x23C) or flag -> SetMoved(0); f =
        min(frame +0x1A, HangingA); the face rect +0x3C70 = bounds(f + 14) moved by the draw rect's
        top-left - bounds(f)'s."""
        v = t['vars']
        if not (v['moved'] or flag):
            return
        v['moved'] = False
        st = t['strip']
        f = min(t['player'].cur, v['hang'])
        b = st.bounds(f)
        v['face'] = offset(st.bounds(f + 14), t['rect'][0] - b[0], t['rect'][1] - b[1])

    def update(self, run, t):
        """RunUpdate 0x10001350 = Sprite_Cloc::RunUpdate 0x00572DF0 (AlpoSprite::RunUpdate,
        SetDirty(face), UpdateFilmstripAndRect) and then, unless GetGrabbing (vslot 0x220,
        0x1000136D): the cuckoo countdown, and when the frame is HangingA or later the pendulum and
        the quarter-hour check."""
        self.alpo_run_update(run, t)
        set_dirty_rect(t, t['vars']['face'])                        # Sprite_Cloc 0x00572E10
        run.update_filmstrip_and_rect(t)
        v, st, fp = t['vars'], t['strip'], t['player']
        if v.get('s3C40') is not None:
            return
        if v['cuckoo'] > 0:
            if v['cuckoo'] % 13 == 0:
                self.foley(run, t, 7, -1)                           # vslot 0x2AC
            v['cuckoo'] -= 1
        if fp.cur < v['hang']:
            return
        v['phase'] = TP.cmod(v['phase'] + 1, v['count'])
        if v['phase'] == 0:
            run.sound(t, 4, 0, 100, 0, 0)                           # vslot 0x2A8: the tick
        b = st.bounds(fp.cur)
        v['pend'] = offset(st.bounds(v['time'] + v['phase']), t['rect'][0] - b[0], t['rect'][1] - b[1])
        set_dirty_rect(t, v['pend'])                                # vslot 0x48 (0x10001486)
        hour, minute = local_time(run)
        if minute % 15:
            v['armed'] = True
            return
        if not v['armed']:
            return
        v['armed'] = False
        v['cuckoo'] = 13
        fp.push_group('BirdA')
        if minute % 60 == 0:
            h = hour % 12
            h = h - 1 if h else 11
            for _ in range(h):
                v['cuckoo'] += 13
                fp.push_group('BirdA')
        fp.push_group('HangingA')

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001560: Sprite_Cloc::RunClicksDropped 0x00572E20 (the wall test on
        the draw rect, toybeh/_grab.py wall_mount_dropped), then the word +0x3C84 (the phase) = 0."""
        from toybeh._grab import wall_mount_dropped
        wall_mount_dropped(run, self, t, list(t['rect']), dropped, resting)
        t['vars']['phase'] = 0

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode (vslot 0x204) Sprite_Cloc 0x005731A0: ToySprite's with GetPhysical ?
        ("GrabbedA", "RestingA") : ("MountedA", "HangingA") (the arguments ignored)."""
        ph = self.get_physical(run, t)
        Toy.rem_in_host_extra(self, run, t, 'GrabbedA' if ph else 'MountedA', 'RestingA' if ph else 'HangingA')

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001590: 5 -> PlaySoundIndex((rand()>>2) % 3 + 1, 0, 100, 0, 0);
        7 (the cuckoo) -> PlaySoundIndex(0, 0, 100, 0, 0); else AlpoSprite::PlayFoleySound."""
        if kind == 5:
            run.sound(t, (run.rand() >> 2) % 3 + 1, 0, 100, 0, 0)
        elif kind == 7:
            run.sound(t, 0, 0, 100, 0, 0)
        else:
            Toy.foley(self, run, t, kind, flavor)

    def hands(self, run, t):
        """Sprite_Cloc::DrawFace 0x005731F0: L = (face width) / 8 + 1, centre = the face rect's
        (C /2); the minute hand at a = pi/2 - min*pi*2 * (1/60), length L*3; the hour hand at
        a = pi/2 - (min * (1/60) + hour)*pi*2 * (1/12), length L*2; each end = centre +
        (round(cos a * len), -round(sin a * len)) (RoundHalfAway), XDrawLine(centre, end, 0xF4)."""
        hour, minute = local_time(run)
        f = t['vars']['face']
        L = float(TP.cdiv(f[2] - f[0], 8) + 1)
        cx, cy = TP.cdiv(f[0] + f[2], 2), TP.cdiv(f[1] + f[3], 2)
        a = HALF_PI - (minute * PI + minute * PI) * K_60
        m = (cx + TP.round_half_away(x87.cos_mul(a, L) * K_3), cy - TP.round_half_away(x87.sin_mul(a, L) * K_3))
        x = (minute * K_60 + hour) * PI
        a = HALF_PI - (x + x) * K_12
        c, s = x87.cos_mul(a, L), x87.sin_mul(a, L)
        h = (cx + TP.round_half_away(c + c), cy - TP.round_half_away(s + s))
        return draw_line((cx, cy), m, HAND) + draw_line((cx, cy), h, HAND)

    def draw_items(self, run, t):
        """Draw 0x10001610: Sprite_Cloc::Draw 0x00573530 = AlpoSprite::Draw (the frame at the rect's
        top-left) + DrawFace (vslot 0x2F0); then, frame >= HangingA, DrawFilmstripImage(TimeA +
        phase, port, pendulum rect, clip = the same rect, 0xFD, no mirror).  The stage's clip
        (XStage::Draw) cuts only the frame: the hands are XDrawLine (no clip argument), the
        pendulum is clipped to its own rect (the items' 5th element, scene.sprite_items)."""
        v, fp = t['vars'], t['player']
        items = [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])] + [
            tuple(it) + (True,) for it in self.hands(run, t)]
        if fp.cur >= v['hang']:
            items.append((t['strip'], v['time'] + v['phase'], v['pend'][0], v['pend'][1], True))
        return items


FIXTURES = [{'scene': 'Family_Room', 'name': 'every toy', 'ticks': 300, 'seed': 3},
            # the user moves the clock along the wall (Sprite_Cloc::RunClicksDropped: on region 3 and
            # still -> MountedA, foley 5 at tick 16) and drops the picture on the floor (Sprite_Pict's:
            # off the wall -> physical, it falls)
            {'scene': 'Family_Room', 'name': 'clock hung elsewhere, picture dropped', 'ticks': 60, 'seed': 3,
             'product': 0,
             'mouse': {'5': [['press', 140, 50]], '8': [['move', 200, 55]], '11': [['move', 300, 60]],
                       '16': [['release', 300, 60]], '25': [['press', 520, 50]], '28': [['move', 520, 200]],
                       '31': [['move', 520, 400]], '36': [['release', 520, 400]]}}]
