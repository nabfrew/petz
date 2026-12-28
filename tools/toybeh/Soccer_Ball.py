"""Soccer Ball (Toyz/Soccer Ball.toy, byte-identical on both CDs): mirror faithful/toybeh/Soccer_Ball.js.

A Sprite_Ball DLL (tools/toybeh/_ball_dll.py).
  InitToyExtraCode 0x10001120 (`first`): the ADJ table (tools/toyadj.py).
  PlayFoleySound 0x10001290 (jump table 0x10001334, kinds 0..4): 0 and 2 ->
    PlaySoundIndex((rand()>>2) % 2); 1 and 4 -> PlaySurfaceContactSound, PlaySoundIndex((rand()>>2)
    % 2 + 2); 3 and above 4 -> AlpoSprite's.
"""
from toybeh._ball_dll import BallDLL

FIXTURES = [{'scene': 'Back_Yard', 'name': 'Soccer Ball dropped', 'ticks': 150, 'seed': 3, 'place': [['Soccer Ball', [300, 250]]]}]


class T(BallDLL):
    ADJ = [(2, 1), (6, 0), (7, 9), (8, 40, 11), (9, 30, 11), (11, 45, 11), (19, 40, 11), (23, 5, 6),
           (25, 90, 11), (26, 80, 11), (27, 15, 11), (35, 50, 11), (10, 2, 5)]
    FOLEY = {0: (False, 0, 2), 1: (True, 2, 2), 2: (False, 0, 2), 4: (True, 2, 2)}
