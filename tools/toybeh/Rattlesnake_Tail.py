"""Rattlesnake Tail (Toyz/Rattlesnake Tail.toy; the Wild West's toys and a host's gift): mirror
faithful/toybeh/Rattlesnake_Tail.js.

A plain ToySprite DLL (vtable 0x100024A0, Host 0x1000246C; `tools/dllvtbl.py "game/catz4/Toyz/
Rattlesnake Tail.toy" --find 0x005A3388 188 --host`), the Longhorn Skull's shape:
  ctor (after ToySprite::ToySprite 0x005679D0): +0x3667 and +0x365D = 1 (0x100011C6).
  InitToyExtraCode 0x100012C0 (vslot 0x2E8): `first` -> the adj table below (tools/toyadj.py),
    4 rand().
  PlayFoleySound 0x10001380 (vslot 0x2AC): kind 0 -> PlaySoundIndex((rand()>>2) % 7, 0, 100, 0,
    0) (the rattle); kinds 1 and 4 -> PlaySurfaceContactSound (vslot 0x2B0), then the same rattle;
    else AlpoSprite::PlayFoleySound(kind, flavor).
  RunUpdate ToySprite's.
"""
from scenebeh._engine import cmod
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Wild_West', 'name': 'western toy', 'seed': 1, 'tick0': 100, 'ticks': 100,
             'choices': {'westernToy': True, 'westernToyName': 'Rattlesnake Tail'}}]

ADJ = [(2, 58), (6, 0), (7, 15), (8, 15, 11), (9, 15, 11), (10, 28, 5), (26, 15, 11)]


class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update(f3667=True, f365D=True)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012C0."""
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001380."""
        if kind in (1, 4):
            self.surface_contact_sound(run, t)                 # vslot 0x2B0
        elif kind != 0:
            play_foley_sound(run, t, kind, flavor)
            return
        play_sound_index(run, t, cmod(run.rand() >> 2, 7), False, 100, 0, 0)
