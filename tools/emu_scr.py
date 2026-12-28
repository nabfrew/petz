"""scr of tools/emu_tests.py: Petz 4.scr's own code under Unicorn against tools/exeareas.py (docs/reverse-engineering/notes/playpen.md).

The window procedure of the program (0x004060AF, scrnsave.lib's, and 0x00401000 behind it) gets the messages Windows
would send: WM_CREATE (how it starts), WM_ERASEBKGND, WM_PAINT, WM_TIMER, the pointer, keys, buttons; the "no pet
adopted" dialog's and the options dialog's procedures 0x00402636 and 0x0040275C theirs.  Windows itself (registry, files,
GDI with nothing but the sizes, windows) is a handful of Python functions; the C runtime is linked into the program and
runs as it is but for the files, time() and sprintf.  The cases are tools/gen_exeareas_fixtures.py's, which the JS port has
as fixtures.

    python tools/emu_scr.py [--n CASES] [--seed0 N] [-v]"""
import os
import random
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import emu  # noqa: E402
import exeareas as X  # noqa: E402
import gen_exeareas_fixtures as G  # noqa: E402
from image import ROOT  # noqa: E402
from pe import PE  # noqa: E402

SCR = os.path.join(ROOT, 'game', 'catz4', 'Petz 4.scr')
EXE = os.path.join(ROOT, 'game', 'catz4', 'Petz 4.exe')
WNDPROC, NAG_PROC, OPTIONS_PROC = 0x004060AF, 0x00402636, 0x0040275C
SHL, SSV, REG_KEY, STATE, PICTURE, RECT = 0x00419FD0, 0x00419FD4, 0x00418E30, 0x00416830, 0x00414318, 0x00416800
HWND, HPETZ, HNAG, HDLG = 0x100, 0x200, 0x300, 0x400
CREATE, SIZE, PAINT, CLOSE, ERASE, KEYDOWN, INITDIALOG, COMMAND, TIMER, MOVE, LBUTTON = \
    1, 5, 15, 16, 20, 0x100, 0x110, 0x111, 0x113, 0x200, 0x201
WNDS = (HWND, HPETZ, HNAG, HDLG)


def bitmaps(path, ids):
    pe = PE(path)
    out = {}
    for r in pe.resources():
        if str(r[0]) in ('2', 'BITMAP') and r[1] in ids:
            out[r[1]] = pe.resource_data(r)
    return out


class Scr:
    def __init__(self):
        self.e = e = emu.Emu(exe=SCR, static_init=False)
        self.image = bytes(e.read(0x00414000, 0x9000))
        self.res = {1: bitmaps(SCR, (503, 2040)), 2: bitmaps(EXE, (501, 502))}
        self._imports()
        for va, f in ((0x0040686A, lambda: self.now), (0x00406E30, self._sprintf), (0x004072AD, self._fopen),
                      (0x0040757F, self._fread), (0x004071FF, lambda: 0), (0x004077CF, self._fseek), (0x00407C69, lambda: 0), (0x00407888, lambda: self.pos),
                      (0x0040B7F9, lambda: e.alloc(self.a(0)))):
            self._patch(va, f)

    # -- Windows and the C runtime's files
    def a(self, i):
        return self.e.u32(self.e.reg('esp') + 4 + 4 * i)

    def s(self, i):
        v = self.a(i)
        return v - (1 << 32) if v & 0x80000000 else v

    def text(self, i):
        return self.e.read_cstr(self.a(i)).decode('latin-1')

    def _patch(self, va, f):
        """A function of the program (cdecl) answered by f."""
        def hit(uc, a, n, _):
            try:
                self.e.reg('eax', f() & 0xFFFFFFFF)
            except Exception as ex:                      # noqa: BLE001 (Emu.call raises it)
                self.e.error = ex
                uc.emu_stop()
        self.e.write(va, b'\xc3')
        self.e.uc.hook_add(emu.UC_HOOK_CODE, hit, begin=va, end=va)

    def imp(self, name, nargs, f):
        e = self.e
        slot = e.slot_of.get(name)
        if slot is None:
            return
        e.handlers[slot] = (lambda: f) if isinstance(f, int) else f
        e.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * nargs) if nargs else b'\xc3')

    def _imports(self):
        e, a, imp = self.e, self.a, self.imp
        for name, n, r in (('TlsSetValue', 2, 1), ('GetLastError', 0, 0), ('SetLastError', 1, 0), ('EnterCriticalSection', 1, 0),
                           ('LeaveCriticalSection', 1, 0), ('InitializeCriticalSection', 1, 0), ('HeapFree', 3, 1), ('Sleep', 1, 0),
                           ('GetModuleHandleA', 1, 0), ('SetCursor', 1, 0), ('LoadCursorA', 2, 1), ('GetDC', 1, 0x500), ('ReleaseDC', 2, 1),
                           ('DeleteDC', 1, 1), ('CreateICA', 4, 0x501), ('SelectPalette', 3, 0), ('RealizePalette', 1, 0), ('DeleteObject', 1, 1),
                           ('CreateCompatibleDC', 1, 0x502), ('SelectObject', 2, 0), ('SetTextColor', 2, 0), ('SetBkMode', 2, 0),
                           ('SetStretchBltMode', 2, 0), ('GetStockObject', 1, 0x503), ('RegCloseKey', 1, 0), ('GetCommandLineA', 0, 0),
                           ('SetTimer', 4, 77), ('KillTimer', 2, 1), ('RedrawWindow', 4, 1), ('SetWindowPos', 7, 1), ('SetForegroundWindow', 1, 1),
                           ('GetForegroundWindow', 0, HPETZ), ('GetWindow', 2, HPETZ), ('SendMessageA', 4, 1), ('PostQuitMessage', 1, 0),
                           ('GlobalUnlock', 1, 1), ('GlobalFree', 1, 0), ('FreeResource', 1, 0), ('FreeLibrary', 1, 1), ('LoadLibraryExA', 3, 2),
                           ('GetCurrentDirectoryA', 2, 1), ('SetCurrentDirectoryA', 1, 1), ('BeginPaint', 2, 0), ('EndPaint', 2, 1),
                           ('SetScrollRange', 5, 1), ('SetScrollPos', 4, 1), ('EnableScrollBar', 3, 1), ('SetScrollInfo', 4, 1), ('DestroyMenu', 1, 1),
                           ('SystemParametersInfoA', 4, 1), ('GetSystemPaletteEntries', 4, 0), ('GetSystemPaletteUse', 1, 1)):
            imp(name, n, r)
        same = lambda: a(0)                              # noqa: E731
        for name in ('GlobalHandle', 'GlobalLock', 'LockResource'):
            imp(name, 1, same)
        imp('IsWindow', 1, lambda: int(a(0) in WNDS))
        imp('GlobalReAlloc', 3, lambda: e.alloc_bytes(bytes(e.read(a(0), 40)) + bytes(max(0, a(1) - 40))))
        imp('GlobalAlloc', 2, lambda: e.alloc(a(1)))
        imp('HeapAlloc', 3, lambda: e.alloc(a(2)))
        imp('timeGetTime', 0, lambda: e.time_ms)
        imp('GetTickCount', 0, lambda: e.time_ms)
        imp('TlsGetValue', 1, lambda: self.ptd)
        imp('GetDeviceCaps', 2, lambda: {8: self.win[0], 10: self.win[1], 12: 24}.get(a(1), 0))
        imp('GetCommandLineA', 0, lambda: self.cmd)

        def put(p, *v):
            e.write(p, struct.pack('<%di' % len(v), *v))
            return 1
        imp('GetCursorPos', 1, lambda: put(a(0), *self.at))
        imp('GetClientRect', 2, lambda: put(a(1), 0, 0, *(self.nag_size if a(0) == HNAG else self.win)))

        def offset():
            r = e.s32s(a(0), 4)
            return put(a(0), r[0] + self.s(1), r[1] + self.s(2), r[2] + self.s(1), r[3] + self.s(2))
        imp('OffsetRect', 3, offset)

        def query():                                     # RegQueryValueExA(key, name, reserved, type, data, size)
            v = self.reg.get(self.text(1))
            if v is None:
                return 2
            b = v.encode('latin-1') + b'\0' if isinstance(v, str) else struct.pack('<i', v)
            n = min(len(b), e.u32(a(5)))
            e.write(a(4), b[:n])
            return 0

        def store():                                     # RegSetValueExA(key, name, 0, type, data, size)
            self.reg[self.text(1)] = int.from_bytes(e.read(a(4), a(5)), 'little', signed=a(5) == 4)
            return 0

        def opened(at):
            def f():
                desk = a(0) == 0x80000001                # HKEY_CURRENT_USER: the password's key
                e.w32(a(at), 0x601)
                return 2 if desk and not self.password else 0
            return f
        imp('RegOpenKeyExA', 5, opened(4))
        imp('RegCreateKeyExA', 9, opened(7))
        imp('RegQueryValueExA', 6, query)
        imp('RegSetValueExA', 6, store)

        # the *.bmp of PetzPix: FindNextFile in the order of the names
        def found(p):
            if self.next_file >= len(self.files):
                return False
            e.write(p, bytes(44) + self.files[self.next_file].encode('latin-1') + b'\0')
            self.next_file += 1
            return True

        def first():
            self.next_file = 0
            assert self.text(0).endswith('\\PetzPix\\*.bmp')
            return 0x700 if found(a(1)) else 0xFFFFFFFF
        imp('FindFirstFileA', 2, first)
        imp('FindNextFileA', 2, lambda: int(found(a(1))))
        imp('FindClose', 1, 1)

        # resources: a handle is the address of the DIB; the same id in both modules' LoadResource
        def find():
            m, k = a(0) if a(0) == 2 else 1, a(1) & 0xFFFF
            if k not in self.res[m]:
                return 0
            if k != 2040:
                self.shown, self.blits = ('res', m, k), []
            return self.res_at[m, k]
        imp('FindResourceA', 3, find)
        imp('LoadResource', 2, lambda: a(1))
        imp('SizeofResource', 2, 40)

        def dib():                                       # CreateDIBitmap(dc, header, ...)
            w, h = struct.unpack('<2i', e.read(a(1) + 4, 8))
            self.sizes.append((w, h))
            return 0x10000 + len(self.sizes) - 1

        def info():
            w, h = self.sizes[a(0) - 0x10000]
            e.write(a(2), struct.pack('<6I', 0, w, h, w, 1, 0))
            return 24
        imp('CreateDIBitmap', 6, dib)
        imp('GetObjectA', 3, info)
        imp('CreateCompatibleBitmap', 3, 0x504)
        imp('BitBlt', 9, lambda: self.blits.append([self.s(i) for i in range(5)]) or 1)
        imp('StretchBlt', 11, lambda: self.blits.append([self.s(i) for i in range(5)]) or 1)

        def fill():
            self.fills.append((a(0), e.s32s(a(1), 4)))
            return 1
        imp('FillRect', 3, fill)

        def words():
            self.words = [self.string, e.s32s(a(3), 4)]
            return 1
        imp('DrawTextA', 5, words)

        def load_string():
            self.string = a(1)
            e.write(a(2), b'text\0')
            return 4
        imp('LoadStringA', 4, load_string)

        # the windows
        def post():
            self.posts.append(tuple(a(i) for i in range(4)))
            return 1
        imp('PostMessageA', 4, post)

        def dialog():
            self.nags += 1
            assert a(1) & 0xFFFF == 10067 and a(3) == NAG_PROC
            return 1
        imp('DialogBoxParamA', 5, dialog)

        def default():                                   # DefWindowProcA
            if a(1) == CLOSE:
                self.gone = True
            return 0
        imp('DefWindowProcA', 4, default)

        def destroy():
            self.gone = True
            return 1
        imp('DestroyWindow', 1, destroy)

        def windows():                                   # EnumWindows: the running game's
            e.w32(a(1), HPETZ)
            return 0
        imp('EnumWindows', 2, windows)

        def moved():
            if a(0) == HNAG:
                self.nag_at = (self.s(2), self.s(3))
            return 1
        imp('SetWindowPos', 7, moved)
        imp('EndDialog', 2, lambda: 1)

        # DIALOG 2003's items
        imp('GetDlgItem', 2, lambda: a(1))
        imp('EnableWindow', 2, lambda: self.items.__setitem__(('on', a(0)), a(1)) or 1)
        imp('SetDlgItemInt', 4, lambda: self.items.__setitem__(a(1), self.s(2)) or 1)
        imp('GetDlgItemInt', 4, lambda: self.items[a(1)])
        imp('CheckDlgButton', 3, lambda: self.items.__setitem__(a(1), a(2)) or 1)

        def item_text():
            e.write(a(2), b'Showcase,Slide Show,RANDOM\0')
            return 1
        imp('GetDlgItemTextA', 4, item_text)

        def item_message():
            k, m = a(1), a(2)
            if m == 0x143:                               # CB_ADDSTRING
                self.items.setdefault('modes', []).append(self.text(4))
            elif m == 0x14E:                             # CB_SETCURSEL
                self.items[k] = a(3)
            elif m == 0x147:                             # CB_GETCURSEL
                return self.items[k]
            return 0
        imp('SendDlgItemMessageA', 5, item_message)

        def send():
            if a(1) == 0xF0:                             # BM_GETCHECK
                return self.items[a(0)]
            if a(0) == HDLG and a(1) == COMMAND:
                self.posts.append(tuple(a(i) for i in range(4)))
            return 1
        imp('SendMessageA', 4, send)

    def _sprintf(self):
        e, k = self.e, [2]

        def one(m):
            v = self.a(k[0])
            k[0] += 1
            return e.read_cstr(v).decode('latin-1') if m[1] == 's' else '%X' % v if m[1] == 'X' else str(v)
        t = re.sub(r'%[0-9]*([sdX])', one, self.text(1))
        e.write(self.a(0), t.encode('latin-1') + b'\0')
        return len(t)

    def _fopen(self):
        n = self.text(0)
        base = n.split('\\')[-1]
        if '\\Wallpaper\\' in n:
            self.wall = base
            return 0                                     # (the program's own BITMAP 2040 then)
        self.shown, self.blits = ('file', base), []
        if base not in self.pix:
            return 0
        self.pos = 0
        return 0x800

    def _fread(self):
        d, n = self.pix[self.shown[1]], self.a(1) * self.a(2)
        b = d[self.pos:self.pos + n]
        self.pos += len(b)
        self.e.write(self.a(0), b)
        return len(b) // max(1, self.a(1))

    def _fseek(self):
        self.pos = self.s(1) + {0: 0, 1: self.pos, 2: len(self.pix[self.shown[1]])}[self.a(2)]
        return 0

    # -- a run of the program
    def start(self, now, reg, pix, win, password, cmd='"C:\\Petz 4.scr" /s', at=(300, 200)):
        e = self.e
        e.heap_release(emu.HEAP_BASE + 0x10)
        e.write(0x00414000, self.image)
        e.write(emu.HEAP_BASE, bytes(1 << 20))
        self.ptd = e.alloc(0x100)
        self.res_at = {(m, k): e.alloc_bytes(b[:40] + bytes(16)) for m, q in self.res.items() for k, b in q.items()}
        self.cmd = e.alloc_bytes(cmd.encode() + b'\0')
        e.write(REG_KEY, b'Software\\Petz 4\0')
        self.now, self.reg, self.pix, self.win, self.password = now, dict(reg), pix, win, password
        if password:
            self.reg.update(ScreenSaveUsePassword=1, ScreenSave_Data='abc')
        self.files = sorted(n for n in pix if n.lower().endswith('.bmp'))
        self.at, self.nag_size, self.nag_at = at, (299, 200), None
        self.posts, self.nags, self.gone, self.items, self.words, self.shown, self.wall = [], 0, False, {}, None, None, None
        self.blits, self.fills, self.sizes = [], [], []

    def send(self, msg, w=0, lp=0):
        """The window's message -> 0x00401E59's picture, if it painted one."""
        self.blits, self.fills, self.words, self.shown, self.wall = [], [], None, None, None
        self.e.call(WNDPROC, HWND, msg, w, lp)
        return self.painted()

    def close(self):
        """The messages the program sent itself."""
        while self.posts and not self.gone:
            h, m, w, lp = self.posts.pop(0)
            if h == HWND:
                self.e.call(WNDPROC, h, m, w, lp)

    def painted(self):
        if self.shown is None:
            return None
        a, b = self.e.u32(0x004167C4), self.e.u32(0x004167F0)
        out = {'wallpaper': self.wall, 'picture': None, 'rect': None, 'border': 0, 'text': self.words,
               'scale': [a, b] if self.e.u8(0x00416845) else None}
        if not self.blits:
            return out
        n = self.shown[1] if self.shown[0] == 'file' else 'default'
        r = self.e.s32s(RECT, 4)
        x, y, w, h = self.blits[-1][1:]
        b = r[0] - x
        assert [x + b, y + b, x + w - b, y + h - b] == r, (self.blits[-1], r)
        return dict(out, picture=n, rect=r, border=b)


_S = []


def run_case(c):
    """A case of the fixtures played by the program -> the differences."""
    if not _S:
        _S.append(Scr())
    s, bad = _S[0], []
    e = s.e
    pix = {n: G.bmp(n) for n in c['pix']}
    s.start(c['now'], c['reg'], pix, c['win'], c['password'])
    s.send(CREATE)
    s.send(SIZE)
    mode = e.u32(STATE)
    posted = [p for p in s.posts if p[:2] == (HPETZ, 0x857)]
    nag = e.s32(0x00414320) == -1 and mode == 1
    st = {'gone': ['Screen Saver'] if posted else [], 'show': mode == 1, 'nag': nag, 'fA': posted[0][2] - 0x84A50000 if posted else 0}
    if st != c['start']:
        return [('start', st, c['start'])]
    s.posts = []
    if st['show']:
        first, drawn = True, None
        s.held = [(HWND, KEYDOWN, 0x10, 0)] if nag else []       # (a dialog answered before the first picture)
        for i, (op, want) in enumerate(zip(c['ops'], c['out'])):
            if op[0] == 'draw':
                e.time_ms = op[1]
                if drawn is not None:                    # painted by the space key already, and nothing now
                    got, drawn = drawn, None
                    if s.send(TIMER, 1000):
                        bad.append(('painted twice', op))
                else:
                    got = s.send(ERASE if first else TIMER, 1000)
                if first:                                # the paint that follows shows the same one, then the dialog
                    s.send(PAINT)
                    first = False
                    if nag and s.nags != 1 or not nag and s.nags:
                        bad.append(('dialogs', s.nags, nag))
                    s.held, s.posts = s.posts, []
                    if nag:
                        e.call(NAG_PROC, HNAG, INITDIALOG, 0, 0)
                        s.nag_ms = op[1]
                place = None
                if nag and op[1] - s.nag_ms >= 10000:
                    s.nag_ms = op[1]
                    e.call(NAG_PROC, HNAG, TIMER, 0x3E9, 0)
                    place = list(s.nag_at)
                got = [got, place]
            elif nag:                                    # (its owner is disabled; an answer: the program's own key)
                if op[0] == 'nag':
                    s.posts = s.held
                    s.close()
                got = s.gone
            else:
                if op[0] == 'move':
                    s.at = tuple(op[1:3])
                got = s.send(*{'move': (MOVE,), 'key': (KEYDOWN, op[1]), 'button': (LBUTTON,)}.get(op[0], (0,)))
                s.close()
                if first and op[:2] == ['key', 0x20]:    # (before the first paint: the draw that follows is a new one)
                    return bad
                drawn, got = got, s.gone
            if repr(plain(got)) != repr(plain(want)):
                bad.append(('op %d %s' % (i, op), plain(got), plain(want)))
                return bad
            if s.gone:
                break
        r = e.call(0x00406848)
        if r != c['rand']:
            bad.append(('rand', r, c['rand']))
    return bad + options(s, c)


def options(s, c):
    """DIALOG 2003: what it shows, and what is stored after the answer."""
    s.start(c['now'], c['reg'], {}, c['win'], False, '"C:\\Petz 4.scr" /c')
    e, it = s.e, s.items

    def tell(msg, w=0, lp=0):
        e.call(OPTIONS_PROC, HDLG, msg, w, lp)
        while s.posts:
            h, m, w, lp = s.posts.pop(0)
            if h == HDLG:
                e.call(OPTIONS_PROC, h, m, w, lp)
    tell(INITDIALOG)
    ask = {'kind': 'dialog', 'id': 2003, 'modes': it.pop('modes'), 'mode': it[3128], 'seconds': it[3123], 'sound': bool(it[3125]),
           'wallpaper': bool(it[3124])}
    bad = [] if ask == c['ask'] else [('ask', ask, c['ask'])]
    a = c['answer']
    if a and a['id'] == 1:
        it[3128] = max(0, min(2, a['mode']))             # (a list with three rows)
        tell(COMMAND, 3128)
        it[3123] = a['seconds']
        tell(COMMAND, 3123)
        it[3125], it[3124] = int(a['sound']), int(a['wallpaper'])
        tell(COMMAND, 1)
    else:
        tell(COMMAND, 2)
    got = {k: s.reg.get(k) for k in c['saved']}
    if got != c['saved']:
        bad.append(('saved', got, c['saved']))
    return bad


def plain(x):
    import json
    return json.loads(json.dumps(x, sort_keys=True))


def scr(args, Result, run_js):
    """tools/emu_tests.py scr: --n cases, one at least."""
    r = Result('scr')
    rng = random.Random(int(os.environ.get('SEED', 4)))
    shows = 0
    for i in range(max(1, args.n)):
        c = G.case(rng)
        bad = run_case(c)
        shows += c['start']['show']
        r.check(not bad, 'case %d: %s' % (i, str(bad[:2])[:900]))
    r.notes.append('%d slide shows' % shows)
    return r


TESTS = {'scr': scr}


if __name__ == '__main__':
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument('--n', type=int, default=400)
    ap.add_argument('--seed0', type=int, default=4)
    ap.add_argument('-v', action='store_true')
    a = ap.parse_args()
    rng, wrong = random.Random(a.seed0), 0
    for i in range(a.n):
        c = G.case(rng)
        bad = run_case(c)
        wrong += bool(bad)
        if bad and wrong < 12:
            print('case', i, c['reg'], c['pix'], c['win'])
            for x in bad[:3]:
                print('    ', ' | '.join(str(y)[:330] for y in x))
    print('%d cases, %d differ' % (a.n, wrong))
    sys.exit(bool(wrong))
