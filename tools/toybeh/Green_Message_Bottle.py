"""Green Message Bottle (Toyz/Green Message Bottle.toy, both CDs; a South Seas Island beach toy):
mirror faithful/toybeh/Green_Message_Bottle.js.

The Brown Message Bottle's code (tools/toybeh/Brown_Message_Bottle.py): the DLL's code section is
byte-identical but for adj[6] = 3 (push 3 at 0x10001140).  Same addresses; BEvent_Bttl_G1.txt
has 6 messages too."""
from toybeh import Brown_Message_Bottle as B

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Green Message Bottle beach toy', 'ticks': 250, 'seed': 7,
             'choices': {'beachToy': 'Green Message Bottle'}}]


class T(B.T):
    ADJ = [(2, 0x42), (6, 3)] + B.T.ADJ[2:]
