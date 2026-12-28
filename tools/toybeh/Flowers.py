"""Flowers (Toyz/Flowers.toy, identical on both CDs; mirror: faithful/toybeh/Flowers.js).

The DLL makes two classes (GetSprite 0x10002D30, switch on LoadInfo +0x308, table 0x10002DF0):
  0  Sprite_Bowl_F1 'Flowers' (ctor 0x10002470, 0x3CA4 bytes; an exe Sprite_Bowl, vtable 0x10005980, Host
     0x1000594C): the plant itself, from the Toy Closet (class T below);
  1  Sprite_BFly_X1 'Butterfly' (ctor 0x10001120, 0x3CC4 bytes; derived straight from ToySprite,
     vtable 0x10005580, Host vtable 0x1000554C): the butterflies the Back Yard and the Adoption
     Center send in (XDownload::DLLNew(2, "\\Resource\\Toyz\\Flowers.toy", 1)).  CLASSES[1].

Sprite_BFly overrides (tools/dllvtbl.py "game/catz4/Toyz/Flowers.toy" --find 0x005A3388 188 --host):
  vslot 0x268 GetNonGrabbableFlyingSprite 0x10001340 (true), 0x278 SetUsed 0x100012D0 (empty),
  0x280 GetSpeed 0x100012C0 (1.0, the double 0x100058A0), 0x2AC PlayFoleySound 0x10002440,
  0x2E4 InitToyResources 0x10001450, 0x2E8 InitToyExtraCode 0x10001540, Host +8 RunUpdate
  0x10001870; its own slots 0x2F0 SetTarget 0x100012E0, 0x2F4 Wander 0x10002240, 0x2F8 TakeOff
  0x100023C0.

Fields (sprite-relative; the Host-relative code adds 0x3430):
  s3C70 / s3C78  doubles: its own flight speed and heading (Wander's random walk)
  s3C80  colour: 0 orange (BFly_O1.flm), 1 yellow (BFly_Y1.flm)
  s3C84  life (ticks until it leaves), s3C88 the current timer
  s3C8C  XDLink to the target sprite (+0x3C98 = target; `target` here)
  s3CA0  double: the approach speed, s3CA8 landed, s3CAC the resting group (RestingA / RestingB)
  s3CB0 / s3CB4  the target's hold point last tick
Module statics (the DLL's .data, one set for every butterfly; PORT: per SceneRun, the original's
live as long as Flowers.toy stays loaded, from 0.0 at load): g7858 the last tick the wind moved,
g7860 the wind's speed, g7868 its heading.  PI 0x10007828 / 2 PI 0x10007838 are set by the
static initialisers 0x10001010 / 0x10001050 from 0x100054F0 / 0x10005500.

rand() draws, in order:
  ctor: s3C80 = %2, s3C84 = 0x690 + %0x348, s3C88 = 0xD2 + %0xD2           (3)
  InitToyResources: the first group FlyA / FlyB = %2                     (1)
  InitToyExtraCode, `first` only: adj[8] = 10 + %11, adj[9] = 10 + %11    (2)
  RunUpdate: the wind (2, once per tick for all butterflies), Wander (2 each call), landing
  (%0x8C, %2), a new target (%0x15E, % count) or none (%70), the group when the stack is empty
  (%2 while flying), TakeOff (%70, %2).
"""
import math

from toybeh._toy import Toy
from toybeh._foley import play_foley_sound
from toybeh._sprite_bowl import SpriteBowl, GRABBED, grabbing
from toybeh._grab import host_eopen3
from scenebeh._engine import cdiv, cmod, get_draw_point, smooth_polar_offset, intersects, alpo_run_always
from goalmanager import GoalToken
from petsensors import brain_of
import cursorsprite as CU
import x87
import spritesearch as SS

PI = math.pi                     # 0x10007828 (= 0x100054F0)
TWO_PI = 2 * math.pi             # 0x10007838 (= 0x10005500)
FLY = ('FlyA', 'FlyB')           # table 0x1000714C
REST = ('RestingA', 'RestingB')  # table 0x10007144
STRIPS = ('BFly_O1', 'BFly_Y1')  # 0x10007710 / 0x10007738 (\Art\Sprites\Toyz\Bowl_F1\...)


def _r(run, n):
    return cmod(run.rand() >> 2, n)


def _statics(run):
    st = run.statics.get('Flowers')
    if st is None:
        st = run.statics['Flowers'] = {'g7858': 0.0, 'g7860': 0.0, 'g7868': 0.0}
    return st


def _wrap(a):
    """The heading wrap both RunUpdate (0x100019FA) and Wander (0x1000230E) inline: while > PI
    subtract 2 PI, then while < -PI add 2 PI (x87 at 53-bit precision: plain doubles)."""
    if a > PI:
        while True:
            a -= TWO_PI
            if not a > PI:
                break
    if a < -PI:
        while True:
            a += TWO_PI
            if not a < -PI:
                break
    return a


def _clamp_speed(s):
    """min(s, 3.0) then max(.., 0.5) (0x100019B0 / 0x100022C0)."""
    s = s if s < 3.0 else 3.0
    return s if s > 0.5 else 0.5


def get_speed(run, sp):
    """vslot 0x280 GetSpeed: AlpoSprite::GetSpeed 0x00520CC0 = the double +0x3BD8; toys through
    their class (Sprite_BFly 1.0)."""
    if sp == SS.CURSOR:
        return CU.get_speed(run)
    if SS.is_toy(sp):
        b = run.beh.get(sp['id'])
        if b is not None and hasattr(b, 'get_speed'):
            return b.get_speed(run, sp)
    return float(sp.get('vars', {}).get('s3BD8', 0.0))


def holder_pet(run, t):
    """+0x3320 (XTSmartPtr +0x3314), the pet holding this sprite: vars['s3320'], set by the pet's
    SetControlSprite 0x00459DB0 (shift mode 0) and cleared by EndControlSprite 0x00459F50
    (tools/goalexec.py _hold / _end_control_sprite)."""
    h = t.get('vars', {}).get('s3320')
    return h if SS.is_pet(h) else None


def script_hold_point(sp):
    """ScriptSprite::GetHoldPoint 0x00459CD0: +0x3310 > -1 -> XBallz::GetBallOffset of that ball
    (a pet: the ball it holds its control sprite at, goalexec's f3310); else the draw rect's
    centre (C division).  A ToySprite3D (t['ballz']): its +0x3310, the ball a pet holds it at
    (SetControlSprite's `free`: GetFreeBallToAttachTo's), -1 when no pet holds it.  The
    ScriptSprite ctor sets +0x3310 = -1 (0x00456972); petbrain starts
    its f3310 at 0, so it is read only while goalexec's SetControlSprite has a sprite there
    (f330C)."""
    body = sp.get('ballz')
    if body is not None and body.vm is not None:      # a ToySprite3D: the ball a pet holds it at
        ball = sp['vars'].get('s3310', -1)
        if ball is not None and ball > -1:
            return body.ball_offset(ball)
        r = sp['rect']
        return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
    pet = sp.get('pet') if SS.is_pet(sp) else None
    br = getattr(pet, 'brain', None) if pet is not None else None
    ball = br.f3310 if br is not None and getattr(br, 'f330C', None) is not None else -1
    if ball is not None and ball > -1:
        import alignreq
        return alignreq.ball_offset(pet.vm, sp['rect'], ball)
    r = sp['rect']
    return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)


def hold_point(run, sp):
    """vslot 0x3C GetHoldPoint, AlpoSprite 0x00522300: no main filmstrip (+0x3C2C: pets, the
    ToySprite3D toys) or adj[5] == 100 -> ScriptSprite::GetHoldPoint; held by a pet (+0x3320)
    whose +0x3310 is MapFromUBall(3) (the mouth) -> (rect centre x, (2 top + 20) / 2); else
    GetHoldMagic (vslot 0x208; AlpoSprite 0x00520A00 = (128, 90); a toy behaviour's HOLD_MAGIC,
    e.g. the balloons') - the current frame's bounds centre + GetDrawPoint.  The cursor has no
    filmstrip and its +0x3310 is -1: its point.  PORT: the other
    GetHoldMagic overrides (carpets, hoops, Confetti Ball) are not transcribed; the butterfly only
    compares the point with last tick's, which a constant magic does not change."""
    if sp == SS.CURSOR:
        return run.cursor_point()
    if SS.is_pet(sp) or sp.get('player') is None or SS.get_adj(sp, 5) == 100:
        return script_hold_point(sp)
    h = holder_pet(run, sp)
    if h is not None:
        br = getattr(h['pet'], 'brain', None)
        if br is not None and br.f3310 == br.map_from_uball(3):
            r = sp['rect']
            return cdiv(r[0] + r[2], 2), cdiv(2 * r[1] + 20, 2)
    mx, my = getattr(run.beh.get(sp.get('id')), 'HOLD_MAGIC', (128, 90))
    b = sp['strip'].bounds(sp['player'].cur)
    bx, by = cdiv(b[0] + b[2], 2), cdiv(b[1] + b[3], 2)
    dx, dy = get_draw_point(sp)
    return mx - bx + dx, my - by + dy


class BFly(Toy):
    """Sprite_BFly_X1 (Flowers.toy class 1)."""
    non_grabbable_flying = True                  # vslot 0x268 GetNonGrabbableFlyingSprite 0x10001340


    def set_used(self, run, t, who=None):
        """SetUsed 0x100012D0 (vslot 0x278): empty."""

    @staticmethod
    def name_of(index):
        return 'Butterfly'

    def __init__(self, run, t):
        """ctor 0x10001120 (after ToySprite::ToySprite): +0x3665 clip, +0x3667, +0x3669 physical,
        +0x366A = 0; the doubles +0x3C70 / +0x3C78 = 0; then three draws (0x1000120E..0x1000124E);
        +0x3CA0..+0x3CB4 = 0."""
        super().__init__(run, t)
        v = t['vars']
        v['clipable'] = False                    # +0x3665
        v['f3667'] = False
        v['physical'] = False                    # +0x3669
        v['f366A'] = False
        v['s3C70'] = 0.0
        v['s3C78'] = 0.0
        v['s3C80'] = _r(run, 2)
        v['s3C84'] = _r(run, 0x348) + 0x690
        v['s3C88'] = _r(run, 0xD2) + 0xD2
        v['target'] = None                       # XDLink +0x3C8C (+0x3C98)
        v['s3CA0'] = 0.0
        v['s3CA8'] = False
        v['s3CAC'] = 0
        v['s3CB0'] = 0
        v['s3CB4'] = 0

    # -- creation --------------------------------------------------------------------------
    def init_resources(self, run, t):
        """InitToyResources 0x10001450: new Filmstrip, LoadFilmstrip(BFly_O1 / BFly_Y1 by +0x3C80)
        into +0x3C2C (no _Away strip, no sound bank), +0x1A = 0, PushGroup(FlyA / FlyB, %2)."""
        strip = run.toy_strip('Flowers', STRIPS[t['vars']['s3C80']].upper())
        t['strip'] = strip
        t['away'] = None
        t['frame'] = 0
        run.new_player(t)
        t['player'].cur = 0
        t['player'].push_group(FLY[_r(run, 2)])

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001540: z (+0x3B70) = 20000, re-sort; `first`: adj[2] = 3,
        adj[6] = 8 (orange) / 4 (yellow), adj[7] = 10, adj[8] = 10 + %11, adj[9] = 10 + %11,
        adj[10] = 0, adj[0x1C] = 100, adj[0x22] = 10.  Then every pet directly in the area
        (PetzMatch, 0x10003520): its Personality (vslot 0x2F0) LearnAboutSprite and
        ReinforceAssociation(token, 1, 0) (no rand()).  The token is a GoalToken() whose sp1 is set to
        the pet, not to the butterfly (0x10001713..0x1000174D), and LearnAboutSprite gets that sp1 too:
        the pet is told about itself, knows nothing of the butterfly, and the reinforcement falls twice
        on the NULL key.  [ORIG-BUG OB-580]"""
        t['z'] = 20000
        t['flag'] = True
        if first:
            self.set_adj(t, 2, 3)
            c = t['vars']['s3C80']
            if c == 0:
                self.set_adj(t, 6, 8)
            elif c == 1:
                self.set_adj(t, 6, 4)
            self.set_adj(t, 7, 10)
            self.set_adj(t, 8, _r(run, 11) + 10)
            self.set_adj(t, 9, _r(run, 11) + 10)
            self.set_adj(t, 10, 0)
            self.set_adj(t, 0x1C, 100)
            self.set_adj(t, 0x22, 10)
        pets = []
        SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(SS.M_ALL), 0, run)
        for p in pets:
            br = brain_of(p)
            if br is None:                                       # PORT: a pet without a brain
                run.event(t, 'learnAboutSprite', p['id'])
                continue
            br.learn_about_sprite(p)
            br.reinforce_association(GoalToken(sp1=p), True, False)

    # -- vslots ----------------------------------------------------------------------------
    def get_speed(self, run, t):
        """vslot 0x280 0x100012C0: 1.0."""
        return 1.0

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002440: kinds 0, 1 and 4 silent, the rest AlpoSprite's."""
        if 0 <= kind <= 1 or kind == 4:
            return
        play_foley_sound(run, t, kind, flavor)

    def wander(self, run, t):
        """vslot 0x2F4 0x10002240: speed +0x3C70 += +-0.2 (%2: 1 -> +0.2), heading +0x3C78 +=
        +-0.2 (%2); speed into [0.5, 3.0], heading into [-PI, PI]; SmoothPolarOffset(speed,
        heading), then SmoothPolarOffset(wind speed g7860, wind heading g7868)."""
        v = t['vars']
        v['s3C70'] = v['s3C70'] + (0.2 if _r(run, 2) else -0.2)
        v['s3C78'] = v['s3C78'] + (0.2 if _r(run, 2) else -0.2)
        v['s3C70'] = _clamp_speed(v['s3C70'])
        v['s3C78'] = _wrap(v['s3C78'])
        smooth_polar_offset(t, v['s3C70'], v['s3C78'])
        g = _statics(run)
        smooth_polar_offset(t, g['g7860'], g['g7868'])

    def take_off(self, run, t):
        """vslot 0x2F8 0x100023C0: z = 20000, +0x3C88 = 70 + %70, +0x3CA0 = 0.0, landed = 0,
        Filmstrip::Reset(false), PushGroup(FlyA / FlyB, %2)."""
        v = t['vars']
        t['z'] = 20000
        v['s3C88'] = _r(run, 70) + 70
        v['s3CA0'] = 0.0
        v['s3CA8'] = False
        t['player'].reset(False)
        t['player'].push_group(FLY[_r(run, 2)])

    def set_target(self, t, sp):
        """vslot 0x2F0 0x100012E0 / the inlined relink: the XDLink +0x3C8C to sp."""
        t['vars']['target'] = sp

    # -- per tick --------------------------------------------------------------------------
    def update(self, run, t):
        """Host RunUpdate 0x10001870."""
        self.alpo_run_update(run, t)                      # AlpoSprite::RunUpdate (not physical)
        v = t['vars']
        h = holder_pet(run, t)                            # dynamic_cast<PetSprite*>(+0x3320)
        if h is not None:
            run.event(h, 'detachSprites', -1, 0x29A)      # pet vslot 0x3A4 DetachSprites
            run.event(h, 'handleSpriteDestroyed', t['id'])   # pet vslot 0x4EC (sprite, its +0x3698)
        g = _statics(run)
        if float(run.tick) != g['g7858']:                 # the wind, once a tick (0x1000192F)
            g['g7860'] = g['g7860'] + (0.1 if _r(run, 2) else -0.1)
            g['g7868'] = g['g7868'] + (0.1 if _r(run, 2) else -0.1)
            g['g7860'] = _clamp_speed(g['g7860'])
            g['g7868'] = _wrap(g['g7868'])
            g['g7858'] = float(run.tick)
        if v['s3C84'] != 0:
            v['s3C84'] -= 1
            if v['target'] is not None:
                self._with_target(run, t)
            elif v['s3C88'] != 0:                         # 0x10001D52
                v['s3C88'] -= 1
                self.wander(run, t)
            else:
                self._pick_target(run, t)
        else:                                             # 0x10001FBD: time to go
            v['target'] = None
            if v['s3CA8']:
                self.take_off(run, t)
            if intersects(run.playpen, t['rect']):
                self.wander(run, t)
            else:
                self._delete(run, t)
        self._sprayed(run, t)                             # 0x1000206A
        pl = t['player']
        if pl.empty():                                    # 0x1000217E
            if v['s3CA8']:
                pl.push_group(REST[v['s3CAC']])
            else:
                pl.push_group(FLY[_r(run, 2)])
        run.update_filmstrip_and_rect(t)                  # vslot 0x1FC

    def _with_target(self, run, t):
        """0x10001A8B: the target's hold point (vslot 0x3C) and its landing spot (rect: centre x,
        top + height / 4, C division)."""
        v = t['vars']
        sp = v['target']
        tx, ty = hold_point(run, sp)
        r = run.cursor_rect if sp == SS.CURSOR else sp['rect']
        lx = r[0] + cdiv(r[2] - r[0], 2)
        ly = r[1] + cdiv(r[3] - r[1], 4)
        same = (v['s3CB0'], v['s3CB4']) == (tx, ty)
        if v['s3CA8']:                                    # landed
            if v['s3C88'] != 0:
                v['s3C88'] -= 1
                if not same:                              # the target moved: off
                    self.take_off(run, t)
            else:
                v['target'] = None
                self.take_off(run, t)
        elif v['s3C88'] != 0:
            v['s3C88'] -= 1
            d = get_draw_point(t)
            ex, ey = lx - d[0], ly - d[1]
            if same and ex * ex + ey * ey <= 225:         # fsqrt(..) <= 15.0: land
                t['z'] = 0
                v['s3C88'] = _r(run, 0x8C) + 0x8C
                v['s3CA8'] = True
                v['s3CAC'] = _r(run, 2)
            else:                                         # 0x10001C65: fly towards it
                self.wander(run, t)
                if v['s3CA0'] < 4.0:
                    v['s3CA0'] = v['s3CA0'] + 0.1
                d = get_draw_point(t)
                ex, ey = lx - d[0], ly - d[1]
                a = 0.0 if ex == 0 and ey == 0 else x87.atan2(float(ey), float(ex))
                smooth_polar_offset(t, v['s3CA0'], a)
        else:                                             # 0x10001CF5: give up on it
            v['s3C88'] = _r(run, 70) + 70
            v['target'] = None
            v['s3CA0'] = 0.0
        v['s3CB0'], v['s3CB4'] = tx, ty

    def _pick_target(self, run, t):
        """0x10001D76: every sprite in the area (Match, flags 0) other than itself, with GetSpeed
        == 0.0 (the cursor's: tools/cursorsprite.py get_speed) and either g_CursorSprite (0x10001DFF:
        the butterfly then flies after the hand and sits on it), a pet or a toy, goes into the pick list once; flowers (adj[2] 5 or 0x1F and adj[7] 6 or 0xC) twice more.
        Some: +0x3C88 = 0x15E + %0x15E, the target = list[% count]; none: +0x3C88 = 70 + %70."""
        v = t['vars']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
        CU.into_list(run, lst)
        pick = []
        for sp in lst:
            if sp is t:
                continue
            if get_speed(run, sp) != 0.0:
                continue
            if sp == SS.CURSOR:
                pick.append(sp)                           # (its adj[2] is -1: no flower)
                continue
            if not (SS.is_pet(sp) or SS.is_toy(sp)):
                continue
            pick.append(sp)
            if SS.get_adj(sp, 2) in (5, 0x1F) and SS.get_adj(sp, 7) in (6, 0xC):
                pick.append(sp)
                pick.append(sp)
        if pick:
            v['s3C88'] = _r(run, 0x15E) + 0x15E
            sp = pick[_r(run, len(pick))]
            if sp is not v['target']:
                self.set_target(t, sp)
        else:
            v['s3C88'] = _r(run, 70) + 70

    def _sprayed(self, run, t):
        """0x1000206A: the toys in the area (ToyzMatch, flags 0x10: the list cleared); one with
        adj[2] == 0x1C whose rect overlaps this one makes it take off (vslot 0x2F8)."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.ToyzMatch(SS.M_ALL), SS.F_CLEAR, run)
        for sp in lst:
            if SS.get_adj(sp, 2) == 0x1C and intersects(t['rect'], sp['rect']):
                self.take_off(run, t)

    def _delete(self, run, t):
        """AlpoSprite::SetShouldIBeDeleted(1) (vslot 0x6C) 0x00522760: to the Crib (as
        Red_Butterfly.FBug._delete); the rest of RunUpdate still runs."""
        t['vars']['delete'] = True
        run.event(t, 'delete')
        run.move_to_crib(t)


# ------------------------------------------------------------------------------ class 0
AWAY = ('AwayB', 'AwayC', 'AwayA', 'AwayD', 'AwayE', 'AwayF')      # table 0x10007154
GROW = ('GrowA', 'GrowB', 'UsedC', 'UsedD', 'UsedE', 'UsedF')      # table 0x10007184
# the areas whose GetIsIndoor (vslot 0x3C; Area 0x00526E90: true) says false
OUTDOOR = ('Adoption_Center', 'Arabia', 'Back_Yard', 'Beach', 'Editor', 'Gypsy_Circus', 'Snow_Scene',
           'South_Seas_Island', 'Wild_West')


class T(SpriteBowl):
    """Sprite_Bowl_F1: a pot that grows two levels (eaten: back down); in bloom, outdoors, it calls
    butterflies.  Not overridden: InitToyResources, PlayFoleySound (AlpoSprite's), SetRush and the
    rest of Sprite_Bowl (toybeh/_sprite_bowl.py).

    ctor 0x10002470: Sprite_Bowl's (its one rand()), then capacity +0x3C70 = 5, level +0x3C78 = 2, left
      +0x3C74 = 60, filled +0x3C7C = 1, bite +0x3C88 = 10, the timer +0x3C84 = %0x380 + 0xE0, +0x3C90 (ticks
      to the next butterfly) = %0x46 + 0x46 (2 rand())."""

    ADJ = ((2, 5, None), (6, 3, None), (7, 0xC, None), (8, 75, 11), (9, 55, 11), (10, 30, 5),
           (12, 0, None), (0x1C, 100, None))             # InitToyExtraCode 0x10002690

    def __init__(self, run, t):
        super().__init__(run, t)
        self.t = t                      # GetEatOffset reads the sprite (goalsolo passes `a` only)
        v = t['vars']
        v['s3C70'], v['s3C78'], v['s3C74'], v['b3C7C'] = 5, 2, 0x3C, True
        v['s3C88'] = 10
        v['s3C84'] = _r(run, 0x380) + 0xE0
        v['s3C90'] = _r(run, 0x46) + 0x46

    def run_always(self, run, t):
        """RunAlways 0x10002750 (Host +4): AlpoSprite's; grabbed -> done.  In the case: not filled ->
        left 100, level 0; adj 7 == 6 -> adj 0x11 = 0 (neither ever happens: filled is 1, adj 7 0xC).
        The timer counted down to 0 with a level left: level - 1, left = (capacity - level) * 100 /
        capacity, the timer = quick refills ? %0x38 + 0x70 : %0xE0 + 0x380 (ONE rand()), quick refills
        - 1, the host's EOpen 3 -> PushGroup(Grow[level]), SetDirty(1)."""
        alpo_run_always(t)
        if grabbing(t):
            return
        v = t['vars']
        in_case = bool(v.get('in_case'))
        if in_case:
            if not v['b3C7C']:
                v['s3C74'], v['s3C78'] = 100, 0
            if self.get_adj(t, 7) == 6:
                self.set_adj(t, 0x11, 0)
        v['s3C84'] = max(v['s3C84'] - 1, 0)
        if not (v['s3C70'] and v['s3C78'] and v['b3C7C'] and v['s3C84'] == 0):
            return
        v['s3C78'] = max(v['s3C78'] - 1, 0)
        v['s3C74'] = cdiv((v['s3C70'] - v['s3C78']) * 100, v['s3C70'])
        v['s3C84'] = _r(run, 0x38) + 0x70 if v['s3C80'] else _r(run, 0xE0) + 0x380
        v['s3C80'] = max(v['s3C80'] - 1, 0)
        if in_case:
            return                      # the shelf's frame is chosen by FixRects: nothing new to draw
        if host_eopen3(run, t):
            t['player'].push_group(GROW[v['s3C78']])
        t['xs_dirty'] = t['xs_whole'] = True

    def update(self, run, t):
        """RunUpdate 0x10002910 (Host +8): AlpoSprite::RunUpdate; grabbed by the cursor or held at a
        ball (+0x3320) -> the stack empty: PushGroup(Grabbed[level]); else, level < 2: +0x3C90 counted down;
        at 0 it is %0x348 + 0x1A4 and, the area not GetIsIndoor and fewer than 5 butterflies in it
        (GetHostSize(AdjMatch adj 2 == 3)), a new one: DLLNew(2, Flowers.toy, 1), InitToy(1, NULL), a point
        just outside the playpen (as Back Yard's 0x10001E6B, but after InitToy), SetDrawPoint, SetTarget(this)
        (vslot 0x2F0), Oberon::MoveAlpoToHere.  Then UpdateFilmstripAndRect."""
        self.alpo_run_update(run, t)
        v = t['vars']
        g = grabbing(t)
        if g is not None and (g == 'cursor' or v.get('s3320') is not None):
            if t['player'].empty():
                t['player'].push_group(GRABBED[v['s3C78']])
        elif v['s3C78'] < 2:
            if v['s3C90']:
                v['s3C90'] -= 1
            else:
                v['s3C90'] = _r(run, 0x348) + 0x1A4
                if (run.name in OUTDOOR or run.user is not None and not run.user.indoor) and SS.AdjMatch(SS.M_ALL, [(2, SS.T_EQ, 3)]).count_match(run.area) < 5:
                    self.call_butterfly(run, t)
        run.update_filmstrip_and_rect(t)

    @staticmethod
    def call_butterfly(run, t):
        """0x10002B10."""
        q = run.dll_new('Flowers', 1)
        run.init_toy(q, True)
        pp = run.playpen
        if _r(run, 2):
            x = pp[2] + 10 if _r(run, 2) else -10
            y = _r(run, pp[3])
        else:
            x = _r(run, pp[2])
            y = pp[3] + 10 if _r(run, 2) else -10
        run.beh[q['id']].set_target(q, t)
        run.place_toy(q, x, y)
        run.number_sprites()

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound: AlpoSprite's 0x00522EC0 (the food bowls' is their DLLs' own)."""
        play_foley_sound(run, t, kind, flavor)

    def get_eat_offset(self, a):
        """GetEatOffset 0x10002C30 (vslot 0x25C): the Catnip Plant's 0x100012F0."""
        t = self.t
        v = a if abs(a) <= 0x40 else (0x80 if a > 0x40 else -0x80) - a
        return (-cdiv(v, 4), t['rect'][1] - get_draw_point(t)[1] + 5)

    def away_index(self, run, t):
        """MoveAwayFrameTo 0x10002CC0 (vslot 0x2D0): Away[level]'s first frame (the table starts B, C, A)."""
        return t['away'].comment_index(AWAY[t['vars']['s3C78']])


CLASSES = {1: BFly}

FIXTURES = [
    # it grows from the buds to full bloom, is carried about, and calls butterflies
    {'name': 'Back Yard: the Flowers grow, bloom and call butterflies', 'scene': 'Back_Yard', 'seed': 2, 'product': 2,
     'ticks': 1500, 'place': [['Flowers', [500, 560], {'s3C84': 60, 's3C80': 2, 's3C90': 30}]],
     'mouse': {'20': [['press', 500, 560]], '26': [['move', 420, 540]], '40': [['release', 420, 540]]}},
]
