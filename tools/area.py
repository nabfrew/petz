#!/usr/bin/env python3
"""Decode playscene (Area/*.env) assets extracted under res/Area/<scene>/ to gfx/area/<scene>/.

  python tools/area.py [SCENE ...]      default: every res/Area/* (run tools/extract_breeds.py first)
  python tools/area.py --mode hicolor   remap against the > 8 bpp palette instead of the 8-bit one

Per scene:
  background.png  the 1024x768 backdrop as the game loads it: Filmstrip::LoadBMPFilmstrip
                  (0x00441A90 -> 0x00442640) remaps every pixel whose BMP colour differs from the
                  game palette (and always indices 0 and 255) through XDrawPort::sITable.
                  Indexed PNG with the game palette (index values = what the game holds in memory).
  icon.png        ICON_<NAME>.bmp (25x25 scene-menu icon), same remap.
  surface.png     SRF surface map, one colour per ESurface value, 8x8 px cells, horizon (red)
                  and wall (blue) lines drawn per column.
  scene.json      RCDATA 1003 LoadInfo, strings 1000-1004, SRF arrays, filmstrip names, TXT/WAV/LNZ lists.
"""
import glob
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import palette as P  # noqa: E402
import rc1003  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ESurface values seen in the SRF maps. Names from DownloadArea::PlayFootstep (0x005291F0:
# footprint filmstrip FOOT_<x>), GetHoleTypeName (0x00529390: HOLE_<x>), the footstep sound class
# table DownloadArea+0x8CC (ctor 0x00528800) and GetBounceyAt (SurfaceMap vslot 8 0x00567640);
# 3/6/8/13/14 have no name in the exe: named here by where the maps use them (docs/reverse-engineering/areas.md).
SURFACE_NAMES = {1: 'dirt (FOOT_D1, HOLE_D1)', 2: 'grass (FOOT_G1, HOLE_G1)',
                 3: 'floor (indoor / travel rooms; no footprint, bounce 0.01)', 5: 'carpet (FOOT_C1)',
                 6: 'cloth (the Beach towel; own footstep sounds, SurfaceAdj 2)',
                 8: 'stone (stepping stones, Arabia floor; no footprint, bounce 0.01)',
                 11: 'sand (FOOT_S1, HOLE_S1)', 12: 'water/wet (FOOT_W1)', 13: 'wall/backdrop (a rug will not unroll)',
                 14: 'sky/far (a rug will not unroll)'}
SURFACE_RGB = {0: (0, 0, 0), 1: (130, 90, 50), 2: (60, 170, 60), 3: (200, 160, 110), 4: (255, 0, 255),
               5: (170, 60, 60), 6: (80, 80, 200), 7: (255, 255, 0), 8: (220, 200, 120), 9: (0, 255, 255),
               10: (128, 0, 128), 11: (240, 220, 150), 12: (60, 120, 220), 13: (110, 110, 110), 14: (190, 220, 255)}


def read_bmp8(path, data=None):
    """(width, height, colour table [(r,g,b)] as the loader reads it, top-down rows); `data`: the
    file's bytes instead of its path."""
    d = data if data is not None else open(path, 'rb').read()
    hsize = struct.unpack_from('<I', d, 14)[0]
    w, h = struct.unpack_from('<ii', d, 18)
    bpp, comp = struct.unpack_from('<HI', d, 28)
    if bpp != 8 or comp != 0:
        raise ValueError('%s: %d bpp comp %d' % (path, bpp, comp))
    bits = struct.unpack_from('<I', d, 10)[0]
    # The loader indexes the colour table at BITMAPINFOHEADER+0x28+4*c for all 256 c,
    # regardless of biClrUsed: with biClrUsed=255, "entry 255" is the first pixel bytes.
    ct = []
    for c in range(256):
        o = 14 + 0x28 + 4 * c
        ct.append((d[o + 2], d[o + 1], d[o]))
    stride = (w + 3) & ~3
    rows = [d[bits + y * stride: bits + y * stride + w] for y in range(abs(h))]
    if h > 0:
        rows.reverse()
    return w, abs(h), ct, rows, hsize


def remap_rows(rows, ct, pal, it):
    lut = bytes(P.remap_bmp_index(c, ct, pal, it) for c in range(256))
    return [r.translate(lut) for r in rows], [c for c in range(256) if lut[c] != c]


def save_indexed(path, w, h, rows, pal):
    from PIL import Image
    img = Image.frombytes('P', (w, h), b''.join(rows))
    flat = []
    for c in pal:
        flat.extend(c)
    img.putpalette(flat)
    img.save(path)


def read_srf(path):
    d = open(path, 'rb').read()
    cell, h, w = struct.unpack_from('<III', d, 0)
    m = d[12:12 + w * h]
    hz = list(struct.unpack_from('<%di' % w, d, 12 + w * h))
    wall = list(struct.unpack_from('<%di' % w, d, 12 + w * h + 4 * w))
    return {'cellSize': cell, 'cols': w, 'rows': h, 'map': list(m), 'horizon': hz, 'wall': wall,
            'trailing': len(d) - (12 + w * h + 8 * w)}


def save_surface(path, srf):
    from PIL import Image, ImageDraw
    c, w, h = srf['cellSize'], srf['cols'], srf['rows']
    img = Image.new('RGB', (w * c, h * c))
    dr = ImageDraw.Draw(img)
    for y in range(h):
        for x in range(w):
            v = srf['map'][y * w + x]
            dr.rectangle((x * c, y * c, x * c + c - 1, y * c + c - 1), fill=SURFACE_RGB.get(v, (255, 255, 255)))
    for x in range(w):
        dr.line((x * c, srf['horizon'][x], x * c + c - 1, srf['horizon'][x]), fill=(255, 0, 0), width=2)
        dr.line((x * c, srf['wall'][x], x * c + c - 1, srf['wall'][x]), fill=(0, 0, 255), width=2)
    img.save(path)


def scene(folder, mode='8bpp'):
    name = os.path.basename(folder)
    od = os.path.join(ROOT, 'gfx', 'area', name)
    os.makedirs(od, exist_ok=True)
    pal = P.game_palette(mode)
    it = P.build_itable(pal)
    strs = rc1003.strings(folder)
    base = strs.get(1002, name).upper()
    meta = {'scene': name, 'strings': {str(k): v for k, v in sorted(strs.items())}, 'paletteMode': mode}
    rc = os.path.join(folder, 'RCDATA', '1003.bin')
    if os.path.exists(rc):
        meta['loadInfo'] = [dict(zip(('className', 'displayName', 'id', 'kind'), r)) for r in rc1003.records(rc)[2]]
    for kind, fn in (('background', base + '.bmp'), ('icon', 'ICON_' + base + '.bmp')):
        p = os.path.join(folder, 'BMP', fn)
        if not os.path.exists(p):
            continue
        try:
            w, h, ct, rows, _ = read_bmp8(p)
        except ValueError:
            # > 8 bpp (only ICON_WILDWEST, 24-bit): the loader takes the true-colour path
            # (0x00441F90, TBD); saved as-is.
            from PIL import Image
            im = Image.open(p)
            im.save(os.path.join(od, kind + '.png'))
            meta[kind] = {'file': 'BMP/' + fn, 'size': list(im.size), 'bpp': im.mode}
            continue
        rows, changed = remap_rows(rows, ct, pal, it)
        save_indexed(os.path.join(od, kind + '.png'), w, h, rows, pal)
        meta[kind] = {'file': 'BMP/' + fn, 'size': [w, h], 'remappedIndices': changed}
    srfs = glob.glob(os.path.join(folder, 'SRF', '*.bin'))
    if srfs:
        srf = read_srf(srfs[0])
        save_surface(os.path.join(od, 'surface.png'), srf)
        meta['surface'] = srf
    meta['filmstrips'] = sorted(os.path.splitext(os.path.basename(p))[0] for p in glob.glob(os.path.join(folder, 'FLH', '*.flh')))
    for t in ('TXT', 'WAV', 'LNZ'):
        meta[t.lower()] = sorted(os.path.basename(p) for p in glob.glob(os.path.join(folder, t, '*')))
    with open(os.path.join(od, 'scene.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    print('%-22s bg=%s remapped=%s filmstrips=%d' % (
        name, meta.get('background', {}).get('size'), meta.get('background', {}).get('remappedIndices'),
        len(meta['filmstrips'])))
    return meta


def main(argv):
    mode = '8bpp'
    if '--mode' in argv:
        i = argv.index('--mode')
        mode = argv[i + 1]
        argv = argv[:i] + argv[i + 2:]
    folders = [os.path.join(ROOT, 'res', 'Area', a) for a in argv] if argv else \
        sorted(glob.glob(os.path.join(ROOT, 'res', 'Area', '*')))
    for f in folders:
        scene(f, mode)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
