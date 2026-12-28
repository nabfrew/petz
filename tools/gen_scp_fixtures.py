#!/usr/bin/env python3
"""ScriptSprite VM traces for tests/scriptvm.test.mjs (faithful/scriptvm.js must match tools/scriptvm.py).

  python tools/gen_scp_fixtures.py  ->  fixtures/scp/cases.json

Derived from game data, so written to the gitignored data/ tree.  Each case: one pet (LNZ),
MSVCRT seed, the actions pushed at tick 0 (several = transitions computed at push time), optional
scheduled ResetStack/push ops, and the per-tick trace (scriptvm.trace_record).  Cases were chosen
with a coverage sweep over every action of the Calico and the Dalmatian: multi-script actions,
nested playAction + loops with rand2 counts, layered actions (plain + callback), 1/2/3-step
BuildTransition chains, dialog blocks (doneTalking0/1 insertion, dialogSynch waits), store/recall,
setLayeredBaseFrame, pivots, glue, look verbs and the reset-blend list after a hard ResetStack.
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import scriptvm as V  # noqa: E402

OUT = os.path.join(ROOT, 'fixtures', 'scp')
CAT = 'Catz/Calico/LNZ/CA.lnz'
DOG = 'Dogz/Dalmatian/LNZ/DM.lnz'

CASES = [
    # cat
    {'name': 'cat_177_loop', 'lnz': CAT, 'actions': [177], 'ticks': 260, 'seed': 5, 'loop': True},
    {'name': 'cat_535_trans3', 'lnz': CAT, 'actions': [535], 'ticks': 200, 'seed': 11},
    {'name': 'cat_store_recall', 'lnz': CAT, 'actions': [1402, 1112, 1113], 'ticks': 240, 'seed': 3},
    {'name': 'cat_873_dialog', 'lnz': CAT, 'actions': [873], 'ticks': 160, 'seed': 9},
    {'name': 'cat_misc', 'lnz': CAT, 'actions': [414, 849, 1086, 1319, 42], 'ticks': 300, 'seed': 21},
    {'name': 'cat_pose_chain', 'lnz': CAT, 'actions': [291, 342, 494, 1141], 'ticks': 300, 'seed': 2},
    {'name': 'cat_reset_hard', 'lnz': CAT, 'actions': [146, 5, 177], 'ticks': 120, 'seed': 4,
     'reset_at': 'hard', 'then': [5]},
    {'name': 'cat_reset_graceful', 'lnz': CAT, 'actions': [177], 'ticks': 120, 'seed': 6,
     'reset_at': 'graceful', 'then': [319]},
    # dog
    {'name': 'dog_185_loop', 'lnz': DOG, 'actions': [185], 'ticks': 260, 'seed': 7, 'loop': True},
    {'name': 'dog_551_donetalking1', 'lnz': DOG, 'actions': [551], 'ticks': 160, 'seed': 1},
    {'name': 'dog_store_recall', 'lnz': DOG, 'actions': [1099, 1100, 1019, 1020], 'ticks': 260, 'seed': 13},
    {'name': 'dog_misc', 'lnz': DOG, 'actions': [294, 918, 916, 2, 4, 18], 'ticks': 320, 'seed': 17},
    {'name': 'dog_pose_chain', 'lnz': DOG, 'actions': [1416, 247, 1442, 263], 'ticks': 300, 'seed': 8},
    {'name': 'dog_reset_hard', 'lnz': DOG, 'actions': [49, 4, 185], 'ticks': 120, 'seed': 10,
     'reset_at': 'hard', 'then': [56]},
]


def find_reset_tick(c, pet):
    """First tick >= 15 after whose pop the VM is in the state the reset kind needs:
    hard = ResetStack(1) with framesPlayed <= 1 (non-graceful: reset-blend list), graceful = > 1."""
    vm = pet()
    for a in c['actions']:
        vm.push_stored_action(a, -1)
    for t in range(1, c['ticks']):
        vm.pet_pop_script(t)
        if t < 15 or vm.action < 0:
            continue
        if c['reset_at'] == 'hard' and vm.frames_played <= 1 and vm.get_num_frames_remaining() > 3:
            return t + 1
        if c['reset_at'] == 'graceful' and vm.frames_played > 3:
            return t + 1
    raise RuntimeError('%s: no reset point' % c['name'])


def run_case(c, xbs):
    lnz = os.path.join(ROOT, 'res', c['lnz'])
    if lnz not in xbs:
        xbs[lnz] = V.make_pet(lnz)
    proto = xbs[lnz]
    scp = V.load_scp(lnz, proto.fd.xb.species)

    def pet():
        vm = V.ScriptSprite(proto.fd, V.Env(V.MsvcRand(c['seed'])))
        vm.init_script_sprite()
        vm.load_scripts(scp)
        return vm

    sched = []
    if c.get('reset_at'):
        t = find_reset_tick(c, pet)
        sched.append([t, 'reset', 1])
        if c.get('then'):
            sched.append([t, 'push', c['then']])
    vm = pet()
    trace = V.run(vm, c['actions'], c['ticks'], c.get('loop', False), None, sched)
    out = {k: c[k] for k in ('name', 'lnz', 'actions', 'ticks', 'seed')}
    out['loop'] = c.get('loop', False)
    out['sched'] = sched
    out['trace'] = trace
    return out


def main():
    if not os.path.isdir(os.path.join(ROOT, 'data')):
        print('data missing: run extract/extract.py first')
        return 1
    os.makedirs(OUT, exist_ok=True)
    xbs = {}
    cases = []
    for c in CASES:
        r = run_case(c, xbs)
        tr = r['trace'][1:]
        frames = len({x['frame'] for x in tr})
        acts = sorted({x['action'] for x in tr if x['action'] >= 0})
        lay = sum(1 for x in tr if any(b not in (0, -1) for b in x['diff_b']))
        blend = sum(1 for x in tr if x['blend_pct'])
        print('%-22s %4d ticks, %4d frames, actions %s, layered %d, blended %d, sched %s'
              % (r['name'], len(tr), frames, acts[:12], lay, blend, r['sched']))
        cases.append(r)
    with open(os.path.join(OUT, 'cases.json'), 'w') as f:
        json.dump(cases, f, separators=(',', ':'))
    print('wrote', os.path.join(OUT, 'cases.json'))
    return 0


if __name__ == '__main__':
    sys.exit(main())
