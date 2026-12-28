"""Hair Ball (Toyz/Hair Ball.toy, byte-identical on both CDs): mirror faithful/toybeh/Hair_Ball.js.

A Sprite_Ball DLL (tools/toybeh/_ball_dll.py).
  InitToyExtraCode 0x10001120 (`first`): the ADJ table (tools/toyadj.py).
  PlayFoleySound 0x10001290: kind 0 -> PlaySoundIndex((rand()>>2) % 2 + 2); kinds 1 and 4 ->
    PlaySurfaceContactSound, PlaySoundIndex((rand()>>2) % 2); else AlpoSprite's.
"""
from toybeh._ball_dll import BallDLL

FIXTURES = [{'scene': 'Family_Room', 'name': 'Hair Ball dropped', 'ticks': 150, 'seed': 3, 'place': [['Hair Ball', [300, 250]]]}]


class T(BallDLL):
    ADJ = [(2, 1), (6, 9), (7, 17), (8, 35, 11), (9, 15, 11), (10, 4, 5), (11, 55, 11), (12, 15, 11),
           (23, 35, 11), (24, 55, 11), (25, 75, 11), (26, 15, 11), (35, 50, 11)]
    FOLEY = {0: (False, 2, 2), 1: (True, 0, 2), 4: (True, 0, 2)}
