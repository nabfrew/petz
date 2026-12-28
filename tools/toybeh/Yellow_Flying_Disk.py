"""Yellow Flying Disk.toy (Dogz CD only).  Mirror: faithful/toybeh/Yellow_Flying_Disk.js.

The Green Flying Disk's code (tools/toybeh/Green_Flying_Disk.py: the exe's Sprite_Toss): the DLL's
code section is byte-identical but for adj[6] = 4 (push 4 at 0x1000113F).  InitToyExtraCode
0x10001120 sets the same values in the same order (7 rand() draws when `first`)."""
from toybeh import Green_Flying_Disk as G
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x22), (6, 4), (7, 8), (8, 40, 11), (9, 75, 11), (10, 18, 5), (19, 55, 11), (25, 90, 11),
       (26, 35, 11), (34, 90, 11)]


class T(G.T):
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, ADJ)
