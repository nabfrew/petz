"""Longhorn Skull (Toyz/Longhorn Skull.toy; the Wild West's toys): mirror faithful/toybeh/Longhorn_Skull.js.

A plain ToySprite DLL (vtable 0x100024A0; `tools/dllvtbl.py "game/catz4/Toyz/Longhorn Skull.toy" --find
0x005A3388 188 --host`): the ctor (after ToySprite::ToySprite) sets +0x3667 and +0x365D = 1
(0x100011C6); InitToyExtraCode 0x100012C0 (vslot 0x2E8): `first` -> the adj table below
(tools/toyadj.py), 2 rand(); PlayFoleySound 0x10001360 (vslot 0x2AC): a plain call of
AlpoSprite::PlayFoleySound.  RunUpdate ToySprite's.
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

ADJ = [(2, 57), (6, 0), (7, 15), (8, 100), (9, 100), (10, 28, 5), (26, 15, 11)]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update(f3667=True, f365D=True)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012C0."""
        if first:
            init_adj(self, run, t, ADJ)
