#!/usr/bin/env python3
"""Random DoDefaultPhysics cases, run on the Python port (tools/toyphys.py) and on the original
AlpoSprite::DoDefaultPhysics 0x00523C50 under Unicorn (tools/emu.py).

Used by tools/emu_tests.py (group `toyphys`) and tools/gen_toyphys_fixtures.py (cases only).

A case is plain JSON: the sprite's physics fields, the other sprites, the ledges, the area
answers (horizon = base + ((l*3 + r) & 15), a constant GetBounceyAt), the g_ShlGlobals values,
the rand seed and the bool argument.  The result is the sprite's fields afterwards, the rect
passed to SetDrawRect (or None), the PlayFoleySound calls and the rand() state.
"""
import random
import struct

import toyphys as TP
from render_ballz import MsvcRand

DDP = 0x00523C50
D2P = 0x00523600
G_SHL = 0x00640A40
G_AREA = 0x00643AD0               # g_Oberon+0x10, the current area
G_CASE = 0x00643E2C
G_USER_GRAB = 0x00643204
G_CURSOR = 0x00643548
GET_INST_DATA = 0x00452B70
APPEND_HOST_LIST = 0x0048B340
SPRITE_SIZE = 0x3D00

# real exe functions put into the fake sprite vtable
SLOTS_REAL = {0x28: 0x0045D130, 0x30: 0x0045D170, 0x34: 0x0045D180, 0x18C: 0x00520730,
              0x1D8: 0x00520800, 0x220: 0x00520A50, 0x22C: 0x00520A60, 0x280: 0x00520CC0}

DOUBLES = ('s3BD8', 's3BE0', 's3BE8', 's3BF0', 's3BF8', 's3C00')
OFF = {'s3BD8': 0x3BD8, 's3BE0': 0x3BE0, 's3BE8': 0x3BE8, 's3BF0': 0x3BF0, 's3BF8': 0x3BF8,
       's3C00': 0x3C00, 's3C08': 0x3C08, 's3C18': 0x3C18, 's3C1C': 0x3C1C, 's3680': 0x3680,
       's3BA0': 0x3BA0, 's3BA1': 0x3BA1, 's3BA2': 0x3BA2, 's3663': 0x3663, 's3664': 0x3664,
       's3BB4': 0x3BB4}
BYTES = ('s3C1C', 's3BA0', 's3BA1', 's3BA2', 's3663', 's3664')


# ----------------------------------------------------------------------------- cases
def _rect_near(rng, x, y, spread, wmax=120):
    l = x + rng.randint(-spread, spread)
    t = y + rng.randint(-spread, spread)
    return [l, t, l + rng.randint(0, wmax), t + rng.randint(0, wmax)]


def gen_case(rng):
    pp = [0, 0, 1024, 768] if rng.random() < 0.7 else [rng.randint(-50, 50), rng.randint(-50, 50),
                                                         rng.randint(300, 1100), rng.randint(250, 900)]
    floor_base = rng.choice([0, rng.randint(100, 500)])
    x = rng.randint(pp[0] - 250, pp[2] + 250)
    y = rng.randint(pp[1] - 250, pp[3] + 250)
    if rng.random() < 0.5:                       # mostly near the floor line / on the floor
        y = floor_base + rng.randint(-80, 300)
        x = rng.randint(pp[0], pp[2])
    w, h = rng.choice([0, rng.randint(1, 120)]), rng.choice([0, rng.randint(1, 120)])
    rect = [x - w // 2, y - h, x - w // 2 + w, y]
    adj = [-1] * 37
    adj[0] = rng.choice([6, 6, 6, 4, 5])
    adj[10] = rng.choice([-1, rng.randint(0, 30)])
    adj[0x15] = rng.choice([-1, rng.randint(0, 120)])
    adj[0x16] = rng.choice([-1, rng.randint(-20, 60)])
    adj[0x1A] = rng.choice([-1, rng.randint(0, 110)])
    ledges = []
    for k in range(rng.choice([0, 0, 1, 2, 3])):
        lr = _rect_near(rng, x, y, 120, 200)
        ledges.append([100 + k, lr])
    v = {
        'adj': adj,
        's3BD8': rng.choice([0.0, rng.uniform(0, 3), rng.uniform(0, 40)]),
        's3BE0': rng.choice([rng.uniform(-3.5, 3.5), rng.uniform(-7, 7), 1.5707963267948966, 0.0]),
        's3BE8': rng.uniform(-1, 1), 's3BF0': rng.uniform(-1, 1),
        's3BF8': rng.choice([0.0, rng.uniform(-20, 60)]),
        's3C00': rng.choice([0.0, 1.0, -1.0]),
        's3C08': list(rect) if rng.random() < 0.4 else _rect_near(rng, x, y, 60),
        's3C18': rng.choice([0, 1, 1, 2, 3]),
        's3C1C': rng.random() < 0.3,
        's3C20': [list(rect) if rng.random() < 0.3 else _rect_near(rng, x, y, 40) for _ in range(5)],
        's367C': None, 's3680': [0, 0, 0, 0],
        's3BA0': rng.random() < 0.3, 's3BA1': rng.random() < 0.3, 's3BA2': rng.random() < 0.5,
        's3663': rng.random() < 0.8, 's3664': rng.random() < 0.3,
        's3BB4': [0, 0, 0, 0] if rng.random() < 0.8 else _rect_near(rng, x, y, 50),
        's3B98': rng.randint(-1, 5),
        'dropped': rng.random() < 0.25,
    }
    if ledges and rng.random() < 0.6:
        lid, lr = rng.choice(ledges)
        v['s367C'] = lid
        kind = rng.random()
        if kind < 0.3:
            v['s3680'] = list(lr)
        elif kind < 0.7:
            dx, dy = rng.randint(-15, 15), rng.randint(-15, 15)
            v['s3680'] = [lr[0] - dx, lr[1] - dy, lr[2] - dx, lr[3] - dy]
        else:
            v['s3680'] = _rect_near(rng, lr[0], lr[1], 10, 200)
    others = []
    for k in range(rng.choice([0, 1, 2, 3])):
        r = _rect_near(rng, x, y, 60, 150) if rng.random() < 0.7 else _rect_near(rng, x, y, 400)
        oadj = [-1] * 37
        oadj[0] = rng.choice([6, 6, 4, 5, 2])
        others.append({'rect': r, 'vars': {'adj': oadj, 's3BD8': rng.choice([0.0, 0.5, 3.0]),
                                           's3B98': rng.randint(-1, 5)}})
    mode = rng.random()
    if mode < 0.08:                              # state 1 at rest on the floor, on top of a sprite
        v.update({'s3C18': 1, 's3BD8': rng.choice([0.0, 0.5]), 's3BE8': 0.0, 's3BF0': 0.0,
                  's367C': None, 's3680': [0, 0, 0, 0], 'dropped': False, 's3B98': 5})
        rect = [x, floor_base + 40, x + 30, floor_base + 70]
        oadj = [-1] * 37
        oadj[0] = 6
        others.insert(0, {'rect': [x - 10, rect[1] - 20, x + 50, rect[3] + rng.randint(5, 40)],
                          'vars': {'adj': oadj, 's3BD8': 0.0, 's3B98': 0}})
    elif mode < 0.16:                            # state 1 at rest in the air, ledge bottom = rect.b
        v.update({'s3C18': 1, 's3BD8': 0.0, 's3BE8': 0.0, 's3BF0': 0.0,
                  's367C': None, 's3680': [0, 0, 0, 0], 'dropped': False})
        rect = [x, floor_base - 100, x + 30, floor_base - 60]
        ledges.append([200, [x - 40, rect[3] - rng.randint(0, 20), x + 80, rect[3] + rng.choice([0, 0, 1])]])
    elif mode < 0.24:                            # thrown down onto a thin ledge
        v.update({'s3C18': rng.choice([0, 3]), 's3BD8': rng.uniform(1, 20), 's3BE0': rng.uniform(0.3, 2.8),
                  's3663': True, 's367C': None, 's3680': [0, 0, 0, 0], 'dropped': False,
                  's3C00': 0.0, 's3BF8': 0.0})
        rect = [x, floor_base - 200, x + 30, floor_base - 160]
        v['s3C08'] = list(rect)
        ly = rect[3] + rng.randint(-3, 25)
        ledges.insert(0, [300, [x - 40, ly, x + 80, ly + rng.randint(-2, 8)]])
    mouse = [rng.randint(-40, 40) for _ in range(4)] if rng.random() < 0.6 else [0, 0, 0, 0]
    mouse2 = [rng.randint(-40, 40) for _ in range(4)] if rng.random() < 0.6 else [0, 0, 0, 0]
    plain = mode < 0.08                          # no case/grab/cursor involvement
    if plain:
        adj[0] = 6
    return {
        'rect': rect, 'vars': v, 'others': others, 'ledges': ledges,
        'case': 'none' if plain else rng.choice(['none'] * 6 + ['self', 'other']),
        'user_grab': None if plain else rng.choice([None] * 4 + [0, 1]),
        'cursor': None if plain else rng.choice([None] * 4 + [0]),
        'playpen': pp, 'taskbar': rng.random() < 0.2,
        'mouse': mouse, 'mouse2': mouse2,
        'gravity': rng.choice([100, rng.randint(0, 200)]),
        'horizon': floor_base, 'bouncey': rng.choice([0.0, 1.0, rng.uniform(0.2, 1.5)]),
        'seed': rng.randint(0, 0xFFFFFFFF), 'param': rng.random() < 0.15,
    }


# ----------------------------------------------------------------------------- Python side
class CaseServices(TP.Services):
    def __init__(self, c, me, others):
        super().__init__(MsvcRand(c['seed']), c['playpen'])
        self.c = c
        self.taskbar = c['taskbar']
        self.mouse = tuple(c['mouse'])
        self.mouse2 = tuple(c['mouse2'])
        self.gravity = c['gravity']
        self.ledge_list = [(lid, list(r)) for lid, r in c['ledges']]
        self.others = [me] + others
        self.case = me if c['case'] == 'self' else (others[0] if c['case'] == 'other' and others else None)
        self.user_grab = others[c['user_grab']] if c['user_grab'] is not None and c['user_grab'] < len(others) else None
        self.cursor = others[c['cursor']] if c['cursor'] is not None and c['cursor'] < len(others) else None
        self.draw_rect = None

    def horizon(self, l, r):
        return TP.s32(self.c['horizon'] + ((l * 3 + r) & 15))

    def bouncey(self, x, y, d):
        return self.c['bouncey']

    def foley(self, p, a, b):
        self.log.append([a, b])

    def set_draw_rect(self, p, r):
        self.draw_rect = list(r)
        p['rect'] = list(r)
        p['vars']['s3BB4'] = [0, 0, 0, 0]


def clone(c):
    import json
    return json.loads(json.dumps(c))


def py_run(c):
    c = clone(c)
    me = {'rect': list(c['rect']), 'vars': c['vars']}
    others = [{'rect': o['rect'], 'vars': o['vars']} for o in c['others']]
    svc = CaseServices(c, me, others)
    TP.do_default_physics(me, svc, c['param'])
    return result_of(me, svc.draw_rect, svc.log, svc.rng.s)


def py_run_2d(c):
    """Do2DPhysics on the same case format (only rect, adj[10], speed, angle, fractions, dropped
    and the playpen matter)."""
    c = clone(c)
    me = {'rect': list(c['rect']), 'vars': c['vars']}
    svc = CaseServices(c, me, [])
    TP.do_2d_physics(me, svc)
    return result_of(me, svc.draw_rect, svc.log, svc.rng.s)


def py_run_seq(c):
    """c['ticks'] consecutive calls on the same sprite and rand stream; the bool argument only on
    the first, 'dropped' cleared after it (a fixture convention, not the game's)."""
    c = clone(c)
    me = {'rect': list(c['rect']), 'vars': c['vars']}
    others = [{'rect': o['rect'], 'vars': o['vars']} for o in c['others']]
    svc = CaseServices(c, me, others)
    out = []
    for i in range(c['ticks']):
        svc.draw_rect = None
        svc.log = []
        TP.do_default_physics(me, svc, c['param'] if i == 0 else False)
        me['vars']['dropped'] = False
        out.append(result_of(me, svc.draw_rect, svc.log, svc.rng.s))
    return out


def result_of(me, draw_rect, foley, rng_state):
    v = me['vars']
    out = {'rect': list(me['rect']), 'setDrawRect': draw_rect, 'foley': foley, 'rng': rng_state}
    for k in DOUBLES:
        out[k] = v[k]
    for k in ('s3C08', 's3680', 's3BB4'):
        out[k] = list(v[k])
    out['s3C18'] = v['s3C18']
    for k in BYTES:
        out[k] = bool(v[k])
    out['s3C20'] = [list(h) for h in v['s3C20']]
    out['s367C'] = v['s367C']
    return out


# ----------------------------------------------------------------------------- emulator side
class EmuHarness:
    def __init__(self, e):
        self.e = e
        self.cur = None
        e.call(0x0046C440)                     # g_MathPi etc. (static init, again for safety)
        self.vt = e.alloc(0x300)
        for slot, fn in SLOTS_REAL.items():
            e.w32(self.vt + slot, fn)
        self.vt_entry = e.alloc(0x20)         # XTSmartPtr<Ledge> vtable: slot 8 = dtor no-op
        e.w32(self.vt_entry + 8, e.stub(lambda em, a: 0, 1, 'thiscall'))
        e.w32(self.vt + 0x2C, e.stub(self._set_draw_rect, 1, 'thiscall'))
        e.w32(self.vt + 0x1B8, e.stub(self._is_before, 2, 'thiscall'))
        e.w32(self.vt + 0x2AC, e.stub(self._foley, 2, 'thiscall'))
        self.area_vt = e.alloc(0x200)
        e.w32(self.area_vt + 0x70, e.stub(self._horizon, 2, 'thiscall'))
        e.w32(self.area_vt + 0x50, e.stub(self._ledge_list, 3, 'thiscall'))
        e.w32(self.area_vt + 0xA4, 0x00527C50)
        self.bouncey_va = e.alloc(16)
        code = e.alloc(16)                      # fld qword [bouncey]; ret 0xC
        e.write(code, b'\xdd\x05' + struct.pack('<I', self.bouncey_va) + b'\xc2\x0c\x00')
        e.w32(self.area_vt + 0x7C, code)
        self.area = e.alloc(0x100)
        e.w32(self.area, self.area_vt)
        e.w32(G_AREA, self.area)
        self.shl = e.alloc(0x400)
        e.w32(G_SHL, self.shl)
        # patch CDataFile::GetInstData and the host-list gatherer with jumps to stubs
        self._jmp(GET_INST_DATA, e.stub(self._inst_data, 5, 'thiscall'))
        self._jmp(APPEND_HOST_LIST, e.stub(self._host_list, 5, 'cdecl'))
        self.mark = e.heap_mark()

    def _jmp(self, at, to):
        self.e.write(at, b'\xe9' + struct.pack('<i', to - (at + 5)))

    # stubs ------------------------------------------------------------------
    def _set_draw_rect(self, e, a):
        r = e.s32s(a[0], 4)
        self.cur['draw_rect'] = r
        me = self.cur['me']
        for i in range(4):
            e.w32(me + 0x140 + 4 * i, r[i])
            e.w32(me + 0x3BB4 + 4 * i, 0)
        return me + 0x140

    def _is_before(self, e, a):
        this = e.reg('ecx')
        return 1 if e.s32(this + 0x3B98) > e.s32(a[0] + 0x3B98) else 0

    def _foley(self, e, a):
        self.cur['foley'].append([TP.s32(a[0]), TP.s32(a[1])])
        return 0

    def _horizon(self, e, a):
        return TP.s32(self.cur['c']['horizon'] + ((TP.s32(a[0]) * 3 + TP.s32(a[1])) & 15))

    def _ledge_list(self, e, a):
        vec = a[0]
        data, cnt = e.u32(vec), e.u32(vec + 4)
        ents = self.cur['ledge_objs']
        nd = e.alloc(16 * (cnt + len(ents)) + 16)
        if cnt:
            e.write(nd, e.read(data, 16 * cnt))
        for k, obj in enumerate(ents):
            p = nd + 16 * (cnt + k)
            e.w32(p, self.vt_entry)
            e.w32(p + 4, p)
            e.w32(p + 8, p)
            e.w32(p + 12, obj)
        e.w32(vec, nd)
        e.w32(vec + 4, cnt + len(ents))
        e.w32(vec + 8, cnt + len(ents) + 1)
        return 0

    def _inst_data(self, e, a):
        e.w32(a[1], self.cur['c']['gravity'])
        return 1

    def _host_list(self, e, a):
        vec = a[1]
        sp = self.cur['host']
        d = e.alloc(4 * len(sp) + 4)
        for k, s in enumerate(sp):
            e.w32(d + 4 * k, s)
        e.w32(vec, d)
        e.w32(vec + 4, len(sp))
        e.w32(vec + 8, len(sp))
        return 0

    # sprites ---------------------------------------------------------------
    def _sprite(self, rect, v):
        e = self.e
        s = e.alloc(SPRITE_SIZE)
        e.w32(s, self.vt)
        for i in range(4):
            e.w32(s + 0x140 + 4 * i, rect[i])
        for i, x in enumerate(v['adj']):
            e.w32(s + 0x3AC8 + 4 * i, x)
        e.w32(s + 0x3B98, v.get('s3B98', -1))
        e.wf64(s + 0x3BD8, v.get('s3BD8', 0.0))
        return s

    def run(self, c, fn=DDP):
        e = self.e
        e.heap_release(self.mark)
        v = c['vars']
        self.cur = {'c': c, 'draw_rect': None, 'foley': []}
        me = self._sprite(c['rect'], v)
        self.cur['me'] = me
        for k in DOUBLES:
            e.wf64(me + OFF[k], v[k])
        for k in ('s3C08', 's3680', 's3BB4'):
            for i in range(4):
                e.w32(me + OFF[k] + 4 * i, v[k][i])
        e.w32(me + 0x3C18, v['s3C18'])
        for k in BYTES:
            e.w8(me + OFF[k], 1 if v[k] else 0)
        hist = e.alloc(16 * 5)
        for j, h in enumerate(v['s3C20']):
            for i in range(4):
                e.w32(hist + 16 * j + 4 * i, h[i])
        e.w32(me + 0x3C20, hist)
        e.w32(me + 0x3C24, 5)
        e.w32(me + 0x3C28, 5)
        e.w32(me + 0x3C40, 0)
        e.w32(me + 0x3C50, 1 if v['dropped'] else 0)
        ledge_objs, by_id = [], {}
        for lid, lr in c['ledges']:
            o = e.alloc(0x30)
            for i in range(4):
                e.w32(o + 0xC + 4 * i, lr[i])
            ledge_objs.append(o)
            by_id[lid] = o
        self.cur['ledge_objs'] = ledge_objs
        self.cur['ledge_ids'] = {o: lid for lid, o in by_id.items()}
        e.w32(me + 0x367C, by_id[v['s367C']] if v['s367C'] is not None else 0)
        others = [self._sprite(o['rect'], o['vars']) for o in c['others']]
        self.cur['host'] = [me] + others
        case = me if c['case'] == 'self' else (others[0] if c['case'] == 'other' and others else 0)
        e.w32(G_CASE, case)
        ug = c['user_grab']
        e.w32(G_USER_GRAB, others[ug] if ug is not None and ug < len(others) else 0)
        cu = c['cursor']
        e.w32(G_CURSOR, others[cu] if cu is not None and cu < len(others) else 0)
        for i in range(4):
            e.w32(self.shl + 0x2AC + 4 * i, c['playpen'][i])
            e.w32(self.shl + 0x2F8 + 4 * i, c['mouse'][i])
            e.w32(self.shl + 0x308 + 4 * i, c['mouse2'][i])
        e.w8(self.shl + 0x385, 1 if c['taskbar'] else 0)
        e.wf64(self.bouncey_va, c['bouncey'])
        e.holdrand = c['seed'] & 0xFFFFFFFF
        if fn == DDP:
            e.call(DDP, 1 if c['param'] else 0, this=me, max_insns=5_000_000)
        else:
            e.call(fn, this=me, max_insns=1_000_000)
        out = {'rect': e.s32s(me + 0x140, 4), 'setDrawRect': self.cur['draw_rect'],
               'foley': self.cur['foley'], 'rng': e.holdrand}
        for k in DOUBLES:
            out[k] = e.f64(me + OFF[k])
        for k in ('s3C08', 's3680', 's3BB4'):
            out[k] = e.s32s(me + OFF[k], 4)
        out['s3C18'] = e.s32(me + 0x3C18)
        for k in BYTES:
            out[k] = e.u8(me + OFF[k]) != 0
        hp = e.u32(me + 0x3C20)
        out['s3C20'] = [e.s32s(hp + 16 * j, 4) for j in range(5)]
        lp = e.u32(me + 0x367C)
        out['s367C'] = self.cur['ledge_ids'].get(lp, None if lp == 0 else 'ptr%08X' % lp)
        return out


def emu_run_seq(h, c):
    """py_run_seq on the emulator: each tick's result fed back as the next tick's case."""
    c = clone(c)
    out = []
    for i in range(c['ticks']):
        if i:
            c['param'] = False
            c['vars']['dropped'] = False
        want = h.run(c)
        out.append(want)
        c['rect'] = list(want['rect'])
        c['seed'] = want['rng']
        for k, x in want.items():
            if k in c['vars']:
                c['vars'][k] = x
    return out


def same(a, b):
    if isinstance(a, float) and isinstance(b, float):
        return a == b or (a != a and b != b)
    return a == b


def diff(a, b):
    return [k for k in a if not same(a[k], b.get(k))]


def ulp_diff(a, b):
    """diff() with doubles within 1e-12 relative counted as equal: Unicorn runs the x87 fsin / fcos /
    fpatan through the host CRT libm, toyphys.py through tools/x87.py, last-bit apart."""
    return [k for k in diff(a, b)
            if not (isinstance(a[k], float) and isinstance(b.get(k), float)
                    and abs(a[k] - b[k]) <= 1e-12 * max(1.0, abs(a[k])))]


def run(n, seed=1, verbose=False, e=None):
    from emu import Emu
    e = e or Emu()
    h = EmuHarness(e)
    rng = random.Random(seed)
    bad, stats = [], {}
    for i in range(n):
        c = gen_case(rng)
        want = h.run(c)
        got = py_run(c)
        st = (c['vars']['s3C18'], want['s3C18'])
        stats[st] = stats.get(st, 0) + 1
        d = ulp_diff(want, got)
        if d:
            bad.append({'i': i, 'keys': d, 'emu': {k: want[k] for k in d}, 'py': {k: got[k] for k in d}})
    return {'n': n, 'bad': bad, 'stats': stats, 'harness': h}
