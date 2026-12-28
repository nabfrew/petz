"""The Sprite_Shel treasure DLLs (mirror: faithful/toybeh/_treasure.js): the Arabia / South Seas gems
Ruby, Diamond, Emerald, Sapphire, the South Seas DoubloonA / B / C, the Arabia ScarabA / B and the
Pirate Skull.  Each is a Sprite_Shel (ctor 0x0057FE40: +0x365C/D/E/+0x3660 = 1, +0x366C = 5, as
the Beach shells, tools/toybeh/_shell.py) with no fields of its own (GetSprite 0x10001353-ish:
the vtables only); main vtable 0x100024AC, Host 0x10002478 in every one.  Overrides (dllvtbl
--find 0x005A3388 188 --host), the same code at the same VAs within each family:

  InitToyExtraCode 0x10001120 (vslot 0x2E8, all): `first` -> the ADJ table (tools/toyadj.py), in
    call order; else nothing.
  Gems (Ruby, Diamond, Emerald, Sapphire; Diamond's adj 2 = 0x1A, the others' 0x4A):
    Host RunUpdate 0x100011F0: AlpoSprite::RunUpdate 0x005217F0 only (not ToySprite's: no
      UpdateFilmstripAndRect, so the strip never advances: QUIRK, faithful), then the frame stack
      empty (+0x90 <= +0x98) and percentChance(1) and percentChance(10) (vslot 0x2BC, the second
      drawn only when the first passes) -> PushGroup("HiLiteA").
    PlayFoleySound 0x10001260: kind 0 -> PlaySoundIndex((rand()>>2) % 3 + 1, 0, 100, 0, 0);
      kinds 1, 4 -> PlaySurfaceContactSound (vslot 0x2B0), then the same; else AlpoSprite's.
  Doubloons (A, B, C):
    RunClicksDropped 0x100011F0 (vslot 0x1A0)(dropped, resting): percentChance(10) ->
      ToySprite::RunClicksDropped("DroppedA", resting); else percentChance(50) -> "DroppedB",
      else "DroppedC" (run from AlpoSprite::RunClicks, tools/toybeh/_grab.py).
    PlayFoleySound 0x10001250: kind 0 -> PlaySoundIndex(0, 0, 100, 0, 0); kinds 1, 4 ->
      PlaySurfaceContactSound, then the same; else AlpoSprite's.
  Scarabs (A, B): PlayFoleySound 0x100011D0: the doubloons' code (sound 0).
  Pirate Skull: PlayFoleySound 0x10001200: a plain tail call of AlpoSprite::PlayFoleySound.
    (South Seas' hole table 0x10007190 names "\\Resource\\Toyz\\Pirate Skull" without .toy:
    tools/scenebeh/South_Seas_Island.py TREASURE.)
"""
from scenebeh._engine import cmod
from toybeh._foley import play_foley_sound, play_sound_index
from toybeh._grab import toy_run_clicks_dropped
from toybeh._shell import Shell
from toybeh.White_Pillow import init_adj

GEM_ADJ = [(7, 13), (8, 15, 11), (28, 100), (9, 15, 11), (10, 28, 5), (26, 15, 11)]


class Treasure(Shell):
    ADJ = ()

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120."""
        if first:
            init_adj(self, run, t, self.ADJ)

    def foley(self, run, t, kind, flavor):
        play_foley_sound(run, t, kind, flavor)


class Gem(Treasure):
    SOUND0 = 1                                             # the Diamond's 0 (0x100012B6: no inc)

    def update(self, run, t):
        """Host RunUpdate 0x100011F0."""
        self.alpo_run_update(run, t)                       # AlpoSprite::RunUpdate 0x005217F0
        p = t['player']
        if p is not None and p.empty() and run.percent_chance(1) and run.percent_chance(10):
            p.push_group('HiLiteA')

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001260."""
        if kind in (1, 4):
            self.surface_contact_sound(run, t)             # vslot 0x2B0
        elif kind != 0:
            play_foley_sound(run, t, kind, flavor)
            return
        play_sound_index(run, t, cmod(run.rand() >> 2, 3) + self.SOUND0, False, 100, 0, 0)


class Clink(Treasure):
    """The doubloons' and scarabs' PlayFoleySound (0x10001250 / 0x100011D0): sound 0."""

    def foley(self, run, t, kind, flavor):
        if kind in (1, 4):
            self.surface_contact_sound(run, t)             # vslot 0x2B0
        elif kind != 0:
            play_foley_sound(run, t, kind, flavor)
            return
        play_sound_index(run, t, 0, False, 100, 0, 0)


class Doubloon(Clink):
    ADJ = [(2, 26), (6, 0), (7, 13), (8, 15, 11), (28, 100), (9, 15, 11), (10, 28, 5), (26, 15, 11)]

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x100011F0 (vslot 0x1A0)."""
        if run.percent_chance(10):
            g = 'DroppedA'
        else:
            g = 'DroppedB' if run.percent_chance(50) else 'DroppedC'
        toy_run_clicks_dropped(run, self, t, g, resting)


class Scarab(Clink):
    ADJ = [(2, 76), (6, 4), (7, 13), (8, 15, 11), (28, 100), (9, 15, 11), (10, 28, 5)]


class PirateSkull(Treasure):
    ADJ = [(2, 1), (6, 0), (7, 23), (8, 15, 11), (9, 15, 11), (11, 0), (12, 0), (10, 28, 5), (26, 15, 11)]


def gem(adj2, adj6, sound0=1):
    """A gem class with its adj 2 / adj 6 (toyadj: Ruby 0x4A/2, Diamond 0x1A/0, Emerald 0x4A/3,
    Sapphire 0x4A/5)."""
    return type('Gem_%d' % adj6, (Gem,), {'ADJ': [(2, adj2), (6, adj6)] + GEM_ADJ, 'SOUND0': sound0})
