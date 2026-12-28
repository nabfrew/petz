"""Olive Treat Dish (Toyz/Olive Treat Dish.toy; Arabia's toys): mirror faithful/toybeh/Olive_Treat_Dish.js.

The DLL has two classes (RCDATA 1003): LoadInfo 0 `Sprite_TBox_O2` (the dish, base TBox_O2) and
1 `Sprite_Trea_O2` (an olive treat).  GetSprite 0x10001690 switches on LoadInfo+0x308;
Host::InitFillToyz's DLLNew(2, path, 0) makes the dish.

The dish (exe Sprite_TBox 0x00581BF0 subclass, tools/toybeh/_sprite_box.py; main vtable 0x1000389C,
Host vtable 0x10003868).  DLL overrides (`tools/dllvtbl.py "game/catz4/Toyz/Olive Treat Dish.toy"
--find 0x005AC8B8 190 --host`):
  InitToyExtraCode 0x10001310: adj values, 6 rand() when `first`.
  FixRects 0x100014A0 (vslot 0x1B0): Sprite_TBox's with the inside rect's bottom = top + 5 on the
    case shelf and elsewhere (both arms of the g_Case test at 0x10001597 add 5).
  PlayFoleySound 0x10001410 (vslot 0x2AC): kinds 1 and 4 -> PlaySurfaceContactSound (vslot 0x2B0),
    then sound 0 when the area's GetSurfaceAdjAt(draw point) (area vslot 0x68, 0x005291A0) is 3
    or GetSpeed() > 10.0; other kinds -> AlpoSprite::PlayFoleySound.  (Not the Bone Treat Box's.)
  Everything else Sprite_TBox's (InitToyHostStuff -> GetNewTrea -> vslot 0x2F4 0x10001830 =
  DLLNew(2, "\\Resource\\Toyz\\Olive Treat Dish.toy", 1), MoveAlpoInside / GetDropTest /
  GetMoreRoom / RemAlpoExtraCode): a treat taken out by the cursor is a toy of its own, the dish
  makes a new one when emptied, a treat dropped back in is deleted (SetShouldIBeDeleted).

The treat (exe Sprite_Trea 0x00581A60 subclass; main vtable 0x10003544):
  ctor Sprite_Trea: +0x365E holeable, +0x3661 sboxable, +0x3662 tboxable = 1, +0x366A saveable = 0.
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\TBox_O2\\Trea_O2.flm" (+0x1A = 0), BEvent; no
    _Away strip, no sounds.  InitToyExtraCode 0x100011F0: adj values, 7 rand() when `first`.
rand() at creation: the dish 6 (first) + the treat GetNewTrea makes 7 (first) = 13.
"""
from toybeh._sprite_box import SpriteBox, item_vars
from toybeh._grab import GrabToy
from toybeh._foley import surface_adj_at
from toybeh.White_Pillow import init_adj
from scenebeh._engine import get_draw_point

FIXTURES = [{'scene': 'Arabia', 'name': 'dish', 'ticks': 200, 'seed': 3}]

BOX_ADJ = [(2, 0x20), (6, 3), (7, 2), (8, 55, 11), (9, 55, 11), (10, 28, 5),
           (11, 90, 11),          # index = ecx, the divisor 0xB (0x100013B9)
           (19, 15, 11), (26, 5, 11)]
TREAT_ADJ = [(2, 0x21), (6, 3), (7, 2), (8, 5, 6), (9, 5, 11), (10, 28, 5),
             (11, 90, 11),        # index = ecx, the divisor (0x10001299)
             (12, 100), (13, 90, 11), (23, 15, 11), (26, 15, 11)]


class T(SpriteBox):
    ITEM_CODE = 0x21
    CASE, FLOOR = 5, 5        # FixRects 0x100014A0
    ABLE = 'tboxable'
    ADJ = BOX_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001310."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001410."""
        if kind in (1, 4):
            self.surface_contact_sound(run, t)              # vslot 0x2B0
            x, y = get_draw_point(t)
            if surface_adj_at(run, x, y) == 3 or t['vars']['s3BD8'] > 10.0:
                run.sound(t, 0, 0, 100, 0, 0)
            return
        super().foley(run, t, kind, flavor)


class Treat(GrabToy):
    """Sprite_Trea_O2 (LoadInfo 1)."""
    BASE = 'TREA_O2'
    ADJ = TREAT_ADJ

    @staticmethod
    def name_of(index):
        return 'Olive Treat'

    def __init__(self, run, t):
        super().__init__(run, t)
        item_vars(t)

    def init_resources(self, run, t):
        """InitToyResources 0x10001120: <dish dir>\\<BASE>.flm, frame 0; no _Away strip."""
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
