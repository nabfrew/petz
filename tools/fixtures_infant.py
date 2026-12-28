#!/usr/bin/env python3
"""Session fixtures for carrying a pet and the newborn's side of being carried, and the Milk Bottle (tools/goalinfant.py,
tools/pethand.py StateHeld), for tools/oberon.py FIXTURES / tools/gen_sceneanim_fixtures.py.

The mother and her baby come from tools/fixtures_born.py's 'family' store (fixtures_born.STORES):
LoadAdoptedPets makes the baby's entry from the mother's, she comes out of the case carrying it
(CarryBaby): the baby sits in StateHeld (9) carried (+0x3EE8 the mother), its rect following her
mouth ball (StateHeld 0x004A4FC9: its own ball at the carrier's MapFromUBall(3) index), until she
drops it."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_born as FB  # noqa: E402,F401  (the 'family' store builder)
import fixtures_follow as FW  # noqa: E402

NOW = 946684800
FIXTURES = [
    # a Calico with her newborn (age 0): out of the case carrying it, dropped at frame ~28, the
    # newborn's NewbornWriggle beside her
    {'name': 'infant: a Calico comes out carrying her newborn, the carried rect, dropped',
     'expect': {'states': (0xA,), 'events': {'attachSprite': 1}},
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 150,
     'store': ['family', {'now': NOW, 'module': 'Catz/Calico', 'name': 'Kitty', 'seed': 7, 'age': 0, 'mother_age': 100,
                          'baby': 'Junior'}],
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}},
    # a Bulldog with her puppy of age 3: the dog's carried rect (no half ball size for a dog)
    {'name': 'infant: a Bulldog comes out carrying her puppy, the carried rect, dropped',
     'expect': {'states': (0xA,), 'events': {'attachSprite': 1}},
     'seed': 2, 'now': NOW, 'timer': True, 'frames': 120,
     'store': ['family', {'now': NOW, 'module': 'Dogz/Bulldog', 'name': 'Bella', 'seed': 11, 'age': 3, 'mother_age': 100,
                          'baby': 'Rex'}],
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}},
    # the Toy Closet (key 20, scrolled on to column 11), the Milk Bottle taken out at frame 80 and held
    # up: a Calico takes up SuckleSprite (goal 0x63, event 0x14), walks to it, watches it
    # (1.0), the teat moved (`follow`) to its mouth (GetToyDistFromPetMouth < 0x14) -> StateSucklingStand
    # (0x43, UAction 0x118; the cursor's distance GetHandDistFromPetMouth, the bottle's teat, ball
    # 3, and the cat's MapFromUBall(0x13) hidden); let go of 26 frames later -> attached, StateSucklingOnBack
    # (0x44, 0x11A)
    {'name': 'suckle: a Calico drinks from the Milk Bottle held up, then lies on its back with it', 'knows_toys': True,
     'expect': {'states': (0x43, 0x44)},
     'seed': 1, 'reseed': 6, 'now': NOW, 'timer': True, 'frames': 400,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'played': 1}],
     'keys': {'5': [20]},
     'mouse': {'10': [['press', 468, 190]], '28': [['release', 468, 190]]},
     'follow': [{'from': 76, 'mouse': {0: [['press', 264, 250]], 2: [['move', 342, 353]], 4: [['move', 421, 456]], 6: [['move', 500, 560]]}},
                {'when': {'goal': 0x63, 'step': (5, 4)}, 'after': 2, 'mouse': FW.held_at(('pet', 0, -20), 30)},
                {'when': {'state': 0x43}, 'after': 26, 'mouse': {0: [['release', ('pet', 0, -20)]]}}]},
]
