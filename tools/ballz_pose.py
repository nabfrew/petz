#!/usr/bin/env python3
"""Reference implementation of the Petz 4 pose geometry: raw BDT frame -> per-ball
screen position, radius and depth (bit-faithful port of Petz 4.exe; spec: docs/reverse-engineering/ballz_geometry.md).

  python tools/ballz_pose.py RESDIR PREFIX [--lnz FILE] [--frame N ...] [options] [--json] [--png]
  e.g. python tools/ballz_pose.py res/Catz_4_Rez CAT --lnz res/Catz/Calico/LNZ/CA.lnz --frame 0 500 --png

Pipeline (one XBallz object per pet; state persists between calls like the original):
  load:  XBallzDataBase::LoadBallzHeader 0x00428620 (base ball sizes), FirstTimeBallMods 0x00426260,
         XBallz::InitAddedBallz 0x00429680 -> MorphAddedBallz 0x00429D20, SetFatness 0x0042C670;
         per BDT group XBallzData::ModifyRawBallzData 0x004261E0 (alignment, breed shape edits from
         tools/ballz_shape.py, MoveBallz 0x00426520, ProjectBallz 0x00426370).
  frame: XBallz::GetCartesianCoordinates 0x0042BBF0 (diff layers 0x0042B060, blend 0x0042AC60,
         DoSpeciesSpecificMods 0x00426680, add balls, runtime projections, DoHeadRotation 0x0042B8B0,
         CalcAfterTilt 0x0042B9E0, scale, pre-rotation + rotation 0x0042B7B0, radii, DoDynamicBallSizeMods
         0x0042C750, bbox) then XBallz::DisplayBallzFrame 0x0042E810 (ZOrder 0x0042D9C0, circle rects).

Options: --rot --tilt --roll --after-tilt (fixes it; default: CalcAfterTilt) --head-rot --head-tilt
--head-cock --pet-scale --ball-scale (defaults: LNZ [Default Scales]) --scale-xyz X Y Z --pre R T L
--fat N (SetFatness, default 50) --leg F B (BallMods) --origin X Y (sprite rect left/top, default 0 0)
--seed S / --variation N (LNZ '#' blocks, see tools/lnz.py) --out DIR (PNG dir, default gfx/debug).
"""
import argparse
import json
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from ballz import Ballz, find_resource  # noqa: E402
import ballz_shape  # noqa: E402
import fdlibm  # noqa: E402  PORT: fdlibm (= V8 Math) instead of the x87 fsin/fcos/fpatan

# ------------------------------------------------------------------ integer / x87 helpers


def s16(v):
    return ((int(v) + 0x8000) & 0xFFFF) - 0x8000


def s8(v):
    return ((int(v) + 0x80) & 0xFF) - 0x80


def tdiv(a, b):
    """x86 idiv / magic-number division: truncate toward zero."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def xround(v):
    """Round half away from zero: the inline x87 pattern (fcom 0 / _ftol 0x00585200 / compare 0.5),
    also XRound 0x00430D00. x87 runs with 53-bit precision (MSVCRT default), so doubles match."""
    if v > 0.0:
        n = int(v)
        return n if v - n < 0.5 else n + 1
    if v < 0.0:
        n = int(v)            # _ftol truncates toward zero
        return n if n - v < 0.5 else n - 1
    return 0


# InitMath 0x0046BAB0: 257-entry tables, centred (theCosTablePtr 0x0064147C, theSinTablePtr 0x00641078
# point at entry 128), index = angle in 1/256 turn, -128..128, value = round(cos|sin * 256).
_PI = 3.141592653589793      # 0x0059A2E0 copied to 0x00641690 by 0x0046C440
COS = {}
SIN = {}
for _i in range(257):
    _a = float(_i - 0x80) * _PI * 0.0078125
    COS[_i - 128] = xround(fdlibm.cos(_a) * 256.0)
    SIN[_i - 128] = xround(fdlibm.sin(_a) * 256.0)


def norm_angle(a):
    """NormalizeAngleFunc 0x0046BC80 -> [-128, 128]."""
    if a < -0x80:
        a += (((0x7F - a) & 0xFFFFFFFF) >> 8) << 8
    if a > 0x80:
        a -= (((a + 0x7F) & 0xFFFFFFFF) >> 8) << 8
    return a


def rot_y(v, a):
    c, s = COS[a], SIN[a]
    x, z = v[0], v[2]
    v[0] = (x * c + z * s) >> 8
    v[2] = (z * c - x * s) >> 8


def rot_z(v, a):
    c, s = COS[a], SIN[a]
    x, y = v[0], v[1]
    v[0] = (x * c + y * s) >> 8
    v[1] = (y * c - x * s) >> 8


def rot_x(v, a):
    c, s = COS[a], SIN[a]
    y, z = v[1], v[2]
    v[1] = (y * c + z * s) >> 8
    v[2] = (z * c - y * s) >> 8


def rotate_point(v, a1, a2, a3, a4):
    """XBallz::sRotatePoint(XTVector3<long>&, int, int, int, int) 0x0042B7B0 (cdecl).
    a1 about Y, then a2 about Z, then a3 and a4 about X; each skipped when 0. int32, sar 8."""
    if a1:
        rot_y(v, a1)
    if a2:
        rot_z(v, a2)
    if a3:
        rot_x(v, a3)
    if a4:
        rot_x(v, a4)


def rotate_by_ball(v, ball):
    """sRotatePoint(v, b7, b8, b6, 0): rotate by the XPointRot3_16 angles of a ball record."""
    rotate_point(v, ball[4], ball[5], ball[3], 0)


def head_rotation(v, hp, center):
    """XBallz::DoHeadRotation 0x0042B8B0. hp = (rot +0x54, tilt +0x58, cock +0x5C);
    about center (if given): Z by cock, X by tilt, Y by rot."""
    if center is not None:
        v[0] -= center[0]
        v[1] -= center[1]
        v[2] -= center[2]
    if hp[2]:
        rot_z(v, hp[2])
    if hp[1]:
        rot_x(v, hp[1])
    if hp[0]:
        rot_y(v, hp[0])
    if center is not None:
        v[0] += center[0]
        v[1] += center[1]
        v[2] += center[2]


def calc_half_width(scale, size, draw_small):
    """XBallz::CalcHalfWidth 0x0042EF50 (static)."""
    r = (scale * size) >> 9
    if draw_small and r <= 0 < size:
        r = 1
    return r


# body-area table 0x005998A0 {char *name; bool isHead}
HEAD_AREAS = frozenset([8, 11, 12, 14, 15, 16, 17, 18, 20])


# ------------------------------------------------------------------ BallState


def ball_state(**kw):
    """BallState (0x134 bytes, BallState::Clear 0x004267D0 zero-fills, +0xA0 = -2).
    Keys = fields used by the geometry; offsets in docs/reverse-engineering/ballz_geometry.md."""
    st = {
        'frame': 0,                     # +0x00
        'scale_xyz': [0, 0, 0],         # +0x08/+0x0C/+0x10 "sizeDiff0..2" fudgers
        'pet_scale': 0,                 # +0x14 ([Default Scales][0] + fudger)
        'leg': [0, 0],                  # +0x1C front / +0x20 hind (BallMods+4/+8)
        'ball_scale': 0,                # +0x3C ([Default Scales][1] + fudger)
        'rot': 0, 'tilt': 0, 'roll': 0,  # +0x40 / +0x44 / +0x48
        'after_tilt': 0,                # +0x4C
        'after_tilt_fixed': False,      # +0x50
        'head': [0, 0, 0],              # +0x54 rotation, +0x58 tilt, +0x5C cock
        'eye_size': [0, 0],             # +0x6C right eye, +0x68 left eye (radius deltas)
        'lid_tilt': [0, 0],             # +0x60 left / +0x64 right eyelid tilt
        'lids': [0, 0],                 # +0x70 right / +0x74 left eyelid height (0..100)
        'eye_grow': 0,                  # +0x78 eye circle rect grow
        'eye_target': [0, 0],           # +0x80 / +0x84 where the irises look
        'look_mode': 0,                 # +0x88 0 with the frame, 1 at the eye target, 2 centred
        'tick': 0,                      # +0x04
        'blend_frame': 0,               # +0x8C
        'blend_pct': 0,                 # +0x90
        'blend_off': [0, 0, 0],         # +0x94
        'pre': [0, 0, 0, 0],            # +0xA4 PreRotation, +0xA8 PreTilt, +0xAC PreRoll, +0xB0
        'diff_a': [0] * 5,              # +0xB4
        'diff_b': [0] * 5,              # +0xC8
        'diff_norot': [False] * 5,      # +0xDC (bytes)
    }
    st.update(kw)
    return st


# ------------------------------------------------------------------ the XBallz object


def _find_master_lnz(resdir, prefix):
    d = os.path.join(resdir, 'LNZ')
    for n in (prefix + 'MASTER.lnz', prefix + '.lnz'):
        p = os.path.join(d, n)
        if os.path.exists(p):
            return p
    return None


class XBallz:
    def __init__(self, resdir, prefix, lnz_path=None, seed=1, variation=None, cache=None):
        import lnz as lnzmod
        self.bz = Ballz(resdir, prefix)
        # the XBallzData ring (XDLink +4 order from the XBallz itself): libs[0] the species library
        # (InitBallz 0x00429530), then the ones LoadAdditionalFrames chained; each gets g0, its
        # first group's number in the port's global group numbering (_groups keys)
        self.bz.g0 = 0
        self.libs = [self.bz]
        self.breed_lib = None                                # XBallzDataBase+0x178
        self.dl_lib = None                                   # XBallzDataBase+0x17C (downloaded frames)
        self.next_g0 = self.bz.bhd.num_groups
        b = self.bz.bhd
        self.nb = nb = b.num_ballz                           # XBallzData+0x150
        lnz_path = lnz_path or _find_master_lnz(resdir, prefix)
        if cache is None:                                    # caller may pass an already parsed LinezCache
            cache = lnzmod.load_cache(lnz_path, seed, variation)
        self.L = L = lnzmod.Linez(cache, nb).load()
        self.lnz_path = lnz_path
        self.species = L.species                             # Linez+0x18
        self.nadd = L.numAddBallz                            # Linez+0x0C
        # XBallz::XBallz 0x00428F30: the ZOrder state, the add group mask
        self.shade = [0] * 512                               # +0xA220
        self.prev_dz = [9999] * 512                          # +0xAA20
        self.rezorder = True                                 # +0x78E8
        self.group_mask = -1                                 # +0x10C4/+0x10C8
        self.fatness = None                                  # +0x9214 (ctor -1)
        self.fat = [0] * 512                                 # +0x9218
        # base ball sizes XBallz+0x188 (LoadBallzHeader 0x00428620: BHD s16 ballSize[] at +0x26)
        self.base = [0] * 512
        self._init_ball_size()
        self._first_time_ball_mods()
        self._init_added_ballz()
        self.after_tilt_base = -7                            # +0x9A18
        self._groups = {}
        self.align = {}                                      # XBallzData+0x144 (per frame)
        self.buf = None                                      # +0x7B34 diff/blend frame buffer
        self.cache = [None] * 4                              # +0x10CC BallFrameEx*[4]
        self.cache_idx = 0                                   # +0x7B2C

    # -------------------------------------------------- sizes / add balls
    def area(self, i):
        return self.L.bodyArea[i] if 0 <= i < 512 else 0

    def _init_ball_size(self):
        """XBallzData::InitBallSize 0x00427CD0: the base balls' sizes from the BHD."""
        for i in range(self.nb):
            self.base[i], = struct.unpack_from('<h', self.bz.bhd.data, 0x26 + 2 * i)

    def reload_linez_file(self):
        """XBallz::ReloadLinezFile 0x00429BF0 after the Linez's contents changed (UpdateLinezFileStuff):
        every ballz library's loaded groups purged (_PurgeAllBallData: made again from the raw frames
        with the new extensions, moves and projections), the alignment table emptied, base sizes,
        FirstTimeBallMods, InitAddedBallz (fatness 50, add groups morphed out), LoadTextures(0), the
        GetCartesian cache invalidated.  The z-order starts from the identity again; +0x78E8 (a full
        sort) and the group mask are left.  (The clothes' PutOnAll at its end: draw_pet.PetDrawer.)"""
        self._groups = {}
        self.align = {}
        self.nadd = self.L.numAddBallz
        self._init_ball_size()
        self._first_time_ball_mods()
        self._init_added_ballz()
        self.invalidate_cache()

    def _first_time_ball_mods(self):
        """XBallzDataBase::FirstTimeBallMods 0x00426260 (base balls only)."""
        L = self.L
        k = L.headEnlargement[0] + L.headEnlargement[1]
        if k != 100:
            for i in range(self.nb):
                if self.area(i) in HEAD_AREAS:
                    self.base[i] = tdiv(self.base[i] * k, 100)
        k = L.feetEnlargement[0] + L.feetEnlargement[1]
        if k != 100:
            for i in range(self.nb):
                if self.area(i) in (4, 5, 6, 7):
                    self.base[i] = tdiv(self.base[i] * k, 100)

    def _init_added_ballz(self):
        """XBallz::InitAddedBallz 0x00429680 (ends in SetFatness(50, true)).  It leaves the group mask
        and +0x78E8: only a changed mask asks for a full z sort (MorphAddedBallz)."""
        self.morph = [100] + [-1] * 15                       # +0x988 per add group
        self.add_off = [[0, 0, 0] for _ in range(self.nadd)]  # +0x7B38 + 12k
        self.add_active = [0] * self.nadd                     # +0x9CC + 4k
        self.nactive = 0                                      # +0x10C0
        for k, ab in enumerate(self.L.addBalls):
            if ab['addGroup'] == 0:
                self.add_off[k] = [ab['x'], ab['y'], ab['z']]
                self.base[self.nb + k] = ab['ballSize']
            else:
                self.add_off[k] = [0, 0, 0]
                self.base[self.nb + k] = 0
                self.morph[ab['addGroup']] = 0
        self.order = list(range(512))                         # +0x9A20
        self.morph_added_ballz(0, 100, True)
        self.set_fatness(50, True)

    def morph_added_ballz(self, group, pct, force):
        """XBallz::MorphAddedBallz 0x00429D20."""
        if self.morph[group] == -1 or (self.morph[group] == pct and not force):
            return
        self.morph[group] = pct
        f = float(pct) * 0.01                                # 0x00597800
        self.nactive = 0
        for k, ab in enumerate(self.L.addBalls):
            if ab['addGroup'] == group:
                off = [ab['x'], ab['y'], ab['z']]
                if ab['sizeBaseBall'] < 0:
                    self.base[self.nb + k] = xround(ab['ballSize'] * f)
                self.add_off[k] = [xround(off[0] * f), xround(off[1] * f), xround(off[2] * f)]
            self.add_active[k] = self.morph[ab['addGroup']]
            if self.add_active[k] > 0 or self.area(self.nb + k) in HEAD_AREAS:
                self.nactive = k + 1
        mask = 0
        for g in range(self.L.numAddGroups):
            if self.morph[g] > 0:
                mask |= 1 << g
        if mask != self.group_mask:
            # keep the first total entries of the z-order list inside [0, total)
            total = self.nb + self.nactive
            full = self.nb + self.nadd
            self.rezorder = True
            for j in range(total):
                e = self.order[j]
                if e >= total:
                    for m in range(total, full):
                        if self.order[m] < total:
                            self.order[j], self.order[m] = self.order[m], e
                            break
        self.group_mask = mask

    def set_fatness(self, fat, force=False):
        """XBallz::SetFatness 0x0042C670: +0x9218[i] = [Ballz Info] size diff + thin/fat share."""
        if fat == self.fatness and not force:
            return
        self.fatness = fat
        L = self.L
        n = self.nb + self.nadd
        for i in range(n):
            self.fat[i] = L.sizeDiff[i]
        if fat == 50:
            return
        for i in range(n):
            if fat < 50:
                t = L.thin[i]
                self.fat[i] += t - tdiv(t * fat, 50)
            else:
                t = L.fat[i]
                self.fat[i] += t - tdiv((100 - fat) * t, 50)

    def ball_size(self, st, i):
        """XBallz::GetBallSize 0x0042A050 (diameter, screen units)."""
        return ((self.base[i] + self.fat[i]) * st['ball_scale']) >> 8

    # -------------------------------------------------- raw frames
    def load_additional_frames(self, name, own_dirs=(), log=None):
        """XBallzDataBase::LoadAdditionalFrames 0x00428710 (name, XLibraryList): a new XBallzData
        (0x168 bytes) on the same base (+0xC) with path = RemoveFilename(name) (+0x14) and prefix =
        GetFilenameWOExtension(name) (+0x118), _LoadBallzHeader 0x00427070 (`path prefix .bhd`
        through the library list: the resource <PREFIX> of type BHD, found here with
        ballz.find_resource in own_dirs then the Rez modules); numBallz (+0x150) must equal the
        base's (else error 9 thrown); then XDLink::AttachTo(*base->next) 0x004032C0: inserted
        after the base's next link.  Its BDTs `<PREFIX><g>.bdt` come from the same module.
        Its catch (0x004288A7): the new XBallzData deleted, "#### WARNING: LoadAdditionalFrames
        failed:" logged (`log`: a list the message goes to), rethrown."""
        p = find_resource('BHD', name, own_dirs)
        prefix = os.path.splitext(os.path.basename(name.replace('\\', '/')))[0]
        try:
            if p is None:
                raise FileNotFoundError(name)                # error 4 (XReallyLoadFromResource)
            bz = Ballz(os.path.dirname(os.path.dirname(p)), prefix)
        except Exception as e:
            if log is not None:
                log.append(str(e))
                log.append('#### WARNING: LoadAdditionalFrames failed:\n#### "%s%s.bhd"'
                           % (name.replace('/', '\\').rsplit('\\', 1)[0] + '\\', prefix))
            raise
        if bz.bhd.num_ballz != self.nb:
            raise ValueError('%s: numBallz %d != %d (error 9)' % (name, bz.bhd.num_ballz, self.nb))
        bz.g0 = self.next_g0
        self.next_g0 += bz.bhd.num_groups
        n = len(self.libs)
        self.libs.insert((1 % n) + 1, bz)                    # after base->next
        return bz

    def load_breed_frames(self, name=None, own_dirs=()):
        """XBallzDataBase::LoadBreedFrames 0x00428B80 (the breed DLL's InitPet: Bunny
        "\\PtzFiles\\cat\\bn\\BN.bhd"): name NULL -> Linez+0x34AC (PORT: not used); the previous
        +0x178 is deleted (its ring link detached), then LoadAdditionalFrames(name, base +0x10, the
        pet's library list) -> +0x178."""
        if name is None:
            raise NotImplementedError('LoadBreedFrames(NULL): Linez+0x34AC')
        if self.breed_lib is not None:
            self.libs.remove(self.breed_lib)
            self.breed_lib = None
        self.breed_lib = self.load_additional_frames(name, own_dirs)
        return self.breed_lib

    def load_downloaded_frames(self, name, own_dirs=(), log=None):
        """XBallzDataBase::LoadDownloadedFrames 0x00428B40 (ScriptSprite::LoadDownloadedScripts with
        loadFrames): as load_breed_frames for +0x17C."""
        self.unload_downloaded_frames()
        self.dl_lib = self.load_additional_frames(name, own_dirs, log)
        return self.dl_lib

    def unload_downloaded_frames(self):
        """+0x17C deleted (its ring link detached; UnloadDownloadedScripts 0x00458457)."""
        if self.dl_lib is not None:
            self.libs.remove(self.dl_lib)
            self.dl_lib = None

    def real_data(self, f):
        """XBallzData::_GetRealData 0x004275B0 (f, false): the ring's first library (from the
        base) with firstFrame (+0x158) <= f < firstFrame + numFrames (+0x154), else None (with
        true: error 0x24 thrown)."""
        for bz in self.libs:
            b = bz.bhd
            if b.first_frame <= f < b.first_frame + b.num_frames:
                return bz
        return None

    def lib_of_group(self, g):
        for bz in self.libs:
            if bz.g0 <= g < bz.g0 + bz.bhd.num_groups:
                return bz
        raise IndexError(g)

    def group_of_frame(self, f):
        """The global group number of frame f (its library's g0 + the BDT group)."""
        bz = self.real_data(f)
        if bz is None:
            raise IndexError(f)                              # GetRawFramePtr: error 0x24 thrown
        return bz.g0 + bz.bhd.group_of(f - bz.bhd.first_frame)

    def _read_group(self, g):
        bz = self.lib_of_group(g)
        b = bz.bhd
        lg = g - bz.g0
        d = bz.bdt(lg)
        start = b.group_end[lg - 1] if lg else 0
        frames = []
        for fi in range(start, b.group_end[lg]):
            off = b.frame_off[fi]
            hdr = list(struct.unpack_from('<7h', d, off))
            balls = [list(struct.unpack_from('<3h4b', d, off + 14 + 10 * i)) for i in range(self.nb)]
            p = off + 14 + 10 * self.nb
            m, = struct.unpack_from('<h', d, p)
            mods = [list(struct.unpack_from('<hh', d, p + 2 + 4 * k)) for k in range(m)]
            frames.append({'hdr': hdr, 'balls': balls, 'mods': mods, 'index': b.first_frame + fi})
        return frames

    def raw_frame(self, f):
        """XBallzData::GetRawFramePtr 0x00427630 (+ ModifyRawBallzData on first load of a group):
        the frame's library in the ring (recursing into it), then its group."""
        g = self.group_of_frame(f)
        if g not in self._groups:
            frames = self._read_group(g)
            self._modify_raw(frames)
            self._groups[g] = frames
        bz = self.lib_of_group(g)
        lg = g - bz.g0
        start = bz.bhd.group_end[lg - 1] if lg else 0
        return self._groups[g][f - bz.bhd.first_frame - start]

    def _modify_raw(self, frames):
        """XBallzData::ModifyRawBallzData 0x004261E0."""
        L = self.L
        if self.species in (1, 2):
            self._update_alignment(frames)
            shape = {'body_ext': L.bodyExtension, 'face_ext': L.faceExtension, 'ear_ext': L.earExtension,
                     'leg_ext': tuple(L.legExtension), 'head_enlarge': tuple(L.headEnlargement),
                     'feet_enlarge': tuple(L.feetEnlargement), 'body_area': L.bodyArea[:self.nb],
                     'num_ballz': self.nb}
            if self.species == 1:
                ballz_shape.catz_modify_group(frames, shape)
            else:
                ballz_shape.dogz_modify_group(frames, shape)
        elif self.species != 0:
            return
        if L.moves:
            self._move_ballz(frames)
        if L.projectBalls:
            self._project_ballz(frames)

    def _update_alignment(self, frames):
        """Catz/DogzUpdateAlignmentList 0x00431550 / 0x00436210: per-frame body heading."""
        a, c = (3, 36) if self.species == 1 else (49, 54)
        for fr in frames:
            bl = fr['balls']
            dx = bl[a][0] - bl[c][0]
            dz = bl[a][2] - bl[c][2]
            if dx == 0 and dz == 0:
                v = 9999
            else:
                v = xround(fdlibm.atan2(dz, dx) * 256.0 / 6.283185307179586)
            if dz * dz + dx * dx < 500:
                v = 9999
            self.align[fr['index']] = v

    def _move_ballz(self, frames):
        """XBallzData::MoveBallz 0x00426520 ([Move] ball, dx, dy, dz[, refBall])."""
        for fr in frames:
            bl = fr['balls']
            for m in self.L.moves:
                v = [m['x'], m['y'], m['z']]
                rotate_by_ball(v, bl[m['key2']])
                p = bl[m['ball']]
                p[0], p[1], p[2] = s16(p[0] + v[0]), s16(p[1] + v[1]), s16(p[2] + v[2])

    def _project(self, bl, a, b, pct):
        A, B = bl[a], bl[b]
        for c in range(3):
            B[c] = s16(A[c] + tdiv((B[c] - A[c]) * pct, 100))

    def _project_ballz(self, frames):
        """XBallzData::ProjectBallz 0x00426370 ([Project Ball] stationary, projected, pct)."""
        for fr in frames:
            for pb in self.L.projectBalls:
                a, b = pb['stationary'], pb['projected']
                if a < self.nb and b < self.nb:
                    self._project(fr['balls'], a, b, pb['amount'])

    def check_alignment(self, f1, f2):
        """XBallzData::CheckAlignment 0x00427F60."""
        self.raw_frame(f1)
        self.raw_frame(f2)
        a, b = self.align.get(f1, 9999), self.align.get(f2, 9999)
        return 0 if a == 9999 or b == 9999 else a - b

    # -------------------------------------------------- diff / blend (buffer XBallz+0x7B34)
    def _to_buf(self, fin):
        if fin is not self.buf:
            self.buf = {'hdr': list(fin['hdr']), 'balls': [list(x) for x in fin['balls']], 'mods': [],
                        'index': fin.get('index')}
        return self.buf

    def generate_diff(self, fin, fa, fb, norot):
        """XBallz::GenerateDiffFrame 0x0042B060: fin + (frame fb - frame fa)."""
        A, B = self.raw_frame(fa), self.raw_frame(fb)
        out = self._to_buf(fin)
        L = self.L
        nb = self.nb
        S = [0] * 512
        for bi, dv in A['mods']:
            S[bi] -= dv
        for bi, dv in B['mods']:
            S[bi] += dv
        T = [0] * 512
        U = [0] * 512
        kb = L.keyBalls
        t1, t2, jaw = kb['tongue1'], kb['tongue2'], kb['jaw']
        if L.hasJaw:
            S[t1] = max(S[t1], 0)
            S[t2] = max(S[t2], 0)
            U[t1], U[t2] = S[t1], S[t2]
            T[t1] = T[t2] = 0
        for bi, dv in fin['mods']:
            if self.area(bi) == 16:
                T[bi] = dv if dv >= 0 else 0
                S[bi] = S[bi] if S[bi] > T[bi] else T[bi]
            else:
                S[bi] += dv
        for i in range(nb):
            d = [B['balls'][i][c] - A['balls'][i][c] for c in range(3)]
            if d[0] == 0 and d[1] == 0 and d[2] == 0:
                continue
            if not norot:
                rotate_by_ball(d, out['balls'][i])
            p = out['balls'][i]
            p[0], p[1], p[2] = s16(p[0] + d[0]), s16(p[1] + d[1]), s16(p[2] + d[2])
        if L.hasJaw and (S[t1] > 0 or S[t2] > 0):
            # tongue: placed relative to the jaw, mixed by size weights (unused for cats: jaw = -1)
            for i in (t1, t2):
                fj = fin['balls'][jaw]
                v1 = [fin['balls'][i][c] - fj[c] for c in range(3)]
                d = [B['balls'][i][c] - A['balls'][jaw][c] for c in range(3)]
                if not norot:
                    rotate_by_ball(d, out['balls'][jaw])
                w = U[i] + T[i]
                if w > 0:
                    k = tdiv(U[i] * 100, w)
                    d = [v1[c] + tdiv((d[c] - v1[c]) * k, 100) for c in range(3)]
                rec = list(fin['balls'][jaw])
                out['balls'][i] = [s16(rec[0] + d[0]), s16(rec[1] + d[1]), s16(rec[2] + d[2])] + rec[3:]
        out['mods'] = [[i, s16(S[i])] for i in range(nb) if S[i] != 0]
        return out

    def generate_blend(self, fin, st):
        """XBallz::GenerateBlendFrame 0x0042AC60: (aligned blend_frame + off)*(100-w) + raw*w."""
        w = st['blend_pct']
        A = self.raw_frame(st['frame'])
        B = self.raw_frame(st['blend_frame'])
        out = self._to_buf(fin)
        off = st['blend_off']
        ang = norm_angle(self.check_alignment(st['frame'], st['blend_frame']))
        for i in range(self.nb):
            b = list(B['balls'][i][:3])
            if ang:
                c, s = COS[ang], SIN[ang]
                bx, bz = b[0], b[2]
                b[2] = s16((c * bz - s * bx) >> 8)
                b[0] = s16((bz * s + c * bx) >> 8)
            a = A['balls'][i]
            p = out['balls'][i]
            for c in range(3):
                p[c] = s16(tdiv((b[c] + off[c]) * (100 - w) + a[c] * w, 100))
        out['mods'] = []                  # 0x0042AECC: size-mod count forced to 0
        return out

    # -------------------------------------------------- GetCartesianCoordinates
    def calc_after_tilt(self, rot, frame):
        """XBallz::CalcAfterTilt 0x0042B9E0 (chest ball = Linez key ball +0x878)."""
        base = self.after_tilt_base
        if base == 0:
            return 0
        a = rot
        chest = self.L.keyBalls['chest']
        if chest >= 0:
            v = [0, 0, 100]
            rotate_by_ball(v, frame['balls'][chest])
            if v[0] or v[2]:
                a = rot + xround(fdlibm.atan2(v[0], v[2]) * 256.0 / 6.283185307179586)
        a = norm_angle(a)
        if a > 0:
            return base + tdiv(abs(0x40 - a), -10)
        return base + tdiv(abs(a + 0x40), -10)

    CACHE_KEYS = ('frame', 'scale_xyz', 'pet_scale', 'leg', 'ball_scale', 'rot', 'tilt', 'roll', 'after_tilt',
                  'after_tilt_fixed', 'head', 'eye_size', 'eye_grow', 'blend_frame', 'blend_pct', 'blend_off',
                  'pre', 'diff_a', 'diff_b', 'diff_norot', 'tick', 'lid_tilt', 'lids', 'eye_target', 'look_mode')

    def _state_key(self, st):
        return tuple(tuple(st[k]) if isinstance(st[k], list) else st[k] for k in self.CACHE_KEYS)

    def invalidate_cache(self):
        """XBallz::InvalidateCache 0x00429CF0 (also done by ReloadLinezFile / ClothesAddBallzChanged;
        NOT by SetFatness or MorphAddedBallz)."""
        self.cache = [None] * 4

    def get_cartesian(self, st):
        """XBallz::GetCartesianCoordinates 0x0042BBF0 -> BallFrameEx (dict).
        4-slot cache (XBallz+0x10CC): a hit = first 0xE4 bytes of the BallState equal to a slot's copy,
        returns the cached frame and only refreshes BallState+0x104..+0x110 (minx, miny, maxx, maxy).
        The copy is taken BEFORE CalcAfterTilt writes +0x4C."""
        key = self._state_key(st)
        for j in range(4):
            c = self.cache[j]
            if c is not None and c[0] == key:
                fx = c[1]
                st.setdefault('bounds', [0] * 7)[:4] = fx['bbox'][0], fx['bbox'][1], fx['bbox'][3], fx['bbox'][4]
                return fx
        self.cache_idx = (self.cache_idx + 1) & 3 if self.cache_idx < 3 else 0
        fx = self._compute_cartesian(st)
        self.cache[self.cache_idx] = (key, fx)
        return fx

    def _compute_cartesian(self, st):
        L = self.L
        nb = self.nb
        total = nb + self.nactive
        fr = self.raw_frame(st['frame'])
        for l in range(5):
            fa, fb = st['diff_a'][l], st['diff_b'][l]
            # GetCartesianCoordinates 0x0042BD22: both frames in a library (_GetRealData(f, false))
            if fa >= 0 and fb >= 0 and fa != fb and self.real_data(fa) is not None \
                    and self.real_data(fb) is not None:
                fr = self.generate_diff(fr, fa, fb, st['diff_norot'][l])
        if st['blend_pct']:
            fr = self.generate_blend(fr, st)
        balls = [list(x) for x in fr['balls']] + [[0, 0, 0, 0, 0, 0, 0] for _ in range(self.nactive)]
        # DoSpeciesSpecificMods 0x00426680 (BallMods = BallState+0x18)
        if st['leg'][0] or st['leg'][1]:
            if self.species == 1:
                ballz_shape.catz_extend_leg_length_frame(balls, st['leg'][0], st['leg'][1])
            elif self.species == 2:
                ballz_shape.dogz_extend_leg_length_frame(balls, st['leg'][0], st['leg'][1])
        # add balls: base ball record + offset rotated by the base ball's own angles
        for k in range(self.nactive):
            p = balls[nb + k]
            if self.add_active[k] <= 0:
                p[0] = p[1] = p[2] = 0x5000
                continue
            base = balls[L.addBalls[k]['base']]
            p[:] = list(base)
            off = self.add_off[k]
            if off[0] or off[1] or off[2]:
                v = list(off)
                rotate_by_ball(v, base)
                p[0], p[1], p[2] = s16(p[0] + v[0]), s16(p[1] + v[1]), s16(p[2] + v[2])
        # runtime [Project Ball] entries involving add balls
        if L.projectUsesAddBalls:
            for pb in L.projectBalls:
                a, b = pb['stationary'], pb['projected']
                if b >= nb or a >= nb:
                    self._project(balls, a, b, pb['amount'])
        # head rotation about the neck (Linez key ball +0x87C)
        neck = L.keyBalls['neck']
        for i in range(total):
            if self.area(i) in HEAD_AREAS and (i < nb or self.add_active[i - nb] > 0):
                v = list(balls[i][:3])
                head_rotation(v, st['head'], balls[neck][:3])
                balls[i][0], balls[i][1], balls[i][2] = s16(v[0]), s16(v[1]), s16(v[2])
        if not st['after_tilt_fixed']:
            st['after_tilt'] = self.calc_after_tilt(st['rot'], fr)
        sx = st['scale_xyz'][0] + st['pet_scale']
        sy = st['scale_xyz'][1] + st['pet_scale']
        sz = st['scale_xyz'][2] + st['pet_scale']
        pre = st['pre']
        has_pre = any(pre)
        draw_small = L.drawSmallBalls != 0
        radii = [0] * total
        v = [0, 0, 0]
        for i in range(total):
            if i >= nb and self.add_active[i - nb] <= 0:
                v[0] = v[1] = 0x5000      # z keeps the previous ball's value (stale local)
                r = 0
            else:
                p = balls[i]
                v = [(p[0] * sx) >> 8, (p[1] * sy) >> 8, (p[2] * sz) >> 8]
                if has_pre:
                    rotate_point(v, pre[0], pre[2], pre[1], pre[3])
                rotate_point(v, st['rot'], st['roll'], st['tilt'], st['after_tilt'])
                r = calc_half_width(st['ball_scale'], self.base[i] + self.fat[i], draw_small)
            radii[i] = s16(r)
            balls[i][0], balls[i][1], balls[i][2] = s16(v[0]), s16(v[1]), s16(v[2])
        self._dynamic_ball_size_mods(st, fr, radii)
        mn = [9999, 9999, 9999]
        mx = [-9999, -9999, -9999]
        for i in range(total):
            if i >= nb and self.add_active[i - nb] <= 0:
                continue
            if L.omit[i]:
                continue
            r = radii[i]
            for c in range(3):
                mn[c] = min(mn[c], balls[i][c] - r)
                mx[c] = max(mx[c], balls[i][c] + r)
        mn[0] -= 5
        mn[1] -= 5
        mx[0] += 5
        mx[1] += 5
        fx = {'bbox': [s16(mn[0]), s16(mn[1]), s16(mn[2]), s16(mx[0]), s16(mx[1]), s16(mx[2])],
              'rect': [mn[0], mn[1], mx[0], mx[1]], 'minz': mn[2], 'maxz': mx[2], 'depth': mx[2] - mn[2],
              'balls': balls, 'radii': radii, 'total': total}
        # BallState +0x104..+0x11C
        st['bounds'] = [mn[0], mn[1], mx[0], mx[1], mn[2], mx[2], mx[2] - mn[2]]
        return fx

    def _dynamic_ball_size_mods(self, st, fr, radii):
        """XBallz::DoDynamicBallSizeMods 0x0042C750."""
        L = self.L
        ds = L.drawSmallBalls != 0
        for bi, dv in fr['mods']:
            radii[bi] = s16(calc_half_width(st['ball_scale'], self.base[bi] + self.fat[bi] + dv, ds))
        re, le = L.eyes['rightEye'], L.eyes['leftEye']
        if re >= 0:
            radii[re] = s16(radii[re] + st['eye_size'][0])
        if le >= 0:
            radii[le] = s16(radii[le] + st['eye_size'][1])
        if L.addBallSizeBaseUsed and self.nactive > 0:
            for k in range(self.nactive):
                src = L.addBalls[k]['sizeBaseBall']
                if src >= 0:
                    i = self.nb + k
                    radii[i] = s16(((self.base[i] * st['ball_scale']) >> 8) + radii[src])
        for i in range(len(radii)):
            radii[i] = 0 if radii[i] < 0 else (0x40 if radii[i] > 0x40 else radii[i])

    # -------------------------------------------------- ZOrder / Display
    def zorder(self, fx, tol):
        """XBallz::ZOrder 0x0042D9C0: persistent bubble sort (far = larger z first) + z shade."""
        L = self.L
        n = fx['total']
        z = [b[2] for b in fx['balls']]
        chest, butt = L.keyBalls['chest'], L.keyBalls['butt']
        have_mid = chest >= 0 and butt >= 0 and fx['depth'] != 0
        mid = tdiv(z[butt] + z[chest], 2) if have_mid else -1
        o = self.order
        swapped = True
        while swapped and n > 1:
            swapped = False
            for j in range(n - 1):
                a, b = o[j], o[j + 1]
                if z[b] - z[a] > tol:
                    o[j], o[j + 1] = b, a
                    swapped = True
        f = L.zShadeSlope * 0.02 + 2.2                       # 0x00598310, 0x00598308
        for i in range(n):
            if i >= self.nb and self.add_active[i - self.nb] <= 0:
                continue
            if not have_mid:
                continue
            dz = z[i] - mid
            if abs(dz - self.prev_dz[i]) > 10:
                s = xround(float(dz * 6) * f / float(fx['depth']))
                self.shade[i] = max(-6, min(6, s))
                self.prev_dz[i] = dz
        kb, ey = L.keyBalls, L.eyes
        head, jaw = kb['head'], kb['jaw']
        if head >= 0 and ey['rightEye'] >= 0 and ey['leftEye'] >= 0 and jaw >= 0:
            pos = [0] * 512
            for j in range(n):
                pos[o[j]] = j
            for eye in (ey['leftEye'], ey['rightEye']):
                if z[eye] < z[head] and pos[eye] < pos[head]:
                    o[pos[eye]], o[pos[head]] = head, eye
                    pos[eye], pos[head] = pos[head], pos[eye]
            if L.hasJaw and L.hasChin:
                seq = [jaw, kb['chin'], kb['tongue1'], kb['tongue2']]
                for cnt in range(1, 4):
                    for q in range(cnt):
                        a, b = seq[q], seq[q + 1]
                        if pos[a] > pos[b]:
                            o[pos[a]], o[pos[b]] = b, a
                            pos[a], pos[b] = pos[b], pos[a]

    def display(self, st, origin=(0, 0)):
        """XBallz::DisplayBallzFrame 0x0042E810 up to the circle draw: per-ball records in draw order.
        origin = sprite rect left/top (screen = origin - bbox.min + ball)."""
        L = self.L
        fx = self.get_cartesian(st)
        ox = origin[0] - fx['bbox'][0]
        oy = origin[1] - fx['bbox'][1]
        self.zorder(fx, 0 if self.rezorder else 4)
        self.rezorder = False
        ey = L.eyes
        out = []
        for j in range(fx['total']):
            i = self.order[j]
            if i >= self.nb and self.add_active[i - self.nb] <= 0:
                continue
            is_eye = i in (ey['rightEye'], ey['leftEye'])
            if i in (ey['rightIris'], ey['leftIris']):
                continue                      # drawn by DrawEyeball
            if L.omit[i]:
                continue                      # stacked sprite slot, no circle
            r = fx['radii'][i]
            if r <= 0 or self.area(i) == 14:
                continue                      # whisker balls: no circle
            x = fx['balls'][i][0] + ox
            y = fx['balls'][i][1] + oy
            rect = [x - r, y - r, x + r, y + r]
            if st['eye_grow'] and is_eye:
                g = st['eye_grow']
                rect = [rect[0] - g, rect[1] - g, rect[2] + g, rect[3] + g]
            out.append({'ball': i, 'x': x, 'y': y, 'z': fx['balls'][i][2], 'r': r, 'rect': rect,
                        'shade': self.shade[i], 'eye': is_eye, 'color': L.color[i],
                        'rot': fx['balls'][i][3:6]})
        return fx, out


# ------------------------------------------------------------------ CLI


def _png(path, fx, recs, pal):
    from PIL import Image, ImageDraw
    w = fx['bbox'][3] - fx['bbox'][0] + 1
    h = fx['bbox'][4] - fx['bbox'][1] + 1
    im = Image.new('RGB', (max(w, 1), max(h, 1)), (255, 255, 255))
    dr = ImageDraw.Draw(im)
    for rc in recs:
        c = pal[rc['color']] if pal and 0 <= rc['color'] < 256 else (128, 128, 128)
        dr.ellipse(rc['rect'], fill=tuple(c), outline=(0, 0, 0))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('resdir')
    ap.add_argument('prefix')
    ap.add_argument('--lnz')
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--variation', type=int)
    ap.add_argument('--frame', type=int, nargs='+', default=[0])
    for k in ('rot', 'tilt', 'roll', 'head-rot', 'head-tilt', 'head-cock', 'pet-scale', 'ball-scale',
              'after-tilt'):
        ap.add_argument('--' + k, type=int)
    ap.add_argument('--scale-xyz', type=int, nargs=3, default=[0, 0, 0])
    ap.add_argument('--pre', type=int, nargs=3, default=[0, 0, 0])
    ap.add_argument('--leg', type=int, nargs=2, default=[0, 0])
    ap.add_argument('--fat', type=int, default=50)
    ap.add_argument('--origin', type=int, nargs=2, default=[0, 0])
    ap.add_argument('--json', action='store_true')
    ap.add_argument('--png', action='store_true')
    ap.add_argument('--out', default=os.path.join(ROOT, 'gfx', 'debug'))
    a = ap.parse_args(argv)
    xb = XBallz(a.resdir, a.prefix, a.lnz, a.seed, a.variation)
    xb.set_fatness(a.fat)
    L = xb.L
    pal = None
    if a.png:
        try:
            import palette
            pal = palette.game_palette()
        except Exception:
            pal = None
    res = []
    for f in a.frame:
        st = ball_state(frame=f, scale_xyz=a.scale_xyz, leg=a.leg,
                        pet_scale=a.pet_scale if a.pet_scale is not None else L.defaultScales[0],
                        ball_scale=a.ball_scale if a.ball_scale is not None else L.defaultScales[1],
                        rot=a.rot or 0, tilt=a.tilt or 0, roll=a.roll or 0,
                        head=[a.head_rot or 0, a.head_tilt or 0, a.head_cock or 0],
                        pre=[a.pre[0], a.pre[1], a.pre[2], 0])
        if a.after_tilt is not None:
            st['after_tilt'], st['after_tilt_fixed'] = a.after_tilt, True
        fx, recs = xb.display(st, a.origin)
        res.append({'frame': f, 'bbox': fx['bbox'], 'after_tilt': st['after_tilt'],
                    'balls': [{k: rc[k] for k in ('ball', 'x', 'y', 'z', 'r', 'shade')} for rc in recs]})
        if a.png:
            name = '%s_%s_f%d_r%d.png' % (a.prefix, os.path.splitext(os.path.basename(xb.lnz_path))[0], f,
                                          st['rot'])
            _png(os.path.join(a.out, name), fx, recs, pal)
        if not a.json:
            print('frame %d: bbox %s after_tilt %d, %d circles; lnz %s' % (
                f, fx['bbox'], st['after_tilt'], len(recs), os.path.relpath(xb.lnz_path, ROOT)))
    if a.json:
        print(json.dumps(res))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
