#!/usr/bin/env python3
"""Annotate compact disassembly (tools/disf.sh output on stdin) with ball-record names for
memory displacements: F=frame-relative (BallFrame* base, balls at +0xE, 10 bytes each),
B=balls-relative (base = first ball record).  comps: x y z r (r = bytes 6..9).
  sh tools/disf.sh 0x4324C0 --func | python tools/annot_balls.py [F|B|FB]"""
import re
import sys

C = {0: 'x', 2: 'y', 4: 'z', 6: 'r6', 7: 'r7', 8: 'r8', 9: 'r9'}


def name(d):
    if d < 0 or d >= 670:
        return None
    b, c = divmod(d, 10)
    return 'b%d.%s' % (b, C.get(c, '?%d' % c))


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else 'FB'
    for line in sys.stdin:
        line = line.rstrip('\n')
        notes = []
        for m in re.finditer(r'\[(e[a-z]{2})(?: \+ (e[a-z]{2})(?:\*\d)?)? \+ 0x([0-9a-f]+)\]', line):
            reg, d = m.group(1), int(m.group(3), 16)
            if reg == 'esp':
                continue
            if 'F' in mode and d >= 0xe:
                n = name(d - 0xe)
                if n:
                    notes.append('F:' + n)
            if 'B' in mode:
                n = name(d)
                if n:
                    notes.append('B:' + n)
        print(line + ('   ; ' + ' '.join(notes) if notes else ''))


if __name__ == '__main__':
    main()
