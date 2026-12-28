"""The growth blend in the emulator (tools/emu_tests.py `average` / `growth`): Linez objects built in
the original's memory from tools/lnz.py Linez ones, Linez::Average 0x0044E080 run on them and the
result read back; PetSprite::UpdateLinezFileStuff 0x0051AA30 with its callees replaced by recorders."""
import random
import struct

import lnz as LZ

AVERAGE, LINEZ_SIZE = 0x0044E080, 0x1E274
CACHE_SET = 0x0044E030                      # LinezCache::Set (refcounts of the parsed text: not modelled)
UPDATE = 0x0051AA30
WEIGHTS = (0, 1, 20, 50, 80, 99, 100)
# adult LNZ (its child from [Little one]): equal lists, other move lists (Bulldog, Labrador), other
# projections (Bunny), other add balls / paint lists / textures (the hosts)
FILES = ('Catz/Calico/LNZ/CA.lnz', 'Catz/Bunny/LNZ/BN.lnz', 'Dogz/Dalmatian/LNZ/DM.lnz',
         'Dogz/Labrador/LNZ/LR.lnz', 'Dogz/Bulldog/LNZ/BD.lnz')

INTS = (('bodyExtension', 0x118D8), ('faceExtension', 0x118DC), ('earExtension', 0x118E0),
        ('numBallz', 8), ('species', 0x18), ('defaultGlueBall', 0x322C), ('numAddGroups', 0x1510C))
PAIRS = (('legExtension', 0x118E4), ('headEnlargement', 0x118EC), ('feetEnlargement', 0x118F4),
         ('defaultScales', 0x118FC), ('headRotationLimits', 0x35B0), ('headTiltLimits', 0x35B8))
ARRAYS = (('thin', 0x11904), ('fat', 0x12104), ('fuzz', 0x1CA70), ('sizeDiff', 0x1D270), ('extraFuzz', 0x1DA70),
          ('color', 0xD7D4), ('baseColor', 0xDFD4), ('outlineColor', 0xE7D4), ('outlineType', 0xEFD4),
          ('group', 0xF7D4), ('bodyArea', 0x74))
MOVE = ('ball', 'x', 'y', 'z', 'key2')
PROJ = ('stationary', 'projected', 'amount')
ADD = (('base', 0), ('x', 4), ('y', 8), ('z', 0xC), ('color', 0x10), ('fuzz', 0x18), ('ballSize', 0x24),
       ('addGroup', 0x2C), ('texture', 0x30), ('sizeBaseBall', 0x34))


def fields(L):
    """What the comparison reads of a tools/lnz.py Linez (JSON: also the JS side's input / output)."""
    d = {k: getattr(L, k) for k, _ in INTS + PAIRS + ARRAYS if k != 'extraFuzz'}
    d['extraFuzz'] = getattr(L, 'extraFuzz', None) or [0] * 512
    d['omit'] = [bool(v) for v in L.omit]
    d['ballTexture'] = L.ballTexture
    d['numAddBallz'] = L.numAddBallz
    d['moves'] = [[m[k] for k in MOVE] for m in L.moves]
    d['projectBalls'] = [[p[k] for k in PROJ] for p in L.projectBalls]
    d['projectUsesAddBalls'] = bool(L.projectUsesAddBalls)
    d['addBalls'] = [[a[k] for k, _ in ADD] for a in L.addBalls]
    d['paint'] = [[[p['diameter'], p['fuzz'], p['color']] + list(p['dir']) for p in q] for q in L.paintBallz]
    d['adjust'] = {str(a['slot']): list(a['offset']) + [a['scale']] for a in L.clothingAdjust.values()}
    d['fur'] = None if L.fur is None else [100 if L.fur[k] is None else L.fur[k] for k in ('markingFactor', 'spotFactor')]
    return d


def linez_of(d):
    """The inverse: a Linez with those fields (the rest at the defaults)."""
    L = LZ.Linez(None, d['numBallz'])
    for k, _ in INTS + PAIRS + ARRAYS:
        v = d[k]
        setattr(L, k, list(v) if isinstance(v, list) else v)
    L.omit, L.ballTexture, L.numAddBallz = list(d['omit']), list(d['ballTexture']), d['numAddBallz']
    L.moves = [dict(zip(MOVE, m)) for m in d['moves']]
    L.projectBalls = [dict(zip(PROJ, p)) for p in d['projectBalls']]
    L.projectUsesAddBalls = d['projectUsesAddBalls']
    L.addBalls = [dict(zip([k for k, _ in ADD], a)) for a in d['addBalls']]
    L.paintBallz = [[{'diameter': p[0], 'fuzz': p[1], 'color': p[2], 'dir': list(p[3:])} for p in q] for q in d['paint']]
    L.clothingAdjust = {k: {'slot': int(k), 'offset': v[:3], 'scale': v[3]} for k, v in d['adjust'].items()}
    L.fur = None if d['fur'] is None else {'markingFactor': d['fur'][0], 'spotFactor': d['fur'][1]}
    return L


def _i(vals):
    return struct.pack('<%dI' % len(vals), *[v & 0xFFFFFFFF for v in vals])


def write_linez(e, d):
    a = e.alloc(LINEZ_SIZE)
    m = bytearray(LINEZ_SIZE)

    def put(off, b):
        m[off:off + len(b)] = b
    for k, off in INTS:
        put(off, _i([d[k]]))
    for k, off in PAIRS + ARRAYS:
        put(off, _i(d[k]))
    put(0xC, _i([d['numAddBallz']] * 2))
    put(0x35CC, bytes(d['omit']))
    put(0x12904, _i([len(d['moves'])] + [v for r in d['moves'] for v in r]))
    m[0x1B268] = d['projectUsesAddBalls']
    put(0x1B26C, _i([len(d['projectBalls'])] + [v for r in d['projectBalls'] for v in r]))
    for i, r in enumerate(d['addBalls']):
        for (_, off), v in zip(ADD, r):
            put(0x15110 + 0x38 * i + off, _i([v]))
    for b, lst in enumerate(d['paint']):
        recs = bytearray(0x90 * len(lst))
        for j, p in enumerate(lst):
            struct.pack_into('<3di', recs, 0x90 * j, *p[3:], p[0])
            struct.pack_into('<i', recs, 0x90 * j + 0x38, p[2])           # +0x50 = its copy
            struct.pack_into('<ii', recs, 0x90 * j + 0x50, p[2], 0)
            struct.pack_into('<i', recs, 0x90 * j + 0x58, p[1])
        put(0x8DC + 20 * b, _i([d['ballTexture'][b], 1, e.alloc_bytes(bytes(recs)) if lst else 0, len(lst), len(lst)]))
    put(0x30DC + 0xE4, _i([e.alloc_bytes(bytes(0x40))]))       # its BallState's table: empty
    if d['adjust']:
        r = bytearray(17 * 0x18)
        for i in range(17):
            struct.pack_into('<d', r, 0x18 * i + 0x10, 1.0)
        for s, v in d['adjust'].items():
            struct.pack_into('<B3x3id', r, 0x18 * int(s), 1, *v)
        put(0x3210, _i([e.alloc_bytes(bytes(r))]))
    if d['fur'] is not None:
        f = e.alloc_bytes(bytes(0xB0))
        e.write(f + 0x8C, _i(d['fur']))
        put(0x3214, _i([f]))
    e.write(a, bytes(m))
    return a


def read_linez(e, a):
    m = e.read(a, LINEZ_SIZE)

    def ints(off, n):
        return list(struct.unpack_from('<%di' % n, m, off))
    d = {k: ints(off, 1)[0] for k, off in INTS}
    d.update({k: ints(off, 2) for k, off in PAIRS})
    d.update({k: ints(off, 512) for k, off in ARRAYS})
    d['omit'] = [bool(v) for v in m[0x35CC:0x37CC]]
    d['numAddBallz'] = ints(0xC, 1)[0]
    d['moves'] = [ints(0x12908 + 20 * i, 5) for i in range(ints(0x12904, 1)[0])]
    d['projectUsesAddBalls'] = bool(m[0x1B268])
    d['projectBalls'] = [ints(0x1B270 + 12 * i, 3) for i in range(ints(0x1B26C, 1)[0])]
    d['addBalls'] = [[ints(0x15110 + 0x38 * i + off, 1)[0] for _, off in ADD] for i in range(d['numAddBallz'])]
    d['ballTexture'], d['paint'] = [], []
    for b in range(512):
        t, _, p, n, _ = ints(0x8DC + 20 * b, 5)
        d['ballTexture'].append(t)
        lst = []
        for j in range(n):
            r = e.read(p + 0x90 * j, 0x90)
            x, y, z, dia = struct.unpack_from('<3di', r)
            col = struct.unpack_from('<i', r, 0x38)[0]
            lst.append([dia, struct.unpack_from('<i', r, 0x58)[0], col, x, y, z])
        d['paint'].append(lst)
    p, d['adjust'] = ints(0x3210, 1)[0], {}
    for i in range(17 if p else 0):
        ok, x, y, z, s = struct.unpack('<B3x3id', e.read(p + 0x18 * i, 0x18))
        if ok:
            d['adjust'][str(i)] = [x, y, z, s]
    p = ints(0x3214, 1)[0]
    d['fur'] = [e.s32(p + 0x8C), e.s32(p + 0x90)] if p else None
    return d


def run_average(e, a, b, w):
    """Linez::Average on fresh objects -> the working Linez's fields."""
    e.write(CACHE_SET, b'\xc2\x04\x00')                    # ret 4
    mark = e.heap_mark()
    pa, pb = write_linez(e, a), write_linez(e, b)
    work = e.alloc(LINEZ_SIZE)
    e.write(work, bytes(LINEZ_SIZE))                       # (a released heap keeps its bytes)
    e.w32(work + 0x30DC + 0xE4, e.alloc_bytes(bytes(0x40)))
    e.call(AVERAGE, pa, pb, w, this=work)
    d = read_linez(e, work)
    e.heap_release(mark)
    return d


def random_pair(rng, base):
    """Two Linez no file has: lists of other lengths, repeated moves, projections of balls not there."""
    out = []
    for _ in range(2):
        d = dict(base)
        nb = d['numBallz']
        n = rng.randrange(6)
        d['numAddBallz'] = n
        d['addBalls'] = [[rng.randrange(nb)] + [rng.randint(-90, 90) for _ in range(3)] +
                         [rng.randrange(250), rng.randint(-9, 9), rng.randint(0, 80), 0, -1, -1] for _ in range(n)]
        d['moves'] = [[rng.randrange(4)] + [rng.randint(-60, 60) for _ in range(3)] + [rng.randrange(3)]
                      for _ in range(rng.randrange(9))]
        d['projectBalls'] = [[rng.choice([1, 2, nb, nb + 2, nb + 5]), rng.choice([3, 4, nb + 1]), rng.randint(-200, 300)]
                             for _ in range(rng.randrange(7))]
        d['paint'] = [[[rng.randint(0, 100), rng.randint(0, 9), rng.randrange(250)] + [rng.uniform(-1, 1) for _ in range(3)]
                       for _ in range(rng.randrange(3))] if b < 30 else [] for b in range(512)]
        for k in ('thin', 'fat', 'fuzz', 'sizeDiff', 'extraFuzz'):
            d[k] = [rng.randint(-300, 300) for _ in range(512)]
        d['defaultScales'] = [rng.randint(0, 400), rng.randint(0, 400)]
        d['bodyExtension'] = rng.choice([rng.randint(-99, 99), 0x7FFFFFF0, -0x7FFFFFF0])      # the 32-bit product
        d['fur'] = [rng.randint(0, 100), rng.randint(0, 100)]
        out.append(d)
    return out


def cases(n=24):
    """[(name, adult fields, child fields, w)]."""
    import os
    res = LZ.Resolver()
    files = list(FILES)
    for h in ('CH-WESTHOST', 'SD-SNOWHOST', 'RB-CIRCHOST'):
        files += [os.path.relpath(p, LZ.RES) for p in res.index.get(h + '.LNZ', ())[:1]]
    out, base = [], None
    for f in files:
        p = os.path.join(LZ.RES, f)
        for seed in (1, 12345):
            A = LZ.load(p, seed, resolver=res)[1]
            B = LZ.load(res.find(A.littleOne, p)[0], seed, resolver=res)[1]
            a, b = fields(A), fields(B)
            base = base or a
            out += [('%s seed %d' % (os.path.basename(f), seed), a, b, w) for w in WEIGHTS]
    rng = random.Random(180)
    for i in range(n):
        a, b = random_pair(rng, base)
        out.append(('random %d' % i, a, b, rng.randint(0, 100)))
    return out


def run_update(e, age, log):
    """UpdateLinezFileStuff on a stub PetSprite whose biorhythm 8 is `age`; log: (callee, args)."""
    pet, info, bio = e.alloc(0x5000), e.alloc(0x12D20), e.alloc(0x200)
    e.w32(pet + 0x4B74, info)
    e.w32(pet + 0x3080, 0x1234)
    e.w32(info + 0x9B0, bio)
    vt = e.alloc(0x20)
    e.w32(bio + 0x160, vt)
    e.growth_age = age
    e.w32(info + 0x12D10, 111)
    e.w32(info + 0x12D14, 222)
    if not hasattr(e, 'growth_log'):
        def rec(name, n, rel):
            s = e.stub(lambda em, a: em.growth_log.append((name, em.reg('ecx') - em.growth_base[rel], a)) or 0, n, 'thiscall')
            return b'\xe9' + struct.pack('<i', s - (va + 5))
        e.growth_get = e.stub(lambda em, a: em.growth_age, 0, 'thiscall')     # XBrain::GetVal
        for va, name, n, rel in ((AVERAGE, 'Average', 3, 1), (0x00443F50, 'SetFudgerNow', 1, 0),
                                 (0x00429BF0, 'ReloadLinezFile', 1, 2), (0x0042CF40, 'LoadChangedColors', 1, 2)):
            e.write(va, rec(name, n, rel))
    e.w32(vt + 0xC, e.growth_get)
    e.growth_log, e.growth_base = log, (pet, info, 0x1234)
    e.call(UPDATE, this=pet)
    return pet, info
