"""Carnation Seeds (Toyz/Carnation Seeds.toy, the Toy Closet): mirror faithful/toybeh/Carnation_Seeds.js.

A seed DLL (tools/toybeh/_sprite_seed.py, the VAs and draws there), byte for byte Rose Seeds'
code (tools/toybeh/Rose_Seeds.py) but for the strips (SBox_C2, Seed_C2) and the seed's
InitToyExtraCode 0x10001250, which also sets adj 0x11 = 5 (0x10001311, after adj 12; no draw).
rand() at creation: packet 6, then GetNewSeed's seed 2 + 5 = 13.
"""
from toybeh._sprite_seed import SEED_ADJ, SpriteSBox, SpriteSeed


class T(SpriteSBox):
    pass


class Seed(SpriteSeed):
    BASE = 'SEED_C2'
    ADJ = SEED_ADJ[:8] + [(0x11, 5)] + SEED_ADJ[8:]


CLASSES = {1: Seed}
