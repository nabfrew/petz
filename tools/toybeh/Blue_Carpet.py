"""Blue Carpet (Toyz/Blue Carpet.toy, byte-identical on both CDs): the Sprite_Crpt DLL class
(tools/toybeh/_sprite_crpt.py CarpetDLL; the Blue and Green DLLs' code is identical).  Mirror
faithful/toybeh/Blue_Carpet.js."""
from toybeh._sprite_crpt import CarpetDLL

FIXTURES = [{'scene': 'Family_Room', 'name': 'carpet dropped, unrolled, clicked to roll up', 'ticks': 110, 'seed': 6,
             'place': [['Blue Carpet', [500, 430]], ['Jingle Ball', [520, 470]]],
             'mouse': {'12': [['press', 500, 440]], '15': [['move', 520, 470]], '22': [['release', 520, 470]]},
             'clicks': {'80': [520, 520]}}]


class T(CarpetDLL):
    pass
