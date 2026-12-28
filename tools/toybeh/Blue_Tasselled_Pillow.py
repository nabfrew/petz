"""Blue Tasselled Pillow.toy (Pill_S1; Arabia).  Mirror: faithful/toybeh/Blue_Tasselled_Pillow.js.

The White Pillow's code (tools/toybeh/White_Pillow.py, class Pillow) with adj[6] = 2 (push 2 at
0x100012EF) and BEvent file \\Art\\Sprites\\Toyz\\Pill_R2\\BEvent_Pill_S1.txt.  One difference
in behaviour: its RemInHostExtraCode slot (+0x204) is the DLL's own 0x100013E0, a plain call of
ToySprite::RemInHostExtraCode 0x00568140, so it skips Sprite_Pill's "taken out of the case or
closet: Reset, TakeOutA + GrabbedA" (0x0057D4A0): PILL_REM False."""
from toybeh.White_Pillow import Pillow

FIXTURES = [{'scene': 'Arabia', 'name': 'tasselled pillow', 'ticks': 120, 'seed': 3}]


class T(Pillow):
    ADJ6 = 2
    PILL_REM = False
