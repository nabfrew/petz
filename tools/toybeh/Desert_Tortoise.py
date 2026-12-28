"""Desert Tortoise (Toyz/Desert Tortoise.toy, Sprite_Tort_X1, base Tort_X1; made by Wild_West's
own code, not its `toys` list): mirror faithful/toybeh/Desert_Tortoise.js.

DLL class (ctor 0x10001160, main vtable 0x10003500, Host vtable 0x100034CC).  Static doubles
(CRT initialisers 0x10001010..0x10001140): LEFT = pi * 170.0 * (1/180) (0x10005670), RIGHT =
pi * 10.0 * (1/180) (0x100056A0): headings in radians, y down.
  ctor: +0x3663 = 0, +0x3664 = 1 (vars s3663 / s3664: no ledges, no off-screen rescue); hide
    counter +0x3C70 = (rand()>>2) % 14 + 14 (1 rand() at DLLNew, before InitToy); state +0x3C74
    = 5; heading +0x3C80 = 0.0 (vars 'hide', 'state', 'dir').
  InitToyResources 0x10001520: Tort_X1.flm -> +0x3C88 (facing left) and Tort_X1_Right.flm ->
    +0x3C8C (each +0x1A = 0); the main strip +0x3C2C = left when heading == LEFT, else right
    (heading still 0.0: right); Reset(0); sounds, BEvent; heading = LEFT if percentChance(50)
    else RIGHT; physical = 0.
  InitToyExtraCode 0x10001470: adj values, 3 rand() when `first`.
  Host RunUpdate 0x10001B20: AlpoSprite::RunUpdate; the area's sprites (0x10002040, a
    Host::GetHostList with a Match) whose GetIsPetz (vslot 0x10) is true and whose rect
    overlaps the tortoise's make it hide (unless state 0); else a click on it (cursor in rect +
    WasClicked 0x00526580) makes it hide (unless state 0); else, when the filmstrip's stack is
    empty, Step 0x100017F0.  WasClicked is false whenever the cursor is in the rect: the
    tortoise's own AlpoSprite::RunClicks has claimed s_UserStop (or grabbed it) first.  Then state 2 walks: SetSpeed(1.0), SetAngle(heading),
    SmoothPolarOffset(speed, angle) (vslot 0x2CC).  UpdateFilmstripAndRect.
  Hide (inlined 3 times, and 0x10001E00 = RunClicksGrabbed's tail): hide counter =
    (rand()>>2) % 28 + 28, SetSpeed(0.0), state 0, Reset(0), PushGroup "In".
  Step 0x100017F0: off the playpen (g_ShlGlobals+0x2AC): below it (rect.top > bottom) ->
    SetShouldIBeDeleted(1); else the heading flips.  Main strip by heading, Reset(0), then by
    state (jump table 0x10001AFC):
      0 hidden: counter >= 0 or grabbed -> counter - 1; else "Out", state 5
      1: "Walk", state 2
      2 walking: pct(20) -> "WalkToStand", state 4 (Tort_X1_Right names it "ToStand": no-op
         there); else pct(10) -> hide; else "Walk"
      3 looking: pct(5) -> "Look"; else pct(3) -> "ToWalk", state 1; else pct(3) -> hide;
         else "Stand"
      4: "Stand", state 5
      5 standing: pct(30) -> "Look", state 3; else pct(30) -> "ToWalk", state 1; else pct(10)
         -> hide; else "Stand"
      6 dropped: speed == 0.0 and physics state +0x3C18 == 1 -> state 0, physical = 0
  RunClicksGrabbed 0x10001E80: physical +0x3669 = 1, ToySprite's, state 7 (Step's jump table
    has 0..6: a grabbed tortoise only resets its strip); RunClicksDropped 0x10001E60: state 6,
    ToySprite's.  GetNonGrabbableFlyingSprite 0x10001280 (true) not reached.
"""
import math
import os
import sys

from toybeh._toy import Toy

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.append(HERE)
import scene as S  # noqa: E402
import spritesearch as SS  # noqa: E402
from scenebeh._engine import intersects, smooth_polar_offset  # noqa: E402
from toybeh._grab import cursor_in, was_clicked, toy_run_clicks_grabbed, toy_run_clicks_dropped  # noqa: E402

K180 = 0.005555555555555556                      # 0x10003480 (1/180 as stored)
LEFT = math.pi * 170.0 * K180                    # 0x10005670 (fld pi, fmul 170.0, fmul 1/180)
RIGHT = math.pi * 10.0 * K180                    # 0x100056A0
RIGHT_STRIP = 'TORT_X1_RIGHT'


class T(Toy):
    non_grabbable_flying = True                  # vslot 0x268 GetNonGrabbableFlyingSprite 0x10001280

    def __init__(self, run, t):
        """ctor 0x10001160 (its rand() is drawn at DLLNew, before InitToy)."""
        super().__init__(run, t)
        v = t['vars']
        v['s3663'] = False
        v['s3664'] = True
        v['hide'] = (run.rand() >> 2) % 14 + 14      # +0x3C70
        v['state'] = 5                               # +0x3C74
        v['dir'] = 0.0                               # +0x3C80

    def init_resources(self, run, t):
        """InitToyResources 0x10001520."""
        key = 'Toyz/%s/%s' % (t['toy'], RIGHT_STRIP)
        if key not in run.strips:
            run.strips[key] = S.Strip(S.toy_dir(t['toy']), RIGHT_STRIP)
        left = t['player']                           # +0x3C88: the base strip, +0x1A = 0
        left.cur = 0
        right = type(left)(run.strips[key])          # +0x3C8C
        right.cur = 0
        v = t['vars']
        v['players'] = (left, right)
        self.choose_strip(t)
        t['player'].reset(False)
        v['dir'] = LEFT if run.percent_chance(50) else RIGHT
        v['physical'] = False

    def choose_strip(self, t):
        """+0x3C2C = the left strip when heading == LEFT, else the right one."""
        left, right = t['vars']['players']
        p = left if t['vars']['dir'] == LEFT else right
        t['player'], t['strip'], t['frame'] = p, p.strip, p.cur

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001470."""
        if not first:
            return
        self.set_adj(t, 2, 0x45)
        self.set_adj(t, 6, 9)
        self.set_adj(t, 7, 12)
        self.set_adj(t, 8, 100)
        self.set_adj(t, 9, (run.rand() >> 2) % 11 + 35)
        self.set_adj(t, 10, (run.rand() >> 2) % 5 + 30)
        self.set_adj(t, 19, (run.rand() >> 2) % 11 + 20)

    def hide(self, run, t):
        v = t['vars']
        v['hide'] = (run.rand() >> 2) % 28 + 28
        v['s3BD8'] = 0.0                             # SetSpeed(0.0) (vslot 0x284)
        v['state'] = 0
        t['player'].reset(False)
        t['player'].push_group('In')

    def update(self, run, t):
        """Host RunUpdate 0x10001B20."""
        self.alpo_run_update(run, t)
        v = t['vars']
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        touched = any(SS.is_pet(q) and intersects(q['rect'], t['rect']) for q in lst)
        if touched:
            if v['state'] != 0:
                self.hide(run, t)
        elif cursor_in(run, t['rect']) and was_clicked(run, t):
            if v['state'] != 0:
                self.hide(run, t)
        elif t['player'].empty():
            self.step(run, t)
        if v['state'] == 2:
            v['s3BD8'] = 1.0                         # SetSpeed(1.0)
            v['s3BE0'] = v['dir']                    # SetAngle (vslot 0x28C)
            smooth_polar_offset(t, v['s3BD8'], v['s3BE0'])
        run.update_filmstrip_and_rect(t)

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10001E80 (vslot 0x19C): physical = 1, ToySprite's, state 7."""
        t['vars']['physical'] = True
        toy_run_clicks_grabbed(run, self, t, group)
        t['vars']['state'] = 7

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001E60 (vslot 0x1A0): state 6, ToySprite's."""
        t['vars']['state'] = 6
        toy_run_clicks_dropped(run, self, t, dropped, resting)

    def step(self, run, t):
        """0x100017F0."""
        v = t['vars']
        r = t['rect']
        L, T_, R, B = run.playpen
        if not (r[0] < R and r[1] < B and r[2] > L and r[3] > T_):
            if r[1] > B:
                self.set_should_i_be_deleted(run, t)     # vslot 0x6C: AlpoSprite's 0x00522760
            else:
                v['dir'] = RIGHT if v['dir'] == LEFT else LEFT
        self.choose_strip(t)
        fp = t['player']
        fp.reset(False)
        s = v['state']
        if s == 0:
            if v['hide'] >= 0 or v.get('s3C40') is not None:  # GetGrabbing (vslot 0x220, +0x3C40)
                v['hide'] -= 1
            else:
                fp.push_group('Out')
                v['state'] = 5
        elif s == 1:
            fp.push_group('Walk')
            v['state'] = 2
        elif s == 2:
            if run.percent_chance(20):
                fp.push_group('WalkToStand')
                v['state'] = 4
            elif run.percent_chance(10):
                self.hide(run, t)
            else:
                fp.push_group('Walk')
        elif s == 3:
            if run.percent_chance(5):
                fp.push_group('Look')
            elif run.percent_chance(3):
                fp.push_group('ToWalk')
                v['state'] = 1
            elif run.percent_chance(3):
                self.hide(run, t)
            else:
                fp.push_group('Stand')
        elif s == 4:
            fp.push_group('Stand')
            v['state'] = 5
        elif s == 5:
            if run.percent_chance(30):
                fp.push_group('Look')
                v['state'] = 3
            elif run.percent_chance(30):
                fp.push_group('ToWalk')
                v['state'] = 1
            elif run.percent_chance(10):
                self.hide(run, t)
            else:
                fp.push_group('Stand')
        elif s == 6:
            if v['s3BD8'] == 0.0 and v['s3C18'] == 1:
                v['state'] = 0
                v['physical'] = False
