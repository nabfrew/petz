"""Session cases of tools/gen_sceneanim_fixtures.py for the user's own files (tools/sprite_pict.py,
tools/shell.py find_user_areas; docs/reverse-engineering/notes/shellbits.md): `pictures` {name: a file under res/ (and data/)
that stands for the user's BMP}, `user_env` [names of custom scenes: only the header the exe tests]."""
import base64
import os
import struct

import shell as SH

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PICT = {'logo.bmp': 'Petz_4/BITMAP/508.bmp', 'not a picture.bmp': 'Petz_4/DIALOG/215.bin'}
ENV = struct.pack('<II', SH.PETZ_VERSION, len(SH.EDITOR_COPYRIGHT)) + SH.EDITOR_COPYRIGHT


def _rclick(f, x, y):
    return {str(f): [['press', x, y, 'right']], str(f + 1): [['release', x, y, 'right']]}


def pictures(c):
    """{name: bytes} of a case."""
    out = {}
    for name, path in c.get('pictures', {}).items():
        with open(os.path.join(ROOT, 'res', path), 'rb') as f:
            out[name] = f.read()
    return out


def user_env(c):
    """{file name: bytes} of a case's custom scenes."""
    import fixtures_menus as FM
    e = c.get('user_env', [])                    # a dict {name: a builder of fixtures_menus.SCENES}: whole scenes
    return {n + '.env': FM.SCENES[e[n]]() if isinstance(e, dict) else ENV for n in e}


def env_b64(c):
    return {k: base64.b64encode(v).decode('ascii') for k, v in user_env(c).items()}


FIXTURES = [
    # the Family Room's picture frame: a file that is no BMP (WarnErr 0x41), a picture, the frame dropped on
    # the floor (physical), quit: "... Physical" 1 and "... PictFile"; the next session hangs it no more
    {'name': 'shellbits: a picture chosen for the picture frame, dropped, quit and reload',
     'seed': 1, 'now': 946684800, 'reseed': 39, 'timer': True, 'frames': 110, 'pictures': PICT,
     'registry': {'First Time Run': 0}, 'adopted': [], 'goto': {'3': 'Family Room', '85': 'Family Room'},
     'mouse': {**_rclick(20, 547, 55), **_rclick(30, 547, 55),
               '45': [['press', 547, 55]], '48': [['move', 547, 200]], '51': [['move', 547, 400]],
               '56': [['release', 547, 400]]},
     'answers': {'22': 'not a picture.bmp', '23': None, '32': 'logo.bmp'},
     'quit_reload': {'frame': 80, 'seed': 2, 'now': 946771200}},
    # the wanted poster: its picture is there again at the next visit
    {'name': 'shellbits: a picture chosen for the wanted poster, the area left and entered again',
     'seed': 1, 'now': 946684800, 'reseed': 39, 'timer': True, 'frames': 70, 'pictures': PICT,
     'registry': {'First Time Run': 0}, 'adopted': [],
     'goto': {'3': 'Wild West', '35': 'Kitchen', '50': 'Wild West'},
     'mouse': {'20': [['press', 880, 70]], '21': [['release', 880, 70]]}, 'answers': {'22': 'logo.bmp'}},
    # custom scenes in the Go To menu, "More Custom Scenes..." (a low screen: at most 4), DIALOG 215
    {'name': 'shellbits: custom scenes in the Go To menu and its More Custom Scenes dialog',
     'seed': 1, 'now': 946684800, 'reseed': 39, 'timer': True, 'frames': 40, 'work_h': 480,
     'user_env': ['My Attic', 'my barn', 'Zoo', 'Moon', 'Cellar'], 'registry': {'First Time Run': 0}, 'adopted': [],
     'commands': {'12': [12001], '20': [13998]}, 'answers': {'21': 4}},
]
