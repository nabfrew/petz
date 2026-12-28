"""worldbody of tools/emu_tests.py: the queries a pet asks about the sprites around it, under Unicorn against both ports.

tools/emu_methods.py traps every virtual; here the sprites are real: genuine vtables, draw rects (+0x140), adjectives
(+0x3AC8), Host lists (+0x3430: +0x110 data, +0x114 count) with their back pointers (+0x3B68), control sprites (+0x32FC),
the grab (+0x3C40).  So a question runs with every question it asks in turn.  Supplied by the harness: __RTDynamicCast
and, as constants per sprite, the virtuals that toy DLLs override (IsBasketLike, GetRooted, GetNonGrabbableFlyingSprite,
GetIsDependent) and SetUsed (nothing).

    python tools/emu_world.py [--n N] [--no-js] [name ...]"""
import random
import struct
from collections import Counter

from emu import Emu, EmuError
from emu_plans import AREA_VT, CASE_VT, G_AREA, G_CASE, G_CURSOR, G_SHL, PET_VT, TOY_VT

MOUSE_VT, CURSOR_VT = 0x0059E2C4, 0x0059D630
BASE, OBJ = 0x64000000, 0x5000
IDS = ['me', 'pa', 'pb', 'mouse', 't0', 't1', 't2', 't3', 't4', 'case', 'cursor']
PETS, TOYS = IDS[:3], IDS[4:9]
VTS = {'pet': PET_VT, 'mouse': MOUSE_VT, 'toy': TOY_VT, 'case': CASE_VT, 'cursor': CURSOR_VT}
CONST = {0x138: 'dependent', 0x244: 'basket', 0x264: 'rooted', 0x268: 'flying'}
ADJ = 0x40
S, SN, I, B = 's', 'sn', 'i', 'b'                        # argument kinds: a sprite, a sprite or NULL, an int, a bool
# name: (VA, port method, argument kinds, answer: b i s pt rect list v)
QUERIES = {
    'GetSpriteLocation1': (0x0052E630, 'get_sprite_location1', [SN], 'pt'),
    'GetSpriteDrawRect1': (0x0052E920, 'get_sprite_draw_rect1', [SN], 'rect'),
    'IsShelfHere0': (0x0052ED60, 'is_shelf_here', [], 'b'),
    'IsShelfMinimized0': (0x0052ED30, 'is_shelf_minimized', [], 'b'),
    'IsSpriteInShelf1': (0x0052ECA0, 'is_sprite_in_shelf1', [SN], 'b'),
    'IsSpriteJuxtaposedWithShelf1': (0x0052EDA0, 'is_sprite_juxtaposed_with_shelf1', [SN, B], 'b'),
    'GetSpriteRotation1': (0x0052F2C0, 'get_sprite_rotation1', [S], 'i'),
    'GetAngleBetweenSprites2': (0x0052E6F0, 'get_angle_between_sprites2', [SN, SN], 'i'),
    'GetDistanceToSprite1': (0x0052E550, 'get_distance_to_sprite1', [SN], 'i'),
    'GetSpriteSpeed1': (0x0052E830, 'get_sprite_speed1', [SN], 'i'),
    'AmIOverlappingWithSprite1': (0x0052F240, 'am_i_overlapping_with_sprite1', [SN], 'b'),
    'AmIAttachedToSprite1': (0x0052F160, 'am_i_attached_to_sprite1', [SN], 'b'),
    'IsSpriteBeingHeldByAPetOrMouse1': (0x0052E9F0, 'is_sprite_being_held_by_a_pet_or_mouse1', [S], 'b'),
    'IsSpriteBeingHeldByCursor1': (0x0052EBF0, 'is_sprite_being_held_by_cursor1', [SN], 'b'),
    'IsSpriteBeingHeldBySprite2': (0x0052EC20, 'is_sprite_being_held_by_sprite2', [S, S], 'b'),
    'IsSpriteBeingHeldByThisPetOrMouse2': (0x0052EC50, 'is_sprite_being_held_by_this_pet_or_mouse2', [S, S], 'b'),
    'GetSpriteHoldingSprite1': (0x0052F180, 'get_sprite_holding_sprite1', [SN], 's'),
    'GetWhatThisSpriteIsHolding1': (0x0052F1A0, 'get_what_this_sprite_is_holding1', [SN], 's'),
    'IsSpriteInContainer1': (0x0052EEA0, 'is_sprite_in_container1', [SN], 'b'),
    'IsSpriteInStrongContainer1': (0x0052EF40, 'is_sprite_in_strong_container1', [SN], 'b'),
    'IsSpriteInThisContainer2': (0x0052F0B0, 'is_sprite_in_this_container2', [SN, SN], 'b'),
    'GetAllToys': (0x0052F780, None, [B, 'host', 'out', B, B], 'list'),
    'GetOtherPetSprites': (0x00531C50, None, ['out', 'chrz'], 'list'),
    'GetOtherSuitablePet': (0x00531EA0, 'get_other_suitable_pet', ['osp', 'chrz'], 'osp'),
    'GetHoleToBuryInto': (0x00530E30, 'get_hole_to_bury_into', [], 's'),
    'GetHoleToDigUp': (0x00531040, 'get_hole_to_dig_up', [], 's'),
    'GetBasketNearby': (0x00531240, 'get_basket_nearby', [], 's'),
    'GetHoardingSprite': (0x0051CE70, 'get_hoarding_sprite', [], 's'),
    'GetCloseToy': (0x0051D920, 'get_close_toy', [SN], 's'),
    'BumpNearbyToys': (0x0051D750, 'bump_nearby_toys', [], 'v'),
}

# The ports' None is g_EmptySprite here, at (0, 0), as every caller read passes it; for a NULL the original takes the pet's
# own place (0x0052E63B)
PLACES = ('GetSpriteLocation1', 'GetSpriteDrawRect1', 'GetAngleBetweenSprites2', 'GetDistanceToSprite1')
EMPTY_VT, G_EMPTY = 0x0059C550, 0x00644018               # AlpoSprite's vtable (Sprite_Util overrides none of what is asked)


def scene(rng):
    """One room as plain data: both ports and the emulator are built from it."""
    def rect(k=60):
        x, y = rng.randrange(-20, 700), rng.randrange(-20, 500)
        return [x, y, x + rng.randrange(k), y + rng.randrange(k)]
    c = {'case': rng.choice([None, 0, 0, 1, 2]), 'case_in': rng.random() < 0.8, 'shl': [rng.randrange(640) for _ in range(4)],
         'f4908': [rng.randrange(640), rng.randrange(480)], 'f3E08': rng.choice([0x82, 40]), 'sp': {}, 'area': []}
    for n in IDS:
        kind = 'pet' if n in PETS else 'toy' if n in TOYS else n
        if kind == 'case' and c['case'] is None or n in ('pb', 'mouse', 't3', 't4') and rng.random() < 0.3:
            continue
        s = c['sp'][n] = {'kind': kind, 'rect': rect(), 'adj': [-1] * ADJ, 'held': None, 'host': 'area', 'eopen': 0, 'grabbed': False,
                          'heading': rng.randrange(-128, 128), 'rot': rng.randrange(-128, 128), 'state': rng.randrange(4),
                          'speed': rng.choice([0.0, 0.75, 3.5, 12.0]), 'grabable': rng.random() < 0.8,
                          'closed': rng.randrange(2), **{k: kind == 'toy' and rng.random() < 0.2 for k in CONST.values()}}
        a = s['adj']
        if kind == 'pet':
            a[0], a[1] = 0, rng.randrange(2)
            a[7] = 0x12 if a[1] else 0x10
            s['dependent'] = rng.random() < 0.3
            s['eopen'] = 3
        elif kind == 'mouse':
            a[0], a[1], s['eopen'] = 0, 2, 3
        elif kind == 'toy':
            a[0] = 6
            a[2] = rng.choice([0x10, 0x10, 10, 10, 0x1C, 0x21, 0x1B, 3, 5])
            a[8] = rng.choice([0, 1, 0x40, 0x63, 0x64])
            s['eopen'] = rng.choice([None, None, None, 0, 1, 3])
        elif kind == 'case':
            s['eopen'] = 3
    if 'case' in c['sp'] and not c['case_in']:
        c['sp']['case']['host'] = None
    sp = c['sp']
    boxes = [n for n in sp if n[0] == 't' and sp[n]['eopen'] is not None] + ['case'] * ('case' in sp)
    for n in sp:
        if n[0] != 't' and n not in ('pa', 'pb'):
            continue
        r = rng.random()
        if r < 0.25 and boxes:
            b = rng.choice(boxes)
            up = b
            while up in sp and up != n:                  # no circles
                up = sp[up]['host']
            if up != n:
                sp[n]['host'] = b
        elif r < 0.5:
            h = rng.choice([x for x in PETS + ['mouse'] if x in sp and x != n])
            if sp[h]['held'] is None and sp[h]['host'] == 'area' and (n[0] == 't' or sp[n]['held'] is None):
                sp[h]['held'] = n
                if h != 'mouse' or rng.random() < 0.5:
                    sp[n]['host'] = h
    free = [n for n in sp if n[0] == 't' and sp[n]['host'] == 'area']
    if 'cursor' in sp:
        sp['cursor']['grabable'] = False                 # CursorSprite::CursorSprite 0x00533442
    if free and rng.random() < 0.4:
        sp[rng.choice(free)]['grabbed'] = True
    order = [n for n in sp if n != 'cursor']
    rng.shuffle(order)
    c['order'] = order                                   # every Host list is in this order
    return c


def children(c, host):
    return [n for n in c['order'] if c['sp'][n]['host'] == host]


def draw_args(q, c, rng):
    names = list(c['sp'])
    out = []
    for k in QUERIES[q][2]:
        if k == S:
            out.append(rng.choice(names))
        elif k == SN:
            out.append(rng.choice(names + ['none']))
        elif k == B:
            out.append(rng.randrange(2))
        elif k == 'host':
            out.append(rng.choice(['none', 'none'] + [n for n in names if c['sp'][n]['eopen'] is not None and n != 'cursor']))
        elif k == 'chrz':
            out.append(rng.choice([-1, -1, 0, 1, 2]))
        else:
            out.append(None)
    return out


class World:
    def __init__(self):
        self.e = e = Emu()
        e.init_math()
        e.uc.mem_map(BASE, 0x100000)
        self.addr = {n: BASE + i * OBJ for i, n in enumerate(IDS)}
        top = BASE + len(IDS) * OBJ
        self.vts, self.lists, self.area, self.shl, self.link = top, top + 0x10000, top + 0x18000, top + 0x19000, top + 0x1A000
        self.name = {}
        for n in IDS:
            self.name[self.addr[n]] = self.name[self.addr[n] + 0x3430] = n
        self.name[self.area] = 'area'
        code = top + 0x1B000                             # `mov eax, 0/1; ret` and `ret 4`
        e.write(code, b'\xB8\0\0\0\0\xC3' + b'\x90' * 10 + b'\xB8\1\0\0\0\xC3' + b'\x90' * 10 + b'\xC2\4\0')
        self.code = code
        cast = e.stub(self._cast, 5)
        e.write(0x00584FA2, b'\xE9' + struct.pack('<i', cast - 0x00584FA7))
        self.vt = {}
        for k, v in VTS.items():
            self.vt[k] = e.read(v, 0x98C if k in ('pet', 'mouse') else 0x2DC)
        self.empty = top + 0x1C000                       # g_EmptySprite: an empty rect at (0, 0), in no host
        self.size = self.empty + OBJ - BASE
        e.write(self.empty, struct.pack('<I', EMPTY_VT))
        e.w32(self.empty + 0x130, self.link)
        for j, x in enumerate((0x00597764, self.empty + 0x4F00, self.empty + 0x4F00)):
            e.w32(self.empty + 0x4F00 + 4 * j, x)
        self.name[self.empty] = self.name[self.empty + 0x3430] = 'none'
        e.w32(G_EMPTY, self.empty)
        e.w32(self.link + 4, 0x4F00 - 0x130)             # the virtual base table: the XDLink far from the rect
        self.blank = e.read(BASE, self.size)

    def _cast(self, e, a):
        n = self.name.get(a[0])
        if a[0] == 0:
            return 0
        if n is None:
            raise EmuError('cast of 0x%08X' % a[0])
        to = e.read_cstr(a[3] + 8).decode()
        if to == '.?AVArea@@':
            return self.area if n == 'area' else 0
        if to == '.?AVAlpoSprite@@':
            return 0 if n == 'area' else self.addr[n]
        if to == '.?AVPetSprite@@':
            return self.addr[n] if n in PETS else 0
        raise EmuError('cast to ' + to)

    def build(self, c):
        m = bytearray(self.blank)

        def put(at, v, f='<I'):
            struct.pack_into(f, m, at - BASE, v if f == '<d' or f == '<i' else v & 0xFFFFFFFF)
        lists = self.lists

        def host(at, kids, eopen, slotted=False):
            nonlocal lists
            put(at + 8, 1)
            m[at + 0x109 - BASE] = slotted
            put(at + 0x10C, eopen)
            if slotted:
                kids = kids[:1] or [None]
            put(at + 0x110, lists)
            put(at + 0x114, len(kids))
            put(at + 0x118, len(kids))
            for k in kids:
                put(lists, self.addr[k] if k else 0)
                lists += 4
        for i, (n, s) in enumerate(c['sp'].items()):
            a, vt = self.addr[n], self.vts + i * 0x1000
            v = bytearray(self.vt[s['kind']])
            for off, k in CONST.items():
                if off != 0x138 or n in PETS:
                    struct.pack_into('<I', v, off, self.code + 16 * bool(s[k]))
            struct.pack_into('<I', v, 0x278, self.code + 32)
            m[vt - BASE:vt - BASE + len(v)] = v
            put(a, vt)
            put(a + 0x130, self.link)
            for j, x in enumerate((0x00597764, a + 0x4F00, a + 0x4F00)):
                put(a + 0x4F00 + 4 * j, x)
            struct.pack_into('<4i', m, a + 0x140 - BASE, *s['rect'])
            struct.pack_into('<%di' % ADJ, m, a + 0x3AC8 - BASE, *s['adj'])
            put(a + 0x32FC, self.addr[s['held']] if s['held'] else 0)
            m[a + 0x3667 - BASE] = s['grabable']
            put(a + 0x3BD8, s['speed'], '<d')
            put(a + 0x3C40, self.addr['cursor'] if s['grabbed'] else 0)
            put(a + 0x3B68, 0 if s['host'] is None else self.area if s['host'] == 'area' else self.addr[s['host']] + 0x3430)
            if s['kind'] == 'toy':
                m[a + 0x3C74 - BASE] = s['closed']
            if s['kind'] == 'mouse':
                put(a + 0x3D08, 0x0059E25C)              # its StateMachine
                put(a + 0x3D0C, s['state'])
            put(a + 0x32DC, s['heading'])
            put(a + 0x31F8, s['rot'])
            if s['eopen'] is not None and n != 'cursor':
                host(a + 0x3430, children(c, n), s['eopen'], n in PETS or n == 'mouse')
        me = self.addr['me']
        put(self.area, AREA_VT)
        host(self.area, children(c, 'area'), 3)
        put(me + 0x4908, c['f4908'][0])
        put(me + 0x490C, c['f4908'][1])
        put(me + 0x3E08, c['f3E08'])
        if 'case' in c['sp']:
            put(self.addr['case'] + 0x3C68, c['case'])
        struct.pack_into('<4i', m, self.shl + 0x2F8 - BASE, *c['shl'])
        put(self.shl + 0x274, 1)
        put(self.shl + 0x30, 1)
        e = self.e
        e.write(BASE, bytes(m))
        case = self.addr['case'] if 'case' in c['sp'] else 0
        grab = next((n for n, s in c['sp'].items() if s['grabbed']), None)
        for g, v in ((G_CURSOR, self.addr['cursor']), (G_CASE, case), (G_AREA, self.area), (G_SHL, self.shl), (0x00643D94, case),
                     (0x00643204, self.addr[grab] if grab else 0)):
            e.w32(g, v)
        return m

    def run(self, c):
        e = self.e
        m = self.build(c)
        va, _port, kinds, ret = QUERIES[c['q']]
        none = self.empty if c['q'] in PLACES else 0
        mark = e.heap_mark()
        buf = e.alloc(0x100)
        e.write(buf, bytes(0x100))
        args, out = [buf] if ret in ('pt', 'rect') else [], None
        for k, v in zip(kinds, c['args']):
            if k == 'out':
                out = buf + 0x20
                args.append(out)
            elif k == 'osp':
                out = buf + 0x20
                e.write(out, struct.pack('<4I', 0x0059A840, out, out, 0))
                args.append(out)
            else:
                args.append(self.addr[v] if v in self.addr else none if v == 'none' else v)
        e.holdrand, e.rand_calls = c['seed'], 0
        try:
            r = e.call(va, *args, this=self.addr['me'], max_insns=400000)
            who = lambda p: 'none' if p == 0 else self.name[p]           # noqa: E731
            if ret == 'b':
                r = r & 0xFF and 1
            elif ret == 'i':
                r = r - (1 << 32) if r & 0x80000000 else r
            elif ret == 's':
                r = who(r)
            elif ret in ('pt', 'rect'):
                r = e.s32s(buf, 2 if ret == 'pt' else 4)
            elif ret == 'list':
                data, n = e.u32(out), e.u32(out + 4)
                r = [who(e.u32(data + 16 * i + 12)) for i in range(n)]
            elif ret == 'osp':
                r = who(e.u32(out + 12))
            else:
                r = []
                now = e.read(BASE, self.size)
                for n in c['sp']:
                    a = self.addr[n] + 0x3BD8 - BASE
                    if now[a:a + 16] != bytes(m[a:a + 16]):
                        r += [n, *struct.unpack_from('<2d', now, a)]
        finally:
            e.heap_release(mark)
        return [r, e.rand_calls]


def py_run(c):
    """The Python port in the same room."""
    import petbrain as PB
    import spritesearch as SS
    from goalmanager import MsvcRand

    class Obj:
        def __init__(self, **k):
            self.__dict__.update(k)
    draws = [0]
    rng = MsvcRand(c['seed'])
    real = rng.rand

    def rand():
        draws[0] += 1
        return real()
    rng.rand = rand
    sp, beh = {}, {}
    for n, s in c['sp'].items():
        if n == 'cursor':
            sp[n] = SS.CURSOR
            continue
        v = {'adj': list(s['adj']), 'f3667': s['grabable'], 's3BD8': s['speed'], 's3BE0': 0.0, 'held': None, 'mouse_state': s['state'],
             'rooted': s['rooted'], 'basket': s['basket'], 's3C74': bool(s['closed'])}
        d = sp[n] = {'id': n, 'rect': list(s['rect']), 'vars': v}
        if s['kind'] == 'toy':
            d['toy'] = n
            beh[n] = Obj(non_grabbable_flying=bool(s['flying']))
        elif s['kind'] == 'mouse':
            d['mouse'], d['state'] = True, s['state']
            d['mouse_obj'] = Obj(vm=Obj(nbs={'rot': s['rot']}))
    run = Obj(rng=rng, beh=beh, vars={}, crib=[], case=None, cursor_rect=list(c['sp']['cursor']['rect']), mice=[],
              shl=Obj(**dict(zip(('f2F8', 'f2FC', 'f300', 'f304'), c['shl']))))
    for n, s in c['sp'].items():
        if s['kind'] == 'pet':
            b = object.__new__(PB.Brain)
            b.__dict__.update(pet=Obj(s=sp[n], run=run, brain=b, vm=Obj(nbs={'heading': s['heading']}), species=1 + s['adj'][1]), rng=rng,
                              sprite=sp[n], cursor_sprite=SS.CURSOR, get_is_dependent=lambda s=s: s['dependent'], shl=run.shl, f3CE4=None,
                              f4908=tuple(c['f4908']), f3E08=c['f3E08'], events=[])
            b.vm = b.pet.vm
            b.set_used = lambda *_: None
            sp[n]['pet'] = b.pet
    for n, s in c['sp'].items():
        if n == 'cursor':
            continue
        v = sp[n]['vars']
        v['held'] = sp[s['held']] if s['held'] else None
        kids = [sp[k] for k in children(c, n)]
        if s['kind'] in ('pet', 'mouse'):
            v['held_slot'] = kids[:1] or [None]
        elif s['eopen'] is not None:
            v['hosted'], v['eopen'] = kids, s['eopen']
        if s['kind'] == 'pet':
            b = sp[n]['pet'].brain
            b.f32FC = v['held']
        if s['grabbed']:
            run.vars['sUserGrab'] = sp[n]
    run.area = [sp[k] for k in children(c, 'area')]
    if 'case' in sp:
        run.case = Obj(s=sp['case'], size=c['case'], in_area=lambda: c['case_in'])
    b = sp['me']['pet'].brain
    a = [None if x == 'none' else sp.get(x, x) if isinstance(x, str) else x for x in c['args']]
    q, (_va, port, kinds, ret) = c['q'], QUERIES[c['q']]
    if q == 'GetAllToys':
        r = SS.get_all_toys(b, bool(a[0]), a[1], [], bool(a[3]), bool(a[4]))
    elif q == 'GetOtherPetSprites':
        r = SS.get_other_pet_sprites(b, [], a[1])[1]
    else:
        a = [x for x, k in zip(a, kinds) if k not in ('osp', 'chrz')]
        r = getattr(b, port)(*[bool(x) if k == B else x for x, k in zip(a, [k for k in kinds if k not in ('osp', 'chrz')])])
    nm = lambda x: 'none' if x is None else x if isinstance(x, str) else x['id']        # noqa: E731
    if ret == 'b':
        r = int(bool(r))
    elif ret in ('s', 'osp'):
        r = nm(r)
    elif ret in ('pt', 'rect'):
        r = list(r)
    elif ret == 'list':
        r = [nm(x) for x in r]
    elif ret == 'v':
        r = []
        for n, s in c['sp'].items():
            if n != 'cursor' and (sp[n]['vars']['s3BD8'], sp[n]['vars']['s3BE0']) != (s['speed'], 0.0):
                r += [n, sp[n]['vars']['s3BD8'], sp[n]['vars']['s3BE0']]
    return [r, draws[0]]


def close(x, y):
    """BumpNearbyToys' atan2 is the x87's (fpatan): one unit in the last place is not a difference."""
    return isinstance(y, list) and x[1] == y[1] and isinstance(x[0], list) and isinstance(y[0], list) and len(x[0]) == len(y[0]) and all(
        p == q or isinstance(p, float) and isinstance(q, (int, float)) and abs(p - q) < 1e-14 for p, q in zip(x[0], y[0]))


_W = []


def _worker(job):
    import emu_tests
    q, n, js = job
    if not _W:
        import sceneanim  # noqa: F401
        _W.append(World())
    w = _W[0]
    rng = random.Random(QUERIES[q][0])
    va, port, kinds, _ret = QUERIES[q]
    cs, want, left = [], [], Counter()
    for i in range(n):
        c = scene(rng)
        c.update(q=q, args=draw_args(q, c, rng), seed=rng.getrandbits(31))
        try:
            want.append(w.run(c))
            cs.append(c)
        except EmuError as ex:
            left['emu ' + str(ex)[:90]] += 1
    got = [('', [])]
    for c in cs:
        try:
            got[0][1].append(py_run(c))
        except Exception as ex:                          # noqa: BLE001
            got[0][1].append('%s %s' % (type(ex).__name__, ex))
    if js:
        jobs = {'kind': 'worldQuery', 'port': port, 'ret': QUERIES[q][3], 'kinds': kinds, 'cases': cs}
        got.append(('JS ', emu_tests.run_js([jobs])[0]))
    bad, checks = [], 0
    for who, res in got:
        for c, x, y in zip(cs, want, res):
            checks += 1
            if x != y and not close(x, y):
                bad.append('%s%s%r seed %d: original %r, port %r' % (who, q, c['args'], c['seed'], x, y))
    kinds_of = Counter(str(x[0]) for x in want)
    return q, len(cs), checks, bad, left, kinds_of


def test_worldbody(args, Result, run_js, only=()):
    from concurrent.futures import ProcessPoolExecutor
    r = Result("the pet's questions about real sprites")
    names = [q for q in QUERIES if not only or q in only]
    with ProcessPoolExecutor(3) as ex:
        for q, n, checks, bad, left, answers in ex.map(_worker, [(q, args.n, args.js) for q in names]):
            r.n += checks
            r.bad += bad
            print('%08X %-36s %5d cases, %d answers, %d mismatches%s' % (
                QUERIES[q][0], q, n, len(answers), len(bad), ''.join('\n     left %d %s' % (v, k) for k, v in left.items())))
            for b in bad[:6 if only else 2]:
                print('     ' + b[:260])
    return r


TESTS = {'worldbody': test_worldbody}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*')
    ap.add_argument('--n', type=int, default=300)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if test_worldbody(a, ET.Result, ET.run_js, a.names).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
