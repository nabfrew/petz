"""standins test of tools/emu_tests.py: the methods the port once answered with a constant, the original's
code under Unicorn against both ports (tools/emu_standins.mjs is the JS side).

    python tools/emu_tests.py standins --n 100

Every virtual call is a stub answering from the case, every effect a line of a log; draws are the CRT's rand()."""
import json
import os
import random
import subprocess
from types import SimpleNamespace as NS

from emu import Emu
from image import ROOT

AREA, SHL, CASE, CURSOR, ALPO_CAST = 0x00643AD0, 0x00640A40, 0x00643E2C, 0x00643548, 0x00584FA2
HOLDING, COLLECT, AIM, UUID_EQUAL = 0x005267C0, 0x0048B340, 0x00444020, 0x00597434
KINDS = ('tired', 'strong', 'puthole', 'nearhole', 'miceout', 'snooty', 'child')


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


class World:
    def __init__(self):
        self.e = e = Emu()
        self.log = []
        self.c = None
        th = 'thiscall'
        self.zero = e.stub(lambda e, a: 0, 0, th)
        self.pet, self.sprite, self.host, self.point = (e.alloc(0x5000) for _ in range(4))
        self.shl, self.area, self.tmp = e.alloc(0x400), e.alloc(16), e.alloc(64)
        c = lambda k, n=0: e.stub(lambda e, a: int(self.c[k]), n, th)  # noqa: E731
        log = lambda k, n: e.stub(lambda e, a: self.log.append([k] + [s32(x) for x in a]) or 0, n, th)  # noqa: E731
        self.vt(self.pet, {0x414: e.stub(self.trait, 3, th), 0x2BC: e.stub(self.percent, 1, th), 0x354: c('here'),
                           0x350: c('minimized'), 0x18C: c('me2', 1), 0x678: log('eyetrack', 1), 0x3D4: log('eyestired', 0)})
        self.vt(self.sprite, {0x1C: c('mouse'), 0x18C: c('adj2', 1), 0x218: c('grab'), 0x268: c('flying'), 0x264: c('rooted'),
                              0x28: e.stub(lambda e, a: self.sprite + 0x4000, 0, th)})
        self.vt(self.host, {0x10: e.stub(lambda e, a: 1, 0, th)})                  # a pet holding the sprite
        self.vt(self.point, {0x34: e.stub(self.get_point, 1, th), 0x38: e.stub(self.set_point, 3, th)})
        self.vt(self.area, {0x54: e.stub(lambda e, a: self.lairs, 0, th),
                            0x6C: e.stub(lambda e, a: self.log.append(['horizon', s32(e.u32(a[0])), s32(e.u32(a[0] + 4))]) or self.c['horizon'], 1, th)})
        self.lairs = e.alloc(16)
        self.boxes = [e.alloc(0x200) for _ in range(3)]
        for b in self.boxes:
            self.vt(b, {0x28: e.stub(lambda e, a, b=b: b + 0x100, 0, th)})
        sm = {8: e.stub(lambda e, a: int(self.c['state']), 0, th)}
        self.vt(self.sprite + 0x3D08, sm)
        self.bio = e.alloc(0x100)
        self.w74 = e.alloc(0x1000)
        e.w32(self.w74 + 0x9B0, self.bio)
        for i in range(3):
            self.vt(self.bio + 0x2C * i, {0x18: e.stub(lambda e, a, i=i: self.log.append(['down', i, s32(a[0])]) or 0, 1, th)})
        self.jump(HOLDING, e.stub(lambda e, a: self.host if self.c['held'] else 0))
        self.jump(ALPO_CAST, e.stub(lambda e, a: a[0], 5))
        self.jump(COLLECT, e.stub(self.collect, 5))
        self.jump(AIM, e.stub(lambda e, a: self.log.append(['aim', self.off(), s32(a[0])]) or 0, 1, th))
        e.w32(UUID_EQUAL, e.stub(lambda e, a: int(e.read(a[0], 16) == e.read(a[1], 16)), 3, 'stdcall'))
        e.w32(AREA, self.area)
        e.w32(SHL, self.shl)

    def vt(self, o, slots):
        t = self.e.alloc(0xA00)
        for i in range(0, 0xA00, 4):
            self.e.w32(t + i, self.zero)
        for k, v in slots.items():
            self.e.w32(t + k, v)
        self.e.w32(o, t)

    def jump(self, va, to):
        self.e.write(va, b'\xB8' + to.to_bytes(4, 'little') + b'\xFF\xE0')

    def off(self):
        return self.e.reg('ecx') - self.pet

    def trait(self, e, a):
        self.log.append(['trait'] + [s32(x) for x in a])
        return self.c['trait']

    def percent(self, e, a):
        self.log.append(['pct', s32(a[0])])
        e.holdrand = (e.holdrand * 214013 + 2531011) & 0xFFFFFFFF
        return int(((e.holdrand >> 16 & 0x7FFF) >> 2) % 100 < s32(a[0]))

    def get_point(self, e, a):
        for i in (0, 1):
            e.w32(a[0] + 4 * i, self.c['pt'][i])
        return a[0]

    def set_point(self, e, a):
        self.log.append(['place', s32(a[1]), s32(a[2])])
        return a[0]

    def collect(self, e, a):
        for i, st in enumerate(self.c['states']):
            m = e.alloc(0x3D20)
            e.w32(m + 0x3D0C, st)
            e.w32(e.u32(a[1]) + 4 * i, m)
        return len(self.c['states'])

    def run(self, c):
        e, k = self.e, c['fn']
        self.c, self.log = dict(here=0, minimized=0, me2=0, held=0, pt=[0, 0]) | c, []
        e.holdrand = c['seed']
        for i, v in enumerate(c.get('playpen', [0] * 4)):
            e.w32(self.shl + 0x2AC + 4 * i, v)
        e.w8(self.shl + 0x2B, c.get('ss', 0))
        e.w32(self.pet + 0x4AF0, self.point)
        e.w32(self.pet + 0x3E08, c.get('width', 0))
        e.w32(self.pet + 0x3DE8, 0x1234)
        e.w32(self.pet + 0x4B74, self.w74)
        mark = e.heap_mark()
        out = None
        if k == 'tired':
            e.call(0x0051A830, c['a'], c['c'], this=self.pet)
        elif k == 'strong':
            h = {'none': 0, 'case': self.host, 'box': self.host}[c['host']]
            e.w32(CASE, self.host if c['host'] == 'case' else 0x7777)
            e.w32(self.sprite + 0x3B68, h)
            e.w32(self.host + 0x353C, c['eopen'])
            e.w8(self.sprite + 0x3C74, c['out'])
            out = e.call(0x0052EF40, self.sprite, this=self.pet) & 0xFF
        elif k == 'puthole':
            e.w32(self.lairs, e.alloc_words(self.boxes))
            e.w32(self.lairs + 4, len(c['lairs']))
            for b, r in zip(self.boxes, c['lairs']):
                for i, v in enumerate(r):
                    e.w32(b + 0x100 + 4 * i, v)
            out = e.call(0x0051CAF0, this=self.pet) & 0xFF
        elif k == 'nearhole':
            ok = e.call(0x0051CBD0, self.tmp, this=self.pet) & 0xFF
            out = [e.s32(self.tmp), e.s32(self.tmp + 4)] if ok else None
        elif k == 'miceout':
            out = e.call(0x0051CC80, c['flag'], this=self.pet) & 0xFF
        elif k == 'snooty':
            e.call(0x00490E70, this=self.pet)
        elif k == 'child':
            w = [e.alloc(0x5BC00) for _ in range(2)]
            anc = [e.alloc(0x40) for _ in range(4)]
            for i, g in enumerate(c['parents']):
                if g is not None:
                    e.write(anc[1 + i] + 0x1C, bytes([g] * 16))
                    e.w32(anc[0] + 4 * i, anc[1 + i])
                else:
                    e.w32(anc[0] + 4 * i, 0)
            e.write(anc[3] + 0x1C, bytes([c['guid']] * 16))
            e.w32(w[0] + 0x5BBA4, anc[0])
            e.w32(w[1] + 0x5BBA4, anc[3])
            e.w8(w[1] + 0x5BBA0, c['female'])
            e.w32(self.pet + 0x4B74, w[0])
            e.w32(self.sprite + 0x4B74, w[1])
            out = e.call(0x0051C9A0, self.sprite, this=self.pet) & 0xFF
        e.heap_release(mark)
        return [out, self.log, e.holdrand]


# ------------------------------------------------------------------------------------ the Python port
def port(c):
    import sceneanim  # noqa: F401  (first: the toy modules import each other in a circle)
    import goalsocial
    import goalsolo2
    import locomote
    import spritesearch as SS
    from render_ballz import MsvcRand
    k, log = c['fn'], []
    rng = MsvcRand(c['seed'])
    say = lambda *a: log.append(list(a))  # noqa: E731
    b = NS(rng=rng, pet=NS(run=NS(playpen=c.get('playpen'), area=[], case=None, crib=[], beh={})))
    out = None
    if k == 'tired':
        real = locomote.GM.percent_chance

        def pct(p, n):
            say('pct', n)
            return real(p, n)
        locomote.GM.percent_chance = pct
        b.map_trait_to_range = lambda *a: say('trait', *a) or c['trait']
        b.bio = [NS(decrement=lambda n, i=i: say('down', i, n)) for i in range(3)]
        try:
            locomote.LocomoteMixin.pet_gets_tired_and_hungry(b, c['a'], c['c'])
        finally:
            locomote.GM.percent_chance = real
    elif k == 'strong':
        out = _strong(SS, b, c)
    elif k == 'puthole':
        import mice
        real = mice.lair_list
        mice.lair_list = lambda run: [{'rect': r} for r in c['lairs']]
        b.shl = NS(f2B=c['ss'])
        b.f4AF0 = NS(place=lambda x, y: say('place', x, y))
        b.area_horizon_at = lambda x, y: say('horizon', x, y) or c['horizon']
        try:
            out = int(goalsolo2.SoloTwoMixin.put_utility_at_mouse_hole(b))
        finally:
            mice.lair_list = real
    elif k == 'nearhole':
        b.f4AF0, b.f3E08 = None, c['width']
        b.draw_point = lambda sp: c['pt']
        p = goalsolo2.SoloTwoMixin.get_point_near_mouse_hole(b)
        out = None if p is None else list(p)
    elif k == 'miceout':
        b.mice_in_area = lambda: c['states']
        b.sprite_state = lambda m: m
        out = int(goalsolo2.SoloTwoMixin.are_any_mice_out(b, bool(c['flag'])))
    elif k == 'snooty':
        b.f3DE8 = 0x1234
        b.eye_track_sprite1 = lambda sp, null=False: say('eyetrack', sp)
        b.ev = lambda what, i, v: say('aim', i, v)
        b.eyes = lambda p: say('eyes' + p)
        locomote.LocomoteMixin.snooty_nose(b)
    elif k == 'child':
        o = NS(petzinfo=NS(saved={'ancestry': {'guid': bytes([c['guid']] * 16)}}, f5BBA0=c['female']))
        g = [None if x is None else {'guid': bytes([x] * 16)} for x in c['parents']]
        b.sprite = 'me'
        b._other = lambda sp: o
        b._parent = lambda sp, i: g[i]
        out = int(goalsocial.SocialMixin.am_i_your_child(b, 'o'))
    return [out, log, rng.s]


def _strong(SS, b, c):
    """The same world of scene dicts tools/emu_standins.mjs builds."""
    adj = [0] * 40
    adj[2] = c['adj2']
    v = {'adj': adj, 'f3667': bool(c['grab']), 's3C74': c['out'], 'rooted': bool(c['rooted'])}
    sp = {'id': 't', 'toy': 'Bone', 'vars': v}
    b.pet.run.beh['t'] = NS(non_grabbable_flying=bool(c['flying']))
    if c['mouse']:
        sp['mouse'] = True
        v['mouse_state'] = c['state']
    run = b.pet.run
    box = {'id': 'box', 'toy': 'Box', 'vars': {'hosted': [sp], 'eopen': c['eopen'], 'adj': [0] * 40}}
    if c['host'] != 'none':
        run.area.append(box)
        if c['host'] == 'case':
            run.case = NS(s=box, size=0 if c['minimized'] else 1, in_area=lambda: bool(c['here']))
    if c['held']:
        run.area.append({'id': 'p', 'pet': NS(brain=None), 'vars': {}})
    real = SS.get_sprite_holding_this
    SS.get_sprite_holding_this = lambda b, sp: run.area[-1] if c['held'] else None
    b.sprite = b.pet.s = {'id': 'me', 'toy': 'x', 'vars': {'adj': [0, 0, c['me2']] + [0] * 37}}
    try:
        return int(SS.is_sprite_in_strong_container(b, sp))
    finally:
        SS.get_sprite_holding_this = real


# ------------------------------------------------------------------------------------ the cases
def case(rng, fn):
    R, C = rng.randint, rng.choice
    c = {'fn': fn, 'seed': R(0, 0x7FFFFFFF)}
    if fn == 'tired':
        c.update(a=R(0, 5), c=C([0, 1, 2, 5]), trait=C([0, 5, 10, 50, 100]))
    elif fn == 'strong':
        c.update(mouse=int(R(0, 9) == 0), state=R(0, 3), adj2=C([10, 0, 5]), out=R(0, 1), grab=int(R(0, 4) > 0), flying=R(0, 1),
                 rooted=int(R(0, 5) == 0), host=C(['none', 'box', 'case']), eopen=R(0, 3), here=R(0, 1), minimized=R(0, 1),
                 me2=C([0, 0, 0x10]), held=int(R(0, 7) == 0))
        c['minimized'] &= c['here']                                  # IsShelfMinimized0 asks IsShelfHere0 itself
    elif fn == 'puthole':
        x = lambda: R(-200, 1200)  # noqa: E731
        c.update(lairs=[[x(), x(), x(), x()] for _ in range(R(0, 3))], horizon=R(-50, 900), ss=int(R(0, 7) == 0), playpen=[0, 0, 1024, 768])
    elif fn == 'nearhole':
        c.update(pt=[R(-100, 1100), R(-100, 900)], width=C([60, 100, 130, 200, 400]), playpen=[R(-50, 50), 0, R(300, 1024), 768])
    elif fn == 'miceout':
        c.update(states=[C([1, 1, 1, 2, 0, 5]) for _ in range(R(0, 5))], flag=R(0, 1))
    elif fn == 'child':
        g = lambda: C([None, 1, 2])  # noqa: E731
        c.update(parents=[g(), g()], guid=R(1, 2), female=R(0, 1))
    return c


def test_standins(args, Result, run_js):
    r = Result('stand-ins replaced')
    rng = random.Random(5)
    cases = [case(rng, fn) for fn in KINDS for _ in range(1 if fn == 'snooty' else args.n)]
    js = None
    if args.js:
        p = subprocess.run(['node', os.path.join(ROOT, 'tools', 'emu_standins.mjs')], input=json.dumps(cases), capture_output=True,
                           text=True, encoding='utf-8', cwd=ROOT)
        if p.returncode:
            raise RuntimeError('node failed: ' + p.stderr[-2000:])
        js = json.loads(p.stdout)
    w = World()
    for i, c in enumerate(cases):
        want = json.loads(json.dumps(w.run(c)))
        got = json.loads(json.dumps(port(c)))
        r.check(got == want, 'py %s: emu %s port %s' % (c, want, got))
        if js is not None:
            want[1] = [x for x in want[1] if x[0] != 'pct']     # percentChance is a function there: its draws still count
            r.check(js[i] == want, 'JS %s: emu %s port %s' % (c, want, js[i]))
    return r


TESTS = {'standins': test_standins}
