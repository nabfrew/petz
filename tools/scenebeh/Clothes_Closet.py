"""Clothes Closet.env (Area_ClothesCloset, vtable 0x10003578; mirror: faithful/scenebeh/Clothes_Closet.js).

The DLL overrides SetAdjRegion 0x100013A0 and RealInitArea 0x100012B0 (GetShlMode is Area's: 2).
RealInitArea: DownloadArea::RealInitArea, then `new Sprite_CClo`, g_CClo = it, InitCClo(
GetNewSessionID(1000), area+0x688) (0x10001345) and the area's MoveAlpoInside(closet, NULL)
(0x10001359).  Everything else is exe code: tools/closet.py (Sprite_CClo is Sprite_TClo's code
over the clothing items).  Dressing a pet (Clot::DropOnPet 0x00573840, only here): tools/clothes.py."""
from scenebeh.Toy_Closet import make_closet

PROPS = {}


def init_area(run):
    """RealInitArea 0x100012B0's tail (in a session): the closet (tools/closet.py Closet)."""
    make_closet(run, 'Clothes_Closet')


def init(run):
    """Without a session (the workbench): the same."""
    make_closet(run, 'Clothes_Closet')


# the workbench case: the list (133 items, the scroll column 9), ButtA held (the scroll's floor
# 2 - cols), an item taken and dropped back
FIXTURES = [
    {'name': 'scroll, take, put back', 'ticks': 100, 'seed': 1,
     'mouse': {'5': [['press', 150, 190]], '45': [['release', 150, 190]],
               '55': [['press', 330, 130]],
               '57': [['move', 340, 160]], '59': [['move', 350, 200]], '61': [['release', 350, 200]]}},
]
