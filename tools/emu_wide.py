"""methodwide of tools/emu_tests.py: the pet's methods that tools/emu_methods.py's world cannot answer, in the wider one of
tools/emu_states.py (ledges, a hart, toys in reach, bowls, the gift list), and those that need a world of their own.

    python tools/emu_wide.py [--n N] [--no-js] [name ...]        (the names given: in full)"""
from emu import Emu  # noqa: F401
import struct

import emu_methods as EM
import emu_plans as EP
import emu_states as ES
from emu_plans import canon, s32

METHODS = '''beonledge1 jumptoledge2 jumptospriteledge2 sitonspriteledge1 detachsprites setgrabbing hold endcontrolsprite setpetiamcarrying
    bumpanytoys bumpnearbytoys handlecatnipped getholetoburyinto getholetodigup getbasketnearby getpillowweweredroppedon getotherpetinbasket
    getinitialbasketpeektype iloveyoumom ifoffscreenthenanimateonscreen lookatrandompoint endusertugtoytugging getclosetoy'''.split()
EM.ARGS.update({'beonledge1': {0: ['ledge', 'ledge2']}, 'jumptoledge2': {0: ['ledge', 'ledge2'], 1: [6, 7, 8]}, 'jumptospriteledge2': {0: ES.SPRITES[1:], 1: [6, 7, 8]},
                'sitonspriteledge1': {0: ES.SPRITES[1:]}, 'detachsprites': {0: [-1, -1, 0, 5], 1: [0x29A, 0x29A, 30]}, 'setpetiamcarrying': {0: ['none', 'pa', 'pb']},
                'setgrabbing': {0: ['none', 'cursor', 'cursor', 'pa', 'ta'], 1: ['none', 'me', 'pb']},
                'hold': {0: ['pa', 'pb', 'ta', 'tb', 'mouse'], 1: [0], 2: [0, 1, -1], 3: [1003, 5, 0], 4: [0, 4, -1]}, 'handlecatnipped': {0: [0, 1]}})
FIELDS = {'32FC': ['none', 'pa', 'ta', 'mouse'], '3320': ES.EP.SPR, '3C40': ['none', 'cursor', 'cursor', 'pa'], '3C60': ['none', 'pa'], '3F38': ['none', 'ta', 'tb'],
          '4940': ['none', 'ta']}
OWN = ('endcontrolsprite', 'setpetiamcarrying', 'getpetiamcarrying')
GRAB = 0x006431F8                                        # AlpoSprite::s_UserGrab, an XTSmartPtr


class World(ES.World, EM.World):
    def __init__(self):
        for f, dom in FIELDS.items():
            EP.FPTR[f] = dom
        EP.FBYTE += type(EP.FBYTE)(['3BA2', '3BC4'])
        for f in (*FIELDS, '3BA2', '3BC4', '3B70', '3B74', '3C18'):
            if f not in EP.FIELDS:
                EP.FIELDS.append(f)
        EP.OWN_PORT += OWN
        super().__init__()
        e = self.e
        self.spec.update(getisbehind=['b', ['s', 'b'], 0], getisinside=['b', ['s'], 0])
        for va, n, k in ((0x0042A1B0, 'endstackedsprite', 1), (0x0042A080, 'setstackedsprite', 4)):
            t = self._trap('fn', n, 'v', k, 4 * k, False)
            e.write(va, b'\xE9' + e.i32le(t - va - 5) if hasattr(e, 'i32le') else b'\xE9' + (t - va - 5).to_bytes(4, 'little', signed=True))
        for off, va in ((0x104, 0x00459F50), (0x724, 0x00490440)):     # EndControlSprite, SetPetIAmCarrying: the original's own
            e.w32(e.u32(self.addr['me']) + off, va)

    def extra(self, put):
        super().extra(put)
        self.stack, self.moves = None, {}
        self.e.write(self.ff + 0x1C, b'\x9A\x99\x99\x3E')              # the level of the user's tugging, 0.3
        v = self.o.pick('usergrab', ['none', 'me', 'ta'])
        for i, x in enumerate((0x0059A840, GRAB, GRAB, 0 if v == 'none' else self.addr[v])):
            self.e.w32(GRAB + 4 * i, x)

    def _changed(self, old, new):
        out = super()._changed(old, new)
        v = self._ptr(self.e.u32(GRAB + 0xC))
        if v != self.o.pick('usergrab', ['none', 'me', 'ta']):
            out['usergrab'] = v
        out.update((k, round(v, 12)) for k, v in self.moves.items() if v != (self.o.value('getspeed', k[:2], []) if k[3:] == 'speed' else 0.0))
        if self.stack and self.stack != [[], 'none']:
            out['stack'] = self.stack
        return out

    def do_getisbehind(self, ecx, w):
        return self.o.value('getisbehind', self._ptr(ecx), [self._ptr(w[0])])

    def do_getisinside(self, ecx, w):
        n = self._ptr(ecx)
        return int(n in EP.PETS and w[0] and self.o.pick('host|' + n, ES.HOSTS) == self._ptr(w[0]))

    def do_getgrabable(self, ecx, w):
        return self._ptr(ecx) in EP.TOYS[:2] and self.o.value('getgrabable', self._ptr(ecx), [])

    def do_getistoyz(self, ecx, w):
        return self._ptr(ecx) in EP.TOYS[:2]

    def do_setdirty(self, ecx, w):
        return 0

    def do_endstackedsprite(self, ecx, w):
        self.stack = [[], 'none']

    def do_setstackedsprite(self, ecx, w):
        self.stack = self.stack or [[], 'none']
        i = s32(w[3])
        if s32(w[2]) == 0:
            self.stack[0] += ['none'] * (i + 1 - len(self.stack[0]))
            self.stack[0][i] = self._ptr(w[1])
        elif s32(w[2]) == 1:
            self.stack[1] = self._ptr(w[1])

    def do_setspeed(self, ecx, w):
        self.moves[self._ptr(ecx) + '.speed'] = struct.unpack('<d', struct.pack('<2I', *w[:2]))[0]

    def do_setangle(self, ecx, w):
        self.moves[self._ptr(ecx) + '.angle'] = struct.unpack('<d', struct.pack('<2I', *w[:2]))[0]


def python_side(spec):
    w = ES.python_side(spec)
    w.do_getisbehindcase = lambda b: bool(w.o.value('getisbehind', b._n, ['case']))
    plain = w.changed

    def changed(old):
        out = plain(old)
        v = w.nm(w.pet.run.vars.get('sUserGrab'))
        if v != w.o.pick('usergrab', ['none', 'me', 'ta']):
            out['usergrab'] = v
        for n in EP.TOYS[:2]:
            for k, f, was in (('speed', 's3BD8', w.o.value('getspeed', n, [])), ('angle', 's3BE0', 0.0)):
                if w.sp[n]['vars'].get(f, was) != was:
                    out['%s.%s' % (n, k)] = round(w.sp[n]['vars'][f], 12)
        v = w.pet.s['vars']
        s = [[w.nm(x) for x in v.get('ballz_stacked', ())], w.nm(v.get('ballz_stacked1'))]
        if s != [[], 'none']:
            out['stack'] = s
        if w.pet.s.get('flag') and not w.o.field('me', '3B7C'):
            out['me.3B7C'] = 1
        return out
    w.changed = changed
    prepare = w.prepare

    def more(c):
        prepare(c)
        v = w.o.pick('usergrab', ['none', 'me', 'ta'])
        run = w.pet.run
        run.vars['sUserGrab'] = None if v == 'none' else w.sp[v]
        run.crib, run.xstage, run.props, run.case = [], None, {}, None
        run.area_remove = lambda sp: run.area.remove(sp)
        run.number_sprites = lambda: w.log.append(['movealpotohere', w.nm(run.area[-1]), w.draws])
        for n in EP.TOYS[:2]:
            w.sp[n]['toy'] = 'x'
            w.sp[n]['vars']['f3667'] = bool(w.o.value('getgrabable', n, []))
            if w.o.pick('hosted|' + n, [0, 0, 1]) == 0:
                run.area.append(w.sp[n])
    w.prepare = more

    def method(fn, c):
        if c['method'] == 'hold':                        # its own order: sprite, ball, shift, stack, free
            s, shift, stack, ball, free = c['args']
            c = dict(c, args=[s, ball, shift, stack, free])
        a = [w.sp[x] if isinstance(x, str) else tuple(x) if isinstance(x, list) else x for x in c['args']]
        return EM.norm(fn(w.b['me'], *a), c['sig'], w.nm)
    w.method = method
    return w


def _worker(job):
    if not EM._W:
        ES.begin()
        w = World()
        EP.EXTRA['wide'] = 1
        ms = EM.methods()
        for k in ('setgrabbing', 'hold', 'endcontrolsprite'):          # the port has no use for their answer
            ms[k] = (*ms[k][:4], ('v', ms[k][4][1]))
        EM._W.update(methods=ms, ends=EP.ends(), w=w, py=python_side(w.spec))
    return EM._worker(job)


def test_methodwide(args, Result, run_js, only=()):
    from collections import Counter
    from concurrent.futures import ProcessPoolExecutor
    r = Result("the pet's methods in the wider world")
    names = [canon(x) for x in only] or METHODS
    n = args.n if only else max(24, args.n // 5)
    jobs = [(names[i::8], n, bool(only), args.js) for i in range(min(8, len(names)))]
    with ProcessPoolExecutor(min(4, len(jobs))) as ex:
        res = [x for l in ex.map(_worker, jobs) for x in l]
    total = Counter()
    for _va, checks, bad, count, lines in sorted(res, key=lambda x: x[0]):
        r.n += checks
        r.bad += bad
        total.update(count)
        print('\n'.join(lines))
    r.notes.append(str(dict(total)))
    return r


TESTS = {'methodwide': test_methodwide}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*')
    ap.add_argument('--n', type=int, default=500)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if test_methodwide(a, ET.Result, ET.run_js, a.names).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
