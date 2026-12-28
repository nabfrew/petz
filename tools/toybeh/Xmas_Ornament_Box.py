"""Xmas Ornament Box (Toyz/Xmas Ornament Box.toy): the box and the three ornaments.  Mirror:
faithful/toybeh/Xmas_Ornament_Box.js.  The addresses and the model: tools/toybeh/_sprite_xmas.py.

rand(): the box 5 (first), an ornament 5 (first); foley 1 and 5: rand() % 2 (its own sound only)."""
from scenebeh._engine import cdiv
from toybeh import _foley as F
from toybeh import _grab as G
from toybeh._grab import cursor_in
from toybeh._sprite_xmas import ORNAMENT, XmasBox, XmasItem


class T(XmasBox):
    ITEM_CODE = ORNAMENT
    ADJ = [(2, 0x31), (6, 5), (7, 0xC), (8, 80, 11), (9, 65, 11), (10, 28, 5), (0xB, 0), (0xC, 0), (0x13, 15, 11),
           (0x1A, 5, 11)]

    def compartments(self, r):
        """FixRects' tail 0x100021FC: a third of the width less 5 each, the gap of 2 only after the first."""
        w, top, bot = cdiv(r[2] - r[0], 3) - 5, r[1] + 10, r[3] - 10
        a = r[0] + 7
        b = a + w + 2
        c = b + w
        return [[a, top, a + w, bot], [b, top, b + w, bot], [c, top, c + w, bot]]

    def click_allowed(self, run, t):
        """The cursor not in g_Case's draw rect."""
        case = getattr(run, 'case', None)
        return case is None or not cursor_in(run, case.s['rect'])


class Ornament(XmasItem):
    KEY, NAME = 'Ornament', 'Xmas Ornament'
    BASES = ('XMAS_B1', 'XMAS_B2', 'XMAS_B3')
    KIND_ADJ = (2, 10, 3)
    ADJ = [(2, ORNAMENT), (7, 8), (8, 0xF), (9, 15, 11), (10, 25, 5), (0x1C, 80, 11), (0xC, 0), (0x17, 10, 11),
           (0x1A, 25, 11)]

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001C70."""
        if kind in (1, 5):
            F.play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            F.play_foley_sound(run, t, kind, flavor)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100017E0: the tree; else +0x3C74 = 0 and ToySprite's."""
        if not self.hang_on_tree(run, t):
            t['vars']['s3C74'] = False
            G.toy_run_clicks_dropped(run, self, t, dropped, resting)


CLASSES = {1: Ornament}


FIXTURES = [
    # an ornament of each kind: let go over the floor, dropped back in the box
    {'name': 'Kitchen: Xmas Ornament Box, the three ornaments', 'scene': 'Kitchen', 'seed': 6, 'product': 2, 'ticks': 190,
     'place': [['Xmas Ornament Box', [460, 560]]],
     'mouse': {'10': [['press', 430, 552]], '14': [['move', 400, 500]], '18': [['move', 360, 480]], '24': [['release', 360, 480]],
               '60': [['press', 460, 552]], '64': [['move', 520, 480]], '67': [['move', 600, 500]], '73': [['release', 600, 500]],
               '110': [['press', 485, 552]], '114': [['move', 480, 480]], '118': [['move', 460, 550]], '126': [['release', 460, 550]]}},
]
