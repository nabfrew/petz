"""Blue Pillow.toy (Pill_B1; Family Room, Dogz/both products).  Mirror: faithful/toybeh/Blue_Pillow.js.
Fixture: Blue_Dog_Brush.py (Family Room, Dogz).

The White Pillow's code (tools/toybeh/White_Pillow.py, class Pillow) with adj[6] = 5 (push 5 at
0x100012EF) and BEvent file \\Art\\Sprites\\Toyz\\Pill_B1\\BEvent_Pill_B1.txt.  Same addresses."""
from toybeh.White_Pillow import Pillow


class T(Pillow):
    ADJ6 = 5
