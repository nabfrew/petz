#!/usr/bin/env python3
"""Session fixtures for the line fuzz tables (tools/render_ballz.py line_statics), for
tools/oberon.py FIXTURES / tools/gen_sceneanim_fixtures.py (as tools/fixtures_pet2.py).

Vertex4List::s_vinfo 0x0063B3B0 and s_fuzzTables 0x0063B3C8 are class statics: CalcOffsetTable
0x0043D510 grows them (rand() per new fuzz-table entry) and nothing resets them, so a pet put away
and made again (a new XBallz) does not fill them a second time.  A pet left out (Pets in Playpen)
comes out of the case in the Family Room at frame 1 (the Calico's first frame grows fuzz table 1
to 56 entries: 56 rand()); Ctrl+T (control code 20) at frame 5 goes to the Toy Closet, where the pet is
put away (freed at the switch frame) and comes out of the case again at frame 56
(CheckForPetToComeOut at g_ShlGlobals+0x360 == 0x38) as a new PetSprite: no rand() for the
tables.  The Calico case goes back to the Family Room (Ctrl+F, 6) at frame 100 with the pet."""
NOW = 946684800
_REG = {'First Time Run': 0, 'Pets in Playpen': [3000, 0]}
_CA = {'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}
_BD = {'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz'}

FIXTURES = [
    {'name': 'line fuzz tables: a Calico out, the Toy Closet (made again at frame 56), the Family Room',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 140, 'registry': _REG, 'adopted': [_CA],
     'keys': {'5': [20], '100': [6]}},
    {'name': 'line fuzz tables: a Bulldog out, the Toy Closet (made again at frame 56)',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 100, 'registry': _REG, 'adopted': [_BD],
     'keys': {'5': [20]}},
    {'name': 'line fuzz tables: a Calico out, the Clothes Closet (made again at frame 56)',
     'seed': 1, 'now': NOW, 'timer': True, 'frames': 90, 'registry': _REG, 'adopted': [_CA],
     'keys': {'5': [3]}},
]
