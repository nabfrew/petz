"""Green Flying Disk (Dogz CD only: game/dogz4/Toyz/Green Flying Disk.toy; mirror:
faithful/toybeh/Green_Flying_Disk.js).

Class derived from Sprite_Toss (ctor 0x005822A0: +0x3C70..+0x3C80 = 0, +0x3C84 flying = 0,
+0x3C85 a string).  DLL overrides: InitToyExtraCode 0x10001120, PlayFoleySound 0x10001230.
Inherited exe code: Host RunUpdate = Sprite_Toss::RunUpdate 0x00582480, RunClicksDropped =
Sprite_Toss::RunClicksDropped 0x00582950 (cursor: SetPhysical(0), SetFlyingLoop), slot 0x2F0 =
Sprite_Toss::SetFlyingLoop 0x00582AB0.

Sprite_Toss::RunUpdate: AlpoSprite::RunUpdate, then if GetPhysical (vslot 0x170, +0x3669) only
UpdateFilmstripAndRect.  The non-physical branch is the flight after a cursor throw
(RunClicksDropped with speed >= 30): see fly.

Fields (sprite-relative): s3C70 the bob (-5..5), s3C74 the passes left, s3C78 the off-screen
delay, s3C7C the landing countdown, s3C80 the flight's frame count, s3C84 landing (byte), s3C85
the flying loop's group name (ctor "", SetFlyingLoop: "UsedA" / "UsedB").
"""
import math
from toybeh._toy import Toy
from toybeh._foley import (play_foley_sound, play_surface_contact_sound, play_sound_index,
                           surface_adj_at)
from scenebeh._engine import cdiv, cmod, get_draw_point, set_draw_point, smooth_polar_offset
from toybeh._foley import horizon_at
from spritesearch import CURSOR

PI = math.pi                    # 0x006449F8 (from 0x005ACBC8 by a static initializer 0x005821C0)
HALF_PI = math.pi / 2           # 0x006449E8 (0x005ACBD0)
TWO_PI = 2.0 * math.pi          # 0x00644A08 (0x005ACBD8)
K_FLY = 20.0                    # 0x005ACBE8
K_MOVE = 30.0                   # 0x005ACBE0
K_THROW = K_FLY + 10.0          # 0x005ACBE8 + k_FudgerSwingGravity 0x00599198

FIXTURES = [{'scene': 'Beach', 'name': 'Green Flying Disk', 'ticks': 300, 'seed': 5},
            # the user throws it (AlpoSprite::RunClicks, toybeh/_grab.py): picked up at tick 5, let
            # go at tick 10 moving 50 pixels a frame -> RunClicksDropped's throw: passes, SetFlyingLoop,
            # the flight (fly), the landing (DroppedA, RestingA, foley 1) at tick 55
            {'scene': 'Beach', 'name': 'the user throws the disk', 'ticks': 120, 'seed': 3, 'product': 1,
             'mouse': {'5': [['press', 140, 350]], '8': [['move', 170, 340]], '9': [['move', 220, 320]],
                       '10': [['release', 270, 300]]}}]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        for k in ('s3C70', 's3C74', 's3C78', 's3C7C', 's3C80'):  # Sprite_Toss ctor
            v[k] = 0
        v['s3C84'] = False
        v['s3C85'] = ''                 # strcpy of "" (0x00639F68)
        v['f365E'] = True               # +0x365E holeable (Sprite_Toss ctor 0x00582357)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`; 7 rand() draws."""
        if not first:
            return
        r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
        self.set_adj(t, 2, 0x22)
        self.set_adj(t, 6, 3)
        self.set_adj(t, 7, 8)
        self.set_adj(t, 8, r(11) + 40)
        self.set_adj(t, 9, r(11) + 75)
        self.set_adj(t, 10, r(5) + 18)
        self.set_adj(t, 0x13, r(11) + 55)
        self.set_adj(t, 0x19, r(11) + 90)
        self.set_adj(t, 0x1A, r(11) + 35)
        self.set_adj(t, 0x22, r(11) + 90)

    def update(self, run, t):
        """Sprite_Toss::RunUpdate 0x00582480."""
        self.alpo_run_update(run, t)
        if not self.get_physical(run, t):
            self.fly(run, t)
        run.update_filmstrip_and_rect(t)

    def set_flying_loop(self, run, t, b):
        """Sprite_Toss::SetFlyingLoop(b) 0x00582AB0 (vslot 0x2F0): +0x3C85 = b ? "UsedB" :
        ((rand() >> 2) % 4 == 0 ? "UsedA" : "UsedB") (one draw when b is false)."""
        if b:
            t['vars']['s3C85'] = 'UsedB'
        else:
            t['vars']['s3C85'] = 'UsedA' if cmod(run.rand() >> 2, 4) == 0 else 'UsedB'

    def fly(self, run, t):
        """Sprite_Toss::RunUpdate 0x005824B0..0x00582945 (not physical: thrown):
          the delay +0x3C78 > 0 -> counts down, nothing else;
          +0x3C7C = max(+0x3C7C - 1 (landing) / + 1, 0); speed +0x3BD8 = 2 passes + 20.0;
          SmoothPolarOffset(speed, heading) (vslot 0x2CC); the bob +0x3C70 = clamp((rand() >> 2) %
          3 + bob - 1, landing ? 0 : -5, 5), the draw point moved down by it (SetDrawPoint);
          the stack empty: landing and +0x3C7C == 0 -> DroppedA, RestingA, SetClipable(1),
          SetPhysical(1), speed 30.0, foley(1, -1); else PushGroup(+0x3C85);
          the flight's first frame (+0x3C80 was 0) -> foley(6, -1), PushEventToAllPetz(5, this,
          g_CursorSprite, 0);
          not landing and the draw rect wholly off the playpen (g_ShlGlobals+0x2AC): SetFlyingLoop(0);
          q = playpen height / 4, y = clamp((rand() >> 2) % 2q - q + y, q, 3q); heading in
          (-pi/2, pi/2) -> back in from past the right edge (x = r + w/2 + 2) heading pi, else from
          past the left (x = l - w/2 - 2) heading 0; heading wrapped into [-pi, pi]; bob = -bob;
          passes - 1: more -> +0x3C7C = 0; the last -> +0x3C7C = (+0x3C7C > 10 ? (rand() >> 2) %
          (c / 2) + c / 4 : 10), landing = 1, y below the horizon (area vslot 0x6C at the point)
          or (rand() >> 2) % 100 + horizon + 100; then delay 14, +0x3C80 = 0, SetDrawPoint(x, y)."""
        v = t['vars']
        if v['s3C78'] != 0:
            v['s3C78'] -= 1
            return
        c = v['s3C7C'] - 1 if v['s3C84'] else v['s3C7C'] + 1
        v['s3C7C'] = c if c > 0 else 0
        speed = float(v['s3C74'] * 2) + K_FLY
        v['s3BD8'] = speed
        smooth_polar_offset(t, speed, v['s3BE0'])              # vslot 0x2CC
        lo = 0 if v['s3C84'] else -5
        b = cmod(run.rand() >> 2, 3) + v['s3C70'] - 1
        b = b if b < 5 else 5
        b = b if b > lo else lo
        v['s3C70'] = b
        x, y = get_draw_point(t)                               # vslot 0x34
        y += b
        set_draw_point(t, x, y)                                # vslot 0x38
        pl = t['player']
        if pl.empty():
            if v['s3C84'] and v['s3C7C'] == 0:
                pl.push_group('DroppedA')
                pl.push_group('RestingA')
                v['clipable'] = True                           # SetClipable(1) (vslot 0x164)
                v['physical'] = True                           # SetPhysical(1) (vslot 0x174)
                v['s3BD8'] = K_THROW
                self.foley(run, t, 1, -1)
            else:
                pl.push_group(v['s3C85'])
        n = v['s3C80']
        v['s3C80'] = n + 1
        if n == 0:
            self.foley(run, t, 6, -1)
            run.event(t, 'petEventFrom', 5, CURSOR)            # PushEventToAllPetz(5, this, g_CursorSprite, 0)
        if v['s3C84']:
            return
        r = t['rect']
        L, T_, R, B = run.playpen                              # g_ShlGlobals+0x2AC
        if r[0] < R and r[1] < B and r[2] > L and r[3] > T_:
            return
        self.set_flying_loop(run, t, False)
        q = cdiv(B - T_, 4)
        ny = cmod(run.rand() >> 2, 2 * q) - q + y
        ny = ny if ny < 3 * q else 3 * q
        ny = ny if ny > q else q
        a = v['s3BE0']
        if -HALF_PI < a and a < HALF_PI:
            nx = cdiv(r[2] - r[0], 2) + R + 2
            v['s3BE0'] = a = PI
        else:
            nx = L - cdiv(r[2] - r[0], 2) - 2
            v['s3BE0'] = a = 0.0
        if a > PI:
            a -= TWO_PI
            while a > PI:
                a -= TWO_PI
        if -PI > a:
            a += TWO_PI
            while -PI > a:
                a += TWO_PI
        v['s3BE0'] = a
        v['s3C70'] = -v['s3C70']
        v['s3C74'] -= 1
        if v['s3C74'] != 0:
            v['s3C7C'] = 0
        else:
            c = v['s3C7C']
            v['s3C7C'] = cmod(run.rand() >> 2, cdiv(c, 2)) + cdiv(c, 4) if c > 10 else 10
            v['s3C84'] = True
            h = horizon_at(run, nx, ny)                        # g_CurrentArea vslot 0x6C
            if ny < h:
                ny = cmod(run.rand() >> 2, 100) + h + 100
        v['s3C78'] = 14
        v['s3C80'] = 0
        set_draw_point(t, nx, ny)                              # vslot 0x38

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Toss::RunClicksDropped 0x00582950 (vslot 0x1A0): speed < 30.0 (20.0 + 10.0) ->
        ToySprite::RunClicksDropped, SetClipable(1), SetPhysical(1).  Else the throw (no foley,
        no AlpoSprite::RunClicksDropped): SetClipable(0), SetPhysical(0), bob 0; passes +0x3C74 =
        min(_ftol(cursor move - 30.0) / 25, 7) + 1 (the move: sqrt of g_ShlGlobals +0x300 - +0x2F8,
        +0x304 - +0x2FC); +0x3C78 / +0x3C7C / +0x3C80 = 0, landing 0; speed = 2 passes + 20.0;
        SetFlyingLoop(1) (vslot 0x2F0); Reset(0), PushGroup(+0x3C85); PushEventToAllPetz(5, this,
        +0x3C50, 0)."""
        from toybeh._grab import distance, toy_run_clicks_dropped
        v = t['vars']
        if not v['s3BD8'] >= K_THROW:
            toy_run_clicks_dropped(run, self, t, dropped, resting)
            v['clipable'] = True
            v['physical'] = True
            return
        v['clipable'] = False
        v['physical'] = False
        v['s3C70'] = 0
        k = cdiv(int(distance(run) - K_MOVE), 25)              # _ftol, then the C /25
        v['s3C74'] = (k if k < 7 else 7) + 1
        v['s3C78'] = v['s3C7C'] = v['s3C80'] = 0
        v['s3C84'] = False
        v['s3BD8'] = float(v['s3C74'] * 2) + K_FLY
        self.set_flying_loop(run, t, True)
        t['player'].reset(False)
        t['player'].push_group(v['s3C85'])
        run.event(t, 'petEventFrom', 5, v.get('f3C50'))

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001230: kind 0 -> own sound 3; kind 1 -> PlaySurfaceContactSound
        (vslot 0x2B0), then if the area's GetSurfaceAdjAt(GetDrawPoint()) is 3, own sound
        rand()%3; kind 6 -> own sound 4 + rand()%2; others -> AlpoSprite::PlayFoleySound."""
        if kind == 0:
            play_sound_index(run, t, 3)
        elif kind == 1:
            play_surface_contact_sound(run, t)
            x, y = get_draw_point(t)                           # vslot 0x34
            if surface_adj_at(run, x, y) == 3:                 # g_Oberon+0x10 vslot 0x68
                play_sound_index(run, t, cmod(run.rand() >> 2, 3))
        elif kind == 6:
            play_sound_index(run, t, cmod(run.rand() >> 2, 2) + 4)
        else:
            play_foley_sound(run, t, kind, flavor)
