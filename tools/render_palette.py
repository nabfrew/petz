#!/usr/bin/env python3
"""Render a 256-colour palette (from an 8-bit BMP's colour table) as a 16x16 swatch PNG
with index labels.   python tools/render_palette.py [BMP] [OUT.png]"""
import struct
import sys
from PIL import Image, ImageDraw

src = sys.argv[1] if len(sys.argv) > 1 else 'res/Petz_4/BMP/PALETTE.bmp'
out = sys.argv[2] if len(sys.argv) > 2 else 'gfx/debug/palette.png'
d = open(src, 'rb').read()
off = 14 + struct.unpack_from('<I', d, 14)[0]
pal = [(d[off + 4 * i + 2], d[off + 4 * i + 1], d[off + 4 * i]) for i in range(256)]
S = 40
im = Image.new('RGB', (16 * S, 16 * S))
dr = ImageDraw.Draw(im)
for i, c in enumerate(pal):
    x, y = (i % 16) * S, (i // 16) * S
    dr.rectangle([x, y, x + S - 1, y + S - 1], fill=c)
    dr.text((x + 2, y + 2), str(i), fill=(0, 0, 0) if sum(c) > 380 else (255, 255, 255))
im.save(out)
print('wrote', out)
