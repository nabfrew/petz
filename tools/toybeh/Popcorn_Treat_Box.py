"""Popcorn Treat Box (Toyz/Popcorn Treat Box.toy): mirror faithful/toybeh/Popcorn_Treat_Box.js.

The Bone Treat Box's classes (tools/toybeh/Bone_Treat_Box.py) with their own adj values and strips
(TBox_P1, Trea_P1) and FixRects 0x100014C0 (vslot 0x1B0): the inside rect's bottom = top + 5 on
the case shelf (0x100015AE), + 10 elsewhere.  PlayFoleySound 0x10001410 is the Bone Treat Box's
(_sprite_box.box_foley, the same bytes).  box InitToyExtraCode 0x10001310 (6 rand()), treat
InitToyResources 0x10001120 ("\\Art\\Sprites\\Toyz\\TBox_P1\\Trea_P1.flm"), InitToyExtraCode
0x100011F0 (7 rand()).
rand() at creation: box 6 + treat 7 = 13.
"""
from toybeh.Bone_Treat_Box import T as Box, Treat as BoneTreat

BOX_ADJ = [(2, 32), (6, 0), (7, 5), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 15, 11), (26, 5, 11)]
TREAT_ADJ = [(2, 33), (6, 0), (7, 5), (8, 5, 6), (9, 5, 11), (10, 28, 5), (11, 90, 11), (12, 100), (13, 10, 11),
             (23, 15, 11), (26, 15, 11)]


class T(Box):
    ADJ = BOX_ADJ
    CASE, FLOOR = 5, 10


class Treat(BoneTreat):
    BASE = 'TREA_P1'
    ADJ = TREAT_ADJ

    @staticmethod
    def name_of(index):
        return 'Popcorn Treat'


CLASSES = {1: Treat}
