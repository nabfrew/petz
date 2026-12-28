#!/usr/bin/env python3
"""Fixture sessions for a pet's body and its removal (docs/reverse-engineering/notes/pets3.md): used by tools/gen_sceneanim_fixtures.py."""

import fixtures_born as FB  # noqa: F401  (the 'family' store)


def _drag(f, a, b, n):
    from oberon import _drag as d
    return d(f, a, b, n)


NOW = 946684800
_REG = {'First Time Run': 0, 'Last Location': 'Family Room', 'Pets in Playpen': [3000, 0]}
_FAMILY = ['family', {'now': NOW, 'module': 'Catz/Calico', 'name': 'Kitty', 'seed': 7, 'age': 0, 'mother_age': 100,
                      'baby': 'Junior'}]

FIXTURES = [
    # biorhythm 2 at 100: HandleBiorhythms 0x004BBA98 -> XBallz::SetFatness(100), drawn from the next BallState
    {'name': 'pets3: a fat Calico comes out', 'seed': 5, 'now': NOW, 'frames': 60, 'timer': True, 'registry': dict(_REG),
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'bio': {2: 100}}],
     'expect': {'events': {'setFatness:100': 1}}},
    # the room's own props are deleted as it is left: event 0xB to the pets (~AlpoSprite 0x00520D90)
    {'name': 'pets3: a Calico and her newborn go to the Toy Closet, the props deleted', 'seed': 1, 'now': NOW,
     'frames': 90, 'timer': True, 'keys': {'60': [20]}, 'store': _FAMILY, 'registry': dict(_REG),
     'expect': {'events': {'pushEvent:11': 2}}},
    # still behind the pet door: both put away with the case, each freed once (~PetSprite 0x0054C88C,
    # FixShouldIBeDeleted 0x0054A690), and out again
    {'name': 'pets3: a Calico and her newborn put away together', 'seed': 1, 'now': NOW, 'frames': 90,
     'timer': True, 'keys': {'5': [20]}, 'store': _FAMILY, 'registry': dict(_REG),
     'expect': {'events': {'pet.freed': 2}}},
    # Pig.dog's own EventDisciplineToy 0x10002570: sprayed, but not disciplined, and tip 14
    {'name': 'pets3: the Water Spray Bottle sprays a Pig', 'knows_toys': True, 'banner': True,
     'expect': {'states': (0x40,), 'events': {'pushEvent:14': 1}},
     'seed': 1, 'reseed': 5, 'now': NOW, 'timer': True, 'frames': 300,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Pig/LNZ/PG.lnz', 'age': 100}],
     'mouse': _drag(211, (257, 465), (372, 449), 5)},
]
