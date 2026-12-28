"""Cotton Candy Treat Box (Toyz/Cotton Candy Treat Box.toy): mirror faithful/toybeh/Cotton_Candy_Treat_Box.js.

The Bone Treat Box's classes (tools/toybeh/Bone_Treat_Box.py: Sprite_TBox / Sprite_Trea) with
their own adj values and strips (TBox_C2, Trea_C2), and two differences (`tools/dllvtbl.py
"game/catz4/Toyz/Cotton Candy Treat Box.toy" --find 0x005AC8B8 190 --host`):
  FixRects 0x10001410 (vslot 0x1B0): Sprite_TBox's with the inside rect's bottom = top + 5 on the
    case shelf (g_Case+0xC, 0x100014FE), + 10 elsewhere.
  no PlayFoleySound override: AlpoSprite::PlayFoleySound.
  box InitToyExtraCode 0x10001310 (6 rand()), treat InitToyResources 0x10001120 ("\\Art\\Sprites\\
  Toyz\\TBox_P1\\Trea_C2.flm", BEvent_Trea_C2), treat InitToyExtraCode 0x100011F0 (7 rand()).
rand() at creation: box 6 + treat 7 = 13.
"""
from toybeh.Bone_Treat_Box import T as Box, Treat as BoneTreat
from toybeh._toy import Toy

BOX_ADJ = [(2, 32), (6, 7), (7, 5), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 15, 11), (26, 5, 11)]
TREAT_ADJ = [(2, 33), (6, 7), (7, 5), (8, 5, 6), (9, 5, 11), (10, 28, 5), (11, 90, 11), (12, 100), (13, 10, 11),
             (23, 15, 11), (26, 15, 11)]


class T(Box):
    ADJ = BOX_ADJ
    CASE, FLOOR = 5, 10

    def foley(self, run, t, kind, flavor):
        """No override: AlpoSprite::PlayFoleySound."""
        Toy.foley(self, run, t, kind, flavor)


class Treat(BoneTreat):
    BASE = 'TREA_C2'
    ADJ = TREAT_ADJ

    @staticmethod
    def name_of(index):
        return 'Cotton Candy Treat'


CLASSES = {1: Treat}
