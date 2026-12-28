"""Green Balloon (Toyz/Green Balloon.toy, Blln_G1; mirror: faithful/toybeh/Green_Balloon.js).

Red Balloon's DLL code byte for byte (tools/toybeh/_balloon.py, same addresses) except
InitToyExtraCode 0x10001220's adj[6] = 3."""
from toybeh._balloon import Balloon


class T(Balloon):
    ADJ6 = 3
