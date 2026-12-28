"""Sprite_Hoop (the Gold / Silver Hoop DLLs' exe class; mirror: faithful/toybeh/_sprite_hoop.js).

  ctor 0x005796D0: an empty XDLink list at +0x3C70, +0x366C = 5.
  GetHoldMagic 0x00579870 (vslot 0x208): (0xC0, 0x9A).
  RunUpdate 0x00579890 (Host +8): ToySprite::RunUpdate, then +0x3667 = the main strip's current
    group comment (+0x3C2C, +0x1C) is not "DroppedA" (strcmp, 0x00630B58).
  RunClicksDropped(a, b) 0x00579920 (vslot 0x1A0): the dropper +0x3C50 IsThisAPet (vslot 0x270)
    -> ToySprite::RunClicksDropped("RestingA", b) (no DroppedA bounce), else (a, b).
adj 2 = 0x28 (the DLLs' InitToyExtraCode) is what GoalJumpThroughHoop's Filter 0x004DF860 and
PlanJumpThroughHoop (tools/goalsolo2.py) look for.  No rand() of its own."""
import spritesearch as SS
from toybeh._grab import GrabToy, toy_run_clicks_dropped
from toybeh.White_Pillow import init_adj


class SpriteHoop(GrabToy):
    GRAB_CURS = 5             # +0x366C: ctor 0x0057978B
    HOLD_MAGIC = (0xC0, 0x9A)  # GetHoldMagic 0x00579870
    ADJ = ()

    def init_extra(self, run, t, first):
        """The DLL's InitToyExtraCode (Gold / Silver Hoop 0x100012B0): the adj table when `first`."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def update(self, run, t):
        """RunUpdate 0x00579890."""
        super().update(run, t)
        p = t.get('player')
        t['vars']['f3667'] = (p.comment if p is not None else '') != 'DroppedA'

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x00579920."""
        if SS.is_pet(t['vars'].get('f3C50')):
            dropped = 'RestingA'
        toy_run_clicks_dropped(run, self, t, dropped, resting)
