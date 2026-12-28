"""Sprite_HotC (the exe's mug: a SpriteDrinkable; mirror faithful/toybeh/_sprite_hotc.js).

ctor 0x00579A60: ToySprite's, SpriteDrinkable sub-object +0x3C70, +0x365C/+0x365D/+0x365E/
+0x3660 = 1, +0x366C (grab cursor) = 5, the level +0x3C74 = 0 (full; 1 drunk).  Groups by level:
Grabbed 0x00632248 (GrabbedA, GrabbedE), Dropped (DroppedA, DroppedE), Resting 0x00632258
(RestingA, RestingE), Animate 0x00632268 (AnimateA, AnimateE).
  Host RunUpdate 0x00579C20: AlpoSprite::RunUpdate + UpdateFilmstripAndRect (= Toy.update).
  SetUsed 0x00579C80 (vslot 0x278): the stack empty (+0x90 <= +0x98) -> PushGroup(Animate[lv]),
    PushGroup(Resting[lv]); then PlayFoleySound(1, -1) (vslot 0x2AC).
  AddInHostExtraCode 0x00579D80: the host dynamic_cast to AlpoSprite (0x00584FA2) with adj[0] 4
    or 5 (the case, the closets) -> level 0 (refilled); then ToySprite's.
  RemInHostExtraCode 0x00579DE0: ToySprite's with Grabbed[lv] / Resting[lv].
  GetEatOffset(a) 0x00579D20 (vslot 0x25C): a clamped to [-20, 20] (min first), (-(a / 4), -5).
  SpriteDrinkable: DoDrink(pet) 0x00579CE0 (its vslot 0): level 0 -> PushGroup("DrinkA"), level =
    1; IsMoreToDrink 0x00579D10 (vslot 4): level == 0 (tools/goalsolo.py drinkable_drink).
  RunClicksGrabbed 0x00579C40 / RunClicksDropped 0x00579C60: ToySprite's with Grabbed[lv] /
    Dropped[lv], Resting[lv] (the arguments ignored).
"""
from toybeh._toy import Toy
from scenebeh._engine import cdiv

GRABBED = ('GrabbedA', 'GrabbedE')
DROPPED = ('DroppedA', 'DroppedE')
RESTING = ('RestingA', 'RestingE')
ANIMATE = ('AnimateA', 'AnimateE')


class SpriteHotC(Toy):
    GRAB_CURS = 5           # +0x366C
    DRINKABLE = True        # dynamic_cast<SpriteDrinkable *> (tools/goalsolo.py)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 's3C74': 0})

    def set_used(self, run, t, who=None):
        """Sprite_HotC::SetUsed 0x00579C80."""
        p, lv = t['player'], t['vars']['s3C74']
        if p.empty():
            p.push_group(ANIMATE[lv])
            p.push_group(RESTING[lv])
        self.foley(run, t, 1, -1)

    def run_clicks_grabbed(self, run, t, group):
        """Sprite_HotC::RunClicksGrabbed 0x00579C40."""
        from toybeh._grab import toy_run_clicks_grabbed
        toy_run_clicks_grabbed(run, self, t, GRABBED[t['vars']['s3C74']])

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_HotC::RunClicksDropped 0x00579C60."""
        from toybeh._grab import toy_run_clicks_dropped
        lv = t['vars']['s3C74']
        toy_run_clicks_dropped(run, self, t, DROPPED[lv], RESTING[lv])

    def add_in_host_extra(self, run, t, host_open):
        """Sprite_HotC::AddInHostExtraCode 0x00579D80 (the host marked in vars['add_host'] by the
        port's caseshelf / closet, as for Sprite_Bowl)."""
        if t['vars'].get('add_host') in ('case', 'closet'):
            t['vars']['s3C74'] = 0
        Toy.add_in_host_extra(self, run, t, host_open)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_HotC::RemInHostExtraCode 0x00579DE0."""
        lv = t['vars']['s3C74']
        Toy.rem_in_host_extra(self, run, t, GRABBED[lv], RESTING[lv])

    @staticmethod
    def get_eat_offset(a):
        """Sprite_HotC::GetEatOffset 0x00579D20."""
        a = a if a < 20 else 20
        a = a if a > -20 else -20
        return (-cdiv(a, 4), -5)

    def do_drink(self, run, t, pet=None):
        """Sprite_HotC::DoDrink 0x00579CE0."""
        v = t['vars']
        if v['s3C74'] == 0:
            t['player'].push_group('DrinkA')
            v['s3C74'] = 1

    def is_more_to_drink(self, run, t):
        """Sprite_HotC::IsMoreToDrink 0x00579D10."""
        return t['vars']['s3C74'] == 0
