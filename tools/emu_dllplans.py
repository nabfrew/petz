"""The goals, plans and states the toy DLLs register, under emulation (tools/emu_tests.py `dllplan`, `dllfilter`): the
Music Box's dance, the three plush toys' play, the Sled's ride and the snowball's hit.  The DLL's own code runs in the
worlds of tools/emu_plans.py (Execute bodies and the helpers in the Goal's / Plan's vtable) and tools/emu_filters.py (the
Goals' Filters), against tools/toybeh/ and its JS twin (tools/emu_dllplans.mjs).

    python tools/emu_dllplans.py [--n N] [--no-js]      PLAN=<the case number below, hex> for one, in full

The case numbers: 0x200 + k a plan, 0x1200 + k a goal, 0x2200 + k a state (TOYS below); the ids the game gives them
don't matter to the bodies.  See docs/reverse-engineering/emulation.md and docs/reverse-engineering/notes/toysession.md."""
import os
import struct

import emu_filters as EF
import emu_plans as EP
import emu_toys as ET
from emu_plans import GOAL, STATE, Left
from image import ROOT

# DLL, the port's module; the vtables of its Goal, Plan and State
TOYS = [('Music Box', 0x100068B4, 0x100068E0, 0x100068D0), ('Catz Plush', 0x1000587C, 0x100058A8, 0x10005898),
        ('Dogz Plush', 0x1000485C, 0x10004878, 0), ('Parrot Plush', 0x1000485C, 0x10004878, 0),
        ('Sled', 0x10005868, 0x10005854, 0x10005844), ('Snowballz', 0x10004838, 0, 0)]
P0, G0, S0 = 0x200, GOAL + 0x200, STATE + 0x200
SLED = S0 + 4
GOAL_BYTES = bytes((0, 0, 1, 0, 1, 0, 0, 0))
PLAN_ID, STATE_ID = 0x71, 0x62                           # what +0x3C70 / +0x3C74 of every toy say


class Dlls(ET.ToyEnv):
    """The loader of tools/emu_toys.py alone, on an Emu of another world."""
    def __init__(self, e):                               # noqa: the parents' set-up is not wanted
        self.e, self.dlls, self.next_dll, self.traps, self.hits = e, {}, ET.DLL_BASE, {}, set()
        self.math = ET.X87Trig(e)
        self.new, self.free = e.stub(lambda em, a: em.alloc(a[0]), 1), e.stub(lambda em, a: 0, 1)
        init = e.alloc(64)                               # _initterm(from, to): calls what is not NULL
        e.write(init, bytes.fromhex('568B7424083B74240C730D8B0685C07402FFD083C604EBED5EC3'))
        self.crt = {'_initterm': init, '__RTDynamicCast': 0x00584FA2, '__dllonexit': e.stub(lambda em, a: a[0], 3, 'cdecl'), '_onexit': e.stub(lambda em, a: a[0], 1, 'cdecl')}

    def watch(self, base, size):
        pass

    def load(self, name):
        """-> what to add to the DLL's addresses."""
        self.map_dll(name, os.path.join(ROOT, 'game', 'catz4', 'Toyz', name + '.toy'))
        return self.dlls[name][1]


def port():
    """{case number: the port's function}"""
    import sceneanim  # noqa: F401  (first: the toy modules import each other in a circle)
    import goalmanager as GM
    from toybeh import Music_Box, Sled, Snowballz, _plush_pet as PP
    out = {P0: Music_Box.plan_execute, G0: Music_Box.goal_execute, S0: Music_Box.state_execute,
           P0 + 4: Sled.plan_execute, G0 + 4: Sled.goal_execute, S0 + 4: Sled.state_execute,
           G0 + 5: Snowballz.goal_hit_by_snowball_execute, S0 + 1: PP.state_execute}
    filters = {0: Music_Box.goal_filter, 4: Sled.goal_filter, 5: lambda *a: None}
    for k, cfg in ((1, PP.CATZ), (2, PP.DOGZ), (3, PP.PARROT)):
        out[P0 + k] = _named(lambda b, pt, cfg=cfg: PP.plan_execute(cfg, b, pt), 'plan ' + TOYS[k][0])
        out[G0 + k] = _named(lambda b, g, cfg=cfg: PP.goal_execute(cfg, b, g), 'goal ' + TOYS[k][0])
        filters[k] = lambda b, *a, cfg=cfg: PP.goal_filter(cfg, b, *a)
    return out, filters, GM


def _named(f, name):
    f.__name__ = name
    return f


class World(EP.World):
    def __init__(self):
        super().__init__()
        e, self.this = self.e, {}
        vt = e.u32(self.addr['ta'])
        for off, name, ret, args, pops in ((0x1F0, 'patchdownloadedscripts', 'b', None, 12), (0x2F0, 'getplaying', 'b', [], 0)):
            e.w32(vt + off, self._trap('toy', name, ret, args, pops, False))
        self.spec['patchdownloadedscripts'] = ['b', ['s', 'i', 'b'], 1]
        self.spec['getplaying'] = ['b', [], 0]
        self.spec['myget1alpobyadj'] = ['s', ['b', 's', 'i', 'i', 'i', 'i'], 0]
        for off in (0x280, 0x284, 0x28C):                # GetSpeed, SetSpeed, SetAngle: the toy's own +0x3BD8, +0x3BE0
            e.w32(vt + off, e.u32(EP.TOY_VT + off))
        e.w32(e.u32(self.addr['me']) + 0x830, 0x0050E7E0)          # FindAFoodProp, from its MyGet1AlpoByAdjs
        for n in EP.TOYS:
            e.w32(self.addr[n] + 0x3C70, PLAN_ID)
            e.w32(self.addr[n] + 0x3C74, STATE_ID)
        self.clean = e.read(EP.OBJS, self.top - EP.OBJS)
        env, self.at = Dlls(e), {}
        for k, (name, goal, plan, state) in enumerate(TOYS):
            d = env.load(name)
            for base, v in ((P0, plan), (G0, goal), (S0, state)):
                if v:
                    o = e.alloc(0x40)
                    e.write(o, bytes(0x40))
                    e.w32(o, v + d)
                    if base == G0:
                        e.write(o + 0x14, GOAL_BYTES)
                    self.this[base + k], self.at[base + k] = o, e.u32(v + d + 4)
        for f in sorted({e.u32(e.u32(o) + 4 * i) for p, o in self.this.items() for i in range(3, 6)
                         if e.u32(o) + 4 * i not in {e.u32(q) for q in self.this.values()}}):
            if any(d <= f < d + 0x5000 for _pe, d in ((p, q + 0x10001000) for p, q in env.dlls.values())) and p_is_code(e, f):
                EP.Body(e, f, f + 0x500).fields(e)       # the helpers' fields of the pet
        self.set = {}

    def run(self, va, c, consts, null=None):
        self.set = {}
        self.plan = c['plan']
        out = super().run(va, c, consts, null)
        e = self.e
        for n in ('ta', 'tb'):                           # the ride's doubles
            for o, f in (('3BD8', 's3BD8'), ('3BE0', 's3BE0')):
                k = '%s.%s' % (n, o), '%s.%X' % (n, int(o, 16) + 4)
                if any(q in out[1] for q in k):
                    for q in k:
                        out[1].pop(q, None)
                    out[1]['%s.%s' % (n, f)] = e.f64(self.addr[n] + int(o, 16))
        for (n, k), v in self.set.items():
            if not v:
                out[1]['%s.%s' % (n, k)] = 0
        return out

    def extra(self, put):                                # the toys the case picks for the sled: which way they slide
        for n in EP.TOYS:
            put(self.addr[n], 0x3C94, self.o.pick('flip|' + n, EP.FBOOL), 1)

    def do_patchdownloadedscripts(self, ecx, w):
        a = [self._ptr(w[0]), self.e.read_cstr(w[1]).decode('latin-1'), int(w[2] & 0xFF != 0)]
        self.add('patchdownloadedscripts', self._ptr(ecx), a)
        return self.o.value('patchdownloadedscripts', self._ptr(ecx), a)

    def do_myget1alpobyadj(self, ecx, w):                # cdecl (this, bool, around, adj, test, value, -1)
        a = [int(w[1] & 0xFF != 0), self._ptr(w[2])] + [EP.s32(v) for v in w[3:7]]
        v = self.o.value('myget1alpobyadj', self._ptr(w[0]), a)
        return 0 if v == 'none' else self.addr[v]

    def do_areweasleep(self, ecx, w):                    # the port asks the pet's token
        g, a = (self.e.s32(self.tok[self.name[ecx]] + k) for k in (4, 0x28))
        return int(g in (0x57, 0x58) and a == 1 or g == 0x59)

    def _setter(name):                                   # noqa: N805
        def f(self, ecx, w):
            self.set[(self._ptr(ecx), name)] = w[0] & 0xFF
            return 1
        return f
    do_setphysical, do_setgrabable, do_setclipable = _setter('physical'), _setter('f3667'), _setter('clipable')

    def do_playsoundindex(self, ecx, w):                 # (the sound's handle, index, pan?, volume, .., ..)
        return self.add('playsoundindex', self._ptr(ecx), [EP.s32(v) for v in w[1:6]]) or w[0]

    def do_setdrawpoint(self, ecx, w):
        if self.plan != SLED:
            return super().do_setdrawpoint(ecx, w)
        n = self._ptr(ecx)
        x, y = self.o.value('getdrawpoint', n, [])       # the port moves the rect: compared as the way moved
        self.add('moveby', n, [EP.s32(w[1]) - x, EP.s32(w[2]) - y])
        self.e.write(w[0], struct.pack('<2i', 0, 0))
        return w[0]


def p_is_code(e, f):
    b = e.read(f, 1)[0]
    return b in (0x51, 0x53, 0x55, 0x56, 0x6A, 0x83, 0x8A, 0x8B, 0x64)      # a prologue


class Beh:
    """The toy's class in the port, as far as a pet asks it."""
    def __init__(self, w):
        self.w = w

    def patch_downloaded_scripts(self, run, t, b, name, frames):
        return self.w.ask(t['id'], 'patchdownloadedscripts', [b, name, frames], {})

    def get_playing(self, run, t):
        return self.w.ask(t['id'], 'getplaying', [], {})


class Run:
    def __init__(self, w, o):
        self.__dict__.update(o.__dict__)
        self.beh = {n: Beh(w) for n in EP.TOYS}
        self._w = w

    def rand(self):
        return self._w.rng.rand()

    def sound(self, t, *a):
        self._w.log.append(['playsoundindex', t['id'], *a, self._w.draws])


def python_side(spec):
    side = EP.python_side(spec)

    def prepare(c):
        for n in EP.TOYS:
            v = side.sp[n]['vars']
            v.update(s3C70=PLAN_ID, s3C74=STATE_ID, flip=bool(side.o.pick('flip|' + n, EP.FBOOL)), physical=True, f3667=True, clipable=True,
                     s3BE0=0.0)
            side.sp[n]['toy'] = n
            side.sp[n]['rect'] = side.o.value('getdrawpoint', n, []) * 2      # its middle
        side.pet.run = Run(side, side.pet.run)
        side.was = {n: dict(side.sp[n]['vars']) for n in EP.TOYS}

    def finish(out):
        for n in EP.TOYS:
            for k in ('s3BD8', 's3BE0', 'physical', 'f3667', 'clipable'):
                v = side.sp[n]['vars'][k]
                if v != side.was[n][k]:
                    out['%s.%s' % (n, k)] = v if isinstance(v, float) else int(v)

    asks = side.ask

    def ask(recv, c, a, k):
        return asks(recv, c, [side.sp[recv], *a] if c == 'setpetbiorhythm3' and len(a) == 2 else a, k)
    side.ask = ask

    def do_setdrawrect(b, r):
        old = b.get_sprite_draw_rect1(b.sprite)
        side.log.append(['moveby', b._n, int(r[0] - old[0]), int(r[1] - old[1]), side.draws])
    side.prepare, side.finish, side.do_setdrawrect = prepare, finish, do_setdrawrect
    return side


def _world():
    if 'w' not in EP._W or not isinstance(EP._W['w'], World):
        fns, _, _ = port()
        EP.TOY_SP1[:] = sorted(fns)
        EP.OWN_PORT = tuple(dict.fromkeys(EP.OWN_PORT + ('lookat',)))
        EP._W.clear()                                    # this process's worlds of the exe's own bodies, if any
        w = World()
        EP._W.update(w=w, py=python_side(w.spec), ends={w.at[p]: w.at[p] + 0xA00 for p in fns},
                     plans={p: (f, w.at[p]) for p, f in fns.items() if p < GOAL},
                     goals={p - GOAL: (f, w.at[p]) for p, f in fns.items() if GOAL <= p < STATE},
                     states={p - STATE: (f, w.at[p]) for p, f in fns.items() if p >= STATE})
    return EP._W


def _worker(job):
    ps, n, full, js = job
    import emu_tests
    W = _world()
    return [EP.run_plan(W['w'], W['py'], p, n, full, emu_tests.run_js if js else None) for p in ps]


def test_dllplan(args, Result, run_js):
    from collections import Counter
    from concurrent.futures import ProcessPoolExecutor
    r = Result("The toy DLLs' own goals, plans and states")
    only = os.environ.get('PLAN')
    todo = [int(x, 16) for x in only.split(',')] if only else sorted(port()[0])
    n = args.n if only else max(60, args.n // 5)
    jobs = [([p], n, bool(only), args.js) for p in todo]
    if len(jobs) == 1:
        res = _worker(jobs[0])
    else:
        with ProcessPoolExecutor(3) as ex:
            res = [x for q in ex.map(_worker, jobs) for x in q]
    total = Counter()
    for p, checks, bad, count, lines in sorted(res, key=lambda x: x[0]):
        r.n += checks
        r.bad += bad
        total.update(count)
        print('%04X %-13s' % (p, TOYS[p & 0xF][0]) + '\n'.join(lines))
    r.notes.append(str(dict(total)))
    return r


# ------------------------------------------------------------------------------------------------ the Filters
class FilterWorld(EF.World):
    """The DLLs' Goals behind the exe's: goals[109 + k] is TOYS[k]'s."""
    NOW = 1000000

    def __init__(self):
        super().__init__()
        e = self.e
        env, self.va = Dlls(e), []
        dt = e.alloc(16)
        e.write(dt, bytes.fromhex('DB442404DA642408C3'))                 # difftime: fild [esp+4]; fisub [esp+8]
        env.crt.update(time=e.stub(lambda em, a: self.NOW, 1, 'cdecl'), difftime=dt)
        self.tab = e.alloc(16)
        self.jmp(0x004B9780, self.stub(self._history, 2))                # GetGoalFromHistory
        for k, (name, goal, _p, _s) in enumerate(TOYS):
            d = env.load(name)
            o = e.alloc(0x40)
            e.write(o, bytes(0x40))
            e.w32(o, goal + d)
            e.write(o + 0x14, GOAL_BYTES)
            e.w32(o + 0x20, 109)
            self.goals.append(o)
            self.va.append(e.u32(goal + d + 12))
        self.stub_at(self.vt + 0x28, lambda t, a: self._put(self.scratch, self.ask('get_draw_rect_of', [self.sp(t)])), 0)
        fld = e.alloc(16)                                # GetSpeed: a double
        self.speed = e.alloc(8)
        ask = self.stub(lambda t, a: e.wf64(self.speed, self.ask('get_speed_of', [self.sp(t)])[0]) or 0, 0)
        e.write(fld, b'\xE8' + struct.pack('<i', ask - fld - 5) + b'\xDD\x05' + struct.pack('<I', self.speed) + b'\xC3')
        e.w32(self.vt + 0x280, fld)
        self.jmp(0x0053D220, self.stub(self._list, 3))                   # Host::GetHostList(pfvector &, Match &, flags)
        self.snow = e.alloc(16)
        self.mark = e.heap_mark()

    def _history(self, t, a):
        r = self.ask('get_goal_from_history', [])
        if not r:
            return 0
        self.e.w32(a[1], self.NOW - r[0])
        return 1

    def _list(self, t, a):
        lst = self.ask('area_collect_hosts', [self.match(a[1]), EP.s32(a[2])])
        d = self.e.alloc_words([self.adr[n] for n in lst] or [0])
        for o, v in ((0, d), (4, len(lst)), (8, max(1, len(lst)))):
            self.e.w32(a[0] + o, v)
        return len(lst)

    def setup(self, c, rng):
        super().setup(c, rng)
        for n in EF.SPRITES:
            self.e.write(self.adr[n] + 0x369A, b'Snow\0' if c['sink'] == n else b'\0\0\0\0\0')

    def invent(self, name, kind, args):
        r = self.rng
        if name == 'get_goal_from_history':
            return r.choice([[], [0], [29], [30], [59], [60], [61], [5000]])
        if name == 'get_speed_of':
            return [r.choice([0.0, 0.0, 0.0, 0.5, -1.0, 7.0])]
        if name == 'get_draw_rect_of':
            x, y = r.choice([0, 0, 0, 100, 200]), r.choice([0, 0, 0, 100, 200])
            return [x, y, x + r.choice([100, 400, 400]), y + r.choice([100, 400, 400])]
        if name == 'get_draw_point_of':
            return [r.choice([0, 50, 99, 100, 150, 199, 200, 399, 400]), r.choice([0, 50, 99, 100, 150, 199, 200, 399, 400])]
        if name == 'get_adj_value_of' and args[1] == 2 and r.random() < 0.7:
            return self.adj2
        return super().invent(name, kind, args)


ASKS = {'get_goal_from_history': 'L', 'get_speed_of': 'L', 'get_draw_rect_of': 'T'}
ADJ2 = [0x11, 0x26, 0x27, 0x47, 0x30, 1]


class Sp(str):
    """A sprite of the Filters' mock with a rect the port reads."""
    m = None

    def __getitem__(self, k):
        return Sp.m.ask('get_draw_rect_of', self) if k == 'rect' else str.__getitem__(self, k)


def py_filter(fn, k, c):
    """emu_filters.py_filter with the questions the DLLs' Filters add (the Sled asks the area and the toy directly)."""
    import spritesearch as SS
    from toybeh import Sled
    keep = SS.get_host_list, SS.area_host, SS.get_speed, SS.is_toy, Sled.get_draw_point, EF.Mock.__init__, EF.Mock.get_name_of

    def init(self, c):
        keep[5](self, c)
        Sp.m = self
        self.pet = EF._O(run=None)
        self.gm.clock = lambda: FilterWorld.NOW
        self.gm.get_goal_from_history = self._history

    def history(_i):
        r = Sp.m.ask('get_goal_from_history')
        return FilterWorld.NOW - r[0] if r else None

    def hosts(_h, lst, match, flags, _run):
        lst += [Sp(n) for n in Sp.m.ask('area_collect_hosts', match, flags)]
        return len(lst)
    EF.Mock._history = staticmethod(history)
    SS.get_host_list, SS.area_host, Sled.get_draw_point = hosts, lambda run: None, lambda sp: Sp.m.ask('get_draw_point_of', sp)
    SS.get_speed, SS.is_toy = lambda run, sp: Sp.m.ask('get_speed_of', sp)[0], lambda sp: Sp.m.ask('get_is_toyz_of', sp)
    EF.Mock.__init__ = init
    EF.Mock.get_name_of = lambda self, sp: 'Snow' if sp is not None and self.c['sink'] == sp else ''
    try:
        return EF.py_filter(fn, c)
    finally:
        SS.get_host_list, SS.area_host, SS.get_speed, SS.is_toy, Sled.get_draw_point, EF.Mock.__init__, EF.Mock.get_name_of = keep


def test_dllfilter(args, Result, run_js):
    r = Result("The toy DLLs' own Goal::Filters")
    _, filters, _ = port()
    EF.RET.update(ASKS)
    try:
        w, jobs, want = FilterWorld(), [], []
        n = max(300, args.n)
        for k, (name, *_x) in enumerate(TOYS):
            va, w.adj2 = w.va[k], ADJ2[k]
            if k == 5:                                   # xor eax, eax; ret 0x24
                r.check(w.e.read(va, 5) == b'\x33\xC0\xC2\x24\x00', 'the snowball Goal has a Filter')
                continue
            x = EF.Explorer(w, [(va, va + _length(w.e, va))], 7000 + k)
            cases, crashes = x.explore(n, lambda c: w.filter(109 + k, va, c, x.rng))
            for c, res in cases:
                EF.compare(r, '%s ctx %d ev %d %s %s py' % (name, c['ctx'], c['event'], c['sp1'], c['sp2']), res, py_filter(filters[k], k, c))
                jobs.append([k, c])
                want.append(res)
            runs, hit, total = x.missed()
            r.notes.append('%-13s %5d cases, %d with a weight; %d/%d instructions%s' % (
                name, len(cases), sum(q[0][0] != 0 for _, q in cases), hit, total,
                ', not ' + ' '.join('%X-%X' % (a - va + _base(name), b - va + _base(name)) for a, b in runs) if runs else ''))
            for q, v in crashes.items():
                r.notes.append('%s: the original faults in %d cases (left out): %s' % (name, v, q))
        if args.js:
            names = dict(EF.js_names(), now=w.NOW)
            js = run_js([{'kind': 'dllFilter', 'names': names, 'cases': jobs}])[0]
            r.check(isinstance(js, list), 'js: %s' % (js if not isinstance(js, list) else ''))
            for (k, c), res, got in zip(jobs, want, js if isinstance(js, list) else []):
                EF.compare(r, '%s ctx %d ev %d %s %s js' % (TOYS[k][0], c['ctx'], c['event'], c['sp1'], c['sp2']), res, got)
    finally:
        for k in ASKS:
            EF.RET.pop(k, None)
    return r


def _base(name):
    return {'Music Box': 0x10002700, 'Catz Plush': 0x10001CA0, 'Dogz Plush': 0x10001B70, 'Parrot Plush': 0x10001B90, 'Sled': 0x10001D60}[name]


def _length(e, va):
    """To the padding after the last ret the code reaches."""
    b = EP.Body(e, va, va + 0xA00)
    return max(a + n for a, n in b.ins.items()) - va


TESTS = {'dllplan': test_dllplan, 'dllfilter': test_dllfilter}


def main(argv):
    import argparse
    import emu_tests as T
    ap = argparse.ArgumentParser()
    ap.add_argument('which', nargs='*', default=list(TESTS))
    ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if all([TESTS[t](a, T.Result, T.run_js).report() for t in a.which]) else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
