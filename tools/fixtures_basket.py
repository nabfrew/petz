#!/usr/bin/env python3
"""Session fixtures for a pet in the Wicker Basket (tools/petbasket.py: the basket states 0x11,
0x27..0x2A; tools/toybeh/_sprite_bask.py: the pet hosted by the basket, drawn between the basket
and its lip, clipped by DoBasketClipping), for tools/oberon.py FIXTURES /
tools/gen_sceneanim_fixtures.py (as tools/fixtures_pet2.py).

Both start as the Wicker Basket's own fixture (tools/toybeh/Wicker_Basket.py): a Bulldog out, the
Toy Closet (key 20), the basket taken out of the closet (pressed 5 frames later, released 18 after
that) and dragged to about (600, 560) (frames 34..39; its rect then [519, 554, 671, 698]).

The Toy Closet's 3D toys reseed the stream when they are made (InitToyLnzAndScp: the LNZ seed draw,
the clock reseed Randomize, 151 rand(), tools/toyballz.py), so the session seed does not choose what happens next: the frames
do.  The pet takes up GoalInBasket by itself (Filter 0x004DED00, context 0) only now and then: with
the key at frame 7 it does at frame 355 (key at 5: not within 2000 frames)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oberon as OB  # noqa: E402

NOW = 946684800
_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_BD = {'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz'}


def _merge(*ms):
    out = {}
    for m in ms:
        for k, v in m.items():
            out.setdefault(k, []).extend(v)
    return out


def _rdrag(f0, a, b, n=8, hold=0):
    """A right-button drag (PetSprite::RunClicks picks a pet up with the right button: state 9
    StateHeld): press at a on f0, n moves to b, release at b `hold` frames later."""
    m = {str(f0): [['press', a[0], a[1], 'right']]}
    for k in range(1, n + 1):
        m[str(f0 + k)] = [['move', a[0] + (b[0] - a[0]) * k // n, a[1] + (b[1] - a[1]) * k // n]]
    m[str(f0 + n + 1 + hold)] = [['release', b[0], b[1], 'right']]
    return m


def _basket(kf):
    """Key 20 (the Toy Closet) at kf, the basket out of the closet, dragged to about (600, 560)."""
    return {'keys': {str(kf): [20]},
            'mouse': _merge({str(kf + 5): [['press', 468, 190]], str(kf + 23): [['release', 468, 190]]},
                            OB._drag(34, (435, 250), (600, 560), 4))}


_B5 = _basket(5)
_B7 = _basket(7)

FIXTURES = [
    # the user picks the Bulldog up (frame 86, state 9 StateHeld) and drops it over the basket at
    # frame 99: StateDropped's GetBasketNearby -> StateDroppedInBasket (0x11, peek type 1: on the
    # lip; MoveAlpoInside: out of the area, a child of the basket's Host), its action's end (frame
    # 114) AddGoal(InBasket, 100) -> PlanInBasket 2.0 InBasket3 -> StatePeekFromBasket (0x28,
    # UAction 0x127 again and again); drawn behind the basket's lip
    {'name': 'basket: the user drops a Bulldog in the Wicker Basket, it peeks out',
     'expect': {'states': (0x28,)},
     'seed': 1, 'reseed': 1, 'now': NOW, 'timer': True, 'frames': 260, 'registry': _REG, 'adopted': [_BD],
     'keys': _B5['keys'], 'mouse': _merge(_B5['mouse'], _rdrag(86, (87, 780), (595, 560), 8, 4))},
    # the Bulldog takes up GoalInBasket (given at 200, test setup): PlanInBasket walks
    # to it (state 4), 2.0 InBasket3 -> StateJumpIntoBasket (UAction 0x124; at cue 0 the
    # 6-tick countdown, then MoveAlpoInside: hosted by the basket, clipped); StatePeekFromBasket
    # (DoBasketAnimation: UAction 0x127 over and over, each end +0x4B78++ and, past 2,
    # crand(100) < 25); StateJumpOutOfBasket (UAction 0x124; cue 0: Oberon::MoveAlpoToHere,
    # back in the area), other goals
    {'name': 'basket: a Bulldog jumps into the Wicker Basket, peeks out and jumps out', 'knows_toys': True,
     'expect': {'states': (0x27, 0x28, 0x2A)},
     'seed': 1, 'reseed': 1, 'now': NOW, 'timer': True, 'frames': 1500, 'registry': _REG, 'adopted': [dict(_BD, age=100, played=1)],
     'keys': _B7['keys'], 'mouse': _B7['mouse'],
     'add_goal': {'200': [0x2E, 100, 'toy:Wicker Basket:0']}},
]
