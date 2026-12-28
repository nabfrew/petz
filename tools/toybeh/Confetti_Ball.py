"""Confetti Ball (Toyz/Confetti Ball.toy, Sprite_Conf_X1, base Conf_X1; Gypsy_Circus's toys):
mirror faithful/toybeh/Confetti_Ball.js.

DLL class (ctor 0x10001120, PetzNew 0x3CA4; main vtable 0x100034F0, Host 0x100034BC, the
CCannonFodder sub-object +0x3C70 vtable 0x1000349C).  Shaken in the user's hand it bursts.
  ctor: +0x3C74 tick count since the last reversal (vars 'count'), +0x3C78 shakes ('shakes'),
    +0x3C7C how hard the last reversal was ('speed', 0..2), +0x3C80 state ('state': 0, 2 bursting,
    3 fired from the Circus Cannon), +0x3C84 the burst's Filmstrip, +0x3C88 / +0x3C90 copies of the
    heading +0x3BE0 / speed +0x3BD8 ('c3C88' / 'c3C90'; nothing in the DLL reads them) all 0;
    +0x365D = 1, +0x365C = +0x365E = +0x3660 = 0, +0x366A = 1, +0x3667 = 1, +0x366C = 5 (GRAB_CURS).
  GetHoldMagic 0x100012B0: (0x9A, 0x5A).
  InitToyResources 0x100014D0: ToySprite's, then a new Filmstrip of
    "\\Circus\\Toyz\\Conf_X1\\Conf_X1_Explode.flm" in +0x3C84, its +0x1A = 0.
  InitToyExtraCode 0x100013F0 (first): adj 2 = 0x3D, 6 = 0xB, 7 = 8, 8 = 20 + r%11, 9 = 40 + r%11,
    10 = 28 + r%5, 0x1C = 30 + r%21, 0x19 = 50 + r%40 (5 rand()).
  Host RunUpdate 0x100018B0: AlpoSprite::RunUpdate; state 3 -> burst; then track 0x10001590; the
    stack empty: state 2 -> SetShouldIBeDeleted(1) (vslot 0x6C); grabbed, speed != 0 and count < 6
    -> shake 0x100016E0 (inlined); else state = shakes = 0.  UFR (vslot 0x1FC) on every path.
  track 0x10001590: count + 1; grabbed (GetGrabbing vslot 0x220: by anyone) -> the cursor history
    g_ShlGlobals+0x2F8.. (this frame, the last, the one before: run.chist): d0 = h0 - h1, d1 = h1 -
    h2; a = atan2(d.y, d.x) (fpatan; (0, 0) -> 0.0f [0x10003838]); cos(a0 - a1) < -0.707
    [0x10003830] (the hand turned back) -> speed = |d0| < 3.0 ? 0 : |d0| < 7.0 ? 1 : 2, count = 0.
    Then +0x3C88 = +0x3BE0, +0x3C90 = +0x3BD8 (whatever the grab).
  shake 0x100016E0: (shakes >= 1 and speed 2) or (shakes >= 3 and speed 1) -> SetGrabbing(NULL, NULL)
    (vslot 0x224), XCursor PushTransitionToNeutral(0), burst; else shakes + 1, speed 1 -> "ShakeA",
    else "ShakeB/C/D" [0x10005030] by (rand()>>2) % 3.
  burst 0x10001810 (inlined twice): state 2, +0x3667 = 0, the main Filmstrip +0x3C2C deleted and
    replaced by the burst's (+0x3C84 = 0), sound (rand()>>2) % 2 + 2 (POOF01/02), "ExplodeA".
  SetUsed 0x10001B20 (vslot 0x278): the stack empty -> "GrabbedA"; PlayFoleySound(1, -1) (vslot
    0x2AC: AlpoSprite's, the DLL's slot is a thunk).
  CCannonFodder (the Circus Cannon's dynamic_cast target): slot 0 0x10001250 -> 1 (may load);
    slot 1 0x10001260 (MoveAlpoInside): sound (rand()>>2) % 2 (LOAD_CANNON01/02); slot 2
    0x100018A0 (Launch): state = 3, so the ball bursts on its next RunUpdate, in the air.
"""
import math

import x87
import cursorsprite as CU
from toybeh._toy import Toy
from toybeh._grab import set_grabbing
from toybeh.White_Pillow import init_adj

FIXTURES = [{'scene': 'Family_Room', 'name': 'the user shakes the confetti ball until it bursts', 'ticks': 140,
             'seed': 4, 'place': [['Confetti Ball', [300, 430]]],
             'mouse': dict([('10', [['press', 300, 430]])]
                           + [(str(k), [['move', 340 if k % 2 else 300, 400]]) for k in range(12, 90)]
                           + [('120', [['release', 340, 400]])])},
            {'scene': 'Gypsy_Circus', 'name': 'the confetti ball loaded in the cannon and fired', 'ticks': 170,
             'seed': 7, 'place': [['Confetti Ball', [300, 430]]],
             'mouse': {'10': [['press', 300, 430]], '12': [['move', 450, 435]], '14': [['move', 600, 440]],
                       '16': [['move', 693, 440]], '30': [['release', 693, 440]]},
             'clicks': {'50': [903, 415]}},
            # tools/scenebeh/Gypsy_Circus.py WagonShelves: a ball off the shelves onto the grass, the circus ball
            # into another slot, the first one back
            {'scene': 'Gypsy_Circus', 'name': 'a ball off the wagon shelves and back, another moved along', 'ticks': 150,
             'seed': 7,
             'mouse': {'10': [['press', 870, 160]], '14': [['move', 700, 300]], '18': [['move', 600, 420]],
                       '22': [['release', 600, 420]], '40': [['press', 816, 212]], '44': [['move', 780, 200]],
                       '48': [['move', 709, 160]], '52': [['release', 709, 160]], '100': [['press', 600, 445]],
                       '104': [['move', 700, 300]], '108': [['move', 760, 160]], '114': [['release', 760, 160]]}}]

ADJ = [(2, 0x3D), (6, 0xB), (7, 8), (8, 20, 11), (9, 40, 11), (10, 28, 5), (0x1C, 30, 21), (0x19, 50, 40)]
SHAKES = ('ShakeB', 'ShakeC', 'ShakeD')         # 0x10005030
EXPLODE_BASE = 'CONF_X1_EXPLODE'
COS_BACK = -0.707                              # 0x10003830
SLOW, FAST = 3.0, 7.0                          # 0x10003458, 0x10003460


class T(Toy):
    GRAB_CURS = 5
    HOLD_MAGIC = (0x9A, 0x5A)

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'count': 0, 'shakes': 0, 'speed': 0, 'state': 0, 'c3C88': 0.0, 'c3C90': 0.0,
                          'f365D': True, 'f365C': False, 'f365E': False, 'f3660': False, 'f366A': True,
                          'f3667': True})

    def init_resources(self, run, t):
        """InitToyResources 0x100014D0: the burst's strip (its player is made when it is swapped in:
        nothing touches it before)."""
        t['vars']['explode'] = run.toy_strip(t['toy'], EXPLODE_BASE)

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100013F0."""
        if first:
            init_adj(self, run, t, ADJ)

    # -- CCannonFodder ---------------------------------------------------------------------
    def fodder_may_load(self, run, t, arg):
        """CCannonFodder slot 0 0x10001250: 1."""
        return True

    def fodder_loaded(self, run, t, arg):
        """CCannonFodder slot 1 0x10001260: PlaySoundIndex((rand()>>2) % 2, 0, 100, 0, 0)."""
        run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0)

    def fodder_fired(self, run, t):
        """CCannonFodder slot 2 0x100018A0: +0x3C80 = 3."""
        t['vars']['state'] = 3

    # -- per tick --------------------------------------------------------------------------
    def burst(self, run, t):
        """0x10001810."""
        v = t['vars']
        v['state'] = 2
        v['f3667'] = False
        t['strip'] = v.pop('explode', None)
        run.new_player(t)
        t['player'].cur = 0                          # the burst Filmstrip's +0x1A = 0
        run.sound(t, (run.rand() >> 2) % 2 + 2, 0, 100, 0, 0)
        t['player'].push_group('ExplodeA')

    def track(self, run, t):
        """0x10001590."""
        v = t['vars']
        v['count'] += 1
        if v.get('s3C40') is not None:
            (x0, y0), (x1, y1), (x2, y2) = run.chist[0], run.chist[1], run.chist[2]
            dx0, dy0, dx1, dy1 = x0 - x1, y0 - y1, x1 - x2, y1 - y2
            a0 = 0.0 if dx0 == 0 and dy0 == 0 else x87.atan2(float(dy0), float(dx0))
            a1 = 0.0 if dx1 == 0 and dy1 == 0 else x87.atan2(float(dy1), float(dx1))
            if math.cos(a0 - a1) < COS_BACK:
                d = math.sqrt(float(dx0 * dx0 + dy0 * dy0))
                v['speed'] = 0 if d < SLOW else 1 if d < FAST else 2
                v['count'] = 0
        v['c3C88'] = v['s3BE0']
        v['c3C90'] = v['s3BD8']

    def shake(self, run, t):
        """0x100016E0."""
        v = t['vars']
        if (v['shakes'] >= 1 and v['speed'] == 2) or (v['shakes'] >= 3 and v['speed'] == 1):
            set_grabbing(run, t, None, None)
            CU.xcursor(run).push_transition_to_neutral(0)
            self.burst(run, t)
            return
        v['shakes'] += 1
        if v['speed'] == 1:
            t['player'].push_group('ShakeA')
        else:
            t['player'].push_group(SHAKES[(run.rand() >> 2) % 3])

    def update(self, run, t):
        """Host RunUpdate 0x100018B0."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if v['state'] == 3:
            self.burst(run, t)
        self.track(run, t)
        if t['player'].empty():
            if v['state'] == 2:
                self.set_should_i_be_deleted(run, t)
            elif v.get('s3C40') is not None and v['speed'] != 0 and v['count'] < 6:
                self.shake(run, t)
            else:
                v['state'] = 0
                v['shakes'] = 0
        run.update_filmstrip_and_rect(t)

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001B20."""
        if t['player'].empty():
            t['player'].push_group('GrabbedA')
        self.foley(run, t, 1, -1)
