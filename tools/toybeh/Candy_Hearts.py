"""Candy Hearts (Toyz/Candy Hearts.toy): mirror faithful/toybeh/Candy_Hearts.js.

A treat box (tools/toybeh/Bone_Treat_Box.py: Sprite_TBox / Sprite_Trea, base TBox_H1) whose treats
are candy hearts with a message (`tools/dllvtbl.py "game/catz4/Toyz/Candy Hearts.toy" --find
0x005AC8B8 190 --host`):
  box InitToyExtraCode 0x100013F0 (6 rand()); PlayFoleySound 0x100014F0 (the Bone Treat Box's code:
    _sprite_box.box_foley); FixRects Sprite_TBox's (20 / 25).
  treat InitToyResources 0x10001120: +0x3C70 variant = (rand()>>2) % 3 [draw] -> the strip
    "\\Art\\Sprites\\Toyz\\TBox_H1\\Trea_H<variant + 1>.flm" (+0x1A = 0), BEvent_Trea_H1.txt
    (BannerAble +0x364C vslot 8 -> GetBannerDataFromFile 0x0052D010 ->
    BannerSprite::AddBannerDataToBArray 0x0052D5F0: one Banner per text line, 86), then
    +0x3C74 = (rand()>>2) % that count (+0x3654) [draw]: the heart's message.
  treat InitToyExtraCode 0x10001240 (7 rand(); adj 6 by the variant (the `sub / dec / dec` switch at
    0x1000125B): 7, 0, 4; adj 0x11 = 5).
  treat Host RunUpdate 0x100013A0: ToySprite::RunUpdate, then GetGrabbed (vslot 0x1D4) and
    +0x3C74 < the count -> its Banner copied to BannerAble::s_BEvent (0x90 dwords).  The bar shows
    it (tools/banner.py).
rand() at creation: box 6 + treat 2 + 7 = 15.
"""
import banner as BN
from toybeh.Bone_Treat_Box import T as Box, Treat as BoneTreat
from scenebeh._engine import cmod
from toybeh._grab import get_grabbed

BOX_ADJ = [(2, 32), (6, 9), (7, 5), (8, 55, 11), (9, 55, 11), (10, 28, 5), (11, 90, 11), (19, 15, 11), (26, 5, 11)]
TREAT_ADJ = [(2, 33), (7, 5), (8, 5, 6), (9, 5, 11), (10, 28, 5), (11, 90, 11), (12, 100),
             (13, 90, 11), (23, 15, 11), (26, 15, 11), (17, 5)]
TREAT_ADJ6 = (7, 0, 4)          # by +0x3C70


class T(Box):
    ADJ = BOX_ADJ


class Treat(BoneTreat):
    BASES = ('TREA_H1', 'TREA_H2', 'TREA_H3')
    ADJ = TREAT_ADJ

    @staticmethod
    def name_of(index):
        return 'Candy Heart'

    def init_resources(self, run, t):
        """InitToyResources 0x10001120 (2 draws)."""
        v = t['vars']
        v['s3C70'] = cmod(run.rand() >> 2, 3)
        t['strip'] = run.toy_strip(t['toy'], self.BASES[v['s3C70']])
        t['away'] = None
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0
        v['s3C74'] = cmod(run.rand() >> 2, len(BN.toy_events(t)))

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001240."""
        if first:
            self.set_adj(t, 6, TREAT_ADJ6[t['vars']['s3C70']])
        super().init_extra(run, t, first)

    def update(self, run, t):
        """Host RunUpdate 0x100013A0."""
        super().update(run, t)
        if get_grabbed(t):                           # vslot 0x1D4: this frame; the index is < the count
            BN.toy_event(run, t, t['vars']['s3C74'])


CLASSES = {1: Treat}
