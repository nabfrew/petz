"""Xmas Light Box (Toyz/Xmas Light Box.toy): the box and the four lights.  Mirror: faithful/toybeh/Xmas_Light_Box.js.
The addresses, the model and the bugs kept: tools/toybeh/_sprite_xmas.py.

rand(): the box 5 (first); a light its ctor's rand2(1, 5), a hung or mounted one's percentChance(50)
(InitToyResources), InitToyExtraCode 5 (first); foley 5: PickFrom2(-90, 90), percentChance(50)."""
from scenebeh._engine import cdiv
from toybeh import _foley as F
from toybeh._grab import GrabToy
from toybeh._sprite_xmas import (LIGHT, XmasBox, XmasItem, chance, hang_on_wall, pick_from2, rand2)


class T(XmasBox):
    ITEM_CODE = LIGHT
    ADJ = [(2, 0x32), (6, 3), (7, 0xC), (8, 65, 11), (9, 65, 11), (10, 28, 5), (0xB, 0), (0xC, 0), (0x13, 15, 11),
           (0x1A, 5, 11)]

    def compartments(self, r):
        """FixRects' tail 0x1000270B: a quarter of the width less 4 each; the gap of 2 only after the first; the
        third and the fourth 3 pixels up."""
        w, top, bot = cdiv(r[2] - r[0], 4) - 4, r[1] + 10, r[3] - 10
        a = r[0] + 3
        b = a + w + 2
        c = b + w
        d = c + w
        return [[a, top, a + w, bot], [b, top, b + w, bot], [c, top - 3, c + w, bot - 3], [d, top - 3, d + w, bot - 3]]


class Light(XmasItem):
    KEY, NAME, LIGHTS = 'Light', 'Xmas Light', True
    BASES = ('XMAS_L1', 'XMAS_L2', 'XMAS_L3', 'XMAS_L4')
    KIND_ADJ = (2, 5, 4, 3)
    ADJ = [(2, LIGHT), (7, 8), (8, 0xF), (9, 10, 11), (0xC, 0), (10, 30, 5), (0x1C, 80, 11), (0x17, 10, 11),
           (0x1A, 10, 11)]

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'s3C78': 0, 's3C7C': rand2(run, 1, 5)})

    def update(self, run, t):
        """RunUpdate 0x10002060.  [ORIG-BUG OB-174]"""
        self.alpo_run_update(run, t)
        v, p = t['vars'], t['player']
        if (v['s3C74'] or not self.get_physical(run, t)) and p.empty():
            n, lim = v['s3C78'], 14 * v['s3C7C']
            if n >= 0:
                if n == 0:
                    p.push_group('BlinkOnA')
                v['s3C78'] = n + (1 if n == 0 else 2)
                if v['s3C78'] < lim:
                    v['s3C78'] = -1
            else:
                if n == -1:
                    p.push_group('BlickOffA')        # no such group
                v['s3C78'] = n - (1 if n == -1 else 2)
                if v['s3C78'] > -lim:
                    v['s3C78'] = 0
        run.update_filmstrip_and_rect(t)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100021B0."""
        if kind == 5:
            pan = pick_from2(run, -90, 90)
            F.play_sound_index(run, t, 0 if chance(run, 50) else 1, False, 100, pan, 0)
        F.play_foley_sound(run, t, kind, flavor)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001870."""
        if not self.hang_on_tree(run, t):
            hang_on_wall(run, self, t, dropped, resting)


CLASSES = {1: Light}


def carry(at, *stops):
    """Mouse ops of one drag: pressed at `at`+0 on the first stop, moved to the others 3 ticks apart, held
    still and let go."""
    ops = {str(at): [['press', *stops[0]]]}
    for i, p in enumerate(stops[1:]):
        ops[str(at + 4 + 3 * i)] = [['move', *p]]
    ops[str(at + 4 + 3 * len(stops))] = [['release', *stops[-1]]]
    return ops


FIXTURES = [
    # a light from each end of the box: one hung on the wall (it blinks), taken down and put back in the
    # box; one let go over the floor; a press low in a compartment (a light made, the box picked up)
    {'name': 'Family Room: Xmas Light Box, a light on the wall and back in the box', 'scene': 'Family_Room', 'seed': 5,
     'product': 2, 'ticks': 270, 'place': [['Xmas Light Box', [300, 560]]],
     'mouse': {**carry(10, (275, 555), (420, 400), (690, 200), (690, 200)),
               **carry(90, (690, 205), (430, 400), (300, 548), (300, 548)),
               **carry(130, (316, 552), (380, 500), (420, 520), (420, 520)),
               **carry(190, (290, 568), (340, 540), (380, 560), (380, 560))}},
]
