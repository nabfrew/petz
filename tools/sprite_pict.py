"""Sprite_Pict, the exe's picture class (a framed or posted picture), the parts the toy and scene
code share (mirror: faithful/sprite_pict.js).  Users: tools/toybeh/Yellow_Picture_Frame.py (the frame
toys, Sprite_Pict itself) and the Wild West's wanted poster (Sprite_WantedPoster, a DLL subclass:
tools/scenebeh/Wild_West.py, drawn by tools/scene.py sprite_items' `picture` item).

  InitToyExtraCode 0x0057C550 / ~Sprite_Pict 0x0057C340: the "%s %d's Physical" and "%s %d's PictFile"
    registry values (name, session id): load_physical, load_pict_file, save_values.
  LoadPicture 0x0057C9A0: load_picture; nothing loaded: \\Art\\AutoBuild\\Picture.bmp (res/Petz_4_Rez/BMP/PICTURE.bmp, 100 x 70) through
    Filmstrip::LoadBMPFilmstrip(.., 0xFA, force8 = true) 0x00441A90 -> Filmstrip_LoadBMP8
    0x00442640 (the area BMP remap; the bits stay bottom-up, as the BMP's).
  CreateScaled 0x0057CE30: LoadEmptyFilmstrip(w x h of the picture rect +0x3C70..+0x3C7C) into
    +0x3EB0, its frame +0x3ECA = 0, then DrawPictureTo(its port, (0, 0, w, h)) (vslot 0x2F8).
  DrawPictureTo 0x0057CC00: see draw_picture_to.
  Draw 0x0057CEC0: the canvas size differs from the picture rect's -> CreateScaled (vslot 0x2FC);
    AlpoSprite::Draw; then the canvas centred on the picture rect (draw_item).
"""
import os

import toyphys as TP

PICTURE = ('Petz_4_Rez', 'BMP', 'PICTURE.bmp')   # \Art\AutoBuild\Picture.bmp
BG, BORDER = 0x28, 0x60                          # DrawPictureTo's two FillRects
INSET = 6                                        # the scaled path's inset (0x0057CCDD..)
PHYSICAL_KEY, PICT_KEY = "%s %d's Physical", "%s %d's PictFile"    # 0x005A9B00, 0x005A9B14 (Sprite_Cloc 0x005A5778)
ERR_DEPTH, ERR_COMPRESSED, ERR_OPEN = 0x3F, 0x40, 0x41   # LoadPicture's WarnErr_MessageStr errors
CAPTION, PROLOGUE = 0x15AD, 0x1589               # "Error loading BMP", "Sorry:  "

_cache = {}


def default_picture():
    """The default picture strip's one frame: (w, h, top-down rows)."""
    if 'pic' not in _cache:
        import scene as S
        w, h, ct, rows, _ = S.A.read_bmp8(os.path.join(S.ROOT, 'res', *PICTURE))
        pal = S.P.game_palette('8bpp')
        rows, _ = S.A.remap_rows(rows, ct, pal, S.P.build_itable(pal))
        _cache['pic'] = (w, h, rows)
    return _cache['pic']


def fill(img, w, h, r, c):
    """XAbstractDraw vslot 0x18 FillRect(rect, colour) on the w x h canvas."""
    for y in range(max(r[1], 0), min(r[3], h)):
        for x in range(max(r[0], 0), min(r[2], w)):
            img[y][x] = c


def get_scaled_rect(r, bw, bh):
    """Filmstrip::GetScaledRect(rect, frame) 0x004435D0 (the frame's bounds bw x bh): the largest
    rect of the frame's aspect inside `r`, centred (C division): r's height x bw > its width x bh
    -> the full width, height W x bh / bw; else the full height, width H x bw / bh."""
    W, H = r[2] - r[0], r[3] - r[1]
    if H * bw > W * bh:
        nh = TP.cdiv(W * bh, bw)
        t = TP.cdiv(r[3] + r[1], 2) - TP.cdiv(nh, 2)
        return [r[0], t, r[2], t + nh]
    nw = TP.cdiv(H * bw, bh)
    left = TP.cdiv(r[2] + r[0], 2) - TP.cdiv(nw, 2)
    return [left, r[1], left + nw, r[3]]


def draw_scaled(img, pic, r):
    """Filmstrip::DrawFilmstripImageScaled(port, rect, frame -1, transparent -1) 0x00440BA0, the
    8-bit opaque path (0x00440F61..0x00440FF3): into S = GetScaledRect(rect), nearest
    neighbour, both bitmaps bottom-up: the destination's bottom row (y = S.b - 1) up, row j
    from the bottom takes source row j x bh / dh from the bottom, column k source column
    k x bw / dw (dw x dh = S's size).  Not clipped (S lies inside the canvas here)."""
    bw, bh, rows = pic
    s = get_scaled_rect(r, bw, bh)
    dw, dh = s[2] - s[0], s[3] - s[1]
    if dw <= 0 or dh <= 0:
        return
    cols = [(k * bw) // dw for k in range(dw)]
    for j in range(dh):
        src = rows[bh - 1 - (j * bh) // dh]
        row = img[s[3] - 1 - j]
        for k in range(dw):
            row[s[0] + k] = src[cols[k]]


def draw_picture_to(pic, w, h):
    """CreateScaled 0x0057CE30 + DrawPictureTo 0x0057CC00 into R = (0, 0, w, h): P = the picture's
    bounds centred on R (C /2); a corner of P outside R -> 'scaled': R' = R inset by 6, P =
    GetScaledRect(R', -1); FillRect(R, 0x28); FillRect(P grown by 3, intersected with R (else
    empty), 0x60); scaled -> DrawFilmstripImageScaled(port, R', -1, -1), else
    DrawFilmstripImage(the picture's current frame, port, P, R, -1).  Returns (w, h, rows)."""
    pw, ph, rows = pic
    dx = TP.cdiv(0 + w, 2) - TP.cdiv(0 + pw, 2)
    dy = TP.cdiv(0 + h, 2) - TP.cdiv(0 + ph, 2)
    pr = [dx, dy, pw + dx, ph + dy]
    fits = (0 <= pr[0] <= w and 0 <= pr[1] <= h and 0 <= pr[2] <= w and 0 <= pr[3] <= h)
    inset = None
    if not fits:
        inset = [INSET, INSET, w - INSET, h - INSET]
        pr = get_scaled_rect(inset, pw, ph)
    img = [bytearray(w) for _ in range(h)]
    fill(img, w, h, [0, 0, w, h], BG)
    b = [pr[0] - 3, pr[1] - 3, pr[2] + 3, pr[3] + 3]
    if b[0] < w and b[1] < h and b[2] > 0 and b[3] > 0:
        fill(img, w, h, [max(b[0], 0), max(b[1], 0), min(b[2], w), min(b[3], h)], BORDER)
    if inset is not None:
        draw_scaled(img, pic, inset)
    else:
        for y in range(ph):
            for x in range(pw):
                X, Y = pr[0] + x, pr[1] + y
                if 0 <= X < w and 0 <= Y < h:
                    img[Y][X] = rows[y][x]
    return (w, h, [bytes(r) for r in img])


def parse_picture(data):
    """Filmstrip::GetBitmapInfoHeader 0x00441110 and LoadPicture's tests (0x0057CA09..0x0057CA6C):
    no file, under 0x36 bytes or not "BM" -> ERR_OPEN; biCompression -> ERR_COMPRESSED; not one plane
    of 8 bits -> ERR_DEPTH; else Filmstrip::LoadBMPFilmstrip(.., 0xFA, true): (w, h, top-down rows).
    PORT: a file cut short reads zeros."""
    import struct
    if data is None or len(data) < 0x36 or data[:2] != b'BM':
        return ERR_OPEN
    w, h, planes, bpp, comp = struct.unpack_from('<iiHHI', data, 18)
    if comp != 0:
        return ERR_COMPRESSED
    if planes != 1 or bpp != 8:
        return ERR_DEPTH
    import scene as S
    size = max(14 + 0x28 + 1024, struct.unpack_from('<I', data, 10)[0] + ((w + 3) & ~3) * abs(h))
    w, h, ct, rows, _ = S.A.read_bmp8(None, bytes(data).ljust(size, b'\0'))
    pal = S.P.game_palette('8bpp')
    rows, _ = S.A.remap_rows(rows, ct, pal, S.P.build_itable(pal))
    return (w, h, rows)


def load_picture(ob, t, name):
    """LoadPicture 0x0057C9A0 before its tail -> 0 or the error (the caller warns when asked to):
    a named picture replaces the strip +0x3D84 and the name +0x3C80, SetDirty(1) (vslot 0x4C); one that
    does not load leaves both.  The tail (0x0057CB53, always): no strip -> +0x3C80 = "" and the default
    picture; frame 0; FixRects(1); CreateScaled (the caller's).  PORT: the name is a key of `ob.pictures`
    {name: the BMP's bytes}, the user's disk; the parent sprite's FixRects(1) / SetDirty(1) (a frame inside
    another sprite cannot be clicked) is left out."""
    v = t['vars']
    v.setdefault('pict', None)              # +0x3D84 (None: the default picture)
    v.setdefault('pict_name', '')           # +0x3C80
    if not name:
        return 0
    pic = parse_picture(getattr(ob, 'pictures', {}).get(name))
    if isinstance(pic, int):
        return pic
    from xstage import set_dirty
    v['pict'], v['pict_name'] = pic, name
    set_dirty(t)
    return 0


def _key(fmt, t):
    return fmt % (t['vars'].get('name') or t['toy'], t.get('sid', -1))


def load_physical(ob, t):
    """CDataFile::GetInstData("%s %d's Physical", +0x3669, 1, 3, false)."""
    if ob is not None:
        t['vars']['physical'] = bool(ob.reg.get(_key(PHYSICAL_KEY, t), int(t['vars']['physical'])))


def load_pict_file(ob, t):
    """GetInstCString("%s %d's PictFile", +0x3C80, 0x104, false), LoadPicture(+0x3C80, false)."""
    load_picture(ob, t, ob.reg.get(_key(PICT_KEY, t), '') if ob is not None else '')


def save_values(ob, t, pict=True):
    """~Sprite_Pict 0x0057C340 (pict False: ~Sprite_Cloc 0x00572BF0): g_ShlGlobals+0x2C, +0x30,
    GetSaveable (vslot 0x178) and not +0x39AC & 0x200: +0x2D (shutting down) -> Physical and PictFile
    set, else both deleted.  PictFile's test for a name compares its first byte with 0x2F30, the
    character constant '/0' for '\\0': never equal, so an empty name is saved too.  [ORIG-BUG OB-212]"""
    v = t['vars']
    if not (ob.shl.f2C and ob.shl.f30) or not v.get('saveable', True) or v.get('f39AC_200'):
        return
    if getattr(ob.shl, 'f2D', 0):
        ob.reg.set(_key(PHYSICAL_KEY, t), int(v['physical']))
        if pict:
            ob.reg.set(_key(PICT_KEY, t), v['pict_name'])
    else:
        ob.reg.delete(_key(PHYSICAL_KEY, t))
        if pict:
            ob.reg.delete(_key(PICT_KEY, t))


def load_picture_dialog(ob, t):
    """DoLoadPictureDialog 0x00486180 (ShellRequest 0xC, HandleShlRequests 0x00472BA5), a generator: only
    with g_ShlGlobals+0x4D8 == 0: GetOpenFileName "Select a Picture", "Picture files (*.BMP)", *.bmp, the
    picture's own file named; a file picked -> LoadPicture(it, true) (vslot 0x2F0).  PORT: the UI request
    {'kind': 'openfile', 'title', 'filter', 'file'}; the answer is the name under which the page has put the
    file into `ob.pictures`, or None; no starting folder (lastPictPath 0x006423E4)."""
    if ob.shl.f4D8 != 0:
        return
    ob.shl.f4D8 = 1
    ob.dlg.f34 += 1
    name = yield {'kind': 'openfile', 'title': 'Select a Picture', 'filter': 'Picture files (*.BMP)',
                  'file': t['vars'].get('pict_name', '')}
    ob.shl.f4D8 -= 1
    if not name:
        return
    err = load_picture(ob, t, name)
    if err:
        yield from ob.warn_err_message_box(err, CAPTION, PROLOGUE, (name,))
    import caseshelf as CS
    run = CS.owner_run(ob, t) or ob.run
    b = run.beh.get(t['id'])
    if b is not None:
        b.picture_loaded(run, t)


def canvas_of(size, pic=None):
    """The scaled copy for a w x h picture rect (CreateScaled is a pure function of the picture and the
    size: of the default picture one copy per size is kept, of another the last)."""
    if pic is not None:
        last = _cache.get('last')
        if last is None or last[0] is not pic or last[1] != tuple(size):
            last = _cache['last'] = (pic, tuple(size), draw_picture_to(pic, size[0], size[1]))
        return last[2]
    key = ('canvas',) + tuple(size)
    if key not in _cache:
        _cache[key] = draw_picture_to(default_picture(), size[0], size[1])
    return _cache[key]


def picture_rect(strip, cur, rect, k):
    """The FixRects picture rect: bounds(cur + k) moved by the draw rect's top-left -
    bounds(cur)'s (Sprite_Pict::FixRects 0x0057C8C0: k = 9; the wanted poster's 0x10002D50:
    k = 1).  GetBounds clamps an index <= 0 to frame 0."""
    b, f = strip.bounds(cur), strip.bounds(cur + k)
    dx, dy = rect[0] - b[0], rect[1] - b[1]
    return [f[0] + dx, f[1] + dy, f[2] + dx, f[3] + dy]


class Canvas:
    """The scaled picture Filmstrip +0x3EB0 as a one-frame draw item (drawn with transparent -1:
    the stock picture has no 0xFD pixel, so the blit's colour key changes nothing)."""

    def __init__(self, size):
        self.size = size

    def rows(self, i):
        return self.size


def draw_item(face, canvas):
    """Sprite_Pict::Draw 0x0057CEC0's second image: the canvas (bounds 0, 0, w, h) centred (C /2)
    on the picture rect, DrawFilmstripImage(frame +0x3ECA = 0, port, where, Draw's clip, -1)."""
    cw, ch = canvas[0], canvas[1]
    x = TP.cdiv(face[0] + face[2], 2) - TP.cdiv(0 + cw, 2)
    y = TP.cdiv(face[1] + face[3], 2) - TP.cdiv(0 + ch, 2)
    return (Canvas(canvas), 0, x, y)


def away_item(rect, pic=None):
    """Sprite_Pict::DrawAwayFrameTo 0x0057CFF0 (vslot 0x2D8), after ToySprite's: (0, 0, 0x21, 0x19)
    centred (C /2) on the draw rect, FillRect(.., 0x28), then DrawFilmstripImageScaled(port, that
    rect, -1, -1) of the picture +0x3D84.  -> a (strip, frame, left, top) draw item."""
    key = ('away', id(pic)) if pic is not None else 'away'
    if key not in _cache or (pic is not None and _cache[key][1] is not pic):
        img = [bytearray(0x21) for _ in range(0x19)]
        fill(img, 0x21, 0x19, [0, 0, 0x21, 0x19], BG)
        draw_scaled(img, pic or default_picture(), [0, 0, 0x21, 0x19])
        _cache[key] = (Canvas((0x21, 0x19, [bytes(r) for r in img])), pic)
    return (_cache[key][0], 0, TP.cdiv(rect[2] + rect[0], 2) - TP.cdiv(0x21, 2),
            TP.cdiv(rect[3] + rect[1], 2) - TP.cdiv(0x19, 2))
