"""methodbody of tools/emu_tests.py: the pet's methods that the plan, goal and state bodies call, one at a time, under
Unicorn against both ports, in the fake world of tools/emu_plans.py.

A method runs as the original's own code; the virtuals it calls in turn are emu_plans.py's traps (answered by a hash of
the question, or logged).  Its own arguments are drawn per case.  Compared: the answer, the log, every pet and token
field, the rand state.  So each level is checked against the level below, and that one by its own case here or by
the tests with real memory in tools/emu_world.py.

    python tools/emu_methods.py [--n N] [--no-js] [name ...]      (the names given: in full)"""
import copy
import os
import re
import struct
from collections import Counter

from emu import EmuError
import inspect
from unicorn import UcError
import emu_plans as EP
from emu_plans import Left, NAMES, PETS, canon, s32

METHOD = 0x4000                                          # c['plan'] of a method's case
SPRITES = ['pa', 'pb', 'ta', 'tb', 'mouse', 'cursor', 'none', 'me']
PETARG = ['pa', 'pb']
# method: {argument index: domain}
ARGS = {'mappetsound': {0: range(-1, 60)}, 'mapandplaypetsound': {0: range(-1, 60)}, 'cued': {0: range(32)}, 'newstate': {0: [0, 1, 4, 8, 9, 10, 11, 16, 17, 18, 33, 34, 35]}, 'mapfromuneutral': {0: range(24)}, 'mapfromuaction': {0: range(0x2D8)}, 'trytotargetanedge6': {0: [1, 2, 5, 5]},
        'pushuaction': {0: range(0x2D8)}, 'pushlayereduaction': {0: range(0x2D8)}, 'getpetbiorhythm2': {1: range(20)}}
WORD = ('getdependentid',)                               # answers in ax
WORLD = 'reads real sprites: worldbody'
BY_HAND = 'read by hand against the disassembly: '
SKIP = {'getnewssprop': 'makes a toy from a DLL', 'returnssprop': 'deletes a toy', 'setused': BY_HAND + 'writes the user\'s record',
        'dobasketclipping': BY_HAND + 'clip rectangles', 'initpettingmodes': BY_HAND + 'a table in the exe', 'setpettingmode': BY_HAND + 'a table in the exe',
        'amianadulttoyouof': 'asks another pet: AmIAnAdultToYou is compared', 'caseisinhere': 'GetIsInHere asked of the case, not of the pet: worldbody, IsShelfHere0',
        **{k: 'asks another sprite: its own method is compared' for k in (
            'pusheventto', 'getpetbiorhythm2of', 'getmycompatibilitywithyou', 'getrootedof', 'vslot264', 'getdrawpointof', 'getgrabbingof')},
        **dict.fromkeys('''getdrawpoint drawpoint getcontrolsprite getpetcurrentstate1 spriteadjvalue getgrabbing getspeed spritespeed
            setspritedrawpoint setdrawpoint alposetdrawpoint getspritelocation1 getspritedrawrect1 isspritebeingheldbythispetormouse2
            getspriterotation1 getanglebetweensprites2 getspritedrawpointlog amioverlappingwithsprite1'''.split(), WORLD),
        'ifoffscreenthenanimateonscreen': 'in methodwide', 'getourcombinedcompatibility': 'always 100', 'resetstack': 'resets a Fudger, then the script VM (scriptvm.py)', 'emotion': 'as getoverallemotionvalue', 'playdogaction4': 'as playdogaction4full'}


def _bound(g):
    def f(self, *a):
        return g(*a)
    f.__doc__, f.__signature__ = g.__doc__, inspect.Signature(
        [inspect.Parameter('self', inspect.Parameter.POSITIONAL_ONLY)] + list(inspect.signature(g).parameters.values()))
    return f


def norm(v, sig, nm):
    """The port's answer in the original's shape: [the answer, then what it writes through its pointers]."""
    outs = any(k in EP.OUT for k in sig[1])
    if sig[0] == 'v' and not outs:
        return []
    if sig[0] == 's' and v is None:
        return ['none']
    if sig[0] == 'b' and outs:
        if v is None or v is False or isinstance(v, (tuple, list)) and v[0] is False:
            return [0]
        if isinstance(v, (tuple, list)) and not isinstance(v[0], bool) and isinstance(v[0], int):
            return [1] + flat(v, nm)
    return flat(v, nm)


def of_other(m):
    """The port's extra first argument is the sprite whose method it is."""
    return bool(m[4]) and sum(p.kind != p.KEYWORD_ONLY for p in inspect.signature(m[1]).parameters.values()) - 1 == sum(k not in EP.OUT for k in m[4][1]) + 1 and \
        'pt' not in m[4][1] and 'ipt' not in m[4][1]


def methods():
    """{canonical name: (python name, function, VA, class of `this`, return, argument kinds)}"""
    import sceneanim  # noqa: F401  (first: the toy modules import each other in a circle)
    import hostchar  # noqa: F401  (its methods replace Brain's stand-ins; else the set depends on who imported it before)
    import petbrain as PB
    from image import Image
    img = Image()
    sigs, ends = EP._signatures(), EP.ends()
    out = {}
    for k in dir(PB.Brain):
        if k.startswith('__'):
            continue
        f = inspect.getattr_static(PB.Brain, k)
        if isinstance(f, staticmethod):
            f = _bound(f.__func__)
        f = getattr(f, 'fget', None) or getattr(f, '__func__', None) or f
        if not inspect.isfunction(f):
            continue
        m = re.search(r'0x(00[45][0-9A-F]{5})', inspect.getdoc(f) or '')
        va = int(m.group(1), 16) if m else 0
        if va not in ends:
            continue
        sig = EP.parse_sig(sigs.get(va, ''))
        out[canon(k)] = (k, f, va, img.func_name(va), sig)
    return out


def flat(v, nm):
    if v is None:
        return []
    if isinstance(v, (tuple, list)):
        return [y for x in v for y in (['none'] if x is None else flat(x, nm))]
    if isinstance(v, (bool, int)):
        return [int(v)]
    return [v] if isinstance(v, float) else [nm(v)]


def tables():
    """The exe's UAction and pet sound tables as a Brain has them."""
    import petbrain as PB
    t = PB.load_tables('Catz/Calico')
    EP.TABLES.update(cat_ua=t['uaCat'], dog_ua=t['uaDog'], pet_sound=t['petSound'], breed_ua=t['breed'])


class World(EP.World):
    def __init__(self):
        super().__init__()
        tables()
        self.e.w32(self.e.u32(self.addr['me']) + 0x8D0, self._trap('pet', 'breeduaction', 'i', ['i'], 4, False))
        EP.OWN_PORT += ('mapfromuaction',)
        for off in (0x8B8,):
            self.e.w32(self.e.u32(self.addr['me']) + off, self.e.u32(EP.PET_VT + off))
        self.clean = self.e.read(EP.OBJS, len(self.clean))

    def code(self, va):
        """Where to run va: a copy when its entry is one of the traps."""
        if va not in self.original:
            return va
        at = self.e.alloc(0x400)
        for i in EP._cs().disasm(self.original[va], va):
            b = i.bytes
            if b[0] in (0xE8, 0xE9):
                b = b[:1] + struct.pack('<i', int(i.op_str, 16) - (at + i.address - va) - 5)
            self.e.write(at + i.address - va, b)
        return at

    def do_breeduaction(self, ecx, w):
        return EP.TABLES['breed_ua'][w[0] - 0x26C]

    def method(self, va, c):
        """Call the method -> its answer, flat."""
        e, a, outs = self.e, [], []
        ret, kinds = c['sig']
        vals = [x for v in c['args'][bool(c['of']):] for x in (v if isinstance(v, list) else [v])]
        buf = e.alloc(0x100)
        if ret in ('pt', 'rect', 'dpt'):
            a.append(buf)
        i = 0
        for n, k in enumerate(kinds):
            at = buf + 0x20 + 0x10 * n
            if k in EP.OUT:
                outs.append((k, at))
                a.append(at)
                continue
            v = vals[i]
            i += 1
            if k == 's':
                a.append(self.sprite(v, 'arg%d' % n))
            elif k == 'psp':
                e.w32(at + 0xC, self.sprite(v, 'arg%d' % n))
                a.append(at)
            elif k in ('pt', 'ipt'):
                w = vals[i]
                i += 1
                if k == 'pt':
                    a += [v, w]
                else:
                    e.write(at, struct.pack('<2i', v, w))
                    a.append(at)
            elif k == 'd':
                a.append(('d', v))
            else:
                a.append(v)
        self.log.clear()
        try:
            r = e.call(va, *a, this=self.addr[c['args'][0]] if c['of'] else self.addr['me'], ret_double=ret == 'd', max_insns=200000)
            return self.answer(r, ret, buf, outs, c['method'])
        except UcError as ex:
            raise Left(str(ex))

    def answer(self, r, ret, buf, outs, c):
        e = self.e
        if ret == 'v':
            r = []
        elif ret in ('pt', 'rect'):
            r = e.s32s(buf, 2 if ret == 'pt' else 4)
        elif ret == 'b':
            r = [r & 0xFF and 1]
            if outs and not r[0]:
                return r
        elif ret == 's':
            r = [self._ptr(r)]
        else:
            r = [r if ret == 'd' else s32(r) if c not in WORD else s32(r << 16) >> 16]
        for k, at in outs:
            r += [self._ptr(e.u32(at + 0xC))] if k == 'osp' else e.s32s(at, {'opt': 2, 'ort': 4}.get(k, 1))
        return r


def python_side(spec):
    w = EP.python_side(spec)

    def method(fn, c):
        a = [w.sp[x] if isinstance(x, str) else tuple(x) if isinstance(x, list) else x for x in c['args']]
        return norm(fn(w.b['me'], *a), c['sig'], w.nm)
    w.method = method
    return w


def cases(name, m, body, n, js=False):
    import random
    k, f, va, label, sig = m
    rng = random.Random(va)
    kinds = [x for x in sig[1] if x not in EP.OUT]
    ps = [p for p in list(inspect.signature(f).parameters.values())[1:]]
    out = []
    of = of_other(m)
    for i in range(n):
        args = [rng.choice(PETS if label.startswith('Pet') else SPRITES)] if of else []
        for q, kind in enumerate(kinds):
            dom = ARGS.get(name, {}).get(q)
            if dom:
                args.append(rng.choice(dom))
            elif kind in ('s', 'psp'):
                args.append(rng.choice(SPRITES))
            elif kind in ('pt', 'ipt'):
                p = [rng.choice(EP.XS), rng.choice(EP.YS)]
                args += [p] if len(ps) <= len(kinds) else p
            elif kind == 'b':
                args.append(rng.randrange(2))
            elif kind == 'd':
                args.append(rng.choice([0.0, 1.0, -3.5, 20.25]))
            else:
                args.append(rng.choice(body.consts))
        out.append({'plan': METHOD, 'goal': 0, 'step': 1, 'status': 1, 'seed': 1 + i, 'method': name, 'args': args, 'sig': sig, 'of': of})
    return out


def emulate(w, name, m, n):
    """The method's cases on the original's side -> what compare() needs."""
    e = w.e
    k, fn, va, label, sig = m
    end = _W['ends'][va]
    if va in w.original:                                 # its entry is a trap: a copy runs
        va, end = w.code(va), 0
        end = va + _W['ends'][m[2]] - m[2]
    body = EP.Body(e, va, end)
    body.fields(e)
    w.spec['getpetdoor'][2] = 0
    cover = set()

    def hit(uc, a, size, _):
        while size > 0 and a in body.ins:
            cover.add(a)
            size -= body.ins[a]
            a += body.ins[a]
    hk = e.uc.hook_add(w.block, hit, begin=va, end=max(va, end - 1))
    cs = cases(name, m, body, n * (1 + min(5, len(body.ins) // 60)))   # the longer ones need more
    want, left = [], Counter()
    for c in cs:
        try:
            want.append(w.run(va, c, body.consts))
        except (Left, EmuError):
            try:
                want.append(w.run(va, c, body.consts, 0))
            except (Left, EmuError) as ex:
                want.append(None)
                left['emu ' + re.sub(r'access at 0x[0-9A-F]{8}', 'access', str(ex))[:90]] += 1
    e.uc.hook_del(hk)
    job = {'kind': 'planBody', 'spec': copy.deepcopy(EP.js_spec(w.spec)), 'consts': body.consts, 'cases': cs}
    return (k, fn, va, label, sig), body, cs, want, left, cover, job


def eyes(log):
    """The port's 'eyes' event (tools/petfudge.py acts on it) as the Fudger calls it stands for."""
    import fudger as FG
    out = []
    for r in log:
        k = next((k for k in FG.EYE_PRESETS if 'eyes' + canon(k) == r[0]), None)
        h, t = FG.EYE_PRESETS.get(k, (None, None))
        out += [r] if k is None else [['setaimtarget', 'me', 0x1E0 + 0xB8 * i, v, r[-1]] for i, v in (
            (FG.F_LEYELID_H, h), (FG.F_REYELID_H, h), (FG.F_LEYELID_T, t), (FG.F_REYELID_T, t)) if v is not None]
    return out


def compare(w, py, name, em, js, full):
    (k, fn, va, label, sig), body, cs, want, left, cover, _job = em
    miss, bad = Counter(), []
    done = jdone = 0
    for i, (c, x) in enumerate(zip(cs, want)):
        if x is None:
            continue
        res = []
        try:
            res.append(('', py.run(fn, c, body.consts)))
            done += 1
        except Exception as ex:                          # noqa: BLE001
            left['py %s %s' % (type(ex).__name__, str(ex)[:80])] += 1
        if js is not None and isinstance(js[i], str):
            left['js ' + js[i][:110]] += 1
        elif js is not None:
            res.append(('JS ', js[i]))
            jdone += 1
        for who, got in res:
            if name[:4] == 'eyes':
                got = [eyes(got[0]), got[1], got[2]]
            d = EP.diff(x, got)
            if d:
                for null in (0, 1):
                    try:
                        if not EP.diff(w.run(va, c, body.consts, null), got):
                            d = ''
                            break
                    except (Left, EmuError):
                        pass
            if d:
                bad.append('%s%s 0x%08X %r seed %d: %s' % (who, name, va, c['args'], c['seed'], d))
                miss[who + (str(c['args']) + ' ' + d if full else re.sub(r"(?<![\w.])-?\d+\b", '#', d))] += 1
    lines = ['%08X %-38s %5d/%5d js %5d code %4d/%4d  miss %d' % (va, k, done, len(cs), jdone, len(cover), len(body.ins), len(bad))]
    lines += ['     left %5d %s' % (v, q) for q, v in left.most_common(40 if full else 4)]
    lines += ['     MISS %5d %s' % (v, q) for q, v in miss.most_common(40 if full else 4)]
    if full:
        lines.append('     not reached: %s' % EP._ranges(body.ins, cover))
    return va, done + jdone, bad, {'methods': int(done > 0), 'cases': len(cs), 'py': done, 'js': jdone, 'ins': len(body.ins), 'hit': len(cover)}, lines


_W = {}


def _worker(job):
    names, n, full, js = job
    import emu_tests
    if not _W:
        w = World()
        _W.update(methods=methods(), ends=EP.ends(), w=w, py=python_side(w.spec))
    w, out, em = _W['w'], [], {}
    for p in names:
        try:
            em[p] = emulate(w, p, _W['methods'][p], n)
        except Exception as ex:                          # noqa: BLE001
            out.append((0, 1, ['%s: %r' % (p, ex)], {}, ['%s: not run: %r' % (p, ex)]))
    got = emu_tests.run_js([em[p][-1] for p in em]) if js else [None] * len(em)
    return out + [compare(w, _W['py'], p, em[p], g, full) for p, g in zip(em, got)]


def todo():
    out = {}
    for name, m in methods().items():
        why = SKIP.get(name)
        if not m[4]:
            why = why or 'no signature'
        elif '?' in m[4][1] or m[4][0] in ('?', 'osp', 'dpt'):
            why = why or 'signature %s' % (m[4],)
        elif not re.match(r'(Pet|Character|Alpo|Script|X)Sprite::|XBallzSprite', m[3]):
            why = why or 'class ' + m[3]
        out[name] = why
    return out


def test_methodbody(args, Result, run_js, only=()):
    from concurrent.futures import ProcessPoolExecutor
    r = Result("the pet's methods")
    all_ = todo()
    names = [canon(x) for x in only] or [k for k, why in all_.items() if not why]
    n = args.n if only else max(24, args.n // 5)
    jobs = [(names[i::24], n, bool(only), args.js) for i in range(min(24, len(names)))]
    if len(names) < 9:
        jobs = [(names, n, bool(only), args.js)]
        res = [x for j in jobs for x in _worker(j)]
    else:
        with ProcessPoolExecutor(4) as ex:
            res = [x for l in ex.map(_worker, jobs) for x in l]
    total = Counter()
    for _va, checks, bad, count, lines in sorted(res, key=lambda x: x[0]):
        r.n += checks
        r.bad += bad
        total.update(count)
        print('\n'.join(lines))
    r.notes.append(str(dict(total)))
    if not only:
        r.notes += ['not run here: %-36s %s' % (k, why) for k, why in all_.items() if why]
    return r


TESTS = {'methodbody': test_methodbody}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*')
    ap.add_argument('--n', type=int, default=1000)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if test_methodbody(a, ET.Result, ET.run_js, a.names).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
