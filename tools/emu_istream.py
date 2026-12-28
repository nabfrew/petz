#!/usr/bin/env python3
"""The game's own MSVCIRT.DLL / MSVCRT.DLL istream number readers under Unicorn, for tools/emu_tests.py `istream`.

  istream::operator>>(double&) 0x780A44C0 -> getdouble 0x780A4D46 -> MSVCRT strtod 0x78015DA4
  istream::operator>>(int&)    0x780A51FF -> getint               -> MSVCRT strtol 0x78011353

IoEmu maps both DLLs at their preferred bases (no relocation), binds MSVCIRT's imports to MSVCRT's
code, and calls the real `istrstream(char *)` constructor and extractors.  Only malloc / new / free
and the KERNEL32 calls they reach are Python stubs.

run_ops(text, ops) -> [[value, pos, state], ...]: ops 'd' (>> double, target preset to 99.0) and
'i' (>> int, target preset to 77); pos = gptr - text, state = ios::state (1 eof, 2 fail, 4 bad).
The bytes sputbackc overwrites (OB-150) are restored after each op, as the port's PORT note says;
`overwritten` then holds {offset: byte the original stored}.
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
from emu import Emu, EmuError, PAGE, STACK_BASE, STACK_SIZE, _align  # noqa: E402
from image import ROOT  # noqa: E402
from pe import PE  # noqa: E402

IRT = os.path.join(ROOT, 'game', 'catz4', 'MSVCIRT.DLL')
CRT = os.path.join(ROOT, 'game', 'catz4', 'MSVCRT.DLL')
ISTRSTREAM_CTOR = 0x780A7519                # istrstream::istrstream(char *), hidden most-derived flag
GET_DOUBLE_OP, GET_INT_OP = 0x780A44C0, 0x780A51FF
MARK_D, MARK_I = 99.0, 77


class IoEmu(Emu):
    def __init__(self):
        super().__init__(static_init=False)
        self.irt, self.crt = PE(IRT), PE(CRT)
        for pe in (self.irt, self.crt):
            self._map_pe(pe)
        crt_exp = {n: va for va, n in self.crt.exports().items()}
        self._dummy = {}
        for iat, (dll, name) in self.irt.imports().items():
            if name in ('??2@YAPAXI@Z', 'malloc'):
                va = self.stub(lambda e, a: e.alloc(a[0]), 1)
            elif name in ('??3@YAXPAX@Z', 'free'):
                va = self.stub(lambda e, a: 0, 1)
            elif dll.lower().startswith('kernel32'):
                va = self._kernel(name)
            else:
                va = crt_exp[name]
            self.w32(iat, va)
        self.tls = self.alloc(0x400)         # MSVCRT's _tiddata (errno on a strtod / strtol overflow)
        for iat, (dll, name) in self.crt.imports().items():
            self.w32(iat, self._kernel(name))
        self.text_buf = self.alloc(4096)
        self.out = self.alloc(16)
        self.obj = self.alloc(0x100)
        self.mark = self.heap_mark()
        self.overwritten = {}

    def _map_pe(self, pe):
        base = pe.image_base
        self.uc.mem_map(base, _align(pe.size_image, PAGE))
        for s in pe.sections:
            n = min(s.raw_size, s.vsize if s.vsize else s.raw_size)
            if n:
                self.uc.mem_write(base + s.vaddr, pe.data[s.raw_off:s.raw_off + n])

    KERNEL = {'InitializeCriticalSection': 1, 'DeleteCriticalSection': 1, 'EnterCriticalSection': 1,
              'LeaveCriticalSection': 1, 'GetLastError': 0, 'SetLastError': 1, 'TlsGetValue': 1}

    def _kernel(self, name):
        """Stub address for a KERNEL32 function; one that is not in KERNEL stops the run by name."""
        key = name if name in self.KERNEL else None
        if key is None:
            return 0xDEAD0000                # never reached: a call there raises invalid memory
        if key not in self._dummy:
            f = (lambda e, a: e.tls) if name == 'TlsGetValue' else (lambda e, a: 0)
            self._dummy[key] = self.stub(f, self.KERNEL[name], 'stdcall')
        return self._dummy[key]

    def run_ops(self, text, ops, stack_fill=0):
        raw = text.encode('latin-1')
        self.heap_release(self.mark)
        self.write(self.text_buf, raw + b'\0')
        self.write(self.obj, b'\0' * 0x100)
        self.call(ISTRSTREAM_CTOR, self.text_buf, 1, this=self.obj)
        ios = self.obj + self.u32(self.u32(self.obj) + 4)       # the virtual base
        sb = self.u32(ios + 4)
        res = []
        self.overwritten = {}
        for op in ops:
            # what the stale byte of OB-150 is made of: the stack below the call
            self.write(STACK_BASE + STACK_SIZE - 0x2000, bytes([stack_fill]) * 0x1000)
            if op == 'd':
                self.wf64(self.out, MARK_D)
                self.call(GET_DOUBLE_OP, self.out, this=self.obj)
                v = self.f64(self.out)
            else:
                self.w32(self.out, MARK_I)
                self.call(GET_INT_OP, self.out, this=self.obj)
                v = self.s32(self.out)
            now = self.read(self.text_buf, len(raw))
            for k in range(len(raw)):
                if now[k] != raw[k]:
                    self.overwritten[k] = now[k]
            self.write(self.text_buf, raw)
            g = self.u32(sb + 0x28)
            res.append([v, g - self.text_buf if g else 0, self.u32(ios + 8)])
        return res


def py_ops(text, ops):
    from lnz import IStream
    st = IStream(text)
    out = []
    for op in ops:
        v = st.read_double(MARK_D) if op == 'd' else st.read_int(MARK_I)
        out.append([v, st.pos, st.state])
    return out


def same(a, b):
    """Bit-exact: values as doubles (so -0.0 != 0.0), positions and states."""
    return len(a) == len(b) and all(
        struct.pack('<d', x[0]) == struct.pack('<d', y[0]) and x[1:] == y[1:] for x, y in zip(a, b))


def shipped_tokens():
    """Every number-like token of all the game's LNZ / CLZ text under res/, each as the token alone and as the rest
    of its line from the token on (what a reader standing there sees): (files, tokens, sorted texts)."""
    import re
    files, n, out = 0, 0, set()
    for d, _, fs in os.walk(os.path.join(ROOT, 'res')):
        for f in fs:
            if not f.lower().endswith('.lnz') and os.path.basename(d) != 'CLZ':
                continue
            files += 1
            with open(os.path.join(d, f), 'rb') as fh:
                text = fh.read().decode('latin-1')
            for ln in re.split(r'[\r\n]+', text):
                for m in re.finditer(r'(?:(?<=[\s,:])|^)[+-]?\.?[0-9]\S*', ln):
                    n += 1
                    out.add(m.group(0))
                    out.add(ln[m.start():])
    return files, n, sorted(out)


# tests/lnz_istream.test.mjs's cases: [text, ops]; `python tools/emu_istream.py --cases` prints them with the
# original's results
CASES = [(t, 'd') for t in (
    '1.5', '-2', '.3', '5.', '-', '.', '-.', 'e5', '1e', '1e+', '1e+5x', '1.2.3', '+-1', '1e5e6', '  7 8', '0.25,0.5', '1E-2',
    'abc', '-.e5', '3e,4', '1e++5', '', '  ', '-0', '1234567890123456789012345678901', '111111111111111111111111111e',
    '27934835143175743', '5013.6E19', '9007199254740993', '1e400', '-1e400', '-1e-310', '4.9e-324')]
CASES += [(t, 'i') for t in ('-', '0x', '-0', '08', '010', '0x1F', '-0x10', 'x', '99999999999', '1234567890123456')]
CASES += [('1.5,2', 'dd'), ('1e,2', 'did'), ('7 -', 'iid'), ('3 4.5 6', 'idi')]


if __name__ == '__main__':
    em = IoEmu()
    if '--cases' in sys.argv:
        import json
        print(',\n'.join('  ' + json.dumps([t, ops, [[struct.pack('>d', v).hex(), p, st] for v, p, st in em.run_ops(t, ops)]])
                         for t, ops in CASES))
        sys.exit()
    for t in sys.argv[1:] or ['1.5', '-', '1e,2', '1e+', '08']:
        print(repr(t), em.run_ops(t, 'dd', 0x5A), {k: hex(v) for k, v in em.overwritten.items()}, py_ops(t, 'dd'))
