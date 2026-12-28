"""Blue Dog Brush.toy (Brus_D1; Family Room, Dogz/both products).  Mirror: faithful/toybeh/Blue_Dog_Brush.js.

DLL vtable 0x100024AC (Host sub-object 0x10002478); the exe class Sprite_Brus.
  +0x2E8 InitToyExtraCode 0x10001120   adj values, 9 rand() draws when `first`
  +0x2AC PlayFoleySound   0x10001270   kind 5: PlaySoundIndex((rand()>>2) % 4 (C %), 0, 100, 0, 0)
                                       (no s_SoundInit test); else the exe default
  Host +0x008 RunUpdate -> Sprite_Brus::RunUpdate 0x00572190
  +0x278 SetUsed -> Sprite_Brus::SetUsed 0x00572350: vslot 0x224 SetGrabbing(0, pet).  (Pets only.)
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

ADJ = [(2, 6), (6, 5), (7, 12), (8, 40, 11), (9, 55, 11), (10, 29, 5), (19, 15, 11),
       (23, 15, 11), (24, 15, 11), (26, 15, 11), (29, 90, 11), (31, 90, 11)]


class T(Toy):
    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`."""
        if first:
            init_adj(self, run, t, ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001270 (EFoleySound 5: the brushing stroke)."""
        if kind != 5:
            return Toy.foley(self, run, t, kind, flavor)
        run.sound(t, (run.rand() >> 2) % 4, 0, 100, 0, 0)

    def set_used(self, run, t, who=None):
        """Sprite_Brus::SetUsed 0x00572350 (vslot 0x278): SetGrabbing(NULL, who) (vslot 0x224)."""
        from toybeh import _grab
        _grab.set_grabbing(run, t, None, who)

    def update(self, run, t):
        """Sprite_Brus::RunUpdate 0x00572190: OperatorNew(0), AlpoSprite::RunUpdate; the frame
        stack empty (+0x90 <= +0x98) and GetGrabbing (vslot 0x220) set and (the cursor or +0x3320
        set: a pet holds it at a ball, until its SetUsed lets go) -> Area_CollectHosts(
        g_CurrentArea, PetzMatch, 0, 0) and every pet other than the grabber whose GetDrawRect
        overlaps this one's (half-open): PushGroup("UsedA"), PlayFoleySound(5, -1) (one draw each).
        Then UpdateFilmstripAndRect (vslot 0x1FC)."""
        import spritesearch as SS
        self.alpo_run_update(run, t)
        g = t['vars'].get('s3C40')
        if t['player'].empty() and g is not None and (g == 'cursor' or t['vars'].get('s3320') is not None):
            pets = []
            SS.get_host_list(SS.area_host(run), pets, SS.PetzMatch(SS.M_ALL), 0, run)
            L, T, R, B = t['rect']
            for p in pets:
                if p is g:
                    continue
                pl, pt, pr, pb = p['rect']
                if L < pr and T < pb and R > pl and B > pt:
                    t['player'].push_group('UsedA')
                    self.foley(run, t, 5, -1)
        run.update_filmstrip_and_rect(t)


FIXTURES = [{'scene': 'Family_Room', 'name': 'dogz toys', 'ticks': 200, 'seed': 3, 'product': 1}]
