"""Families in the emulator (tools/emu_tests.py `petnew` and `family`): real CatSprites
and DogSprites, made by the breed DLLs' own code (Catz/*.cat, Dogz/*.dog) and PetSprite::InitPetSprite 0x0054CF90 as a
whole, in the small world of tools/emu_toys.py."""
import base64
import copy
import os
import random
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu  # noqa: E402
emu.HEAP_SIZE = 0x20000000 - emu.HEAP_BASE - 0x100000       # a Linez is 124 KB, a mating loads dozens
from emu import EmuError  # noqa: E402
import emu_toys as ET  # noqa: E402
from image import ROOT  # noqa: E402
from pe import PE  # noqa: E402
import petfile as PF  # noqa: E402
import lnz as LZ  # noqa: E402

PETZ = 0x00643808                                        # DownloadInfo::s_DownloadedPetz
ADOPTED_LI, ADOPTED_PI = 0x00643CC8, 0x00643CD8          # PetzInfo::s_AdoptedPetLoadInfo, s_AdoptedPetPetzInfo
CFLTCVT_INIT = 0x78004569                                # MSVCRT _cfltcvt_init: printf of doubles (its DllMain does not run)
DLL_NEW, LOAD_ADOPTED, PET_LIST = 0x00439070, 0x00554DD0, 0x00643B0C           # XDownload::DLLNew, PetzInfo::LoadAdoptedPets
BITMAP_FROM_DIB, PET_MATE = 0x00411F60, 0x0051C1D0        # PetSprite::Mate (static)
SMART_ASSIGN = 0x0048ABC0                                # XTSmartPtr<PetzInfo>::operator=
VOICE_NAMES = 0x0046F2C0                                # VoiceRec_RebuildPetNames
G_SSV = 0x00640A44                                      # g_SSvGlobals
STREAM_OUT = 0x00556DA0                                 # PetzInfo::StreamOut


def guid(n):
    return struct.pack('<4I', 0x50540000 + n, 0x11D2, 0x4E, n)


def breed_path(module):
    kind, name = module.split('/')
    for g in ('catz4', 'dogz4'):
        d = os.path.join(ROOT, 'game', g, kind)
        if not os.path.isdir(d):
            continue
        for f in os.listdir(d):
            if os.path.splitext(f)[0].replace(' ', '_') == name:
                return os.path.join(d, f)
    raise FileNotFoundError(module)


class FamilyWorld(ET.ToyWorld):
    def __init__(self, breeds):
        super().__init__()
        e, env = self.e, self.env
        e.max_insns = 0
        e.call(CFLTCVT_INIT)
        self._files()
        self._windows()
        self._pictures()
        e.call('SBehaviorRegistry::Initialize')          # a breed DLL's own states follow the exe's
        load = env._load_library

        def load_library(em, a):
            path = em.read_cstr(a[0]).decode('latin-1').replace('/', '\\')
            base, ext = os.path.splitext(path.split('\\')[-1])
            kind = {'.cat': 'Catz/', '.dog': 'Dogz/'}.get(ext.lower())
            if kind is None:
                return load(em, a)
            m = env.module(kind + base.replace(' ', '_'))
            if m not in env.dlls:
                raise EmuError('breed DLL not mapped: ' + path)
            return m
        env._patch('CShlGlobals::LoadAndCheckLibrary', load_library, 4)
        for b in breeds:
            m = env.module(b)
            if m not in env.dlls:
                env.map_dll(m, breed_path(b))
        self.breeds = list(breeds)
        self.mtime, self.found, self.real = {}, [], {}   # (real: a file name's own upper and lower case)
        e.write(PETZ, struct.pack('<3I', e.alloc(0x430 * len(breeds)), 0, len(breeds)))
        for b in breeds:
            f = breed_path(b)
            path = env.cstr('\\Resource\\%s\\%s' % (b.split('/')[0], os.path.basename(f)))
            e.call('XDownload::GetLoadInfoFromDLL', PETZ, int(b.startswith('Dogz')), path)      # (the DLL's GetLoadInfo)
        assert e.u32(PETZ + 4) == len(breeds)

    # ------------------------------------------------------------------ files
    def _files(self):
        """The disk: `self.fs` {lower-case path: bytes}, for the exe's fopen family and MSVCIRT's streams."""
        e, env = self.e, self.env
        self.fs, self.fds, self.cwd = {}, {}, ''

        def path(p):
            n = e.read_cstr(p).decode('latin-1').lower().replace('/', '\\')
            return '.' + n if n.startswith('\\') else n if ':' in n or n.startswith('.') else self.cwd + n

        def created(n, p):                               # a new file keeps its name's case: LoadAdoptedPets names the pet by it
            if n not in self.fs:
                self.real[n] = e.read_cstr(p).decode('latin-1').replace('/', '\\').split('\\')[-1]

        def opened(name):
            fd = 3 + len(self.fds)
            self.fds[fd] = [name, 0]
            return fd

        def fopen(p, mode):
            n, m = path(p), e.read_cstr(mode).decode()
            if 'w' in m:
                created(n, p)
                self.fs[n] = b''
            return opened(n) if n in self.fs else 0

        def read(fd, buf, n):
            f = self.fds[fd]
            b = (f[2] if len(f) > 2 else self.fs[f[0]])[f[1]:f[1] + n]
            e.write(buf, b) if b else None
            f[1] += len(b)
            return len(b)

        def write(fd, buf, n):
            f = self.fds[fd]
            d = self.fs[f[0]].ljust(f[1], b'\0')
            self.fs[f[0]] = d[:f[1]] + e.read(buf, n) + d[f[1] + n:] if n else d
            f[1] += n
            return n

        def seek(fd, off, whence):
            f = self.fds[fd]
            f[1] = ET.s32(off) + (0, f[1], len(self.fs[f[0]]))[whence]
            return f[1]

        def sopen(em, a):
            n, flag = path(a[0]), a[1]
            if flag & 0x100 and n not in self.fs or flag & 0x200:
                created(n, a[0])
                self.fs[n] = b''
            if n not in self.fs:
                return 0xFFFFFFFF
            fd = opened(n)
            if flag & 0x4000:                            # _O_TEXT, to read: CR LF is LF, Ctrl-Z the end
                self.fds[fd].append(self.fs[n].split(b'\x1a', 1)[0].replace(b'\r\n', b'\n'))
            return fd
        env.imp('fopen', fopen, 2, cdecl=True)
        env.imp('fclose', lambda f: 0, 1, cdecl=True)
        env.imp('fread', lambda b, s, n, f: read(f, b, s * n) // max(s, 1), 4, cdecl=True)
        env.imp('fwrite', lambda b, s, n, f: write(f, b, s * n) // max(s, 1), 4, cdecl=True)
        env.imp('fseek', lambda f, o, w: seek(f, o, w) and 0 or 0, 3, cdecl=True)
        env.imp('ftell', lambda f: self.fds[f][1], 1, cdecl=True)
        def find_next(h, data):
            if not self.found:
                return 0
            e.write(data, bytes(0x140))
            e.write(data + 0x2C, self.found.pop(0).encode('latin-1') + b'\0')
            return 1

        def find_first(pattern, data):
            ext = path(pattern).split('*')[-1]
            self.found = [self.real.get(n, n.split('\\')[-1]) for n in sorted(self.fs, key=str.upper) if n.endswith(ext)]
            return 1 if find_next(1, data) else 0xFFFFFFFF

        def fstat(fd, st):
            e.write(st, bytes(0x24))
            t = self.mtime.get(self.fds[fd][0], 0)
            e.write(st + 0x18, struct.pack('<3I', t, t, t))
            return 0
        env.imp('FindFirstFileA', find_first, 2)
        env.imp('FindNextFileA', find_next, 2)
        env.imp('_fstat', fstat, 2, cdecl=True)
        crt = {'_sopen': sopen, '_close': lambda em, a: 0, '_read': lambda em, a: read(*a[:3]),
               '_write': lambda em, a: write(*a[:3]), '_lseek': lambda em, a: seek(*a[:3]),
               '_setmode': lambda em, a: 0x8000}
        stubs = {n: e.stub(f, 4, 'cdecl') for n, f in crt.items()}
        for iat, (_dll, name) in PE(os.path.join(ROOT, 'game', 'catz4', 'MSVCIRT.DLL')).imports().items():
            if name in stubs:
                e.w32(iat, stubs[name])
            elif name == '__pioinfo':                    # (filebuf::sync looks at the file's flags)
                info = e.alloc(0x500)
                e.write(info, bytes(0x500))
                for i in range(64):
                    e.w32(e.u32(iat) + 4 * i, info)

    def _windows(self):
        """UUIDs (numbered), the messages posted, the exceptions thrown."""
        e, env = self.e, self.env
        self.uuids = 0

        def uuid(p):
            self.uuids += 1
            e.write(p, guid(self.uuids))
            return 0

        def equal(a, b, status):
            e.w32(status, 0)
            return int(e.read(a, 16) == e.read(b, 16))

        def thrown(p, info):
            raise EmuError('Petz exception %d from 0x%08X (%r)' % (
                e.s32(p) if p else 0, e.u32(e.reg('esp')), e.read_cstr(e.resolve('XApex::theirErrorParamString1'))[:60]))
        env.imp('UuidCreate', uuid, 1)
        env.imp('UuidEqual', equal, 3)
        env.imp('_CxxThrowException', thrown, 2)
        env._patch(VOICE_NAMES, lambda em, a: self._say('voiceRebuildPetNames') and 0 or 0, 0)      # (ViaVoice)

        def localtime(t):                                # (UTC, as the port's sessions)
            q = time.gmtime(e.u32(t))
            e.write(env.tm, struct.pack('<9i', q.tm_sec, q.tm_min, q.tm_hour, q.tm_mday, q.tm_mon - 1, q.tm_year - 1900,
                                        (q.tm_wday + 1) % 7, q.tm_yday - 1, 0))
            return env.tm
        env.imp('localtime', localtime, 1, cdecl=True)
        env.imp('PostMessageA', lambda h, m, w, l: self._say('post', m, ET.s32(l)) + 1, 4)

    def _pictures(self):
        """What the pets' pictures (XDib, XBallz::Snapshot 0x004300A0) need of the GDI: sized global blocks, XFillRect's
        Rectangle on a port's bits (+0x94), a bitmap handle.  The circle tables take the stream rand() starts with."""
        e, env = self.e, self.env
        sizes = {}

        def galloc(_flags, n):
            if n > 0x4000000:                            # (a file's nonsense for a size)
                return 0
            h = e.alloc(n)
            sizes[h] = n
            return h

        def fill(em, a):
            port = em.reg('ecx')
            (l, t, r, b), (ox, oy), (w, h, rb) = em.s32s(a[0], 4), em.s32s(port + 0xC, 2), em.s32s(port + 0x14, 3)
            l, r, t, b = max(l + ox, 0), min(r + ox, w), max(t + oy, 0), min(b + oy, h)
            for y in range(t, b):
                em.write(em.u32(port + 0x94) + (h - 1 - y) * rb + l, bytes([a[1] & 0xFF]) * (r - l))
            return 0
        env.imp('QueryPerformanceCounter', lambda p: e.write(p, struct.pack('<2I', 0x51504300 + len(self.log), 0)) or 1, 1)
        env.imp('GlobalAlloc', galloc, 2)
        env.imp('GlobalSize', lambda h: sizes.get(h, 0), 1)
        env._patch(BITMAP_FROM_DIB, lambda em, a: 1, 0)
        env._patch(0x00413FD0, fill, 2)                    # XDrawPort::XFillRect(rect, colour)
        e.holdrand = 1
        e.call(0x0043A390)                             # XDrawPort::_initStaticCircleLookup
        e.w8(e.resolve('XDrawPort::sStaticCirclesInited'), 1)

    # ------------------------------------------------------------------ pets
    def loadinfo(self, breed):
        """The s_DownloadedPetz entry of a breed."""
        return self.e.u32(PETZ) + 0x430 * self.breeds.index(breed)

    def stream_out(self, pi):
        """PetzInfo::StreamOut on an ostrstream -> the bytes."""
        e = self.e
        if not hasattr(self, 'ost'):
            exp = {n: va for va, n in PE(os.path.join(ROOT, 'game', 'catz4', 'MSVCIRT.DLL')).exports().items()}
            self.ost = exp['??0ostrstream@@QAE@PADHH@Z'], exp['?pcount@ostrstream@@QBEHXZ']
        s, size = e.alloc(0x80), 0x80000
        buf = e.alloc(size)
        e.call(self.ost[0], buf, size, 2, 1, this=s)
        e.call(STREAM_OUT, s, this=pi)
        return e.read(buf, e.call(self.ost[1], this=s))

    def clock(self, tick, now):
        """timeGetTime() = tick * 30, time(NULL) = `now` + the ticks' seconds."""
        self.env.ticks, self.env.now = tick, now - 1000000 + tick * 30 // 1000

    def mode(self, f274):
        """g_ShlGlobals+0x274: 0 the Adoption Center, 2 a playscene."""
        self.e.w32(self.shl + 0x274, f274)

    def make(self, li, flag=0):
        """XDownload::DLLNew(the LoadInfo's DLL) and the breed's vslot 0x444, PetSprite::InitPetSprite 0x0054CF90."""
        e = self.e
        p = e.call(DLL_NEW, 0, li + 0x202, e.u32(li + 0x308))
        self.v(p, 0x444, li, flag)
        return p

    def bring_out(self, k):
        """Sprite_Case::LoadPetz 0x0055EC2C .. 0x0055ED62: DLLNew, the adopted PetzInfo in place of the pet's own, vslot 0x444."""
        e, li = self.e, self.adopted_loadinfo(k)
        p = e.call(DLL_NEW, 0, li + 0x202, e.u32(li + 0x308))
        self.v(e.u32(p + 0x4B74), 0, 1)
        e.call(SMART_ASSIGN, self.adopted()[k][1], this=p + 0x4B68)
        self.v(p, 0x444, li, 0)
        return p

    def pet_info(self, p):
        return self.stream_out(self.e.u32(p + 0x4B74))

    def adopted(self):
        """s_AdoptedPetLoadInfo / s_AdoptedPetPetzInfo -> [(the LoadInfo's 0x430 bytes, PetzInfo *)]."""
        e = self.e
        li, pi = e.u32(ADOPTED_LI), e.u32(ADOPTED_PI)
        return [(e.read(li + 0x430 * i, 0x430), e.u32(pi + 0x10 * i + 0xC)) for i in range(e.u32(ADOPTED_LI + 4))]

    def adopted_loadinfo(self, k):
        return self.e.u32(ADOPTED_LI) + 0x430 * k

    def load_files(self, files):
        """PetzInfo::LoadAdoptedPets 0x00554DD0 with {name: (bytes, the file's time)} in "\\Adopted Petz\\"."""
        d = '.\\adopted petz\\'
        self.fs.clear()
        self.mtime.clear()
        for n, (b, t) in files.items():
            self.fs[d + n.lower()] = b
            self.mtime[d + n.lower()] = t
            self.real[d + n.lower()] = n
        self.e.call(LOAD_ADOPTED)

    def family(self, c):
        """A case of the `family` test: the files loaded, then each step -> [the state after each]."""
        e, out = self.e, []
        self.reset()
        self.clock(c['tick'], c['now'])
        self.mode(c['f274'])
        e.w32(self.shl + 0x30, 1)
        e.w32(G_SSV, e.alloc(0x40))                      # +0x10: no screen saver
        e.w32(self.shl + 0x278, 2)                       # Catz and Dogz
        e.w8(self.shl + 0x2C, 1)
        e.w32(self.shl + 0x35C, c['new_day'])
        e.write(self.shl + 0x240, b'Me\0')
        e.holdrand = c['seed']
        self.live = []
        self.log.clear()
        self.done = 0
        if 'TRACE' in os.environ and not hasattr(self, 'last'):    # (slow)
            self.last = self.trace(40)
        self.load_files(c['files'])
        out.append(self.state())
        for step, *a in c['steps']:
            r, self.done = None, len(out)
            if step == 'out':
                r = len(self.live)
                self.live.append(self.bring_out(a[0]))
                self.live += [p for p in self.pet_sprites() if p not in self.live]
            elif step == 'mate':
                r = e.call(PET_MATE, self.live[a[0]], self.live[a[1]]) & 0xFF
            elif step == 'save':
                r = self.v(self.live[a[0]], 0x910) & 0xFF
            out.append(self.state(r))
        return out

    def pet_sprites(self):
        """g_PetSpriteList."""
        e = self.e
        ps = [e.u32(e.u32(PET_LIST) + 4 * i) for i in range(e.u32(PET_LIST + 4))]
        return [p for p in ps if 3000 <= e.s16(p + 0x3698) < 4000]

    def state(self, r=None):
        e = self.e
        return {'r': r, 'rand': e.holdrand,
                'adopted': [(PF.loadinfo_in(PF.Reader(li[:0x330])), parse(self.stream_out(pi))) for li, pi in self.adopted()],
                'live': [[e.s16(p + 0x3698), e.s16(p + 0x4904), e.s16(p + 0x4906), e.u8(p + 0x3EA5), e.u32(p + 0x491C), e.u8(p + 0x3ED9),
                          e.u8(p + 0x1C8)] for p in self.live],
                'posts': [[a[1] - 0x864 + 10, a[2]] for a in self.log if a[0] == 'post'],
                'files': {self.real.get(n, n).split('\\')[-1].lower(): PF.read_pet(b) for n, b in sorted(self.fs.items())}}


# ------------------------------------------------------------------------------------------ the port
class PyFamily:
    """The port's side: one session (tools/oberon.py) without frames, its pets made and freed by the cases."""

    def __init__(self):
        import born
        import oberon as OB
        import petbrain as PB
        import shell as SH
        born.merge_into(PB)
        born.install(OB.Oberon)
        reg = SH.Registry({'First Time Run': 0, 'Pets in Playpen': [0, 0], 'Want Banner Help': 0})
        self.ob = OB.Oberon(1, reg, [], stage=None, now=1000000, only=['Family Room', 'Adoption Center'])
        self.run = self.ob.run
        self.beh = dict(self.run.beh)
        self.props = dict(self.run.props)

    def reset(self, seed, tick, now, f274):
        ob = self.ob
        for r in ob.runs():
            r.tick = tick
        ob.tick, ob.now, ob.shl.f274 = tick, now, f274
        self.run.beh.clear()
        self.run.beh.update(self.beh)
        self.run.props.clear()
        self.run.props.update(self.props)
        ob.adopted, ob.store, ob.made, ob.qpc_n = [], {}, [], 0
        self.run.rng.srand(seed)

    def new(self, breed):
        """A new pet of a breed as the Adoption Center makes it."""
        import adoption as AD
        ob = self.ob
        dl = next(x for x in ob.downloads.petz if x['module'] == breed)
        return self.shelfless(lambda: ob.new_pet(self.run, breed, AD.make_loadinfo(dl, dl['id']), None))

    def shelfless(self, make):
        """No case in the area (CharacterSprite::IsShelfHere0 0x0052ED60 false), as in the emulator's: its key is not learnt."""
        cs = self.run.case.s
        self.run.case.s = None
        try:
            return make()
        finally:
            self.run.case.s = cs

    def family(self, c):
        """FamilyWorld.family's case."""
        import breeding
        import petmodule as PM
        ob, out, live = self.ob, [], []
        self.reset(c['seed'], c['tick'], c['now'], c['f274'])
        ob.statics.pop('Vertex4List', None)
        ob.shl.f240, ob.start_pet = 'Me', lambda b, was_out: None      # (no pet door in the emulator's area)
        ob.shl.f35C = c['new_day']
        ob.requests.clear()
        ob.posted.clear()
        self.run.rng.srand(c['seed'])
        ob.store = {n: b for n, (b, _t) in c['files'].items()}
        PM.load_adopted_pets(ob)
        out.append(self.state(live))
        for step, *a in c['steps']:
            r = None
            if step == 'out':
                r = len(live)
                live.append(self.shelfless(lambda: ob.make_adopted_pet(self.run, ob.adopted[a[0]])))
                live += [b for b in ob.all_pets() if b not in live]
            elif step == 'mate':
                r = int(breeding.mate(live[a[0]], live[a[1]], ob.time_now()))
            elif step == 'save':
                k = PM.adopted_index(ob, live[a[0]].pet_id)
                r = int(PM.save_an_adopted_pet(ob, ob.adopted[k], True))
            out.append(self.state(live, r))
        del ob.start_pet
        return out

    def state(self, live, r=None):
        import petmodule as PM
        ob = self.ob
        return {'r': r, 'rand': self.run.rng.s,
                'adopted': [copy.deepcopy((e['loadinfo'], self.entry_info(e))) for e in ob.adopted],
                'live': [[b.pet_id, b.f4904, b.f4906, int(b.f3EA5), int(b.f491C), b.f3ED9, int(bool(b.pet.s.get('vars', {}).get('delete')))] for b in live],
                'posts': [list(q) for q in ob.posted + ob.requests],
                'files': {n.lower(): PF.read_pet(b) for n, b in sorted(ob.store.items())}}

    def entry_info(self, e):
        """The entry's PetzInfo: in the original the live pet's own (the port's entry has what SavePetzInfo last made of it)."""
        import petmodule as PM
        b, p = PM.live(e), e['petzinfo']
        if b is None:
            return p
        q = self.info(b)
        return dict(q, pod=dict(q['pod'], colors=p['pod']['colors'])) if p is not None else q

    @staticmethod
    def info(b):
        import petmodule as PM
        return PM.petzinfo_of(b.pet.run.session, b)


def differences(a, b, path='', out=None):
    """[path: a | b] of two PetzInfo dicts (tools/petfile.py)."""
    out = [] if out is None else out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in a:
            differences(a[k], b.get(k), path + '.' + str(k), out)
        for k in b.keys() - a.keys():
            out.append('%s.%s: only the port' % (path, k))
    elif isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        if len(a) != len(b):
            out.append('%s: %d | %d of them' % (path, len(a), len(b)))
        for i, (x, y) in enumerate(zip(a, b)):
            differences(x, y, '%s[%d]' % (path, i), out)
    elif isinstance(a, bytes) and isinstance(b, bytes) and a != b and a.count(b'\n') > 9:
        x, y = a.split(b'\n'), b.split(b'\n')
        k = next((i for i in range(min(len(x), len(y))) if x[i] != y[i]), min(len(x), len(y)))
        out.append('%s: line %d %r | %r (%d | %d lines)' % (path, k, x[k:k + 1], y[k:k + 1], len(x), len(y)))
    elif a != b:
        out.append('%s: %s | %s' % (path, str(a)[:80], str(b)[:80]))
    return out


def parse(data):
    r = PF.Reader(data)
    d = PF.petzinfo_in(r)
    assert not r.left()
    return d


def pack(p):
    w = PF.Writer()
    PF.petzinfo_out(w, p)
    return bytes(w)


ALL = ['Catz/Alley_Cat', 'Catz/B+W_Shorthair', 'Catz/Bunny', 'Catz/Calico', 'Catz/Chinchilla_Persian', 'Catz/Maine_Coon',
       'Catz/Orange_Shorthair', 'Catz/Persian', 'Catz/Russian_Blue', 'Catz/Siamese', 'Catz/Tabby', 'Dogz/Bulldog', 'Dogz/Chihuahua',
       'Dogz/Dachshund', 'Dogz/Dalmatian', 'Dogz/Great_Dane', 'Dogz/Labrador', 'Dogz/Mutt', 'Dogz/Pig', 'Dogz/Poodle', 'Dogz/Scottie',
       'Dogz/Sheepdog']


def test_petnew(args, Result, run_js):
    """`--n`: new pets, the 22 breeds in turn (default 66)."""
    r = Result('a new pet (InitPetSprite)')
    n = args.n if args.n != 1000 else 66
    first = int(os.environ.get('SEED', 1))
    w, py, jobs = FamilyWorld(ALL), PyFamily(), []
    draws = 0
    for i in range(first, first + n):
        rng = random.Random(i)
        breed, seed = ALL[i % 22], rng.randrange(1 << 32)
        tick, now = rng.randrange(1 << 20), 900000000 + rng.randrange(1 << 25)
        w.reset()
        w.clock(tick, now)
        w.mode(0)
        w.e.holdrand, c0 = seed, w.e.rand_calls
        p = w.make(w.loadinfo(breed))
        e, end = w.pet_info(p), [w.e.holdrand, w.e.s32(p + 0x4908), w.e.s32(p + 0x490C), w.e.u8(p + 0x3ED9)]
        draws += w.e.rand_calls - c0
        py.reset(seed, tick, now, 0)
        b = py.new(breed)
        got, pend = pack(py.info(b)), [py.run.rng.s, *b.f4908, b.f3ED9]
        name = '%d %s' % (i, breed)
        r.check(got == e, name + ' ' + '; '.join(differences(parse(e), parse(got))[:4]))
        r.check(pend == end, name + ' rand, haul point, +0x3ED9: %r | %r' % (end, pend))
        jobs.append((name, e, end, {'op': 'new', 'breed': breed, 'seed': seed, 'tick': tick, 'now': now, 'made': py.ob.made}))
    r.notes.append('%d draws made by the original' % draws)
    if args.js:
        for (name, e, end, _), q in zip(jobs, run_js([{'kind': 'family', 'cases': [j[3] for j in jobs]}])[0]):
            got = base64.b64decode(q['info'])
            r.check(got == e, name + ' js ' + '; '.join(differences(parse(e), parse(got))[:4]))
            r.check(q['end'] == end, name + ' js rand, haul point, +0x3ED9: %r | %r' % (end, q['end']))
    return r


def canonical(states):
    """The GUIDs numbered in the order they appear (UuidCreate's are the machine's, the port's a hash), QueryPerformance
    Counter's low dword as set or not, the checksums as right or not."""
    seen = {bytes(16): 0}

    def walk(x, key=None):
        if key == 'guid':
            return seen.setdefault(bytes(x), len(seen))
        if key == 'u9bc':
            return int(x != 0)
        if isinstance(x, dict):
            if 'load_type' in x:                              # a LoadInfo's strings (strcpy leaves what was behind the NUL)
                x = dict(x, **{k: x[k].split(b'\0')[0] for k in ('name', 'breed', 'path')}, pad306=0)      # (stack rubbish)
            if 'loadinfo' in x:
                x = dict(x, sums=PF.check_checksums(x))
                x['loadinfo'] = dict(x['loadinfo'], loadinfo_checksum=0, petzinfo_checksum=0)
            return {k: walk(v, k) for k, v in x.items() if k not in ('kitten', 'own', 'brains')}      # (the port's own: LnzInfo's child phenotype, tools/petinit.py own_texts)
        if isinstance(x, (list, tuple)):
            return [walk(v) for v in x]
        return bytes(x) if isinstance(x, bytearray) else x
    states = [{'adopted': s['adopted'], **s, 'files': dict(sorted(s['files'].items()))} for s in states]     # (one order for the numbers)
    for s in states:                                         # in memory: the checksums, the picture's pointer
        for li, pi in s['adopted']:
            li['loadinfo_checksum'] = li['petzinfo_checksum'] = 0
            while pi is not None:
                pi['thumb_ptr'], pi = 0, pi['dependent_pet']
    return walk(states)


def from_js(s):
    """A state of tools/emu_family.mjs: its LoadInfos, PetzInfos and files as the bytes faithful/petfile.js writes."""
    un = base64.b64decode
    return dict(s, adopted=[(PF.loadinfo_in(PF.Reader(un(li))), parse(un(pi))) for li, pi in s['adopted']],
                files={n: PF.read_pet(un(b)) for n, b in s['files'].items()})


def picture(n):
    return struct.pack('<IiiHHIIiiII', 40, 8, 4, 1, 8, 0, 32, 0, 0, 0, 0) + bytes(1024) + bytes([n & 0xFF]) * 32


class Cases:
    """The life of a family, each stage a case made from the files the original saved in the one before."""

    def __init__(self, world, rng):
        self.w, self.rng, self.now = world, rng, 900000000 + rng.randrange(1 << 25)

    def file(self, breed, sid, name, **change):
        """A new pet of the original's as a .pet file, saved at self.now."""
        w, rng = self.w, self.rng
        w.reset()
        w.clock(rng.randrange(1 << 20), self.now)
        w.mode(0)
        w.e.holdrand = rng.randrange(1 << 32)
        li = w.loadinfo(breed)
        d = parse(w.pet_info(w.make(li)))
        lf = PF.loadinfo_in(PF.Reader(w.e.read(li, 0x320) + bytes(16)))
        lf.update(version=PF.VERSION3, session_id=sid, name=name.encode().ljust(256, b'\0'), guid=guid(sid))
        d['ancestry'].update(guid=guid(sid), name=name.encode())
        d['pod']['time_saved'] = self.now
        for k, v in change.items():
            if k == 'age':
                d['pod']['biorhythms'][8] = v
            else:
                d[k] = v
        return name + '.pet', (PF.write_pet(PF.seal({'loadinfo': lf, 'petzinfo': d, 'magic': PF.MAGIC15F,
                                                    'thumbs': [picture(sid)]})), self.now)

    def case(self, files, steps, days, f274=2):
        self.now += int(days * 86400)
        rng = self.rng
        return {'files': files, 'steps': steps, 'now': self.now, 'tick': rng.randrange(1 << 20), 'seed': rng.randrange(1 << 32),
                'f274': f274, 'new_day': rng.randrange(2)}

    def saved(self, change=None):
        """The files as they are on the emulator's disk."""
        w, out = self.w, {}
        for n, b in w.fs.items():
            pet = PF.read_pet(b)
            if change:
                change(pet['petzinfo'])
                b = PF.write_pet(PF.seal(pet))
            out[w.real.get(n, n).split('\\')[-1]] = (b, self.now)
        return out


REFUSED = ('two mothers', 'species', 'Bunny', 'mother neutered', 'young father', 'Pig', 'father neutered')


def test_family(args, Result, run_js):
    """`--n`: families (default 4), each: loaded, mated and saved; her days later (pregnant or giving birth); the baby
    older, brought out with her or grown up."""
    r = Result('a family (load, Mate, birth, save)')
    n = args.n if args.n != 1000 else 4
    first = int(os.environ.get('SEED', 1))
    w, py, jobs = FamilyWorld(ALL), PyFamily(), []
    count = {}

    def compare(name, c):
        try:
            want = canonical(w.family(c))
        except EmuError as ex:
            raise EmuError('%s, after %d states: %s\n  %s' % (name, w.done, ex, ' <- '.join(w.last()[-12:][::-1]) if hasattr(w, 'last') else 'TRACE=1 tells where'))
        got = canonical(py.family(c))
        made = list(py.ob.made)
        mem = {n: LZ.MEM_LNZ[n.rsplit('/', 1)[1].upper()] for k in made for n in k.split('|') if n.rsplit('/', 1)[1].upper() in LZ.MEM_LNZ}
        jobs.append((name, want, dict(c, made=made, mem_lnz=mem)))
        check(name, want, got, c['steps'])
        for kind, n in ((10, 'births'), (11, 'grown up')):
            count[n] = count.get(n, 0) + sum(p[0] == kind for p in want[-1]['posts'])
        return want

    def check(name, want, got, steps):
        r.check(len(want) == len(got), '%s: %d | %d states' % (name, len(want), len(got)))
        for k, (x, y) in enumerate(zip(want, got)):
            step = ['load'] + [s[0] for s in steps]
            for q in x:
                count[q] = count.get(q, 0) + 1
                r.check(x[q] == y[q], '%s, %s: %s' % (name, step[k], '; '.join(differences(x[q], y[q], q)[:4])))
    for i in range(first, first + n):
        rng = random.Random(i)
        cs = Cases(w, rng)
        cats = ALL[:11] if rng.random() < 0.5 else ALL[11:]
        a, b = rng.choice(cats), rng.choice(cats)
        name = '%d %s+%s' % (i, a, b)
        files = dict([cs.file(a, 3000, 'Ann', female=1, age=rng.choice((60, 60, 60, 18))), cs.file(b, 3001, 'Bob', female=0, age=60)])
        steps = [['out', 0], ['out', 1], ['mate', *rng.choice(((0, 1), (1, 0)))], ['save', 0], ['save', 1]]
        got = compare(name, cs.case(files, steps, rng.choice((0.01, 1.5, 3))))
        count['conceptions'] = count.get('conceptions', 0) + got[3]['r']
        both = i % 4 in (1, 2)                         # her birth with the father out too
        ago = (1.5, 0, 3, 1.5)[i % 4]                  # (a day at most passes while she is not out)

        def earlier(p):
            if p['pregnancy'] is not None:
                p['pregnancy']['conceived'] -= int(ago * 86400)
        got = compare(name + ' birth', cs.case(cs.saved(earlier), [['out', 1], ['out', 0], ['mate', 1, 0], ['save', 0], ['save', 1]] if both else
                                                 [['out', 0], ['save', 0]], rng.choice((0.6, 1, 2.1, 5))))
        if both and any(p[0] == 10 for p in got[-1]['posts']):
            count['births with both parents out'] = count.get('births with both parents out', 0) + 1
        age = (12, 3, 20, 11)[i % 4]                         # (grown up at 12)

        def older(p):
            if p['dependent_pet'] is not None:
                p['dependent_pet']['pod']['biorhythms'][8] = age
        born = len(got[-1]['live']) == 2 + both or got[-1]['adopted'][0][1]['dependent_pet'] is not None
        steps = [['out', 0], ['save', 0]] + ([['save', 1]] if born and age >= 12 else [])
        got = compare('%s baby %d' % (name, age), cs.case(cs.saved(older), steps, rng.choice((0.5, 1, 4))))
        copies = cs.saved(lambda p: p['pod'].__setitem__('time_saved', cs.now))                                  # FixUpGuids 0x00554BA0: files copied by hand (their times: the port's PetzInfo+0x48)
        for n in list(copies):
            for _ in range(rng.randrange(3)):
                pet, t = PF.read_pet(copies[n][0]), cs.now + rng.choice((-7, 0, 7))
                pet['petzinfo']['pod']['time_saved'] = t
                if rng.random() < 0.5:                       # (else its session id is there too)
                    pet['loadinfo']['session_id'] = 3500 + rng.randrange(100)
                copies['%s %s' % (rng.choice(('A', 'M', 'Z')) + str(len(copies)), n)] = (PF.write_pet(PF.seal(pet)), t)
        count['copied files'] = count.get('copied files', 0) + len(copies)
        kept = dict(w.fs), dict(w.real)
        compare(name + ' copied files', cs.case(copies, [['out', 0]], 0.1))
        w.fs.clear(); w.fs.update(kept[0]); w.real.clear(); w.real.update(kept[1])                                              # noqa: E702
        files = cs.saved(lambda p: p['pod']['biorhythms'].__setitem__(8, 60))
        kid = next((n for n in files if n not in ('Ann.pet', 'Bob.pet')), None)
        if kid is not None:                                  # the second generation
            count['grandchildren'] = count.get('grandchildren', 0) + 1
            order = sorted(files, key=str.upper)
            mate = 'Bob.pet' if PF.read_pet(files[kid][0])['petzinfo']['female'] else 'Ann.pet'
            compare(name + ' and ' + kid, cs.case(files, [['out', order.index(kid)], ['out', order.index(mate)], ['mate', 0, 1], ['save', 0], ['save', 1]], 1))
        kind = REFUSED[i % len(REFUSED)]                     # Mate 0x0051C1D0 refuses: nothing changes, nothing is drawn
        breeds = {'species': (ALL[i % 11], ALL[11 + i % 11]), 'Bunny': ('Catz/Bunny', a if a in ALL[:11] else ALL[0]),
                  'Pig': ('Dogz/Pig', a if a in ALL[11:] else ALL[11])}.get(kind, (a, b))
        cs2 = Cases(w, rng)
        files = dict([cs2.file(breeds[0], 3000, 'Eve', female=1, neutered=int(kind == 'mother neutered'), age=60),
                      cs2.file(breeds[1], 3001, 'Tom', female=int(kind == 'two mothers'), neutered=int(kind == 'father neutered'),
                               age=20 if kind == 'young father' else 60)])
        no = compare('%s refused: %s' % (name, kind), cs2.case(files, [['out', 0], ['out', 1], ['mate', i & 1, 1 - (i & 1)]], 1))
        r.check(all(p['pregnancy'] is None for _li, p in no[-1]['adopted']), '%s: the original does not refuse' % kind)
        count['refusals'] = count.get('refusals', 0) + 1
    if args.js:
        cases = [dict(c, op='family', files={n: base64.b64encode(b).decode() for n, (b, _t) in c['files'].items()}) for _n, _w, c in jobs]
        for (name, want, c), q in zip(jobs, run_js([{'kind': 'family', 'cases': cases}])[0]):
            check(name + ' js', want, canonical([from_js(s) for s in q]), c['steps'])
    r.notes.append('compared: ' + ', '.join('%s %d' % q for q in count.items()))
    return r


TESTS = {'petnew': test_petnew, 'family': test_family}
