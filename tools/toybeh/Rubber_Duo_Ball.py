"""Rubber Duo Ball.toy (Dogz CD only).  Mirror: faithful/toybeh/Rubber_Duo_Ball.js.

The Rubber Star Ball's code (tools/toybeh/Rubber_Star_Ball.py: the exe's Sprite_Ball): the DLL's
code section is byte-identical but for adj[6] = 6, adj[8] = 35 + r%11, adj[9] = 35 + r%11 (the
immediates at 0x10001140, 0x10001172, 0x1000118F)."""
from toybeh import Rubber_Star_Ball as R


class T(R.T):
    ADJ6 = 6
    ADJ = ((8, 35), (9, 35)) + R.ADJ[2:]
