"""Blue Balloon (Toyz/Blue Balloon.toy, Blln_B1; mirror: faithful/toybeh/Blue_Balloon.js).

An exe Sprite_Balloon (tools/toybeh/_balloon.py) with two more DLL overrides; DLL vtable
0x100024A0, Host 0x1000246C:
  +0x208 GetHoldMagic 0x10001220 = (0x40, 0xA4) instead of Sprite_Balloon's (0x80, 0xAC);
  +0x1B0 FixRects 0x10001240: the grab rect +0x3BB4 = the left half of GetDrawRect;
  +0x2E8 InitToyExtraCode 0x100013A0 (adj[6] = 5), +0x2AC PlayFoleySound 0x10001290, +0x278 SetUsed
  0x10001350: Red's code at other addresses."""
from scenebeh._engine import cdiv
from toybeh._balloon import Balloon


class T(Balloon):
    ADJ6 = 5
    HOLD_MAGIC = (0x40, 0xA4)       # GetHoldMagic 0x10001220

    def fix_rects(self, run, t, flag):
        """FixRects 0x10001240: +0x3BB4..+0x3BC0 = GetDrawRect (vslot 0x28), then +0x3BBC (right)
        = (left + right) / 2 (C division)."""
        r = t['rect']
        t['vars']['s3BB4'] = [r[0], r[1], cdiv(r[0] + r[2], 2), r[3]]
