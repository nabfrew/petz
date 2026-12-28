"""Purple Feather.toy (both CDs; the South Seas Island's default beach toy).
Mirror: faithful/toybeh/Purple_Feather.js.

The three feather DLLs (Purple, Red, Blue Feather) are one source: their code sections are
byte-identical but for adj[6] (the push at 0x10001140: 1 purple, 2 red, 5 blue).  Class Feather
here is the shared code; Red_Feather.py / Blue_Feather.py set ADJ6.

GetSprite: the exe class Sprite_Fthr (ctor 0x00578870, after ToySprite::ToySprite: physical
+0x3669, +0x365C, +0x365D, +0x365E (holeable), +0x3660, +0x366A, +0x3667 = 1; no rand()).
DLL vtable 0x1000249C (Host sub-object 0x10002468):
  +0x2E8 InitToyExtraCode 0x10001120   `first`: adj 2 = 0x4B, 6 = ADJ6, 7 = 10, 8 = 10 + r%11,
                                       9 = 30 + r%11, 10 = 90 + r%5 -> 3 rand()
  Host +0x008 RunUpdate -> Sprite_Fthr::RunUpdate 0x00578A40
  +0x278 SetUsed -> Sprite_Fthr::SetUsed 0x00578B50 (pets only)
No PlayFoleySound / InitToyResources override (the exe defaults).
"""
from toybeh._toy import Toy
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'South_Seas_Island', 'name': 'Purple Feather blown', 'ticks': 200, 'seed': 11}]

ADJ = [(2, 0x4B), (6, None), (7, 10), (8, 10, 11), (9, 30, 11), (10, 90, 5)]


def blow(p):
    """PushGroup("Blown"), PushGroup("RestingA") on the main strip (+0x3C2C)."""
    p.push_group('Blown')
    p.push_group('RestingA')


class Feather(Toy):
    ADJ6 = 1                # Purple Feather: push 1 at 0x1000113F

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update(physical=True, f365C=True, f365D=True, f365E=True, f3660=True,
                         f366A=True, f3667=True)              # Sprite_Fthr ctor 0x0057890D..

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001120: only when `first`."""
        if first:
            init_adj(self, run, t, ADJ, self.ADJ6)

    def update(self, run, t):
        """Sprite_Fthr::RunUpdate 0x00578A40: AlpoSprite::RunUpdate; the main strip's comment
        (+0x1C, the current group's name) != "Blown" into +0x3667; the comment "RestingA" and
        (rand()>>2) % 1000 < 2 -> PushGroup("Blown"), PushGroup("RestingA"); then
        UpdateFilmstripAndRect (vslot 0x1FC).  The rand() is drawn every tick the feather rests."""
        self.alpo_run_update(run, t)
        p = t['player']
        c = p.comment if p is not None else ''
        t['vars']['f3667'] = c != 'Blown'
        if c == 'RestingA' and (run.rand() >> 2) % 1000 < 2:
            blow(p)
        run.update_filmstrip_and_rect(t)

    def set_used(self, run, t, who=None):
        """Sprite_Fthr::SetUsed 0x00578B50: percentChance(20) (vslot 0x2BC) -> PushGroup("Blown"),
        PushGroup("RestingA").  Not AlpoSprite's (no UsedA, no foley, no SetGrabbing)."""
        if run.percent_chance(20) and t['player'] is not None:
            blow(t['player'])


class T(Feather):
    pass
