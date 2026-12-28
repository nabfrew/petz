"""toybody of tools/emu_tests.py: the toys' own code (Toyz/*.toy and the exe's toy classes) under Unicorn, against
tools/toybeh/*.py and faithful/toybeh/*.js.  See docs/reverse-engineering/notes/toybodies.md.

The emulator's side is a small living world: the exe, its C runtime and resource loading (tools/emu_load.py), a
DownloadArea with a real SurfaceMap as the current area, a Crib, the cursor sprite, and the toy's DLL, mapped, relocated
and bound to the exe.  The toy is made by the original's own XDownload::DLLNew and ToySprite::InitToy, and its ticks are the
three Host passes of Oberon::Run.  Replaced by recorders: sounds, PushEventToAllPetz, the Windows cursor, the stage."""
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from emu import Emu, EmuError, _align  # noqa: E402
import emu_load  # noqa: E402
from image import ROOT  # noqa: E402
from pe import PE  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE, x86_const as X  # noqa: E402

G_OBERON, G_SHL = 0x00643AC0, 0x00640A40
G_DLG = 0x00640A48                                       # g_DlgGlobals
G_AREA = G_OBERON + 0x10
AREA_CTOR, SURFACE_CTOR = 0x00528800, 0x005671E0
ALPO_CTOR, CURSOR_CTOR = 0x00520110, 0x005333A0
G_EMPTY, G_CURSOR, G_CASE, G_HART = 0x00644018, 0x00643548, 0x00643E2C, 0x00643F48
S_SOUND = 0x006430B0                                     # AlpoSprite::s_Sound
S_SOUND_INIT, S_USER_GRAB, S_USER_STOP = 0x00643238, 0x006431F8, 0x00643208
TOYZ = 0x006435B8                                        # DownloadInfo::s_DownloadedToyz
DLL_BASE = 0x20000000
TOY_SIZE = 0x5000
PLAYPEN = (0, 0, 1024, 768)


BENIGN = {'DisableThreadLibraryCalls': (1, 1)}


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


def toy_path(name):
    for g in ('catz4', 'dogz4'):
        p = os.path.join(ROOT, 'game', g, 'Toyz', name + '.toy')
        if os.path.exists(p):
            return p
    raise FileNotFoundError(name)


def _to80(x):
    m, ex = math.frexp(abs(x))
    sign = 0x8000 if math.copysign(1.0, x) < 0 else 0
    return (int(math.ldexp(m, 64)), ex + 16382 | sign) if x else (0, sign)


def _from80(r):
    v = math.ldexp(r[0], (r[1] & 0x7FFF) - 16383 - 63) if r[0] else 0.0     # (int -> float rounds to nearest)
    return -v if r[1] & 0x8000 else v


def _ext(r):
    """An 80-bit register as tools/x87.py's (m, e), exactly; zeros as doubles (their sign)."""
    if not r[0]:
        return -0.0 if r[1] & 0x8000 else 0.0
    return (-r[0] if r[1] & 0x8000 else r[0]), (r[1] & 0x7FFF) - 16383 - 63


def _ext80(x):
    if not isinstance(x, tuple):
        return _to80(x)
    m, e = x
    a = abs(m)
    n = 64 - a.bit_length()                         # (-1: x87._round carried to 2^64)
    return (a << n if n >= 0 else a >> -n, e - n + 16383 + 63 | (0x8000 if m < 0 else 0)) if a else (0, 0)


class X87Trig:
    """fsin, fcos and fpatan as the processor and the port do them (tools/x87.py): Unicorn would ask this machine's C library,
    and a last bit off is a pixel off where speed * cos(heading) is a whole number (every throw's first tick)."""

    def __init__(self, e):
        self.e, self.top = e, None

    def patch(self, lo, code):
        """The code at lo: every such instruction (found by a linear disassembly) gets its hook."""
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        cs = Cs(CS_ARCH_X86, CS_MODE_32)
        cs.skipdata = True
        n = 0
        for a, _size, mn, _ops in cs.disasm_lite(code, lo):
            if mn in ('fsin', 'fcos', 'fpatan'):
                self.e.uc.hook_add(UC_HOOK_CODE, self._hook, mn, begin=a, end=a)
                self.e.uc.mem_write(a, b'\xDD\xD8' if mn == 'fpatan' else b'\xD9\xD0')    # fstp st(0) / fnop
                n += 1
        return n

    def _hook(self, uc, a, size, mn):
        import x87
        top = self.e.reg('fpsw') >> 11 & 7
        r0, r1 = X.UC_X86_REG_FP0 + top, X.UC_X86_REG_FP0 + (top + 1 & 7)
        x = _ext(uc.reg_read(r0))
        if mn == 'fpatan':
            uc.reg_write(r1, _ext80(x87.fpatan(_ext(uc.reg_read(r1)), x)))
        else:
            uc.reg_write(r0, _ext80(getattr(x87, mn)(x)))


class ToyEnv(emu_load.LoadEnv):
    """LoadEnv + the .toy DLLs' code."""

    def __init__(self, e, pal):
        super().__init__(e, pal)
        self.dlls, self.next_dll = {}, DLL_BASE           # module index -> (PE, base)
        self.keys_down = set()
        self.traps, self.hits = {}, set()                 # hits: the DLLs' basic blocks run
        self.math = X87Trig(e)
        self.math.patch(e.img.text_lo, e.read(e.img.text_lo, e.img.text.vsize))
        self.imp('GetProcAddress', self._proc, 2)
        self.imp('LoadStringA', self._string, 4)
        self.imp('FreeLibrary', lambda m: 1, 1)
        self.imp('GetCurrentDirectoryA', lambda n, p: e.write(p, b'C:\\Petz\0') or 7, 2)
        # the clock: seconds since 0:00, which the world moves on with its ticks
        self.now, self.ticks, self.tm = clock_at(0), 0, e.alloc(36)
        for n, k in (('CreatePopupMenu', 0), ('DestroyMenu', 1), ('InsertMenuItemA', 4), ('ClientToScreen', 2)):
            self.imp(n, lambda *a: 1, k)                 # the Paint Can's colours
        self.imp('GetForegroundWindow', lambda: 1, 0)
        self.imp('GetWindowThreadProcessId', lambda h, p: 1, 2)
        self.imp('GetCurrentThreadId', lambda: 1, 0)
        self.imp('GetAsyncKeyState', lambda k: 0x8000 if k in self.keys_down else 0, 1)
        self.imp('time', lambda p: 1000000 + self.now, 1, cdecl=True)
        self.imp('timeGetTime', lambda: self.ticks * 30, 0)                # tools/petinit.py time_get_time
        # FindFiles on Resource\\Songz (the Music Box): the port's list
        self.songz = []
        self.imp('SetCurrentDirectoryA', lambda p: 1, 1)
        self.imp('FindFirstFileA', self._find_first, 2)
        self.imp('FindNextFileA', self._find_next, 2)
        self.imp('FindClose', lambda h: 1, 1)
        self.crt = {'lstrlenA': e.stub(lambda em, a: len(em.read_cstr(a[0])), 1, 'stdcall'),
                    'localtime': e.stub(self._localtime, 1, 'cdecl')}

    def _load_library(self, em, a):
        path = em.read_cstr(a[0]).decode('latin-1').replace('/', '\\')
        base, ext = os.path.splitext(path.split('\\')[-1])
        if ext.lower() != '.toy':
            return super()._load_library(em, a)
        return self.module('Toyz/' + base.replace(' ', '_'))

    def _find_first(self, pattern, data):
        from toybeh import Music_Box
        p = self.e.read_cstr(pattern).lower()
        self.songz = [n for n in Music_Box.SONGZ if p.endswith(b'.wav')]
        return 1 if self._find_next(1, data) else 0xFFFFFFFF

    def _find_next(self, _h, data):
        if not self.songz:
            return 0
        self.e.write(data, bytes(0x140))
        self.e.write(data + 0x2C, self.songz.pop(0).encode() + b'\0')
        return 1

    def _localtime(self, em, a):
        t = em.u32(a[0]) - 1000000
        em.write(self.tm, struct.pack('<9i', t % 60, t // 60 % 60, t // 3600 % 24, 23, 11, 99, 4, 356, 0))
        return self.tm

    def _find(self, mod, name, typ):
        if name >= 0x10000 and typ >= 0x10000:
            return super()._find(mod, name, typ)
        types = {10: 'RCDATA', 2: 'BITMAP'}               # MAKEINTRESOURCE
        name = self.e.read_cstr(name).decode() if name >= 0x10000 else str(name)
        typ = self.e.read_cstr(typ).decode() if typ >= 0x10000 else types[typ]
        return super()._find(mod, self.cstr(name), self.cstr(typ))

    def _proc(self, mod, name):
        pe, delta = self.dlls[mod]
        n = self.e.read_cstr(name).decode()
        for va, nm in pe.exports().items():
            if nm == n:
                return va + delta
        return 0

    def _string(self, mod, sid, buf, size):
        import glob
        d = os.path.join(emu_load.RES, self.modules[mod], 'STRING')
        for p in glob.glob(os.path.join(glob.escape(d), '*.txt')):
            with open(p, encoding='utf-8') as f:
                for ln in f:
                    k, _, v = ln.rstrip('\n').partition('\t')
                    if k == str(sid):
                        b = v.encode('latin-1')[:size - 1]
                        self.e.write(buf, b + b'\0')
                        return len(b)
        return 0

    def missing(self, what):
        """An import nothing here answers: reaching it stops the run."""
        if what not in self.traps and what.split('!')[1] in BENIGN:
            r, n = BENIGN[what.split('!')[1]]
            self.traps[what] = self.e.stub(lambda em, a: r, n, 'stdcall')
        if what not in self.traps:
            def stop(em, a):
                raise EmuError('import ' + what)
            self.traps[what] = self.e.stub(stop, 0)
        return self.traps[what]

    unmapped, dll_step = (), 0x100000                     # sections left out; the DLLs' distance

    def watch(self, base, size):
        self.e.uc.hook_add(UC_HOOK_BLOCK, lambda uc, a, n, _: self.hits.add(a), begin=base, end=base + size)

    def map_dll(self, m, path):
        from dlldis import exe_ordinals
        e, pe = self.e, PE(path)
        base = self.next_dll
        keep = [s for s in pe.sections if s.name not in self.unmapped]
        size = _align(pe.size_image if not self.unmapped else max(s.vaddr + s.vsize for s in keep))
        self.next_dll += (size + self.dll_step - 1) & -self.dll_step
        delta = base - pe.image_base
        e.uc.mem_map(base, size)
        for s in keep:
            n = min(s.raw_size, s.vsize if s.vsize else s.raw_size)
            if n:
                e.uc.mem_write(base + s.vaddr, pe.data[s.raw_off:s.raw_off + n])
        rva, total = pe.dirs[5]
        p = pe.rva2off(rva)
        end = p + total
        while p < end:
            page, n = struct.unpack_from('<II', pe.data, p)
            if not n:
                break
            for k in range((n - 8) // 2):
                w, = struct.unpack_from('<H', pe.data, p + 8 + 2 * k)
                if w >> 12 == 3:
                    a = base + page + (w & 0xFFF)
                    e.w32(a, e.u32(a) + delta)
            p += n
        ords = exe_ordinals()
        crt = {}
        for iat, (dll, name) in e.img.imports.items():
            crt.setdefault(name, e.u32(iat))
        cexp = {n: va for va, n in PE(os.path.join(ROOT, 'game', 'catz4', 'MSVCRT.DLL')).exports().items()}
        for iat, (dll, name) in pe.imports().items():
            if dll.lower().startswith('petz 4'):
                va = ords[int(name[4:])]
            elif name in ('??2@YAPAXI@Z', 'malloc'):
                va = self.new
            elif name in ('??3@YAXPAX@Z', 'free'):
                va = self.free
            elif name in self.crt or name in crt:
                va = self.crt.get(name) or crt[name]
            else:
                va = cexp.get(name) if 'MSVCRT' in dll.upper() else None
                va = va or self.missing('%s!%s' % (dll, name))
            e.w32(iat + delta, va)
        self.dlls[m] = (pe, delta)
        for s in pe.sections:
            if s.is_code:
                self.math.patch(base + s.vaddr, e.read(base + s.vaddr, s.vsize))
        self.watch(base, size)
        e.call(pe.image_base + delta + pe.entry_rva, base, 1, 0)       # _DllMainCRTStartup(DLL_PROCESS_ATTACH)


class ToyWorld:
    PER_TOY = False                                      # self.toy is the case's toy, not the one being read

    def __init__(self, scene='Family_Room'):
        from render_ballz import load_game_palette
        self.e = e = Emu()
        e.init_math()
        self.env = ToyEnv(e, load_game_palette())
        self.log, self.names, self.inst = [], {}, {}
        self.shl = self.env.shl
        self._functions()
        e.write(self.shl + 0x288, struct.pack('<4i', 0, 0, 1024, 768))     # XRegion::RealAppend's first cost
        e.write(self.shl + 0x2AC, struct.pack('<4i', *PLAYPEN))
        e.w32(self.shl + 0x28, 1)
        e.w8(self.shl + 0x380, 1)                        # Play Sound Effects
        e.w32(self.shl + 0x30, 1)
        self.area = self._area(scene, 'Area/' + scene)
        self.crib = self._area('Crib')
        tab = e.alloc(0x20)
        e.w32(tab + 0xC, self.area)
        e.w32(tab + 0x1C, self.crib)
        e.write(G_OBERON + 0x34, struct.pack('<3I', tab, 2, 2))
        e.w32(G_AREA, self.area)
        self.sprites, self.buf = {}, e.alloc(0x20)
        e.w32(G_DLG, e.alloc(0x100))                     # no dialog open
        self.empty = self._sprite('empty', ALPO_CTOR, G_EMPTY)
        self.cursor = self._sprite('cursor', CURSOR_CTOR, G_CURSOR)
        self.v(self.cursor, 0x190, 0, 4)                 # its type, as InitCursorSprite 0x005334D0 -> InitAlpoSprite sets it
        # the case: never NULL in the game (a toy's host is compared with it), here nobody's host
        self._sprite('case', ALPO_CTOR, G_CASE)
        self.point, xc = e.alloc(8), e.alloc(0x140)
        e.call(0x00434390, this=xc)                      # XCursor::theirCursor
        e.w32(0x0063B138, xc)
        e.call(0x00434420, this=xc)
        self._patch(0x00469830, lambda em, a: 0, 1)      # XStage::DrawSprites
        self.toys, self.freed = [], set()
        e.uc.hook_add(UC_HOOK_CODE, self._made, begin=0x00567BA0, end=0x00567BA0)
        e.uc.hook_add(UC_HOOK_CODE, self._gone, begin=0x00520D90, end=0x00520D90)
        self.saved = None

    def _gone(self, uc, a, size, _):                     # ~AlpoSprite
        self.freed.add(self.e.reg('ecx'))

    def _made(self, uc, a, size, _):                     # ToySprite::InitToy
        p = self.e.reg('ecx')
        self.names[p] = 'toy%d' % len(self.toys)
        self.toys.append(p)

    def reset(self):
        """Back to the empty area: every page written since is put back."""
        e = self.e
        if self.saved is None:
            self.vector(G_OBERON + 0x4C)
            self.saved = [(b, e.read(b, n)) for b, n in self.ranges()], e.heap_ptr
            return
        pages, hp = self.saved
        for b, d in pages:
            e.write(b, d)
        self.dirty_heap = e.heap_ptr
        e.write(hp, bytes(e.heap_ptr - hp))
        e.heap_ptr = hp
        self.names = {p: n for p, n in self.names.items() if n in FIXED}
        self.inst.clear()
        self.freed.clear()

    def ranges(self):
        """The exe's data and the heap in use."""
        from emu import HEAP_BASE
        pe = self.e.pe
        return [(pe.image_base + s.vaddr, s.vsize) for s in pe.sections if s.name in ('.data', '.bss')] + \
            [(HEAP_BASE, self.e.heap_ptr - HEAP_BASE)] + \
            [(pe2.image_base + dl + s.vaddr, s.vsize) for pe2, dl in self.env.dlls.values() for s in pe2.sections
             if s.name not in ('.text', '.rdata', '.rsrc', '.reloc')]

    def vector(self, at, n=0):
        self.e.write(at, struct.pack('<3I', self.e.alloc(4), 0, 1))

    def _area(self, name, module=None):
        e = self.e
        a = e.alloc(0x1000)
        e.call(AREA_CTOR, 1, this=a)
        e.write(a + 0x322, name.replace('_', ' ').encode() + b'\0')
        e.w32(a + 0x10C, 3)                              # InitHost(3, false, 0)
        e.w8(a + 8, 1)
        if module:
            srf = self.env.cstr('\\Art\\Sprites\\Area\\%s\\%s.srf' % (name, self.surface_name(name)))
            sm = e.alloc(0x20)
            e.call(SURFACE_CTOR, srf, self.env.library(module), this=sm)
            e.w32(a + 0x8C8, sm)
            import scene as S
            for q in S.load_scene(name).get('adjRegion', []) + GARDEN:     # its DLL's SetAdjRegion calls
                e.call('XRegion::RealAppend', e.alloc_words(q['rect']), this=self.v(a, 0x48, q['list']))
        return a

    def surface_name(self, scene):
        import scene as S
        return S.load_scene(scene)['background'].upper()

    def _sprite(self, name, ctor, at):
        e = self.e
        s = e.alloc(TOY_SIZE)
        e.call(ctor, 1, this=s)
        e.w32(at, s)
        self.names[s] = name
        return s

    # -- the functions replaced
    def _patch(self, va, func, nargs, conv='thiscall'):
        e = self.e
        t = e.stub(func, nargs, conv)
        e.write(va, b'\xE9' + struct.pack('<i', t - va - 5))

    def name(self, p):
        if p == 0:
            return None
        return self.names.get(p, '?%08X' % p)

    def _say(self, *a):
        self.log.append(list(a) + [self.e.rand_calls])
        return 0

    def _functions(self):
        e, say, name = self.e, self._say, self.name

        def play(em, a):
            fx = em.s32s(a[2], 3) + [em.u8(a[2] + 12)]
            em.write(a[0], struct.pack('<5I', a[1], 0, 1, 0, 0))         # the DxSHandle, valid
            who = em.reg('ecx')
            if who == S_SOUND:
                say('global', s32(a[1]))
            else:
                say('sound', name(who), s32(a[1]), fx[3], fx[0], fx[1], fx[2])
            return a[0]
        self._patch(0x00467510, play, 4)

        def play_file(em, a):                            # the Music Box's songs
            fx = em.s32s(a[2], 3) + [em.u8(a[2] + 12)]
            em.write(a[0], bytes(20))
            say('sound_file', name(em.reg('ecx')), em.read_cstr(a[1]).decode().split('\\')[-1], fx[3], fx[0], fx[1], fx[2])
            return a[0]
        self._patch(0x00467AF0, play_file, 4)
        self._patch(0x00466F60, lambda em, a: 1, 1)
        self._patch(0x0040A7F0, lambda em, a: em.u8(em.reg('ecx') + 8), 0)          # DxSHandle::IsValid
        self._patch(0x00467C40, lambda em, a: say('stop', em.u32(a[0])), 1)
        for va, n, k in ((0x00467D50, 'stopall', 0), (0x00467D60, 'stopmine', 0),
                         (0x00467D30, 'stopgroup', 1), (0x00467C80, 'groupfx', 2)):
            self._patch(va, (lambda n: lambda em, a: say(n))(n), k)
        self._patch(0x0054B3B0, lambda em, a: say('event', a[0], *[name(x) for x in a[1:3]]), 4, 'cdecl')
        self._patch(0x00468570, lambda em, a: 0, 0)      # XSprite::FixStage
        self._patch(0x00434D10, lambda em, a: 0, 1)      # XCursor::ChangeCursorImage
        self._patch(0x00452B70, self._get_inst, 5)
        self._patch(0x00452830, lambda em, a: self.inst.__setitem__(em.read_cstr(a[0]), em.read(a[1], a[2])) or 0, 4)
        self._patch(0x00452CD0, lambda em, a: self.inst.pop(em.read_cstr(a[0]), None) and 0 or 0, 1)
        self._patch(0x00455910, lambda em, a: 0, 0)      # UpdateInitGasGuage

    def _get_inst(self, em, a):
        """CDataFile::GetInstData(name, to, size, type, bool)"""
        v = self.inst.get(em.read_cstr(a[0]))
        if v is None:
            return 0
        em.write(a[1], v[:a[2]])
        return 1

    # -- toys
    def load(self, *names):
        """The LoadInfos of the toys' DLLs into DownloadInfo::s_DownloadedToyz."""
        e, env, ok = self.e, self.env, 1
        self.toy = names[0]
        for name in names:
            m = env.module('Toyz/' + name.replace(' ', '_'))
            if m not in env.dlls:                        # here: a call inside a trap would lose the registers
                env.map_dll(m, toy_path(name))
                self.saved = None
                self.reset()                             # the DLL as it is after its start-up
        e.write(TOYZ, struct.pack('<3I', e.alloc(0x430), 0, 1))
        for name in names:
            path = env.cstr('\\Resource\\Toyz\\%s.toy' % name)
            ok &= e.call('XDownload::GetDefaultLoadInfoFromDLL', TOYZ, 2, path,
                         env.library('Toyz/' + name.replace(' ', '_')))
        return ok & 0xFF, e.u32(TOYZ + 4)

    def make(self, name, index=0):
        return self.e.call(0x00439070, 2, self.env.cstr('\\Resource\\Toyz\\%s.toy' % name), index)

    def trace(self, n=40):
        """Debugging: keep the last n basic blocks run; -> a function that returns them, named."""
        from collections import deque
        from unicorn import UC_HOOK_BLOCK
        q = deque(maxlen=n)
        self.e.uc.hook_add(UC_HOOK_BLOCK, lambda uc, a, size, _: q.append(a))
        return lambda: ['%08X %s' % (a, self.where(a)) for a in q]

    def where(self, a):
        if self.e.img.is_code(a):
            return self.e.img.func_name(a)
        for m, (pe, delta) in self.env.dlls.items():
            if pe.image_base + delta <= a < pe.image_base + delta + pe.size_image:
                return '%s!%08X' % (self.env.modules[m].split('/')[1], a - delta)
        return self.e.slots.get(a & ~15, '')

    def v(self, p, slot, *args):
        """Virtual slot `slot` of the sprite p."""
        return self.e.call(self.e.u32(self.e.u32(p) + slot), *args, this=p)

    def place(self, t, x, y):
        self.v(t, 0x38, self.e.alloc(8), x, y)
        self.v(self.area, 0x14, t, 0)

    # -- a case
    def start(self, name, index, seed, first, at):
        """The toy made, put into the empty area at `at`."""
        e = self.e
        e.holdrand, e.rand_calls = seed, 0
        self.log, self.toys = [], []
        self.lb, self.rb, self.cur = [0] * 10, [0] * 10, [(0, 0)] * 10
        self.down = self.rdown = self.ldbl = self.rdbl = 0
        self.at, self.keys, self.n = (0, 0), set(), 0
        self.env.keys_down.clear()
        self.env.now, self.env.ticks = clock_at(0), 0
        self.cursor_in_list()
        t = self.make(name, index)
        self.v(t, 0x2DC, int(first), 0)
        self.place(t, *at)
        return t

    def cursor_in_list(self):
        """The cursor is a child of the area (it takes part in the z sort), but its RunUpdate is left to cursor_update."""
        e = self.e
        vt, ret = e.alloc(0x100), e.alloc(4)
        e.write(ret, b'\xC3')
        e.write(vt, bytes(e.read(e.u32(self.cursor + 0x3430), 0x100)))
        e.w32(vt + 8, ret)
        e.w32(self.cursor + 0x3430, vt)
        e.call('Oberon::MoveAlpoToHere', self.cursor, 1, this=G_OBERON)

    def add(self, name, at, index=0):
        t = self.make(name, index)
        self.v(t, 0x2DC, 1, 0)
        self.place(t, *at)

    def input(self, op):
        k, a = op[0], op[1:]
        if k == 'move':
            self.at = tuple(a)
        elif k == 'press':
            self.at, self.down = tuple(a[:2]), 1
        elif k == 'release':
            self.at, self.down = tuple(a[:2]), 0
        elif k == 'rpress':
            self.at, self.rdown = tuple(a[:2]), 1
        elif k == 'rrelease':
            self.at, self.rdown = tuple(a[:2]), 0
        elif k == 'dblclick':
            self.at, self.ldbl, self.down = tuple(a[:2]), 1, 0
        elif k == 'keydown':
            self.keys.add(a[0])
            self.env.keys_down.add(a[0])
        elif k == 'keyup':
            self.keys.discard(a[0])
            self.env.keys_down.discard(a[0])
        elif k == 'used':
            self.v(self.toys[a[0]], 0x278, self.empty if a[1] is None else self.toys[a[1]])
        elif k == 'foley':
            self.v(self.toys[a[0]], 0x2AC, a[1], a[2])
        elif k == 'velocity':
            self.v(self.toys[a[0]], 0x29C, self.buf, a[1], a[2])      # (the returned XTPoint<double>, x, y)
        elif k == 'float':                               # CFloatCarpet slot 0 (the Genie Lamp's wish)
            self.e.call(0x00575D60, this=self.toys[a[0]] + 0x3C70)
        elif k == 'set':                                 # [toy, var, value]
            self.poke(self.toys[a[0]], a[1], a[2])
        else:
            raise ValueError(k)

    def tick(self):
        """PetzApp::PrepareDrawFrame, PetModule::DoDrawFrame's cursor and frame counter, Oberon::Run."""
        e, shl = self.e, self.shl
        self.lb = [self.down] + self.lb[:9]
        self.rb = [self.rdown] + self.rb[:9]
        self.cur = [self.at] + self.cur[:9]
        e.write(shl + 0x2DA, bytes(self.lb))
        e.write(shl + 0x2D0, bytes(self.rb))
        e.write(shl + 0x2F8, struct.pack('<20i', *[c for p in self.cur for c in p]))
        e.w8(shl + 0x2EE, self.ldbl)
        e.w8(shl + 0x2E4, self.rdbl)
        self.ldbl = self.rdbl = 0
        self.v(self.cursor, 0x2DC, self.point, *self.at)
        self.n += 1
        self.env.now, self.env.ticks = clock_at(self.n), self.n
        e.w32(shl + 0x360, self.n)
        e.call(0x00434BB0, this=e.u32(0x0063B138))       # XCursor::Update
        e.call(0x0054A260, this=G_OBERON)
        self.cursor_update()

    def cursor_update(self):
        e, shl = self.e, self.shl
        # the cursor's own RunUpdate 0x00533570: not in the area's list here, its double click (which draws) and what it
        # tells the pets left out; it takes the cursor's animation back to the hand
        n = len(self.log)
        e.w8(shl + 0x2EE, 0)
        e.call(0x00533570, this=self.cursor + 0x3430)
        del self.log[n:]

    def ledge(self, p):
        """A Ledge as its rect."""
        return ['ledge'] + self.e.s32s(p + 0xC, 4) if p else None

    def field(self, p, off, like):
        """The field +off of the sprite p, read as the port's value `like` is."""
        e = self.e
        if off == 0x367C or isinstance(like, list) and like[:1] == ['ledge']:
            return self.ledge(e.u32(p + off))
        if off == 0x3C80 and self.toy == 'Red Toy Car' and (self.PER_TOY or p == self.toys[0]):  # a pfvector: data, count
            return e.s32s(e.u32(p + off), e.u32(p + off + 4)) if e.u32(p + off + 4) else []
        if off == 0x3CCC and self.toy == 'Yarn Ball':    # the thread's colours, bytes
            return list(e.read(p + off, len(like)))
        if off in SHORTS:
            return list(struct.unpack('<%dh' % len(like), e.read(p + off, 2 * len(like))))
        if isinstance(like, bool):
            return bool(e.u8(p + off))
        if isinstance(like, float):
            return e.f64(p + off)
        if isinstance(like, int):
            w = WIDTH.get((self.toy, off), 4)
            return {4: e.s32, 2: e.s16, 1: e.u8}[w](p + off)
        if isinstance(like, (list, tuple)):
            if like and isinstance(like[0], (list, tuple)) and isinstance(like[0][0], float):    # XRotation
                d = struct.unpack('<9d', e.read(p + off, 72))
                return [list(d[i:i + 3]) for i in (0, 3, 6)]
            if like and isinstance(like[0], (list, tuple)) and len(like[0]) == 2:      # points
                return [e.s32s(p + off + 8 * i, 2) for i in range(len(like))]
            if like and isinstance(like[0], (list, tuple)):
                q = e.u32(p + off)
                n = min(e.u32(p + off + 4), len(like))
                return [e.s32s(q + 16 * i, 4) for i in range(n)]
            if like and isinstance(like[0], float):
                return list(struct.unpack('<%dd' % len(like), e.read(p + off, 8 * len(like))))
            return e.s32s(p + off, len(like))
        q = e.u32(p + off)
        if off in STRINGS:
            return e.read_cstr(p + off).decode('latin-1')
        if self.in_dll(q) and q not in self.names:       # a table's row: the port has its name
            return like
        n = self.name(e.u32(p + off + 12) if q in (0x0059A840, 0x00597764) else q)     # a smart pointer's sprite
        return None if n == 'empty' else n

    def in_dll(self, a):
        return any(pe.image_base + d <= a < pe.image_base + d + pe.size_image for pe, d in self.env.dlls.values())

    def poke(self, p, var, v):
        e, off = self.e, offset(var)
        if isinstance(v, bool):
            e.w8(p + off, int(v))
        elif isinstance(v, float):
            e.wf64(p + off, v)
        else:
            {4: e.w32, 2: e.w16, 1: e.w8}[WIDTH.get(off, 4)](p + off, v)

    def list_of(self, host):
        q, n = self.e.u32(host + 0x110), self.e.u32(host + 0x114)
        return [x for x in (self.name(self.e.u32(q + 4 * i)) for i in range(n)) if x not in ('cursor', None)]

    def state(self, like):
        """The world in the port's words: `like` is the port's state (py_state), which says what fields it has."""
        e, out = self.e, {}
        for n, q in like['toys'].items():
            if q is None:
                q = {'vars': {}}
            k = int(n[3:])
            if k >= len(self.toys) or self.toys[k] in self.freed:
                out[n] = None
                continue
            p = self.toys[k]
            fs = e.u32(p + 0x3C2C)
            d = {'rect': e.s32s(p + 0x140, 4), 'z': e.s32(p + 0x3B70), 'player': None}
            if fs:
                st = e.u32(fs + 0x14)
                cnt, cu = e.s32(st + 0x90), e.s32(st + 0x98)
                d['player'] = [e.s16(fs + 0x1A), e.s32s(e.u32(st + 0x9C) + 4 * cu, cnt - cu) if cnt > cu else []]
            d['vars'] = {v: self.field(p, offset(v), x) for v, x in q['vars'].items()}
            if 's3B98' in d['vars']:                     # its place in a list the cursor is in too
                d['vars']['s3B98'] = q['vars']['s3B98']
            if 'p3C74' in d['vars']:                     # the Fish Food's: the bowl's FishInterface, its +0x3C70
                d['vars']['p3C74'] = self.name(e.u32(p + 0x3C74) - 0x3C70) if e.u32(p + 0x3C74) else None
            d['hosted'] = self.list_of(p + 0x3430)
            out[n] = d
        return {'toys': out, 'area': self.list_of(self.area), 'crib': self.list_of(self.crib), 'rand': e.holdrand,
                'draws': e.rand_calls}


# What a toy's var of that name holds is not the field's own value: the ids its plan and state got (the harness has no
# PlanManager)
KEYED = ('Red Toy Car',)
NOT_ALIAS = (('_sprite_pcan', 'color'),)                                          # (module, name): not the field itself
NOT_FIELDS = {'Music Box': ('s3C70', 's3C74'), 'Sled': ('s3C70', 's3C74'), 'Snowballz': ('s3C70',), 'Parrot Plush': ('s3C70',), 'Catz Plush': ('s3C70', 's3C74'), 'Dogz Plush': ('s3C70', 's3C74')}


def clock_at(n):
    """Seconds since 0:00 at tick n: 10:59:57 at the start, so a minute and an hour pass."""
    return 11 * 3600 - 3 + n // 17


FIXED = ('empty', 'cursor', 'case')
INNER = ('fudgers.resetAll', 'setEyesTarget')            # the ballz body's own log, not a call to the engine
SHORTS = (0x3CA6,)                                       # the Red Toy Car's comment indices
STRINGS = (0x3C85, 0x3C7E)                                      # char arrays (the flying disks' next group)
WIDTH = {('Cuckoo Clock', o): 2 for o in (0x3C80, 0x3C82, 0x3C84)}                                               # fields narrower than an int
NAMED = {'physical': 0x3669, 'moved': 0x3BD0, 'clipable': 0x3665, 'grab_curs': 0x366C, 'adj': 0x3AC8}


def offset(var):
    import re
    if var in NAMED:
        return NAMED[var]
    m = re.fullmatch(r'h([0-9A-F]{3})', var)               # a field of the Host half
    if m:
        return 0x3430 + int(m.group(1), 16)
    m = re.fullmatch(r'[a-z]([0-9A-F]{4})', var) or re.fullmatch(r'\w+@([0-9A-F]{4})', var)
    return int(m.group(1), 16) if m else None


_ALIAS = {}


def aliases(b):
    """The port's own names for fields, as its source says them (`v['level'] = 5  # +0x3C80`): {name: offset}, from the
    modules of the class and its bases."""
    import re
    c = type(b)
    if c not in _ALIAS:
        out = {}
        for k in reversed(c.__mro__):
            f = getattr(sys.modules.get(k.__module__), '__file__', None)
            if f and os.path.basename(os.path.dirname(f)) == 'toybeh':
                with open(f, encoding='utf-8') as h:
                    for m in re.finditer(r"""^\s*(?:v|t\['vars'\])\['(\w+)'\] = [^#\n]*#\s*\+0x(3[C-F][0-9A-F]{2})\b""", h.read(), re.M):
                        if m.group(1) not in NAMED and offset(m.group(1)) is None \
                                and (k.__module__.split('.')[-1], m.group(1)) not in NOT_ALIAS:
                            out[m.group(1)] = int(m.group(2), 16)
        if 'inside' in out and 'Xmas' in c.__module__:
            out['inside'] = 0x3CC4 if 'Light' in c.__module__ else 0x3CB4      # not the box's base's
        _ALIAS[c] = out
    return _ALIAS[c]


# ------------------------------------------------------------------ the Python port
class PySide:
    def __init__(self, scene='Family_Room'):
        import sceneanim as SA
        self.run = r = SA.SceneRun(scene)
        r.mod = None
        r.sc = dict(r.sc, adjRegion=r.sc.get('adjRegion', []) + GARDEN)
        r.area, r.toys, r.props, r.beh, r.ledges, r.vars = [], [], {}, {}, [], {}
        r.__dict__.pop('dll_goals', None)                 # the area's own goals: its RealInitArea never ran here
        r.crib[:] = []

    def start(self, name, index, seed, first, at):
        r = self.run
        r.rng.s, r.draws, r.events, self.toys, self.freed = seed, 0, [], [], []
        real, init = r.rng.rand, r.init_toy

        def rand():
            r.draws += 1
            return real()

        def init_toy(t, first=True):
            self.toys.append(t)
            return init(t, first)
        r.rng.rand, r.init_toy = rand, init_toy
        def clock():
            n = clock_at(r.tick)
            return n // 3600, n // 60 % 60, n % 60
        r.clock, r.tick = clock, 0
        t = r.dll_new(name, index)
        init_toy(t, first)
        r.place_toy(t, *at)
        return t

    def add(self, name, at, index=0):
        t = self.run.dll_new(name, index)
        self.run.init_toy(t, True)
        self.run.place_toy(t, *at)

    def input(self, op):
        r, k, a = self.run, op[0], op[1:]
        if k in ('move', 'press', 'release', 'dblclick', 'keydown', 'keyup'):
            getattr(r, k)(*a)
        elif k in ('rpress', 'rrelease'):
            getattr(r, k[1:])(*a, button='right')
        else:
            t = self.toys[a[0]]
            b = r.beh.get(t['id'])
            if k == 'used':
                b.set_used(r, t, None if a[1] is None else self.toys[a[1]])
            elif k == 'foley':
                b.foley(r, t, a[1], a[2])
            elif k == 'velocity':
                b.set_velocity(t, a[1], a[2])
            elif k == 'float':
                b.do_float_carpet(r, t)
            elif k == 'set':
                t['vars'][a[1].split('@')[0]] = a[2]

    def tick(self):
        self.run.step()

    def name(self, x):
        if x is None or x == 'cursor':
            return x
        for i, t in enumerate(self.toys):
            if t is x or x == t['id']:
                return 'toy%d' % i
        return str(x) if not isinstance(x, dict) else x['id']

    def value(self, x):
        if isinstance(x, (list, tuple)):
            return [self.value(y) for y in x]
        if hasattr(x, 'interested'):                     # tools/ledges.py Ledge
            return ['ledge'] + list(x.rect)
        if x is None or isinstance(x, (dict, str)):
            return self.name(x)
        return x

    def gone(self):
        """The toys Oberon::FixShouldIBeDeleted freed."""
        self.freed += [e[1] for e in self.run.events if e[2] == 'freed']
        return [t for t in self.toys if t['id'] in self.freed]

    def state(self):
        r, out, gone = self.run, {}, self.gone()
        for i, t in enumerate(self.toys):
            if any(t is q for q in gone):
                out['toy%d' % i] = None
                continue
            p = t.get('player')
            skip = NOT_FIELDS.get(t.get('toy'), ())
            if 's3B8C' in t['vars']:                     # the z-fix set by a toy: +0x3B80's own names
                skip += ('f3B80', 'f3B90')
            rects = {i: q for i, q in r.ledges}
            v = {k: self.value(['ledge'] + list(rects[x]) if k == 's367C' and x is not None else x) for k, x in t['vars'].items() if offset(k) is not None and k not in skip}
            for k, off in aliases(r.beh.get(t['id'])).items():
                x = t['vars'].get(k)
                if isinstance(x, (bool, int, float)) or isinstance(x, (list, tuple)) and x and all(type(y) is int for y in x):
                    v['%s@%04X' % (k, off)] = self.value(x)
            out['toy%d' % i] = {
                'rect': list(t['rect']), 'z': t['z'],
                'player': None if p is None else [p.cur, p.stack.data[p.stack.cursor:p.stack.count]],
                'vars': v, 'hosted': [self.name(q) for q in t['vars'].get('hosted') or [] if q is not None]}
        return {'toys': out, 'area': [self.name(p) for p in r.area], 'crib': [self.name(p) for p in r.crib],
                'rand': r.rng.s, 'draws': r.draws}

    def events(self):
        """The events since the last call in the recorder's words."""
        out = []
        for _tick, who, what, a in self.run.events:
            who = self.name(who)
            if what == 'sound':
                a = list(a) + [False, 100, 0, 0][len(a) - 1:]
                out.append(['sound', who] + [int(x) for x in a])
            elif what == 'sound_global':
                out.append(['global', a[0]])
            elif what == 'sound_file':
                out.append([what, who, a[0].split('/')[-1]] + list(a[1:]))
            elif what == 'cursor.playSoundIndex':
                out.append(['sound', 'cursor', a[0], 0, 100, 0, 0])
            elif what == 'petEventFrom':
                out.append(['event', a[0], who, self.name(a[1])])
            elif what in ('petEvent', 'pet event'):
                out.append(['event', a[0], who, 'empty'])
            elif what == 'sound_stop':
                out.append(['stop', a[0]])
            elif what in ('sound_stop_all', 'sound_stop_mine'):
                out.append([what.replace('sound_', '').replace('_', '')])
            elif what in ('delete', 'freed', 'addLedges', 'remLedges', 'shellRequest', 'popupMenu') or what == 'toy' and a and a[0] in INNER:
                pass
            else:
                out.append([what, who] + [self.value(x) for x in a])
        self.run.events.clear()
        return out


# ------------------------------------------------------------------ comparing
def same(a, b):
    if isinstance(a, float) and isinstance(b, float):
        return a == b
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    return a == b


def diff(emu, port):
    """[(what, the original's, the port's)]"""
    out = []
    for n, q in port['toys'].items():
        p = emu['toys'].get(n)
        if p is None or q is None:
            if p is not q:
                out.append((n, 'freed' if p is None else 'there', 'freed' if q is None else 'there'))
            continue
        for k in ('rect', 'z', 'player', 'hosted'):
            if not same(p[k], q[k]):
                out.append(('%s.%s' % (n, k), p[k], q[k]))
        for v, x in q['vars'].items():
            if not same(p['vars'][v], x):
                out.append(('%s.%s' % (n, v), p['vars'][v], x))
    for k in ('area', 'crib', 'rand'):
        if emu[k] != port[k]:
            out.append((k, emu[k], port[k]))
    return out


# earth to plant in, which the emptied Family Room does not have (EAreaAdj 2; the carrots' 0xB, 0xC)
GARDEN = [{'list': 2, 'rect': [200, 560, 1000, 740]}, {'list': 11, 'rect': [200, 560, 600, 740]},
          {'list': 12, 'rect': [600, 560, 1000, 740]}]
COMPANIONS = ('Tennis Ball', 'Wicker Basket', 'Flowers', 'Bone Treat Box', 'Hair Ball', 'White Water Bowl', 'Fish Food')


# what goes with it
PARTNERS = {'Xmas Tree': ('Xmas Ornament Box:1', 'Xmas Light Box:1'), 'Marble Vase': ('Flowers', 'Flowers:1'),
            'Paint Can': ('Tennis Ball',), 'Goldfish Bowl': ('Fish Food',), 'Fish Food': ('Goldfish Bowl',),
            'Flowers': ('Marble Vase', 'Watering Can'), 'Watering Can': ('Carrot Seeds:1', 'Flowers', 'Daisy Seeds:1'),
            'Carrot Seeds': ('Watering Can', 'Wicker Basket'), 'Surprise': ('Tennis Ball', 'Bone'),
            'Treasure Chest': ('Emerald', 'Pirate Skull', 'White Shell'), 'Snowballz': ('Snowballz',),
            'Xmas Ornament Box': ('Xmas Tree',), 'Xmas Light Box': ('Xmas Tree',), 'Yarn Ball': ('Yarn Ball',)}


def rects(t):
    """The parts of a toy its own code looks for the cursor in (lids, buttons): the fields that are rects."""
    out = [v for v in t['vars'].values() if isinstance(v, (list, tuple)) and len(v) == 4
           and all(type(x) is int for x in v) and 0 <= v[0] < v[2] <= 1024 and 0 <= v[1] < v[3] <= 768]
    return [v for v in out if v[2] - v[0] < 400]


def script(py, c, rng):
    """Random input for the tick to come, the cursor aimed at a toy: -> [ops]."""
    ops, s = [], c['s']
    live = [t for t in py.run.area if t in py.toys and t['id'] not in py.freed]
    if s['mode'] == 'idle':
        s['wait'] -= 1
        if s['wait'] <= 0 and live:
            t = py.toys[0] if any(q is py.toys[0] for q in live) and rng.random() < 0.6 else rng.choice(live)
            l, tp, r, b = t['rect']
            parts = rects(t)
            if parts and rng.random() < 0.4:
                l, tp, r, b = rng.choice(parts)
            if r > l and b > tp:
                x, y = rng.randrange(l, r), rng.randrange(tp, b)
                s['at'] = [x, y]
                if rng.random() < 0.15:
                    ops.append(['dblclick', x, y])
                    s['wait'] = 5
                else:
                    s['button'] = rng.random() < 0.85
                    ops.append(['press' if s['button'] else 'rpress', x, y])
                    s['mode'], s['wait'], s['v'] = 'held', rng.choice([1, 2, 5, 12, 40]), rng.choice([0, 3, 20, 60])
                    s['to'] = None                       # let go over a toy, or a part of it
                    if rng.random() < 0.4:
                        q = rng.choice(live)
                        s['to'] = rng.choice([q['rect'], q['rect']] + rects(q))
                        s['v'] = min(s['v'], 3)
    elif s['mode'] == 'held':
        v = s['v']
        s['wait'] -= 1
        if s['to'] and s['wait'] < 3:
            q = s['to']
            s['at'] = [(q[0] + q[2]) // 2, (q[1] + q[3]) // 2]
        s['at'] = [min(1000, max(5, s['at'][0] + rng.randint(-v, v))), min(740, max(5, s['at'][1] + rng.randint(-v, v)))]
        if s['wait'] <= 0:
            ops.append(['release' if s['button'] else 'rrelease'] + s['at'])
            s['mode'], s['wait'] = 'idle', rng.choice([1, 5, 30, 60])
        else:
            ops.append(['move'] + s['at'])
    grown = [i for i, t in enumerate(py.toys) if 'stages' in t['vars'] and t['id'] not in py.freed]
    if grown and rng.random() < 0.1:                     # a seed: its time come (hours, else)
        ops.append(['set', rng.choice(grown), 'timer@3C8C', 1])
    if c['toy'].endswith(' Carpet') and rng.random() < 0.05 and any(t is py.toys[0] for t in live):
        if s['mode'] == 'idle' and rng.random() < 0.5:   # the hand over it, or not
            ops.append(['move', *rng.choice([[(py.toys[0]['rect'][0] + py.toys[0]['rect'][2]) // 2,
                                              (py.toys[0]['rect'][1] + py.toys[0]['rect'][3]) // 2], [3, 3]])])
        ops.append(['float', 0])
    if c['toy'] in KEYED and rng.random() < 0.15:
        k = rng.choice([0x25, 0x26, 0x27, 0x28])         # the arrow keys
        ops.append(['keyup', k] if k in s.setdefault('keys', set()) else ['keydown', k])
        s['keys'] ^= {k}
    if c['calls'] and rng.random() < 0.05 and live:
        k = next(i for i, t in enumerate(py.toys) if t is rng.choice(live) or i == len(py.toys) - 1)
        if py.toys[k]['id'] not in py.freed:
            x = rng.random()
            if x < 0.5:
                ops.append(['used', k, len(py.toys) - 1])         # by another sprite (a pet, in the game)
            elif x < 0.8:
                ops.append(['foley', k, rng.randrange(0, 7), rng.choice([-1, 0, 1, 2])])
            else:
                ops.append(['velocity', k, rng.randint(-40, 40), rng.randint(-60, 40)])
    return ops


_W = {}


# the toys with several classes: their number (not the Goldfish Bowl's fish, never without a bowl)
CLASSES = {'Beef Treat Box': 2,
            'Bone Treat Box': 2,
            'Candy Hearts': 2,
            'Carnation Seeds': 2,
            'Carrot Seeds': 2,
            'Cheese': 2,
            'Chicken Treat Box': 2,
            'Coal Bag': 2,
            'Cotton Candy Treat Box': 2,
            'Daisy Seeds': 2,
            'Fish Treat Box': 2,
            'Flea Spray Bottle': 2,
            'Flowers': 2,
            'Healthy Treat Box': 2,
            'Love Potion Bottle': 2,
            'Olive Treat Dish': 2,
            'Paint Can': 2,
            'Perfume Spray Bottle': 2,
            'Popcorn Treat Box': 2,
            'Rose Seeds': 2,
            'Surprise': 4,
            'Tulip Seeds': 2,
            'Violet Seeds': 2,
            'Water Spray Bottle': 2,
            'Xmas Light Box': 2,
            'Xmas Ornament Box': 2,
            'Yellow Cat Dancer': 2}


def world():
    if 'w' not in _W:
        _W['w'] = ToyWorld()
    return _W['w']


def run_case(name, index=None, seed=1, ticks=200, first=True, verbose=False):
    """-> (the case, with its input per tick; [(tick, [differences])]; the port's [state, events] per tick)"""
    import random
    w = world()
    rng = random.Random('%s %d' % (name, seed))
    if index is None:                                    # one case in five another class of the DLL
        index = rng.randrange(1, CLASSES[name]) if name in CLASSES and seed % 5 == 0 else 0
    c = {'kind': 'toyLive', 'garden': GARDEN, 'toy': name, 'index': index, 'seed': seed, 'first': first,
         'at': [rng.randrange(100, 900), rng.randrange(60, 700)], 'ops': [], 'with': [], 'calls': seed % 3 == 0,
         's': {'mode': 'idle', 'wait': rng.choice([1, 10, 40])}}
    if seed % 2 == 0:
        n, _, k = rng.choice(PARTNERS[name] if name in PARTNERS and rng.random() < 0.7 else COMPANIONS).partition(':')
        c['with'].append([n, [min(1000, c['at'][0] + rng.randint(0, 150)), c['at'][1] + 30], int(k or 0)])
    py = PySide()
    w.reset()
    w.load(name, *[q[0] for q in c['with'] if q[0] != name])
    bad, frames = [], []

    def look(tick):
        p = py.state()
        d = diff(w.state(p), p)
        ev = [x[:-1] for x in w.log if x[:2] != ['event', 11]]        # (0xB: ~AlpoSprite's; `freed` tells)
        w.log = []
        pe = py.events()
        frames.append([p, pe])
        if ev != pe:
            d.append(('events', ev, pe))
        if verbose:
            print(tick, p['toys']['toy0'] and p['toys']['toy0']['rect'], pe, 'BAD' if d else '')
        if d:
            bad.append((tick, d))
        return not d
    a = [name, index, seed, first, c['at']]
    for x in (w, py):
        x.start(*a)
        for q in c['with']:
            x.add(*q)
    if look('made'):
        for i in range(ticks):
            ops = script(py, c, rng) if i else [['move', 3, 3]]
            c['ops'].append(ops)
            for op in ops:
                py.input(op)
                w.input(op)
            py.tick()
            w.tick()
            if not look(i):
                break
    return c, bad, frames


def js_diff(c, frames, js):
    """The first difference between the Python port's frames and the JS port's: [(tick, [..])]"""
    if len(js) != len(frames):
        return [('frames', [(len(frames), len(js))])]
    for i, ((p, pe), (j, je)) in enumerate(zip(frames, js)):
        d = [(k, p[k], j[k]) for k in ('area', 'crib', 'rand') if p[k] != j[k]]
        for n, q in p['toys'].items():
            o = j['toys'].get(n)
            if q is None or o is None:
                if q is not o:
                    d.append((n, q is None, o is None))
                continue
            d += [('%s.%s' % (n, k), q[k], o[k]) for k in ('rect', 'z', 'player', 'hosted') if not same(q[k], o[k])]
            d += [('%s.%s' % (n, k), v, o['vars'][k.split('@')[0]]) for k, v in q['vars'].items()
                  if k.split('@')[0] in o['vars'] and not same(v, o['vars'][k.split('@')[0]])]
        if pe != je:
            d.append(('events', pe, je))
        if d:
            return [(i - 1, d)]
    return []


def coverage(name):
    """(instructions of the DLL's own code run, their number, its own virtual methods never entered)"""
    from capstone import Cs, CS_ARCH_X86, CS_MODE_32
    w = world()
    pe, delta = w.env.dlls[w.env.module('Toyz/' + name.replace(' ', '_'))]
    t = next(s for s in pe.sections if s.name == '.text')
    lo = pe.image_base + t.vaddr
    code = pe.data[t.raw_off:t.raw_off + min(t.vsize, t.raw_size)]
    cs = Cs(CS_ARCH_X86, CS_MODE_32)
    cs.skipdata = True
    end = pe.image_base + pe.entry_rva                   # the CRT's start-up code follows the toy's
    ins = [(a, mn) for a, _n, mn, _o in cs.disasm_lite(code, lo) if a < end and mn not in ('nop', 'int3', '.byte')]
    hit = {a - delta for a in w.env.hits}
    ran, on = 0, False
    for a, mn in ins:
        on = a in hit or on
        ran += on
        if mn[0] == 'j' or mn in ('ret', 'call'):
            on = mn == 'call' and on
    return ran, len(ins)


def toys():
    out = set()
    for g in ('catz4', 'dogz4'):
        for f in os.listdir(os.path.join(ROOT, 'game', g, 'Toyz')):
            if f.lower().endswith('.toy'):
                out.add(f[:-4])
    return sorted(out)


def method_starts(name):
    """The DLL's own functions its classes' vtables hold: {va: slot words}"""
    w = world()
    m = w.env.module('Toyz/' + name.replace(' ', '_'))
    pe, delta = w.env.dlls[m]
    out = {}
    text = next(s for s in pe.sections if s.name == '.text')
    lo, hi = pe.image_base + text.vaddr, pe.image_base + text.vaddr + text.vsize
    for s in pe.sections:
        if s.name not in ('.rdata', '.data'):
            continue
        d = pe.data[s.raw_off:s.raw_off + min(s.vsize, s.raw_size)]
        n = 0
        for i in range(0, len(d) - 3, 4):
            v, = struct.unpack_from('<I', d, i)
            n = n + 1 if lo <= v < hi else 0
            if n:
                out.setdefault(v, []).append(pe.image_base + s.vaddr + i)
    return out


def unrun(name):
    """The DLL's own virtual functions (not the thunks to the exe) no case entered."""
    w = world()
    pe, delta = w.env.dlls[w.env.module('Toyz/' + name.replace(' ', '_'))]
    hit = {a - delta for a in w.env.hits}
    t = next(s for s in pe.sections if s.name == '.text')
    out = []
    for v in sorted(method_starts(name)):
        o = t.raw_off + v - pe.image_base - t.vaddr
        c = pe.data[o:o + 0x24]                          # not a thunk, nor a deleting destructor (they run at the end)
        if v not in hit and c[:2] not in (b'\xff\x25', b'\x81\xe9', b'\x83\xe9') and b'\xf6\x44\x24\x08\x01' not in c \
                and v < pe.image_base + pe.entry_rva:
            out.append('%08X' % v)
    return out


def toybody(args, Result, run_js):
    """tools/emu_tests.py toybody: every toy, $EMU_TOYS (names, comma-separated) or all; --n cases in all, 6 a toy at
    least."""
    names = [x for x in os.environ.get('EMU_TOYS', '').split(',') if x] or toys()
    per = max(6, args.n // len(names)) if args.n else 6
    n, tk, fails, cov = sweep(names, range(1, per + 1), 150, 3, args.js)
    r = Result('toybody')
    for _ in range(tk - len(fails)):
        r.check(True, '')
    for f in fails:
        r.check(False, f)
    ran, all_ = sum(v[0] for v in cov.values()), sum(v[1] for v in cov.values())
    r.notes.append('%d toys, %d cases, %d ticks compared; %d of %d DLL instructions run' % (len(cov), n, tk, ran, all_))
    r.notes += ['%s: not entered %s' % (k, ' '.join(v[2])) for k, v in cov.items() if v[2]]
    return r


TESTS = {'toybody': toybody}


def sweep_one(a, run_case=run_case):
    """A worker's: one toy, some seeds -> (toy, [(case, bad, frames)], coverage)"""
    name, seeds, ticks = a
    out = []
    for seed in seeds:
        try:
            out.append(run_case(name, seed=seed, ticks=ticks))
        except Exception as ex:
            _W.pop('w', None)
            out.append(({'toy': name, 'seed': seed, 'ops': []}, [('error', [(type(ex).__name__, str(ex)[:200])])], []))
    return name, out, coverage(name) + (unrun(name),) if 'w' in _W else (0, 0, [])


def sweep(names, seeds, ticks, workers=4, js=True, show=8, out=None, one=sweep_one):
    """-> (cases, ticks, [failure text], {toy: coverage})"""
    from concurrent.futures import ProcessPoolExecutor
    from emu_tests import run_js
    n = tk = 0
    fails, cov = [], {}
    with ProcessPoolExecutor(min(workers, len(names))) as pool:
        for name, res, cv in pool.map(one, [(x, seeds, ticks) for x in names]):
            cov[name] = cv
            old = len(fails)
            for c, bad, frames in res:
                n, tk = n + 1, tk + len(frames)
                if not bad and js:
                    j, = run_js([{k: v for k, v in c.items() if k != 's'}])
                    bad = [('js ' + str(t), d) for t, d in js_diff(c, frames, j)]
                for t, d in bad:
                    fails.append('%s seed %d tick %s %s\n%s' % (c['toy'], c['seed'], t, c['ops'][-1:], '\n'.join(
                        '      ' + ' | '.join(str(y)[:220] for y in x) for x in d[:show])))
            if out:
                out(name, fails[old:], cv)
    return n, tk, fails, cov


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('toys', nargs='*')
    ap.add_argument('--n', type=int, default=6)
    ap.add_argument('--seed0', type=int, default=1)
    ap.add_argument('--ticks', type=int, default=200)
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--nojs', action='store_true')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    if a.v:
        c, bad, _ = run_case(a.toys[0], seed=a.seed0, ticks=a.ticks, verbose=True)
        print(bad)
        sys.exit(0)

    def out(k, fails, cv):
        for f in fails:
            print(f)
        print('  %-28s %4d of %4d instructions run; not entered: %s' % (k, cv[0], cv[1], ' '.join(cv[2]) or 'none'), flush=True)
    n, tk, fails, cov = sweep(a.toys or toys(), range(a.seed0, a.seed0 + a.n), a.ticks, a.jobs, not a.nojs, out=out)
    print('%d toys, %d cases, %d ticks, %d failures' % (len(cov), n, tk, len(fails)))
