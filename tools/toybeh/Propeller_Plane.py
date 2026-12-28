"""Propeller Plane (Toyz/Propeller Plane.toy, PLAN_B1 + PLAN_B1B; the Toy Closet's): mirror
faithful/toybeh/Propeller_Plane.js.

A plain ToySprite (main vtable 0x10004550, Host vtable 0x1000451C) with two filmstrips, one a
direction: PLAN_B1 flies left, PLAN_B1B right (the same groups).
  ctor 0x10001C30: +0x365C / D / E, +0x3660 = 1; the wait off the screen +0x3C70 = -1; the heading
    +0x3BE0 = PI; the path +0x3C80 = NULL.  +0x3C74 flying left, +0x3C78 the speed the manoeuvre
    started at, +0x3C84 / +0x3C88 the path's step / length, +0x3C8C / +0x3C90 the strips.
A throw (dropped at a speed of 30 or more) takes it off the physics: RunUpdate moves it along its
heading and plays random manoeuvres (loops, barrel rolls, banks, U-turns), each with a path of
(turn, speed factor) steps, losing 4.0 of speed after each while on the screen; below 20.0 it
lands.  Leaving the screen it turns round and comes back at another height 0 to 11 frames later
(a sound, and the pets hear event 5).

The constants (static init 0x10001010..; the initialisers run under Unicorn): PI 0x10006418,
PI / 2 0x10006408, 2 PI 0x10006428, 0x10004478 = 4.0, 0x10004470 = 20.0, 0x10004888 = 10.0,
0x10004468 = 30.0.  The paths, built at load by 0x10001120 / 0x10001330 / 0x10001540 / 0x10001A40.
rand() draws: InitToyExtraCode(first) 7; a manoeuvre 1 + 1 for its sound (0..2 FlyA: none); foley 6
one; a turn back 2; a landing 1; coming back 1.
"""
from scenebeh._engine import cdiv, cmod, get_draw_point, intersects, smooth_polar_offset
from toybeh import _foley as F
from toybeh._grab import GrabToy, distance, toy_run_clicks_dropped, toy_run_clicks_grabbed
from toybeh.Red_Boomerang import PI, wrap_pi, set_draw_point
from toybeh.White_Pillow import init_adj

HALF_PI = PI / 2                    # 0x10006408
K_THROW = 20.0 + 10.0               # 0x10004470 + 0x10004888
K_FLY = 20.0                        # 0x10004470
K_LOSS = 4.0                        # 0x10004478
K_MOVE = 30.0                       # 0x10004468
U = 0.031415926535                  # 0x10004480

ADJ = [(2, 0x22), (6, 5), (7, 8), (8, 40, 11), (9, 75, 11), (10, 18, 5), (0x13, 30, 11), (0x19, 30, 11),
       (0x1A, 35, 11), (0x22, 90, 11)]


def _at(n, steps):
    return [steps.get(i, (0.0, 0.0)) for i in range(n)]


# (heading change, speed factor; 0.0 = the speed stays) a frame
BANK_UP = _at(24, {1: (U + U, 0.0), 2: (U + U, 0.0), 3: (U + U, 0.0),
                   20: (-(U + U), 0.0), 21: (-(U + U), 0.0), 22: (-(U + U), 0.0)})       # 0x10006448
BANK_DOWN = _at(24, {1: (-U, 0.0), 2: (-U, 0.0), 3: (-U, 0.0),
                     20: (U + U, 0.0), 21: (U + U, 0.0), 22: (U + U, 0.0)})              # 0x100065C8
_LOOP = [(-4, 1.1), (-4, 1.2), (-4, 1.3), (-4, 1.4), (-2, 1.5), (2, 1.4), (4, 1.3), (12, 1.2), (7, 1.2), (7, 1.1),
         (7, 1.05), (7, 1.0), (8, 0.9), (7, 0.8), (7, 0.7), (7, 0.6), (7, 0.5), (7, 0.45), (7, 0.4), (8, 0.035),
         (7, 0.3), (7, 0.25), (8, 0.2), (9, 0.25), (8, 0.35), (9, 0.45), (8, 0.55), (8, 0.65), (5, 0.75), (6, 0.8),
         (5, 0.85), (6, 0.9), (5, 0.95), (6, 1.0), (5, 1.05), (6, 1.1), (6, 1.15), (3, 1.08), (3, 1.0), (0, 0.0),
         (-2, 1.0), (-2, 1.0), (-2, 1.0)]
LOOP = [(n * U, k) for n, k in _LOOP]                                                    # 0x10006748
U_TURN = ([(0.0, k) for k in (1.0, 0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.0)]
          + [(PI, 0.1)] + [(0.0, k) for k in (0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 0.0, 0.0, 0.0)])  # 0x10006040
PATHS = {'up': BANK_UP, 'down': BANK_DOWN, 'loop': LOOP, 'turn': U_TURN}
# the jump table 0x100024FC: the group, its path, its sound's first index and how many (one draw)
MANOEUVRES = [('FlyA', None, 0, 0)] * 3 + [
    ('BankUpA', 'up', 0, 0), ('BankDownA', 'down', 0, 5), ('LoopA', 'loop', 3, 2), ('BarrelRollA', None, 3, 2),
    ('UTurnA', 'turn', 0, 2)]


class T(GrabToy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 's3C70': -1, 's3BE0': PI,
                          's3C74': True, 's3C78': 0.0, 's3C80': None, 's3C84': 0})

    def init_resources(self, run, t):
        """InitToyResources 0x10001F20: ToySprite's (PLAN_B1), PLAN_B1B, then the strip of its
        direction (speed 0: left), Reset(0)."""
        super().init_resources(run, t)
        v = t['vars']
        v['strips'] = [(t['strip'], t['player'])]
        t['strip'] = run.toy_strip(t['toy'], 'PLAN_B1B')
        run.new_player(t)
        t['player'].cur = 0
        v['strips'].append((t['strip'], t['player']))
        self.choose_strip(run, t)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10002050."""
        if first:
            init_adj(self, run, t, ADJ)

    # -- the direction ---------------------------------------------------------------------
    def flies_left(self, t):
        """0x10002A90: the heading wrapped; outside [-PI / 2, PI / 2], or no speed -> left."""
        v = t['vars']
        a = v['s3BE0'] = wrap_pi(v['s3BE0'])
        return a > HALF_PI or -HALF_PI > a or v.get('s3BD8', 0.0) == 0.0

    def choose_strip(self, run, t):
        """0x10002E70: +0x3C74 = its direction, +0x3C78 = the speed, the strip +0x3C2C, Reset(0)."""
        v = t['vars']
        v['s3C74'] = self.flies_left(t)
        v['s3C78'] = v.get('s3BD8', 0.0)
        t['strip'], t['player'] = v['strips'][0 if v['s3C74'] else 1]
        t['frame'] = t['player'].cur                         # Draw reads the strip's own +0x1A
        t['player'].reset(False)

    def straighten(self, t):
        """0x10002B40: the heading PI or 0.0, by its direction."""
        t['vars']['s3BE0'] = PI if self.flies_left(t) else 0.0

    # -- the flight ------------------------------------------------------------------------
    def manoeuvre(self, run, t):
        """0x10002250: one of eight (rand() [draw]), its path and its sound."""
        v = t['vars']
        group, path, snd, n = MANOEUVRES[cmod(run.rand() >> 2, 8)]
        v['s3C84'] = 0
        v['s3C80'] = path
        if n:
            F.play_sound_index(run, t, cmod(run.rand() >> 2, n) + snd)
        self.choose_strip(run, t)
        t['player'].push_group(group)

    def next_step(self, run, t, back):
        """0x10002520(back), the frame stack empty: `back` not set (on or off the screen as it is):
        the draw rect off the screen rect (g_ShlGlobals+0x2AC) -> it turns round there: a height
        within a quarter of the screen's of its own, between 1/4 and 3/4 [draw], the heading reversed,
        just outside that side, the wait +0x3C70 = 0..11 [draw], SetDrawPoint; on it -> the speed
        -= 4.0.  Then a speed below 20.0 -> it lands: its strip, LandA, RestingA, SetClipable(1),
        SetPhysical(1), sound 5 / 6 [draw]; else the next manoeuvre."""
        v = t['vars']
        L, T_, R, B = run.playpen
        r = t['rect']
        if not back:
            if not intersects(r, run.playpen):
                _, y0 = get_draw_point(t)
                q = cdiv(B - T_, 4)
                y = cmod(run.rand() >> 2, q + q) - q + y0
                y = max(min(y, 3 * q), q)
                half = cdiv(r[2] - r[0], 2)
                if self.flies_left(t):
                    x, v['s3BE0'] = L - half - 2, 0.0
                else:
                    x, v['s3BE0'] = half + R + 2, PI
                v['s3C70'] = cmod(run.rand() >> 2, 12)
                set_draw_point(run, t, x, y)
                return
            v['s3BD8'] -= K_LOSS
        if v['s3BD8'] < K_FLY:
            self.choose_strip(run, t)
            t['player'].push_group('LandA')
            t['player'].push_group('RestingA')
            v['clipable'] = True
            v['physical'] = True
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 2) + 5)
        else:
            self.manoeuvre(run, t)

    def update(self, run, t):
        """Host RunUpdate 0x10002900: AlpoSprite::RunUpdate; GetPhysical -> only
        UpdateFilmstripAndRect.  Flying: the wait +0x3C70 > 0 -> one less, nothing else; 0 -> it is
        back: sound rand() % 5 [draw], PushEventToAllPetz(5, this, g_CursorSprite, 0); -1 from then
        on.  SmoothPolarOffset(speed, heading) (vslot 0x2CC); frames left -> the path's next step
        (0x100021D0: the heading turned by it, the other way round when flying right; its factor not
        0.0 -> the speed = +0x3C78 x it), else next_step."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if not self.get_physical(run, t):
            if v['s3C70'] > 0:
                v['s3C70'] -= 1
            else:
                back = v['s3C70'] == 0
                v['s3C70'] = -1
                if back:
                    F.play_sound_index(run, t, cmod(run.rand() >> 2, 5))
                    run.event(t, 'petEventFrom', 5, 'cursor')
                smooth_polar_offset(t, v['s3BD8'], v['s3BE0'])
                if t['player'].empty():
                    self.next_step(run, t, back)
                elif v['s3C80'] is not None and v['s3C84'] < len(PATHS[v['s3C80']]):
                    a, k = PATHS[v['s3C80']][v['s3C84']]
                    v['s3BE0'] = v['s3BE0'] + a if v['s3C74'] else v['s3BE0'] - a
                    if k != 0.0:
                        v['s3BD8'] = v['s3C78'] * k
                    v['s3C84'] += 1
        run.update_filmstrip_and_rect(t)

    # -- the cursor ------------------------------------------------------------------------
    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10002E60: ToySprite::RunClicksGrabbed(group): caught in flight it stays
        off the physics, and its flight goes on in the hand."""
        toy_run_clicks_grabbed(run, self, t, group)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10002F70: slower than 30.0 -> its strip, ToySprite::RunClicksDropped,
        SetClipable(1), SetPhysical(1).  Else it takes off (0x10002C90): SetClipable(0),
        SetPhysical(0); n = min(_ftol(the cursor's move this frame - 30.0) / 25, 7) + 1; +0x3C70 = -1;
        the heading level; speed = 2n + 20.0; Reset(0); a manoeuvre; PlayFoleySound(6, -1);
        PushEventToAllPetz(5, this, +0x3C50, 0)."""
        v = t['vars']
        if K_THROW > v['s3BD8']:
            self.choose_strip(run, t)
            toy_run_clicks_dropped(run, self, t, dropped, resting)
            v['clipable'] = True
            v['physical'] = True
            return
        v['clipable'] = False
        v['physical'] = False
        n = min(cdiv(int(distance(run) - K_MOVE), 25), 7) + 1
        v['s3C70'] = -1
        self.straighten(t)
        v['s3BD8'] = float(n + n) + K_FLY
        t['player'].reset(False)
        self.manoeuvre(run, t)
        self.foley(run, t, 6, -1)
        run.event(t, 'petEventFrom', 5, v.get('f3C50'))

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002160 (vslot 0x2AC): 6 -> sound rand() % 3; else AlpoSprite's."""
        if kind == 6:
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 3))
        else:
            F.play_foley_sound(run, t, kind, flavor)


FIXTURES = [
    # thrown to the left; it flies about (off the screen and back) until it lands; caught in flight
    # and thrown again, then let go slowly
    {'name': 'Family Room: Propeller Plane thrown, flies off, comes back, lands', 'scene': 'Family_Room', 'seed': 15,
     'product': 2, 'ticks': 270, 'place': [['Propeller Plane', [700, 560]]],
     'mouse': {'10': [['press', 700, 560]], '14': [['move', 660, 500]], '16': [['move', 500, 400]],
               '17': [['release', 380, 360]], '200': [['press', 628, 350]], '203': [['move', 700, 450]],
               '204': [['release', 780, 500]], '242': [['press', 775, 575]], '250': [['release', 775, 575]]}},
]
