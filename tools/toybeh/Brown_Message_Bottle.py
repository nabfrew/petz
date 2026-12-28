"""Brown Message Bottle (Toyz/Brown Message Bottle.toy, byte-identical on both CDs; a South Seas
Island beach toy): mirror faithful/toybeh/Brown_Message_Bottle.js.  The Clear and Green Message
Bottles' code sections are the same but for adj[6] (one byte, 0x10001140: 0xB, 3).

GetSprite 0x100012D0: PetzNew(0x3C84) + Sprite_Bttl::Sprite_Bttl 0x00572480 (tools/toybeh/
_sprite_bttl.py; InitToyResources and RunClicksGrabbed Sprite_Bttl's, Host RunUpdate ToySprite's).
BEvent_Bttl_B1.txt: 6 messages, the last without a newline and so lost (OB-230): 5 -> one rand() in InitToyResources.  DLL code:
  InitToyExtraCode 0x10001120 (`first`): adj 2 = 0x42, 6 = 9, 8 = 30+r%11, 9 = 30+r%11, 10 =
    70+r%5, 7 = 24 (3 rand()).
  SetUsed (vslot 0x278) 0x10001250 (a pet uses it): PlaySoundIndex((rand()>>2) % 3 + 2, 0, 100,
    0, 0) only (no AlpoSprite::SetUsed: no UsedA, no SetGrabbing).
  PlayFoleySound 0x100011C0: kinds 0 and 1 -> PlaySoundIndex((rand()>>2) % 2) then
    PlaySoundIndex((rand()>>2) % 3 + 2) (the cork, then the glass: 2 rand()); else AlpoSprite's.
"""
from toybeh._sprite_bttl import SpriteBttl
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Brown Message Bottle beach toy', 'ticks': 250, 'seed': 3,
             'choices': {'beachToy': 'Brown Message Bottle'}}]


class T(SpriteBttl):
    ADJ = [(2, 0x42), (6, 9), (8, 30, 11), (9, 30, 11), (10, 70, 5), (7, 24)]

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001250."""
        play_sound_index(run, t, (run.rand() >> 2) % 3 + 2, False, 100, 0, 0)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011C0."""
        if 0 <= kind <= 1:
            play_sound_index(run, t, (run.rand() >> 2) % 2, False, 100, 0, 0)
            play_sound_index(run, t, (run.rand() >> 2) % 3 + 2, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)
