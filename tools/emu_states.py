"""statewhole of tools/emu_tests.py: State::Execute bodies from their enter tick to their exit on the same memory, compared after
every tick (tools/emu_plans.py runs one call at a time).

The world is emu_plans.py's; from tick to tick the answers, the script's cues and its popped results change (World.ticks), the
pet's fields, tokens and rand stream go on.  The exit comes after the tick that asked for another state, or after TICKS.

    python tools/emu_states.py [--n N] [--no-js] [state (hex) | pPLAN ...]        (those given: in full)"""
import struct
from collections import Counter

from emu import Emu  # noqa: F401
import emu_plans as EP
from emu_plans import Left, NAMES, PETS, s32

TICKS = 30
LEDGE = [[100, 200, 300, 220], [40, 300, 80, 330], [500, 90, 700, 120]]
# what the ports call by names of their own: [the original's, which argument is the receiver]
ALIAS = {'spriterect': ['getdrawrect', 0], 'drawpoint': ['getdrawpoint', 0], 'getispetzof': ['getispetz', 0], 'asleep': ['areweasleep', -1],
         'spriteplayfoleysound': ['playfoleysound', 0], 'setspritevelocity': ['setvelocity', 0], 'petrect': ['getspritedrawrect1', -1],
         'spritespeed': ['getspeed', 0], 'getactiveof': ['getactive', 0]}
OWN = ['setupforjump', 'getorientationinfo', 'pickfrom2', 'clearzfix', 'snagball', 'lookat', 'getanyoffedgepoint', 'getoffedgepoint', 'pushjumpdown', 'goalnoninterruptible', 'targetspritevslot38', 'pushtargetsprite', 'pickarearegionrect']


def setup():
    """The tables this world adds to emu_plans.py's (each worker once, before World())."""
    if 'getdrawrect' in EP.STEADY:
        return
    EP.STEADY += ('getdrawrect', 'getdrawpoint')
    EP.ALIAS.update(ALIAS)
    EP.OWN_PORT += tuple(OWN)
    EP.FPTR.update({'496C': ['ledge', 'ledge', 'ledge2'], '4BCC': ['ledge', 'ledge2', 'none'],
                    '367C': ['ledge', 'ledge2'], '4B00': ['point']})
    EP.VM.update(cue_layer='306C', reverse_head_track='3048')
    EP.FDOM['306C'] = [0, 0, 4, 4, 8, 0x7FFFFFFF]
    EP.FBYTE += type(EP.FBYTE)(['3048', '384', '2CC'])
    EP.FDOM['3CD4'] = [0, 0x40, -0x40]
    for f in ('4974', '4978', '497C', '4980'):
        EP.FDOM[f] = EP.XS
    for f in ('4974', '4978', '497C', '4980', '3CD4', '306C', '3048', '384', '2CC', '496C', '4BCC', '367C', '4B00'):
        if f not in EP.FIELDS:
            EP.FIELDS.append(f)
    EP.SHL.update({'300': EP.SHL['2F8'], '304': EP.SHL['2FC'], '2DB': [0, 1], '2D1': [0, 1], '4D8': [0, 0, 1]})
    EP.EVENTS.update({'fudger.setLowerLim': 'setlowerlim'})
    EP.EXTRA = {'ledges': LEDGE, 'around': AROUND, 'answers': ANSWERS, 'toy': TOY, 'class': CLASS, 'gifts': GIFTS, 'lists': LISTS, 'regions': REGIONS, 'hosts': HOSTS}


class World(EP.World):
    def __init__(self):
        super().__init__()
        e = self.e
        self.rects = e.alloc_words([0] * 4 * 32)
        self.ledge = {n: e.alloc_words([0] * 16) for n in ('ledge', 'ledge2')}
        for n, a in self.ledge.items():
            self.addr[n], self.name[a] = a, n
        e.w32(e.u32(self.addr['me']) + 0x380, 0x0052F350)            # PtToPtAngle, SetupForJump, GetOrientationInfo: the original's own
        for va in (0x004C1930, 0x00530860):
            off = next(o for o in range(0, 0x98C, 4) if e.u32(EP.PET_VT + o) == va)
            e.w32(e.u32(self.addr['me']) + off, va)
        host = e.alloc_words([0] * 32)
        e.w32(host + 0x14, self._trap('fn', 'movealpoinside', 'v', 0, 8, False))
        self.vec = e.alloc_words([0] * 4)
        self.giftbuf = e.alloc(16 * 224)
        self.as_ = {}                                    # a toy cast to a Sprite_Bowl, a SpriteDrinkable
        for what, slots in (('bowl', {0x2F8: ('getmedicated', 'b', 0), 0x2FC: ('setmedicated', 'v', 1)}),
                            ('drink', {0: ('dodrink', 'v', 1), 4: ('ismoretodrink', 'b', 0)})):
            vt = e.alloc_words([0] * 0xC0)
            for off, (n, r, k) in slots.items():
                e.w32(vt + off, self._trap('fn', n, r, k, 4 * k, False))
            for n in EP.TOYS:
                a = self.as_[n, what] = e.alloc_words([vt])
                self.name[a] = n
        self.hart = e.alloc(0x3C00)
        e.w32(0x00643F48, self.hart)
        self.ff = e.alloc_words([0] * 16)
        self.linez = e.alloc_words([0, 0, 12, 0, 3])
        self.mouse_sm = e.alloc_words([0, 0, self._trap('fn', 'mousestate', 'i', 0, 0, False)])
        self.xball = {n: e.alloc_words([0] * 0x80) for n in NAMES}   # a ballz each: +0xC -> +0x184 the Linez
        self.ballz = {v: n for n, v in self.xball.items()}
        for n, a in self.xball.items():
            e.w32(a + 0xC, a)
            e.w32(a + 0x184, self.linez)
            e.w32(self.addr[n] + 0x3080, a)
            if n != 'none':
                e.w32(self.addr[n] + 0x3430, host)
        for va, n, k in ((0x00443F70, 'setlowerlim', 1), (0x00448AD0, 'setextrafuzz', 2)):
            t = self._trap('fn', n, 'v', k, 4 * k, False)
            e.write(va, b'\xE9' + struct.pack('<i', t - va - 5))
        t = self._trap('fn', 'pusheventtoallpetz', 'v', 0, 0, False)
        e.write(0x0054B3B0, b'\xE9' + struct.pack('<i', t - 0x0054B3B0 - 5))
        for va, n, k in ((0x0048B060, 'collectpets', 0), (0x0048B340, 'collecthosts', 0), (0x0053D960, 'gethostsize', 8), (0x0042A880, 'getballoffset', 16), (0x0045C710, 'getstackremaining', 0)):
            t = self._trap('fn', n, 'v', 0, k, False)
            e.write(va, b'\xE9' + struct.pack('<i', t - va - 5))
        for n in PETS:
            e.w32(self.petzinfo[n] + 0x49CC, 0x49CC)
        self.spec['getdrawrect'] = ['rect', [], 0]
        self.spec['setvelocity'] = ['v', ['i', 'i'], 1]
        self.clean = e.read(EP.OBJS, len(self.clean))

    def extra(self, put):
        e, o = self.e, self.o
        put(self.shl, 0x2CC, self.ff)
        put(self.addr['mouse'], 0x3D08, self.mouse_sm)
        e.w32(self.ff + 0x1C, 0)
        put(self.addr['me'], 0x48E4, 0)
        put(self.addr['me'], 0x48E8, 0)
        e.write(self.giftbuf, bytes(16 * 224))
        self._vector(self.vec, 0x0059A840, o.pick('gifts', GIFTS), self.giftbuf + 16 * 110)         # what lies around it: NULL, as in the port
        for i in range(3):
            put(self.addr['me'], 0x48F0 + 4 * i, e.u32(self.vec + 4 * i))
        for n in SPRITES:
            v = o.pick('ownledge|' + n, LEDGES)
            put(self.addr[n], 0x3678, 0 if v == 'none' else self.addr[v])
        for n in EP.TOYS:
            link = self.addr[n] + 0x3D98                 # who holds the mouse
            for i, v in enumerate((0x0059A840, link, link, 0)):
                put(link, 4 * i, v)
            put(self.addr[n], 0x3B90, 7)
            put(self.addr[n], 0x3B68, self.hart if o.pick('hosted|' + n, [0, 0, 1]) else self.area)
        t = self.tok['me'] + 0x40 + 0xC0                 # the plan's ledge
        for i, v in enumerate((0x0059A82C, t, t, self.addr[o.pick('ledge1', LEDGES[1:])])):
            put(t, 4 * i, v)
        self._vector(self.vec, 0x0059A840, o.pick('toys', AROUND))
        for i in range(3):
            put(self.addr['me'], 0x48E4 + 4 * i, e.u32(self.vec + 4 * i))
        e.w32(self.hart + 0x3B68, e.u32(EP.G_AREA) if o.pick('hart', [1, 1, 0]) else 0)
        self.grab = {}
        self.cursor = {}
        for i, (n, a) in enumerate(self.ledge.items()):
            e.write(a, struct.pack('<3I4i5I', 0x0059E19C, a, a, *o.pick('ledge|%d' % i, LEDGE), 0, 0, 0, 0, 5))
            e.w8(a + 0x29, o.pick('ledge.29|%d' % i, [0, 1, 1]))

    def _changed(self, old, new):
        out = super()._changed(old, new)
        for k in ('48E4', '48E8', '48EC', '48F0', '48F4', '48F8', '?10C'):       # ?10C: a ledge's link to the pet
            out.pop('me.' + k, None)
        at, n = struct.unpack_from('<2I', new, self.addr['me'] + 0x48E4 - EP.OBJS)
        out['toys'] = [self._ptr(self.e.u32(at + 16 * i + 12)) for i in range(n)]
        for n in EP.TOYS:
            v = struct.unpack_from('<I', new, self.addr[n] + 0x3DA4 - EP.OBJS)[0]
            for k in ('3D98', '3D9C', '3DA0', '3DA4'):
                out.pop('%s.%s' % (n, k), None)
            if v:
                out[n + '.3D98'] = self._ptr(v)
        at, n = struct.unpack_from('<2I', new, self.addr['me'] + 0x48F0 - EP.OBJS)
        out['gifts'] = [self._ptr(self.e.u32(at + 16 * i + 12)) for i in range(n)]
        for p in ('pa', 'pb'):                           # the partner's list, empty before
            at, n = struct.unpack_from('<2I', new, self.addr[p] + 0x48F0 - EP.OBJS)
            for k in ('48F0', '48F4', '48F8'):
                out.pop('%s.%s' % (p, k), None)
            if n:
                out[p + '.gifts'] = [self._ptr(self.e.u32(at + 16 * i + 12)) for i in range(n)]
        v = self._ptr(struct.unpack_from('<I', new, self.tok['me'] + 0x40 + 0xCC - EP.OBJS)[0])
        if v != self.o.pick('ledge1', LEDGES[1:]):
            out['ledge1'] = v
        for n, a in self.ledge.items():
            if self.e.s32(a + 0x2C) != 5:
                out[n + '.2C'] = self.e.s32(a + 0x2C)
            if self.e.u32(a + 0x20):
                out[n + '.interested'] = [self._ptr(self.e.u32(self.e.u32(a + 0x1C) + 16 * i + 12)) for i in range(self.e.u32(a + 0x20))]
        out.update(self.cursor)
        for n, v in self.grab.items():
            if n != 'me':
                out[n + '.grab'] = v
        for n in EP.TOYS + ('pa', 'pb'):                 # who a toy is held or drunk by
            for f in ('3CA8', '3CAC'):
                x, y = (struct.unpack_from('<I', m, self.addr[n] + int(f, 16) - EP.OBJS)[0] for m in (old, new))
                out.pop('%s.%s' % (n, f), None)
                if x != y:
                    out['%s.%s' % (n, f)] = self._ptr(y) if f == '3CA8' else y
        return out

    def do___cast(self, ecx, w):
        n, to = self.name.get(w[0]), self.e.read_cstr(w[3] + 8).decode()
        what = {'.?AVSprite_Bowl@@': 'bowl', '.?AVSpriteDrinkable@@': 'drink'}.get(to)
        if what and w[0]:
            return self.as_[n, what] if n in EP.TOYS and self.o.pick('class|' + n, CLASS) == what else 0
        if to == '.?AVArea@@' and w[0] in (self.area, self.hart):      # self.hart: a host that is none
            return w[0] if w[0] == self.area else 0
        return super().do___cast(ecx, w)

    def do_setspeed(self, ecx, w):
        self._set('setspeed', ecx, w)

    def do_setangle(self, ecx, w):
        self._set('setangle', ecx, w)

    def _set(self, name, ecx, w):
        n, v = self._ptr(ecx), struct.unpack('<d', struct.pack('<2I', *w[:2]))[0]
        self.add(name, n, [v])
        if n == 'cursor':                                # it keeps them (StateMetascript's cue 6)
            self.cursor['cursor.' + name[3:]] = v

    def _ptr(self, v):
        try:
            if v and v not in self.name and self.e.u32(v) == 0x0059A82C:
                v = self.e.u32(v + 0xC)                  # an XTSmartPtr<Ledge *>
        except Exception:                                # noqa: BLE001  not an address
            pass
        return super()._ptr(v)

    def do_getadjregion(self, ecx, w):                   # -> a list with its owner +0x2C (none), rectangles +0, count +4
        r = self.o.pick('getadjregion|%d' % s32(w[0]), REGIONS)
        return self.e.alloc_words([self.e.alloc_words([x & 0xFFFFFFFF for q in r for x in q] or [0]), len(r)] + [0] * 12)

    def do_getledgelist(self, ecx, w):
        return self._vector(w[0], 0x0059A82C, self.o.pick('getledgelist|%d' % (w[1] & 0xFF), LISTS))

    def do_trytotargetanedge6(self, ecx, w):             # (edge, bool, XTPoint *, int *, int *, XTSmartPtr<Ledge *> &)
        edge, p, a, b = self.o.edge(s32(w[0]), w[1] & 0xFF, self._ptr(w[5]))
        self.e.write(w[2], struct.pack('<2i', *p))
        self.e.w32(w[3], a)
        self.e.w32(w[4], b)
        return edge

    def do_gettricktodo(self, ecx, w):                   # (sprite, gesture, sprite, int *, int *, int *)
        for at, v in zip(w[3:6], self.o.trick(self._ptr(w[0]), s32(w[1]), self._ptr(w[2]))):
            self.e.w32(at, v)

    def do_eat(self, ecx, w):
        self.add('eat', self.name[ecx], [])
        return 0

    def do_mousestate(self, ecx, w):
        return self.o.value('mousestate', 'mouse', [])

    def do_getmedicated(self, ecx, w):
        return self.o.value('getmedicated', self.name[ecx], [])

    def do_ismoretodrink(self, ecx, w):
        return self.o.value('ismoretodrink', self.name[ecx], [])

    def do_setmedicated(self, ecx, w):
        self.add('setmedicated', self.name[ecx], [w[0] & 0xFF])

    def do_dodrink(self, ecx, w):
        self.add('dodrink', self.name[ecx], [self._ptr(w[0])])

    def do_setcontrolsprite(self, ecx, w):
        return self.add('setcontrolsprite', self.name[ecx], [self._ptr(w[0])] + [s32(v) for v in w[1:5]])

    def do_decrementtraitvalue3(self, ecx, w):           # 0x00531C40 is `ret 0xC`: nothing
        if self.o.plan != EP.STATE + 0x41:
            self.add('decrementtraitvalue3', self.name[ecx], [self._ptr(w[0]), s32(w[1]), s32(w[2])])
        return 0

    def do_getdrawrect(self, ecx, w):
        n = self._ptr(ecx)
        at = self.rects + 16 * NAMES.index(n)
        self.e.write(at, struct.pack('<4i', *self.o.value('getdrawrect', n, [])))
        return at

    def do_movealpoinside(self, ecx, w):
        return self.add('movealpoinside', self.name[ecx - 0x3430], [self._ptr(w[0]), self._ptr(w[1])])

    def do_playsoundindex(self, ecx, w):                 # (DxSHandle &, index, loop, volume, pan, pitch)
        self.add('playsoundindex', self.name[ecx], [s32(w[1]), w[2] & 0xFF, s32(w[3]), s32(w[4]), s32(w[5])])
        return w[0]

    def do_setvelocity(self, ecx, w):
        if self.slots_pops(ecx) != 12:
            raise Left('SetVelocity(double)')
        self.add('setvelocity', self.name[ecx], [s32(w[1]), s32(w[2])])
        return w[0]

    def slots_pops(self, ecx):
        """The bytes the running trap pops."""
        return self.e.u16(self.e.reg('eip') + 2) if self.e.u8(self.e.reg('eip') + 1) == 0xC2 else 0

    def do_movealpotohere(self, ecx, w):
        if s32(w[1]) != -1:
            raise Left('MoveAlpoToHere(, %d)' % s32(w[1]))
        return self.add('movealpotohere', self._ptr(w[0]), [])

    def do_pusheventtoallpetz(self, ecx, w):
        return self.add('pusheventtoallpetz', 'me', [w[0], *map(self._ptr, w[1:4])])

    def do_setlowerlim(self, ecx, w):
        return self.add('setlowerlim', 'me', [ecx - self.addr['me'], s32(w[0])])

    def do_setextrafuzz(self, ecx, w):
        self.add('setextrafuzz', 'me', [s32(w[0]), s32(w[1])])
        return ecx

    def do_setgrabbing(self, ecx, w):
        self.grab[self._ptr(ecx)] = [self._ptr(w[0]), self._ptr(w[1])]
        return 0

    def do_getledgenearby(self, ecx, w):
        v = self.o.value('getledgenearby', 'me', [])
        self.e.write(w[0], struct.pack('<4I', 0x0059A82C, w[0], w[0], 0 if v == 'none' else self.addr[v]))
        return w[0]

    def do_collectpets(self, ecx, w):
        assert w[3:5] == [0, 0]
        names = self.o.value('areapets', 'me', [])       # plain pointers
        self.e.write(w[1], struct.pack('<3I', self.e.alloc_words([self.addr[n] for n in names] or [0]), len(names), len(names)))
        return len(names)

    def do_collecthosts(self, ecx, w):
        names = self.o.pick('hosts|' + self.match(w[2], w[3]), AROUND)
        self.e.write(w[1], struct.pack('<3I', self.e.alloc_words([0 if n == 'none' else self.addr[n] for n in names] or [0]), len(names), len(names)))
        return len(names)

    def match(self, at, flags):
        """A Match as text: its class, and an AdjMatch's kind and tests."""
        e = self.e
        name = {0x0059D550: 'bask', 0x0059A85C: 'adj', 0x00599538: 'petz'}.get(e.u32(at)) or '%08X' % e.u32(at)
        n = e.u32(at + 0x14) if name == 'adj' else 0
        return '%s,%d' % (name, flags) + ''.join(',%d %d %d' % tuple(e.s32(e.u32(at + o) + 4 * i) for o in (0x10, 0x1C, 0x28)) for i in range(n))

    def do_gethostsize(self, ecx, w):
        return self.o.pick('hostsize|' + self._ptr(ecx - 0x3430), [0, 0, 2])

    def do_getstackremaining(self, ecx, w):
        return self.o.value('getstackremaining', self.name[ecx], [])

    def do_getballoffset(self, ecx, w):                  # (XTPoint *, BallState *, rect, ball): a toy's hand ball
        n = self.ballz[ecx]
        assert w[1] == self.addr[n] + 0x31B8 and s32(w[3]) == (self.o.field(n, '3C74') if n in PETS else 0), w[:4]
        self.e.write(w[0], struct.pack('<2i', *self.o.value('getballpoint', n, [0])))
        return w[0]

    def _vector(self, at, vt, names, p=0):
        e = self.e
        p = p or e.alloc(16 * len(names) + 1)
        for i, n in enumerate(names):
            e.write(p + 16 * i, struct.pack('<4I', vt, p + 16 * i, p + 16 * i, 0 if n == 'none' else self.addr[n]))
        e.write(at, struct.pack('<3I', p, len(names), len(names)))
        return int(bool(names))

    def do_getotherpetsprites(self, ecx, w):             # (pfvector<XTSmartPtr<CharacterSprite *>> &, EChrz)
        assert self.name[ecx] == 'me' and s32(w[1]) == -1
        return self._vector(w[0], 0x0059A9C8, self.o.value('getotherpetsprites', 'me', []))

    def do_getalltoys(self, ecx, w):                     # (bool, around, pfvector &, bool, bool)
        a = [w[0] & 0xFF, self._ptr(w[1]), w[3] & 0xFF, w[4] & 0xFF]
        return self._vector(w[2], 0x0059A840, self.o.value('getalltoys', 'me', a)) and self.e.u32(w[2] + 4)


CLASS = ['', 'bowl', 'bowl', 'drink', 'drink']
T, S, P = ['ta', 'tb'], ['pa', 'ta', 'tb', 'mouse'], ['pa', 'pb']
TOY = {str(k): v for k, v in {                          # the fields a plan has always set: never none
    0x3D: {'4B20': T, '4AA0': T, '4A90': T}, 0x43: {'4B20': T, '4AA0': T, '4A90': T}, 0x44: {'4B20': T, '4AA0': T, '4A90': T},
    0x01: {'4B20': S + ['cursor']}, 0x03: {'3DD8': ['none', 'none', 'none', 'ta', 'pa', 'cursor']}, 0x02: {'4B30': P}, 0x11: {'4B20': S}, 0x18: {'4B20': S}, 0x19: {'4B20': S}, 0x1F: {'4B20': S}, 0x13: {'4B20': S}, 0x41: {'4BA0': [0, 64, -64, 127, -128, 30], '4B9C': [0, 0, 1, 4, 10]}, 0x48: {'4B30': P}, 0x25: {'4B20': T, '4B34': [0x19C, 0x19D]},
    0x22: {'4B20': S}, 0x27: {'4B20': T}, 0x28: {'4B20': T}, 0x2B: {'495C': [1, 2, 5, 6, 7]}}.items()}
GIFTS = [[], ['ta'], ['tb', 'ta'], ['mouse', 'tb', 'ta']]
LISTS = [[], ['ledge'], ['ledge2', 'ledge'], ['ledge', 'ledge2', 'ledge']]
REGIONS = [[], [[100, 200, 300, 220]], [[40, 300, 80, 330], [-20, 90, 700, 120], [500, 400, 640, 480]]]
SPRITES = PETS + EP.TOYS + ('cursor', 'case')
MORE_PLANS = [0x05, 0x20, 0x27, 0x4A, 0x4B, 0x4F, 0x5D, 0x60, 0x68, 0x6D]      # those with a step tools/emu_plans.py's world cannot answer
HOSTS = ['none', 'ta', 'ta', 'tb', 'case']
OTHERS = [[], ['pa'], ['pa', 'pb'], ['me', 'pb', 'pa']]
AROUND = [[], ['ta'], ['ta', 'tb'], ['ta', 'none', 'tb'], ['tb', 'ta', 'mouse', 'none']]
LEDGES = ['none', 'ledge', 'ledge2']
ANSWERS = {'getotherpetsprites': OTHERS, 'areapets': OTHERS, 'getledgenearby': LEDGES, 'getstackremaining': [0, 3, 4, 5, 20],
           'getinitialbasketpeektype': [0, 1, 2, 3, 4], 'mousestate': [0, 1, 2], 'getmedicated': [0, 1], 'ismoretodrink': [0, 1]}


def _edge(self, edge, flag, ledge):
    """TryToTargetAnEdge6's answer: [edge, point, a, b]."""
    key = 'edge|%d,%d,%s' % (edge, flag, ledge)
    e = self.pick(key, [0, 6, 7])
    return [e, self.point(key), *([-0x80, 0] if e == 6 else [0, 0x80])]


def _trick(self, treat, gesture, prop):
    """GetTrickToDo's: [plan, a28, a2c]."""
    key = 'trick|%s,%d,%s' % (treat, gesture, prop)
    return [self.pick(key, [0x4A, 0x52, 0x5B]), self.pick(key + '|28', [0, 1, 3]), self.pick(key + '|2C', [0, 2])]


def _value(plain):
    """Oracle.value with this world's questions."""
    def value(self, name, recv, args):
        at = '@%d' % self.tick if self.tick else ''
        if name in ANSWERS:                              # asked without arguments
            return self.pick(name + at, ANSWERS[name])
        if name == 'gethorizonat' and self.plan == EP.STATE + 0x41:      # curled: at an uninitialised point
            recv, args = 'area', []
        if name == 'getalltoys':
            return self.pick('%s|%s' % (name, ','.join(map(str, args))) + at, AROUND)
        if name == 'getinitialbasketpeektype':
            return self.pick(name + at, [0, 1, 2, 3, 4])
        return plain(self, name, recv, args)
    return value


class Bag:
    def __init__(self, **kw):
        self.__dict__.update(kw)





def python_side(spec):
    from goalmore import GiftList
    import hostchar  # noqa: F401                        # its methods replace Brain's stand-ins
    w = EP.python_side(spec)
    add = lambda name, recv, *a: w.log.append([name, recv, *a, w.draws])

    class Led(EP.Frozen):
        def add_interested(self, sp):
            if not any(x is sp for x in self.interested):
                self.interested.append(sp)

    class Body:
        """A toy's ballz: not drawn, not stretched."""
        drawer = vm = None

    class Beh:
        """A toy's behaviour object: what the states ask of it."""
        HAND_BALL = 0

        def __init__(self, n):
            self.n = n

        def move_alpo_inside(self, run, bk, alpo, by=None):
            add('movealpoinside', self.n, w.nm(alpo), w.nm(by))

        def get_in_basket_point(self, bk):
            return tuple(w.o.value('getinbasketpoint', self.n, []))

        def hand_dist_from_pet_mouth(self, run, sp, pet):
            return w.o.value('gethanddistfrompetmouth', self.n, [w.nm(pet)])

        def toy_dist_from_pet_mouth(self, run, sp, pet):
            return w.o.value('gettoydistfrompetmouth', self.n, [w.nm(pet)])

        def rem_in_host_extra(self, *a):
            pass
        add_in_host_extra = rem_in_host_extra

        def get_center_lip_point(self, bk):
            return tuple(w.o.value('getcenterlippoint', self.n, []))

    def prepare(c):
        w.held = {}
        for i, n in enumerate(('ledge', 'ledge2')):
            L = w.sp[n] = Led(id=n)
            L.rect, L.f2C, L.f29, L.interested = list(w.o.pick('ledge|%d' % i, LEDGE)), 5, w.o.pick('ledge.29|%d' % i, [0, 1, 1]), []
        for n in PETS:
            w.sp[n]['z'] = 50
            w.sp[n]['pet'].__dict__.update(drawer=None, xb=None)
        for n in EP.TOYS:
            w.sp[n].update(z=50, ballz=Body())
        class Vars(dict):
            """A sprite's fields; SetSpeed / SetAngle on it (hold.py: the fields alone) are logged as the original's calls.
            The methods alone (emu_wide.py) compare the values at the end."""
            def __init__(self, n, v):
                super().__init__(v)
                self.n = n

            def __setitem__(self, k, v):
                if k in ('s3BD8', 's3BE0') and not EP.EXTRA.get('wide'):
                    add('setspeed' if k == 's3BD8' else 'setangle', self.n, v)
                super().__setitem__(k, v)
        for n in SPRITES:
            if n in EP.TOYS + PETS:
                w.sp[n]['vars'] = Vars(n, w.sp[n]['vars'])

        class MouseVars(Vars):
            def get(self, k, d=None):
                return w.o.value('mousestate', 'mouse', []) if k == 'mouse_state' else dict.get(self, k, d)
        w.sp['mouse']['vars'] = MouseVars('mouse', w.sp['mouse']['vars'])
        for n in ('pa', 'pb'):
            w.b[n].__dict__['f48F0'] = GiftList()
        w.b['me'].__dict__['f48F0'] = gifts = GiftList()
        for n in w.o.pick('gifts', GIFTS):
            gifts.append(w.sp[n])
        w.tok['me'].pt.ledge1 = w.sp[w.o.pick('ledge1', LEDGES[1:])]
        r = w.pet.run.__dict__
        type(w.b['me']).control_sprite = property(lambda self: w.sp[w.o.value('getcontrolsprite', self._n, [])], lambda self, v: None)
        r['beh'] = {n: Beh(n) for n in EP.TOYS + PETS}
        r['cursor'] = (0, 0)
        r['area'] = []
        w.b['me'].toys = [w.sp[n] for n in w.o.pick('toys', AROUND)]
        w.b['me'].infant = bool(w.o.value('getisinfant', 'me', []))
        w.pet.run.number_sprites = lambda: None
        if w.o.plan == EP.STATE + 0x48:
            r['session'] = Bag(hart=Bag(in_area=lambda run: w.o.pick('hart', [1, 1, 0]) == 1))
        w.pet.s = EP.Frozen(id='me', rect=list(w.o.value('getdrawrect', 'me', [])), vars={}, z=w.o.field('me', '3B70') if '3B70' in EP.FIELDS else 50)
        w.pet.run.area = [{'id': 'bag', 'vars': {'hosted': [w.sp[n]]}} for n in EP.TOYS if w.o.pick('hosted|' + n, [0, 0, 1])]
        for n in EP.TOYS:                                # what it hosts
            w.sp[n]['vars']['hosted'] = [{}] * w.o.pick('hostsize|' + n, [0, 0, 2])
        w.sp['mouse']['vars']['held_slot'] = [{} if w.o.pick('hostsize|mouse', [0, 0, 2]) else None]
        r['sound'] = lambda sp, *a: add('playsoundindex', w.nm(sp), *map(int, a))
    w.prepare = prepare
    plain = w.changed

    def changed(old):
        out = plain(old)
        for n in ('ledge', 'ledge2'):
            if w.sp[n].f2C != 5:
                out[n + '.2C'] = w.sp[n].f2C
            if w.sp[n].interested:
                out[n + '.interested'] = [w.nm(x) for x in w.sp[n].interested]
        out.update({n + '.3D98': v for n, v in w.held.items()})
        out['toys'] = [w.nm(x) for x in w.b['me'].toys]
        cu = w.pet.run.cursor_sprite_state.vars
        out.update({'cursor.' + k: cu[f] for k, f in (('speed', 's3BD8'), ('angle', 's3BE0')) if f in cu})
        for i in range(9):
            out.pop('me.%X' % (0x48F0 + 4 * i), None)
        out['gifts'] = [w.nm(x) for x in w.b['me'].f48F0]
        for n in ('pa', 'pb'):
            for k in ('48F0', '48F4', '48F8'):
                out.pop('%s.%s' % (n, k), None)
            if len(w.b[n].f48F0):
                out[n + '.gifts'] = [w.nm(x) for x in w.b[n].f48F0]
        if w.nm(w.tok['me'].pt.ledge1) != w.o.pick('ledge1', LEDGES[1:]):
            out['ledge1'] = w.nm(w.tok['me'].pt.ledge1)
        for n in EP.TOYS + ('pa', 'pb'):
            v = w.sp[n]['vars']
            if 's3C40' in v:
                out[n + '.grab'] = [w.nm(v['s3C40']), w.nm(v.get('f3C60') or None)]
            if v.get('s3B8C') is not None:
                out[n + '.3B8C'] = w.nm(v['s3B8C'])
            if n in EP.TOYS and 's3B90' in v:
                out[n + '.3B90'] = v['s3B90']
            for f in ('330C', '3320'):
                if v.get('s' + f) is not None:
                    out['%s.%s' % (n, f)] = w.nm(v['s' + f])
            if v.get('s3310'):
                out[n + '.3310'] = v['s3310']
            if v.get('s3CA8'):
                out[n + '.3CA8'] = w.nm(v['s3CA8'])
            if v.get('s3CAC'):
                out[n + '.3CAC'] = v['s3CAC']
        return out
    w.changed = changed

    def do(name):
        def reg(f):
            setattr(w, 'do_' + name, f)
            return f
        return reg

    cls = lambda sp: w.o.pick('class|' + w.nm(sp), CLASS)
    do('isspritedrinkable')(lambda b, sp: w.nm(sp) in EP.TOYS and cls(sp) == 'drink')
    do('isspritebowl')(lambda b, sp: w.nm(sp) in EP.TOYS and cls(sp) == 'bowl')
    do('getmedicatedof')(lambda b, sp: bool(w.o.value('getmedicated', w.nm(sp), [])))
    do('setmedicatedof')(lambda b, sp, on: add('setmedicated', w.nm(sp), int(on)))
    do('spriteeat')(lambda b, sp: add('eat', w.nm(sp)))

    @do('drinkabledrink')
    def drink(b, sp):
        add('dodrink', w.nm(sp), b._n)
        return bool(w.o.value('ismoretodrink', w.nm(sp), []))

    do('geteatensizeof')(lambda b, sp: w.o.value('geteatensize', w.nm(sp), []))
    do('getfullyeatensizeof')(lambda b, sp: w.o.value('getfullyeatensize', w.nm(sp), []))
    do('caseplaysound')(lambda b, i, *a: add('playsoundindex', 'case', i, 0, 100, 0, 0))
    do('casesetvelocity')(lambda b, x, y: add('setvelocity', 'case', x, y))
    do('getadjregion')(lambda b, n: [list(r) for r in w.o.pick('getadjregion|%d' % n, REGIONS)])
    do('getledgelist')(lambda b, every, _=False: [w.sp[n] for n in w.o.pick('getledgelist|%d' % every, LISTS)])
    do('ownledgeof')(lambda b, sp: None if w.nm(sp) not in SPRITES else w.sp[w.o.pick('ownledge|' + w.nm(sp), LEDGES)])
    do('trytotargetanedge6')(lambda b, edge, flag, ledge: w.o.edge(edge, int(flag), w.nm(ledge)))
    do('gettricktodo')(lambda b, treat, g, prop: w.o.trick(w.nm(treat), g, w.nm(prop)))
    do('setpetbiorhythm3')(lambda b, i, v: add('setpetbiorhythm3', b._n, b._n, i, v))
    do('spriteadjvalue')(lambda b, sp, i: w.o.value('getadjvalue', w.nm(sp), [i]))
    do('hostalpoof')(lambda b, sp: w.sp[w.o.pick('host|' + w.nm(sp), HOSTS)] if w.nm(sp) in PETS else {'id': 'bag'} if w.nm(sp) in EP.TOYS and w.o.pick('hosted|' + w.nm(sp), [0, 0, 1]) else None)
    do('hold')(lambda b, sp, ball, shift, stack, free: add('setcontrolsprite', b._n, w.nm(sp), shift, stack, ball, free))
    do('setz')(lambda b, v: setattr(b, 'f3B70', v))
    do('setgrabbing')(lambda b, sp, who=None: w.sp[b._n]['vars'].update(s3C40=sp, f3C60=who))
    do('shelfstandin')(lambda b: 'case')
    do('getbiorhythm')(lambda b, i: w.o.bio(b._n, i))
    do('otherpets')(lambda b: [w.sp[n] for n in w.o.value('areapets', 'me', [])])
    do('getstackremaining')(lambda b: w.o.value('getstackremaining', b._n, []))
    do('rand')(lambda b: b.rng.rand())
    do('isspritedirectlyinarea')(lambda b, sp: w.nm(sp) in EP.TOYS and not w.o.pick('hosted|' + w.nm(sp), [0, 0, 1]))
    do('spritetoken')(lambda b, sp: 0 if w.nm(sp) in ('point', 'point2') else 503 if w.nm(sp) == 'mouse' else EP.o_field(w.o, w.nm(sp)))
    do('petzinfo5bb8c')(lambda b: 0)                     # PORT's; the PetzInfo of this world has 0 too
    do('getadultage')(lambda b: 0x1E)
    do('biorhythm')(lambda b, i: w.o.bio(b._n, i))
    do('getotherpetsprites')(lambda b, kind=-1: [w.sp[n] for n in w.o.value('getotherpetsprites', 'me', [])])
    do('getledgenearby')(lambda b: w.sp[w.o.value('getledgenearby', 'me', [])])

    @do('getalltoys')
    def toys(b, around=None, recurse=False, extra=False, out=None):
        l = [w.sp[n] for n in w.o.value('getalltoys', 'me', [int(recurse), w.nm(around), int(extra), 0])]
        if out is None:
            return l
        out[:] = l
        return out

    do('setdrawrect')(lambda b, r: add('setdrawrect', b._n, *map(int, r)))
    do('alposetdrawpoint')(lambda b, x, y: add('setdrawpoint', b._n, x, y))
    do('movealpotohere')(lambda b: add('movealpotohere', b._n))
    do('movespritetohere')(lambda b, sp: add('movealpotohere', w.nm(sp)))
    do('playsoundindex')(lambda b, i, loop, vol, pan, pitch: add('playsoundindex', b._n, i, int(loop), vol, pan, pitch))
    do('now')(lambda b: EP.TIME)
    do('pusheventtoallpetz')(lambda b, i, *s: add('pusheventtoallpetz', b._n, i, *map(w.nm, s)))
    do('fflevel')(lambda b: 0.0)
    do('forcefeedback')(lambda b, v: add('ffstop' if v == 'stop' else 'ffsetlevel', b._n))

    do('setspritedrawpoint')(lambda b, sp, x, y: add('setdrawpoint', w.nm(sp), x, y))

    @do('setextrafuzz')
    def fuzz(b, n):
        for ball in range(14, -1, -1):
            add('setextrafuzz', b._n, ball, n)

    @do('areacollecthosts')
    def hosts(b, m, flags, _=0):
        name = {'BaskMatch': 'bask', 'AdjMatch': 'adj', 'PetzMatch': 'petz'}.get(type(m).__name__, type(m).__name__)
        key = '%s,%d' % (name, flags) + ''.join(',%d %d %d' % x for x in (zip(m.adjs, m.tests, m.values) if name == 'adj' else ()))
        return [None if n == 'none' else w.sp[n] for n in w.o.pick('hosts|' + key, AROUND)]

    ev = w.do_ev

    @do('ev')
    def do_ev(b, what, *a):
        if what == 'sprite.field' and a[1] == 0x3D98:
            if a[2] is not None:
                if w.nm(a[0]) not in EP.TOYS:
                    raise Left('+0x3D98 of no mouse')
                w.held[w.nm(a[0])] = 'me' if a[2] == 'pet' else w.nm(a[2])
        elif what in ('sprite.setSpeed', 'sprite.setAngle'):
            add(what[7:].lower(), w.nm(a[0]), a[1])
        elif what == 'fudger.setAimOff':
            setattr(b, 'f%X' % (a[0] + 0x34), a[1])
        elif what == 'detachSprites' or what == 'sprite.field' and a[1] == 0x3B90:      # logged beside the calls
            pass
        elif what == 'setGrabbing':
            w.sp[b._n]['vars'].update(s3C40=a[0], f3C60=a[1])
        elif what == 'fudger.setLowerLim':
            add('setlowerlim', b._n, a[0], int(a[1][-6:], 16) if isinstance(a[1], str) else a[1])
        elif what == 'cursor' and a[0] == 'PushTransitionToNeutral':
            add('pushtransitiontoneutral', b._n, a[1])
        else:
            ev(b, what, *a)
    return w


def begin():
    """Once per process, before World()."""
    setup()
    EP.Oracle.value = _value(EP.Oracle.value)
    EP.Oracle.edge, EP.Oracle.trick = _edge, _trick


def _worker(job):
    p, n, full, js, ticks = job
    import emu_tests
    if not EP._W:
        begin()
        w = World()
        EP._W.update(plans=EP.plans(), goals=EP.goals(), states=EP.states(), ends=EP.ends(), w=w, py=python_side(w.spec))
    EP.TICKS = ticks
    out = EP.run_plan(EP._W['w'], EP._W['py'], p, n, full, emu_tests.run_js if js else None)
    if p >= EP.STATE:
        out[4][0] = ('whole ' if ticks else 'once  ') + out[4][0]
    return [out]


def test_statewhole(args, Result, run_js, only=()):
    from concurrent.futures import ProcessPoolExecutor
    r = Result('whole states, %d ticks at most' % TICKS)
    todo = [int(x[1:], 16) if x[0] == 'p' else EP.STATE + int(x, 16) for x in only] or [EP.STATE + s for s in sorted(EP.states())] + MORE_PLANS
    n = args.n if only else max(24, args.n // 5)
    total = Counter()
    with ProcessPoolExecutor(min(4, len(todo))) as ex:
        for res in ex.map(_worker, [(s, n, bool(only), args.js, t) for s in todo for t in ((0, TICKS) if s >= EP.STATE else (0,))]):
            for _p, checks, bad, count, lines in res:
                r.n += checks
                r.bad += bad
                total.update(count)
                print('\n'.join(lines))
    r.notes.append(str(dict(total)))
    return r


TESTS = {'statewhole': test_statewhole}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('states', nargs='*')
    ap.add_argument('--n', type=int, default=500)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if test_statewhole(a, ET.Result, ET.run_js, a.states).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
