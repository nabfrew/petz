"""livingpet of tools/emu_tests.py: a whole pet of the original's living in a scene, against the ports' SceneRun.

The world is tools/emu_toys.py's (the exe, its C runtime and resources, an area with walls, the cursor, Oberon::Run tick
by tick); the pet is made by the original's own code: XDownload::DLLNew on the breed's DLL (its ctor), the breed's
InitPet (vslot 0x444) -> PetSprite::InitPetSprite 0x0054CF90 with the LNZ, BHD, SCP, genome and PetzInfo it loads.
Nothing between its parts is stubbed.  Compared after every tick: rand(), the pet's fields, goals, plans, state, script
VM, ball states, 59 fudgers, biorhythms, the sounds and events in order.

    python tools/emu_pet.py [BREED ...] [--n SEEDS] [--seed0 N] [--ticks N] [--mode idle,mouse,toys,two,both,family,
        more,moretwo,dress,dresstwo,grow,growfamily] [--age N] [--jobs N] [--trace] [-v]
"""
import os
import re
import struct
from copy import copy
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu  # noqa: E402
import emu_load  # noqa: E402
import emu_toys as T  # noqa: E402
from emu_throw import Dispatcher  # noqa: E402
import petfudge  # noqa: E402
import petinit  # noqa: E402
import emu_goalpick as GP  # noqa: E402
from emu import EmuError  # noqa: E402
from emu_toys import ROOT, s32  # noqa: E402

PETS_MAKE = ['Hair Ball', 'Fish Bone', 'Stick', 'Bone']     # the toys a pet makes itself (0x004A0ACD, 0x00509960)
PETZ = 0x00643808                                        # DownloadInfo::s_DownloadedPetz: data, count, cap
EPOCH = 900000000                                        # time(NULL) at tick 0
NTOK = 0x140
FUD, NFUD = 0x1E0, 59


def breed_file(key):
    kind, name = key.split('/')
    f, ext = name.replace('_', ' '), {'Catz': '.cat', 'Dogz': '.dog'}[kind]
    return os.path.join(ROOT, 'game', {'Catz': 'catz4', 'Dogz': 'dogz4'}[kind], kind, f + ext), \
        '\\Resource\\%s\\%s%s' % (kind, f, ext)


AGE_WRAP = 0x127500                                      # HandleBiorhythms: the frames between two age steps


def is_clothes(name):
    import clothes as CL
    return CL.is_clothing(name)


def module_of(name):
    return ('Clothes/' if is_clothes(name) else 'Toyz/') + name.replace(' ', '_')


def item_file(name):
    import clothes as CL
    return CL._dll_file(name) if is_clothes(name) else T.toy_path(name)


def item_path(name):
    return '\\Resource\\Clothes\\%s.clo' % name if is_clothes(name) else '\\Resource\\Toyz\\%s.toy' % name


def guid(i):
    return bytes([0x50 + i]) * 16


_WIDTH = {}


def widths(e):
    """How the exe reads and writes a field of that offset, most often: {offset: 1, 2, 4, 8 (double)}."""
    if not _WIDTH:
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        from collections import Counter, defaultdict
        cs = Cs(CS_ARCH_X86, CS_MODE_32)
        cs.skipdata = True
        n = defaultdict(Counter)
        pat = re.compile(r'(byte|word|dword|qword) ptr \[e\w\w \+ 0x([0-9a-f]{3,5})\]')
        lo = e.img.text_lo
        for _a, _s, mn, ops in cs.disasm_lite(bytes(e.pe.read_va(lo, 0x00585000 - lo)), lo):
            m = pat.search(ops)
            if m and mn != 'lea':
                n[int(m.group(2), 16)][{'byte': 1, 'word': 2, 'dword': 4, 'qword': 8}[m.group(1)]] += 1
        for off, c in n.items():
            _WIDTH[off] = c.most_common(1)[0][0]
    return _WIDTH


# (script VM attribute, offset, struct code or count of ints)
VM = [('pose', 0x3028, 'i'), ('start_pose', 0x302C, 'i'), ('action', 0x3030, 'i'), ('layer_base', 0x2D68, 5),
      ('layer_action', 0x2D7C, 5), ('layer_repeat', 0x2D90, 5), ('layer_cond', 0x2DA4, 5),
      ('head_track_acuteness', 0x303C, 'i'), ('head_track_default', 0x3040, 'i'), ('head_track_mode', 0x3044, 'i'),
      ('reverse_head_track', 0x3048, 'B'), ('look_mode', 0x3240, 'i'), ('track_eyes_only', 0x3034, 'B'),
      ('align_pending', 0x2D60, 'B'), ('align_request', 0x2DC4, 'B'), ('align_setup', 0x2DC5, 'B'),
      ('loop_depth', 0x2FC0, 'i'), ('depth', 0x2D64, 'i'), ('suppress', 0x3015, 'B'), ('f3014', 0x3014, 'B'),
      ('dialog', 0x1D8, 'i'), ('frames_played', 0x2F94, 'i'), ('glue_2f88', 0x2F88, 'i'), ('motion_frame', 0x2F8C, 'i'),
      ('motion_scale', 0x2F90, 'i'), ('pivot', 0x304C, 'i'), ('rb_n', 0x2DF0, 'i'), ('rb_i', 0x2DF4, 'i'),
      ('cue_main', 0x3068, 'i'), ('cue_layer', 0x306C, 'i'), ('advanced', 0x2D49, 'B'), ('changed', 0x2D48, 'B'),
      ('last_tick', 0x3E1C, 'i'), ('script_rand_idx', 0x2DC0, 'i'), ('dl_remove', 0x3389, 'B'), ('dl_safe', 0x3388, 'B'),
      ('dl_count', 0x338C, 'i')]
VM_SPRITES = [('tracked', 0x3384), ('target', 0x3374), ('swing', 0x3364)]
BALL = [('frame', 0, 'i'), ('scale_xyz', 8, 3), ('pet_scale', 0x14, 'i'), ('leg', 0x1C, 2), ('ball_scale', 0x3C, 'i'), ('rot', 0x40, 'i'),
        ('tilt', 0x44, 'i'), ('roll', 0x48, 'i'), ('head', 0x54, 3), ('lid_tilt', 0x60, 2), ('lids', 0x70, 2), ('eye_target', 0x80, 2), ('look_mode', 0x88, 'i'), ('eye_size', 0x68, 2), ('eye_grow', 0x78, 'i'),
        ('blend_frame', 0x8C, 'i'), ('blend_pct', 0x90, 'i'), ('blend_off', 0x94, 3), ('pivot', 0xA0, 'i'), ('pre', 0xA4, 4), ('diff_a', 0xB4, 5), ('diff_b', 0xC8, 5), ('tick', 4, 'i')]
# fields of the Brain that are not the pet's field of that offset
NOT_FIELDS = {'f.f3B80'}                                # XTSmartPtr +0x3B80: its pointer is +0x3B8C


class PetWorld(T.ToyWorld):
    def __init__(self, scene='Family_Room', pictures=False):
        super().__init__(scene)
        e, env = self.e, self.env
        load = env._load_library

        def load_library(em, a):
            path = em.read_cstr(a[0]).decode('latin-1').replace('/', '\\')
            base, ext = os.path.splitext(path.split('\\')[-1])
            k = {'.cat': 'Catz/', '.dog': 'Dogz/', '.clo': 'Clothes/'}.get(ext.lower())
            return env.module(k + base.replace(' ', '_')) if k else load(em, a)
        self._patch(e.resolve(emu_load.LOAD_AND_CHECK_LIBRARY), load_library, 4)
        env.imp('fopen', lambda n, m: 0, 2, cdecl=True)          # no loose files beside the DLLs
        self.throws = Dispatcher(e).install()                    # a texture nobody has: XTexture::VerifyActualLoad 0x0046DB1B

        def uuid_equal(a, b, st):
            e.w32(st, 0)
            return int(e.read(a, 16) == e.read(b, 16))
        env.imp('UuidEqual', uuid_equal, 3)

        def clock(p):
            t = EPOCH + env.ticks * 30 // 1000
            if p:
                e.w32(p, t)
            return t
        env.imp('time', clock, 1, cdecl=True)

        def localtime(em, a):                            # the toys' clocks: the time of day the port's run.clock gives
            t = T.clock_at(env.ticks)
            em.write(env.tm, struct.pack('<9i', t % 60, t // 60 % 60, t // 3600 % 24, 23, 11, 99, 4, 356, 0))
            return env.tm
        env.crt['localtime'] = e.stub(localtime, 1, 'cdecl')
        e.w32(self.shl + 0x278, 2)
        e.w32(self.shl + 0x274, 2)
        e.call('SBehaviorRegistry::Initialize')          # the goals, plans and states, as the application's start does
        for k, (n, at) in enumerate((('empty', T.G_EMPTY), ('case', T.G_CASE))):   # Oberon::InitOberon 0x005493B8
            self._sprite(n, 0x00566EE0, at)
            e.call('Sprite_Util::InitUtil', 1000 + k, env.cstr(n), this=e.u32(at))
        self.empty = e.u32(T.G_EMPTY)
        self._sprite('banner', T.ALPO_CTOR, 0x00643420)  # the text ticker: only its table of messages (+0x3650) is read
        e.w32(e.u32(0x00643420) + 0x3650, e.alloc(0x20000))
        e.w32(self.shl + 0x2CC, e.alloc(0x100))          # the force feedback mouse's object, silent
        self._patch(0x004CB9F0, lambda em, a: 0, 1)
        if pictures:                                     # CreateHeadShot 0x0054F0E0 draws (and draws rand()): the GDI it needs
            heap = emu.HEAP_SIZE
            import emu_family                            # (it asks for a larger heap)
            emu.HEAP_SIZE = heap
            emu_family.FamilyWorld._pictures(self)
        self.saved = None
        self._rand()
        e.write(0x0054B3B0, bytes(e.pe.read_va(0x0054B3B0, 5)))  # PushEventToAllPetz: the real one
        from unicorn import UC_HOOK_CODE
        e.uc.hook_add(UC_HOOK_CODE, self._pushed, begin=0x0049BD30, end=0x0049BD30)
        e.uc.hook_add(UC_HOOK_CODE, self._foot, begin=0x00562A00, end=0x00562A00)
        self.pets, self.breeds, self.toy, self.width = [], (), '', widths(e)

    def _rand(self):
        """rand() that remembers who asked: the return addresses on the stack."""
        e, self.asked = self.e, []

        def rand():
            e.rand_calls += 1
            e.holdrand = (e.holdrand * 214013 + 2531011) & 0xFFFFFFFF
            self.asked.append(e.read(e.reg('esp'), 0x300) if self.tracing else None)
            return (e.holdrand >> 16) & 0x7FFF
        self.tracing = False
        for slot, (_d, n) in e.slots.items():
            if n == 'rand':
                e.handlers[slot] = rand

    def callers(self, stack, n=6):
        out = []
        for a, in struct.iter_unpack('<I', stack):
            if (self.e.img.is_code(a) or 0x20000000 <= a < 0x28000000) and self.after_call(a):
                out.append(self.where(a))
                if len(out) == n:
                    break
        return ' < '.join(out)

    def after_call(self, a):
        b = self.e.read(a - 7, 7)
        return b[2] == 0xE8 or b[1:3] in [bytes([0xFF, 0x90 + k]) for k in range(8)] or b[5] == 0xFF and 0xD0 <= b[6] < 0xD8 \
            or b[4] == 0xFF and 0x50 <= b[5] < 0x58 or b[1:3] == b'\xFF\x15' or b[5] == 0xFF and 0x10 <= b[6] < 0x18

    def _pushed(self, uc, a, size, _):                   # PetSprite::PushEvent(e, sp1, sp2)
        e = self.e
        ev, s1, s2 = e.s32s(e.reg('esp') + 4, 3)
        self._say('push', self.name(e.reg('ecx')), ev, self.sprite(s1 & 0xFFFFFFFF), self.sprite(s2 & 0xFFFFFFFF))

    def _foot(self, uc, a, size, _):                     # Sprite_Foot::InitFoot
        self.names[self.e.reg('ecx')] = 'foot:%d' % self.feet
        self.feet += 1

    def sprite(self, p):
        n = self.name(p)
        return None if n == 'empty' else unborn(n)

    def load_breeds(self, *keys):
        e, env = self.e, self.env
        for k in keys:
            m = env.module(k)
            if m not in env.dlls:
                env.map_dll(m, breed_file(k)[0])
                self.saved = None
                self.reset()
        self.breeds = keys
        e.write(PETZ, struct.pack('<3I', e.alloc(0x430 * len(keys)), 0, len(keys)))
        for k in keys:
            ok = e.call('XDownload::GetDefaultLoadInfoFromDLL', PETZ, 0, env.cstr(breed_file(k)[1]), env.library(k))
            assert ok & 0xFF, k

    # -- toys and clothes
    def load(self, *names):
        """ToyWorld.load, the clothes too: DLLNew(2, ...) finds both in s_DownloadedToyz."""
        e, env, ok = self.e, self.env, 1
        self.toy = names[0]
        for name in names:
            m = env.module(module_of(name))
            if m not in env.dlls:
                env.map_dll(m, item_file(name))
                self.saved = None
                self.reset()
        e.write(T.TOYZ, struct.pack('<3I', e.alloc(0x430), 0, 1))
        for name in names:
            ok &= e.call('XDownload::GetDefaultLoadInfoFromDLL', T.TOYZ, 2, env.cstr(item_path(name)), env.library(module_of(name)))
        return ok & 0xFF, e.u32(T.TOYZ + 4)

    def make(self, name, index=0):
        return self.e.call(0x00439070, 2, self.env.cstr(item_path(name)), index)

    def input(self, op):
        if op[0] == 'later':                             # that many frames gone by: timeGetTime, time, g_ShlGlobals+0x360
            self.n += op[1]
        elif op[0] == 'older':                           # HandleBiorhythms 0x004BB8CB: the next frame is six years on
            self.e.w32(self.pets[op[1]] + 0x3E40, AGE_WRAP - 1)
        else:
            super().input(op)

    def worn(self, p):
        """The DLLs of the clothes on the pet: PetzInfo+0x1414 LnzInfo, its Linez+0x3218 Clothing: the flat, the added ones."""
        import clothes as CL
        e = self.e
        a = e.u32(e.u32(p + 0x4B74) + 0x462C)
        return [[CL.dll_name(e.read_cstr(e.u32(a + o) + k * z + 8).decode('latin-1')) for k in range(e.s32(a + o + 4))]
                for o, z in ((0, 0x110), (12, 0x128))]

    def begin(self, seed):
        e = self.e
        e.holdrand, e.rand_calls = seed, 0
        self.log, self.toys, self.pets, self.asked, self.feet = [], [], [], [], 0
        self.lb, self.rb, self.cur = [0] * 10, [0] * 10, [(0, 0)] * 10
        self.down = self.rdown = self.ldbl = self.rdbl = 0
        self.names[self.area + 0x684] = None             # (the port's sounds of the area: no sprite)
        self.at, self.keys, self.n = (0, 0), set(), 0
        self.env.keys_down.clear()
        self.env.now, self.env.ticks = T.clock_at(0), 0
        for k, p in enumerate((self.empty, e.u32(T.G_CASE), self.cursor)):       # g_Oberon+0x4C: found again by their ids
            e.w16(p + 0x3698, 1001 + k)
            e.call('Oberon::AddAlpo', p, this=T.G_OBERON)
        e.call('Oberon::MoveAlpoToHere', self.cursor, 1, this=T.G_OBERON)

    def new_pet(self, key, at, age=12):
        """DLLNew, the breed's InitPet, then what CreateHostCharacter does after it, but not a host."""
        e, k = self.e, len(self.pets)
        p = e.call(0x00439070, 0, self.env.cstr(breed_file(key)[1]), 0)
        self.names[p] = 'pet%d' % k
        self.pets.append(p)
        li = e.alloc_bytes(e.read(e.u32(PETZ) + 0x430 * self.breeds.index(key), 0x430))
        e.w16(li, 3000 + k)
        e.write(li + 0x320, guid(k))
        e.w32(self.shl + 0x274, 0)                       # born in the Adoption Center: 12 years, a full stomach
        self.v(p, 0x444, li, 1)
        e.w32(self.shl + 0x274, 2)
        self.v(e.u32(e.u32(p + 0x4B74) + 0x9B0) + 0x2C * 8, 0x10, age)
        for off, n in ((0x4AE0, 'pt4AE0'), (0x4AF0, 'pt4AF0'), (0x4B00, 'pt4B00')):
            self.names[e.u32(p + off)] = n if not k else '%s.%d' % (n, k)
        gm = e.u32(p + 0x3D54)
        self.v(gm, 0x2C, 0)                              # SetGoalProcessing(0)
        e.w8(p + 0x3E10, 0)
        e.w32(p + 0x3B70, 50)                            # as the pet door leaves it (0x004A1CB0)
        e.w8(p + 0x32A0, 0)
        e.w8(p + 0x4913, 1)
        self.v(p, 0x918)                                 # SwitchToNewEnvironment
        e.w32(p + 0x492C, 0)
        self.v(p, 0x38, self.buf, *at)
        e.w8(gm + 0x20, 1)
        return p

    def family(self):
        """Pet 0 the mother of pet 1 (tools/born.py's birth: +0x4904 / +0x4906, the dependent flag)."""
        e, (a, b) = self.e, self.pets
        e.w8(e.u32(a + 0x4B74) + 0x5BBA0, 1)
        e.w8(e.u32(b + 0x4B74) + 0x5BBA2, 1)
        e.w16(a + 0x4904, 3001)
        e.w16(b + 0x4906, 3000)

    # -- the state in the port's words
    def token(self, p, fields):
        e, out = self.e, {}
        for n, off in fields:
            out[n] = self.sprite(e.u32(p + off)) if n in ('sp1', 'sp2') else e.s8(p + off) if n in ('f138', 'goto') else e.s32(p + off)
        return out

    def rd(self, p, code):
        e = self.e
        if isinstance(code, int):
            return e.s32s(p, code)
        return {'i': e.s32, 'B': e.u8, 'h': e.s16, 'd': e.f64}[code](p)

    def pet_state(self, p, like):
        import fudger
        e, d = self.e, {}
        d['worn'] = self.worn(p)
        d['rect'], d['z'] = e.s32s(p + 0x140, 4), e.s32(p + 0x3B70)
        d['state'] = [e.s32(p + 0x3D0C), e.s32(p + 0x3D3C)]
        gm = e.u32(p + 0x3D54)
        g = e.u32(gm + 0x14)
        d['goals'] = [dict(self.token(g + NTOK * i, GP.TOK), pt=self.token(g + NTOK * i + 0x40, GP.PT)) for i in range(10)]
        d['processing'] = e.u8(gm + 0x20)
        for n, off, code in VM:
            d['vm.' + n] = self.rd(p + off, code)
        for n, off in VM_SPRITES:
            d['vm.' + n] = self.sprite(e.u32(p + off))
        for n, off, code in BALL:
            d['ball.' + n] = self.rd(p + 0x31B8 + off, code)
            d['cur.' + n] = self.rd(p + 0x3084 + off, code)
        for i in range(NFUD):
            raw = e.read(p + FUD + 0xB8 * i, 0xB8)
            for off, n, code in fudger._LAYOUT:
                d['fud%d.%s' % (i, n)], = struct.unpack_from('<' + code, raw, off)
        pi = e.u32(p + 0x4B74)
        bio = e.u32(pi + 0x9B0)
        d['bio'] = [e.s32(bio + 0x2C * i + 4) for i in range(9)]
        em = e.u32(p + 0x3D58)
        toks = [e.s32s(e.u32(em + 4) + 0x30 * i, 12) for i in range(30)]
        d['emotions'] = [e.s32(em + 0x10)] + [[t[1], self.sprite(t[5] & 0xFFFFFFFF), self.sprite(t[9] & 0xFFFFFFFF), t[10], t[11]]
                                              for t in toks if t[1] != -1]
        m = e.u32(pi + 0x5BB7C)                          # the AssociationMatrix: class word and values of each sprite, of each goal

        def keys(at, step, word, fmt):
            q, n = e.u32(m + at), e.u32(m + at + 4)
            return [[struct.unpack(fmt, e.read(q + step * i + word, 2))[0],
                     e.s32s(e.u32(q + step * i + 4), e.u32(q + step * i + 8)) if e.u32(q + step * i + 8) else []] for i in range(n)]
        n = e.u32(m + 0x28)
        d['known'], d['goalkeys'] = keys(0xC, 0x24, 0x20, '<h'), keys(0x18, 0x14, 0x10, '<H')
        d['assoc'] = e.s32s(e.u32(m + 0x24), n) if n else []
        q = e.u32(m + 0x3C)
        d['affinity'] = [[*e.s32s(q + 0x24 * i + 0x10, 4), e.u8(q + 0x24 * i + 0x20)] for i in range(e.u32(m + 0x40))]
        for k, x in like.items():
            if k[:2] == 'f.':
                d[k] = self.pet_field(p, int(k[3:], 16), x)
            elif k[:3] == 'pi.':
                d[k] = self.pet_field(pi, int(k[4:], 16), x)
        return d

    def field(self, p, off, like):
        k = self.toys.index(p) if p in self.toys else -1
        self.toy = self.kinds[k] if 0 <= k < len(self.kinds) else ''         # (some widths go by the toy's name)
        return super().field(p, off, like)

    def pet_field(self, p, off, like):
        e = self.e
        if isinstance(like, bool):
            return bool(e.u8(p + off))
        if isinstance(like, int):
            w = self.width.get(off, 4)
            if w == 1:                                   # (the port's byte fields are signed or not)
                return e.s8(p + off) if like < 0 else e.u8(p + off)
            return e.s16(p + off) if w == 2 else e.s32(p + off)
        if isinstance(like, float):
            return e.f64(p + off)
        if isinstance(like, list):
            if like[:1] == ['ledge']:
                return self.ledge(e.u32(p + off))
            return e.s32s(p + off, len(like))
        return self.sprite(e.u32(p + off))

    def state(self, like):
        d = super().state(like)
        for q in d['toys'].values():                     # +0x3B98: its place in a list the cursor is in too
            if q is not None:
                q['vars'].pop('s3B98', None)
                q['vars'].pop('s3B78', None)                # its index in the Host, read by nothing
        d['pets'] = {n: self.pet_state(self.pets[int(n[3:])], q) for n, q in like['pets'].items()}
        return d

    def list_of(self, host):
        return [x for x in super().list_of(host) if x[:2] != 'pt' and x not in ('empty', 'case', 'banner')]

    def cursor_update(self):                             # it is in the area's list: Oberon::Run does it
        pass

    def tick(self):
        self.asked = []
        super().tick()


# ------------------------------------------------------------------ the Python port
class PetSide(T.PySide):
    def begin(self, seed):
        r = self.run
        r.rng.s, r.draws, r.events, self.toys, self.freed, self.pets = seed, 0, [], [], [], []
        self.pushes, self.asked, self.tracing, self.told = [], [], False, 0
        real, init = r.rng.rand, r.init_toy

        def rand():
            r.draws += 1
            self.asked.append(self.callers() if self.tracing else None)
            return real()

        def init_toy(t, first=True):
            self.toys.append(t)
            return init(t, first)
        r.rng.rand, r.init_toy = rand, init_toy
        r.tick, r.now = 0, EPOCH
        r.clock = lambda: (T.clock_at(r.tick) // 3600 % 24, T.clock_at(r.tick) // 60 % 60, T.clock_at(r.tick) % 60)
        r.cursor = r.at = (0, 0)

    @staticmethod
    def callers(n=7):
        f, out = sys._getframe(2), []
        while f is not None and len(out) < n:
            out.append(f.f_code.co_name)
            f = f.f_back
        return ' < '.join(out)

    def new_pet(self, key, at, age=12):
        import goalmanager as GM
        import hostchar as HC
        import petbrain as PB
        import petcase as PC
        from petsprite import PetSprite
        r, k = self.run, len(self.pets)
        np = new_pet_hook(key)
        np.li = {'guid': guid(k)}
        np.cls = breed_id(key)
        if k == 0:
            r.shl = PC.run_shl(r)
        r.shl.f274 = 0
        PB._Shl = lambda: r.shl
        pet = PetSprite(r, breed_lnz(key), [], (0, 0), ident='pet:%d' % k, brain=True, newpet=np, start=False)
        b = pet.brain
        s = pet.s
        r.beh[s['id']], r.props[s['id']] = pet, s
        s['sid'] = 3000 + k
        np.finish(b)
        self.pets.append(b)
        self.hook(b)
        pet.vm.sprite = pet                              # (no first placement here: the original has none)
        b.sm.clock = lambda: r.tick * 30 // 17
        b.gm = GM.GoalManager(PB.make_registry(), lambda: petinit.time_now(r))
        b.f3ED0 = petinit.time_now(r)
        b.gm.init_goal_manager(b)
        PC.init_pet_sprite_tail(b, False)
        b.gm.set_goal_processing(False)
        b.f3E10, b.f32A0, b.f4913 = 0, 0, 1
        HC.switch_to_new_environment(b)
        b.f492C = 0
        b.set_z(50)
        b.set_draw_point(*at)
        b.gm.processing = True
        r.shl.f274 = 2
        b.bio[8].set_val(age)
        return b

    def family(self):
        import born
        born.make_family(*self.pets, self.pets[1].bio[8].get_val())

    def hook(self, b):
        push = b.push_event

        def push_event(e, s1, s2):
            self.pushes.append(['push', self.name(b.sprite), e, unborn(self.name(s1)), unborn(self.name(s2))])
            return push(e, s1, s2)
        b.push_event = push_event

    def name(self, x):
        if x is None or x == 'cursor' or x == 'case':
            return x
        if x is petfudge.EMPTY_STAND_IN:
            return None
        for i, b in enumerate(self.pets):
            if x is b.sprite or x is b or isinstance(x, str) and x == b.sprite['id']:
                return 'pet%d' % i
            if hasattr(x, 'token') and x in (b.f4AE0, b.f4AF0, b.f4B00):
                return x.name if not i else '%s.%d' % (x.name, i)
        return super().name(x)

    def input(self, op):
        if op[0] == 'later':
            self.run.tick += op[1]
        elif op[0] == 'older':
            self.pets[op[1]].f3E40 = AGE_WRAP - 1
        else:
            super().input(op)

    @staticmethod
    def worn(b):
        import clothes as CL
        cl = CL.clothing_of(b.pet.drawer.L)
        return [[CL.dll_name(i['dll']) for i in q] for q in (cl.flat, cl.add)]

    def token(self, t, fields):
        return {n: self.name(getattr(t, n)) if n in ('sp1', 'sp2') else int(getattr(t, n)) for n, _ in fields}

    def pet_state(self, b):
        import fudger
        vm, d = b.vm, {}
        d['worn'] = self.worn(b)
        d['rect'], d['z'] = list(b.sprite['rect']), b.sprite['z']
        d['state'] = [b.sm.cur, b.sm.time]
        d['goals'] = [dict(self.token(g, GP.TOK), pt=self.token(g.pt, GP.PT)) for g in b.gm.goals]
        d['processing'] = int(b.gm.processing)
        for n, _off, code in VM:
            x = getattr(vm, n)
            d['vm.' + n] = list(x) if isinstance(code, int) else x if code == 'd' else int(x)
        for n, _off in VM_SPRITES:
            d['vm.' + n] = self.name(getattr(vm, n))
        for n, _off, code in BALL:
            for pre, bs in (('ball.', vm.nbs), ('cur.', vm.cbs)):
                x = bs.get(n, [0] * code if isinstance(code, int) else 0)
                d[pre + n] = [int(y) for y in x][:code] if isinstance(code, int) else int(x)
        for i, f in enumerate(vm.fudge.fudgers):
            for _off, n, code in fudger._LAYOUT:
                x = getattr(f, n)
                d['fud%d.%s' % (i, n)] = x if code == 'd' else int(x)
        d['f.f3DE8'] = self.name(b.f3DE8)
        d['bio'] = [x.val for x in b.bio]
        d['emotions'] = [b.emotions.countdown] + [[t.id, self.name(t.sp1), self.name(t.sp2), t.f28, t.value] for t in b.emotions.tokens if t.id != -1]
        m = b.personality.matrix
        d['known'] = [[int(k.split('|')[-1]), list(v)] for k, v in m.sprite_keys]
        d['goalkeys'] = [[k, list(v)] for k, v in m.goal_keys]
        d['assoc'] = list(m.values)
        d['affinity'] = [[*x['a'], *x['b'], int(x['flag'])] for x in getattr(m, 'affinities', [])]
        for o, pre in ((b, 'f.'), (b.petzinfo, 'pi.')):
            for k, x in vars(o).items():
                if re.fullmatch(r'f[0-9A-F]{3,5}', k) and pre + k not in NOT_FIELDS:
                    if isinstance(x, tuple):
                        x = list(x)
                    if x is None or isinstance(x, (bool, int, float)) or isinstance(x, list) and x and all(type(y) is int for y in x):
                        d[pre + k] = x
                    elif isinstance(x, dict) and 'id' in x or isinstance(x, str) or hasattr(x, 'token'):
                        d[pre + k] = self.name(x)
        return d

    def state(self):
        d = super().state()
        for q in d['toys'].values():
            if q is not None:
                q['vars'].pop('s3B98', None)
                q['vars'].pop('s3B78', None)                # its index in the Host, read by nothing
        d['pets'] = {'pet%d' % i: self.pet_state(b) for i, b in enumerate(self.pets)}
        return d

    def tick(self):
        self.asked = []
        self.run.shl.f360 = self.run.tick + 1            # (a scene without a case keeps no frame counter)
        super().tick()

    def events(self):
        evs = self.run.events
        self.run.events = [(*e[:2], SEEN[1], *e[3:]) if e[2] == SEEN[0] else e for e in evs[self.told:] if e[2] in SEEN]
        out = super().events()
        evs.clear()
        self.run.events, self.told = evs, 0
        p, self.pushes = self.pushes, []
        return out + p


SEEN = ('cursor.sound', 'cursor.playSoundIndex', 'sound', 'sound_global', 'sound_file', 'sound_stop', 'sound_stop_all', 'sound_stop_mine', 'freed')


def unborn(n):
    """The name of a toy that is made but not InitToy'd yet: RunClicks 0x0054E6F3 tells the pet of the item it takes off first."""
    return 'new' if isinstance(n, str) and n.startswith(('?', 'toy:')) else n


def breed_id(key):
    import petinit  # noqa: F401
    import hostchar
    for i, lnz in hostchar.BREEDS.items():
        if lnz.startswith(key + '/'):
            return i
    return {'Catz/Bunny': 1021, 'Dogz/Pig': 1020}[key]


def breed_lnz(key):
    import breedinit as BI
    import petinit
    lnz = petinit.breed_table()[key]['initPet']['lnz']
    d = os.path.join(ROOT, 'res', *key.split('/'), 'LNZ')
    want = lnz.replace('\\', '/').split('/')[-1].upper()
    return next(os.path.join(d, f) for f in os.listdir(d) if f.upper() == want)


def new_pet_hook(key):
    import genetics as G
    import petinit

    class Hook(petinit.NewPet):
        def looks_linez(self, run, breed):               # (NewPet's needs a session)
            rel = G.breed_looks_lnz(breed)
            return None if rel is None else (breed_id(breed), self.seed, G.lib().load(rel, self.seed))
    return Hook(key, petinit.breed_table()[key]['initPet']['female'])


# ------------------------------------------------------------------ comparing
def diff(emu, port):
    out = [('rand', emu['rand'], port['rand'])] if emu['rand'] != port['rand'] else []
    for n, q in port['pets'].items():
        p = emu['pets'][n]
        for k, x in q.items():
            if k == 'goals':
                for i, (a, b) in enumerate(zip(p[k], x)):
                    out += [('%s.goal%d.%s' % (n, i, f), a[f], b[f]) for f in b if f != 'pt' and a[f] != b[f]]
                    out += [('%s.goal%d.pt.%s' % (n, i, f), a['pt'][f], b['pt'][f]) for f in b['pt'] if a['pt'][f] != b['pt'][f]]
            elif not T.same(p[k], x):
                out.append(('%s.%s' % (n, k), p[k], x))
    return out + [x for x in T.diff(emu, port) if x[0] != 'rand']


def flat(p):
    """A port state as {key: value}, the words of tools/emu_pet.mjs."""
    d = {k: p[k] for k in ('area', 'crib', 'rand')}
    for n, q in p['toys'].items():
        if q is None:
            d[n] = None
            continue
        for k in ('rect', 'z', 'player', 'hosted'):
            d['%s.%s' % (n, k)] = q[k]
        for k, v in q['vars'].items():
            d['%s.%s' % (n, k.split('@')[0])] = copy(v)
    for n, q in p['pets'].items():
        for k, x in q.items():
            if k != 'goals':
                d['%s.%s' % (n, k)] = copy(x)
                continue
            for i, g in enumerate(x):
                d.update({'%s.goal%d.%s' % (n, i, f): v for f, v in g.items() if f != 'pt'})
                d.update({'%s.goal%d.pt.%s' % (n, i, f): v for f, v in g['pt'].items()})
    return d


def js_case(c, py):
    """The case with what the JS side needs to know: the pets' files, the names of the fields."""
    import fudger
    import petinit
    fields = {'f.': set(), 'pi.': set()}
    for b in py.pets:
        for k in py.pet_state(b):
            for pre in fields:
                if k.startswith(pre):
                    fields[pre].add(k[len(pre):])
    made = []
    for key, at, age in c['pets']:
        made.append({'breed': key, 'at': at, 'age': age, 'cls': breed_id(key), 'female': petinit.breed_table()[key]['initPet']['female'],
                     'lnz': os.path.relpath(breed_lnz(key), os.path.join(ROOT, 'res')).replace('\\', '/')})
    return dict(c, made=made, garden=T.GARDEN, tok=[n for n, _ in GP.TOK], pt=[n for n, _ in GP.PT], vm=[n for n, _o, _c in VM],
                ball=[[n, k if isinstance(k, int) else 0] for n, _o, k in BALL], fud=[n for _o, n, _c in fudger._LAYOUT],
                fields={k: sorted(v) for k, v in fields.items()})


def js_diff(frames, js):
    """[(tick, [(key, Python's, JS's)])] of the first tick where the two ports part."""
    if len(frames) != len(js):
        return [('frames', [('n', len(frames), len(js))])]
    now = {}
    for i, ((p, pe), (d, je)) in enumerate(zip(frames, js)):
        now.update(d)
        bad = [(k, v, now.get(k, '(none)')) for k, v in p.items() if k in now and not T.same(v, now[k])
               or k not in now and k[:3] == 'pet']
        if pe != je:
            bad.append(('events', pe, je))
        if bad:
            return [(i - 1, bad)]
    return []


def compare_asked(w, py):
    a, b = [w.callers(x) for x in w.asked if x], [x for x in py.asked if x]
    out = ['draws: %d in the original, %d in the port' % (len(a), len(b))]
    for i in range(max(len(a), len(b))):
        out.append('%3d  %s\n     %s' % (i, a[i] if i < len(a) else '-', b[i] if i < len(b) else '-'))
    return '\n'.join(out)


_W = {}


def world(scene='Family_Room', fresh=False):
    if fresh or _W.get('scene') != scene:
        _W.clear()                                       # (one at a time: a world is some hundred MB)
    if 'w' not in _W:
        _W.update(w=PetWorld(scene, fresh or scene == 'Clothes_Closet'), scene=scene)   # (the Paint Can makes pictures too)
    return _W['w']


MODES = ('idle', 'mouse', 'toys', 'two', 'both', 'family')   # both: two pets, toys and the mouse; family: a mother and her nursling, the mouse
KINDS = ('Tennis Ball', 'Yarn Ball', 'Bone', 'Fish Treat Box', 'White Water Bowl', 'Catnip Plant', 'Soccer Ball', 'Red Pillow',
         'Red Feather', 'Chewy Sneaker', 'Red Cat Food Bowl', 'Tug Toy', 'Wood Cat Brush', 'Stick', 'Jingle Ball', 'Catz Plush',
         'Burlap Scratching Post', 'Blue Carpet', 'Water Spray Bottle', 'Red Butterfly', 'Yellow Cat Dancer', 'Cheese')
# more: two of the other toys, any of their classes, and the mouse (moretwo: two pets); dress: the Clothes Closet with four
# items and the mouse, which drops them on the pets and takes them off again (dresstwo: two pets); grow: the mouse, and now and
# then hours or days go by or a pet gets six years older (growfamily: a mother and her nursling)
NEW_MODES = ('more', 'moretwo', 'dress', 'dresstwo', 'grow', 'growfamily')
TWO = ('two', 'both', 'family', 'moretwo', 'dresstwo', 'growfamily')
# clothes naming a texture their DLL has not got: XReallyLoadFromResource 0x00416D40 throws, VerifyActualLoad catches it (tools/emu_throw.py);
# NO_TEXTURE=1: only these
NO_TEXTURE = {'Camping Socks', 'Eye Patch', 'Tan Rib Mittens', 'Tiger Sweater', 'Elephant Pants', 'Fedora Hat', 'Giraffe Hat', 'Tiger Pants',
              'Clown Pants', 'Sheriff Vest', 'Uncle Sam Hat', 'Zebra Pants', 'Princess Pants'}
NO_TEXTURE_ONLY = bool(os.environ.get('NO_TEXTURE'))
FRESH = ('more', 'moretwo')                              # (the goals a toy's DLL registers stay in the exe's registry)
LATER = (2000, 20000, 120000, 960000, 2880000)           # frames: a minute, ten, an hour, eight, a day


def inside(rect, rng, m=0.25):
    """A point of the rect, not at its edges."""
    l, t, r, b = rect
    w, h = max(r - l, 1), max(b - t, 1)
    return [min(1000, max(5, l + int(w * rng.uniform(m, 1 - m)))), min(740, max(5, t + int(h * rng.uniform(m, 1 - m))))]


def user(py, c, s, rng):
    """What the user does before the tick to come, aimed with the port's positions: -> [ops]."""
    if c['mode'] in ('idle', 'two'):
        return [['move', 3, 3]]
    pets = [b.sprite for b in py.pets]
    toys = [t for t in py.run.area if t in py.toys and t['id'] not in py.freed]
    s['wait'] -= 1
    do, at = s['do'], s['at']
    if do == 'rest':
        if s['wait'] > 0:
            return [['move'] + at]
        what = rng.choice(['pet'] * 3 + ['grab'] * 2 + ['right'] * 3 + ['toy'] * (5 if toys else 0) + ['wiggle', 'double', 'rest', 'away'])
        s['do'], s['who'] = what, rng.randrange(len(pets))
        q = pets[s['who']]
        if what == 'toy':
            q = rng.choice(toys)
        if what == 'pet':                                # the hand over the pet, to and fro, no button
            s['wait'] = rng.choice([20, 60, 120])
        elif what in ('grab', 'toy', 'right'):
            s['at'] = inside(q['rect'], rng, 0.35 if what == 'right' else 0.25)
            s['wait'], s['v'] = rng.choice([1, 2, 6, 20, 60, 150]), rng.choice([0, 3, 15, 50])
            s['to'] = rng.choice(pets) if what == 'toy' and rng.random() < 0.5 else None
            return [['rpress' if what == 'right' else 'press'] + s['at']]
        elif what == 'double':
            s['at'] = inside(q['rect'], rng, 0.35 if what == 'right' else 0.25) if rng.random() < 0.5 else [rng.randrange(20, 1000), rng.randrange(20, 740)]
            s['do'], s['wait'] = 'rest', rng.choice([5, 40])
            return [['dblclick'] + s['at']]
        elif what == 'wiggle':
            s['wait'] = rng.choice([15, 40])
        else:
            s['do'], s['wait'] = 'rest', rng.choice([20, 100, 250])
            if what == 'away':
                s['at'] = [rng.randrange(20, 1000), rng.randrange(20, 740)]
        return [['move'] + s['at']]
    if do in ('pet', 'wiggle'):
        if do == 'pet':
            s['at'] = inside(pets[s['who']]['rect'], rng, 0.2)
        else:
            s['at'] = [min(1000, max(5, at[0] + rng.randint(-60, 60))), min(740, max(5, at[1] + rng.randint(-60, 60)))]
        if s['wait'] <= 0:
            s['do'], s['wait'] = 'rest', rng.choice([10, 60, 200])
        return [['move'] + s['at']]
    v = s['v']                                           # something held
    if s['to'] is not None:
        a = inside(s['to']['rect'], rng)
        at = [at[k] + max(-30, min(30, a[k] - at[k])) for k in (0, 1)]
    s['at'] = [min(1000, max(5, at[0] + rng.randint(-v, v))), min(740, max(5, at[1] + rng.randint(-v, v)))]
    if s['wait'] <= 0:
        s['do'], s['wait'] = 'rest', rng.choice([30, 100, 250])
        return [['rrelease' if do == 'right' else 'release'] + s['at']]
    return [['move'] + s['at']]


def dresser(py, c, s, rng):
    """The user of dress, dresstwo: carries an item to a pet and drops it there, or presses on a pet (0x0054E6F3: what it
    wears where the cursor is comes off and is in the hand), and drops that somewhere."""
    pets = [b.sprite for b in py.pets]
    toys = [t for t in py.run.area if t in py.toys and t['id'] not in py.freed]
    s['wait'] -= 1
    if s['do'] == 'rest':
        if s['wait'] > 0:
            return [['move'] + s['at']]
        worn = [b.sprite for b in py.pets if any(py.worn(b))]
        s['to'] = rng.choice(pets)
        if toys and (not worn or rng.random() < 0.6):
            q = rng.choice(toys)
            s['do'], s['wait'] = 'carry', 45
        else:
            q, s['do'], s['wait'] = rng.choice(worn or pets), 'strip', rng.choice([2, 12, 30])
        s['at'] = inside(q['rect'], rng, 0.2)
        return [['press'] + s['at']]
    if s['do'] == 'carry':
        a = inside(s['to']['rect'], rng, 0.4)
        s['at'] = [s['at'][k] + max(-30, min(30, a[k] - s['at'][k])) for k in (0, 1)]
        if max(abs(a[k] - s['at'][k]) for k in (0, 1)) < 8:
            s['wait'] = min(s['wait'], 0)
    else:
        s['at'] = [min(1000, max(5, s['at'][k] + rng.randint(-25, 25))) for k in (0, 1)]
        s['at'][1] = min(740, s['at'][1])
    if s['wait'] <= 0:
        s['do'], s['wait'] = 'rest', rng.choice([4, 12, 30])
        return [['release'] + s['at']]
    return [['move'] + s['at']]


def passing(py, c, s, rng):
    """The time that goes by before the tick to come (grow, growfamily): -> [ops]."""
    s['next'] = s.get('next', 25) - 1
    if s['next'] > 0:
        return []
    s['next'] = rng.choice([10, 40, 90])
    n = rng.choice(LATER)
    if s.get('gone', 0) + n > 50000000:                  # (timeGetTime stays a positive int)
        n = 2000
    s['gone'] = s.get('gone', 0) + n
    ops = [['later', n]]
    if rng.random() < 0.6:
        ops.append(['older', rng.randrange(len(py.pets))])
    return ops


def make_case(mode, breeds, seed, ticks, age=None):
    import random
    rng = random.Random('%s %s %d' % (mode, ' '.join(breeds), seed))
    n = 2 if mode in TWO else 1
    pets = [[breeds[k % len(breeds)], [300 + 350 * k + rng.randrange(0, 200), rng.randrange(420, 660)],
             age if age is not None else rng.choice([7, 12, 25, 40, 60])] for k in range(n)]
    if mode in ('family', 'growfamily'):
        pets[0][2], pets[1][2], pets[1][0] = max(pets[0][2], 25), rng.choice([0, 3, 5]), pets[0][0]
    toys = [[t, [rng.randrange(150, 900), rng.randrange(300, 700)]] for t in rng.sample(KINDS, 2)] if mode in ('toys', 'both') else []
    if mode in ('more', 'moretwo'):
        names = sorted(set(T.toys()) - set(KINDS))
        a = rng.choice(names)
        b = rng.choice(T.PARTNERS[a]).partition(':')[0] if a in T.PARTNERS and rng.random() < 0.5 else rng.choice(names)
        toys = [[t, [rng.randrange(150, 900), rng.randrange(300, 700)], rng.randrange(T.CLASSES.get(t, 1)) if rng.random() < 0.3 else 0]
                for t in (a, b)]
    elif 'dress' in mode:
        # (not the hosts' own, "... SouthHost": no strip in their DLLs, LoadFilmstrip 0x00416DE8 throws when one is laid down)
        d = os.path.join(ROOT, 'res', 'Clothes')
        items = rng.sample([n.replace('_', ' ') for n in sorted(os.listdir(d)) if os.path.isdir(os.path.join(d, n, 'FLH'))
                            and (n.replace('_', ' ') in NO_TEXTURE or not NO_TEXTURE_ONLY)], 4)
        toys = [[t, [rng.randrange(150, 900), rng.randrange(300, 700)]] for t in items]
    elif 'grow' in mode and age is None:
        for q in pets[:1]:                               # (young ones have the most ahead)
            q[2] = max(rng.choice([7, 11, 12, 18, 30, 94]), 25 if mode == 'growfamily' else 0)
    return {'kind': 'petLive', 'mode': mode, 'scene': 'Clothes_Closet' if 'dress' in mode else 'Family_Room', 'seed': seed, 'pets': pets, 'toys': toys, 'ticks': ticks, 'ops': []}, rng


def kind_of(x):
    return 'pushes' if x[0] == 'push' else 'steps' if x[0] == 'sound' and x[1] is None else 'sounds'


def run_case(c, rng, verbose=False, stop='rand', tracing=False):
    """-> ([(tick, [differences])], the port's [state, events] per tick, the text about the first rand() split)"""
    w = world(c['scene'], c['mode'] in FRESH)
    w.reset()
    toys = list(dict.fromkeys([t[0] for t in c['toys']] + PETS_MAKE))
    w.load(*toys)
    w.load_breeds(*dict.fromkeys(q[0] for q in c['pets']))
    w.load(*toys)                                        # (mapping a DLL resets the world)
    w.kinds = [t[0] for t in c['toys']]
    py = PetSide(c['scene'])
    for x in (w, py):
        x.begin(c['seed'])
        for t in c['toys']:
            x.add(*t)
        for q in c['pets']:
            x.new_pet(*q)
        if c['mode'] in ('family', 'growfamily'):
            x.family()
    w.e.call('Host::FixZOrder', 1, this=w.area)          # Area::RealGoToArea's, the pets and toys there
    py.run.fix_zorder(True)
    bad, frames, text = [], [], ''
    s = {'do': 'rest', 'wait': 20, 'at': [3, 3]}

    def look(t):
        p = py.state()
        q = w.state(p)
        d = diff(q, p)
        if t == 'made':                                  # (+0x3CCC: not set before a toy's first bounce)
            d = [x for x in d if not x[0].endswith('.b3CCC')]
        ev = [x[:-1] for x in w.log if x[:2] != ['event', 11]]
        w.log = []
        pe = py.events()
        frames.append([flat(p), pe])
        for kind in ('pushes', 'steps', 'sounds'):      # PORT: a frame's footsteps are played after its other sounds
            a, b = ([x for x in q if (kind_of(x)) == kind] for q in (ev, pe))
            if kind == 'sounds':                         # PORT: a pet's script sounds are passed on after its brain's update
                a, b = (sorted(x, key=lambda y: str(y[1]) if y[0] == 'sound' else '') for x in (a, b))
            if a != b:
                d.append((kind, a, b))
        if verbose:
            for i, b in enumerate(py.pets):
                g = b.gm.goals[0]
                print(t, i, 'state %02X goal %02X plan %02X step %d' % (b.sm.cur, g.goal & 0xFF, g.pt.plan & 0xFF, g.pt.step),
                      p['pets']['pet%d' % i]['rect'], 'draws', len(py.asked), pe if not i else '', 'BAD %d' % len(d) if d else '')
        if d:
            bad.append((t, d))
        return d
    w.tracing = py.tracing = tracing
    look('made')
    for t in range(c['ticks']):
        ops = (dresser if 'dress' in c['mode'] else user)(py, c, s, rng)
        if 'grow' in c['mode']:
            ops = passing(py, c, s, rng) + ops
        c['ops'].append(ops)
        for op in ops:
            py.input(op)
            w.input(op)
        py.tick()
        w.tick()
        d = look(t)
        if d and (stop == 'any' or any(x[0] == 'rand' for x in d)):
            text = compare_asked(w, py) if tracing and any(x[0] == 'rand' for x in d) else ''
            break
    c['js'] = js_case(c, py)
    return bad, frames, text


def one(a):
    """A worker's case -> (case, ticks done, lines)"""
    import traceback
    mode, breeds, seed, ticks, age, verbose, trace, js = a
    c, rng = make_case(mode, breeds, seed, ticks, age)
    try:
        bad, frames, text = run_case(c, rng, verbose, tracing=trace)
    except Exception:
        _W.clear()
        return c, max(len(c['ops']) - 1, 0), ['tick %d' % (len(c['ops']) - 1)] + traceback.format_exc().splitlines()[-14:]
    seen, out = set(), []
    for t, d in bad:
        new = [x for x in d if x[0] not in seen]
        seen |= {x[0] for x in d}
        if new:
            out.append('  tick %s %s' % (t, c['ops'][t] if t != 'made' else ''))
            out += ['     ' + ' | '.join(str(y)[:300] for y in x) for x in new[:40]]
    if js:
        from emu_tests import run_js
        for t, d in js_diff(frames, run_js([c['js']])[0]):
            out.append('  JS tick %s' % t)
            out += ['     ' + ' | '.join(str(y)[:300] for y in x) for x in d[:40]]
    return c, len(frames) - 1, out + (text.splitlines() if text else [])


# (mode, breeds, seed, age): each kind of life once; `--n` gives their length
LIVES = (('idle', ('Catz/Calico',), 1, 25), ('idle', ('Dogz/Labrador',), 1, 12), ('mouse', ('Catz/Siamese',), 2, None),
         ('mouse', ('Dogz/Mutt',), 1, 7), ('toys', ('Dogz/Dachshund',), 101, 12), ('toys', ('Catz/Orange_Shorthair',), 101, None),
         ('family', ('Catz/Calico',), 2, None), ('family', ('Dogz/Labrador',), 2, None),
         ('two', ('Catz/Calico', 'Dogz/Labrador'), 2, None), ('both', ('Dogz/Chihuahua', 'Catz/Persian'), 3, None))


def livingpet(args, Result, run_js):
    """Whole pets in the garden (LIVES), nothing between their parts replaced: the original's own frame against
    tools/ and faithful/, tick by tick."""
    r = Result('whole pets')
    ticks = max(60, args.n // 2)
    for mode, breeds, seed, age in LIVES:
        c, n, lines = one((mode, breeds, seed, ticks, age, False, False, args.js))
        for _ in range(n):
            r.check(True, '')
        if lines:
            r.check(False, '%s %s seed %d: %s' % (mode, ' '.join(breeds), seed, ' '.join(x.strip() for x in lines[:6])))
    r.notes.append('%d lives of %d ticks' % (len(LIVES), ticks))
    return r


TESTS = {'livingpet': livingpet}

if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('breeds', nargs='*')
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--n', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=20)
    ap.add_argument('--age', type=int)
    ap.add_argument('--mode', default='idle')
    ap.add_argument('--jobs', type=int, default=1)
    ap.add_argument('--trace', action='store_true', help='who asked for each rand() of the tick where they part')
    ap.add_argument('-v', action='store_true')
    ap.add_argument('--js', action='store_true', help='and the JS port against the Python one')
    a = ap.parse_args()
    brs = a.breeds or ['Catz/Calico']
    work = [(m, (br,) + tuple(x for x in brs if x != br), sd, a.ticks, a.age, a.v, a.trace, a.js)
            for m in a.mode.split(',') for sd in range(a.seed0, a.seed0 + a.n) for br in brs]
    if a.jobs > 1:
        from concurrent.futures import ProcessPoolExecutor
        ex = ProcessPoolExecutor(a.jobs)
        res = ex.map(one, work)
    else:
        res = map(one, work)
    for c, n, out in res:
        print('%s seed %d %s toys %s: %d ticks%s' % (c['mode'], c['seed'], c['pets'], [t[0] + (':%d' % t[2] if t[2:] and t[2] else '') for t in c['toys']], n, ' DIFFER' if out else ' equal'))
        print('\n'.join(out), end='\n' if out else '', flush=True)
