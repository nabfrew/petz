#!/usr/bin/env python3
"""The Travel Diary's own code under Unicorn against tools/diary.py and faithful/diary.js (tools/emu_tests.py `diary`).

- dialog: TravelDiaryDlgProc 0x00484770 run whole on random files and random commands, with the edits, MessageBox, the
  file box and the menu as stubs; the statics (travelDiary ..) stay from one opening to the next, as in the program.
  Compared after every command: the page numbers, texts, pictures and buttons it sets, the answer it ends with; and
  the file DiaryInfo::StreamOut makes (TravelDiary_Load and StreamIn read it).
- pictures: DrawDiaryBitmap 0x00484400 down to GDI's arguments, on random sizes.
- gdi: diary.py draw_picture against this computer's own CreateDIBitmap / BitBlt / StretchBlt (Windows only)."""
import random
import struct
import sys

import diary as D
from emu import Emu, EmuError

PROC, LOAD, DRAW = 0x00484770, 0x00484310, 0x00484400
G_SHL, G_DLG = 0x00640A40, 0x00640A48
S_DIARY, S_LEFT, S_RIGHT, S_PICKED = 0x006423E0, 0x00641CAC, 0x00641E78, 0x00641D40
TD_VTABLE = 0x0059A7C4
PIC_L, PIC_R = (40, 50, 265, 245), (300, 50, 525, 245)      # the pictures' window rects
NEEDS_REINIT = (0x110, 0, 0)


class EmuDiary:
    def __init__(self):
        e = self.e = Emu()
        self.shl, self.dlg = e.alloc(0x1000), e.alloc(0x1000)
        e.w32(G_SHL, self.shl)
        e.w32(G_DLG, self.dlg)
        e.write(self.dlg + 0x62, b'C:\\Petz\\PetzPix\\\0')
        self.reset()
        w = lambda name, k, fn: self.imp(name, k, fn)   # noqa: E731
        for name, k in (('GetWindowRect', 2), ('ClientToScreen', 2), ('ScreenToClient', 2)):
            w(name, k, lambda a: 1)
        w('GetWindowRect', 2, self.window_rect)
        w('GetDlgItem', 2, lambda a: a[1])
        w('SetFocus', 1, lambda a: 1)
        w('InvalidateRect', 3, lambda a: 1)
        w('EnableWindow', 2, self.enable)
        w('SetDlgItemTextA', 3, self.set_text)
        w('GetDlgItemTextA', 4, self.get_text)
        w('SendMessageA', 4, self.send)
        w('MessageBoxA', 4, self.message_box)
        w('EndDialog', 2, self.end)
        w('PtInRect', 3, lambda a: int(self.on == (1 if e.s32(a[0]) == PIC_L[0] else 2)))
        w('EnableMenuItem', 3, lambda a: self.enabled.append(a[1]) or 0)
        w('TrackPopupMenu', 7, lambda a: 1)
        w('LoadMenuA', 2, lambda a: 0x77)
        w('GetSubMenu', 2, lambda a: 0x78)
        w('DestroyMenu', 1, lambda a: 1)
        w('sprintf', 0, self.sprintf)
        w('strncpy', 0, lambda a: e.write(a[0], e.read(a[1], a[2])) or a[0])
        w('strrchr', 0, self.strrchr)
        w('?read@istream@@QAEAAV1@PADH@Z', 2, self.read)
        w('?write@ostream@@QAEAAV1@PBDH@Z', 2, self.write)
        self.patch('GetPetzString', e.stub(lambda _e, a: e.write(a[1], b'%d|%d\0') or 1, 3))
        self.patch('LoadBitmapWithPalette', e.stub(lambda _e, a: 1, 3))
        self.patch('_GetOpenFileNameA@4', e.stub(self.open_file, 1, 'stdcall'))
        # DrawDiaryBitmap
        self.patch('OpenDIB', e.stub(lambda _e, a: self.dib, 1))
        self.patch('GetDIBHandleForBitmapResource', e.stub(lambda _e, a: self.calls.append(('res', a[1])) or self.res, 3))
        self.patch('BitmapFromDib', e.stub(lambda _e, a: 0x99, 2))
        w('GlobalLock', 1, lambda a: a[0])
        w('GlobalUnlock', 1, lambda a: 1)
        w('GlobalFree', 1, lambda a: 0)
        w('OffsetRect', 3, lambda a: self.move(a[0], (a[1], a[2], a[1], a[2])))
        w('InflateRect', 3, lambda a: self.move(a[0], (-a[1], -a[2], a[1], a[2])))
        for name, k in (('SelectPalette', 3), ('RealizePalette', 1), ('CreateCompatibleDC', 1), ('SelectObject', 2),
                        ('DeleteObject', 1), ('DeleteDC', 1)):
            w(name, k, lambda a: 0x55)
        w('BitBlt', 9, lambda a: self.calls.append(('blt', *self.s(a[1:5]), *self.s(a[6:8]))) or 1)
        w('StretchBlt', 11, lambda a: self.calls.append(('stretch', *self.s(a[1:5]), *self.s(a[6:10]))) or 1)
        self.dib = self.res = 0

    @staticmethod
    def s(v):
        return [struct.unpack('<i', struct.pack('<I', x & 0xFFFFFFFF))[0] for x in v]

    def imp(self, name, nargs, fn):
        e = self.e
        slot = e.slot_of.get(name) or e.slot_of.get('__imp__%s' % name)
        e.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * nargs) if nargs else b'\xc3')
        e.handlers[slot] = lambda: fn([e.u32(e.reg('esp') + 4 + 4 * i) for i in range(nargs or 6)]) or 0

    def patch(self, f, to):
        va = self.e.resolve(f)
        self.e.write(va, b'\xe9' + struct.pack('<i', to - (va + 5)))

    # ---- the program and the window
    def reset(self):
        """A new run of the program."""
        for a in (S_DIARY, S_LEFT, S_RIGHT):
            self.e.w32(a, 0)
        self.e.w8(S_PICKED, 0)
        self.edits, self.on, self.pick, self.yes = {1224: b'', 1226: b''}, 0, None, False
        self.shown, self.enabled, self.calls = {}, [], []
        self.ended = None
        self.again = False

    def move(self, p, d):
        r = self.e.s32s(p, 4)
        self.e.write(p, struct.pack('<4i', *self.s([x + y for x, y in zip(r, d)])))
        return 1

    def window_rect(self, a):
        r = {1223: PIC_L, 1225: PIC_R}.get(a[0], (0, 0, 576, 529))
        self.e.write(a[1], struct.pack('<4i', *r))
        return 1

    def enable(self, a):
        self.shown[a[0]] = bool(a[1])
        return 1

    def set_text(self, a):
        t = self.e.read_cstr(a[2])
        self.shown[a[1]] = t
        if a[1] in self.edits:                     # (a multiline edit sends no EN_CHANGE for WM_SETTEXT)
            self.edits[a[1]] = t
        return 1

    def get_text(self, a):
        t = self.edits[a[1]][:a[3] - 1]
        self.e.write(a[2], t + b'\0')
        return len(t)

    def send(self, a):
        assert tuple(a[1:4]) == NEEDS_REINIT
        self.again = True                          # run when the proc is back: it only invalidates after it
        return 0

    def message_box(self, a):
        self.calls.append(('ask', a[3]))
        return 6 if self.yes else 7

    def end(self, a):
        self.ended = a[1]
        return 1

    def open_file(self, _e, a):
        e = self.e
        self.calls.append(('open', e.read_cstr(e.u32(a[0] + 0x1C)), e.read_cstr(e.u32(a[0] + 0x2C))))
        if self.pick is None:
            return 0
        e.write(e.u32(a[0] + 0x1C), self.pick + b'\0')
        return 1

    def sprintf(self, a):
        e = self.e
        fmt = e.read_cstr(a[1])
        out = fmt % tuple(self.s(a[2:2 + fmt.count(b'%')])) if b'%' in fmt else fmt
        e.write(a[0], out + b'\0')
        return len(out)

    def strrchr(self, a):
        k = self.e.read_cstr(a[0]).rfind(bytes([a[1] & 0xFF]))
        return a[0] + k if k >= 0 else 0

    def read(self, a):
        got = self.data[self.at:self.at + a[1]]
        self.at += len(got)
        if got:
            self.e.write(a[0], got)
        return 1

    def write(self, a):
        self.out += self.e.read(a[0], a[1])
        return 1

    # ---- DoTravelDiary's parts
    def load(self, data):
        td = self.e.alloc(0x14)
        self.e.write(td, struct.pack('<5I', TD_VTABLE, 0, 0, 0, 0))
        self.data, self.at = data, 0
        self.e.call(LOAD, 1, this=td)
        return td

    def save(self, td):
        """0x00485B1A..0x00485B75."""
        e, self.out = self.e, bytearray()
        n = e.s32(td + 4)
        self.out += struct.pack('<i', n)
        p = e.u32(td + 0x10)
        for _ in range(2 * n):
            if p:
                e.call(e.u32(e.u32(p) + 4), 1, this=p)
                p = e.u32(p + 0x1C)
            else:
                self.out += bytes(8)
        return bytes(self.out)

    def msg(self, m, wp=0, lp=0):
        r = self.e.call(PROC, 0x100, m, wp, lp)
        if self.again:
            self.again = False
            self.e.call(PROC, 0x100, *NEEDS_REINIT)
        return r

    def state(self):
        e, s = self.e, self.shown
        pic = [e.read_cstr(p) if p else b'' for p in (e.u32(e.u32(a) + 0x10) for a in (S_LEFT, S_RIGHT))]
        return {'page': s[1227] + b' ' + s[1277], 'texts': [self.edits[1224], self.edits[1226]], 'pictures': pic,
                'prev': s[10000], 'next': s[10001], 'dirty': e.u8(e.u32(S_DIARY) + 0xC)}


def _file(rng):
    n = rng.randint(1, 4)
    out = [struct.pack('<i', n)]
    for k in range(4 * n):
        t = b'' if rng.random() < .3 else bytes(rng.choice(b'abcXYZ \r\n\xe9') for _ in range(rng.randint(1, 12)))
        if k % 2 == 0 and t:
            t = b'C:\\Petz\\PetzPix\\petz%d.bmp' % rng.randint(0, 9)
        out += [struct.pack('<i', len(t)), t]
    return b''.join(out)


COMMANDS = (D.PREV, D.NEXT, D.NEXT, D.INSERT, D.DELETE, D.DELETE, D.INSERT_PAIR, D.DELETE_PAIR, D.DELETE_PAIR, D.ADD_PAIR, D.CHANGE)


def make_case(rng):
    """One run of the program: the file, then openings of random steps [left picked, typed left, typed right, command,
    picture, yes]."""
    ops = []
    for _ in range(rng.randint(1, 3)):
        one = []
        for _ in range(rng.randint(0, 14)):
            typed = [('t%d' % rng.randint(0, 999)) if rng.random() < .3 else None for _ in range(2)]
            one.append([rng.random() < .5, typed, rng.choice(COMMANDS),
                        'C:\\Pics\\p%d.bmp' % rng.randint(0, 99) if rng.random() < .7 else None, False])
        one.append([False, [None if rng.random() < .5 else 'last', None], rng.choice((D.IDOK, D.IDCANCEL)), None, rng.random() < .5])
        ops.append(one)
    return {'file': _file(rng).hex(), 'openings': ops}


class FakeOb:
    """What do_travel_diary wants of the session."""

    def __init__(self, data):
        import types
        self.shl, self.dlg = types.SimpleNamespace(f4D8=0), types.SimpleNamespace(f34=0)
        self.diary_file, self.diary_dlg, self.diary_seq, self.events = data, None, 0, []

    def event(self, *a):
        self.events.append(a)


def run_port(c):
    """The case through diary.py do_travel_diary -> [state after the opening and each command .., the file]."""
    ob, out = FakeOb(bytes.fromhex(c['file'])), []
    for steps in c['openings']:
        g = D.do_travel_diary(ob)
        ui, edits = next(g), None
        for left, typed, cid, pic, yes in steps:
            if ui['init']:
                edits = list(ui['texts'])
                ui['init'] = False
            if cid == D.PREV and not ui['prev'] or cid == D.NEXT and not ui['next']:
                continue                               # a disabled button
            out.append(_view(ui, edits, ob))
            edits = [e if t is None else t for e, t in zip(edits, typed)]
            try:
                ui = g.send({'id': cid, 'texts': list(edits), 'changed': [t is not None for t in typed], 'left': left})
                if ui['kind'] == 'openfile':
                    ui = g.send(pic)
                elif ui['kind'] == 'message':
                    out.append('ask')
                    ui = g.send({'id': 6 if yes else 7})
            except StopIteration:
                pass
        out.append(ob.diary_file.hex())
    return out


def _view(ui, edits, ob):
    a, b, n = ui['page']
    return ['%d|%d %d|%d' % (a, n, b, n), list(edits), ui['pictures'], ui['prev'], ui['next'], ob.diary_dlg.d.dirty]


def run_exe(em, c):
    """... through the original's code; None in place of a state where it reads NULL (OB-621), and the end."""
    em.reset()
    mark = em.e.heap_mark()
    data, out = bytes.fromhex(c['file']), []
    T = D.to_text
    try:
        for steps in c['openings']:
            td = em.load(data)
            em.ended = None
            em.msg(0x110, 0, td)
            for left, typed, cid, pic, yes in steps:
                s = em.state()
                if cid == D.PREV and not s['prev'] or cid == D.NEXT and not s['next']:
                    continue                           # a disabled button
                out.append([T(s['page']), [T(t) for t in s['texts']], [T(t) for t in s['pictures']], s['prev'], s['next'], s['dirty']])
                for k, t in zip((1224, 1226), typed):
                    if t is not None:
                        em.edits[k] = D.to_bytes(t)
                        em.msg(0x111, 0x300 << 16 | k)
                em.on = 1 if left else 2
                if cid not in (D.IDOK, D.IDCANCEL):
                    em.enabled = []
                    em.msg(0x204, 0, 0)
                    assert em.enabled == [D.CHANGE, D.INSERT, D.DELETE]
                else:
                    em.e.w8(S_PICKED, int(left))
                em.pick, em.yes, em.calls = None if pic is None else D.to_bytes(pic), yes, []
                em.msg(0x111, cid)
                if ('ask', 0x2034) in em.calls:
                    out.append('ask')
            assert em.ended is not None
            if em.ended:
                data = em.save(td)
            out.append(data.hex())
    except EmuError as ex:
        assert 'invalid memory access at 0x00000004' in str(ex), ex
        out.append(None)
    finally:
        em.e.heap_release(mark)
    return out


def compare(r, n, run_js=None):
    rng, em, crashes = random.Random(191), EmuDiary(), 0
    cases = [make_case(rng) for _ in range(n)]
    want = []
    for c in cases:
        w = run_exe(em, c)
        if w[-1] is None:
            crashes += 1
            w.pop()
        want.append(w)
    js = run_js([{'kind': 'diary', 'case': c} for c in cases]) if run_js else [None] * n
    for k, (c, w, j) in enumerate(zip(cases, want, js)):
        for side, got in (('py', run_port(c)), ('js', j)):
            if got is None:
                continue
            bad = next((i for i, (x, y) in enumerate(zip(got, w)) if x != y), None)
            r.check(bad is None and len(got) >= len(w), '%s case %d, step %s: %r, original %r' % (side, k, bad, bad is not None and got[bad], bad is not None and w[bad]))
    r.notes.append('%d of %d runs end in the read of NULL+4 (OB-621): compared up to there' % (crashes, n))
    pictures(r, em, rng, n)


def pictures(r, em, rng, n):
    """DrawDiaryBitmap's GDI calls."""
    e = em.e
    hdr = e.alloc(0x40)
    path = e.alloc_bytes(b'C:\\x.bmp\0')
    for _ in range(n):
        w, h = [int(2 ** rng.uniform(0, 11)) if rng.random() < .6 else rng.randint(180, 240) for _ in range(2)]
        e.write(hdr, struct.pack('<IiiHHIIiiII', 40, w, h, 1, 8, 0, 0, 0, 0, 0, 0))
        em.dib, em.calls = hdr, []
        e.call(DRAW, 1, 0x100, 1223, path)
        call = em.calls[-1]
        dst, src = D.picture_plan(w, h)
        x, y, dw, dh = call[1] - PIC_L[0], call[2] - PIC_L[1], call[3], call[4]
        if call[0] == 'blt':                          # GDI leaves out what the picture has not got
            got = ([x, y, min(dw, w - call[5]), min(dh, h - call[6])], [call[5], call[6], min(dw, w - call[5]), min(dh, h - call[6])])
        else:
            got = ([x, y, dw, dh], list(call[5:9]))
        r.check(got == (dst, src), 'picture %dx%d: %r, original %r' % (w, h, (dst, src), call))
    for dib, name, want in ((0, path, 513), (0, e.alloc_bytes(b'\0'), 514)):
        em.dib, em.res, em.calls = dib, hdr, []
        e.call(DRAW, 1, 0x100, 1223, name)
        r.check(em.calls[0] == ('res', want), 'BITMAP %r' % (em.calls[0],))


# ----------------------------------------------------------------------------- this computer's GDI
def make_bmp(rng, w, h, bpp, core=False):
    """A random picture as a BMP file."""
    n = 1 << bpp if bpp <= 8 else 0
    pal = b''.join(bytes(rng.randrange(256) for _ in range(3)) + (b'' if core else b'\0') for _ in range(n))
    stride = (w * bpp + 31 >> 5) * 4
    bits = rng.randbytes(stride * h)
    hd = struct.pack('<I4H', 12, w, h, 1, bpp) if core else struct.pack('<IiiHHIIiiII', 40, w, h, 1, bpp, 0, 0, 0, 0, 0, 0)
    off = 14 + len(hd) + len(pal)
    return struct.pack('<2sIHHI', b'BM', off + len(bits), 0, 0, off) + hd + pal + bits


def gdi(r, n):
    import ctypes as C
    from ctypes import wintypes as W
    u, g = C.WinDLL('user32'), C.WinDLL('gdi32')
    H, I = C.c_void_p, C.c_int                        # noqa: E741
    for f, res, a in ((u.GetDC, H, [H]), (u.ReleaseDC, I, [H, H]), (g.CreateCompatibleDC, H, [H]), (g.CreateCompatibleBitmap, H, [H, I, I]),
                      (g.SelectObject, H, [H, H]), (g.DeleteObject, I, [H]), (g.DeleteDC, I, [H]),
                      (g.StretchBlt, I, [H, I, I, I, I, H, I, I, I, I, W.DWORD]),
                      (g.CreateDIBitmap, H, [H, C.c_char_p, W.DWORD, C.c_char_p, C.c_char_p, W.UINT]),
                      (g.GetDIBits, I, [H, H, W.UINT, W.UINT, C.c_void_p, C.c_void_p, W.UINT])):
        f.restype, f.argtypes = res, a
    scr = u.GetDC(None)
    rng = random.Random(7)
    for k in range(n):
        w, h = [rng.randint(1, 60) if rng.random() < .3 else rng.randint(100, 700) for _ in range(2)]
        bpp = (1, 4, 8, 16, 24, 32)[k % 6]
        bmp = make_bmp(rng, w, h, bpp, bpp in (1, 4, 8, 24) and rng.random() < .3)
        base = 14 + struct.unpack_from('<I', bmp, 14)[0]
        dst, src = D.picture_plan(w, h)
        hb = g.CreateDIBitmap(scr, bmp[14:], 4, bmp[struct.unpack_from('<I', bmp, 10)[0]:], bmp[14:], 0)
        if base == 26:                                 # (CBM_INIT wants a BITMAPINFOHEADER to make the bitmap from)
            hb2 = g.CreateDIBitmap(scr, struct.pack('<IiiHHIIiiII', 40, w, h, 1, bpp, 0, 0, 0, 0, 0, 0), 4,
                                   bmp[struct.unpack_from('<I', bmp, 10)[0]:], bmp[14:], 0)
            hb = hb or hb2
        s, t = g.CreateCompatibleDC(scr), g.CreateCompatibleDC(scr)
        tb = g.CreateCompatibleBitmap(scr, D.ITEM_W, D.ITEM_H)
        o, p = g.SelectObject(s, hb), g.SelectObject(t, tb)
        g.StretchBlt(t, *dst, s, *src, 0xCC0020)
        g.SelectObject(t, p)
        g.SelectObject(s, o)
        info = C.create_string_buffer(struct.pack('<IiiHHIIiiII', 40, D.ITEM_W, -D.ITEM_H, 1, 32, 0, 0, 0, 0, 0, 0) + bytes(1024))
        buf = C.create_string_buffer(D.ITEM_W * D.ITEM_H * 4)
        g.GetDIBits(scr, tb, 0, D.ITEM_H, buf, info, 0)
        for x in (hb, tb):
            g.DeleteObject(x)
        for x in (s, t):
            g.DeleteDC(x)
        raw, bad = buf.raw, None
        for y, line in enumerate(D.draw_picture(D.read_dib(bmp))):
            for x, c in enumerate(line):
                q = 4 * (y * D.ITEM_W + x)
                if c is not None and c != (raw[q + 2], raw[q + 1], raw[q]):
                    bad = bad or (x, y, c, (raw[q + 2], raw[q + 1], raw[q]))
        r.check(bad is None, '%dx%d, %d bits: %r' % (w, h, bpp, bad))
    u.ReleaseDC(None, scr)


def main(argv):
    from emu_tests import Result, run_js
    n = int(argv[0]) if argv else 200
    ok = True
    r = Result('diary')
    compare(r, n, run_js)
    ok &= r.report()
    if sys.platform == 'win32':
        r = Result('diary gdi')
        gdi(r, 60)
        ok &= r.report()
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
