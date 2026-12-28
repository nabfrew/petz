#!/usr/bin/env python3
"""Fixtures for tests/toyphys.test.mjs: AlpoSprite::DoDefaultPhysics runs from tools/toyphys.py.

  python tools/gen_toyphys_fixtures.py          -> fixtures/toyphys/cases.json
  python tools/gen_toyphys_fixtures.py --emu    also check every case against the original
                                                 under Unicorn (tools/emu_toyphys.py)

Cases use the tools/emu_toyphys.py format: random single calls (gen_case; DoDefaultPhysics and
Do2DPhysics) and multi-tick
scenarios (a placed toy at rest, a toy dropped in the air, thrown toys, a ledge landing, the toy
case).  Each records, per tick, the sprite's physics fields, the SetDrawRect argument, the
PlayFoleySound calls and the rand() state.
"""
import argparse
import json
import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
import emu_toyphys as ET  # noqa: E402
import toyphys as TP  # noqa: E402

ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, 'fixtures', 'toyphys', 'cases.json')

BEACH_BALL_ADJ = {0: 6, 2: 1, 6: 0, 7: 8, 8: 100, 9: 20, 10: 10, 0x13: 50, 0x15: 30, 0x17: 50,
                  0x19: 95, 0x1A: 95, 0x1B: 95, 0x23: 95}     # InitToyExtraCode 0x100012C0, r%11 = 5


def toy(rect, adj=None, **kw):
    p = {'rect': list(rect), 'vars': {}}
    v = TP.init_vars(p)
    for k, x in (adj or {}).items():
        v['adj'][k] = x
    v['s3B98'] = -1
    v['dropped'] = False
    v.update(kw)
    return v


def scenario(name, rect, v, ticks, horizon=300, ledges=(), others=(), case='none', param=False,
             seed=12345, mouse=(0, 0, 0, 0), mouse2=(0, 0, 0, 0), bouncey=0.0):
    return {'name': name, 'rect': list(rect), 'vars': v, 'others': list(others), 'ledges': [list(l) for l in ledges],
            'case': case, 'user_grab': None, 'cursor': None, 'playpen': [0, 0, 1024, 768], 'taskbar': False,
            'mouse': list(mouse), 'mouse2': list(mouse2), 'gravity': 100, 'horizon': horizon,
            'bouncey': bouncey, 'seed': seed, 'param': param, 'ticks': ticks}


def scenarios():
    bb = BEACH_BALL_ADJ
    out = [
        scenario('placed toy on the floor (zero rect, ctor fields)', [500, 600, 500, 600], toy([500, 600, 500, 600]), 5),
        scenario('placed toy in the air (zero rect)', [500, 100, 500, 100], toy([500, 100, 500, 100]), 5),
        scenario('placed beach ball on the floor', [480, 560, 540, 620], toy([480, 560, 540, 620], bb), 5),
        scenario('beach ball dropped in the air', [480, 100, 540, 160],
                 toy([480, 100, 540, 160], bb, s3BE0=math.pi / 2, dropped=True), 120),
        scenario('beach ball thrown up-right', [200, 500, 260, 560],
                 toy([200, 500, 260, 560], bb, s3BD8=25.0, s3BE0=-1.0, dropped=True), 150),
        scenario('beach ball thrown down-left at the wall', [100, 420, 160, 480],
                 toy([100, 420, 160, 480], bb, s3BD8=30.0, s3BE0=2.5, dropped=True), 150),
        scenario('default toy (adj -1) dropped', [300, 50, 340, 90],
                 toy([300, 50, 340, 90], {0: 6}, s3BE0=1.2, s3BD8=4.0, dropped=True), 80),
        scenario('beach ball sliding on the floor', [300, 560, 360, 620],
                 toy([300, 560, 360, 620], bb, s3C18=1, s3C1C=False, s3BD8=12.0, s3BE0=0.3), 40),
        scenario('thrown onto a ledge', [400, 100, 440, 140],
                 toy([400, 100, 440, 140], bb, s3BD8=6.0, s3BE0=1.4, dropped=True), 60,
                 ledges=[[7, [340, 230, 520, 250]]]),
        scenario('resting on a ledge that moves with the cursor', [400, 190, 440, 230],
                 toy([400, 190, 440, 230], bb, s3C18=2, s3C1C=False, s367C=7, s3680=[330, 230, 510, 250]), 3,
                 ledges=[[7, [340, 230, 520, 250]]], mouse=[50, 50, 30, 20], mouse2=[50, 50, 30, 20]),
        scenario('ledge shaken off by the cursor', [400, 190, 440, 230],
                 toy([400, 190, 440, 230], bb, s3C18=2, s3C1C=False, s367C=7, s3680=[330, 230, 510, 250]), 30,
                 ledges=[[7, [340, 230, 520, 250]]], mouse=[90, 10, 0, 0], mouse2=[0, 0, 40, 30]),
        scenario('toy case dropped', [600, 50, 700, 120],
                 toy([600, 50, 700, 120], {0: 6, 0x15: 100}, s3BD8=40.0, s3BE0=0.5, dropped=True), 80, case='self'),
        scenario('off-screen toy at rest is rescued', [1200, 600, 1240, 640],
                 toy([1200, 600, 1240, 640], bb, s3C18=1, s3C1C=False), 30),
    ]
    oadj = [-1] * 37
    oadj[0] = 6
    out.append(scenario('dropped onto another toy', [500, 200, 540, 240],
                        toy([500, 200, 540, 240], bb, s3BE0=math.pi / 2, dropped=True, s3B98=3), 80,
                        others=[{'rect': [480, 520, 560, 640], 'vars': {'adj': oadj, 's3BD8': 0.0, 's3B98': 0}}]))
    return out


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--emu', action='store_true', help='check every case against the original (Unicorn)')
    ap.add_argument('--n', type=int, default=400, help='random single-call cases (default 400)')
    args = ap.parse_args(argv)
    cases = []
    rng = random.Random(4242)
    for i in range(args.n):
        c = ET.gen_case(rng)
        c['name'] = 'random %d' % i
        c['ticks'] = 1
        cases.append(c)
    cases += scenarios()
    h = ET.EmuHarness(__import__('emu').Emu()) if args.emu else None
    bad = 0
    for c in cases:
        c['results'] = ET.py_run_seq(c)
        if h:
            want = ET.emu_run_seq(h, c)
            for t, (w, g) in enumerate(zip(want, c['results'])):
                d = ET.ulp_diff(w, g)
                if d:
                    bad += 1
                    print('MISMATCH %s tick %d: %s emu %s py %s' % (c['name'], t, d, [w[k] for k in d], [g[k] for k in d]))
                    break
        if c['name'].startswith('random'):
            c['results2d'] = ET.py_run_2d(c)
            if h:
                d = ET.ulp_diff(h.run(c, ET.D2P), c['results2d'])
                if d:
                    bad += 1
                    print('MISMATCH %s Do2DPhysics: %s' % (c['name'], d))
        else:
            r = c['results']
            print('%-50s %3d ticks: state %s, rect %s -> %s' % (c['name'], len(r), [x['s3C18'] for x in r][:12],
                                                                c['rect'], r[-1]['rect']))
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        json.dump(cases, f)
    print('%d cases -> %s%s' % (len(cases), os.path.relpath(OUT, ROOT),
                                ', emulator: %d mismatching cases' % bad if h else ''))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
