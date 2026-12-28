"""Tennis Ball (Toyz/Tennis Ball.toy, byte-identical on both CDs): mirror faithful/toybeh/Tennis_Ball.js.

A Sprite_Ball DLL (tools/toybeh/_ball_dll.py).
  InitToyExtraCode 0x10001120 (`first`): the ADJ table (tools/toyadj.py).
  PlayFoleySound 0x10001290: kinds 1 and 4 -> PlaySurfaceContactSound, PlaySoundIndex(0);
    else AlpoSprite's (the Rubber Star Ball's foley).
"""
from toybeh._ball_dll import BallDLL

FIXTURES = [{'scene': 'Back_Yard', 'name': 'Tennis Ball dropped', 'ticks': 150, 'seed': 5, 'place': [['Tennis Ball', [400, 200]]]}]


class T(BallDLL):
    ADJ = [(2, 1), (6, 4), (7, 9), (8, 20, 11), (9, 15, 11), (11, 45, 11), (19, 50, 11), (23, 20, 6),
           (25, 90, 11), (26, 90, 11), (27, 15, 11), (35, 5, 11), (10, 4, 5)]
    FOLEY = {1: (True, 0, 0), 4: (True, 0, 0)}
