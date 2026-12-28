#!/usr/bin/env python3
"""The Travel Diary (Petz menu, WM_COMMAND 20034): DIALOG 191 and "<exe>\\Travel Diary.dat".

Twin: faithful/diary.js.  Findings: docs/reverse-engineering/notes/diary.md, docs/reverse-engineering/shell.md 8.4.

  DoTravelDiary 0x00485910                    do_travel_diary
  TravelDiaryDlgProc 0x00484770               DiaryDlg (its statics: ob.diary_dlg)
  TravelDiary_Load 0x00484310, DiaryInfo::StreamIn 0x00533170 / StreamOut 0x00533130   parse_diary, diary_bytes
  TravelDiary_PickPicture 0x004844E0          pick_picture
  DrawDiaryBitmap 0x00484400, PaintDIBToDlgItemHANDLE 0x00489CB0      picture_plan, draw_picture
  OpenDIB 0x00411450                          read_dib

  diary.py FILE        prints a "Travel Diary.dat"
  diary.py --selftest
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

DIARY_FILE = 'Travel Diary.dat'
MENU_POPUP = 20081
CHANGE, INSERT, DELETE, INSERT_PAIR, DELETE_PAIR, ADD_PAIR = range(20082, 20088)
IDOK, IDCANCEL, IDHELP, PREV, NEXT = 1, 2, 9, 10000, 10001
ASK_SAVE, ASK_CAPTION = 7175, 5560            # 0x1C07, 0x15B8, which the exe has not got: no title [ORIG-BUG OB-624]
PAGE_OF = 7008
MAX_PAIRS = 100000
MAX_TEXT = 0x7FFF - 1                         # GetDlgItemTextA(.., 0x7FFF)
NO_PICTURE, NOT_FOUND = 514, 513              # BITMAP 0x202: no picture chosen; 0x201: its file is not there
ITEM_W, ITEM_H = 225, 195                     # 1223 / 1225: 150 x 120 dialog units (MS Sans Serif 8)

# the system's ANSI code page (1252); the five bytes without a character stay control characters
CP1252 = [bytes([i]).decode('cp1252') if i not in (0x81, 0x8D, 0x8F, 0x90, 0x9D) else chr(i) for i in range(256)]
_BYTE = {c: i for i, c in enumerate(CP1252)}


def to_text(b):
    return ''.join(CP1252[c] for c in b)


def to_bytes(s):
    return bytes(_BYTE.get(c, 0x3F) for c in s)


# ----------------------------------------------------------------------------- the file
class Page:
    """DiaryInfo (0x24 bytes): a TextInfo itself, +4 / +8 the comment; +0xC a second TextInfo, the
    picture's path; +0x18 / +0x1C prev / next (here: the list); +0x20 the picture was changed, +0x21 the edit
    was.  Neither flag is ever cleared."""

    def __init__(self, picture='', comment=''):
        self.picture, self.comment, self.f20, self.f21 = picture, comment, 0, 0


class TravelDiary:
    """+4 pairs, +8 the pair shown, +0xC dirty, +0x10 the first page (here: the list `pages`, which may be
    longer or shorter than 2 * pairs)."""

    def __init__(self, pairs, pages):
        self.pairs, self.cur, self.dirty, self.pages = pairs, 0, 0, pages


def empty_diary():
    return TravelDiary(1, [Page(), Page()])


def parse_diary(data):
    """int32 pairs, then 2 * pairs pages, each two strings of int32 length + bytes without a NUL: the PICTURE's
    path first, then the COMMENT.  No file (None): one empty pair.  An empty file or no pairs: the original's
    first WM_INITDIALOG reads NULL+0x1C; PORT: as no file.  [ORIG-BUG OB-620]  A file cut short reads empty
    strings from there.  PORT: more pairs than MAX_PAIRS: no diary."""
    if not data or len(data) < 4 or not 1 <= struct.unpack_from('<i', data, 0)[0] <= MAX_PAIRS:
        return empty_diary()
    n, at = struct.unpack_from('<i', data, 0)[0], 4
    pages = []

    def string():
        nonlocal at
        if at + 4 > len(data):
            at = len(data)
            return ''
        k = struct.unpack_from('<i', data, at)[0]
        at += 4
        if k <= 0:
            return ''
        s = data[at:at + k]
        at += k
        return to_text(s.split(b'\0')[0])         # (every reader stops at the NUL)
    for _ in range(2 * n):
        pic = string()
        pages.append(Page(pic, string()))
    return TravelDiary(n, pages)


def diary_bytes(d):
    """DoTravelDiary's writing: pairs, then exactly 2 * pairs pages from the first on; two zero lengths for each
    page the list has not got."""
    out = [struct.pack('<i', d.pairs)]
    for k in range(2 * d.pairs):
        p = d.pages[k] if k < len(d.pages) else Page()
        for s in (p.picture, p.comment):
            b = to_bytes(s)
            out += [struct.pack('<i', len(b)), b]
    return b''.join(out)


# ----------------------------------------------------------------------------- the dialog
class DiaryDlg:
    """TravelDiaryDlgProc's statics: travelDiary 0x006423E0, leftSide 0x00641CAC, rightSide 0x00641E78,
    leftPicked 0x00641D40.  They live as long as the program.  travelDiary is only set while it is NULL
    (0x004849D0..0x004849F7) and nothing clears it."""

    def __init__(self, diary):
        self.d, self.left, self.right, self.left_picked = diary, None, None, False

    def init(self):
        """WM_INITDIALOG, also sent by hand after every command that changes the pages."""
        d = self.d
        k = 2 * d.cur
        self.left = d.pages[k]
        if k + 1 >= len(d.pages):                 # only DELETE_PAIR gets here (the original reads NULL+4)
            d.pages.append(Page())
        self.right = d.pages[k + 1]

    def view(self):
        """What WM_INITDIALOG and WM_PAINT show: `page` Page %d of %d on the left, on the right."""
        d = self.d
        return {'page': [2 * d.cur + 1, 2 * d.cur + 2, 2 * d.pairs],
                'texts': [self.left.comment, self.right.comment],
                'pictures': [self.left.picture, self.right.picture],
                'prev': d.cur > 0, 'next': d.cur + 1 < d.pairs}

    def commit(self, texts, dirty=False):
        """The edits' texts into the pages whose edit was changed (once: ever since, +0x21)."""
        for p, s in zip((self.left, self.right), texts):
            if p.f21:
                p.comment = s[:MAX_TEXT]
                if dirty:
                    self.d.dirty = 1

    def _turn(self, texts, step):
        self.commit(texts, True)
        if self.left.f20 or self.right.f20:
            self.d.dirty = 1
        self.d.cur += step

    def next(self, texts):
        self._turn(texts, 1)
        if len(self.d.pages) < 2 * self.d.cur + 2:
            self.d.pages.append(Page())
        self.init()

    def prev(self, texts):
        self._turn(texts, -1)
        self.init()

    def _recount(self):
        self.d.pairs = (len(self.d.pages) - 1) // 2 + 1

    def insert_page(self, texts):
        """A blank page before the one clicked: everything from there moves on by one side."""
        d = self.d
        self.commit(texts)
        d.pages.insert(2 * d.cur + (0 if self.left_picked else 1), Page())
        self._recount()
        d.dirty = 1
        self.init()

    def delete_page(self, texts):
        """The page clicked goes, everything after it moves back by one side; the very last page is only
        emptied.  Pairs may be left with an odd number of pages: the missing one is made when it is shown."""
        d = self.d
        self.commit(texts)
        k = 2 * d.cur + (0 if self.left_picked else 1)
        if k + 1 >= len(d.pages):
            d.pages[k].comment = d.pages[k].picture = ''
        else:
            del d.pages[k]
            if self.left_picked and k + 1 >= len(d.pages):
                d.pages.append(Page())
        self._recount()
        d.dirty = 1
        self.init()

    def insert_pair(self, texts):
        """Two blank pages before the pair shown."""
        d = self.d
        self.commit(texts)
        d.pages[2 * d.cur:2 * d.cur] = [Page(), Page()]
        d.pairs += 1
        d.dirty = 1
        self.init()

    def delete_pair(self):
        """The two pages shown; the edits are not read.  The only pair is emptied.  The first of two pairs with
        three pages in all: the original does not make the missing page here (it does in the middle of the diary,
        0x0048572D) and reads NULL+4 in the WM_INITDIALOG that follows; PORT: the page is made (init).
        [ORIG-BUG OB-621]"""
        d = self.d
        if d.pairs == 1:
            for p in (self.left, self.right):
                p.comment = p.picture = ''
        else:
            if d.cur and d.cur + 1 == d.pairs:
                del d.pages[2 * d.cur:]           # (what is behind the last pair, ADD_PAIR's third page, too)
                d.cur -= 1
            else:
                del d.pages[2 * d.cur:2 * d.cur + 2]
            d.pairs -= 1
        d.dirty = 1
        self.init()

    def add_pair(self, texts):
        """2 or 3 blank pages at the end: k = the pages after the first; (k & 1) | 2, so 3 when their number is
        EVEN, where 2 were enough, and 2 when it is odd, where it takes 3 (0x00485875).  The pages over are
        neither counted nor saved, but the next INSERT counts them in.  [ORIG-BUG OB-622]"""
        d = self.d
        self.commit(texts)
        d.pages += [Page() for _ in range((len(d.pages) - 1) & 1 | 2)]
        d.pairs += 1
        d.dirty = 1
        self.init()

    def command(self, cid, texts):
        """WM_COMMAND of a button or of the popup menu that only changes the pages -> True when taken."""
        fn = {PREV: self.prev, NEXT: self.next, INSERT: self.insert_page, DELETE: self.delete_page,
              INSERT_PAIR: self.insert_pair, ADD_PAIR: self.add_pair}.get(cid)
        if cid == DELETE_PAIR:
            self.delete_pair()
        elif fn is None:
            return False
        else:
            fn(texts)
        return True


def popup_menu(on_picture):
    """WM_RBUTTONDOWN: MENU 20081 fresh from the resource (the first three grayed there), enabled with the
    pointer on one of the pictures (0x00484D9C..): -> as faithful/dialogs.js menu() takes it."""
    import shellmenu as SM
    items = SM.load_menu(MENU_POPUP)[0]['sub']
    if on_picture:
        for i in (CHANGE, INSERT, DELETE):
            SM.find_item(items, i)['flags'] &= ~3
    return SM.ui_items(items)


# ----------------------------------------------------------------------------- the session
def do_travel_diary(ob):
    """DoTravelDiary 0x00485910, a generator.

    ob.diary_file: the file's bytes or None; ob.diary_dlg: the DlgProc's statics, None at the start of the program.
    The dialog yields {'kind': 'dialog', 'id': 191, 'seq', 'init', .. view(), 'menus'} and stays up until it is
    answered with OK, or with Cancel and no question; `init` False: only the pictures are new, the edits keep
    their text.  An answer: {'id': a button or menu item, 'texts': [left, right] as they stand in the edits,
    'changed': [bool, bool] (EN_CHANGE came for it), 'left': the right click was on the left picture}.

    Opened again in the same run of the game, the dialog shows and edits the diary of the FIRST opening (also
    what a Cancel threw away, at the page where it was, still dirty), but OK writes the one just read from the
    file: nothing changed after the first opening is ever saved.  [ORIG-BUG OB-623]"""
    if ob.shl.f4D8:
        return
    ob.shl.f4D8 += 1
    this = parse_diary(ob.diary_file)
    if ob.diary_dlg is None:
        ob.diary_dlg = DiaryDlg(this)
    dlg = ob.diary_dlg
    ob.dlg.f34 += 1
    ob.diary_seq += 1
    dlg.init()
    init, save = True, False
    while True:
        ans = yield {'kind': 'dialog', 'id': 191, 'seq': ob.diary_seq, 'init': init, **dlg.view(),
                     'menus': [popup_menu(False), popup_menu(True)], 'asks': bool(dlg.d.dirty)}
        ans = ans or {'id': IDCANCEL}
        cid, texts = ans['id'], ans.get('texts', ['', ''])
        for p, c in zip((dlg.left, dlg.right), ans.get('changed', (False, False))):
            if c:
                p.f21 = 1
        if 'left' in ans:
            dlg.left_picked = bool(ans['left'])
        init = False
        if cid == IDOK:
            dlg.commit(texts)
            save = True
            break
        if cid == IDCANCEL:                       # and WM_CLOSE; not dirty: what is new on the page shown is not asked about
            if dlg.d.dirty:
                import shellmenu as SM
                r = yield {'kind': 'message', 'caption': SM._s(ASK_CAPTION), 'text': SM._s(ASK_SAVE).replace('\\n', '\n'),
                           'yesno': True, 'over': 191}
                if r and r['id'] == 6:
                    dlg.commit(texts)
                    save = True
            break
        if cid == IDHELP:
            ob.event(None, 'unported', 'DoHelpThing', 0)
        elif cid == CHANGE:
            yield from pick_picture(ob, dlg.left if dlg.left_picked else dlg.right)
        else:
            init = dlg.command(cid, texts)
    if save:
        ob.diary_file = diary_bytes(this)
        ob.event(None, 'diarySaved', DIARY_FILE, len(ob.diary_file))
    ob.shl.f4D8 -= 1


def pick_picture(ob, page):
    """TravelDiary_PickPicture 0x004844E0: GetOpenFileName from the page's own picture, or from the folder of the
    last one chosen here (g_DlgGlobals+0x62, at the start "<exe>\\PetzPix\\").  The file is not looked at.
    PORT: the answer is a path: "PetzPix\\<name>", a key of ob.store_pix, or a bare name, a key of ob.pictures
    (as the picture frame's, tools/sprite_pict.py)."""
    ob.dlg.f34 += 1
    path = yield {'kind': 'openfile', 'title': 'Select a Picture', 'filter': 'Picture files (*.BMP)',
                  'file': page.picture, 'photos': True}
    if path:
        page.picture, page.f20 = path, 1


def picture_file(ob, path):
    """The bytes of a page's picture file or None.  A path of the original's works for its PetzPix photos."""
    cut = path.rfind('\\')
    folder, name = path[:max(cut, 0)].lower(), path[cut + 1:]
    if folder == 'petzpix' or folder.endswith('\\petzpix'):
        return ob.store_pix.get(name)
    return ob.pictures.get(name)


# ----------------------------------------------------------------------------- the pictures
def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def read_dib(data):
    """OpenDIB 0x00411450 (without a "BM" the header is taken to start at once), then CreateDIBitmap: -> (w, h,
    rows of (r, g, b), top row first), 'none' when OpenDIB fails (BITMAP 513 is shown: no file, under 54 bytes, a
    header of neither 12 nor 40 bytes), or None when GDI can make nothing of it (nothing is painted).
    PORT: a top-down picture (negative height) is taken as an ordinary one; a compressed one (RLE,
    BITFIELDS) is not painted.  Bytes the file has not got read 0."""
    if data is None or len(data) < 14:
        return 'none'
    base, bits = (14, struct.unpack_from('<I', data, 10)[0]) if data[:2] == b'BM' else (0, 0)
    if len(data) < base + 40:
        return 'none'
    size = struct.unpack_from('<I', data, base)[0]
    comp = used = 0
    if size == 12:
        w, h, planes, bpp = struct.unpack_from('<4H', data, base + 4)
    elif size == 40:
        w, h, planes, bpp, comp = struct.unpack_from('<iiHHI', data, base + 4)
        used = struct.unpack_from('<I', data, base + 32)[0]
    else:
        return 'none'
    ent = 3 if size == 12 else 4
    n = used or {1: 2, 4: 16, 8: 256}.get(bpp, 0)
    at = bits or base + size + n * ent
    top, h = h < 0, abs(h)
    if w <= 0 or h == 0 or comp or bpp not in (1, 4, 8, 16, 24, 32) or w > 0x7FFF or h > 0x7FFF:
        return None
    pal = []
    for i in range(1 << bpp if bpp <= 8 else 0):
        o = base + size + i * ent
        pal.append((data[o + 2], data[o + 1], data[o]) if i < n and o + 3 <= len(data) else (0, 0, 0))
    stride = (w * bpp + 31 >> 5) * 4
    rows = []
    for y in range(h):
        o = at + (y if top else h - 1 - y) * stride
        r = data[o:o + stride].ljust(stride, b'\0')
        if bpp == 8:
            rows.append([pal[c] for c in r[:w]])
        elif bpp == 4:
            rows.append([pal[r[x >> 1] >> (4 if not x & 1 else 0) & 15] for x in range(w)])
        elif bpp == 1:
            rows.append([pal[r[x >> 3] >> (7 - (x & 7)) & 1] for x in range(w)])
        elif bpp == 16:                           # 5-5-5
            v = struct.unpack_from('<%dH' % w, r)
            rows.append([tuple((c >> s & 31) << 3 | (c >> s & 31) >> 2 for s in (10, 5, 0)) for c in v])
        else:
            k = bpp >> 3
            rows.append([(r[k * x + 2], r[k * x + 1], r[k * x]) for x in range(w)])
    return w, h, rows


def picture_plan(w, h, iw=ITEM_W, ih=ITEM_H):
    """DrawDiaryBitmap: a picture larger than the item in one direction is scaled down to fit (EStretchType 2),
    any other keeps its size (0) and is centred.  PaintDIBToDlgItemHANDLE works on the item less 2 pixels on
    each side, so a picture up to 4 pixels too large loses its edges.  -> (dst, src): [left, top, width,
    height] in the item and in the picture."""
    rw, rh = iw - 4, ih - 4
    if w <= iw and h <= ih:
        sx, sy = max(w - rw, 0) // 2, max(h - rh, 0) // 2
        return [2 + max(rw - w, 0) // 2, 2 + max(rh - h, 0) // 2, min(w, rw), min(h, rh)], [sx, sy, min(w, rw), min(h, rh)]
    if rw * 1000 // w < rh * 1000 // h:
        t = cdiv(rw * h // w - rh + 1, 2)
        return [2, 2 - t, rw, rh + 2 * t], [0, 0, w, h]
    t = cdiv(w * rh // h - rw + 1, 2)
    return [2 - t, 2, rw + 2 * t, rh], [0, 0, w, h]


def stretch_groups(n, m):
    """StretchBlt from n to m pixels: destination d ends with source (2d + 1) * n / 2m and takes with it those
    since the one before; the last ones go nowhere.  (GDI, measured: docs/reverse-engineering/notes/diary.md.)"""
    out, start = [], 0
    for d in range(m):
        end = (2 * d + 1) * n // (2 * m)
        out.append((min(start, end), end))
        start = end + 1
    return out


def draw_picture(dib, iw=ITEM_W, ih=ITEM_H):
    """-> iw x ih rows of (r, g, b) or None (not painted).  StretchBlt in the DC's default mode, BLACKONWHITE:
    pixels that fall together are ANDed, so a picture made smaller gets darker."""
    img = [[None] * iw for _ in range(ih)]
    if dib is None:
        return img
    w, h, rows = dib
    dst, src = picture_plan(w, h, iw, ih)
    if dst[2:] == src[2:]:
        for y in range(dst[3]):
            img[dst[1] + y][dst[0]:dst[0] + dst[2]] = rows[src[1] + y][src[0]:src[0] + src[2]]
        return img
    cols = stretch_groups(w, dst[2])
    for y, (a, b) in enumerate(stretch_groups(h, dst[3])):
        line = []
        for c, e in cols:
            r = g = bl = 255
            for yy in range(a, b + 1):
                for p in rows[yy][c:e + 1]:
                    r &= p[0]
                    g &= p[1]
                    bl &= p[2]
            line.append((r, g, bl))
        img[dst[1] + y][dst[0]:dst[0] + dst[2]] = line
    return img


def main(argv):
    if argv[:1] == ['--selftest']:
        import emu_diary
        return emu_diary.main([])
    with open(argv[0], 'rb') as f:
        d = parse_diary(f.read())
    print('%d pairs' % d.pairs)
    for k, p in enumerate(d.pages):
        print('page %d: picture %r, comment %r' % (k + 1, p.picture, p.comment))


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
