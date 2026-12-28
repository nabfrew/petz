"""Blue Dog Food Bowl (Toyz/Blue Dog Food Bowl.toy, dogz4; the Toy Closet): mirror
faithful/toybeh/Blue_Dog_Food_Bowl.js. A Sprite_Bowl (tools/toybeh/_sprite_bowl.py) DLL with the Green
Cat Food Bowl's code bytes (vtable 0x100024C4; PlayFoleySound 0x10001270: the food bowls' sound 0)
and its own adj values: InitToyExtraCode 0x10001120: `first` -> adj 2 = 5, adj 6 = 5, adj 7 = 1, adj
8 = 75+r%11, adj 9 = 90+r%11, adj 10 = 30+r%5, adj 11 = 90+r%11, adj 12 = 75+r%11, adj 13 = 5+r%11,
adj 26 = 15+r%11, adj 32 = 15+r%11 (8 rand()); capacity +0x3C70 = 5 on both paths.
"""
from toybeh._sprite_bowl import SpriteBowl


class T(SpriteBowl):
    ADJ = ((2, 5, None), (6, 5, None), (7, 1, None), (8, 75, 11), (9, 90, 11), (10, 30, 5), (11, 90, 11), (12, 75, 11), (13, 5, 11), (26, 15, 11), (32, 15, 11))
    CAPACITY = 5
