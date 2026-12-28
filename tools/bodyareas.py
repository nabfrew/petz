#!/usr/bin/env python3
"""Dump the body-area table at 0x005998A0 (8-byte entries {char *name; bool isHead; pad[3]}),
indexed by Linez/XSpeciesInfo per-ball body area (+0x74 + 4*ball). Used by XSpeciesInfo::IsAHeadBall 0x004303C0."""
import os
import struct
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from image import Image  # noqa: E402

img = Image()
for i in range(40):
    p, f = struct.unpack('<IB', img.pe.read_va(0x5998A0 + 8 * i, 5))
    name = img.pe.cstr_va(p) if p and 0x597000 <= p < 0x646000 else None
    if p and name is None:
        break
    print(i, hex(p), f, name)
