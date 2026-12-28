"""Bone Treat Box (Toyz/Bone Treat Box.toy, dogz4; the case shelf's slot 7 (Dogz) / 8 (both)):
mirror faithful/toybeh/Bone_Treat_Box.js.

Two classes (RCDATA 1003): LoadInfo 0 `Sprite_TBox_O1` (the box, base TBox_O1) and 1
`Sprite_Trea_O1` (a bone treat).  GetSprite (0x10001850 area) news 0x3C8C bytes +
Sprite_TBox::Sprite_TBox 0x00581BF0 for index 0, 0x3C7C bytes + Sprite_Trea::Sprite_Trea 0x00581A60
for index 1.

The box (main vtable 0x10003880, Host vtable 0x1000384C; everything but these two is the exe's
Sprite_TBox: tools/toybeh/_sprite_box.py):
  InitToyExtraCode 0x10001310 (`first`): adj 2 = 0x20, 6 = 0, 7 = 1, 8 = 55+r%11, 9 = 55+r%11,
    10 = 28+r%5, 11 = 90+r%11 (the `push ecx` divisor index), 19 = 15+r%11, 26 = 5+r%11 -> 6 rand().
  PlayFoleySound 0x10001410: kind 0 -> PlaySoundIndex(r%2 + 4); kinds 1, 4 -> PlaySurfaceContactSound
    (vslot 0x2B0), then PlaySoundIndex(r%4); other kinds -> AlpoSprite::PlayFoleySound.  (Not the
    Olive Treat Dish's code.)
The treat (main vtable 0x10003528):
  ctor Sprite_Trea 0x00581A60: +0x365E holeable, +0x3661 sboxable, +0x3662 tboxable = 1, +0x366A
    saveable = 0 (a treat is never saved).
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\TBox_O1\\Trea_O1.flm" into +0x3C2C, +0x1A = 0,
    BEvent_Trea_O1.txt; no _Away strip, no sound bank.
  InitToyExtraCode 0x100011F0 (`first`): adj 2 = 0x21, 6 = 0, 7 = 1, 8 = 5+r%6, 9 = 5+r%11, 10 =
    28+r%5, 11 = 90+r%11, 12 = 100, 13 = 90+r%11, 23 = 15+r%11, 26 = 15+r%11 -> 7 rand().
  Everything else ToySprite's: on the floor it is a physical toy; adj[12] 100 is what the Eat goal's
  Filter (adj 0xC > 50: food) looks for, IngestSprite / PetJustAteSomething (tools/goalsolo.py) eat it.

rand() at creation: box 6 (first) + the treat GetNewTrea makes 7 (first) = 13.
"""
import os
import sys

from toybeh._sprite_box import SpriteBox, box_foley, item_vars
from toybeh._grab import GrabToy
from toybeh.White_Pillow import init_adj

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.append(HERE)

BOX_ADJ = [(2, 32), (6, 0), (7, 1), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 15, 11),
           (26, 5, 11)]
TREAT_ADJ = [(2, 33), (6, 0), (7, 1), (8, 5, 6), (9, 5, 11), (10, 28, 5), (11, 90, 11), (12, 100),
             (13, 90, 11), (23, 15, 11), (26, 15, 11)]


class T(SpriteBox):
    ITEM_CODE = 0x21
    CASE, FLOOR = 20, 25
    ABLE = 'tboxable'
    ADJ = BOX_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001310."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001410 (_sprite_box.box_foley)."""
        box_foley(run, t, kind, flavor)


class Treat(GrabToy):
    """Sprite_Trea_O1 (LoadInfo 1)."""

    BASE = 'TREA_O1'
    ADJ = TREAT_ADJ

    @staticmethod
    def name_of(index):
        return 'Bone Treat'

    def __init__(self, run, t):
        super().__init__(run, t)
        item_vars(t)

    def init_resources(self, run, t):
        """InitToyResources 0x10001120: <box dir>\\<BASE>.flm, frame 0; no _Away strip."""
        t['strip'] = run.toy_strip(t['toy'], self.BASE)
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100011F0."""
        if first:
            init_adj(self, run, t, self.ADJ)


CLASSES = {1: Treat}
