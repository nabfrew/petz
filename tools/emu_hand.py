"""The exe's own small sprites and the user's hand under Unicorn, against tools/*.py and faithful/*.js (tests of
tools/emu_tests.py; docs/reverse-engineering/notes/handmice.md).  Real objects, made by the original's constructors and run by its own code, in
the living area of tools/emu_toys.py (Oberon::Run tick by tick, sounds and pet events recorded).

    xcursor     XCursor's animation stack: random pushes, resets, jump cuts and Updates, and the cursor Windows gets
                (ChangeCursorImage): the window active or not, minimized, the mouse in and out of the playpen
    hartlive    Sprite_Hart: Start, the countdown, its button under the mouse, Enter, a ball in the hand meanwhile
    diglive     Sprite_Hole and Sprite_Dirt: Dig, both animations, toys dropped in and taken out by the hand

    python tools/emu_hand.py TEST [--n N] [--seed0 K] [--no-js] [-v]"""
import os
import random
import struct
import sys
from types import SimpleNamespace as NS

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import emu_toys as T
from unicorn import UC_HOOK_CODE  # noqa: E402
from emu import EmuError  # noqa: E402

JOBS = 4
_W = {}


def cached(kind, make):
    if kind not in _W:
        _W[kind] = make()
    return _W[kind]


# ------------------------------------------------------------------ XCursor
XC_CTOR, XC_INIT, XC_NEUTRAL, XC_PUSH = 0x00434390, 0x00434420, 0x00434540, 0x00434980
XC_RESET, XC_JUMP, XC_UPDATE, XC_IMAGE, XC_EMPTY = 0x00434AD0, 0x00434B10, 0x00434BB0, 0x00434D10, 0x00434E80


def xcursor_ops(rng, n):
    """XCursor::theirCursor as the game uses it, and any pair of cursor types."""
    ops = [['reset', 0], ['neutral', 0]]
    while len(ops) < n:
        x = rng.random()
        if x < 0.6:
            ops += [['update']] * rng.choice([1, 1, 2, 5, 30])
        elif x < 0.75:
            ops.append(['neutral', rng.randrange(8)])
        elif x < 0.9:
            ops.append(['push', rng.randrange(0x17), rng.choice([1, 1, 2, 3, 0, -1])])
        elif x < 0.95:
            ops.append(['reset', rng.randrange(2)])
        else:
            t = rng.randrange(8) if rng.random() < 0.6 else rng.choice([-100, -99, -98, -97, -96, -95, -94, -1, 8, 19, 26, 99, 386, 1000])
            ops.append(['jump', t, rng.randrange(2)])
        if rng.random() < 0.15:
            k = rng.choice(['f28', 'f28', 'f29', 'f2B', 'f274'])
            ops.append(['shl', k, rng.choice([2, 2, 0, 1, 5] if k == 'f274' else [1, 1, 0] if k == 'f28' else [0, 0, 1])])
        if rng.random() < 0.2:
            ops.append(['mouse', rng.choice([-1, 0, 500, 500, 1023, 1024]), rng.choice([-1, 0, 300, 300, 767, 768])])
        if rng.random() < 0.02:
            ops.append(['rect', [[0, 0, 1024, 768], [0, 20, 800, 600], [-5, -5, 500, 300]][rng.randrange(3)]])
    return ops[:n]


SHL_FIELDS = {'f28': (0x28, 1), 'f29': (0x29, 1), 'f2B': (0x2B, 1), 'f274': (0x274, 4)}
# LoadCursorA, SetClassLongA, SetCursor, GetCursorPos, SetCursorPos: (import table entry, arguments)
CURSOR_APIS = (0x00597670, 2), (0x005975D8, 3), (0x0059766C, 1), (0x005975DC, 1), (0x005975E8, 2)
WINDOWS = 0x10000                        # a handle: this + IDC_..., or the GROUP_CURSOR's number


class EmuCursor:
    def __init__(self):
        from emu import Emu
        self.e = e = Emu()
        self.images, self.log = [], []
        e.uc.hook_add(UC_HOOK_CODE, lambda uc, a, n, _: self.images.append(T.s32(e.u32(e.reg('esp') + 4))), begin=XC_IMAGE, end=XC_IMAGE)
        ids = {int(f[:-4]) for f in os.listdir(os.path.join('res', 'Petz_4', 'GROUP_CURSOR'))}

        def load(em, a):
            if a[0] == 0:
                return WINDOWS + a[1]
            assert a[0] == 0x400000, hex(a[0])
            return a[1] if a[1] in ids else 0
        acts = (load, lambda em, a: self.log.append(['class', a[2]]) if (a[0], T.s32(a[1])) == (0x77, -12) else 1 / 0,
                lambda em, a: self.log.append(['set', a[0]]), lambda em, a: em.write(a[0], struct.pack('<2i', 11, 22)),
                lambda em, a: self.log.append(['pos', a[0], a[1]]))
        for (iat, n), f in zip(CURSOR_APIS, acts):
            e.w32(iat, e.stub(lambda em, a, f=f: f(em, a) or 0, n, 'stdcall'))
        self.shl = e.alloc(0x600)

    def start(self):
        self.x = self.e.alloc(0x140)
        self.e.call(XC_CTOR, this=self.x)
        self.e.call(XC_INIT, this=self.x)
        self.images.clear()
        self.log.clear()
        e, s = self.e, self.shl
        e.write(s, bytes(0x600))
        e.w32(0x00640A40, s)
        e.w8(s + 0x28, 1)
        e.w32(s + 0x274, 2)
        e.w32(s + 0x4A0, 0x400000)
        e.w32(s + 0x4C8, 0x77)
        e.write(s + 0x2AC, struct.pack('<4i', 0, 0, 1024, 768))

    def do(self, op):
        if op[0] == 'shl':
            off, n = SHL_FIELDS[op[1]]
            return self.e.write(self.shl + off, op[2].to_bytes(n, 'little'))
        if op[0] in ('mouse', 'rect'):
            v = op[1:] if op[0] == 'mouse' else op[1]
            return self.e.write(self.shl + (0x2F8 if op[0] == 'mouse' else 0x2AC), struct.pack('<%di' % len(v), *v))
        va = {'update': XC_UPDATE, 'neutral': XC_NEUTRAL, 'push': XC_PUSH, 'reset': XC_RESET, 'jump': XC_JUMP}[op[0]]
        self.e.call(va, *op[1:], this=self.x)

    def state(self):
        e, x = self.e, self.x
        st = e.u32(x + 0x124)
        n, r = e.s32(st + 0x90), e.s32(st + 0x98)
        img, self.images = self.images[:], []
        for k in self.log:                               # the class's cursor since the start
            if k[0] == 'class':
                self.klass = k[1]
        self.log.clear()
        t = [img, e.s32(x + 0x120), self.klass]
        return [e.s32(x + o) for o in (0x11C, 0x128, 0x12C, 0x130, 0x134, 0x138)] + \
            [n, r, e.s32s(e.u32(st + 0x9C) + 4 * r, max(0, n - r)), bool(e.call(XC_EMPTY, this=x) & 0xFF), t]


class PyCursor:
    def start(self):
        import cursorsprite as CU
        self.shl = NS(f28=1, f29=0, f2B=0, f274=2, r2AC=[0, 0, 1024, 768], f2F8=0, f2FC=0)
        self.x, self.images = CU.XCursor(self.shl), []
        change = self.x.change_cursor_image

        def both(t):
            self.images.append(t)
            change(t)
        self.x.change_cursor_image = both

    def do(self, op):
        x = self.x
        if op[0] == 'shl':
            return setattr(self.shl, op[1], op[2])
        if op[0] == 'mouse':
            self.shl.f2F8, self.shl.f2FC = op[1:]
            return None
        if op[0] == 'rect':
            self.shl.r2AC = op[1]
            return None
        {'update': x.update, 'neutral': x.push_transition_to_neutral, 'push': x.push_stored_action, 'reset': x.reset_stack,
         'jump': x.jump_cut_to_cursor}[op[0]](*op[1:])

    def state(self):
        import cursorsprite as CU
        x = self.x
        img = self.images[:]
        self.images.clear()
        t = x.class_cursor
        return [x.f11C, x.f128, x.f12C, x.f130, x.f134, x.f138, len(x.stack), x.read, x.stack[x.read:], x.is_cursor_stack_empty(),
                [img, x.f120, WINDOWS + CU.SYSTEM[t] if t in CU.SYSTEM else 1000 + t]]


def one_xcursor(seed):
    w = cached('xcursor', EmuCursor)
    c = {'kind': 'xcursorOps', 'ops': xcursor_ops(random.Random('xcursor %d' % seed), 300)}
    py, frames = PyCursor(), []
    w.klass = WINDOWS + 0x7F00                          # RegisterWindowClass
    w.start()
    py.start()
    for i, op in enumerate(c['ops']):
        w.do(op)
        py.do(op)
        a, b = w.state(), py.state()
        frames.append(b)
        if a != b:
            return c, frames, [(i, [(str(op), a, b)])]
    return c, frames, []


# ------------------------------------------------------------------ a living area with these sprites
class World(T.ToyWorld):
    """The toys' world, empty; `sprites` (name -> address) are what the test put there."""

    def begin(self, seed, toys=()):
        e = self.e
        self.reset()
        if toys:
            self.load(*dict.fromkeys(q[0] for q in toys))
        self.toy = ''
        e.holdrand, e.rand_calls = seed, 0
        self.log, self.toys = [], []
        self.lb, self.rb, self.cur = [0] * 10, [0] * 10, [(0, 0)] * 10
        self.down = self.rdown = self.ldbl = self.rdbl = 0
        self.at, self.keys, self.n = (0, 0), set(), 0
        self.env.keys_down.clear()
        self.env.now, self.env.ticks = T.clock_at(0), 0
        for q in toys:
            self.add(*q)

    def rect(self, p):
        return self.e.s32s(p + 0x140, 4)


class Side(T.PySide):
    def begin(self, seed, toys=()):
        r = self.run
        r.rng.s, r.draws, r.events, self.toys, self.freed = seed, 0, [], [], []
        real, init = r.rng.rand, r.init_toy

        def rand():
            r.draws += 1
            return real()

        def init_toy(t, first=True):
            self.toys.append(t)
            return init(t, first)
        r.rng.rand, r.init_toy = rand, init_toy
        r.tick = 0
        r.clock = lambda: (T.clock_at(r.tick) // 3600, T.clock_at(r.tick) // 60 % 60, T.clock_at(r.tick) % 60)
        for q in toys:
            self.add(*q)


def live(w, py, c, user, extra, ticks, skip=(), verbose=False):
    """Both worlds tick by tick: user(tick) -> ops; extra(side) -> what is compared besides the toys, the lists, rand() and
    the events.  -> (frames of the port, [(tick, differences)])"""
    frames = []

    def look(tick):
        p = py.state()
        p['more'] = extra(py)
        q = w.state(p)
        q['more'] = extra(w)
        d = [x for x in T.diff(q, p) if not x[0].endswith(('.s3B78', '.s3B98') if 'lairs' in c else '.s3B78')]
        #                                                  its index in the Host, read by nothing in the port; the cursor counts in +0x3B98
        d += first(q['more'], p['more'], 'more')
        ev = [x[:-1] for x in w.log if x[:2] != ['event', 11]]
        w.log = []
        pe = [x for x in py.events() if x[0] not in skip]
        frames.append([p, pe])
        if ev != pe:
            d.append(('events', ev, pe))
        if verbose:
            print(tick, c['ops'][-1:], p['more'], pe, 'BAD' if d else '')
        return d
    d = look('made')
    if d:
        return frames, [('made', d)]
    for i in range(ticks):
        ops = user(i)
        c['ops'].append(ops)
        for op in ops:
            py.input(op)
            w.input(op)
        py.tick()
        w.tick()
        d = look(i)
        if d:
            return frames, [(i, d)]
    return frames, []


def inside(rng, r, m=6):
    return [rng.randint(r[0] - m, r[2] + m), rng.randint(r[1] - m, r[3] + m)]


# ------------------------------------------------------------------ a ballz body's script VM (tools/emu_script.py's fields)
class Names:
    """A pointer's name, NULL and g_EmptySprite None."""

    def __init__(self, w):
        self.w = w

    def __getitem__(self, p):
        n = self.w.name(p)
        return None if n == 'empty' else n


def vm_emu(w, p):
    import emu_script as ES
    q = ES.EmuScript.state(NS(e=w.e, addr={'me': p}, names=Names(w)), 'me')
    return pack(q)


def vm_py(side, vm, s):
    import emu_script as ES
    nm = ES.PyScript._nm
    ES.PyScript._nm = staticmethod(side.name)
    try:
        return pack(ES.PyScript.state(NS(vms={'me': vm}, sp={'me': s}, _nm=side.name), 'me'))
    finally:
        ES.PyScript._nm = nm


def pack(q):
    q['fudgers'] = [x.hex() for x in q['fudgers']]
    return q


def squeeze(frames):
    """The frames as the JS side gives them: each VM state as the md5 of its values."""
    import hashlib
    import json

    def f(x):
        if isinstance(x, dict):
            if 'fudgers' in x and 'nbs.frame' in x:
                return x if os.environ.get('FULL') else hashlib.md5(json.dumps(list(x.values()), separators=(',', ':')).encode()).hexdigest()
            return {k: f(v) for k, v in x.items()}
        return [f(y) for y in x] if isinstance(x, list) else x
    return [[f(p), e] for p, e in frames]


# a mouse's head tracking only aims fudgers that UpdateFudgers' mode 1 never reads: the port leaves it out (docs/reverse-engineering/notes/mice.md)
LOOK = ('head_track_acuteness', 'head_track_default', 'head_track_mode', 'reverse_head_track', 'look_mode', 'track_eyes_only', 'tracked', 'f3230')
LOOK_FUDGERS = (3, 4, 5, 10, 11)


def no_look(q):
    for i in LOOK_FUDGERS:
        q['fudgers'][i] = ''
    return {k: v for k, v in q.items() if k not in LOOK}


def vm_words(look=True):
    """What the JS side needs to give the same values in the same order."""
    import emu_script as ES
    return {'fields': [f for f in ES.FIELDS if look or f[2] not in LOOK], 'blank': [] if look else LOOK_FUDGERS, 'ballstate': ES.BALLSTATE, 'full': bool(os.environ.get('FULL'))}


# ------------------------------------------------------------------ the heart
HART_CTOR, HART_INIT, HART_START = 0x00562CD0, 0x00562E20, 0x00563420


class HartWorld(World):
    def hart(self):
        e = self.e
        h = e.alloc(T.TOY_SIZE)
        e.call(HART_CTOR, 1, this=h)
        e.w32(T.G_HART, h)
        self.names[h] = 'hart'
        e.call(HART_INIT, 1000, this=h)
        self.h = h

    def input(self, op):
        if op[0] == 'start':
            e = self.e
            e.call(HART_START, e.alloc_words(op[1]), *[self.env.cstr(x) for x in op[2]], this=self.h)
        else:
            super().input(op)

    def more(self):
        e, h = self.e, self.h
        fs = e.u32(h + 0x3C2C)
        st = e.u32(fs + 0x14)
        n, cu = e.s32(st + 0x90), e.s32(st + 0x98)
        return {'rect': self.rect(h), 'z': e.s32(h + 0x3B70), 'countdown': e.s32(h + 0x3C84), 'button': e.s32s(h + 0x3C68, 4),
                'state': e.s32(h + 0x3C78), 'press': e.s32(h + 0x3C7C), 'out': e.u8(h + 0x3C80), 'moved': bool(e.u8(h + 0x3BD0)),
                'names': [e.read_cstr(h + o).decode('latin1') for o in (0x3C88, 0x3D88, 0x3E88)],
                'player': [e.s16(fs + 0x1A), e.s32s(e.u32(st + 0x9C) + 4 * cu, n - cu) if n > cu else []],
                'adj': e.s32s(h + 0x3AC8, 37), 'grab': self.name(e.u32(0x00643204)),
                'f49C': e.s32(self.shl + 0x49C)}


class HartSide(Side):
    def hart(self):
        import hart
        self.run.hart = None
        self.h = hart.hart_of(self.run)

    def input(self, op):
        if op[0] == 'start':
            self.h.start(self.run, op[1], *[x.encode('latin1') for x in op[2]])
        else:
            super().input(op)

    def more(self):
        import petcase as PC
        h, s = self.h, self.h.s
        p = s['player']
        grab = PC.user_grab(self.run)
        return {'rect': list(s['rect']), 'z': s['z'], 'countdown': h.countdown, 'button': list(h.button), 'state': h.state,
                'press': h.press, 'out': int(h.out), 'moved': bool(s['vars'].get('moved')), 'names': [x.decode('latin1') for x in h.names],
                'player': [p.cur, p.stack.data[p.stack.cursor:p.stack.count]], 'adj': list(s['vars']['adj']),
                'grab': self.name(self.run.vars.get('sUserGrab')),
                'f49C': PC.run_shl(self.run).f49C}


NAMES = ('Rex', 'Kitty', 'A', '', 'Bartholomew', 'Bartholomews', 'Bartholomew the 2nd', 'Mademoiselle Fifi', 'x' * 24)


def one_hart(seed, verbose=False):
    rng = random.Random('hart %d' % seed)
    toys = [['Tennis Ball', [rng.randrange(200, 800), 600], 0]] if seed % 2 else []
    c = {'kind': 'hartLive', 'seed': seed, 'toys': toys, 'garden': T.GARDEN, 'ops': []}
    w, py = cached('hart', HartWorld), HartSide()
    s = {'started': 0, 'mode': 'idle', 'wait': 3, 'at': [3, 3]}
    w.begin(seed, toys)
    py.begin(seed, toys)
    w.hart()
    py.hart()

    def user(i):
        h = py.h
        ops = []
        s['wait'] -= 1
        if s['wait'] > 0 and s['mode'] != 'held':
            return [['move'] + s['at']]
        if i == 0 or not h.in_area(py.run) and rng.random() < 0.15 or rng.random() < 0.004:
            ops.append(['start', [rng.randrange(100, 900), rng.randrange(100, 700)],
                        [rng.choice(NAMES), rng.choice(NAMES), rng.choice(['kitten', 'puppy'])]])
        if s['mode'] == 'idle':
            x = rng.random()
            to = h.button if x < 0.6 else h.s['rect'] if x < 0.75 else py.toys[0]['rect'] if toys and x < 0.95 else [5, 5, 1000, 740]
            s['at'] = inside(rng, to)
            if rng.random() < 0.5:
                s['mode'], s['left'] = 'held', rng.choice([1, 1, 2, 5, 9])
                ops.append([rng.choice(['press'] * 5 + ['rpress'])] + s['at'])
                s['btn'] = ops[-1][0]
            else:
                ops.append(['move'] + s['at'])
                s['wait'] = rng.choice([1, 2, 8])
            if rng.random() < 0.03:
                ops.append(['keydown', 13])
            elif 13 in py.run.keys_down:
                ops.append(['keyup', 13])
        else:
            if rng.random() < 0.5:
                s['at'] = inside(rng, h.button, 12)
            s['left'] -= 1
            if s['left'] <= 0:
                s['mode'], s['wait'] = 'idle', rng.choice([1, 3, 20])
                ops.append(['release' if s['btn'] == 'press' else 'rrelease'] + s['at'])
            else:
                ops.append(['move'] + s['at'])
        return ops
    frames, bad = live(w, py, c, user, lambda x: x.more(), 300, ('cursorFoley',), verbose)
    return c, frames, bad


# ------------------------------------------------------------------ holes and dirt
SURFACES = {'Family_Room': 1, 'Back_Yard': 1, 'Beach': 1}
BURIED = ('Bone', 'Tennis Ball', 'Stick', 'Carrot Seeds', 'Milk Bottle', 'Emerald', 'Chewy Sneaker')


class DigWorld(World):
    def begin(self, seed, toys=()):
        super().begin(seed, toys)
        self.dug = []

    def input(self, op):
        e, k = self.e, op[0]
        if k in ('hole', 'dirt'):
            p = self.v(self.area, 0x84 if k == 'hole' else 0x88, e.alloc_words(op[1:3]))
            if p:
                self.names[p] = '%s:%d' % (k, sum(1 for q in self.dug if self.names[q].startswith(k)))
                self.dug.append(p)
        elif k == 'dig':
            e.call(0x005794D0, op[2], this=self.dug[op[1]])
        elif k in ('digs', 'fill'):
            e.call(0x00577250 if k == 'digs' else 0x005772A0, *op[2:], this=self.dug[op[1]])
        elif k == 'unmake':
            self.v(self.dug[op[1]], 0x6C, 1)             # SetShouldIBeDeleted
        else:
            super().input(op)

    def more(self):
        e, out = self.e, {}
        for p in self.dug:
            n = self.names[p]
            if p in self.freed:
                out[n] = None
                continue
            d = out[n] = {'rect': self.rect(p), 'z': e.s32(p + 0x3B70), 'adj': e.s32s(p + 0x3AC8, 37), 'moved': bool(e.u8(p + 0x3BD0)),
                          'flag': bool(e.u8(p + 0x3B7C))}
            if n[:4] == 'dirt':
                d['vm'] = vm_emu(self, p)
            else:
                fs = e.u32(p + 0x3C2C)
                d.update(f3C80=e.s32(p + 0x3C80), inner=e.s32s(p + 0x3C70, 4), eopen=e.s32(p + 0x3430 + 0x10C), hosted=self.list_of(p + 0x3430),
                         frame=e.s16(fs + 0x1A))
        return out


class DigSide(Side):
    def begin(self, seed, toys=()):
        super().begin(seed, toys)
        self.dug = []
        self.run.dig_made = {}

    def input(self, op):
        import digsprites as DS
        r, k = self.run, op[0]
        if k in ('hole', 'dirt'):
            t = (DS.make_hole_here if k == 'hole' else DS.make_dirt_here)(r, *op[1:3])
            if t is not None:
                self.dug.append(t)
        elif k == 'dig':
            t = self.dug[op[1]]
            r.beh[t['id']].dig(r, t, op[2])
        elif k in ('digs', 'fill'):
            t = self.dug[op[1]]
            b = r.beh[t['id']]
            (b.do_digs_animation if k == 'digs' else b.do_fill_animation)(r, t, *op[2:])
        elif k == 'unmake':
            t = self.dug[op[1]]
            r.beh[t['id']].set_should_i_be_deleted(r, t)
        else:
            super().input(op)

    def more(self):
        out, freed = {}, self.freed
        for t in self.dug:
            v = t['vars']
            if t['id'] in freed:
                out[t['id']] = None
                continue
            d = out[t['id']] = {'rect': list(t['rect']), 'z': t['z'], 'adj': list(v['adj']), 'moved': bool(v.get('moved')), 'flag': bool(t['flag'])}
            if t['id'][:4] == 'dirt':
                d['vm'] = vm_py(self, t['ballz'].vm, t)
            else:
                d.update(f3C80=v['f3C80'], inner=list(v.get('f3C70', [0] * 4)), eopen=v['eopen'], hosted=[self.name(q) for q in v['hosted']],
                         frame=t['player'].cur)
        return out


def one_dig(seed, verbose=False):
    rng = random.Random('dig %d' % seed)
    scene = sorted(SURFACES)[seed % 3]
    toys = [[t, [rng.randrange(150, 900), rng.randrange(400, 700)], 0] for t in rng.sample(BURIED, 2)]
    c = {'kind': 'digLive', 'scene': scene, 'seed': seed, 'toys': toys, 'garden': T.GARDEN if scene == 'Family_Room' else [], 'ops': [], **vm_words()}
    w, py = cached('dig ' + scene, lambda: DigWorld(scene)), DigSide(scene)
    s = {'held': None, 'wait': 2, 'at': [3, 3]}
    w.begin(seed, toys)
    py.begin(seed, toys)

    def user(i):
        r, ops = py.run, []
        live_ = [(k, t) for k, t in enumerate(py.dug) if t['id'] not in py.freed]
        holes = [q for q in live_ if q[1]['id'][:4] == 'hole']
        dirts = [q for q in live_ if q[1]['id'][:4] == 'dirt']
        if len(holes) < 2 and rng.random() < 0.1:
            ops.append(['hole', rng.randrange(60, 980), rng.randrange(330, 760)])
        if len(dirts) < 2 and rng.random() < 0.1:
            ops.append(['dirt', rng.randrange(60, 980), rng.randrange(330, 760)])
        for k, t in holes:
            if rng.random() < 0.5:
                ops.append(['dig', k, int(t['vars'].setdefault('_way', True))])
            if rng.random() < 0.02:
                t['vars']['_way'] = not t['vars'].get('_way', True)
        for k, t in dirts:
            x = rng.random()
            if x < 0.3:
                ops.append(['digs', k, rng.randrange(60, 980), rng.randrange(330, 760), rng.randrange(-128, 128)])
            elif x < 0.32:
                ops.append(['fill', k, rng.randrange(60, 980), rng.randrange(330, 760), rng.randrange(-128, 128)])
        if live_ and rng.random() < 0.01:
            ops.append(['unmake', rng.choice(live_)[0]])
        s['wait'] -= 1
        if s['held'] is None and s['wait'] <= 0:
            t = rng.choice([t for t in py.toys if t['id'] not in py.freed] or [None])
            if t is not None:
                l, tp, rr, b = t['rect']
                s['at'], s['held'], s['wait'] = [(l + rr) // 2, (tp + b) // 2], t, rng.choice([2, 6, 15])
                ops.append(['press'] + s['at'])
        elif s['held'] is not None:
            if s['wait'] <= 3 and holes and s.get('to') is None:
                s['to'] = rng.choice(holes + [None])
            if s.get('to') is not None:
                q = s['to'][1]['rect']
                s['at'] = [(q[0] + q[2]) // 2 + rng.randint(-15, 15), (q[1] + q[3]) // 2 + rng.randint(-10, 10)]
            else:
                s['at'] = [min(1000, max(5, s['at'][0] + rng.randint(-40, 40))), min(740, max(5, s['at'][1] + rng.randint(-40, 40)))]
            if s['wait'] <= 0:
                s['held'], s['wait'], s['to'] = None, rng.choice([5, 30]), None
                ops.append(['release'] + s['at'])
        return ops if ops and ops[-1][0] in ('press', 'release') else ops + [['move'] + s['at']]
    frames, bad = live(w, py, c, user, lambda x: x.more(), 250, ('toy',), verbose)
    for t in py.dug:
        t['vars'].pop('_way', None)
    return c, frames, bad


# ------------------------------------------------------------------ the mice
MOUSE_CTOR, MOUSE_SIZE, G_MOUSE, G_PETLIST, LAIR_CTOR = 0x00547080, 0x3DDC, 0x00643A68, 0x00643B0C, 0x00579F20
MICE_TOYS = ('Cheese', 'Cheese', 'Tennis Ball', 'Bone Treat Box', 'Fish Bone', 'Chewy Sneaker', 'Plate of Leftovers', 'Flea Spray Bottle', 'Paint Can')
EPOCH, DAY = 946684800, 86400
ROACH_TICK = 0x41A0                                      # the cockroaches wait for this frame (0x004CB1E0)
MOUSE_FIELDS = [('f3D68', 0x3D68, 'i'), ('f3D6C', 0x3D6C, 'i'), ('f3D70', 0x3D70, 'i'), ('f3D74', 0x3D74, 'i'), ('f3DA8', 0x3DA8, 'B'),
                ('f3DA9', 0x3DA9, 'B'), ('f3DAA', 0x3DAA, 'B'), ('f3DAB', 0x3DAB, 'B'), ('f3DAC', 0x3DAC, 'B')]

CURSOR_INTS = [('f3C68', 0x3C68), ('f3CBC', 0x3CBC), ('f3CC0', 0x3CC0), ('f3CC4', 0x3CC4), ('f3CC8', 0x3CC8)]
XC_INTS = [('f11C', 0x11C), ('f128', 0x128), ('f12C', 0x12C), ('f130', 0x130), ('f134', 0x134), ('f138', 0x138)]


def lairs_of(run):
    """The scene's lairs as the port made them -> [(id, rect)]"""
    return [(q['id'], list(run.props[q['id']]['rect'])) for q in run.sc['sprites'] if 'Sprite_Lair' in str(q.get('class', ''))]


class MiceWorld(World):
    """The scene's lairs, the five mice and, as in the game, the cursor sprite in the area's list."""

    def __init__(self, scene):
        super().__init__(scene)
        e, self.scene = self.e, scene
        vt = e.u32(self.area)
        new = e.alloc_bytes(e.read(vt - 4, 0x204)) + 4   # the area DLL's GetHasCockroaches / GetHasMice
        yes = e.stub(lambda em, a: 1, 0, 'thiscall')
        e.w32(new + (0x98 if scene == 'Kitchen' else 0x9C), yes)
        e.w32(self.area, new)
        self.env.imp('time', self._time, 1, cdecl=True)
        e.w32(self.shl + 0x24, EPOCH - 8 * DAY)          # Time First Launched
        for o, v in ((0x278, 2), (0x274, 2), (0x30, 1)):
            e.w32(self.shl + o, v)
        self._sprite('banner', T.ALPO_CTOR, 0x00643420)  # g_BannerSprite: only its table of messages (+0x3650) is read
        e.w32(e.u32(0x00643420) + 0x3650, e.alloc(0x20000))
        e.uc.hook_add(UC_HOOK_CODE, self._paint, begin=0x0042CCB0, end=0x0042CCB0)
        self.saved = None
        self.reset()

    def _functions(self):
        """PushEventToAllPetz 0x0054B3B0 runs here (the mice hear of what is deleted), told by a hook."""
        e = self.e
        code = e.read(0x0054B3B0, 5)
        super()._functions()
        e.write(0x0054B3B0, code)

        def say(uc, a, n, _):
            q = e.s32s(e.reg('esp') + 4, 3)
            self._say('event', q[0], *[self.name(x & 0xFFFFFFFF) for x in q[1:]])
        e.uc.hook_add(UC_HOOK_CODE, say, begin=0x0054B3B0, end=0x0054B3B0)

    def _paint(self, uc, a, n, _):                       # XBallz::SetGroupBallColor(ball, colour): the brush on a mouse
        e, xb = self.e, self.e.reg('ecx')
        for i, p in enumerate(self.mice):
            if e.u32(p + 0x3080) == xb:
                self._say('painted', 'mouse:%d' % i, *e.s32s(e.reg('esp') + 4, 2))

    def _time(self, p):
        t = EPOCH + self.env.ticks * 30 // 1000
        if p:
            self.e.w32(p, t)
        return t

    def begin(self, seed, toys, lairs, start):
        e = self.e
        super().begin(seed, ())
        self.n = self.env.ticks = start
        if toys:
            self.reset()
            self.load(*dict.fromkeys(q[0] for q in toys))
            self.toy = ''
            e.holdrand, e.rand_calls, self.n, self.env.ticks = seed, 0, start, start
        self.vector(G_PETLIST)
        vec = e.alloc(4 * len(lairs))
        for i, (n, r) in enumerate(lairs):
            p = e.alloc(0x3D00)
            e.call(LAIR_CTOR, 1, this=p)
            self.names[p] = n
            e.call(0x0057A040, 1000 + i, 0, 0, e.alloc_words(r), this=p)
            self.v(self.area, 0x14, p, 0)
            e.w32(vec + 4 * i, p)
        e.write(self.area + 0x674, struct.pack('<3I', vec, len(lairs), len(lairs)))
        for q in toys:
            self.add(*q)
        ptrs = e.alloc(0x50)
        e.write(G_MOUSE, struct.pack('<3I', ptrs, 5, 5))
        e.call(0x0056F720, ptrs, 5, this=G_MOUSE)
        self.mice = []
        for i in range(5):                               # PetModule::InitPetModule 0x0056E3E9
            p = e.alloc(MOUSE_SIZE)
            e.call(MOUSE_CTOR, 1, this=p)
            self.names[p] = 'mouse:%d' % i
            self.mice.append(p)
            e.call(0x0056F6D0, p, this=ptrs + 16 * i)
            e.call(0x00547780, (i * 5 + 0x1E0) * 2, this=p)
            self.names[e.u32(p + 0x3DBC)], self.names[e.u32(p + 0x3DCC)] = 'mouse:%d:util' % i, 'mouse:%d:hole' % i
        for p in self.mice:
            self.v(e.u32(p + 0x3D50), 0x20, 1)
        self.v(self.area, 0xD8)                          # MoveMice
        e.call(0x005334D0, this=self.cursor)             # InitCursorSprite
        e.call(0x0054A5D0, self.cursor, -1, this=T.G_OBERON)
        self.log = []

    def tick(self):
        """World.tick with the double click kept and the cursor's RunUpdate run by Oberon::Run itself."""
        e, call, dbl = self.e, self.e.call, self.ldbl

        def one(va, *a, **k):
            if va == 0x0054A260:
                e.w8(self.shl + 0x2EE, dbl)
            if va != 0x00533570:
                return call(va, *a, **k)
        e.call = one
        try:
            super().tick()
        finally:
            e.call = call

    def bio(self, k, i):
        return self.e.u32(self.mice[k] + 0x3D54) + 0x2C * i

    def input(self, op):
        if op[0] == 'bio':
            self.v(self.bio(op[1], op[2]), 0x10, op[3])
        elif op[0] == 'setglobal':
            self.e.w32(self.shl + int(op[1][1:], 16), op[2])
        elif op[0] == 'impatient':                       # in its hole: looks outside at the next tick
            self.e.w32(self.mice[op[1]] + 0x3D70, 0x65)
        elif op[0] == 'resetmouse':
            self.v(self.mice[op[1]], 0x46C)
        elif op[0] == 'movemice':
            self.v(self.area, 0xD8)
        else:
            super().input(op)

    def list_of(self, host):
        return [x for x in super().list_of(host) if not x.endswith((':util', ':hole'))]

    def more(self):
        e, out = self.e, {}
        for i, p in enumerate(self.mice):
            d = out['mouse:%d' % i] = {'rect': self.rect(p), 'z': e.s32(p + 0x3B70), 'adj': e.s32s(p + 0x3AC8, 37)}
            d['state'] = [e.s32(p + 0x3D0C), e.s32(p + 0x3D3C)]
            gs = e.u32(p + 0x3D50)
            d['global'] = [e.s32(gs + 4), e.s32(gs + 0x34)]
            d['bio'] = [e.s32s(self.bio(i, k) + 4, 1)[0] for k in range(4)]
            for n, off, c in MOUSE_FIELDS:
                d[n] = e.u8(p + off) if c == 'B' else e.s32(p + off)
            for n, off in (('target', 0x3D84), ('grabber', 0x3DA4), ('grabbing', 0x3C40), ('holds', 0x330C), ('zfix', 0x3B8C)):
                d[n] = self.name(e.u32(p + off))
            d['speed'] = [e.f64(p + 0x3BD8), e.s32(p + 0x3C18)]
            d['hosted'] = self.list_of(p + 0x3430)
            d['points'] = [self.rect(e.u32(p + off)) for off in (0x3DBC, 0x3DCC)]
            d['vm'] = no_look(vm_emu(self, p))
        for n, p in [(n, p) for p, n in self.names.items() if n and n.startswith('lair')]:
            out[n] = {'rect': self.rect(p), 'hosted': self.list_of(p + 0x3430)}
        c, xc = self.cursor, e.u32(0x0063B138)
        q = e.u32(xc + 0x124)
        n, cur = e.s32(q + 0x90), e.s32(q + 0x98)
        out['cursor'] = {'rect': self.rect(c), 'samples': e.s32s(c + 0x3C6C, 20), 'f3CCC': self.name(e.u32(c + 0x3CCC)), 'f3CD0': e.u8(c + 0x3CD0),
                         'f49C': e.s32(self.shl + 0x49C), 'stack': e.s32s(e.u32(q + 0x9C) + 4 * cur, max(0, n - cur)),
                         **{k: e.s32(c + o) for k, o in CURSOR_INTS}, **{k: e.s32(xc + o) for k, o in XC_INTS}}
        return out


class MiceSession:
    """What tools/mice.py asks of a session (tools/oberon.py)."""

    def __init__(self, run, scene):
        import petcase as PC
        self.run, self.scene = run, scene
        self.mice, self.areas, self.rng, self.statics, self.playpen, self.case = [], [NS(run=run)], run.rng, run.statics, run.playpen, None
        self.current = NS(name=scene.replace('_', ' '), run=run)
        self.shl = PC.run_shl(run)
        self.shl.f24, self.shl.f278, self.shl.f383, self.shl.f2D = EPOCH - 8 * DAY, 2, 0, 0
        self.snd = {}

    @property
    def tick(self):
        self.shl.f360 = self.run.tick
        return self.run.tick

    def time_now(self):
        return EPOCH + self.run.tick * 30 // 1000

    def event(self, s, kind, what, *a):
        """The mouse's script's sounds as ScriptSprite plays them; the rest is told by the state."""
        snd, names = self.snd.setdefault(s['id'], [100, 0, 0, 0]), ('soundSetVolume', 'soundSetPan', 'soundSetPitch', 'soundLoop')
        if what == 'soundPlay':
            self.run.event(s, 'sound', a[0], int(snd[3]), *snd[:3])
        elif what in names:
            snd[names.index(what)] = int(a[0])


class MiceSide(Side):
    def __init__(self, scene):
        import sceneanim as SA
        super().__init__(scene)
        self.scene, self.fresh = scene, SA.SceneRun(scene)

    def begin(self, seed, toys, lairs, start):
        import mice as MI
        import petinit
        r = self.run
        super().begin(seed, ())
        r.tick = start
        self.ses = ses = MiceSession(r, self.scene)
        r.props, self.lairs = {q['id']: q for q in lairs}, lairs
        for q in lairs:
            r.move_to_area(q)
        for q in toys:
            self.add(*q)
        r.mice = ses.mice
        MI.init_pet_module(ses, petinit.time_get_time(r) // 17)
        r.mice = ses.mice
        MI.move_mice(ses, r)
        # a push that comes from an event of the scene's (SceneRun.event tells the pets at once) is compared as that event
        ev, hearing = type(r).event.__get__(r), []

        def event(*a):
            hearing.append(1)
            ev(*a)
            hearing.pop()
        r.event = event
        spy = NS(shl=ses.shl, sprite=None, sprite_freed=lambda q: [m.sprite_freed(q) for m in ses.mice], pet=NS(s={'id': 'spy', 'vars': {}}),
                 push_event=lambda k, a, b: [m.handle_sprite_destroyed(a) for m in ses.mice] if k == 0xB else None if hearing else ev(None, 'pushed', ['pushed', k, self.name(a) or 'empty', self.name(b) or 'empty']))
        r.beh['spy'] = NS(brain=spy)

    def input(self, op):
        import mice as MI
        if op[0] == 'bio':
            self.ses.mice[op[1]].bio[op[2]].set_val(op[3])
        elif op[0] == 'setglobal':
            setattr(self.ses.shl, op[1], op[2])
        elif op[0] == 'impatient':
            self.ses.mice[op[1]].f3D70 = 0x65
        elif op[0] == 'resetmouse':
            self.ses.mice[op[1]].reset_mouse()
        elif op[0] == 'movemice':
            MI.move_mice(self.ses, self.run)
        else:
            super().input(op)

    def name(self, x):
        if hasattr(x, 'set_draw_point') and hasattr(x, 's'):
            return x.s['id']
        return super().name(x)

    def more(self):
        import cursorsprite as CU
        out = {}
        for m in self.ses.mice:
            s, v = m.s, m.s['vars']
            d = out[s['id']] = {'rect': list(s['rect']), 'z': s['z'], 'adj': list(v['adj'][:37]), 'state': [m.sm.cur, m.sm.time],
                                'global': [m.gsm.cur, m.gsm.time], 'bio': [b.val for b in m.bio]}
            for n, _off, _c in MOUSE_FIELDS:
                d[n] = int(getattr(m, n))
            d.update(target=self.name(m.target), grabber=self.name(m.grabber), grabbing=self.name(m.grabbing), holds=self.name(v.get('s330C')),
                     zfix=self.name(s.get('zfix')), speed=[v.get('s3BD8', 0.0), v.get('s3C18', 0)], hosted=[self.name(m.held)] if m.held else [],
                     points=[list(m.util_a.s['rect']), list(m.hole.s['rect'])], vm=no_look(vm_py(self, m.vm, s)))
        for q in self.lairs:
            out[q['id']] = {'rect': list(q['rect']), 'hosted': [self.name(x) for x in q['vars'].get('hosted', [])]}
        c = CU.get(self.run)
        x = c.xc
        out['cursor'] = {'rect': list(self.run.cursor_rect), 'samples': list(c.samples), 'f3CCC': self.name(c.f3CCC), 'f3CD0': int(c.f3CD0),
                         'f49C': self.ses.shl.f49C, 'stack': x.stack[x.read:],
                         **{k: getattr(c, k) for k, _ in CURSOR_INTS}, **{k: getattr(x, k) for k, _ in XC_INTS}}
        return out

    def events(self):
        """... and what PushEventToAllPetz pushes (0xB apart, as in the original's log)."""
        self.run.events[:] = [(t, who, 'petEvent', a) if what == 'pushed' else (t, who, what, a) for t, who, what, a in self.run.events]
        out = super().events()
        return [['event'] + x[1][1:] if x[0] == 'event' and isinstance(x[1], (list, tuple)) else x for x in out]


def one_mice(seed, verbose=False):
    rng = random.Random('mice %d' % seed)
    scene = 'Kitchen' if seed % 4 == 3 else 'Family_Room'
    start = ROACH_TICK if scene == 'Kitchen' else 0
    toys = [[t, [rng.randrange(150, 900), rng.randrange(400, 700)], 0] for t in rng.sample(MICE_TOYS, rng.randrange(4))]
    w, py = cached('mice ' + scene, lambda: MiceWorld(scene)), MiceSide(scene)
    lairs = lairs_of(py.fresh)
    c = {'kind': 'miceLive', 'scene': scene, 'lairs': [n for n, _ in lairs], 'seed': seed, 'toys': toys, 'garden': T.GARDEN, 'start': start, 'ops': [], 'epoch': EPOCH, 'launched': EPOCH - 8 * DAY, **vm_words(False)}
    py.begin(seed, toys, [py.fresh.props[n] for n, _ in lairs], start)
    w.begin(seed, toys, lairs, start)
    who = range(2, 5) if scene == 'Kitchen' else range(2)
    s = {'held': False, 'wait': 5, 'at': [3, 3]}

    def user(i):
        ops = []
        for k in who:
            if i in (3, 300) or rng.random() < 0.01:     # bold, or afraid, whatever its nature
                ops.append(['bio', k, rng.choice([0, 0, 1, 2, 3]), rng.choice([0, 20, 50, 80, 100])])
            if i in (3, 300) or rng.random() < 0.02 and py.ses.mice[k].sm.cur == 1:
                ops += [['bio', k, 0, 100], ['impatient', k]]
        if rng.random() < 0.002:
            ops += [['resetmouse', k] for k in range(5)] + [['movemice']]      # as RealExitArea and RealGoToArea do
        s['wait'] -= 1
        if s['wait'] <= 0:
            s['wait'] = rng.choice([1, 4, 12, 40])
            if s['held']:
                s['held'] = False
                return ops + [['release'] + s['at']]
            m = py.ses.mice[rng.choice(list(who))]
            t = rng.choice([m.s] * 3 + py.toys)
            l, tp, rr, b = t['rect']
            if rng.random() < 0.6 and 0 < (l + rr) // 2 < 1024 and t['id'] not in py.freed:
                s['at'] = [(l + rr) // 2, (tp + b) // 2]
                if rng.random() < 0.6:
                    s['held'] = True
                    return ops + [['press'] + s['at']]
            else:
                s['at'] = [rng.randrange(5, 1000), rng.randrange(5, 740)]
        elif s['held'] or rng.random() < 0.3:
            s['at'] = [min(1000, max(5, s['at'][0] + rng.randint(-25, 25))), min(740, max(5, s['at'][1] + rng.randint(-25, 25)))]
        return ops + [['move'] + s['at']]
    frames, bad = live(w, py, c, user, lambda x: x.more(), 500, (), verbose)
    return c, frames, bad


# ------------------------------------------------------------------ the cursor sprite
def one_cursor(seed, verbose=False):
    rng = random.Random('cursor %d' % seed)
    toys = [[t, [rng.randrange(150, 900), rng.randrange(400, 700)], 0] for t in rng.sample(MICE_TOYS, rng.randrange(3))]
    w, py = cached('mice Family_Room', lambda: MiceWorld('Family_Room')), MiceSide('Family_Room')
    lairs = lairs_of(py.fresh)
    c = {'kind': 'miceLive', 'scene': 'Family_Room', 'lairs': [n for n, _ in lairs], 'seed': seed, 'toys': toys, 'garden': T.GARDEN,
         'start': 0, 'ops': [], 'epoch': EPOCH, 'launched': EPOCH - 8 * DAY, **vm_words(False)}
    py.begin(seed, toys, [py.fresh.props[n] for n, _ in lairs], 0)
    w.begin(seed, toys, lairs, 0)
    s = {'at': [500, 500], 'mode': 'move', 'left': 5, 'held': False}

    def user(i):
        ops = []
        if rng.random() < 0.01:
            ops.append(['setglobal', rng.choice(['f278', 'f49C']), rng.randrange(3)])
        s['left'] -= 1
        if s['left'] <= 0:
            s['mode'], s['left'] = rng.choice([('move', 20), ('wiggle', 45), ('wiggle', 45), ('still', 30), ('double', 1), ('still', 270)])
            if s['held'] and rng.random() < 0.5:
                s['held'] = False
                return ops + [['release'] + s['at']]
            if not s['held'] and rng.random() < 0.6:
                near = [t for t in [m.s for m in py.ses.mice] + py.toys if t['id'] not in py.freed and 0 < t['rect'][0] and t['rect'][2] < 1024]
                if near:
                    l, t, r, b = rng.choice(near)['rect']
                    s['at'], s['held'] = [(l + r) // 2, (t + b) // 2], True
                    return ops + [['press'] + s['at']]
        x, y = s['at']
        if s['mode'] == 'double':
            s['mode'] = 'still'
            return ops + [['dblclick', x, y], ['release', x, y]]
        if s['mode'] == 'still':
            return ops + [['move', x, y]]
        d = 40 if s['mode'] == 'move' else 12
        s['at'] = [min(1000, max(5, x + rng.randint(-d, d))), min(740, max(5, y + rng.randint(-d, d)))]
        return ops + [['move'] + s['at']]
    frames, bad = live(w, py, c, user, lambda x: x.more(), 400, ('cursorFoley',), verbose)
    return c, frames, bad


# ------------------------------------------------------------------ the hand on a drawn pet: what is under it, its clothes taken off and put on
WHICH_REGION = 0x00551750
HIT, HIT_CLOTHES, HIT_DISTANCE, BALL_SIZE = 0x0042D3D0, 0x0042D500, 0x0042D6A0, 0x0042A050
REMOVE_ITEM, PUT_ON_NEAREST = 0x00405B50, 0x00405940


def one_dress(seed):
    """A dressed pet drawn by the original (tools/emu_ballz.py), a frame between every two things done to it."""
    import copy
    import clothes as CL
    import emu_ballz as EB
    import render_ballz as RB
    import emu_tests as ET
    rng = random.Random('dress %d' % seed)
    path, ls, items = EB.DRESSED[seed % len(EB.DRESSED)]
    ed = ET.EmuDraw(1)
    e, prng = ed.e, RB.MsvcRand(1)
    pd = EB.new_drawer(path, ls, (prng, RB.CircleTables(prng), RB.LineStatics()))
    ep = EB.EmuPet(ed, pd, ls)
    glue = e.s32(ep.lz + 0x322C)
    pet = NS(drawer=pd, xb=pd.xb, s={'rect': None}, vm=NS(cbs=None, nbs=None, get_glue_ball=lambda b: glue))       # (asked for -1 only)
    pet.set_draw_rect = lambda r: pet.s.update(rect=list(r))
    CL.dress_for_test(pet, items)
    ep.dress(items)
    p, vt = e.alloc(0x3E00), e.alloc(0x800)              # what the clothes' code reads of a ScriptSprite
    e.w32(p, vt)
    e.w32(p + 0x3080, ep.xb)
    e.w32(vt + 0x28, e.stub(lambda em, a: p + 0x140, 0, 'thiscall'))
    e.w32(vt + 0x2C, e.stub(lambda em, a: (em.write(p + 0x140, em.read(a[0], 16)), 0)[1], 1, 'thiscall'))
    size, spec, n = (320, 240), e.alloc(0x200), 0
    pt, rc, lst = e.alloc(8), e.alloc(16), e.alloc(12)
    c = {'kind': 'dressHand', 'lnz': path, 'seed': ls, 'clothes': items, 'size': size, 'glue': glue, 'frames': []}
    out, bad = [], []

    def differ(what, a, b):
        if a != b:
            bad.append((len(out), [(what, a, b)]))

    def worn():
        cl = CL.clothing_of(pd.L)
        a = e.u32(ep.lz + 0x3218)
        mine = [[CL.dll_name(i['dll']) for i in q] for q in (cl.flat, cl.add)]
        theirs = [[CL.dll_name(e.read_cstr(e.u32(a + o) + k * z + 8).decode('latin-1')) for k in range(e.s32(a + o + 4))] for o, z in ((0, 0x110), (12, 0x128))]
        differ('clothes', theirs, mine)
        return mine
    off = []
    frames = EB.gen_frames(rng, pd, 14, size)
    for k, fr in enumerate(frames):
        fr['at'] = [rng.choice(['in', 'in', 'lo', 'hi']) for _ in 'xy']
        ref, _st = EB.py_frame(pd, fr, size, (0, 0), None, rng)
        port, m = ET.setup_port(ed, size[0], size[1], (0, 0), fr['fill'])
        st0 = pd.default_state(fr['st']['frame'], **{q: v for q, v in fr['st'].items() if q != 'frame'})
        ep.frame(port, fr['rect'], st0, fr['r'], fr['tick'])
        got, _ = ET.read_port(ed, m)
        differ('frame', hash(got), hash(ref))
        differ('rand', e.holdrand, prng.s)
        pet.vm.cbs, pet.vm.nbs = (pet.vm.nbs or copy.deepcopy(st0)), copy.deepcopy(st0)
        e.write(p + 0x3084, e.read(p + 0x31B8, 0x134) if k else e.read(ep.bs, 0x134))
        e.write(p + 0x31B8, e.read(ep.bs, 0x134))
        pet.s['rect'] = list(fr['rect'])
        e.write(p + 0x140, struct.pack('<4i', *fr['rect']))
        fx = pd.xb.get_cartesian(pet.vm.nbs)
        hits = []
        for _ in range(16):
            b = rng.randrange(fx['total'])
            q = [int(fx['balls'][b][i] + fr['rect'][i] - fx['bbox'][i]) + rng.randint(-fx['radii'][b] - 2, fx['radii'][b] + 2) for i in (0, 1)]
            e.write(pt, struct.pack('<2i', *q))
            extra = rng.choice([10, 10, 0, 3])
            want = [e.call(f, *a, this=ep.xb) for f, a in ((HIT, (p + 0x140, p + 0x31B8, pt)), (HIT_CLOTHES, (p + 0x140, p + 0x31B8, pt, extra)),
                                                           (HIT_DISTANCE, (b, p + 0x140, p + 0x31B8, pt)), (BALL_SIZE, (p + 0x31B8, b)))]
            want = [x - (1 << 32) if x & 0x80000000 else x for x in want]
            brain = NS(pet=pet, vm=pet.vm)
            import pethand
            mine = [pethand.HandMixin.hit_test(brain, pet.s['rect'], q), CL.hit_test_for_clothes(pd.xb, pet.s['rect'], pet.vm.nbs, q, extra),
                    CL.hit_test_distance(pd.xb, b, pet.s['rect'], pet.vm.nbs, q), pethand.HandMixin.get_ball_size(brain, b)]
            differ('hit at %s ball %d' % (q, b), want, mine)
            hits.append([q, b, extra, mine])
        do, ans = None, None
        if off and rng.random() < 0.5:                   # one of up to three items by where it is let go
            names = rng.sample(off, min(len(off), rng.randint(1, 3))) + rng.sample(items, 1)
            q = hits[0][0]
            infos = []
            for i, name in enumerate(names):
                clz, text = CL.item_clz(name)
                infos.append(CL.init_from_file(text, clz, CL.dll_path(name), 0, pd.L.species, [CL.item_dir(name)])[0])
                dll = ep.env.cstr(CL.dll_path(name))
                lib = e.call(EB.OPEN_TOY_DLL, dll)
                keep = e.holdrand
                e.w32(spec + 0x100 + 4 * i, e.call(EB.CLOTHING_FROM_FILE, ep.env.cstr(clz), dll, 0, e.u32(ep.lz + 0x18), lib))
                e.holdrand = keep
            e.write(lst, struct.pack('<3I', spec + 0x100, len(names), len(names)))
            e.write(pt, struct.pack('<2i', *q))
            want = e.call(PUT_ON_NEAREST, p, lst, pt, this=e.u32(ep.lz + 0x3218)) & 1
            ans = bool(CL.put_on_nearest_empty_slot(pet, infos, q))
            differ('put on %s' % names, bool(want), ans)
            do = ['on', names, q]
        elif rng.random() < 0.8:
            cand = [h for h in hits if h[3][1] >= 0]
            b = rng.choice(cand)[3][1] if cand else 0
            r = e.call(REMOVE_ITEM, p, b, spec, this=e.u32(ep.lz + 0x3218)) & 1
            want = CL.dll_name(e.read_cstr(spec + 4).decode('latin-1')) if r else None
            q = CL.remove_item_from_pet(pet, b)
            ans = CL.dll_name(q['dll']) if q else None
            differ('taken off by ball %d' % b, want, ans)
            do = ['off', b]
        e.holdrand = prng.s
        w = worn()
        off = [i for i in items if i not in w[0] + w[1]]
        differ('rect', e.s32s(p + 0x140, 4), pet.s['rect'])
        c['frames'].append({**{q: fr[q] for q in ('st', 'r', 'tick', 'fill', 'rect')}, 'hits': [h[:3] for h in hits], 'do': do})
        import hashlib
        out.append([hashlib.md5(ref).hexdigest(), [h[3] for h in hits], ans, w, list(pet.s['rect'])])
        if bad:
            break
    import pethand
    now = [0, 0]                                         # WhichRegionBeingPet 0x00551750: the part of the body of each ball
    e.w32(vt + 0x18C, e.stub(lambda em, a: now[0], 1, 'thiscall'))
    e.w32(vt + 0x5A4, e.stub(lambda em, a: now[1] & 0xFFFFFFFF, 0, 'thiscall'))
    c['regions'] = [[k, b] for k in range(3) for b in range(-1, 70)]
    mine = []
    for now[:] in c['regions']:
        brain = NS(which_ball_being_pet=lambda: now[1], get_adj_value=lambda i: now[0])
        mine.append(pethand.HandMixin.which_region_being_pet(brain))
        differ('region of %s' % now, e.call(WHICH_REGION, this=p), mine[-1])
    out.append(mine)
    return c, out, bad


# ------------------------------------------------------------------ the tests
KINDS = {'xcursor': (one_xcursor, 20), 'hartlive': (one_hart, 40), 'diglive': (one_dig, 100), 'micelive': (one_mice, 160), 'cursorlive': (one_cursor, 100), 'dresshand': (one_dress, 60)}

FLAT = ('xcursor', 'dresshand')                          # what they compare is not frames of a scene


def worker(a):
    """Some seeds of a test: the original beside the Python port, then all of them through node at once."""
    import json
    import traceback
    kind, seeds, js = a
    out = []
    for seed in seeds:
        try:
            out.append([seed, *KINDS[kind][0](seed)])
        except Exception as ex:
            _W.clear()
            out.append([seed, None, [], [('error', [(type(ex).__name__, traceback.format_exc()[-390:].replace('\n', ' / '), '')])]])
    good = [q for q in out if not q[3]]
    if js and good:
        from emu_tests import run_js
        for q, got in zip(good, run_js([q[1] for q in good])):
            want = json.loads(json.dumps(q[2] if kind in FLAT else squeeze(q[2])))
            q[3] = js_part(kind, q[1], want, got)
    return [(seed, len(frames), bad) for seed, _c, frames, bad in out]


def js_part(kind, c, want, got):
    if len(got) != len(want):
        return [('js frames', [('n', len(want), len(got))])]
    if kind in FLAT:
        return [('js %d' % i, first(x, y)) for i, (x, y) in enumerate(zip(want, got)) if x != y][:1]
    bad = [('js %d' % (i - 1), first(x[0]['more'], y[0]['more'])) for i, (x, y) in enumerate(zip(want, got))
           if first(x[0]['more'], y[0]['more'])][:1]
    return [('js %s' % t, d) for t, d in T.js_diff(c, want, got)] + bad


def first(a, b, at=''):
    """[(where, a's, b's)]: the parts of two JSON values that differ."""
    if at.endswith('.fudgers'):
        import emu_script as ES
        return [('%s[%d]' % (at, i), d, '') for i, (x, y) in enumerate(zip(a, b)) for d in [ES.same_fudger(bytes.fromhex(x), bytes.fromhex(y))] if d]
    if isinstance(a, dict) and isinstance(b, dict):
        return [x for k in a for x in (first(a[k], b[k], '%s.%s' % (at, k)) if k in b else [(at + '.' + k, a[k], 'missing')])]
    if isinstance(a, list) and isinstance(b, list) and len(a) == len(b) and any(isinstance(x, (list, dict)) for x in a):
        return [x for i in range(len(a)) for x in first(a[i], b[i], '%s[%d]' % (at, i))]
    return [] if T.same(a, b) else [(at, a, b)]


def run_test(kind, args, Result, seed0=1):
    from concurrent.futures import ProcessPoolExecutor
    n = max(4, args.n // KINDS[kind][1])
    r = Result(kind)
    with ProcessPoolExecutor(JOBS) as ex:
        k = min(8, -(-n // JOBS))
        for seed, frames, bad in (q for l in ex.map(worker, [(kind, range(s, min(s + k, seed0 + n)), args.js)
                                                             for s in range(seed0, seed0 + n, k)]) for q in l):
            for _ in range(frames - (1 if bad else 0)):
                r.check(True, '')
            for t, d in bad:
                r.check(False, 'seed %d at %s\n%s' % (seed, t, '\n'.join('      ' + ' | '.join(str(y)[:400] for y in x) for x in d[:12])))
    r.notes.append('%d sessions' % n)
    return r


TESTS = {k: (lambda k: lambda args, Result, run_js: run_test(k, args, Result))(k) for k in KINDS}


if __name__ == '__main__':
    import argparse
    from emu_tests import Result
    ap = argparse.ArgumentParser()
    ap.add_argument('tests', nargs='*')
    ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--no-js', dest='js', action='store_false')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    if a.v:
        _c, _f, b = KINDS[a.tests[0]][0](a.seed0, True)
        print(b)
        sys.exit(1 if b else 0)
    ok = [run_test(t, a, Result, a.seed0).report() for t in a.tests or KINDS]
    sys.exit(0 if all(ok) else 1)
