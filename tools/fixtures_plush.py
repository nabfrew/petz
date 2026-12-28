#!/usr/bin/env python3
"""Session fixtures for the Plush toys' pet side (tools/toybeh/_plush_pet.py: the DLL's goal, plan
and state, PatchDownloadedScripts and tools/scriptvm.py's downloaded scripts), for
tools/gen_sceneanim_fixtures.py (as tools/fixtures_mbox.py).

The Toy Closet (key 20 at frame 5), its right button (ButtB) held from frame 10 to 24 (the scroll
6 -> 10: every 4th tick), then the plush taken out of its cell (Catz Plush: entry 80, cell 30;
Dogz Plush: entry 79, cell 29) at frame 30 and dragged to the floor (released at 39).  The pet is
out (Pets in Playpen) and comes along into the closet (~frame 82).  Every session also registers
the Music Box's (the Crib's case), the areas' own (tools/areagoals.py: 5), the Sled's and the Parrot Plush's (props) goals first, so the
Catz / Dogz Plush goal is registry 117, its plan 115 (and the Catz state 89).
  1. a Calico: the
     plush squeaks (an overlap, PushEventToAllPetz 0xD), the goal (prio 0x4B) is taken,
     _CAT_CHEW_C1.scp loaded (2 actions, 100000 / 100001), the plan walks (1.0), 1.2's 90 % -> 3.0
     the chew dance (PlayCatAction4(100000 / 100001)) until goal 69 takes over; UpdateGoals'
     removal request, actionDone unloads the scripts.
  2. a Bulldog: the plush's requests mostly lose to the dog's own goals
     (an event's 0x4B / 0x62 is not above an active 0x4B / 0x62 goal, a context-0 search gives
     0x19; and while the user holds the plush the plan's phase-1 test sees the cursor holding it:
     reward + PlanSuccess at once).  So the plush is put down
     beside the dog again and again (`follow`) until its squeak wins the to-do draw;
     _DOG_CHEW_D1.scp loaded (f338C 2), another goal takes over and the scripts unload."""
import fixtures_follow as FW
from oberon import _drag

NOW = 946684800
PLUSH = 117            # the plush goal's number: 112 plus the areas' own five goals (tools/areagoals.py), registered before it
_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_CELL = {'Catz Plush': (402, 82), 'Dogz Plush': (356, 306)}


def _mouse(which, dst):
    m = {'10': [['press', 468, 190]], '24': [['release', 468, 190]]}
    m.update(_drag(30, _CELL[which], dst, 8))
    return m


FIXTURES = [
    {'name': 'Catz Plush: a Calico takes the plush goal, the downloaded chew scripts', 'knows_toys': True,
     'expect': {'goals': (PLUSH,)},
     'seed': 6, 'reseed': 1, 'now': NOW, 'timer': True, 'frames': 700, 'registry': _REG, 'keys': {'5': [20]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'played': 1}],
     'mouse': _mouse('Catz Plush', (420, 600))},
    {'name': 'Dogz Plush: a Bulldog takes the plush goal when it is put down, the downloaded scripts', 'knows_toys': True,
     'expect': {'goals': (PLUSH,)},
     'seed': 2, 'reseed': 1, 'now': NOW, 'timer': True, 'frames': 700, 'registry': _REG, 'keys': {'5': [20]},
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz', 'age': 100, 'played': 1}],
     'mouse': _mouse('Dogz Plush', (420, 600)),
     'follow': [FW.onto('toy:Dogz Plush:0', after=25 if k else 10, **{'from': 90}) for k in range(8)]},
]
