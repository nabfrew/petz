"""Striped Circus Ball (Toyz/Striped Circus Ball.toy, both CDs): mirror faithful/toybeh/Striped_Circus_Ball.js.

The Red And Yellow Circus Ball's code (tools/toybeh/Red_And_Yellow_Circus_Ball.py): the DLL's code
section is byte-identical but for adj[6] = 2 (push 2 at 0x10001140).  Same addresses."""
from toybeh import Red_And_Yellow_Circus_Ball as R

FIXTURES = [{'scene': 'Back_Yard', 'name': 'striped ball dropped', 'ticks': 150, 'seed': 7,
             'place': [['Striped Circus Ball', [500, 300]]]}]


class T(R.T):
    ADJ = [(2, 1), (6, 2)] + R.T.ADJ[2:]
