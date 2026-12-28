"""Red Toy Car (Toyz/Red Toy Car.toy, AUTO_R1; the Toy Closet's): mirror faithful/toybeh/Red_Toy_Car.js.

A plain ToySprite (main vtable 0x10005508, Host vtable 0x100054D4) that drives about by itself, or
with the arrow keys (XSystem::NonTestingKeyIsPressed, asked once a finished action).
  ctor 0x10001120: +0x365C / D / E, +0x3660 = 1, +0x3663 = 0; the direction +0x3C70 = 1 (0 SE, 1 SW,
    2 NW, 3 NE), the next one +0x3C74 = -1, the action +0x3C78 = -1 (0 rest, 1 forward, 2 backward,
    3 fast, 4 turn, 5 beep), its beep +0x3C7C = rand() % 12, the actions to come +0x3C80 (a growing
    array), "the action is over" +0x3C8C = 1, the speed +0x3C90 = 0.0, the keyboard's countdown
    +0x3C98 = 0, left +0x3C9C, the bump countdown +0x3CA0 = 0, "turned" +0x3CA4, the engine running
    +0x3CAE = 0 and its sound's countdown +0x3CB0 = 0, hostile +0x3CB4 = rand() % 100 < 25, on the
    physics +0x3CB5 = 0.  2 rand().
  InitToyExtraCode 0x100014E0: first -> adj values (5 rand()); else GetInstData("%d's Beep" % the
    session id) -> +0x3C7C.  The dtor 0x10001310 writes it as "%s %d's Beep" (the name, the id), so
    a car keeps no beep: each session gives it another.  [ORIG-BUG OB-171]  Then +0x3CA6[i] =
    GetCommentIndex(Beeping*) + 1, the frames the beep sounds at.
  RemInHostExtraCode 0x10002D30 passes the Grabbed group as the resting one too.
  0x100028A0 (vslot 0x2F0, a hold point for a pet's mouth) has no caller in the exe or the DLL.

The constants: 10.0 (0x10005478 turning, 0x10005480 driving), 20.0 (0x10005488 fast), 0.5
(0x10005830 the acceleration), 0.01 (0x10005838); GetSpeed 0x100012B0 is always 10.0.
"""
import importlib

import cursorsprite as CU
import goalmanager as GM
import spritesearch as SS
from petsensors import brain_of
from scenebeh._engine import cdiv, cmod, get_draw_point
from toybeh import _foley as F
from toybeh._grab import CURSOR, GrabToy, toy_run_clicks_dropped, toy_run_clicks_grabbed
from toybeh._toy import Toy
from toybeh._toy_host import registry
from toybeh.Red_Boomerang import PI
from toybeh.White_Pillow import init_adj
from xstage import set_dirty

add_velocity = importlib.import_module('toybeh.Auto-Rolling_Ball').add_velocity

VK_LEFT, VK_UP, VK_RIGHT, VK_DOWN = 0x25, 0x26, 0x27, 0x28

ADJ = [(2, 0), (6, 2), (7, 8), (8, 35, 11), (9, 35, 11), (0xA, 30, 5), (0x1A, 25, 11), (0x20, 75, 11),
       (0x19, 0x3C), (0x23, 0x64), (0x24, 0x3C)]
GRABBED = ('GrabbedSE', 'GrabbedSW', 'GrabbedNW', 'GrabbedNE')     # 0x10007144
DROPPED = ('DroppedSE', 'DroppedSW', 'DroppedNW', 'DroppedNE')     # 0x10007154
RESTING = ('RestingSE', 'RestingSW', 'RestingNW', 'RestingNE')     # 0x10007164
DRIVING = ('DrivingSE', 'DrivingSW', 'DrivingNW', 'DrivingNE')     # 0x10007174
BEEPING = ('BeepingSE', 'BeepingSW', 'BeepingNW', 'BeepingNE')     # 0x10007184
# by direction: the next one that takes the first group, else the second (0x10001D66..)
TURNING = ((1, 'TurningSESW', 'TurningSENE'), (2, 'TurningSWNW', 'TurningSWSE'),
           (3, 'TurningNWNE', 'TurningNWSW'), (0, 'TurningNESE', 'TurningNENW'))
STEP = ((1, 1), (-1, 1), (-1, -1), (1, -1))          # x, y a unit of speed, by direction
REST, FORWARD, BACK, FAST, TURN, BEEP = 0, 1, 2, 3, 4, 5
TARGET = {REST: 0.0, FORWARD: 10.0, BACK: -10.0, FAST: 20.0, TURN: 10.0, BEEP: 0.0}
K_ACCEL = 0.5
HIT_ANGLE = (0.25, 0.75, -0.75, -0.25)               # x PI, by direction (0x10005858 .. 0x10005840)
K_HIT = 0.01
PLANS = ((1, 4, 1, 4, 1, 4), (2, 4, 2, 4, 2, 4), (1, 1, 4), (3, 3, 4))      # 0x10002A2C ..
MANUAL = 0x14


class T(GrabToy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 's3663': False,
                          's3C70': 1, 's3C74': -1, 's3C78': -1, 's3C7C': cmod(run.rand() >> 2, 12),
                          's3C80': [], 's3C8C': True, 's3C90': 0.0, 's3C98': 0, 's3C9C': False, 's3CA0': 0,
                          's3CA4': False, 's3CAE': False, 's3CB0': 0,
                          's3CB4': cmod(run.rand() >> 2, 100) < 0x19, 's3CB5': False})

    def _beep_key(self, t):
        return "%s %d's Beep" % (t['vars'].get('name') or t['toy'], t.get('sid', 0))

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100014E0.  [ORIG-BUG OB-171]"""
        v = t['vars']
        if first:
            init_adj(self, run, t, ADJ)
        else:
            reg = registry(run)
            if reg is not None:
                v['s3C7C'] = reg.get("%d's Beep" % t.get('sid', 0), v['s3C7C'])
        v['s3CA6'] = [t['strip'].comment_index(g) + 1 for g in BEEPING]

    def destroy(self, ob, run, t):
        """The dtor 0x10001310 at shutdown (tools/caseshelf.py destroy_toys): shl+0x2C, shl+0x30, not
        the screen saver, GetSaveable, !(+0x39AC & 0x200): shl+0x2D (shutting down) -> SetInstData, else
        DelInstData.  PORT: no screen saver; +0x39AC is not modelled (0).  [ORIG-BUG OB-171]"""
        v = t['vars']
        if not (ob.shl.f2C and ob.shl.f30) or not v.get('saveable', True):
            return
        if ob.shl.f2D:
            ob.reg.set(self._beep_key(t), v['s3C7C'])
        else:
            ob.reg.delete(self._beep_key(t))

    freed = destroy                              # freed in play (SceneRun.fix_should_i_be_deleted)

    def get_speed(self, run, t):
        """GetSpeed 0x100012B0 (vslot 0x280)."""
        return 10.0

    # -- the pieces of RunUpdate -------------------------------------------------------------
    def keys(self, run):
        """0x10003250 (vslot 0x300): an arrow key is down."""
        k = run.keys_down
        return VK_UP in k or VK_DOWN in k or VK_LEFT in k or VK_RIGHT in k

    def turned(self, t):
        """0x100012C0 (vslot 0x2F8): after a turn, Reset(0) once."""
        v = t['vars']
        if v['s3CA4']:
            v['s3CA4'] = False
            t['player'].reset(False)

    def ease(self, t, k):
        """The speed towards k by at most 0.5; False when it is k already."""
        v = t['vars']
        s = v['s3C90']
        if s == k:
            return False
        if s > k:
            v['s3C90'] = s - min(s - k, K_ACCEL)
        else:
            v['s3C90'] = s + min(k - s, K_ACCEL)
        return True

    def push(self, t, group, n=1):
        for _ in range(n):
            t['player'].push_group(group)

    def plan(self, run, t):
        """0x10002930 (vslot 0x2F4): the next actions: the arrow keys' (up, down, left, right, the
        first that is down; 20 more plans at rest after the last), else one of the four fixed ones or
        five random ones, each once or (never a turn) twice.  1 or 1 + 10 rand()."""
        v, k = t['vars'], run.keys_down
        lst = v['s3C80']
        if VK_UP in k:
            v['s3C98'] = MANUAL
            lst.append(FORWARD)
        elif VK_DOWN in k:
            v['s3C98'] = MANUAL
            lst.append(BACK)
        elif VK_LEFT in k or VK_RIGHT in k:
            v['s3C98'] = MANUAL
            v['s3C9C'] = VK_LEFT in k
            lst.append(TURN)
        elif v['s3C98'] != 0:
            v['s3C98'] -= 1
            lst.append(REST)
        else:
            n = cmod(run.rand() >> 2, 5)
            if n <= 3:
                lst.extend(PLANS[n])
                return
            for _ in range(5):
                a = cmod(run.rand() >> 2, 6)
                b = (run.rand() >> 2) & 1
                lst.extend((a, a) if b and a != TURN else (a,))

    def hit(self, t):
        """The actions after it ran into something: beep, the other way, turn (0x1000240D / 0x100030DC)."""
        v = t['vars']
        t['player'].reset(False)
        v['s3C80'] = [BEEP, BACK if v['s3C90'] > 0.0 else FORWARD, TURN]
        v['s3C90'] = 0.0
        v['s3C78'] = -1
        v['s3C8C'] = True
        v['s3CB0'] = 0
        v['s3CAE'] = False

    def _b2b(self, run):
        shl = getattr(run, 'shl', None)
        return shl is not None and bool(getattr(shl, 'b2B', 0))

    def bump(self, run, t):
        """0x10002D50 (vslot 0x2FC): while driving.  The countdown +0x3CA0 > 0 -> one less, nothing
        else.  The first other sprite of the area (Match(0), flags 8) that overlaps the draw rect less
        (20, 40, 20, 20):
          a pet, the frame count a multiple of 14: GetOtherSuitablePet (its vslot 0x428) finds
            another -> hostile (or the pet asleep, vslot 0x314) and not shl+0x2B -> sound 0x1E,
            PushEventToAllPetz(9, this, g_EmptySprite, 0); else percentChance(40) [draw] and not
            shl+0x2B -> the pet's PushEvent(0x26, g_EmptySprite, the other): it blames the other pet;
          (a pet at any other frame falls through to the toy test: nothing;)
          a toy with adj[8] < 100 nobody holds: unless GetRooted, AddVelocity(2 x the speed, the
            direction's angle + rand2(-50, 50) x 0.01) [draw, also when rooted]; its SetUsed(this);
            without the keyboard: hit, +0x3CA0 = 20;
        then (any sprite) sound 10 + rand() % 3 [draw]."""
        v = t['vars']
        if v['s3CA0'] != 0:
            v['s3CA0'] -= 1
            return
        dr = t['rect']
        r = [dr[0] + 0x14, dr[1] + 0x28, dr[2] - 0x14, dr[3] - 0x14]
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), SS.F_AREAS, run)
        CU.into_list(run, lst)                               # the cursor's rect is a point: it bumps into the hand too
        for q in lst:
            if q is t:
                continue
            qr = run.cursor_rect if q is CURSOR else q['rect']
            if r[0] < qr[2] and r[1] < qr[3] and r[2] > qr[0] and r[3] > qr[1]:
                break
        else:
            return
        if SS.is_pet(q) and run.tick % 14 == 0:
            br = brain_of(q)                                 # PORT: a pet without a brain knows no other
            other = br.get_other_suitable_pet() if br is not None else None
            if other is not None:
                if (v['s3CB4'] or br.are_we_asleep()) and not self._b2b(run):
                    F.play_sound_index(run, t, 0x1E)
                    run.event(t, 'petEvent', 9)
                elif run.percent_chance(0x28) and not self._b2b(run):
                    br.push_event(0x26, GM.EMPTY_SPRITE, other)
        elif SS.is_toy(q) and SS.get_adj(q, 8) < 100 and not self._held(run, q):
            a = PI * HIT_ANGLE[v['s3C70']]
            a = float(cmod(run.rand() >> 2, 101) - 50) * K_HIT + a
            qb = run.beh.get(q['id'])
            if qb is not None:
                if not self._rooted(run, q, qb):
                    add_velocity(q, v['s3C90'] + v['s3C90'], a)
                qb.set_used(run, q, t)
            if v['s3C98'] == 0:
                self.hit(t)
                v['s3CA0'] = 0x14
        F.play_sound_index(run, t, cmod(run.rand() >> 2, 3) + 10)

    def _held(self, run, q):
        """GetSpriteHoldingThis 0x005267C0 != NULL (as the Auto-Rolling Ball's)."""
        if q['vars'].get('s3C40') == CURSOR:
            return True
        pets = []
        SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(SS.M_ALL), 0, run)
        return any(SS.control_sprite(p) is q for p in pets)

    def _rooted(self, run, q, qb):
        f = getattr(qb, 'get_rooted', None)                  # vslot 0x264
        return bool(f(run, q)) if f is not None else False

    # -- RunUpdate ---------------------------------------------------------------------------
    def update(self, run, t):
        """Host RunUpdate 0x10001740: AlpoSprite::RunUpdate; not in the user's hand: act.  Then, held
        or not: the beep's frame, the engine, the move; UpdateFilmstripAndRect (vslot 0x1FC)."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if v.get('s3C40') is None:
            self.act(run, t)
        if t['player'].cur in v['s3CA6']:                    # 0x1000205E
            F.play_sound_index(run, t, v['s3C7C'] + 0x13)
            run.event(t, 'petEvent', 9 if v['s3C7C'] == 0xB and not self._b2b(run) else 6)
        self.engine(run, t)
        if v['s3C90'] != 0.0 and not (v['s3C78'] == TURN and v['s3C8C']):
            self.move(run, t)
        run.update_filmstrip_and_rect(t)

    def act(self, run, t):
        """0x10001777..0x1000205E: an arrow key down (and the keyboard not yet its driver) ends the
        action; frames left: the speed eases towards the action's (forward, backward, fast: bump
        first); none left: the action goes on with one more Driving group until the speed is right,
        then its last groups: rest: Resting x (rand() % 5 + 1, or 1 by keyboard); turn: the Turning
        group and the new direction; beep: Beeping x (rand() % 3 + 1).  Over and the frames shown:
        the next action, planned when there is none (or an arrow key is down); driving: Driving x
        (rand() % 5 + 1, or 1); a turn: the next direction, left or right by rand() & 1 or the key,
        PushEventToAllPetz(6, this, g_EmptySprite, 0)."""
        v, p = t['vars'], t['player']
        if self.keys(run) and v['s3C98'] == 0 and not v['s3C8C']:
            v['s3C8C'] = True
        if not p.empty() and v['s3C78'] >= 0:
            a = v['s3C78']
            if a in (FORWARD, BACK, FAST):
                self.bump(run, t)
            self.ease(t, TARGET[a])                          # also after a hit: 0.0 -> 0.5
        if p.empty() and not v['s3C8C'] and v['s3C78'] >= 0:
            a, d = v['s3C78'], v['s3C70']
            if a in (FORWARD, BACK, FAST):
                v['s3C8C'] = True
            else:
                self.turned(t)
                if self.ease(t, TARGET[a]):
                    p.push_group(DRIVING[d])
                else:
                    if a == REST:
                        self.push(t, RESTING[d], 1 if v['s3C98'] != 0 else cmod(run.rand() >> 2, 5) + 1)
                    elif a == TURN:
                        k, g1, g2 = TURNING[d]
                        p.push_group(g1 if v['s3C74'] == k else g2)
                        v['s3C70'] = v['s3C74']
                        v['s3CA4'] = True
                    else:
                        self.push(t, BEEPING[d], cmod(run.rand() >> 2, 3) + 1)
                    v['s3C8C'] = True
        if not p.empty() or not v['s3C8C']:
            return
        v['s3C8C'] = False
        if self.keys(run):
            v['s3C80'] = []
        if not v['s3C80']:
            self.plan(run, t)
        a = v['s3C78'] = v['s3C80'].pop(0)
        if a == TURN:
            d = v['s3C70']
            if v['s3C98'] != 0:
                d += -1 if v['s3C9C'] else 1
            else:
                d += 1 if (run.rand() >> 2) & 1 else -1
            v['s3C74'] = d % 4
            run.event(t, 'petEvent', 6)
        elif FORWARD <= a <= FAST:
            self.turned(t)
            self.push(t, DRIVING[v['s3C70']], 1 if v['s3C98'] != 0 else cmod(run.rand() >> 2, 5) + 1)

    def engine(self, run, t):
        """0x100020DF: the engine's sound: its countdown; standing: off (0x11 / 0x12, 16 ticks); moving:
        on (0xD / 0xE, 16 ticks), then running (0xF / 0x10, 18 ticks).  One rand() each."""
        v = t['vars']
        if v['s3CB0'] != 0:
            v['s3CB0'] -= 1
        elif v['s3C90'] == 0.0:
            if v['s3CAE']:
                F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 0x11)
                v['s3CAE'] = False
                v['s3CB0'] = 0x10
        elif v['s3CAE']:
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 0xF)
            v['s3CB0'] = 0x12
        else:
            F.play_sound_index(run, t, ((run.rand() >> 2) & 1) + 0xD)
            v['s3CB0'] = 0x10
            v['s3CAE'] = True

    def move(self, run, t):
        """0x100021F4: the draw rect along the direction by (int) the speed (written straight into
        +0x140, SetDirty(1)); then into the area's GetWorldBoundary, its top (not GetFalling) the
        horizon at the car's point less half its height: right, bottom, left, top in turn.  Shifted ->
        SetDrawRect and, without the keyboard, hit and sound 10 + rand() % 3 [draw]."""
        v = t['vars']
        x, y = get_draw_point(t)
        d = int(v['s3C90'])
        sx, sy = STEP[v['s3C70']]
        x, y = x + sx * d, y + sy * d
        r = t['rect']
        dx, dy = x - cdiv(r[0] + r[2], 2), y - cdiv(r[1] + r[3], 2)
        t['rect'] = r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
        set_dirty(t, True)
        L, T_, R, B = F.world_boundary(run)
        if not v.get('s3BA2'):
            T_ = F.horizon_at(run, x, y) - cdiv(r[3] - r[1], 2)
        l, t_, r_, b = r
        out = False
        if r_ > R:
            l, r_, out = l + R - r_, R, True
        if b > B:
            t_, b, out = t_ + B - b, B, True
        if l < L:
            l, r_, out = L, r_ + L - l, True
        if t_ < T_:
            t_, b, out = T_, b + T_ - t_, True
        if not out:
            return
        F.set_draw_rect(run, t, [l, t_, r_, b])
        if v['s3C98'] == 0:
            self.hit(t)
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 3) + 10)

    def do_physics(self, run, t):
        """DoPhysics 0x10001660 (vslot 0x2C0): GetDropped -> +0x3CB5 = 0, then 1 unless the draw point is
        in [L, R) x [the area's smooth horizon, B) and the speed +0x3BD8 <= 0.0; set, that speed 0.0
        and the draw rect's bottom below the horizon -> 0; still set -> AlpoSprite::DoPhysics."""
        v = t['vars']
        L, _, R, B = run.playpen
        H = F.smooth_horizon_at(run)
        if run.toy_services(self).dropped(t):
            x, y = get_draw_point(t)
            v['s3CB5'] = not (L <= x < R and H <= y < B and not v['s3BD8'] > 0.0)
        if v['s3CB5']:
            if v['s3BD8'] == 0.0 and t['rect'][3] > H:
                v['s3CB5'] = False
            else:
                Toy.do_physics(self, run, t)

    # -- the cursor, the host ----------------------------------------------------------------
    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10002740."""
        v = t['vars']
        toy_run_clicks_grabbed(run, self, t, GRABBED[v['s3C70']])
        v.update(s3C80=[], s3C90=0.0, s3C78=-1, s3C8C=True)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10002790: ... and it beeps."""
        v = t['vars']
        toy_run_clicks_dropped(run, self, t, DROPPED[v['s3C70']], RESTING[v['s3C70']])
        v.update(s3C80=[BEEP], s3C90=0.0, s3C78=-1, s3C8C=True, s3CB0=0, s3CAE=False)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x10002D30."""
        g = GRABBED[t['vars']['s3C70']]
        Toy.rem_in_host_extra(self, run, t, g, g)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10002C50 (vslot 0x2AC): 0 -> sound rand() % 5; 1 -> PlaySurfaceContactSound,
        then 5 + rand() % 5; 4 -> 10 + rand() % 3; else AlpoSprite's."""
        if kind == 0:
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 5))
        elif kind == 1:
            F.play_surface_contact_sound(run, t)
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 5) + 5)
        elif kind == 4:
            F.play_sound_index(run, t, cmod(run.rand() >> 2, 3) + 10)
        else:
            F.play_foley_sound(run, t, kind, flavor)


FIXTURES = [
    # by itself: every action, the edges, the balls it runs into; picked up and dropped
    {'name': 'Family Room: Red Toy Car drives about, bumps a coconut, carried', 'scene': 'Family_Room', 'seed': 4,
     'product': 2, 'ticks': 400, 'place': [['Red Toy Car', [500, 640]], ['Coconut', [440, 690]]],
     'mouse': {'310': [['press', 368, 930]], '314': [['move', 420, 850]], '320': [['release', 460, 800]]}},
    # by the arrow keys: right (a turn), up, left, down; then twenty plans at rest
    {'name': 'Family Room: Red Toy Car driven with the arrow keys', 'scene': 'Family_Room', 'seed': 2,
     'product': 2, 'ticks': 330, 'place': [['Red Toy Car', [500, 640]]],
     'mouse': {'10': [['keydown', 0x26]], '50': [['keyup', 0x26], ['keydown', 0x27]], '90': [['keyup', 0x27], ['keydown', 0x28]],
               '130': [['keyup', 0x28], ['keydown', 0x25]], '170': [['keyup', 0x25], ['keydown', 0x26]],
               '250': [['keyup', 0x26]]}},
]
