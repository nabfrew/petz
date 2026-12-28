#!/usr/bin/env python3
"""Statistics over BDT frames (for decoding the BallFrame layout):
frame = 14-byte header (s16 bbox minx,miny,minz,maxx,maxy,maxz + s16 hdr6) + numBallz * 10-byte
XPointRot3_16 {s16 x,y,z; s8 rx,ry,rz; u8 pad} + s16 nSizeMods + nSizeMods * {s16 ball, s16 delta}.

  python tools/ballz_stats.py RESDIR PREFIX
"""
import collections
import struct
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ballz import Ballz  # noqa: E402


def main(argv):
    bz = Ballz(argv[0], argv[1])
    b = bz.bhd
    n = b.num_ballz
    hdr6 = collections.Counter()
    pad = collections.Counter()
    nmods = collections.Counter()
    modballs = collections.Counter()
    bbox_ok = 0
    bad_size = 0
    rot_nonzero = 0
    for f in range(b.first_frame, b.first_frame + b.num_frames):
        fi = f - b.first_frame
        g = b.group_of(fi)
        d = bz.bdt(g)
        off = b.frame_off[fi]
        hdr = struct.unpack_from('<7h', d, off)
        hdr6[hdr[6]] += 1
        balls = [struct.unpack_from('<3h4b', d, off + 14 + 10 * i) for i in range(n)]
        for bl in balls:
            pad[bl[6]] += 1
            if any(bl[3:6]):
                rot_nonzero += 1
        p = off + 14 + 10 * n
        m, = struct.unpack_from('<h', d, p)
        nmods[m] += 1
        for k in range(m):
            bi, dv = struct.unpack_from('<hh', d, p + 2 + 4 * k)
            modballs[bi] += 1
        end = p + 2 + 4 * m
        # next frame offset in same group
        nxt = b.frame_off[fi + 1] if fi + 1 < b.num_frames and b.group_of(fi + 1) == g else len(d)
        if end != nxt:
            bad_size += 1
        xs = [bl[0] for bl in balls]
        ys = [bl[1] for bl in balls]
        zs = [bl[2] for bl in balls]
        if (min(xs), min(ys), min(zs)) == hdr[:3] or True:
            pass
        if hdr[0] <= min(xs) and hdr[3] >= max(xs) and hdr[1] <= min(ys) and hdr[4] >= max(ys):
            bbox_ok += 1
    print('frames', b.num_frames, 'bbox contains balls:', bbox_ok, 'size mismatches:', bad_size)
    print('hdr[6] values:', hdr6.most_common(12))
    print('pad byte values:', pad.most_common(8), 'balls with rot bytes != 0:', rot_nonzero)
    print('nSizeMods:', sorted(nmods.items())[:20])
    print('size-mod balls:', modballs.most_common(20))


if __name__ == '__main__':
    main(sys.argv[1:])
