#!/usr/bin/env python3
"""BHD/BDT ball-animation reader (format from XBallzData::_LoadBallzHeader 0x00427070
and XBallzData::GetRawFramePtr 0x00427630).

BHD (header, one per species/object), little-endian:
  +0x000 u16 headerSize  == 0x0C66
  +0x002 u16 frameHdrSize == 0x0E (on-disk BallFrame header)
  +0x004 u16 version     == 15
  +0x006 s16 numBallz    -> XBallzData+0x150
  +0x008 u32 firstFrame  -> +0x158 (frame number base, 0 for base files)
  +0x00C u32 numFrames   -> +0x154
  +0x010 u32 standFrame  -> +0x160 (relative to firstFrame; GetRawStandFrame 0x00428F10: `unk10` here)
  +0x014 s16[6] bbox     union of the frames' bboxes, not read; +0x020 s16[3] 0
  +0x0AC s16 numGroups   (<500) -> +0x15C   == number of BDT files
  +0x0AE s16 groupEnd[500]  cumulative frame count per BDT file
  +0x496 u32 [500]       runtime XMemory* per BDT (0 on disk)
  +0xC66 u32 frameOff[numFrames]   offset of each frame inside its BDT
BDT (one per group, resource `<PREFIX><group>`):
  +0 u32 fileSize, +4 u16 version (15), +6 copyright string (0x4E bytes)
  frames at frameOff: 14-byte header + numBallz * 10-byte ball records

A pet's XBallz can chain more libraries after its species one (XBallzDataBase::LoadAdditionalFrames
0x00428710, tools/ballz_pose.py): the Bunny's BN (firstFrame 16040) after CAT (frames 0..16039).

  python tools/ballz.py RESDIR PREFIX [FRAME ...]     e.g. res/Petz_4_Rez MOUSE 0 1
"""
import os
import struct
import sys

COPYRIGHT = b'PFM_[V4.015] (c) 1999 The Learning Company Properties, Inc. (Hi Mom, indeed!)'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# XMemory::XFindNamedResource 0x00417010 (type = the extension, name = the file name without
# directory and extension): the XMemory's XLibraryList first (a pet's: LnzInfo's list 0x005432E0 =
# the breed DLL(s) of its ancestry, then the current area's, g_CurrentArea vslot 0xC0), then
# g_ShlGlobals+0x4A0 (the exe), the Snd DLLs (+0x4B0, '.wav' only), then the Rez DLLs in their
# load order (+0x4A4: Petz 4 Rez, Dogz 4 Rez, Catz 4 Rez; CShlGlobals 0x004546E0).  The res/
# module dirs of the fixed part (non-wav):
REZ_ORDER = ('Petz_4', 'Petz_4_Rez', 'Dogz_4_Rez', 'Catz_4_Rez')


def find_resource(rtype, name, own_dirs=()):
    """'\\PtzFiles\\cat\\bn\\BN.bhd' (rtype 'BHD') -> the res/ path of resource BN of type BHD in the
    first module that has it: own_dirs (the library list's modules, absolute or under res/), then
    REZ_ORDER.  None if no module has it.  FindResourceA names are case-insensitive."""
    stem = os.path.splitext(os.path.basename(name.replace('\\', '/')))[0].upper()
    dirs = [d if os.path.isabs(d) else os.path.join(ROOT, 'res', d) for d in own_dirs]
    dirs += [os.path.join(ROOT, 'res', m) for m in REZ_ORDER]
    for d in dirs:
        td = os.path.join(d, rtype)
        if not os.path.isdir(td):
            continue
        for f in sorted(os.listdir(td)):
            if os.path.splitext(f)[0].upper() == stem:
                return os.path.join(td, f)
    return None


class XApexError(Exception):
    """An XApex error the engine throws (XApex::theirError; `code`: its number)."""

    def __init__(self, code, msg):
        super().__init__(msg)
        self.code = code


class Bhd:
    def __init__(self, data, name='?'):
        self.data = data
        (self.header_size, self.frame_hdr_size, self.version, self.num_ballz,
         self.first_frame, self.num_frames, self.unk10) = struct.unpack_from('<HHHhIII', data, 0)
        self.num_groups, = struct.unpack_from('<h', data, 0xAC)
        # XBallzData::_LoadBallzHeader 0x00427070's checks, in its order, each logged and thrown
        # as XApex error 9 (the Music Box's _DOG_MBOX_H1.bhd is version 14: tools/toybeh/Music_Box.py)
        if self.version != 15:
            raise XApexError(9, '###ERROR!  File %s is corrupt.  Verison number is %d and should be %d'
                             % (name, self.version, 15))
        if self.num_groups > 499:
            raise XApexError(9, "#### BIG 'OL ERROR:  You have %d groups -- TOO MANY" % self.num_groups)
        if self.header_size != 0xC66:
            raise XApexError(9, '#### ERROR: ballData->headerSize (%d) != sizeof(*ballData) (%d)'
                             % (self.header_size, 0xC66))
        if self.frame_hdr_size != 0x0E:
            raise XApexError(9, '#### ERROR: ballData->BallFrameHeaderSize (%d) != sizeof(BallFrame) (%d)'
                             % (self.frame_hdr_size, 0x0E))
        self.group_end = list(struct.unpack_from('<%dh' % self.num_groups, data, 0xAE))
        self.frame_off = list(struct.unpack_from('<%dI' % self.num_frames, data, 0xC66))

    def group_of(self, frame):
        for g, end in enumerate(self.group_end):
            if frame < end:
                return g
        raise IndexError(frame)


class Ballz:
    def __init__(self, resdir, prefix):
        self.resdir, self.prefix = resdir, prefix
        with open(os.path.join(resdir, 'BHD', prefix + '.bhd'), 'rb') as f:
            self.bhd = Bhd(f.read(), prefix + '.bhd')
        self._bdt = {}

    def bdt(self, g):
        if g not in self._bdt:
            with open(os.path.join(self.resdir, 'BDT', '%s%d.bdt' % (self.prefix, g)), 'rb') as f:
                d = f.read()
            size, ver = struct.unpack_from('<IH', d, 0)
            assert size == len(d) and ver == 15 and d[6:6 + len(COPYRIGHT)] == COPYRIGHT
            self._bdt[g] = d
        return self._bdt[g]

    def raw_frame(self, frame):
        g = self.bhd.group_of(frame)
        d = self.bdt(g)
        off = self.bhd.frame_off[frame]
        n = self.bhd.num_ballz
        hdr = struct.unpack_from('<7h', d, off)
        balls = [struct.unpack_from('<5h', d, off + 14 + 10 * i) for i in range(n)]
        return hdr, balls


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 1
    bz = Ballz(argv[0], argv[1])
    b = bz.bhd
    print('balls %d frames %d (first %d) groups %d unk10 %d' % (
        b.num_ballz, b.num_frames, b.first_frame, b.num_groups, b.unk10))
    print('hdr 0x14..0xAC:', struct.unpack_from('<76h', b.data, 0x14))
    print('group ends:', b.group_end)
    for a in argv[2:]:
        hdr, balls = bz.raw_frame(int(a))
        print('frame %s (group %d off %X): hdr %s' % (a, b.group_of(int(a)), b.frame_off[int(a)], hdr))
        for i, ball in enumerate(balls):
            print('   ball %3d: %s' % (i, ball))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
