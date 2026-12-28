"""White Water Bowl (Toyz/White Water Bowl.toy, dogz4; Kitchen, products 1 and 2): mirror
faithful/toybeh/White_Water_Bowl.js.  A Sprite_Bowl (tools/toybeh/_sprite_bowl.py) DLL; the code of
Brown Water Bowl with adj[6] = 0 and adj[10] base 28.

InitToyExtraCode 0x10001120: `first` -> adj[2] = 5, adj[6] = 0, adj[7] = 14, then 8 rand():
adj[8] 75+%11, adj[9] 90+%11, adj[10] 28+%5, adj[11] 45+%11, adj[12] 75+%11, adj[14] 90+%11,
adj[26] 15+%11, adj[32] 15+%11.  PlayFoleySound 0x10001250: sound (rand()>>2) % 2.
"""
from toybeh._sprite_bowl import SpriteBowl

FIXTURES = [{'scene': 'Kitchen', 'name': 'bowls (dog product)', 'ticks': 300, 'seed': 5, 'product': 1}]


class T(SpriteBowl):
    ADJ = ((2, 5, None), (6, 0, None), (7, 14, None), (8, 75, 11), (9, 90, 11), (10, 28, 5),
           (11, 45, 11), (12, 75, 11), (14, 90, 11), (26, 15, 11), (32, 15, 11))
    WATER = True
