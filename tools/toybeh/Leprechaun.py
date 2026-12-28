"""Leprechaun.toy (both CDs).  Mirror: faithful/toybeh/Leprechaun.js.

The Wool Chew Doll's code (tools/toybeh/Wool_Chew_Doll.py: the exe's Sprite_Chew): the DLL's code
section differs in 6 bytes: adj[6] = 3, adj[7] = 9, adj[10] = 60 + r%5, adj[26] = 30 + r%11 (the
immediates at 0x10001140, 0x1000114E, 0x100011AC, 0x1000123C) and PlayFoleySound 0x10001250's
sound index (rand()>>2) % 8 (`and eax, 0x80000007` at 0x1000128C: LEPRECHAUN1..8.wav)."""
from toybeh import Wool_Chew_Doll as C

ADJ = [(2, 7), (6, 3), (7, 9), (8, 35, 11), (9, 35, 11), (10, 60, 5), (11, 65, 11), (19, 90, 11),
       (23, 15, 11), (24, 35, 11), (26, 30, 11)]


class T(C.T):
    ADJ = ADJ
    N_SOUNDS = 8
