#!/usr/bin/env python3
"""XSex: the looks mix of a newborn's Linez (faithful/xsex.js twin), and Linez::StreamOut.

The original's Linez (0x1E274 bytes, docs/reverse-engineering/lnz.md) is modelled field by field (class Lz, the
offsets in the comments); tools/lnz.py's parsed Linez is turned into one by from_lnz (what
Linez::SetValid 0x004493F0 adds at load: the body-area counts, XFurInfo::Init 0x00445F00).

  * XSex::MixTraits 0x00464AB0 (mix_traits) with every helper of the XSex range
    0x004618A0..0x00465030: ResetBeforeMixTraits, InitFromBaseLNZ, SetBaseTexture, MixGeometry
    (CopyBallInfo, CopyLinezInfo, MixClothingAdjustment), MixWhiskers, CleanAfterGeometryTraits
    (FixupEyeSizes, InitAddedBallz, FixupBodyAreas), MixFur (SetBallTextureAndColor, MixFurColors,
    the marking paint balls), MixTongueColor, MixEyeColor / MixEyeLidColor, MixSpot / DoMixSpot
    (the spots: srand(phenotype seed) .. its own draws .. Randomize), CheckForExtraOffset /
    CheckForBaseOffset (the ear offsets), Linez::SetValid.
  * Linez::StreamOut 0x0044A100 (stream_out): the Linez as the LNZ text the pregnancy saves.

The XSex is a Linez (+0) followed by an XBallzQuick of the mother's XBallz (+0x1E274: its ball
sizes +0x188 and the BHD stand frame), a copy of the phenotype (+0x1EBFC: traits, the ancestor
list +0x1EC6C, the seed +0x1EC70), the add-ball sources +0x1EC74 ({Linez, add index, ball}) and the
line sources +0x1EC80 ({Linez, line index})."""
import copy
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

NB = 512
# 0x005998A0 g_BodyAreaTable's isHead flags (index = body area)
AREA_IS_HEAD = [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1]
AREA_NAMES = [None, '[Body Balls]', '[Right Leg Balls]', '[Left Leg Balls]', '[Right Hand Balls]',
              '[Left Hand Balls]', '[Right Foot Balls]', '[Left Foot Balls]', '[Head Balls]',
              '[Right Arm Balls]', '[Left Arm Balls]', '[Right Ear Balls]', '[Left Ear Balls]',
              '[Tail Balls]', '[Whisker Balls]', '[Jowlz Balls]', None, '[Right Brow Balls]',
              '[Left Brow Balls]', '[Extra Balls]', '[Extra Head Balls]']
# ClothingInfo::s_ClothType 0x00618C50 (entry 0 is NULL)
CLOTH_TYPES = [None, 'Shirt', 'Pant', 'Sock_FrontL', 'Sock_FrontR', 'Sock_BackL', 'Sock_BackR',
               'Tail', 'Hat', 'Hat2', 'NoseThing', 'NoseThing2', 'Glasses', 'EarringL', 'EarringR',
               'EarringL2', 'EarringR2']
# FurColor's inverse table 0x0063D7E0 (fur colour -> FurColor index)
FUR_SELF = [0, 1, 2, 3, 4, 5, 8, 9, 10, 11]
FUR_INV = [0] * 14
for _i, _v in enumerate(FUR_SELF):
    FUR_INV[_v] = _i
# XSex::GetEffectiveBaseTongueSize 0x00461C70's table 0x00599780 (cat: [0], [1]; dog: [8], [9]),
# read from the exe by _tongue_sizes()
_TONGUE = None


def c_div(a, b):
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def c_mod(a, b):
    return a - c_div(a, b) * b


def s32(v):
    v &= 0xFFFFFFFF
    return v - (1 << 32) if v & 0x80000000 else v


def in_ramp(c):
    return 9 < c < 0x96


def ramp_index(c):
    """ColorRampIndex 0x004306D0."""
    return (c - 10) // 10 if 10 <= c < 150 else 0


def ramp_base(c):
    """A ramp colour's ramp base ((index * 5 + 5) * 2), other colours unchanged."""
    return (ramp_index(c) * 5 + 5) * 2 if in_ramp(c) else c


def ramp_off(c):
    """FUN_004659D0: (c - 10) % 10 for a ramp colour (the shade inside its ramp), else 0."""
    return c_mod(c - 10, 10) if in_ramp(c) else 0


# ---------------------------------------------------------------------------------- the model

class Tex:
    """An XTexture (TextureLookup copies are new XTexture objects: compared by these fields,
    XSex::GetMyTextureIndexByTextureIndex 0x00463330): +0x18 name, +0xC / +0x10 the size
    arguments (GetBounds 0x0046DDC0 = (0, 0, p1, p2)), +0x11C solid, +0x120 level."""
    __slots__ = ('name', 'p1', 'p2', 'solid', 'level')

    def __init__(self, name, p1, p2, solid, level):
        self.name, self.p1, self.p2, self.solid, self.level = name, p1, p2, solid, level

    def same(self, o):
        return (self is o) or (o is not None and self.name.lower() == o.name.lower() and self.p1 == o.p1
                               and self.p2 == o.p2 and self.solid == o.solid and self.level == o.level)

    def flag(self):
        """Linez::StreamOut's texture flag."""
        if not self.solid:
            return 0
        return 1 if self.level < 0 else (self.level * 5 + 5) * 2


class PB:
    """PaintBallInfo (0x90 bytes): +0 dir (3 doubles), +0x18 diameter, +0x34 texture, +0x38 colour,
    +0x44 flag (byte), +0x48 group, +0x50 base colour, +0x54 outline colour, +0x58 fuzz, +0x68
    outline; the rest ('raw': the other dwords by offset) only travels with operator= 0x00409960."""
    __slots__ = ('dir', 'diameter', 'texture', 'color', 'flag', 'group', 'baseColor',
                 'outlineColor', 'fuzz', 'outline', 'raw')

    def copy(self):
        p = PB()
        p.dir = list(self.dir)
        for k in ('diameter', 'texture', 'color', 'flag', 'group', 'baseColor', 'outlineColor',
                  'fuzz', 'outline'):
            setattr(p, k, getattr(self, k))
        p.raw = dict(self.raw)
        return p


class MG:
    """XFurInfo::MarkingGroup (0x38): +0 type, +4 balls, +0x10 the fixed balls, +0x1C paint refs
    {ball, index, flag byte}, +0x28 the fixed paint refs, +0x34 colour."""
    __slots__ = ('type', 'balls', 'fixed', 'paints', 'fixpaints', 'color')

    def copy(self):
        m = MG()
        m.type, m.color = self.type, self.color
        m.balls, m.fixed = list(self.balls), list(self.fixed)
        m.paints = [list(p) for p in self.paints]
        m.fixpaints = [list(p) for p in self.fixpaints]
        return m


class Fur:
    """XFurInfo (0xB0): +0 the Linez, +4 traits[5] {base ball, ramp base}, +0x2C colour area ->
    trait [15], +0x68 BallFurInfo {trait, ball}, +0x74 fur pattern add balls (bytes), +0x80 marking
    groups, +0x8C / +0x90 marking / spot factor, +0x94 per-ball trait + 0xE, +0xA0 per-ball marking
    group, +0xAC initialised."""

    def __init__(self):
        self.traits = [[-1, -1] for _ in range(5)]
        self.cat = [-1] * 15
        self.bfi = []
        self.pat = []
        self.marks = []
        self.mf = self.sf = 100
        self.ballTrait = []
        self.ballGroup = []
        self.inited = False

    def copy(self):
        """Linez::Copy 0x0044DC80's XFurInfo copy."""
        f = Fur()
        f.traits = [list(t) for t in self.traits]
        f.cat = list(self.cat)
        f.bfi = [list(b) for b in self.bfi]
        f.pat = list(self.pat)
        f.marks = [m.copy() for m in self.marks]
        f.mf, f.sf = self.mf, self.sf
        f.ballTrait = list(self.ballTrait)
        f.ballGroup = list(self.ballGroup)
        f.inited = self.inited
        return f

    def is_pattern(self, ball, nb):
        """The ball is a fur pattern add ball (Linez::IsBallPartOf 0x00448970's test)."""
        i = ball - nb
        return ball >= nb and i < len(self.pat) and self.pat[i]


class Lz:
    """The Linez (fields by offset, docs/reverse-engineering/lnz.md)."""

    def __init__(self):
        self.valid = False                      # +0x04
        self.nb = -1                            # +0x08
        self.na = 0                             # +0x0C
        self.na2 = 0                            # +0x10
        self.ver = 1                            # +0x14
        self.species = 0                        # +0x18
        self.areaCount = [0] * 21               # +0x1C
        self.headTotal = 0                      # +0x70
        self.bodyArea = [0] * NB                # +0x74
        self.keyBalls = [-1] * 10               # +0x874
        self.kbFlags = [False] * 3              # +0x89C
        self.eyes = [-1] * 4                    # +0x8A0 right eye, left eye, right iris, left iris
        self.textures = []                      # +0x8CC (count +0x8D0), Tex or None
        self.ntex = 0                           # +0x8D8
        self.tex = [-1] * NB                    # +0x8DC + i*20
        self.rot = [True] * NB                  # +0x8E0
        self.paint = [[] for _ in range(NB)]    # +0x8E4 (count +0x8E8)
        self.bs = [0] * 0x4D                    # +0x30DC BallState (0x134 bytes; [57] the sprite list)
        self.bs[0x28] = -2
        self.adj = None                         # +0x3210 ClothingAdjustment: 17 x [valid, x, y, z, scale]
        self.fur = None                         # +0x3214 XFurInfo
        self.clothing = None                    # +0x3218 Clothing (the parsed flat / add lists)
        self.ints = [1, 0, 0, -1, 0, 0, 0, 1]   # +0x3220 .. +0x323C (draw linez before ballz ..)
        self.sounds = ''                        # +0x3240
        self.breedName = ''                     # +0x3344
        self.littleOne = ''                     # +0x33A8
        self.additionalFrames = ''              # +0x34AC
        self.headRot = [-80, 80]                # +0x35B0
        self.headTilt = [-75, 75]               # +0x35B8
        self.eyelid = [244, 244, -1]            # +0x35C0
        self.omit = [False] * NB                # +0x35CC
        self.nlines = 0                         # +0x37CC
        self.nlines2 = 0                        # +0x37D0
        self.specs = []                         # +0x37D4: [start, end, fuzz, startThick, endThick,
        #                                         color, left, right, A, B]
        self.ballLines = [[] for _ in range(NB)]  # +0x87D4 + i*40: the line indices (bytes)
        self.ballLineFlag = [[0, 0] for _ in range(NB)]  # +0x87F8 / +0x87F9
        self.color = [248] * NB                 # +0xD7D4
        self.baseColor = [248] * NB             # +0xDFD4
        self.outlineColor = [244] * NB          # +0xE7D4
        self.outlineType = [2] * NB             # +0xEFD4
        self.group = [-1] * NB                  # +0xF7D4
        self.unused = list(range(15))           # +0xFFD4 / +0xFFD8
        self.whiskers = [[0, 0, 0] for _ in range(16)]  # +0x10014
        self.ballWhiskers = [[] for _ in range(NB)]     # +0x100D4 + i*12
        self.ext = [0, 0, 100]                  # +0x118D8 body, face, ear
        self.leg = [0, 0]                       # +0x118E4
        self.head = [100, 0]                    # +0x118EC
        self.feet = [100, 0]                    # +0x118F4
        self.scales = [100, 130]                # +0x118FC
        self.thin = [0] * NB                    # +0x11904
        self.fat = [0] * NB                     # +0x12104
        self.moves = []                         # +0x12904: [ball, x, y, z, key2]
        self.sizeBaseUsed = False               # +0x15108
        self.numAddGroups = 0                   # +0x1510C
        self.adds = []                          # +0x15110: 14 ints (base x y z color outline fuzz
        #                                         group outlineType size area addGroup texture sizeBase)
        self.projUsesAdd = False                # +0x1B268
        self.projects = []                      # +0x1B270: [stationary, projected, amount]
        self.fuzz = [1] * NB                    # +0x1CA70
        self.sizeDiff = [0] * NB                # +0x1D270
        self.port_path = ''
        self.port_seed = 0

    def copy_from(self, o):
        """Linez::Copy 0x0044DC80 (with true: the whole tail block): every field, the XFurInfo,
        ClothingAdjustment and textures copied (the LinezCache Set; the clothing copy-constructed)."""
        for k, v in o.__dict__.items():
            if k in ('paint',):
                self.paint = [[p.copy() for p in pl] for pl in v]
            elif k == 'fur':
                self.fur = v.copy() if v is not None else None
            elif k == 'adj':
                self.adj = [list(e) for e in v] if v is not None else None
            elif k in ('specs', 'adds', 'moves', 'projects', 'whiskers', 'ballLines', 'ballWhiskers',
                       'ballLineFlag'):
                setattr(self, k, [list(x) for x in v])
            elif isinstance(v, list):
                setattr(self, k, list(v))
            else:
                setattr(self, k, v)
        return self

    # Linez::IsBallPartOf 0x00448970 (vslot 4) over XSpeciesInfo::IsBallPartOf 0x00466750
    def is_part(self, ball, trait):
        a = self.bodyArea[ball] if 0 <= ball < NB else 0
        r = False
        if trait == 3:
            r = a in (11, 12)
        elif trait == 4:
            r = bool(AREA_IS_HEAD[a]) and a not in (11, 12, 14) if a < 21 else False
        elif trait == 5:
            r = a == 14
        elif trait == 6:
            r = a in (4, 5, 6, 7)
        elif trait == 7:
            r = a in (2, 3, 9, 10)
        elif trait == 8:
            r = a == 13
        elif trait == 9:
            r = a == 1
        f = self.fur
        if trait == 10:
            return bool(f is not None and ball >= self.nb and f.is_pattern(ball, self.nb))
        if r and f is not None and ball >= self.nb and f.is_pattern(ball, self.nb):
            r = False
        return r

    def trait_of(self, ball):
        """XSpeciesInfo::GetTraitFromBall 0x00466840: the first trait 3..10 the ball is part of, else
        0x19."""
        for t in range(3, 11):
            if self.is_part(ball, t):
                return t
        return 0x19

    def ball_move(self, ball, key2=-1):
        """Linez::GetBallMove 0x00449250 -> the record (a list) or None."""
        if key2 < 0:
            key2 = ball
        for m in self.moves:
            if m[0] == ball and m[4] == key2:
                return m
        return None

    def add_line_spec(self, i):
        """Linez::AddLineSpec 0x0044D930: the spec's index on both ends' lists (bytes)."""
        sp = self.specs[i]
        for b in (sp[0], sp[1]):
            self.ballLines[b].append(i & 0xFF)
        if sp[9]:
            self.ballLineFlag[sp[0]][0] = 1
            self.ballLineFlag[sp[1]][0] = 1
        self.ballLineFlag[sp[0]][1] = 0
        self.ballLineFlag[sp[1]][1] = 0

    def init_added_ballz(self):
        """Linez::InitAddedBallz(0, na) 0x0044D400 (+ CleanupTextureInfo 0x00449160)."""
        nb = self.nb
        if self.na > 0:
            for k in range(self.na):
                r = self.adds[k]
                b = nb + k
                self.color[b] = self.baseColor[b] = r[4]
                self.outlineColor[b] = r[5]
                self.fuzz[b] = r[6]
                self.group[b] = r[7]
                self.outlineType[b] = r[8]
                self.tex[b] = r[12]
                self.bodyArea[b] = r[10]
            self.cleanup_texture_info()
        self.numAddGroups = 0
        for k in range(self.na):
            if self.numAddGroups < self.adds[k][11] + 1:
                self.numAddGroups = self.adds[k][11] + 1

    def cleanup_texture_info(self):
        """Linez::CleanupTextureInfo 0x00449160: a ball's texture whose entry is NULL -> -1; the
        balls past nb + na: texture -1, rotate, no paint balls."""
        n = self.nb + self.na
        for i in range(max(n, 0)):
            t = self.tex[i]
            if t >= 0 and (t >= len(self.textures) or self.textures[t] is None):
                self.tex[i] = -1
        for i in range(max(n, 0), NB):
            self.tex[i] = -1
            self.rot[i] = True
            self.paint[i] = []

    def calc_unused(self):
        """Linez::CalcUnusedColorAreas 0x0044D4F0."""
        if self.nb <= 0:
            self.unused = list(range(15))
            return
        used = [0] * 15
        for i in range(self.nb + self.na2):
            g = self.group[i]
            if 0 <= g < 15:
                used[g] += 1
            for p in self.paint[i]:
                if 0 <= p.group < 15:
                    used[p.group] += 1
        self.unused = [g for g in range(15) if used[g] == 0]

    def fixup_body_areas(self):
        """Linez::FixupBodyAreas 0x004493A0 + XSpeciesInfo::FixupBodyAreas 0x00466540."""
        for w in self.whiskers:
            if w[0] == w[1]:
                break
            self.bodyArea[w[1]] = 14
            if w[1] >= self.nb:
                self.adds[w[1] - self.nb][10] = 14
        self.count_areas()

    def count_areas(self):
        c = [0] * 21
        for i in range(self.nb + self.na):
            c[self.bodyArea[i]] += 1
        self.areaCount = c
        self.headTotal = sum(c[a] for a in (8, 11, 12, 14, 15, 16, 17, 18, 20))

    def set_valid(self):
        """Linez::SetValid 0x004493F0."""
        self.init_added_ballz()
        self.calc_unused()
        self.baseColor = list(self.color)
        self.valid = True
        if self.fur is not None:
            fur_init(self.fur, self)

    def file_name(self):
        return self.port_path


# ------------------------------------------------------------------------------ XFurInfo

def fur_init(f, L):
    """XFurInfo::Init 0x00445F00 (+ FixupBalls 0x004460B0, FixupPaintBalls 0x00446270)."""
    n = L.nb + L.na
    f.ballTrait = [0] * n
    for i in range(n):
        g = L.group[i]
        t = -1
        for b in f.bfi:                               # GetBallFurInfo 0x00445ED0
            if b[1] == i:
                t = b[0]
                break
        if g >= 0:
            if f.cat[g] >= 0:
                t = f.cat[g]
            elif t < 0:
                t = 0
        f.ballTrait[i] = t + 0xE
    f.ballGroup = [-1] * n
    for gi, m in enumerate(f.marks):
        for b in m.balls:
            f.ballGroup[b] = gi
    f.inited = True
    for m in f.marks:
        _fixup_balls(f, L, m)
        _fixup_paint_balls(f, L, m)


def base_color_at(L, b):
    """baseColor[b] for a fur trait's base ball b: a trait without one (-1) reads the dword before
    baseColor[0], color[511] [ORIG-BUG OB-90]."""
    return L.baseColor[b] if b >= 0 else L.color[NB - 1]


def _trait_base_color(f, L, ball):
    """baseColor[traits[ballTrait[ball] - 0xE].base] (the ball's fur trait colour)."""
    t = f.ballTrait[ball] - 0xE
    if t < 0:
        raise ValueError('XFurInfo: ball %d has no fur trait (the original reads before the object)' % ball)
    return base_color_at(L, f.traits[t][0])


def _fixup_balls(f, L, m):
    m.color = -1
    m.fixed = []
    for b in m.balls:
        c = _trait_base_color(f, L, b)
        if in_ramp(c):
            c = (ramp_index(c) + 1) * 10
        c2 = L.baseColor[b]
        if c == c2 or (in_ramp(c) and in_ramp(c2) and (c - 10) // 10 == ramp_index(c2)):
            f.ballGroup[b] = -1
        else:
            m.color = ramp_base(L.baseColor[b])
            m.fixed.append(b)


def _fixup_paint_balls(f, L, m):
    m.fixpaints = []
    for (b, i, flag) in m.paints:
        if i < len(L.paint[b]):
            p = L.paint[b][i]
            c = ramp_base(p.color)
            c2 = -1
            if p.group >= 0:
                c2 = ramp_base(_trait_base_color(f, L, b))
            if m.color < 0 and c != c2:
                m.color = c
            if c != m.color:
                flag = (flag & ~0xFF) | 1
            m.fixpaints.append([b, i, flag])
    if m.type == 1 and len(m.fixed) < 1:
        m.fixpaints = []


def is_marking_paint(f, ball, idx):
    """XFurInfo::IsMarkingPaintBall 0x00445C70."""
    for m in f.marks:
        for p in m.paints:
            if p[0] == ball and p[1] == idx:
                return True
    return False


def marking_area(f, L, m):
    """XFurInfo::GetMarkingGroupBodyArea 0x004648F0."""
    if m.type == 1 and len(m.fixpaints) + len(m.fixed) > 0:
        return L.bodyArea[m.fixed[0]]
    return 0


# ------------------------------------------------------------------------------ from tools/lnz.py

def from_lnz(P):
    """tools/lnz.py's Linez -> Lz, with what the load adds (Linez::SetValid 0x004493F0 at the end of
    ReallyLoadLinezFile: InitAddedBallz, CalcUnusedColorAreas, base colour, XFurInfo::Init;
    XSpeciesInfo::FixupBodyAreas' counts)."""
    import lnz as LZ
    L = Lz()
    L.nb = P.numBallz
    L.na = L.na2 = P.numAddBallz
    L.ver, L.species = P.lnzVersion, P.species
    L.bodyArea = list(P.bodyArea)
    L.keyBalls = [P.keyBalls[k] for k in LZ.KEY_BALLS]
    L.kbFlags = [bool(P.hasTongue), bool(P.hasChin), bool(P.hasJaw)]
    L.eyes = [P.eyes[k] for k in ('rightEye', 'leftEye', 'rightIris', 'leftIris')]
    L.textures = [Tex(t['file'], t['p1'], t['p2'], bool(t['solid']), t['level']) for t in P.textureList]
    L.ntex = len(L.textures)
    L.tex = list(P.ballTexture)
    L.rot = list(P.textureRotate)
    L.paint = [[_pb_from(p) for p in pl] for pl in P.paintBallz]
    hs = P.headShot
    if hs is not None:
        bs = L.bs
        bs[5] = hs['scale']
        bs[0], bs[16], bs[18], bs[17] = hs['frame'], hs['rotation'], hs['roll'], hs['tilt']
        for i, k in ((21, 'headRotation'), (22, 'headTilt'), (23, 'headCock')):
            if hs[k] is not None:
                bs[i] = hs[k]
        r, l_ = hs['eyelidHeight']
        if r is not None:
            bs[28] = r
        if l_ is not None:
            bs[29] = l_
        a, b = hs['eyelidTilt']
        if a is not None:
            bs[25] = a
        if b is not None:
            bs[24] = b
        if hs['eyeTarget'] is not None:
            bs[32], bs[33] = hs['eyeTarget']
            bs[34] = 1
    if P.clothingAdjust:
        adj = [[0, 0, 0, 0, 1.0] for _ in range(17)]
        for name, e in P.clothingAdjust.items():
            s = e['slot']
            if s < 17:
                adj[s] = [1, e['offset'][0], e['offset'][1], e['offset'][2], e['scale']]
        L.adj = adj
    if P.flatClothing or P.addClothing:
        L.clothing = {'flat': [dict(c) for c in P.flatClothing], 'add': [dict(c) for c in P.addClothing]}
    L.ints = [P.drawLinezBeforeBallz, P.circleRenderMode, P.lineRenderMode, P.defaultGlueBall,
              P.zShadeSlope, P.forceToFemale, P.forceToMale, P.drawSmallBalls]
    L.sounds, L.breedName, L.littleOne, L.additionalFrames = (P.sounds, P.breedName, P.littleOne,
                                                              P.additionalFrames)
    L.headRot, L.headTilt = list(P.headRotationLimits), list(P.headTiltLimits)
    L.eyelid = list(P.eyelidColor)
    L.omit = list(P.omit)
    L.specs = [[s['start'], s['end'], s['fuzz'], s['startThick'], s['endThick'], s['color'],
                s['leftColor'], s['rightColor'], s['field20'], 1 if s['field24'] else 0]
               for s in P.lineSpecs]
    L.nlines = L.nlines2 = len(L.specs)
    L.ballLines = [list(x) for x in P.ballLines]
    for sp in L.specs:
        if sp[9]:
            L.ballLineFlag[sp[0]][0] = L.ballLineFlag[sp[1]][0] = 1
    L.color, L.baseColor = list(P.color), list(P.baseColor)
    L.outlineColor, L.outlineType, L.group = list(P.outlineColor), list(P.outlineType), list(P.group)
    L.whiskers = [list(w) for w in P.whiskers]
    for i, w in enumerate(L.whiskers):
        if w[0] == w[1]:
            break
        L.ballWhiskers[w[0]].append(i)
    L.ext = [P.bodyExtension, P.faceExtension, P.earExtension]
    L.leg, L.head, L.feet = list(P.legExtension), list(P.headEnlargement), list(P.feetEnlargement)
    L.scales = list(P.defaultScales)
    L.thin, L.fat = list(P.thin), list(P.fat)
    L.moves = [[m['ball'], m['x'], m['y'], m['z'], m['key2']] for m in P.moves]
    L.sizeBaseUsed = bool(P.addBallSizeBaseUsed)
    L.adds = [[a['base'], a['x'], a['y'], a['z'], a['color'], a['outlineColor'], a['fuzz'], a['group'],
               a['outline'], a['ballSize'], a['bodyArea'], a['addGroup'], a['texture'], a['sizeBaseBall']]
              for a in P.addBalls]
    L.projUsesAdd = bool(P.projectUsesAddBalls)
    L.projects = [[p['stationary'], p['projected'], p['amount']] for p in P.projectBalls]
    L.fuzz, L.sizeDiff = list(P.fuzz), list(P.sizeDiff)
    if P.fur is not None:
        L.fur = _fur_from(P.fur, L.nb)
    L.port_path = getattr(P, 'port_path', '')
    L.port_seed = getattr(P, 'port_seed', 0)
    L.cleanup_texture_info()
    L.count_areas()
    L.set_valid()
    return L


def _pb_from(p):
    q = PB()
    q.dir = list(p['dir'])
    q.diameter, q.texture, q.color = p['diameter'], p['texture'], p['color']
    q.flag = 1 if p['flag44'] else 0
    q.group, q.baseColor, q.outlineColor = p['group'], p['baseColor'], p['outlineColor']
    q.fuzz, q.outline = p['fuzz'], p['outline']
    q.raw = {}
    return q


def _fur_from(d, nb):
    f = Fur()
    for k in range(5):
        t = d['traits'][k]
        f.traits[k] = [-1 if t['baseBall'] is None else t['baseBall'],
                       -1 if t['rampBase'] is None else t['rampBase']]
    f.cat = list(d['colorAreaTrait'])
    f.bfi = [list(x) for x in d['excluded']]
    for i in d['patternAddBalls']:
        while len(f.pat) <= i:
            f.pat.append(0)
        f.pat[i] = 1
    for g in d['markings']:
        m = MG()
        m.type = g['groupType']
        m.balls = list(g['balls'])
        m.paints = [[b, p, 0] for b, p in g['paintBalls']]
        m.fixed, m.fixpaints, m.color = [], [], -1
        f.marks.append(m)
    # [Marking Factor] / [Spot Factor]: clamped to GetStaticInfo(0x13 / 0x14) = (0, 100)
    f.mf = 100 if d['markingFactor'] is None else max(0, min(100, d['markingFactor']))
    f.sf = 100 if d['spotFactor'] is None else max(0, min(100, d['spotFactor']))
    return f


# ------------------------------------------------------------------------------ Linez::StreamOut

def fmt_double(v):
    """ostream::operator<<(double) 0x780A5A63 (MSVCIRT: precision 6, no flags -> sprintf "%.6g";
    MSVCRT writes the exponent with three digits).  PORT: NaN / infinity as MSVCRT's "-1.#IND" /
    "1.#INF" (no breed LNZ has one: not observed)."""
    if v != v:
        return '-1.#IND'
    if v in (float('inf'), float('-inf')):
        return '1.#INF' if v > 0 else '-1.#INF'
    s = '%.6g' % v
    if 'e' in s:
        m, x = s.split('e')
        s = m + 'e' + x[0] + x[1:].lstrip('0').rjust(3, '0')
    return s


def stream_out(L):
    """Linez::StreamOut 0x0044A100 -> the text (lines joined by '\\n', each ended by endl).
    The clothing (+0x3218) is streamed only when Clothing::TakeOffAll returns the XBallz it was
    worn on: never for a mated Linez (the ancestors are loaded without one)."""
    o = []
    w = o.append
    if L.ntex > 0:
        w('[Texture List]')
        for i in range(L.ntex):
            t = L.textures[i]
            if t is not None:
                w('%s %d %d %d' % (t.name, t.flag(), t.p1, t.p2))
    # GetOneIntVal 0x00449880 (the version forced to 2 while streaming)
    ints = [('[Num Ballz]', L.nb), ('[Lnz Version]', 2), ('[Species]', L.species),
            ('[Draw Linez Before Ballz]', L.ints[0]), ('[Circle Render Mode]', L.ints[1]),
            ('[Line Render Mode]', L.ints[2]), ('[Default Glue Ball]', L.ints[3]),
            ('[Z Shade Slope]', L.ints[4]), ('[Force To Female]', L.ints[5]),
            ('[Force To Male]', L.ints[6]), ('[Draw Small Balls]', L.ints[7]),
            ('[Body Extension]', L.ext[0]), ('[Face Extension]', L.ext[1]),
            ('[Ear Extension]', L.ext[2])]
    for name, v in ints:
        w(name)
        w('%d' % v)
    for name, v in (('[Sounds]', L.sounds), ('[Breed Name]', L.breedName),
                    ('[Little one]', L.littleOne), ('[Additional Frames]', L.additionalFrames)):
        if v:
            w(name)
            w(v)
    for name, v in (('[Leg Extension]', L.leg), ('[Head Enlargement]', L.head),
                    ('[Feet Enlargement]', L.feet), ('[Default Scales]', L.scales)):
        w(name)
        w('%d' % v[0])
        w('%d' % v[1])
    for name, v in (('[Head Rotation Limits]', L.headRot), ('[Head Tilt Limits]', L.headTilt)):
        w(name)
        w('%d %d' % (v[0], v[1]))
    if not all(L.rot):
        w('[No Texture Rotate]')
        if any(L.rot):
            for i in range(L.na + L.nb):
                if not L.rot[i]:
                    w('%d' % i)
        else:
            w('-1')
    bs = L.bs
    if bs[5] > 0:
        w('[Head Shot]')
        for i in (0, 16, 18, 17, 21, 22, 23):
            w('%d' % bs[i])
        w('%d %d' % (bs[28], bs[29]))
        w('%d %d' % (bs[25], bs[24]))
        w('%d %d' % (bs[32], bs[33]))
    w('[256 Eyelid Color]')
    w('%d %d' % (L.eyelid[0], L.eyelid[2]))
    if L.na > 0:
        w('[Add Ball]')
        for k in range(L.na):
            r = L.adds[k]
            w('%d %d %d %d %d %d 0 %d %d %d %d %d %d %d %d' % tuple(r[0:6] + r[6:14]))
    top = 0
    for i in range(NB, 0, -1):
        if L.thin[i - 1] or L.fat[i - 1]:
            top = i
            break
    if top > 0:
        w('[Thin/Fat]')
        for i in range(top):
            if L.thin[i] or L.fat[i]:
                w('%d %d %d' % (i, L.thin[i], L.fat[i]))
    if L.moves:
        w('[Move]')
        for m in L.moves:
            w('%d %d %d %d %d' % tuple(m))
    if L.projects:
        w('[Project Ball]')
        for p in L.projects:
            w('%d %d %d' % tuple(p))
    # XSpeciesInfo::StreamOut 0x004665B0
    if L.species == 0:
        for a in range(1, 21):
            if AREA_NAMES[a] and L.areaCount[a] > 0:
                w(AREA_NAMES[a])
                for i in range(L.nb):
                    if L.bodyArea[i] == a:
                        w('%d' % i)
    w('[Eyes]')
    w('%d %d' % (L.eyes[0], L.eyes[1]))
    w('%d %d' % (L.eyes[2], L.eyes[3]))
    nk = 0
    for i in range(10, 0, -1):
        if L.keyBalls[i - 1] != -1:
            nk = i
            break
    if nk > 0:
        w('[Key Balls]')
        for i in range(nk):
            w('%d' % L.keyBalls[i])
    w('[Omissions]')
    for i in range(L.na + L.nb):
        if L.omit[i]:
            w('%d' % i)
    if L.nlines > 0:
        w('[Linez]')
        for i in range(L.nlines):
            s = L.specs[i]
            w('%d %d %d %d %d %d %d %d %d %d' % (s[0], s[1], s[2], s[5], s[6], s[7], s[3], s[4], s[8],
                                                 s[9] & 0xFF))
    w('[Ballz Info]')
    for i in range(L.nb):
        w('%d %d 0 %d %d %d %d %d' % (L.baseColor[i], L.outlineColor[i], L.fuzz[i], L.outlineType[i],
                                      L.sizeDiff[i], L.group[i], L.tex[i]))
    if L.whiskers[0][0] != L.whiskers[0][1]:
        w('[Whiskers]')
        for wh in L.whiskers:
            if wh[0] == wh[1]:
                break
            w('%d %d ' % (wh[0], wh[1]))
    n = L.na + L.nb
    first = 0
    while first < n and not len(L.paint[first]) > 0:
        first += 1
    if first < n:
        w('[Paint Ballz]')
        for i in range(first, n):
            for p in L.paint[i]:
                w('%d %d %s %s %s %d %d %d %d %d %d %d' % (
                    i, p.diameter, fmt_double(p.dir[0]), fmt_double(p.dir[1]), fmt_double(p.dir[2]),
                    p.color, p.outlineColor, p.fuzz, p.outline, p.group, p.texture, p.flag & 0xFF))
    if L.adj is not None:                       # ClothingAdjustment::StreamOut 0x004061D0
        w('[Adjust Clothing]')
        for k in range(17):
            e = L.adj[k]
            if e[0]:
                w('%s %d %d %d %s' % (CLOTH_TYPES[k], e[1], e[2], e[3], fmt_double(e[4])))
    f = L.fur
    if f is not None:                           # XFurInfo::StreamOut 0x00445AD0
        w('[Fur Color Areas]')
        for p in range(5):
            if f.traits[p][0] >= 0:
                s = '%d %d' % (p + 1, f.traits[p][0])
                if f.traits[p][1] >= 0:
                    s += ' rampbase: %d' % (f.traits[p][1] + 1)
                for a in range(15):
                    if f.cat[a] == p:
                        s += ' %d' % a
                for b in f.bfi:
                    if b[0] == p:
                        s += ' -%d' % b[1]
                w(s)
        if len(f.pat) > 0:
            w('[Fur Pattern Balls]')
            s = 'addballs:'
            for i, v in enumerate(f.pat):
                if v:
                    s += ' %d' % (i + L.nb)
            w(s)
    return '\n'.join(o) + '\n'


# ------------------------------------------------------------------------------ XSex

TONGUE_SIZES = [20, 23, 13, 16, 20, 23, 20, 23]     # 0x00599780 (GetEffectiveBaseTongueSize)
HEAD_SPECIAL = (-1, -4, -3)                          # CalcOutlineColor's draw modes


def calc_outline_color(oc, c, mode, flag):
    """XSex::CalcOutlineColor 0x00461D50 (vslot 0x20)."""
    if oc >= 0:
        if in_ramp(oc) and in_ramp(c) and (oc - 10) // 10 == (c - 10) // 10:
            if flag or mode in HEAD_SPECIAL:
                return -1
        if mode not in HEAD_SPECIAL:
            return 244                 # (non-ramp, non-black: a "# WARNING" log line)
    return -1


class Mother:
    """XBallzQuick of the mother's XBallz (DoLnzMate's 4th argument: PetSprite +0x3080): the BHD
    ball sizes (XBallzData +0x188) and the stand frame (GetRawStandFrame 0x00428F10: frame
    firstFrame + BHD +0x10)."""

    def __init__(self, prefix):
        import ballz as BZ
        import struct
        d = {'CAT': 'Catz_4_Rez', 'DOG': 'Dogz_4_Rez'}[prefix]
        self.bz = BZ.Ballz(os.path.join(BZ.ROOT, 'res', d), prefix)
        b = self.bz.bhd
        self.sizes = list(struct.unpack_from('<%dh' % b.num_ballz, b.data, 0x26)) + [0] * (NB - b.num_ballz)
        self.prefix = prefix
        self._stand = None

    def stand(self):
        if self._stand is None:
            b = self.bz.bhd
            if s32(b.unk10) < 0:
                raise ValueError('GetRawStandFrame: no stand frame (NULL)')
            self._stand = self.bz.raw_frame(b.first_frame + b.unk10)[1]
        return self._stand


_MOTHERS = {}


def mother_of(species):
    p = 'DOG' if species == 2 else 'CAT'
    if p not in _MOTHERS:
        _MOTHERS[p] = Mother(p)
    return _MOTHERS[p]


class XSex:
    """XSex (vtable 0x005997A4): the Linez being mixed (self.L) and its tail: the phenotype copy
    (t, anc as Lz, seed), the add-ball sources [Linez, add index, ball] and the line sources
    [Linez, line index]; m: the mother's XBallzQuick."""

    def __init__(self, t, anc, seed, m):
        self.t = list(t)
        self.anc = anc
        self.seed = seed
        self.m = m
        self.L = Lz()
        self.srcs = []
        self.lsrcs = []
        self.log = []

    # -- helpers on the ancestors ------------------------------------------------------------
    def int_val(self, t):
        import genetics as G
        return G.get_int_val(t, self.t[t])

    def my_ball(self, b, A):
        """XSex::FindMyBallIndex 0x00462BD0 (vslots 0x3C / 0x40)."""
        if b < A.nb:
            return b
        idx = b - A.nb
        for k in range(10, self.L.na):
            s = self.srcs[k]
            if s[0] is A and s[1] == idx:
                return self.L.nb + k
        return -1

    def fur_area(self, A, b):
        """XSex::GetFurColorTraitArea 0x00461E10 (vslot 0x24)."""
        if A.fur is None:
            return 0 if A.group[b] >= 0 else -1
        return A.fur.ballTrait[b] - 0xE

    def tongue_size(self, b):
        """XSex::GetEffectiveBaseTongueSize 0x00461C70 (vslot 0x1C)."""
        sp = self.L.species
        i = sp * 2 - ((8 if sp != 1 else 0) + 0x37) + b
        if not 0 <= i < len(TONGUE_SIZES):
            raise ValueError('GetEffectiveBaseTongueSize: table index %d' % i)
        return TONGUE_SIZES[i]

    def size_diff(self, b, sd, A):
        """XSex::CalcBallSizeDiff 0x00461CA0 (vslot 0x18)."""
        a = A.bodyArea[b]
        if AREA_IS_HEAD[a]:
            f = A.head[1] + A.head[0]
        elif a in (4, 5, 6, 7):
            f = A.feet[1] + A.feet[0]
        else:
            f = 100
        s = self.m.sizes[b]
        r = c_div(s * f, 100)
        if s < 1:
            if a == 16:
                r = s = self.tongue_size(b)
            else:
                r = s = 0
        return c_div((sd + r) * A.scales[1], A.scales[0]) - s

    # -- textures ----------------------------------------------------------------------------
    def _add_texture(self, t):
        L = self.L
        L.textures.append(Tex(t.name, t.p1, t.p2, t.solid, t.level))
        L.ntex += 1
        return len(L.textures) - 1

    def tex_by_index(self, ti, A):
        """XSex::GetMyTextureIndexByTextureIndex 0x00463330 (vslot 0x48)."""
        if ti < 0:
            return -1
        p = A.textures[ti] if ti < len(A.textures) else None
        if p is None:
            raise ValueError('GetMyTextureIndexByTextureIndex: NULL texture (Petz exception 4)')
        for i in range(len(self.L.textures) - 1, -1, -1):
            q = self.L.textures[i]
            if q is not None and q.same(p):
                return i
        return self._add_texture(p)

    def my_texture(self, b, A):
        """XSex::GetMyTextureIndex 0x00463190 (vslot 0x44); b < 0: SetBaseTexture 0x00463550."""
        if b >= 0:
            return self.tex_by_index(A.tex[b], A)
        if self.L.ntex == 0:
            p = A.textures[0] if A.textures else None
            if p is None:
                raise ValueError('GetMyTextureIndex: no base texture (Petz exception 4)')
            self._add_texture(p)
        return 0

    def texture_info(self, b, A):
        """XSex::SetMyTextureInfo 0x00463520 (vslot 0x4C) -> (texture, rotate)."""
        tex = self.my_texture(b, A)
        # PORT: b = -1 (MixTongueColor of an ancestor without a tongue ball) reads the rotate byte
        # 0x14 bytes before ball 0's (+0x8CC, the texture vector's pointer: never 0 here) -> True
        # [ORIG-BUG OB-92]
        rot = A.rot[b] if b >= 0 else True
        return tex, rot

    # -- ResetBeforeMixTraits / InitFromBaseLNZ ----------------------------------------------
    def reset(self):
        """XSex::ResetBeforeMixTraits 0x004618A0 (vslot 0xC)."""
        L = self.L
        L.adj = None
        f = Fur()
        L.fur = f
        L.clothing = None                       # its flat / add lists emptied
        L.littleOne = ''
        L.textures = []
        L.ntex = 0
        L.tex = [-1] * NB
        L.rot = [True] * NB
        L.paint = [[] for _ in range(NB)]
        for i in range(max(L.nb, 0)):
            if L.bodyArea[i] > 0:
                L.omit[i] = False
        L.ver = 2
        L.nlines = L.nlines2 = 0
        L.specs = []
        L.ballLines = [[] for _ in range(NB)]
        L.ballLineFlag = [[0, 0] for _ in range(NB)]
        L.whiskers = [[0, 0, 0] for _ in range(16)]
        L.ballWhiskers = [[] for _ in range(NB)]
        L.ext = [0, 0, 100]
        L.leg = [0, 0]
        L.head = [100, 0]
        L.feet = [100, 0]
        L.scales = [100, 130]
        L.thin = [0] * NB
        L.fat = [0] * NB
        L.moves = []
        L.sizeBaseUsed = False
        L.na = L.na2 = 10
        L.numAddGroups = 0
        self.srcs = [[None, 0, 0] for _ in range(10)]
        L.adds = [list(r) for r in L.adds[:10]]
        while len(L.adds) < 10:                 # (every breed LNZ has 10 or more add balls)
            L.adds.append([0] * 14)
        L.projUsesAdd = False
        L.projects = []
        L.fuzz = [0] * NB
        L.sizeDiff = [0] * NB
        # Linez::SetBallInfoDefaults 0x00449440
        L.color = [248] * NB
        L.outlineColor = [244] * NB
        L.outlineType = [2] * NB
        L.baseColor = list(L.color)
        L.group = [-1] * NB
        L.calc_unused()

    def init_from_base(self, A):
        """XSex::InitFromBaseLNZ 0x00461C20 (vslot 0x10): A's first 10 add records, colour area and
        texture -1."""
        for k in range(10):
            r = list(A.adds[k]) if k < len(A.adds) else [0] * 14
            r[7] = -1
            r[12] = -1
            self.L.adds[k] = r

    # -- the geometry traits ------------------------------------------------------------------
    def copy_ball_info(self, b, A, trait):
        """XSex::CopyBallInfo 0x00461E50 (vslot 0x28)."""
        L = self.L
        ta = self.fur_area(A, b)
        eye = b in (A.eyes[2], A.eyes[3], A.eyes[0], A.eyes[1])
        if b < A.nb:
            L.omit[b] = A.omit[b]
            L.sizeDiff[b] = self.size_diff(b, A.sizeDiff[b], A)
            L.outlineType[b] = A.outlineType[b]
            L.outlineColor[b] = A.outlineColor[b] if eye else calc_outline_color(
                A.outlineColor[b], A.baseColor[b], A.outlineType[b], 0)
            L.fuzz[b] = A.fuzz[b]
            L.group[b] = ta
            L.color[b] = A.baseColor[b]
        else:
            L.omit[L.nb + L.na] = A.omit[b]
            src = A.adds[b - A.nb]
            self.srcs.append([A, b - A.nb, b])
            r = [-1, 0, 0, 0, 248, -1, 0, -1, -1, 0, 0, 0, -1, -1]
            r[0:4] = src[0:4]
            r[9] = c_div(A.scales[1] * src[9], A.scales[0])
            r[10], r[11], r[13] = src[10], src[11], src[13]
            r[7] = ta
            r[8] = src[8]
            r[5] = src[5] if eye else calc_outline_color(src[5], src[4], src[8], 0)
            r[6] = src[6]
            r[4] = src[4]
            if ta < 0 or trait == 10:
                r[12] = self.texture_info(b, A)[0]
            if r[13] >= 0:
                L.sizeBaseUsed = True
            if L.na < len(L.adds):
                L.adds[L.na] = r
            else:
                L.adds.append(r)
            L.na += 1
            L.na2 = L.na
        i = self.my_ball(b, A)
        L.thin[i] = A.thin[b]
        L.fat[i] = A.fat[b]
        if trait == 10:
            f = L.fur
            k = i - L.nb
            while len(f.pat) <= k:
                f.pat.append(0)
            f.pat[k] = 1

    def copy_linez_info(self, A, trait):
        """XSex::CopyLinezInfo 0x00462280 (vslot 0x2C)."""
        L = self.L
        for li in range(A.nlines):
            sp = A.specs[li]
            a = A.is_part(sp[0], trait)
            b = A.is_part(sp[1], trait)
            if not (a or b):
                continue
            new = list(sp)                      # (copied into slot +0x37D0 first)
            if (not a and A.nb <= sp[0]) or (not b and A.nb <= sp[1]):
                self.log.append('#### ERROR: can\'t handle this case')
                continue
            new[0] = self.my_ball(sp[0], A)
            new[1] = self.my_ball(sp[1], A)
            if not (a and b):
                # (the other end is a base ball here: the same index in the XSex)
                o = sp[1] if a else sp[0]
                if len(L.ballLines[o]) > 0 and A.trait_of(o) < trait:
                    continue
            L.specs.append(new)
            L.add_line_spec(L.nlines2)
            L.nlines2 += 1
            L.nlines = L.nlines2
            self.lsrcs.append([A, li])

    def mix_clothing_adjustment(self, A, trait):
        """XSex::MixClothingAdjustment 0x00462E60 (vslot 0x64): slots 1..16 that MatchClothingAndTrait
        0x00462DE0."""
        for k in range(1, 17):
            if A.adj[k][0] and match_clothing(k, trait):
                if self.L.adj is None:
                    self.L.adj = [[0, 0, 0, 0, 1.0] for _ in range(17)]
                self.L.adj[k] = list(A.adj[k])

    def mix_geometry(self, A, trait):
        """XSex::MixGeometry 0x00462F40 (vslot 0x68)."""
        L = self.L
        for b in range(A.nb + A.na):
            if A.is_part(b, trait):
                self.copy_ball_info(b, A, trait)
        for m in A.moves:
            if A.is_part(m[0], trait):
                L.moves.append(list(m))
        for p in A.projects:
            if A.is_part(p[1], trait):
                q = [self.my_ball(p[0], A), self.my_ball(p[1], A), p[2]]
                if q[0] >= L.nb or q[1] >= L.nb:
                    L.projUsesAdd = True
                L.projects.append(q)
        self.copy_linez_info(A, trait)
        if A.adj is not None:
            self.mix_clothing_adjustment(A, trait)

    def mix_whiskers(self, A):
        """XSex::MixWhiskers 0x004630E0 (vslot 0x8C)."""
        L = self.L
        if A.areaCount[14] > 0:
            self.mix_geometry(A, 5)
            for i in range(16):
                w = A.whiskers[i]
                if w[0] == w[1]:
                    break
                s = self.my_ball(w[0], A)
                e = self.my_ball(w[1], A)
                L.whiskers[i] = [s, e, w[2]]
                L.ballWhiskers[s].append(i & 0xFF)

    def fixup_eye_sizes(self):
        """XSex::FixupEyeSizes 0x00464930 (vslot 0x98)."""
        L = self.L
        sc = L.scales[0]
        for i in range(L.nb):
            iris = i in (L.eyes[2], L.eyes[3])
            if not (iris or i in (L.eyes[0], L.eyes[1])):
                continue
            lo = 0x834 if iris else 0xA8C
            hi = 4000 if iris else 7000
            v = (self.m.sizes[i] + L.sizeDiff[i]) * sc
            if v < lo:
                self.log.append('# WARNING: %s ball %d pegged to %d (was %d)' % ('iris' if iris else '', i, lo, v))
                L.sizeDiff[i] += c_div(sc - v + lo - 1, sc)
            if v > hi:
                self.log.append('# WARNING: %s ball %d pegged to %d (was %d)' % ('iris' if iris else '', i, hi, v))
                L.sizeDiff[i] -= c_div(sc - hi + v - 1, sc)

    def clean_after_geometry(self):
        """XSex::CleanAfterGeometryTraits 0x00464A90 (vslot 0x14)."""
        self.fixup_eye_sizes()
        self.L.init_added_ballz()
        self.L.calc_unused()
        self.L.fixup_body_areas()

    # -- fur ----------------------------------------------------------------------------------
    def set_ball_texture_and_color(self, b, A):
        """XSex::SetBallTextureAndColor 0x00463560 (vslot 0x54)."""
        L = self.L
        add = b >= L.nb
        src = b
        if add:
            src = L.adds[b - L.nb][0]
        bb = src
        if add:
            s = self.srcs[b - L.nb]
            if A is s[0]:
                src = A.nb + s[1]
        ta = self.fur_area(A, src)
        if add and L.group[b] < 0:
            return
        if A.fur is not None:
            g = L.group[b]
            if g >= 0:
                if ta < 0:
                    ta = 0
                if g + 0xE < 0x12 and ta + 0xE < 0x12:
                    L.group[b] = ta
                elif A.fur.traits[g][0] < 0:
                    L.group[b] = ta if ta + 0xE < 0x12 else 0
            if L.group[b] >= 0:
                bb = A.fur.traits[L.group[b]][0]
        elif L.group[b] >= 0:
            L.group[b] = 0
        if not L.fur.is_pattern(b, L.nb):
            L.tex[b], L.rot[b] = self.texture_info(src, A)
            L.color[b] = base_color_at(A, bb)        # [ORIG-BUG OB-90]
            if add:
                r = L.adds[b - L.nb]
                r[7] = L.group[b]
                r[12] = L.tex[b]
                r[4] = L.color[b]
        g = L.group[b]
        if g >= 0 and L.fur.traits[g][0] < 0:
            L.fur.traits[g][0] = bb                     # XFurInfo::SetFurColor 0x00445D90
            L.fur.cat[g] = g
            if A.fur is not None and A.fur.traits[g][1] >= 0:
                L.fur.traits[g][1] = A.fur.traits[g][1]   # SetRampBaseIndex 0x00445DB0

    def mix_fur_colors(self, A):
        """XSex::MixFurColors 0x00463B50 (vslot 0x70)."""
        L = self.L
        for i in range(L.nb + L.na):
            g = L.group[i]
            if g < 0 or L.fur.is_pattern(i, L.nb):
                continue
            c = L.color[i]
            v = self.int_val(g + 0xE)
            if not in_ramp(c):
                if c != 244 or A.fur is None:
                    continue
                r = A.fur.traits[g][1]
                if r < 0 or (v == 2 and self.int_val(r + 0xE) == 2):
                    continue
                c = v * 10 + 0x13
            else:
                c = c_mod(c - 10, 10) + (v * 5 + 5) * 2
            L.color[i] = c
            if i >= L.nb:
                L.adds[i - L.nb][4] = c

    def add_paint_ball(self, i, p, t, A, flag, ramp):
        """XSex::AddPaintBall 0x00463F20 (vslot 0x60)."""
        L = self.L
        q = p.copy()
        L.paint[i].append(q)
        q.texture = self.tex_by_index(q.texture, A)
        if flag:
            tr = L.fur.ballTrait[i] - 0xE
            if tr >= 0:
                ramp = ramp_index(ramp_base(base_color_at(L, L.fur.traits[tr][0])))
        else:
            q.group = t
        if ramp >= 0:
            q.color = q.baseColor = ramp_off(q.color) + (ramp * 5 + 5) * 2

    def mix_paint_group(self, g, A):
        """XSex::MixInPaintBallsFromGroup 0x00463940 (vslot 0x74)."""
        L = self.L
        for (b, k, _flag) in A.fur.marks[g].fixpaints:
            i = self.my_ball(b, A)
            if i < 0:
                continue
            p = A.paint[b][k]
            if p.group < 0:
                self.add_paint_ball(i, p, -1, A, 0, -1)
            else:
                t = A.fur.cat[p.group]
                if t < 0:
                    t = L.group[i]
                c = ramp_base(base_color_at(L, L.fur.traits[t][0]))
                self.add_paint_ball(i, p, t, A, 0, ramp_index(c) if in_ramp(c) else 0)

    def mix_marking_paint(self, A, kind):
        """XSex::MixPrimaryMarkingPaintBalls 0x00463A90 (kind 2) / MixPawMarkingPaintBalls
        0x00463AF0 (3)."""
        if A.fur is None:
            return
        for g, m in enumerate(A.fur.marks):
            if len(m.fixpaints) + len(m.fixed) > 0 and m.type == kind:
                self.mix_paint_group(g, A)

    def mix_fur(self, A):
        """XSex::MixFur 0x00463760 (vslot 0x6C)."""
        L = self.L
        for i in range(L.nb):
            self.set_ball_texture_and_color(i, A)
            L.fuzz[i] = A.fuzz[i]
        nb = L.nb
        for i in range(nb + 10, L.na2 + nb):
            r = L.adds[i - nb]
            self.set_ball_texture_and_color(i, A)
            if A is not self.srcs[i - nb][0] and r[10] not in (11, 12):
                L.fuzz[i] = r[6] = L.fuzz[r[0]]
        for li in range(L.nlines):
            sp = L.specs[li]
            SL, sidx = self.lsrcs[li]
            s, e = sp[0], sp[1]
            if (L.bodyArea[s] not in (11, 12) and L.bodyArea[e] not in (11, 12)
                    and L.bodyArea[s] != 16 and L.bodyArea[e] != 16):
                sp[2] = c_div(L.fuzz[s] + L.fuzz[e], 2)
            c = sp[5]
            if c < 0:
                c = SL.baseColor[SL.specs[sidx][0]]
            sp[6] = calc_outline_color(sp[6], c, 1, 1)
            sp[7] = calc_outline_color(sp[7], c, 1, 1)
        self.mix_fur_colors(A)
        L.set_valid()
        self.mix_marking_paint(A, 2)
        self.mix_marking_paint(self.anc[self.t[6]], 3)

    def mix_tongue_color(self, A):
        """XSex::MixTongueColor 0x00463C80 (vslot 0x80)."""
        L = self.L
        c, first = -1, -1
        for i in range(A.nb + A.na):
            if A.bodyArea[i] == 16:
                c = A.baseColor[i]
                if first < 0:
                    first = i
        if c < 0:
            c = 1
        for i in range(L.na + L.nb):
            if L.bodyArea[i] == 16:
                L.tex[i], L.rot[i] = self.texture_info(first, A)
                L.group[i] = -1
                L.color[i] = c
                if i >= L.nb:
                    r = L.adds[i - L.nb]
                    r[7], r[4], r[12] = -1, c, L.tex[i]
        # (the loop runs to the ancestor's line count over the XSex's specs: those past the
        # XSex's own count are never streamed) [ORIG-BUG OB-92]
        for li in range(min(A.nlines, L.nlines)):
            sp = L.specs[li]
            if L.bodyArea[sp[0]] == 16 and L.bodyArea[sp[1]] == 16:
                sp[5] = -1
                if sp[8] == -1:
                    sp[6] = sp[7] = -1
                else:
                    if sp[6] != 244:
                        sp[6] = c
                    if sp[7] != 244:
                        sp[7] = c

    # -- spots --------------------------------------------------------------------------------
    def change_ball_color(self, i, c):
        """XSex::ChangeBallColor 0x004648C0."""
        self.L.color[i] = c
        if i >= self.L.nb:
            self.L.adds[i - self.L.nb][4] = c

    def change_color_area(self, i, a):
        """XSex::ChangeColorArea 0x00463ED0 (vslot 0x5C) + XFurInfo::ChangeFurColorArea 0x00445DC0
        (which appends the ball's present trait, not `a`: the ball is listed as an exception of
        its old fur trait) [ORIG-BUG OB-93]."""
        L = self.L
        f = L.fur
        tr = f.ballTrait[i] - 0xE
        if tr >= 0 and not any(x[1] == i for x in f.bfi):
            f.bfi.append([tr, i])
        if L.group[i] != a:
            L.group[i] = a
            if i >= L.nb:
                L.adds[i - L.nb][7] = a

    def mix_spot(self, t, reseed):
        """XSex::MixSpot 0x00463E60 (vslot 0x90): DoMixSpot for the trait's ancestor when it has an
        XFurInfo and no earlier spot trait (21 ..) has the same ancestor."""
        A = self.anc[self.t[t]]
        if A.fur is None:
            return
        k = 21
        while k < t and self.anc[self.t[k]] is not A:
            k += 1
        if k == t:
            self.do_mix_spot(A, reseed)

    def do_mix_spot(self, A, reseed):
        """XSex::DoMixSpot 0x00464040 (vslot 0x94): srand(seed), the spot balls, marking groups and
        single paint balls (each list shuffled: (rand() >> 2) % n swaps; the first n * factor / 100
        taken from the end), Randomize 0x0046BA90 (reseed)."""
        import personality as PE
        L = self.L
        f = A.fur
        rng = PE.MsvcRand(self.seed)
        mf = self.int_val(0x13)
        sf = self.int_val(0x14)
        balls, groups, paints = [], [], []
        for i in range(A.nb + A.na):
            if A.omit[i]:
                continue
            tr = f.ballTrait[i] - 0xE
            if tr >= 0:
                c = ramp_base(base_color_at(A, f.traits[tr][0]))
                bc = A.baseColor[i]
                if c != bc and not (in_ramp(c) and in_ramp(bc) and ramp_index(c) == ramp_index(bc)):
                    if f.ballGroup[i] < 0 and not f.is_pattern(i, A.nb):
                        if self.my_ball(i, A) >= 0:
                            balls.append(i)
                        else:
                            self.log.append('**** WARNING: spot on addball %d (from %s) not in geometry'
                                            % (i, A.port_path))
            for k in range(len(A.paint[i])):
                if not is_marking_paint(f, i, k):
                    paints.append([i, k])
        for g, m in enumerate(f.marks):
            n = len(m.fixpaints) + len(m.fixed)
            if n > 0 and m.type not in (2, 3):
                groups.append(g)

        def shuffle(v):
            n = len(v)
            for k in range(n):
                r = (rng.rand() >> 2) % n
                if k != r:
                    v[k], v[r] = v[r], v[k]
        if balls:
            shuffle(balls)
            for idx in range(c_div(len(balls) * sf, 100) - 1, -1, -1):
                b = balls[idx]
                j = self.my_ball(b, A)
                c = A.baseColor[b]
                sc = L.color[j]
                off = ramp_off(sc) if in_ramp(sc) else 2
                self.change_ball_color(j, (ramp_index(c) + 1) * 10 + off if in_ramp(c) else c)
                self.change_color_area(j, FUR_INV[ramp_index(c) if in_ramp(c) else 2] + 5)
        if groups:
            shuffle(groups)
            for idx in range(c_div(len(groups) * mf, 100) - 1, -1, -1):
                m = f.marks[groups[idx]]
                area = marking_area(f, A, m)
                mc = m.color
                a = FUR_INV[(mc - 10) // 10 if in_ramp(mc) else 2] + 5

                def recolor(i):
                    sc = L.color[i]
                    off = c_mod(sc - 10, 10) if in_ramp(sc) else 2
                    self.change_ball_color(i, ramp_base(mc) + off if in_ramp(mc) else mc)
                    self.change_color_area(i, a)
                if area > 0:
                    for i in range(L.na + L.nb - 1, -1, -1):
                        if L.bodyArea[i] == area:
                            recolor(i)
                for fb in m.fixed:
                    j = self.my_ball(fb, A)
                    if j >= 0 and L.bodyArea[j] != area:
                        recolor(j)
                for (b, k, flag) in m.fixpaints:
                    j = self.my_ball(b, A)
                    if j >= 0:
                        self.add_paint_ball(j, A.paint[b][k], a, A, flag & 0xFF, -1)
        if paints:
            shuffle(paints)
            for idx in range(c_div(len(paints) * sf, 100) - 1, -1, -1):
                b, k = paints[idx]
                p = A.paint[b][k]
                c = p.color
                a = FUR_INV[(c - 10) // 10 if in_ramp(c) else 2] + 5
                j = self.my_ball(b, A)
                if j >= 0:
                    self.add_paint_ball(j, p, a, A, 0, -1)
                else:
                    self.log.append('#### WARNING: single spot on addball %d' % b)
        if reseed is not None:
            reseed()

    # -- the ear offsets ----------------------------------------------------------------------
    def _move_add(self, i, key, d, sign):
        L = self.L
        for m in L.moves:
            if m[0] == i and m[4] == key:
                break
        else:
            m = [i, 0, 0, 0, key]
            L.moves.append(m)
        m[1] += sign * d[0]
        m[2] += sign * d[1]
        m[3] += sign * d[2]

    def check_extra_offset(self, A, trait):
        """XSex::CheckForExtraOffset 0x004624C0 (vslot 0x30)."""
        L = self.L
        base = -1
        v0 = [0, 0, 0]
        for k in range(A.na):
            r = A.adds[k]
            if A.is_part(A.nb + k, trait) and A.trait_of(r[0]) != trait:
                mv = A.ball_move(r[0])
                if mv is not None:
                    v0 = mv[1:4]
                    base = r[0]
        if base < 0:
            return False
        v1 = [0, 0, 0]
        v2 = [0, 0, 0]
        b12, b11 = -1, -1
        if trait == 3:
            for k in range(A.na):
                r = A.adds[k]
                if A.is_part(A.nb + k, 3) and A.trait_of(r[0]) == 3:
                    if r[10] == 11:
                        b11 = r[0]
                    else:
                        b12 = r[0]
        mv = L.ball_move(base)
        if mv is not None:
            v0 = [v0[0] - mv[1], v0[1] - mv[2], v0[2] - mv[3]]
        if (trait == 3 and L.head[0] - L.head[1] != A.head[0] - A.head[1] and b11 >= 0 and b12 >= 0
                and A.trait_of(base) == 4):
            k = (A.head[1] - A.head[0]) - L.head[1] + L.head[0]
            fr = self.m.stand()

            def d(o):
                return [s16((fr[o][j] - fr[base][j]) & 0xFFFF) for j in range(3)]
            v1 = [c_div(x * k, 100) for x in d(b12)]
            v2 = [c_div(x * k, 100) for x in d(b11)]
        if v0 == [0, 0, 0] and v1 == [0, 0, 0] and v2 == [0, 0, 0]:
            return False
        for b in range(A.nb + A.na):
            if not A.is_part(b, trait):
                continue
            i = self.my_ball(b, A)
            if i < L.nb:
                self._move_add(i, base, v0, -1)
            else:
                r = L.adds[i - L.nb]
                if A.trait_of(r[0]) != trait:
                    if r[10] == 12:
                        r[1] += v1[0]
                        r[2] += v1[1]
                        r[3] += v1[2]
                    if r[10] == 11:
                        r[1] += v2[0]
                        r[2] += v2[1]
                        r[3] += v2[2]
        return True

    def check_base_offset(self, A, trait):
        """XSex::CheckForBaseOffset 0x00462A40 (vslot 0x38): the head ball's move in the head
        trait's ancestor vs A's, added to A's balls of the trait."""
        L = self.L
        H = self.anc[self.t[4]]
        hb = L.keyBalls[0]
        m1 = A.ball_move(hb)
        m2 = H.ball_move(hb)
        a = m1[1:4] if m1 is not None else [0, 0, 0]
        b = m2[1:4] if m2 is not None else [0, 0, 0]
        d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        if d == [0, 0, 0]:
            return False
        for i in range(A.nb):
            if A.is_part(i, trait):
                self._move_add(self.my_ball(i, A), hb, d, 1)
        return True

    # -- MixTraits ----------------------------------------------------------------------------
    def mix_traits(self, reseed=None):
        """XSex::MixTraits 0x00464AB0 (vslot 8)."""
        import genetics as G
        t = self.t
        anc = self.anc
        L = self.L
        L.copy_from(anc[t[1]])
        self.reset()
        self.my_texture(-1, anc[t[10]])          # SetBaseTexture 0x00463550
        for k in range(1, N_TRAITS):
            ev = G.get_info(k, len(anc))[0]
            if ev == 0:
                v = self.int_val(k)
                if k == 2:
                    L.scales = [v, v]
                elif k == 12:                    # MixEyeColor 0x00463E10
                    L.outlineColor[L.eyes[2]] = v
                    L.outlineColor[L.eyes[3]] = v
                elif k == 13:                    # MixEyeLidColor 0x00463E40
                    L.eyelid = [v, v, -1]
                continue
            A = anc[t[k]]
            if k == 1:
                self.init_from_base(A)
            elif k == 3:
                L.ext[2] = A.ext[2]
                self.mix_geometry(A, 3)
            elif k == 4:
                L.bs = list(A.bs)                # BallState::operator= 0x00426970
                e = c_div(A.head[0] - A.head[1] + 100, 2)
                L.head = [e, 100 - e]
                L.ext[1] = A.ext[1]
                L.headRot = list(A.headRot)
                L.headTilt = list(A.headTilt)
                self.mix_geometry(A, 4)
            elif k == 5:
                self.mix_whiskers(A)
            elif k == 6:
                e = c_div(A.feet[0] - A.feet[1] + 100, 2)
                L.feet = [e, 100 - e]
                self.mix_geometry(A, 6)
            elif k == 7:
                _, lo, hi, _ = G.get_info(0x17, len(anc))
                x0 = 1.0 - A.leg[0] / (hi if A.leg[0] > 0 else lo)
                x1 = 1.0 - A.leg[1] / (hi if A.leg[1] > 0 else lo)
                n = round_half_away(self.int_val(0x17) * (x0 if x0 > x1 else x1) * 0.4)
                L.leg = [clamp(A.leg[0] + n, lo, hi), clamp(A.leg[1] + n, lo, hi)]
                self.mix_geometry(A, 7)
            elif k == 8:
                self.mix_geometry(A, 8)
            elif k == 9:
                _, lo, hi, _ = G.get_info(0x18, len(anc))
                x = 1.0 - A.ext[0] / (hi if A.ext[0] > 0 else lo)
                n = round_half_away(self.int_val(0x18) * x * 0.4)
                L.ext[0] = clamp(A.ext[0] + n, lo, hi)
                self.mix_geometry(A, 9)
            elif k == 10:
                self.mix_geometry(A, 10)
                self.clean_after_geometry()
                self.mix_fur(A)
            elif k == 11:
                self.mix_tongue_color(A)
            elif k in (21, 22):
                self.mix_spot(k, reseed)
        A3 = anc[t[3]]
        if not self.check_extra_offset(A3, 3):
            self.check_base_offset(A3, 3)
        L.set_valid()
        return L


N_TRAITS = 25


def round_half_away(d):
    """MixTraits' rounding: _ftol (truncation), then one away from zero when the rest is >= 0.5."""
    if d > 0:
        n = int(d)
        return n + 1 if d - n >= 0.5 else n
    if d < 0:
        n = int(d)
        return n - 1 if n - d >= 0.5 else n
    return 0


def clamp(v, lo, hi):
    return lo if v < lo else hi if v > hi else v


def s16(v):
    v &= 0xFFFF
    return v - 0x10000 if v & 0x8000 else v


def match_clothing(k, trait):
    """XSex::MatchClothingAndTrait 0x00462DE0: the clothing slot's trait."""
    if k in (1, 2):
        return trait == 9
    if 3 <= k <= 6:
        return trait == 6
    if k == 7:
        return trait == 8
    if 8 <= k <= 12:
        return trait == 4
    if 13 <= k <= 16:
        return trait == 3
    return False


def mix(ph, reseed=None, cache=None):
    """XSex::MixTraits on genetics.Phenotype ph (its ancestors tools/lnz.py Linez: from_lnz each,
    `cache` keyed by id) -> (the mixed Lz, its LNZ text)."""
    cache = {} if cache is None else cache
    anc = []
    for a in ph.anc:
        if id(a) not in cache:
            cache[id(a)] = (a, from_lnz(a))
        A = cache[id(a)][1]                      # one Linez per ancestor: twins (OB-412) are told apart by pointer
        anc.append(copy.copy(A) if any(A is x for x in anc) else A)
    # the XBallzQuick of the mother's XBallz (PetSprite +0x3080): its ctor 0x00428BD0 takes the path +0x14 and the prefix
    # +0x118, CAT / DOG for every breed: a Bunny's BN.bhd is a second library (+0x178), which the copy has not (0)
    x = XSex(ph.t, anc, ph.seed, mother_of(2 if ph.anc[ph.t[1]].port_path.startswith('Dogz') else 1))
    L = x.mix_traits(reseed)
    return L, stream_out(L)


# ------------------------------------------------------------------------------ Unicorn

class OStream:
    """MSVCIRT ostream in the emulator: the operators the streamers call append to .text (thiscall
    handlers on the import slots; endl cdecl)."""

    def __init__(self, e):
        import struct
        self.e = e
        self.text = []
        self.addr = e.alloc(0x40)

        def h_int():
            self.text.append('%d' % e.s32(e.reg('esp') + 4))
            return e.reg('ecx')

        def h_str():
            p = e.u32(e.reg("esp") + 4)
            try:
                self.text.append(e.read_cstr(p).decode("latin-1"))
            except Exception:
                raise RuntimeError("ostream<<(char*) 0x%08X from 0x%08X" % (p, e.u32(e.reg("esp"))))
            return e.reg('ecx')

        def h_dbl():
            self.text.append(fmt_double(e.f64(e.reg('esp') + 4)))
            return e.reg('ecx')

        def h_uchar():
            self.text.append(chr(e.u8(e.reg('esp') + 4)))
            return e.reg('ecx')

        def h_endl():
            self.text.append('\n')
            return e.u32(e.reg('esp') + 4)

        def h_write():
            a, n = e.u32(e.reg('esp') + 4), e.u32(e.reg('esp') + 8)
            self.text.append(e.read(a, n).decode('latin-1'))
            return e.reg('ecx')
        for name, fn, n in (('??6ostream@@QAEAAV0@H@Z', h_int, 1), ('??6ostream@@QAEAAV0@J@Z', h_int, 1),
                            ('??6ostream@@QAEAAV0@PBD@Z', h_str, 1), ('??6ostream@@QAEAAV0@N@Z', h_dbl, 2),
                            ('??6ostream@@QAEAAV0@E@Z', h_uchar, 1), ('?put@ostream@@QAEAAV1@E@Z', h_uchar, 1),
                            ('?write@ostream@@QAEAAV1@PBDH@Z', h_write, 2),
                            ('?endl@@YAAAVostream@@AAV1@@Z', h_endl, 0)):
            slot = e.slot_of[name]
            e.handlers[slot] = fn
            e.uc.mem_write(slot, b'\xc2' + struct.pack('<H', 4 * n) if n else b'\xc3')

    def value(self):
        return ''.join(self.text)


def _zalloc(e, n):
    a = e.alloc(n)
    e.write(a, bytes(n))
    return a


def _vec(e, items, size, pack):
    """A {ptr, count, cap} vector of `size`-byte elements -> (ptr, count, cap)."""
    if not items:
        return (0, 0, 0)
    a = _zalloc(e, size * len(items))
    for i, x in enumerate(items):
        e.write(a + i * size, pack(x))
    return (a, len(items), len(items))


def _wvec(e, at, v):
    import struct
    e.write(at, struct.pack('<3I', *v))


def emu_pack(e, L, at=None):
    """Lz -> a Linez (0x1E274 bytes) in the emulator (its textures as XTexture-shaped objects with
    the real vtable 0x0059A358, the paint-ball, fur and clothing-adjustment objects) -> address.
    at: a Linez constructed there (Linez::Linez): its cache, clothing and BallState sprite list
    are kept."""
    import struct
    P = struct.pack
    a = _zalloc(e, 0x1E274) if at is None else at
    w = e.write

    def wi(off, vals):
        w(a + off, P('<%di' % len(vals), *vals))
    if at is None:
        e.w32(a, 0x00599290)
    e.w8(a + 4, 1 if L.valid else 0)
    wi(8, [L.nb, L.na, L.na2, L.ver, L.species] + L.areaCount + [L.headTotal] + L.bodyArea[:NB]
       + L.keyBalls)
    w(a + 0x89C, bytes(1 if x else 0 for x in L.kbFlags))
    wi(0x8A0, L.eyes)
    ptrs = []
    for t in L.textures:
        if t is None:
            ptrs.append(0)
            continue
        o = _zalloc(e, 0x144)
        e.w32(o, 0x0059A358)
        e.write(o + 4, P('<4i', 0, 0, t.p1, t.p2))
        e.write(o + 0x18, t.name.encode('latin-1')[:0x103] + b'\0')
        e.w8(o + 0x11C, 1 if t.solid else 0)
        e.w32(o + 0x120, t.level & 0xFFFFFFFF)
        ptrs.append(o)
    _wvec(e, a + 0x8CC, _vec(e, ptrs, 4, lambda x: P('<I', x)))
    e.w32(a + 0x8D8, L.ntex)
    for i in range(NB):
        b = a + 0x8DC + 20 * i
        e.w32(b, L.tex[i] & 0xFFFFFFFF)
        e.w32(b + 4, 1 if L.rot[i] else 0)
        _wvec(e, b + 8, _vec(e, L.paint[i], 0x90, _pb_bytes))
    wi(0x30DC, L.bs[:57])
    wi(0x30DC + 58 * 4, L.bs[58:])
    if at is None:
        e.w32(a + 0x30DC + 57 * 4, L.bs[57])
    e.w32(a + 0x3210, 0)
    e.w32(a + 0x3214, 0)
    if L.adj is not None:
        o = _zalloc(e, 17 * 0x18)
        for k, en in enumerate(L.adj):
            w(o + 0x18 * k, P('<B3x3id', 1 if en[0] else 0, en[1], en[2], en[3], en[4]))
        e.w32(a + 0x3210, o)
    if L.fur is not None:
        e.w32(a + 0x3214, _fur_pack(e, L.fur, a))
    wi(0x3220, L.ints)
    for off, s in ((0x3240, L.sounds), (0x3344, L.breedName), (0x33A8, L.littleOne),
                   (0x34AC, L.additionalFrames)):
        w(a + off, s.encode('latin-1') + b'\0')
    wi(0x35B0, L.headRot + L.headTilt + L.eyelid)
    w(a + 0x35CC, bytes(1 if x else 0 for x in L.omit[:NB]))
    wi(0x37CC, [L.nlines, L.nlines2])
    for i, s in enumerate(L.specs):
        w(a + 0x37D4 + 0x28 * i, P('<9iB3x', *(s[:9] + [s[9] & 0xFF])))
    for i in range(NB):
        bl = [x & 0xFF for x in L.ballLines[i][:32]]
        w(a + 0x87D4 + 40 * i, P('<i', len(L.ballLines[i])) + bytes(bl) + bytes(32 - len(bl))
          + bytes(L.ballLineFlag[i][:2]) + b'\0\0')
    wi(0xD7D4, L.color + L.baseColor + L.outlineColor + L.outlineType + L.group)
    e.w32(a + 0xFFD4, len(L.unused))
    wi(0xFFD8, L.unused + [-1] * (15 - len(L.unused)))
    wi(0x10014, [x for wh in L.whiskers for x in wh])
    for i in range(NB):
        bw = [x & 0xFF for x in L.ballWhiskers[i][:8]]
        w(a + 0x100D4 + 12 * i, P('<i', len(L.ballWhiskers[i])) + bytes(bw) + bytes(8 - len(bw)))
    wi(0x118D8, L.ext + L.leg + L.head + L.feet + L.scales + L.thin + L.fat + [len(L.moves)])
    for i, m in enumerate(L.moves):
        wi(0x12908 + 0x14 * i, m)
    wi(0x15108, [1 if L.sizeBaseUsed else 0, L.numAddGroups])
    for i, r in enumerate(L.adds):
        wi(0x15110 + 0x38 * i, r)
    wi(0x1B268, [1 if L.projUsesAdd else 0, len(L.projects)])
    for i, p in enumerate(L.projects):
        wi(0x1B270 + 12 * i, p)
    wi(0x1CA70, L.fuzz + L.sizeDiff)
    return a


def _pb_bytes(p):
    import struct
    b = bytearray(0x90)
    for off, v in p.raw.items():
        struct.pack_into('<i', b, off, v)
    struct.pack_into('<3d', b, 0, *p.dir)
    struct.pack_into('<i', b, 0x18, p.diameter)
    struct.pack_into('<ii', b, 0x34, p.texture, p.color)
    b[0x44] = p.flag & 0xFF
    struct.pack_into('<i', b, 0x48, p.group)
    struct.pack_into('<iii', b, 0x50, p.baseColor, p.outlineColor, p.fuzz)
    struct.pack_into('<i', b, 0x68, p.outline)
    return bytes(b)


def _fur_pack(e, f, la):
    import struct
    P = struct.pack
    o = _zalloc(e, 0xB0)
    e.w32(o, la)
    e.write(o + 4, P('<10i', *[x for t in f.traits for x in t]))
    e.write(o + 0x2C, P('<15i', *f.cat))
    _wvec(e, o + 0x68, _vec(e, f.bfi, 8, lambda x: P('<2i', *x)))
    _wvec(e, o + 0x74, _vec(e, f.pat, 1, lambda x: bytes([x & 0xFF])))
    marks = []
    for m in f.marks:
        mb = bytearray(0x38)
        struct.pack_into('<i', mb, 0, m.type)
        for off, items, size, pk in ((4, m.balls, 4, lambda x: P('<i', x)), (0x10, m.fixed, 4, lambda x: P('<i', x)),
                                     (0x1C, m.paints, 12, lambda x: P('<iiB3x', x[0], x[1], x[2] & 0xFF)),
                                     (0x28, m.fixpaints, 12, lambda x: P('<iiB3x', x[0], x[1], x[2] & 0xFF))):
            struct.pack_into('<3I', mb, off, *_vec(e, items, size, pk))
        struct.pack_into('<i', mb, 0x34, m.color)
        marks.append(bytes(mb))
    _wvec(e, o + 0x80, _vec(e, marks, 0x38, lambda x: x))
    e.write(o + 0x8C, P('<2i', f.mf, f.sf))
    _wvec(e, o + 0x94, _vec(e, f.ballTrait, 4, lambda x: P('<i', x)))
    _wvec(e, o + 0xA0, _vec(e, f.ballGroup, 4, lambda x: P('<i', x)))
    e.w8(o + 0xAC, 1 if f.inited else 0)
    return o


def emu_stream_out(e, a):
    """The original's Linez::StreamOut 0x0044A100 on the Linez at `a` -> the text."""
    os_ = OStream(e)
    e.call(0x0044A100, os_.addr, this=a)
    return os_.value()


def _emu_crt(e):
    """The CRT calls MixTraits makes that tools/emu.py leaves out (_stricmp)."""
    def stricmp():
        sp = e.reg('esp')
        a = e.read_cstr(e.u32(sp + 4)).lower()
        b = e.read_cstr(e.u32(sp + 8)).lower()
        return (a > b) - (a < b)
    e.handlers[e.slot_of['_stricmp']] = stricmp


def emu_mix_traits(e, t, anc, seed, m, holdrand=None):
    """The original's XSex::MixTraits 0x00464AB0 under Unicorn: the ancestors (Lz list) packed in
    one AncestorList array (each built by Linez::Linez, a Clothing copy-constructed from an empty
    one), the XSex (Linez::Linez, vtable 0x005997A4, the XBallzQuick's ball sizes, its
    GetRawStandFrame / ReleaseRawFramePtr stubbed to the mother's stand frame), an XPhenotype
    (t, the list, seed) -> the XSex's address (StreamOut it with emu_stream_out)."""
    import struct
    _emu_crt(e)
    n = len(anc)
    arr = _zalloc(e, n * 0x1E274)
    zc = _zalloc(e, 0x218)
    for i, A in enumerate(anc):
        a = arr + i * 0x1E274
        e.call(0x00448530, 0, this=a)                  # Linez::Linez(NULL)
        c = _zalloc(e, 0x218)
        e.call(0x00404E30, zc, this=c)                 # Clothing::Clothing(const Clothing &)
        e.w32(a + 0x3218, c)
        emu_pack(e, A, at=a)
    X = _zalloc(e, 0x1EC90)
    e.call(0x00448530, 0, this=X)
    c = _zalloc(e, 0x218)
    e.call(0x00404E30, zc, this=c)
    e.w32(X + 0x3218, c)
    e.w32(X, 0x005997A4)
    e.write(X + 0x1E3FC, struct.pack('<512i', *m.sizes))
    e.call(0x004653B0, this=X + 0x1EBFC)               # XPhenotype::XPhenotype
    try:
        fr = m.stand()
        fb = _zalloc(e, 0xE + 10 * len(fr))
        for i, b in enumerate(fr):
            e.write(fb + 0xE + 10 * i, struct.pack('<5h', *b))
    except ValueError:
        fb = 0
    e.uc.mem_write(0x00428F10, b'\xb8' + struct.pack('<I', fb) + b'\xc3')     # GetRawStandFrame
    e.uc.mem_write(0x00427C10, b'\xc2\x04\x00')                                # ReleaseRawFramePtr
    P = _zalloc(e, 0x80)
    e.call(0x004653B0, this=P)
    e.write(P, struct.pack('<25i', *t))
    lst = e.u32(P + 0x70)
    e.write(lst + 0x10, struct.pack('<3I', arr, n, n))
    e.w32(P + 0x74, seed & 0xFFFFFFFF)
    if holdrand is not None:
        e.holdrand = holdrand
    e.call(0x00464AB0, P, this=X, max_insns=2_000_000_000)
    return X


def random_phenotypes(n, seed=1):
    """n random XPhenotypes per species over the breeds' looks LNZ (2..4 ancestors, random seeds,
    traits in GetInfo's ranges), each with its kitten phenotype -> [(name, adult, kitten)]."""
    import random
    import genetics as G
    import personality as PE
    lb = G.lib()
    rr = random.Random(seed)
    mods = sorted(PE.breed_genome())
    out = []
    for sp in ('Catz', 'Dogz'):
        ms = [m for m in mods if m.startswith(sp) and G.breed_looks_lnz(m)]
        for k in range(n):
            ph = G.Phenotype()
            for m in rr.sample(ms, rr.randint(2, min(4, len(ms)))):
                ph.anc.append(lb.load(lb.raw_first(G.breed_looks_lnz(m)), rr.randint(1, 0x7FFF)))
            for t in range(1, G.N_TRAITS):
                _, lo, hi, _ = G.get_info(t, len(ph.anc))
                ph.t[t] = rr.randint(lo, hi)
            ph.seed = rr.randint(1, 0x7FFF)
            out.append(('random %s %d' % (sp, k), ph, ph.kitten(lb, None)))
    return out


def check_mix(cases=None, verbose=True, n_random=12):
    """MixTraits under Unicorn against XSex.mix_traits (the texts): the genetics fixture pairs'
    phenotypes (adult and kitten) and random trait mixes over every breed."""
    import random
    from emu import Emu
    import genetics as G
    import shell as SH
    lb = G.lib()
    dls = SH.Downloads(2).petz
    phs = []
    for mo, fa, sd in G.FIXTURE_PAIRS:
        c = G.fixture_case(mo, fa, sd, dls, lb)
        phs.append(('%s x %s %d' % (mo, fa, sd), c['_ph'], c['_kit']))
    phs += random_phenotypes(n_random)
    cache = {}
    bad = n = 0
    for name, ph, kit in phs:
        for tag, p in (('adult', ph), ('kitten', kit)):
            want_L, want = mix(p, None, cache)
            anc = [cache[id(a)][1] for a in p.anc]
            sp = 2 if p.anc[p.t[1]].port_path.startswith('Dogz') else 1
            e = Emu()
            e.call(0x004511B0, this=0x0063D7B8)          # FurColor::FurColor (s_Self)
            X = emu_mix_traits(e, p.t, anc, p.seed, mother_of(sp))
            got = emu_stream_out(e, X)
            n += 1
            if got != want:
                bad += 1
                if verbose:
                    gl, wl = got.split('\\n'), want.split('\\n')
                    k = next((i for i in range(min(len(gl), len(wl))) if gl[i] != wl[i]), min(len(gl), len(wl)))
                    print('  MixTraits %s %s: line %d original %r port %r' % (name, tag, k, gl[max(0,k-2):k + 3], wl[max(0,k-2):k + 3]))
    print('  XSex::MixTraits: %d mixes, %d different' % (n, bad))
    return bad == 0


def check_roundtrip(n_random=12, verbose=True):
    """The mixed texts read back (what the newborn loads: genetics.newborn_lnz, tools/lnz.py) and
    streamed again: the same text (a paint ball's direction within 1e-5: PaintBallInfo::Parse
    renormalises the six-digit vector)."""
    def same(a, b):
        if a == b:
            return True
        la, lb_ = a.split('\n'), b.split('\n')
        if len(la) != len(lb_):
            return False
        for x, y in zip(la, lb_):
            if x != y:
                fx, fy = x.split(), y.split()
                if len(fx) != 12 or len(fy) != 12 or fx[:2] + fx[5:] != fy[:2] + fy[5:]:
                    return False
                if any(abs(float(u) - float(v)) > 1e-5 for u, v in zip(fx[2:5], fy[2:5])):
                    return False
        return True
    import genetics as G
    import lnz as LZ
    cache = {}
    bad = n = 0
    for name, ph, kit in random_phenotypes(n_random, seed=7):
        for tag, p in (('adult', ph), ('kitten', kit)):
            _, text = mix(p, None, cache)
            mod = p.anc[p.t[1]].port_path.rsplit('/LNZ/', 1)[0]
            rel = G.newborn_lnz(mod, text)
            _, P, _, _ = LZ.load(os.path.join(LZ.RES, *rel.split('/')), 1)
            again = stream_out(from_lnz(P))
            n += 1
            if not same(again, text):
                bad += 1
                if verbose:
                    a, b = text.split('\n'), again.split('\n')
                    k = next((i for i in range(min(len(a), len(b))) if a[i] != b[i]), min(len(a), len(b)))
                    print('  round trip %s %s: line %d %r -> %r' % (name, tag, k, a[k - 1:k + 2], b[k - 1:k + 2]))
    print('  newborn LNZ round trip: %d texts, %d different' % (n, bad))
    return bad == 0


def breed_lnz_files():
    """Every breed LNZ under res/ (adults and kittens, raw_ too): relative paths."""
    import lnz as LZ
    out = []
    for sp in ('Catz', 'Dogz'):
        base = os.path.join(LZ.RES, sp)
        if not os.path.isdir(base):
            continue
        for br in sorted(os.listdir(base)):
            d = os.path.join(base, br, 'LNZ')
            if os.path.isdir(d):
                for f in sorted(os.listdir(d)):
                    if f.lower().endswith('.lnz'):
                        out.append('%s/%s/LNZ/%s' % (sp, br, f))
    return out


def check_stream_out(files=None, verbose=True):
    """Linez::StreamOut under Unicorn against stream_out on every breed LNZ (from_lnz)."""
    from emu import Emu
    import genetics as G
    lb = G.lib()
    e = Emu(static_init=False)
    bad = n = 0
    for rel in files or breed_lnz_files():
        L = from_lnz(lb.load(rel, 1))
        m = e.heap_mark()
        want = stream_out(L)
        got = emu_stream_out(e, emu_pack(e, L))
        e.heap_release(m)
        n += 1
        if got != want:
            bad += 1
            if verbose and bad <= 3:
                gl, wl = got.split('\n'), want.split('\n')
                k = next((i for i in range(min(len(gl), len(wl))) if gl[i] != wl[i]), min(len(gl), len(wl)))
                print('  StreamOut %s: line %d original %r port %r' % (rel, k, gl[k:k + 2], wl[k:k + 2]))
    print('  Linez::StreamOut: %d Linez, %d different' % (n, bad))
    return bad == 0


def main():
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--check', action='store_true', help='Unicorn: the original vs the port')
    ap.add_argument('--dump', help='a breed LNZ (res-relative): print stream_out(from_lnz)')
    args = ap.parse_args()
    if args.dump:
        import genetics as G
        sys.stdout.write(stream_out(from_lnz(G.lib().load(args.dump, 1))))
        return 0
    if args.check:
        ok = check_stream_out()
        ok = check_mix() and ok
        ok = check_roundtrip() and ok
        print('OK' if ok else 'FAIL')
        return 0 if ok else 1
    ap.print_help()
    return 0


if __name__ == '__main__':
    sys.exit(main())
