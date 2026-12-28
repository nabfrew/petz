"""The carrying case, the closets, moving between areas, saving and loading toys: the original's own session under
Unicorn against tools/oberon.py and faithful/oberon.js (test `sessionbody` of tools/emu_tests.py; docs/reverse-engineering/notes/toysession.md).

Oberon::InitOberon 0x00549150 itself runs: the Crib, the case (InitCase, its first toys or its saved ones), the heart, the
cursor, the banner sprite, then the areas of `AREAS`, each made by its DLL (RealInitArea: RealFillOnce, LoadToyz), and
the last area is entered.  Then Oberon::RunTransitions 0x0054A090 / Oberon::Run 0x0054A260 tick by tick under random
input, and at the end Oberon::KillOberon 0x00549AF0 writes the toys into the registry, which is read back by a second
session.  The toys' and areas' DLLs are the original's (tools/emu_toys.py ToyEnv).

python tools/emu_session.py [--n SEEDS] [--seed0 N] [--ticks N] [--kind NAME] [-v]"""
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import emu  # noqa: E402
import emu_load  # noqa: E402
import emu_toys as T  # noqa: E402
from emu import Emu, EmuError  # noqa: E402
from emu_throw import Dispatcher  # noqa: E402
from emu_toys import ROOT, G_AREA, G_DLG, G_OBERON, PLAYPEN, TOYZ  # noqa: E402
from unicorn import UC_HOOK_BLOCK, UC_HOOK_CODE  # noqa: E402

emu.HEAP_SIZE = 0x0C000000                               # a closet's strips
FIXED = ('Family Room', 'Clothes Closet', 'Toy Closet')
EXE = ('Screen Saver', 'Fullscreen', 'Playpen')          # the areas inside the exe (tools/exeareas.py): made in the cases of `EXE`
G_SSV, G_STAGE = 0x00640A44, 0x00640E30
INIT_OBERON, DLL_NEW = 0x00549150, 0x00439070
G_CASE, G_BANNER = 0x00643E2C, 0x00643420
AREAS = 0x006437E8                                       # DownloadInfo::s_DownloadedArea


def res_name(module):
    return module.split('/')[-1]


class SessionEnv(T.ToyEnv):
    """ToyEnv whose DLLs are mapped ahead, without their resources, under one block hook."""
    unmapped, dll_step = ('.rsrc', '.reloc'), 0x10000

    def watch(self, base, size):
        if not getattr(self, 'watched', False):
            self.watched = True
            self.e.uc.hook_add(UC_HOOK_BLOCK, lambda uc, a, n, _: self.hits.add(a), begin=T.DLL_BASE, end=0x40000000)

    def _load_library(self, em, a):
        path = em.read_cstr(a[0]).decode('latin-1').replace('/', '\\').split('\\')
        folder = {'toy': 'Toyz', 'clo': 'Clothes', 'env': 'Area'}[path[-1].rsplit('.', 1)[1].lower()]
        name = path[-1].rsplit('.', 1)[0].replace(' ', '_')
        # Windows opens a file whatever the case of its letters (the Circus's "Red and Yellow Circus Ball.toy")
        name = next((d for d in os.listdir(os.path.join(ROOT, 'res', folder)) if d.lower() == name.lower()), name)
        return self.module('%s/%s' % (folder, name))

    def dll_path(self, module):
        folder, name = module.split('/')
        ext = {'Toyz': '.toy', 'Clothes': '.clo', 'Area': '.env'}[folder]
        for g in ('catz4', 'dogz4'):
            d = os.path.join(ROOT, 'game', g, folder)
            for f in os.listdir(d):
                if f.lower() == (name + ext).lower().replace('_', ' ') or f.lower() == (name + ext).lower():
                    return os.path.join(d, f)
        raise FileNotFoundError(module)

    def ensure(self, module):
        m = self.module(module)
        if m not in self.dlls:
            self.map_dll(m, self.dll_path(module))
        return m


class FastEmu(Emu):
    """Emu without its instruction count."""

    def call(self, func, *args, **kw):
        kw.setdefault('max_insns', 0)
        return super().call(func, *args, **kw)


FUDGERS = (0, 1, 2, 39, 40, 41)          # a ballz toy's rotation, roll, tilt and their Pre-s


class Cut(Exception):
    """The original throws a C++ exception that nothing catches: the case ends before that tick.  (One that is caught goes
    on: tools/emu_throw.py.  So a garment naming a texture nobody has, XTexture::VerifyActualLoad 0x0046DB1B.)"""


def _uncaught(em, ex):
    """Where it was thrown, for the report: the return addresses still on the stack."""
    sp, way = em.reg('esp'), []
    for i in range(400):
        v = em.u32(sp + 4 * i)
        if em.img.is_code(v) and em.u8(v - 5) == 0xE8 and len(way) < 12:
            way.append('%08X' % (v - 5))
    raise Cut('%s: %s' % (ex, ' < '.join(way)))


class SessionWorld(T.ToyWorld):
    """The original's side.  `areas`: what is built after the fixed ones."""
    PER_TOY = True

    def __init__(self, product=2):
        from render_ballz import load_game_palette
        import shell as SH
        self.e = e = FastEmu()
        e.init_math()
        self.product = product
        self.env = SessionEnv(e, load_game_palette())
        self.log, self.names, self.inst = [], {}, {}
        self.shl = shl = self.env.shl
        self._functions()
        self.downloads = SH.Downloads(product)
        e.write(shl + 0x288, struct.pack('<4i', 0, 0, 1024, 768))
        e.write(shl + 0x2AC, struct.pack('<4i', *PLAYPEN))
        e.w32(shl + 0x28, 1)
        e.w8(shl + 0x380, 1)                             # Play Sound Effects
        e.w8(shl + 0x381, 1)                             # ambient sounds
        e.w32(shl + 0x30, 1)
        e.w8(shl + 0x385, 0)                             # Want Banner Help: its text needs GDI (PySide the same)
        e.w32(shl + 0x278, product)
        e.write(0x00643240, struct.pack('<4i', 0, 0, 1024, 768))                    # DownloadArea::s_AreaLoc
        e.w32(G_DLG, e.alloc(0x200))
        self.point, self.buf, xc = e.alloc(8), e.alloc(0x20), e.alloc(0x140)
        e.call(0x00434390, this=xc)                      # XCursor::theirCursor
        e.w32(0x0063B138, xc)
        e.call(0x00434420, this=xc)
        self._patch(0x00469830, lambda em, a: 0, 1)      # XStage::DrawSprites
        e.w32(G_SSV, e.alloc(0x40))                      # g_SSvGlobals: not the screen saver
        e.w32(G_STAGE, e.alloc(0x200))                   # g_Stage: nothing is drawn
        self._exe_areas()
        self.throws = Dispatcher(e, _uncaught).install()                            # __CxxThrowException
        self._patch(0x004693D0, lambda em, a: 0, 2)      # XStage::LoadTilePort
        self.env.imp('fopen', lambda n, m: 0, 2, cdecl=True)                        # Petzfopen: no loose files beside the DLLs
        self.env.imp('GlobalReAlloc', lambda h, n, f: h, 3)                         # (a purged cache: kept)
        self._patch(0x005298F0, lambda em, a: 0, 0)      # DownloadArea::ShowMyWindow
        self._patch(0x00529AC0, lambda em, a: 0, 11)     # CreateHostCharacter
        self.env.imp('GetSystemMetrics', lambda k: {0: 1024, 1: 768}.get(k, 0), 1)
        for name in self.downloads.toyz:
            self.env.ensure(name['module'])
        lists = [(TOYZ, 2, self.downloads.toyz), (AREAS, 4, self.downloads.areas)]
        self.toy_infos = self.list_of_dlls(TOYZ, 2, self.downloads.toyz)
        self.exe = False                                 # (no Editor either way)
        self.skips = {0x00549446: 0x005494BB, 0x005496EE: 0x005496F9}
        for a in self.skips:
            e.uc.hook_add(UC_HOOK_CODE, lambda uc, a, n, _: self.e.reg('eip', self.skips[a]), begin=a, end=a)
        self.rand_log, slot = [], e.slot_of['rand']
        rand = e.handlers[slot]

        def traced():
            r = rand()
            self.rand_log.append(e.u32(e.reg('esp')))
            return r
        e.handlers[slot] = traced

        def make_exe(uc, a, n, _):                       # the exe's areas: from OperatorNew(0x6D0) on
            if self.exe:
                self.push(0x6D0)
            e.reg('eip', 0x00549623 if self.exe else 0x005496E4)
        e.uc.hook_add(UC_HOOK_CODE, make_exe, begin=0x005495A4, end=0x005495A4)
        self.toys, self.freed = [], set()
        e.uc.hook_add(UC_HOOK_CODE, self._made, begin=0x00567BA0, end=0x00567BA0)
        e.uc.hook_add(UC_HOOK_CODE, self._gone, begin=0x00520D90, end=0x00520D90)
        self.saved = None

    def push(self, v):
        sp = self.e.reg('esp') - 4
        self.e.reg('esp', sp)
        self.e.w32(sp, v)

    def _exe_areas(self):
        """What the exe's own areas ask of Windows: nothing happens; the wallpaper and the stage's ports likewise."""
        e, imp = self.e, self.env.imp
        for name, n, r in (('IsZoomed', 1, 0), ('IsIconic', 1, 0), ('ShowWindow', 2, 1), ('SetWindowLongA', 3, 0), ('SetMenu', 2, 1),
                           ('InvalidateRect', 3, 1), ('MoveWindow', 6, 1), ('EnumWindows', 2, 1), ('Sleep', 1, 0), ('LoadCursorA', 2, 1),
                           ('SetCursor', 1, 1), ('DestroyWindow', 1, 1), ('PostMessageA', 4, 1), ('GetDC', 1, 0), ('GetWindowRect', 2, 1),
                           ('UpdateWindow', 1, 1), ('SetForegroundWindow', 1, 1), ('SetWindowPos', 7, 1)):
            imp(name, lambda *a, r=r: r, n)
        self.shown = 0                                   # ShowCursor's count

        def show(on):
            self.shown += 1 if on else -1
            return self.shown & 0xFFFFFFFF
        imp('ShowCursor', show, 1)

        def cursor_pos(p):
            e.write(p, struct.pack('<2i', *self.at))
            return 1
        imp('GetCursorPos', cursor_pos, 1)
        for va, n in ((0x005273F0, 0), (0x004693A0, 1), (0x00412F10, 0), (0x00412E10, 0),
                      (0x0052B860, 0), (0x00527B30, 0)):     # ShowMyWindow
            self._patch(va, lambda em, a: 0, n)
        e.write(self.shl + 0x29C, struct.pack('<4i', 0, 0, 1024, 768))       # the work area
        self.playpen = (1024, 768)                       # the size of the Playpen's window

        def set_rect(w, h):                              # SetShlRect 0x00453CE0, out of the window's WM_SIZE
            e.write(self.shl + 0x2AC, struct.pack('<4i', 0, 0, w, h))
            return 0
        self._patch(0x0052B790, lambda em, a: set_rect(*self.playpen), 1)    # Area_Playpen::MoveMyWindow
        self._patch(0x00529820, lambda em, a: set_rect(1024, 768), 1)        # DownloadArea::MoveMyWindow

        def saver_window(em, a):                         # Area_ScreenSaver::SetUpMyWindow 0x0052BCC0
            e.w8(self.shl + 0x29, 0)
            return set_rect(*e.s32s(self.shl + 0x290, 2))
        self._patch(0x0052BCC0, saver_window, 0)

    def owner(self, a):
        """The DLL whose code or data is at a -> (its res/ folder, delta)."""
        for m, (pe, delta) in self.env.dlls.items():
            base = pe.image_base + delta
            if base <= a < base + max(s.vaddr + s.vsize for s in pe.sections if s.name not in self.env.unmapped):
                return self.env.modules[m], delta
        return None

    def where(self, a):
        q = None if self.e.img.is_code(a) else self.owner(a)
        return '%s!%08X' % (q[0].split('/')[1], a - q[1]) if q else super().where(a)

    def in_dll(self, a):
        return self.owner(a) is not None

    def list_of_dlls(self, at, kind, entries):
        """The LoadInfos of a DownloadInfo, in the order it sorts them."""
        e, env, done = self.e, self.env, []
        e.write(at, struct.pack('<3I', e.alloc(0x430 * (len(entries) + 1)), 0, len(entries) + 1))
        for q in entries:
            if q['module'] in done or q.get('extra'):
                continue
            done.append(q['module'])
            p = os.path.basename(env.dll_path(q['module']))
            folder = q['module'].split('/')[0]
            ok = e.call('XDownload::GetDefaultLoadInfoFromDLL', at, kind, env.cstr('\\Resource\\%s\\%s' % (folder, p)),
                        env.library(q['module']))
            assert ok & 0xFF, q
        q, n = e.u32(at), e.u32(at + 4)
        rows = sorted((bytes(e.read(q + 0x430 * i, 0x430)) for i in range(n)), key=lambda b: -struct.unpack('<h', b[:2])[0])
        if kind == 2:
            e.write(q, b''.join(rows))
        return n

    def start(self, seed, area, registry):
        """A session begins: `area` built besides the fixed ones; `registry` {name: bytes}."""
        e = self.e
        self.exe = area == EXE

        area = None if self.exe else area
        for a in FIXED + (area,):
            if a:
                self.env.ensure('Area/' + a.replace(' ', '_'))
        self.reset()
        self.inst.update(registry)
        e.w8(e.u32(G_SSV) + 9, struct.unpack('<i', registry.get(b'SSV Use Wallpaper', bytes(4)))[0])
        self.shown = 0
        self.list_of_dlls(AREAS, 1, [q for q in self.downloads.areas if q['name'] in FIXED + (area,)])
        e.holdrand, e.rand_calls = seed, 0
        self.log, self.toys = [], []
        self.lb, self.rb, self.cur = [0] * 10, [0] * 10, [(0, 0)] * 10
        self.down = self.rdown = self.ldbl = self.rdbl = 0
        self.at, self.keys, self.n = (0, 0), set(), 0
        self.env.keys_down.clear()
        self.env.now, self.env.ticks = T.clock_at(0), 0
        e.write(self.shl + 0x2C, b'\0\0')               # init not done; no shutdown
        e.w8(self.shl + 0x2B, 0)                         # no screen saver
        e.w32(self.shl + 0x368, 14)                      # (LoadGlobals)
        self.building = True
        e.call(INIT_OBERON, this=G_OBERON)
        self.building = False
        e.w8(self.shl + 0x2C, 1)
        self.named()

    def ptrs(self, host):
        q, n = self.e.u32(host + 0x110), self.e.u32(host + 0x114)
        return [self.e.u32(q + 4 * i) for i in range(n)]

    def named(self):
        """The sprites of InitOberon the port has names for."""
        e = self.e
        case = e.u32(G_CASE)
        self.names.update({case: 'case', e.u32(case + 0x3D40): 'door', e.u32(T.G_EMPTY): 'empty', e.u32(T.G_CURSOR): 'cursor'})
        self.cursor, self.empty, self.case = e.u32(T.G_CURSOR), e.u32(T.G_EMPTY), case
        self.area_table()
        self.closet = {}
        for i, n in enumerate(FIXED[1:]):
            for q in self.ptrs(self.areas[n]):
                if q and self.e.read_cstr(q + 0x369A).decode() == n:
                    self.closet['closet%d' % i] = q
                    self.names[q] = 'closet%d' % i

    def area_table(self):
        e, self.areas = self.e, {}
        for i in range(e.u32(G_OBERON + 0x38)):
            a = e.u32(e.u32(G_OBERON + 0x34) + 16 * i + 12)
            if a:
                self.areas[e.read_cstr(a + 0x322).decode()] = a

    def name(self, p):
        if p == 0:
            return None
        for g, n in ((T.G_EMPTY, 'empty'), (T.G_CURSOR, 'cursor')):    # (inside InitOberon, before `named`)
            if p == self.e.u32(g):
                return n
        n = self.names.get(p)
        if n:
            return n
        for q, m in self.names.items():                  # an interface inside a sprite
            if q < p < q + 0x3D00:
                return m
        return 'prop'

    def names_in(self, lst):
        out = [self.name(p) for p in lst if p]
        return [n for n in out if n not in ('prop', 'cursor', 'empty', 'door')]

    def message(self, op):
        """The window's message to the current area (Oberon::HandleWindozMessage): HandleWindozMessage -> taken"""
        f = {'Fullscreen': 0x0052B140, 'Playpen': 0x0052B8C0, 'Screen Saver': 0x0052BE90}.get(self.here())
        m = {'move': (0x200, 0), 'press': (0x201, 1), 'rpress': (0x204, 2), 'dblclick': (0x201, 1), 'keydown': (0x100, op[1])}.get(op[0])
        if f is None or m is None:
            return False
        was = self.at
        if op[0] != 'keydown':
            self.at = tuple(op[1:3])
        taken = self.e.call(f, 1, *m, 0, self.buf, this=self.e.u32(G_AREA))
        if not taken:
            self.at = was
        return taken

    def here(self):
        cur = self.e.u32(G_AREA)
        return next(n for n, a in self.areas.items() if a == cur)

    def input(self, op):
        if self.exe and self.message(op):
            return
        if op[0] == 'goto':
            self.e.call('Oberon::GoToAreaByName' if False else 0x0054AF90, self.env.cstr(op[1]), this=G_OBERON)
        elif op[0] == 'command':
            k = op[1]
            if k == 20013:
                self.v(self.case, 0x2F4)
            elif k == 20014:
                self.v(self.case, 0x2F0, 1)
            else:
                self.e.call({20045: 0x00566890, 20046: 0x00560F60}[k], this=self.closet[{20045: 'closet1', 20046: 'closet0'}[k]])
        else:
            super().input(op)

    def tick(self):
        """PetModule::DoDrawFrame 0x0056F3C0 (no pets come out)."""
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
        if e.call(0x0054A090, this=G_OBERON) & 0xFF:     # RunTransitions
            return False
        self.n += 1
        self.env.now, self.env.ticks = T.clock_at(self.n), self.n
        e.w32(shl + 0x360, self.n)
        e.call(0x00434BB0, this=e.u32(0x0063B138))       # XCursor::Update
        e.call(0x0054A260, this=G_OBERON)
        return True

    def rects_at(self, p, n):
        w = self.e.s32s(p, 4 * n)
        return [w[4 * i:4 * i + 4] for i in range(n)]

    def field(self, p, off, like):
        if off == 0x367C and isinstance(like, list) and like[1:] == [None]:      # an area's that is not here
            return like
        return super().field(p, off, like)

    def state(self, like):
        e, out, toys = self.e, {}, {}
        for n, q in like['toys'].items():
            k = int(n[3:])
            if k >= len(self.toys) or self.toys[k] in self.freed:
                toys[n] = None
                continue
            toys[n] = self.one(self.toys[k], q or {'vars': {}})
            p = self.toys[k]
            toys[n]['sid'], toys[n]['away'] = e.s16(p + 0x3698), None
            if q and q['away'] is not None:
                toys[n]['away'] = e.s16(e.u32(p + 0x3C68) + 0x1A)
            if q and 'fudge' in q:
                toys[n]['fudge'] = [[e.s32(p + 0x1E0 + 0xB8 * j + o) for o in (0x20, 0x10)] for j in FUDGERS]
        c = self.case
        case = dict(self.one(c, like['case']), size=e.s32(c + 0x3C68), buttons=self.rects_at(c + 0x3C6C, 5),
                    bstate=e.s32s(c + 0x3CBC, 5), press=e.s32s(c + 0x3CD0, 5), out=list(e.read(c + 0x3CE4, 5)),
                    icons=self.rects_at(c + 0x3CEC, 2), toyz=e.s32s(c + 0x3D44, 4), slot=e.s32s(c + 0x3D60, 2),
                    slots=self.rects_at(e.u32(c + 0x3D68), 9), points=[e.s32s(e.u32(c + 0x3D74) + 8 * i, 2) for i in range(9)],
                    ledge=e.s32s(e.u32(c + 0x3678) + 0xC, 4), eopen=e.s32(c + 0x353C), sid=e.s16(c + 0x3698),
                    shelf=[self.name(q) for q in self.ptrs(c + 0x3430)], door=e.s32s(e.u32(c + 0x3D40) + 0x140, 4),
                    doorstate=e.s32(e.u32(c + 0x3D40) + 0x3C68))
        cl = {}
        for n in like['closets']:
            q = self.closet[n]
            m = e.u32(q + 0x3CB0)
            cl[n] = {'rect': e.s32s(q + 0x140, 4), 'z': e.s32(q + 0x3B70), 'buttons': self.rects_at(q + 0x3C68, 2),
                     'bstate': e.s32s(q + 0x3C88, 2), 'press': e.s32s(q + 0x3C90, 2), 'out': list(e.read(q + 0x3C98, 2)),
                     'tick': e.s32(q + 0x3C9C), 'scroll': e.s32(q + 0x3CD4), 'area': e.s32s(q + 0x3CD8, 4),
                     'dirty': e.s32s(q + 0x3CE8, 4), 'cw': e.s32s(q + 0x3D00, 2), 'cells': self.rects_at(e.u32(q + 0x3D08), 40),
                     'countdown': e.s32s(e.u32(q + 0x3D14), 40),
                     'put_back': [e.s16(e.u32(q + 0x3D20) + 2 * i) for i in range(e.u32(q + 0x3D24))],
                     'badges': [int(x) for x in e.read(e.u32(q + 0x3CB8), e.u32(q + 0x3CBC))],
                     'entries': [e.s16(e.u32(q + 0x3CAC) + 0x430 * i) for i in range(m)], 'sid': e.s16(q + 0x3698)}
        shl = self.shl
        mode = {'shl': [e.s32(shl + 0x274), e.u8(shl + 0x2B), e.s32(shl + 0x368)]}
        if self.exe:
            mode.update(fill=e.u8(e.u32(G_STAGE) + 0xB4), hidden=int(self.shown < 0))
        return {**mode, 'toys': toys, 'case': case, 'closets': cl, 'current': self.here(),
                'areas': {n: self.names_in(self.ptrs(self.areas[n])) for n in like['areas']},
                'crib': self.names_in(self.ptrs(self.areas['Crib'])), 'rand': e.holdrand, 'draws': e.rand_calls,
                'f49C': e.s32(self.shl + 0x49C),
                'wiggle': [e.s32(self.cursor + 0x3C68), *e.s32s(self.cursor + 0x3C6C, 20), *e.s32s(self.cursor + 0x3CBC, 3)]}

    def one(self, p, q):
        e = self.e
        fs = e.u32(p + 0x3C2C)
        self.toy = e.read_cstr(p + 0x369A).decode('latin-1')
        d = {'rect': e.s32s(p + 0x140, 4), 'z': e.s32(p + 0x3B70), 'player': None}
        if fs:
            st = e.u32(fs + 0x14)
            cnt, cu = e.s32(st + 0x90), e.s32(st + 0x98)
            d['player'] = [e.s16(fs + 0x1A), e.s32s(e.u32(st + 0x9C) + 4 * cu, cnt - cu) if cnt > cu else []]
        d['vars'] = {v: self.field(p, T.offset(v), x) for v, x in q['vars'].items()}
        if 'p3C74' in d['vars']:
            d['vars']['p3C74'] = self.name(e.u32(p + 0x3C74) - 0x3C70) if e.u32(p + 0x3C74) else None
        d['hosted'] = [self.name(x) for x in self.ptrs(p + 0x3430) if x]
        return d


# ------------------------------------------------------------------ the registry's two forms
def pack(name, v):
    """A value of the port's registry as the original stores it."""
    if name.endswith("'s AlpoInfo"):
        return b''.join(pack_info(r) for r in v)
    if name.endswith("'s NameInfo"):
        return b''.join(x.encode('latin-1').ljust(0x104, b'\0') for x in v)
    if isinstance(v, str):
        return v.encode('latin-1') + b'\0'
    if name == 'Pets in Playpen':                        # (four shorts, +0x348: PORT, the port keeps two)
        return struct.pack('<4h', *(list(v) + [0] * 4)[:4])
    if isinstance(v, (list, tuple)):
        return struct.pack('<%di' % len(v), *v)
    return struct.pack('<i', v)


def pack_info(r):
    path = '\\Resource\\%s\\%s' % (('Clothes', r['toy'] + '.clo') if is_clothes(r['toy']) else ('Toyz', r['toy'] + '.toy'))
    return path.encode('latin-1').ljust(0x104, b'\0') + r['name'].encode('latin-1').ljust(0x104, b'\0') + \
        struct.pack('<ih2x4i37i', r['index'], r['sid'], *r['rect'], *r['adj'])


def is_clothes(name):
    import scene as S
    return S.toy_dir(name).replace('\\', '/').split('/')[-2] == 'Clothes'


def unpack(name, b, like=None):
    """The original's bytes as the port keeps them."""
    if name.endswith("'s AlpoInfo"):
        return [unpack_info(b[i:i + 0x2B4]) for i in range(0, len(b), 0x2B4)]
    if name.endswith("'s NameInfo"):
        return [b[i:i + 0x104].split(b'\0')[0].decode('latin-1') for i in range(0, len(b), 0x104)]
    if name == 'Pets in Playpen':
        q = list(struct.unpack('<4h', b))
        return q[:2]                                     # (GetPetToComeOutOnStartup 0x0056E5A0 reads two)
    if isinstance(like, str):
        return b.split(b'\0')[0].decode('latin-1')
    if isinstance(like, (list, tuple)) and len(b) % 4 == 0:
        return list(struct.unpack('<%di' % (len(b) // 4), b))
    if len(b) == 1:
        return b[0]
    return struct.unpack('<i', b)[0] if len(b) == 4 else b


def unpack_info(b):
    f = struct.unpack('<ih2x4i37i', b[0x208:0x2B4])
    return {'toy': b[:0x104].split(b'\0')[0].decode('latin-1').split('\\')[-1].rsplit('.', 1)[0],
            'name': b[0x104:0x208].split(b'\0')[0].decode('latin-1'), 'index': f[0], 'sid': f[1],
            'rect': list(f[2:6]), 'adj': list(f[6:])}


# ------------------------------------------------------------------ the Python port
QUIET = ('delete', 'freed', 'addLedges', 'remLedges', 'shellRequest', 'popupMenu', 'cursor.pushTransitionToNeutral',
         'postMessage', 'closetTake', 'log', 'cursor', 'unported', 'goToArea', 'banner')


class PySide(T.PySide):
    """The session's side of the comparison (tools/oberon.py), no pets, no mice, the pet door shut."""

    def __init__(self, area, product=2):
        self.area, self.product = area, product
        self.ob = None

    def start(self, seed, registry):
        import hostchar
        import mice
        import oberon as OB
        import sceneanim as SA
        import shell as SH
        import voice
        side, self.toys, self.freed, self.log, self.rand_log = self, [], [], [], []
        hostchar.create_host_character = lambda *a: None
        mice.init_pet_module = lambda ses, reseed: setattr(ses, 'mice', [])
        voice.init_voice = lambda ob, warn=False, engine=None: None
        real = SA.SceneRun.init_toy.__wrapped__ if hasattr(SA.SceneRun.init_toy, '__wrapped__') else SA.SceneRun.init_toy

        def init_toy(run, t, first=True):
            side.toys.append(t)
            return real(run, t, first)
        init_toy.__wrapped__ = real
        SA.SceneRun.init_toy = init_toy
        SA.SceneRun.event = lambda run, p, what, *a: side.log.append((p, what, a))
        SA.SceneRun.sound = lambda run, p, idx, *a: side.log.append((p, 'sound', (idx,) + a))
        OB.Oberon.event = lambda ob, p, what, *a: side.log.append((p, what, a))
        OB.Oberon.check_for_pet_to_come_out = lambda ob: None
        OB.Oberon.time_now = lambda ob: 1000000 + T.clock_at(getattr(ob, 'tick', 0))
        import petsensors as PS
        push = getattr(PS.push_event_to_all_petz, '__wrapped__', PS.push_event_to_all_petz)

        def pushed(run, e, sp1, sp2, exclude):           # (said at once, not as a run event)
            if e != 0xB:
                side.log.append((sp1, 'petPush', (e, sp2)))
            return push(run, e, sp1, sp2, exclude)
        pushed.__wrapped__ = push
        PS.push_event_to_all_petz = pushed
        only = set(FIXED) | set(self.area if self.area == EXE else (self.area,))

        class Rng(OB.MsvcRand):
            draws = 0

            def rand(self):
                self.draws += 1
                f, who = sys._getframe(1), []
                while f is not None and len(who) < 5:
                    who.append(os.path.basename(f.f_code.co_filename)[:-3] + '.' + f.f_code.co_name)
                    f = f.f_back
                side.rand_log.append('<'.join(who))
                return super().rand()
        was, OB.MsvcRand = OB.MsvcRand, Rng
        try:
            self.ob = OB.Oberon(seed, registry=SH.Registry(registry), product=self.product, only=only, stage=None)
        finally:
            OB.MsvcRand = was
        self.ob.shl.f385 = 0
        self.ob.pending = self.ob.current                # Init's own GoToArea (no adopted pet) is not run here
        for r in self.ob.runs() + [self.ob.crib_run]:
            r.clock = lambda: (T.clock_at(self.ob.tick) // 3600, T.clock_at(self.ob.tick) // 60 % 60, T.clock_at(self.ob.tick) % 60)

    @property
    def run(self):
        return self.ob.run

    def tick(self):
        return self.ob.step()

    def input(self, op):
        k, a = op[0], op[1:]
        if k == 'goto':
            self.ob.go_to_area_by_name(a[0])
        elif k == 'command':
            self.ob.command(a[0])
        else:
            super().input(op)

    def closets(self):
        return {'closet%d' % i: getattr(self.ob.find(n).run, 'closet', None) for i, n in enumerate(FIXED[1:])}

    def name(self, x):
        if x is None or x == 'cursor':
            return x
        if x is self.ob.case.s or x == 'case':
            return 'case'
        if x is self.ob.case.door.s:
            return 'door'
        for n, c in self.closets().items():
            if c is not None and x is c.s:
                return n
        for i, t in enumerate(self.toys):
            if t is x:
                return 'toy%d' % i
        if isinstance(x, str):
            for i in range(len(self.toys) - 1, -1, -1):
                if self.toys[i]['id'] == x and self.toys[i]['id'] in self.run.beh and self.run.beh[x].s is self.toys[i]:
                    return 'toy%d' % i
            return 'prop' if x == 'runAndSlide' or any(x in r.props for r in self.ob.runs()) else x
        return 'prop'          # (a scene's own)

    def gone(self):
        self.freed += [p for p, what, _a in self.log if what == 'freed']
        return self.freed

    def names_in(self, lst):
        out = [self.name(p) for p in lst if p is not None]
        return [n for n in out if n != 'prop' and n != 'cursor']

    def beh_of(self, t):
        import caseshelf as CS
        r = CS.owner_run(self.ob, t)
        return (r, r.beh.get(t['id'])) if r is not None else (None, None)

    def one(self, t, b, run):
        """A sprite's rect, z, frame, fields and what it hosts."""
        p = t.get('player')
        skip = T.NOT_FIELDS.get(t.get('toy'), ())
        if 's3B8C' in t['vars']:
            skip += ('f3B80', 'f3B90')
        rects = {i: q for i, q in run.ledges} if run is not None and hasattr(run, 'ledges') else {}
        v = {}
        for k, x in t['vars'].items():
            if T.offset(k) is None or k in skip:
                continue
            if k == 's367C' and x is not None:
                x = ['ledge'] + list(rects[x]) if x in rects else ['ledge', None]
            v[k] = self.value(x)
        if b is not None and 'toy' in t:
            for k, off in T.aliases(b).items():
                x = t['vars'].get(k)
                if isinstance(x, (bool, int, float)) or isinstance(x, (list, tuple)) and x and all(type(y) is int for y in x):
                    v['%s@%04X' % (k, off)] = self.value(x)
        return {'rect': list(t['rect']), 'z': t['z'],
                'player': None if p is None else [p.cur, p.stack.data[p.stack.cursor:p.stack.count]],
                'vars': v, 'hosted': [self.name(q) for q in t['vars'].get('hosted') or [] if q is not None]}

    def state(self):
        ob, out, gone = self.ob, {}, self.gone()
        for i, t in enumerate(self.toys):
            if any(t is q for q in gone):
                out['toy%d' % i] = None
                continue
            r, b = self.beh_of(t)
            d = out['toy%d' % i] = self.one(t, b, r)
            d['sid'], d['away'] = t.get('sid', 0), None
            if t['vars'].get('in_case') and 'away_frame' in t['vars']:
                d['away'] = t['vars']['away_frame']
            if t.get('ballz') is not None:
                d['fudge'] = [[f.value, f.target] for f in (t['ballz'].vm.fudgers[j] for j in FUDGERS)]
        c = ob.case
        case = dict(self.one(c.s, None, ob.run), size=c.size, buttons=c.buttons, bstate=c.bstate, press=c.press,
                    out=[int(x) for x in c.out], icons=c.icons, toyz=c.toyz, slot=[c.slot_w, c.slot_h], slots=c.slot_rects,
                    points=[list(x) for x in c.slot_points], ledge=list(c.ledge), eopen=c.host_state, sid=c.sid,
                    shelf=[self.name(q) for q in c.s['vars']['hosted']], door=c.door.s['rect'], doorstate=c.door.state)
        cl = {}
        for n, q in self.closets().items():
            if q is not None:
                cl[n] = {'rect': q.s['rect'], 'z': q.s['z'], 'buttons': q.buttons, 'bstate': q.bstate, 'press': q.press,
                         'out': [int(x) for x in q.out], 'tick': q.tick, 'scroll': q.scroll, 'area': q.area,
                         'dirty': q.dirty_rect, 'cw': [q.cw, q.ch], 'cells': q.cells, 'countdown': q.countdown,
                         'put_back': q.put_back, 'badges': q.badges, 'entries': [e['id'] for e in q.entries], 'sid': q.sid}
        import copy
        import cursorsprite as CU
        u = CU.get(ob.current.run)
        mode = {'shl': [ob.shl.f274, int(ob.shl.f2B), ob.shl.f368]}
        if self.area == EXE:
            mode.update(fill=int(ob.current.name == 'Screen Saver' and not ob.ssv.f9), hidden=int(ob.cursor_hidden))
        return copy.deepcopy({**mode, 'toys': out, 'case': case, 'closets': cl, 'current': ob.current.name,
                              'areas': {a.name: self.names_in(a.run.area) for a in ob.areas if a.run is not None},
                              'crib': self.names_in(ob.crib), 'rand': ob.rng.s, 'draws': ob.rng.draws,
                              'f49C': ob.shl.f49C, 'wiggle': [u.f3C68, *u.samples, u.f3CBC, u.f3CC0, u.f3CC4]})

    def events(self):
        self.gone()
        out = []
        for who, what, a in self.log:
            who = self.name(who)
            if what == 'sound':
                a = list(a) + [False, 100, 0, 0][len(a) - 1:]
                out.append(['sound', who or 'prop'] + [int(x) for x in a])
            elif what == 'sound_global':
                out.append(['global', a[0]])
            elif what == 'sound_file':
                out.append([what, who, a[0].split('/')[-1]] + list(a[1:]))
            elif what == 'cursor.playSoundIndex':
                out.append(['sound', 'cursor', a[0], 0, 100, 0, 0])
            elif what == 'cursorFoley':
                out.append(['cursorFoley', a[0]])
            elif what == 'petPush':
                out.append(['push', a[0], who or 'empty', self.name(a[1])])
            elif what == 'petEventFrom':
                out.append(['event', a[0], who or 'empty', self.name(a[1])])
            elif what in ('petEvent', 'pet event'):
                out.append(['event', a[0], self.name(a[1]) or 'prop' if len(a) > 1 else who, 'empty'])
            elif what in ('sound_stop', 'stopSound'):
                out.append(['stop'])
            elif what == 'XSoundStopAll':
                out.append(['stopall'])
            elif what in ('sound_stop_all', 'sound_stop_mine'):
                out.append([what.replace('sound_', '').replace('_', '')])
            elif what in QUIET or what == 'toy' and a and a[0] in T.INNER:
                pass
            else:
                out.append([what, who] + [self.value(x) for x in a])
        self.log = []
        return out


def diff(a, b, path=''):
    """[(what, the original's, the port's)]"""
    if isinstance(a, dict) and isinstance(b, dict):
        return [d for k in b for d in diff(a.get(k), b[k], '%s.%s' % (path, k) if path else str(k))]
    if isinstance(a, tuple):
        a = list(a)
    if isinstance(b, tuple):
        b = list(b)
    return [] if T.same(a, b) else [(path, a, b)]


def ranks(st):
    """+0x3B98 (the sprite's number, given to the current area's sprites; one elsewhere keeps an old one, never
    read there, and sprites not compared here count) as the order among the compared ones of the area."""
    todo, here = list(st['areas'][st['current']]), set()
    if st['current'] != 'Screen Saver':                  # (the case stays where it was)
        todo, here = todo + [x for x in st['case']['shelf'] if x], {'case'}
    while todo:
        n = todo.pop()
        d = st['toys'].get(n)
        if d and n not in here:
            here.add(n)
            todo += d['hosted']
    ds = [(n, d) for n, d in list(st['toys'].items()) + [('case', st['case'])] if d and 's3B98' in d['vars']]
    seen = sorted({d['vars']['s3B98'] for n, d in ds if n in here})
    for n, d in ds:
        d['vars']['s3B98'] = seen.index(d['vars']['s3B98']) if n in here else None
    st.pop('draws')
    return st


AREA_CHOICES = (None, 'Kitchen', 'Back Yard', 'Gypsy Circus', 'Beach', 'Arabia', 'Snow Scene', 'South Seas Island', 'Wild West', EXE)
CASE_BUTTON = 4                                          # ButtE, the size; the others are the shell's


def places(p):
    """Where to let go: [(weight, rect)]"""
    c, out = p.ob.case, []
    out.append((3, list(c.toyz)))
    out += [(1, r) for r in c.slot_rects]
    for q in p.closets().values():
        if q is not None and any(x is q.s for x in p.run.area):
            out.append((4, q.area))
    for t in p.run.area:
        if any(t is x for x in p.toys):
            out += [(1, t['rect'])] + [(1, r) for r in T.rects(t)]
    out.append((5, [20, 60, 1000, 740]))
    return [(w, r) for w, r in out if r[2] > r[0] and r[3] > r[1]]


def pick(rng, lst):
    n = rng.uniform(0, sum(w for w, _r in lst))
    for w, r in lst:
        n -= w
        if n <= 0:
            return r
    return lst[-1][1]


def spot(rng, r):
    return [min(1010, max(3, rng.randrange(r[0], max(r[0] + 1, r[2])))), min(755, max(3, rng.randrange(r[1], max(r[1] + 1, r[3]))))]


def script(p, s, rng):
    """The input of the tick to come."""
    ops = []
    if p.ob.current.name == 'Screen Saver' and not s['down']:
        s['wait'] = 0
        x = rng.random()
        if x < 0.8:
            return ops
        a = list(p.run.at or (0, 0))
        return [['keydown', 65], ['keyup', 65]] if x < 0.82 else [['move', min(1010, a[0] + rng.randint(-1, 1) + 1), a[1]]]
    if s['down']:
        s['wait'] -= 1
        if s['wait'] <= 0:
            ops.append(['release' if s['left'] else 'rrelease'] + s['at'])
            s.update(down=False, wait=rng.choice((1, 3, 10, 40)))
            return ops
        if s['to'] and s['wait'] <= 3:
            s['at'] = s['to'] if s['wait'] == 2 or s['wait'] == 1 else [(a + b) // 2 for a, b in zip(s['at'], s['to'])]
        else:
            v = s['v']
            s['at'] = [min(1010, max(3, s['at'][0] + rng.randint(-v, v))), min(755, max(3, s['at'][1] + rng.randint(-v, v)))]
        ops.append(['move'] + s['at'])
        return ops
    s['goto'] -= 1
    if s['goto'] <= 0:
        s['goto'] = rng.choice((30, 60, 120))
        ops.append(['goto', rng.choice([n for n in s['areas'] if n != p.ob.current.name])])
        return ops
    s['wait'] -= 1
    if s['wait'] > 0:
        return ops
    c, here = p.ob.case, p.ob.current.name
    x = rng.random()
    if x < 0.03 and here == 'Toy Closet':
        return [['command', rng.choice((20013, 20045))]]
    if x < 0.03 and here == 'Clothes Closet':
        return [['command', 20046]]
    if x < 0.03:
        return [['command', 20014]]
    aims = [(3, c.s['vars']['s3BB4']), (2, c.buttons[CASE_BUTTON])]
    if c.size:
        aims += [(3, t['rect']) for t in c.s['vars']['hosted'][:9] if t is not None]
    for q in p.closets().values():
        if q is not None and any(y is q.s for y in p.run.area):
            aims += [(12, q.area)] + [(3, b) for b in q.buttons]
    for t in p.run.area:
        if any(t is y for y in p.toys):
            aims += [(3, t['rect'])] + [(1, r) for r in T.rects(t)]
    s['at'] = spot(rng, pick(rng, [(w, r) for w, r in aims if r[2] > r[0] and r[3] > r[1]]))
    if any(b[0] <= s['at'][0] < b[2] and b[1] <= s['at'][1] < b[3] for b in c.buttons[:CASE_BUTTON]):
        return ops
    if rng.random() < 0.05:
        s['wait'] = 5
        return [['dblclick'] + s['at']]
    s['left'] = rng.random() < 0.93
    s.update(down=True, wait=rng.choice((1, 2, 6, 12, 30)), v=rng.choice((0, 3, 20, 60)), to=None)
    if rng.random() < 0.7:
        s['to'] = spot(rng, pick(rng, places(p)))
    return [['press' if s['left'] else 'rpress'] + s['at']]


_W = {}


def world(product):
    if _W.get('product') != product:
        _W.clear()
        _W.update(product=product, w=SessionWorld(product))
    return _W['w']


def run_case(seed, ticks, verbose=False, js=False, messy=False):
    """Two sessions, the second from what the first saved -> (case, [(when, differences)], ticks compared)"""
    import random
    rng = random.Random('session %d' % seed)
    product, area = rng.choice((2, 2, 0, 1)), AREA_CHOICES[seed % len(AREA_CHOICES)]
    w, p = world(product), PySide(area, product)
    c = {'kind': 'sessionLive', 'seed': seed, 'product': product, 'area': area, 'sessions': []}
    frames, reg, n = [], {}, 0
    for k in range(2):
        packed = {name.encode(): pack(name, v) for name, v in reg.items()}
        if k and messy:
            reg = mess(reg, seed)
            packed = {name.encode(): pack(name, v) for name, v in reg.items()}
        if area == EXE:
            reg['SSV Use Wallpaper'] = seed // 10 & 1
            packed[b'SSV Use Wallpaper'] = pack('', seed // 10 & 1)
        me = {'seed': seed * 7 + k, 'registry': reg, 'ops': []}
        c['sessions'].append(me)
        try:
            w.start(me['seed'], area, packed)
        except (emu.EmuError, Cut):
            if not (k and messy):
                raise
            c['cut'] = 'start'                           # the original itself dies of it (a flag put into the case)
            c['sessions'].pop()
            _W.clear()
            return c, js_diff(c, frames) if js else [], n
        p.start(me['seed'], dict(reg))

        def look():
            q = p.state()
            d = diff(ranks(w.state(q)), ranks(q))
            ev = [x[:-1] for x in w.log if x[:2] != ['event', 11]]
            w.log = []
            mine = p.events()
            frames.append((q, [x for x in mine if x[0] != 'push']))
            mine = [['event'] + x[1:] if x[0] == 'push' else x for x in mine]
            if any(x[0] == 'rand' for x in d):
                d.append(('draws', [w.where(x) for x in w.rand_log], p.rand_log))
            w.rand_log, p.rand_log = [], []
            return d + ([('events', ev, mine)] if ev != mine else [])
        d = look()
        if d:
            return c, [('start %d' % k, d)], n
        s = {'down': False, 'wait': rng.choice((1, 5)), 'goto': rng.choice((1, 40, 80)), 'at': [500, 300], 'to': None,
             'areas': FIXED + (area if area == EXE else (area,) if area else ())}
        for t in range(ticks):
            ops = script(p, s, rng) if t else [['move', 500, 300]]
            me['ops'].append(ops)
            for op in ops:
                p.input(op)
                w.input(op)
            try:
                w.tick()
            except Cut as ex:
                me['ops'].pop()
                c['thrown'] = str(ex)
                c['cut'] = '%d:%d' % (k, t)
                _W.clear()
                return c, js_diff(c, frames) if js else [], n
            p.tick()
            n += 1
            d = look()
            if verbose:
                print(k, t, ops, frames[-1][1], 'BAD' if d else '')
            if d:
                return c, [('%d:%d' % (k, t), d)], n
        reg, d = save(w, p)
        frames.append(({'saved': reg}, []))
        if d:
            return c, [('save %d' % k, d)], n
    return c, js_diff(c, frames) if js else [], n


def js_diff(c, frames):
    """The Python port's frames against the JS port's -> [(frame, differences)], the first only.  (The events pushed
    at once, `push`, are not seen there: an ES module's function cannot be replaced.)"""
    from emu_tests import run_js
    js, = run_js([c])
    if len(js) != len(frames):
        return [('js', [('frames', len(frames), len(js))])]
    for i, ((p, pe), (j, je)) in enumerate(zip(frames, js)):
        p = json.loads(json.dumps(p))
        if 'saved' in p:
            d = [('reg ' + k, p['saved'].get(k), j['saved'].get(k)) for k in sorted(set(p['saved']) | set(j['saved']))
                 if k not in NOT_SAVED and not T.same(p['saved'].get(k), j['saved'].get(k))]
        else:
            for d in [x for x in p['toys'].values() if x] + [p['case']]:
                d['vars'] = {k.split('@')[0]: v for k, v in d['vars'].items()}
            for n, d in list(p['toys'].items()) + [('case', p['case'])]:
                o = j['case'] if n == 'case' else j['toys'].get(n)
                if d and o:                              # (the JS has its fields under the same names, more of them)
                    d['vars'] = {k: v for k, v in d['vars'].items() if k in o['vars']}
            d = [x for x in diff(p, ranks(dict(j, draws=0))) if x[1] is not None or '.vars.' not in x[0]]
        if json.loads(json.dumps(pe)) != je:
            d.append(('events', pe, je))
        if d:
            return [('js frame %d' % i, d)]
    return []


NOT_SAVED = ("Playpen's AreaRect", 'SSV Num Adopted', 'Time Last Launched', "Host Crib's OnceOnly", "Host Door 1001's OnceOnly", "DownloadArea's AreaRect")     # written, and nothing depends on it


def save(w, p):
    """KillOberon on both sides -> (the port's registry, the differences)"""
    w.e.w8(w.shl + 0x2D, 1)
    p.ob.shl.f2D = 1
    w.e.call(0x00549AF0, this=G_OBERON)
    p.ob.kill_oberon()
    return saved(w, p)


def saved(w, p):
    """The two registries -> (the port's, the differences)"""
    mine = p.ob.reg.values
    real = {k.decode(): v for k, v in w.inst.items()}
    out = []
    for k in sorted((set(mine) | set(real)) - set(NOT_SAVED)):
        if k.startswith('Host Hole '):                   # PORT: not written; nothing reads it (OB-301, docs/reverse-engineering/notes/quit.md)
            continue
        if k not in real or k not in mine:
            out.append(('reg ' + k, real.get(k), mine.get(k)))
            continue
        v = unpack(k, real[k], mine[k])
        if isinstance(v, list) and v and isinstance(v[0], dict):
            for i, (x, y) in enumerate(zip(v, mine[k])):
                if x['name'] == y['name'] == 'Hole':     # (no DLL: path "", index -1; LoadToyz goes by the name)
                    x = dict(x, toy=y['toy'], index=y['index'])
                out += diff(x, y, 'reg %s.%d' % (k, i))
            if len(v) != len(mine[k]):
                out.append(('reg ' + k, [x['name'] for x in v], [x['name'] for x in mine[k]]))
        elif not T.same(v, list(mine[k]) if isinstance(mine[k], tuple) else mine[k]):
            out.append(('reg ' + k, v, mine[k]))
    return mine, out


def mess(reg, seed):
    """A registry nothing saved: numbers twice or too low, toys twice, elsewhere and in another order, rects off the
    screen, the case small or moved, a host's OnceOnly gone."""
    import copy
    import random
    rng, reg = random.Random('mess %d' % seed), copy.deepcopy(reg)
    lists = [k for k in reg if k.endswith("'s AlpoInfo") and "Crib" not in k and ('Case' in k or not any(c.isdigit() for c in k))]
    for _ in range(rng.randint(2, 7)):
        full = [k for k in lists if reg[k]]
        if not full:
            break
        k = rng.choice(full)
        e, r = rng.choice(reg[k]), rng.random()
        if r < 0.2:
            e['sid'] = rng.choice((5, 99, 100, 3000, rng.choice(reg[rng.choice(full)])['sid']))
        elif r < 0.4:
            reg[rng.choice(lists)].append(copy.deepcopy(e))
        elif r < 0.6:
            reg[k].remove(e)
            reg[rng.choice(lists)].insert(0, e)
        elif r < 0.75:
            dx, dy = rng.randint(-900, 900), rng.randint(-700, 700)
            e['rect'] = [e['rect'][0] + dx, e['rect'][1] + dy, e['rect'][2] + dx, e['rect'][3] + dy]
        elif r < 0.85:
            rng.shuffle(reg[k])
        elif r < 0.93:
            reg['Case Size'], reg['Case Spot'] = rng.choice((0, 1)), [rng.randint(-50, 1100), rng.randint(-50, 800)]
        else:
            once = [x for x in reg if x.endswith('OnceOnly')]
            if once:
                reg.pop(rng.choice(once))
    for k in lists:
        reg[k[:-len('AlpoInfo')] + 'ListSize'] = len(reg[k])
        if not reg[k]:
            del reg[k]
    return reg


def one(a):
    seed, ticks, verbose, js, messy = a
    try:
        c, bad, n = run_case(seed, ticks, verbose, js=js, messy=messy)
        return c, bad, n
    except Exception as ex:
        if verbose:
            raise
        import traceback
        _W.clear()
        return {'seed': seed, 'sessions': []}, [('error', [(type(ex).__name__, str(ex)[:300], traceback.format_exc()[-900:])])], 0


def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=8)
    ap.add_argument('--seed0', type=int, default=0)
    ap.add_argument('--ticks', type=int, default=300)
    ap.add_argument('--jobs', type=int, default=2)
    ap.add_argument('--nojs', action='store_true')
    ap.add_argument('--mess', action='store_true', help='the second session from a registry nothing saved')
    ap.add_argument('--exe', action='store_true', help='only the seeds with the areas inside the exe')
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    jobs = [(10 * s + 9 if a.exe else s, a.ticks, a.v, not a.nojs, a.mess) for s in range(a.seed0, a.seed0 + a.n)]
    if a.v or a.jobs < 2:
        res = map(one, jobs)
    else:
        from concurrent.futures import ProcessPoolExecutor
        res = ProcessPoolExecutor(a.jobs).map(one, jobs)
    n = bad = 0
    for c, d, t in res:
        n += t
        bad += bool(d)
        print('seed %d area %s: %d ticks%s' % (c['seed'], c.get('area'), t, '' if d else ' ok' + (', cut short (an exception) at ' + c['cut'] + ' ' + c.get('thrown', '') if 'cut' in c else '')), flush=True)
        for when, q in d:
            print('  ', when, c['sessions'] and c['sessions'][-1]['ops'][-1:])
            for x in q[:12]:
                print('     ', ' | '.join(str(y)[-900 if 'Error' in str(x[0]) else 0:][:900 if x[0] == 'draws' or 'Error' in str(x[0]) else 260] for y in x))
    print('%d ticks compared, %d cases differ' % (n, bad))
    return bool(bad)


def sessionbody(args, Result, run_js):
    """tools/emu_tests.py sessionbody: --n / 100 cases (6 at least), 2 sessions each, a third of them from a registry
    nothing saved."""
    from concurrent.futures import ProcessPoolExecutor
    n = max(6, args.n // 100)
    jobs = [(100 + s if s % 3 == 2 else s, 120, False, args.js, s % 3 == 2) for s in range(n)]
    jobs += [(s, 200, False, args.js, s == 29) for s in (9, 19, 29) if s >= n]   # the areas inside the exe, always
    r, ticks, cut = Result('sessionbody'), 0, 0
    with ProcessPoolExecutor(min(3, n)) as pool:
        for c, d, t in pool.map(one, jobs):
            ticks += t
            cut += 'cut' in c
            for _ in range(t - bool(d)):
                r.check(True, '')
            for when, q in d:
                r.check(False, 'seed %d area %s %s %s' % (c['seed'], c.get('area'), when, str(q)[:1200]))
    r.notes.append('%d cases, %d ticks compared, %d cut short by an exception of the original' % (len(jobs), ticks, cut))
    return r


TESTS = {'sessionbody': sessionbody}


if __name__ == '__main__':
    sys.exit(main())
