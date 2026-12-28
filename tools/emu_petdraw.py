"""petdraw of tools/emu_tests.py: three PetSprite methods beside the drawing, each run over many ticks on one pet whose
fields stay from tick to tick:

    HandleBlinking 0x004BAF00     the eyelids and the wait, 4 blinks and more
    HandleCaseZSort 0x004BB0D0    the hand walks over the case's bottom edge; with the original's own GetHandBorderPoint
                                  0x004BB6B0, SetHandBorderPoint 0x004BB7B0, IsSpriteJuxtaposedWithShelf1 0x0052EDA0, percentChance
    SnagHangDraw 0x00492BB0       the pet's rect put at the mouse

Made up, the same on all sides: the pet's and the case's rects, ball places, rotation, ages, the horizon, the state.

    python tools/emu_petdraw.py [--n N] [--no-js]"""
from emu import Emu  # noqa: I001
import random
import struct
import types

NS = types.SimpleNamespace
SHL, CASE, AREA, PET_VT = 0x00640A40, 0x00643E2C, 0x00643AD0, 0x0059EFC8
FIELDS = {'f3E34': 0x3E34, 'f3E3C': 0x3E3C, 'f4928': 0x4928, 'f4930': 0x4930, 'f3DEC': 0x3DEC, 'f3DF0': 0x3DF0, 'f3DF4': 0x3DF4, 'f3DF8': 0x3DF8,
          'f3DFC': 0x3DFC, 'f3E00': 0x3E00, 'f3E04': 0x3E04, 'f3B90': 0x3B90}
BYTES = {'f3E38': 0x3E38, 'f3E39': 0x3E39, 'f4924': 0x4924, 'f3E10': 0x3E10}


def centre(r):
    return [int((r[0] + r[2]) / 2), int((r[1] + r[3]) / 2)]


def moved(r, x, y):
    cx, cy = centre(r)
    return [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy]


def s32(v):
    return v - (1 << 32) if v >> 31 else v


class World:
    """The original."""

    def __init__(self):
        e = self.e = Emu()
        self.pet, self.case, self.area, self.host = e.alloc(0x5000), e.alloc(0x5000), e.alloc(0x100), e.alloc(0x100)
        self.shl, self.info, self.bio, self.rects, self.pt = e.alloc(0x800), e.alloc(0xA00), e.alloc(0x100), e.alloc(0x40), e.alloc(8)
        th = lambda f, n: e.stub(lambda _e, a: int(f(*[s32(v) for v in a]) or 0), n, 'thiscall')  # noqa: E731
        v = e.alloc_bytes(e.read(PET_VT, 611 * 4))
        c = lambda k: lambda *a: self.c[k]  # noqa: E731
        for off, n, f in ((0x28, 0, lambda: self._rect(0)), (0x2C, 1, self._setrect), (0x34, 1, lambda p: self._point(p, centre(self.r[0]))),
                          (0x38, 3, lambda p, x, y: self._setpoint(0, p, x, y)), (0xE8, 1, lambda u: u + 100), (0xEC, 1, lambda m: self.now['air'][m == 16]),
                          (0xF8, 2, lambda p, b: self._point(p, self.ball(b))), (0x18C, 1, c('dog')), (0x220, 0, c('grabbing')),
                          (0x2A8, 6, lambda *a: self.add('sound', *a[1:])), (0x314, 0, c('asleep')), (0x334, 1, lambda s: self.now['held']),
                          (0x354, 0, c('here')), (0x378, 1, lambda s: self.now['rot']), (0x45C, 0, c('newborn')), (0x460, 0, c('infant')),
                          (0x718, 2, lambda s, k: self.c['age']), (0x81C, 1, lambda k: self.add('petsound', k))):
            e.w32(v + off, th(f, n))
        e.w32(self.pet, v)
        v = e.alloc(0x400)
        for off, n, f in ((0x28, 0, lambda: self._rect(1)), (0x34, 1, lambda p: self._point(p, centre(self.r[1]))),
                          (0x38, 3, lambda p, x, y: self._setpoint(1, p, x, y)), (0x1B0, 1, lambda k: self.add('fixrects', k)),
                          (0x29C, 3, lambda p, x, y: self.add('velocity', x, y))):
            e.w32(v + off, th(f, n))
        e.w32(self.case, v)
        v = e.alloc(0x100)
        e.w32(v + 0x6C, th(lambda p: self.c['horizon'], 1))
        e.w32(self.area, v)
        for i, off in ((0, 0x2C), (1, 0x58)):              # biorhythms 1 and 2
            v = e.alloc(0x20)
            e.w32(v + 0xC, th(lambda i=i: self.c['bio'][i], 0))
            e.w32(self.bio + off, v)
        e.w32(self.info + 0x9B0, self.bio)
        slot = e.slot_of['__RTDynamicCast']                # Host -> AlpoSprite
        e.write(slot, b'\xC3')
        e.handlers[slot] = lambda: self.host if self.c['host'] == 2 else 0
        for va, n, f in ((0x0042A050, 2, lambda p, b: self.c['size']), (0x0042A880, 4, lambda p, st, r, b: self._point(p, self.ball(b)))):
            t = th(f, n)
            e.write(va, b'\xE9' + struct.pack('<i', t - va - 5))
        for g, p in ((SHL, self.shl), (CASE, self.case), (AREA, self.area)):
            e.w32(g, p)

    def add(self, *a):
        self.log.append(list(a))
        return 0

    def ball(self, b):
        o = self.now['balls'][{106: 0, 107: 1, 108: 2, 109: 3, 103: 1}[b]]
        return [self.r[0][0] + o[0], self.r[0][1] + o[1]]

    def _rect(self, i):
        self.e.write(self.rects + 16 * i, struct.pack('<4i', *self.r[i]))
        return self.rects + 16 * i

    def _point(self, p, v):
        self.e.write(p & 0xFFFFFFFF, struct.pack('<2i', *v))
        return p

    def _setrect(self, p):
        self.r[0] = list(struct.unpack('<4i', self.e.read(p & 0xFFFFFFFF, 16)))

    def _setpoint(self, i, p, x, y):
        self.r[i] = moved(self.r[i], x, y)
        return p

    def run(self, c):
        e, o = self.e, self.pet
        self.c, self.log, self.r = c, [], [list(c['rect']), list(c['case'])]
        vt = e.u32(o)
        e.write(o, bytes(0x5000))
        e.w32(o, vt)
        for d, w in ((FIELDS, e.w32), (BYTES, e.w8)):
            for k, off in d.items():
                w(o + off, c['f'].get(k, 0) & 0xFFFFFFFF)
        e.write(o + 0x3228, struct.pack('<2i', *c['lids']))
        e.w32(o + 0x3080, 1)                               # XBallz: its two methods are answered here
        e.w32(o + 0x4B74, self.info)
        e.w32(o + 0x3B68, self.host if c['host'] else 0)
        link = o + 0x3B80
        e.write(link, struct.pack('<4I', 0x00597764, link, link, 0))
        e.write(self.case + 0x130, struct.pack('<I', e.alloc_words([0, 0x4E00 - 0x130])))
        e.write(self.case + 0x4E00, struct.pack('<3I', 0x00597764, self.case + 0x4E00, self.case + 0x4E00))
        e.w32(self.shl + 0x30, c['shl30'])
        e.w8(self.shl + 0x2B, c['saver'])
        e.holdrand = c['seed']
        out = []
        for i, t in enumerate(c['ticks']):
            self.now, self.log = t, []
            self.r = [[v + d for v, d in zip(self.r[0], t['move'] * 2)], self.r[1]]
            e.w32(self.shl + 0x360, c['frame'] + i)
            e.w32(o + 0x3D0C, t['state'])
            e.write(self.shl + 0x2F8, struct.pack('<2i', *t['mouse']))
            e.w8(o + 0x3B7C, 0)
            e.call({'blink': 0x004BAF00, 'zsort': 0x004BB0D0, 'snag': 0x00492BB0}[c['fn']], this=o)
            z = e.u32(o + 0x3B8C)
            assert z in (0, self.case)
            out.append([[e.s32(o + v) for v in FIELDS.values()], [e.u8(o + v) for v in BYTES.values()], [e.s32(o + 0x3228), e.s32(o + 0x322C)],
                        self.r[0], self.r[1], int(z == self.case), e.u8(o + 0x3B7C), self.log, e.holdrand])
        return out


def python_side(c):
    import petbrain
    from goalmanager import MsvcRand
    b = petbrain.Brain.__new__(petbrain.Brain)
    log, now = [], {}
    rng = MsvcRand(c['seed'])
    case = NS(s={'id': 'case', 'rect': list(c['case'])}, fix_rects=lambda k: log.append(['fixrects', int(k)]),
              set_velocity=lambda x, y: log.append(['velocity', x, y]))
    case.get_draw_point = lambda: centre(case.s['rect'])
    case.set_draw_point = lambda x, y: case.s.update(rect=moved(case.s['rect'], x, y))
    sp = {'id': 'me', 'rect': list(c['rect']), 'flag': False, 'vars': {}}
    lids = list(c['lids'])
    for k in (*FIELDS, *BYTES):
        setattr(b, k, c['f'].get(k, 0))
    ball = lambda n: [sp['rect'][0] + now['balls'][{106: 0, 107: 1, 108: 2, 109: 3, 103: 1}[n]][0],  # noqa: E731
                      sp['rect'][1] + now['balls'][{106: 0, 107: 1, 108: 2, 109: 3, 103: 1}[n]][1]]
    vars(b).update(
        rng=rng, sprite=sp, f3B80=None, f3B8C=None, f3B7C=0, cursor_sprite='mouse', shl=NS(b2B=c['saver'], f360=0), f3E20=0,
        pet=NS(s=sp, run=NS(case=case, rng=rng), xb=NS(ball_size=lambda nbs, n: c['size'])),
        vm=NS(nbs={'lids': lids, 'ball_scale': 256}, env=NS(shl_30=c['shl30'])),
        is_sprite_being_held_by_cursor1=lambda s: bool(now['held']), is_shelf_here=lambda: bool(c['here']), state=lambda: now['state'],
        get_grabbing=lambda: 'x' if c['grabbing'] else None, host_alpo=lambda: 'x' if c['host'] == 2 else None,
        get_sprite_rotation1=lambda s: now['rot'], get_is_newborn=lambda: bool(c['newborn']), get_is_infant=lambda: bool(c['infant']),
        get_pet_biorhythm2=lambda k: c['age'], biorhythm=lambda k: c['bio'][k - 1], area_horizon_at=lambda x, y: c['horizon'],
        get_adj_value=lambda k: c['dog'], play_sound_index=lambda *a: log.append(['sound', *a]),
        map_and_play_pet_sound=lambda k: log.append(['petsound', k]), get_if_paw_is_in_air=lambda m: bool(now['air'][m == 16]),
        map_from_uball=lambda u: u + 100, get_ball_point=lambda s, n: ball(n), sprite_rect=lambda s: s['rect'],
        get_sprite_location1=lambda s: now['mouse'], get_draw_point=lambda: centre(sp['rect']),
        set_draw_point=lambda x, y: sp.update(rect=moved(sp['rect'], x, y)), set_draw_rect=lambda r: sp.update(rect=list(r)))
    awake = petbrain.GM.are_we_asleep
    petbrain.GM.are_we_asleep = lambda _b: bool(c['asleep'])
    out = []
    try:
        for i, t in enumerate(c['ticks']):
            now.clear()
            now.update(t)
            log.clear()
            sp['rect'] = [v + d for v, d in zip(sp['rect'], t['move'] * 2)]
            sp['flag'] = False
            b.shl.f360 = c['frame'] + i
            {'blink': b.handle_blinking, 'zsort': b.handle_case_z_sort, 'snag': b.snag_hang_draw}[c['fn']]()
            out.append([[getattr(b, k) for k in FIELDS], [int(getattr(b, k)) for k in BYTES], list(lids), list(sp['rect']), list(case.s['rect']),
                        int(b.f3B8C is case.s), int(sp['flag']), [list(x) for x in log], rng.seed])
    finally:
        petbrain.GM.are_we_asleep = awake
    return out


def cases(n, seed=11):
    rng = random.Random(seed)
    R, C = rng.randint, rng.choice
    bit = lambda p=.5: int(rng.random() < p)  # noqa: E731
    out = []
    for i in range(n):
        fn = ('zsort', 'zsort', 'blink', 'snag')[i % 4]
        case = [R(100, 400), R(100, 300)]
        case += [case[0] + R(120, 260), case[1] + R(100, 200)]
        w, h = R(60, 160), R(60, 160)
        side = C((-1, 1))                                  # the hand comes from above (-1) or below the edge
        balls = [[R(0, w), R(h // 2, h)] for _ in range(4)]
        x = R(case[0] - 60, case[2] - w + 60)
        y = case[3] - balls[0][1] + side * R(0, 14)
        frame = R(1, 5000)
        ticks = []
        vx, vy, held, rot = R(-4, 4), -side * R(0, 4), 0, R(-128, 127)
        state = C((1, 5, 0x41, 0x41, 0x10, 0xD, 9, 0xA, 0x2C, 0x2F, 0x30)) if bit(.3) else 0x33
        for _ in range({'zsort': 25, 'blink': 260, 'snag': 3}[fn]):
            if bit(.12):
                vx, vy = R(-6, 6), R(-5, 5)
            if bit(.08):
                rot = R(-128, 127)
            held = bit(.5) if held else bit(.03)
            ticks.append({'move': [vx, vy], 'held': held, 'rot': rot, 'state': state, 'air': [bit(.3), bit(.3)], 'mouse': [R(-5, 1030), R(-5, 770)],
                          'balls': [list(q) for q in balls]})
        hand = [x + balls[0][0], y + balls[0][1]]
        f = {'f4924': bit(.93), 'f3E10': bit(.05), 'f3DEC': hand[0], 'f3DF0': hand[1], 'f4930': C((0, 0, 0, 1, 2)), 'f3DFC': C((0, 0, 1, -2)),
             'f3E00': C((0, 0, 1, -1)), 'f3E04': 7, 'f3B90': -1, 'f3E34': C((0, 0, 3, -1)), 'f3E38': bit(.2), 'f3E39': bit(.6), 'f3E3C': R(0, 60)}
        out.append({'fn': fn, 'seed': R(1, 1 << 30), 'case': case, 'rect': [x, y, x + w, y + h], 'f': f, 'lids': [R(0, 100), R(0, 100)], 'frame': frame,
                    'ticks': ticks, 'saver': bit(.04), 'shl30': bit(.8), 'here': bit(.95), 'grabbing': bit(), 'host': C((0, 0, 0, 0, 1, 1, 2)), 'dog': bit(),
                    'newborn': bit(.08), 'infant': bit(.08), 'age': C((0, 49, 50, 99, 100, 150, 300)), 'asleep': bit(.2), 'bio': [R(90, 100), R(80, 95)],
                    'horizon': C((0, 0, 0, case[3] - 75, case[3] - 74)), 'size': R(0, 60)})
    return out


def test_petdraw(args, Result, run_js):
    from collections import Counter
    r = Result('HandleBlinking, HandleCaseZSort, SnagHangDraw')
    w = World()
    cs = cases(max(400, args.n))
    js = run_js([{'kind': 'petdraw', 'cases': cs}])[0] if args.js else None
    seen = Counter()
    for i, c in enumerate(cs):
        emu = w.run(c)
        for t in emu:
            seen.update([c['fn'], *('%s %s' % (c['fn'], x[0]) for x in t[7])])
            if c['fn'] == 'zsort':
                seen.update(['zsort met %d' % t[0][2], 'z %d' % t[0][-1]])
        for who, got in (('py', python_side(c)), ('js', js[i] if js else None)):
            if got is not None:
                k = next((k for k, (a, b) in enumerate(zip(emu, got)) if a != b), None)
                r.n += len(emu) - 1
                r.check(k is None and len(got) == len(emu), '' if k is None else '%s %s case %d tick %d: emu %s port %s' % (who, c['fn'], i, k, emu[k], got[k]))
    r.notes.append(str(dict(sorted(seen.items()))))
    return r


TESTS = {'petdraw': test_petdraw}


def main(argv):
    import argparse
    import emu_tests as ET
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=400)
    ap.add_argument('--no-js', dest='js', action='store_false')
    a = ap.parse_args(argv)
    return 0 if test_petdraw(a, ET.Result, ET.run_js).report() else 1


if __name__ == '__main__':
    import sys
    sys.exit(main(sys.argv[1:]))
