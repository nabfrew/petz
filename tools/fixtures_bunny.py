#!/usr/bin/env python3
"""Session fixtures for the Bunny (Catz CD, Catz/Bunny.cat), for tools/oberon.py FIXTURES /
tools/gen_sceneanim_fixtures.py (as tools/fixtures_render.py).

The Bunny is a cat (InitPetSprite with EChrz 0: CAT's library, cat.scp + bn.scp) whose InitPet
0x10001330 chains its own ballz library: XBallzDataBase::LoadBreedFrames 0x00428B80
("\\PtzFiles\\cat\\bn\\BN.bhd": 588 frames from 16040, after CAT's 16040) -> LoadAdditionalFrames
0x00428710 (tools/ballz_pose.py load_breed_frames).  bn.scp's actions use those frames as soon as
the pet walks (16071..16091) and sits (16329..16352).  Its class also answers false to GetIsCatz /
GetIsDogz (vslots 0x14 / 0x18), has its own EyesNormal (fixed lid targets 32, 32, -8, -8: no
draws), GetPostureLayerToDo 0x67 and adoption / case icons in the DLL (faithful/breedinit.js).

  1. The Adoption Center (top-level reseed 8, was 4 before the mice moved the stream) offers a Bunny ("Cotton"), shown in the window; the
     adopt button (ButtA) pressed / released at frames 45 / 46, named Rex at 47 and confirmed at
     48: it goes to the Family Room and comes out of the case (its BN frames from frame 134).
  2. A Bunny left out (Pets in Playpen) comes out of the case in the Family Room at frame 1."""
NOW = 946684800
_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_BN = {'id': 3000, 'species': 0, 'lnz': 'Catz/Bunny/LNZ/BN.lnz'}

FIXTURES = [
    {'name': 'Bunny: offered at the Adoption Center, adopted, out in the Family Room (its BN frames)',
     'seed': 1, 'reseed': 8, 'now': NOW, 'timer': True, 'frames': 200,
     'mouse': {'45': [['press', 498, 238]], '46': [['release', 498, 238]]},
     'answers': {'47': ['Rex', 'Me'], '48': True}},
    {'name': 'Bunny: left out, comes out of the case in the Family Room (its BN frames)',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 150, 'registry': _REG, 'adopted': [_BN]},
]
