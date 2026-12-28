"""petexe of tools/emu_tests.py: whole pets in the areas inside Petz 4.exe -- the Playpen, the Desktop and the screen
saver --, the original against tools/ and faithful/ (docs/reverse-engineering/notes/playpen.md).

tools/emu_petsession.py's sessions with these areas made by InitOberon too (0x00549623 on), a life in one of them or going
between them.  In the saver nobody touches anything until something ends it: a key, a button, the pointer moved.

    python tools/emu_petexe.py [BREED ...] [--n SEEDS] [--seed0 N] [--ticks N] [--mode playpen,desktop,saver,tour]
        [--pets N] [--jobs N] [--trace] [--nojs] [-v]

--mode  playpen, desktop: a life there; saver: the screen saver goes on and off from one of them or the Family Room, with
the pets out or at home; tour: all three and the Kitchen, gone to in turn, the pets along."""
import os
import random
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu_petsession as PS  # noqa: E402
from emu import TEB  # noqa: E402
import emu_session as S  # noqa: E402
import exeareas as XA  # noqa: E402
import goalmanager as GM  # noqa: E402
from emu_toys import G_OBERON  # noqa: E402,F401
from unicorn import UC_HOOK_CODE  # noqa: E402

SAVER = 'Screen Saver'
GET_NEW, RETURN, CLIMB, SECOND = 0x00531490, 0x00531640, 0x004F4EA0, 0x0056EFD3
REACHED = {'GetNewSSProp': GET_NEW, 'brought': 0x00507948, 'ReturnSSProp': RETURN, 'climbs': CLIMB, 'copies': SECOND,
           'came itself': 0x0056EF54}
WISH = {'playpen': {'toy': 2, 'hold': 2, 'case': 1}, 'desktop': {'toy': 2, 'hold': 2, 'case': 1}, 'saver': {'toy': 1, 'load': 3},
        'tour': {'toy': 1, 'hold': 1}}


class Ended(Exception):
    """Both sides' frame threw an ErrorType nobody stops (OB-571)."""


class World(PS.World):
    def reset(self):
        super().reset()
        self.e.w32(TEB, 0xFFFFFFFF)                      # (the frames a Cut left behind)
        self.throws.live.clear()
        self.e.w8(self.e.u32(S.G_SSV) + 9, getattr(self, 'wallpaper', 0))    # CSSvGlobals::LoadGlobals
        desk, work, self.playpen = self.sizes
        self.e.write(self.shl + 0x288, struct.pack('<4i', 0, 0, *desk))
        self.e.write(self.shl + 0x29C, struct.pack('<4i', 0, 0, *work))

    def tick(self):
        try:
            super().tick()
        except S.Cut:
            if not Port.last.ob.ended:
                raise
            raise Ended from None
        if Port.last.ob.ended:
            raise AssertionError('the port ended, the original did not')
        a, b = tuple(self.e.s32s(self.shl + 0x2AC, 4)), tuple(Port.last.ob.shl.r2AC)
        assert a == b, ('+0x2AC', a, b)

    def input(self, op):
        if op[0] == 'size':                              # PetzApp::DoWM_SIZE
            app = self.e.alloc(0x40)
            self.e.w32(app + 0xC, 2)
            self.playpen = tuple(op[1:])
            return self.e.call(0x004751A0, self.e.u32(self.shl + 0x4C8), 0, *op[1:], this=app)
        if op[0] != 'want':
            return super().input(op)
        e, p = self.e, self.pets[op[1]]                  # GoalToken(goal, priority, Empty x 2, a28, -1, -1), AddGoal
        tok, empty = e.alloc(0x140), self.empty
        e.call(0x004B7AF0, *op[2:4], empty, empty, op[4], -1, -1, this=tok)
        self.v(e.u32(p + 0x3D54), 0x10, tok)

    def start(self, c, shl, again=None):
        self.wallpaper, self.sizes = c['registry'].get('SSV Use Wallpaper', 0), ((1024, 768),) * 3
        if c.get('desktop'):
            self.sizes = (*c['desktop'], c['registry']["Playpen's AreaRect"][2:4])
        super().start(dict(c, areas=[a for a in c['areas'] if a not in S.EXE]), shl, again)


class Port(PS.Port):
    def __init__(self, area, product=2):
        super().__init__(area, product)
        self.area = S.EXE                                # (S.PySide.state: the saver's own fields)
        Port.last = self

    def input(self, op):
        if op[0] == 'size':
            return XA.resize_playpen(self.ob, *op[1:])
        if op[0] != 'want':
            return super().input(op)
        self.pets[op[1]].gm.add_goal(GM.GoalToken(*op[2:4], GM.EMPTY_SPRITE, GM.EMPTY_SPRITE, op[4], -1, -1))


def user(py, c, s, rng):
    """What the user does before the tick to come."""
    ob = py.ob
    if ob.current.name == SAVER and ob.pending is not None:
        return []
    if ob.current.name == SAVER:
        if s.get('saver') is None:
            s['saver'], s['do'] = rng.choice(c['stay']), 'rest'
        s['saver'] -= 1
        at = list(py.run.at or (500, 300))
        if s['saver'] > 0:
            return [] if rng.random() < 0.95 else [['move', at[0], at[1]]]
        s['saver'], s['goto'], s['wait'] = None, rng.choice(c['between']), 5
        return rng.choice(([['keydown', 65], ['keyup', 65]], [['move', at[0] + 1, at[1] + 2]], [['press'] + at, ['release'] + at],
                           [['rpress'] + at, ['rrelease'] + at]))
    ops = USER(py, c, s, rng)
    if ob.current.name == 'Playpen' and ob.pending is None and not ops and rng.random() < 0.005:   # (seldom of its own)
        ops = [['want', i, 0x11, 60, 0] for i, b in enumerate(py.pets) if not py.is_freed(b) and b.pet.run is py.run][:1]
    if c.get('desktop') and ob.current.name == 'Playpen' and ob.pending is None and not ops and rng.random() < 0.01:
        ops = [['size', rng.randrange(300, c['desktop'][1][0] + 1), rng.randrange(250, c['desktop'][1][1] + 1)]]
    return ops


def make_case(mode, breeds, seed, ticks, area=None, pets=1, age=None):
    c, _ = MAKE('door', breeds, seed, ticks, 'Playpen', pets, age)
    rng = random.Random('petexe %s %s %d' % (mode, ' '.join(breeds), seed))
    c.update(mode=mode, exe=True, wish=WISH[mode], stay=(400, 700, 1000), between=(40, 80, 150))
    first = {'playpen': 'Playpen', 'desktop': 'Fullscreen'}.get(mode) or rng.choice(('Family Room', 'Playpen', 'Fullscreen'))
    goes = {'saver': [SAVER], 'tour': ['Playpen', 'Fullscreen', SAVER, 'Kitchen']}.get(mode, [])
    c.update(area=first, goes=goes, areas=list(S.EXE) + (['Kitchen'] if mode == 'tour' else []))
    c['registry'].update({"Oberon's Area": first, 'SSV Use Wallpaper': rng.randrange(2)})
    if mode == 'saver' and rng.random() < 0.5:
        c['registry']['Pets in Playpen'] = [0, 0]        # at home: copies
    if mode == 'tour':
        c['stay'] = (150, 300)
    if seed % 2:                                         # the screen and its work area, the Playpen's window
        c['desktop'] = [[1600, 900], [1600, 860]]
        c['registry']["Playpen's AreaRect"] = [0, 0, 800, 600, 0]
    return c, rng


USER, MAKE, RUN = PS.user, PS.make_case, PS.run_case


def run_case(c, rng, *a, **k):
    w = PS.world(c)
    if not getattr(w, 'exe_counted', False):
        w.exe_counted = True
        for n, va in REACHED.items():
            w.reach(va, n)
    at = rng.getstate()
    try:
        return RUN(c, rng, *a, **k)
    except Ended:                                        # both ended the game: all up to there
        n = len(c['ops']) - 1
        rng.setstate(at)
        c.update(ticks=n, ops=[])
        r = RUN(c, rng, *a, **k)
        c['reached']['ended'] = 1
        return r


def install():
    """tools/emu_petsession.py's loop with this module's cases."""
    PS.World, PS.Port, PS.user, PS.make_case, PS.run_case = World, Port, user, make_case, run_case
    PS.REACHED = tuple(PS.REACHED) + tuple(REACHED)


def one(a):
    if PS.make_case is not make_case:
        install()
    return PS.one(a)


def petexe(args, Result, run_js):
    """tools/emu_tests.py petexe: --n 250 for one life of each mode; TICKS=n, SEED=n (the first seed)."""
    from concurrent.futures import ProcessPoolExecutor
    r, ticks, seed0 = Result('petexe'), int(os.environ.get('TICKS', 400)), int(os.environ.get('SEED', 1))
    work = [(mode, [('Catz/Calico', 'Dogz/Labrador'), ('Dogz/Bulldog', 'Catz/Tabby')][(i + k) % 2], seed0 + i,
             ticks * (2 if mode == 'saver' else 1), {'pets': 1 + k % 2, 'js': args.js, 'stop': 'any'})
            for i in range(max(1, args.n // 250)) for k, mode in enumerate(WISH)]
    seen = dict.fromkeys(REACHED, 0)
    with ProcessPoolExecutor(2) as pool:                 # (a process of its own: `install` changes emu_petsession)
        for w, (c, t, out) in zip(work, pool.map(one, work)):
            for _ in range(t):
                r.check(True, '')
            r.check(not out, '%s seed %d %s: %s' % (w[0], w[2], w[1], ' '.join(out)[:1200]))
            for n in seen:
                seen[n] += c.get('reached', {}).get(n, 0)
    r.notes.append('%d lives; %s' % (len(work), ', '.join('%s %d' % x for x in seen.items())))
    return r


TESTS = {'petexe': petexe}


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('breeds', nargs='*')
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--n', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=300)
    ap.add_argument('--age', type=int)
    ap.add_argument('--pets', type=int, default=1)
    ap.add_argument('--mode', default='playpen')
    ap.add_argument('--jobs', type=int, default=1)
    ap.add_argument('--trace', action='store_true', help='who asked for each rand() of the tick where they part')
    ap.add_argument('--any', action='store_true', help='stop at the first difference of any kind')
    ap.add_argument('--nojs', action='store_true')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    brs = a.breeds or ['Catz/Calico']
    opt = {'pets': a.pets, 'age': a.age, 'trace': a.trace, 'v': a.v, 'js': not a.nojs, 'stop': 'any' if a.any else 'rand'}
    work = [(m, (br,) + tuple(x for x in brs if x != br), sd, a.ticks, opt)
            for m in a.mode.split(',') for sd in range(a.seed0, a.seed0 + a.n) for br in brs]
    if a.jobs > 1:
        from concurrent.futures import ProcessPoolExecutor
        res = ProcessPoolExecutor(a.jobs).map(one, work)
    else:
        res = map(one, work)
    for c, n, out in res:
        print('%s seed %d %s %s: %d ticks%s %s' % (c['mode'], c['seed'] // 7 if 'exe' in c else c['seed'], c['breeds'], c['area'], n,
                                                   ' DIFFER' if out else ' equal', {k: v for k, v in c.get('reached', {}).items() if v}))
        print('\n'.join(out), end='\n' if out else '', flush=True)
