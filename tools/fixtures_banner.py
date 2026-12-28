#!/usr/bin/env python3
"""Session fixtures with the tips bar on (tools/banner.py; tools/gen_sceneanim_fixtures.py: `banner` True keeps
the option's default; every other session case runs with it off)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_carry as FCA  # noqa: E402
import fixtures_clothes as FCL  # noqa: E402
import fixtures_toys9 as FT9  # noqa: E402
import oberon as OB  # noqa: E402

NOW = 946684800
_BTTL = {0: 6, 2: 0x42, 6: 9, 7: 24, 8: 35, 9: 35, 10: 72, 21: 50, 22: 0}
_HEARTS = {0: 6, 2: 32, 6: 9, 7: 5, 8: 60, 9: 60, 10: 30, 11: 95, 19: 20, 21: 50, 22: 0, 26: 10}
_CNON = {0: 6, 2: 0x3E, 6: 1, 7: 13, 8: 100, 9: 85, 10: 82, 21: 50, 22: 0}
_CHECKS = [False, False, False, True, True, True, False, False, False, False, False]    # shellmenu GENERAL_CHECKS: 3 = the bar


def _checks(on):
    return {'id': 1, 'checks': _CHECKS[:3] + [on] + _CHECKS[4:], 'index': 0, 'reset': False}


def _with_bar(fixtures, start, **more):
    """An existing case's input with the bar on (its stream, so what comes of it, differs)."""
    c, = [c for c in fixtures if c['name'].startswith(start)]
    return dict(c, name='banner: ' + c['name'], banner=True, **more)


FIXTURES = [
    # the cycle's tips: the first after a shuffle, the next ones by the shell's mode (GetCanIShowThis: the
    # Adoption Center, the Toy Closet, a playscene) and with the pets' events at the door; no bar in a
    # transition; the sizes of the shell modes' text area
    {'name': 'banner: the tips of the Adoption Center, the Toy Closet, the Kitchen and Arabia', 'seed': 1, 'now': NOW,
     'timer': True, 'banner': True, 'frames': 560, 'registry': {'First Time Run': 0},
     'goto': {'130': 'Toy Closet', '260': 'Kitchen', '390': 'ArabiaTrn'}},
    # General Options at 30 (the box cleared: the bar to the Crib at the next Area::RunUpdate, its rows drawn over)
    # and at 60 (set again: moved in, the same tip and timer)
    {'name': 'banner: the tips bar off and on in General Options', 'seed': 3, 'now': NOW, 'timer': True, 'banner': True,
     'frames': 90, 'registry': {'First Time Run': 0}, 'keys': {'5': [6]},
     'commands': {'30': [20010], '60': [20010]}, 'answers': {'31': _checks(False), '61': _checks(True)}},
    # toys' own events: a message bottle picked up (one of its 5: OB-230), a candy heart out of its box (its message
    # after the ToySprite's first), the Circus Cannon clicked; dropped on the raised floor (the physics' 35 rows)
    {'name': 'banner: a message bottle, a candy heart and the cannon', 'seed': 2, 'now': NOW, 'timer': True, 'banner': True,
     'frames': 330, 'adopted': [FT9._CA],
     'registry': FT9._reg('Family Room', OB._info('Brown Message Bottle', 120, [560, 620, 600, 690], _BTTL),
                          OB._info('Candy Hearts', 121, [700, 600, 770, 690], _HEARTS),
                          OB._info('Circus Cannon', 122, [380, 540, 520, 680], _CNON)),
     'mouse': {**OB._drag(40, (580, 655), (620, 500)), **OB._drag(120, (735, 615), (820, 500)),
               '200': [['press', 450, 610]], '202': [['release', 450, 610]],
               **OB._drag(270, (259, 545), (600, 740))}},
    _with_bar(FCA.FIXTURES, 'tricks: '),
    _with_bar(FCL.FIXTURES, 'Clothes Closet: a sweater and a hat'),
    _with_bar(OB.FIXTURES, 'Toy Closet: scroll'),
    _with_bar(OB.FIXTURES, 'adoption: a Siamese named and adopted'),
    _with_bar(FT9.FIXTURES, 'toys9: the Watering Can', reseed=1),
]
