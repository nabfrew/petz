"""Silver Hoop (Toyz/Silver Hoop.toy): mirror faithful/toybeh/Silver_Hoop.js.  An exe Sprite_Hoop
(tools/toybeh/_sprite_hoop.py) with one DLL override (`tools/dllvtbl.py`): InitToyExtraCode
0x100012B0 (vslot 0x2E8, the same code in both hoops): `first` -> the adj table below
(tools/toyadj.py), 2 rand()."""
from toybeh._sprite_hoop import SpriteHoop


class T(SpriteHoop):
    ADJ = ((2, 40), (6, 4), (7, 8), (8, 100), (9, 40, 11), (10, 28, 5))
