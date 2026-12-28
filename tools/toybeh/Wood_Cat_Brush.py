"""Wood Cat Brush.toy (Brus_C1, catz4; the case shelf's slot 4 for Catz and both): mirror
faithful/toybeh/Wood_Cat_Brush.js.

GetSprite: 0x3C7C bytes + Sprite_Brus::Sprite_Brus 0x00572000.  The Blue Dog Brush's code
(tools/toybeh/Blue_Dog_Brush.py: Sprite_Brus::RunUpdate 0x00572190, SetUsed 0x00572350; the foley
0x10001270 is the same bytes) with its own adj table:
  InitToyExtraCode 0x10001120 (`first`): adj 2 = 6, 6 = 5, 7 = 12, 8 = 40+r%11, 9 = 55+r%11,
    10 = 28+r%5 (the Blue Dog Brush: 29), 19 / 23 / 24 / 26 = 15+r%11, 29 / 31 = 90+r%11 -> 9 rand().
  PlayFoleySound 0x10001270: kind 5 -> PlaySoundIndex((rand()>>2) % 4, 0, 100, 0, 0); else the
    exe default.
"""
from toybeh.Blue_Dog_Brush import T as Brush
from toybeh.White_Pillow import init_adj

ADJ = [(2, 6), (6, 5), (7, 12), (8, 40, 11), (9, 55, 11), (10, 28, 5), (19, 15, 11),
       (23, 15, 11), (24, 15, 11), (26, 15, 11), (29, 90, 11), (31, 90, 11)]


class T(Brush):
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`."""
        if first:
            init_adj(self, run, t, ADJ)
