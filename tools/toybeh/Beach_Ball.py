"""Beach Ball (Toyz/Beach Ball.toy, identical on both CDs; mirror: faithful/toybeh/Beach_Ball.js).

Class derived from Sprite_Ball (ctor 0x0056F9C0: +0x3C70 = 1); the DLL ctor (GetSprite
0x100017D0) zeroes +0x3C78 / +0x3C7C.  Overrides: InitToyExtraCode 0x100012C0, Host RunUpdate
0x10001400, PlayFoleySound 0x100016E0, RunClicksDropped 0x10001620 (the cursor's let-go).

Fields (sprite-relative; the DLL code addresses them Host-relative, sprite + 0x3430 + h):
  s3C70  byte  Sprite_Ball 'fresh' flag (ctor 1): lets a non-empty stack survive one tick at rest
  s3C78  int   roll level 0..2 (counts toward the speed class one step per tick)
  s3C7C  int   roll direction class (from the heading)
"""
import math

from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_surface_contact_sound, play_sound_index
from scenebeh._engine import cmod

PI = math.pi    # 0x10005648, copied from 0x10003420 by a static initializer (0x10001010)

# 0x10005140: group names by level + 2 * direction class.  The direction class is at least 3
# (see update), so only indices 7.. are reached; 9 and 10 are the pointers that follow the table
# in the DLL (no such groups: PushGroup is a no-op).
GROUPS = ('Aggressive', 'UsedA', 'UsedB', 'UsedE', 'UsedF', 'UsedC', 'UsedD', 'UsedG', 'UsedH',
          'Sprite_Ball_B2', 'XDownload')

FIXTURES = [{'scene': 'Beach', 'name': 'Beach Ball, seed 3', 'ticks': 300, 'seed': 3},
            {'scene': 'Beach', 'name': 'Beach Ball, seed 11', 'ticks': 300, 'seed': 11}]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Ball ctor 0x0056FA75

    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['s3C70'] = True           # Sprite_Ball ctor
        v['s3C78'] = 0              # DLL ctor 0x10001877
        v['s3C7C'] = 0              # 0x10001881

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012C0: only when `first`; 8 rand() draws."""
        if not first:
            return
        r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
        self.set_adj(t, 2, 1)
        self.set_adj(t, 6, 0)
        self.set_adj(t, 7, 8)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 9, r(11) + 15)
        self.set_adj(t, 10, 10)
        self.set_adj(t, 0x13, r(11) + 45)
        self.set_adj(t, 0x17, r(11) + 45)
        self.set_adj(t, 0x19, r(11) + 90)
        self.set_adj(t, 0x1A, r(11) + 90)
        self.set_adj(t, 0x1B, r(11) + 90)
        self.set_adj(t, 0x23, r(11) + 90)
        self.set_adj(t, 0x15, 30)

    def update(self, run, t):
        """Host RunUpdate 0x10001400."""
        self.alpo_run_update(run, t)                           # AlpoSprite::RunUpdate
        v = t['vars']
        if v.get('s3C40') is not None:                         # GetGrabbing (vslot 0x220) -> 0x10001609
            run.update_filmstrip_and_rect(t)
            return
        speed = v['s3BD8']
        self.set_adj(t, 10, 10 if speed < 20.0 else 20)       # friction by speed
        pl = t['player']                                       # +0x3C2C
        if not pl.empty():                                     # 0x100015D9
            if speed == 0.0 and not v['s3C70']:
                pl.reset(False)                                # Filmstrip::Reset(0)
            else:
                v['s3C70'] = False
            run.update_filmstrip_and_rect(t)
            return
        # stack empty
        # dynamic_cast<Area *>(+0x3B68 host): run.in_area.
        if not speed > 0.0 or not run.in_area(t):
            run.update_filmstrip_and_rect(t)
            return
        level = 0 if speed <= 1.0 else (1 if speed <= 10.0 else 2)
        a = PI + v['s3BE0']
        n = int((a + a) / PI)                                  # _ftol 0x100019DE
        cls = n if n > 3 else 3                                # original: max, not min
        if cls != v['s3C7C']:
            c = v['s3C78'] - 1
            v['s3C78'] = c
            if c <= 0:
                v['s3C78'] = 0
                v['s3C7C'] = cls
        else:
            if v['s3C78'] < level:
                v['s3C78'] += 1
            if v['s3C78'] > level:
                v['s3C78'] -= 1
        if v['s3C78'] != 0:
            pl.push_group(GROUPS[v['s3C78'] + v['s3C7C'] * 2])
        else:
            for _ in range(5):
                pl.push_group('RestingA')
        run.update_filmstrip_and_rect(t)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001620 (vslot 0x1A0): adj[10] = speed < 20.0 ? 10 : 20; the roll
        level +0x3C78 = speed > 1.0 ? (speed > 10.0 ? 2 : 1) : 0; the direction class +0x3C7C =
        max(_ftol((PI + heading) * 2 / PI), 3) (as RunUpdate); then ToySprite::RunClicksDropped."""
        from toybeh._grab import toy_run_clicks_dropped
        v = t['vars']
        speed = v['s3BD8']
        self.set_adj(t, 10, 10 if speed < 20.0 else 20)
        v['s3C78'] = 0 if not speed > 1.0 else (1 if not speed > 10.0 else 2)
        a = PI + v['s3BE0']
        n = int((a + a) / PI)                                  # _ftol 0x100019DE
        v['s3C7C'] = n if n > 3 else 3
        toy_run_clicks_dropped(run, self, t, dropped, resting)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100016E0 (jump table 0x10001784): kinds 0, 2 -> own sound
        rand()%2; 1, 4 -> PlaySurfaceContactSound (vslot 0x2B0), then own sound 2 + rand()%2;
        others -> AlpoSprite::PlayFoleySound."""
        if kind in (0, 2):
            play_sound_index(run, t, cmod(run.rand() >> 2, 2))
        elif kind in (1, 4):
            play_surface_contact_sound(run, t)
            play_sound_index(run, t, cmod(run.rand() >> 2, 2) + 2)
        else:
            play_foley_sound(run, t, kind, flavor)
