"""Genie Lamp (Toyz/Genie Lamp.toy, Sprite_GLmp_X1, base GLmp_X1; Arabia's toys): mirror
faithful/toybeh/Genie_Lamp.js.

DLL class (main vtable 0x100034F0, Host vtable 0x100034BC):
  ctor: +0x3C70 wish countdown = -1, +0x3C74 "rub armed" byte = 0 (vars 'wish', 'rub').
  InitToyExtraCode 0x100012F0: adj values, 2 rand() when `first`.
  Host RunUpdate 0x10001770: the wish countdown (set only by RunClicks).
  Host RunClicks 0x10001830 (T.click): WasClicked -> on the "HandleLoc" frame rect (MoveFrameRect)
    s_UserStop is cleared and AlpoSprite::RunClicks picks the lamp up; elsewhere on the lamp
    +0x3C74 = 1, the cursor's PlayCursorAnimation(0xB) and the countdown = (rand()>>2) % 10 + 5
    (no AlpoSprite::RunClicks).  Not clicked, +0x3C74 set: the cursor on the lamp with the button
    down keeps rubbing (countdown >= 0: PlayCursorAnimation(0xB) when the cursor stack is empty;
    countdown < 0: +0x3C74 = !IsCursorStackEmpty); else JumpCutToCursor(0, 0) and the countdown
    = -1.  Then AlpoSprite::RunClicks.
  The three wishes (RunUpdate's k; 0 and 1: nothing):
    2: vslot 0x2F0 0x100014A0 (T.wish_toyz): the area's toys less than 200.0 away that can be grabbed
      are pushed away from the lamp (speed 5.0) and used by it; the lamp is one of them.
    3: 0x10001370 (T.wish_carpets): every sprite of the area that is a CFloatCarpet (dynamic_cast) floats
      (Sprite_Crpt::DoFloatCarpet: an unrolled carpet with nothing on it).
    4: PushEventToAllPetz(9, the lamp, g_EmptySprite, 0): the pets' business.
  0x100016F0: the same wish roll as RunUpdate's (unreferenced by the vtables).
"""
import math

import x87
import spritesearch as SS
from scenebeh._engine import get_draw_point
from toybeh._toy import Toy
from toybeh import _grab as G

FIXTURES = [{'scene': 'Arabia', 'name': 'lamp', 'ticks': 200, 'seed': 5},
            # rubbed (RunClicks 0x10001830: a press off the handle, held: the wish at tick 9), then
            # picked up by the handle ("HandleLoc" at (767, 719)-(802, 750)) and dropped
            {'scene': 'Arabia', 'name': 'lamp rubbed, then carried by the handle', 'ticks': 80, 'seed': 5,
             'mouse': {'5': [['press', 860, 730]], '30': [['release', 860, 730]], '40': [['press', 780, 730]],
                       '43': [['move', 700, 700]], '46': [['move', 600, 690]], '50': [['release', 600, 690]]}},
            {'scene': 'Arabia', 'name': 'lamp rubbed, the balls near it roll away', 'ticks': 80, 'seed': 3,
             'place': [['Jingle Ball', [760, 690]], ['Rubber Star Ball', [900, 600]], ['Yarn Ball', [500, 690]]],
             'mouse': {'25': [['press', 860, 730]], '45': [['release', 860, 730]]}},
            {'scene': 'Arabia', 'name': 'lamp rubbed, the unrolled carpet floats', 'ticks': 140, 'seed': 5,
             'place': [['Blue Carpet', [500, 430]]],
             'mouse': {'12': [['press', 500, 400]], '15': [['move', 420, 620]], '22': [['release', 420, 620]],
                       '70': [['press', 860, 730]], '90': [['release', 860, 730]]}}]


class T(Toy):
    GRAB_CURS = 5           # +0x366C: the DLL ctor 0x10001203

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars']['wish'] = -1            # +0x3C70 (0x1000119A)
        t['vars']['rub'] = False          # +0x3C74 (0x100011A4)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012F0."""
        if not first:
            return
        self.set_adj(t, 6, 4)
        self.set_adj(t, 7, 13)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 9, (run.rand() >> 2) % 11 + 50)
        self.set_adj(t, 10, (run.rand() >> 2) % 5 + 50)

    def click(self, run, t):
        """Host RunClicks 0x10001830 (see the docstring)."""
        v = t['vars']
        if G.was_clicked(run, t):
            if G.cursor_in(run, G.move_frame_rect(t, t['strip'].comment_index('HandleLoc'))):
                run.vars['sUserStop'] = None                  # XDLink::Detach, +0xC = NULL
                G.GrabToy.click(self, run, t)
                return
            v['rub'] = True
            G.play_cursor_animation(run, t, 0xB)
            v['wish'] = (run.rand() >> 2) % 10 + 5
            return
        if v['rub']:
            import cursorsprite as CU
            xc = CU.xcursor(run)
            if G.cursor_in(run, t['rect']) and G.button_down(run):
                if v['wish'] >= 0:
                    if xc.is_cursor_stack_empty():
                        G.play_cursor_animation(run, t, 0xB)
                else:
                    v['rub'] = not xc.is_cursor_stack_empty()
            else:
                xc.jump_cut_to_cursor(0, False)
                v['wish'] = -1
        G.GrabToy.click(self, run, t)

    def wish_toyz(self, run, t):
        """vslot 0x2F0 0x100014A0: GetHostList(the area, ToyzMatch, 0x10): the toys that are the area's own
        children; draw points less than 200.0 (0x100037F8) apart, the host an Area, GetGrabable (0x218):
        SetAngle(atan2(dy, dx) away from the lamp; the same point: 0.0f), SetSpeed(5.0), SetUsed(this),
        SetMagicked(this) (0x00522B10: does nothing, and no class overrides it)."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.ToyzMatch(), 0x10, run)
        for q in lst:
            (lx, ly), (x, y) = get_draw_point(t), get_draw_point(q)
            dx, dy = x - lx, y - ly
            if not math.sqrt(float(dx * dx + dy * dy)) < 200.0 or not run.in_area(q) or not G.get_grabable(q):
                continue
            q['vars']['s3BE0'] = 0.0 if dx == 0 and dy == 0 else x87.atan2(float(dy), float(dx))
            q['vars']['s3BD8'] = 5.0
            run.beh[q['id']].set_used(run, q, t)

    def wish_carpets(self, run, t):
        """0x10001370: GetHostList(the area, Match, 0): dynamic_cast<CFloatCarpet *> -> its slot 0."""
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        for q in lst:
            b = run.beh.get(q['id'])
            if hasattr(b, 'do_float_carpet'):
                b.do_float_carpet(run, q)

    def update(self, run, t):
        """Host RunUpdate 0x10001770: AlpoSprite::RunUpdate, then the wish countdown: when it
        reaches 0, k = (rand()>>2) % 5; k >= 2 plays sound 0 and makes wish k; countdown = -1."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if v['wish'] >= 0:
            v['wish'] -= 1
            if v['wish'] == 0:
                k = (run.rand() >> 2) % 5
                if k >= 2:
                    run.sound(t, 0, 0, 100, 0, 0)        # PlaySoundIndex (vslot 0x2A8)
                    if k == 2:
                        self.wish_toyz(run, t)
                    elif k == 3:
                        self.wish_carpets(run, t)
                    else:
                        run.event(t, 'pet event', 9)     # PushEventToAllPetz(9, this, g_EmptySprite, 0)
                v['wish'] = -1
        run.update_filmstrip_and_rect(t)
