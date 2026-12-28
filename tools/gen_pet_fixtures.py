#!/usr/bin/env python3
"""Reference pet renders for tests/pet_render.test.mjs (JS must match byte for byte).

  python tools/gen_pet_fixtures.py [--no-sweep]
      -> fixtures/pet/{cases.json, <name>.bin, lnz_parity.json, sweep.json}

Fixtures are derived from the game data, so they go to the gitignored data/ tree (run
extract/extract.py first).  Each case draws its frames in order with ONE PetDrawer (pose
state, z-order, RNG and texture scroll persist between frames, as in the game); <name>.bin is the
concatenation of every frame's top-down W*H indexed pixels.
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from draw_pet import PetDrawer  # noqa: E402

OUT = os.path.join(ROOT, 'fixtures', 'pet')

CASES = [
    {'name': 'calico_front', 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'frames': [0]},
    {'name': 'calico_side_lids', 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'frames': [500], 'rot': 64,
     'lids': [40, 55], 'lid_tilt': [6, -4]},
    {'name': 'calico_seq_head', 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'frames': [3000, 3001, 3002, 9000],
     'rot': 32, 'tilt': 8, 'head': [20, -10, 6], 'seed': 7, 'rand_seed': 12345, 'tick': 0},
    {'name': 'dalmatian_front', 'lnz': 'Dogz/Dalmatian/LNZ/DM.lnz', 'frames': [0]},
    {'name': 'dalmatian_turn', 'lnz': 'Dogz/Dalmatian/LNZ/DM.lnz', 'frames': [1200, 1201], 'rot': -40,
     'head': [20, 10, 0], 'look': [3, -2], 'tick': 1},
    {'name': 'dalmatian_back', 'lnz': 'Dogz/Dalmatian/LNZ/DM.lnz', 'frames': [700], 'rot': 128, 'roll': 10},
    # the Bunny's extension library (Bunny.cat InitPet -> LoadBreedFrames BN.bhd, frames 16040..16627)
    # after CAT's frames, on one drawer
    {'name': 'bunny_ext', 'lnz': 'Catz/Bunny/LNZ/BN.lnz', 'frames': [100, 16040, 16345, 16627], 'rot': 40,
     'head': [10, -6, 0], 'seed': 3, 'rand_seed': 77},
]


def run_case(c):
    pd = PetDrawer(os.path.join(ROOT, 'res', c['lnz']), c.get('seed', 1), None, c.get('rand_seed', 1))
    lids, lt = c.get('lids', [0, 0]), c.get('lid_tilt', [0, 0])
    rstate = {'lid0': lids[0], 'lid1': lids[1], 'lidoff1': lt[0], 'lidoff0': lt[1]}
    if c.get('look'):
        rstate.update(look=c['look'], look_mode=1)
    blobs, frames = [], []
    for f in c['frames']:
        st = pd.default_state(f, rot=c.get('rot', 0), tilt=c.get('tilt', 0), roll=c.get('roll', 0),
                              head=list(c.get('head', [0, 0, 0])))
        img, info = pd.draw(st, rstate, c.get('size'), c.get('margin', 8), tick=c.get('tick', 0))
        b = img.tobytes()
        blobs.append(b)
        frames.append({'frame': f, 'width': int(img.shape[1]), 'height': int(img.shape[0]),
                       'md5': hashlib.md5(b).hexdigest(), 'bbox': info['bbox']})
    return b''.join(blobs), frames


def lnz_parity():
    """lnz.py's decoded Linez (to_json) for every LNZ in data, seeds 1, 2, 12345."""
    import lnz as lnzmod
    with open(os.path.join(ROOT, 'data', 'manifest.json')) as f:
        manifest = json.load(f)
    resolver = lnzmod.Resolver()
    out = []
    for d in sorted(manifest):
        for fn in manifest[d]:
            if not fn.lower().endswith('.lnz'):
                continue
            rel = d + '/' + fn
            for seed in (1, 2, 12345):
                path = os.path.join(ROOT, 'res', rel)
                cache, lz, warnings, src = lnzmod.load(path, seed, None, None, resolver)
                nb0, _ = lnzmod.guess_num_ballz(cache, resolver, path)     # numBallz handed to the Linez ctor
                out.append({'path': rel, 'seed': seed, 'numBallz': nb0, 'linez': lz.to_json()})
    with open(os.path.join(OUT, 'lnz_parity.json'), 'w') as f:
        json.dump(out, f)
    print('lnz parity: %d parses' % len(out))


ROTS = [0, 64, -64, 128, 32, -96, 100, -20]


def sweep():
    """Every breed/kitten LNZ under Catz/ and Dogz/: 2 frames (one PetDrawer, persistent state),
    rotations, seeds and eyelids varied by index; only md5s are stored."""
    with open(os.path.join(ROOT, 'data', 'manifest.json')) as f:
        manifest = json.load(f)
    files = sorted(d + '/' + fn for d in manifest for fn in manifest[d]
                   if d.split('/')[0] in ('Catz', 'Dogz') and fn.lower().endswith('.lnz'))
    out = []
    for i, rel in enumerate(files):
        try:
            pd = PetDrawer(os.path.join(ROOT, 'res', rel), 1 + i, None, 100 + i)
        except ValueError as e:              # e.g. Bunny/BUNNYALBINO.lnz: [Species] 0, not a breed entry
            print('sweep skip', rel, '-', e)
            continue
        nf = pd.xb.bz.bhd.num_frames
        rot = ROTS[i % len(ROTS)]
        rstate = {'lid0': (i * 13) % 70, 'lid1': (i * 29) % 70, 'lidoff1': i % 7 - 3, 'lidoff0': i % 5 - 2}
        c = {'name': rel, 'lnz': rel, 'seed': 1 + i, 'rand_seed': 100 + i, 'rot': rot, 'tilt': (i % 3) * 6 - 6,
             'head': [(i * 7) % 41 - 20, (i * 11) % 31 - 15, (i % 5) * 3], 'lids': [rstate['lid0'], rstate['lid1']],
             'lid_tilt': [rstate['lidoff1'], rstate['lidoff0']], 'tick': i % 2,
             'frames': [(i * 977 + 13) % nf, (i * 977 + 14) % nf], 'out': []}
        for fr in c['frames']:
            st = pd.default_state(fr, rot=rot, tilt=c['tilt'], head=list(c['head']))
            img, info = pd.draw(st, rstate, None, 8, tick=c['tick'])
            c['out'].append({'frame': fr, 'width': int(img.shape[1]), 'height': int(img.shape[0]),
                             'md5': hashlib.md5(img.tobytes()).hexdigest(), 'bbox': info['bbox']})
        out.append(c)
        print('sweep %-40s frames %s rot %d' % (rel, c['frames'], rot))
    with open(os.path.join(OUT, 'sweep.json'), 'w') as f:
        json.dump(out, f, indent=1)


def main():
    os.makedirs(OUT, exist_ok=True)
    lnz_parity()
    if '--no-sweep' not in sys.argv:
        sweep()
    out = []
    for c in CASES:
        blob, frames = run_case(c)
        with open(os.path.join(OUT, c['name'] + '.bin'), 'wb') as f:
            f.write(blob)
        d = dict(c)
        d['out'] = frames
        out.append(d)
        print('%-18s %s' % (c['name'], ', '.join('f%d %dx%d' % (x['frame'], x['width'], x['height']) for x in frames)))
    with open(os.path.join(OUT, 'cases.json'), 'w') as f:
        json.dump(out, f, indent=1)
    print('wrote', os.path.relpath(OUT, ROOT))


if __name__ == '__main__':
    main()
