"""Water Spray Bottle (Toyz/Water Spray Bottle.toy; the case shelf's slot 2 in every product):
mirror faithful/toybeh/Water_Spray_Bottle.js.

Two classes (RCDATA 1003): LoadInfo 0 the bottle `Spra_W1` and 1 its mist `Mist_W1`.  GetSprite
0x10001440 news 0x3C84 bytes + Sprite_Spra::Sprite_Spra 0x005808B0 for index 0 (main vtable
0x10003870, Host 0x1000383C), 0x3C8C bytes + Sprite_Mist::Sprite_Mist 0x005800E0 for index 1 (main
vtable 0x10003518, Host 0x100034E4).  Everything else is the exe's (tools/toybeh/_sprite_spra.py).

The bottle:
  InitToyExtraCode 0x100012D0 (`first`): adj 2 = 0x1B, 6 = 5, 7 = 0xE, 8 = 50, 9 = 80, 10 =
    28+r%5, 11 = 20, 0x12 = 100 (the pets' EventDisciplineToy: tools/goalevent.py), 0x13 = 40,
    0x1A = 20, 0x20 = 40, 0xE = 20+r%11 -> 2 rand().
  GetNew (vslot 0x2F0) 0x100015E0: DLLNew(2, "\\Resource\\Toyz\\Water Spray Bottle.toy", 1) as
    ToySprite (the mist).
  PlayFoleySound 0x100013C0: kind 1 -> PlaySurfaceContactSound (vslot 0x2B0), then PlaySoundIndex(0,
    0, 100, 0, 0) (vslot 0x2A8); else AlpoSprite::PlayFoleySound.
The mist:
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\Spra_W1\\Mist_W1.flm" into +0x3C2C, +0x1A = 0.
  InitToyExtraCode 0x100011D0: `first` -> adj 2 = 0x1C, 4 = 100, 6 = 5, 7 = 0xE, 8 = 75+r%11, 9 =
    5+r%11, 0xB = 15+r%11 (the `push ecx` divisor index), 0x20 = 55+r%11, 0xE = 90+r%11 -> 5 rand();
    always +0x3C78 = -0x35, +0x3C7C = -0x17 (the mist's draw point from the bottle's).

rand() at creation: bottle 2 (first) + the mist GetNew makes 5 (first) = 7.  The spray itself
draws none (the pets' event handling and the plants' SetRush do).
"""
from toybeh._sprite_spra import SpriteSpra, SpriteMist
from toybeh._foley import play_foley_sound, play_sound_index

BOTTLE_ADJ = [(2, 27), (6, 5), (7, 14), (8, 50), (9, 80), (10, 28, 5), (11, 20), (18, 100), (19, 40),
              (26, 20), (32, 40), (14, 20, 11)]
MIST_ADJ = [(2, 28), (4, 100), (6, 5), (7, 14), (8, 75, 11), (9, 5, 11), (11, 15, 11), (32, 55, 11),
            (14, 90, 11)]


class T(SpriteSpra):
    ADJ = BOTTLE_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012D0."""
        from toybeh.White_Pillow import init_adj
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100013C0."""
        if kind == 1:
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, 0, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)


class Mist(SpriteMist):
    """Sprite_Mist_W1 (LoadInfo 1)."""

    BASE = 'MIST_W1'
    ADJ = MIST_ADJ
    OFF = (-0x35, -0x17)


CLASSES = {1: Mist}
