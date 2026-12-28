#!/usr/bin/env python3
"""Session cases of tools/gen_sceneanim_fixtures.py for what the scenes make at each visit and keep
between visits and sessions, the Yarn Ball's thread and Cleanup Area's order (docs/reverse-engineering/notes/sceneleft.md)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_basket as FBK  # noqa: E402
import fixtures_toys9 as FT9  # noqa: E402
import oberon as OB  # noqa: E402

NOW = 946684800
_BASKET = {0: 6, 2: 2, 6: 9, 7: 12, 8: 100, 9: 40, 10: 30, 19: 20, 21: 50, 22: 0, 26: 20}
_BALL = {0: 6, 2: 1, 6: 2, 7: 10, 8: 40, 9: 40, 21: 50, 22: 0}


def _click(f, x, y):
    return {str(f): [['press', x, y]], str(f + 1): [['release', x, y]]}


FIXTURES = [
    # the thread drawn behind the ball while it is dragged and while it rolls on (0x100017A0)
    {'name': "sceneleft: the Yarn Ball dragged and let go in the Adoption Center", 'seed': 1, 'now': NOW, 'reseed': 39,
     'timer': True, 'frames': 60, 'registry': {'First Time Run': 0}, 'adopted': [], 'goto': {'3': 'Adoption Center'},
     'mouse': FBK._merge(OB._drag(20, (495, 435), (325, 335)), OB._drag(40, (290, 334), (600, 420), 5))},
    # Wild West: the trough filled by three strokes of the pump, left for the Kitchen (windows and sink clicked)
    # and the Family Room (its window), come back to; quit; the level 30 minutes later is one less, the area's
    # moods and the windows are those of the last session
    {'name': 'sceneleft: Wild West, Kitchen and Family Room left, come back to, quit and reload', 'seed': 1, 'now': NOW,
     'reseed': 39, 'timer': True, 'frames': 260, 'registry': {'First Time Run': 0}, 'adopted': [],
     'goto': {'3': 'Wild West', '80': 'Kitchen', '105': 'Family Room', '130': 'Wild West', '165': 'Wild West',
              '200': 'Kitchen', '230': 'Family Room'},
     'mouse': FBK._merge(_click(15, 96, 450), _click(35, 96, 450), _click(55, 96, 450), _click(90, 440, 60),
                         _click(95, 520, 130), _click(115, 940, 130), _click(140, 96, 450)),
     'quit_reload': {'frame': 160, 'seed': 2, 'now': NOW + 1800}},
    # the areas that make their own toys at each visit (InitTempAlpo / KillTempAlpo), each twice
    {'name': 'sceneleft: Beach, Back Yard, Arabia and Snow Scene each visited twice', 'seed': 3, 'now': NOW, 'reseed': 39,
     'timer': True, 'frames': 200, 'registry': {'First Time Run': 0}, 'adopted': [],
     'goto': {'3': 'Beach', '27': 'Back Yard', '51': 'Arabia', '75': 'Snow Scene', '99': 'Beach', '123': 'Back Yard',
              '147': 'Arabia', '171': 'Snow Scene'}},
    # Cleanup Area (command 20014) with an empty shelf, the car dragged out again and a second Cleanup: the
    # basket, lowest on the screen, goes in first and takes the slot nearest to the ball too (OB-254)
    {'name': 'sceneleft: Cleanup Area takes the toys in their order, twice', 'seed': 1, 'now': NOW, 'reseed': 39,
     'timer': True, 'frames': 110, 'adopted': [], 'goto': {'5': 'Family Room'},
     'registry': {'First Time Run': 0, "Host Case 1000's OnceOnly": 2,
                  "Host Case 1000's ListSize": 0, "Host Case 1000's AlpoInfo": [],
                  "Host Family Room's OnceOnly": 2, "Host Family Room's ListSize": 4,
                  "Host Family Room's AlpoInfo": [
                      OB._info('Surprise', 102, [560, 600, 705, 690], FT9._PRES),
                      OB._info('Wicker Basket', 103, [640, 780, 760, 860], _BASKET),
                      OB._info('Red Toy Car', 104, [420, 700, 497, 777], FT9._CAR),
                      OB._info('Tennis Ball', 105, [700, 700, 732, 732], _BALL)]},
     'commands': {'20': [20014], '90': [20014]},
     'mouse': FBK._merge(OB._drag(40, (261, 480), (560, 640)), OB._drag(65, (261, 593), (650, 640)))},
]
