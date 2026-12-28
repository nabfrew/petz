"""Green Cat Food Bowl (Toyz/Green Cat Food Bowl.toy, catz4; Kitchen, products 0 and 2): mirror
faithful/toybeh/Green_Cat_Food_Bowl.js.  A Sprite_Bowl (tools/toybeh/_sprite_bowl.py) DLL; same code
bytes as Gray Dog Food Bowl except adj[6] (3 vs 10) and adj[7] (2 vs 1).

InitToyExtraCode 0x10001120: `first` -> adj[2] = 5, adj[6] = 3, adj[7] = 2, then 8 rand():
adj[8] 75+%11, adj[9] 90+%11, adj[10] 28+%5, adj[11] 90+%11, adj[12] 75+%11, adj[13] 5+%11,
adj[26] 15+%11, adj[32] 15+%11; then capacity +0x3C70 = 5 on both paths (0x10001247/0x10001256).
PlayFoleySound 0x10001270: sound 0 (bowldrop).
"""
from toybeh._sprite_bowl import SpriteBowl

FIXTURES = [{'scene': 'Kitchen', 'name': 'bowls (both products)', 'ticks': 300, 'seed': 3, 'product': 2}]


class T(SpriteBowl):
    ADJ = ((2, 5, None), (6, 3, None), (7, 2, None), (8, 75, 11), (9, 90, 11), (10, 28, 5),
           (11, 90, 11), (12, 75, 11), (13, 5, 11), (26, 15, 11), (32, 15, 11))
    CAPACITY = 5
