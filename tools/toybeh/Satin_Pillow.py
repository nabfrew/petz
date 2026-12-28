"""Satin Pillow.toy (both CDs).  Mirror: faithful/toybeh/Satin_Pillow.js.

The White Pillow's code (tools/toybeh/White_Pillow.py, class Pillow): the DLL's code section is
byte-identical but for adj[6] = 5 (push 5 at 0x100012EF).  Same addresses."""
from toybeh.White_Pillow import Pillow


class T(Pillow):
    ADJ6 = 5
