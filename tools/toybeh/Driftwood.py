"""Driftwood (Toyz/Driftwood.toy, identical on both CDs; mirror: faithful/toybeh/Driftwood.js).

The Stick DLL (tools/toybeh/Stick.py) rebuilt: its code is byte for byte Stick.toy's
(0x10001000..), only InitToyExtraCode 0x10001120 passes "Stic_D1" instead of "Stic" to
InitToyLnzAndScp (vslot 0x31C).  vtable 0x100024F4, Host vtable 0x100024C0; exe code: ToySprite3D
(tools/toybeh/_toy_sprite3d.py), GetFreeBallToAttachTo = Sprite_Stic 0x00580FF0 (pets).
  InitToyExtraCode 0x10001120: InitToyLnzAndScp("Stic_D1", 0x3CBC, NULL) (the LNZ seed, the clock reseed, 151 rand()
    + 3 GetResting*(1), see _toy_sprite3d), then `first` -> Stick.ADJ (7 rand()).
  PlayFoleySound 0x10001270: Stick's.
Washed up by the Beach wave (tools/scenebeh/Beach.py Wave.wash)."""
from toybeh._toy_sprite3d import SpriteStic
from toybeh.Stick import ADJ, T as Stick
from toybeh.White_Pillow import init_adj


class T(SpriteStic):
    LNZ = 'Stic_D1'

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        self.init_lnz_and_scp(run, t)
        if first:
            init_adj(self, run, t, ADJ)

    foley = Stick.foley
