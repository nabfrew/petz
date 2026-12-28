"""Hermit Crab (Toyz/Hermit Crab.toy, identical on both CDs; mirror: faithful/toybeh/Hermit_Crab.js).

Class derived from Sprite_Crab.  DLL overrides: InitToyExtraCode 0x10001120, PlayFoleySound
0x100011F0 (a plain tail call of AlpoSprite::PlayFoleySound), GetNonGrabbableFlyingSprite
0x10001360 (true; pet/cursor query, not used here).  Inherited exe code: ctor Sprite_Crab
0x00574360 (one rand()), InitToyResources 0x005745E0 (base strip only), Host RunUpdate
0x00574730, SetUsed 0x00574460 (set_used).  Made by the Beach (randomToys
hermitCrab, tools/scenebeh/Beach.py make_beach_toy).

Fields (sprite-relative):
  s3C70  timer: ticks until it comes out (hidden) / goes back in (walking)
  s3C74  walking (out of the shell)          s3C75 waiting for the current group to end
  s3C76  slow mode (decelerating, WalkA); 0 = scuttle (WalkA/B/C by speed)
  s3C78  speed (double), s3C80 heading (double, radians)
"""
import math

import x87
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, set_draw_rect, horizon_at, clip_to_playpen
from scenebeh._engine import cdiv, cmod, intersects, get_draw_point, smooth_polar_offset

PI = math.pi                  # 0x00644438 (static init from 0x005A6240)
TWO_PI = 2 * math.pi          # 0x00644448 (from 0x005A6250)

FIXTURES = [{'scene': 'Beach', 'name': 'Hermit Crab, seed 18', 'choices': {'hermitCrab': True},
             'ticks': 2500, 'seed': 18, 'tick0': 100},
            {'scene': 'Beach', 'name': 'Hermit Crab, seed 7', 'choices': {'hermitCrab': True},
             'ticks': 2500, 'seed': 7, 'tick0': 100},
            # a click on the walking crab at tick 1001 (re-timed: the old click at 1101 (140, 393)
            # missed it): AlpoSprite::RunClicks picks it up for the frame (GetGrabbing, now +0x3C40)
            # -> back into its shell
            {'scene': 'Beach', 'name': 'Hermit Crab clicked', 'choices': {'hermitCrab': True},
             'ticks': 1300, 'seed': 18, 'tick0': 100, 'clicks': {'1001': [57, 586]}}]


def _r(run, n):
    return cmod(run.rand() >> 2, n)


class T(Toy):
    non_grabbable_flying = True                  # vslot 0x268 GetNonGrabbableFlyingSprite 0x10001360

    def __init__(self, run, t):
        """Sprite_Crab ctor 0x00574360: one rand() for the first hiding time."""
        super().__init__(run, t)
        v = t['vars']
        n = _r(run, 0x578) + 0xD2
        v['s3C78'] = 0.0
        v['s3C80'] = 0.0
        v['s3C74'] = False
        v['s3C75'] = False
        v['s3C76'] = True
        v['s3664'] = True             # no off-screen rescue in the physics
        v['s3C70'] = n
        v['f3667'] = True

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`; 4 rand() draws."""
        if not first:
            return
        self.set_adj(t, 2, 10)
        self.set_adj(t, 6, 0)
        self.set_adj(t, 7, 15)
        self.set_adj(t, 8, _r(run, 11) + 15)
        self.set_adj(t, 9, _r(run, 11) + 15)
        self.set_adj(t, 10, _r(run, 5) + 28)
        self.set_adj(t, 0x1A, _r(run, 11) + 15)
        self.set_adj(t, 0x24, 75)

    def _hide(self, run, t):
        """Back into the shell: timer 210 + rand()%1400, stopped, heading PI or 0 by a second
        rand(), Reset(0), PushGroup HideA."""
        v = t['vars']
        n = _r(run, 0x578) + 0xD2
        v['s3C78'] = 0.0
        v['s3C74'] = False
        v['s3C75'] = True
        v['s3C76'] = True
        v['s3C70'] = n
        v['s3C80'] = PI if _r(run, 2) == 0 else 0.0
        t['player'].reset(False)
        t['player'].push_group('HideA')

    def update(self, run, t):
        """Sprite_Crab::RunUpdate 0x00574730."""
        self.alpo_run_update(run, t)                           # AlpoSprite::RunUpdate (physics)
        v = t['vars']
        pl = t['player']
        if not v['s3C74']:
            self._hidden(run, t)
            run.update_filmstrip_and_rect(t)
            return
        # The pets (GetIsPetz, vslot 0x10) touching the crab: hide, then the walking code below
        # (timer - 1, still waiting).  No pets in the port.
        for q in list(run.area):
            if q.get('pet') and intersects(q['rect'], t['rect']):
                self._hide(run, t)
                break
        else:
            m = run.chist[0]         # g_ShlGlobals+0x2F8 / +0x2FC: the cursor, every tick
            r = t['rect']
            if r[0] <= m[0] < r[2] and r[1] <= m[1] < r[3]:
                self._hide(run, t)
                run.update_filmstrip_and_rect(t)
                return
        if v['s3C70'] == 0:                                    # 0x00574DE8
            self._hide(run, t)
            run.update_filmstrip_and_rect(t)
            return
        v['s3C70'] = max(v['s3C70'] - 1, 0)
        if v['s3C75']:
            if pl.empty():
                v['s3C75'] = False
            if v['s3C75']:
                run.update_filmstrip_and_rect(t)
                return
        if not v['s3C76']:                                     # scuttling
            s = (_r(run, 5) - 2) * 0.1 + v['s3C78']
            v['s3C78'] = 0.5 if not (0.5 <= s) else (s if s <= 6.0 else 6.0)
            v['s3C80'] = (_r(run, 3) - 1) * 0.1 + v['s3C80']
            if pl.empty():
                sp = v['s3C78']
                pl.push_group('WalkA' if not (1.5 <= sp) else ('WalkB' if not (3.0 <= sp) else 'WalkC'))
            if run.percent_chance(2):
                v['s3C76'] = True
        else:                                                  # slowing down
            s = v['s3C78'] - 0.2
            v['s3C78'] = 0.0 if not (0.0 <= s) else (s if s <= 4.0 else 4.0)
            v['s3C80'] = (_r(run, 5) - 2) * 0.1 + v['s3C80']
            if pl.empty() and run.percent_chance(5):
                pl.push_group('WalkA')
            if run.percent_chance(5):
                v['s3C76'] = False
        pp = run.playpen
        if not intersects(t['rect'], pp):                      # head back to the playpen centre
            cx, cy = cdiv(pp[2] + pp[0], 2), cdiv(pp[3] + pp[1], 2)
            x, y = get_draw_point(t)
            dy, dx = cy - y, cx - x
            v['s3C80'] = 0.0 if dy == 0 and dx == 0 else x87.atan2(dy, dx)
        while v['s3C80'] > PI:
            v['s3C80'] -= TWO_PI
        while v['s3C80'] < -PI:
            v['s3C80'] += TWO_PI
        smooth_polar_offset(t, v['s3C78'], v['s3C80'])         # vslot 0x2CC -> SetDrawPoint
        v['s3BB4'] = [0, 0, 0, 0]
        clip_to_playpen(run, t)
        r = t['rect']
        d = horizon_at(run, cdiv(r[2] + r[0], 2), cdiv(r[3] + r[1], 2)) - r[1]
        if d > 0:
            set_draw_rect(run, t, [r[0], r[1] + d, r[2], r[3] + d])
        run.update_filmstrip_and_rect(t)

    def _hidden(self, run, t):
        """In the shell (0x00574E37): grabbed -> timer 210 + rand()%1400.  Else timer 0 -> come
        out (timer 700 + rand()%140, heading by a second rand(), PushGroup CrabA, SetGrabable(0));
        else count down, and once the group after coming out ended, SetGrabable(1)."""
        v = t['vars']
        if self.get_grabbing(run, t):
            v['s3C70'] = _r(run, 0x578) + 0xD2
            return
        if v['s3C70'] == 0:
            n = _r(run, 0x8C) + 700
            v['s3C78'] = 0.0
            v['s3C74'] = True
            v['s3C75'] = True
            v['s3C76'] = True
            v['s3C70'] = n
            v['s3C80'] = PI if _r(run, 2) == 0 else 0.0
            t['player'].push_group('CrabA')
            v['f3667'] = False                              # SetGrabable (vslot 0x21C)
            return
        v['s3C70'] = max(v['s3C70'] - 1, 0)
        if not v['s3C75'] or not t['player'].empty():
            return
        v['s3C75'] = False
        v['f3667'] = True

    def set_used(self, run, t, who=None):
        """Sprite_Crab::SetUsed 0x00574460 (vslot 0x278): walking (+0x3C74) -> back into the
        shell (_hide: the same code, 2 rand()); else AlpoSprite::SetUsed."""
        if t['vars']['s3C74']:
            self._hide(run, t)
        else:
            Toy.set_used(self, run, t, who)

    def get_grabbing(self, run, t):
        """GetGrabbing (vslot 0x220) 0x00520A50: +0x3C40."""
        return t['vars'].get('s3C40')

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011F0 -> AlpoSprite::PlayFoleySound."""
        play_foley_sound(run, t, kind, flavor)
