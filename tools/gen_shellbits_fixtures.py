#!/usr/bin/env python3
"""For tests/shellbits.test.mjs, into fixtures/shellbits/ (gitignored):
portraits.json: the pets' portraits (tools/headshot.py), every breed LNZ alone and some with a carried
baby: the DIB's md5 and rand(); wallpapers.json: each wallpaper's tile port and window
(tools/shellmenu.py wallpaper_tile, tile_window); petdialogs.json: the Family Tree window's and the pet
menus' op lists (tools/petdialogs.py view_cases); diary.json: random runs of the Travel Diary and its pictures'
pixels (tools/emu_diary.py run_port, make_bmp; tests/diary.test.mjs); publisher.json: random runs of
the Publisher's wizard over every template (tools/publisher.py run_case; tests/publisher.test.mjs); plytoys.json: the player's toys (tools/emu_plyplayer.py).  Arguments: some of the names only."""
import base64
import glob
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import headshot as HS
from draw_pet import PetDrawer
from image import ROOT

OUT = os.path.join(ROOT, 'fixtures', 'shellbits')


def write(name, cases):
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, name), 'w') as f:
        json.dump(cases, f)
    print('wrote %s (%d cases)' % (os.path.join(OUT, name), len(cases)))


def wallpapers():
    import shellmenu as SM
    out = []
    for name, _ in SM.wallpapers():
        got, w, h, tile = SM.wallpaper_tile(name)
        win = SM.tile_window(tile, w, h, 1024, 768)
        out.append({'name': name, 'got': got, 'w': w, 'h': h, 'tile': hashlib.md5(tile).hexdigest(),
                    'window': hashlib.md5(win).hexdigest()})
    write('wallpapers.json', out)


def portraits():
    res = os.path.join(ROOT, 'res')
    files = []
    for f in sorted(glob.glob(res + '/Catz/*/LNZ/*.lnz') + glob.glob(res + '/Dogz/*/LNZ/*.lnz')):
        try:
            PetDrawer(f)
        except ValueError:                  # a variation fragment (the Bunny's colours): no [Species]
            continue
        files.append(os.path.relpath(f, res).replace(os.sep, '/'))
    jobs = [(f, None) for f in files] + [(f, files[(i * 7 + 1) % len(files)]) for i, f in enumerate(files[::3])]
    out = []
    for a, b in jobs:
        pd = PetDrawer(os.path.join(res, a))
        kid = PetDrawer(os.path.join(res, b)) if b else None
        d = HS.head_shot_dib(pd, kid)
        out.append({'lnz': a, 'baby': b, 'md5': hashlib.md5(d).hexdigest(), 'bytes': len(d),
                    'rng': [pd.rng.s, kid.rng.s if kid else None]})
    write('portraits.json', out)


def diary():
    import random
    import diary as D
    import emu_diary as ED
    rng = random.Random(20034)
    runs = [ED.make_case(rng) for _ in range(150)]
    out = [{'case': c, 'want': ED.run_port(c)} for c in runs]
    pics = []
    for k, (w, h) in enumerate([(100, 60), (225, 195), (226, 100), (223, 193), (640, 480), (200, 600), (1, 1), (3, 700), (300, 40)] * 2):
        b = ED.make_bmp(rng, w, h, (1, 4, 8, 16, 24, 32)[k % 6], k in (7, 8))
        img = bytes(v for row in D.draw_picture(D.read_dib(b)) for c in row for v in ((*c, 255) if c else (0, 0, 0, 0)))
        pics.append({'bmp': base64.b64encode(b).decode('ascii'), 'md5': hashlib.md5(img).hexdigest()})
    write('diary.json', [{'runs': out, 'pictures': pics}])


def publisher():
    import random
    import publisher as P
    rng, out = random.Random(20044), []
    for _ in range(400):
        c = P.make_case(rng)
        out.append({'case': c, 'want': P.run_case(c, P.GameHost(P.GAME, c['pets'], c['pics']))})
    write('publisher.json', out)
    import emu_plyplayer as E
    write('plytoys.json', E.cases())


def petdialogs():
    import petdialogs as PD
    write('petdialogs.json', PD.view_cases())


if __name__ == '__main__':
    for part in (wallpapers, petdialogs, diary, publisher, portraits):
        if not sys.argv[1:] or part.__name__ in sys.argv[1:]:
            part()
