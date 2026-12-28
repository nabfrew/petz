"""Toy Closet.env (Area_ToyCloset, vtable 0x10003578; mirror: faithful/scenebeh/Toy_Closet.js).

The DLL overrides SetAdjRegion 0x10001490, RealInitArea 0x100012C0 and GetShlMode 0x100011E0
(returns 1: tools/oberon.py SHL_MODE).  RealInitArea: DownloadArea::RealInitArea, the Ledge, then
`new Sprite_TClo` (0x100013C3; DLL vtable 0x100036D8 overrides only the dtor), g_TClo = it,
InitTClo(GetNewSessionID(1000), area+0x688) (0x10001414) and the area's MoveAlpoInside(closet, NULL)
(0x10001428).  Everything else is exe code: tools/closet.py.  No prop animates on its own and the
area has no RunUpdate: no rand() draws of its own."""
import closet

PROPS = {}


def init_area(run):
    """RealInitArea 0x100012C0's tail (in a session): the closet (tools/closet.py Closet)."""
    make_closet(run, 'Toy_Closet')


def init(run):
    """Without a session (the workbench): the same."""
    make_closet(run, 'Toy_Closet')


def make_closet(run, scene):
    s = next((q for q in run.area if q.get('id') == 'closet'), None)
    if s is not None:
        c = closet.Closet(run, s, scene)
        run.beh['closet'] = c


# the workbench cases (tools/gen_sceneanim_fixtures.py): the list loads at the first RunAlways
# (an empty registry: every item "new", the scroll column 6); ButtB held 20 ticks (5 columns on),
# ButtA clicked once; an item taken (the cell's countdown, its sound at 14) and dropped back on
# the shelf (MoveAlpoInside: deleted, PlayFoleySound(1)); another dropped in the room
FIXTURES = [
    {'name': 'scroll, take, put back', 'ticks': 140, 'seed': 1,
     'mouse': {'5': [['press', 468, 190]], '25': [['release', 468, 190]],
               '35': [['press', 104, 190]], '36': [['release', 104, 190]],
               '50': [['press', 200, 120]],
               '52': [['move', 220, 160]], '54': [['move', 240, 200]], '56': [['release', 240, 200]],
               '80': [['press', 300, 180]],
               '82': [['move', 320, 300]], '84': [['move', 330, 420]], '86': [['move', 330, 520]],
               '88': [['release', 330, 520]]}},
    # a toy with a ported class (toybeh/Watering_Can.py) out of the first page: the grab defaults
    # it lacks (closet.make_grabbable), dropped on the floor, picked up again and put back
    {'name': 'a ported toy out and back', 'ticks': 80, 'seed': 2,
     'mouse': {'3': [['press', 266, 88]], '5': [['move', 400, 300]], '7': [['move', 600, 500]],
               '9': [['release', 600, 500]],
               '40': [['move', 600, 500]], '41': [['press', 600, 500]], '43': [['move', 400, 300]],
               '45': [['move', 300, 150]], '47': [['release', 300, 150]]}},
]
