"""Flute (Toyz/Flute.toy, byte-identical on both CDs): mirror faithful/toybeh/Flute.js.

GetSprite 0x10001930 case 0: PetzNew(0x3C7C) + the DLL ctor 0x10001120: ToySprite::ToySprite
0x005679D0, then +0x3669 (physical) = +0x365D = 1, +0x365C / +0x365E / +0x3660 = 0, +0x366A =
+0x3667 = 1, +0x366C = 4.  DLL vtable 0x100034D0 (Host 0x1000349C); its code:
  InitToyExtraCode 0x100012E0 (`first`): adj 2 = 0x43, 6 = 4, 7 = 0xD, 8 = 100, 0x21 = 0x32, 9 =
    50+r%11, 10 = 50+r%5 -> 2 rand().
  RunClicksGrabbed 0x10001380 (vslot 0x19C): ToySprite::RunClicksGrabbed(group); PlaySoundIndex(
    (rand()>>2) % 4, 0, 100, 0, 0) [draw]; PushGroup("Playing"); PushEventToAllPetz(8, this,
    g_EmptySprite, 0); percentChance(15) (vslot 0x2BC) [draw] -> charm_pets (below).
  Host RunUpdate 0x100018A0: AlpoSprite::RunUpdate 0x005217F0; the stack empty and GetGrabbing
    (vslot 0x220) set (whoever holds it) -> 0x10001580 (play); UpdateFilmstripAndRect (vslot 0x1FC).
  0x10001580 (play): r = the draw rect; the area's sprites (0x10001A90: Area_CollectHosts(
    g_Oberon+0x10, Match(), 0, 0)) in order, not this one: a toy (vslot 0x20) that is a
    CSnakeBasket (__RTDynamicCast(q, 0, AlpoSprite, CSnakeBasket): only the Snake Basket DLL's
    class) whose draw rect overlaps r (strict) and whose CSnakeBasket vslot 0 (0x10001230 in the
    basket DLL: true) -> CSnakeBasket vslot 4 (Snake_Basket.py charm: the pop-out countdown);
    PlaySoundIndex((rand()>>2) % 4, ..) [draw], PushGroup("Playing"), PushEventToAllPetz(8, ..),
    percentChance(30) [draw] -> charm_pets.  (Per basket: no basket, no sound.)
  charm_pets (inlined twice): the area's pets (PetzMatch, flags 0) in order: GetDrawPoint (vslot
    0x34) of the pet minus the flute's, sqrt(dx^2 + dy^2) (x87) < 200.0f (0x100037D0) -> the
    pet's byte +0x3ED8 = 1 (HandleCatnipped on its next sensor pass) and EyesClosed (vslot 0x3C0).
PORT: a pet without a brain (a scripted fixture pet) has no +0x3ED8: logged as 'fluteCharm'.
"""
import math

import spritesearch as SS
from scenebeh._engine import get_draw_point
from toybeh._toy import Toy
from toybeh._grab import toy_run_clicks_grabbed, get_grabbing
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Arabia', 'name': 'the user plays the flute by the snake basket', 'ticks': 140, 'seed': 5,
             'place': [['Flute', [300, 420]]],
             'mouse': {'10': [['press', 300, 420]], '12': [['move', 320, 400]], '14': [['move', 700, 600]], '16': [['move', 930, 720]],
                       '120': [['release', 930, 720]]}}]

ADJ = [(2, 0x43), (6, 4), (7, 0xD), (8, 100), (0x21, 0x32), (9, 50, 11), (10, 50, 5)]
CHARM_DIST = 200.0      # 0x100037D0 (float)


def charm_pets(run, t):
    """The pets within 200 px of the flute: +0x3ED8 = 1, EyesClosed (vslot 0x3C0)."""
    import petsensors as PS
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.PetzMatch(), 0, run)
    fx, fy = get_draw_point(t)
    for q in lst:
        if q is None or not SS.is_pet(q):
            continue
        px, py = get_draw_point(q)
        dx, dy = float(px - fx), float(py - fy)
        if not math.sqrt(dx * dx + dy * dy) < CHARM_DIST:
            continue
        b = PS.brain_of(q)
        if b is None:
            run.event(t, 'fluteCharm', q['id'])              # PORT: no brain
            continue
        b.f3ED8 = 1
        b.ev('eyes', 'closed')                               # vslot 0x3C0 EyesClosed


def tune(run, t, chance):
    """PlaySoundIndex((rand()>>2) % 4), "Playing", pet event 8, percentChance(chance) -> the pets."""
    run.sound(t, (run.rand() >> 2) % 4, 0, 100, 0, 0)
    t['player'].push_group('Playing')
    run.event(t, 'petEvent', 8)                              # PushEventToAllPetz(8, this, g_EmptySprite, 0)
    if run.percent_chance(chance):
        charm_pets(run, t)


class T(Toy):
    GRAB_CURS = 4           # +0x366C (0x100011F5)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'physical': True, 'f365D': True, 'f365C': False, 'f365E': False, 'f3660': False,
                          'f366A': True, 'f3667': True})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        if first:
            init_adj(self, run, t, ADJ)

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10001380."""
        toy_run_clicks_grabbed(run, self, t, group)
        tune(run, t, 15)

    def play(self, run, t):
        """0x10001580."""
        from toybeh.Snake_Basket import T as SnakeBasket
        r = t['rect']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        for q in lst:
            if q is t or not SS.is_toy(q):
                continue
            b = run.beh.get(q['id'])
            if not isinstance(b, SnakeBasket):
                continue
            a = q['rect']
            if not (a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]):
                continue
            if not b.charmable(run, q):                      # CSnakeBasket vslot 0
                continue
            b.charm(run, q)                                  # CSnakeBasket vslot 4
            tune(run, t, 30)

    def update(self, run, t):
        """Host RunUpdate 0x100018A0."""
        self.alpo_run_update(run, t)
        if t['player'].empty() and get_grabbing(t) is not None:
            self.play(run, t)
        run.update_filmstrip_and_rect(t)
