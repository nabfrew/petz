"""Flea Spray Bottle (Toyz/Flea Spray Bottle.toy): mirror faithful/toybeh/Flea_Spray_Bottle.js.

The Water Spray Bottle's DLL with other numbers (tools/toybeh/Water_Spray_Bottle.py; the code is
the exe's, tools/toybeh/_sprite_spra.py): LoadInfo 0 the bottle `Spra_F1`, 1 its mist `Mist_F1`.

The bottle:
  InitToyExtraCode 0x100012F0 (`first`): adj 2 = 0x1B, 6 = 0, 7 = 0x1A (flea medicine: the pets'
    EventMedicine 'MFLE', tools/goalevent.py), 8 = 40, 9 = 40, 10 = 28+r%5, 0x10 = 100 (the
    pets' EventMedicine), 0xF = 20, 0x12 = 40 (not 100: no EventDisciplineToy), 0x1A = 20, 0x20 =
    20, 0xE = 10+r%11 -> 2 rand().
  GetNew (vslot 0x2F0): DLLNew(2, "\\Resource\\Toyz\\Flea Spray Bottle.toy", 1) as ToySprite.
  PlayFoleySound 0x100013E0: kind 1 -> PlaySurfaceContactSound (vslot 0x2B0), then
    PlaySoundIndex(0, 0, 100, 0, 0) (vslot 0x2A8); else AlpoSprite::PlayFoleySound.
The mist:
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\Spra_F1\\Mist_F1.flm" into +0x3C2C, +0x1A = 0.
  InitToyExtraCode 0x100011D0: `first` -> adj 2 = 0x1C, 4 = 100, 6 = 10, 7 = 0x17, 8 = 75+r%11,
    9 = 5+r%11, 0xF = 15+r%11, 0x12 = 35+r%11, 0x20 = 55+r%11, 0xE = 90+r%11 -> 6 rand(); always
    +0x3C78 = +0x3C7C = -0x19 (the mist's draw point from the bottle's).  (Its adj 7 = 0x17 is what
    Sprite_Mist's plant test reads: a sprayed catnip bowl's adj 0x11 goes up instead of SetRush.)

rand() at creation: bottle 2 (first) + the mist GetNew makes 6 (first) = 8.
"""
from toybeh._sprite_spra import SpriteSpra, SpriteMist
from toybeh._foley import play_foley_sound, play_sound_index

BOTTLE_ADJ = [(2, 27), (6, 0), (7, 26), (8, 40), (9, 40), (10, 28, 5), (16, 100), (15, 20), (18, 40),
              (26, 20), (32, 20), (14, 10, 11)]
MIST_ADJ = [(2, 28), (4, 100), (6, 10), (7, 23), (8, 75, 11), (9, 5, 11), (15, 15, 11), (18, 35, 11),
            (32, 55, 11), (14, 90, 11)]


class T(SpriteSpra):
    ADJ = BOTTLE_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012F0."""
        from toybeh.White_Pillow import init_adj
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100013E0."""
        if kind == 1:
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, 0, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)


class Mist(SpriteMist):
    """Sprite_Mist_F1 (LoadInfo 1)."""

    BASE = 'MIST_F1'
    ADJ = MIST_ADJ
    OFF = (-0x19, -0x19)


CLASSES = {1: Mist}
