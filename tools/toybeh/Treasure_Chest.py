"""Treasure Chest (Toyz/Treasure Chest.toy, base TCst_X1; one of South_Seas_Island's beach toys):
mirror faithful/toybeh/Treasure_Chest.js.

DLL class Sprite_Tcst_X1 (ctor 0x10001120, main vtable 0x10003510, Host vtable 0x100034DC).  A host that is
closed (EOpen 0) or open (EOpen 2): the user opens / closes it by clicking its latch, and an open
chest takes small toys dropped in it, draws them and its front over them.
  ctor: countdown +0x3C70 = -1, the last hold point +0x3C74 / 78 = -10000, physical = 1,
    +0x365C / +0x365D / +0x365E / +0x3660 = 0, +0x366A = 1, +0x3667 (grabbable) = 1.
  InitToyResources 0x100013B0: <base>.flm only (there is no _Away), +0x1A = 0, sounds, BEvent
    (ToySprite's, as SceneRun.make_toy loads it).
  InitToyExtraCode 0x10001320 (`first`): adj 2 = 0x3F, 6 = 9, 7 = 0xC, 8 = 100, 9 = 50+r%11,
    10 = 50+r%5 (2 rand()).
  InitToyHostStuff 0x10001540: Host::InitHost(EOpen 0, false, 0); RealFillOnce is the base's
    (empty): the chest starts empty.
  RunClicks 0x10001780 (Host vslot 0, in place of AlpoSprite::RunClicks): the stack empty, not
    grabbed (vslot 0x220), s_UserGrab and s_UserStop empty, a left press (g_ShlGlobals+0x2DA set,
    +0x2DB clear) and the cursor in the "LatchLoc" frame's rect (MoveFrameRect(GetDrawRect,
    LatchLoc, +0x1A), half-open) -> the toggle 0x100018B0 (no s_UserStop, no 0x49C); else
    AlpoSprite::RunClicks (Host::RunClicks over the children first: EOpen >= 1).
  The toggle 0x100018B0: closed -> PushGroup("OpenA"), +0x3667 = 0, countdown 3, sound
    (r>>2)%2 + 2; open -> PushGroup("CloseA"), countdown = GetCommentCount(CloseA) - 2, sound
    (r>>2)%2 (PlaySoundIndex via vslot 0x2A8).
  Host RunUpdate 0x10001560: AlpoSprite::RunUpdate; p = GetHoldPoint (vslot 0x3C); the delta
    +0x3C7C / 80 = p - last when last.x > -10000, else 0; last = p.  Countdown > 0 and reaching 0:
    -1, then EOpen: closed -> 2 (open, +0x3667 stays 0: an open chest is not picked up), open ->
    0 and +0x3667 = 1, each after PostMessage(g_DlgGlobals+0x24, 0x85D, 0x84A50000, 0) when a
    dialog window is up.  Then UpdateFilmstripAndRect (vslot 0x1FC).
  FixRects 0x10001C60: GetMoved (vslot 0x23C: +0x3BD0, never cleared here) -> every child's
    draw point moved by the delta (SetDrawPoint).
  GetDropTest 0x10001990 (vslot 0x1A8): open, the dropped sprite's draw rect height < the
    "ContainArea" frame rect's, GetHostSize(0) < 4, its rect's centre (C division) in that rect
    (half-open) and its adj 8 < 100 -> 2 (MoveAlpoInside 0x10001AC0 = Host::MoveAlpoInside), else 0.
  SetUsed 0x10001AA0 (vslot 0x278): closed -> AlpoSprite::SetUsed; open -> nothing.
  Draw 0x10001AE0: AlpoSprite::Draw; open -> each child's DrawStacked (vslot 0x70), then the
    "FrontA" group's first frame at MoveFrameRect(GetDrawRect, FrontA, +0x1A), clipped to it.
"""
from toybeh._toy import Toy
from shell import post_photo
from toybeh._grab import (cursor_in, get_grabbing, move_frame_rect, press_frame, run_clicks, user_grab,
                          user_stopped)
from toybeh._toy_host import ToyHost, beh_of, init_host
from toybeh.White_Pillow import init_adj

ADJ = [(2, 0x3F), (6, 9), (7, 0xC), (8, 100), (9, 50, 11), (10, 50, 5)]
NO_POINT = -10000           # 0xFFFFD8F0

FIXTURES = [
    # the beach toy: the latch clicked (OpenA, open after 3 ticks), a Green Shell carried in and let
    # go over the ContainArea (GetDropTest 2: hosted; EOpen 2 runs no child, so it keeps its
    # GrabbedA frame), drawn under the front; closed (CloseA: not drawn), opened again.  (A gem or
    # doubloon placed by 'place' keeps an empty rect: docs/reverse-engineering/notes/grab.md section 6.)
    {'scene': 'South_Seas_Island', 'name': 'opened, a shell put in, closed, opened', 'ticks': 200, 'seed': 3,
     'choices': {'beachToy': 'Treasure Chest'}, 'place': [['Green Shell', [200, 600]]],
     'mouse': {'20': [['press', 372, 590]], '22': [['release', 372, 590]], '50': [['press', 200, 600]], '54': [['move', 300, 590]], '58': [['move', 362, 590]], '62': [['release', 362, 590]], '90': [['press', 372, 590]], '92': [['release', 372, 590]], '140': [['press', 372, 590]], '142': [['release', 372, 590]]}},
    # a shell put in, the chest closed, picked up closed and carried (FixRects moves the hidden shell by
    # the hold-point delta), dropped, opened at its new place, the shell taken out again
    {'scene': 'South_Seas_Island', 'name': 'a shell put in, carried closed, taken out', 'ticks': 200, 'seed': 3,
     'choices': {'beachToy': 'Treasure Chest'}, 'place': [['Green Shell', [200, 600]]],
     'mouse': {'5': [['press', 372, 590]], '7': [['release', 372, 590]], '25': [['press', 200, 600]],
               '28': [['move', 300, 590]], '31': [['move', 362, 590]], '35': [['release', 362, 590]],
               '45': [['press', 372, 590]], '47': [['release', 372, 590]], '70': [['press', 330, 600]],
               '74': [['move', 400, 600]], '78': [['move', 480, 610]], '82': [['move', 560, 620]],
               '90': [['release', 560, 620]], '130': [['press', 560, 623]], '132': [['release', 560, 623]],
               '155': [['press', 550, 605]], '160': [['move', 640, 600]], '170': [['release', 640, 600]]}},
]


class T(ToyHost):
    EOPEN = 0

    def __init__(self, run, t):
        super().__init__(run, t)
        t['vars'].update({'s3C70': -1, 's3C74': NO_POINT, 's3C78': NO_POINT, 's3C7C': 0, 's3C80': 0,
                          'physical': True, 'f365C': False, 'f365D': False, 'f365E': False,
                          'f3660': False, 'f366A': True, 'f3667': True})
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)               # vslot 0x1A8
        t['move_inside'] = lambda r, q, by: self.host_add(r, t, q)              # Host +0x14

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x10001320."""
        if first:
            init_adj(self, run, t, ADJ)

    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x10001540: Host::InitHost(0, false, 0)."""
        init_host(run, t, 0, lambda mode, refill: self.real_fill_once(run, t, mode, refill))

    def load_toyz(self, run, t):
        """Host::LoadToyz (not overridden): what lay in the chest at the last exit.  Quit with the lid
        open, the closed chest is centred on the open frame's rect, its toys are where they were:
        behind the front when it is opened again.  [ORIG-BUG OB-160]"""
        self.load_hosted(run, t)

    def destroy(self, ob, run, t):
        """At shutdown: ~ToySprite -> Host::~Host's SaveToyz(true)."""
        self.save_hosted(ob, run, t)

    def is_open(self, t):
        """Host +0x10C (EOpen) != 0."""
        return t['vars'].get('eopen', 0) != 0

    def loc(self, t, name):
        """MoveFrameRect(GetDrawRect, GetCommentIndex(name), +0x1A) (0x10001690)."""
        return move_frame_rect(t, t['strip'].comment_index(name))

    # -- clicks ----------------------------------------------------------------------------
    def click(self, run, t):
        """RunClicks 0x10001780."""
        if (t['player'].empty() and get_grabbing(t) is None and user_grab(run) is None
                and not user_stopped(run) and press_frame(run) and cursor_in(run, self.loc(t, 'LatchLoc'))):
            self.toggle(run, t)
            return
        eo = t['vars'].get('eopen', 0)
        if eo >= 1:                                      # Host::RunClicks 0x0053D0E0: EOpen >= 1
            for q in reversed(list(self.hosted(t))):
                if q is None:
                    continue
                b = beh_of(run, q)
                if b is not None and hasattr(b, 'click'):
                    b.click(run, q)
                if t['vars'].get('eopen', 0) == 1:
                    break
        run_clicks(run, self, t)

    def toggle(self, run, t):
        """0x100018B0."""
        v, p = t['vars'], t['player']
        if not self.is_open(t):
            p.push_group('OpenA')
            v['f3667'] = False
            v['s3C70'] = 3
            run.sound(t, (run.rand() >> 2) % 2 + 2, 0, 100, 0, 0)
        else:
            p.push_group('CloseA')
            st = t['strip']
            v['s3C70'] = st.comment_count(st.comment_index('CloseA')) - 2
            run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0)

    # -- per tick --------------------------------------------------------------------------
    def update(self, run, t):
        """Host RunUpdate 0x10001560."""
        from toybeh.Flowers import hold_point
        v = t['vars']
        self.alpo_run_update(run, t)
        x, y = hold_point(run, t)                        # vslot 0x3C
        if v['s3C74'] > NO_POINT:
            v['s3C7C'], v['s3C80'] = x - v['s3C74'], y - v['s3C78']
        else:
            v['s3C7C'] = v['s3C80'] = 0
        v['s3C74'], v['s3C78'] = x, y
        if v['s3C70'] > 0:
            v['s3C70'] -= 1
            if v['s3C70'] == 0:
                v['s3C70'] = -1
                post_photo(run)                     # PostMessage(g_DlgGlobals+0x24, 0x85D, 0x84A50000, 0)
                if not self.is_open(t):
                    v['eopen'] = 2
                else:
                    v['eopen'] = 0
                    v['f3667'] = True
        run.update_filmstrip_and_rect(t)                 # vslot 0x1FC

    def fix_rects(self, run, t, flag):
        """FixRects 0x10001C60."""
        from scenebeh._engine import get_draw_point, set_draw_point
        v = t['vars']
        if not v.get('moved'):                           # GetMoved (vslot 0x23C)
            return
        for q in [q for q in self.hosted(t) if q is not None]:
            x, y = get_draw_point(q)
            set_draw_point(q, x + v['s3C7C'], y + v['s3C80'])

    # -- what other sprites call -----------------------------------------------------------
    def get_drop_test(self, run, t, d):
        """GetDropTest 0x10001990."""
        r = d['rect']
        c = self.loc(t, 'ContainArea')
        if not self.is_open(t) or not r[3] - r[1] < c[3] - c[1]:
            return 0
        if len([q for q in self.hosted(t) if q is not None]) >= 4:   # Host::GetHostSize(0)
            return 0
        from scenebeh._engine import cdiv
        x, y = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        if not (c[0] <= x < c[2] and c[1] <= y < c[3]):
            return 0
        b = beh_of(run, d)
        return 2 if b is not None and b.get_adj(d, 8) < 100 else 0      # GetAdjValue (vslot 0x18C)

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001AA0."""
        if not self.is_open(t):
            Toy.set_used(self, run, t, who)

    def draw_items(self, run, t):
        """Draw 0x10001AE0."""
        st, r = t['strip'], t['rect']
        out = [(st, t['frame'], r[0], r[1])]
        if not self.is_open(t):
            return out
        for q in self.hosted(t):
            if q is not None:
                out += self.draw_stacked(run, q)
        f = st.comment_index('FrontA')
        fr = self.loc(t, 'FrontA')
        out.append((st, f, fr[0], fr[1], True))
        return out
