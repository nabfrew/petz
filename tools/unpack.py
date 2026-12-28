#!/usr/bin/env python3
"""Unpack your own copy of the game for the analysis tools (all that they read is ignored by git).

    python tools/unpack.py catz4.iso dogz4.iso        the same arguments as extract/extract.py; the tools want both CDs

  game/catz4, game/dogz4    the files as the installer puts them there
  res/<module>/<TYPE>/      the resources of the programs, breeds, toys, clothes and playscenes

The tools also read data/, which extract/extract.py makes.
"""
import argparse
import os
import sys
from pathlib import Path

import capstone  # noqa: F401

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / 'tools'), str(ROOT / 'extract')]     # (tools/pe.py is the one that is meant)
import extract  # noqa: E402
import extract_breeds  # noqa: E402
import extract_resources  # noqa: E402

FOLDERS = {'Catz 4': 'catz4', 'Dogz 4': 'dogz4'}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cds', type=Path, nargs='+', help='images of the CDs, a .zip with them, or their folders')
    discs = extract.find_discs([p.resolve() for p in ap.parse_args().cds])
    os.chdir(ROOT)
    for disc in discs:
        name = next(FOLDERS[g] for g, own in extract.GAMES.items() if own in disc.files)
        for f in disc.files:
            to = Path('game', name, f)
            to.parent.mkdir(parents=True, exist_ok=True)
            to.write_bytes(disc.read(f))
        print('%d files -> game/%s' % (len(disc.files), name))
    extract_resources.main([])
    extract_breeds.main(['game/*/%s/*%s' % (folder, ending) for folder, ending in extract.ADD_ONS.items()])


if __name__ == '__main__':
    main()
