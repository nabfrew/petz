"""School Clock (Toyz/School Clock.toy, byte-identical on both CDs): mirror faithful/toybeh/School_Clock.js.

The Art Deco Clock's code (tools/toybeh/Art_Deco_Clock.py): the DLL's code section is
byte-identical but for adj[6] = 8 (push 8 at 0x10001240).  Same addresses."""
from toybeh import Art_Deco_Clock as A

FIXTURES = [{'scene': 'Kitchen', 'name': 'School Clock on the wall', 'ticks': 60, 'seed': 5,
             'place': [['School Clock', [700, 90]]]}]


class T(A.T):
    ADJ = [(2, 8), (6, 8)] + A.T.ADJ[2:]
