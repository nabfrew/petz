#!/usr/bin/env python3
"""Breed body-shape edits applied to raw BDT frames at load time, and the per-frame
dynamic leg extension (bit-faithful port of the Petz 4.exe code).

Load time (XBallzData::ModifyRawBallzData 0x004261E0 -> Catz/DogzModifyRawBallzData
0x00431440 / 0x00436100, run once per loaded BDT group, in place on the raw data):
    Catz/DogzUpdateAlignmentList          (NOT here: parent module)
    if body_ext != 0:                     ExtendBody(group, body_ext)
    if leg_ext[0] != 0 or leg_ext[1]!=0:  ExtendLegLength(group, leg_ext[0], leg_ext[1])
    if face_ext != 0:                     ExtendFace(group, face_ext)
    if head_enlarge[0] != 100:            EnlargeHead(group, head_enlarge[0])   (uses [1] inside)
    if ear_ext != 100:                    ExtendEars(group, ear_ext)
    if feet_enlarge[0] != 100:            EnlargeFeet(group, feet_enlarge[0])   (uses [1] inside)
    MoveBallz / ProjectBallz              (NOT here: parent module)
-> catz_modify_group() / dogz_modify_group() do the middle part.

Per displayed frame (XBallzData::DoSpeciesSpecificMods 0x00426680, BallState+0x18 = BallMods):
    if mods[+4] or mods[+8]: Catz/DogzExtendLegLength(BallFrameEx*, mods[+4], mods[+8])
-> catz_extend_leg_length_frame() / dogz_extend_leg_length_frame().

Data model: a frame is {'hdr': [7 x s16], 'balls': [[x, y, z, b6, b7, b8, b9], ...]}; x,y,z are
s16 and are kept wrapped to s16 exactly like the 16-bit stores of the original. None of these
functions touch the frame header (its bbox goes stale; GetCartesianCoordinates recomputes one).

All arithmetic: int32 products, idiv = truncation toward zero, magic /100 and /5 = truncation
toward zero, (a+b)/2 via cdq/sub/sar = truncation toward zero, vector length =
_ftol(sqrt(x*x+y*y+z*z)) = truncation (0x00585200), 16-bit adds/subs wrap.
"""
import math

# ---------------------------------------------------------------- integer helpers


def s16(v):
    return ((int(v) + 0x8000) & 0xFFFF) - 0x8000


def tdiv(a, b):
    """C/x86 integer division (truncate toward zero)."""
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def vlen(v):
    """XBallzData helper 0x004342D0 (and the inlined copies): _ftol(fsqrt(x*x+y*y+z*z))."""
    return int(math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]))


def vsub(a, b):
    """0x00434220 Sub3(dst, a, b): dst = a - b, 16-bit."""
    return [s16(a[0] - b[0]), s16(a[1] - b[1]), s16(a[2] - b[2])]


def vadd_into(p, v):
    """0x004341C0 AddVec(balls, i, v) / 0x00434180 (pfvector version) / 0x004341F0 Add3."""
    p[0] = s16(p[0] + v[0])
    p[1] = s16(p[1] + v[1])
    p[2] = s16(p[2] + v[2])


def vmid(a, b):
    """0x00434280 Mid3(dst, a, b) and inline copies: trunc((a+b)/2) per component, s16 store."""
    return [s16(tdiv(a[0] + b[0], 2)), s16(tdiv(a[1] + b[1], 2)), s16(tdiv(a[2] + b[2], 2))]


def vscale(v, num, den):
    """0x00434320 ScaleVec(v, num, den): if den: v = trunc(v*num/den) (int32), s16 store."""
    if den:
        return [s16(tdiv(v[0] * num, den)), s16(tdiv(v[1] * num, den)), s16(tdiv(v[2] * num, den))]
    return list(v)


def scale_about(balls, center, ball, pct):
    """0x004340E0 ScaleAbout(balls, center, ball, pct) and inline copies:
    b = c + trunc((b - c) * pct / 100), each component, center read fresh, s16 store."""
    c, b = balls[center], balls[ball]
    for k in range(3):
        b[k] = s16(tdiv((b[k] - c[k]) * pct, 100) + c[k])


# ---------------------------------------------------------------- tables

# Default per-ball body area (XSpeciesInfo::InitBodyAreaDefaults 0x00466370 copies these into
# Linez+0x74+4*i).  Tables of {int ball; int area} pairs: cat 0x00599948, dog 0x00599B60.
CAT_BODY_AREA = [3, 2, 1, 1, 15, 15, 1, 15, 12, 12, 11, 11, 10, 9, 8, 8, 5, 5, 5, 4, 4, 4, 5, 4,
                 8, 3, 2, 8, 8, 15, 15, 15, 3, 2, 7, 6, 8, 15, 10, 9, 15, 7, 6, 13, 13, 13, 13, 13,
                 13, 7, 7, 7, 6, 6, 6, 16, 16, 14, 14, 14, 14, 14, 14, 10, 9, 0, 0]
DOG_BODY_AREA = [3, 18, 18, 18, 12, 12, 12, 10, 8, 5, 5, 5, 7, 5, 8, 15, 3, 15, 10, 3, 7, 7, 7, 10,
                 2, 17, 17, 17, 11, 11, 11, 9, 8, 4, 4, 4, 6, 4, 8, 15, 2, 15, 9, 2, 6, 6, 6, 9,
                 1, 1, 1, 15, 8, 15, 8, 15, 15, 13, 13, 13, 13, 13, 13, 16, 16, 0, 0]
# Body-area table 0x005998A0 {char *name; bool isHead; pad[3]} -> isHead (XSpeciesInfo::IsAHeadBall
# 0x004303C0).  Areas: 1 Body 2 RLeg 3 LLeg 4 RHand 5 LHand 6 RFoot 7 LFoot 8 Head 9 RArm 10 LArm
# 11 REar 12 LEar 13 Tail 14 Whisker 15 Jowlz 16 (no name) 17 RBrow 18 LBrow 19 Extra 20 ExtraHead
HEAD_AREAS = frozenset([8, 11, 12, 14, 15, 16, 17, 18, 20])

# Ball roles hard-coded in the species functions (VAs = the function that uses them).
CAT = {
    # CatzExtendBody 0x004332D0: dir = b6 - b3, added to:
    'body_dir': (6, 3),
    'body_full': [3, 43, 44, 45, 46, 47, 48, 26, 25, 33, 32, 1, 0, 42, 41, 52, 53, 54, 49, 50, 51, 34, 35],
    'body_half': 2,
    # CatzExtendFace 0x00433610: dir = b29 - b37, added to (65 twice: original quirk):
    'face_dir': (29, 37),
    'face_list': [37, 40, 7, 31, 30, 55, 56, 4, 5, 57, 58, 59, 60, 61, 62, 65, 65],
    # CatzEnlargeHead 0x004338E0 centre, CatzExtendEars 0x00433A80 centre + balls
    'head_center': 24,
    'ears': [(24, 9), (24, 11)],
    # CatzEnlargeFeet 0x00433C10 (center, ball) in order
    'feet': [(23, 19), (23, 20), (23, 21), (22, 16), (22, 17), (22, 18),
             (42, 52), (42, 53), (42, 54), (41, 49), (41, 50), (41, 51)],
    # CatzExtendLegLength 0x004324C0 (raw) / 0x004316F0 (BallFrameEx)
    'leg_back_mid': (26, 25),
    'leg_back_chains': [(42, 1, 33, 26), (41, 0, 32, 25)],      # root, j1, j2, j3
    'leg_back_list': [3, 43, 44, 45, 46, 47, 48],
    'leg_front_mid': (39, 38),
    # QUIRK: the cat front chains are rooted at the BACK paws 42/41 (dog: front paws 37/13).
    'leg_front_chains': [(42, 64, 13, 39), (41, 63, 12, 38)],  # [ORIG-BUG OB-39]
    'leg_front_list': [10, 11, 8, 9, 15, 28, 14, 27, 24, 29, 7, 40, 31, 30, 55, 56, 36, 37, 6, 4, 5,
                       57, 58, 59, 60, 61, 62, 65, 65],
    'leg_belly': 2,
    'body_area': CAT_BODY_AREA,
}
DOG = {
    # DogzExtendBody 0x00438030
    'body_dir': (50, 49),
    'body_full': [49, 57, 58, 59, 60, 61, 62, 0, 24, 12, 36, 19, 43, 20, 21, 22, 44, 45, 46, 40, 16],
    'body_half': 48,
    # DogzExtendFace 0x00438360
    'face_dir': (53, 55),
    'face_list': [55, 56, 51, 39, 15, 63, 64, 17, 41, 65, 65],
    # DogzEnlargeHead 0x004385E0, DogzExtendEars 0x00438780 (chained: 6 about the NEW 5, 30 about the NEW 29)
    'head_center': 52,
    'ears': [(52, 5), (52, 29), (5, 6), (29, 30)],
    # DogzEnlargeFeet 0x00438A20
    'feet': [(37, 33), (37, 34), (37, 35), (13, 9), (13, 10), (13, 11),
             (36, 44), (36, 45), (36, 46), (12, 20), (12, 21), (12, 22)],
    # DogzExtendLegLength 0x004371F0 (raw) / 0x004363B0 (BallFrameEx)
    'leg_back_mid': (43, 19),
    'leg_back_chains': [(36, 24, 40, 43), (12, 0, 16, 19)],
    'leg_back_list': [49, 57, 58, 59, 60, 61, 62],
    'leg_front_mid': (42, 18),
    'leg_front_chains': [(37, 47, 31, 42), (13, 23, 7, 18)],
    'leg_front_list': [1, 2, 3, 25, 26, 27, 4, 5, 6, 28, 29, 30, 32, 38, 8, 14, 52, 53, 51, 56, 39, 15,
                       63, 64, 54, 55, 50, 17, 41, 65, 65],
    'leg_belly': 48,
    'body_area': DOG_BODY_AREA,
}

# ---------------------------------------------------------------- per-frame steps


def extend_along(balls, sp, key_dir, ext, targets, half=None):
    """Catz/DogzExtendBody, Catz/DogzExtendFace (per frame).
    d = b[a] - b[b] (s16); L = |d|; if L: d = trunc(d * -ext / L) (s16)  [QUIRK: if L == 0 the [ORIG-BUG OB-40]
    raw difference d is added unscaled]; add d to every target; Body only: d = trunc(d/2)
    (DivVec 0x00434250) and add to the 'half' ball."""
    a, b = sp[key_dir]
    d = vsub(balls[a], balls[b])
    n = vlen(d)
    if n:
        d = [s16(tdiv(d[k] * -ext, n)) for k in range(3)]
    for i in targets:
        vadd_into(balls[i], d)
    if half is not None:
        d = [s16(tdiv(d[k], 2)) for k in range(3)]
        vadd_into(balls[half], d)


def _leg_chain(balls, chain, h, leg):
    r, j1, j2, j3 = chain
    v1 = vsub(balls[j1], balls[r])
    v2 = vsub(balls[j2], balls[j1])
    v3 = vsub(balls[j3], balls[j2])
    l1, l2, l3 = vlen(v1), vlen(v2), vlen(v3)
    v1 = vscale(v1, l1 + h, l1)          # foot segment: +leg/5
    v2 = vscale(v2, l2 + leg, l2)        # middle segment: +leg
    v3 = vscale(v3, l3 + leg, l3)        # upper segment: +leg
    for k in range(3):
        balls[j1][k] = s16(balls[r][k] + v1[k])
    for k in range(3):
        balls[j2][k] = s16(balls[j1][k] + v2[k])
    for k in range(3):
        balls[j3][k] = s16(balls[j2][k] + v3[k])


def extend_leg_length(balls, sp, front, back):
    """Catz/DogzExtendLegLength, one frame (identical algorithm for the raw (int,int,int) and the
    BallFrameEx versions; only the order of the final belly add differs, which commutes).
    front = arg2 (LNZ [Leg Extension] line 1 / BallMods+4), back = arg3 (line 2 / BallMods+8)."""
    hf = tdiv(front, 5)          # magic 0x66666667 sar 1 = trunc(/5)
    hb = tdiv(back, 5)
    a, b = sp['leg_back_mid']
    old = vmid(balls[a], balls[b])
    for ch in sp['leg_back_chains']:
        _leg_chain(balls, ch, hb, back)
    new = vmid(balls[a], balls[b])
    dback = vsub(new, old)
    for i in sp['leg_back_list']:
        vadd_into(balls[i], dback)
    a, b = sp['leg_front_mid']
    old = vmid(balls[a], balls[b])
    for ch in sp['leg_front_chains']:
        _leg_chain(balls, ch, hf, front)
    new = vmid(balls[a], balls[b])
    dfront = vsub(new, old)
    for i in sp['leg_front_list']:
        vadd_into(balls[i], dfront)
    vadd_into(balls[sp['leg_belly']], vmid(dfront, dback))


def enlarge_head(balls, sp, pct, balance, body_area, num_ballz):
    """Catz/DogzEnlargeHead: k = pct - balance (Linez+0x118EC - Linez+0x118F0); every base ball
    i < numBallz (XBallzData+0x150) whose body area is a head area is scaled about the head key
    ball by k/100."""
    k = pct - balance
    c = sp['head_center']
    for i in range(num_ballz):
        if body_area[i] in HEAD_AREAS:
            scale_about(balls, c, i, k)


def extend_ears(balls, sp, pct):
    for c, b in sp['ears']:
        scale_about(balls, c, b, pct)


def enlarge_feet(balls, sp, pct, balance):
    k = pct - balance            # Linez+0x118F4 - Linez+0x118F8
    for c, b in sp['feet']:
        scale_about(balls, c, b, k)


# ---------------------------------------------------------------- group drivers


def _lnz_get(lnz, key, default):
    v = lnz.get(key, default)
    return v if v is not None else default


def _modify_group(frames, lnz, sp):
    body = _lnz_get(lnz, 'body_ext', 0)
    face = _lnz_get(lnz, 'face_ext', 0)
    ear = _lnz_get(lnz, 'ear_ext', 100)
    leg = tuple(_lnz_get(lnz, 'leg_ext', (0, 0)))
    head = tuple(_lnz_get(lnz, 'head_enlarge', (100, 0)))
    feet = tuple(_lnz_get(lnz, 'feet_enlarge', (100, 0)))
    area = _lnz_get(lnz, 'body_area', sp['body_area'])
    # each step is a separate pass over all frames of the group, in this order
    if body != 0:
        for f in frames:
            extend_along(f['balls'], sp, 'body_dir', body, sp['body_full'], sp['body_half'])
    if leg[0] != 0 or leg[1] != 0:
        for f in frames:
            extend_leg_length(f['balls'], sp, leg[0], leg[1])
    if face != 0:
        for f in frames:
            extend_along(f['balls'], sp, 'face_dir', face, sp['face_list'])
    if head[0] != 100:
        for f in frames:
            nb = _lnz_get(lnz, 'num_ballz', len(f['balls']))
            enlarge_head(f['balls'], sp, head[0], head[1], area, nb)
    if ear != 100:
        for f in frames:
            extend_ears(f['balls'], sp, ear)
    if feet[0] != 100:
        for f in frames:
            enlarge_feet(f['balls'], sp, feet[0], feet[1])


def catz_modify_group(frames, lnz):
    """CatzModifyRawBallzData 0x00431440 minus alignment/Move/Project. lnz keys: body_ext
    (Linez+0x118D8), face_ext (+0x118DC), ear_ext (+0x118E0), leg_ext (+0x118E4,+0x118E8),
    head_enlarge (+0x118EC,+0x118F0), feet_enlarge (+0x118F4,+0x118F8), optional body_area
    (Linez+0x74 per ball; default CAT_BODY_AREA) and num_ballz (XBallzData+0x150)."""
    _modify_group(frames, lnz, CAT)


def dogz_modify_group(frames, lnz):
    """DogzModifyRawBallzData 0x00436100 minus alignment/Move/Project (same keys)."""
    _modify_group(frames, lnz, DOG)


def catz_extend_leg_length_frame(balls, front, back):
    """CatzExtendLegLength(BallFrameEx*, BallMods+4, BallMods+8) 0x004316F0."""
    extend_leg_length(balls, CAT, front, back)


def dogz_extend_leg_length_frame(balls, front, back):
    """DogzExtendLegLength(BallFrameEx*, BallMods+4, BallMods+8) 0x004363B0."""
    extend_leg_length(balls, DOG, front, back)


# ---------------------------------------------------------------- self-test

SECTIONS = {'[Body Extension]': 'body_ext', '[Face Extension]': 'face_ext', '[Ear Extension]': 'ear_ext',
            '[Leg Extension]': 'leg_ext', '[Head Enlargement]': 'head_enlarge',
            '[Feet Enlargement]': 'feet_enlarge'}
PAIRS = ('leg_ext', 'head_enlarge', 'feet_enlarge')


def parse_shape_lnz(path):
    """Minimal: first int of the first one/two non-comment lines under each shape section."""
    out, cur, vals = {}, None, []

    def flush():
        if cur:
            k = SECTIONS[cur]
            if k in PAIRS:
                out[k] = (vals[0] if vals else 0, vals[1] if len(vals) > 1 else 0)
            elif vals:
                out[k] = vals[0]
    with open(path, encoding='latin1') as fh:
        for line in fh:
            s = line.strip()
            if s.startswith('['):
                flush()
                name = s[:s.index(']') + 1] if ']' in s else s
                cur, vals = (name if name in SECTIONS else None), []
                continue
            s = s.split(';')[0].strip()
            if cur and s:
                tok = s.replace(',', ' ').split()[0]
                try:
                    vals.append(int(tok))
                except ValueError:
                    pass
    flush()
    return out


def _load(resdir, prefix, frame_numbers):
    import os
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from ballz import Ballz
    bz = Ballz(resdir, prefix)
    frames = []
    for fn in frame_numbers:
        hdr, raw = bz.raw_frame(fn)
        balls = []
        for x, y, z, a, b in raw:
            def sb(v):
                return v - 256 if v >= 128 else v
            balls.append([x, y, z, sb(a & 0xFF), sb((a >> 8) & 0xFF), sb(b & 0xFF), sb((b >> 8) & 0xFF)])
        frames.append({'hdr': list(hdr), 'balls': balls})
    return frames


def _selftest():
    import copy
    tests = [('res/Catz_4_Rez', 'CAT', 'res/Catz/Siamese/LNZ/SI.lnz', catz_modify_group, CAT),
             ('res/Dogz_4_Rez', 'DOG', 'res/Dogz/Dachshund/LNZ/DH.lnz', dogz_modify_group, DOG)]
    for resdir, prefix, lnzp, fn, sp in tests:
        lnz = parse_shape_lnz(lnzp)
        frames = _load(resdir, prefix, [0, 1, 2])
        before = copy.deepcopy(frames)
        fn(frames, lnz)
        print('%s with %s: %s' % (prefix, lnzp, lnz))
        show = sorted(set([sp['head_center'], sp['body_half'], sp['leg_belly']] +
                          [c[1] for c in sp['leg_front_chains']] + [c[3] for c in sp['leg_back_chains']] +
                          [sp['face_dir'][1]] + [sp['feet'][0][1]]))
        for i in show:
            print('  ball %2d area %2d  %-20s -> %s' % (i, sp['body_area'][i], before[0]['balls'][i][:3],
                                                       frames[0]['balls'][i][:3]))
        f2 = copy.deepcopy(before[0]['balls'])
        extend_leg_length(f2, sp, 10, 10)
        print('  dynamic leg ext (10,10), front paw chain j1..j3:',
              [(before[0]['balls'][j][:3], f2[j][:3]) for j in sp['leg_front_chains'][0][1:]])


if __name__ == '__main__':
    _selftest()
