"""Sprite_Ball, the exe's rolling-ball class (mirror: faithful/toybeh/_sprite_ball.js).

Used as is (Host RunUpdate = Sprite_Ball::RunUpdate) by Rubber Star Ball, Rubber Duo Ball, Hair
Ball, Jingle Ball, Soccer Ball, Tennis Ball, Red And Yellow Circus Ball, Striped Circus Ball; Yarn
Ball calls it from its own RunUpdate.  (Beach Ball has its own RunUpdate.)

  ctor 0x0056F9C0 (after ToySprite's): bytes +0x365C/+0x365D/+0x365E/+0x3660 = 1, +0x366C = 5
    (not used by anything modelled here), byte +0x3C70 = 1 ('fresh': lets a non-empty frame stack
    live one tick at rest).  No rand().
  RunUpdate 0x0056FB60 (Host vtable +8): see SpriteBall.ball_run_update.
  InitToyResources / Draw: ToySprite's / AlpoSprite's.
"""
import math

from toybeh._toy import Toy

PI = math.pi     # 0x006441B8, copied from 0x005A3B20 by the static initializer 0x0056F8E0


def grabbing(t):
    """GetGrabbing (vslot 0x220) 0x00520A50: +0x3C40 (the cursor, or a pet: AttachSprite's SetGrabbing)."""
    return t['vars'].get('s3C40')


class SpriteBall(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Ball ctor 0x0056FA75

    def __init__(self, run, t):
        """Sprite_Ball::Sprite_Ball 0x0056F9C0: +0x365C (baskable, Sprite_Bask::GetDropTest) /
        +0x365D / +0x365E / +0x3660 = 1 (0x0056FA5D..), +0x3C70 = 1."""
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True})
        t['vars']['b3C70'] = True

    def update(self, run, t):
        """Host RunUpdate slot = Sprite_Ball::RunUpdate 0x0056FB60."""
        self.ball_run_update(run, t)

    def ball_run_update(self, run, t):
        """Sprite_Ball::RunUpdate 0x0056FB60:
          AlpoSprite::RunUpdate;
          grabbed (vslot 0x220) -> UpdateFilmstripAndRect only;
          speed (+0x3BD8) > 3.0 (0x0059C110) and GetBounced (vslot 0x1DC, +0x3BA0) -> Reset(0);
          frame stack not empty: speed == 0 and not fresh -> Reset(0), UpdateFilmstripAndRect,
            return; else fresh = 0;
          stack empty, speed > 0 and the toy's host (+0x3B68) an Area (__RTDynamicCast Host ->
            Area): by the heading (+0x3BE0) one roll group, the fast one when speed > 5.0
            (0x0059ABA8): pi/2 < a -> UsedB/UsedA; 0 < a <= pi/2 -> UsedD/UsedC;
            -pi/2 < a <= 0 -> UsedF/UsedE; a <= -pi/2 -> UsedH/UsedG; then PlayFoleySound(5, -1)
            (vslot 0x2AC);
          UpdateFilmstripAndRect (vslot 0x1FC)."""
        self.alpo_run_update(run, t)
        if grabbing(t):
            run.update_filmstrip_and_rect(t)
            return
        v, pl = t['vars'], t['player']
        speed = v['s3BD8']
        if speed > 3.0 and v['s3BA0']:
            pl.reset(False)
        if not pl.empty():
            if speed == 0.0 and not v['b3C70']:
                pl.reset(False)
            else:
                v['b3C70'] = False
            run.update_filmstrip_and_rect(t)
            return
        if not speed > 0.0 or not run.in_area(t):
            run.update_filmstrip_and_rect(t)
            return
        a = v['s3BE0']
        fast = speed > 5.0
        if PI * 0.5 < a:
            pl.push_group('UsedB' if fast else 'UsedA')
        if not PI * 0.5 < a and a > 0.0:
            pl.push_group('UsedD' if fast else 'UsedC')
        if not a > 0.0 and PI * -0.5 < a:
            pl.push_group('UsedF' if fast else 'UsedE')
        if not PI * -0.5 < a:
            pl.push_group('UsedH' if fast else 'UsedG')
        self.foley(run, t, 5, -1)
        run.update_filmstrip_and_rect(t)
