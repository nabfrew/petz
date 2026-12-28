"""The Sprite_Ball DLLs of the sixth toy batch (docs/reverse-engineering/notes/toys_F.md): mirror faithful/toybeh/_ball_dll.js.

Each DLL's GetSprite: PetzNew(0x3C84) + Sprite_Ball::Sprite_Ball 0x0056F9C0 (tools/toybeh/
_sprite_ball.py; vtable 0x100024AC, Host RunUpdate = Sprite_Ball::RunUpdate 0x0056FB60).  The DLL
code is InitToyExtraCode 0x10001120 (`first`: the SetAdjValue / rand() table, tools/toyadj.py)
and PlayFoleySound (vslot 0x2AC), described per toy by FOLEY: {kind: (surface, base, n)}, the
kind's PlaySurfaceContactSound (vslot 0x2B0) first when `surface`, then PlaySoundIndex(base +
(rand()>>2) % n, 0, 100, 0, 0) (n = 0: index `base`, no rand()); a kind not listed ->
AlpoSprite::PlayFoleySound.  (`and eax, 0x80000001` / `cdq; idiv` are the signed C %: rand()>>2
is never negative.)
"""
from toybeh._sprite_ball import SpriteBall
from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound
from toybeh.White_Pillow import init_adj


def dll_foley(run, t, spec, kind, flavor):
    e = spec.get(kind)
    if e is None:
        play_foley_sound(run, t, kind, flavor)
        return
    surface, base, n = e
    if surface:
        play_surface_contact_sound(run, t)
    play_sound_index(run, t, base + ((run.rand() >> 2) % n if n else 0), False, 100, 0, 0)


class BallDLL(SpriteBall):
    ADJ = ()
    FOLEY = {}

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound (vslot 0x2AC)."""
        dll_foley(run, t, self.FOLEY, kind, flavor)
