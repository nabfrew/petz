"""Clear Message Bottle (Toyz/Clear Message Bottle.toy, both CDs; a South Seas Island beach toy):
mirror faithful/toybeh/Clear_Message_Bottle.js.

The Brown Message Bottle's code (tools/toybeh/Brown_Message_Bottle.py): the DLL's code section is
byte-identical but for adj[6] = 11 (push 0xB at 0x10001140).  Same addresses; BEvent_Bttl_C1.txt
has 6 lines too (5 messages: OB-230)."""
from toybeh import Brown_Message_Bottle as B

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Clear Message Bottle beach toy', 'ticks': 250, 'seed': 5,
             'choices': {'beachToy': 'Clear Message Bottle'}}]


class T(B.T):
    ADJ = [(2, 0x42), (6, 11)] + B.T.ADJ[2:]
