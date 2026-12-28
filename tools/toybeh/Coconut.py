"""Coconut (Toyz/Coconut.toy, identical on both CDs; mirror: faithful/toybeh/Coconut.js).

Class derived from Sprite_Shel (ctor 0x0057FE40: no field this port reads).  Overrides:
InitToyExtraCode 0x10001120 and PlayFoleySound 0x100011E0 (a plain tail call of
AlpoSprite::PlayFoleySound 0x00522EC0).  RunUpdate is ToySprite's (physics + filmstrip).
"""
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound
from scenebeh._engine import cmod

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Coconut', 'ticks': 300, 'seed': 3}]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Shel ctor 0x0057FEF5

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`; 4 rand() draws."""
        if not first:
            return
        r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
        self.set_adj(t, 2, 1)
        self.set_adj(t, 6, 9)
        self.set_adj(t, 7, 15)
        self.set_adj(t, 8, r(11) + 15)
        self.set_adj(t, 9, r(11) + 15)
        self.set_adj(t, 10, r(5) + 28)
        self.set_adj(t, 0x1A, r(11) + 15)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011E0 -> AlpoSprite::PlayFoleySound(kind, flavor)."""
        play_foley_sound(run, t, kind, flavor)
