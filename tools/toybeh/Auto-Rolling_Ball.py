"""Auto-Rolling Ball.toy (Ball_A1; the case shelf's slot 6 for Catz; Catz CD).  Mirror:
faithful/toybeh/Auto-Rolling_Ball.js.

A 3D toy: the DLL class derives from the exe's ToySprite3D (its ctor 0x10001120 calls
ToySprite3D::ToySprite3D 0x00568270; main vtable 0x10004540, Host vtable 0x1000450C;
tools/toybeh/_toy_sprite3d.py) and rolls by itself.  Its overrides:
  ctor 0x10001120: +0x365C / D / E, +0x3660, +0x366A = 1, the grab cursor +0x366C = 5, +0x3C70 /
    +0x3C74 = 0 (the mouth / hand balls: none), the heading +0x3BE0 = (double)((rand() >> 2) % 6
    - 3) [1 draw], the doubles +0x3CB0 (the minimum speed) / +0x3CB8 (the heading drift) = 0, the
    rotation matrix +0x3CC0 = identity, +0x3D08 / +0x3D0C / +0x3D10 = 0, byte +0x3D14 = 0.
  +0x2E8 InitToyExtraCode 0x10001370: InitToyLnzAndScp("Ball_A1", 0x3D24, NULL) (vslot 0x31C;
    the LNZ seed draw, the clock reseed, 151 + GetRestingZ(1)), then `first` -> ADJ (10 rand()).
  +0x1A0 RunClicksDropped 0x10001900: ToySprite3D::RunClicksDropped 0x00568B20; the speed
    +0x3BD8 == 0.0 -> heading = (rand() >> 2) % 6 - 3 [draw]; +0x3CB0 = +0x3CB8 = 0.0, +0x3D10 = 0.
  +0x20C ClipToPlaypen 0x10001970: see clip_override.
  +0x2B4 GetFreeBallToAttachTo 0x10001AA0: both out-params 0.
  +0x2C0 DoPhysics 0x10001AC0: see do_physics.
  +0x320..+0x334 GetGrabbed* / GetResting* thunks to ToySprite3D's (GetRestingZ: 1 draw).
  +0x338 0x10002040 (a DLL virtual, the slot Sprite_Tugs calls GetHoldPoint): see bump.
  +0x33C 0x10002560 (a DLL virtual): see pet_goal.
  Host +8 RunUpdate 0x10001500: see update (ToySprite3D::RunUpdate is not called).
rand() at creation: 1 (ctor) + 1 (the LNZ seed) + clock reseed + 151 + 1 (InitToyLnzAndScp) + 10
(`first`).
The roll (update, roll_ballz): the rotation matrix +0x3CC0 (XRotation, 3 x 3 doubles, rows) =
AxisRotate(axis (-sin, 0, -cos)(heading), speed * 0.05) * itself, read back as the tilt /
rotation / roll fudgers' values (XRotation::ConvertTo 0x004501C0: Euler order 0x14).
The matrix code is checked against the original's under Unicorn (tools/emu_tests.py toy3d);
sin / cos / atan2 as the x87 does them, tools/x87.py.
"""
import math
import struct

import x87
from ballz_pose import xround

import goalmanager as GM
import locomote as LM
import spritesearch as SS
import toyphys as TP
from scenebeh._engine import get_draw_point, smooth_polar_offset
from toybeh import _foley as F
from toybeh._toy import Toy
from toybeh._toy_sprite3d import ToySprite3D, grabbing, normalize_angle, CURSOR
from toybeh.White_Pillow import init_adj

# the ball put on the Family Room floor (harness: Host::InitFillToyz): it rolls by itself, its ballz
# turned by roll_ballz (the fudgers set from the rotation matrix), off the hearth and back
FIXTURES = [{'scene': 'Family_Room', 'name': 'rolling by itself', 'ticks': 150, 'seed': 3, 'product': 1,
             'place': [['Auto-Rolling Ball', [300, 380]]]}]

ADJ = [(2, 1), (6, 3), (7, 9), (8, 40, 11), (9, 40, 11), (10, 28, 5), (0x13, 50, 11), (0x17, 20, 11),
       (0x19, 90, 11), (0x1A, 90, 11), (0x1B, 90, 11), (0x20, 30, 11), (0x23, 90, 11), (0x24, 100)]

PI = math.pi                  # 0x10006618 (static init from 0x100044A0)
HALF_PI = math.pi / 2         # 0x10006608 (0x100044A8)
TWO_PI = 2.0 * math.pi        # 0x10006628 (0x100044B0)
K_ZERO = 0.0                  # 0x10004890
K_SLOW = 2.0                  # 0x10004898
K_FAST = 5.0                  # 0x100048A0
K_ROT = 0.05                  # 0x100048A8 (the rotation per unit of speed)
K_AXIS_EPS = 0.0001           # 0x005992F0 (AxisRotate, Euler)
ANGLE256 = 256.0 / 6.283185307179586   # g_Angle256PerRad 0x0063D740 (0x00450E80: 256.0 / 2pi)
ORTHO_C = (1.0, -0.5, 0.375, -0.3125, 0.2734375)   # XRotation::Orthogonalize's series
K_BUMP = 10.0                 # 0x100048B0
K_HALF = 0.5                  # 0x100048B8
K_FLIP = -1.0                 # 0x100048C0
K_PCT = 0.01                  # 0x100048C8
K_100 = 100.0                 # 0x100048D0
K_DRIFT = 0.025               # 0x100048E0 (- at 0x100048D8)
K_ACCEL = 0.1                 # 0x100048E8
K_MIN_MAX = 8.0               # 0x100044B8
K_DRIFT_MAX = 0.2             # 0x100044C0
K_DAMP = 0.7                  # 0x100048F0
K_ONE = 1.0                   # 0x10004900
K_NUDGE = 8.0                 # 0x10004908
K_ANGLE0 = 0.0                # float 0x100048F8
GOAL_NUDGED = 0x42
GOAL_SPRAYED = 0x5D
UA_SPRAYED = 0x1FE            # the Sprayed goal's a28 (UAction)
NO_ANGLE = 0x7FFF


def f32(x):
    """A double through a float (fst dword)."""
    return struct.unpack('<f', struct.pack('<f', x))[0]


def wrap_pi(a):
    """The heading kept in [-PI, PI] (0x10001CB4.. / 0x10001FC7..): while > PI -= 2PI, then while
    < -PI += 2PI."""
    if a > PI:
        while True:
            a -= TWO_PI
            if not a > PI:
                break
    if -PI > a:
        while True:
            a += TWO_PI
            if not a < -PI:
                break
    return a


def set_velocity_d(t, x, y):
    """AlpoSprite::SetVelocity(XTPoint<double>) 0x00522C10 (vslot 0x298): speed = sqrt(x*x + y*y),
    heading = x == y == 0.0 -> 0.0f [0x00598318] else atan2((float)y, x) (fpatan; the y goes
    through a float, fst dword 0x00522C1B); the +0x3BE8 / +0x3BF0 remainders 0."""
    v = t['vars']
    v['s3BD8'] = math.sqrt(x * x + y * y)
    v['s3BE0'] = 0.0 if x == 0.0 and y == 0.0 else x87.atan2(f32(y), x)
    v['s3BE8'] = 0.0
    v['s3BF0'] = 0.0


def add_velocity(t, mag, ang):
    """AlpoSprite::AddVelocity(double, double) 0x00522DC0 (vslot 0x2A0): SetVelocity((cos(heading)
    * speed + cos(ang) * mag, sin(heading) * speed + sin(ang) * mag)) (vslot 0x298).  PORT: a DLL
    override of vslot 0x298 on the bumped toy is not looked for."""
    v = t['vars']
    h, s = v['s3BE0'], v['s3BD8']
    x = x87.cos_mul(h, s)
    x = x87.cos_mul(ang, mag) + x
    y = x87.sin_mul(ang, mag) + x87.sin_mul(h, s)
    set_velocity_d(t, x, y)


def identity():
    return [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]


def axis_rotate(axis, angle):
    """AxisRotate::AxisRotate(axis, angle) 0x00450980 + AsRotation 0x00450BF0 (XRotation::XRotation
    0x0044FD40): len = sqrt(x*x + y*y + z*z); len < 0.0001 or |angle| < 0.0001 -> the identity;
    else the axis / len and the rotation matrix of angle about it."""
    x, y, z = axis
    ln = math.sqrt(x * x + y * y + z * z)
    if ln < K_AXIS_EPS or abs(angle) < K_AXIS_EPS:
        return identity()
    inv = 1.0 / ln
    x, y, z = inv * x, inv * y, inv * z
    s = x87.sin(angle)
    c = x87.fcos(angle)                              # stays on the FPU stack, unrounded
    t = x87.add((-c[0], c[1]), 1.0)
    return [[x87.add(c, x * x * t), s * z + y * x * t, z * x * t - s * y],
            [y * x * t - s * z, x87.add(c, y * y * t), s * x + y * z * t],
            [s * y + z * x * t, y * z * t - s * x, x87.add(c, z * z * t)]]


def mul_am(a, m):
    """0x100015CC..: P = A * M (P[i][j] = sum_k A[i][k] M[k][j]), summed as the DLL does."""
    out = []
    for i in range(3):
        ai = a[i]
        out.append([(m[0][0] * ai[0] + m[1][0] * ai[1]) + m[2][0] * ai[2],
                    (ai[2] * m[2][1] + ai[0] * m[0][1]) + m[1][1] * ai[1],
                    (ai[0] * m[0][2] + m[1][2] * ai[1]) + m[2][2] * ai[2]])
    return out


def _sum3(terms, last):
    """terms[0..2] summed with terms[last] added after the other two (the x87 code's order)."""
    a, b = (terms[k] for k in range(3) if k != last)
    return (a + b) + terms[last]


TT_LAST = ((1, 0, 0), (0, 1, 0), (2, 2, 1))      # the k added last per element, 0x004510B0
MUL_LAST = ((1, 1, 0), (0, 1, 0), (1, 0, 1))     # and 0x00450F90


def transpose_times(m, a):
    """XRotation::TransposeTimes(a, out) const 0x004510B0: out = m^T * a."""
    return [[_sum3([m[k][i] * a[k][j] for k in range(3)], TT_LAST[i][j]) for j in range(3)] for i in range(3)]


def mat_mul(a, b):
    """XRotation::operator* 0x00450F90 (a * b)."""
    return [[_sum3([a[i][k] * b[k][j] for k in range(3)], MUL_LAST[i][j]) for j in range(3)] for i in range(3)]


def orthogonalize(m, n):
    """XRotation::Orthogonalize(n) 0x0044FE70: X = m^T m - I; S = sum_{k < min(n, 5)} c_k X^k
    (ORTHO_C: the series of (I + X)^(-1/2)); m = m * S."""
    x = transpose_times(m, m)
    for i in range(3):
        x[i][i] -= 1.0
    s = identity()
    p = identity()
    for k in range(1, min(n, 5)):
        p = mat_mul(p, x)
        c = ORTHO_C[k]
        s = [[s[i][j] + p[i][j] * c for j in range(3)] for i in range(3)]
    return mat_mul(m, s)


def _round_angle(v):
    """XRotation::ConvertTo's rounding (half away from zero), 128 -> -128 (a signed byte)."""
    i = xround(v * ANGLE256)
    return -0x80 if i > 0x7F else i


def convert_to(m):
    """XRotation::ConvertTo(XPointRot3_16 &) 0x004501C0: Euler(order 0x14) 0x004505C0 (the table
    0x0061DCA8: i 0, j 2, k 1; not bit 8: cy = sqrt(M00^2 + M02^2), cy > 0.0001 -> (atan2(M21,
    M11), atan2(-M01, cy), atan2(M02, M00)), else (atan2(-M12, M22), atan2(-M01, cy), 0); bit 4:
    all negated; bit 0x10: the first and third swapped) -> (+6, +7, +8) = (round(e3), -round(e1),
    round(e2)): the tilt, rotation and roll the ball's update puts in its fudgers."""
    cy = math.sqrt(m[0][0] * m[0][0] + m[0][2] * m[0][2])
    if K_AXIS_EPS < cy:
        e1 = x87.atan2(m[2][1], m[1][1])
        e2 = x87.atan2(-m[0][1], cy)
        e3 = x87.atan2(m[0][2], m[0][0])
    else:
        e1 = x87.atan2(-m[1][2], m[2][2])
        e2 = x87.atan2(-m[0][1], cy)
        e3 = 0.0
    e1, e2, e3 = -e1, -e2, -e3
    e1, e3 = e3, e1
    r7 = -xround(e1 * ANGLE256)
    return _round_angle(e3), (-0x80 if r7 > 0x7F else r7), _round_angle(e2)


def _brain(sp):
    p = sp.get('pet') if isinstance(sp, dict) else None
    return getattr(p, 'brain', None)


class T(ToySprite3D):
    LNZ = 'Ball_A1'
    GRAB_CURS = 5           # +0x366C: the DLL ctor 0x100011EA
    MOUTH_BALL = 0          # +0x3C70 = 0 (0x100011F4)
    HAND_BALL = 0           # +0x3C74 = 0

    def __init__(self, run, t):
        """ctor 0x10001120 (after ToySprite3D's)."""
        super().__init__(run, t)
        v = t['vars']
        v.update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 'saveable': True})
        v['s3BE0'] = float((run.rand() >> 2) % 6 - 3)      # 0x10001200 [draw]
        v['s3CB0'] = 0.0
        v['s3CB8'] = 0.0
        v['m3CC0'] = identity()                            # XRotation +0x3CC0
        v['s3D08'] = 0
        v['s3D0C'] = 0
        v['s3D10'] = 0
        v['s3D14'] = False

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001370: InitToyLnzAndScp("Ball_A1") (vslot 0x31C), then ADJ when
        `first` (10 rand())."""
        self.init_lnz_and_scp(run, t)
        if first:
            init_adj(self, run, t, ADJ)

    # -- the cursor
    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001900."""
        ToySprite3D.run_clicks_dropped(self, run, t, dropped, resting)
        v = t['vars']
        if v['s3BD8'] == K_ZERO:
            v['s3BE0'] = float((run.rand() >> 2) % 6 - 3)   # 0x10001928 [draw]
        v['s3CB0'] = 0.0
        v['s3CB8'] = 0.0
        v['s3D10'] = 0

    def get_free_ball_to_attach_to(self, run, t, attach3d, other):
        """GetFreeBallToAttachTo 0x10001AA0 (vslot 0x2B4): both out-params 0."""
        return 0, 0

    def clip_override(self, run, t):
        """ClipToPlaypen 0x10001970 (vslot 0x20C; toybeh/_foley.clip_to_playpen calls it): byte
        +0x3665 (GetClipable, ctor 1) set -> q = the draw rect shrunk by 5 (0x10002C30 with -5,
        -5); against the playpen g_ShlGlobals+0x2AC..+0x2B8, each test on q as it was: q.r > R ->
        the rect moves left by q.r - R; q.b > B -> up; q.l < L -> right; q.t < T -> down; moved ->
        SetDrawRect (vslot 0x2C: its own ClipToPlaypen comes back here and finds it inside).  No
        host test (a pet holding it does not stop it)."""
        v = t['vars']
        if not v.get('clipable', True):
            return
        L, T_, R, B = run.playpen
        r = list(t['rect'])
        q = [r[0] + 5, r[1] + 5, r[2] - 5, r[3] - 5]
        moved = False
        if q[2] > R:
            d = R - q[2]
            r[0] += d
            r[2] += d
            moved = True
        if q[3] > B:
            d = B - q[3]
            r[1] += d
            r[3] += d
            moved = True
        if q[0] < L:
            d = L - q[0]
            r[0] += d
            r[2] += d
            moved = True
        if q[1] < T_:
            d = T_ - q[1]
            r[1] += d
            r[3] += d
            moved = True
        if moved:
            F.set_draw_rect(run, t, r)

    # -- per tick
    def update(self, run, t):
        """Host +8 RunUpdate 0x10001500:
          AlpoSprite::RunUpdate 0x005217F0 (DoPhysics: do_physics);
          not grabbed (GetGrabbing, vslot 0x220): roll_ballz; the rolling sound timer +0x3D10:
            set -> down by 1; else speed > 5.0 -> 10 ticks and sound 1, > 2.0 -> 12 and sound 0,
            != 0.0 -> 14 and sound 2 (PlaySoundIndex(n, 0, 100, 0, 0), vslot 0x2A8, unless
            +0x3320), == 0.0 -> nothing; then, on each of these four ways,
            +0x3CC0.Orthogonalize(2) (0x1000184E);
          always: the timer +0x3D0C set -> down by 1; else = (rand() >> 2) % 10 + 10 [draw], the
            bump (vslot 0x338), then speed > 2.0 and percentChance(10) [draw, only then] ->
            PushEventToAllPetz(0x14, this, g_CursorSprite, 0);
          bytes +0x384 / +0x214 / +0x2CC = 0, PopScriptOnHoldPoint 0x00459D60, FixRects(0)
          (vslot 0x1B0: AlpoSprite's, empty).  No UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if grabbing(t) is None:
            self.roll_ballz(run, t)
            if v['s3D10']:
                v['s3D10'] -= 1
            else:
                s = v['s3BD8']
                snd = None
                if s > K_FAST:
                    v['s3D10'], snd = 10, 1
                elif s > K_SLOW:
                    v['s3D10'], snd = 12, 0
                elif s != K_ZERO:
                    v['s3D10'], snd = 14, 2
                if snd is not None and not v.get('s3320'):
                    F.play_sound_index(run, t, snd, False, 100, 0, 0)
                v['m3CC0'] = orthogonalize(v['m3CC0'], 2)            # 0x1000184E
        if v['s3D0C']:
            v['s3D0C'] -= 1
        else:
            v['s3D0C'] = (run.rand() >> 2) % 10 + 10                # 0x1000186B [draw]
            self.bump(run, t)
            if v['s3BD8'] > K_SLOW and run.percent_chance(10):       # vslot 0x2BC [draw]
                run.event(t, 'petEventFrom', 0x14, CURSOR)
        t['ballz'].clear_aim_offs()                                 # 0x100018C8
        self.pop_script_on_hold_point(run, t)
        self.fix_rects(run, t, False)

    def roll_ballz(self, run, t):
        """0x10001538..0x10001776: A = AxisRotate((-sin h, 0.0, -cos h), speed * 0.05) (h the
        heading +0x3BE0, the speed +0x3BD8); +0x3CC0 = A * +0x3CC0; ConvertTo; the counter +0x3D08
        set -> down by 1, else = 50 and Orthogonalize(2) (after the ConvertTo); SetFudgerNow of
        the tilt +0x350, the rotation +0x1E0 and the roll +0x298 from ConvertTo's +6 / +7 / +8."""
        v = t['vars']
        h = v['s3BE0']
        a = axis_rotate((-x87.sin(h), 0.0, -x87.cos(h)), v['s3BD8'] * K_ROT)
        m = v['m3CC0'] = mul_am(a, v['m3CC0'])
        tilt, rot, roll = convert_to(m)
        if v['s3D08']:
            v['s3D08'] -= 1
        else:
            v['s3D08'] = 50
            v['m3CC0'] = orthogonalize(m, 2)
        b = t['ballz']
        b.set_fudger_now(2, tilt)                 # +0x350
        b.set_fudger_now(0, rot)                  # +0x1E0
        b.set_fudger_now(1, roll)                 # +0x298

    def do_physics(self, run, t):
        """DoPhysics 0x10001AC0 (vslot 0x2C0, from AlpoSprite::RunUpdate):
          the playpen L / R / B (g_ShlGlobals+0x2AC / +0x2B4 / +0x2B8) and H = the area's
          GetSmoothHorizonAt(draw point) (g_Oberon+0x10 vslot 0x74) stand for its box;
          GetDropped (vslot 0x1D8) -> +0x3D14 = 0, then 1 unless the draw point is inside [L, R) x
            [H, B) and the speed <= 0.0;
          +0x3D14 set: the speed == 0.0 and the draw rect's bottom > H clears it; still set ->
            AlpoSprite::DoPhysics 0x005235E0 (the default physics) and return.
          Else it rolls: +0x3CB0 += 0.1; (rand() >> 2) & 1 [draw] -> +0x3CB8 += 0.025, else
            -0.025; +0x3CB0 = min(+0x3CB0, 8.0); +0x3CB8 = min(+0x3CB8, 0.2), <= -0.2 -> -0.2;
            speed = (100 - adj[10]) * speed * 0.01; below +0x3CB0 -> heading += +0x3CB8 and speed
            = +0x3CB0; the heading wrapped into [-PI, PI]; SmoothPolarOffset(speed, heading)
            (vslot 0x2CC); g = the grab rect (vslot 0x22C) shrunk by 5, h0 = the heading;
            g.l < L and the heading not within [-PI/2, PI/2] -> heading = PI - heading, dx = L -
              g.l; g.r > R and -PI/2 < heading < PI/2 -> heading = PI - heading, dx += R - g.r;
            g.t < H and -PI < heading < 0 -> heading *= -1, dy = H - g.t; g.b > B and 0 < heading
              < PI -> heading *= -1, dy += B - g.b (dy reset to 0 by each x bounce, as the code
              does: never anything but 0 there);
            SetDrawRect(the draw rect + (dx, dy)) (vslot 0x2C);
            the heading changed -> +0x3CB0 = +0x3CB8 = 0, speed = adj[0x1A] * speed * 0.01,
              heading += ((rand() >> 2) % 100) * 0.01 - 0.5 [draw], SetBounced(1) (vslot 0x1E0),
              speed > 10.0 -> PushEventToAllPetz(6, this, g_CursorSprite, this),
              PlayFoleySound(4, -1) (vslot 0x2AC);
            the heading wrapped again."""
        v = t['vars']
        L, _, R, B = run.playpen
        H = F.smooth_horizon_at(run)
        if run.toy_services(self).dropped(t):                         # vslot 0x1D8
            v['s3D14'] = False
            x, y = get_draw_point(t)
            if not (L <= x < R and H <= y < B and not v['s3BD8'] > K_ZERO):
                v['s3D14'] = True
        if v['s3D14']:
            if v['s3BD8'] == K_ZERO and t['rect'][3] > H:
                v['s3D14'] = False
            if v['s3D14']:
                Toy.do_physics(self, run, t)                         # AlpoSprite::DoPhysics
                return
        v['s3CB0'] = v['s3CB0'] + K_ACCEL
        v['s3CB8'] = (K_DRIFT if (run.rand() >> 2) & 1 else -K_DRIFT) + v['s3CB8']   # [draw]
        if not v['s3CB0'] < K_MIN_MAX:
            v['s3CB0'] = K_MIN_MAX
        if not v['s3CB8'] < K_DRIFT_MAX:
            v['s3CB8'] = K_DRIFT_MAX
        if v['s3CB8'] <= -K_DRIFT_MAX:
            v['s3CB8'] = -K_DRIFT_MAX
        a = self.get_adj(t, 10)
        s = (K_100 - float(a)) * v['s3BD8'] * K_PCT
        v['s3BD8'] = s
        if s < v['s3CB0']:
            v['s3BE0'] = v['s3BE0'] + v['s3CB8']
            v['s3BD8'] = v['s3CB0']
        v['s3BE0'] = wrap_pi(v['s3BE0'])
        smooth_polar_offset(t, v['s3BD8'], v['s3BE0'])            # vslot 0x2CC
        g = TP.grab_rect(t)                                         # GetGrabRect (vslot 0x22C)
        h0 = v['s3BE0']
        gl, gt, gR, gb = g[0] + 5, g[1] + 5, g[2] - 5, g[3] - 5
        dx = dy = 0
        if gl < L:
            h = v['s3BE0']
            if h > HALF_PI or -HALF_PI > h:
                v['s3BE0'] = PI - h
                dx = L - gl
                dy = 0
        if gR > R:
            h = v['s3BE0']
            if -HALF_PI < h and h < HALF_PI:
                v['s3BE0'] = PI - h
                dx += R - gR
                dy = 0
        if gt < H:
            h = v['s3BE0']
            if -PI < h and h < K_ZERO:
                v['s3BE0'] = h * K_FLIP
                dy = H - gt
        if gb > B:
            h = v['s3BE0']
            if h > K_ZERO and h < PI:
                v['s3BE0'] = h * K_FLIP
                dy += B - gb
        r = t['rect']
        F.set_draw_rect(run, t, [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])   # vslot 0x2C
        if h0 != v['s3BE0']:
            v['s3CB0'] = 0.0
            v['s3CB8'] = 0.0
            v['s3BD8'] = float(self.get_adj(t, 0x1A)) * v['s3BD8'] * K_PCT
            v['s3BE0'] = float((run.rand() >> 2) % 100) * K_PCT - K_HALF + v['s3BE0']   # [draw]
            v['s3BA0'] = True                                       # SetBounced(1) (vslot 0x1E0)
            if v['s3BD8'] > K_BUMP:
                run.event(t, 'petEventFrom', 6, CURSOR)             # exclude = this: not a pet
            self.foley(run, t, 4, -1)
        v['s3BE0'] = wrap_pi(v['s3BE0'])

    def bump(self, run, t):
        """0x10002040 (vslot 0x338): what the ball runs into.  Grabbed (vslot 0x220) -> nothing.
        Else r = the draw rect shrunk by 20 (0x10002C30 with -20, -20; l/r and t/b swapped when
        crossed); the area's sprites (0x10002CE0: Host::GetHostList with Match(0), flags 0; a
        second list of its pets, PetzMatch 0x10002E70, is made and not used), in list order, but
        this one, whose draw rect overlaps r (r.l < q.r, r.t < q.b, r.r > q.l, r.b > q.t):
          a pet (vslot 0x10): AreWeAsleep (vslot 0x314) -> pet_goal(q, 0x5D) (vslot 0x33C); else
            percentChance(20) [draw] and the speed > 0.0: a = q's PtToPtAngle(its draw point,
            this one's) (vslot 0x380; 0x7FFF -> 0), |NormalizeAngleFunc(q's GetSpriteRotation1(q)
            (vslot 0x378) - a)| > 75 (it does not face the ball) and not g_ShlGlobals+0x2B (the
            screen saver) -> pet_goal(q, speed > 8.0 ? 0x42 Nudged : 0x5D Sprayed);
          a toy (vslot 0x20) with adj[8] < 100 that nobody holds (GetSpriteHoldingThis 0x005267C0
            NULL): GetRooted (vslot 0x264) -> q SetUsed(this) (vslot 0x278); else
            percentChance(50) [draw] -> q SetUsed(this) and PushEventToAllPetz(0x14, this,
            g_CursorSprite, 0); k = (rand() >> 2) & 1 [draw] ? 1.0 : 0.5; q AddVelocity(k *
            speed, heading) (vslot 0x2A0); then both: the heading = atan2(this.y - q.y, this.x -
            q.x) of the draw points (0.0f when they are the same), the speed and +0x3CB0 * 0.7,
            PlayFoleySound(1, -1).
        PORT: a pet without a brain is never asleep and is given no goal; the area list order is
        the port's run.area order."""
        if grabbing(t) is not None:
            return
        v = t['vars']
        dr = t['rect']
        r = [dr[0] + 20, dr[1] + 20, dr[2] - 20, dr[3] - 20]
        if r[0] > r[2]:
            r[0], r[2] = r[2], r[0]
        if r[1] > r[3]:
            r[1], r[3] = r[3], r[1]
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
        for q in lst:
            if q is t:
                continue
            qr = q['rect']
            if not (r[0] < qr[2] and r[1] < qr[3] and r[2] > qr[0] and r[3] > qr[1]):
                continue
            if SS.is_pet(q):
                br = _brain(q)
                if br is not None and br.are_we_asleep():
                    self.pet_goal(run, t, q, GOAL_SPRAYED)
                    continue
                if not run.percent_chance(20) or not v['s3BD8'] > K_ZERO:
                    continue
                p = get_draw_point(t)
                pq = get_draw_point(q)
                a = LM.pt_to_pt_angle(pq, p)
                if a == NO_ANGLE:
                    a = 0
                rot = br.get_sprite_rotation1() if br is not None else \
                    q['pet'].vm.nbs.get('heading', 0)
                d = normalize_angle(rot - a)
                if abs(d) <= 0x4B:
                    continue
                shl = getattr(run, 'shl', None) or (getattr(br, 'shl', None) if br is not None else None)
                if shl is not None and getattr(shl, 'b2B', False):
                    continue
                self.pet_goal(run, t, q, GOAL_NUDGED if v['s3BD8'] > K_NUDGE else GOAL_SPRAYED)
            elif SS.is_toy(q):
                if not SS.get_adj(q, 8) < 100 or self._held(run, q):
                    continue
                qb = run.beh.get(q['id'])
                if qb is None:
                    continue
                if self._rooted(run, q, qb):
                    qb.set_used(run, q, t)
                else:
                    if run.percent_chance(50):
                        qb.set_used(run, q, t)
                        run.event(t, 'petEventFrom', 0x14, CURSOR)
                    k = K_ONE if (run.rand() >> 2) & 1 else K_HALF        # [draw]
                    add_velocity(q, k * v['s3BD8'], v['s3BE0'])
                x, y = get_draw_point(t)
                qx, qy = get_draw_point(q)
                dy, dx = y - qy, x - qx
                v['s3BE0'] = K_ANGLE0 if dy == 0 and dx == 0 else x87.atan2(float(dy), float(dx))
                v['s3BD8'] = v['s3BD8'] * K_DAMP
                v['s3CB0'] = v['s3CB0'] * K_DAMP
                self.foley(run, t, 1, -1)

    def _held(self, run, q):
        """GetSpriteHoldingThis 0x005267C0 != NULL: the cursor's grab, or a pet of the area whose
        control sprite is q (spritesearch.get_sprite_holding_this, without a brain)."""
        if q['vars'].get('s3C40') == CURSOR:
            return True
        pets = []
        SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(SS.M_ALL), 0, run)
        return any(SS.control_sprite(p) is q for p in pets)

    def _rooted(self, run, q, qb):
        """GetRooted (vslot 0x264): AlpoSprite 0x00520C50 false; Sprite_Seed's override."""
        f = getattr(qb, 'get_rooted', None)
        return bool(f(run, q)) if f is not None else False

    def pet_goal(self, run, t, pet, goal):
        """0x10002560 (vslot 0x33C)(pet, goal): pet+0x3E10 clear, its GoalManager (+0x3D54) +0x20
        (processing) set and its first goal's priority (+0x14 -> +0x38) <= 0x62: goal 0x5D ->
        AddGoal(GoalToken(0x5D Sprayed, 100, this, g_EmptySprite, 0x1FE, 0, -1)) (GM vslot 0x10),
        then the pet's DetachSprites(-1, 0x29A) (vslot 0x3A4); goal 0x42 -> AddGoal(GoalToken(0x42
        Nudged, 100, this, this, -1, -1, -1)); other goals nothing.  PORT: a pet without a brain
        logs 'ballGoal'."""
        br = _brain(pet)
        if br is None:
            run.event(t, 'ballGoal', pet['id'], goal)
            return
        if br.f3E10 or not br.gm.processing or br.gm.goals[0].priority > 0x62:
            return
        if goal == GOAL_SPRAYED:
            br.gm.add_goal(GM.GoalToken(GOAL_SPRAYED, 100, t, GM.EMPTY_SPRITE, UA_SPRAYED, 0, -1))
            br.detach_sprites(-1, 0x29A)
        elif goal == GOAL_NUDGED:
            br.gm.add_goal(GM.GoalToken(GOAL_NUDGED, 100, t, t, -1, -1, -1))
