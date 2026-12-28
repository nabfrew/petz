#!/usr/bin/env python3
"""Session fixtures for the tug of war with the user (tools/goalpet2.py: GoalTugOnSprite 0x68,
PlanTugOnSprite 0x6B, StateUserTugToyTugging 0x3D), for tools/oberon.py FIXTURES /
tools/gen_sceneanim_fixtures.py (as tools/fixtures_infant.py).

The Tug Toy (both products' shelf slot 6, adj 2 == 0x23) is dragged out of the case and held up
(the button stays down): HandleSocialAwareness' event 0x14 from the cursor makes the Bulldog take
up TugOnSprite (the filter's bonus 500), walk to the toy (plan 0.0) and watch it (1.0,
UAction 0xDE); held against its mouth then (GetToyDistFromPetMouth < 0x14: the Tug Toy's own
ball 0xD, its ballz hanging from the cursor by ball 0x10, tools/toybeh/_toy_sprite3d.py) it starts
the tug (UserTugSprite1: state 0x3D, UAction 0xCD); the user (`follow`) pulls away 4 and 8 frames later (the toy
stretched between the dog's mouth and the cursor: RunUpdateTugging -> AlignToPoints) and lets go 14
frames on while it still tugs: the dog takes it (AttachSprite at Sprite_Tugs' free ball, then AlignToPet).
Re-timed for the toy's ballz and the event 0 of a toy taken out of the case (tools/toybeh/_toy.py):
making the Tug Toy reseeds rand() from the clock, so the press frame, not the session seed, decides
the goal (and `reseed`)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oberon as OB  # noqa: E402

NOW = 946684800


def _hold(f0, a, b, n=6):
    """oberon._drag without the release: press at a on f0, n moves to b (the button stays down)."""
    m = OB._drag(f0, a, b, n)
    del m[str(f0 + n + 1)]
    return m


FIXTURES = [
    {'name': 'tug of war: the Tug Toy held to a Bulldog, the user tugs and lets go, the dog keeps it', 'knows_toys': True,
     'seed': 1, 'reseed': 8, 'now': NOW, 'timer': True, 'frames': 400,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz', 'played': 1}],
     'mouse': _hold(45, (161, 593), (230, 560), 6),
     'follow': [{'when': {'state': 0x3D}, 'after': 4, 'mouse': {0: [['move', 218, 572]], 4: [['move', 206, 584]], 18: [['release', 206, 584]]}}],
     'expect': {'goals': (0x68,), 'states': (0x3D,), 'events': {'attachSprite': 1}}},
]
