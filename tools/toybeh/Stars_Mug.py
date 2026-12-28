"""Stars Mug (Toyz/Stars Mug.toy, byte-identical on both CDs; a closet toy): mirror
faithful/toybeh/Stars_Mug.js.  The Striped Mug's code section is the same but for adj[6] (one byte,
0x10001140: 3 instead of 5); the Hearts Mug's adds a rand() to the foley (tools/toybeh/Hearts_Mug.py).

GetSprite: PetzNew(0x3C8C) + Sprite_HotC::Sprite_HotC 0x00579A60 (tools/toybeh/_sprite_hotc.py:
everything but the two DLL slots).  DLL code:
  InitToyExtraCode 0x10001120 (`first`): adj 2 = 5, 6 = 5, 7 = 4, 8 = 55+r%11, 9 = 70+r%11, 10 =
    26+r%5, 11 = 90+r%11, 12 = 75+r%11, 13 = 5+r%11, 26 = 15+r%11 (7 rand()).
  PlayFoleySound 0x10001230: kinds 1 and 4 -> PlaySurfaceContactSound (vslot 0x2B0), then the
    area's GetSurfaceAdjAt(GetDrawPoint()) (g_Oberon+0x10 vslot 0x68) == 3 or GetSpeed (vslot
    0x280) > 10.0 (0x10002458) -> PlaySoundIndex(0, 0, 100, 0, 0); else AlpoSprite's.
"""
from toybeh._sprite_hotc import SpriteHotC
from toybeh._foley import surface_adj_at, play_foley_sound
from toybeh.White_Pillow import init_adj
from scenebeh._engine import get_draw_point

FIXTURES = [{'scene': 'Kitchen', 'name': 'Stars Mug dropped', 'ticks': 120, 'seed': 3,
             'place': [['Stars Mug', [400, 250]]]},
            # an empty mug (level 1) dragged: GrabbedE, then DroppedE / RestingE
            {'scene': 'Kitchen', 'name': 'an empty Stars Mug dragged', 'ticks': 60, 'seed': 3,
             'place': [['Stars Mug', [400, 420], {'s3C74': 1}]],
             'mouse': {'10': [['press', 400, 420]], '13': [['move', 430, 410]], '16': [['move', 460, 420]],
                       '20': [['release', 460, 420]]}}]


class T(SpriteHotC):
    ADJ = [(2, 5), (6, 5), (7, 4), (8, 55, 11), (9, 70, 11), (10, 26, 5), (11, 90, 11), (12, 75, 11),
           (13, 5, 11), (26, 15, 11)]

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def sound_index(self, run, t):
        return 0

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001230."""
        if kind in (1, 4):
            self.surface_contact_sound(run, t)
            x, y = get_draw_point(t)
            if surface_adj_at(run, x, y) == 3 or t['vars']['s3BD8'] > 10.0:
                run.sound(t, self.sound_index(run, t), False, 100, 0, 0)
            return
        play_foley_sound(run, t, kind, flavor)
