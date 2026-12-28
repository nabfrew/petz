"""Wool Chew Doll (Toyz/Wool Chew Doll.toy, dogz4; the case shelf's slot 5 (Dogz) / 7 (both)):
mirror faithful/toybeh/Wool_Chew_Doll.js.

GetSprite: 0x3C7C bytes + Sprite_Chew::Sprite_Chew 0x005727F0 (+0x365C/D/E/+0x3660 = 1, +0x366C =
5; no rand()).  DLL vtable 0x100024AC; Host RunUpdate is ToySprite's.
  InitToyExtraCode 0x10001120 (`first`): adj 2 = 7, 6 = 0, 7 = 10, 8 = 35+r%11, 9 = 35+r%11,
    10 = 28+r%5, 11 = 65+r%11, 19 = 90+r%11, 23 = 15+r%11, 24 = 35+r%11, 26 = 15+r%11 -> 8 rand().
  PlayFoleySound 0x10001250: kinds 0 and 5 -> PlaySoundIndex((rand()>>2) % 2, 0, 100, 0, 0); else
    AlpoSprite's.
  SetUsed (vslot 0x278) Sprite_Chew::SetUsed 0x00572980: the main strip's frame stack empty (+0x90
    <= +0x98) -> PushGroup("UsedA"), PlayFoleySound(5, -1).  (A pet chewing it: pets only.)
"""
from toybeh._toy import Toy
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh.White_Pillow import init_adj

ADJ = [(2, 7), (6, 0), (7, 10), (8, 35, 11), (9, 35, 11), (10, 28, 5), (11, 65, 11), (19, 90, 11),
       (23, 15, 11), (24, 35, 11), (26, 15, 11)]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Chew ctor 0x005728A5
    ADJ = ADJ               # Leprechaun: its own adj values
    N_SOUNDS = 2            # `and eax, 0x80000001` at 0x1000128C (Leprechaun: 8)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True})   # 0x0057288D..

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001250."""
        if kind in (0, 5):
            play_sound_index(run, t, (run.rand() >> 2) % self.N_SOUNDS, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)

    def set_used(self, run, t, who=None):
        """Sprite_Chew::SetUsed 0x00572980."""
        p = t.get('player')
        if p is not None and p.empty():
            p.push_group('UsedA')
            self.foley(run, t, 5, -1)
