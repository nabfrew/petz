"""Green Carpet (Toyz/Green Carpet.toy, byte-identical on both CDs): the Sprite_Crpt DLL class
(tools/toybeh/_sprite_crpt.py CarpetDLL; the Blue and Green DLLs' code is identical).  Mirror
faithful/toybeh/Green_Carpet.js."""
from toybeh._sprite_crpt import CarpetDLL

FIXTURES = [{'scene': 'Kitchen', 'name': 'carpet on the floor', 'ticks': 40, 'seed': 2,
             'place': [['Green Carpet', [400, 420]]]}]


class T(CarpetDLL):
    pass
