#!/usr/bin/env python3
"""PetSprite::CreateHeadShot 0x0054F0E0 (vslot 0x450): the pet's portrait, PetzInfo+0x1404 (an XDib).

Twin: faithful/headshot.js.  Findings: docs/reverse-engineering/notes/shellbits.md.

The pose is the breed's [Head Shot] section (a BallState in the Linez, +0x30DC) at the [Default
Scales]; it is measured, scaled to fill 108 x 80 (one factor, truncated scales) and drawn with the
pet's own XBallz into an 8-bit DIB whose background is 0xFD.  A pet carrying its baby (+0x4904) gets
the baby's own 72 x 53 portrait in the bottom right corner, after being moved to the left.
XDib::Init(dib, 0xF3) keeps the DIB (what .pet files hold) and shows its 0xFD pixels as 0xF3.

The original draws on the live pet: its pose cache, its Z order and rand() (each whisker shakes: the
snapshot's tick is 0; line fuzz) go on from there, as here.

  headshot.py CATZ/BREED/LNZ/FILE.lnz OUT.bmp       the portrait of a breed's LNZ
  headshot.py --selftest
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import render_ballz as rb
from ballz_pose import ball_state

W, H = 0x6C, 0x50                 # 0x0054F12A: the mother's rect
BABY_W, BABY_H = 0x48, 0x35       # 0x0054F381: the baby's
BACK = 0xFD                       # Snapshot's fill, the transparent index
SHOWN_BACK = 0xF3                 # CreateHeadShot's argument: COLOR_HIGHLIGHT's slot
MARGIN = 0x20                     # Snapshot's port: 32 more on the right and at the bottom
DIB_BITS = 0x428                  # BITMAPINFOHEADER + 256 RGBQUAD
DIB_SLACK = 4000                  # MakePictureFromBuffer's GlobalAlloc: h * rb + 0x13C8


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def f32(v):
    return struct.unpack('<f', struct.pack('<f', v))[0]


def head_state(L):
    """The Linez's [Head Shot] BallState (+0x30DC; no section: all zero) with +0x14 / +0x3C = the
    [Default Scales], and what the renderer reads of it (lids, look)."""
    hs = L.headShot or {}

    def v(x):
        return 0 if x is None else x
    lids = [v(x) for x in (hs.get('eyelidHeight') or (0, 0))]
    tilt = [v(x) for x in (hs.get('eyelidTilt') or (0, 0))]
    look = hs.get('eyeTarget')
    st = ball_state(frame=v(hs.get('frame')), pet_scale=L.defaultScales[0], ball_scale=L.defaultScales[1],
                    rot=v(hs.get('rotation')), tilt=v(hs.get('tilt')), roll=v(hs.get('roll')),
                    head=[v(hs.get('headRotation')), v(hs.get('headTilt')), v(hs.get('headCock'))], lids=lids)
    rstate = {'lid0': lids[0], 'lid1': lids[1], 'lidoff1': tilt[1], 'lidoff0': tilt[0],
              'look': list(look) if look else [0, 0], 'look_mode': 1 if look else 0}
    return st, rstate


def snapshot(pd, st, rstate, frame, rect):
    """XBallz::Snapshot 0x004300A0(st, frame, rect, 0xFD, NULL, NULL): the ball coordinates are used
    as they are (the frame rect is the pose's own bounds); a port 32 px wider and higher than the
    rect; tick 0; no stacked sprites (the Linez's BallState has none), no clip.  -> the bottom-up
    rows (memory order) of the rect, its width rounded up to 4."""
    w = (rect[2] - rect[0] + 3) & ~3
    h = rect[3] - rect[1]
    port = rb.Port(w + MARGIN, h + MARGIN, 0, (-rect[0], -rect[1]))
    for y in range(h):                                   # XFillRect(rect, 0xFD)
        a = (port.H - 1 - y) * port.rb
        port.mem[a:a + w] = BACK
    pd.draw_into(port, st, (frame[0], frame[1]), rstate, 0)
    out = bytearray(w * h)
    for j in range(h):                                   # row j from the bottom of the rect
        a = (port.H - h + j) * port.rb
        out[j * w:(j + 1) * w] = bytes(port.mem[a:a + w])
    return out, w, h


def portrait(pd, w, h):
    """One pet's picture (0x0054F105 .. 0x0054F2FD, and the baby's 0x0054F381 .. 0x0054F535): scaled so that its
    bounds (with their 5 px pad) fill w x h, centred on them."""
    L, xb = pd.L, pd.xb
    st, rstate = head_state(L)
    xb.get_cartesian(st)
    l, t, r, b = st['bounds'][:4]
    sx, sy = w / (r - l), f32(h / (b - t))               # sx is compared before it is stored
    s = f32(sx) if sx < sy else sy
    st['pet_scale'] = int(st['pet_scale'] * s)
    st['ball_scale'] = int(st['ball_scale'] * s)
    xb.get_cartesian(st)
    l, t, r, b = frame = st['bounds'][:4]
    dx = cdiv(l + r, 2) - cdiv(w, 2)
    dy = cdiv(t + b, 2) - cdiv(h, 2)
    xb.rezorder = True                                   # +0x78E8: sorted from scratch
    return snapshot(pd, st, rstate, frame, (dx, dy, w + dx, h + dy))


def add_baby(bits, w, h, baby, bw, bh):
    """0x0054F53A .. 0x0054F6DB: the mother's picture moved left, the baby's put over it."""
    k = 0                                                # the first column with a pixel of the pet
    while k < w and all(bits[y * w + k] == BACK for y in range(h)):
        k += 1
    # 0x0054F5A4: the next column's pointer is made before the count goes up, so the count is one
    # ahead of the column that ends the search: column k itself is not copied, the picture loses
    # the pet's leftmost column [ORIG-BUG OB-210]
    c = min(k + 1, w) if k > 0 else 0
    if c > 1:
        for y in range(h):
            a = y * w
            bits[a + 1:a + 1 + w - c] = bits[a + c:a + w]
            # 0x0054F66C: the rest of the row should be blanked, but the loop writes its one pixel
            # without moving on, a column late: the old right edge stays [ORIG-BUG OB-211]
            if w - c + 2 < w:
                bits[a + w - c + 2] = BACK
    for y in range(bh):                                  # from the second row up
        a = (y + 1) * w + w - bw
        for x in range(bw):
            v = baby[y * bw + x]
            if v != BACK:
                bits[a + x] = v


def make_dib(bits, w, h, pal):
    """MakePictureFromBuffer 0x004157D0's global block: header, g_PetzPalette, bits, 4000 zero bytes."""
    hdr = struct.pack('<IiiHHIIiiII', 40, w, h, 1, 8, 0, w * h, 0, 0, 0, 0)
    cols = b''.join(bytes((b, g, r, 0)) for (r, g, b) in pal)
    return hdr + cols + bytes(bits) + bytes(DIB_SLACK)


def head_shot_dib(pd, baby_pd=None):
    bits, w, h = portrait(pd, W, H)
    if baby_pd is not None:
        baby, bw, bh = portrait(baby_pd, BABY_W, BABY_H)
        add_baby(bits, w, h, baby, bw, bh)
    return make_dib(bits, w, h, pd.pal)


def create_head_shot(pet):
    """vslot 0x450: pet.head_shot (and its adopted entry's 'thumb') = PetzInfo+0x1404's DIB.
    PORT: a carried baby that is not in g_PetSpriteList: the original reads NULL and dies; here no
    baby in the picture.  A self-test's stand-in pet without a drawer has no picture."""
    pd = getattr(pet, 'drawer', None)
    if pd is None:
        return
    b = getattr(pet, 'brain', None)
    baby = None
    i = getattr(b, 'f4904', -1)
    if i not in (-1, None):
        o = b.find_pet_by_id(i)
        baby = o.pet.drawer if o is not None else None
    pet.head_shot = head_shot_dib(pd, baby)
    entry = getattr(b, 'entry', None)
    if entry is not None:
        entry['thumb'] = pet.head_shot


def dib_pixels(dib):
    """What the dialogs show (XDib::Init: 0xFD -> 0xF3): (w, h, top-down indices)."""
    w, h = struct.unpack_from('<ii', dib, 4)
    rows = [dib[DIB_BITS + (h - 1 - y) * w:DIB_BITS + (h - y) * w] for y in range(h)]
    return w, h, b''.join(rows).replace(bytes((BACK,)), bytes((SHOWN_BACK,)))


def selftest():
    """add_baby against the original's instructions (0x0054F53A .. 0x0054F6DB, 0x0054F0E0's frame made by
    hand) under Unicorn, and the portraits' shape."""
    import random
    from emu import Emu
    e = Emu()
    rng = random.Random(5)
    n = 0
    for case in range(40):
        first = [0, 1, 2, 3, 50, W - 2, W - 1, W][case % 8] if case < 16 else rng.randrange(W)
        bits = bytearray(rng.choice((BACK, BACK, 7, 90, 200)) if x >= first else BACK for _y in range(H) for x in range(W))
        baby = bytes(rng.choice((BACK, 3, 44)) for _ in range(BABY_W * BABY_H))
        want = emu_add_baby(e, bytes(bits), baby)
        add_baby(bits, W, H, baby, BABY_W, BABY_H)
        assert bytes(bits) == want, 'case %d (first column %d)' % (case, first)
        n += 1
    print('add_baby: %d cases as 0x0054F53A .. 0x0054F6DB' % n)
    return 0


def emu_add_baby(e, bits, baby):
    """The instructions 0x0054F53A .. 0x0054F6DD run on two global blocks (GlobalLock: the pointer
    itself).  Registers and locals as CreateHeadShot leaves them after the baby's Snapshot."""
    mark = e.heap_mark()
    mom = e.alloc_bytes(bytes(DIB_BITS) + bits)
    kid = e.alloc_bytes(bytes(DIB_BITS) + baby)
    sp = e.alloc(0x400) + 0x200
    e.w32(e_lock(e), e.lock_stub)
    for off, v in ((0x58, mom), (0x14, 0), (0x18, 0), (0x1C, BABY_W), (0x20, BABY_H), (0x30, H), (0x4C, W)):
        e.w32(sp + off, v)
    for r, v in (('esp', sp), ('eax', kid), ('ebx', W), ('ebp', 0), ('esi', 0), ('edi', 0)):
        e.reg(r, v)
    e.uc.emu_start(0x0054F53A, 0x0054F6DD, count=5_000_000)
    assert e.reg('eip') == 0x0054F6DD
    out = e.read(mom + DIB_BITS, len(bits))
    e.heap_release(mark)
    return out


def e_lock(e):
    """GlobalLock's IAT slot (0x005971B8), pointed at a stub that returns its argument."""
    if not hasattr(e, 'lock_stub'):
        e.lock_stub = e.stub(lambda _e, a: a[0], 1, 'stdcall')
    return 0x005971B8


def main(argv):
    if not argv or argv[0] == '--selftest':
        return selftest()
    from draw_pet import PetDrawer
    import petfile
    with open(argv[1], 'wb') as f:
        f.write(petfile.dib_to_bmp(head_shot_dib(PetDrawer(argv[0]))))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
