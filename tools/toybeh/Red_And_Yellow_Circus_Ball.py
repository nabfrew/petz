"""Red And Yellow Circus Ball (Toyz/Red And Yellow Circus Ball.toy, byte-identical on both CDs): mirror faithful/toybeh/Red_And_Yellow_Circus_Ball.js.

A Sprite_Ball DLL (tools/toybeh/_ball_dll.py).
  InitToyExtraCode 0x10001120 (`first`): the ADJ table (tools/toyadj.py).
  PlayFoleySound 0x10001270: AlpoSprite::PlayFoleySound (a forwarder).  The Striped Circus Ball's
    code section differs in one byte: adj[6] = 2 (0x10001140).
"""
from toybeh._ball_dll import BallDLL

FIXTURES = [{'scene': 'Back_Yard', 'name': 'circus ball dropped', 'ticks': 150, 'seed': 3, 'place': [['Red And Yellow Circus Ball', [300, 250]]]}]


class T(BallDLL):
    ADJ = [(2, 1), (6, 5), (7, 8), (8, 35, 11), (9, 15, 11), (10, 4, 5), (11, 25, 11), (12, 15, 11),
           (23, 35, 11), (25, 75, 11), (26, 15, 11), (35, 50, 11)]
    FOLEY = {}
