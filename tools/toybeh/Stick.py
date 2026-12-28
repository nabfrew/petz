"""Stick.toy (Stic_X1; Back Yard, Dogz/both products; Dogz CD only).  Mirror: faithful/toybeh/Stick.js.

A 3D toy: the exe class Sprite_Stic (ctor 0x00580D20, base ToySprite3D ctor 0x00568270) is a
ScriptSprite drawn from STIC.lnz / its .scp (Petz 4 Rez.dll) by the ballz renderer
(tools/toybeh/_toy_sprite3d.py, as Bone / Milk Bottle / Driftwood / Fish Bone).  DLL vtable
0x100024F4 (Host sub-object 0x100024C0):
  +0x2E4 InitToyResources -> ToySprite3D 0x00568550: only <base>_Away.flm (+0x3C68); the main
         filmstrip +0x3C2C stays NULL; XSoundInit(Sounds_Stic_X1.txt), the BEvent file
  +0x2E8 InitToyExtraCode 0x10001120: vslot 0x31C InitToyLnzAndScp("Stic", 0x3CBC, NULL)
         0x005686A0 first, whatever `first` (the LNZ seed, the clock reseed, 151 rand(), then Sprite_Stic's GetRestingZ / Y / X(1): 3: STIC.lnz has no
         random-variation lines: the LNZ seed draws nothing more), then `first` ->
         ADJ (7 rand(): adj 8, 9, 11, 19, 20, 26, 34)
  Host +0x008 RunUpdate -> ToySprite3D::RunUpdate 0x005688F0
  +0x074 Draw -> ToySprite3D::Draw 0x0056A0C0 (the ballz)
  +0x2AC PlayFoleySound 0x10001270
  +0x19C RunClicksGrabbed -> ToySprite3D 0x00568A30, +0x1A0 RunClicksDropped -> 0x00568B20,
  +0x204 RemInHostExtraCode -> 0x00569F40, +0x2B4 GetFreeBallToAttachTo -> Sprite_Stic
         0x00580FF0 (pets carrying it: _toy_sprite3d FREE_BALL).
The body: STIC.lnz / .bhd / .scp drawn as ballz (tools/toybeh/_toy_sprite3d.py, tools/toyballz.py).
"""
from toybeh._toy import Toy
from toybeh._toy_sprite3d import SpriteStic
from toybeh._foley import surface_adj_at
from toybeh.White_Pillow import init_adj
import toyphys as TP

ADJ = [(2, 0x1D), (6, 9), (7, 12), (8, 55, 11), (9, 55, 11), (10, 40), (11, 90, 11),
       (19, 90, 11), (20, 75, 11), (26, 75, 11), (34, 55, 11), (22, 30)]


class T(SpriteStic):
    LNZ = 'Stic'

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: InitToyLnzAndScp("Stic") (vslot 0x31C), then ADJ when
        `first`."""
        self.init_lnz_and_scp(run, t)
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001270 (no s_SoundInit test on its own sounds):
          0     PlaySoundIndex((rand()>>2) % 4 + 4, 0, 100, 0, 0)
          1, 4  PlaySurfaceContactSound (vslot 0x2B0); then the area's GetSurfaceAdjAt(GetDrawPoint)
                == 3 or GetSpeed > 10.0 -> PlaySoundIndex((rand()>>2) % 4, 0, 100, 0, 0)
          else  AlpoSprite::PlayFoleySound."""
        if kind == 0:
            run.sound(t, (run.rand() >> 2) % 4 + 4, 0, 100, 0, 0)
        elif kind in (1, 4):
            self.surface_contact_sound(run, t)
            r = t['rect']
            x, y = TP.cdiv(r[0] + r[2], 2), TP.cdiv(r[1] + r[3], 2)     # XSprite::GetDrawPoint
            if surface_adj_at(run, x, y) == 3 or t['vars']['s3BD8'] > 10.0:
                run.sound(t, (run.rand() >> 2) % 4, 0, 100, 0, 0)
        else:
            Toy.foley(self, run, t, kind, flavor)
