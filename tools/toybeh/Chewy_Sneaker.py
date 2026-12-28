"""Chewy Sneaker (Toyz/Chewy Sneaker.toy, byte-identical on both CDs): mirror faithful/toybeh/Chewy_Sneaker.js.

The Wool Chew Doll's class (tools/toybeh/Wool_Chew_Doll.py: GetSprite PetzNew(0x3C7C) +
Sprite_Chew::Sprite_Chew 0x005727F0, SetUsed = Sprite_Chew::SetUsed 0x00572980, Host RunUpdate
ToySprite's) with its own DLL code:
  InitToyExtraCode 0x10001120 (`first`): adj 2 = 7, 6 = 3, 7 = 10, 8 = 35+r%11, 9 = 35+r%11,
    10 = 50+r%5, 11 = 65+r%11, 19 = 90+r%11, 23 = 35+r%11, 24 = 35+r%11, 26 = 20+r%11 -> 8 rand().
  PlayFoleySound 0x10001250: kind 0 -> PlaySoundIndex((rand()>>2) % 2 + 2, 0, 100, 0, 0); kinds 1
    and 5 -> PlaySoundIndex((rand()>>2) % 2, ...) (no surface sound); else AlpoSprite's.
"""
from toybeh import Wool_Chew_Doll as C
from toybeh._foley import play_foley_sound, play_sound_index

FIXTURES = [{'scene': 'Back_Yard', 'name': 'Chewy Sneaker dropped', 'ticks': 120, 'seed': 3,
             'place': [['Chewy Sneaker', [300, 250]]]}]


class T(C.T):
    ADJ = [(2, 7), (6, 3), (7, 10), (8, 35, 11), (9, 35, 11), (10, 50, 5), (11, 65, 11), (19, 90, 11),
           (23, 35, 11), (24, 35, 11), (26, 20, 11)]

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001250."""
        if kind == 0:
            play_sound_index(run, t, (run.rand() >> 2) % 2 + 2, False, 100, 0, 0)
        elif kind in (1, 5):
            play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)
