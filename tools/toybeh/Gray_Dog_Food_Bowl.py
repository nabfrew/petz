"""Gray Dog Food Bowl (Toyz/Gray Dog Food Bowl.toy, dogz4; Kitchen, products 1 and 2): mirror
faithful/toybeh/Gray_Dog_Food_Bowl.js.  A Sprite_Bowl (tools/toybeh/_sprite_bowl.py) DLL; the code of
Green Cat Food Bowl with adj[6] = 10 and adj[7] = 1.

InitToyExtraCode 0x10001120: `first` -> adj[2] = 5, adj[6] = 10, adj[7] = 1, then 8 rand():
adj[8] 75+%11, adj[9] 90+%11, adj[10] 28+%5, adj[11] 90+%11, adj[12] 75+%11, adj[13] 5+%11,
adj[26] 15+%11, adj[32] 15+%11; then capacity +0x3C70 = 5 on both paths.
PlayFoleySound 0x10001270: sound 0.
"""
from toybeh._sprite_bowl import SpriteBowl


class T(SpriteBowl):
    ADJ = ((2, 5, None), (6, 10, None), (7, 1, None), (8, 75, 11), (9, 90, 11), (10, 28, 5),
           (11, 90, 11), (12, 75, 11), (13, 5, 11), (26, 15, 11), (32, 15, 11))
    CAPACITY = 5
