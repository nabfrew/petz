"""Healthy Treat Box (Toyz/Healthy Treat Box.toy, catz4; the Toy Closet): mirror faithful/toybeh/Healthy_Treat_Box.js.

The Bone Treat Box's code bytes (tools/toybeh/Bone_Treat_Box.py: the same vtables 0x10003880 /
0x10003528 and addresses) with its own strips (TBox_L1, Trea_L1) and adj values:
  box InitToyExtraCode 0x10001310 (`first`): [(2, 32), (6, 9), (7, 28), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 15, 11), (26, 5, 11)] -> 6 rand().
  treat InitToyExtraCode 0x100011F0 (`first`): [(2, 33), (6, 9), (7, 0), (8, 5, 6), (9, 5, 11), (10, 28, 5), (11, 70, 11), (12, 100), (13, 90, 11), (23, 15, 11), (26, 15, 11)] -> 7 rand().
"""
from toybeh.Bone_Treat_Box import T as Box, Treat as BoneTreat

BOX_ADJ = [(2, 32), (6, 9), (7, 28), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 15, 11), (26, 5, 11)]
TREAT_ADJ = [(2, 33), (6, 9), (7, 0), (8, 5, 6), (9, 5, 11), (10, 28, 5), (11, 70, 11), (12, 100), (13, 90, 11), (23, 15, 11), (26, 15, 11)]


class T(Box):
    ADJ = BOX_ADJ


class Treat(BoneTreat):
    BASE = 'TREA_L1'
    ADJ = TREAT_ADJ

    @staticmethod
    def name_of(index):
        return 'Healthy Treat'


CLASSES = {1: Treat}
