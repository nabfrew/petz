#!/usr/bin/env python3
"""Print NUL-terminated strings at VAs of Petz 4.exe.  python tools/cstr.py VA [VA ...]"""
import sys
from image import Image

img = Image()
for a in sys.argv[1:]:
    va = int(a, 16)
    print('0x%08X %r' % (va, img.pe.cstr_va(va)))
