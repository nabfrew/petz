#!/usr/bin/env python3
"""Session fixtures for the mice (tools/mice.py), for tools/gen_sceneanim_fixtures.py (as
tools/fixtures_render.py).

PetModule::InitPetModule makes the 5 MouseSprites after InitOberon (in the Family Room the
start-up went to), each one's Linez load reseeding (Randomize: the case's `reseed`); the mice's
WaitInHole puts them in the room's lair (the mouse hole under the chair) and its counter brings
mouse 0 out at frame 99 (MightComeOut).

1. The Calico notices it (HandleSocialAwareness: event 0x14, the mice in the playpen) and stalks it.
   The mice explore and flee (IsMouseInDanger) back into the hole; the Calico pounces (StatePouncing's
   mouse branch), has a mouse under its paw (IsSafeToAttachSprite, AttachSprite's mouse branch: fear
   100, MoveAlpoToHost) and throws it (state 0x1A).  Any other sprite's event may take her off it, so the goal is
   given every 120 frames, once mouse 1 is out (`add_goal`, test setup), at 100.  What she does with a mouse caught is two draws (PlanStalkAttackSprite
   step 9.0): the click on the Cuckoo Clock at 506, after the catch (505), far from the cat, only moves the stream there.
2. The user takes mouse 1 by the tail once it is out on the floor (`follow`; RunClicks -> Dangling), drags it up and lets go
   30 frames later: PostDangling falls to the floor (DoPhysics), then Explore, Flee and back in the hole.
3. A cheese in the Family Room (its saved AlpoInfo), the Calico not let out: mouse 1 goes to it (218),
   sniffs (258), takes a crumb of it (283: Sprite_Food::GetNewCrum, AttachSprite) and carries it into
   the hole, where it is deleted (332).
4. The same, the Water Spray Bottle let go by the mouse at 263: the mist (266) frightens it off.
5. The same, the Paint Can's brush (colour 3) paints mouse 0 at 293.
6. The cockroaches in the Kitchen, a week after the first launch, from frame 0x41A0 on (`tick0`: the
   frame counter the session starts at, test setup): two come out, look for food and sniff."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import oberon as OB  # noqa: E402

NOW = 946684800
_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_CA = {'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}


def _adj(vals):
    a = [6] + [-1] * 36
    a[21], a[22] = 50, 0
    for i, v in vals:
        a[i] = v
    return a


# a cheese left on the carpet by the case (Host::SaveToyz's record)
_CHEESE = {'toy': 'Cheese', 'name': 'Cheese', 'index': 0, 'sid': 0, 'rect': [300, 430, 340, 460],
           'adj': _adj([(2, 14), (6, 4), (7, 7), (8, 40), (9, 40), (10, 30), (11, 95), (12, 100), (13, 95),
                        (19, 20), (23, 40), (26, 20)])}
_CREG = {'First Time Run': 0, "Host Family Room's ListSize": 1, "Host Family Room's AlpoInfo": [_CHEESE]}

FIXTURES = [
    {'name': 'mice: a Calico out in the Family Room, the mice come out of the hole, it stalks them', 'knows_toys': True,
     'expect': {'states': (0x1F, 0x1A), 'events': {'attachSprite': 1}},
     'seed': 1, 'now': NOW, 'reseed': 10, 'timer': True, 'frames': 740, 'registry': _REG, 'adopted': [dict(_CA, age=100, played=1)],
     'add_goal': {str(f): [0x47, 100, 'mouse:1'] for f in range(110, 700, 120)},
     'mouse': {'506': [['press', 140, 55]], '507': [['release', 140, 55]]}},
    {'name': 'mice: the user takes a mouse by the tail, drags it up and lets go', 'knows_toys': True,
     'expect': {'events': {'mouse.mouse:throwMe': 1}},
     'seed': 1, 'now': NOW, 'reseed': 7, 'timer': True, 'frames': 400, 'registry': _REG, 'adopted': [dict(_CA, age=100)],
     'follow': [{'when': {'within': ('mouse:1', (200, 400, 1000, 700))},
                 'mouse': {0: [['press', ('mouse:1', 0, 0)]], 5: [['move', 408, 339]], 10: [['move', 468, 269]],
                           15: [['move', 518, 249]], 30: [['release', 518, 249]]}}]},
    {'name': 'mice: a mouse takes a crumb of the cheese into the hole',
     'seed': 1, 'now': NOW, 'reseed': 1, 'timer': True, 'frames': 345, 'registry': _CREG, 'adopted': [_CA]},
    {'name': 'mice: the Water Spray Bottle frightens a mouse',
     'seed': 1, 'now': NOW, 'reseed': 1, 'timer': True, 'frames': 305, 'registry': _CREG, 'adopted': [_CA],
     'mouse': OB._drag(258, (257, 465), (375, 462), 5)},
    {'name': 'mice: the Paint Can brush paints a mouse',
     'seed': 1, 'now': NOW, 'reseed': 1, 'timer': True, 'frames': 312, 'registry': _CREG, 'adopted': [_CA],
     'mouse': {**OB._drag(10, (163, 480), (560, 640), 6),
               '20': [['press', 550, 640, 'right']], '21': [['release', 550, 640, 'right'], ['move', 600, 700]],
               '286': [['press', 548, 615]],
               **{str(287 + k): [['move', 548 - 32 * k, 615 - 25 * k]] for k in range(6)},
               **{str(293 + i): [['move', 350 + (10 if i % 2 else -10), 430 - (i % 4) * 4]] for i in range(12)},
               '306': [['release', 350, 430]]},
     'answers': {'22': 103}},
    {'name': 'mice: the cockroaches in the Kitchen',
     'seed': 1, 'now': NOW, 'reseed': 1, 'timer': True, 'frames': 240, 'tick0': 0x41A0,
     'registry': {'First Time Run': 0, 'Time First Launched': NOW - 8 * 86400}, 'adopted': [_CA],
     'goto': {'5': 'Kitchen'}},
]
