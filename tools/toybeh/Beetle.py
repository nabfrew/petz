"""Beetle.toy (both CDs; a South Seas Island beach toy).  Mirror: faithful/toybeh/Beetle.js.

The DLL's code section is byte-identical to the Red Butterfly's (tools/toybeh/Red_Butterfly.py:
the exe's Sprite_FBug, adj[2] = 0x40, adj[6] = 1): only its filmstrips differ."""
from toybeh.Red_Butterfly import T  # noqa: F401

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Beetle beach toy', 'ticks': 250, 'seed': 3,
             'choices': {'beachToy': 'Beetle'}}]
