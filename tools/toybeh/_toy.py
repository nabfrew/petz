"""ToySprite: what the exe does for a toy placed in a playscene (mirror: faithful/toybeh/_toy.js).

A toy is a DLL (`Toyz/<name>.toy`) whose class derives from ToySprite (vtable 0x005A3388 for the
XSound/Host-relative slots the DLLs patch; the main vtable's slots are quoted here).  Its
per-DLL code lives in tools/toybeh/<Name_With_Underscores>.py as `class T(Toy)` overriding the
methods of the vslots the DLL overrides (`tools/dllvtbl.py "game/catz4/Toyz/<name>.toy" --find
0x005A3388 188 --host` lists them).  A toy without a module runs these exe defaults.

Creation (`Host::InitFillToyz` 0x0053CF80 and the Area DLLs' own DLLNew + InitToy):
  ctor (AlpoSprite 0x00520110: adj[] = -1, physics state 1, +0x3669 physical = 1, ...)
  InitToy(first, host) 0x00567BA0:
    InitAlpoSprite (vslot 0x1F8) 0x00520FA0: SetAdjValue(0, 6)        adj[0] = EType 6 (toy)
    +0x3B70 z = 0, +0x3B7C re-sort = 1
    InitToyResources (vslot 0x2E4) 0x00567C10: <base>.flm (+0x3C2C), <base>_Away.flm (+0x3C68),
        base = STRING 1002; current frame +0x1A = 0
    InitToyExtraCode(first, host) (vslot 0x2E8) 0x00567AC0: empty; DLLs set adj values here,
        drawing rand() when `first` (a toy restored by Host::LoadToyz gets first = false)
    Oberon::AddAlpo 0x0054A3D0 (into the Crib host; AddInHostExtraCode does nothing in an
        Area), InitToyHostStuff (vslot 0x2EC, empty), FixRects(0) (vslot 0x1B0, empty)
  SetDrawPoint(at) (vslot 0x38) 0x00522220: the zero-size rect centred on the point
  MoveAlpoInside / MoveAlpoToHere: out of the Crib (Host::RemAlpo -> RemInHostExtraCode: Reset,
  PushGroup("RestingA")), appended to the area's list.  The first tick's UpdateFilmstripAndRect
  then takes RestingA's first frame: the rect becomes its bounds, centred on the draw point.

Each tick: ToySprite::RunUpdate 0x00567DE0 = AlpoSprite::RunUpdate 0x005217F0 (grabbed by the
cursor: RunUpdateGrabbed; else physical and in an Area: DoPhysics 0x005235E0 -> area vslot 0xAC
-> DoDefaultPhysics(false), tools/toyphys.py) then UpdateFilmstripAndRect (vslot 0x1FC).
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if HERE not in sys.path:
    sys.path.append(HERE)
import x87
import toyphys as TP  # noqa: E402
from toybeh import _foley as F  # noqa: E402

E_TYPE_TOY = 6


class Toy:
    """ToySprite defaults.  `run` is the SceneRun, `t` the toy's sprite dict."""

    HOLD_MAGIC = (128, 90)      # GetHoldMagic (vslot 0x208) AlpoSprite 0x00520A00
    # the grab cursor +0x366C (XCursor type): AlpoSprite ctor 0x00520308 = 4; 5 from the ctors of
    # Sprite_Ball 0x0056FA75, Balloon 0x00570BC4, Bowl 0x005716F2, Bttl 0x00572553, Chew 0x005728A5,
    # Cloc 0x00572B88, Danc 0x00576305, Hoop 0x0057978B, HotC 0x00579B30, Milk 0x0057A655, PCan
    # 0x0057B286, Pict 0x0057C2B8, Post 0x0057D6E2, SBox 0x0057F816, Shel 0x0057FEF5, Spra
    # 0x0058096C, Stol 0x0058121C, TBox 0x00581CA6 (Crpt 0x005752CE and Seed 0x0057EDEE: 4;
    # Sprite_Seed::SetLive 0x0057F55A: 5) and of the DLL classes Auto-Rolling Ball 0x100011EA,
    # Carrot Seeds 0x1000167A, Coal Bag 0x10001BD1, Confetti Ball 0x10001232, Fish Food 0x100011F8,
    # Flea Circus 0x100011EE, Genie Lamp 0x10001203, Goldfish Bowl 0x10002389, Marble Vase
    # 0x100011F3, Medicine Bottle 0x100011F4, Music Box 0x10001214, Snake Basket 0x10001213,
    # Snowballz 0x100011E0, the Xmas Light / Ornament Box 0x100011DC / 0x100011DB, Xmas Tree
    # 0x1000120B (Flute 0x100011F5: 4).  SetGrabCurs 0x00520720 (vslot 0x184) has no caller found.
    GRAB_CURS = 4

    def __init__(self, run, t):
        self.run, self.t = run, t

    # -- creation --------------------------------------------------------------------------
    def init_resources(self, run, t):
        """InitToyResources (vslot 0x2E4) 0x00567C10: the strips are loaded by SceneRun.make_toy;
        DLL overrides that load extra strips (e.g. Confetti Ball's _Explode) say so here."""

    def init_extra(self, run, t, first):
        """InitToyExtraCode (vslot 0x2E8) 0x00567AC0: empty in the exe."""

    def init_host_stuff(self, run, t):
        """InitToyHostStuff (vslot 0x2EC) 0x00567AD0: empty in the exe."""

    # -- hosts -----------------------------------------------------------------------------
    def add_in_host_extra(self, run, t, host_open):
        """AddInHostExtraCode(host) (vslot 0x200) ToySprite 0x005680E0: AlpoSprite's 0x00522070
        (+0x3C50 set and the host g_Case: PushEventToAllPetz(1, this, +0x3C50, 0)), then with a main
        strip, +0x3666 set and adj[4] == adj[5] == -1: UpdateFilmstripAndRect unless the host's
        EOpen (+0x10C) is 3 (every Area is)."""
        who = t['vars'].get('f3C50')
        if who is not None and t['vars'].get('add_host') == 'case':
            run.event(t, 'petEventFrom', 1, who)
        if t['player'] is None or not t['vars'].get('f3666', True):
            return
        if self.get_adj(t, 4) == -1 and self.get_adj(t, 5) == -1 and host_open != 3:
            run.update_filmstrip_and_rect(t)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode(host, grabbed, resting) (vslot 0x204) ToySprite 0x00568140
        (Host::RemAlpo passes NULL, NULL): AlpoSprite's 0x005220B0 (+0x3C40 set and the host
        g_Case: PushEventToAllPetz(0, this, +0x3C40, 0)), then with a main strip, +0x3666 set (ctor
        1) and adj[4] == adj[5] == -1: Reset(false) and, when GetGrabbing (vslot 0x220) is set and
        is the cursor or +0x3320 (a pet holds it: tools/goalexec.py _hold) is set, PushGroup(grabbed
        or "GrabbedA") and, the cursor, RunUpdateGrabbed (vslot 0x1A4, call 0x00568203), else
        PushGroup(resting or "RestingA").  AttachSprite's MoveAlpoToHost takes it out of the area
        grabbed by the pet (GrabbedA when it is held at a ball), DetachSprites' MoveAlpoToHere out
        of the pet's Host let go (RestingA)."""
        p = t['player']
        g = t['vars'].get('s3C40')
        if g is not None and t['vars'].get('rem_host') == 'case':
            run.event(t, 'petEventFrom', 0, g)
        if p is None or not t['vars'].get('f3666', True):
            return
        if self.get_adj(t, 4) != -1 or self.get_adj(t, 5) != -1:
            return
        p.reset(False)
        if g is not None and (g == 'cursor' or t['vars'].get('s3320') is not None):
            p.push_group(grabbed or 'GrabbedA')
            if g == 'cursor' and hasattr(self, 'run_update_grabbed'):
                self.run_update_grabbed(run, t)
        else:
            p.push_group(resting or 'RestingA')

    def fix_rects(self, run, t, flag):
        """FixRects (vslot 0x1B0) AlpoSprite 0x00520780: empty."""

    # -- per tick --------------------------------------------------------------------------
    def update(self, run, t):
        """Host RunUpdate slot -> ToySprite::RunUpdate 0x00567DE0."""
        self.alpo_run_update(run, t)
        run.update_filmstrip_and_rect(t)

    def alpo_run_update(self, run, t):
        """AlpoSprite::RunUpdate 0x005217F0 (Host::RunUpdate of its own children first: a toy
        hosts none here): grabbed by the cursor (+0x3C40) -> RunUpdateGrabbed (vslot 0x1A4,
        toybeh/_grab.py GrabToy); then not grabbed (re-read), GetPhysical and an Area host ->
        DoPhysics (a toy a pet holds: grabbed, and its host is the pet: neither)."""
        v = t['vars']
        if v.get('s3C40') == 'cursor':
            self.run_update_grabbed(run, t)
        if v.get('s3C40') is None and self.get_physical(run, t) and run.in_area(t):
            self.do_physics(run, t)


    def get_physical(self, run, t):
        """GetPhysical (vslot 0x170) 0x005206D0: +0x3669, ctor 1."""
        return t['vars'].get('physical', True)

    def do_physics(self, run, t):
        """DoPhysics (vslot 0x2C0) 0x005235E0: the current area's vslot 0xAC; Area and
        DownloadArea (every playscene) -> DoDefaultPhysics(false) (vslot 0x2C4), the areas of the exe
        -> Do2DPhysics (0x2C8)."""
        if TP.area_2d(run):
            TP.do_2d_physics(t, run.toy_services(self))
        else:
            self.do_default_physics(run, t, False)

    def do_default_physics(self, run, t, param):
        TP.do_default_physics(t, run.toy_services(self), param)

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound (vslot 0x2AC) AlpoSprite 0x00522EC0 (toybeh/_foley.py)."""
        F.play_foley_sound(run, t, kind, flavor)

    def surface_contact_sound(self, run, t):
        """PlaySurfaceContactSound (vslot 0x2B0) AlpoSprite 0x00523500."""
        F.play_surface_contact_sound(run, t)

    # A DLL Draw override (Host-relative or main vtable slot) is modelled as a method
    #   draw_items(self, run, t) -> [(strip, frame, x, y), ...]
    # blitted in order instead of AlpoSprite::Draw 0x00526550 (frame +0x1A at the rect's top-left);
    # define it only in toys that override Draw.

    # -- what other sprites call on a toy -------------------------------------------------
    def set_velocity(self, t, x, y):
        """AlpoSprite::SetVelocity 0x00522B70 (vslot 0x29C) (XTPoint<int>): +0x3BD8 speed =
        sqrt(x*x + y*y) (x87), +0x3BE0 heading = atan2(y, x) (fpatan; y goes through a float,
        exact for these ints; (0, 0) -> 0.0f [0x00598318]), the +0x3BE8 / +0x3BF0 remainders 0."""
        v = t['vars']
        v['s3BD8'] = math.sqrt(float(x * x + y * y))
        v['s3BE0'] = 0.0 if x == 0 and y == 0 else x87.atan2(float(y), float(x))
        v['s3BE8'] = 0.0
        v['s3BF0'] = 0.0

    def set_used(self, run, t, who=None):
        """AlpoSprite::SetUsed(who) 0x00522A70 (vslot 0x278).  A main strip with a "UsedA" group:
        its stack empty (+0x90 <= +0x98) -> PushGroup("UsedA"), PushGroup("RestingA"); then
        PlayFoleySound(1, -1).  Else SetGrabbing(NULL, who) (vslot 0x224, 0x00522860: a
        toy in the user's hand leaves it, s_UserGrab = NULL), then +0x3BD8 (the speed) >= 30.0 (0x0059C4D0) -> PlayFoleySound(1, -1)."""
        p = t.get('player')
        if p is not None and t['strip'] is not None and t['strip'].comment_index('UsedA') >= 0:
            if p.empty():
                p.push_group('UsedA')
                p.push_group('RestingA')
            self.foley(run, t, 1, -1)
            return
        v = t['vars']
        _grab.set_grabbing(run, t, None, who)
        if not v['s3BD8'] < 30.0:
            self.foley(run, t, 1, -1)

    def set_should_i_be_deleted(self, run, t):
        """AlpoSprite::SetShouldIBeDeleted(1) 0x00522760 (vslot 0x6C): in an area (+0x3B6C) ->
        Oberon::MoveAlpoToHost(this, the Crib); +0x1C8 = 1 (the game frees it later)."""
        t['vars']['delete'] = True
        run.event(t, 'delete')
        run.move_to_crib(t)

    def get_grab_curs(self, t):
        """GetGrabCurs (vslot 0x180) 0x00520710: +0x366C (GRAB_CURS; vars['grab_curs'] once set)."""
        return t['vars'].get('grab_curs', type(self).GRAB_CURS)

    # -- helpers the DLL code uses ---------------------------------------------------------
    def set_adj(self, t, i, v):
        """SetAdjValue (vslot 0x190) 0x00520740: adj[i] = v (+0x3AC8)."""
        t['vars']['adj'][i] = v

    def get_adj(self, t, i):
        """GetAdjValue (vslot 0x18C) 0x00520730."""
        return t['vars']['adj'][i]


class ToyServices(TP.SceneServices):
    """The physics' view of the scene for one toy: horizon / bounciness from the scene's surface
    map, the area's sprites, the toy's own vslots (PlayFoleySound, SetDrawRect)."""

    def __init__(self, run, beh):
        super().__init__(run.surface, rng=run.rng, playpen=run.playpen)
        self.run, self.beh = run, beh
        self.others = run.area
        self.user_grab = run.vars.get('sUserGrab')   # AlpoSprite::s_UserGrab target
        self.ledge_list = run.ledges                 # area vslot 0x50 GetLedgeList
        case = getattr(run, 'case', None) or getattr(getattr(run, 'session', None), 'case', None)
        self.case = case.s if case is not None else None    # g_Case 0x00643E2C: a toy can lie on it
        ses = getattr(run, 'session', None)          # +0x385 "Want Banner Help": the tips bar's rows off
        self.taskbar = bool(ses is not None and ses.shl.f385)   # the playpen (tools/banner.py)
        ch = getattr(run, 'chist', None)            # g_ShlGlobals+0x2F8.. (SceneRun.prepare_draw_frame)
        if ch is not None:
            self.mouse = (ch[0][0], ch[0][1], ch[1][0], ch[1][1])      # +0x2F8/+0x2FC/+0x300/+0x304
            self.mouse2 = (ch[2][0], ch[2][1], ch[3][0], ch[3][1])     # +0x308/+0x30C/+0x310/+0x314

    def speed(self, q):
        """GetSpeed (vslot 0x280): a flower's 0x100012C0 and a bubble's 0x10001240 are 1.0, the Red Toy Car's
        0x100012B0 10.0, so nothing comes to lie on them."""
        b = self.run.beh.get(q.get('id'))
        return b.get_speed(self.run, q) if hasattr(b, 'get_speed') else super().speed(q)

    def ledge_rect(self, lid):
        """A deleted ledge +0x367C still points at (a stool's, put away: tools/ledges.py
        delete_ledge): PORT, the freed Ledge read as the rect it last had."""
        return list(self.run.vars.get('deadLedges', {}).get(lid, [0, 0, 0, 0]))

    def foley(self, p, a, b):
        self.beh.foley(self.run, p, a, b)

    def dropped(self, p):
        """GetDropped (vslot 0x1D8) 0x00520800: not grabbed (+0x3C40) and grabbed last frame
        (+0x3C50, set by AlpoSprite::RunClicks: toybeh/_grab.py)."""
        v = p['vars']
        return (v.get('s3C40') is None and v.get('f3C50') is not None) or bool(v.get('dropped', False))

    def set_draw_rect(self, p, r):
        """SetDrawRect (vslot 0x2C) AlpoSprite 0x005221C0, ClipToPlaypen included."""
        F.set_draw_rect(self.run, p, r)


def new_toy_vars():
    """AlpoSprite ctor 0x00520110 fields + InitAlpoSprite's adj[0] = 6."""
    v = TP.init_vars({})
    v['adj'][0] = E_TYPE_TOY
    v['physical'] = True
    v['moved'] = True                                # +0x3BD0 (ctor 0x005204C2)
    return v


from toybeh import _grab  # noqa: E402,F401  installs AlpoSprite::RunClicks & co. on Toy (GRAB_METHODS)
