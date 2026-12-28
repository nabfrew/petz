"""Tug Toy.toy (Tugs; the case shelf's slot 4 for Dogz, slot 6 for both products; Dogz CD only).
Mirror: faithful/toybeh/Tug_Toy.js.

Its InitToyLnzAndScp (the LNZ seed draw, the clock reseed, 151 rand()) runs when the case shelf is filled (both products'
slot 6), which reseeds the MSVCRT stream of every both-products session, as the original does
(tools/oberon.py FIXTURES' scripted frames were re-timed for it: docs/reverse-engineering/notes/toys_E.md).

A 3D toy: the exe class Sprite_Tugs (ctor 0x00582C30, base ToySprite3D ctor 0x00568270; main
vtable 0x005ACFC8) is a ScriptSprite drawn from TUGS.lnz / its .scp by the ballz renderer
(tools/toybeh/_toy_sprite3d.py, as Stick / Bone).  The DLL overrides three slots of the exe's
Sprite_Tugs vtable (its vtable 0x100024DC):
  +0x000 the deleting dtor 0x10001410
  +0x2E8 InitToyExtraCode 0x10001120: vslot 0x31C InitToyLnzAndScp("Tugs", 0x3CBC, NULL)
         0x005686A0 first, whatever `first` (the LNZ seed, the clock reseed, 151 rand()), then `first` -> ADJ: adj 2
         = 0x23, 6 = 2, 7 = 9, 8 = 55+r%11, 9 = 55+r%11, 10 = 28+r%5, 11 = 90+r%11 (the `push ecx`
         divisor), 0x13 = 75+r%11, 0x14 = 90+r%11, 0x1A = 55+r%11 -> 8 rand()
  +0x2AC PlayFoleySound 0x10001250: kind 1 -> PlaySurfaceContactSound (vslot 0x2B0), then
         PlaySoundIndex(0, 0, 100, 0, 0) (vslot 0x2A8; the first push is the hidden return
         buffer); else AlpoSprite::PlayFoleySound 0x00522EC0.  No draws.
The rest is the exe's Sprite_Tugs:
  Host +8 RunUpdate 0x00582D60: ToySprite3D::RunUpdate 0x005688F0, then RunUpdateTugging
         (vslot 0x2F0) 0x00568CB0 (tools/toybeh/_toy_sprite3d.py SpriteTugs / run_update_tugging:
         held by a pet without one at the other end, GetRestingZ(1) draws 1 a tick).
  GetGrabbedX/Y/Z, GetRestingX/Y/Z 0x00582D80..0x00582DD0 (GetRestingZ: (rand() >> 2) % 17 - 8),
  GetHoldPoint 0x00582E30, GetFreeBallToAttachTo 0x00582EB0 (a pet carrying it:
  'GetFreeBallToAttachTo' unported in tools/hold.py).
rand() at creation: 151 + 1 (InitToyLnzAndScp: GetRestingZ(1)) + 8 (`first`).
"""
from toybeh._toy import Toy
from toybeh._toy_sprite3d import SpriteTugs
from toybeh._foley import play_sound_index
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x23), (6, 2), (7, 9), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 75, 11),
       (20, 90, 11), (26, 55, 11)]


class T(SpriteTugs):
    LNZ = 'Tugs'

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: InitToyLnzAndScp("Tugs") (vslot 0x31C), then ADJ when
        `first`."""
        self.init_lnz_and_scp(run, t)
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001250."""
        if kind == 1:
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, 0, False, 100, 0, 0)
        else:
            Toy.foley(self, run, t, kind, flavor)
