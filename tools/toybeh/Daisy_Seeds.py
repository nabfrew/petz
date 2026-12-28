"""Daisy Seeds (Toyz/Daisy Seeds.toy, catz4 and dogz4; the case shelf's slot 3 for Dogz and both): mirror faithful/toybeh/Daisy_Seeds.js.

A seed DLL (tools/toybeh/_sprite_seed.py, the VAs and draws there): LoadInfo 0 the packet
`Sprite_SBox_D1` (vtable 0x100038C0; Sprite_SBox ctor 0x0057F760), 1 a seed `Sprite_Seed_D1`
(vtable 0x10003558; Sprite_Seed ctor 0x0057ED30, 2 rand()).
  packet InitToyExtraCode 0x10001360: 6 rand() when `first`; PlayFoleySound 0x10001460.
  seed InitToyResources 0x10001120: \\Art\\Sprites\\Toyz\\SBox_D1\\Seed_D1.flm, _Away.flm;
  seed InitToyExtraCode 0x10001250: 5 rand() when `first`, then Sprite_Seed::InitToyExtraCode.
rand() at creation: packet 6, then GetNewSeed's seed 2 + 5 = 13.
"""
from toybeh._sprite_seed import SpriteSBox, SpriteSeed


class T(SpriteSBox):
    pass


class Seed(SpriteSeed):
    BASE = 'SEED_D1'


CLASSES = {1: Seed}
