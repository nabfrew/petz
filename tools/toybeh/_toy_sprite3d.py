"""ToySprite3D, the exe's ballz ("3D") toy class (mirror: faithful/toybeh/_toy_sprite3d.js).

Used by Bone, Fish Bone, Milk Bottle, Stick, Driftwood, Tug Toy and the Auto-Rolling Ball here
(also the digging dirt tools/digsprites.py, the 3D clothes tools/clothes.py ClotMore).  These toys
are ScriptSprites drawn as ballz like the pets: \\PtzFiles\\<name>\\<name>.lnz + the BHD/BDT
animation (res/Petz_4_Rez/LNZ/BONE.lnz, BHD/BONE.bhd, SCP/BONE.scp; the DLL's own for Fish Bone,
Driftwood, the Auto-Rolling Ball): the body is tools/toyballz.py's (the scene dict's t['ballz']).

  ctor 0x00568270: +0x3C70 / +0x3C74 the mouth / hand ball (-1), byte +0x3C78 (0: the toy is put
    in the pet's mouth when the cursor holds it too; 1: stretched between the two), +0x3C7C 1000
    (AlignToPoints' max stretch), the aim triples +0x3C80.. (12, 0, 0: PreTilt +0x1F58),
    +0x3C8C.. (0, 0, -0x40: PreRotation +0x1DE8), +0x3C98.. (0x40, 0, 0: PreRoll +0x1EA0) indexed
    by +0x3CAC + 1 (RunUpdateTugging the first, AlignToPet +0x3CAC 0 / 1 the others), +0x3CA8
    NULL (the pet at the other end: a pet suckling the Milk Bottle, tools/goalinfant.py), +0x3CAC
    1 (AttachSprite: 1 when held at the pet's MapFromUBall(0x14), else 0; 2 / 3 from the suckling
    and tugging states).  Subclass ctors: Sprite_Bone 0x005712D0 (+0x3C70 2, +0x3C74 4),
    Sprite_Stic 0x00580D20 (0, 6), Sprite_Tugs 0x00582C30 (0xD, 0x10, +0x3C78 1, +0x3C7C 100,
    +0x3C80 -0x40, +0x3C94 0x40, +0x3C98 0), Sprite_Milk 0x0057A5A0 (3, 1, +0x3C78 1, the grab
    cursor +0x366C 5), the Auto-Rolling Ball's 0x100011F4 (0, 0).
  InitToyResources 0x00568550 (vslot 0x2E4): only <base>_Away.flm (+0x3C68), Sounds_<base>.txt
    (XSoundInit) and BEvent_<base>.txt; NO main filmstrip (+0x3C2C stays NULL: the ctor drops the
    one SceneRun.make_toy loaded).
  InitToyLnzAndScp(name, 0x3CBC, NULL) 0x005686A0 (vslot 0x31C; the DLL's InitToyExtraCode calls
    it first, whatever `first`): tools/toyballz.py (1 draw for the LNZ seed, the clock reseed, 150
    + 1 draws on the clock's stream), then SetXYZRotation(GetRestingX(1), GetRestingY(1),
    GetRestingZ(1), 1) (the calls 0x00568891: Z first, then Y, then X) and PopScript.
  RunUpdate 0x005688F0 (Host +8): see update; Draw 0x0056A0C0 = ScriptSprite::Draw (ballz:
    t['pet_draw'], held by a pet: tools/hold.py draw_stacked).

GetGrabbedX/Y/Z (vslots 0x320..0x328, no argument) and GetRestingX/Y/Z(bool) (0x32C..0x334):
  ToySprite3D 0x005683D0 / 0x005683E0 / 0x005683F0: 0, 0, 0; 0x00568400 / 0x00568410: 0, 0;
    GetRestingZ 0x00568420: (rand() >> 2) % 17 - 8 (1 draw, whatever the bool).
  Sprite_Bone (Bone, Fish Bone; vtable 0x005A4620): grabbed = ToySprite3D's; GetRestingX
    0x005713B0 / GetRestingY 0x00571410: b -> 0; else bone_angle (2 draws); GetRestingZ
    0x00571470: 1 draw, as ToySprite3D's.
  Sprite_Stic (Stick, Driftwood; 0x005ABE18): GetGrabbedX / Y 0x00580E00 / 0x00580E10 0,
    GetGrabbedZ 0x00580E20 -0x60; GetRestingX 0x00580E30 / GetRestingY 0x00580EA0: b ->
    (rand() >> 2) % 17 - 8 (1 draw), else bone_angle (2 draws); GetRestingZ 0x00580F10: 1 draw.
  Sprite_Tugs (Tug Toy; 0x005ACFC8): all 0 (0x00582D80..0x00582DC0) but GetRestingZ 0x00582DD0:
    1 draw.  The Auto-Rolling Ball's DLL thunks all six back to ToySprite3D's.
  Sprite_Milk (0x005A9070): GetGrabbedZ 0x0057A6B0 = 0x40, GetRestingZ 0x0057A6C0 = GetGrabbedZ
    (no draw), the rest ToySprite3D's.

GetFreeBallToAttachTo(attach3d, other, &ball, &angle) (vslot 0x2B4; AttachSprite 0x0052FFC2 and
TugOfWarWithSprite1 pass the pet's own +0x3CBC / +0x3CC0, `other` the other pet's +0x3CBC or -1):
AlpoSprite's writes nothing; Sprite_Bone 0x005714D0, Sprite_Stic 0x00580FF0, Sprite_Tugs
0x00582EB0, Sprite_Milk 0x0057A780, the Auto-Rolling Ball 0x10001AA0: FREE_BALL below.  The pet
then holds the toy at that ball of the toy (SetControlSprite: the toy's +0x3310), which is the
toy's GetHoldPoint (ScriptSprite::GetHoldPoint 0x00459CD0: XBallz::GetBallOffset of +0x3310;
tools/toybeh/Flowers.py script_hold_point).

The cursor or a pet holding one: run_clicks_grabbed, run_clicks_dropped, run_update_tugging
(Sprite_Tugs / Sprite_Milk RunUpdate only), align_to_pet (vslot 0x2F4, from the holding pet's
RunUpdate: tools/petsensors.py run_sensors_tail).
"""
import math

import fdlibm  # noqa: E402  PORT: fdlibm (= V8 Math) instead of the x87 fpatan / fsqrt
import spritesearch as SS
from ballz_pose import COS, xround
import banner as BN
from toybeh._toy import Toy
from toybeh import _foley as F

SCRIPT_RAND_N = 150
CURSOR = SS.CURSOR
K_SLOW = 30.0                   # 0x005A3328
TWO_PI = 6.283185307179586      # 0x00644080 (from 0x005A3320)
F_ROLL, F_TILT = 1, 2           # +0x298, +0x350
F_PREROT, F_PREROLL, F_PRETILT = 39, 40, 41   # +0x1DE8, +0x1EA0, +0x1F58
NO_AIM = -0x81                  # AlignToyPoints: "keep the default"


def grabbing(t):
    """GetGrabbing (vslot 0x220) 0x00520A50: +0x3C40 (the cursor, or a pet: AttachSprite's
    SetGrabbing)."""
    return t['vars'].get('s3C40')


def r17(run):
    """(rand() >> 2) % 17 - 8 (GetRestingZ 0x00568420 and its copies)."""
    return (run.rand() >> 2) % 17 - 8


def normalize_angle(a):
    """NormalizeAngleFunc 0x0046BC80: wrap a 256-per-turn angle into [-128, 128]."""
    if a < -0x80:
        a += ((0x7F - a) & 0xFFFFFFFF) >> 8 << 8
    if a > 0x80:
        a -= ((a + 0x7F) & 0xFFFFFFFF) >> 8 << 8
    return a


def bone_angle(run):
    """Sprite_Bone::GetRestingX 0x005713BF.. (false): r = rand() >> 2; r odd -> (rand() >> 2) % 17
    - 8, even -> NormalizeAngleFunc((rand() >> 2) % 17 + 0x78): lying either way up (2 draws)."""
    if (run.rand() >> 2) & 1:
        return r17(run)
    return normalize_angle((run.rand() >> 2) % 17 + 0x78)


def angle256(y, x):
    """The inline fpatan(y, x) * 256.0 (0x005977F0) / 2pi (0x00644080), rounded half away."""
    return xround(fdlibm.atan2(float(y), float(x)) * 256.0 / TWO_PI)


def ftol_sqrt(n):
    """_ftol(fsqrt(fild n)): the integer part of the root."""
    return int(math.sqrt(float(n)))


def cos5(a):
    """theCosTable[a] / 5 (imul 0x66666667, sar 1: C division)."""
    c = COS[a]
    return int(c / 5)


def cursor_point(run):
    """g_ShlGlobals+0x2F8 / +0x2FC: this frame's cursor."""
    x, y = run.chist[0]
    return x, y


def pet_ball_point(pet, uball):
    """pet->XBallz::GetBallOffset(pet's next BallState +0x31B8, its GetDrawRect, its
    MapFromUBall(uball) (vslot 0xE8))."""
    from petsprite import get_ball_point
    p = pet['pet']
    return get_ball_point(p.xb, p.vm.nbs, p.s['rect'], p.map_from_uball(uball))


def align_struct(a0, a1, a12, a13, ball_a=-1, ball_b=-1, aims=(NO_AIM, NO_AIM, NO_AIM), mx=-1):
    """The on-stack AlignToyPoints the callers fill: bytes +0 / +1 (stretch / shrink allowed),
    +4 / +8 the two balls (-1: the toy's +0x3C70 / +0x3C74), bytes +0xC / +0xD (the placement),
    +0x10 / +0x14 / +0x18 the PreRotation / PreRoll / PreTilt aims (-0x81: +0x3C8C / +0x3C98 /
    +0x3C80), +0x1C the max stretch (-1: +0x3C7C)."""
    return {'a0': a0, 'a1': a1, 'ball_a': ball_a, 'ball_b': ball_b, 'a12': a12, 'a13': a13,
            'aims': aims, 'max': mx}


class ToySprite3D(Toy):
    LNZ = None          # the name the DLL passes to InitToyLnzAndScp
    # ctor fields (see the module docstring)
    MOUTH_BALL = -1     # +0x3C70
    HAND_BALL = -1      # +0x3C74
    STRETCH = 0         # +0x3C78
    MAX_STRETCH = 1000  # +0x3C7C
    AIMS_1F58 = (12, 0, 0)        # +0x3C80 / +0x3C84 / +0x3C88 (PreTilt)
    AIMS_1DE8 = (0, 0, -0x40)     # +0x3C8C / +0x3C90 / +0x3C94 (PreRotation)
    AIMS_1EA0 = (0x40, 0, 0)      # +0x3C98 / +0x3C9C / +0x3CA0 (PreRoll)
    FREE_BALL = None    # GetFreeBallToAttachTo: AlpoSprite's (nothing written)

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['s3CA8'] = None
        v['s3CAC'] = 1
        v.setdefault('s3310', -1)                  # ScriptSprite ctor 0x00456972
        t['strip'] = None                          # InitToyResources: no main filmstrip
        t['player'] = None

    def body(self, t):
        """The ballz body (tools/toyballz.py), built by init_lnz_and_scp."""
        return t['ballz']

    # -- GetGrabbed* / GetResting* (vslots 0x320..0x334): ToySprite3D's
    def get_grabbed_x(self, run, t):
        return 0

    def get_grabbed_y(self, run, t):
        return 0

    def get_grabbed_z(self, run, t):
        return 0

    def get_resting_x(self, run, t, b):
        return 0

    def get_resting_y(self, run, t, b):
        return 0

    def get_resting_z(self, run, t, b):
        """ToySprite3D::GetRestingZ 0x00568420: 1 draw."""
        return r17(run)

    def resting(self, run, t, b):
        """GetRestingX(b), GetRestingY(b), GetRestingZ(b) as SetXYZRotation's arguments: the calls
        Z, Y, X in that order (the argument pushes)."""
        z = self.get_resting_z(run, t, b)
        y = self.get_resting_y(run, t, b)
        x = self.get_resting_x(run, t, b)
        return x, y, z

    def set_resting(self, run, t, b, now):
        """SetXYZRotation(GetRestingX(b), GetRestingY(b), GetRestingZ(b), now) (vslot 0x110)."""
        x, y, z = self.resting(run, t, b)
        self.body(t).set_xyz_rotation(x, y, z, now)

    def aim(self, t, f1F58=None, f1DE8=None, f1EA0=None):
        """Fudger::SetAimTarget 0x00444020 on +0x1F58 (PreTilt) / +0x1DE8 (PreRotation) / +0x1EA0
        (PreRoll)."""
        b = self.body(t)
        for i, a in ((F_PRETILT, f1F58), (F_PREROT, f1DE8), (F_PREROLL, f1EA0)):
            if a is not None:
                b.aim(i, a)

    def drift_roll(self, run, t):
        """r1 = rand(), r2 = rand(); the roll fudger +0x298 SetDriftTarget(((r2>>2) % 16 + 16) *
        (r1>>2 odd ? 1 : -1)) (RunUpdate, RunClicksDropped)."""
        r1 = run.rand() >> 2
        r2 = run.rand() >> 2
        self.body(t).drift(F_ROLL, (r2 % 16 + 16) * (1 if r1 % 2 else -1))

    def init_lnz_and_scp(self, run, t):
        """ToySprite3D::InitToyLnzAndScp 0x005686A0 (see the module docstring)."""
        import scene as S
        self.build_body(run, t, self.LNZ, S.toy_dir(t['toy']))

    def build_body(self, run, t, name, toy_dir=None):
        """InitToyLnzAndScp's work for the LNZ `name` (Sprite_Dirt's varies with the ground)."""
        import toyballz
        self.set_adj(t, 5, 100)
        toyballz.attach(run, t, name, toy_dir).init(lambda: self.resting(run, t, True))   # 0x00568891

    def pop_script_on_hold_point(self, run, t):
        """ScriptSprite::PopScriptOnHoldPoint 0x00459D60: hp = GetHoldPoint (vslot 0x3C);
        PopScriptLight 0x0045D730 (tools/toyballz.py); GetHoldPoint again: moved -> SetHoldPoint(hp)
        (vslot 0x40, AlpoSprite 0x00522440: the hold point back where it was)."""
        from toybeh.Flowers import hold_point
        from toybeh._grab import set_hold_point
        hp = hold_point(run, t)
        self.body(t).pop_script_light()
        if hold_point(run, t) != hp:
            set_hold_point(run, self, t, hp[0], hp[1])

    def update(self, run, t):
        """ToySprite3D::RunUpdate 0x005688F0:
          AlpoSprite::RunUpdate;
          GetSpeed (vslot 0x280) <= 30.0 (0x005A3328): adj[10] == 3 -> adj[10] = 40,
            SetXYZRotation(GetRestingX/Y/Z(0), 0) (vslot 0x110; Z, Y, X drawn in that order) and the
            three aim fudgers (+0x1F58, +0x1DE8, +0x1EA0) targeted at 0;
          faster and GetBounced (vslot 0x1DC, +0x3BA0) -> adj[10] = 3, drift_roll (2 draws);
          bytes +0x384, +0x214, +0x2CC (the tilt / rotation / roll fudgers' aim offsets) = 0;
          PopScriptOnHoldPoint 0x00459D60; FixRects(0) (vslot 0x1B0, AlpoSprite's: empty).  No
          UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if not v['s3BD8'] > K_SLOW:
            if self.get_adj(t, 10) == 3:
                self.set_adj(t, 10, 40)
                self.set_resting(run, t, False, False)
                self.aim(t, 0, 0, 0)
        elif v['s3BA0']:
            self.set_adj(t, 10, 3)
            self.drift_roll(run, t)
        self.body(t).clear_aim_offs()
        self.pop_script_on_hold_point(run, t)
        self.fix_rects(run, t, False)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """ToySprite3D::RemInHostExtraCode 0x00569F40 (vslot 0x204): the host g_Case / g_TClo /
        g_CClo (vars['rem_host'] 'case' / 'closet') -> SetXYZRotation(GetGrabbedX(), GetGrabbedY(),
        GetGrabbedZ(), 1) (no draws), PopScriptOnHoldPoint, FixRects(0); then ToySprite::
        RemInHostExtraCode 0x00568140 (nothing without a main filmstrip)."""
        if t['vars'].get('rem_host') in ('case', 'closet'):
            x, y, z = self.get_grabbed_x(run, t), self.get_grabbed_y(run, t), self.get_grabbed_z(run, t)
            self.body(t).set_xyz_rotation(x, y, z, True)
            self.pop_script_on_hold_point(run, t)
            self.fix_rects(run, t, False)
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)

    # -- the cursor (vslots 0x19C / 0x1A0, run from AlpoSprite::RunClicks: toybeh/_grab.py)
    def run_clicks_grabbed(self, run, t, group):
        """ToySprite3D::RunClicksGrabbed 0x00568A30: AlpoSprite::RunClicksGrabbed (foley 0, pet
        event 2); +0x3666, a main strip (+0x3C2C: NULL for a ballz toy) and adj[5] == -1 (100
        here) -> the GrabbedA push (never); its first BEvent to BannerAble::s_BEvent; the XTSmartPtr +0x3358 (+0x3364) = GetGrabbing == the cursor ? the cursor
        : NULL (PopScriptLight's UpdateSwing then swings it from the cursor).  No draws but the
        foley's."""
        from toybeh._grab import alpo_run_clicks_grabbed
        alpo_run_clicks_grabbed(run, self, t)
        BN.toy_event(run, t)
        t['vars']['s3364'] = CURSOR if grabbing(t) == CURSOR else None

    def run_clicks_dropped(self, run, t, dropped, resting):
        """ToySprite3D::RunClicksDropped 0x00568B20: AlpoSprite::RunClicksDropped (foley 1 /
        pet events 3 / 5); no main strip -> ClipToPlaypen (vslot 0x20C); +0x3364 set -> the
        XTSmartPtr +0x3358 emptied; +0x3CA8 = NULL; speed (vslot 0x280) > 30.0 -> adj[10] = 3,
        drift_roll (2 draws); else adj[10] = 40, SetXYZRotation(GetRestingX/Y/Z(1), 0) (Z, Y, X),
        the three aims 0."""
        from toybeh._grab import alpo_run_clicks_dropped
        alpo_run_clicks_dropped(run, self, t)
        self.clip(run, t)
        v = t['vars']
        v['s3364'] = None
        v['s3CA8'] = None
        if v['s3BD8'] > K_SLOW:
            self.set_adj(t, 10, 3)
            self.drift_roll(run, t)
        else:
            self.set_adj(t, 10, 40)
            self.set_resting(run, t, True, False)
            self.aim(t, 0, 0, 0)

    def clip(self, run, t):
        """ClipToPlaypen (vslot 0x20C) AlpoSprite 0x00522540 (the Auto-Rolling Ball overrides it)."""
        F.clip_to_playpen(run, t)

    # -- a pet picks it up (vslot 0x2B4)
    def get_free_ball_to_attach_to(self, run, t, attach3d, other):
        """GetFreeBallToAttachTo(attach3d, other, &ball, &angle) (vslot 0x2B4): FREE_BALL =
        ((ball, angle) when other == the first, else (ball, angle)) for attach3d 1, else (ball,
        angle); None: AlpoSprite's (nothing written).  No draws."""
        fb = self.FREE_BALL
        if fb is None:
            return None
        if attach3d == 1:
            o, hit, miss = fb[0]
            return hit if other == o else miss
        return fb[1]

    # -- the balls
    def snap_uball(self, t):
        """GetSnapToUBall 0x00569F20 (vslot 0x318): adj[2] == 0x12 (the Milk Bottle) -> 0x13,
        else 3 (the pet's UBall the toy snaps to)."""
        return 0x13 if self.get_adj(t, 2) == 0x12 else 3

    def pet_snap_point(self, t, pet):
        """The pet's ball MapFromUBall(GetSnapToUBall()) (XBallz::GetBallOffset)."""
        return pet_ball_point(pet, self.snap_uball(t))

    def toy_dist_from_pet_mouth(self, run, t, pet):
        """GetToyDistFromPetMouth 0x005698D0 (vslot 0x308): ftol(distance) between the toy's ball
        +0x3C70 (XBallz::GetBallOffset on its next BallState and draw rect) and the pet's snap
        ball."""
        x, y = self.body(t).ball_offset(self.MOUTH_BALL)
        mx, my = self.pet_snap_point(t, pet)
        return ftol_sqrt((x - mx) ** 2 + (y - my) ** 2)

    def hand_dist_from_pet_mouth(self, run, t, pet):
        """GetHandDistFromPetMouth 0x00569980 (vslot 0x30C): the cursor to the pet's snap ball."""
        x, y = cursor_point(run)
        mx, my = self.pet_snap_point(t, pet)
        return ftol_sqrt((x - mx) ** 2 + (y - my) ** 2)

    def hand_dist_from_hand_ball(self, run, t):
        """GetHandDistFromHandBall 0x00569A20 (vslot 0x310): the toy's ball +0x3C74 to the cursor."""
        x, y = self.body(t).ball_offset(self.HAND_BALL)
        cx, cy = cursor_point(run)
        return ftol_sqrt((x - cx) ** 2 + (y - cy) ** 2)

    def find_closest_pet(self, run, t):
        """ToySprite3D::FindClosestPet 0x00569400 (vslot 0x2F8): the current area's pets
        (Area_CollectHosts with PetzMatch, 0x0048B060) -> the one with the least
        GetToyDistFromPetMouth (the first on a tie), NULL without one."""
        pets = []
        SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(SS.M_ALL), 0, run)
        best, bd = None, 0x7FFFFFFF
        for q in pets:
            if q.get('pet') is None or not hasattr(q['pet'], 'xb'):
                continue                           # PORT: a stand-in pet without ballz
            d = self.toy_dist_from_pet_mouth(run, t, q)
            if d < bd:
                best, bd = q, d
        return best

    def put_toy_in_mouth(self, run, t, pet):
        """PutToyInMouth 0x00569540 (vslot 0x2FC): the draw rect moved so that the toy's ball
        +0x3C70 lands on the pet's snap ball; SetDrawRect (vslot 0x2C)."""
        b = self.body(t)
        tx, ty = b.ball_offset(self.MOUTH_BALL)
        px, py = self.pet_snap_point(t, pet)
        r = t['rect']
        dx, dy = px - tx, py - ty
        b.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])

    def put_toy_in_hand(self, run, t):
        """PutToyInHand 0x00569610 (vslot 0x300): the toy's ball +0x3C74 onto the cursor
        (g_ShlGlobals+0x2F8 / +0x2FC); SetDrawRect."""
        b = self.body(t)
        tx, ty = b.ball_offset(self.HAND_BALL)
        cx, cy = cursor_point(run)
        r = t['rect']
        dx, dy = cx - tx, cy - ty
        b.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])

    def _aim_roll_tilt(self, t, dx, dy):
        """The two fpatan angles AlignHeldToyToPet / AlignToPet (+0x3CAC 3) aim at: c5 =
        theCosTable[rotation] / 5, len = ftol(sqrt(c5^2 + dy^2)); (len and dx both 0) or (c5
        and dy both 0) -> nothing; else the roll fudger +0x298 aims at round(atan2(len, dx)) -
        0x40 (0 when both are 0) and the tilt +0x350 at round(atan2(c5, dy))."""
        b = self.body(t)
        c5 = cos5(b.vm.nbs['rot'])
        ln = ftol_sqrt(c5 * c5 + dy * dy)
        if (ln == 0 and dx == 0) or (c5 == 0 and dy == 0):
            return
        a1 = angle256(ln, dx) if (dx or ln) else 0
        a2 = angle256(c5, dy) if (dy or c5) else 0
        b.aim(F_ROLL, a1 - 0x40)
        b.aim(F_TILT, a2)

    def align_held_toy_to_pet(self, run, t, pet):
        """AlignHeldToyToPet 0x005696B0 (vslot 0x304): p = the pet's snap ball, (mx, my) the
        cursor: _aim_roll_tilt(p.x - mx, my - p.y); then PutToyInHand (vslot 0x300)."""
        px, py = self.pet_snap_point(t, pet)
        mx, my = cursor_point(run)
        self._aim_roll_tilt(t, px - mx, my - py)
        self.put_toy_in_hand(run, t)

    def align_to_points(self, run, t, p1, p2, st=None):
        """ToySprite3D::AlignToPoints(bs, p1, p2, AlignToyPoints *) 0x00569AA0 (vslot 0x314; bs is
        not read): the defaults (balls +0x3C70 / +0x3C74, the aims +0x3C8C / +0x3C98 / +0x3C80, the
        max stretch +0x3C7C, a0 = a1 = 0, a12 = 1, a13 = 0) overridden by the struct (a ball >= 0,
        an aim != -0x81, a max >= 0; the four bytes always).  p1 == p2 -> nothing.  Else the
        PreRotation / PreRoll / PreTilt fudgers' aim offsets (bytes +0x34) = 0 and SetAimTarget;
        the next BallState's stretch +0x10 (+0x31C8) = 0, its roll +0x48 = RoundHalfAway(atan2(dx,
        dy) * 256 / 2pi) of p2 - p1 (0 for a zero vector); twice: GetCartesianCoordinates, R = its
        bounds +0x104, pA / pB = XBallz::GetBallPoint(next, R, ball A / B); a0 or a1 -> d =
        round(|pA - pB|), L = min(RoundHalfAway(|p1 - p2|), max); d != 0 -> stretch = ((+0x14 +
        stretch) * L) / d - +0x14 (C division), then not a0 and > 0 -> 0, not a1 and < 0 -> 0.
        Then once more R / pA / pB: a12 0, a13 0 -> R moved by the mean of p1 - pA and p2 - pB
        (each axis summed and halved toward zero); a12 0, a13 1 -> by p2 - pB; a12 1, a13 0 -> by
        p1 - pA; both 1 -> not moved; SetDrawRect(R) (vslot 0x2C); cur = next."""
        import scriptvm as VM
        from petsprite import get_ball_point
        from toyphys import round_half_away
        st = st or align_struct(0, 0, 1, 0)
        b = self.body(t)
        vm, xb = b.vm, b.xb
        nbs = vm.nbs
        ball_a = st['ball_a'] if st['ball_a'] >= 0 else self.MOUTH_BALL
        ball_b = st['ball_b'] if st['ball_b'] >= 0 else self.HAND_BALL
        a_rot, a_roll, a_tilt = self.AIMS_1DE8[0], self.AIMS_1EA0[0], self.AIMS_1F58[0]
        if st['aims'][0] != NO_AIM:
            a_rot = st['aims'][0]
        if st['aims'][1] != NO_AIM:
            a_roll = st['aims'][1]
        if st['aims'][2] != NO_AIM:
            a_tilt = st['aims'][2]
        mx = st['max'] if st['max'] >= 0 else self.MAX_STRETCH
        a0, a1, a12, a13 = st['a0'], st['a1'], st['a12'], st['a13']
        if p1[0] == p2[0] and p1[1] == p2[1]:
            return
        for i in (F_PREROT, F_PREROLL, F_PRETILT):
            vm.fudgers[i].aim_off = 0
        b.aim(F_PREROT, a_rot)
        b.aim(F_PREROLL, a_roll)
        b.aim(F_PRETILT, a_tilt)
        nbs['scale_xyz'][2] = 0
        dy, dx = p2[1] - p1[1], p2[0] - p1[0]
        nbs['roll'] = round_half_away(fdlibm.atan2(float(dx), float(dy)) * 256.0 / TWO_PI) if (dy or dx) else 0

        def points():
            xb.get_cartesian(nbs)
            R = list(nbs['bounds'][:4])
            return R, get_ball_point(xb, nbs, R, ball_a), get_ball_point(xb, nbs, R, ball_b)
        for _ in range(2):
            R, pa, pb = points()
            if a0 or a1:
                d = xround(math.sqrt(float((pa[0] - pb[0]) ** 2 + (pa[1] - pb[1]) ** 2)))
                ln = min(round_half_away(math.sqrt(float((p1[0] - p2[0]) ** 2 + (p1[1] - p2[1]) ** 2))), mx)
                if d != 0:
                    ps = nbs['pet_scale']
                    s = _cdiv((ps + nbs['scale_xyz'][2]) * ln, d) - ps
                    nbs['scale_xyz'][2] = s
                    if not a0 and s > 0:
                        nbs['scale_xyz'][2] = 0
                    if not a1 and nbs['scale_xyz'][2] < 0:
                        nbs['scale_xyz'][2] = 0
        R, pa, pb = points()
        if not a12:
            if not a13:
                mvx = _cdiv((p2[0] - pb[0]) + (p1[0] - pa[0]), 2)
                mvy = _cdiv((p1[1] - pa[1]) + (p2[1] - pb[1]), 2)
            else:
                mvx, mvy = p2[0] - pb[0], p2[1] - pb[1]
        elif not a13:
            mvx, mvy = p1[0] - pa[0], p1[1] - pa[1]
        else:
            mvx = mvy = 0
        R = [R[0] + mvx, R[1] + mvy, R[2] + mvx, R[3] + mvy]
        b.set_draw_rect(R)
        vm.cbs = VM._copy_bs(nbs)

    # -- RunUpdateTugging (vslot 0x2F0)
    def run_update_tugging(self, run, t):
        """ToySprite3D::RunUpdateTugging 0x00568CB0 (vslot 0x2F0, from Sprite_Tugs::RunUpdate
        0x00582D60 / Sprite_Milk::RunUpdate 0x0057A690):
          GetGrabbing (vslot 0x220) NULL -> return.
          The cursor holds it:
            +0x3CA8 (a pet at the other end) set: the aims +0x1DE8 = +0x3C8C, +0x1EA0 = +0x3C98,
              +0x1F58 = +0x3C80; +0x3C78 -> AlignToPoints (vslot 0x314) from the pet's snap ball
              to the cursor (g_ShlGlobals+0x2F8) with {a0 1, a1 1, a12 1, a13 0}; else
              AlignHeldToyToPet(pet) (vslot 0x304), PutToyInMouth(pet) (vslot 0x2FC).
            else FindClosestPet (vslot 0x2F8): a pet -> AlignToPoints from its snap ball to the
              cursor with {a0 0, a1 1, a12 1, a13 0}, PutToyInHand (vslot 0x300); none -> the
              XTSmartPtr +0x3358 (+0x3364) = the cursor (unless it is), aim +0x1F58 = 0.
          A pet holds it: +0x3CA8 NULL -> adj[10] = 40 (vslot 0x190), SetXYZRotation(GetRestingX/Y/
            Z(1), 0) (Z, Y, X drawn in that order), the aims +0x1F58, +0x1DE8, +0x1EA0 = 0.
          Then ClipToPlaypen (vslot 0x20C) on every path (a toy a pet holds: not clipped, its host
          is the pet).
        rand(): the pet branch's GetResting*(1) only (Sprite_Tugs: 1; Sprite_Milk: 0)."""
        g = grabbing(t)
        if g is None:
            return
        v = t['vars']
        if g == CURSOR:
            pet = v.get('s3CA8') or None                # (0 / False: NULL, as goalinfant writes it)
            cur = cursor_point(run)
            if pet is not None:
                self.aim(t, self.AIMS_1F58[0], self.AIMS_1DE8[0], self.AIMS_1EA0[0])
                if self.STRETCH:
                    self.align_to_points(run, t, self.pet_snap_point(t, pet), cur, align_struct(1, 1, 1, 0))
                else:
                    self.align_held_toy_to_pet(run, t, pet)
                    self.put_toy_in_mouth(run, t, pet)
            else:
                pet = self.find_closest_pet(run, t)
                if pet is not None:
                    self.align_to_points(run, t, self.pet_snap_point(t, pet), cur, align_struct(0, 1, 1, 0))
                    self.put_toy_in_hand(run, t)
                else:
                    v['s3364'] = CURSOR
                    self.aim(t, f1F58=0)
        elif not v.get('s3CA8'):
            self.set_adj(t, 10, 0x28)
            self.set_resting(run, t, True, False)
            self.aim(t, 0, 0, 0)
        self.clip(run, t)

    # -- a pet holding it (vslot 0x2F4)
    def align_to_pet(self, run, t, pet, now, head, keep_rot):
        """ToySprite3D::AlignToPet(pet, b2, b3, b4) 0x00568FB0 (vslot 0x2F4; the holding pet's
        RunUpdate passes (state not 0x18 / 0x1B, +0x3310 == MapFromUBall(3), +0x4970)):
          +0x3CAC 2 -> AlignToPoints(pet's BallState, its ball MapFromUBall(0x15), its ball 0x14,
            {all bytes 0, the rest the defaults});
          3 -> PreTilt +0x1F58 aims at 12, PreRoll +0x1EA0 at 0x40; p1 = the pet's ball 0x14, p2 =
            its snap ball: _aim_roll_tilt(p2.x - p1.x, p1.y - p2.y), PutToyInMouth(pet);
          else (0 / 1, m) -> SetXYZRotation(Norm(pet tilt + (b3 ? head tilt : 0)), b4 ? 0x29A (kept)
            : Norm(pet rotation + (b3 ? head rotation : 0)), Norm(pet roll + (b3 ? head cock : 0)),
            now = b2) (the pet's next BallState +0x40.. / +0x54..), the aims +0x1DE8 = +0x3C90[m],
            +0x1EA0 = +0x3C9C[m], +0x1F58 = +0x3C84[m].
        Then the pet's SetDirty(the toy's draw rect, 0) (vslot 0x48) and SetDirty(its region
        +0x160, 0) (vslot 0x44).  No draws."""
        import hold
        v = t['vars']
        m = v.get('s3CAC', 1)
        if m == 2:
            self.align_to_points(run, t, pet_ball_point(pet, 0x15), pet_ball_point(pet, 0x14),
                                 align_struct(0, 0, 0, 0))
        elif m == 3:
            self.aim(t, f1F58=12, f1EA0=0x40)
            p1 = pet_ball_point(pet, 0x14)
            p2 = self.pet_snap_point(t, pet)
            self._aim_roll_tilt(t, p2[0] - p1[0], p1[1] - p2[1])
            self.put_toy_in_mouth(run, t, pet)
        else:
            pn = pet['pet'].vm.nbs
            hd = pn['head'] if head else (0, 0, 0)
            x = normalize_angle(pn['tilt'] + hd[1])
            y = 0x29A if keep_rot else normalize_angle(pn['rot'] + hd[0])
            z = normalize_angle(pn['roll'] + hd[2])
            self.body(t).set_xyz_rotation(x, y, z, now)
            self.aim(t, self.AIMS_1F58[m + 1], self.AIMS_1DE8[m + 1], self.AIMS_1EA0[m + 1])
        hold.set_dirty_rect(run, pet, t['rect'], False)
        hold.set_dirty_region(run, pet, t, False)


def pet_get_free_ball(brain, sp, attach3d, other):
    """The pet's call sp->GetFreeBallToAttachTo(attach3d, other, &+0x3CBC, &+0x3CC0) (vslot 0x2B4;
    AttachSprite 0x0052FFC2, TugOfWarWithSprite1): the toy behaviour's get_free_ball_to_attach_to
    writes the pet's +0x3CBC / +0x3CC0 (brain.f3CBC / f3CC0); a behaviour without one (AlpoSprite's)
    writes nothing.  -> True when the sprite has a behaviour (False: logged 'unported')."""
    run = brain.pet.run
    b = run.beh.get(sp.get('id')) if isinstance(sp, dict) else None
    if b is None:
        return False
    f = getattr(b, 'get_free_ball_to_attach_to', None)
    r = f(run, sp, attach3d, other) if f is not None else None
    if r is not None:
        brain.f3CBC, brain.f3CC0 = r
    return True


def _cdiv(a, b):
    """C integer division (idiv: toward zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


class SpriteBone(ToySprite3D):
    """Sprite_Bone (ctor 0x005712D0; Bone, Fish Bone): GetResting*, GetFreeBallToAttachTo
    0x005714D0."""
    MOUTH_BALL = 2
    HAND_BALL = 4
    FREE_BALL = ((4, (2, 0x40), (4, -0x40)), (3, 0))

    def get_resting_x(self, run, t, b):
        """Sprite_Bone::GetRestingX 0x005713B0."""
        return 0 if b else bone_angle(run)

    def get_resting_y(self, run, t, b):
        """Sprite_Bone::GetRestingY 0x00571410."""
        return 0 if b else bone_angle(run)


class SpriteStic(ToySprite3D):
    """Sprite_Stic (ctor 0x00580D20; Stick, Driftwood): GetGrabbed* / GetResting*,
    GetFreeBallToAttachTo 0x00580FF0.  Its new slot 0x338 (0x00580F70, a non-const GetHoldPoint)
    has no caller found."""
    MOUTH_BALL = 0
    HAND_BALL = 6
    FREE_BALL = ((6, (0, 0x40), (6, -0x40)), (3, 0))

    def get_grabbed_z(self, run, t):
        """Sprite_Stic::GetGrabbedZ 0x00580E20."""
        return -0x60

    def get_resting_x(self, run, t, b):
        """Sprite_Stic::GetRestingX 0x00580E30."""
        return r17(run) if b else bone_angle(run)

    def get_resting_y(self, run, t, b):
        """Sprite_Stic::GetRestingY 0x00580EA0."""
        return r17(run) if b else bone_angle(run)


class SpriteTugs(ToySprite3D):
    """Sprite_Tugs (ctor 0x00582C30): RunUpdate 0x00582D60 = ToySprite3D::RunUpdate +
    RunUpdateTugging; GetResting*: 0, 0, GetRestingZ 0x00582DD0 (1 draw); GetFreeBallToAttachTo
    0x00582EB0."""
    MOUTH_BALL = 0xD
    HAND_BALL = 0x10
    STRETCH = 1
    MAX_STRETCH = 100
    AIMS_1F58 = (-0x40, 0, 0)
    AIMS_1DE8 = (0, 0, 0x40)
    AIMS_1EA0 = (0, 0, 0)
    FREE_BALL = ((0, (4, 0x80), (0, 0)), (3, 0x40))

    def update(self, run, t):
        """Sprite_Tugs::RunUpdate 0x00582D60."""
        ToySprite3D.update(self, run, t)
        self.run_update_tugging(run, t)


class SpriteMilk(ToySprite3D):
    """Sprite_Milk (ctor 0x0057A5A0, the grab cursor +0x366C = 5): RunUpdate 0x0057A690 =
    ToySprite3D::RunUpdate + RunUpdateTugging; GetGrabbedZ 0x0057A6B0 = 0x40, GetRestingZ
    0x0057A6C0 = GetGrabbedZ (no draw); GetFreeBallToAttachTo 0x0057A780.
    The exe's own GetHoldPoint 0x0057A710 (the teat, ball 0) is not in the DLL's vtable: its slot 0x3C is
    AlpoSprite::GetHoldPoint (the rect's centre)."""
    MOUTH_BALL = 3
    HAND_BALL = 1
    STRETCH = 1
    GRAB_CURS = 5
    FREE_BALL = ((2, (1, 0x40), (2, -0x40)), (0, 0))

    def get_grabbed_z(self, run, t):
        return 0x40

    def get_resting_z(self, run, t, b):
        return self.get_grabbed_z(run, t)

    def update(self, run, t):
        """Sprite_Milk::RunUpdate 0x0057A690."""
        ToySprite3D.update(self, run, t)
        self.run_update_tugging(run, t)
