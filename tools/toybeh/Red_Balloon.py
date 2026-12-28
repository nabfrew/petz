"""Red Balloon (Toyz/Red Balloon.toy, Blln_R1; mirror: faithful/toybeh/Red_Balloon.js).

An exe Sprite_Balloon (tools/toybeh/_balloon.py); DLL vtable 0x100024B0, Host 0x1000247C,
BalloonInterface 0x1000245C; GetSprite 0x10001410.  InitToyExtraCode 0x10001220 sets adj[6] = 2.
Made by the Gypsy Circus balloon machine (tools/scenebeh/Gypsy_Circus.py: its fixtures)."""
from toybeh._balloon import Balloon


class T(Balloon):
    ADJ6 = 2
