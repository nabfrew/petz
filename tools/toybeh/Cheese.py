"""Cheese (Toyz/Cheese.toy, Catz CD; a closet toy): mirror faithful/toybeh/Cheese.js.

Two classes (RCDATA 1003): LoadInfo 0 the cheese `Food_C1` (Sprite_Food, DLL vtable 0x10003870),
1 a crumb `Crum_C1` (Sprite_Crum, vtable 0x10003518).
The cheese: Sprite_Food::Sprite_Food 0x00578550 (ToySprite's, +0x365C / +0x365D / +0x365E /
  +0x3660 = 1); no RunUpdate / Draw of its own (ToySprite's).
  InitToyExtraCode 0x10001350 (`first`): adj 2 = 0xE, 6 = 4, 7 = 7, 8 = 35+r%11, 9 = 35+r%11,
    10 = 28+r%5, 11 = 90+r%11, 12 = 100 (food: a pet eats it), 13 = 90+r%11, 19 = 15+r%11, 23 =
    35+r%11, 26 = 15+r%11 -> 9 rand().
  GetNewCrum (vslot 0x2F0) Sprite_Food 0x005786E0: q = vslot 0x2F4 (0x10001660: DLLNew(2,
    "\\Resource\\Toyz\\Cheese.toy", 1)); q's InitToy(1, NULL); q's SetDrawPoint(GetDrawPoint()).
    -> q (in the Crib).  TBD: no caller found in the exe or the DLL by name (a pet's eating code
    through a dynamic_cast?); the method is here for it.
The crumb: Sprite_Crum::Sprite_Crum 0x00578380 (ToySprite's, +0x365E / +0x3661 / +0x3662 = 1,
  +0x366A = 0).
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\Food_C1\\Crum_C1.flm" (+0x1A = 0), the banner
    events BEvent_Crum_C1.txt (no draw).
  InitToyExtraCode 0x100011F0: `first` -> adj 2 = 0xF, 6 = 4, 7 = 7, 8 = 5+r%11, 9 = 5+r%11, 10 =
    28+r%5, 11 = 85+r%11, 12 = 100, 13 = 90+r%11, 19 = 15+r%11, 23 = 35+r%11, 26 = 15+r%11 (9
    rand()); always +0x3C70 = (rand()>>2) % 2 (0x10001325: one more draw, `first` or not).
  RunClicksGrabbed 0x00578510 / RunClicksDropped 0x00578530 (Sprite_Crum's): ToySprite's with the
    groups GrabbedA / B, DroppedA / B, RestingA / B by +0x3C70 (0x00631F0C, 0x00631F24, 0x00631F3C;
    the arguments ignored).
"""
from scenebeh._engine import get_draw_point, set_draw_point
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Kitchen', 'name': 'Cheese on the floor', 'ticks': 60, 'seed': 3, 'product': 0,
             'place': [['Cheese', [420, 300]]]},
            # the crumb (class 1; GetNewCrum has no known caller) dragged: its level's groups
            {'scene': 'Kitchen', 'name': 'a crumb dragged', 'ticks': 50, 'seed': 3, 'product': 0,
             'place': [['Cheese', [420, 420], {}, 1]],
             'mouse': {'10': [['press', 420, 420]], '13': [['move', 440, 410]], '16': [['move', 460, 420]],
                       '20': [['release', 460, 420]]}}]

FOOD_ADJ = [(2, 14), (6, 4), (7, 7), (8, 35, 11), (9, 35, 11), (10, 28, 5), (11, 90, 11), (12, 100),
            (13, 90, 11), (19, 15, 11), (23, 35, 11), (26, 15, 11)]
CRUM_ADJ = [(2, 15), (6, 4), (7, 7), (8, 5, 11), (9, 5, 11), (10, 28, 5), (11, 85, 11), (12, 100),
            (13, 90, 11), (19, 15, 11), (23, 35, 11), (26, 15, 11)]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001350."""
        if first:
            init_adj(self, run, t, FOOD_ADJ)

    def get_new_crum(self, run, t):
        """Sprite_Food::GetNewCrum 0x005786E0 (vslot 0x2F0)."""
        q = run.dll_new(t['toy'], 1)                     # vslot 0x2F4 0x10001660
        run.init_toy(q, True)                            # vslot 0x2DC (1, NULL)
        x, y = get_draw_point(t)
        set_draw_point(q, x, y)                          # vslot 0x38
        return q


class Crum(Toy):
    """Sprite_Crum_C1 (LoadInfo 1)."""
    BASE = 'CRUM_C1'

    @staticmethod
    def name_of(index):
        return 'Cheese Crumb'

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365E': True, 'f3661': True, 'f3662': True, 'f366A': False, 's3C70': 0})

    def init_resources(self, run, t):
        """InitToyResources 0x10001120 (no _Away strip; the sound bank is not loaded)."""
        t['strip'] = run.toy_strip(t['toy'], self.BASE)
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100011F0."""
        if first:
            init_adj(self, run, t, CRUM_ADJ)
        t['vars']['s3C70'] = (run.rand() >> 2) % 2

    def run_clicks_grabbed(self, run, t, group):
        """Sprite_Crum::RunClicksGrabbed 0x00578510."""
        from toybeh._grab import toy_run_clicks_grabbed
        toy_run_clicks_grabbed(run, self, t, 'Grabbed' + 'AB'[t['vars']['s3C70']])

    def run_clicks_dropped(self, run, t, dropped, resting):
        """Sprite_Crum::RunClicksDropped 0x00578530."""
        from toybeh._grab import toy_run_clicks_dropped
        k = 'AB'[t['vars']['s3C70']]
        toy_run_clicks_dropped(run, self, t, 'Dropped' + k, 'Resting' + k)


CLASSES = {1: Crum}
