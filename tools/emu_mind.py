"""What a pet remembers and feels, the original's code against the port's (test `mindbody` of
tools/emu_tests.py): random sequences of calls on real objects in the emulator's memory, the whole object
compared after every call.

  bio         XBrain 0x00430EE0..0x00431140: the biorhythms' values and clocks (types 0..5)
  matrix      Personality / AssociationMatrix: ReinforceAssociation, LearnByReinforcement, LearnAboutSprite,
              RelaxAssociations, DoIKnowOfSprite, both GetAssociation, DeleteSpriteKey, affinities
  traits      MapTraitToRange 0x00531A50, GetTraitValue2 0x00531BB0
  emotions    EmotionManager 0x0049B1D0..0x0049B700 (DispatchEmotions and the pet's state from the case)
  clock       PetSprite::HandleBiorhythms 0x004BB870 and LoadPetBiorhythms 0x0051AB40, whole ticks on nine real
              XBrains, attitudes and matrix; the pet's methods they call are traps
  events      PetSprite::PushEvent 0x0049BD30 / EventList::PushEvent 0x0049BC20

The registered goals are a table of the port's class words (read from the 109 constructors) with a random
byte +0x16; sprites are fakes with a class id, a GUID and a session id.

    python tools/emu_mind.py [--n N] [--no-js] [group ...]
"""
from emu import Emu, EmuError
import random
import struct
from collections import Counter

BASE, OBJ = 0x64000000, 0x5000
SP = ['me', 'pet2', 'pet3', 'toy1', 'toy2', 'toy3', 'cursor', 'empty']
PETS = ('me', 'pet2', 'pet3')
CLS = {'me': 7, 'pet2': 7, 'pet3': 9, 'toy1': 300, 'toy2': 300, 'toy3': 301, 'cursor': 100, 'empty': 0xD3}       # (Sprite_Util::GetClassID 0x00566F90)
NG = 109


def ident(n):
    return '0|-1' if n == 'none' else ('g%s|%d' % (n, CLS[n]) if n in PETS else '0|%d' % CLS[n])


def norm(x):
    """The port has one value for NULL and g_EmptySprite (petsensors.EMPTY)."""
    return 'none' if x == 'empty' else [norm(y) for y in x] if isinstance(x, list) else x


def s32(v):
    return v - (1 << 32) if v & 0x80000000 else v


# ------------------------------------------------------------------------------------------------ cases

def edge(rng, lo, hi):
    return rng.choice((lo, hi, lo + 1, hi - 1, 0)) if rng.random() < 0.3 else rng.randint(lo, hi)


def make(group, rng):
    who = lambda *extra: rng.choice(SP + list(extra))           # noqa: E731
    c = {'group': group, 'time': rng.choice((0, 17, rng.getrandbits(20), rng.getrandbits(32))), 'ops': []}
    ops = c['ops']
    if group == 'emotions':                                # NULL sprites: the port has none (petsensors._is_null)
        who = lambda *extra: rng.choice(SP)                    # noqa: E731
    if group == 'bio':
        t = rng.randint(0, 5)
        ops += [['type', t], ['per', max(1, edge(rng, 1, 4000))], ['wt', max(1, edge(rng, 1, 99))], ['cen', edge(rng, -5, 110)], ['rate', edge(rng, 0, 600)]]
        for _ in range(rng.randint(4, 16)):
            k = rng.choice(('set', 'inc', 'dec', 'update', 'update', 'update', 'tick', 'tick', 'cen', 'wt'))
            ops.append([k, {'set': edge(rng, -10, 110), 'inc': edge(rng, -3, 60), 'dec': edge(rng, -3, 60), 'cen': edge(rng, -5, 110),
                            'wt': max(1, edge(rng, 1, 99)), 'tick': rng.choice((0, 17, 1000, rng.getrandbits(18)))}.get(k, 0)])
    elif group == 'matrix':
        c['f16'] = [int(rng.random() < 0.7) for _ in range(NG)]
        c['strict'] = edge(rng, 0, 100)                       # goal attitude 10
        c['t0'] = rng.randint(1000, 5000)
        goals = [-1] + [rng.randrange(NG) for _ in range(rng.randint(1, 4))]
        now = c['t0']
        for _ in range(rng.randint(3, 30)):
            k = rng.choice(('rein', 'rein', 'rein', 'lbr', 'lbr', 'learn', 'relax', 'know', 'sprite', 'goal', 'goal', 'del', 'aset', 'aget', 'atemp', 'areset'))
            now += rng.choice((0, 1, 30, 109, 110, 111, 200))
            if k == 'rein':
                a = [rng.choice(goals), who('none'), who('none'), rng.randint(0, 1), rng.randint(0, 1)]
            elif k == 'lbr':
                a = [rng.choice(goals), who('none'), who('none'), rng.randint(0, 1), rng.randint(0, 1), 0, rng.choice(SP[:-1] + ['none', 'none']), who('none')]
            elif k == 'goal':
                a = [rng.choice(goals), who('none', 'none')]
            elif k == 'relax':
                a = []
            elif k in ('aset', 'atemp', 'areset', 'aget'):
                a = [rng.choice(PETS), rng.randint(0, 6), rng.randint(0, 100)]
            else:
                a = [rng.choice([s for s in SP] + (['none'] if k in ('learn', 'know') else []))]
            ops.append([k, now, *a])
    elif group == 'traits':
        c['att'] = [[edge(rng, 0, 100), rng.randint(0, 40)] for _ in range(22)]
        for _ in range(12):
            ops.append([rng.choice(('map', 'map', 'val')), rng.randrange(22), edge(rng, -200, 1000), edge(rng, -200, 1000)])
    elif group == 'tables':
        if rng.random() < 0.05:                            # more sprites than the 300 places
            ops += [['fset', i + 1, i] for i in range(rng.choice((299, 300, 301)))]
        c['tricks'] = [[rng.randint(1, 8) * 16 + 7, rng.randint(0, 50), rng.choice((-1, rng.randint(51, 99))), rng.randint(-1, 9),
                        rng.choice((0, 1, 5, 40, 74, 75, 99, 100))] for _ in range(120)]
        c['seed'], c['adult'], c['dog'], c['f274'] = rng.getrandbits(31), int(rng.random() < 0.6), rng.randint(0, 1), int(rng.random() < 0.8)
        c['att'] = [[edge(rng, 0, 100), 0] for _ in range(22)]
        for _ in range(rng.randint(4, 24)):
            i, xy = rng.choice((1, 2, 3, 40, 299, 300, 301, 305)), [rng.choice((0, 5, 100, 400, 1000, rng.randint(-50, 1100))) for _ in range(2)]
            ops.append(rng.choice((['fget', i], ['fset', i, rng.randint(0, 9999)], ['tset', rng.choice(PETS), *xy, rng.choice((0, 1, 50, 99, 1000))],
                                   ['tget', rng.choice(PETS), *xy], ['trick', rng.choice((-1, 0, 3, 7, 8)), rng.randrange(5), rng.randint(0, 1)],
                                   ['learn', rng.randint(0, 1), rng.choice((0, 1, 10, 40))])))
    elif group == 'emotions':
        few = rng.random() < 0.6
        for _ in range(rng.randint(3, 60)):
            k = rng.choice(('add', 'add', 'add', 'add', 'update', 'delete', 'delall', 'value'))
            e = rng.randint(1, 3 if few else 10)
            ops.append([k, *{'add': [e, who('none') if few else who(), who(), rng.randint(0, 1), rng.randint(0, 100), rng.choice((0, 0x30, 0, 7, 0))],
                             'update': [rng.choice((1, 14, 28)), rng.choice((1, 1, 30))], 'delete': [rng.randrange(30)],
                             'delall': [who()], 'value': [e, who()]}[k]])
    elif group == 'clock':
        c['att'] = [[100 if i == 0xB and rng.random() < 0.3 else edge(rng, 0, 100), 0] for i in range(22)]
        c['bio'] = [[edge(rng, 0, 100), rng.choice((0, 1, 2, 2)), rng.choice((0, 10)), rng.choice((0, 5, 30))] for _ in range(9)]
        c['f3E40'] = rng.choice((0, 0x9D7, 0x9D8 * 3 - 1, 0x68F, 0x1274FF, 0x1274FE, rng.randrange(0x127500)))
        c['f3E44'], c['f3E48'], c['f3E4C'] = rng.choice((0, 0, 1, 5, 0x8C)), rng.choice((-1, c['bio'][8][0])), rng.choice((-1, c['bio'][2][0]))
        c['others'] = rng.sample(['pet2', 'pet3'], rng.randint(0, 2))
        c['b2B'], c['f274'], c['f17'], c['host'] = int(rng.random() < 0.2), int(rng.random() < 0.7), rng.choice((None, 0, 0, 1)), int(rng.random() < 0.2)
        c['info4'], c['since'], c['seed'] = int(rng.random() < 0.2), rng.choice((0, 1799, 1800, 1859, 1860, 1861, 86400)), rng.getrandbits(31)
        for _ in range(rng.randint(2, 6)):
            ops.append(rng.choice((['tick', rng.choice((0, 17, 5000, 90000))], ['tick', 85000], ['zero', 0], ['load', 0])))
    else:
        c['area'] = int(rng.random() < 0.85)
        for _ in range(rng.randint(2, 25)):
            if rng.random() < 0.25:
                ops.append(['take', rng.randrange(8)])
            else:
                ops.append(['push', rng.choice((0xB, 1, 2, 3, 0x16)), who('none'), who('none')])
    return c


# ------------------------------------------------------------------------------------------------ the original

class World:
    def __init__(self):
        self.e = e = Emu()
        e.init_math()
        e.uc.mem_map(BASE, 0x100000)
        self.addr = {n: BASE + i * OBJ for i, n in enumerate(SP)}
        self.addr['none'] = 0
        self.names = {v: k for k, v in self.addr.items()}
        top = BASE + len(SP) * OBJ
        self.info, self.pers, self.reg, self.link, self.gd = top, top + 0x5C000, top + 0x5C100, top + 0x5E000, top + 0x5E100
        self.host, self.mem, vts = top + 0x5E200, top + 0x5E300, top + 0x60000
        e.w32(self.link + 4, 0x4F00 - 0x130)
        self.log, self.state, self.dec, self.ctl, self.now = [], 0, 1, 0, 0

        def dispatch(_e, a):
            t = self.token(a[0])
            self.log.append(['dispatch', *t])
            e.w32(a[0] + 0x2C, t[4] - self.dec)
            return 0

        def gone(_e, a):
            self.log.append(['destroyed', self.names[a[0]]])
            return 0
        T = 'thiscall'
        trap = {0x300: e.stub(dispatch, 1, T), 0x30C: e.stub(lambda _e, a: 0, 1, T), 0x714: e.stub(lambda _e, a: self.state, 1, T),
                0x4EC: e.stub(gone, 2, T), 0x100: e.stub(lambda _e, a: self.ctl, 0, T)}
        base = bytearray(e.read(self.pet_vtable(), 0x98C))
        code = vts + 0x9000
        for i, n in enumerate(SP):
            a, vt = self.addr[n], vts + i * 0x1000
            v = bytearray(base)
            e.write(code + 32 * i, b'\xB8' + struct.pack('<i', CLS[n]) + b'\xC3')
            e.write(code + 32 * i + 16, b'\xB8' + struct.pack('<i', int(n in PETS)) + b'\xC2\4\0')
            struct.pack_into('<I', v, 0x188, code + 32 * i)
            struct.pack_into('<I', v, 0x270, code + 32 * i + 16)
            for off, t in trap.items():
                struct.pack_into('<I', v, off, t)
            e.write(vt, bytes(v))
            e.w32(a, vt)
            e.w32(a + 0x130, self.link)
            e.write(a + 0x3698, struct.pack('<h', 40 + i))
            if n in PETS:
                e.write(a + 0x39B8, n.encode().ljust(16, b'\1'))
        cast = e.stub(lambda _e, a: a[0] if a[0] in self.names or a[0] == self.host else 0, 5)
        e.write(0x00584FA2, b'\xE9' + struct.pack('<i', cast - 0x00584FA7))

        far = vts + 0xA000

        def handler(name, code_, fn=None):
            slot = e.slot_of[name]
            if len(code_) > 16:                              # longer than a slot: elsewhere
                nonlocal far
                e.write(far, code_)
                code_, far = b'\xE9' + struct.pack('<i', far - slot - 5), far + 64
            e.write(slot, code_)
            if fn:
                e.handlers[slot] = fn
            else:
                e.slots.pop(slot, None)
        arg = lambda i: e.u32(e.reg('esp') + 4 + 4 * i)          # noqa: E731
        handler('UuidEqual', b'\xC2\x0C\0', lambda: int(e.read(arg(0), 16) == e.read(arg(1), 16)))
        handler('time', b'\xC3', lambda: self.now)
        handler('difftime', bytes.fromhex('db442404db442408dee9c3'))      # fild a; fild b; fsubp; ret
        # pow(st1, st0) = 2 ^ (y * log2 x), 0 for x = 0: every user rounds the result to an integer
        handler('_CIpow', bytes.fromhex('d9c9d9e4dfe09e7415d9f1d9c0d9fcdce9d9c9d9f0d9e8dec1d9fdddd9c3ddd9c3'))
        self.shl, self.gm, self.gmvt, self.goal = self.mem + 0x10000, self.mem + 0x10600, self.mem + 0x10700, self.mem + 0x10800
        self.bios = self.mem + 0x10900
        say = lambda n: lambda _e, a: self.log.append([n] + [self.names[x] if x >= BASE and x in self.names else s32(x) for x in a]) or 0      # noqa: E731

        def others(_e, a):
            q = e.alloc(0x40)
            for i, n in enumerate(self.case['others']):
                e.write(q + 16 * i, struct.pack('<4I', 0x0059A840, q + 16 * i, q + 16 * i, self.addr[n]))
            n = len(self.case['others'])
            e.write(a[0], struct.pack('<3I', q, n, n))
            return n and 1
        for off, f, n in ((0x8EC, say('linez'), 0), (0x424, others, 2), (0x580, say('courtship'), 2), (0x2DC, say('generate'), 0),
                          (0x904, lambda _e, a: 0 if self.case['f17'] is None else self.goal, 0), (0x77C, say('event'), 3),
                          (0x420, say('dec'), 3), (0x41C, say('inc'), 3), (0x5F4, say('infect'), 1), (0x92C, lambda _e, a: self.case['host'], 0)):
            e.w32(vts + off, e.stub(f, n, T))
        for i in range(len(SP)):                         # run_tables: where the pet is, the treat's flavour, the learning rate
            def where(_e, a):
                e.write(a[0], struct.pack('<2i', *self.at))
                return a[0]
            if SP[i] in PETS:
                e.w32(vts + i * 0x1000 + 0x31C, e.stub(where, 2, T))
        e.w32(vts + 3 * 0x1000 + 0x18C, e.stub(lambda _e, a: self.adj, 1, T))
        e.w32(vts + 0x18C, e.stub(lambda _e, a: self.case['dog'], 1, T))
        e.w32(vts + 0x468, e.stub(lambda _e, a: self.case['adult'], 0, T))
        e.w32(vts + 0x89C, e.stub(lambda _e, a: self.rate, 1, T))
        e.w32(self.gm, self.gmvt)
        e.w32(self.gmvt + 0x3C, e.stub(say('search'), 5, T))
        e.write(0x0042C670, b'\xE9' + struct.pack('<i', e.stub(say('fat'), 2, T) - 0x0042C675))
        me = self.addr['me']
        e.w32(me + 0x3D54, self.gm)
        e.w32(me + 0x4B74, self.info)
        e.w32(me + 0x4BDC, self.pers)
        e.w32(0x00644018, self.addr['empty'])
        banner = self.mem + 0x100
        e.w32(0x00643420, banner)
        self.words = None

    def run_tables(self, c):
        """Fixed tables: the frame a sprite was last noticed, the territory marks, the tricks."""
        e, me = self.e, self.addr['me']
        self.case = dict(c, f17=None, host=0)
        goals = e.alloc(0x20 * 22)                        # the traits, as in run_traits
        for i, (v, s) in enumerate(c['att']):
            e.call(0x0053A190, v, s, this=goals + 0x20 * i)
        e.w32(self.gd + 4, goals)
        e.w32(self.info + 0x5BB84, self.gd)
        e.write(self.pers, bytes(0x20))
        e.w32(self.pers + 0x14, me)
        e.write(self.shl, bytes(0x500))
        e.w32(self.shl + 0x274, c['f274'])
        e.write(me + 0x3F50, bytes(0x960))
        e.write(0x00643430, bytes(0x30))
        e.write(self.info + 0x50, b''.join(struct.pack('<5i', *t) for t in c['tricks']))
        e.w32(0x00640A40, self.shl)
        e.w32(self.mem + 0x100 + 0x3650, self.info)       # the banner's events: read, not used
        e.w32(me + 0x3E28, 0)
        e.w32(me + 0x3E2C, 0)
        e.w32(me + 0x3E30, 0)
        e.holdrand, e.rand_calls = c['seed'], 0
        out, buf = [], e.alloc(0x40)
        for i, (k, *a) in enumerate(c['ops']):
            e.w32(self.shl + 0x360, 1000 + i)
            if k == 'fget':
                r = s32(e.call(0x005145D0, a[0], this=me))
            elif k == 'fset':
                r = e.call(0x00514610, *a, this=me) and 0
            elif k == 'tset':
                r = e.call(0x00530D90, *a[1:], this=self.addr[a[0]]) and 0
            elif k == 'tget':
                self.at = a[1:]
                e.write(buf, bytes(8))
                ok = e.call(0x00530C00, buf, this=self.addr[a[0]]) & 0xFF
                r = e.s32s(buf, 2) if ok else 0
            elif k == 'trick':
                self.adj = a[0]
                e.call(0x005170B0, self.addr['toy1'], a[1], self.addr['toy2'] if a[2] else 0, buf, buf + 4, buf + 8, this=me)
                r = e.s32s(buf, 3)
            else:
                self.rate = a[1]
                e.call(0x005173B0, a[0], this=me)
                r = [list(struct.unpack('<5i', e.read(self.info + 0x50 + 20 * j, 20))) for j in range(120)]
            out.append([r, [e.s32(me + o) for o in (0x3E28, 0x3E2C, 0x3E30)], e.rand_calls])
        return out

    def pet_vtable(self):
        import emu_world
        return emu_world.VTS['pet']

    def token(self, t):
        f = self.e.s32s(t, 12)
        return [f[1], self.names[f[5] & 0xFFFFFFFF], self.names[f[9] & 0xFFFFFFFF], f[10], f[11]]

    def ptr(self, n):
        """An XTSmartPtr on sprite n, made by the original's constructor."""
        e = self.e
        p = e.alloc(0x10)
        e.call(0x00494D70, self.addr[n], this=p)
        return p

    def interaction(self, e_, s1, s2, size=0x30):
        """An InteractionToken (+4 id, +8 and +0x18 smart pointers)."""
        e = self.e
        p = e.alloc(size)
        e.write(p, bytes(size))
        e.call(0x004B6900, this=p)
        e.w32(p + 4, e_)
        for off, n in ((8, s1), (0x18, s2)):
            q = self.ptr(n)
            e.write(p + off, struct.pack('<4I', 0x0059A840, p + off, p + off, e.u32(q + 12)))
        return p

    def goal_token(self, g, s1, s2, psp='none'):
        e = self.e
        t = e.alloc(0x140)
        e.call(0x004B7980, this=t)
        e.w32(t + 4, g)
        e.w32(t + 0x14, self.addr[s1])
        e.w32(t + 0x24, self.addr[s2])
        e.w32(t + 0x54, self.addr[psp])
        return t

    def run(self, c):
        e = self.e
        self.log, self.now, self.ctl = [], 0, 0
        mark = e.heap_mark()
        e.time_ms = c['time']
        for n in SP:
            a = self.addr[n] + 0x4F00
            e.write(a, struct.pack('<3I', 0x00597764, a, a))
        try:
            return getattr(self, 'run_' + c['group'])(c)
        finally:
            e.heap_release(mark)

    def run_bio(self, c):
        e, x = self.e, self.mem
        e.write(x, bytes(0x2C))
        e.call(0x00430EE0, this=x)
        out = []
        for k, v in c['ops']:
            if k == 'tick':
                e.time_ms = (e.time_ms + v) & 0xFFFFFFFF
            elif k == 'type':
                e.call(0x00430F60, v, 3, this=x)
            else:
                e.call({'set': 0x00430F90, 'inc': 0x004310A0, 'dec': 0x004310C0, 'per': 0x004310E0, 'wt': 0x004310F0, 'cen': 0x00431110,
                        'rate': 0x00431130, 'update': 0x00431140}[k], *([] if k == 'update' else [v & 0xFFFFFFFF]), this=x)
            out.append([*e.s32s(x + 4, 10), s32(e.call(0x00431100, this=x))])
        return out

    def run_matrix(self, c):
        import personality as PS
        e, me = self.e, self.addr['me']
        m = e.alloc(0x60)
        e.call(0x004CE250, this=m)
        e.w32(self.info + 0x5BB7C, m)
        goals = e.alloc(0x40 * 22)
        for i in range(22):
            e.call(0x0053A190, c['strict'] if i == 10 else 1, 0, this=goals + 0x20 * i)
        e.w32(self.gd + 4, goals)
        e.w32(self.info + 0x5BB84, self.gd)
        for i in range(NG):
            g = self.reg + 0x400 + 0x2C * i
            e.write(g + 0x28, struct.pack('<H', PS.goal_class_word(i)))
            e.write(g + 0x16, bytes([c['f16'][i]]))
            e.w32(self.reg + 4 * i, g)
        e.w32(0x00642888, self.reg)
        e.w32(0x0064288C, NG)
        self.now = c['t0']
        e.write(self.pers, bytes(0x20))
        e.call(0x004CCEE0, self.ptr('me'), this=self.pers)
        ts = e.alloc(8)
        out = []
        for k, now, *a in c['ops']:
            self.now = now
            r, p = None, self.pers
            if k == 'rein':
                e.call(0x004CDB30, self.goal_token(*a[:3]), a[3], a[4], this=p)
            elif k == 'lbr':
                self.ctl = self.addr[a[6]]
                e.call(0x00518220, self.goal_token(*a[:3], a[7]), a[3], a[4], a[5], this=me)
            elif k == 'learn':
                e.call(0x004CD730, self.ptr(a[0]), this=p)
            elif k == 'relax':
                e.call(0x004CDAC0, this=p)
            elif k == 'know':
                r = e.call(0x004CD690, self.ptr(a[0]), this=p) & 0xFF
            elif k == 'sprite':
                r = s32(e.call(0x004CED90, self.ptr(a[0]), ts, this=m))
            elif k == 'goal':
                r = s32(e.call(0x004CEED0, self.goal_token(a[0], a[1], 'none'), ts, this=m))
            elif k == 'del':
                n = a[0]
                i = e.alloc(0x14)
                e.write(i, (e.read(self.addr[n] + 0x39B8, 16) if n in PETS else bytes(16)) + struct.pack('<h', CLS[n]))
                e.call(0x004CF360, i, this=m)
            else:
                g, d = self.addr[a[0]] + 0x39B8, e.alloc(8)
                e.write(d, struct.pack('<2i', a[1], a[2]))
                r = e.call({'aset': 0x004CEAE0, 'aget': 0x004CEA60, 'atemp': 0x004CEC40, 'areset': 0x004CECA0}[k], g, d, this=m) & 0xFF
                r = [r, *e.s32s(d, 2)] if k == 'aget' else None
            out.append([r, self.matrix(m), e.u32(self.pers)])
        return out

    def matrix(self, m):
        e = self.e

        def key(p):
            n = e.u32(p + 8)
            return e.s32s(e.u32(p + 4), n) if n else []
        sk, gk = [], []
        for i in range(e.u32(m + 0x10)):
            p = e.u32(m + 0xC) + 0x24 * i
            g = e.read(p + 0x10, 16)
            sk.append([('0' if g == bytes(16) else 'g' + g.rstrip(b'\1').decode()) + '|%d' % struct.unpack('<h', e.read(p + 0x20, 2)), key(p)])
        for i in range(e.u32(m + 0x1C)):
            p = e.u32(m + 0x18) + 0x14 * i
            gk.append([struct.unpack('<H', e.read(p + 0x10, 2))[0], key(p)])
        n, na = e.u32(m + 0x28), e.u32(m + 0x40)
        aff = []
        for i in range(na):
            p = e.u32(m + 0x3C) + 0x24 * i
            aff.append([e.read(p, 16).rstrip(b'\1').decode(), *e.s32s(p + 0x10, 4), e.read(p + 0x20, 1)[0]])
        return [sk, gk, e.s32s(e.u32(m + 0x24), n) if n else [], e.s32s(e.u32(m + 0x30), n) if n else [], aff]

    def run_traits(self, c):
        e = self.e
        goals = e.alloc(0x20 * 22)
        for i, (v, s) in enumerate(c['att']):
            e.call(0x0053A190, v, s, this=goals + 0x20 * i)
        e.w32(self.gd + 4, goals)
        e.w32(self.info + 0x5BB84, self.gd)
        e.write(self.pers, bytes(0x20))
        e.w32(self.pers + 0x14, self.addr['me'])
        me = self.addr['me']
        return [s32(e.call(0x00531A50, t, a & 0xFFFFFFFF, b & 0xFFFFFFFF, this=me) if k == 'map' else e.call(0x00531BB0, me, t, this=me))
                for k, t, a, b in c['ops']]

    def run_clock(self, c):
        e, me = self.e, self.addr['me']
        self.case = c
        goals = e.alloc(0x20 * 22)
        for i, (v, s) in enumerate(c['att']):
            e.call(0x0053A190, v, s, this=goals + 0x20 * i)
        e.w32(self.gd + 4, goals)
        e.w32(self.info + 0x5BB84, self.gd)
        m = e.alloc(0x60)
        e.call(0x004CE250, this=m)
        e.w32(self.info + 0x5BB7C, m)
        e.write(self.pers, bytes(0x20))
        self.now = 1000000
        e.call(0x004CCEE0, self.ptr('me'), this=self.pers)
        e.w32(self.info + 0x9B0, self.bios)
        e.write(self.info + 4, bytes([c['info4']]))
        e.w32(self.info + 0x48, self.now - c['since'])
        e.write(self.shl, bytes(0x500))
        e.write(self.shl + 0x2B, bytes([c['b2B']]))
        e.w32(self.shl + 0x274, c['f274'])
        e.write(self.goal + 0x17, bytes([c['f17'] or 0]))
        e.write(self.bios, bytes(9 * 0x2C))
        for i, (v, t, cen, rate) in enumerate(c['bio']):
            x = self.bios + 0x2C * i
            e.call(0x00430EE0, this=x)
            e.call(0x00430F60, t, i, this=x)
            e.call(0x00431110, cen, this=x)
            e.call(0x00431130, rate, this=x)
            e.w32(x + 4, v)
        for off in (0x3E40, 0x3E44, 0x3E48, 0x3E4C):
            e.w32(me + off, c['f%X' % off] & 0xFFFFFFFF)
        e.write(me + 0x3E39, b'\0')
        e.write(me + 0x4A78, b'\7')
        e.holdrand, e.rand_calls = c['seed'], 0
        shl = e.u32(0x00640A40)
        cur = e.u32(0x00643548)
        e.w32(0x00640A40, self.shl)
        e.w32(0x00643548, self.addr['cursor'])
        out = []
        try:
            for k, v in c['ops']:
                self.log = []
                if k == 'zero':
                    e.w32(me + 0x3E44, 0)
                    continue
                if k == 'tick':
                    e.time_ms = (e.time_ms + v) & 0xFFFFFFFF
                e.call(0x004BB870 if k == 'tick' else 0x0051AB40, this=me)
                out.append([k, self.log, [e.s32s(self.bios + 0x2C * i + 4, 9) for i in range(9)], e.s32s(me + 0x3E40, 4),
                            e.read(me + 0x3E39, 1)[0], e.read(me + 0x4A78, 1)[0], e.rand_calls])
        finally:
            e.w32(0x00640A40, shl)
            e.w32(0x00643548, cur)
        return out

    def run_emotions(self, c):
        e, m, me = self.e, self.mem, self.addr['me']
        e.call(0x0049B1D0, this=m)
        e.call(0x0049B380, me, this=m)
        out = []
        for k, *a in c['ops']:
            r, self.log = None, []
            if k == 'add':
                t = self.interaction(*a[:3])
                e.w32(t + 0x28, a[3])
                e.w32(t + 0x2C, a[4])
                self.state = a[5]
                e.call(0x0049B490, t, this=m)
            elif k == 'update':
                self.dec = a[1]
                for _ in range(a[0]):
                    e.call(0x0049B3D0, this=m)
            elif k == 'delete':
                e.call(0x0049B590, a[0], this=m)
            elif k == 'delall':
                e.call(0x0049B700, self.addr[a[0]], this=m)
            else:
                r = s32(e.call(0x0049B5D0, a[0], self.addr[a[1]], this=m))
            toks = [self.token(e.u32(m + 4) + 0x30 * i) for i in range(30)]
            out.append([r, self.log, e.s32s(m + 0x10, 1)[0], [t for t in toks if t[0] != -1], [i for i, t in enumerate(toks) if t[0] != -1]])
        return out

    def run_events(self, c):
        e, me = self.e, self.addr['me']
        e.write(me + 0x4B4C, bytes(16))
        e.w32(me + 0x3B68, self.host if c['area'] else self.host + 4)
        out = []
        for k, *a in c['ops']:
            self.log = []
            q, n = e.u32(me + 0x4B4C), e.u32(me + 0x4B50)
            if k == 'take':
                if a[0] < n:
                    e.w32(q + 0x28 * a[0] + 4, -1 & 0xFFFFFFFF)
            else:
                e.call(0x0049BD30, a[0], self.addr[a[1]], self.addr[a[2]], this=me)
            q, n = e.u32(me + 0x4B4C), e.u32(me + 0x4B50)
            toks = [e.s32s(q + 0x28 * i, 10) for i in range(n)]
            out.append([self.log, e.read(me + 0x4B58, 1)[0],
                        [[t[1], self.names[t[5] & 0xFFFFFFFF], self.names[t[9] & 0xFFFFFFFF]] for t in toks]])
        return out


# ------------------------------------------------------------------------------------------------ the port

def nm(x):
    import petsensors as S
    return 'none' if x is None else 'empty' if x is S.EMPTY else x['id']


def py_run(c):
    import petbrain as PB
    import petsensors as S
    import personality as PS
    import goalmanager as GM
    ns = type('NS', (), {})
    b = object.__new__(PB.Brain)
    sp = {n: {'id': n} for n in SP if n != 'empty'}
    sp.update(none=None, empty=GM.EMPTY_SPRITE)
    log = []
    d = b.__dict__
    run = ns()
    run.vars, run.dll_goals = {}, []
    pet = ns()
    pet.run, pet.s = run, sp['me']
    d.update(pet=pet, sprite=sp['me'], cursor_sprite=sp['cursor'], ev=lambda *a: None)
    d['sprite_ident'] = lambda s: ident('none' if s is GM.NULL else 'empty' if s is None else nm(s))
    out, g = [], c['group']
    if g == 'bio':
        t = [c['time']]
        x = S.XBrain(lambda: t[0] // 17)
        for k, v in c['ops']:
            if k == 'tick':
                t[0] = (t[0] + v) & 0xFFFFFFFF
            elif k == 'type':
                x.init_brain(v, 3)
            elif k == 'update':
                x.update()
            else:
                getattr(x, {'set': 'set_val', 'inc': 'increment', 'dec': 'decrement', 'per': 'set_periodicity', 'wt': 'set_periodicity_weight',
                            'cen': 'set_center_val', 'rate': 'set_centering_rate'}[k])(v)
            out.append([x.val, x.prev, x.period, x.weight, x.center, x.rate, x.type, x.index, s32(x.next & 0xFFFFFFFF), s32(x.phase & 0xFFFFFFFF),
                        x.get_derivative()])
    elif g == 'tables':
        import banner
        import goalexec as GE
        rng, draws, real = PS.MsvcRand(c['seed']), [0], PS.MsvcRand.rand

        def rand():
            draws[0] += 1
            return real(rng)
        rng.rand = rand
        x = ns()
        x.tricks = [list(t) for t in c['tricks']]
        shl = ns()
        shl.f274 = c['f274']
        me, ids = {}, {'me': 40, 'pet2': 41, 'pet3': 42}
        d.update(personality=PS.Personality(None, [], [PS.DataValue(v, s) for v, s in c['att']]), get_adj_value=lambda i: c['dog'],
                 get_is_adult=lambda: c['adult'], am_i_host_char=lambda: 0)
        d.update(rng=rng, petzinfo=x, shl=shl, f3F50={}, f3E28=0, f3E2C=0, f3E30=0, get_adj_value_of=lambda s, i: me['adj'],
                 sprite_token=lambda s: 44, get_current_learning_rate=lambda _b: me['rate'], get_sprite_location1=lambda s: me['at'])
        keep, banner.global_event = banner.global_event, lambda *a: None
        try:
            for i, (k, *a) in enumerate(c['ops']):
                shl.f360 = 1000 + i
                r = 0
                if k == 'fget':
                    r = b.get_frame_last_noticed(a[0])
                elif k == 'fset':
                    b.set_frame_last_noticed(*a)
                elif k == 'tset':
                    sp['me']['sid'] = ids[a[0]]
                    b.set_territory_marking(tuple(a[1:3]), a[3])
                elif k == 'tget':
                    sp['me']['sid'], me['at'] = ids[a[0]], a[1:]
                    r = b.get_strongest_territory_marking()
                    r = 0 if r is None else list(r)
                elif k == 'trick':
                    me['adj'] = a[0]
                    r = list(b.get_trick_to_do(sp['toy1'], a[1], sp['toy2'] if a[2] else None))
                else:
                    me['rate'] = a[1]
                    b.learn_trick(bool(a[0]))
                    r = [list(t) for t in x.tricks]
                out.append([r, [b.f3E28, b.f3E2C, b.f3E30], draws[0]])
        finally:
            banner.global_event = keep
    elif g == 'traits':
        p = PS.Personality(None, [], [PS.DataValue(v, s) for v, s in c['att']])
        d['personality'] = p
        out = [b.map_trait_to_range(t, x, y) if k == 'map' else b.get_trait_value2(b.sprite, t) for k, t, x, y in c['ops']]
    elif g == 'matrix':
        sp['none'] = GM.NULL
        p = PS.Personality(None, [], [PS.DataValue(c['strict'] if i == 10 else 1, 0) for i in range(22)])
        now = [c['t0']]
        ctl = [None]
        gm = ns()
        gm.registry = ns()

        def goal(i):
            o = ns()
            o.f16 = c['f16'][i]
            return o if i >= 0 else None
        gm.registry.goal = goal
        d.update(personality=p, time_now=lambda: now[0], personality_t0=c['t0'], personality_dt=p.relax_interval(), gm=gm,
                 get_control_sprite=lambda: ctl[0], _guid=lambda s: nm(s))
        m = p.matrix
        for k, now[0], *a in c['ops']:
            r = None
            if k in ('rein', 'lbr'):
                t = GM.GoalToken()
                t.goal, t.sp1, t.sp2 = a[0], sp[a[1]], sp[a[2]]
                if k == 'rein':
                    b.reinforce_association(t, bool(a[3]), bool(a[4]))
                else:
                    t.pt.sp1, ctl[0] = sp[a[7]], None if a[6] == 'none' else sp[a[6]]
                    b.learn_by_reinforcement(t, bool(a[3]), bool(a[4]), bool(a[5]))
            elif k == 'learn':
                b.learn_about_sprite(sp[a[0]])
            elif k == 'relax':
                b.relax_associations()
            elif k == 'know':
                r = int(b.do_i_know_of_sprite(sp[a[0]]))
            elif k == 'sprite':
                r = m.sprite_association(ident(a[0]))
            elif k == 'goal':
                r = m.goal_association(None if a[1] in ('none', 'empty') else ident(a[1]), b.goal_word(a[0]))
            elif k == 'del':
                m.delete_sprite_key(ident(a[0]))
            elif k == 'aset':
                b.set_affinity(sp[a[0]], a[1:])
            elif k == 'atemp':
                b.set_temporary_affinity(sp[a[0]], a[1:])
            elif k == 'areset':
                b.reset_affinity(sp[a[0]])
            else:
                ok, v = b.get_affinity(sp[a[0]])
                r = [int(ok), *v]
            aff = [[e['guid'], *e['a'], *e['b'], e['flag']] for e in b._affinities()]
            out.append([r, [[[i, list(v)] for i, v in m.sprite_keys], [[i, list(v)] for i, v in m.goal_keys], list(m.values), list(m.stamps), aff],
                        b.personality_t0])
    elif g == 'clock':
        from emu import EmuError  # noqa: F401
        t, draws = [c['time']], [0]
        p = PS.Personality(None, [], [PS.DataValue(v, s) for v, s in c['att']])

        class Rng(PS.MsvcRand if hasattr(PS, 'MsvcRand') else __import__('petmath').MsvcRand):
            def rand(self):
                draws[0] += 1
                return super().rand()
        shl = ns()
        shl.b2B, shl.f274 = c['b2B'], c['f274']
        gm = ns()
        gm.registry = ns()
        goal = ns()
        goal.f17 = c['f17']
        gm.registry.goal = lambda i: None if c['f17'] is None else goal
        gm.active_goal_token = lambda: GM.GoalToken()
        gm.search_and_add_goal = lambda a, b_, s1, s2, f: log.append(['search', a, b_, nm(s1), nm(s2), int(f)])
        info = ns()
        info.f4 = c['info4']
        bio = []
        for i, (v, ty, cen, rate) in enumerate(c['bio']):
            x = S.XBrain(lambda: t[0] // 17)
            x.init_brain(ty, i)
            x.set_center_val(cen)
            x.set_centering_rate(rate)
            x.val = v
            bio.append(x)
        who = lambda s: 'me' if s is b or s is b.sprite else nm(s)       # noqa: E731

        def chance(n):                                       # the draw that calls GenerateNewGoal: only logged
            r = type(b).percent_chance(b, n)
            if n in (0x19, 0xF) and inside[0]:
                if r:
                    log.append(['generate'])
                return False
            return r
        inside = [0]
        d.update(personality=p, rng=Rng(c['seed']), shl=shl, gm=gm, bio=bio, petzinfo=info, time_now=lambda: 1000000, personality_t0=1000000,
                 personality_dt=p.relax_interval(), f3E40=c['f3E40'], f3E44=c['f3E44'], f3E48=c['f3E48'], f3E4C=c['f3E4C'], f3E39=0, f4A78=7,
                 update_linez_file_stuff=lambda: log.append(['linez']), get_other_pet_sprites=lambda n: [sp[o] for o in c['others']],
                 modify_courtship_stage=lambda s, n: log.append(['courtship', who(s), n]), set_fatness=lambda n, f: log.append(['fat', n, int(f)]),
                 push_event=lambda e, a, s: log.append(['event', e, nm(a), nm(s)]), infect_others=lambda f: log.append(['infect', f]),
                 increment_trait_value3=lambda s, i, n: log.append(['inc', who(s), i, n]),
                 decrement_trait_value3=lambda s, i, n: log.append(['dec', who(s), i, n]), am_i_host_char=lambda: bool(c['host']), percent_chance=chance,
                 PORT_SAVED_BIO={}, PORT_MINUTES_SINCE_SAVE=c['since'] / 60)
        for k, v in c['ops']:
            log[:] = []
            if k == 'zero':
                b.f3E44 = 0
                continue
            if k == 'tick':
                t[0] = (t[0] + v) & 0xFFFFFFFF
                inside[0] = 1
                b.handle_biorhythms()
                inside[0] = 0
            else:
                b.load_pet_biorhythms()
            out.append([k, [list(x) for x in log], [[x.val, x.prev, x.period, x.weight, x.center, x.rate, x.type, x.index, s32(x.next & 0xFFFFFFFF)] for x in bio],
                        [b.f3E40, b.f3E44, b.f3E48, b.f3E4C], int(b.f3E39), int(b.f4A78), draws[0]])
    elif g == 'emotions':
        m = S.EmotionManager()
        st, dec = [0], [1]

        def dispatch(t):
            log.append(['dispatch', t.id, nm(t.sp1), nm(t.sp2), t.f28, t.value])
            t.value -= dec[0]
        d.update(state=lambda: st[0], dispatch_emotions=dispatch)
        m.init_emotions(b)
        for k, *a in c['ops']:
            r, log[:] = None, []
            if k == 'add':
                st[0] = a[5]
                m.add_emotion(S.EmotionToken(a[0], sp[a[1]], sp[a[2]], a[3], a[4]))
            elif k == 'update':
                dec[0] = a[1]
                for _ in range(a[0]):
                    m.update_emotions()
            elif k == 'delete':
                m.delete_emotion(a[0])
            elif k == 'delall':
                m.delete_all_emotions_with_sprite(sp[a[0]])
            else:
                r = m.get_emotion_value_towards_sprite(a[0], sp[a[1]])
            out.append([r, list(log), m.countdown, [[t.id, nm(t.sp1), nm(t.sp2), t.f28, t.value] for t in m.tokens if t.id != -1],
                        [i for i, t in enumerate(m.tokens) if t.id != -1]])
    else:
        d.update(events_q=[], f4B58=0, host_is_area=lambda: bool(c['area']), handle_sprite_destroyed=lambda s: log.append(['destroyed', nm(s)]))
        for k, *a in c['ops']:
            log[:] = []
            if k == 'take':
                if a[0] < len(b.events_q):
                    b.events_q[a[0]].id = -1
            else:
                b.push_event(a[0], sp[a[1]], sp[a[2]])
            out.append([list(log), b.f4B58, [[t.id, nm(t.sp1), nm(t.sp2)] for t in b.events_q]])
    return out


GROUPS = {'bio': 6, 'matrix': 3, 'traits': 1, 'tables': 2, 'clock': 4, 'emotions': 3, 'events': 2}         # cases per --n


def test_mindbody(args, Result, run_js, only=()):
    r = Result("what a pet remembers and feels")
    w = World()
    import sceneanim  # noqa: F401
    for g, mul in GROUPS.items():
        if only and g not in only:
            continue
        rng = random.Random('mind ' + g)
        cs, want, left = [], [], Counter()
        for _ in range(args.n * mul):
            c = make(g, rng)
            try:
                want.append(norm(w.run(c)))
                cs.append(c)
            except EmuError as ex:
                left[str(ex)[:100]] += 1
        got = [('py', [])]
        for c in cs:
            try:
                got[0][1].append(py_run(c))
            except Exception as ex:                      # noqa: BLE001
                got[0][1].append(['%s %s' % (type(ex).__name__, ex)])
        if args.js:
            got.append(('js', run_js([{'kind': 'mindBody', 'cases': cs}])[0]))
        ops, bad = Counter(), Counter()
        for who, res in got:
            for c, x, y in zip(cs, want, res):
                for i, op in enumerate([o for o in c['ops'] if o[0] != 'zero']):
                    r.n += 1
                    ops[op[0]] += who == 'py'
                    if i >= len(y) or x[i] != y[i]:
                        bad[op[0]] += 1
                        r.bad.append('%s %s %r after %r: original %r, port %r' % (who, g, op, c['ops'][max(0, i - 3):i], x[i], y[i] if i < len(y) else y[-1:]))
                        break                            # what follows starts from another state
        print('%-9s %6d sequences: %s%s%s' % (g, len(cs), ', '.join('%s %d' % kv for kv in sorted(ops.items())),
                                             ''.join('\n     left %d %s' % (v, k) for k, v in left.items()), '\n     MISMATCHES %s' % dict(bad) if bad else ''))
        for b in [b for b in r.bad if b[3:].startswith(g)][:4]:
            print('     ' + b[:900])
    return r


TESTS = {'mindbody': test_mindbody}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('groups', nargs='*')
    ap.add_argument('--n', type=int, default=300)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if test_mindbody(a, ET.Result, ET.run_js, a.groups).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
