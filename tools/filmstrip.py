#!/usr/bin/env python3
"""Decode Petz 4 filmstrips (FLH header + FLM pixel data) to PNG frames + JSON.

  python tools/filmstrip.py                 # every res/**/FLH/*.flh with its FLM
  python tools/filmstrip.py res/Petz_4_Rez/FLH/HART.flh ...
  python tools/filmstrip.py --info HART     # print the header of one filmstrip

Format (verified against Filmstrip::GetBounds 0x0043F770, GetFlags 0x0043F7E0,
GetPlacementBounds 0x0043F830, GetMaxBounds 0x0043F8A0, GetComment 0x0043F9C0,
GetCommentCount 0x0043FA30, GetBits 0x0043FEE0, DrawFilmstripImage 0x00440020):

FLH (header, little endian)
  +0x00 u32  version        always 0x65 (101); not checked by the loader
  +0x04 s16  numFrames      -> Filmstrip+0x10
  +0x06 s16  maxWidth       GetMaxBounds = (0, 0, maxWidth, maxHeight)
  +0x08 s16  maxHeight
  +0x0A u16  pad (0)
  +0x0C      frame[numFrames], 40 (0x28) bytes each:
       +0x00 s16 l,t,r,b   bounds: where the frame sits in the strip's coordinate space
       +0x08 s16 l,t,r,b   placement bounds (GetPlacementBounds)
       +0x10 char[16]      comment = group name, NUL-terminated (GetCommentIndex is an exact strcmp)
       +0x20 u32  flags    bit 2 (4) = last frame of a group (GetCommentCount)
       +0x24 u32  offset   byte offset of the frame's pixels in the FLM
FLM: raw 8-bit palette indices. Frame = (r-l) x (b-t) pixels, rows padded to 4 bytes,
     stored BOTTOM-UP (DIB order). No compression.
Transparency: every caller passes colour 0xFD (253, magenta) -> sColorIndexTranslateTable[253]
     = 253; pixels equal to it are skipped by the blitter.
"""
import glob
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import palette as P  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TRANSPARENT = 0xFD
FRAME_SIZE = 0x28
HEADER_SIZE = 0x0C


def parse_flh(data):
    ver, n, mw, mh, pad = struct.unpack_from('<IhhhH', data, 0)
    frames = []
    for i in range(n):
        o = HEADER_SIZE + FRAME_SIZE * i
        l, t, r, b, pl, pt, pr, pb = struct.unpack_from('<8h', data, o)
        comment = data[o + 0x10:o + 0x20].split(b'\0', 1)[0].decode('latin-1')
        flags, offset = struct.unpack_from('<II', data, o + 0x20)
        frames.append({'index': i, 'bounds': [l, t, r, b], 'placement': [pl, pt, pr, pb],
                       'comment': comment, 'flags': flags, 'offset': offset})
    return {'version': ver, 'numFrames': n, 'maxWidth': mw, 'maxHeight': mh, 'pad': pad,
            'frames': frames, 'trailing': len(data) - (HEADER_SIZE + FRAME_SIZE * n)}


def groups(hdr):
    """Named groups as the engine sees them: GetCommentIndex finds the first frame whose
    comment equals the name; GetCommentCount(i) = (first j >= i with flags & 4) - i + 1,
    or 1 if no such frame (original quirk). [ORIG-BUG OB-46]"""
    fr = hdr['frames']
    out = []
    for f in fr:
        if not f['comment']:
            continue
        if any(g['name'] == f['comment'] for g in out):
            continue  # GetCommentIndex returns the first match only
        i = f['index']
        cnt = 1
        for j in range(i, len(fr)):
            if fr[j]['flags'] & 4:
                cnt = j - i + 1
                break
        out.append({'name': f['comment'], 'start': i, 'count': cnt})
    return out


def frame_pixels(hdr, flm, i):
    """Top-down list of rows (bytes) of frame i."""
    l, t, r, b = hdr['frames'][i]['bounds']
    w, h = r - l, b - t
    if w <= 0 or h <= 0:
        return w, h, []
    stride = (w + 3) & ~3
    off = hdr['frames'][i]['offset']
    rows = [flm[off + y * stride: off + y * stride + w] for y in range(h)]
    rows.reverse()  # bottom-up on disk
    return w, h, rows


def save_png(path, w, h, rows, pal):
    from PIL import Image
    img = Image.frombytes('P', (w, h), b''.join(rows))
    flat = []
    for c in pal:
        flat.extend(c)
    img.putpalette(flat)
    img.info['transparency'] = TRANSPARENT
    img.save(path, transparency=TRANSPARENT)


def source_of(flh_path):
    rel = os.path.relpath(flh_path, os.path.join(ROOT, 'res')).replace('\\', '/')
    parts = rel.split('/')
    return '/'.join(parts[:-2])  # e.g. Petz_4_Rez, Area/Family_Room, Toyz/Arrowhead


def decode(flh_path, outroot, pal, quiet=False):
    name = os.path.splitext(os.path.basename(flh_path))[0]
    flm_path = os.path.join(os.path.dirname(os.path.dirname(flh_path)), 'FLM', name + '.flm')
    with open(flh_path, 'rb') as f:
        hdr = parse_flh(f.read())
    flm = b''
    if os.path.exists(flm_path):
        with open(flm_path, 'rb') as f:
            flm = f.read()
    od = os.path.join(outroot, name)
    os.makedirs(od, exist_ok=True)
    problems = []
    for fr in hdr['frames']:
        i = fr['index']
        w, h, rows = frame_pixels(hdr, flm, i)
        fr['width'], fr['height'] = w, h
        need = fr['offset'] + ((w + 3) & ~3) * h if w > 0 and h > 0 else fr['offset']
        if need > len(flm):
            problems.append('frame %d needs %d bytes, FLM has %d' % (i, need, len(flm)))
            fr['png'] = None
            continue
        if not rows:
            fr['png'] = None
            continue
        fn = 'frame_%03d.png' % i
        save_png(os.path.join(od, fn), w, h, rows, pal)
        fr['png'] = fn
    meta = {'name': name, 'source': source_of(flh_path), 'flmSize': len(flm),
            'transparentIndex': TRANSPARENT, 'rowOrder': 'bottom-up on disk; PNGs are top-down',
            'groups': groups(hdr), **hdr}
    if problems:
        meta['problems'] = problems
    with open(os.path.join(od, 'filmstrip.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    if not quiet:
        print('%-28s %-34s %3d frames %4dx%-4d groups=%d%s' % (
            name, meta['source'], hdr['numFrames'], hdr['maxWidth'], hdr['maxHeight'],
            len(meta['groups']), ' PROBLEMS: ' + '; '.join(problems) if problems else ''))
    return meta


def main(argv):
    if argv[:1] == ['--info']:
        for n in argv[1:]:
            for p in glob.glob(os.path.join(ROOT, 'res', '**', 'FLH', n.upper() + '.flh'), recursive=True):
                with open(p, 'rb') as f:
                    hdr = parse_flh(f.read())
                print(p)
                print(' ver %(version)d frames %(numFrames)d max %(maxWidth)dx%(maxHeight)d pad %(pad)d trailing %(trailing)d' % hdr)
                for fr in hdr['frames']:
                    print('  %3d bounds %-22s place %-22s flags %08x off %8d %r' % (
                        fr['index'], fr['bounds'], fr['placement'], fr['flags'], fr['offset'], fr['comment']))
                for g in groups(hdr):
                    print('  group', g)
        return 0
    paths = argv or sorted(glob.glob(os.path.join(ROOT, 'res', '**', 'FLH', '*.flh'), recursive=True))
    outroot = os.path.join(ROOT, 'gfx', 'filmstrip')
    os.makedirs(outroot, exist_ok=True)
    pal = P.game_palette('8bpp')
    index = {}
    nfr = 0
    for p in paths:
        m = decode(p, outroot, pal)
        index[m['name']] = {'source': m['source'], 'frames': m['numFrames'],
                            'max': [m['maxWidth'], m['maxHeight']],
                            'groups': [g['name'] for g in m['groups']]}
        nfr += m['numFrames']
    if not argv:
        with open(os.path.join(outroot, 'index.json'), 'w') as f:
            json.dump(index, f, indent=1)
    print('%d filmstrips, %d frames -> %s' % (len(index), nfr, outroot))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
