"""Bug Barn (Toyz/Bug Barn.toy, byte-identical on both CDs; a closet toy): mirror faithful/toybeh/Bug_Barn.js.

GetSprite 0x100014D0: PetzNew(0x3C84) + ToySprite::ToySprite 0x005679D0, then +0x365C / +0x365D /
+0x365E / +0x3660 = 1 and the counter +0x3C70 = 0 (grab cursor: AlpoSprite's 4).  DLL vtable
0x100024A0 (Host 0x1000246C); its code:
  InitToyExtraCode 0x100012D0 (`first`): adj 2 = 1, 6 = 4, 7 = 0x17, 8 = 20+r%11, 9 = 20+r%11, 10 =
    35+r%11, 11 = 10+r%11, 19 = 10+r%11, 23 = 10+r%11, 26 = 30+r%11, 27 = 25+r%11 -> 9 rand().
  Host RunUpdate 0x10001400: ToySprite::RunUpdate 0x00567DE0; then +0x3C70 += 1 and past 14 ->
    0 and, for each of g_MouseSprite's 5 entries (0x10 bytes, the mouse at +0xC) with byte
    +0x3D64 set (a cockroach): its biorhythm 1 (+0x3D54 +0x2C) SetVal(100) (vslot 0x10), then
    biorhythm 0 SetVal(0): the roaches stay away (tools/mice.py; a playscene run has none).
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Back_Yard', 'name': 'Bug Barn on the grass', 'ticks': 60, 'seed': 3,
             'place': [['Bug Barn', [400, 300]]]}]

ADJ = [(2, 1), (6, 4), (7, 23), (8, 20, 11), (9, 20, 11), (10, 35, 11), (11, 10, 11), (19, 10, 11),
       (23, 10, 11), (26, 30, 11), (27, 25, 11)]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 's3C70': 0})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012D0."""
        if first:
            init_adj(self, run, t, ADJ)

    def update(self, run, t):
        """Host RunUpdate 0x10001400."""
        Toy.update(self, run, t)
        v = t['vars']
        v['s3C70'] += 1
        if v['s3C70'] > 14:
            v['s3C70'] = 0
            for m in getattr(run.session, 'mice', None) or []:
                if m.roach:
                    m.bio[1].set_val(100)
                    m.bio[0].set_val(0)
