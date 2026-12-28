"""Perfume Spray Bottle (Toyz/Perfume Spray Bottle.toy, byte-identical on both CDs; a closet
toy): mirror faithful/toybeh/Perfume_Spray_Bottle.js.

The Water Spray Bottle's DLL with other numbers (tools/toybeh/Water_Spray_Bottle.py; the code is
the exe's, tools/toybeh/_sprite_spra.py): LoadInfo 0 the bottle `Spra_P1` (vtable 0x10003870), 1
its mist `Mist_P1` (vtable 0x10003518, Host RunUpdate Sprite_Mist::RunUpdate 0x00580280).

The bottle:
  InitToyExtraCode 0x100012E0 (`first`): adj 2 = 0x1B, 6 = 7, 8 = 40, 9 = 40, 10 = 28+r%5, 0xF =
    20, 0x1A = 20, 0x20 = 20, 0xE = 10+r%11, 0x11 = 50 (the pets' EventAphrodisiac,
    tools/goalevent.py) -> 2 rand().  No adj 7 / 0x12: no EventDisciplineToy.
  GetNew (vslot 0x2F0) 0x100015F0: DLLNew(2, "\\Resource\\Toyz\\Perfume Spray Bottle.toy", 1).
  PlayFoleySound 0x100013B0: kind 1 -> PlaySurfaceContactSound (vslot 0x2B0), then
    PlaySoundIndex((rand()>>2) % 2, 0, 100, 0, 0); else AlpoSprite::PlayFoleySound.
The mist:
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\Spra_P1\\Mist_P1.flm" into +0x3C2C, +0x1A = 0.
  InitToyExtraCode 0x100011D0: `first` -> adj 2 = 0x1C, 4 = 100, 6 = 7, 7 = 0x17 (Sprite_Mist's
    plant test: a sprayed catnip bowl's adj 0x11 goes up), 8 = 75+r%11, 9 = 5+r%11, 0xF =
    15+r%11, 0x20 = 55+r%11, 0xE = 90+r%11, 0x11 = 50 -> 5 rand(); always +0x3C78 = -0x28,
    +0x3C7C = -0x14.

rand() at creation: bottle 2 (first) + the mist GetNew makes 5 (first) = 7.
"""
from toybeh._sprite_spra import SpriteSpra, SpriteMist
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Family_Room', 'name': 'Perfume sprayed', 'ticks': 60, 'seed': 3,
             'place': [['Perfume Spray Bottle', [600, 420]]],
             'mouse': {'10': [['press', 600, 400]], '12': [['move', 500, 380]], '14': [['move', 420, 400]],
                       '16': [['release', 420, 400]]}}]

BOTTLE_ADJ = [(2, 27), (6, 7), (8, 40), (9, 40), (10, 28, 5), (15, 20), (26, 20), (32, 20), (14, 10, 11),
              (17, 50)]
MIST_ADJ = [(2, 28), (4, 100), (6, 7), (7, 23), (8, 75, 11), (9, 5, 11), (15, 15, 11), (32, 55, 11),
            (14, 90, 11), (17, 50)]


class T(SpriteSpra):
    ADJ = BOTTLE_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100013B0."""
        if kind == 1:
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)


class Mist(SpriteMist):
    """Sprite_Mist_P1 (LoadInfo 1)."""

    BASE = 'MIST_P1'
    ADJ = MIST_ADJ
    OFF = (-0x28, -0x14)


CLASSES = {1: Mist}
