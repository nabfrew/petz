"""Paint Can (Toyz/Paint Can.toy; the case shelf's slot 0 in every product): mirror
faithful/toybeh/Paint_Can.js.

Two classes (RCDATA 1003): LoadInfo 0 `Sprite_PCan_X1` "Paint Can" (base PCan_X1) and 1
`Sprite_PBru_X1` "Paint Brush".  Everything but the code below is the exe's Sprite_PCan /
Sprite_PBru (tools/toybeh/_sprite_pcan.py).

The can:
  InitToyResources 0x100013F0: ToySprite's (PCan_X1.flm, PCan_X1_Away.flm; STRING 1002), the
    sound bank Sounds_PCan_X1.txt, BEvent_PCan_X1.txt.
  InitToyExtraCode 0x100015A0 (`first`): adj 2 = 0x14, 6 = 8, 7 = 0x17, 8 = 75+r%11, 9 = 75+r%11,
    10 = 28+r%5, 15 = 5+r%11, 26 = 15+r%11, 32 = 15+r%11, 30 = 100 (EventPaint: adj 0x1E >= 0x5A),
    14 = 10+r%11 -> 7 rand(); then always Sprite_PCan::InitToyExtraCode 0x0057B4C0.
  GetNew (vslot 0x2FC) 0x100019F0: DLLNew(2, "\\Resource\\Toyz\\Paint Can.toy", 1) as ToySprite.
  PlayFoleySound 0x100016D0 (jump table 0x100017F8): kind 0 -> PlaySoundIndex(4 + (rand()>>2)%4)
    (fopcanpick1..4); 1, 4 -> PlaySurfaceContactSound (vslot 0x2B0), then PlaySoundIndex(2 +
    (rand()>>2)%2) (fopcandrop1/2); 3 -> PlaySoundIndex(1) (fopbrushout); 5 -> PlaySoundIndex(0)
    (fopbrushin); 8 -> PlaySoundIndex(8 + (rand()>>2)%2) (pbrush1/2); 2, 6, 7 and above 8 ->
    AlpoSprite::PlayFoleySound.  (PlaySoundIndex(i, 0, 100, 0, 0), vslot 0x2A8.)
The brush:
  InitToyResources 0x10001120: "\\Art\\Sprites\\Toyz\\PCan_X1\\PBru_X1.flm" (+0x3C2C, frame 0),
    PBru_X1_Away.flm (+0x3C68), Sounds_PCan_X1.txt, BEvent_PBru_X1.txt.
  InitToyExtraCode 0x10001260 (`first`): adj 2 = 0x13, 6 = 8, 7 = 0x17, 8 = 75+r%11, 9 = 75+r%11,
    10 = 32+r%5, 15 = 5+r%11, 26 = 15+r%11, 32 = 15+r%11, 30 = 100, 14 = 10+r%11 -> 7 rand(); then
    always Sprite_PBru::InitToyExtraCode 0x0057ABA0.
  PlayFoleySound 0x10001390: kind 8 -> PlaySoundIndex(8 + (rand()>>2)%2); else AlpoSprite's.

rand() at creation: the can 7 (first) + the brush its RealFillOnce makes 7 (first) = 14.
"""
from toybeh._sprite_pcan import SpritePCan, SpritePBru
from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound
from toybeh.White_Pillow import init_adj

CAN_ADJ = [(2, 0x14), (6, 8), (7, 0x17), (8, 75, 11), (9, 75, 11), (10, 28, 5), (15, 5, 11), (26, 15, 11),
           (32, 15, 11), (30, 100), (14, 10, 11)]
BRUSH_ADJ = [(2, 0x13), (6, 8), (7, 0x17), (8, 75, 11), (9, 75, 11), (10, 32, 5), (15, 5, 11), (26, 15, 11),
             (32, 15, 11), (30, 100), (14, 10, 11)]


class T(SpritePCan):
    ADJ = CAN_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100015A0."""
        if first:
            init_adj(self, run, t, self.ADJ)
        self.exe_init_extra(run, t, first)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100016D0."""
        if kind == 0:
            play_sound_index(run, t, 4 + (run.rand() >> 2) % 4, False, 100, 0, 0)
        elif kind in (1, 4):
            play_surface_contact_sound(run, t)
            play_sound_index(run, t, 2 + (run.rand() >> 2) % 2, False, 100, 0, 0)
        elif kind == 3:
            play_sound_index(run, t, 1, False, 100, 0, 0)
        elif kind == 5:
            play_sound_index(run, t, 0, False, 100, 0, 0)
        elif kind == 8:
            play_sound_index(run, t, 8 + (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)


class Brush(SpritePBru):
    """Sprite_PBru_X1 (LoadInfo 1)."""

    ADJ = BRUSH_ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001260."""
        if first:
            init_adj(self, run, t, self.ADJ)
        self.exe_init_extra(run, t, first)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001390."""
        if kind == 8:
            play_sound_index(run, t, 8 + (run.rand() >> 2) % 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)


CLASSES = {1: Brush}
