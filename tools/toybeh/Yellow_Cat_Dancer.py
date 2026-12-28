"""Yellow Cat Dancer (Toyz/Yellow Cat Dancer.toy, DANC_Y1 / PPOM_Y1; the Toy Closet's): mirror
faithful/toybeh/Yellow_Cat_Dancer.js.

Two classes of the exe, the DLL's own subclasses only fill in the numbers:
  class 0 Sprite_Danc_Y1 (Sprite_Danc, ctor 0x00576250): the stick, a Host (EOpen 3) of the pom-pom, which it
    swings on a string: +0x3C70 the pom-pom, +0x3C78 / 80 its place, +0x3C88 its heading, +0x3C90 its speed,
    +0x3C98 the damping 0.9, +0x3CA0 / A8 the point it is pulled to, +0x3CB0 the phase, +0x3CB8 / BC where the
    string starts, from the middle of the stick's rect (-1, -15).
  class 1 Sprite_PPom_Y1 (Sprite_PPom, ctor 0x00576010): the pom-pom; +0x3C70 used.
LoadToyz / SaveToyz are empty: the pom-pom is not saved, the stick makes a new one.
Sprite_PPom's own RunClicksGrabbed / RunClicksDropped (vslots 0x2F0 / 0x2F4, no arguments) have no caller.
rand() draws: the ctor 1; InitToyExtraCode(first) 6, the pom-pom's 7; the pom-pom's frames used up 1 (and its
foley 1); foley 1: one each.
"""
import math
import struct

import x87
from scenebeh._engine import cdiv, cmod, get_draw_point
from toybeh import _foley as F
from toybeh._grab import GrabToy, get_dropped, get_grabbing, toy_run_clicks_dropped, toy_run_clicks_grabbed
from toybeh._toy import Toy
from toybeh._toy_host import ToyHost, beh_of, delete_child, init_host
from toybeh.Red_Boomerang import set_draw_point
from toybeh.White_Pillow import init_adj


def f32(x):
    return struct.unpack('<f', struct.pack('<f', x))[0]


PI, TWO_PI = math.pi, 2 * math.pi   # 0x006444B8, 0x006444C8
UP = 90                             # the pom-pom's middle place, above the stick's draw point
K_PHASE = 0.21                      # 0x005A7068
K_PULL_X, K_PULL_Y = 60.0, 10.0     # 0x005A7060, 0x00599198
K_FAR_X, K_FAR_Y = 120.0, 40.0      # 0x005A7058, 0x005A7050
K_STOP = 0.75                       # 0x0059A850
K_THIRD = f32(1 / 3)                # 0x005A7048
K_STILL = 0.25                      # 0x005A7040
K_THROW = 30.0                      # 0x005A6978 c_Alpo_MinThrowSpeed
STRING = 0xF4

ADJ = [(2, 0xB), (6, 4), (7, 8), (8, 0x37, 11), (9, 0x2D, 11), (10, 0x1B, 5), (0x13, 0x23, 11), (0x1A, 0xF, 11),
       (0x1B, 0x5A, 11)]
POM_ADJ = [(2, 0xC), (4, 0x64), (6, 5), (7, 0xA), (8, 5, 11), (9, 5, 11), (10, 0x1D, 5), (0x13, 0x23, 11),
           (0x17, 0x37, 11), (0x1A, 0x4B, 11), (0x1B, 0x5A, 11)]


def polar(x, y):
    """fpatan(y, x), 0.0 for (0, 0)."""
    return 0.0 if x == 0.0 and y == 0.0 else x87.atan2(y, x)


class PomPom(GrabToy):
    @staticmethod
    def name_of(index):
        return 'Pom-Pom'

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update(name='Pom-Pom', clipable=False, used=True)

    def init_resources(self, run, t):
        """InitToyResources 0x10001120: PPOM_Y1, +0x1A = 0; no away strip."""
        t['strip'] = run.toy_strip(t['toy'], 'PPOM_Y1')
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001200."""
        if first:
            init_adj(self, run, t, POM_ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001330."""
        if kind == 1:
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 3))
        else:
            F.play_foley_sound(run, t, kind, flavor)

    def set_used(self, run, t, who=None):
        """Sprite_PPom::SetUsed 0x00576240."""
        t['vars']['used'] = True

    def update(self, run, t):
        """Sprite_PPom::RunUpdate 0x005761A0."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if t['player'].empty() and v['used']:
            t['player'].push_group('UsedA')
            if cmod(run.rand() >> 2, 5) == 0:
                self.foley(run, t, 1, -1)
            v['used'] = False
        v['f3666'] = False
        run.update_filmstrip_and_rect(t)


class T(ToyHost):

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 'grab_curs': 5, 's3C70': None,
                          's3C78': 0.0, 's3C80': 0.0, 's3C88': PI * -0.5, 's3C90': 0.0, 's3C98': 0.9, 's3CA0': 0.0,
                          's3CA8': 0.0, 's3CB0': float(cmod(run.rand() >> 2, 20)), 's3CB8': [-1, -15]})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001390."""
        if first:
            init_adj(self, run, t, ADJ)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x005764C0: InitHost(3, 0, 0), the pom-pom (vslot 0x2F4 0x100016F0: DLLNew of
        class 1; InitToy(1, NULL)), MoveAlpoInside(it, NULL)."""
        init_host(run, t, 3, lambda mode, refill: self.real_fill_once(run, t, mode, refill))
        q = t['vars']['s3C70'] = self.new_child(run, t, 1)
        self.host_add(run, t, q)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100014B0."""
        if kind == 1:
            self.surface_contact_sound(run, t)
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 3) + 3)
        else:
            F.play_foley_sound(run, t, kind, flavor)

    # -- the user, the hosts -----------------------------------------------------------------
    def run_clicks_grabbed(self, run, t, group):
        """0x00576B70: ToySprite's, PushEventToAllPetz(2, the pom-pom, the grabber, 0)."""
        toy_run_clicks_grabbed(run, self, t, group)
        run.event(t['vars']['s3C70'], 'petEventFrom', 2, t['vars'].get('s3C40'))

    def run_clicks_dropped(self, run, t, dropped, resting):
        """0x00576BA0: ToySprite's, event 3 (slower than 30.0) or 5 for the pom-pom."""
        toy_run_clicks_dropped(run, self, t, dropped, resting)
        v = t['vars']
        run.event(v['s3C70'], 'petEventFrom', 3 if v['s3BD8'] < K_THROW else 5, v.get('f3C50'))

    def add_in_host_extra(self, run, t, host_open):
        """AddInHostExtraCode 0x00576C10: ToySprite's; let go into the case -> event 1 for the pom-pom;
        its own EOpen 3 only in a host with 3, else 0: on the case's shelf or in a box the pom-pom rests."""
        Toy.add_in_host_extra(self, run, t, host_open)
        v = t['vars']
        if v.get('f3C50') is not None and v.get('add_host') == 'case':
            run.event(v['s3C70'], 'petEventFrom', 1, v['f3C50'])
        if 'eopen' in v:                                     # Host +8: InitHost was called
            v['eopen'] = 3 if host_open == 3 else 0

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x00576CC0: ToySprite's; out of an AlpoSprite (not an Area): grabbed from the
        case -> event 0 for the pom-pom; that host's EOpen not 3 -> the pom-pom 90 above the stick.  Its own
        EOpen 3."""
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)
        v = t['vars']
        h = v.get('rem_host')
        q = v['s3C70']
        if h == 'case' and v.get('s3C40') is not None:
            run.event(q, 'petEventFrom', 0, v['s3C40'])
        if h in ('case', 'closet') or v.get('rem_eopen', 3) != 3:      # EOpen 2 and 0
            if q is not None:
                x, y = get_draw_point(t)
                v['s3C78'], v['s3C80'] = float(x), float(y - UP)
                self.move_pom(run, t)
        if 'eopen' in v:
            v['eopen'] = 3

    def set_should_i_be_deleted(self, run, t):
        """0x00576DF0: the pom-pom's first."""
        q = t['vars']['s3C70']
        if q is not None:
            delete_child(run, q)
        super().set_should_i_be_deleted(run, t)

    # -- RunUpdate ---------------------------------------------------------------------------
    def move_pom(self, run, t):
        """The pom-pom's SetDrawPoint(+0x3C78, +0x3C80) (_ftol): its SetDirty goes to its host, the stick."""
        v = t['vars']
        q = v['s3C70']
        set_draw_point(run, q, math.trunc(v['s3C78']), math.trunc(v['s3C80']))
        if q['vars'].get('host_toy') is t:
            self.child_set_dirty(run, t, q)

    def let_go(self, run, t):
        """0x005768C2: whoever holds the stick (+0x3320) lets go: a pet's DetachSprites(-1, 0x29A) (vslot 0x3A4),
        else EndControlSprite (vslot 0x104)."""
        h = t['vars'].get('s3320')
        if not isinstance(h, dict):
            return
        if h.get('mouse_obj') is not None:
            h['mouse_obj'].detach_sprites()
            return
        br = getattr(h.get('pet'), 'brain', None)
        if br is not None:
            br.detach_sprites(-1, 0x29A)

    def update(self, run, t):
        """Sprite_Danc::RunUpdate 0x00576510: AlpoSprite::RunUpdate (Host::RunUpdate: the pom-pom's first); the
        swing; UpdateFilmstripAndRect.  C = the point 90 above the stick.
          The pom-pom in somebody's hand: the phase += 0.21 (wrapped at PI).  The stick's own moving should do it
            too, but the code compares GetDrawPoint with itself.  [ORIG-BUG OB-173]
          The pull goes to C + (60 cos, 10 sin) of the phase.  Held: its place is its draw point, its speed 0; just
          let go: its speed and heading (the throw).  It moves on.
          Outside the ellipse (120, 40) about C, in its direction: held, the stick comes after it (AddVelocity of
            the excess, SetDrawPoint; its holder lets go); the speed x 0.75, the place on the ellipse.
          The speed + a third of the way to the pull, x the damping 0.9; slower than 0.25: 0, else the pom-pom's
            SetDrawPoint, SetUsed(NULL), the stick's SetDirty(1).
          SetDirty(both rects' union, 0)."""
        for q in reversed(list(self.hosted(t))):             # Host::RunUpdate 0x0053D1B0
            if q is not None and t['vars']['eopen'] == 3:
                beh_of(run, q).update(run, q)
        self.alpo_run_update(run, t)
        if t['vars']['s3C70'] is not None:
            self.swing(run, t)
        run.update_filmstrip_and_rect(t)

    def swing(self, run, t):
        import hold
        v = t['vars']
        q = v['s3C70']
        if get_grabbing(q) is not None:
            v['s3CB0'] += K_PHASE
            while v['s3CB0'] > PI:
                v['s3CB0'] -= TWO_PI
        x, y = get_draw_point(t)
        cx, cy = float(x), float(y - UP)
        v['s3CA0'] = x87.cos_mul(v['s3CB0'], K_PULL_X) + cx
        v['s3CA8'] = x87.sin_mul(v['s3CB0'], K_PULL_Y) + cy
        if get_grabbing(q) is not None:
            x, y = get_draw_point(q)
            v['s3C78'], v['s3C80'] = float(x), float(y)
            v['s3C90'] = v['s3C88'] = 0.0
        if get_dropped(q):
            v['s3C90'] = q['vars']['s3BD8']
            v['s3C88'] = q['vars']['s3BE0']
        s, h = v['s3C90'], v['s3C88']
        v['s3C78'] += x87.cos_mul(h, s)
        v['s3C80'] += x87.sin_mul(h, s)
        dx, dy = v['s3C78'] - cx, v['s3C80'] - cy
        a80 = 0.0 if dx == 0.0 and dy == 0.0 else x87.fpatan(dy, dx)
        a = x87.to_double(a80)
        ca, sa = x87.fcos(a80), x87.fsin(a)               # 0x005767AA: the cosine of the unrounded angle
        ex, ey = x87.mul(ca, K_FAR_X), x87.mul(sa, K_FAR_Y)
        ca, sa = x87.to_double(ca), x87.to_double(sa)     # from here on the stored ones
        far = math.sqrt(ey * ey + ex * ex)
        dist = math.sqrt(dy * dy + dx * dx)
        if dist > far:
            if get_grabbing(q) is not None:
                self.pulled(run, t, dist - far, a)
                cx += ca * (dist - far)
                cy += sa * (dist - far)
                set_draw_point(run, t, math.trunc(cx), math.trunc(cy) + UP)
                if v.get('host_pet') is not None:
                    hold.hosted_set_dirty(run, t, True)
                self.let_go(run, t)
            v['s3C90'] *= K_STOP
            cx += ca * far
            cy += sa * far
            v['s3C78'], v['s3C80'] = cx, cy
        s, h = v['s3C90'], v['s3C88']
        vx, vy = x87.cos_mul(h, s), x87.sin_mul(h, s)
        dx, dy = v['s3CA0'] - v['s3C78'], v['s3CA8'] - v['s3C80']
        a = polar(dx, dy)
        k = math.sqrt(f32(dy * dy + dx * dx)) * K_THIRD
        nx, ny = x87.cos_mul(a, k) + vx, x87.sin_mul(a, k) + vy
        v['s3C90'] = math.sqrt(ny * ny + nx * nx) * v['s3C98']
        v['s3C88'] = 0.0 if nx == 0.0 and ny == 0.0 else polar(f32(nx), f32(ny))
        if v['s3C90'] < K_STILL:
            v['s3C90'] = 0.0
        else:
            self.move_pom(run, t)
            beh_of(run, q).set_used(run, q, None)
            hold.hosted_set_dirty(run, t, True)              # its own host's when a pet holds it
        r, p = t['rect'], q['rect']
        hold.set_dirty_rect(run, v.get('host_pet') or t, [min(r[0], p[0]), min(r[1], p[1]), max(r[2], p[2]),
                                                          max(r[3], p[3])], False)

    @staticmethod
    def pulled(run, t, over, a):
        """AddVelocity(over, a) (vslot 0x2A0) on the stick."""
        import importlib
        importlib.import_module('toybeh.Auto-Rolling_Ball').add_velocity(t, over, a)

    # -- drawing -------------------------------------------------------------------------------
    def draw_items(self, run, t):
        """Sprite_Danc::Draw 0x00576E20: the stick; the string, XDrawCurveHack 0x0043E2F0 in colour 0xF4 from
        the lower of its two ends (the same height: the stick's end one lower); the pom-pom's DrawStacked."""
        v = t['vars']
        r, q = t['rect'], v['s3C70']
        out = [(t['strip'], t['frame'], r[0], r[1])]
        if q is None:
            return out
        a = (cdiv(r[0] + r[2], 2) + v['s3CB8'][0], cdiv(r[1] + r[3], 2) + v['s3CB8'][1])
        b = (math.trunc(v['s3C78']), math.trunc(v['s3C80']))
        if a[1] == b[1]:
            a = (a[0], a[1] + 1)
        out.append(('curve', a, b, STRING) if a[1] >= b[1] else ('curve', b, a, STRING))
        return out + self.draw_stacked(run, q)


CLASSES = {1: PomPom}

FIXTURES = [
    # the stick shaken; the pom-pom pulled about, further than the string goes: the stick comes along; thrown; the
    # stick thrown, and pulled off the floor by its pom-pom
    {'name': 'Family Room: Yellow Cat Dancer, the pom-pom swung, pulled and thrown', 'scene': 'Family_Room', 'seed': 5,
     'product': 2, 'ticks': 210, 'place': [['Yellow Cat Dancer', [420, 600]]],
     'mouse': {'20': [['press', 420, 610]], '24': [['move', 470, 570]], '28': [['move', 430, 590]],
               '32': [['move', 520, 560]], '38': [['release', 520, 560]], '110': [['press', 575, 480]], '114': [['move', 620, 470]],
               '118': [['move', 800, 480]], '122': [['move', 860, 560]], '126': [['move', 700, 640]],
               '130': [['move', 640, 610]], '131': [['release', 600, 590]]}},
]
