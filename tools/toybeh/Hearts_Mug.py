"""Hearts Mug (Toyz/Hearts Mug.toy, both CDs): mirror faithful/toybeh/Hearts_Mug.js.

The Stars Mug's (tools/toybeh/Stars_Mug.py) with adj[6] = 10 and, in PlayFoleySound 0x10001230,
the sound index (rand()>>2) % 2 (0x100012A9: one rand(), drawn only when the sound plays)."""
from toybeh import Stars_Mug as S

FIXTURES = [{'scene': 'Kitchen', 'name': 'Hearts Mug dropped', 'ticks': 120, 'seed': 7,
             'place': [['Hearts Mug', [450, 220]]]}]


class T(S.T):
    ADJ = [(2, 5), (6, 10)] + S.T.ADJ[2:]

    def sound_index(self, run, t):
        return (run.rand() >> 2) % 2
