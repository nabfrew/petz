#!/usr/bin/env python3
"""Toy/prop physics of Petz 4.exe: AlpoSprite::DoDefaultPhysics(bool) 0x00523C50 (vslot 0x2C4) and
AlpoSprite::Do2DPhysics 0x00523600 (vslot 0x2C8, not yet ported).  See docs/reverse-engineering/toy_physics.md.

Reached from AlpoSprite::RunUpdate 0x005217F0 -> DoPhysics 0x005235E0 -> current area vslot 0xAC:
Area / DownloadArea (every playscene) -> DoDefaultPhysics(false); Area_Playpen, Area_ScreenSaver,
Area_Fullscreen -> Do2DPhysics.

The sprite is the port's dict ({'rect': [l, t, r, b], 'vars': {...}, ...}).  The fields this
function reads and writes live in sprite['vars'] under their AlpoSprite offsets (same convention
as tools/scenebeh/_engine.py smooth_polar_offset, which shares s3BE8/s3BF0):

  adj       list of 37 GetAdjValue ints (+0x3AC8, ctor -1; [0] = EType from InitAlpoSprite)
  s3BD8     speed (double)                s3BE0  angle (radians, y down; double)
  s3BE8/F0  sub-pixel x/y remainders      s3BF8  depth below the horizon plane (double, >= 0)
  s3C00     depth velocity (double)       s3C08  ground rect [l,t,r,b] (where the toy is on the
            floor plane; the drawn rect is derived from it in states 0/3)
  s3C18     state: 0 thrown (3D flight), 1 sliding/resting on the floor, 2 on a ledge,
            3 thrown, above another sprite (ctor 1)
  s3C1C     'reset the ground rect' byte (ctor 1)
  s3C20     history: 5 rects (last drawn rects at bounces)
  s367C     ledge id (+0x367C, Ledge*; None = none)   s3680  that ledge's rect when last seen
  s3BA0     'bounced' byte   s3BA1 'foley pending' byte   s3BA2 'state is 0 or 3' byte
  s3663     can land on ledges (ctor 1)   s3664 no off-screen rescue (ctor 0; Sprite_Crab 1)
  s3BB4     grab rect (GetGrabRect: this if non-empty, else the draw rect)

Services (`svc`, see class Services): rand, the area queries (horizon, bouncey, ledge list), the
other sprites, the sprite vslots the function calls, globals.  Arithmetic is x87 at the Win32
default 53-bit precision (= IEEE doubles), _ftol truncates, C integer division truncates.
"""
import math

import x87

PI = math.pi                 # 0x006431E8 (static init)
TWO_PI = 2.0 * math.pi       # 0x00643218
K01 = 0.01                   # 0x00597800
K6_5 = 6.5                   # 0x0059C4F0
K002 = 0.02                  # 0x00598310
K_INV27 = 0.37037037037037035  # 0x0059C8C8 (1/2.7)
K0006 = 0.006                # 0x0059C8C0
KM27 = -2.7                  # 0x0059C8B8
K27 = 2.7                    # 0x0059C878
K04 = 0.4                    # 0x00599728
K097 = 0.97                  # 0x0059C880
K07 = 0.7                    # 0x0059C890
K005 = 0.05                  # 0x0059C888
K1_700 = 0.0014285714285714286  # 0x0059C8A0


# ----------------------------------------------------------------------------- C/x87 helpers
def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


def cdiv(a, b):
    """C '/' (truncation toward zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def cmod(a, b):
    return a - b * cdiv(a, b)


def ftol(x):
    """MSVCRT _ftol: fistp qword with RC=chop, low dword (signed).  NaN / out of int64 range ->
    the integer indefinite 0x8000000000000000, low dword 0."""
    if x != x or x >= 9.2233720368547758e18 or x < -9.2233720368547758e18:
        return 0
    return s32(int(x))


def half(a, b):
    """(a + b) / 2, the cdq; sub; sar 1 idiom."""
    return cdiv(s32(a + b), 2)


def wrap(a):
    """The inlined angle normalisation: while a > pi: a -= 2pi; while a < -pi: a += 2pi."""
    while a > PI:
        a -= TWO_PI
    while a < -PI:
        a += TWO_PI
    return a


def intersects(r, q):
    """XTRect overlap (0x0046AE70 and the inlined copies): r.l < q.r, r.t < q.b, r.r > q.l, r.b > q.t."""
    return r[0] < q[2] and r[1] < q[3] and r[2] > q[0] and r[3] > q[1]


def is_empty(r):
    """0x0048AB00: all four zero."""
    return r[0] == 0 and r[1] == 0 and r[2] == 0 and r[3] == 0


def union(r, q):
    """0x00456060 (no empty test)."""
    return [min(r[0], q[0]), min(r[1], q[1]), max(r[2], q[2]), max(r[3], q[3])]


# ----------------------------------------------------------------------------- state defaults
def init_vars(p):
    """AlpoSprite::AlpoSprite 0x00520110 defaults for the fields used here."""
    v = p.setdefault('vars', {})
    v.setdefault('adj', [-1] * 21 + [50, 0] + [-1] * 14)   # +0x3AC8: -1, then adj[21] = 50 (gravity
    #   percent), adj[22] = 0 at the ctor's end (0x0052055D)
    for k in ('s3BD8', 's3BE0', 's3BE8', 's3BF0', 's3BF8', 's3C00'):
        v.setdefault(k, 0.0)
    v.setdefault('s3C08', [0, 0, 0, 0])
    v.setdefault('s3C18', 1)
    v.setdefault('s3C1C', True)
    v.setdefault('s3C20', [[0, 0, 0, 0] for _ in range(5)])
    v.setdefault('s367C', None)
    v.setdefault('s3680', [0, 0, 0, 0])
    v.setdefault('s3BA0', False)
    v.setdefault('s3BA1', False)
    v.setdefault('s3BA2', False)
    v.setdefault('s3663', True)
    v.setdefault('s3664', False)
    v.setdefault('s3BB4', [0, 0, 0, 0])
    return v


class Services:
    """What DoDefaultPhysics reads outside the sprite.  Override what the caller models.

    playpen      g_ShlGlobals+0x2AC..+0x2B8 (l, t, r, b)
    taskbar      g_ShlGlobals+0x385 byte (playpen bottom - 35 for the physics)
    mouse        g_ShlGlobals+0x2F8/+0x2FC/+0x300/+0x304 (cursor now / before)
    mouse2       g_ShlGlobals+0x308/+0x30C/+0x310/+0x314 (the cursor 2 and 3 frames back)
    gravity      instance data "gravity" (CDataFile::GetInstData; default 100)
    case         g_Case sprite 0x00643E2C (the toy case) or None
    cursor       g_CursorSprite 0x00643548 or None
    user_grab    AlpoSprite::s_UserGrab target 0x00643204 or None
    others       the area's host list (0x0048B340 with a Match of type 0), this sprite included
    """

    def __init__(self, rng=None, playpen=(0, 0, 1024, 768)):
        self.rng = rng
        self.playpen = tuple(playpen)
        self.taskbar = False
        self.mouse = (0, 0, 0, 0)
        self.mouse2 = (0, 0, 0, 0)
        self.gravity = 100
        self.case = None
        self.cursor = None
        self.user_grab = None
        self.others = []
        self.ledge_list = []        # [(id, [l, t, r, b]), ...] (Area::GetLedgeList 0x00527670)
        self.log = []

    def rand(self):
        return self.rng.rand()

    # area vslots
    def horizon(self, l, r):
        """area vslot 0x70 GetLowestHorizonAt(l, r): Area 0, DownloadArea SurfaceMap."""
        return 0

    def bouncey(self, x, y, d):
        """area vslot 0x7C GetBounceyAt(pt, 100.0): Area 0.0, DownloadArea surface map vslot 8."""
        return 0.0

    def ledges(self):
        return self.ledge_list

    def ledge_rect(self, lid):
        """The rect of a ledge no longer in the list (+0x367C still points at it): none here."""
        return [0, 0, 0, 0]

    # sprite vslots
    def is_before(self, p, q):
        """vslot 0x1B8 GetIsBefore(q, false) 0x00521AD0: p+0x3B98 > q+0x3B98."""
        return p['vars'].get('s3B98', -1) > q['vars'].get('s3B98', -1)

    def dropped(self, p):
        """vslot 0x1D8 GetDropped 0x00520800: not grabbed and +0x3C50 (old grabber) set."""
        return bool(p['vars'].get('dropped', False))

    def levitate_rect(self, q):
        """vslot 0x30 GetLevitateRect (XSprite: = GetDrawRect)."""
        return q['rect']

    def speed(self, q):
        """vslot 0x280 GetSpeed 0x00520CC0: +0x3BD8."""
        return q.get('vars', {}).get('s3BD8', 0.0)

    def adj0(self, q):
        return q.get('vars', {}).get('adj', [-1])[0]

    def foley(self, p, a, b):
        """vslot 0x2AC PlayFoleySound(4, -1) 0x00522EC0 (toy DLLs override it)."""
        self.log.append(('foley', a, b))

    def set_draw_rect(self, p, r):
        """vslot 0x2C AlpoSprite::SetDrawRect 0x005221C0: rect, clears +0x3BB4, SetDirty,
        ClipToPlaypen (vslot 0x20C; PORT: not applied here, the caller does it if modelled)."""
        p['rect'] = list(r)
        p['vars']['s3BB4'] = [0, 0, 0, 0]
        self.log.append(('set_draw_rect', list(r)))


class SurfaceMap:
    """The playscene answers to the area queries (DownloadArea forwards to its SurfaceMap +0x8C8):
    `srf` is tools/area.py read_srf's dict (cellSize +0x14, cols +0x10, map +0x08, horizon
    +0x18).  `pp` is the playpen g_ShlGlobals+0x2AC..+0x2B8 both clamp into."""

    def __init__(self, srf, pp):
        self.srf = srf
        self.pp = tuple(pp)

    def lowest_horizon(self, l, r):
        """SurfaceMap::GetLowestHorizonAt 0x00567770 (via DownloadArea 0x00528AA0): l and r
        clamped into [pp.l, pp.r - 1], the largest horizon over their columns; -1 if none."""
        L, R = self.pp[0], self.pp[2]
        l = R - 1 if max(l, L) >= R else max(l, L)
        r = R - 1 if max(r, L) >= R else max(r, L)
        c = self.srf['cellSize']
        best = -1
        for col in range(cdiv(l, c), cdiv(r, c) + 1):
            best = max(best, self.srf['horizon'][col])
        return best

    def horizon_at(self, x):
        """DownloadArea::GetHorizonAt(pt) 0x00528A30 (area vslot 0x6C): x clamped into
        [pp.l, pp.r] (right edge -> -1), the column's horizon."""
        L, R = self.pp[0], self.pp[2]
        x = min(max(x, L), R)
        if x == R:
            x -= 1
        return self.srf['horizon'][cdiv(x, self.srf['cellSize'])]

    def bouncey(self, x, y, d):
        """SurfaceMap::GetBounceyAt 0x00567640 (vslot 8, via DownloadArea 0x00528B30): the point
        clamped into the playpen (right/bottom edge -> -1), the cell's ESurface: 1 dirt, 2 grass,
        5 carpet -> d * 0.005; 3, 8 -> d * 0.01; else 0.0 (so DoDefaultPhysics bounces 1.0)."""
        L, T, R, B = self.pp
        x = min(max(x, L), R)
        y = min(max(y, T), B)
        if x == R:
            x -= 1
        if y == B:
            y -= 1
        c = self.srf['cellSize']
        k = self.srf['map'][cdiv(y, c) * self.srf['cols'] + cdiv(x, c)]
        return d * BOUNCEY[k] if k in BOUNCEY else 0.0


BOUNCEY = {1: 0.005, 2: 0.005, 5: 0.005, 3: K01, 8: K01}   # jump table 0x0056771C; 0.005 at 0x005A3300


class SceneServices(Services):
    """Services for a playscene (DownloadArea): horizon and bounciness from its surface map."""

    def __init__(self, surface, **kw):
        super().__init__(**kw)
        self.surface = surface

    def horizon(self, l, r):
        return self.surface.lowest_horizon(l, r)

    def bouncey(self, x, y, d):
        return self.surface.bouncey(x, y, d)


def grab_rect(p):
    """vslot 0x22C GetGrabRect 0x00520A60."""
    g = p['vars'].get('s3BB4', [0, 0, 0, 0])
    return list(p['rect']) if is_empty(g) else list(g)


# ----------------------------------------------------------------------------- DoDefaultPhysics
def do_default_physics(p, svc, param=False):
    """AlpoSprite::DoDefaultPhysics(bool) 0x00523C50.  Returns the number of passes (the function
    jumps back to 0x00523CA1 up to a few times)."""
    v = init_vars(p)
    adj = v['adj']
    passes = 0
    while True:                                                   # 0x00523CA1
        passes += 1
        rect = list(p['rect'])
        nr = list(rect)                                           # E+0x14..+0x20
        r0 = list(rect)                                           # E+0x94..+0xA0
        pp = list(svc.playpen)                                    # E+0x64..+0x70
        horizon = svc.horizon(nr[0], nr[2])                       # area vslot 0x70
        # area vslot 0xA4 GetWorldBoundary -> E+0xCC: overwritten at 0x00524BC1 before any use
        keep = (100 - adj[10]) * K01                              # E+0xE4
        floor_y = s32(horizon + adj[0x16])                        # E+0x30
        led = v['s367C']
        if led is not None:
            lr = list(svc_ledge_rect(svc, led))
            sv = v['s3680']
            if lr != sv:
                if lr[2] - lr[0] == sv[2] - sv[0] and lr[3] - lr[1] == sv[3] - sv[1]:
                    # moved ledge (same size): ride along unless the cursor shook it off
                    mx, my, mpx, mpy = svc.mouse
                    qx, qy, qpx, qpy = svc.mouse2
                    dx1, dy1 = s32(qx - qpx), s32(qy - qpy)
                    mag1 = math.sqrt(float(dx1) * dx1 + float(dy1) * dy1)       # E+0x74
                    ang1 = 0.0 if dx1 == 0 and dy1 == 0 else x87.atan2(dy1, dx1)  # E+0x34
                    dx2, dy2 = s32(mx - mpx), s32(my - mpy)
                    mag2 = math.sqrt(float(dx2) * dx2 + float(dy2) * dy2)
                    ang2 = 0.0 if dx2 == 0 and dy2 == 0 else x87.fpatan(float(dy2), float(dx2))
                    vx = x87.cos_mul(ang2, mag2) - x87.cos_mul(ang1, mag1)
                    vy = x87.sin_mul(x87.to_double(ang2), mag2) - x87.sin_mul(ang1, mag1)
                    if math.sqrt(vx * vx + vy * vy) < 20.0:
                        ox, oy = lr[0] - sv[0], lr[1] - sv[1]          # XTRect_Offset 0x00407C40
                        nr = [nr[0] + ox, nr[1] + oy, nr[2] + ox, nr[3] + oy]
                        v['s3680'] = list(lr)
                    else:                                             # 0x00523FB1: thrown off
                        v['s367C'] = None
                        v['s3680'] = [0, 0, 0, 0]
                        v['s3C18'] = 0
                        r = svc.rand()
                        v['s3BD8'] = (r % 2000) * 0.001 + mag1 * 0.6
                        r = svc.rand()
                        v['s3BE0'] = wrap((r % 600) * 0.001 + (ang1 - 0.3))
                        param = True
                else:                                                 # 0x005240A6: resized
                    cx = half(nr[0], nr[2])
                    if cx < lr[0] or cx > lr[2]:
                        v['s367C'] = None
                        v['s3680'] = [0, 0, 0, 0]
                        v['s3BD8'] = 0.0
                        v['s3C18'] = 0
                        v['s3BE0'] = PI * 0.5
                        param = True
                    else:
                        d = s32(lr[3] - sv[3])
                        nr[1] += d
                        nr[3] += d
                        v['s3680'] = list(lr)
        # 0x0052414B
        if floor_y > pp[3] - 4:
            floor_y = pp[3] - 4
        g0 = svc.gravity * K6_5 * K01
        adj21 = adj[0x15]
        adj21d = float(adj21)                                     # E+0x7C
        grav = adj21d * g0 * K002                                 # E+0xC4
        # the other sprites' levitate rects under/over this one -> U (E+0x40)
        U = [0, 0, 0, 0]
        a0 = adj[0]
        if not ((a0 == 4 or a0 == 5) and p is not svc.case):
            for q in svc.others:
                if q is p or q is svc.cursor:
                    continue
                if not svc.is_before(p, q):
                    continue
                if not (svc.speed(q) < 1.0):
                    continue
                qa = svc.adj0(q)
                if (qa == 4 or qa == 5) and q is not svc.case:
                    continue
                if q is svc.user_grab:
                    continue
                lev = svc.levitate_rect(q)
                if not intersects(p['rect'], lev):
                    continue
                lev = list(svc.levitate_rect(q))
                if is_empty(lev):
                    continue
                U = list(lev) if is_empty(U) else union(U, lev)
        # 0x005243B4
        damp = float(adj[0x1A])
        if damp < 0.0:
            damp = 0.0
        damp *= K01                                               # E+0xDC
        bouncey = svc.bouncey(half(nr[0], nr[2]), half(nr[1], nr[3]), 100.0)  # area vslot 0x7C
        if bouncey == 0.0:
            bouncey = 1.0                                         # E+0x74
        if svc.taskbar:
            pp[3] -= 0x23
        v['s3BA2'] = v['s3C18'] in (0, 3)
        if v['s3C1C']:
            v['s3C1C'] = False
            v['s3C08'] = list(p['rect'])
        v['s3BE0'] = wrap(v['s3BE0'])
        if v['s3BA1']:
            v['s3BA1'] = False
            svc.foley(p, 4, -1)                                   # vslot 0x2AC
        if svc.dropped(p) or param:                               # 0x00524562: (re)launch
            v['s3BA1'] = False
            v['s3BE8'] = 0.0
            v['s3BF0'] = 0.0
            v['s3680'] = [0, 0, 0, 0]
            v['s3BF8'] = 0.0
            param = False
            v['s367C'] = None
            v['s3C00'] = 1.0
            v['s3C08'] = list(p['rect'])
            v['s3C20'] = [list(p['rect']) for _ in v['s3C20']]
            if p is svc.case and v['s3BD8'] > 15.0:
                v['s3BD8'] = 15.0
            if adj21 < 50:
                v['s3BD8'] = adj21d * v['s3BD8'] * K002
            own = p['rect']
            over = intersects(U, own) and U[3] > own[3] + 10
            if own[3] < floor_y:                                  # in the air
                done = False
                if v['s3BD8'] < 15.0 and p is not svc.case and over:
                    v['s3C18'] = 3
                    done = True
                if not done:
                    v['s3C18'] = 0
                    if v['s3663'] and v['s3BD8'] < 15.0 and not (p is not svc.case and over):
                        w4 = cdiv(s32(nr[2] - nr[0]), 4)           # 0x0052474E
                        for lid, lr in svc.ledges():
                            if (nr[0] > lr[0] - w4 and nr[2] < lr[2] + w4
                                    and nr[3] < lr[3] + 15 and nr[3] > lr[1] - 27):
                                v['s367C'] = lid
                                v['s3680'] = list(lr)
                                v['s3C18'] = 2
                                break
            elif p is not svc.case and over:                      # 0x005248A6: onto a sprite
                v['s3C00'] = 1.0
                v['s3C18'] = 3
                pr = v['s3C08']
                bh = float(ftol(s32(pr[3] - floor_y) * K_INV27))
                bh = cdiv(s32(U[3] - own[3]), 3) + bh
                v['s3BF8'] = bh
                _place_ground(v, nr, pp, bh)
                _squash_x(v)
            else:
                a = v['s3BE0']
                if 0.0 <= a <= PI:
                    v['s3C18'] = 1
                else:                                             # 0x00524A47: moving up
                    v['s3C00'] = -1.0
                    v['s3C18'] = 0
                    pr = v['s3C08']
                    bh = float(ftol(s32(pr[3] - floor_y) * K_INV27))
                    v['s3BF8'] = bh
                    _place_ground(v, nr, pp, bh)
                    if _squash_x(v) < 2.0:
                        v['s3C18'] = 1
                        v['s3C08'] = list(p['rect'])
        # 0x00524BC1: bounds = playpen +- 100
        B = [pp[0] - 100, pp[1] - 100, pp[2] + 100, pp[3] + 100]
        st = v['s3C18']
        if st == 2:
            _state_ledge(v, nr, keep)
        elif st in (0, 3):
            if _state_thrown(p, v, svc, nr, pp, B, floor_y, U, grav, bouncey, damp):
                continue                                          # jmp 0x00523CA1
        elif st == 1:
            if _state_floor(p, v, svc, nr, r0, B, floor_y, U, keep):
                param = True
                continue
        # 0x005260E9: off-screen rescue
        if not v['s3664']:
            g = grab_rect(p)
            onscreen = g[2] > pp[0] and g[0] < pp[2] and g[1] < pp[3]
            if not onscreen and v['s3BD8'] == 0.0:
                v['s367C'] = None
                v['s3680'] = [0, 0, 0, 0]
                lo_x, hi_x = pp[0] + 150, pp[2] - 150
                lo_y, hi_y = floor_y + 150, pp[3] - 150
                if hi_x <= lo_x:
                    d = cdiv(lo_x - hi_x + 2, 2)
                    lo_x -= d
                    hi_x += d
                if hi_y <= lo_y:
                    d = cdiv(lo_y - hi_y + 2, 2)
                    lo_y -= d
                    hi_y += d
                tx = cmod(svc.rand() >> 2, hi_x - lo_x) + lo_x
                ty = cmod(svc.rand() >> 2, hi_y - lo_y) + lo_y
                px, py = half(p['rect'][0], p['rect'][2]), half(p['rect'][1], p['rect'][3])
                v['s3BE0'] = -x87.atan2(float(py - ty), float(s32(tx - px)))
                sp = (1.0 - keep) * 70.0 + 2.0
                v['s3BD8'] = 0.0 if sp < 0.0 else sp
                if nr[2] < pp[0]:
                    d = pp[0] - nr[2]
                    nr[0] += d
                    nr[2] += d
                if nr[0] > pp[2]:
                    d = pp[2] - nr[0]
                    nr[0] += d
                    nr[2] += d
                if nr[1] > pp[3]:
                    d = pp[3] - nr[1]
                    nr[1] += d
                    nr[3] += d
                v['s3C18'] = 1
        if nr != r0:
            svc.set_draw_rect(p, nr)                              # vslot 0x2C
        return passes


def svc_ledge_rect(svc, lid):
    """The ledge's current rect (Ledge +0xC..+0x18)."""
    for i, r in svc.ledges():
        if i == lid:
            return r
    return svc.ledge_rect(lid)


def _place_ground(v, nr, pp, bh):
    """0x0052491D / 0x00524A84: move the ground rect +0x3C08 so its centre x is the draw rect's
    pulled toward the playpen centre by depth, and lift it by 2.7 * depth."""
    k = bh * K0006
    cx = half(nr[0], nr[2])
    ppcx = half(pp[2], pp[0])
    x = ftol((ppcx * k + cx) / (k + 1.0))
    dy = ftol(bh * KM27)
    pr = v['s3C08']
    dx = s32(x - cdiv(s32(pr[2] - pr[0]), 2) - pr[0])
    v['s3C08'] = [pr[0] + dx, pr[1] + dy, pr[2] + dx, pr[3] + dy]


def _squash_x(v):
    """0x005249CB: the horizontal speed component * 0.4.  Returns the new speed."""
    a, s = v['s3BE0'], v['s3BD8']
    vx = x87.cos_mul(a, s)
    vy = x87.sin_mul(a, s)
    vx = vx * K04
    ns = math.sqrt(vx * vx + vy * vy)
    v['s3BD8'] = ns
    v['s3BE0'] = x87.atan2(vy, vx)
    return ns


def _state_ledge(v, nr, keep):
    """State 2 (0x00525A27): slide along the ledge, bottom = ledge bottom, speed halves."""
    s = v['s3BD8']
    dy = s32(v['s3680'][3] - nr[3])
    dx = ftol(x87.cos_mul(v['s3BE0'], s))
    nr[0] += dx
    nr[1] += dy
    nr[2] += dx
    nr[3] += dy
    s = keep * s * 0.5
    v['s3BD8'] = s
    if s < 1.0:
        v['s3BD8'] = 0.0
        v['s3BF0'] = 0.0
        v['s3BE8'] = 0.0


def _reflect_lr(v, nr, B):
    """Left/right bound reflections shared by states 1 and 0/3: angle = -pi - angle."""
    a = v['s3BE0']
    if nr[2] > B[2]:
        if a >= PI * -0.5:
            h = PI * 0.5
            if a < h:
                a = (h + a) * -1.0
                a = a - PI * 0.5
                v['s3BE0'] = a
    return a


def _reflect_left(v, nr, B):
    a = v['s3BE0']
    if nr[0] < B[0]:
        if a <= PI * -0.5 or not (a < PI * 0.5):
            a = PI * -0.5 - a * 1.0
            a = a - PI * 0.5
            v['s3BE0'] = a


def _state_floor(p, v, svc, nr, r0, B, floor_y, U, keep):
    """State 1 (0x00524C24): slide on the floor plane with friction.  Returns True to restart
    the function with param = true (a resting toy that is over another sprite)."""
    nr[:] = list(p['rect'])
    l, t, r, b = nr
    a = v['s3BE0']
    if b > B[3] and 0.0 <= a <= PI:
        v['s3BE0'] = -a
    _reflect_lr(v, nr, B)
    a = v['s3BE0']
    if t < B[1] and a >= -PI and a <= 0.0:
        v['s3BE0'] = a * -1.0
    _reflect_left(v, nr, B)
    v['s3BE0'] = wrap(v['s3BE0'])
    a = v['s3BE0']
    if t < floor_y and a >= -PI and a <= 0.0:
        v['s3BE0'] = a * -1.0
    a = v['s3BE0']
    if t > floor_y and a < -0.15 and a > 0.15 - PI:
        k1 = x87.sin_mul(a, v['s3BD8'])
        if k1 < 0.0:
            k1 = -k1
        k1 = k1 * K1_700
        q = 13.0 / (float(t) - float(floor_y) + 10.0)
        d = x87.sin_mul(-a, q + k1)
        if PI * -0.5 <= a:
            a = d + a
        else:
            a = a - d
        v['s3BE0'] = a
    v['s3BE0'] = wrap(v['s3BE0'])
    # 0x00524F6E: move with the sub-pixel remainders
    a, s = v['s3BE0'], v['s3BD8']
    vx = x87.cos_mul(a, s)
    vy = x87.sin_mul(a, s)
    ix = ftol(vx)
    fx = (vx - ix) + v['s3BE8']
    v['s3BE8'] = fx
    iy = ftol(vy)
    fy = (vy - iy) + v['s3BF0']
    v['s3BF0'] = fy
    if fx >= 1.0:
        v['s3BE8'] = fx - 1.0
        vx = vx + 1.0
    if v['s3BE8'] <= -1.0:
        v['s3BE8'] = v['s3BE8'] + 1.0
        vx = vx - 1.0
    if fy >= 1.0:
        v['s3BF0'] = fy - 1.0
        vy = vy + 1.0
    if v['s3BF0'] <= -1.0:
        v['s3BF0'] = v['s3BF0'] + 1.0
        vy = vy - 1.0
    dy = ftol(vy)
    dx = ftol(vx)
    nr[:] = [l + dx, t + dy, r + dx, b + dy]
    v['s3C08'] = list(nr)
    if v['s3BD8'] < 1.0:
        v['s3BD8'] = 0.0
        v['s3BF0'] = 0.0
        v['s3BE8'] = 0.0
    s = keep * v['s3BD8']
    v['s3BD8'] = s
    if is_empty(v['s3680']) and s == 0.0 and nr == r0:
        if p['rect'][3] < floor_y:                                # resting in the air
            if p is svc.case:
                v['s3C18'] = 0
            else:
                for lid, lr in svc.ledges():
                    if lr[3] == nr[3]:
                        v['s367C'] = lid
                        v['s3680'] = list(lr)
                        v['s3C18'] = 2
                        break
                else:
                    v['s3C18'] = 0
    # 0x00525298
    if p is svc.case or v['s3BD8'] != 0.0 or nr != r0:
        return False
    own = p['rect']
    if own[3] <= floor_y:
        return False
    if intersects(U, own) and U[3] > own[3] + 10:
        return True
    return False


def _state_thrown(p, v, svc, nr, pp, B, floor_y, U, grav, bouncey, damp):
    """States 0 and 3 (0x005253B2): 3D flight.  Returns True to restart the function."""
    bh = v['s3C00'] + v['s3BF8']
    v['s3BF8'] = bh
    if bh < 0.0:
        v['s3C00'] = v['s3C00'] * -1.0
        v['s3BF8'] = 0.0
    pr = v['s3C08']
    dx = half(pr[2], pr[0]) - half(nr[2], nr[0])
    dy = s32(pr[3] - nr[3])
    nr[:] = [nr[0] + dx, nr[1] + dy, nr[2] + dx, nr[3] + dy]
    bounced = False                                               # E+0x2D (set at 0x00523C79)
    found = False                                                 # E+0x2E
    on_top = False                                                # E+0x2F
    LR = [0, 0, 0, 0]                                             # E+0xB4..+0xC0
    lbot = 0                                                      # ebx
    lid = None                                                    # E+0x60
    if v['s3663']:
        w3 = cdiv(s32(nr[2] - nr[0]), 3)
        for i, lr in svc.ledges():
            if nr[0] > lr[0] - w3 and nr[2] < lr[2] + w3 and nr[3] <= lr[1]:
                LR = [lr[0], lr[1], lr[2], 0]
                lbot = lr[3]
                found = True
                lid = i
                if p['rect'][3] <= lr[1]:
                    on_top = True
                break
    v['s3BE0'] = wrap(v['s3BE0'])
    a = v['s3BE0']
    hit = a >= 0.0 and a <= PI and nr[3] >= floor_y
    if hit:                                                       # 0x0052560D: floor contact
        vy = x87.sin_mul(a, v['s3BD8'])
        v['s3BA1'] = True
        own = p['rect']
        over = intersects(U, own) and U[3] > own[3] + 10
        hard = vy >= 15.0 or vy <= -15.0 or a < 0.0 or a > PI
        if not hard:
            if p is not svc.case and over and v['s3C18'] == 0:    # 0x005256E5: onto a sprite
                v['s3C18'] = 3
                v['s3C08'] = list(p['rect'])
                pr = v['s3C08']
                nr[:] = list(pr)
                bh = float(ftol(s32(pr[3] - floor_y) * K_INV27))
                bh = cdiv(s32(U[3] - own[1]), 4) + bh
                v['s3BF8'] = bh
                _place_ground(v, nr, pp, bh)
                return True
            # 0x00525866: settle on the floor, aim away from the bounce history
            v['s3C18'] = 1
            v['s3C08'] = list(p['rect'])
            pr = v['s3C08']
            hist = v['s3C20']
            j = 0
            while j < 5:
                h = hist[j]
                ddy = s32(half(pr[1], pr[3]) - half(h[1], h[3]))
                ddx = s32(half(pr[2], pr[0]) - half(h[2], h[0]))
                d2 = s32(ddy * ddy + ddx * ddx)
                if round_half_away(math.sqrt(float(d2))) > 25:
                    break
                j += 1
            if j == 5:
                j = 4
            h = hist[j]
            ddy = s32(half(pr[3], pr[1]) - half(h[3], h[1]))
            ddx = s32(half(pr[2], pr[0]) - half(h[2], h[0]))
            ang = x87.fpatan(float(ddy), float(ddx))
            v['s3BE0'] = x87.to_double(ang)
            c = x87.cos_mul(ang, K07)
            if c < 0.0:
                c = -c
            s = (c + K005) * v['s3BD8']
            v['s3BD8'] = s
            if s < 2.0:
                v['s3BD8'] = 2.0
            return True
        # 0x00525AC1: bounce off the floor unless over another sprite
        if p is svc.case or not over:
            v['s3BE0'] = -v['s3BE0']
            bounced = True
            v['s3BA0'] = True
    # 0x00525B2E: flight
    v['s3BE0'] = wrap(v['s3BE0'])
    _reflect_lr(v, nr, B)
    _reflect_left(v, nr, B)
    a, s = v['s3BE0'], v['s3BD8']
    vx = x87.cos_mul(a, s)
    vy = x87.sin_mul(a, s) * K097 + grav
    if bounced:
        vy = vy * bouncey * damp
    v['s3BD8'] = math.sqrt(vy * vy + vx * vx)
    v['s3BE0'] = wrap(x87.atan2(vy, vx))
    a, s = v['s3BE0'], v['s3BD8']
    dy = ftol(x87.sin_mul(a, s))
    dx = ftol(x87.cos_mul(a, s))
    pr = v['s3C08']
    pr = [pr[0] + dx, pr[1] + dy, pr[2] + dx, pr[3] + dy]
    if v['s3C18'] == 0 and pr[3] >= floor_y:
        d = s32(floor_y - pr[3] + 1)
        pr[1] += d
        pr[3] += d
    v['s3C08'] = pr
    off = s32(half(pr[2], pr[0]) - half(pp[2], pp[0]))
    off = s32(off * ftol(v['s3BF8']))
    off = cdiv(off, 450)                                          # E+0x50
    dx = s32(half(pr[2], pr[0]) - half(nr[0], nr[2]))
    dy = s32(pr[3] - nr[3])
    nr[:] = [nr[0] + dx, nr[1] + dy, nr[2] + dx, nr[3] + dy]
    ey = ftol(v['s3BF8'] * K27)
    ex = ftol(off * K27)
    nr[:] = [nr[0] + ex, nr[1] + ey, nr[2] + ex, nr[3] + ey]
    if bounced:
        v['s3C20'] = [list(nr)] + [list(h) for h in v['s3C20'][:4]]
    if not found:
        return False
    if p is not svc.case:
        own = p['rect']
        if intersects(U, own) and U[3] > own[3] + 10:
            return False
    if not on_top or nr[3] < LR[1]:
        return False
    cx = half(nr[2], nr[0])
    if cx <= LR[0] or cx >= LR[2]:
        return False
    # 0x00525FD9: land on the ledge
    v['s3BE0'] = v['s3BE0'] * -1.0
    v['s3BD8'] = v['s3BD8'] * K07
    if lbot - LR[1] < 4:
        lbot = LR[1] + 4
    r = svc.rand()
    v['s3BA0'] = True
    h4 = cdiv(s32(lbot - LR[1]), 4)
    v['s3BA1'] = True
    dy = s32(lbot - cmod(r >> 2, h4) - nr[3])
    nr[1] += dy
    nr[3] += dy
    if v['s3BD8'] < 12.0:
        v['s3C18'] = 2
        v['s3C08'] = list(nr)
        v['s3BF8'] = 0.0
        v['s3C00'] = 0.0
        v['s3680'] = [LR[0], LR[1], LR[2], lbot]
        v['s367C'] = lid
    return False


def round_half_away(x):
    """RoundHalfAway 0x00430D00: x > 0: _ftol(x) + (x - _ftol(x) >= 0.5); x < 0: _ftol(x) -
    (_ftol(x) - x >= 0.5); else (0, NaN) 0."""
    if x > 0.0:
        i = ftol(x)
        return i if (x - i) < 0.5 else s32(i + 1)
    if x < 0.0:
        i = ftol(x)
        return i if (i - x) < 0.5 else s32(i - 1)
    return 0


# ----------------------------------------------------------------------------- Do2DPhysics
def area_2d(run):
    """AlpoSprite::DoPhysics 0x005235E0 -> the current area's vslot 0xAC: the areas of the exe (tools/exeareas.py)
    call Do2DPhysics (vslot 0x2C8), every other DoDefaultPhysics(false) (0x2C4)."""
    u = getattr(run, 'user', None)
    return u is not None and u.physics_2d


def do_2d_physics(p, svc):
    """AlpoSprite::Do2DPhysics 0x00523600 (vslot 0x2C8): the playpen / screensaver / fullscreen
    areas.  Flat bouncing inside the playpen (no gravity, no floor, no ledges): reflect off the
    four playpen edges (PlayFoleySound(4, -1) per edge hit while moving), friction adj[10],
    sub-pixel move, SetDrawRect if moved."""
    v = init_vars(p)
    nr = list(p['rect'])                                          # E+0x28
    r0 = list(p['rect'])                                          # E+0x38
    pp = svc.playpen                                              # edi, ebp, ebx, E+0x54
    keep = (100 - v['adj'][10]) * K01                             # E+0x20
    if svc.dropped(p):
        v['s3BE8'] = 0.0
        v['s3BF0'] = 0.0
    v['s3BE0'] = wrap(v['s3BE0'])
    a, s = v['s3BE0'], v['s3BD8']
    vx = x87.cos_mul(a, s)
    vy = x87.sin_mul(a, s)
    if nr[0] < pp[0] and (a <= PI * -0.5 or not (a < PI * 0.5)):
        vx = vx * -1.0
        if v['s3BD8'] > 0.0:
            svc.foley(p, 4, -1)
    if nr[2] > pp[2] and not (a < PI * -0.5) and a < PI * 0.5:
        vx = vx * -1.0
        if v['s3BD8'] > 0.0:
            svc.foley(p, 4, -1)
    if nr[1] < pp[1] and not (a < -PI) and not (a > 0.0):
        vy = vy * -1.0
        if v['s3BD8'] > 0.0:
            svc.foley(p, 4, -1)
    if nr[3] > pp[3] and not (a < 0.0) and not (a > PI):
        vy = vy * -1.0
        if v['s3BD8'] > 0.0:
            svc.foley(p, 4, -1)
    v['s3BE0'] = x87.atan2(vy, vx)
    s = math.sqrt(vy * vy + vx * vx) * keep
    v['s3BD8'] = s
    if s < 1.0:
        v['s3BD8'] = 0.0
    v['s3BE0'] = wrap(v['s3BE0'])
    a, s = v['s3BE0'], v['s3BD8']
    mx = x87.cos_mul(a, s)                                          # E+0x48
    my = x87.sin_mul(a, s)
    iy = ftol(my)
    ix = ftol(mx)
    nr = [nr[0] + ix, nr[1] + iy, nr[2] + ix, nr[3] + iy]
    fx = (mx - ix) + v['s3BE8']
    v['s3BE8'] = fx
    fy = (my - iy) + v['s3BF0']
    v['s3BF0'] = fy
    if fx >= 1.0:
        v['s3BE8'] = fx - 1.0
        nr[0] += 1
        nr[2] += 1
    if v['s3BE8'] <= -1.0:
        v['s3BE8'] = v['s3BE8'] + 1.0
        nr[0] -= 1
        nr[2] -= 1
    if fy >= 1.0:
        v['s3BF0'] = fy - 1.0
        nr[1] += 1
        nr[3] += 1
    if v['s3BF0'] <= -1.0:
        v['s3BF0'] = v['s3BF0'] + 1.0
        nr[1] -= 1
        nr[3] -= 1
    if nr != r0:
        svc.set_draw_rect(p, nr)                                  # vslot 0x2C
