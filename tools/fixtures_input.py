#!/usr/bin/env python3
"""Session fixtures for the mouse input and the case dragged by its handle, docs/reverse-engineering/notes/input.md
(tools/gen_sceneanim_fixtures.py)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oberon as OB  # noqa: E402
from fixtures_toys9 import NOW, _CA, _LBOX, _TREE, _light, _reg  # noqa: E402

_HANDLE = (169, 417)                       # on the case's handle at its default place, [41, 412, 297, 634]
_FAMILY = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_PILLOW = {0: 6, 2: 0x2F, 6: 9, 7: 12, 8: 100, 9: 100, 10: 20, 21: 50, 22: 0, 26: 20}


def path(f0, points, step=1):
    """A press on the first point at frame f0, a move to each next one every `step` frames."""
    m = {str(f0): [['press', *points[0]]]}
    for i, p in enumerate(points[1:], 1):
        m[str(f0 + i * step)] = [['move', *p]]
    return m


def let_go(f, p):
    return {str(f): [['release', *p]]}


FIXTURES = [
    # the case picked up by its handle (event 2), carried up against the playpen's top and right, held
    # still and let go (event 3, slower than 30): it falls to the floor and stays; picked up again and
    # thrown (event 5), its launch speed cut to 15; quit and reload: Case Spot brings it back there
    {'name': 'input: the case carried by its handle, put down, thrown, quit and reload',
     'expect': {'events': {'case.petEventFrom:2': 1, 'case.petEventFrom:3': 1, 'case.petEventFrom:5': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 150, 'registry': {'First Time Run': 0}, 'goto': {'3': 'Family Room'},
     'mouse': {**path(20, [_HANDLE, (220, 300), (330, 180), (500, 60), (700, 20), (900, 10), (1010, 5), (700, 60)]),
               **let_go(33, (700, 60)),
               **path(90, [(700, 200), (640, 150), (560, 90)]), **let_go(93, (470, 40))},
     'quit_reload': {'frame': 130, 'seed': 5, 'now': NOW + 3600}},
    # what is no click: pressed and released between two frames (OB-260), the second press of a double
    # click (OB-262; on nothing: event 0x2F to every pet and the cursor's own strip), a press in an
    # inactive window; a press whose release never came runs a frame at once
    {'name': 'input: a quick click, a double click, an inactive window, a press while down',
     'expect': {'events': {'pushEvent:47': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 90, 'registry': _FAMILY, 'adopted': [dict(_CA, age=100)],
     'mouse': {'10': [['press', *_HANDLE], ['release', *_HANDLE]],
               '20': [['press', 700, 300]], '22': [['release', 700, 300]], '24': [['dblclick', 700, 300]], '26': [['release', 700, 300]],
               '30': [['dblclick', *_HANDLE]], '32': [['move', 300, 300]], '34': [['release', 300, 300]],
               '40': [['activate', False], ['press', *_HANDLE]], '44': [['activate', True]], '46': [['move', 230, 380]],
               '50': [['press', 230, 380]], '55': [['release', 230, 380]]}},
    # a right click's menu comes up on the press, its release is not seen (OB-261): the button is
    # still down when the menu goes, and with the cursor still on the can the menu comes again
    {'name': 'input: the button let go while a menu is up', 'seed': 1, 'now': NOW, 'timer': True, 'frames': 60,
     'registry': {'First Time Run': 0}, 'goto': {'3': 'Family Room'},
     'mouse': {**OB._drag(10, (163, 480), (500, 640), 6),
               '20': [['press', 490, 640, 'right']], '21': [['release', 490, 640, 'right']],
               '26': [['move', 540, 700]],
               '40': [['press', 490, 640, 'right']], '42': [['release', 490, 640, 'right']]},
     'answers': {'22': None, '26': 104, '44': None}},
    # the case let go with the cursor over the Xmas Tree: thrown off (GetDropTest 0x100023E0)
    {'name': 'input: the case put down on the Xmas Tree', 'expect': {'events': {'case.petEventFrom:3': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 110,
     'registry': _reg('Family Room', _light(150, [684, 190, 696, 213]), OB._info('Xmas Tree', 151, [606, 396, 755, 605], _TREE),
                      OB._info('Xmas Light Box', 104, [366, 538, 434, 582], _LBOX)), 'adopted': [dict(_CA, age=100)],
     'mouse': {**path(20, [_HANDLE, (300, 440), (450, 460), (600, 470), (680, 480)], 2), **let_go(36, (680, 480))}},
    # a toy off the shelf held while Ctrl+K changes the area: s_UserGrab is let go at the end of the
    # first frame with no button down (Oberon::Run), wherever its sprite is; the case put down in the Kitchen
    {'name': 'input: a toy held over a change of area, the case moved in the Kitchen',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 80, 'registry': {'First Time Run': 0},
     'goto': {'3': 'Family Room'}, 'keys': {'20': [11]},
     'mouse': {**path(10, [(163, 480), (300, 500), (420, 560)], 2), '24': [['move', 500, 560]], **let_go(28, (500, 560)),
               **path(40, [_HANDLE, (260, 330), (400, 250), (520, 240)], 2), **let_go(52, (520, 240))}},
    # the Calico called out while the case is carried: it is behind the door, and moves with it
    # (Sprite_Door::FixRects 0x00562230)
    {'name': 'input: the case carried with a pet behind its door', 'seed': 1, 'now': NOW, 'timer': True, 'frames': 160,
     'registry': {'First Time Run': 0}, 'store': ['toys9_two', {'now': NOW}], 'goto': {'3': 'Family Room'}, 'commands': {'10': [3000]},
     'mouse': {**path(14, [_HANDLE, (190, 400), (240, 360), (300, 380), (360, 400), (420, 410)], 3), **let_go(60, (420, 410))}},
    # a toy off the shelf in the user's hand while the Calico is called out: the new pet leaves the hand alone
    # (s_UserGrab_ptr 0x00643204 is the user's, PetSprite's ctor does not touch it), so she sees the toy waved at
    # her and wants it; with an empty hand she would see the cursor only (HandleCursorWiggling 0x00533953)
    {'name': 'input: a toy held while a pet comes out', 'expect': {'states': (0x17, 0x42)}, 'seed': 1, 'now': NOW, 'timer': True, 'frames': 220,
     'registry': {'First Time Run': 0}, 'store': ['toys9_two', {'now': NOW}], 'goto': {'3': 'Family Room'}, 'commands': {'20': [3000]},
     'mouse': {**path(10, [(163, 480), (300, 500), (420, 560)], 2), '30': [['move', 500, 540]], '33': [['move', 580, 520]], '36': [['move', 660, 560]],
               **{str(f): [['move', 560 + 40 * (f // 2 % 4), 520 + 20 * (f // 2 % 2)]] for f in range(50, 170, 2)},   # waved at her
               **let_go(190, (660, 560))}},
    # the Toy Closet asks of what is put down in it: the case is no toy, it stays out
    {'name': 'input: the case put down in the Toy Closet', 'expect': {'events': {'case.petEventFrom:3': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 60, 'registry': {'First Time Run': 0}, 'goto': {'5': 'Toy Closet'},
     'mouse': {**path(20, [_HANDLE, (260, 330), (400, 250), (520, 240)], 2), **let_go(32, (520, 240))}},
]
