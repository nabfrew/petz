"""Print the current label (or '-') for each VA given.

usage: python tools/labelcheck.py 0x004063A0 0x0044F720 ...
"""
import sys

from image import Image


def main():
    img = Image()
    for a in sys.argv[1:]:
        va = int(a, 16)
        print('0x%08X %s' % (va, img.name(va) or '-'))


if __name__ == '__main__':
    main()
