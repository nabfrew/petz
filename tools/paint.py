"""Painted pets: the XBallz colour-group code the Paint Can's brush calls (mirror: faithful/paint.js).

The paint is not [Paint Ballz]: Sprite_PBru::Paint 0x0057ACF0 / Sprite_PCan::Paint 0x0057BAB0
(tools/toybeh/_sprite_pcan.py) find the colour group under the brush with HitColorGroupTest and
recolour that whole group with SetGroupColor.  The state lives in XBallz and its Linez:

  XBallz +0x78E9  byte[0x200]  a ball individually recoloured (`xb.recolored`); its lines then take
                               the ball's colour (DoDrawLine: tools/render_ballz.py make_lrb)
  XBallz +0x7AEC  int[15]      the colour-group override (`xb.group_color`, ctor / Restore: -1);
                               a paint ball of that group draws in it (DrawPaintBallz 0x0042E35C)
  XBallz +0x10DC  TextureLookup*[] the per-ball texture LoadTextures builds from the Linez index
                               (a recoloured ball's is swapped: `recolored_texture`)
  Linez  +0xD7D4  the ball colours (L.color; +0xDFD4 L.baseColor the LNZ ones)
  Linez  +0x35C0  the eyelid colour (L.eyelidColor[0]; +0x35C4 its LNZ copy, +0x35C8 the eyelid's
                               colour group)

Functions (VERIFIED in the disassembly):
- SetGroupColor(g, c) 0x0042CB10: g == -1 -> nothing; v = c < 0 ? -1 : 10c + 12; +0x7AEC[g] = v;
  every ball b < Linez+8 + Linez+0xC whose group (+0xF7D4) is g: SetIndivBallIndex(b, c < 0 ? -1 :
  10c + 10 + (10 <= base < 150 ? (base - 10) % 10 : 2)) (base = +0xDFD4[b]: the LNZ shade kept);
  then g == Linez+0x35C8 -> +0x35C0 = v >= 0 ? v : +0x35C4.
- SetGroupBallColor(b, c) 0x0042CCB0: SetGroupColor(group[b], c) when group[b] >= 0.
- SetIndivBallIndex(b, idx) 0x0042C8C0: area (+0x74) 0x13 / 0x14 (clothing balls), a ball a Flat
  item clothes (Clothing +0x18 + b) or g_ShlGlobals+0x2B (the screen saver) -> nothing.  idx < 0:
  the ball's texture deleted and re-made from its Linez index (+0x8DC + 20b) when >= 0, +0x78E9[b]
  = 0, colour = base.  idx >= 0: a texture T that is not a free remap (!T+0x11C or T+0x120 >= 0:
  [Texture List] t != 1) is deleted, then Linez texture 0 (+0x8CC[0]) when there is one and it
  remaps (t > 0); +0x78E9[b] = 1; colour = idx.
- HitColorGroupTest(rect, st, pt) 0x0042D790: b = HitTest (tools/pethand.py) < 0 -> -1; the ball's
  [Paint Ballz] (Linez +0x8E4 / +0x8E8 + 20b) last first: the parent rect (cx +- r, cy +- r) from
  GetCartesianCoordinates (the projected point + rect - bbox, r the word +0x144[b]), Update(2r - 1),
  sRotatePoint by the ball's own bytes (+7, +8, +6), DoHeadRotation for an active head ball, the
  global BallState +0x40..+0x4C, CalcBounds: pt in its rect (half-open) -> that paint ball's group
  (+0x48; the PaintBallInfo objects are the ones the draw uses: their cached size carries); none
  -> group[b].
- RestoreBallzColor 0x0042CCE0 (DoRestorePetColor 0x0047C3B0 only: the Petz > Restore menu, the
  one way paint comes off): Clothing::TakeOffAll, +0x78E9 zeroed, +0x7AEC = -1, colours = base,
  eyelid = +0x35C4, LoadTextures(0), PutOnAll(xb, 0).
- SaveChangedColors(info) 0x0042CE70 (PetSprite::SavePetzInfo): clothes off, info = {1, 0, +0x35C0,
  +0x78E9[0x200], +0x7AEC[15], colour[0x200]}, clothes on.  LoadChangedColors(info) 0x0042CF40
  (UpdateLinezFileStuff): clothes off, the reset above, then b1 == 0 and b0 != 0 -> _loadColorInfo
  0x0042CDE0 (eyelid = u4 when >= 0 else +0x35C4; the flags; the overrides; colour[b] = the saved
  one for each flagged ball) and the texture swap for each flagged ball (as SetIndivBallIndex);
  clothes on.

No rand() here.  PORT: the render scene (tools/draw_pet.py) holds copies of the colours: a paint
updates it in place (`apply_to_scene`, so the PaintBallInfo state carries as in the original),
`_static_scene` reads the same state when the scene is rebuilt (clothes).  The texture swap is a
function of the Linez index (`recolored_texture`), not a stored pointer.
"""
N_GROUPS = 15
N_BALLS = 0x200
SHADE_IN = 2            # SetGroupColor: a base colour outside 10..149 takes shade 2


def paint_state(xb):
    """XBallz +0x78E9 / +0x7AEC as the ctor 0x00429033 leaves them (0 / -1)."""
    if getattr(xb, 'recolored', None) is None:
        xb.recolored = [0] * N_BALLS
        xb.group_color = [-1] * N_GROUPS
    return xb


def _tex_flag(L, i):
    """[Texture List] entry i's t (None: no texture: index < 0, past the list, or NULL)."""
    if i < 0 or i >= len(L.textureList) or L.textureList[i] is None:
        return None
    return int(L.textureList[i]['flag'])


def recolored_texture(L, b):
    """The texture index a recoloured ball draws with (SetIndivBallIndex 0x0042C98B..0x0042C9F7 and
    LoadChangedColors' loop 0x0042D06C): its Linez texture kept when it is a free remap (t == 1:
    +0x11C set, +0x120 < 0), else texture 0 when that exists and remaps (t > 0), else none (-1)."""
    i = L.ballTexture[b]
    t = _tex_flag(L, i)
    if t is None or t == 1:
        return i if t is not None else -1
    t0 = _tex_flag(L, 0) if len(L.textureList) > 0 else None
    return 0 if t0 is not None and t0 > 0 else -1


def is_clothing_ball(L, b):
    """A clothing ball to LoadTextures' second pass / SetIndivBallIndex: area (+0x74) 0x13 / 0x14 or
    clothed by a Flat item (Clothing +0x18 + b)."""
    if L.bodyArea[b] in (0x13, 0x14):
        return True
    cl = getattr(L, 'clothing', None)
    return cl is not None and bool(cl.flags[b])


def ball_texture(L, xb, b):
    """The texture index ball b draws with (XBallz +0x10DC[b]): XBallz::LoadTextures(1) 0x00429820
    (ClothesAddBallzChanged's) makes it the Linez index, then swaps it for each ball flagged at
    +0x78E9 that is not a clothing ball (0x00429875..0x00429904, as SetIndivBallIndex, which never
    touches a clothing ball either): a painted ball a Flat item clothes keeps the item's texture."""
    rc = getattr(xb, 'recolored', None)
    if rc is not None and b < len(rc) and rc[b] and not is_clothing_ball(L, b):
        return recolored_texture(L, b)
    return L.ballTexture[b]


def set_indiv_ball_index(pd, b, idx, screensaver=False):
    """XBallz::SetIndivBallIndex 0x0042C8C0 (see the docstring)."""
    L, xb = pd.L, paint_state(pd.xb)
    if L.bodyArea[b] in (0x13, 0x14):
        return
    cl = getattr(L, 'clothing', None)
    if cl is not None and cl.flags[b]:
        return
    if screensaver:
        return
    if idx < 0:
        xb.recolored[b] = 0
        L.color[b] = L.baseColor[b]
    else:
        xb.recolored[b] = 1
        L.color[b] = idx


def set_group_color(pd, g, c, screensaver=False):
    """XBallz::SetGroupColor 0x0042CB10 (see the docstring)."""
    if g == -1:
        return
    L, xb = pd.L, paint_state(pd.xb)
    v = -1 if c < 0 else 10 * c + 12
    xb.group_color[g] = v
    for b in range(L.numBallz + L.numAddBallz):
        if L.group[b] != g:
            continue
        if c < 0:
            idx = -1
        else:
            base = L.baseColor[b]
            s = (base - 10) % 10 if 10 <= base < 150 else SHADE_IN
            idx = 10 * c + 10 + s
        set_indiv_ball_index(pd, b, idx, screensaver)
    if g == L.eyelidColor[2]:
        L.eyelidColor[0] = v if v >= 0 else L.eyelidColor[1]


def set_group_ball_color(pd, b, c, screensaver=False):
    """XBallz::SetGroupBallColor 0x0042CCB0."""
    g = pd.L.group[b]
    if g >= 0:
        set_group_color(pd, g, c, screensaver)


def hit_color_group_test(brain, rect, pt):
    """XBallz::HitColorGroupTest(rect, BallState +0x31B8, pt) 0x0042D790 on a pet (`brain`: its
    tools/petbrain.py Brain, whose hit_test is XBallz::HitTest 0x0042D3D0)."""
    import render_ballz as RB
    from ballz_pose import HEAD_AREAS
    b = brain.hit_test(rect, pt)
    if b < 0:
        return -1
    pd = brain.pet.drawer
    xb, L = pd.xb, pd.L
    paints = (pd.scene['balls'][b].get('paints') if b < len(pd.scene['balls']) else None) or []
    n = min(len(L.paintBallz[b]), len(paints))      # the scene's PaintBall objects (draw_pet)
    if n > 0:
        st = brain.vm.nbs
        fx = xb.get_cartesian(st)
        ox, oy = rect[0] - fx['bbox'][0], rect[1] - fx['bbox'][1]
        rec = fx['balls'][b]
        r = fx['radii'][b]
        cx, cy = rec[0] + ox, rec[1] + oy
        prect = [cx - r, cy - r, cx + r, cy + r]
        active = b < xb.nb or xb.add_active[b - xb.nb] > 0
        ball = {'rot': [rec[3], rec[4], rec[5]], 'head': active and xb.area(b) in HEAD_AREAS}
        state = {'rot': [st['rot'], st['tilt'], st['roll'], st['after_tilt']], 'head': list(st['head'])}
        for j in range(n - 1, -1, -1):
            pb = paints[j]
            crb, v = pb.update(prect[2] - prect[0] - 1)
            RB.rotate_ball_point(v, ball, state)
            if pb.calc_bounds(v, prect):
                q = crb['rect']
                if q[0] <= pt[0] < q[2] and q[1] <= pt[1] < q[3]:
                    return pb.group
    return L.group[b]


def apply_to_scene(pd):
    """PORT: the drawer's render scene (tools/draw_pet.py) updated in place from the XBallz / Linez
    state (the original draws from the arrays themselves)."""
    sc = pd.scene
    L, xb = pd.L, paint_state(pd.xb)
    texs = sc.get('_textures', [])
    for b, ball in enumerate(sc['balls']):
        ball['color'] = L.color[b]
        ball['recoloured'] = bool(xb.recolored[b])
        t = ball_texture(L, xb, b)
        ball['texture'] = t
        ball['tex'] = texs[t] if 0 <= t < len(texs) else None
    sc['group_color'] = list(xb.group_color)
    sc['eyelid_color'] = L.eyelidColor[0]


def _clothes_off(pd):
    """Clothing::TakeOffAll when the pet wears something -> the drawer to put them back on."""
    cl = getattr(pd.L, 'clothing', None)
    if cl is None:
        return None
    import clothes
    return clothes.take_off_all(cl)


def _clothes_on(pd, was):
    if was is not None:
        import clothes
        clothes.put_on_all(pd.L.clothing, pd, False)


def _reset(pd):
    """The common part of RestoreBallzColor / LoadChangedColors: +0x78E9 zeroed, +0x7AEC = -1,
    colour = base for the 0x200 balls, eyelid = +0x35C4, LoadTextures(0)."""
    L, xb = pd.L, paint_state(pd.xb)
    xb.recolored[:] = [0] * N_BALLS
    xb.group_color[:] = [-1] * N_GROUPS
    for b in range(min(N_BALLS, len(L.color))):
        L.color[b] = L.baseColor[b]
    L.eyelidColor[0] = L.eyelidColor[1]


def restore_ballz_color(pd):
    """XBallz::RestoreBallzColor 0x0042CCE0."""
    was = _clothes_off(pd)
    _reset(pd)
    _clothes_on(pd, was)
    apply_to_scene(pd)


def _s32(v):
    v &= 0xFFFFFFFF
    return v - 0x100000000 if v & 0x80000000 else v


def save_changed_colors(pd):
    """XBallz::SaveChangedColors 0x0042CE70 -> the PetSavedColorInfo dict (tools/petfile.py)."""
    was = _clothes_off(pd)
    L, xb = pd.L, paint_state(pd.xb)
    info = {'b0': 1, 'b1': 0, 'u4': L.eyelidColor[0] & 0xFFFFFFFF,
            'bytes_008': bytes(xb.recolored[:N_BALLS]),
            'words_208': [v & 0xFFFFFFFF for v in xb.group_color],
            'words_244': [L.color[b] & 0xFFFFFFFF for b in range(N_BALLS)]}
    _clothes_on(pd, was)
    if was is not None:
        apply_to_scene(pd)
    pd.saved_colors = info                      # PetzInfo+0x9C0: what the next UpdateLinezFileStuff loads
    return info


def load_changed_colors(pd, info):
    """XBallz::LoadChangedColors 0x0042CF40 (see the docstring); info: PetzInfo+0x9C0 (None: zeros)."""
    pd.saved_colors = info
    was = _clothes_off(pd)
    _reset(pd)
    L, xb = pd.L, pd.xb
    if info and info.get('b1', 0) == 0 and info.get('b0', 0) != 0:
        u4 = _s32(info['u4'])
        L.eyelidColor[0] = u4 if u4 >= 0 else L.eyelidColor[1]
        flags = bytes(info['bytes_008'])
        for b in range(min(N_BALLS, len(flags))):
            xb.recolored[b] = flags[b]
        for g, v in enumerate(info['words_208'][:N_GROUPS]):
            xb.group_color[g] = _s32(v)
        cols = info['words_244']
        for b in range(min(N_BALLS, len(flags), len(cols))):
            if flags[b]:
                L.color[b] = _s32(cols[b])
    _clothes_on(pd, was)
    apply_to_scene(pd)
