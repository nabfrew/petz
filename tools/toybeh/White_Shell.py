"""White Shell (Toyz/White Shell.toy; mirror: faithful/toybeh/White_Shell.js): the shell DLL
(tools/toybeh/_shell.py) with its own PlayFoleySound 0x100011E0 (vslot 0x2AC):
  kind 0 -> percentChance(25) (vslot 0x2BC, one rand()) and GetGrabbing (vslot 0x220) is the
    cursor -> PlaySoundIndex((rand()>>2) % 3, false, 100, 0, 0) (vslot 0x2A8);
  then AlpoSprite::PlayFoleySound(kind, flavor) for every kind."""
from toybeh._shell import Shell
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh._toy_sprite3d import grabbing


class T(Shell):
    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011E0."""
        if kind == 0 and run.percent_chance(25) and grabbing(t) == 'cursor':
            play_sound_index(run, t, (run.rand() >> 2) % 3, False, 100, 0, 0)
        play_foley_sound(run, t, kind, flavor)
