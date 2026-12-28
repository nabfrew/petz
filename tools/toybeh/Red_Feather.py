"""Red Feather.toy (both CDs; a South Seas Island beach toy).  Mirror: faithful/toybeh/Red_Feather.js.

The Purple Feather's code (tools/toybeh/Purple_Feather.py, class Feather: the exe's Sprite_Fthr)
with adj[6] = 2 (push 2 at 0x1000113F).  Same addresses."""
from toybeh.Purple_Feather import Feather


class T(Feather):
    ADJ6 = 2
