"""Fish Bone (Toyz/Fish Bone.toy, identical on both CDs; mirror: faithful/toybeh/Fish_Bone.js).

The Bone DLL (tools/toybeh/Bone.py) rebuilt: the same code at the same addresses, but
InitToyExtraCode 0x10001120 passes "Bone_F1" to InitToyLnzAndScp and there is no PlayFoleySound
override (AlpoSprite::PlayFoleySound).  vtable 0x100024DC, Host vtable 0x100024A8; exe code:
ToySprite3D (tools/toybeh/_toy_sprite3d.py), GetFreeBallToAttachTo = Sprite_Bone 0x005714D0.
  InitToyExtraCode 0x10001120: InitToyLnzAndScp("Bone_F1", 0x3CBC, NULL) (the LNZ seed, the clock reseed, 151
    rand() + GetRestingZ(1)'s 1), then `first` -> Bone.ADJ (7 rand()).
Washed up by the Beach wave (tools/scenebeh/Beach.py Wave.wash)."""
from toybeh._toy_sprite3d import SpriteBone
from toybeh.Bone import ADJ


class T(SpriteBone):
    LNZ = 'Bone_F1'

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        self.init_lnz_and_scp(run, t)
        if not first:
            return
        for i, base, mod in ADJ:
            self.set_adj(t, i, base if mod is None else (run.rand() >> 2) % mod + base)
