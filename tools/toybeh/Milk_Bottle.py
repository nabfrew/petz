"""Milk Bottle (Toyz/Milk Bottle.toy, catz4; Adoption Center, products 0 and 2): mirror
faithful/toybeh/Milk_Bottle.js.

An exe Sprite_Milk (ToySprite3D subclass, tools/toybeh/_toy_sprite3d.py SpriteMilk); vtable
0x100024DC, Host vtable 0x100024A8 (RunUpdate = Sprite_Milk::RunUpdate 0x0057A690:
ToySprite3D::RunUpdate then RunUpdateTugging (vslot 0x2F0, 0x00568CB0: _toy_sprite3d
run_update_tugging; no draws for the bottle: its GetRestingZ is GetGrabbedZ)).  DLL code:
  InitToyExtraCode 0x10001120 (vslot 0x2E8): InitToyLnzAndScp("Milk", 0x3CBC, NULL) (vslot
    0x31C: the LNZ seed, the clock reseed, 151 rand()), then `first` -> adj[2] = 18, adj[6] = 0, adj[7] = 4, adj[8]
    55+%11, adj[9] 55+%11, adj[10] = 40, adj[11] 90+%11 (index = ecx), adj[19] 90+%11, adj[20]
    75+%11, adj[26] 75+%11, adj[14] 90+%11 (7 rand()).
  PlayFoleySound 0x10001260 (vslot 0x2AC, jump table 0x10001320 on kind 0..5):
    0 -> PlaySoundIndex((rand()>>2) % 3); 1, 4 -> PlaySurfaceContactSound (vslot 0x2B0) then
    PlaySoundIndex((rand()>>2) % 3 + 3); 5 -> PlaySoundIndex(6) (popout.wav); 2, 3 and > 5 ->
    AlpoSprite::PlayFoleySound.  All PlaySoundIndex(idx, false, 100, 0, 0).
Exe overrides: Sprite_Milk::GetFreeBallToAttachTo 0x0057A780 (vslot 0x2B4),
GetGrabbedZ 0x0057A6B0 (= 0x40), GetRestingZ 0x0057A6C0 (= GetGrabbedZ: InitToyLnzAndScp draws
only its 151); vslot 0x3C GetHoldPoint is AlpoSprite's 0x00522300 here, not the exe class's 0x0057A710; the ctor's grab cursor +0x366C = 5.
"""
from toybeh._toy_sprite3d import SpriteMilk
from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound

FIXTURES = [{'scene': 'Adoption_Center', 'name': 'milk, yarn (cat product)', 'ticks': 300, 'seed': 11,
             'product': 0}]

ADJ = ((2, 18, None), (6, 0, None), (7, 4, None), (8, 55, 11), (9, 55, 11), (10, 40, None),
       (11, 90, 11), (19, 90, 11), (20, 75, 11), (26, 75, 11), (14, 90, 11))


class T(SpriteMilk):
    LNZ = 'Milk'

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        self.init_lnz_and_scp(run, t)                      # "Milk"
        if not first:
            return
        for i, base, mod in ADJ:
            self.set_adj(t, i, base if mod is None else (run.rand() >> 2) % mod + base)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001260."""
        if kind == 0:
            play_sound_index(run, t, (run.rand() >> 2) % 3, False, 100, 0, 0)
        elif kind in (1, 4):
            play_surface_contact_sound(run, t)
            play_sound_index(run, t, (run.rand() >> 2) % 3 + 3, False, 100, 0, 0)
        elif kind == 5:
            play_sound_index(run, t, 6, False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)
