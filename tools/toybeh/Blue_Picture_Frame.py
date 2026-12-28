"""Blue Picture Frame.toy (both CDs).  Mirror: faithful/toybeh/Blue_Picture_Frame.js.

The Yellow Picture Frame's code (tools/toybeh/Yellow_Picture_Frame.py: the exe's Sprite_Pict and
its picture): the DLL's code section is byte-identical but for adj[6] = 5 (push at 0x10001140)."""
from toybeh import Yellow_Picture_Frame as Y


class T(Y.T):
    ADJ = [(i, 5) if i == 6 else e for e in Y.ADJ for i in (e[0],)]
