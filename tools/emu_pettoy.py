#!/usr/bin/env python3
"""pettoy of tools/emu_tests.py: what a pet does with a toy, under Unicorn against both ports (tools/emu_pettoy.mjs is
the JS side).

The world, the toys and the mouse are tools/emu_toys.py's; in the area there is a pet as well.  It is a stand-in: a real
PetSprite as its constructor 0x0054BC50 leaves it (no body, no brain at work), with its own Host (InitHost(3, true, 1))
whose passes are Host's own, so what it holds is clicked, run and drawn in order.  Its code is run by the harness, as the
goals and states do: AttachSprite 0x0052FE90 and DetachSprites 0x005300E0 whole, the toy carried about
(SetHoldPoint, vslot 0x40), SetUsed(pet), Eat and the questions about food, SetShouldIBeDeleted (a treat eaten up).
On the port's side the stand-in is a Brain without __init__, its attach_sprite / detach_sprites the port's own.
PetSprite::PushEvent is logged.

    python tools/emu_pettoy.py [TOY ...] [--n N] [--seed0 N] [--ticks N] [--jobs N] [--nojs]
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import emu_toys as T  # noqa: E402

PET_CTOR, ATTACH, DETACH, PUSH = 0x0054BC50, 0x0052FE90, 0x005300E0, 0x0049BD30
HOST_PASSES = (0x0053D0E0, 0x0053D150, 0x0053D1B0)       # Host::RunClicks, RunAlways, RunUpdate
SIZE = [150, 170]
HOLD = (100, 60)                                         # where in its rect the pet holds things


def map_trait(v, a, b):
    return a + int((b - a) * v / 100)


class World(T.ToyWorld):
    def _functions(self):
        super()._functions()

        def push(em, a):
            return self._say('petpush', a[0], *[self.name(x) or 'empty' for x in a[1:3]])
        self._patch(PUSH, push, 3)

        def to_all(em, a):
            return self._say('event', a[0], *[self.name(x) for x in a[1:3]] + ([self.name(a[3]) or '?'] if a[3] else []))
        self._patch(0x0054B3B0, to_all, 4, 'cdecl')

        # the brain asked from outside: goals and emotions are written down, the traits are the case's one number
        def goal(em, a):
            g = a[0]
            return self._say('goal', em.s32(g + 4), em.s32(g + 0x38), *[self.name(em.u32(g + o)) or 'empty' for o in (0x14, 0x24)],
                             *em.s32s(g + 0x28, 3))

        def emotion(em, a):
            return self._say('emotion', em.s32(a[0] + 4), *[self.name(em.u32(a[0] + o)) or 'empty' for o in (0x14, 0x24)],
                             em.s32(a[0] + 0x2C))
        self._patch(0x004B8EF0, goal, 1)
        self._patch(0x0049B490, emotion, 1)
        self._patch(0x004CD730, lambda em, a: self._say('learn', self.name(em.u32(a[0] + 0xC))), 1)
        self._patch(0x00531BB0, lambda em, a: self.trait, 2)
        self._patch(0x00531A50, lambda em, a: map_trait(self.trait, *[x - (x >> 31 << 32) for x in a[1:3]]), 3)
        self._patch(0x0054C330, lambda em, a: 0, 0)
        # it has no body: the toys that go to its mouth (tools/emu_tests.py toy3d) find no pet
        self._patch(0x00569400, lambda em, a: 0, 0)

    def pet(self, c):
        e, self.trait, self.size, at = self.e, c['trait'], c.get('size', SIZE), c['pet']
        self.p = p = e.alloc(0x60000)
        e.call(PET_CTOR, 1, this=p)
        hv = e.u32(p + 0x3430)
        nv = e.alloc(0x44) + 4                           # its Host part's table: the passes of Host itself
        e.write(nv - 4, e.read(hv - 4, 0x44))
        for i, f in enumerate(HOST_PASSES):
            e.w32(nv + 4 * i, f)
        e.w32(p + 0x3430, nv)
        e.call(0x0053CC90, 3, 1, 1, this=p + 0x3430)
        vt = e.u32(p)                                    # a dog, for who asks (pure virtual in PetSprite)
        nm = e.alloc(0xA04) + 4
        e.write(nm - 4, e.read(vt - 4, 0xA04))
        e.w32(nm + 0x14, 0x0054F900)
        e.w32(nm + 0x18, 0x0054F8F0)
        e.w32(p, nm)
        e.w32(p + 0x3AC8 + 4, 1)
        gm = e.alloc(0x200)
        e.call(0x004B88A0, this=gm)
        e.w32(gm + 0x10, p)
        e.w32(gm + 0x20, 1)
        e.w32(p + 0x3D54, gm)
        em, ev = e.alloc(0x40), e.alloc(0x40)            # its EmotionManager: AddEmotion only
        e.w32(em, ev)
        e.w32(ev + 0x14, 0x0049B490)
        e.w32(p + 0x3D58, em)
        e.w32(p + 0x4904, 0xFFFFFFFF)
        self.names[p] = 'pet'
        self.put(at)
        self.v(self.area, 0x14, p, 0)
        self.log = []
        e.holdrand = self.seed                           # (the constructor draws)
        e.rand_calls = 0

    def start(self, name, index, seed, first, at):
        self.seed = seed
        return super().start(name, index, seed, first, at)

    def put(self, at):
        self.e.write(self.p + 0x140, struct.pack('<4i', *at, at[0] + self.size[0], at[1] + self.size[1]))

    def held(self):
        return self.e.u32(self.p + 0x32FC)

    def input(self, op):
        k, a, e, t = op[0], op[1:], self.e, None
        if k in ('attach', 'pused', 'eat', 'medicate', 'gone', 'drink'):
            t = self.toys[a[0]]
        if k == 'petat':
            self.put(a[0])
            if self.held() and self.held() == e.u32(self.p + 0x330C):
                self.v(self.held(), 0x40, self.buf, a[0][0] + HOLD[0], a[0][1] + HOLD[1])
        elif k == 'attach':
            e.call(ATTACH, t, a[1], a[2], 0xFFFFFFFF, self.empty, a[3], a[4], this=self.p)
            self._say('held', self.name(self.held()))
        elif k == 'detach':
            e.call(DETACH, a[0] & 0xFFFFFFFF, a[1] & 0xFFFFFFFF, this=self.p)
        elif k == 'pused':
            self.v(t, 0x278, self.p)
        elif k == 'gone':
            self.v(t, 0x6C, 1)
        elif k == 'medicate':
            self.v(t, 0x2FC, a[1])
        elif k == 'ask':
            for i, t in enumerate(self.toys):
                if t not in self.freed:
                    self._say('ask', i, *self.answers(t))
        elif k == 'eat':
            self._say('eat', self.v(t, 0x258) & 0xFF)
        else:
            super().input(op)

    def tick(self):
        for o in (0x3C68, 0x3CC4):                       # the cursor's samples of its way: no wiggle, never still
            self.e.w32(self.cursor + o, 0)
        super().tick()

    def answers(self, t):
        e = self.e

        def pt(slot, *a):
            self.v(t, slot, self.buf, *a)
            return e.s32s(self.buf, 2)
        out = [e.s32s(self.keep(self.v(t, 0x254)), 1)[0], e.s32s(self.keep(self.v(t, 0x260)), 1)[0], pt(0x25C, 0), pt(0x25C, 1),
               self.v(t, 0x264) & 0xFF, self.v(t, 0x268) & 0xFF, self.v(t, 0x26C) & 0xFF, pt(0x3C)]
        return out + [e.call(e.u32(e.u32(t) + 0x280), this=t, ret_double=True)]

    def keep(self, v):
        self.e.w32(self.buf + 0x10, v)
        return self.buf + 0x10


# ------------------------------------------------------------------ the Python port
NULLS = {'held': (), 'ask': (), 'eat': (), 'learn': (), 'goal': (2, 3), 'emotion': (1, 2)}     # g_EmptySprite's places


class Pet:
    """What the scene run asks of a pet: its Host's passes and nothing of its own."""

    def __init__(self, run, s, brain):
        self.run, self.s, self.brain = run, s, brain

    def map_from_uball(self, u):
        import petsprite
        return petsprite.UBALL[2][u]                     # a dog

    def click(self, run, s):
        import hold
        hold.host_run_clicks(run, s)

    def run_always(self, run, s):
        pass                                             # (hold.host_run_always: SceneRun.run_always_one)

    def update(self, run, s):
        import hold
        hold.host_run_update(run, s)


class PySide(T.PySide):
    def pet(self, c):
        at, seed, trait, self.size = c['pet'], c['seed'], c['trait'], c.get('size', SIZE)
        from types import SimpleNamespace as NS
        import petbrain as PB
        import spritesearch as SS

        class Shl(PB._Shl):                              # the cursor's own double click is left out (emu_toys)
            b2EE = property(lambda self: 0, lambda self, v: None)
        r = self.run
        s = {'id': 'pet:0', 'rect': [0, 0, 0, 0], 'z': 0, 'flag': False, 'zfix': None, 'zmode': None, 'frame': -1,
             'strip': None, 'player': None, 'armed': False, 'vars': {'adj': [-1, 1] + [-1] * 35, 'held_slot': [None]}}
        b = object.__new__(PB.Brain)
        vm = NS(nbs={'heading': 0, 'head': [0, 0, 0]}, cbs={'heading': 0})
        b.pet = s['pet'] = Pet(r, s, b)
        b.pet.vm = b.vm = vm
        b.sprite, b.cursor_sprite, b.rng, b.sp5 = s, SS.CURSOR, r.rng, None
        b.f32FC = b.f330C = b.f3320 = b.control_sprite = None
        b.f3310, b.f3EF8, b.f4940, b.f3B8C, b.f3B90 = -1, 0, None, None, -1
        b.f3CBC, b.f3CC0, b.host = -1, 0, None
        b.ev, b.shl = lambda *a: None, Shl()
        b.get_sprite_rotation1 = lambda sp=None: 0
        # what a scene's event tells the pet (SceneRun.event, at once) is no push of its own: the events are compared
        ev, hearing = r.event, []

        def event(*a):
            hearing.append(1)
            ev(*a)
            hearing.pop()
        r.event = event
        b.push_event = lambda e, a, c: None if hearing else ev(s, 'petpush', e, a, c)
        b.f3E10, b.f3ED8, b.events_q = 0, 0, []
        import goalmanager as GM
        tok = GM.GoalToken()

        def goal(g):
            r.event(s, 'goal', g.goal - 109 if g.goal >= 109 else g.goal,     # (the DLLs' own: no exe goals before them here)
                    g.priority, g.sp1, g.sp2, g.a28, g.a2c, g.a30)
        b.gm = NS(goals=[tok], saved=GM.GoalToken(), todo=[], processing=1, active_goal_token=lambda: tok, add_goal=goal, registry=NS(goals=[], plans=[]))
        b.emotions = NS(tokens=[], add_emotion=lambda x: r.event(s, 'emotion', x.id, x.sp1, x.sp2, x.value))
        b.learn_about_sprite = lambda x: r.event(s, 'learn', x)
        b.get_trait_value2 = lambda sp, k: trait
        b.map_trait_to_range = lambda k, x, y: map_trait(trait, x, y)
        b.get_is_newborn, b.f4904 = lambda: False, -1
        self.p, self.b = s, b
        r.beh[s['id']] = b.pet
        r.props[s['id']] = s
        self.put(at)
        r.area.append(s)
        r.number_sprites()
        r.events.clear()
        r.rng.s, r.draws = seed, 0

    def put(self, at):
        self.p['rect'] = [at[0], at[1], at[0] + self.size[0], at[1] + self.size[1]]

    def name(self, x):
        if x is getattr(self, 'p', 0) or isinstance(x, str) and x == 'pet:0':
            return 'pet'
        return super().name(x)

    def input(self, op):
        import petbrain as PB
        from toybeh import _grab
        k, a, r, b = op[0], op[1:], self.run, self.b
        t = self.toys[a[0]] if k in ('attach', 'pused', 'eat', 'medicate', 'gone', 'drink') else None
        if k == 'petat':
            self.put(a[0])
            q = b.f330C
            if b.f32FC is not None and b.f32FC is q:
                _grab.set_hold_point(r, r.beh.get(q['id']), q, a[0][0] + HOLD[0], a[0][1] + HOLD[1])
        elif k == 'attach':
            b.attach_sprite(t, a[1], a[2], -1, PB.EMPTY, a[3], a[4])
            r.event(self.p, 'held', b.f32FC)
        elif k == 'detach':
            b.detach_sprites(*a)
        elif k == 'pused':
            b.set_used(t)
        elif k == 'gone':
            r.beh[t['id']].set_should_i_be_deleted(r, t)
        elif k == 'medicate':
            b.set_medicated_of(t, a[1])
        elif k == 'ask':
            for i, t in enumerate(self.toys):
                if t['id'] not in self.freed:
                    r.event(self.p, 'ask', i, *self.answers(t))
        elif k == 'eat':
            r.event(self.p, 'eat', int(b.sprite_eat(t)))
        else:
            super().input(op)

    def tick(self):
        import cursorsprite as CU
        c = CU.get(self.run)
        c.f3C68 = c.f3CC4 = 0
        super().tick()

    def answers(self, t):
        import petbrain as PB
        import spritesearch as SS
        from toybeh.Flowers import hold_point
        b, r = self.b, self.run
        return [b.get_eaten_size_of(t), b.get_fully_eaten_size_of(t), list(b.get_eat_offset_of(t, 0)), list(b.get_eat_offset_of(t, 1)),
                int(PB._rooted_of(b, t)), int(SS.flying(r, t)), int(b.get_love_of(t)), list(hold_point(r, t)),
                float(SS.get_speed(r, t))]

    def events(self):
        out = super().events()
        return [['petpush', e[2]] + [x or 'empty' for x in e[3:]] if e[0] == 'petpush'
                else [e[0]] + [x or 'empty' if i in k else x for i, x in enumerate(e[2:])] if (k := NULLS.get(e[0])) is not None else e for e in out if not (e[0] == 'petpush' and e[2] == 11)]


# ------------------------------------------------------------------ a case
def script(py, c, rng):
    """T.script's mouse, and the pet's doings."""
    ops, s, b = T.script(py, c, rng), c['p'], py.b
    live = [i for i, t in enumerate(py.toys) if t['id'] not in py.freed and not t['vars'].get('delete')]
    here = [i for i in live if any(py.toys[i] is q for q in py.run.area)]
    s['wait'] -= 1
    if b.f32FC is not None:
        k = next(i for i, t in enumerate(py.toys) if t is b.f32FC)
        if s['wait'] > 0:
            v = s['v']
            s['at'] = [min(860, max(5, s['at'][0] + rng.randint(-v, v))), min(580, max(5, s['at'][1] + rng.randint(-v, v)))]
            ops.append(['petat', s['at']])
            if rng.random() < 0.1:
                ops.append(['pused', k])
            return ops
        x = rng.random()
        s['wait'] = rng.choice((1, 5, 20))
        ops.append(['detach', rng.choice((-1, 0, 5, 10, 50)), rng.choice((0x29A, 0x29A, 0x32, -90))] if x < 0.8 else ['detach', -1, 0x29A])
        if x >= 0.8:
            ops.append(['gone', k])                      # EventIngested 0x0049E0B0
        elif x < 0.2:
            ops.append(['velocity', k, rng.randint(-40, 40), rng.randint(-60, 40)])
    elif s['wait'] <= 0 and here:
        x, k = rng.random(), rng.choice(here)
        s['wait'] = rng.choice((1, 3, 10))
        r = py.toys[k]['rect']
        if x < 0.55:
            s['at'] = [min(860, max(5, r[0] - HOLD[0])), min(580, max(5, r[1] - HOLD[1]))]
            ops += [['petat', s['at']], ['attach', k if rng.random() < 0.8 else rng.choice(live), rng.choice((3, 5, 20)),
                                         rng.randrange(0, 4), rng.randrange(0, 5) and 1, rng.choice((0, 0, 1, -1))]]
            s.update(wait=rng.choice((2, 6, 15, 40)), v=rng.choice((0, 4, 25)))
        elif x < 0.7:
            s['at'] = [min(860, max(5, r[0] - rng.randrange(0, SIZE[0]))), min(580, max(5, r[1] - rng.randrange(0, SIZE[1])))]
            ops.append(['petat', s['at']])
        elif x < 0.85:
            ops.append(['pused', k])
        else:
            for _ in range(rng.choice((1, 1, 6))):
                ops.append(['eat', k])
            if py.b.is_sprite_bowl(py.toys[k]) and rng.random() < 0.4:
                ops.append(['medicate', k, rng.randrange(2)])
    if rng.random() < 0.05:
        ops.append(['ask'])
    return ops


_W = {}


def world():
    if 'w' not in _W:
        _W['w'] = T._W['w'] = World()                    # (T.coverage reads that one)
    return _W['w']


def run_case(name, seed=1, ticks=200, verbose=False):
    """-> (the case; [(tick, [differences])]; the port's [state, events] per tick)"""
    import random
    w, rng = world(), random.Random('pet %s %d' % (name, seed))
    index = rng.randrange(1, T.CLASSES[name]) if name in T.CLASSES and seed % 5 == 0 else 0
    at = [rng.randrange(100, 900), rng.randrange(60, 700)]
    c = {'kind': 'petToy', 'garden': T.GARDEN, 'toy': name, 'index': index, 'seed': seed, 'first': True, 'at': at, 'ops': [],
         'with': [], 'calls': 0, 'trait': rng.choice((10, 50, 90)), 's': {'mode': 'idle', 'wait': rng.choice([10, 40])},
         'pet': [min(860, max(5, at[0] + rng.randint(-250, 100))), min(580, max(5, at[1] + rng.randint(-150, 50)))]}
    if seed % 2 == 0:
        n, _, k = rng.choice(T.PARTNERS[name] if name in T.PARTNERS and rng.random() < 0.7 else T.COMPANIONS).partition(':')
        c['with'].append([n, [min(1000, at[0] + rng.randint(0, 150)), at[1] + 30], int(k or 0)])
    if 'Paint Can' in (name, *[q[0] for q in c['with']]):   # painting it needs a body: a pet hard to hit with the brush
        c['size'] = [2, 2]
    c['p'] = {'wait': rng.choice((2, 20)), 'v': 0, 'at': list(c['pet'])}
    py = PySide()
    w.reset()
    w.load(name, *[q[0] for q in c['with'] if q[0] != name])
    bad, frames = [], []

    def look(tick):
        p = py.state()
        d = [x for x in T.diff(w.state(p), p) if not x[0].endswith('.s3B78')]   # its place in the list, read by nothing
        ev = [x[:-1] for x in w.log if x[:2] not in (['event', 11], ['petpush', 11])]
        w.log = []
        pe = py.events()
        frames.append([p, pe])
        if ev != pe:
            d.append(('events', ev, pe))
        if verbose:
            print(tick, p['toys']['toy0'] and p['toys']['toy0']['rect'], pe, 'BAD' if d else '')
        if d:
            bad.append((tick, d))
        return not d
    for x in (w, py):
        x.start(name, index, seed, True, at)
        for q in c['with']:
            x.add(*q)
    w.pet(c)
    py.pet(c)
    if look('made'):
        for i in range(ticks):
            ops = script(py, c, rng) if i else [['move', 3, 3]]
            c['ops'].append(ops)
            for op in ops:
                py.input(op)
                w.input(op)
            py.tick()
            w.tick()
            if not look(i):
                break
    return c, bad, frames


def pettoy(args, Result, run_js):
    """tools/emu_tests.py pettoy: every toy, $EMU_TOYS (names, comma-separated) or all, 4 cases a toy at least."""
    names = [x for x in os.environ.get('EMU_TOYS', '').split(',') if x] or T.toys()
    n, tk, fails, cov = T.sweep(names, range(1, max(4, args.n // len(names)) + 1), 150, 4, args.js, one=sweep_one)
    r = Result('pettoy')
    for _ in range(tk - len(fails)):
        r.check(True, '')
    for f in fails:
        r.check(False, f)
    r.notes.append('%d toys, %d cases, %d ticks compared' % (len(cov), n, tk))
    return r


TESTS = {'pettoy': pettoy}


def sweep_one(a):
    name, seeds, ticks = a
    return T.sweep_one(a, run_case)


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('toys', nargs='*')
    ap.add_argument('--n', type=int, default=4)
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=200)
    ap.add_argument('--jobs', type=int, default=3)
    ap.add_argument('--nojs', action='store_true')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    if a.v:
        print(run_case(a.toys[0], seed=a.seed0, ticks=a.ticks, verbose=True)[1])
        sys.exit(0)
    count, shown = {}, []

    def out(k, fails, cv):
        for f in fails:
            print(f)
        print('  %-28s %4d of %4d instructions run; not entered: %s' % (k, cv[0], cv[1], ' '.join(cv[2]) or 'none'), flush=True)
    n, tk, fails, cov = T.sweep(a.toys or T.toys(), range(a.seed0, a.seed0 + a.n), a.ticks, a.jobs, not a.nojs, out=out, one=sweep_one)
    print('%d toys, %d cases, %d ticks, %d failures' % (len(cov), n, tk, len(fails)))
