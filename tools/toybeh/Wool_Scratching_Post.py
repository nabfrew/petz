"""Wool Scratching Post.toy (Post_W1; Family Room, Catz/both products).
Mirror: faithful/toybeh/Wool_Scratching_Post.js.

DLL vtable 0x100024AC (Host sub-object 0x10002478, no Host override: the exe ToySprite::RunUpdate):
  +0x2E8 InitToyExtraCode 0x10001120   adj values, 6 rand() draws when `first`
  +0x2AC PlayFoleySound   0x10001230   kind 8: PlaySoundIndex((rand()>>2) % 8 (C %), 0, 100, 0, 0)
                                       with no s_SoundInit test; other kinds: the exe default
  +0x204 RemInHostExtraCode -> Sprite_Post::RemInHostExtraCode 0x0057D7C0: grabbed (+0x3C40)
         out of the case (g_Case) or closet (g_TClo): Reset, TakeOutA + GrabbedA, +0x3666 = 0;
         then ToySprite's (rem_in_host_extra).
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x17), (6, 0), (7, 10), (8, 100), (9, 90, 11), (10, 28, 5), (19, 35, 11),
       (23, 15, 11), (24, 55, 11), (26, 10, 11)]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: Sprite_Post ctor 0x0057D6E2
    ADJ = ADJ               # Burlap Scratching Post: adj[6], adj[7] differ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """Sprite_Post::RemInHostExtraCode 0x0057D7C0: as Sprite_Pill's 0x0057D4A0 (grabbed out of
        the case or the closet -> Reset(0), TakeOutA, GrabbedA, +0x3666 = 0), then ToySprite's."""
        v, p = t['vars'], t['player']
        if v.get('s3C40') is not None and v.get('rem_host') in ('case', 'closet') and p is not None:
            p.reset(False)
            p.push_group('TakeOutA')
            p.push_group('GrabbedA')
            v['f3666'] = False
        Toy.rem_in_host_extra(self, run, t, grabbed, resting)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001230 (EFoleySound 8 is only played by pets scratching)."""
        if kind != 8:
            return Toy.foley(self, run, t, kind, flavor)        # AlpoSprite::PlayFoleySound
        r = run.rand() >> 2
        run.sound(t, r % 8, 0, 100, 0, 0)                        # vslot 0x2A8 PlaySoundIndex
