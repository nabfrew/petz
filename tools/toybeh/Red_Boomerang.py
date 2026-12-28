"""Red Boomerang (Dogz CD only: game/dogz4/Toyz/Red Boomerang.toy, TOSS_B1; mirror:
faithful/toybeh/Red_Boomerang.js).  The Dogz case shelf's slot 6 (tools/caseshelf.py, product 1).

A plain ToySprite (ctor 0x10001120 calls ToySprite::ToySprite 0x005679D0; DLL vtable 0x100034C0,
Host vtable 0x1000348C).  DLL overrides (`tools/dllvtbl.py "game/dogz4/Toyz/Red Boomerang.toy"
--find 0x005A3388 188 --host`): the dtor 0x10001220, RunClicksGrabbed 0x10001750 (vslot 0x19C),
RunClicksDropped 0x10001780 (0x1A0), SetUsed 0x10001940 (0x278), PlayFoleySound 0x10001A10
(0x2AC), InitToyExtraCode 0x100012F0 (0x2E8), Host RunUpdate 0x10001400.

Its own fields: +0x3C70 the passes left (int), +0x3C78 the heading it was thrown at (double),
+0x3C80 the turn per tick (double), +0x3C88 coming down (byte).

A throw (RunClicksDropped with speed >= 30.0) takes it off the physics (SetClipable(0),
SetPhysical(0)) and RunUpdate flies it: the heading turns by +0x3C80 a tick (wrapped into
[-PI, PI]), SmoothPolarOffset(speed, heading); each time the heading is about to cross the throw
heading a pass is used up (sound 5 while some are left, else it comes down) and the pets hear
event 5.  With its frame stack empty it plays UsedB again (foley 7) or, coming down, DroppedA +
RestingA, back on the physics at speed 30.0 (foley 1).  Off the screen rect (g_ShlGlobals+0x2AC..
= run.playpen, petsprite's env.screen) by more than 100 it comes back in at the other side.
The constants: PI 0x100051E8 and TWO_PI 0x100051F8 (static init 0x10001010 / 0x10001050 from
0x10003420 / 0x10003430), 0x10003440 = 20.0, 0x100037C0 = 10.0, 0x10003438 = 30.0, 0x100037C8 =
0.01, 0x100037D0 = -1.0, 0x100037D8 = 1.0.

rand() draws: InitToyExtraCode(first) 7; a throw 1 (the turn's sign); PlayFoleySound kinds 0, 5,
6, 7 one each, kind 1 one when the surface under it is 3, the others AlpoSprite's.
"""
import math

from scenebeh._engine import cdiv, cmod, get_draw_point, smooth_polar_offset
from toybeh import _foley as F
from toybeh._grab import GrabToy, distance, toy_run_clicks_dropped, toy_run_clicks_grabbed

FIXTURES = []

PI = math.pi
TWO_PI = 2.0 * math.pi
K_BACK = 20.0 + 10.0          # 0x10003440 + 0x100037C0 (the throw test and the landing speed)
K_FLY = 20.0                  # 0x10003440
K_MOVE = 30.0                 # 0x10003438
K_TURN = 0.01                 # 0x100037C8
WRAP = 100                    # 0x64


def wrap_pi(a):
    """0x10001431..0x100014A7: while a > PI: a -= TWO_PI; while a < -PI: a += TWO_PI."""
    while a > PI:
        a -= TWO_PI
    while a < -PI:
        a += TWO_PI
    return a


def set_draw_point(run, t, x, y):
    """AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38): +0x3BD0 = 1, the grab rect +0x3BB4
    cleared, the rect shifted so its centre (C division) is (x, y), SetDirty(1) (vslot 0x4C),
    ClipToPlaypen (vslot 0x20C)."""
    v = t['vars']
    v['moved'] = True
    v['s3BB4'] = [0, 0, 0, 0]
    cx, cy = get_draw_point(t)
    r = t['rect']
    t['rect'] = [r[0] + x - cx, r[1] + y - cy, r[2] + x - cx, r[3] + y - cy]
    t['xs_dirty'] = t['xs_whole'] = True
    F.clip_to_playpen(run, t)


class T(GrabToy):
    def __init__(self, run, t):
        """ctor 0x10001120 (after ToySprite's): +0x365C/+0x365D/+0x365E/+0x3660/+0x366A = 1,
        +0x3C70 = 0, +0x3C78 = +0x3C80 = 0.0, +0x3C88 = 0."""
        super().__init__(run, t)
        t['vars'].update({'f365C': True, 'f365D': True, 'f365E': True, 'f3660': True, 'f366A': True,
                          's3C70': 0, 's3C78': 0.0, 's3C80': 0.0, 's3C88': False})

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012F0: only when `first`; 7 rand() draws."""
        if not first:
            return
        r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
        self.set_adj(t, 2, 0x22)
        self.set_adj(t, 6, 2)
        self.set_adj(t, 7, 0xC)
        self.set_adj(t, 8, r(11) + 40)
        self.set_adj(t, 9, r(11) + 75)
        self.set_adj(t, 10, r(5) + 18)
        self.set_adj(t, 0x13, r(11) + 55)
        self.set_adj(t, 0x19, r(11) + 20)
        self.set_adj(t, 0x1A, r(11) + 35)
        self.set_adj(t, 0x22, r(11) + 90)

    def set_clipable(self, t, on):
        """SetClipable (vslot 0x164) AlpoSprite 0x005206A0: +0x3665."""
        t['vars']['clipable'] = bool(on)

    def set_physical(self, t, on):
        """SetPhysical (vslot 0x174) AlpoSprite 0x005206E0: +0x3669."""
        t['vars']['physical'] = bool(on)

    # -- per tick --------------------------------------------------------------------------
    def update(self, run, t):
        """Host RunUpdate 0x10001400: AlpoSprite::RunUpdate; GetPhysical (vslot 0x170) -> only
        UpdateFilmstripAndRect.  Else the flight:
          heading = wrap(heading + turn); SmoothPolarOffset(speed, heading) (vslot 0x2CC);
          (h <= start and h + turn > start) or (h >= start and h + turn < start) (the x87 tests at
            0x100014CF..0x10001525, transcribed as they branch) -> passes = max(passes - 1, 0);
            some left -> coming down = 0, PlayFoleySound(5, -1); none -> coming down = 1;
            PushEventToAllPetz(5, this, g_CursorSprite, 0);
          the main strip's frame stack empty (+0x90 <= +0x98): coming down -> PushGroup("DroppedA"),
            PushGroup("RestingA"), SetClipable(1), SetPhysical(1), speed = 30.0, PlayFoleySound(1,
            -1); else PushGroup("UsedB"), PlayFoleySound(7, -1);
          not coming down: the draw rect (vslot 0x28) overlapping the screen rect g_ShlGlobals+0x2AC
            (left < R, top < B, right > L, bottom > T) -> nothing; else from the draw point
            (vslot 0x34): left > R + 100 -> x = L - (w / 2); right < L - 100 -> x = R + w / 2;
            top > B + 100 -> y = T - h / 2; bottom < T - 100 -> y = B + h / 2 (C division),
            SetDrawPoint(x, y) (vslot 0x38; also when nothing changed).
        Then UpdateFilmstripAndRect (vslot 0x1FC)."""
        self.alpo_run_update(run, t)
        if not self.get_physical(run, t):
            self.fly(run, t)
        run.update_filmstrip_and_rect(t)

    def fly(self, run, t):
        """0x10001431..0x10001739 (see update)."""
        v = t['vars']
        v['s3BE0'] = wrap_pi(v['s3C80'] + v['s3BE0'])
        smooth_polar_offset(t, v['s3BD8'], v['s3BE0'])           # vslot 0x2CC
        h, s, k = v['s3BE0'], v['s3C78'], v['s3C80']
        cross = False
        if not h > s and k + h > s:
            cross = True
        elif not h < s and k + h < s:
            cross = True
        if cross:
            n = max(v['s3C70'] - 1, 0)
            v['s3C70'] = n
            if n:
                v['s3C88'] = False
                self.foley(run, t, 5, -1)
            else:
                v['s3C88'] = True
            run.event(t, 'petEventFrom', 5, 'cursor')            # PushEventToAllPetz(5, this, g_CursorSprite, 0)
        p = t.get('player')
        if p is not None and p.empty():
            if v['s3C88']:
                p.push_group('DroppedA')
                p.push_group('RestingA')
                self.set_clipable(t, 1)
                self.set_physical(t, 1)
                v['s3BD8'] = K_BACK
                self.foley(run, t, 1, -1)
            else:
                p.push_group('UsedB')
                self.foley(run, t, 7, -1)
        r = list(t['rect'])                                      # GetDrawRect (vslot 0x28)
        x, y = get_draw_point(t)                                 # GetDrawPoint (vslot 0x34)
        if v['s3C88']:
            return
        L, T_, R, B = run.playpen                                # g_ShlGlobals+0x2AC..+0x2B8
        if r[0] < R and r[1] < B and r[2] > L and r[3] > T_:
            return
        if r[0] > R + WRAP:
            x = L - cdiv(r[2] - r[0], 2)
        if r[2] < L - WRAP:
            x = cdiv(r[2] - r[0], 2) + R
        if r[1] > B + WRAP:
            y = T_ - cdiv(r[3] - r[1], 2)
        if r[3] < T_ - WRAP:
            y = cdiv(r[3] - r[1], 2) + B
        set_draw_point(run, t, x, y)

    # -- the cursor ------------------------------------------------------------------------
    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x10001750: ToySprite::RunClicksGrabbed(group), SetClipable(1),
        SetPhysical(1)."""
        toy_run_clicks_grabbed(run, self, t, group)
        self.set_clipable(t, 1)
        self.set_physical(t, 1)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x10001780: speed +0x3BD8 < 30.0 (20.0 + 10.0) -> ToySprite::
        RunClicksDropped(dropped, resting), SetClipable(1), SetPhysical(1).  Else the throw:
        SetClipable(0), SetPhysical(0); d = sqrt((+0x300 - +0x2F8)^2 + (+0x304 - +0x2FC)^2) (the
        cursor's move this frame) - 30.0, m = min(_ftol(d) / 25, 7) + 1 (C division), passes =
        min(m, 4); the throw heading +0x3C78 = +0x3BE0; turn = (12 - m) x (rand() % 2 ? 1.0 :
        -1.0) x 0.01 [1 draw]; coming down = 0; speed = m + 20.0 (m unclamped: edi); Reset(0),
        PushGroup("UsedB"), PlayFoleySound(6, -1), PushEventToAllPetz(5, this, +0x3C50, 0)."""
        v = t['vars']
        if not K_BACK <= v['s3BD8']:
            toy_run_clicks_dropped(run, self, t, dropped, resting)
            self.set_clipable(t, 1)
            self.set_physical(t, 1)
            return
        self.set_clipable(t, 0)
        self.set_physical(t, 0)
        d = distance(run) - K_MOVE
        m = min(cdiv(int(d), 25), 7) + 1                         # _ftol 0x10001D78: toward zero
        v['s3C78'] = v['s3BE0']
        v['s3C70'] = min(m, 4)
        sign = 1.0 if cmod(run.rand() >> 2, 2) else -1.0
        v['s3C88'] = False
        v['s3C80'] = float(12 - m) * sign * K_TURN               # m, not the clamped passes (edi)
        v['s3BD8'] = float(m) + K_FLY
        p = t.get('player')
        if p is not None:
            p.reset(False)                                       # Filmstrip::Reset(0)
            p.push_group('UsedB')
        self.foley(run, t, 6, -1)
        run.event(t, 'petEventFrom', 5, v.get('f3C50'))

    def set_used(self, run, t, who=None):
        """SetUsed 0x10001940 (vslot 0x278; not AlpoSprite's): GetPhysical -> the frame stack
        empty -> PushGroup("DroppedA"), PushGroup("RestingA"); PlayFoleySound(1, -1) either way.
        Not physical (flying) -> Reset(0), PushGroup("DroppedA"), PushGroup("RestingA"),
        SetClipable(1), SetPhysical(1), speed = 30.0, PlayFoleySound(1, -1)."""
        p = t.get('player')
        if self.get_physical(run, t):
            if p is not None and p.empty():
                p.push_group('DroppedA')
                p.push_group('RestingA')
            self.foley(run, t, 1, -1)
            return
        if p is not None:
            p.reset(False)
            p.push_group('DroppedA')
            p.push_group('RestingA')
        self.set_clipable(t, 1)
        self.set_physical(t, 1)
        t['vars']['s3BD8'] = K_BACK
        self.foley(run, t, 1, -1)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001A10 (jump table 0x10001B88): kind 0 -> own sound rand() % 2;
        1 -> PlaySurfaceContactSound (vslot 0x2B0), then the area's GetSurfaceAdjAt(GetDrawPoint())
        (g_Oberon+0x10 vslot 0x68) == 3 -> own sound rand() % 4 + 2; 5 -> 0xC + rand() % 2;
        6 -> 6 + rand() % 2; 7 -> 8 + rand() % 2; 2, 3, 4 and > 7 -> AlpoSprite::PlayFoleySound.
        Each own sound is PlaySoundIndex(i, 0, 100, 0, 0) (vslot 0x2A8)."""
        r = lambda n: cmod(run.rand() >> 2, n)  # noqa: E731
        if kind == 0:
            F.play_sound_index(run, t, r(2))
        elif kind == 1:
            F.play_surface_contact_sound(run, t)
            x, y = get_draw_point(t)
            if F.surface_adj_at(run, x, y) == 3:
                F.play_sound_index(run, t, r(4) + 2)
        elif kind == 5:
            F.play_sound_index(run, t, r(2) + 0xC)
        elif kind == 6:
            F.play_sound_index(run, t, r(2) + 6)
        elif kind == 7:
            F.play_sound_index(run, t, r(2) + 8)
        else:
            F.play_foley_sound(run, t, kind, flavor)
