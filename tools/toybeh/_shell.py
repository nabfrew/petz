"""The Beach shells (Toyz/Green Shell.toy, Purple Shell.toy, Red Shell.toy, White Shell.toy;
each identical on both CDs; mirror: faithful/toybeh/_shell.js).  Plain ToySprite DLLs: vtable
0x100024AC, Host vtable 0x10002478 (RunUpdate = ToySprite::RunUpdate).  Overrides:
  InitToyExtraCode 0x10001120 (vslot 0x2E8, the same code in all four): `first` -> adj[2] =
    0x1A, adj[6] = 0, adj[7] = 0xF, adj[8] 15+%11, adj[9] 15+%11, adj[10] 28+%5, adj[26] 15+%11
    (4 rand(), in that order).
  PlayFoleySound 0x100011E0 (vslot 0x2AC): Green / Purple / Red a plain tail call of
    AlpoSprite::PlayFoleySound; White Shell's own (White_Shell.py).
Made by the Beach (RealGoToArea's shell, tools/scenebeh/Beach.py make_beach_toy) and washed up by
its wave (Wave.wash)."""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x1A), (6, 0), (7, 0xF), (8, 15, 11), (9, 15, 11), (10, 28, 5), (26, 15, 11)]


class Shell(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Shel ctor 0x0057FEF5

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True})   # 0x0057FEDD..

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, ADJ)
