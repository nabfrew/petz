"""The original's own pet loading under Unicorn (tools/emu_ballz.py EmuPet, tools/emu_tests.py `ballzframe`):
Linez::LoadLinezFile 0x0044AF10, XBallz::XBallz 0x00428F30 / InitBallz 0x00429530, XBallzDataBase::
LoadBreedFrames 0x00428B80, ClothingInfo::OpenToyDLL 0x00401070 / InitFromFile 0x00401720, and everything they
reach: the LNZ parser on the game's own istream code (MSVCIRT.DLL / MSVCRT.DLL, mapped as in tools/emu_istream.py),
the texture and frame loads, the palette tables.

    env = LoadEnv(emu, pal)             # pal: render_ballz.load_game_palette()
    lib = env.library('Catz/Calico')    # an XLibraryListSmall on that module (a directory of res/)

Python stands in for: FindResourceA / SizeofResource / LoadResource / LockResource (served from res/, which
tools/extract_resources.py cut out of the same modules), CShlGlobals::LoadAndCheckLibrary (a DLL is a directory
of res/), GlobalAlloc and its family, CreateDIBSection / StretchBlt, sprintf."""
import glob
import os
import struct

from emu import EmuError, _align
from image import ROOT
from pe import PE

RES = os.path.join(ROOT, 'res')
REZ = ('Petz_4', 'Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez')    # +0x4A0 the exe, +0x4A4[] the Rez DLLs in load order
SHL_GLOBALS = 0x00640A40
G_PALETTE = 0x0063ABB8
CREATE_ITABLE = 0x0043A720
LIB_SMALL_CTOR = 0x00406530
LOAD_AND_CHECK_LIBRARY = 'CShlGlobals::LoadAndCheckLibrary'
GET_OLD_ENTRY = 'XDownload::GetOldEntry'
SRC_DC = 0x0063A4BC                     # theirSrcWinGDC, theirDstWinGDC


class LoadEnv:
    def __init__(self, e, pal):
        self.e = e
        self.files = []                       # every resource served: (module, type, name)
        self.modules, self.found = [None], [None]
        self._libs = {}
        self._crt()
        self._win32()
        shl = e.alloc(0x800)
        e.w32(SHL_GLOBALS, shl)
        e.w32(shl + 0x298, 8)                 # screen depth: 8-bit draw ports
        e.w32(shl + 0x4A0, self.module(REZ[0]))
        e.write(shl + 0x4A4, struct.pack('<3I', e.alloc_words([self.module(m) for m in REZ[1:]]), 3, 3))
        self.shl = shl
        e.write(G_PALETTE, b''.join(bytes([b, g, r, 0]) for r, g, b in pal))
        e.call(CREATE_ITABLE)

    # ------------------------------------------------------------------ the C runtime
    def _crt(self):
        """The exe's MSVCIRT imports -> the DLL's code; its MSVCRT imports that tools/emu.py has no handler
        for -> MSVCRT's code; MSVCIRT's own imports the same way."""
        e = self.e
        gd = os.path.join(ROOT, 'game', 'catz4')
        irt, crt = PE(os.path.join(gd, 'MSVCIRT.DLL')), PE(os.path.join(gd, 'MSVCRT.DLL'))
        for pe in (irt, crt):
            e.uc.mem_map(pe.image_base, _align(pe.size_image))
            for s in pe.sections:
                n = min(s.raw_size, s.vsize if s.vsize else s.raw_size)
                if n:
                    e.uc.mem_write(pe.image_base + s.vaddr, pe.data[s.raw_off:s.raw_off + n])
        iexp = {n: va for va, n in irt.exports().items()}
        cexp = {n: va for va, n in crt.exports().items()}
        own = {'??2@YAPAXI@Z': 'malloc', '??3@YAXPAX@Z': 'free'}
        self.new, self.free = e.stub(lambda em, a: em.alloc(a[0]), 1), e.stub(lambda em, a: 0, 1)
        tls, zero = e.alloc(0x400), {}
        kern = {'InitializeCriticalSection': 1, 'DeleteCriticalSection': 1, 'EnterCriticalSection': 1,
                'LeaveCriticalSection': 1, 'GetLastError': 0, 'SetLastError': 1, 'TlsGetValue': 1}
        for n, k in kern.items():
            # machine code (mov eax, value; ret 4k), not a Python stub: every character read enters and leaves a section
            zero[n] = e.alloc_bytes(b'\xb8' + struct.pack('<I', tls if n == 'TlsGetValue' else 0) + b'\xc2' + struct.pack('<H', 4 * k))
        for pe in (irt, crt):
            for iat, (dll, name) in pe.imports().items():
                if own.get(name, name) == 'malloc':
                    va = self.new
                elif own.get(name, name) == 'free':
                    va = self.free
                elif 'MSVCRT' in dll.upper():
                    va = cexp.get(name)
                else:
                    va = zero.get(name)
                if va is None:                               # (a call there stops the run, which names it)
                    va = 0xDEAD0000 + 16 * len(e.unbound)
                    e.unbound[va] = name
                e.w32(iat, va)
        have = {e.slots[s][1] for s in e.handlers}
        from emu import NATIVE
        for iat, (dll, name) in e.img.imports.items():
            up = dll.upper()
            if up.startswith('MSVCIRT') and name in iexp:
                e.w32(iat, iexp[name])
            elif up.startswith('MSVCRT') and name in cexp and name not in have and name not in NATIVE:
                e.w32(iat, cexp[name])

    def imp(self, name, func, nargs, cdecl=False):
        """An import of the exe -> func(args) -> eax."""
        e = self.e
        slot = e.slot_of[name]
        if nargs and not cdecl:
            e.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * nargs))
        e.handlers[slot] = lambda: func(*[e.u32(e.reg('esp') + 4 + 4 * i) for i in range(nargs)])
        for iat, (_d, n) in e.img.imports.items():
            if n == name:
                e.w32(iat, slot)

    # ------------------------------------------------------------------ Win32
    def _win32(self):
        e = self.e
        self.imp('FindResourceA', self._find, 3)
        self.imp('SizeofResource', lambda m, r: len(self.found[r]), 2)
        self.imp('LoadResource', lambda m, r: e.alloc_bytes(self.found[r]), 2)
        self.imp('LockResource', lambda h: h, 1)
        self.imp('FreeResource', lambda h: 0, 1)
        self.imp('GlobalAlloc', lambda f, n: e.alloc(n), 2)
        for n in ('GlobalLock', 'GlobalUnlock', 'GlobalFree', 'GlobalFlags', 'GlobalSize'):
            if n in e.slot_of:
                self.imp(n, (lambda h: h) if n == 'GlobalLock' else (lambda h: 0), 1)
        self.imp('sprintf', self._sprintf, 2, cdecl=True)
        self.bitmaps, self.selected = {}, {}
        self.imp('CreateDIBSection', self._dib, 6)
        self.imp('CreateCompatibleBitmap', lambda dc, w, h: self._bitmap(w, h, (w + 3) & ~3, e.alloc(((w + 3) & ~3) * h)), 3)
        self.imp('SelectObject', self._select, 2)
        self.imp('StretchBlt', self._blt, 11)
        self.imp('DeleteObject', lambda h: 1, 1)
        e.write(e.resolve(SRC_DC), struct.pack('<2I', 0x5DC, 0xDDC))
        self._patch(LOAD_AND_CHECK_LIBRARY, self._load_library, 4)
        self._patch(GET_OLD_ENTRY, lambda em, a: 0, 0)

    def _patch(self, f, func, nargs):
        """A function of the exe that has not run yet -> func(emu, args)."""
        va = self.e.resolve(f)
        self.e.write(va, b'\xe9' + struct.pack('<i', self.e.stub(func, nargs, 'thiscall') - (va + 5)))

    def _load_library(self, em, a):
        name = em.read_cstr(a[0]).decode('latin-1').replace('/', '\\').split('\\')[-1]
        return self.module('Clothes/' + os.path.splitext(name)[0].replace(' ', '_'))

    # ------------------------------------------------------------------ GDI: 8-bit bottom-up bitmaps
    def _bitmap(self, w, h, rb, bits):
        self.bitmaps[0x6000 + len(self.bitmaps)] = (w, h, rb, bits)
        return 0x6000 + len(self.bitmaps) - 1

    def _dib(self, dc, bmi, usage, pbits, sec, off):
        e = self.e
        w, h = e.s32s(bmi + 4, 2)
        assert e.u16(bmi + 14) == 8 and w > 0 and h > 0, (w, h, e.u16(bmi + 14))
        rb = (w + 3) & ~3
        bits = e.alloc(rb * h)
        e.w32(pbits, bits)
        return self._bitmap(w, h, rb, bits)

    def port_bitmap(self, port):
        """An XDrawPort made by the harness -> its +0x9C bitmap."""
        e = self.e
        self.bitmaps[0x5000] = tuple(e.s32s(port + 0x14, 3)) + (e.u32(port + 0x94),)
        e.w32(port + 0x9C, 0x5000)

    def _select(self, dc, h):
        old = self.selected.get(dc, 0x1)
        self.selected[dc] = h
        return old

    def _blt(self, dst, dx, dy, dw, dh, src, sx, sy, sw, sh, rop):
        e = self.e
        if (dw, dh) != (sw, sh) or rop != 0x00CC0020:
            raise EmuError('StretchBlt %r' % ((dw, dh, sw, sh, hex(rop)),))
        W, H, rb, bits = self.bitmaps[self.selected[dst]]
        w, h, srb, sbits = self.bitmaps[self.selected[src]]
        assert 0 <= dx and dx + dw <= W and 0 <= dy and dy + dh <= H, ('dst', dx, dy, dw, dh, W, H)
        assert 0 <= sx and sx + sw <= w and 0 <= sy and sy + sh <= h, ('src', sx, sy, sw, sh, w, h)
        for y in range(dh):
            e.write(bits + (H - 1 - dy - y) * rb + dx, e.read(sbits + (h - 1 - sy - y) * srb + sx, dw))
        return 1

    def _sprintf(self, dst, fmt):
        e = self.e
        esp, k, out, f, i = e.reg('esp'), 0, b'', e.read_cstr(fmt), 0
        while i < len(f):
            if f[i:i + 1] != b'%':
                out += f[i:i + 1]
                i += 1
                continue
            j = i + 1
            while f[j:j + 1] in (b'l', b'0', b'1', b'2', b'3', b'4', b'5', b'6', b'7', b'8', b'9', b'.'):
                j += 1
            a = e.u32(esp + 12 + 4 * k)
            k += 1
            c = f[j:j + 1]
            if c == b's' and j == i + 1:
                out += e.read_cstr(a)
            elif c in (b'd', b'i') and f[i + 1:j].strip(b'l') == b'':
                out += b'%d' % (a - (1 << 32) if a >> 31 else a)
            else:
                raise EmuError('sprintf %r' % f)
            i = j + 1
        e.write(dst, out + b'\0')
        return len(out)

    # ------------------------------------------------------------------ modules and resources
    def module(self, d):
        """The HMODULE of a directory of res/ ('Catz/Calico'): its index."""
        if d not in self.modules:
            self.modules.append(d)
            tab = {}
            for p in glob.glob(os.path.join(glob.escape(os.path.join(RES, d)), '*', '*.*')):
                t, f = os.path.split(p)
                tab[(os.path.basename(t).upper(), os.path.splitext(f)[0].upper())] = p
            if not tab:
                raise EmuError('no module res/%s' % d)
            self._libs[self.modules.index(d)] = tab
        return self.modules.index(d)

    def _find(self, mod, name, typ):
        if mod not in self._libs:
            raise EmuError('FindResourceA: module %#x' % mod)
        key = (self.e.read_cstr(typ).decode().upper(), self.e.read_cstr(name).decode().upper())
        p = self._libs[mod].get(key)
        if p is None:
            return 0
        self.files.append((self.modules[mod],) + key)
        with open(p, 'rb') as f:
            self.found.append(f.read())
        return len(self.found) - 1

    def library(self, d):
        """XLibraryListSmall(HINSTANCE, 0) on the module."""
        lib = self.e.alloc(0x1C)
        self.e.call(LIB_SMALL_CTOR, self.module(d), 0, this=lib)
        return lib

    def cstr(self, s):
        return self.e.alloc_bytes(s.encode('latin-1') + b'\0')
