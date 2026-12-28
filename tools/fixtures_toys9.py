#!/usr/bin/env python3
"""Session fixtures for the toy behaviour of docs/reverse-engineering/notes/toys_I.md (tools/gen_sceneanim_fixtures.py):
what a toy does to a pet or to another host."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_born as FB  # noqa: E402
import fixtures_follow as FW  # noqa: E402
import oberon as OB  # noqa: E402

NOW = 946684800
_CA = {'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}


def _reg(area, *infos):
    """A second start: the Calico left out at the last exit, `area`'s list as its Host saved it."""
    return {'First Time Run': 0, 'Pets in Playpen': [3000, 0], "Host %s's OnceOnly" % area: 2,
            "Host %s's ListSize" % area: len(infos), "Host %s's AlpoInfo" % area: list(infos)}


_WCAN = {0: 6, 2: 0x25, 6: 10, 7: 13, 8: 100, 9: 95, 10: 30, 21: 50, 22: 0, 26: 20}
_BAG = {0: 6, 2: 0x2D, 6: 9, 7: 10, 8: 60, 9: 60, 10: 30, 19: 20, 21: 50, 22: 0, 26: 10}
_SLED = {0: 6, 2: 0x30, 6: 9, 7: 12, 8: 100, 9: 100, 10: 20, 21: 50, 22: 0, 26: 20, 35: 100}
_JACK = {0: 6, 2: 1, 6: 8, 7: 0x1B, 8: 45, 9: 45, 10: 35, 11: 50, 19: 60, 21: 50, 22: 0, 23: 15, 25: 95, 26: 30,
         27: 20, 35: 55}
_VASE = {0: 6, 2: 0x41, 6: 10, 7: 13, 8: 80, 9: 40, 10: 30, 19: 5, 21: 50, 22: 0, 26: 5}
_TULIP = {0: 6, 2: 0x1F, 6: 3, 7: 27, 8: 10, 9: 10, 10: 30, 11: 30, 12: 1, 21: 50, 22: 0, 26: 15, 28: 100}
_COAL = {0: 6, 2: 0x2E, 6: 1, 7: 0x18, 8: 5, 9: 10, 10: 30, 12: 10, 21: 50, 22: 0, 26: 12}

_DANC = {0: 6, 2: 0xB, 6: 4, 7: 8, 8: 60, 9: 50, 10: 29, 19: 40, 21: 50, 22: 0, 26: 20, 27: 95}
_CAR = {0: 6, 2: 0, 6: 2, 7: 8, 8: 40, 9: 40, 10: 32, 21: 50, 22: 0, 25: 60, 26: 30, 32: 80, 35: 100, 36: 60}
_PRES = {0: 6, 2: 0x18, 6: 0, 7: 12, 8: 100, 9: 40, 10: 25, 19: 20, 21: 50, 22: 0}
_MAKER = {0: 6, 6: 5, 7: 8, 8: 40, 9: 40, 10: 23, 21: 50, 22: 0, 26: 30, 27: 80, 32: 55}
_LID = {0: 6, 2: 0x19, 6: 0, 7: 0xC, 8: 50, 9: 20, 10: 25, 19: 20, 21: 50, 22: 0, 26: 20}


def two_store(now, pets=(('Dogz/Bulldog', 'Bella', 5), ('Catz/Calico', 'Minou', 6))):
    """Two adopted adult females (fixtures_carry.adult_store has one), ids 3000 and 3001."""
    import petinit
    out = {}
    for i, (module, name, seed) in enumerate(pets):
        dl, _dog, pet, _father, _sv = FB._mother(now, module, name, seed, 10)
        out['%s.pet' % name] = FB._pet_bytes(dl, 3000 + i, name, petinit.to_petzinfo(pet))
    return out


FB.STORES['toys9_two'] = two_store


_TREE = {0: 6, 2: 0x2C, 6: 3, 7: 12, 8: 100, 9: 10, 10: 30, 21: 50, 22: 0, 26: 20, 28: 5}
_LBOX = {0: 6, 2: 0x32, 6: 3, 7: 12, 8: 70, 9: 70, 10: 30, 11: 0, 12: 0, 19: 20, 21: 50, 22: 0, 26: 10}


def _light(sid, rect):
    return dict(OB._info('Xmas Light Box', sid, rect, {0: 6, 2: 0x2B, 4: 100, 6: 3, 7: 8, 8: 15, 9: 15, 10: 30, 12: 0,
                                                       21: 50, 22: 0, 23: 15, 26: 15, 28: 0}), name='Xmas Light', index=1)


def _coal(sid, rect):
    return dict(OB._info('Coal Bag', sid, rect, _COAL), name='Coal', index=1)



FIXTURES = [
    # the Watering Can held over the Calico: its PushEvent(0xE) every tick it pours
    {'name': 'toys9: the Watering Can poured over the Calico', 'knows_toys': True,
     'expect': {'events': {'pushEvent:14': 10}},
     'seed': 1, 'reseed': 4, 'now': NOW, 'timer': True, 'frames': 130,
     'registry': _reg('Family Room', OB._info('Watering Can', 102, [560, 560, 667, 650], _WCAN)), 'adopted': [dict(_CA, age=100)],
     'follow': [{'from': 60, 'mouse': FW.carry(620, 620, ('pet', 30, -90), 8, 60)}]},
    # two lumps on the snowman from the last session ("Coal 0's Size" .., the last one read sets the
    # total to -1), a third taken from the bag and stuck on; quit and reload: the dtors write the
    # records 0..2 anew, the reloaded lumps have their sizes back
    {'name': 'toys9: coal on the snowman kept by quit and reload', 'seed': 1, 'now': NOW, 'timer': True, 'frames': 80,
     'registry': {'First Time Run': 0, "Host Snow Scene's OnceOnly": 2, "Host Snow Scene's ListSize": 3,
                  "Host Snow Scene's AlpoInfo": [
                      _coal(101, [140, 120, 149, 130]), _coal(102, [170, 120, 178, 128]),
                      OB._info('Coal Bag', 153, [452, 470, 508, 531], _BAG)],
                  'Coal IDTotal Key': 2, 'Coal IDCurrent Key': 0, "Coal 0's Physical": False, "Coal 0's Size": 1,
                  "Coal 1's Physical": False, "Coal 1's Size": 0},
     'goto': {'5': 'Snow Scene', '58': 'Snow Scene'},
     'mouse': {'25': [['press', 480, 482]], '29': [['move', 300, 300]], '33': [['move', 160, 200]],
               '40': [['release', 160, 200]]},
     'quit_reload': {'frame': 53, 'seed': 5, 'now': NOW + 3600}},
    # the sled nudged on the snow near the left edge until the Calico takes its goal: it walks to it,
    # jumps on, rides out of the playpen, the sled turns round and brings it back
    {'name': 'toys9: the Calico rides the Sled out of the playpen and back', 'knows_toys': True,
     'expect': {'states': (0x57,)},
     'seed': 1, 'reseed': 9, 'now': NOW, 'timer': True,
     'frames': 600, 'registry': _reg('Snow Scene', OB._info('Sled', 102, [140, 600, 290, 667], _SLED)),
     'adopted': [dict(_CA, played=1)], 'goto': {'5': 'Snow Scene'},
     'follow': [{'when': FW.FREE, 'from': 84, 'after': 20 if k else 0,
                 'mouse': {0: [['press', 210, 640]], 3: [['release', 205, 640]]}} for k in range(6)]},
    # Jack O'Lantern picked up and dropped by the Calico again and again: its lines, the pets' reactions
    {'name': "toys9: Jack O'Lantern talks to the Calico", 'seed': 1, 'now': NOW, 'timer': True, 'frames': 460,
     'registry': _reg('Family Room', OB._info("Jack O'Lantern", 102, [560, 560, 624, 632], _JACK)), 'adopted': [dict(_CA, age=100)],
     'mouse': {str(f + d): [[op, x, 600]] for f in range(60, 420, 60)
               for d, op, x in ((0, 'press', 592), (6, 'release', 590))}},
    # a tulip in the Marble Vase from the last session (made a live plant again, then dead by
    # the vase), the vase carried with it, quit and reload
    {'name': 'toys9: the Marble Vase and its tulip kept by quit and reload', 'seed': 1, 'now': NOW, 'timer': True,
     'frames': 90,
     'registry': dict(_reg('Family Room', OB._info('Marble Vase', 152, [560, 560, 599, 607], _VASE)),
                      **{"Host Marble Vase 152's OnceOnly": 2, "Host Marble Vase 152's ListSize": 1,
                         "Host Marble Vase 152's AlpoInfo": [dict(OB._info('Tulip Seeds', 153, [565, 520, 593, 585], _TULIP),
                                                                 name='Seed', index=1)]}),
     'goto': {'5': 'Family Room', '58': 'Family Room'},
     'mouse': {'20': [['press', 580, 590]], '24': [['move', 500, 560]], '30': [['release', 500, 560]]},
     'quit_reload': {'frame': 50, 'seed': 5, 'now': NOW + 3600}},
    # the car about on its own with two pets out (the second called out from the menu, command 3000):
    # it runs into one of them (the bumps, the horn); quit and reload: the car's beep is saved under a
    # name it is never read by
    {'name': 'toys9: the Red Toy Car runs into a pet, quit and reload', 'seed': 1, 'reseed': 1, 'now': NOW,
     'timer': True, 'frames': 300, 'store': ['toys9_two', {'now': NOW}],
     'registry': dict(_reg('Family Room', OB._info('Red Toy Car', 102, [560, 760, 637, 837], _CAR)),
                      **{'Pets in Playpen': [3001, 0]}),
     'commands': {'40': [3000]}, 'quit_reload': {'frame': 280, 'seed': 5, 'now': NOW + 3600}},
    # four cars about and two pets, one of them carried on top of a car by the user (`follow`): the pet a car runs into gets event
    # 0x26 (at 40% every 14th tick) with the other pet: it blames that one
    {'name': 'toys9: a pet hit by a Red Toy Car blames the other', 'knows_toys': True,
     'expect': {'events': {'pushEvent:38': 1}},
     'seed': 1, 'reseed': 2, 'now': NOW, 'timer': True,
     'frames': 230, 'store': ['toys9_two', {'now': NOW}],
     'registry': dict(_reg('Family Room', *[OB._info('Red Toy Car', 150 + i, [x, y, x + 77, y + 77], _CAR)
                                            for i, (x, y) in enumerate(((300, 600), (480, 700), (620, 600), (760, 700)))]),
                      **{'Pets in Playpen': [3001, 0]}),
     'commands': {'40': [3000]},
     'follow': [{'from': 90, 'mouse': {0: [['press', ('pet', 0, 0), 'right']],
                                       **{k: [['move', ('toy:Red Toy Car:1', 0, 0)]] for k in range(3, 120, 3)},
                                       121: [['release', ('toy:Red Toy Car:1', 0, 0), 'right']]}}]},
    # the Surprise opened before the Calico: the Bubble Maker taken out and let go on the floor, bubbles all
    # over, each one new to the pet
    {'name': 'toys9: the Surprise opened before the Calico', 'seed': 1, 'now': NOW, 'timer': True, 'frames': 420,
     'registry': _reg('Family Room', OB._info('Surprise', 102, [560, 600, 705, 690], _PRES)), 'adopted': [dict(_CA, age=100)],
     'mouse': {'40': [['press', 632, 610]], '44': [['move', 760, 620]], '50': [['release', 760, 640]],
               '52': [['press', 590, 625]], '56': [['move', 420, 620]], '62': [['release', 420, 620]]}},
    # four Bubble Makers left on the floor: the Calico takes one of the bubbles, which pops and is let go
    # (EndControlSprite) when the pop is over
    {'name': 'toys9: a bubble pops while the Calico holds it', 'knows_toys': True,
     'expect': {'events': {'attachSprite': 1}},
     'seed': 2, 'reseed': 13, 'now': NOW, 'timer': True, 'frames': 300,
     'registry': _reg('Family Room', *[dict(OB._info('Surprise', 150 + i, [x, y, x + 40, y + 40], _MAKER),
                                            name='Bubble Maker', index=2)
                                       for i, (x, y) in enumerate(((200, 600), (400, 650), (600, 600), (800, 650)))]),
     'adopted': [dict(_CA, played=1)]},
    # the present of the last session with only its lid in it: the lid off, the Calico put in the open present
    # (a basket, tools/petbasket.py), the lid on again: closed over the pet the present shakes now and then
    # (Sprite_Pres::RunUpdate, percentChance(2)); the lid off, the pet looks out again
    {'name': 'toys9: the Calico shut in the Surprise',
     'expect': {'states': (0x29, 0x28)},
     'seed': 1, 'reseed': 2, 'now': NOW, 'timer': True, 'frames': 700,
     'registry': dict(_reg('Family Room', OB._info('Surprise', 150, [560, 600, 705, 690], _PRES)),
                      **{"Host Surprise 150's OnceOnly": 2, "Host Surprise 150's ListSize": 1,
                         "Host Surprise 150's AlpoInfo": [dict(OB._info('Surprise', 151, [560, 600, 704, 651], _LID),
                                                               name='Surprise Lid', index=1)]}), 'adopted': [dict(_CA, played=1)],     # an adult only peeks (GetInitialBasketPeekType 1), it never ducks
     'mouse': {'40': [['press', 632, 610]], '44': [['move', 760, 620]], '50': [['release', 760, 640]]},
     'follow': [{'from': 70, 'mouse': {0: [['press', ('pet', 0, 0), 'right']], 4: [['move', 632, 504]], 8: [['move', 632, 564]],
                                       12: [['release', 632, 564, 'right']]}},
                {'when': {'state': 0x28}, 'after': 30, 'mouse': {0: [['press', 763, 700]], 4: [['move', 629, 563]],
                                                                 8: [['move', 629, 643]], 12: [['release', 629, 643]]}},
                {'after': 200, 'mouse': {0: [['press', 629, 650]], 4: [['move', 760, 620]], 10: [['release', 760, 640]]}}]},
    # quit and reload: the open present, the lid beside it, the Bubble Maker on the floor are kept, the
    # bubbles not
    {'name': 'toys9: the open Surprise kept by quit and reload', 'seed': 1, 'now': NOW, 'timer': True, 'frames': 150,
     'registry': _reg('Family Room', OB._info('Surprise', 102, [560, 600, 705, 690], _PRES)),
     'goto': {'5': 'Family Room', '104': 'Family Room'},
     'mouse': {'40': [['press', 632, 610]], '44': [['move', 760, 620]], '50': [['release', 760, 640]],
               '52': [['press', 590, 625]], '56': [['move', 420, 620]], '62': [['release', 420, 620]]},
     'quit_reload': {'frame': 100, 'seed': 5, 'now': NOW + 3600}},
    # closed, quit and reload: the lid and the Bubble Maker inside it are kept (its own Host's list)
    {'name': 'toys9: the closed Surprise kept by quit and reload', 'seed': 1, 'now': NOW, 'timer': True, 'frames': 80,
     'registry': _reg('Family Room', OB._info('Surprise', 102, [560, 600, 705, 690], _PRES)),
     'goto': {'5': 'Family Room', '54': 'Family Room'},
     'mouse': {'20': [['press', 632, 670]], '24': [['move', 500, 640]], '30': [['release', 500, 640]],
               '65': [['press', 500, 620]], '70': [['move', 300, 600]]},
     'quit_reload': {'frame': 50, 'seed': 5, 'now': NOW + 3600}},
    # the Yellow Cat Dancer swung in front of the Calico, which goes for the pom-pom
    {'name': 'toys9: the Calico plays with the Yellow Cat Dancer', 'knows_toys': True,
     'expect': {'states': (0x34,)},
     'seed': 1, 'reseed': 5, 'now': NOW, 'timer': True, 'frames': 500,
     'registry': _reg('Family Room', OB._info('Yellow Cat Dancer', 102, [560, 600, 608, 631], _DANC)), 'adopted': [dict(_CA, age=100)],
     'mouse': {str(f + d): [[op, x, y]] for f in range(60, 420, 60)
               for d, op, x, y in ((0, 'press', 584, 620), (10, 'move', 460, 600), (20, 'move', 400, 640),
                                   (30, 'move', 480, 610), (40, 'move', 584, 620), (50, 'release', 584, 620))}},
    # the Yellow Cat Dancer put on the case's shelf (the pom-pom rests: its own EOpen 0), taken off again (the
    # pom-pom back above the stick), quit and reload: only the
    # stick is saved, it makes a new pom-pom
    {'name': 'toys9: the Yellow Cat Dancer on the shelf, quit and reload', 'seed': 1, 'now': NOW, 'timer': True,
     'frames': 130, 'registry': _reg('Family Room', OB._info('Yellow Cat Dancer', 102, [560, 600, 608, 631], _DANC)),
     'goto': {'5': 'Family Room', '104': 'Family Room'},
     'mouse': {'10': [['press', 259, 545]], '14': [['move', 700, 600]], '18': [['release', 700, 600]],
               '24': [['press', 584, 620]], '28': [['move', 300, 600]], '32': [['move', 259, 590]],
               '34': [['release', 259, 590]], '50': [['press', 259, 545]], '54': [['move', 400, 600]],
               '60': [['release', 480, 620]]},
     'quit_reload': {'frame': 100, 'seed': 5, 'now': NOW + 3600}},
    # the Gypsy Circus's wagon shelves (tools/scenebeh/Gypsy_Circus.py): a Confetti Ball off them onto the
    # grass; the case's Paint Can put down, its brush put on the shelves, then the can: the brush goes into
    # it and it gets the brush's slot; to the Kitchen and back (the shelves deleted and made again, their
    # toys loaded, one rand() each); quit and reload: the same toys on them, the ball on the grass
    {'name': 'toys9: the wagon shelves left, come back to, quit and reload', 'seed': 1, 'now': NOW, 'timer': True,
     'frames': 220, 'registry': {'First Time Run': 0},
     'goto': {'5': 'Gypsy Circus', '100': 'Kitchen', '115': 'Gypsy Circus', '184': 'Gypsy Circus'},
     'mouse': {'10': [['press', 870, 160]], '14': [['move', 700, 300]], '18': [['move', 600, 420]],
               '22': [['release', 600, 420]], '26': [['press', 163, 480]], '30': [['move', 400, 500]],
               '32': [['move', 500, 560]], '40': [['release', 500, 560]], '50': [['press', 498, 535]], '54': [['move', 640, 300]],
               '58': [['move', 709, 155]], '62': [['release', 709, 155]], '70': [['press', 500, 570]],
               '74': [['move', 640, 300]], '78': [['move', 760, 155]], '82': [['release', 760, 155]]},
     'quit_reload': {'frame': 180, 'seed': 5, 'now': NOW + 3600}},
    # the tree of the last session with its light and its ornament, a light hung on the wall then: the tree
    # carried to the shelf (what hung on it gone) and back (made again), another light hung; quit and
    # reload: the tree with three on it, and the light on the wall (its three keys).  At the reload
    # the tree's third item takes id 108, the Olive Treat Dish's: it becomes 109, the Coal Bag 110 [ORIG-BUG OB-177]
    {'name': 'toys9: the Xmas Tree on the shelf and back, quit and reload', 'seed': 1, 'now': NOW, 'timer': True,
     'frames': 330, 'registry': dict(_reg(
         'Family Room', _light(150, [684, 190, 696, 213]), OB._info('Xmas Tree', 151, [606, 396, 755, 605], _TREE),
         OB._info('Xmas Light Box', 104, [366, 538, 434, 582], _LBOX)), **{
             'Tree IDCurrent Key': 0, 'Tree IDTotal Key': 1, "Tree 0's OrnamentListSizeKey": 2,
             "Tree 0's TreeInfoKey": [False, 'Family Room'], "Tree 0's OrnamentInfoKey": [
                 {'light': 1, 'sid': 110, 'kind': 1, 'speed': 3, 'dx': 6, 'dy': 0},
                 {'light': 0, 'sid': 111, 'kind': 2, 'speed': 0, 'dx': 30, 'dy': -60}],
             "Light 150's HungKey": False, "Light 150's ColorKey": 3, "Light 150's PhysicalKey": False}),
     'goto': {'5': 'Family Room', '284': 'Family Room'},
     'mouse': {'10': [['press', 259, 545]], '14': [['move', 560, 640]], '18': [['release', 560, 640]],
               '40': [['press', 680, 596]], '44': [['move', 300, 600]], '48': [['move', 259, 590]],
               '50': [['release', 259, 590]], '80': [['press', 259, 545]], '84': [['move', 500, 560]],
               '88': [['move', 660, 590]], '94': [['release', 660, 590]],
               '160': [['press', 403, 555]], '164': [['move', 560, 520]], '168': [['move', 676, 670]],
               '176': [['release', 676, 670]]},
     'quit_reload': {'frame': 280, 'seed': 5, 'now': NOW + 3600}},
]
