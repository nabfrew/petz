"""Jingle Ball (Toyz/Jingle Ball.toy, catz4; the case shelf's slot 7 (Catz) / 5 (both)): mirror
faithful/toybeh/Jingle_Ball.js.

GetSprite: 0x3C84 bytes + Sprite_Ball::Sprite_Ball 0x0056F9C0 (tools/toybeh/_sprite_ball.py; Host
RunUpdate = Sprite_Ball::RunUpdate 0x0056FB60).  DLL code:
  InitToyExtraCode 0x10001120 (`first`): adj 2 = 1, 6 = 0, 7 = 13, 8 = 15+r%11, 9 = 35+r%11,
    10 = 2+r%5, 19 = 35+r%11, 25 = 90+r%11, 26 = 75+r%11, 27 = 45+r%11, 33 = 90+r%11 -> 8 rand().
  PlayFoleySound 0x10001250 (vslot 0x2AC): kind 1 -> PlaySurfaceContactSound (vslot 0x2B0), then
    PlaySoundIndex((rand()>>2) % 4 + 2, 0, 100, 0, 0); kind 4 -> PlaySoundIndex((rand()>>2) % 2);
    kind 5 (Sprite_Ball's roll) -> PlaySoundIndex((rand()>>2) % 4 + 2); else AlpoSprite's.
"""
from toybeh._sprite_ball import SpriteBall
from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound
from toybeh.White_Pillow import init_adj

ADJ = [(2, 1), (6, 0), (7, 13), (8, 15, 11), (9, 35, 11), (10, 2, 5), (19, 35, 11), (25, 90, 11),
       (26, 75, 11), (27, 45, 11), (33, 90, 11)]


class T(SpriteBall):
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001250."""
        if kind == 1:
            play_surface_contact_sound(run, t)
            play_sound_index(run, t, (run.rand() >> 2) % 4 + 2, False, 100, 0, 0)
        elif kind == 4:
            play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
        elif kind == 5:
            play_sound_index(run, t, (run.rand() >> 2) % 4 + 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)
