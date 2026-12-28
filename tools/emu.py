#!/usr/bin/env python3
"""Run functions of the original `Petz 4.exe` under the Unicorn CPU emulator.

Used by tools/emu_tests.py for differential tests (original code vs. the Python/JS port).
See docs/reverse-engineering/emulation.md.  The game itself is never started: single functions are called with
crafted arguments and memory, and return to a sentinel address.

    from emu import Emu
    e = Emu()
    e.init_math()                       # by label (labels*.csv) or VA
    cos0 = e.s32(0x0064127C + 4 * 128)
    v = e.alloc_words([100, 0, 0])           # XTVector3<long>
    e.call(0x0042B7B0, v, 64, 0, 0, 0)       # cdecl XBallz::sRotatePoint
    e.call(0x0043C8A0, crb, this=port)       # __thiscall: this in ECX, callee pops

Memory map:
    0x00400000  the PE image (headers + sections at their RVAs, bss zeroed).  The image base is
                the preferred one, so no relocation is applied.
    0x10000000  heap (bump allocator: malloc/calloc/new; free is a no-op)
    0x7E000000  stack (1 MiB, ESP starts near the top)
    0x7F000000  import traps: one 16-byte slot per IAT entry; the IAT is patched to point at them
    0x7F100000  sentinel return address (+ helper code), 0x7F200000 TEB (FS base)

Imports:
    - Python handlers (integer-only CRT/Win32 functions): a code hook on the slot runs the handler,
      which sets EAX; the slot itself holds `ret` (cdecl) or `ret 4*n` (stdcall).
    - Native x87 stubs (_ftol, floor, _CIasin, _CIacos): hand-assembled machine code in the slot,
      so they work on the emulated FPU stack exactly like MSVCRT's (fistp with RC=chop, frndint
      with RC=down, fpatan).
    - Anything else raises EmuError naming the import when it is reached.

x87: Unicorn resets the FPU control word to 0x037F (64-bit precision).  A Win32 process starts
at 0x027F (53-bit precision, all exceptions masked) and MSVCRT keeps it, so `Emu()` sets FPCW =
0x027F before every call (`fpcw=` to change).  Unicorn (QEMU 5.0 softfloat) computes fsin, fcos,
fptan and fpatan through the host's double libm, not with real x87 microcode: see docs.
"""
import csv
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
from unicorn import Uc, UcError, UC_ARCH_X86, UC_MODE_32, UC_HOOK_CODE, UC_HOOK_MEM_INVALID  # noqa: E402
from unicorn import x86_const as X  # noqa: E402
if HERE not in sys.path:
    sys.path.insert(0, HERE)

from image import Image, ROOT, EXE  # noqa: E402

PAGE = 0x1000
HEAP_BASE, HEAP_SIZE = 0x10000000, 0x04000000
STACK_BASE, STACK_SIZE = 0x7E000000, 0x00100000
TRAP_BASE, TRAP_SLOT = 0x7F000000, 16
SENTINEL_PAGE = 0x7F100000
SENTINEL = SENTINEL_PAGE                    # return address of every top-level call
RET_DOUBLE = SENTINEL_PAGE + 0x10           # fstp qword [SCRATCH]; then falls to SENTINEL2
SENTINEL2 = SENTINEL_PAGE + 0x20
SCRATCH = SENTINEL_PAGE + 0x800
TEB = 0x7F200000


class EmuError(Exception):
    pass


def _align(n, a=PAGE):
    return (n + a - 1) & ~(a - 1)


# ----------------------------------------------------------------------------- native stubs
# Hand-assembled; tools/emu_tests.py checks them (self-test) before the real tests.
NATIVE = {
    # MSVCRT _ftol: ST0 -> EDX:EAX, truncating (RC = chop), pops ST0.
    '_ftol': bytes.fromhex(
        '55'            # push ebp
        '8bec'          # mov ebp, esp
        '83c4f4'        # add esp, -12
        'd97dfe'        # fnstcw [ebp-2]
        '668b45fe'      # mov ax, [ebp-2]
        '80cc0c'        # or ah, 0x0C
        '668945fc'      # mov [ebp-4], ax
        'd96dfc'        # fldcw [ebp-4]
        'df7df4'        # fistp qword [ebp-12]
        'd96dfe'        # fldcw [ebp-2]
        '8b45f4'        # mov eax, [ebp-12]
        '8b55f8'        # mov edx, [ebp-8]
        'c9'            # leave
        'c3'),          # ret
    # double floor(double): RC = down, frndint.
    'floor': bytes.fromhex(
        'dd442404'      # fld qword [esp+4]
        '83ec04'        # sub esp, 4
        'd93c24'        # fnstcw [esp]
        '668b0424'      # mov ax, [esp]
        '6625fff3'      # and ax, 0xF3FF
        '660d0004'      # or ax, 0x0400
        '6689442402'    # mov [esp+2], ax
        'd96c2402'      # fldcw [esp+2]
        'd9fc'          # frndint
        'd92c24'        # fldcw [esp]
        '83c404'        # add esp, 4
        'c3'),          # ret
    # _CIasin: ST0 = asin(ST0) = atan2(x, sqrt(1 - x*x))
    '_CIasin': bytes.fromhex('d9c0' 'd8c8' 'd9e8' 'dee1' 'd9fa' 'd9f3' 'c3'),
    # _CIacos: ST0 = acos(ST0) = atan2(sqrt(1 - x*x), x)
    '_CIacos': bytes.fromhex('d9c0' 'd8c8' 'd9e8' 'dee1' 'd9fa' 'd9c9' 'd9f3' 'c3'),
}


class Emu:
    def __init__(self, exe=EXE, fpcw=0x027F, seed=1, trace_imports=False, static_init=True):
        self.img = Image(exe)
        self.pe = self.img.pe
        self.fpcw = fpcw
        self.holdrand = seed & 0xFFFFFFFF     # MSVCRT per-thread rand state (_getptd()->_holdrand)
        self.rand_calls = 0
        self.trace_imports = trace_imports
        self.unbound = {}                     # address -> an import of a mapped DLL that nothing answers
        self.import_log = []
        self.uc = uc = Uc(UC_ARCH_X86, UC_MODE_32)
        self._map_image()
        uc.mem_map(HEAP_BASE, HEAP_SIZE)
        self.heap_ptr = HEAP_BASE + 0x10
        uc.mem_map(STACK_BASE, STACK_SIZE)
        uc.mem_map(SENTINEL_PAGE, PAGE)
        # RET_DOUBLE: fstp qword [SCRATCH]  (DD 1D imm32)
        uc.mem_write(RET_DOUBLE, b'\xdd\x1d' + struct.pack('<I', SCRATCH))
        uc.mem_write(RET_DOUBLE + 6, b'\xe9' + struct.pack('<i', SENTINEL2 - (RET_DOUBLE + 11)))
        uc.mem_map(TEB, PAGE)
        self._setup_fs()
        self.handlers = {}
        self._install_imports()
        self.error = None
        uc.hook_add(UC_HOOK_CODE, self._trap_hook, begin=TRAP_BASE, end=TRAP_BASE + self.trap_size - 1)
        uc.hook_add(UC_HOOK_MEM_INVALID, self._mem_invalid)
        self.uc.reg_write(X.UC_X86_REG_ESP, STACK_BASE + STACK_SIZE - 0x100)
        self.static_inits = (0, 0)
        if static_init:
            self.static_inits = self.run_static_inits()

    # ------------------------------------------------------------------ setup
    def _map_image(self):
        pe, uc = self.pe, self.uc
        base = pe.image_base
        uc.mem_map(base, _align(pe.size_image))
        hdr = pe.sections[0].raw_off if pe.sections else 0x400
        uc.mem_write(base, pe.data[:hdr])
        for s in pe.sections:
            n = min(s.raw_size, s.vsize if s.vsize else s.raw_size)
            if n:
                uc.mem_write(base + s.vaddr, pe.data[s.raw_off:s.raw_off + n])
        self.image_lo, self.image_hi = base, base + _align(pe.size_image)

    def _setup_fs(self):
        """Flat 32-bit GDT with an FS descriptor whose base is the fake TEB (SEH frames use
        fs:[0]).  TEB+0 = -1 (end of SEH chain), TEB+0x18 = self."""
        uc = self.uc
        gdt = TEB + 0x800

        def desc(base, limit, access, flags):
            return struct.pack('<HHBBBB', limit & 0xFFFF, base & 0xFFFF, (base >> 16) & 0xFF, access,
                               ((limit >> 16) & 0xF) | (flags << 4), (base >> 24) & 0xFF)
        entries = [b'\0' * 8,
                   desc(0, 0xFFFFF, 0x9B, 0xC),          # 1: code
                   desc(0, 0xFFFFF, 0x93, 0xC),          # 2: data
                   desc(TEB, 0xFFF, 0x93, 0x4)]          # 3: FS
        uc.mem_write(gdt, b''.join(entries))
        uc.reg_write(X.UC_X86_REG_GDTR, (0, gdt, len(entries) * 8 - 1, 0))
        for r in (X.UC_X86_REG_DS, X.UC_X86_REG_ES, X.UC_X86_REG_SS, X.UC_X86_REG_GS):
            uc.reg_write(r, 2 << 3)            # 32-bit data segment (SS: B=1, 32-bit pushes)
        uc.reg_write(X.UC_X86_REG_FS, 3 << 3)
        uc.mem_write(TEB, struct.pack('<I', 0xFFFFFFFF))
        uc.mem_write(TEB + 0x18, struct.pack('<I', TEB))

    def _install_imports(self):
        imps = sorted(self.img.imports.items())
        self.trap_size = _align(len(imps) * TRAP_SLOT)
        self.uc.mem_map(TRAP_BASE, self.trap_size)
        self.slots = {}           # slot va -> (dll, name)
        self.slot_of = {}         # name -> slot va
        py = self._py_handlers()
        for k, (iat, (dll, name)) in enumerate(imps):
            slot = TRAP_BASE + k * TRAP_SLOT
            self.slots[slot] = (dll, name)
            self.slot_of.setdefault(name, slot)
            if name in NATIVE:
                code = NATIVE[name]
                if len(code) > TRAP_SLOT:          # long stubs live in the sentinel page
                    where = SENTINEL_PAGE + 0x100 + 0x40 * list(NATIVE).index(name)
                    self.uc.mem_write(where, code)
                    rel = where - (slot + 5)
                    code = b'\xe9' + struct.pack('<i', rel)
                self.uc.mem_write(slot, code)
            else:
                spec = py.get(name)
                nargs = spec[1] if spec else 0
                self.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * nargs) if nargs else b'\xc3')
                if spec:
                    self.handlers[slot] = spec[0]
            self.uc.mem_write(iat, struct.pack('<I', slot))

    def _py_handlers(self):
        """name -> (handler(args_reader) -> eax, stdcall arg count (0 = cdecl))."""
        def a(i):
            return self.u32(self.reg('esp') + 4 + 4 * i)

        def rand():
            self.rand_calls += 1
            self.holdrand = (self.holdrand * 214013 + 2531011) & 0xFFFFFFFF
            return (self.holdrand >> 16) & 0x7FFF

        def srand():
            self.holdrand = a(0)
            return 0

        def malloc():
            return self.alloc(a(0))

        def calloc():
            return self.alloc(a(0) * a(1))

        def free():
            return 0

        def memmove():
            d, s, n = a(0), a(1), a(2)
            if n:
                self.write(d, self.read(s, n))
            return d

        def timeGetTime():
            return self.time_ms

        def cstr(va, limit=1 << 20):
            out = bytearray()
            while len(out) < limit:
                b = self.read(va + len(out), 256)
                k = b.find(0)
                if k >= 0:
                    out += b[:k]
                    return bytes(out)
                out += b
            raise EmuError('unterminated string at 0x%08X' % va)

        def ctype(pred):
            def h():
                c = s32a(0)
                return 1 if 0 <= c < 256 and pred(c) else 0     # "C" locale, non-zero = true
            return h

        def s32a(i):
            v = a(i)
            return v - (1 << 32) if v & 0x80000000 else v

        def atoi():
            # MSVCRT atoi: skip isspace, optional sign, decimal digits, int32 wrap
            t = cstr(a(0))
            i = 0
            while i < len(t) and t[i] in b' \t\n\v\f\r':
                i += 1
            neg = False
            if i < len(t) and t[i] in b'+-':
                neg = t[i] == 0x2D
                i += 1
            v = 0
            while i < len(t) and 0x30 <= t[i] <= 0x39:
                v = (v * 10 + t[i] - 0x30) & 0xFFFFFFFF
                i += 1
            return (-v) & 0xFFFFFFFF if neg else v

        def strchr():
            p, c = a(0), a(1) & 0xFF
            t = cstr(p)
            if c == 0:
                return p + len(t)
            k = t.find(bytes([c]))
            return p + k if k >= 0 else 0

        def strlen():
            return len(cstr(a(0)))

        def strncmp():
            x, y, n = cstr(a(0)), cstr(a(1)), a(2)
            x, y = x[:n], y[:n]
            return 0 if x == y else (-1 if x < y else 1)

        def tolower():
            c = s32a(0)
            return c + 32 if 0x41 <= c <= 0x5A else c

        def toupper():
            c = s32a(0)
            return c - 32 if 0x61 <= c <= 0x7A else c

        def memset():
            d, c, n = a(0), a(1), a(2)
            self.write(d, bytes([c & 0xFF]) * n)
            return d

        def nothing():
            return 0

        def first_arg():
            return a(0)
        self.time_ms = 0
        return {
            'rand': (rand, 0), 'srand': (srand, 0),
            'malloc': (malloc, 0), 'calloc': (calloc, 0), 'free': (free, 0),
            'memmove': (memmove, 0), 'memcpy': (memmove, 0), 'memset': (memset, 0),
            'strlen': (strlen, 0), 'strchr': (strchr, 0), 'strncmp': (strncmp, 0), 'atoi': (atoi, 0),
            'atol': (atoi, 0),
            'isspace': (ctype(lambda c: c in (9, 10, 11, 12, 13, 32)), 0),
            'isdigit': (ctype(lambda c: 0x30 <= c <= 0x39), 0),
            'isalnum': (ctype(lambda c: 0x30 <= c <= 0x39 or 0x41 <= (c & ~0x20) <= 0x5A), 0),
            'tolower': (tolower, 0), 'toupper': (toupper, 0),
            'sprintf': (nothing, 0),
            'InitStackTraceLibrary': (nothing, 0),     # verbassert.dll, 220 static inits jmp here
            '_onexit': (first_arg, 0), '__dllonexit': (first_arg, 0),   # atexit: never run
            'timeGetTime': (timeGetTime, 0),
            'OutputDebugStringA': (nothing, 1),
        }

    # ------------------------------------------------------------------ hooks
    def _trap_hook(self, uc, addr, size, _):
        if addr not in self.slots:
            return                          # inside a native stub
        dll, name = self.slots[addr]
        h = self.handlers.get(addr)
        if self.trace_imports:
            self.import_log.append(name)
        if h is None:
            if name in NATIVE:
                return
            self.error = EmuError('unimplemented import %s!%s (called from 0x%08X)'
                                  % (dll, name, self.u32(self.reg('esp'))))
            uc.emu_stop()
            return
        try:
            self.reg('eax', h() & 0xFFFFFFFF)
        except Exception as ex:             # noqa: BLE001 (re-raised after emu_stop)
            self.error = ex
            uc.emu_stop()

    def _mem_invalid(self, uc, access, addr, size, value, _):
        self.error = EmuError('invalid memory access at 0x%08X (size %d) eip=0x%08X %s'
                              % (addr, size, self.reg('eip'), self.unbound.get(addr, '')))
        return False

    # ------------------------------------------------------------------ registers / memory
    REGS = {n: getattr(X, 'UC_X86_REG_' + n.upper()) for n in
            ('eax', 'ebx', 'ecx', 'edx', 'esi', 'edi', 'ebp', 'esp', 'eip', 'fpcw', 'fpsw')}

    def reg(self, name, value=None):
        r = self.REGS[name]
        if value is None:
            return self.uc.reg_read(r)
        self.uc.reg_write(r, value)

    def read(self, va, n):
        return bytes(self.uc.mem_read(va, n))

    def write(self, va, data):
        self.uc.mem_write(va, bytes(data))

    def u8(self, va):
        return self.read(va, 1)[0]

    def s8(self, va):
        return struct.unpack('<b', self.read(va, 1))[0]

    def u16(self, va):
        return struct.unpack('<H', self.read(va, 2))[0]

    def s16(self, va):
        return struct.unpack('<h', self.read(va, 2))[0]

    def u32(self, va):
        return struct.unpack('<I', self.read(va, 4))[0]

    def s32(self, va):
        return struct.unpack('<i', self.read(va, 4))[0]

    def read_cstr(self, va, limit=1 << 20):
        out = bytearray()
        while len(out) < limit:
            b = self.read(va + len(out), 64)
            k = b.find(0)
            if k >= 0:
                return bytes(out + b[:k])
            out += b
        raise EmuError('unterminated string at 0x%08X' % va)

    def f64(self, va):
        return struct.unpack('<d', self.read(va, 8))[0]

    def w8(self, va, v):
        self.write(va, struct.pack('<B', v & 0xFF))

    def w16(self, va, v):
        self.write(va, struct.pack('<H', v & 0xFFFF))

    def w32(self, va, v):
        self.write(va, struct.pack('<I', v & 0xFFFFFFFF))

    def wf64(self, va, v):
        self.write(va, struct.pack('<d', v))

    def s32s(self, va, n):
        return list(struct.unpack('<%di' % n, self.read(va, 4 * n)))

    def s16s(self, va, n):
        return list(struct.unpack('<%dh' % n, self.read(va, 2 * n)))

    def alloc(self, n, align=16, fill=0):
        """Bump allocator on the emulated heap (zeroed unless fill is given)."""
        p = (self.heap_ptr + align - 1) & ~(align - 1)
        n = max(int(n), 1)
        if p + n > HEAP_BASE + HEAP_SIZE:
            raise EmuError('emulated heap exhausted')
        self.heap_ptr = p + n
        if fill:
            self.write(p, bytes([fill & 0xFF]) * n)
        return p

    def alloc_bytes(self, data, align=16):
        p = self.alloc(len(data), align)
        self.write(p, data)
        return p

    def alloc_words(self, vals):
        return self.alloc_bytes(struct.pack('<%dI' % len(vals), *[v & 0xFFFFFFFF for v in vals]))

    def heap_mark(self):
        return self.heap_ptr

    def heap_release(self, mark):
        """Drop every allocation made after heap_mark() (memory is not cleared)."""
        self.heap_ptr = mark

    # ------------------------------------------------------------------ names
    def resolve(self, f):
        if isinstance(f, int):
            return f
        if f in self.img.by_name:
            return self.img.by_name[f][0]
        return self.img.resolve(f)

    def stub(self, func, nargs=0, conv='cdecl'):
        """A callable address (for fake vtables / callbacks): runs func(emu, args) -> eax.
        conv 'thiscall'/'stdcall' pop nargs*4 bytes; 'cdecl' pops nothing."""
        if not hasattr(self, '_stub_next'):
            self._stub_next = SENTINEL_PAGE + 0x400
        addr = self._stub_next
        self._stub_next += 8
        if self._stub_next > SENTINEL_PAGE + 0x800:
            raise EmuError('too many stubs')
        pop = 4 * nargs if conv in ('thiscall', 'stdcall') else 0
        self.uc.mem_write(addr, b'\xc2' + struct.pack('<H', pop) if pop else b'\xc3')

        def h(uc, a, size, _):
            try:
                esp = self.reg('esp')
                args = [self.u32(esp + 4 + 4 * i) for i in range(nargs)]
                self.reg('eax', func(self, args) & 0xFFFFFFFF)
            except Exception as ex:          # noqa: BLE001
                self.error = ex
                uc.emu_stop()
        self.uc.hook_add(UC_HOOK_CODE, h, begin=addr, end=addr)
        return addr

    # ------------------------------------------------------------------ calls
    # The instruction limit of a call.  Counting makes Unicorn call back at every instruction: 0 (a time limit
    # instead) is several times faster for long runs (tools/emu_family.py)
    max_insns, timeout_us = 200_000_000, 120_000_000

    def call(self, func, *args, this=None, ret_double=False, max_insns=None):
        """Call func (VA or label) with int args (pushed right to left) and optional `this`
        (ECX, for __thiscall).  Arguments given as ('d', x) are pushed as an 8-byte double.
        Returns EAX (unsigned), or the ST0 double if ret_double.  Callee-cleanup is
        irrelevant: ESP is reset on every call.  max_insns 0: not counted (several times faster), stopped
        after 5 minutes."""
        va = self.resolve(func)
        esp = STACK_BASE + STACK_SIZE - 0x1000
        words = []
        for x in args:
            if isinstance(x, tuple) and x[0] == 'd':
                lo, hi = struct.unpack('<II', struct.pack('<d', x[1]))
                words += [lo, hi]
            else:
                words.append(int(x) & 0xFFFFFFFF)
        ret = RET_DOUBLE if ret_double else SENTINEL
        stack = struct.pack('<I', ret) + b''.join(struct.pack('<I', w) for w in words)
        esp -= len(stack)
        self.write(esp, stack)
        self.reg('esp', esp)
        self.reg('ebp', 0)
        self.reg('ecx', 0 if this is None else this)
        self.uc.reg_write(X.UC_X86_REG_FPCW, self.fpcw)
        self.error = None
        until = SENTINEL2 if ret_double else SENTINEL
        max_insns = self.max_insns if max_insns is None else max_insns
        try:
            self.uc.emu_start(va, until, timeout=0 if max_insns else self.timeout_us, count=max_insns)
        except UcError as ex:
            if self.error is None:
                self.error = EmuError('%s at eip=0x%08X (%s)' % (ex, self.reg('eip'),
                                                                 self.img.func_name(self.reg('eip'))))
        if self.error is not None:
            err, self.error = self.error, None
            raise err
        if self.reg('eip') != until:
            raise EmuError('stopped at 0x%08X before returning (limit %d instructions?)'
                           % (self.reg('eip'), max_insns))
        if ret_double:
            return self.f64(SCRATCH)
        return self.reg('eax')

    # C/C++ initializer tables walked by the CRT startup (sub_00585248 -> _initterm):
    INITTERM = ((0x00618C3C, 0x00618C40), (0x00617000, 0x00618C38))

    def run_static_inits(self, pure_only=False):
        """Run the CRT static initializers (the _initterm tables), in table order, as the CRT
        startup does: constant copies such as g_MathPi 0x0046C440 and g_TwoPi 0x0043CB50, and
        static constructors such as Vertex4List::s_vinfo_init 0x0043D330.  atexit registrations
        are accepted and never run.  An initializer that reaches an unimplemented import is
        abandoned at that point (counted as skipped).  pure_only: run only straight-line ones
        (no call/jmp before the first ret).  Returns (ran, skipped)."""
        from capstone import Cs, CS_ARCH_X86, CS_MODE_32
        cs = Cs(CS_ARCH_X86, CS_MODE_32)
        ran = skipped = 0
        for lo, hi in self.INITTERM:
            for a in range(lo, hi, 4):
                f = self.u32(a)
                if not f or not self.img.is_code(f):
                    continue
                pure = False
                code = self.read(f, 0x200)
                for ins in cs.disasm(code, f):
                    m = ins.mnemonic
                    if m == 'ret':
                        pure = True
                        break
                    if m.startswith('j') or m.startswith('call') or m.startswith('loop') or m == 'int3':
                        break
                if pure or not pure_only:
                    try:
                        self.call(f, max_insns=100000)
                        ran += 1
                    except EmuError:
                        skipped += 1
                else:
                    skipped += 1
        return ran, skipped

    def init_math(self, time_ms=0):
        """InitMath 0x0046BAB0: srand(timeGetTime()/17) and the sin/cos tables (timeGetTime()
        returns time_ms).  Needs g_MathPi 0x00641690, set by the static initializer 0x0046C440
        (run again here in case static_init was off)."""
        self.time_ms = time_ms
        self.call(0x0046C440)
        self.call(0x0046BAB0)

    def call_s(self, *a, **kw):
        """call() with the result as a signed int32."""
        v = self.call(*a, **kw)
        return v - (1 << 32) if v & 0x80000000 else v


def main(argv):
    """Smoke test: python tools/emu.py  -> runs InitMath and prints a few table entries."""
    e = Emu()
    e.init_math()
    cos = e.s32s(0x0064127C, 257)
    sin = e.s32s(0x00640E78, 257)
    print('static initializers: %d run, %d abandoned' % e.static_inits)
    print('InitMath ok: cos[0..4] =', cos[:5], ' sin[64..68] =', sin[64:69],
          ' rand calls:', e.rand_calls)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
