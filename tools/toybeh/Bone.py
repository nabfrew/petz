"""Bone (Toyz/Bone.toy, dogz4; Adoption Center, products 1 and 2): mirror faithful/toybeh/Bone.js.

An exe Sprite_Bone (ToySprite3D subclass, tools/toybeh/_toy_sprite3d.py); vtable 0x100024DC,
Host vtable 0x100024A8 (RunUpdate = ToySprite3D::RunUpdate 0x005688F0).  DLL code:
  InitToyExtraCode 0x10001120 (vslot 0x2E8): InitToyLnzAndScp("Bone", 0x3CBC, NULL) (vslot
    0x31C: the LNZ seed, the clock reseed, 151 rand() + Sprite_Bone::GetRestingZ(1)'s 1, see _toy_sprite3d), then `first` -> adj[2] = 4, adj[6] = 0,
    adj[7] = 11, adj[8] 40+%11, adj[9] 55+%11, adj[10] = 40, adj[11] 70+%11 (index = ecx, the
    divisor 0xB, 0x100011D0), adj[12] 15+%11, adj[19] 90+%11, adj[20] 75+%11, adj[26] 45+%11
    (7 rand()).
  PlayFoleySound 0x10001260 (vslot 0x2AC): kind 2 -> PlaySoundIndex((rand()>>2) % 13, false,
    100, 0, 0) (al_chewbone01..13); others -> AlpoSprite::PlayFoleySound.
Exe overrides of the pet-driven slots: Sprite_Bone::GetFreeBallToAttachTo 0x005714D0 (vslot
0x2B4: _toy_sprite3d FREE_BALL).
"""
from toybeh._toy_sprite3d import SpriteBone
from toybeh._foley import play_foley_sound, play_sound_index

FIXTURES = [{'scene': 'Adoption_Center', 'name': 'dog product', 'ticks': 300, 'seed': 5, 'product': 1},
            # a ToySprite3D carried by the user: pressed on its rect (toybeh/_grab.py
            # hit_rect) at tick 5, carried (SetHoldPoint), let go still at tick 30 (RunClicksDropped:
            # adj[10] = 40, the resting rotation, its one draw)
            {'scene': 'Adoption_Center', 'name': 'the user carries the bone', 'ticks': 80, 'seed': 5, 'product': 1,
             'mouse': {'5': [['press', 200, 415]], '10': [['move', 260, 400]], '15': [['move', 330, 380]],
                       '30': [['release', 330, 380]]}}]

ADJ = ((2, 4, None), (6, 0, None), (7, 11, None), (8, 40, 11), (9, 55, 11), (10, 40, None),
       (11, 70, 11), (12, 15, 11), (19, 90, 11), (20, 75, 11), (26, 45, 11))


class T(SpriteBone):
    LNZ = 'Bone'

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        self.init_lnz_and_scp(run, t)                      # "Bone"
        if not first:
            return
        for i, base, mod in ADJ:
            self.set_adj(t, i, base if mod is None else (run.rand() >> 2) % mod + base)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001260."""
        if kind != 2:
            play_foley_sound(run, t, kind, flavor)
            return
        play_sound_index(run, t, (run.rand() >> 2) % 13, False, 100, 0, 0)
