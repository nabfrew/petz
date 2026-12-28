"""Mosquito (Toyz/Mosquito.toy, byte-identical on both CDs; a South Seas Island beach toy):
mirror faithful/toybeh/Mosquito.js.

The Red Butterfly's class (tools/toybeh/Red_Butterfly.py: GetSprite PetzNew(0x3C9C) +
Sprite_FBug::Sprite_FBug 0x00577400, InitToyResources / SetUsed / Host RunUpdate Sprite_FBug's)
with the same InitToyExtraCode 0x10001120 (adj 2 = 0x40, 6 = 1, 8 = 100, 0x22 = 90+r%11), but
its vslot 0x2F0 (pure in Sprite_FBug, the butterflies' an empty `ret 4`) is 0x10001180: the
argument ignored, PlaySoundIndex((rand()>>2) % 6, 0, 100, 0, 0) (vslot 0x2A8) -> one rand() at
every call (Sprite_FBug::RunUpdate's group changes: the start of each flight group, the landing,
the deletion).
"""
from toybeh.Red_Butterfly import T as Butterfly
from toybeh._foley import play_sound_index

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Mosquito beach toy', 'ticks': 300, 'seed': 3,
             'choices': {'beachToy': 'Mosquito'}},
            # Sprite_FBug is not grabable (+0x3667 = 0): a press on it does nothing
            {'scene': 'South_Seas_Island', 'name': 'Mosquito pressed: not grabable', 'ticks': 60, 'seed': 3,
             'choices': {'beachToy': 'Mosquito'},
             'mouse': {'31': [['press', 567, 671]], '40': [['move', 600, 600]], '45': [['release', 600, 600]]}}]


class T(Butterfly):
    def slot_2f0(self, run, t, arg):
        """vslot 0x2F0 0x10001180."""
        play_sound_index(run, t, (run.rand() >> 2) % 6, False, 100, 0, 0)
