"""A whole pet frame in the emulator (tools/emu_tests.py `ballzframe`, `ballzclothes`, `ballzstacked`):
XBallz::DisplayBallzFrame 0x0042E810 with everything below it, on a pet the original's own code has loaded
(tools/emu_load.py): Linez::LoadLinezFile 0x0044AF10, XBallz::XBallz 0x00428F30, InitBallz 0x00429530,
LoadBreedFrames 0x00428B80 (Bunny), GetRawFramePtr 0x00427630's BDT loads, the textures (XTiled::InitAndTile
0x0046D180), its clothes (InitFromFile, Clothing::AddTo, ClothesAddBallzChanged, TakeOffAll, PutOnAll) and the
sprites stacked on it (SetStackedSprite 0x0042A080, AlpoSprite / Sprite_Bowl::Draw).

The harness gives it the BallState of the frame, the seed and the files; nothing of the Linez, XBallz or
XTexture memory is written from the port."""
import random
import struct
from types import SimpleNamespace

import numpy as np

import render_ballz as RB

DISPLAY = 0x0042E810
BALLSTATE_CTOR = 0x00426850
LINEZ_CTOR, LOAD_LINEZ = 0x00448530, 0x0044AF10
XBALLZ_CTOR, INIT_BALLZ, LOAD_HEADER = 0x00428F30, 0x00429530, 0x00427070
LOAD_BREED_FRAMES, GET_RAW_FRAME = 0x00428B80, 0x00427630
OPEN_TOY_DLL, CLOTHING_FROM_FILE = 0x00401070, 0x004021E0
CLOTHING_ADD_TO, CLOTHES_CHANGED = 0x00404AB0, 0x00429CB0
PUT_ON_ALL, TAKE_OFF_ALL = 0x004042D0, 0x004045C0
SET_STACKED = 0x0042A080
FILMSTRIP_CTOR, LOAD_FILMSTRIP = 0x0043F280, 0x0043F580
XDLINK_VTABLE = 'XDLink::vftable'
SPRITE_VTABLES = {'alpo': 0x0059C550, 'bowl': 0x005A49E0}
XBALLZ_SIZE, LINEZ_SIZE = 0xB220, 0x1E274
KEYS = ('head', 'chest', 'neck', 'jaw', 'tongue1', 'tongue2', 'chin', None, 'butt', None)

# (lnz, seed): both species, every outline type, textures with t = 1 and rotation, paint balls, add balls,
# [Move] / [Project Ball], whiskers, the extension library (Bunny), hosts
PETS = ('Catz/Calico/LNZ/CA.lnz', 'Catz/Bunny/LNZ/BN.lnz', 'Dogz/Dalmatian/LNZ/DM.lnz', 'Dogz/Pig/LNZ/PG.lnz',
        'Dogz/Labrador/LNZ/LR.lnz', 'Dogz/Bulldog/LNZ/BD.lnz')
# (lnz, seed, items): Flat and Add items, several at a time, a slot taken over by the next item
DRESSED = (('Catz/Calico/LNZ/CA.lnz', 1, ['Argyle Sweater', 'Witch Hat']),
           ('Dogz/Dalmatian/LNZ/DM.lnz', 1, ['Viking Helmet', 'Blue Socks', 'Chaps']),
           ('Catz/Bunny/LNZ/BN.lnz', 12345, ['Clown Shirt', 'Plaid Pants', 'Clown Nose']),
           ('Dogz/Labrador/LNZ/LR.lnz', 12345, ['Black Sweater', 'Blue Vest', 'Funky Glasses', 'Fez']),
           ('Dogz/Pig/LNZ/PG.lnz', 1, ['Bunny Ears', 'Hawaiian Shirt', 'Green Mittens']),
           ('Dogz/Bulldog/LNZ/BD.lnz', 1, ['Devil Horns', 'Sunglasses', 'Denim Pants', 'Cowboy Boots WestHost']))
# the 13 items naming a texture their DLL has not got: the original throws a C++ exception and catches it
# (tools/emu_throw.py), the item is drawn without one
NO_TEXTURE = (('Catz/Calico/LNZ/CA.lnz', 1, ['Eye Patch', 'Tiger Sweater', 'Tiger Pants']),
              ('Dogz/Dalmatian/LNZ/DM.lnz', 1, ['Fedora Hat', 'Sheriff Vest', 'Zebra Pants', 'Camping Socks']),
              ('Catz/Bunny/LNZ/BN.lnz', 12345, ['Giraffe Hat', 'Elephant Pants', 'Tan Rib Mittens']),
              ('Dogz/Labrador/LNZ/LR.lnz', 12345, ['Uncle Sam Hat', 'Clown Pants']),
              ('Dogz/Bulldog/LNZ/BD.lnz', 1, ['Princess Pants', 'Tan Rib Mittens', 'Eye Patch']),
              ('Catz/Calico/LNZ/CA.lnz', 7, ['Princess Pants', 'Giraffe Hat', 'Camping Socks', 'Sheriff Vest']))
# the toys stacked on a pet: (res/ module, filmstrip, the class whose Draw it has)
TOYS = (('Toyz/Bone', 'alpo'), ('Toyz/Red_Cat_Food_Bowl', 'bowl'), ('Toyz/Tennis_Ball', 'alpo'),
        ('Toyz/Brown_Water_Bowl', 'bowl'), ('Toyz/Blue_Feather', 'alpo'))


def _i(vals):
    return struct.pack('<%dI' % len(vals), *[int(v) & 0xFFFFFFFF for v in vals])


class EmuPet:
    """One pet in the memory of an emu_tests.EmuDraw, loaded by the original."""

    def __init__(self, ed, pd, seed):
        import emu_load
        self.ed, self.e, self.pd = ed, ed.e, pd
        e = self.e
        if not hasattr(ed, 'load_env'):
            ed.load_env = emu_load.LoadEnv(e, pd.pal)
            from emu_throw import Dispatcher
            ed.throws = Dispatcher(e).install()
            ed.load_env.imp('fopen', lambda n, m: 0, 2, cdecl=True)      # no loose files beside the DLLs
        self.env, self.rand = ed.load_env, e.holdrand
        self.bs = e.alloc(0x134)
        e.call(BALLSTATE_CTOR, this=self.bs)
        self._load(seed)
        e.holdrand = self.rand                      # (the parse reseeds the stream; the frames go on with it)

    def _load(self, seed):
        """PetSprite's load: LnzInfo::Load 0x00543B30 (the Linez, with the pet's XBallz for its ball count)
        and InitScriptSprite 0x004575A0 (a new XBallz: InitBallz with the Linez), then the breed's InitPet."""
        import draw_pet
        import os
        e, env, pd = self.e, self.env, self.pd
        breed = '/'.join(pd.lnz_path.replace('\\', '/').split('/')[-4:-2])
        lib = env.library(breed)
        prefix = pd.library[1]
        path = env.cstr('\\PtzFiles\\%s\\' % prefix.capitalize())
        first = e.alloc(XBALLZ_SIZE)
        e.call(XBALLZ_CTOR, lib, this=first)
        e.write(first + 0x14, e.read_cstr(path) + b'\0')
        e.write(first + 0x118, prefix.encode() + b'\0')
        e.w32(first + 0x174, 1)                     # (a reference: the Linez lets go of it below)
        e.call(LOAD_HEADER, this=first)
        self.lz = e.alloc(LINEZ_SIZE)
        e.call(LINEZ_CTOR, lib, this=self.lz)
        e.call(LOAD_LINEZ, env.cstr(os.path.basename(pd.lnz_path)), first, seed, this=self.lz)
        self.xb = e.alloc(XBALLZ_SIZE)
        e.call(XBALLZ_CTOR, lib, this=self.xb)
        self.rot0 = e.s32s(self.xb + 0x10E8, 13 * 512)
        e.call(INIT_BALLZ, path, self.lz, env.cstr(prefix), this=self.xb)
        frames = draw_pet.breed_frames(pd.breed)
        if frames:
            e.call(LOAD_BREED_FRAMES, env.cstr(frames), this=self.xb)

    # ------------------------------------------------------------------ what was loaded
    def paints(self, b, scroll=False, n0=8):
        """Ball b's PaintBallInfo records: [diameter, colour +0x38 and +0x50, outline, fuzz, outline type,
        group, texture, front, x, y, z]."""
        e, v = self.e, self.lz + 0x8DC + 20 * b
        p, n, out = e.u32(v + 8), e.s32(v + 12), []
        for i in range(n):
            q = p + 0x90 * i
            out.append([e.s32(q + o) for o in (0x18, 0x38, 0x50, 0x54, 0x58, 0x68, 0x48, 0x34)[:n0]] + (e.s32s(q + 0x3C, 2) if scroll else [])
                       + [bool(e.read(q + 0x44, 1)[0])] + list(struct.unpack('<3d', e.read(q, 24))))
        return out

    def paint_mem(self, b):
        """What drawing has left in ball b's records, as render_ballz.new_paint_mem's."""
        e, v = self.e, self.lz + 0x8DC + 20 * b
        p, out = e.u32(v + 8), []
        for i in range(e.s32(v + 12)):
            q = p + 0x90 * i
            f = e.s32s(q + 0x1C, 6)
            out.append(dict(cached=f[0], r=f[1], size=f[2], off=list(f[3:]), rect=list(e.s32s(q + 0x6C, 4))))
        return out

    def textures(self):
        """The [Texture List] objects' (w, h, row bytes, tile w, tile h, the tiled bytes in memory order: the
        XTiled's XMemory +0x134, unlocked: its handle)."""
        e, out = self.e, []
        for a in struct.unpack('<%dI' % e.u32(self.lz + 0x8D0), e.read(e.u32(self.lz + 0x8CC), 4 * e.u32(self.lz + 0x8D0))):
            if not a:
                out.append(None)
                continue
            t, (w, h, rb) = e.u32(a + 0x134), e.s32s(a + 0xC, 3)
            out.append((w, h, rb, e.s32(t + 0x17C), e.s32(t + 0x180), e.read(e.u32(t + 0x14C), rb * h)))
        return out

    # ------------------------------------------------------------------ clothes
    def dress(self, names):
        """ClothingInfo::OpenToyDLL + InitFromFile(clz, dll, 0, species, lib), Clothing::AddTo(info, xb),
        XBallz::ClothesAddBallzChanged per item (tools/clothes.py dress_for_test)."""
        import clothes
        e, env, rand = self.e, self.env, self.e.holdrand
        for name in names:
            dll = env.cstr(clothes.dll_path(name))
            lib = e.call(OPEN_TOY_DLL, dll)
            info = e.call(CLOTHING_FROM_FILE, env.cstr(clothes.item_clz(name)[0]), dll, 0, e.u32(self.lz + 0x18), lib)
            assert lib and info, name
            e.call(CLOTHING_ADD_TO, info, self.xb, this=e.u32(self.lz + 0x3218))
            e.call(CLOTHES_CHANGED, this=self.xb)
        e.holdrand = rand

    def undress(self):
        rand = self.e.holdrand
        self.e.call(TAKE_OFF_ALL, this=self.e.u32(self.lz + 0x3218))
        self.e.holdrand = rand

    def put_on_all(self):
        rand = self.e.holdrand
        self.e.call(PUT_ON_ALL, self.xb, 0, this=self.e.u32(self.lz + 0x3218))
        self.e.holdrand = rand

    # ------------------------------------------------------------------ stacked sprites
    def toy(self, module, kind):
        """An AlpoSprite / Sprite_Bowl as far as DrawStacked reads it: its vtable, rect +0x140, filmstrip
        +0x3C2C (loaded by the original) and the XSprite's link that a smart pointer attaches to."""
        e, env = self.e, self.env
        key = (module, kind)
        toys = self.ed.__dict__.setdefault('toys', {})
        if key not in toys:
            t, vb = e.alloc(0x3D00), e.alloc_words([0, 0x3C80 - 0x130 - 0])
            e.w32(t, SPRITE_VTABLES[kind])
            e.w32(t + 0x130, vb)
            link = t + 0x3C80
            e.write(link, _i([e.resolve(XDLINK_VTABLE), link, link]))
            fs = e.alloc(300)
            e.call(FILMSTRIP_CTOR, env.library(module), this=fs)
            e.call(LOAD_FILMSTRIP, env.cstr(strip_name(module) + '.flm'), this=fs)
            e.w32(t + 0x3C2C, fs)
            toys[key] = (t, fs)
        return toys[key]

    def stack(self, stk):
        """The frame's BallState +0xE4 table through SetStackedSprite(bs, sprite, stack, ball)."""
        e = self.e
        tab = e.u32(self.bs + 0xE4)
        for b in range(e.u32(tab + 4)):
            e.call(SET_STACKED, self.bs, 0, 0, b, this=self.xb)
        e.call(SET_STACKED, self.bs, 0, 1, 0, this=self.xb)
        if stk is None:
            return
        for q, stack, ball in [(q, 0, int(b)) for b, q in stk['arr'].items()] + ([(stk['one'], 1, 0)] if stk['one'] else []):
            t, fs = self.toy(*q['toy'])
            t2 = e.alloc(0x3D00)                    # an own object per use: rect and frame differ
            e.write(t2, e.read(t, 0x3D00))
            e.w32(t2 + 0x3C84, t2 + 0x3C80)
            e.w32(t2 + 0x3C88, t2 + 0x3C80)
            f2 = e.alloc(300)
            e.write(f2, e.read(fs, 300))
            e.w16(f2 + 0x1A, q['frame'])
            e.w32(t2 + 0x3C2C, f2)
            e.write(t2 + 0x140, _i(q['rect']))
            self.last = t2
            e.call(SET_STACKED, self.bs, t2, stack, ball, this=self.xb)

    # ------------------------------------------------------------------ frames
    def raw(self, f):
        """The edited raw frame f in memory as tools/ballz_pose.py raw_frame."""
        a = self.e.call(GET_RAW_FRAME, f, this=self.xb)
        nb = self.pd.xb.nb
        return [list(struct.unpack('<3h4b', self.e.read(a + 14 + 10 * i, 10))) for i in range(nb)]

    def write_state(self, st, rstate, tick, clip):
        e, a = self.e, self.bs

        def put(off, vals):
            e.write(a + off, _i(vals))
        put(0, [st['frame'], tick] + st['scale_xyz'] + [st['pet_scale']])
        put(0x1C, st['leg'])
        put(0x3C, [st['ball_scale'], st['rot'], st['tilt'], st['roll'], st['after_tilt']])
        e.w8(a + 0x50, 1 if st['after_tilt_fixed'] else 0)
        put(0x54, list(st['head']) + [rstate.get('lidoff1', 0), rstate.get('lidoff0', 0)] +
            [st['eye_size'][1], st['eye_size'][0], rstate.get('lid0', 0), rstate.get('lid1', 0), st['eye_grow']])
        put(0x80, list(rstate.get('look', [0, 0])) + [rstate.get('look_mode', 0), st['blend_frame'], st['blend_pct']] +
            st['blend_off'])
        put(0xA4, st['pre'])
        put(0xB4, st['diff_a'] + st['diff_b'])
        e.write(a + 0xDC, bytes(bool(v) for v in st['diff_norot']))
        e.w8(a + 0xE8, 1 if clip else 0)
        c = clip or dict(top=0, rect=[0] * 4, bottom=0)
        put(0xEC, [c['top']] + c['rect'] + [c['bottom']])

    def frame(self, port, rect, st, rstate, tick, clip=None, stk=None):
        e = self.e
        if clip or stk:
            self.env.port_bitmap(port)
        self.write_state(st, rstate, tick, clip)
        self.stack(stk)
        r = e.alloc_words(rect)
        e.call(DISPLAY, port, r, self.bs, this=self.xb)

    def pose(self):
        """The BallFrameEx the last frame used (+0x7B28 = its cache slot) as get_cartesian's: balls (screen
        x, y, z and the rotation bytes), radii, and the z order."""
        e, a = self.e, self.xb
        fx = e.u32(a + 0x10CC + 4 * e.u32(a + 0x7B28))
        n = self.pd.xb.nb + e.u32(a + 0x10C0)
        recs = e.u32(fx + 0x544)
        return {'bbox': e.s16s(fx, 6), 'radii': e.s16s(fx + 0x144, n), 'order': e.s32s(a + 0x9A20, n),
                'balls': [list(struct.unpack('<3h4b', e.read(recs + 10 * i, 10))) for i in range(n)]}


def strip_name(module):
    """The toy's main filmstrip in res/<module>/FLH (the one with an _AWAY twin)."""
    import glob
    import os
    names = [os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(RB.ROOT, 'res', module, 'FLH', '*.flh'))]
    return next((n for n in sorted(names) if n + '_AWAY' in names), sorted(names)[0])


def lnz_frames(pd):
    """Every frame number the pet's ballz libraries have."""
    return [f for bz in pd.xb.libs for f in range(bz.bhd.first_frame, bz.bhd.first_frame + bz.bhd.num_frames)]


def gen_frames(rng, pd, n, size, fuzz=False):
    """n frames of one pet: [dict(st, r, tick, at, fill)]; `at` = where the draw rect goes: inside, over an
    edge or wholly outside each side of the port."""
    W, H = size
    frames = lnz_frames(pd)
    f0 = rng.choice(frames)
    out = []
    for k in range(n):
        if rng.random() < 0.5:
            f0 = rng.choice(frames)
        elif f0 + 1 in frames:
            f0 += 1
        a = lambda m: rng.choice([0, rng.randint(-m, m)])                  # noqa: E731
        ds = pd.L.defaultScales
        st = dict(frame=f0, pet_scale=ds[0] + a(30), ball_scale=ds[1] + a(30), rot=a(128), tilt=a(60), roll=a(60),
                  head=[a(60), a(40), a(30)], leg=[a(20), a(20)], scale_xyz=[a(20), a(20), a(20)],
                  eye_size=[a(4), a(4)], eye_grow=0)
        if rng.random() < 0.15:
            st['pre'] = [a(100), a(100), a(100), a(100)]
        if rng.random() < 0.1:
            st['eye_grow'] = rng.randint(1, 3)
        if rng.random() < 0.2:
            st['diff_a'] = [rng.choice(frames)] + [0] * 4
            st['diff_b'] = [rng.choice(frames)] + [0] * 4
            st['diff_norot'] = [rng.random() < 0.5] + [False] * 4
        if rng.random() < 0.2:
            st['blend_frame'], st['blend_pct'] = rng.choice(frames), rng.randint(1, 100)
            st['blend_off'] = [a(20), a(20), a(20)]
        r = dict(lid0=rng.choice([0, rng.randint(0, 100)]), lid1=rng.choice([0, rng.randint(0, 100)]),
                 lidoff0=a(30), lidoff1=a(30), look=[a(8), a(8)], look_mode=rng.choice([0, 1, 2]))
        at = [rng.choice(['in', 'in', 'lo', 'hi', 'offlo', 'offhi']), rng.choice(['in', 'in', 'lo', 'hi', 'offlo', 'offhi'])]
        out.append(dict(st=st, r=r, tick=rng.randint(0, 11), at=at, u=[rng.random(), rng.random()],
                        fill=rng.randint(0, 255)))
    return out


def place(fr, bbox, size):
    """The draw rect of a frame (its bbox's size, as MoveFrameRect sets it) for its `at`."""
    pos = []
    for c in range(2):
        d, S, u = bbox[3 + c] - bbox[c], size[c], fr['u'][c]
        at = fr['at'][c]
        lo, hi = {'in': (0, max(S - d, 0)), 'lo': (-d + 1, 0), 'hi': (S - d, S - 1), 'offlo': (-d - 60, -d),
                  'offhi': (S, S + 60)}[at]
        pos.append(int(lo + u * (hi - lo)))
    return [pos[0], pos[1], pos[0] + bbox[3] - bbox[0], pos[1] + bbox[4] - bbox[1]]


def new_drawer(path, seed, shared):
    """A PetDrawer drawing with the process's one rand() stream, circle tables and line statics."""
    import os
    import draw_pet
    import lnz as LZ
    pd = draw_pet.PetDrawer(os.path.join(LZ.RES, path), seed=seed)
    pd.rng, pd.tables, pd.dstate.lines = shared
    return pd


def _stack_items(pd, fr, rng, balls, order):
    """fr['want_stk'] -> fr['stk']: sprites of TOYS on balls of the frame, near the balls' places."""
    import scene as S
    x0, y0 = fr['rect'][0], fr['rect'][1]

    def item(i):
        toy = rng.choice(TOYS)
        st = strip(toy[0])
        front = st.comment_index('RestingA') if toy[1] == 'bowl' else 0
        f = rng.randrange(max(front, 0) if rng.random() < 0.8 else 0, len(st.hdr['frames']))
        b = st.bounds(f)
        r = balls[i]
        x, y = x0 + r[0] - (b[2] - b[0]) // 2 + rng.randint(-9, 9), y0 + r[1] - (b[3] - b[1]) // 2 + rng.randint(-9, 9)
        return dict(toy=list(toy), frame=f, rect=[x, y, x + b[2] - b[0], y + b[3] - b[1]])
    arr = {str(i): item(i) for i in rng.sample(sorted(order), rng.choice([0, 1, 1, 2, 4]))}
    if pd.L.omit and rng.random() < 0.5:            # an omitted ball still draws its entry (0x0042EB48)
        om = [i for i in order if pd.L.omit[i]]
        if om:
            arr[str(rng.choice(om))] = item(rng.choice(om))
    one = item(pd.L.keyBalls['head']) if rng.random() < 0.7 or not arr else None
    assert S.W >= 640
    fr['stk'] = dict(arr=arr, one=one)


_strips = {}


def strip(module):
    import os
    import scene as S
    if module not in _strips:
        _strips[module] = S.Strip(os.path.join(RB.ROOT, 'res', module), strip_name(module))
    return _strips[module]


def stacked_of(stk, head_total):
    """tools/hold.py stacked_hook on a stand-in run: the sprites as scene sprites with their class's Draw."""
    import hold
    from toybeh._sprite_bowl import SpriteBowl
    beh = {}

    def sp(q):
        t = dict(id='s%d' % len(beh), strip=strip(q['toy'][0]), frame=q['frame'], rect=list(q['rect']), draw=None)
        beh[t['id']] = SimpleNamespace(draw_front_items=lambda run, u: SpriteBowl.draw_front_items(None, run, u)) \
            if q['toy'][1] == 'bowl' else None
        return t
    arr = [None] * (1 + max([int(b) for b in stk['arr']] or [-1]))
    for b, q in stk['arr'].items():
        arr[int(b)] = sp(q)
    s = dict(vars=dict(ballz_stacked=arr, ballz_stacked1=sp(stk['one']) if stk['one'] else None))
    return hold.stacked_hook(SimpleNamespace(beh=beh, st=None), s, head_total)


def py_frame(pd, fr, size, origin, win=None, rng=None):
    """-> the port's memory, the state.  win: place the rect about this window (the port's origin its corner).
    fr['want_clip'] / ['want_stk']: the clip / the stacked sprites are chosen here (rng) from the frame's pose."""
    import petsprite
    st = pd.default_state(fr['st']['frame'], **{k: (list(v) if isinstance(v, list) else v)
                                               for k, v in fr['st'].items() if k != 'frame'})
    if 'rect' not in fr:
        keep = list(pd.xb.cache), pd.xb.cache_idx
        fx = pd.xb.get_cartesian(dict(st))
        bb = fx['bbox']
        r = place(fr, bb, win or size)
        fr['rect'] = r if win else [r[0] - origin[0], r[1] - origin[1], r[2] - origin[0], r[3] - origin[1]]
        balls = [[b[0] - bb[0], b[1] - bb[1], b[2]] for b in fx['balls'][:fx['total']]]
        if fr.pop('want_clip', False):
            zs = [b[2] for b in balls]
            t = rng.randint(min(zs) - 20, max(zs) + 20)
            top = rng.randint(-300, 300)
            (l, t0, rr, b0), m = fr['rect'], 25
            c = [rng.randint(l - m, rr + m), rng.randint(t0 - m, b0 + m), rng.randint(l - m, rr + m), rng.randint(t0 - m, b0 + m)]
            if rng.random() < 0.85:                 # (else possibly inverted)
                c = [min(c[0], c[2]), min(c[1], c[3]), max(c[0], c[2]), max(c[1], c[3])]
            fr['clip'] = dict(top=top, bottom=t - top, rect=c)
        if fr.pop('want_stk', False):
            _stack_items(pd, fr, rng, balls, range(fx['total']))
        pd.xb.cache, pd.xb.cache_idx = keep
    if win and fr.get('stk'):                       # (draw_stacked writes the window only)
        port = RB.StagePort(*win)
        port.mem[:] = fr['fill']
    else:
        port = RB.Port(size[0], size[1], fr['fill'], origin)
    clip = stk = None
    if fr.get('clip'):
        c = fr['clip']
        brain = SimpleNamespace(clip_on=1, clip_top=c['top'], clip_bottom=c['bottom'], clip_rect=c['rect'])
        clip = petsprite.PetSprite.ball_clip(SimpleNamespace(brain=brain), port, fr['rect'])
    if fr.get('stk'):
        stk = stacked_of(fr['stk'], head_total(pd))
    pd.draw_into(port, st, tuple(fr['rect'][:2]), fr['r'], fr['tick'], stk, clip)
    return port.mem.tobytes(), st


def head_total(pd):
    """XSpeciesInfo +0x70 as the port counts it (tools/petsprite.py head_total)."""
    import petsprite
    return petsprite.PetSprite.head_total(SimpleNamespace(xb=pd.xb))
