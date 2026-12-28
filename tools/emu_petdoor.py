"""doorstate of tools/emu_tests.py: the pet door's states under Unicorn against both ports, in the fake world of
tools/emu_plans.py: StateEnterPetDoor 0x004A3720 (0xD), StatePreExitPetDoor 0x004A15B0 (0xE), StateWaitBehindPetDoor
0x004A22E0 (0xF), StateExitPetDoor 0x004A2DC0 (0x10).

What this world has more than that one: 0, 1 or 2 doors (Area_CollectDoors 0x004A8130 answered, the rand() that picks
one real), each with its state, lock and rect, SetOpen / PlaySoundIndex / the Host's MoveAlpoInside logged; the pets of
the area with and without those inside hosts (GetHostList's flags 2 and 0); the crib; the case's push; the pet's own
banner events; g_ShlGlobals +0x2C8, +0x360, +0x4D8.

    python tools/emu_petdoor.py [--n N] [--no-js]        DOORSTATE=0F: this state alone, in full"""
import os
import re
import struct
from collections import Counter

from emu import Emu, EmuError  # noqa: F401
import emu_plans as EP
from emu_plans import PETS, STATE, s32

STATES = (0xD, 0xE, 0xF, 0x10)
GONE = {0x71: ('enter_backyard', 0x00530390, None), 0x72: ('reset_pet', 0x0051B5F0, None),      # run like states, no enter / exit
        0x73: ('set_should_i_be_deleted', 0x0054F750, 1)}
RECTS = {'door': EP.DOOR, 'door2': [500, 301, 561, 420]}
BYTES = ['384', 'E4C', 'F04']                            # Fudgers' aim-on bytes
DOORS = {'states': STATES, 'rects': RECTS, 'n': [1, 1, 1, 2, 2, 2, 0], 'state': [0, 0, 1, 2], 'others': [[], ['pa'], ['pb'], ['pa', 'pb']],
         'area': [[], ['me'], ['pa', 'me'], ['me', 'pb'], ['pb', 'me', 'pa']], 'events': [1, 2, 7], 'clip': {
             'clip_on': ['32A0'], 'clip_top': ['32A4'], 'clip_bottom': ['32B8'], 'clip_rect': ['32A8', '32AC', '32B0', '32B4']}}
OWN = {'lookat'}
SHL2 = {'360': [0, 0x4EB, 0x4EC, 5000], '4D8': [0, 0, 1]}
PET_OR_NONE = ['none', 'pa', 'pb']


def setup():
    """This process's emu_plans tables, for these states."""
    if EP.DOORS:
        return
    EP.DOORS = DOORS
    EP.CRASHES.update(dict.fromkeys((0x004A17F7, 0x004A31A3, 0x004A32DB, 0x0053048B), 'OB-38'))   # FindPetById(+0x4904) finds none
    EP.SHL.update(SHL2)
    EP.OWN_PORT += tuple(OWN)
    EP.LOG_ONLY += type(EP.LOG_ONLY)(['setShouldIBeDeleted'])
    EP.FPTR['4B30'] = PET_OR_NONE
    EP.FPTR['3CE4'] = PET_OR_NONE
    EP.FIELDS += ['3CE4'] if '3CE4' not in EP.FIELDS else []
    EP.STATE_PET = {k: [p for p in v if p - STATE not in STATES] for k, v in EP.STATE_PET.items()}
    EP.FDOM.update({'4B80': [330, 330, 530, 12], '4B84': [160, 160, 360, 7], '4B34': [0x13, 0x3E, 0x7F, 0x86, 0x86],
                    '4B78': [0, 0, 1, 1, 2, 4, 5, 6, 11], '3B90': [-1, 0, 2]})
    EP.FBYTE += BYTES
    EP.FIELDS += [b for b in BYTES if b not in EP.FIELDS]
    for s in STATES:
        EP.STATE_NEAR[STATE + s] = [0xD, 0xE, 0xF, 0x10, 0x11]


class Answers:
    """What the door world is asked, by the Oracle o."""
    def __init__(self, o):
        self.o = o

    def doors(self):
        return ['door', 'door2'][:self.o.pick('doors', DOORS['n'])]

    def door(self, n):
        return self.o.pick('door.state|' + n, DOORS['state']), self.o.pick('door.locked|' + n, [0, 1])

    def others(self):
        return self.o.pick('otherpets', DOORS['others'])

    def in_area(self):
        return self.o.pick('areapets', DOORS['area'])

    def f2C8(self):
        return self.o.pick('shl|2C8', ['none', 'me', 'pa', 'pb'])

    def carrying(self, dep):
        """GetPetIAmCarrying: mostly the dependent it should be."""
        return dep if self.o.pick('mine', [0, 1, 1, 1, 1]) else self.o.pick('mine|', PET_OR_NONE)


class World(EP.World):
    def __init__(self):
        super().__init__()
        e = self.e

        def patch(va, name, pops):
            t = self._trap('fn', name, 'v', 0, pops, False)
            e.write(va, b'\xE9' + struct.pack('<i', t - va - 5))
        patch(0x004A8130, 'collectdoors', 0)
        patch(0x0048B060, 'collectpets', 0)
        patch(0x0048B340, 'collecthosts', 0)
        patch(0x00562570, 'setopen', 8)
        patch(0x0054A610, 'movealpotohost', 12)
        patch(0x0054B160, 'getarea', 4)
        patch(0x0054B3B0, 'pusheventtoallpetz', 0)
        patch(0x00471460, 'warning', 0)
        patch(0x00444050, 'setdefaultaimrate', 16)
        self.dtor = e.alloc_words([self._trap('fn', 'eventdtor', 'v', 0, 4, False)])
        self.thunk = {}                                  # (pet, enter, exit) -> the method of `this` pet
        for _n, va, arg in GONE.values():
            code = b'\x8B\x4C\x24\x04' + (b'' if arg is None else b'\x6A' + bytes([arg])) + b'\xE8'
            at = self.thunk[va] = e.alloc(32)
            e.write(at, code + struct.pack('<i', va - at - len(code) - 4) + b'\xC3')
        e.w32(e.u32(self.addr['me']) + 0x44C, self._trap('fn', 'fullyinit', 'v', 0, 0, False))
        self.crib = self.shl + 0x640
        host = self.shl + 0x680                          # the doors' Host vtable: slot 0x14 MoveAlpoInside
        e.w32(host + 0x14, self._trap('fn', 'movealpoinside', 'v', 0, 8, False))
        for n in RECTS:
            e.w32(self.addr[n] + 0x3430, host)
            e.write(self.addr[n] + 0x3C70, struct.pack('<4i', *RECTS[n]))
        e.w32(0x00640A48, self.shl + 0x600)              # g_DlgGlobals: +0x24 the dialog
        e.w32(self.shl + 0x624, 0x1234)
        slot = e.slot_of['PostMessageA']
        e.write(slot, b'\xC2\x10\x00')
        e.handlers[slot] = self._post
        self.clean = e.read(EP.OBJS, len(self.clean))

    def run(self, va, c, consts, null=None):
        return super().run(self.thunk.get(va, va), c, consts, null)

    def do_fullyinit(self, ecx, w):
        return 1

    def do_eventdtor(self, ecx, w):
        self.had -= 1
        return 0

    def do_emslot4(self, ecx, w):
        return self.add('initemotions', self._ptr(w[0]), [])

    def _post(self):
        a = [self.e.u32(self.e.reg('esp') + 4 + 4 * i) for i in range(4)]
        assert a[0] == 0x1234 and a[2:] == [0x84A50000, 0], a
        self.log.append(['postmessage', 'me', a[1], self.e.rand_calls])
        return 1

    def extra(self, put):
        """The rest of the memory, before a case runs."""
        e, o = self.e, self.o
        self.q = q = Answers(o)
        self.hosted = {}
        for n in RECTS:
            state, locked = q.door(n)
            put(self.addr[n], 0x3C68, state)
            put(self.addr[n], 0x3C6E, locked, 1)
        v = q.f2C8()
        put(self.shl, 0x2C8, 0 if v == 'none' else self.addr[v])
        n = o.pick('events', DOORS['events'])
        ev = e.alloc(0x240 * n)
        for i in range(n):
            e.w32(ev + 0x240 * i, 100 + i)
        put(self.addr['me'], 0x3650, ev)
        put(self.addr['me'], 0x3654, n)
        put(self.addr['me'], 0x3B6C, 1, 1)
        for off in (0x3CDC, 0x3CE0):                     # its link list: alone
            put(self.addr['me'], off, self.addr['me'] + 0x3CD8)
        n = o.pick('queue', [0, 1, 2])                   # the events not handled yet: a destructor each
        put(self.addr['me'], 0x4B4C, e.alloc_words([w for _ in range(n) for w in [self.dtor] + [0] * 9] or [0]))
        put(self.addr['me'], 0x4B50, n)
        self.had = n
        anc = e.alloc(0x40)
        e.write(anc + 0x30, bytes([o.pick('pure', [0, 1])]))
        e.w32(self.petzinfo['me'] + 0x5BBA4, anc)

    def _list(self, at, names):
        """A pfvector of pointers."""
        e = self.e
        p = e.alloc_words([self.addr[n] for n in names] or [0])
        e.write(at, struct.pack('<3I', p, len(names), len(names)))
        return len(names)

    def do_collectdoors(self, ecx, w):
        assert w[3:5] == [2, 0]
        return self._list(w[1], self.q.doors())

    def do_collectpets(self, ecx, w):
        assert w[3:5] == [0, 0]
        return self._list(w[1], self.q.in_area())

    def do_collecthosts(self, ecx, w):
        assert w[3:5] == [0, 0]
        return self._list(w[1], self.q.in_area())

    def do_getotherpetsprites(self, ecx, w):             # (pfvector<XTSmartPtr<CharacterSprite *>> &, EChrz)
        assert self.name[ecx] == 'me' and s32(w[1]) == -1
        e, names = self.e, self.q.others()
        p = e.alloc(16 * len(names) + 1)
        for i, n in enumerate(names):
            e.write(p + 16 * i, struct.pack('<4I', 0x0059A9C8, p + 16 * i, p + 16 * i, self.addr[n]))
        e.write(w[0], struct.pack('<3I', p, len(names), len(names)))
        return int(bool(names))

    def do_setopen(self, ecx, w):
        return self.add('setopen', self.name[ecx], [w[0], w[1] & 0xFF])

    def do_movealpoinside(self, ecx, w):
        assert w[1] == 0
        return self.add('movealpotohost', self._ptr(w[0]), [self.name[ecx - 0x3430]])

    def do_getarea(self, ecx, w):
        assert self.e.read_cstr(w[0]) == b'Crib', self.e.read_cstr(w[0])
        return self.crib

    def do_movealpotohost(self, ecx, w):
        if w[1] == self.crib:
            assert s32(w[2]) == -1
            return self.add('movealpotohost', self._ptr(w[0]), ['crib'])
        assert w[2] == 0
        self.hosted[self._ptr(w[0])] = self.name[w[1] - 0x3430]
        return 0

    def do_setcontrolsprite(self, ecx, w):
        return self.add('setcontrolsprite', self.name[ecx], [self._ptr(w[0])] + [s32(v) for v in w[1:5]])

    def do_playsoundindex(self, ecx, w):                 # (ret, index, flags, volume, pan, pitch)
        return self.add('playsoundindex', self.name[ecx], [s32(v) for v in w[1:6]])

    def do_setvelocity(self, ecx, w):
        return self.add('setvelocity', self.name[ecx], [s32(v) for v in w[1:3]])

    def do_pusheventtoallpetz(self, ecx, w):
        return self.add('pusheventtoallpetz', 'me', [w[0]] + [self._ptr(v) for v in w[1:4]])

    def do_warning(self, ecx, w):
        return self.add('warning', 'me', w[:3])

    def do_setdefaultaimrate(self, ecx, w):
        return self.add('setdefaultaimrate', 'me', [ecx - self.addr['me']] + w[:4])

    def do_getpetiamcarrying(self, ecx, w):
        dep = next((n for n in PETS if self.o.field(n, '3698') == self.o.field('me', '4904')), 'none')
        return 0 if (v := self.q.carrying(dep)) == 'none' else self.addr[v]

    def do_getdrawrect(self, ecx, w):                    # XSprite::GetDrawRect: a pointer to its own
        at = self.e.alloc(16)
        self.e.write(at, struct.pack('<4i', *self.o.value('getspritedrawrect1', self.name[ecx], [self.name[ecx]])))
        return at

    def _changed(self, old, new):
        out = super()._changed(old, new)
        at = self.addr['me'] + 8 - EP.OBJS
        if old[at:at + 4] != new[at:at + 4]:
            out['me.8'] = struct.unpack_from('<i', new, at)[0]
        out.pop('me.4B50', None)
        if struct.unpack_from('<i', new, self.addr['me'] + 0x4B50 - EP.OBJS)[0] == 0 and self.o.pick('queue', [0, 1, 2]):
            out['queue'] = self.had
        for n, h in self.hosted.items():
            out[n + '.host'] = h
        return out


def python_side(spec):
    """emu_plans' Python side with the doors."""
    import banner as BN
    w = EP.python_side(spec)
    ev = w.do_ev

    class Obj:
        def __init__(self, **k):
            self.__dict__.update(k)

    def add(name, recv, *a):
        w.log.append([name, recv, *a, w.draws])

    def prepare(c):
        q = w.q = Answers(w.o)
        me = w.b['me']
        w.doors = {n: Obj(rect=list(RECTS[n]), state=q.door(n)[0], locked=q.door(n)[1],
                          set_open=lambda s, h, n=n: add('setopen', n, s, int(h)),
                          move_alpo_inside=lambda b, n=n: add('movealpotohost', b._n, n),
                          play_sound=lambda i, n=n: add('playsoundindex', n, i, 0, 100, 0, 0)) for n in RECTS}
        w.pet.s = w.sp['me']

        w.pet.s['z'] = None
        w.pet.run.case = Obj(set_velocity=lambda x, y: add('setvelocity', 'case', x, y),
                             play_sound=lambda _r, i: add('playsoundindex', 'case', i, 0, 100, 0, 0))
        w.pet.run.event = lambda s, what, *a: add(what, 'me', *a)
        w.pet.run.banner = Obj(events=list(range(32)), s_bevent=None)
        me.__dict__.update(infant=bool(w.o.value('getisinfant', 'me', [])),
                           bevents=[100 + i for i in range(w.o.pick('events', DOORS['events']))])
        for n in PETS:
            w.b[n].__dict__['pet_id'] = w.o.field(n, '3698')
        me.petzinfo.saved = {'ancestry': {'flags': w.o.pick('pure', [0, 1])}}
        v = q.f2C8()                                     # the port keeps the sprite or its brain there
        w.o.shl_sprites = {'f2C8': None if v == 'none' else w.o.pick('brain', [w.sp[v], w.b[v]])}

    def finish(out):
        if w.b['me'].__dict__.get('events_q') == [] and w.o.pick('queue', [0, 1, 2]):
            out['queue'] = 0
        if out.get('shl.2C8') == w.q.f2C8():
            del out['shl.2C8']
        if w.pet.run.banner.s_bevent is not None:
            out['banner'] = w.pet.run.banner.s_bevent
        z = w.pet.s['z']
        if z is not None and z != w.b['me'].__dict__.get('f3B70'):
            out['z'] = z
        for n in PETS:
            d = w.b[n].__dict__
            for k, f in DOORS['clip'].items():
                for g, x in zip(f, d[k] if k == 'clip_rect' else [d[k]]) if k in d else ():
                    if int(x) != w.o.field(n, g):
                        out['%s.%s' % (n, g)] = int(x)
            if 'host' in d:
                out[n + '.host'] = w.nm(d['host'])

    def do_ev(b, what, *a):
        if what == 'postMessage':
            add('postmessage', 'me', a[0])
        elif what == 'fudger.setDefaultAimRate':
            add('setdefaultaimrate', b._n, *a)
        elif what == 'fudger.setAimOff':
            setattr(b, 'f%X' % (a[0] + 0x34), a[1])
        elif what != 'banner.BEvent':
            ev(b, what, *a)

    def carrying(b):
        dep = next((n for n in PETS if w.o.field(n, '3698') == w.o.field('me', '4904')), 'none')
        return w.sp[w.q.carrying(dep)]
    w.prepare, w.finish, w.do_ev = prepare, finish, do_ev
    w.do_collectdoors = lambda b: [w.doors[n] for n in w.q.doors()]
    w.do_pickdoor = lambda b: (lambda d: d[(w.rng.rand() >> 2) % len(d)] if d else None)(w.do_collectdoors(b))
    w.do_getotherpetsprites = lambda b, kind: [w.sp[n] for n in w.q.others()]
    w.do_petsinarea = lambda b: [w.sp[n] for n in w.q.in_area()]
    w.do_getpetiamcarrying = carrying
    w.do_petrect = lambda b: w.o.value('getspritedrawrect1', b._n, [b._n])
    w.do_setclip = lambda b, r, top, bottom: b.__dict__.update(clip_on=1, clip_top=top, clip_bottom=bottom, clip_rect=list(r))
    w.do_movealpotohere = lambda b: add('movealpotohere', b._n)
    w.do_movealpotocrib = lambda b: add('movealpotohost', b._n, 'crib')
    w.do_setcontrolsprite = lambda b, sp, ball, free: add('setcontrolsprite', b._n, w.nm(sp), 0, 0, ball, free)
    w.do_hostcarried = lambda b, x: setattr(x, 'host', b)
    w.do_leavehost = lambda b: None
    w.do_supressnextautotransition = lambda b: add('supressnextautotransition', b._n)
    w.do_setfudgernow = lambda b, off, v: add('setfudgernow', b._n, off, v)
    w.do_alposetdrawpoint = lambda b, x, y: add('setdrawpoint', b._n, x, y)
    w.do_pusheventtoallpetz = lambda b, i, *sp: add('pusheventtoallpetz', b._n, i, *[w.nm(x) for x in sp])
    assert BN
    return w


def states():
    """{state: (function, VA from its docstring)}"""
    import inspect
    import sceneanim  # noqa: F401
    import petbrain as PB
    out = {}
    for s in STATES:
        fn = PB.STATES[s]
        out[s] = (fn, int(re.search(r'Execute\s+0x(00[0-9A-F]{6})', inspect.getdoc(fn)).group(1), 16))
    for s, (name, va, _arg) in GONE.items():
        def fn(b, enter, exit_, f=getattr(PB.Brain, name)):
            f(b)
        fn.__name__ = name
        out[s] = (fn, va)
    return out


def _worker(job):
    s, n, full, js = job
    import emu_tests
    setup()
    if not EP._W:
        w = World()
        EP._W.update(states=states(), ends=EP.ends(), w=w, py=python_side(w.spec))
    return EP.run_plan(EP._W['w'], EP._W['py'], STATE + s, n, full, emu_tests.run_js if js else None)


def test_doorstate(args, Result, run_js):
    from concurrent.futures import ProcessPoolExecutor
    r = Result('the pet door states')
    only = os.environ.get('DOORSTATE')
    todo = [int(x, 16) for x in only.split(',')] if only else [*STATES, *GONE]
    n = args.n if only else max(400, args.n)
    total = Counter()
    with ProcessPoolExecutor(min(4, len(todo))) as ex:
        for _p, checks, bad, count, lines in ex.map(_worker, [(s, n, bool(only), args.js) for s in todo]):
            r.n += checks
            r.bad += bad
            total.update(count)
            print('\n'.join(lines))
    r.notes.append(str(dict(total)))
    return r


TESTS = {'doorstate': test_doorstate}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    ok = True
    for t in TESTS.values():
        ok &= t(a, ET.Result, ET.run_js).report()
    return 0 if ok else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
