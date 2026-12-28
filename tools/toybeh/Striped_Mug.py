"""Striped Mug (Toyz/Striped Mug.toy, both CDs): mirror faithful/toybeh/Striped_Mug.js.

The Stars Mug's code (tools/toybeh/Stars_Mug.py): the DLL's code section is byte-identical but for
adj[6] = 3 (push 3 at 0x10001140).  Same addresses."""
from toybeh import Stars_Mug as S

FIXTURES = [{'scene': 'Kitchen', 'name': 'Striped Mug dropped', 'ticks': 120, 'seed': 5,
             'place': [['Striped Mug', [300, 200]]]}]


class T(S.T):
    ADJ = [(2, 5), (6, 3)] + S.T.ADJ[2:]
