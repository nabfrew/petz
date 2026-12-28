"""Tumbleweedz (Toyz/Tumbleweedz.toy, Sprite_Ball_T2, base Ball_T2; made by Wild_West's own code,
not its `toys` list): mirror faithful/toybeh/Tumbleweedz.js.

DLL class (ctor 0x10001120, main vtable 0x100034E0, Host vtable 0x100034AC).
  ctor: +0x3663 = 0 (var s3663: no ledges), +0x366A = 0; physical untouched (1).
  InitToyResources 0x100013B0: Ball_T2.flm (+0x1A = 0; no _Away strip), z bias +0x3B70 = -50000,
    sounds, BEvent.
  InitToyExtraCode 0x100012D0: adj values with 3 rand() when `first`; then always the roll
    direction +0x3C70 = (rand()>>2) & 1 (var 'left'; 1 rand() even when restored) and +0x3C74 = 1.
  Host RunUpdate 0x10001650: grabbed -> physical = 1; AlpoSprite::RunUpdate; then
    physical: when the filmstrip's stack is empty, percentChance(1) and speed == 0.0 -> StartRoll
      0x10001540;
    rolling (not physical): SmoothPolarOffset(speed, angle); when the stack is empty: inside the
      playpen -> percentChance(50) ? (sound (rand()>>2) % 5, "RollingLeft"/"RollingRight" by
      +0x3C70) : physical = 1; outside -> physical = 1 and percentChance(20) ->
      SetShouldIBeDeleted(1).
    UpdateFilmstripAndRect.
  StartRoll 0x10001540: physical = 0; percentChance(50) ? (+0x3C70 = 1, "RollingLeft", angle =
    pi (0x10005268)) : (+0x3C70 = 0, "RollingRight", angle = 0.0); speed = ((rand()>>2) & 7) + 12;
    sound (rand()>>2) % 5; percentChance(20) -> sound ((rand()>>2) & 1) + 5.
  PlayFoleySound 0x10001840: kinds 0, 1, 4 -> sound (rand()>>2) % 3; others ->
    AlpoSprite::PlayFoleySound.
"""
import math

from toybeh._toy import Toy
from scenebeh._engine import smooth_polar_offset


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars']['s3663'] = False                   # 0x100011DF
        t['vars']['left'] = 0                        # +0x3C70

    def init_resources(self, run, t):
        """InitToyResources 0x100013B0: the base strip (loaded by make_toy) and z -50000."""
        t['z'] = -50000                              # +0x3B70 (0x100014A8)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012D0."""
        if first:
            self.set_adj(t, 2, 0x49)
            self.set_adj(t, 6, 9)
            self.set_adj(t, 7, 12)
            self.set_adj(t, 8, 100)
            self.set_adj(t, 9, (run.rand() >> 2) % 11 + 15)
            self.set_adj(t, 10, 20)
            self.set_adj(t, 26, (run.rand() >> 2) % 11 + 15)
            self.set_adj(t, 27, (run.rand() >> 2) % 11 + 90)
        t['vars']['left'] = (run.rand() >> 2) & 1
        t['vars']['s3C74'] = True                    # +0x3C74 byte (not read by the DLL)

    def update(self, run, t):
        """Host RunUpdate 0x10001650."""
        v = t['vars']
        if v.get('s3C40') is not None:               # GetGrabbing (vslot 0x220)
            v['physical'] = True
        self.alpo_run_update(run, t)
        fp = t['player']
        if self.get_physical(run, t):
            if fp.empty() and run.percent_chance(1) and v['s3BD8'] == 0.0:
                self.start_roll(run, t)
        else:
            smooth_polar_offset(t, v['s3BD8'], v['s3BE0'])   # vslot 0x2CC
            if fp.empty():
                r = t['rect']
                L, T_, R, B = run.playpen
                if r[0] < R and r[1] < B and r[2] > L and r[3] > T_:
                    if run.percent_chance(50):
                        run.sound(t, (run.rand() >> 2) % 5, 0, 100, 0, 0)
                        fp.push_group('RollingLeft' if v['left'] else 'RollingRight')
                    else:
                        v['physical'] = True
                else:
                    v['physical'] = True
                    if run.percent_chance(20):
                        self.set_should_i_be_deleted(run, t)     # vslot 0x6C: AlpoSprite's 0x00522760
        run.update_filmstrip_and_rect(t)

    def start_roll(self, run, t):
        """0x10001540."""
        v = t['vars']
        v['physical'] = False
        if run.percent_chance(50):
            v['left'] = 1
            t['player'].push_group('RollingLeft')
            v['s3BE0'] = math.pi                     # SetAngle(0x10005268 = pi)
        else:
            v['left'] = 0
            t['player'].push_group('RollingRight')
            v['s3BE0'] = 0.0
        v['s3BD8'] = float(((run.rand() >> 2) & 7) + 12)     # SetSpeed (fild)
        run.sound(t, (run.rand() >> 2) % 5, 0, 100, 0, 0)
        if run.percent_chance(20):
            run.sound(t, ((run.rand() >> 2) & 1) + 5, 0, 100, 0, 0)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001840."""
        if 0 <= kind <= 1 or kind == 4:
            run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0)
            return
        super().foley(run, t, kind, flavor)
