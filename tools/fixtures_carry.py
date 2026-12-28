#!/usr/bin/env python3
"""Session fixtures for the cursor's gestures and trick training (tools/cursorsprite.py,
tools/goaltricks.py), for tools/oberon.py FIXTURES / tools/gen_sceneanim_fixtures.py.

The pet comes from a prepared "\\Adopted Petz\\" store (tools/fixtures_born.py `store`; the
builder here, 'adult', is registered in fixtures_born.STORES on import) so that it is loaded as a
real PetzInfo with its trick memory (PetSprite::InitTrickMemory 0x00517020); an `adopted` LNZ pet
(oberon.make_lnz_pet) has the stub PetzInfo and no tricks.

  adult_store(now, module, name, seed): one adopted adult female `name` of `module` (petinit.new_stub,
    biorhythm 8 = 30), id 3000, left out (Pets in Playpen = 3000)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fixtures_born as FB  # noqa: E402
import oberon as OB  # noqa: E402


def adult_store(now, module='Dogz/Bulldog', name='Bella', seed=5):
    """(fixtures_born._mother: a female, not pregnant.)"""
    import petinit
    dl, dog, pet, _father, sv = FB._mother(now, module, name, seed, 10)
    return {'%s.pet' % name: FB._pet_bytes(dl, 3000, name, petinit.to_petzinfo(pet))}


FB.STORES['adult'] = adult_store


def _wiggle(f0, x, y, n=24, dx=6):
    """The cursor left and right by dx around (x, y) every frame for n frames (a 'move' each)."""
    return {str(f0 + k): [['move', x + (dx if k % 2 else -dx), y]] for k in range(n)}


def _merge(*ms):
    out = {}
    for m in ms:
        for k, v in m.items():
            out.setdefault(k, []).extend(v)
    return out


def _hold(f0, a, b, n=6):
    """oberon._drag without the release: press at a on f0, n moves to b (the button stays down)."""
    m = OB._drag(f0, a, b, n)
    del m[str(f0 + n + 1)]
    return m


NOW = 946684800
FIXTURES = [
    # trick training: a Bulldog out of the case; the Bone Treat Box (shelf slot 8) dragged onto the
    # Family Room floor, a treat taken out of it and held up beside the dog (the button stays
    # down); the dog comes to watch it (EventTreat -> TrainTricks, PlanTrickPreWait); the cursor
    # wiggled from frame 120 (a trick, banner 6336, at 152 and 262; reseed 2: with 1 none after the growth blend): CursorSprite::HandleCursorWiggling sees the wiggle, the gesture
    # (GetCurrentGesture) is set while the cursor's animation for it plays, PreWait's step 9 takes
    # it; GoalTrainTricks can refuse (PetzInfo +8 = 2: crand(100) < 90 each: Metascript UAction 0x1FF);
    # the wiggles at 230 and 325 start PreWait again, until GetTrickToDo draws the trick
    {'name': 'tricks: a treat held up and wiggled, the Bulldog does a trick', 'knows_toys': True,
     'expect': {'events': {'bannerEvent:6336': 1}},
     'seed': 1, 'reseed': 2, 'now': NOW, 'timer': True, 'frames': 450,
     'store': ['adult', {'now': NOW, 'module': 'Dogz/Bulldog', 'name': 'Bella', 'seed': 5}],
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'mouse': _merge(OB._drag(10, (260, 593), (500, 600), 6), _hold(40, (502, 575), (420, 560), 6),
                     _wiggle(120, 420, 560), _wiggle(230, 420, 560), _wiggle(325, 420, 560))},
]
