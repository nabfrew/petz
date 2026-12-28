#!/usr/bin/env python3
"""Contact sheet of decoded filmstrip frames (debug aid).

  python tools/contact_sheet.py NAME [OUT.png] [--max N]
Frames are pasted at their bounds inside the strip's placement space (so animation
offsets are visible) on a grey checkerboard, scaled to fit 1024 px wide.
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main(argv):
    name = argv[0]
    mx = 24
    if '--max' in argv:
        mx = int(argv[argv.index('--max') + 1])
    d = os.path.join(ROOT, 'gfx', 'filmstrip', name)
    meta = json.load(open(os.path.join(d, 'filmstrip.json')))
    frs = [f for f in meta['frames'] if f.get('png')][:mx]
    l = min(f['bounds'][0] for f in frs)
    t = min(f['bounds'][1] for f in frs)
    r = max(f['bounds'][2] for f in frs)
    b = max(f['bounds'][3] for f in frs)
    cw, ch = r - l + 4, b - t + 4
    cols = max(1, min(len(frs), 1600 // cw or 1))
    rows = (len(frs) + cols - 1) // cols
    sheet = Image.new('RGBA', (cols * cw, rows * ch), (90, 90, 90, 255))
    for k in range(0, sheet.width, 8):
        for j in range(0, sheet.height, 8):
            if (k // 8 + j // 8) % 2:
                sheet.paste((120, 120, 120, 255), (k, j, k + 8, j + 8))
    for n, f in enumerate(frs):
        im = Image.open(os.path.join(d, f['png'])).convert('RGBA')
        x = (n % cols) * cw + f['bounds'][0] - l + 2
        y = (n // cols) * ch + f['bounds'][1] - t + 2
        sheet.alpha_composite(im, (x, y))
    out = argv[1] if len(argv) > 1 and not argv[1].startswith('--') else os.path.join(ROOT, 'gfx', 'sheet_%s.png' % name)
    if sheet.width > 1600:
        sheet = sheet.resize((1600, int(sheet.height * 1600 / sheet.width)))
    sheet.save(out)
    print(out, sheet.size)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
