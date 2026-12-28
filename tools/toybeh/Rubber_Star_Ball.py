"""Rubber Star Ball (Toyz/Rubber Star Ball.toy, dogz4; Adoption Center, products 1 and 2): mirror
faithful/toybeh/Rubber_Star_Ball.js.

GetSprite 0x10001390: 0x3C80 bytes, Sprite_Ball::Sprite_Ball 0x0056F9C0 (tools/toybeh/
_sprite_ball.py); vtable 0x100024AC, Host vtable 0x10002478 (RunUpdate = Sprite_Ball::RunUpdate).
DLL code:
  InitToyExtraCode 0x10001120 (vslot 0x2E8): `first` -> adj[2] = 1, adj[6] = 4, adj[7] = 9, then
    9 rand(): adj[8] 40+%11, adj[9] 40+%11, adj[11] 45+%11 (index = ecx, the divisor 0xB,
    0x100011AC), adj[19] 55+%11, adj[23] 15+%11, adj[25] 90+%11, adj[26] 90+%11, adj[27] 15+%11,
    adj[35] 50+%11; then r = (rand()>>2) % 100 through the jump table 0x100012E0: 0, 1 -> adj[10]
    = 1; 2, 3 -> 33; 4 -> 99; else adj[10] = (rand()>>2) % 2 + 1 (one more rand()).
    So 10 or 11 rand() at creation.
  PlayFoleySound 0x10001300 (vslot 0x2AC): kinds 1 and 4 -> PlaySurfaceContactSound (vslot
    0x2B0) and PlaySoundIndex(0, false, 100, 0, 0) (ball.wav); others ->
    AlpoSprite::PlayFoleySound.  Sprite_Ball::RunUpdate's roll calls it with kind 5.
"""
from toybeh._sprite_ball import SpriteBall
from toybeh._foley import play_foley_sound, play_sound_index, play_surface_contact_sound

FIXTURES = [{'scene': 'Adoption_Center', 'name': 'dog product', 'ticks': 300, 'seed': 3, 'product': 1},
            {'scene': 'Adoption_Center', 'name': 'both products', 'ticks': 300, 'seed': 7, 'product': 2}]

ADJ = ((8, 40), (9, 40), (11, 45), (19, 55), (23, 15), (25, 90), (26, 90), (27, 15), (35, 50))


class T(SpriteBall):
    ADJ6 = 4                # Rubber Duo Ball: 6, and adj[8], adj[9] 35 (0x10001140/72/8F)
    ADJ = ADJ

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if not first:
            return
        self.set_adj(t, 2, 1)
        self.set_adj(t, 6, self.ADJ6)
        self.set_adj(t, 7, 9)
        for i, base in self.ADJ:
            self.set_adj(t, i, (run.rand() >> 2) % 11 + base)
        r = (run.rand() >> 2) % 100
        if r <= 1:
            self.set_adj(t, 10, 1)
        elif r <= 3:
            self.set_adj(t, 10, 33)
        elif r == 4:
            self.set_adj(t, 10, 99)
        else:
            self.set_adj(t, 10, (run.rand() >> 2) % 2 + 1)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001300."""
        if kind not in (1, 4):
            play_foley_sound(run, t, kind, flavor)
            return
        play_surface_contact_sound(run, t)
        play_sound_index(run, t, 0, False, 100, 0, 0)
