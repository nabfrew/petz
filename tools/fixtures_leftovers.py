#!/usr/bin/env python3
"""Session fixtures for the stand-ins settled in docs/reverse-engineering/notes/leftovers.md, for tools/gen_sceneanim_fixtures.py (as
tools/fixtures_cover.py)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_cover as FCO  # noqa: E402
import oberon as OB  # noqa: E402
import fixtures_toys9 as FT9  # noqa: E402
import fixtures_menus as FMN  # noqa: E402,F401  (its made-up files)

NOW = FCO.NOW

_PRESENT = OB._info('Surprise', 150, [560, 600, 705, 690], FT9._PRES)
_LID = dict(OB._info('Surprise', 151, [560, 600, 704, 651], FT9._LID), name='Surprise Lid', index=1)
_OPEN = {"Host Surprise 150's OnceOnly": 2}        # an open present, nothing in it


def _shelf(rec):
    return {"Host Case 1000's OnceOnly": 2, "Host Case 1000's ListSize": 1, "Host Case 1000's AlpoInfo": [rec]}


# from the floor of the Family Room onto the shelf
_TO_SHELF = {'10': [['press', 632, 625]], '14': [['move', 450, 600]], '18': [['move', 300, 590]], '22': [['move', 259, 590]],
             '26': [['release', 259, 590]]}


_TREAT = dict(OB._info('Bone Treat Box', 152, [560, 700, 600, 720], {0: 6, 2: 0x21, 6: 10, 7: 1, 8: 50}), index=1)



def fan_breed(now):
    """A pet of a breed that is not installed (its own DLL id and path; not one of the product's breeds)."""
    import petfile as PF
    pet = PF.read_pet(FMN.broken(now)['stranger.pet'])
    li = pet['loadinfo']
    li['breed'], li['path'] = b'Unicorn'.ljust(256, b'\0'), b'\\Resource\\Dogz\\Unicorn.dog'.ljust(260, b'\0')
    li['id_30c'], li['flags'] = 9999, li['flags'] & ~1
    pet['petzinfo']['ancestry']['breed'] = b'Unicorn'
    return {'Uni.pet': PF.write_pet(PF.seal(pet))}


FMN.FB.STORES['left_fan'] = fan_breed

FIXTURES = [
    # a .pet of a breed that is not there is adopted (LoadAPet 0x00553D90); picked, Sprite_Case::LoadPetz says which file it
    # needs (0x0055EE9A: WarnErr 0x2E); its Profile; the same after a reload
    {'name': 'leftovers: a pet of a breed that is not installed, quit and reload', 'seed': 6, 'now': NOW, 'timer': True,
     'frames': 60, 'store': ['petdlg_tree', {'now': NOW}], 'registry': {'First Time Run': 0},
     'disk': {'u': ['left_fan', 'Uni.pet']}, 'drop': {'5': {'Uni.pet': 'u'}},
     'commands': {'14': [3800], '20': [28003], '50': [3800]},
     'answers': {'9': {'id': 1, 'off': False}, '17': 1, '24': {'id': 2}, '53': 1},
     'quit_reload': {'frame': 40, 'seed': 2, 'now': NOW + 3600},
     'expect': {'calls': {'petmodule:breed_missing': 2, 'oberon:warn_err_message': 2}}},
    # Cleanup Area (Sprite_Case::CleanUpPlaypen 0x0055E0B0) frees the treat on the floor (not saveable); Clear Supply Case
    # (DestroyAllToys 0x0055E380) in the Toy Closet empties the shelf, and it stays so
    {'name': 'leftovers: Cleanup Area and Clear Supply Case, quit and reload', 'seed': 1, 'now': NOW, 'timer': True,
     'frames': 110, 'goto': {'3': 'Family Room', '40': 'Toy Closet'}, 'registry': FT9._reg('Family Room', _TREAT),
     'commands': {'12': [20013], '20': [20014], '75': [20013]}, 'quit_reload': {'frame': 85, 'seed': 5, 'now': NOW + 3600},
     'expect': {'calls': {'caseshelf:destroy_all_toys': 2, 'caseshelf:delete_toy': 10}}},
    # Sprite_Case::MoveAlpoInside's container passes (0x0055D5B0, 0x0055D6CE) for the present and its lid
    # (+0x3670 = 0x18, +0x3674 = 0x19)
    {'name': 'leftovers: the lid put on the shelf goes onto the open Surprise there', 'seed': 1, 'now': NOW, 'timer': True,
     'frames': 50, 'goto': {'3': 'Family Room'}, 'registry': {**FT9._reg('Family Room', _LID), **_shelf(_PRESENT), **_OPEN}, 'mouse': _TO_SHELF,
     'expect': {'calls': {'caseshelf:into_container': 1}}},
    {'name': 'leftovers: the open Surprise put on the shelf takes the lid there, quit and reload', 'seed': 1, 'now': NOW,
     'timer': True, 'frames': 60, 'goto': {'3': 'Family Room'}, 'registry': {**FT9._reg('Family Room', _PRESENT), **_shelf(_LID), **_OPEN},
     'mouse': {**_TO_SHELF, '10': [['press', 632, 665]]}, 'expect': {'calls': {'caseshelf:into_container': 1}},
     'quit_reload': {'frame': 45, 'seed': 5, 'now': NOW + 3600}},
    # BurySprite (0x004D5ED0) given to the first pet at frame 60 (test setup: by itself it is rare): PlanDig with the case
    # in the Back Yard (its corner steps 0.x), the hole beside it, the Stick in it.  To the Kitchen and back: the hole
    # and what it holds stay (Area::RealExitArea 0x005282D0 touches only the pets, the hosts and the heart); after the
    # quit the hole is there again, not dug and empty (OB-301)
    {'name': 'leftovers: a Bulldog buries the Stick beside the case, Kitchen and back, quit and reload',
     'seed': 1, 'reseed': 6, 'now': NOW, 'timer': True, 'frames': 980, 'knows_toys': True,
     'store': ['cover', {'now': NOW, 'pets': [('Dogz/Bulldog', 'Bella', 1, 30, {7: 0})]}],
     'registry': {**FCO._REG, "Oberon's Area": 'Back Yard'}, 'add_goal': {'60': [9, 3000, 'toy:Stick:0']},
     'goto': {'885': 'Kitchen', '907': 'Back Yard'},
     'quit_reload': {'frame': 932, 'seed': 5, 'now': NOW + 3600, 'reseed': 2},
     'expect': {'goals': (9,), 'sprites': ('hole:0', 'dirt:0'),
                'calls': {'digsprites:move_alpo_inside': 1, 'digsprites:dig': 34,
                          'caseshelf:load_toyz_area > digsprites:make_hole_here': 1}}},
    # a file put into "\\Adopted Petz\\" while another program is in front: the box waits for WM_ACTIVATEAPP
    # (0x00473DAB); with the window in front it comes at once
    {'name': 'leftovers: a pet file comes while the game is not in front',
     'seed': 6, 'now': NOW, 'timer': True, 'frames': 24, 'store': ['petdlg_tree', {'now': NOW}],
     'registry': {'First Time Run': 0, 'Only Sound in Front': 1},
     'disk': {'b': ['menus_broken', 'stranger.pet']},
     'mouse': {'4': [['activate', False]], '12': [['activate', True]]},
     'drop': {'5': {'Bella.pet': 'b'}, '16': {'Tom.pet': None}},
     'answers': {'14': {'id': 1, 'off': False}, '18': {'id': 1, 'off': False}},
     'expect': {'calls': {'petimport:held_warnings': 1, 'petimport:warning_box': 2}}},
]
