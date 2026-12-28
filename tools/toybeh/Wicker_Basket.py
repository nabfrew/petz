"""Wicker Basket (Toyz/Wicker Basket.toy, the same code on both CDs; the Toy Closet): mirror
faithful/toybeh/Wicker_Basket.js.  An exe Sprite_Bask (tools/toybeh/_sprite_bask.py; GetSprite 0x10001280
news 0x3C8C bytes, Sprite_Bask::Sprite_Bask 0x0056FEB0, vtable 0x100024AC, Host vtable 0x10002478)
with two DLL slots (`tools/dllvtbl.py`):
  InitToyExtraCode 0x10001120 (vslot 0x2E8): `first` -> the adj table below (tools/toyadj.py; no
    rand()).
  PlayFoleySound 0x100011A0 (vslot 0x2AC): kind 0 -> PlaySoundIndex((rand()>>2) % 2 + 3, 0, 100,
    0, 0) (the % 2 is the signed `and 0x80000001` idiom); kinds 1, 4 -> PlaySurfaceContactSound
    (vslot 0x2B0), then PlaySoundIndex((rand()>>2) % 3, ..); else AlpoSprite::PlayFoleySound.
"""
from toybeh._sprite_bask import SpriteBask
from toybeh._foley import play_foley_sound, play_sound_index
from scenebeh._engine import cmod


def _drag(f0, a, b, n):
    """A left-button drag (tools/oberon.py _drag)."""
    m = {str(f0): [['press', a[0], a[1]]]}
    for k in range(1, n + 1):
        m[str(f0 + k)] = [['move', a[0] + (b[0] - a[0]) * k // n, a[1] + (b[1] - a[1]) * k // n]]
    m[str(f0 + n + 1)] = [['release', b[0], b[1]]]
    return m


# A session (tools/oberon.py): Ctrl+T, ButtB held 18 frames (scroll 6 -> 11), the basket (entry 93,
# cell 38) taken out (TakeOutA, GrabbedA) and dropped on the floor (+0x3666 now clear: it stays on
# GrabbedA's last frame), the Yarn Ball (cell 39; a Sprite_Ball: baskable) dropped into it (GetDropTest
# 2 -> MoveAlpoInside: SetRects, hosted, drawn by the basket's Draw, its RunClicksDropped through the
# basket's EOpen 3), then picked out of it (Host::RunClicks children first) and dropped on the floor
FIXTURES = [{'scene': 'Toy_Closet', 'session': True, 'name': 'a toy put in the basket and taken out',
             'seed': 1, 'now': 946684800, 'timer': True, 'frames': 80, 'registry': {'First Time Run': 0},
             'keys': {'5': [20]},
             'mouse': {'10': [['press', 468, 190]], '28': [['release', 468, 190]],
                       **_drag(34, (435, 250), (600, 560), 4), **_drag(44, (435, 300), (600, 625), 6),
                       **_drag(64, (600, 626), (700, 600), 4)}}]

ADJ = ((2, 2), (6, 9), (7, 12), (8, 100), (9, 40), (10, 30), (19, 20), (26, 20))


class T(SpriteBask):
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            for i, a in ADJ:
                self.set_adj(t, i, a)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x100011A0."""
        if kind == 0:
            play_sound_index(run, t, cmod(run.rand() >> 2, 2) + 3, False, 100, 0, 0)
        elif kind in (1, 4):
            self.surface_contact_sound(run, t)
            play_sound_index(run, t, cmod(run.rand() >> 2, 3), False, 100, 0, 0)
        else:
            play_foley_sound(run, t, kind, flavor)
