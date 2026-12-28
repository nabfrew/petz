#!/usr/bin/env python3
"""Find ASCII strings in Petz 4.exe: python tools/findstr.py SUBSTRING  -> VA + string"""
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from image import Image  # noqa: E402


def main(argv):
    img = Image()
    pe = img.pe
    needle = argv[0].encode()
    for s in pe.sections:
        raw = pe.data[s.raw_off:s.raw_off + s.raw_size]
        for m in re.finditer(rb'[\x20-\x7e\t]{3,}', raw):
            if needle.lower() in m.group().lower():
                va = pe.image_base + s.vaddr + m.start()
                print('0x%08X %s %r' % (va, s.name, m.group().decode('latin1')))


if __name__ == '__main__':
    main(sys.argv[1:])
