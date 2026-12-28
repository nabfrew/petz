#!/usr/bin/env python3
"""Scene composition fixtures for tests/scene.test.mjs (faithful/scene.js must match tools/scene.py).

  python tools/gen_scene_fixtures.py  ->  fixtures/scene/cases.json

Derived from game data, so written to the gitignored data/ tree.  Per case: scene, state
(product, flags, choices), the sorted sprite ids and the md5 of the 1024x768 port.  Cases: every
scene in extract/scenes/ with a background at its default state, then every flag on, every option
of each choice a sprite depends on, and each product.
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import palette as P  # noqa: E402
import scene as S  # noqa: E402

OUT = os.path.join(ROOT, 'fixtures', 'scene')


def states(sc):
    base = S.default_state(sc)
    yield 'default', base
    bools = [k for k, v in base['flags'].items() if isinstance(v, bool)]
    if bools:
        st = json.loads(json.dumps(base))
        for k in bools:
            st['flags'][k] = True
        yield 'all flags', st
    for sp in sc.get('sprites', []):              # integer flags that pick a frame group
        spec = sp.get('frame') or {}
        if 'byFlag' in spec:
            for v in range(len(spec['groups'])):
                if v != base['flags'][spec['byFlag']]:
                    st = json.loads(json.dumps(base))
                    st['flags'][spec['byFlag']] = v
                    yield '%s=%d' % (spec['byFlag'], v), st
    used = json.dumps(sc.get('sprites', []))
    for k, v in sc.get('choices', {}).items():
        if '"choice": "%s"' % k not in used and '"origin": "%s"' % k not in used:
            continue                    # only toys depend on it (toys not composed yet)
        opts = v['options']
        if isinstance(opts, dict):       # a random point: {"X": [lo, hi], "Y": [lo, hi]}
            opts = [[opts['X'][0], opts['Y'][0]], [opts['X'][1], opts['Y'][1]]]
        # an origin only shows when its sprites exist: apply their own `when` choice too
        gate = [sp['when'] for sp in sc['sprites'] if isinstance(sp.get('rect'), dict)
                and sp['rect'].get('origin') == k and sp.get('when', {}).get('choice')][:1]
        for opt in opts:
            if opt != v['default'] or gate:
                st = json.loads(json.dumps(base))
                st['choices'][k] = opt
                for g in gate:
                    st['choices'][g['choice']] = g['is']
                yield '%s=%s' % (k, json.dumps(opt) if isinstance(opt, list) else opt), st
    for prod in (0, 1):
        st = json.loads(json.dumps(base))
        st['product'] = prod
        yield 'product %d' % prod, st


def main():
    pal = P.game_palette('8bpp')
    it = P.build_itable(pal)
    cases = []
    for fn in sorted(os.listdir(S.SCENES)):
        name = fn[:-5]
        sc = S.load_scene(name)
        if not sc.get('background'):
            continue
        for label, st in states(sc):
            port, order, _ = S.compose(name, st, pal, it)
            cases.append({'name': '%s %s' % (name, label), 'scene': name, 'state': st,
                          'order': [s['id'] for s in order], 'md5': hashlib.md5(bytes(port)).hexdigest()})
            print('%-40s %s %s' % (cases[-1]['name'], cases[-1]['md5'], ' '.join(cases[-1]['order'])))
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, 'cases.json'), 'w') as f:
        json.dump(cases, f, indent=1)
    print('%d cases -> %s' % (len(cases), OUT))


if __name__ == '__main__':
    main()
