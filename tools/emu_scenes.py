"""The playscenes' own code against the original's (tests `scenebody` of tools/emu_tests.py): the DLL of a playscene
(Area/*.env) lives in the emulator as tools/emu_toys.py has the toys: its area is made by its GetSprite, RealInitArea,
RealGoToArea and InitTempAlpo, then Oberon::Run 0x0054A260 runs tick by tick, the user's mouse on its props.
tools/sceneanim.py's SceneRun does the same with tools/scenebeh/<scene>.py.  Compared each tick: the props (rect, z,
filmstrip, fields), the toys the scene makes, the area's own fields, the lists, rand(), the sounds.

Left out on both sides: the toys of RealFillOnce, the case, pets and mice, the travel scenes' host (CreateHostCharacter
answers NULL).

python tools/emu_scenes.py [SCENE...] [--n SEEDS] [--seed0 N] [--ticks N] [-v]"""
import argparse
import os
import random
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import emu_toys as T  # noqa: E402
from unicorn import UC_HOOK_CODE  # noqa: E402
from emu_toys import ROOT, G_AREA, G_OBERON  # noqa: E402

SCENES = ('Family_Room', 'Kitchen', 'Back_Yard', 'Adoption_Center', 'Beach', 'Arabia', 'Gypsy_Circus', 'Snow_Scene',
          'South_Seas_Island', 'Wild_West')
# sprites the port has no props for, by their first virtual function: they only carry goals (Sprite_Util)
CARRIERS = ('Back_Yard!10002950', 'Snow_Scene!100039B0', 'Snow_Scene!100039E0')
MAKES = {'Snow_Scene': ['Snowballz'], 'Gypsy_Circus': ['Blue Balloon', 'Green Balloon', 'Red Balloon']}
ADOPT = 'Adoption_Center'                                # its counter (Sprite_Adpt) needs a session: no presses there


class SceneWorld(T.ToyWorld):
    PER_TOY = True

    def __init__(self, scene):
        super().__init__('Family_Room')
        e, self.scene = self.e, scene
        m = self.env.module('Area/' + scene)
        self.env.map_dll(m, os.path.join(ROOT, 'game', 'catz4', 'Area', scene_file(scene)))
        self.lib = self.env.library('Area/' + scene)
        for va in (0x0053DB60, 0x0052A000, 0x005280D0, 0x00529AC0, 0x00549BC0):      # LoadToyz, Area::RealGoToArea, CreateHostCharacter, AddArea

            self._patch(va, lambda em, a: 0, ret_words(e, va))
        self._patch(0x00467C40, self._stop, 1)
        self.env.imp('GetSystemMetrics', lambda k: {0: 1024, 1: 768}.get(k, 0), 1)
        e.write(0x00643240, struct.pack('<4i', 0, 0, 1024, 768))                    # DownloadArea::s_AreaLoc
        e.w32(self.shl + 0x278, 2)                       # Catz and Dogz
        e.w8(self.shl + 0x381, 1)                        # ambient sounds
        self.toy, self.loaded, self.building = '', set(), False
        e.uc.hook_add(UC_HOOK_CODE, self._fill, begin=0x0053CDE0, end=0x0053CDE0)
        self.saved = None
        self.reset()

    def _stop(self, em, a):
        """XSoundStop: the port drops the handle; the original keeps it, and stops it again unheard."""
        self._say('stop')
        em.write(a[0], bytes(20))
        return 0

    def _fill(self, uc, a, size, _):
        """Host::InitFillOnce: the area's is skipped (its first toys), a shelf's in the scene is not."""
        if self.building:
            sp = self.e.reg('esp')
            self.e.reg('eip', self.e.u32(sp))
            self.e.reg('esp', sp + 4 + 4 * ret_words(self.e, 0x0053CDE0))

    def need(self, names):
        """The DLLs of the toys the scene is about to make."""
        if not set(names) <= self.loaded:
            self.loaded |= set(names)
            self.reset()
            self.load(*sorted(self.loaded))
            self.saved = None
            self.reset()

    def name(self, p):
        a = getattr(self, 'area', 0)
        if a and a <= p < a + 0x1000:
            return None
        n = super().name(p)
        if n and n[0] == '?':
            for q, m in self.names.items():              # an interface inside a sprite
                if q < p < q + 0x3D00:
                    return m
            if self.e.u32(p) >= 0x20000000 and self.carrier(p):
                return None
        return n

    def start(self, seed):
        e = self.e
        e.holdrand, e.rand_calls = seed, 0
        self.log, self.toys = [], []
        self.lb, self.rb, self.cur = [0] * 10, [0] * 10, [(0, 0)] * 10
        self.down = self.rdown = self.ldbl = self.rdbl = 0
        self.at, self.keys, self.n = (0, 0), set(), 0
        self.env.keys_down.clear()
        self.env.now, self.env.ticks = T.clock_at(0), 0
        vec = e.alloc(12)
        e.write(vec, struct.pack('<3I', e.alloc(0x430), 0, 1))
        path = self.env.cstr('\\Resource\\Area\\' + scene_file(self.scene))
        assert e.call('XDownload::GetDefaultLoadInfoFromDLL', vec, 1, path, self.lib) & 0xFF
        pe, delta = self.env.dlls[self.env.module('Area/' + self.scene)]
        get, = [va + delta for va, n in pe.exports().items() if n == 'GetSprite']
        self.building = True
        p = e.call(get, e.u32(vec), self.lib)            # .. InitArea, RealInitArea
        self.building = False
        self.area = p - 0x684                            # its XDownload base
        e.w32(e.u32(G_OBERON + 0x34) + 0xC, self.area)
        e.w32(G_AREA, self.area)
        self.cursor_in_list()
        self.v(self.area, 0x100)                         # RealGoToArea
        self.v(self.area, 0x110)                         # InitTempAlpo
        e.call(0x0053E260, 1, this=self.area)            # FixZOrder(true)

    def sprites_in(self, host):
        q, n = self.e.u32(host + 0x110), self.e.u32(host + 0x114)
        return [self.e.u32(q + 4 * i) for i in range(n)]

    def list_of(self, host):
        q = super().list_of(host)
        return [x for x in q if not (x[0] == '?' and self.scene == ADOPT)]

    def carrier(self, p):
        return self.where(self.e.u32(self.e.u32(p))) in CARRIERS

    def area_state(self, like):
        return {k: self.field(self.area, int(k[1:], 16), x) for k, x in like.items()}


class SceneSide(T.PySide):
    def __init__(self, scene, seed, choices=None):
        import sceneanim as SA
        import scene as S
        side, self.freed, self.toys, self.drawn = self, [], [], {}

        class Run(SA.SceneRun):
            def real_fill_once(self, mode, refill):
                pass

            def rand(self):
                side.draws += 1
                return super().rand()

            def _surface(self):                          # the last step before the DLL's own code
                side.count(self)
                return super()._surface()
        self.draws = 0
        self.choice_uses = bool(S.load_scene(scene).get('choices'))
        st = S.default_state(S.load_scene(scene))
        st['choices'].update(choices or {})
        if scene == ADOPT:
            st['choices'].clear()                        # the draw says
        import hostchar
        hostchar.create_host_character = lambda *a: None
        self.run = r = Run(scene, st=st, seed=seed)
        r.clock = lambda: (T.clock_at(r.tick) // 3600, T.clock_at(r.tick) // 60 % 60, T.clock_at(r.tick) % 60)

    def count(self, run):
        real, init = run.rng.rand, run.init_toy

        def init_toy(t, first=True):
            self.toys.append(t)
            return init(t, first)
        run.init_toy = init_toy
        run.draws, self.n = 0, 0

        def rand():
            run.draws += 1
            return real()
        run.rng.rand = rand

    def events(self):
        return [['stop'] if x[0] == 'stopSound' else x for x in super().events()]

    def area_state(self):
        import re
        return {k: self.value(x) for k, x in self.run.vars.items() if re.fullmatch('[ah][0-9A-F]{3}', k)
                and isinstance(x, (bool, int, float))}


def scene_file(scene):
    return scene.replace('_', ' ') + '.env'


def ret_words(e, va):
    """How many argument dwords the function at va pops (its last `ret n`)."""
    import capstone
    cs = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_32)
    code = bytes(e.pe.data[e.pe.va2off(va):e.pe.va2off(va) + 0x2000])
    for i in cs.disasm(code, va):
        if i.mnemonic == 'ret':
            return (int(i.op_str, 16) if i.op_str else 0) // 4
    raise ValueError(hex(va))


def made(w, p):
    """The two worlds' sprites put side by side -> [(what, the original's, the port's)] (what is not alike)."""
    e, r = w.e, p.run
    out, real, port = [], {}, {}
    for where, host, mine in (('area', w.area, r.area), ('crib', w.crib, r.crib)):
        toys = w.toys + p.toys
        real[where] = [s for s in w.sprites_in(host) if s and s not in toys and s not in FIXED(w)
                       and not w.carrier(s)]
        port[where] = [s for s in mine if not any(s is t for t in toys)]
        a = [e.s32s(s + 0x140, 4) + [e.s32(s + 0x3B70)] for s in real[where]]
        b = [list(s['rect']) + [s.get('z', 0)] for s in port[where]]
        flat = [x[:4] if x[0] < x[2] else None for x in a]
        if len(a) != len(b) or any(x and x != y[:4] for x, y in zip(flat, b)):
            out.append((where, [(w.where(e.u32(e.u32(s))), x) for s, x in zip(real[where], a)],
                        [(s['id'], x) for s, x in zip(port[where], b)]))
        for x, y in zip(real[where], port[where]):
            w.names[x] = 'toy%d' % len(w.toys)
            w.toys.append(x)
            p.toys.append(y)
    return out


def FIXED(w):
    return {p for p, n in w.names.items() if n in T.FIXED}


def aim(p, rng):
    """A point on one of the props: in a rect of its own fields (a knob, a door), or anywhere on it."""
    if not p.toys:
        return [rng.randint(5, 1000), rng.randint(5, 740)]
    q = rng.choice(p.toys)
    r = rng.choice([q['rect']] + T.rects(q) * 2)
    return [rng.randint(r[0], max(r[0], r[2] - 1)), rng.randint(r[1], max(r[1], r[3] - 1))]


def ops_of(p, s, rng):
    """The mouse of the tick to come."""
    out = []
    if s['wait'] > 0:
        s['wait'] -= 1
        if s['down'] and rng.random() < 0.5:
            s['at'] = [min(1000, max(5, c + rng.randint(-30, 30))) for c in s['at']]
            out.append(['move', *s['at']])
        return out
    if s['down']:
        out.append(['release', *s['at']])
        s.update(down=False, wait=rng.choice((0, 2, 10, 40)))
    else:
        s['at'] = aim(p, rng)
        s['at'] = [min(1000, max(5, s['at'][0])), min(740, max(5, s['at'][1]))]
        k = rng.random()
        if k < 0.8 and p.run.name != ADOPT:
            out.append(['press', *s['at']])
            s.update(down=True, wait=rng.choice((0, 1, 5, 20)))
        else:
            out.append(['move', *s['at']])
            s['wait'] = rng.choice((1, 10))
    return out


def run_case(scene, seed, ticks, verbose=False):
    """-> (case, [(tick, differences)], ticks compared)"""
    import importlib
    import scenebeh._engine as EN
    mod = importlib.import_module('scenebeh.' + scene)
    drawn, real_choice = {}, EN.choice

    def choice(run, k, v):                               # what the scene's own draws say
        drawn[k] = v
        return real_choice(run, k, v)
    p = SceneSide(scene, seed)
    if p.choice_uses:
        mod.choice, EN.choice = choice, choice
        try:                                             # an outcome may bring further draws
            for _ in range(6):
                was = dict(drawn)
                drawn.clear()
                SceneSide(scene, seed, was)
                if drawn == was:
                    break
        finally:
            mod.choice, EN.choice = real_choice, real_choice
        p = SceneSide(scene, seed, drawn)
    w = world(scene)
    w.need(set(MAKES.get(scene, [])) | set(getattr(mod, 'MAKES_TOYS', [])) | {t['toy'] for t in p.toys})
    w.reset()
    w.start(seed)
    p.run.fix_zorder(True)
    c = {'kind': 'sceneLive', 'scene': scene, 'seed': seed, 'ops': [], 'choices': drawn, 'bareChoices': scene == ADOPT}
    n, frames = len(p.toys), []
    first = made(w, p)
    c['props'] = [t['id'] for t in p.toys[n:]]
    rng, s = random.Random('%s %d' % (scene, seed)), {'down': False, 'wait': 5, 'at': [0, 0]}

    def look(start=False):
        q = p.state()
        d = T.diff(w.state(q), q)
        if start:                                        # (the first tick sets rects and frames)
            d = [x for x in d if x[0] in ('area', 'crib', 'rand')]
        a = p.area_state()
        b = w.area_state(a)
        d += [('area.' + k, b[k], a[k]) for k in a if not T.same(a[k], b[k])]
        ev = [x[:-1] for x in w.log if x[:2] != ['event', 11]]
        w.log = []
        mine = p.events()
        frames.append((dict(q, own=a), mine))
        if ev != mine:
            d.append(('events', ev, mine))
        return d
    d = first + look(True)
    if d:
        return c, [('made', d)], 0
    for t in range(ticks):
        ops = ops_of(p, s, rng)
        c['ops'].append(ops)
        for o in ops:
            w.input(o)
            p.input(o)
        w.tick()
        p.tick()
        d = look()
        d = [x for x in d if not x[0].endswith('.s3B78')]  # its index in the Host, read by nothing in the port
        if t < 9:                                        # what the port's first rect logs (no speed yet)
            d = [x for x in d if not x[0].endswith('.s3BA4')]
        if verbose:
            print(t, ops, d[:3])
        if d:
            return c, [(t, d)], t + 1
    c['frames'] = frames
    return c, [], ticks


_W = {}


def world(scene):
    if _W.get('scene') != scene:
        _W.clear()
        _W.update(scene=scene, w=SceneWorld(scene))
    return _W['w']


def one(a):
    scene, seeds, ticks, verbose = a
    out = []
    for seed in seeds:
        try:
            out.append(run_case(scene, seed, ticks, verbose))
        except Exception as ex:
            if verbose:
                raise
            _W.clear()
            out.append(({'seed': seed, 'ops': []}, [('error', [(type(ex).__name__, str(ex)[:300], '')])], 0))
    w = _W.get('w')
    return scene, out, coverage(w, scene) if w else (0, 0, [])


def coverage(w, scene):
    """(instructions of the DLL run, of its functions with a vtable slot or not, those never entered)"""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    pe, delta = w.env.dlls[w.env.module('Area/' + scene)]
    lo = min(pe.image_base + s.vaddr for s in pe.sections if s.is_code)
    code = b''.join(pe.data[s.raw_off:s.raw_off + min(s.raw_size, s.vsize)] for s in pe.sections if s.is_code)
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.skipdata = True
    starts = {h - delta for h in w.env.hits if pe.image_base <= h - delta < pe.image_base + pe.size_image}
    ran = total = 0
    live = False
    for a, _n, mn, _o in cs.disasm_lite(code, lo):
        if a >= pe.image_base + pe.entry_rva or mn in ('nop', 'int3', '.byte'):      # (the CRT's start-up last)
            live = False
            continue
        total += 1
        live = live or a in starts
        ran += live
        if mn[0] == 'j' or mn in ('ret', 'call'):
            live = False
    words = set()
    for s in pe.sections:
        if not s.is_code:
            d = pe.data[s.raw_off:s.raw_off + s.raw_size]
            words |= set(struct.unpack('<%dI' % (len(d) // 4), d[:len(d) // 4 * 4]))
    fn = sorted(v for v in words if lo <= v < pe.image_base + pe.entry_rva and v % 16 == 0 and v not in starts
                and code[v - lo - 1] in (0x90, 0xCC))
    return ran, total, ['%08X' % v for v in fn]


def sweep(scenes, seeds, ticks, workers=4, verbose=False, js=True):
    """-> (cases, ticks, [failure], {scene: coverage})"""
    n = tk = 0
    fails, cov = [], {}
    jobs = [(s, seeds, ticks, verbose) for s in scenes]
    if verbose or len(jobs) == 1:
        done = map(one, jobs)
    else:
        from concurrent.futures import ProcessPoolExecutor
        done = ProcessPoolExecutor(min(workers, len(jobs))).map(one, jobs)
    for scene, res, cv in done:
        cov[scene] = cv
        for c, bad, t in res:
            n, tk = n + 1, tk + t
            if not bad and js:
                bad = js_check(c)
            for t, d in bad:
                fails.append('%s seed %d tick %s %s\n%s' % (scene, c['seed'], t, c['ops'][-1:],
                             '\n'.join('      %s | %s | %s' % (x[0], x[1], x[2]) for x in d[:6])))
        print('  %-20s %5d of %5d instructions run; not entered: %s' % (scene, cv[0], cv[1], ' '.join(cv[2]) or 'none'),
              flush=True)
    return n, tk, fails, cov


def js_check(c):
    """The same input on faithful/sceneanim.js -> the first difference from the Python port"""
    from emu_tests import run_js
    frames = c.pop('frames')
    j, = run_js([c])
    for k in (j if isinstance(j, list) else []):
        k[1] = [['stop'] if x[0] == 'stopSound' else x for x in k[1]]
    bad = T.js_diff(c, frames, j)
    if not bad:
        for i, ((p, _), (q, _)) in enumerate(zip(frames, j)):
            if any(k not in q['own'] or not T.same(x, q['own'][k]) for k, x in p['own'].items()):
                bad = [(i - 1, [('own', p['own'], q['own'])])]
                break
    return [('js %s' % t, [x if len(x) > 2 else x + ('',) for x in d]) for t, d in bad]


def scenebody(args, Result, run_js):
    """tools/emu_tests.py scenebody: every playscene with code of its own."""
    n, tk, fails, cov = sweep(SCENES, range(1, 7), 400, js=args.js)
    r = Result('scenebody')
    for _ in range(tk - len(fails)):
        r.check(True, '')
    for f in fails:
        r.check(False, f)
    r.notes.append('%d scenes, %d cases, %d ticks compared' % (len(cov), n, tk))
    r.notes += ['%s: not entered %s' % (k, ' '.join(v[2])) for k, v in cov.items() if v[2]]
    return r


TESTS = {'scenebody': scenebody}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('scenes', nargs='*')
    ap.add_argument('--n', type=int, default=6)
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=400)
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--nojs', action='store_true')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    n, tk, fails, _ = sweep(a.scenes or SCENES, range(a.seed0, a.seed0 + a.n), a.ticks, a.jobs, a.v, not a.nojs)
    for f in fails:
        print(f)
    print('%d cases, %d ticks, %d failures' % (n, tk, len(fails)))
    return bool(fails)


if __name__ == '__main__':
    sys.exit(main())
