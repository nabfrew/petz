"""Yarn Ball (Toyz/Yarn Ball.toy, catz4; Adoption Center, products 0 and 2): mirror
faithful/toybeh/Yarn_Ball.js.

A Sprite_Ball subclass (tools/toybeh/_sprite_ball.py) with a trailing thread: vtable 0x100034A0,
Host vtable 0x1000346C.  GetSprite 0x10001D80 news 0x3CE4 bytes, ctor 0x10001120:
  Sprite_Ball::Sprite_Ball 0x0056F9C0; trail +0x3C7C = 10 points (x, y) = 0 (offsets from the
  previous point, newest first); +0x3C78 = 0 (the Draw's pixel LCG); phase +0x3CD4 = 0; thread
  colours bytes +0x3CCC = 0x50, +0x3CCD = 0x59; trail length cap +0x3CD0 = 300.  No rand().
DLL code:
  InitToyExtraCode 0x100012E0 (vslot 0x2E8): XSprite +0x138 = 1 on both paths (XStage::DrawSprites
    0x00469830 then adds the whole rect to the dirty region every frame); `first` -> adj[2] = 1,
    adj[6] = 2, adj[7] = 10, then 11 rand(): adj[8] 35+%11, adj[9] 35+%11, adj[10] 3+%5, adj[11]
    45+%11 (index = ecx, the divisor 0xB), adj[19] 75+%11, adj[23] 35+%11, adj[24] 90+%11, adj[25]
    90+%11, adj[26] 75+%11, adj[27] 35+%11, adj[35] 50+%11.
  RunUpdate 0x10001470 (Host +8): see update.
  Draw 0x100017A0 (vslot 0x74): when the host (+0x3B68) is an Area and the clip rect (arg 1) lies
    inside the port's bounds (port vslot 0xC): +0x3C78 = 0, then for each trail point (stopping
    when the running |x| + |y| sum reaches +0x3CD0) two line segments (start -> the perpendicular
    mid point -> end, the side alternating with phase + i), stepped with the private LCG
    s = (s * 32154 + 1) % 12345 (unsigned div by 0x3039, 0x10001A0A) deciding each minor step
    (s % (the rest of both spans) < the rest of the x span: a step in x, else in y), each step 4
    pixels written straight into the port (port vslot 4 = the bits, vslot 8 = release, +0x20 = the
    size of the bits, the only clip), each pixel's colour +0x3CCC[s % 2] with a fresh s: tools/scene.py
    draw_thread.  Then, on every path,
    DrawFilmstripImage(current frame, port, arg 2, arg 1, 0xFD, false) = the plain frame.
  RemInHostExtraCode 0x10001760 (vslot 0x204: out of the Crib, the case or a
    pet's Host):
    ToySprite::RemInHostExtraCode(...) then the 10 trail points = 0.
"""
from scenebeh._engine import cdiv, get_draw_point
from toybeh._sprite_ball import SpriteBall
import xstage as XS

FIXTURES = [{'scene': 'Adoption_Center', 'name': 'cat product', 'ticks': 300, 'seed': 3, 'product': 0}]

ADJ = ((8, 35, 11), (9, 35, 11), (10, 3, 5), (11, 45, 11), (19, 75, 11), (23, 35, 11),
       (24, 90, 11), (25, 90, 11), (26, 75, 11), (27, 35, 11), (35, 50, 11))


class T(SpriteBall):
    def __init__(self, run, t):
        """The DLL ctor 0x10001120 (Sprite_Ball's first)."""
        super().__init__(run, t)
        v = t['vars']
        v['s3C7C'] = [[0, 0] for _ in range(10)]   # trail (0x100011C7 loop)
        v['s3C78'] = 0                              # pixel LCG
        v['s3CD4'] = 0                              # phase
        v['b3CCC'] = [0x50, 0x59]                   # thread colours
        v['s3CD0'] = 300                            # trail length cap

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        t['vars']['s138'] = 1                       # XSprite +0x138 (redraw every frame)
        if not first:
            return
        self.set_adj(t, 2, 1)
        self.set_adj(t, 6, 2)
        self.set_adj(t, 7, 10)
        for i, base, mod in ADJ:
            self.set_adj(t, i, (run.rand() >> 2) % mod + base)

    def update(self, run, t):
        """RunUpdate 0x10001470 (Host +8):
          Sprite_Ball::RunUpdate 0x0056FB60;
          trail[9..1] = trail[8..0];
          trail[0] = the first rect of the +0x3BA4 list (pfvector, count +0x3BA8) centre minus
            GetDrawPoint (vslot 0x34), or (0, 0) when the list is empty;
          walk the trail from the draw rect's centre (C division by 2) summing |x| + |y| (stop
          when the sum reaches +0x3CD0): each point moves the running position by (x, y); its
          'knee' is the half-way point pushed sideways by (y/4, -x/4) when (phase + i) is odd,
          else by (-y/4, x/4) (phase = 1 - phase at the start of the tick, +0x3CD4); the running
          positions and knees grow a box from the draw rect;
          SetDirty(box grown by 14, false) (vslot 0x48); the running end != the rect's centre ->
            SetDirty(true) (vslot 0x4C).
        The dirty calls go to tools/xstage.py (set_dirty_rect / set_dirty); the box is also kept
        in vars['dirty'].  The +0x3BA4 list is the draw rect log of AlpoSprite::RunAlways 0x00521680
        (_engine.alpo_run_always): its first rect is where the ball was before this update."""
        self.ball_run_update(run, t)
        v = t['vars']
        pts = v['s3C7C']
        for i in range(9, 0, -1):
            pts[i] = list(pts[i - 1])
        holds = v.get('s3BA4') or []
        if holds:
            r = holds[0]
            dx, dy = get_draw_point(t)
            pts[0] = [cdiv(r[0] + r[2], 2) - dx, cdiv(r[1] + r[3], 2) - dy]
        else:
            pts[0] = [0, 0]
        box = list(t['rect'])
        r = t['rect']
        px, py = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        phase = 1 - v['s3CD4']
        v['s3CD4'] = phase
        total = 0
        for i in range(10):
            x, y = pts[i]
            total += abs(x) + abs(y)
            if total >= v['s3CD0']:
                break
            mx, my = cdiv(x, 2) + px, cdiv(y, 2) + py
            px, py = x + px, y + py
            if (phase + i) & 1:
                kx, ky = cdiv(y, 4) + mx, my - cdiv(x, 4)
            else:
                kx, ky = mx - cdiv(y, 4), my + cdiv(x, 4)
            box[0] = min(box[0], px)
            box[1] = min(box[1], py)
            box[2] = max(px, box[2])
            box[3] = max(py, box[3])
            box[0] = min(box[0], kx)
            box[1] = min(box[1], ky)
            box[2] = max(kx, box[2])
            box[3] = max(ky, box[3])
        v['dirty'] = [box[0] - 14, box[1] - 14, box[2] + 14, box[3] + 14]
        XS.set_dirty_rect(t, v['dirty'], False)       # vslot 0x48 (0x1000170E)
        if (px, py) != (cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)):
            XS.set_dirty(t, True)                     # vslot 0x4C (0x1000174B)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x10001760."""
        super().rem_in_host_extra(run, t, grabbed, resting)
        t['vars']['s3C7C'] = [[0, 0] for _ in range(10)]

    def draw_items(self, run, t):
        """Draw 0x100017A0: the thread (the host an Area; see the module docstring), then
        DrawFilmstripImage of the current frame (+0x1A) at the rect."""
        out = []
        v = t['vars']
        if run.in_area(t):
            out.append(('thread', {'rect': list(t['rect']), 'pts': [list(p) for p in v['s3C7C']],
                                   'phase': v['s3CD4'], 'cap': v['s3CD0'], 'colours': list(v['b3CCC']),
                                   'clip': list(v.get('dirty') or t['rect'])}, 0, 0))
        return out + [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])]
