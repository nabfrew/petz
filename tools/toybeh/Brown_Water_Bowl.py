"""Brown Water Bowl (Toyz/Brown Water Bowl.toy, catz4; Kitchen, products 0 and 2): mirror
faithful/toybeh/Brown_Water_Bowl.js.  A Sprite_Bowl (tools/toybeh/_sprite_bowl.py) DLL; same code
bytes as White Water Bowl except two adj constants (adj[6] 9 vs 0, adj[10] base 30 vs 28).

InitToyExtraCode 0x10001120: `first` -> adj[2] = 5, adj[6] = 9, adj[7] = 14, then 8 rand():
adj[8] 75+%11, adj[9] 90+%11, adj[10] 30+%5, adj[11] 45+%11 (index = ecx, the divisor 0xB,
0x100011C9), adj[12] 75+%11, adj[14] 90+%11, adj[26] 15+%11, adj[32] 15+%11.  No capacity (water).
PlayFoleySound 0x10001250: sound (rand()>>2) % 2 (TBolWater2 / TBolWater3).
"""
from toybeh._sprite_bowl import SpriteBowl

FIXTURES = [{'scene': 'Kitchen', 'name': 'bowls (cat product)', 'ticks': 300, 'seed': 3, 'product': 0}]


class T(SpriteBowl):
    ADJ = ((2, 5, None), (6, 9, None), (7, 14, None), (8, 75, 11), (9, 90, 11), (10, 30, 5),
           (11, 45, 11), (12, 75, 11), (14, 90, 11), (26, 15, 11), (32, 15, 11))
    WATER = True
