#!/usr/bin/env python3
"""Session fixtures for tools/goalsolo2.py's goals and the Tug Toy (tools/toybeh/Tug_Toy.py), for
tools/oberon.py FIXTURES / tools/gen_sceneanim_fixtures.py (as tools/fixtures_born.py).

The clothes events (EventClothed 0x0049D3A0: GoalClothed on 0xF, Metascript 0x17F on 0x10) are
met by tools/fixtures_clothes.py ("Clothes Closet: a sweater and a hat land on a Calico, ...")."""


def _drag(f0, a, b, n=8):
    """A left-button drag for a fixture's `mouse` (tools/oberon.py _drag)."""
    m = {str(f0): [['press', a[0], a[1]]]}
    for k in range(1, n + 1):
        m[str(f0 + k)] = [['move', a[0] + (b[0] - a[0]) * k // n, a[1] + (b[1] - a[1]) * k // n]]
    m[str(f0 + n + 1)] = [['release', b[0], b[1]]]
    return m


NOW = 946684800

FIXTURES = [
    # the Tug Toy (both products' shelf slot 6) dragged from the case onto the Family Room floor,
    # a Bulldog out (tools/toybeh/Tug_Toy.py: a ToySprite3D, the clock reseed + 151 rand() and its
    # GetRestingZ draw when the shelf is filled).  Dragged at frame 10, while the Bulldog still walks
    # about; it walks to the toy, creeps up to it
    # (state 0x13), picks it up (AttachSprite, at Sprite_Tugs' free ball 3), carries
    # it off and chews it (state 0x17): the toy's AlignToPet (+0x330C vslot 0x2F4, tools/toybeh/_toy_sprite3d.py) each frame
    {'name': 'shelf toys: the Tug Toy dragged to the floor by a Bulldog', 'knows_toys': True,
     'expect': {'states': (0x13, 0x17), 'events': {'attachSprite': 1}},
     'seed': 1, 'reseed': 2, 'now': NOW, 'timer': True, 'frames': 500,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz', 'played': 1}],
     'mouse': _drag(10, (161, 593), (520, 630), 6)},
]
