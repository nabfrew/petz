#!/usr/bin/env python3
"""Session fixtures for the toy classes' flags and the overrides the user's hand reaches
(tools/toybeh/_flags.py), for tools/gen_sceneanim_fixtures.py: what may go
in the carrying case, the event of a toy taken out of it, the wall clocks' own drop, a bug the
cursor cannot take, a basket with a pet in it; and the mother dropped with her newborn."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_basket as FBK  # noqa: E402
import oberon as OB  # noqa: E402

NOW = 946684800
_ADJ = {0: 6, 2: 0x3F, 6: 9, 7: 12, 8: 100, 9: 51, 10: 54, 21: 50, 22: 0}
FIXTURES = [
    # Kitchen: the Treasure Chest (+0x365D = 0) dragged onto the shelf stays an area's toy
    # (GetDropTest 1); the Jingle Ball taken off the shelf (event 0 to the pets); the School Clock
    # moved along the wall (Sprite_Cloc::RunClicksDropped: mounted, HangingA), put in the ball's slot
    # (events 1), taken out again (RemInHostExtraCode's group by GetPhysical) and hung on the wall
    {'name': 'toy flags: a Treasure Chest will not go in the case, a wall clock moved, cased, hung again',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 150,
     'registry': {'First Time Run': 0, "Host Kitchen's OnceOnly": 2, "Host Kitchen's ListSize": 2,
                  "Host Kitchen's AlpoInfo": [
                      OB._info('Treasure Chest', 102, [441, 557, 559, 624], _ADJ),
                      OB._info('School Clock', 103, [560, 60, 620, 130],
                               {0: 6, 2: 8, 6: 8, 7: 12, 8: 100, 9: 95, 10: 30, 21: 50, 22: 0, 26: 20})]},
     'keys': {'5': [11]},
     'mouse': FBK._merge(OB._drag(20, (500, 600), (259, 590)), OB._drag(40, (259, 545), (560, 620)),
                         OB._drag(60, (590, 95), (300, 85)), OB._drag(80, (300, 85), (259, 545)),
                         OB._drag(105, (259, 545), (300, 85)))},
    # the Yellow Picture Frame put in the ball's slot: its shelf picture (DrawAwayFrameTo 0x0057CFF0)
    {'name': 'toy flags: a picture frame on the case shelf shows its picture',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 60,
     'registry': {'First Time Run': 0, "Host Kitchen's OnceOnly": 2, "Host Kitchen's ListSize": 1,
                  "Host Kitchen's AlpoInfo": [
                      OB._info('Yellow Picture Frame', 102, [560, 60, 640, 130],
                               {0: 6, 2: 0x15, 6: 4, 7: 12, 8: 100, 9: 85, 10: 30, 21: 50, 22: 0, 26: 20})]},
     'keys': {'5': [11]},
     'mouse': FBK._merge(OB._drag(12, (259, 545), (560, 620)), OB._drag(30, (600, 95), (259, 545)))},
    # the Wicker Basket with the Bulldog in it dragged onto the shelf: GetContainsPet, so
    # GetDropTest 1 and it stays in the area
    {'name': 'toy flags: the Wicker Basket will not go in the case with the Bulldog in it', 'knows_toys': True,
     'expect': {'states': (0x28,)},
     'seed': 1, 'reseed': 1, 'now': NOW, 'timer': True, 'frames': 170, 'registry': FBK._REG, 'adopted': [FBK._BD],
     'keys': FBK._B5['keys'],
     'mouse': FBK._merge(FBK._B5['mouse'], FBK._rdrag(86, (87, 780), (595, 560), 8, 4),
                         OB._drag(135, (600, 590), (259, 590)))},
    # the Calico picked up while she carries her newborn out of the case, and dropped:
    # StateDropped 0x004A5C4E: her goals deleted, CarryPet(0x63, sp2 the newborn, 1)
    {'name': 'infant: a Calico picked up with her newborn in her mouth, and dropped',
     'expect': {'states': (0xA, 9), 'events': {'attachSprite': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 150,
     'store': ['family', {'now': NOW, 'module': 'Catz/Calico', 'name': 'Kitty', 'seed': 7, 'age': 0, 'mother_age': 100,
                          'baby': 'Junior'}],
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'mouse': FBK._rdrag(20, (72, 735), (450, 560), 8, 4)},
]
