"""Burlap Scratching Post.toy (Catz CD only).  Mirror: faithful/toybeh/Burlap_Scratching_Post.js.

The Wool Scratching Post's code (tools/toybeh/Wool_Scratching_Post.py: the exe's Sprite_Post): the
DLL's code section is byte-identical but for adj[6] = 9 and adj[7] = 12 (0x1000113F, 0x1000114D)."""
from toybeh import Wool_Scratching_Post as W


class T(W.T):
    ADJ = [(6, 9) if e[0] == 6 else (7, 12) if e[0] == 7 else e for e in W.ADJ]
