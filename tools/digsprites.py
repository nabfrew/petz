#!/usr/bin/env python3
"""Sprite_Hole and Sprite_Dirt, the two sprites a digging dog makes (mirror: faithful/digsprites.js).

Made by the playscene (DownloadArea; every Area DLL inherits the slots), from the brain's dig
plan (tools/goalmisc.py PlanDig) and StateMetascript's cues 10 / 11 (tools/petbrain.py):

  area vslot 0x124 DownloadArea::GetHoleTypeName 0x00529390(pt, buf)  GetSurfaceAt(pt) (vslot 0x64):
      1 -> "D1" (0x0062C9F0), 2 -> "G1" (0x0062C9EC), 11 -> "S1" (0x0062C9E4), else false
  area vslot 0x84  DownloadArea::MakeHoleHere 0x00529400(pt)   no hole type -> NULL; else new
      Sprite_Hole(1) (ctor 0x00578CA0: ToySprite ctor, bytes +0x3667 = +0x3669 = 0: not
      physical), InitHole(GetNewSessionID(0x7D0), pt, type) 0x00578E60, then
      Oberon::MoveAlpoToHost(hole, the area, -1) 0x0054A610
  area vslot 0x88  DownloadArea::MakeDirtHere 0x005294D0(pt)   GetSurfaceAt(pt): 2 -> "Grass"
      (0x0062C9F4), 11 -> "Sand" (0x0062C9FC), else "Dirt" (0x0062CA04); new Sprite_Dirt(1)
      (ctor 0x00577030: ToySprite3D ctor, bytes +0x3665 = +0x3667 = +0x366A = 0: not clipped,
      not physical), InitDirt(GetNewSessionID(0x7D0), pt, name) (vslot 0x338) 0x00577150, then
      MoveAlpoToHost(dirt, the area, -1)

Sprite_Hole (a ToySprite: GetIsToyz true; EType 4, so the toy searches (adj 0 == 6) skip it):
  InitHole(id, pt, type) 0x00578E60: InitAlpoSprite(LoadInfo(id, "Hole"), 4) (vslot 0x1F8);
    +0x3B70 z = -40000, +0x3B7C = 1; "\\Art\\Sprites\\Hole\\Hole_%s.flm" (0x006320F4; the port:
    res/Petz_4_Rez HOLE_<type>) into a new Filmstrip (+0x3C2C); +0x3C80 = GetCommentCount(
    GetCommentIndex("HoleA")) - 6 (26 - 6 = 20 for every type); the strip's +0x1A = 0;
    PushFrame(adj 8 * +0x3C80 / 100) (adj 8 is still -1: frame 0); SetDrawRect(GetBounds(the
    HoleA index)) (vslot 0x2C); SetDrawPoint(pt) (vslot 0x38); adj 2 = 0x10, 6 = 1, 7 = -1,
    9 = 0, 0x19 = 0x3C (adj 8, the depth, stays -1 until the first Dig); PutStuffInShelf (vslot
    0x1D0, 0x005793B0: nothing before InitHost); Oberon::AddAlpo (the Crib); Host::InitHost(1,
    0, 0) 0x0053CC90 (EOpen 1).  No rand().
  RunAlways 0x00579080: AlpoSprite::RunAlways (its children first), then the Host's EOpen
    (+0x10C) = adj 8 >= 80 (with the debug window g_DlgGlobals+0x24 a PostMessage when it
    changes: not modelled).
  RunUpdate = ToySprite::RunUpdate 0x00567DE0: AlpoSprite::RunUpdate (Host::RunUpdate 0x0053D1B0
    runs children for EOpen 3 only: a buried toy's RunUpdate never runs; not physical, so no
    physics) and UpdateFilmstripAndRect -> FixRects(0).
  RunClicks = AlpoSprite::RunClicks 0x00521210: Host::RunClicks 0x0053D0E0 on its children first (EOpen
    1: only the last one's), so the hand can take a toy out of an open hole; nothing more, not grabable.
  Dig(bool) 0x005794D0: adj 8 = min(adj 8 + 3, 100) (dig) or max(adj 8 - 6, 0) (fill);
    PushFrame(adj 8 * +0x3C80 / 100) (C division); -> adj 8 >= 100 (dig) / adj 8 <= 0 (fill).
  Draw 0x00579580: AlpoSprite::Draw (its current frame at the rect) only when adj 8 >= 3.
  FixRects(flag) 0x00579230: +0x3C70..+0x3C7C = GetDrawRect; GetMoved() or flag -> SetMoved(0)
    and every child's SetDrawPoint(the rect's centre); then each child's two SetDirty calls
    (vslots 0x48 / 0x44: the stage only, the children are not drawn: not modelled).
  MoveAlpoInside(sp, arg) 0x005791C0 (Host vslot 0x14; StateDropSprite's cue 3 with +0x4B30 the
    hole, or the cursor's let-go after GetDropTest 2): sp SetDrawPoint(the centre of +0x3C70..),
    SetGrabRect(+0x3C70..) (vslot 0x230, +0x3BB4), Host::MoveAlpoInside 0x0053E1E0 =
    Oberon::MoveAlpoToHost(sp, the hole, -1).
  GetMoreRoom 0x00578D80 (vslot 0x1AC): adj 8 >= 80.
  GetDropTest(d) 0x005790E0 (vslot 0x1A8; the cursor's let-go, toybeh/_grab.py drop_test): d's
    draw point (vslot 0x34) or the cursor (g_ShlGlobals+0x2F8/+0x2FC) in +0x3C70.. (half-open)
    -> d's GetHoleable (vslot 0x14C, +0x365E) and GetMoreRoom -> 2 (MoveAlpoInside); else the
    hole's host (+0x3B68) an Area (__RTDynamicCast) -> 1; else 0.  No rand().

Sprite_Dirt (a ToySprite3D: EType 6, so it IS one of the toys GetAllToys / the Find*Toy
searches see):
  InitDirt(id, pt, name) 0x00577150: InitAlpoSprite(LoadInfo(0x7D0, "Dirt"), 6) (the id argument
    is not used); +0x3B70 = -40000, +0x3B7C = 1; SetDrawPoint(pt); InitToyLnzAndScp(name,
    0x3CBC, "Dirt") (vslot 0x31C, ToySprite3D 0x005686A0: GRASS / SAND / DIRT.lnz + .scp:
    the LNZ seed draw, the clock reseed, 151 rand(), tools/toyballz.py); adj 2 = 0xD, 6 = 9, 7 = 0xF,
    8 = 0x3C, 9 = 0x3C, 0xA = 100; Oberon::AddAlpo.
  RunUpdate 0x00577230: bytes +0x384, +0x214, +0x2CC = 0, ScriptSprite::PopScript (its own
    script: DIRT.scp action 0 = frames 0..21, action 1 = 22..34).
  DoDirtDigsAnimation(pt, angle) 0x00577250: GetNumFramesRemainingInCurAction (vslot 0x98) == 0
    -> SetDrawPoint(pt), the rotation fudger (+0x1E0) SetFudgerNow(angle), PushStoredAction(0,
    -1, 0) (vslot 0xAC).
  DoDirtFillAnimation(pt, angle) 0x005772A0: ResetStack(2, 5) (vslot 0x84), SetDrawPoint(pt),
    SetFudgerNow(angle), PushStoredAction(1, -1, 0).

The dirt is a ballz sprite: its Linez, XBallz, script stack (DIRT / GRASS / SAND .lnz, .scp,
.bhd / .bdt in Petz 4 Rez), fudgers and drawing are tools/toyballz.py's (the pets' machinery), so
its rect is the ballz frame's and GetNumFramesRemainingInCurAction is the VM's.
PORT: the debug-window PostMessage is not modelled; GetNewSessionID is taken as 0x7D0 (no pet in
the port uses that id).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)
import scene as S  # noqa: E402
from toybeh import _foley as F  # noqa: E402
import fudger as FG  # noqa: E402
from toybeh._toy import Toy  # noqa: E402
from toybeh._toy_host import ToyHost  # noqa: E402
from toybeh._toy_sprite3d import ToySprite3D  # noqa: E402
from scenebeh._engine import alpo_run_always

REZ = os.path.join(S.ROOT, 'res', 'Petz_4_Rez')
ID_DIG = 0x7D0                      # GetNewSessionID(0x7D0) 0x00526690 / InitDirt's LoadInfo id
HOLE_TYPES = {1: 'D1', 2: 'G1', 11: 'S1'}            # GetHoleTypeName 0x00529390
DIRT_NAMES = {2: 'Grass', 11: 'Sand'}                # MakeDirtHere 0x005294D0, else "Dirt"
E_TYPE_HOLE = 4
E_TYPE_DIRT = 6
Z_DIG = -40000                      # +0x3B70 (InitHole / InitDirt)
HOLE_ADJ = ((2, 0x10), (6, 1), (7, -1), (9, 0), (0x19, 0x3C))
DIRT_ADJ = ((2, 0xD), (6, 9), (7, 0xF), (8, 0x3C), (9, 0x3C), (0xA, 100))


def cdiv(a, b):
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def get_hole_type_name(run, x, y):
    """DownloadArea::GetHoleTypeName 0x00529390 (area vslot 0x124) -> "D1" / "G1" / "S1" or None."""
    if getattr(run, 'user', None) is not None:       # Area_Editor's 0x1000E3C0
        return run.user.hole_type(x, y)
    return HOLE_TYPES.get(F.surface_at(run, x, y))


def hole_strip(run, kind):
    """Hole_<kind>.flm (Petz 4 Rez HOLE_<kind>), loaded once per run (Filmstrip::LoadFilmstrip)."""
    key = 'Rez/HOLE_' + kind
    if key not in run.strips:
        run.strips[key] = S.Strip(REZ, 'HOLE_' + kind)
    return run.strips[key]


def _new_sprite(run, kind, strip, beh_cls):
    """The sprite dict of a new Sprite_Hole / Sprite_Dirt (the AlpoSprite ctor's fields, as
    SceneRun.dll_new makes a toy's) with its behaviour object."""
    from toybeh._toy import new_toy_vars
    # PORT (ids only): the number made so far in this run (a freed one leaves run.beh: its id is
    # not reused)
    made = run.__dict__.setdefault('dig_made', {})
    n = made.get(kind, 0)
    made[kind] = n + 1
    t = {'id': '%s:%d' % (kind.lower(), n), 'toy': kind, 'strip': strip, 'away': None, 'frame': 0,
         'rect': [0, 0, 0, 0], 'z': 0, 'flag': True, 'draw': None, 'zfix': None, 'zmode': None,
         'stacked': False}
    run._prep(t)
    if t['player'] is not None:
        t['player'].cur = -1                     # new Filmstrip: +0x1A = -1 (ctor 0x0043F280)
    t['vars'] = new_toy_vars()
    # the AlpoSprite ctor's +0x365C..+0x365E = 0 stay (as tools/toybeh/_flags.py for the DLL toys)
    t['vars'].update(f365C=False, caseable=False, f365E=False)
    t['sid'] = ID_DIG
    b = beh_cls(run, t)
    run.beh[t['id']] = b
    t['generic'] = False
    t['clip'] = lambda: F.clip_to_playpen(run, t)
    t['toy_draw'] = lambda: b.draw_items(run, t)
    return t, b


def _set_draw_point(t, x, y):
    from scenebeh._engine import set_draw_point
    set_draw_point(t, x, y)


class Hole(Toy):
    """Sprite_Hole (see the module docstring)."""

    def init_hole(self, run, t, x, y, kind):
        """Sprite_Hole::InitHole 0x00578E60."""
        v = t['vars']
        v['adj'][0] = E_TYPE_HOLE                    # InitAlpoSprite(LoadInfo(id, "Hole"), 4)
        v['name'] = 'Hole'
        v['physical'] = False                        # ctor 0x00578CA0: +0x3669 = 0
        v['f3667'] = False                           # ... and +0x3667 = 0 (GetGrabable)
        t['z'] = Z_DIG
        t['flag'] = True
        st = t['strip']
        i = st.comment_index('HoleA')
        v['f3C80'] = st.comment_count(i) - 6
        p = t['player']
        p.cur = 0                                    # the strip's +0x1A = 0
        p.push_frame(cdiv(self.get_adj(t, 8) * v['f3C80'], 100))
        F.set_draw_rect(run, t, list(st.bounds(i)))  # vslot 0x2C
        _set_draw_point(t, x, y)                     # vslot 0x38
        for k, a in HOLE_ADJ:
            self.set_adj(t, k, a)
        run.crib.append(t)                           # Oberon::AddAlpo: the Crib host
        self.add_in_host_extra(run, t, 3)
        v['hosted'] = []                             # Host::InitHost(1, 0, 0): EOpen 1
        v['eopen'] = 1
        v['slotted'] = False
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)
        t['move_inside'] = lambda r, d, by: self.move_alpo_inside(r, t, d, by)

    def run_always(self, run, t):
        """Sprite_Hole::RunAlways 0x00579080: AlpoSprite::RunAlways (the children's RunAlways
        last first, then UpdateFilmstripAndRect re-armed), then EOpen = adj 8 >= 80."""
        kids = t['vars']['hosted']
        for i in range(len(kids) - 1, -1, -1):
            if kids[i] is not None:
                run.run_always_one(kids[i])
        alpo_run_always(t)
        t['vars']['eopen'] = int(self.get_adj(t, 8) >= 0x50)

    def click(self, run, t):
        """AlpoSprite::RunClicks 0x00521210: Host::RunClicks on the children; +0x3667 = 0: no more."""
        self.host_run_clicks(run, t)

    # its Host part, as every toy host's (toybeh/_toy_host.py)
    EOPEN = 1
    hosted, host_run_clicks, host_remove = ToyHost.hosted, ToyHost.host_run_clicks, ToyHost.host_remove
    add_alpo_extra, rem_alpo_extra = ToyHost.add_alpo_extra, ToyHost.rem_alpo_extra
    alpo_extra_dirty, child_set_dirty = staticmethod(ToyHost.alpo_extra_dirty), ToyHost.child_set_dirty
    freed, free_own = ToyHost.freed, ToyHost.free_own

    def update(self, run, t):
        """ToySprite::RunUpdate 0x00567DE0: AlpoSprite::RunUpdate 0x005217F0 (Host::RunUpdate 0x0053D1B0: no child,
        EOpen is 0 or 1), no physics (not physical), then UpdateFilmstripAndRect (-> FixRects(0))."""
        self.alpo_run_update(run, t)
        run.update_filmstrip_and_rect(t)

    def fix_rects(self, run, t, flag):
        """Sprite_Hole::FixRects 0x00579230 (the children's SetDirty calls: the stage only)."""
        v = t['vars']
        v['f3C70'] = list(t['rect'])
        if v.get('moved') or flag:
            v['moved'] = False                       # SetMoved(0) (vslot 0x240)
            r = v['f3C70']
            for c in list(v.get('hosted', [])):
                if c is not None:
                    _set_draw_point(c, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))

    def dig(self, run, t, deeper):
        """Sprite_Hole::Dig(bool) 0x005794D0.  No rand()."""
        a = self.get_adj(t, 8)
        a = min(a + 3, 100) if deeper else max(a - 6, 0)
        self.set_adj(t, 8, a)
        t['player'].push_frame(cdiv(a * t['vars']['f3C80'], 100))
        return a >= 100 if deeper else a <= 0

    def get_more_room(self, t):
        """Sprite_Hole::GetMoreRoom 0x00578D80 (vslot 0x1AC): adj 8 >= 80."""
        return self.get_adj(t, 8) >= 0x50

    def get_drop_test(self, run, t, d):
        """Sprite_Hole::GetDropTest 0x005790E0 (vslot 0x1A8).  GetHoleable reads +0x365E: the
        port's toy classes keep it as vars 'f365E' (Sprite_Chew, Ball, Shel, PCan, Spra, the DLL
        toys) or 'holeable' (the treat / seed items, toybeh/_sprite_box.item_vars)."""
        from toybeh._grab import cursor_in
        from scenebeh._engine import get_draw_point
        r = t['vars'].get('f3C70', [0, 0, 0, 0])
        x, y = get_draw_point(d)
        if not (r[0] <= x < r[2] and r[1] <= y < r[3]) and not cursor_in(run, r):
            return 0
        dv = d.get('vars') or {}
        if (dv.get('f365E') or dv.get('holeable')) and self.get_more_room(t):
            return 2
        return 1 if run.in_area(t) else 0

    def move_alpo_inside(self, run, t, sp, arg):
        """Sprite_Hole::MoveAlpoInside 0x005791C0 (Host vslot 0x14)."""
        import hold
        r = t['vars'].get('f3C70', [0, 0, 0, 0])
        _set_draw_point(sp, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        sp.setdefault('vars', {})['s3BB4'] = list(r)     # SetGrabRect (vslot 0x230)
        hold.rem_alpo(run, sp)                       # Oberon::MoveAlpoToHost(sp, hole, -1)
        kids = t['vars']['hosted']
        sp['vars']['s3B78'] = len(kids)              # Host::AddAlpo: appended
        kids.append(sp)
        sp['vars']['host_toy'] = t                   # +0x3B68
        self.add_alpo_extra(run, t, sp)
        b = run.beh.get(sp.get('id'))
        if b is not None and 'toy' in sp:            # AddInHostExtraCode(the hole's EOpen)
            b.add_in_host_extra(run, sp, t['vars']['eopen'])
        run.number_sprites()
        return True

    def draw_items(self, run, t):
        """Sprite_Hole::Draw 0x00579580: AlpoSprite::Draw only when adj 8 >= 3."""
        if self.get_adj(t, 8) < 3:
            return []
        return [(t['strip'], t['frame'], t['rect'][0], t['rect'][1])]


class Dirt(ToySprite3D):
    """Sprite_Dirt (see the module docstring): a ballz body (tools/toyballz.py)."""

    def init_dirt(self, run, t, x, y, name):
        """Sprite_Dirt::InitDirt 0x00577150."""
        v = t['vars']
        v['adj'][0] = E_TYPE_DIRT                    # InitAlpoSprite(LoadInfo(0x7D0, "Dirt"), 6)
        v['name'] = 'Dirt'
        v['clipable'] = False                        # ctor 0x00577030: +0x3665 = 0 (GetClipable)
        v['f3667'] = v['saveable'] = False           # ... +0x3667 (GetGrabable) = +0x366A = 0
        v['lnz'] = name
        t['z'] = Z_DIG
        t['flag'] = True
        _set_draw_point(t, x, y)
        self.build_body(run, t, name)                # vslot 0x31C: the LNZ seed, the clock reseed, 151 draws
        for k, a in DIRT_ADJ:
            self.set_adj(t, k, a)
        run.crib.append(t)                           # Oberon::AddAlpo
        self.add_in_host_extra(run, t, 3)

    def update(self, run, t):
        """Sprite_Dirt::RunUpdate 0x00577230: bytes +0x384, +0x214, +0x2CC (the rotation fudgers'
        aim_off) = 0, then ScriptSprite::PopScript (no AlpoSprite::RunUpdate)."""
        t['ballz'].clear_aim_offs()
        t['ballz'].pop_script()

    def _animate(self, run, t, x, y, angle, action):
        b = t['ballz']
        _set_draw_point(t, x, y)
        b.set_fudger_now(FG.F_ROTATION, angle)       # +0x1E0 Fudger::SetFudgerNow 0x00443F50
        b.push_stored_action(action)                 # PushStoredAction(action, -1, 0) (vslot 0xAC)

    def do_digs_animation(self, run, t, x, y, angle):
        """Sprite_Dirt::DoDirtDigsAnimation 0x00577250."""
        if t['ballz'].get_num_frames_remaining() == 0:   # GetNumFramesRemainingInCurAction (vslot 0x98)
            self._animate(run, t, x, y, angle, 0)

    def do_fill_animation(self, run, t, x, y, angle):
        """Sprite_Dirt::DoDirtFillAnimation 0x005772A0: ResetStack(2, 5) first (vslot 0x84)."""
        t['ballz'].reset_stack(2, 5)
        self._animate(run, t, x, y, angle, 1)

    def draw_items(self, run, t):
        """ToySprite3D::Draw: the ballz ('pet_draw', tools/toyballz.py), no filmstrip."""
        return []


def make_hole_here(run, x, y):
    """DownloadArea::MakeHoleHere 0x00529400 (area vslot 0x84) -> the hole or None."""
    import hold
    kind = get_hole_type_name(run, x, y)
    if kind is None:
        return None
    t, b = _new_sprite(run, 'Hole', hole_strip(run, kind), Hole)
    b.init_hole(run, t, x, y, kind)
    hold.move_alpo_to_here(run, t, -1)               # Oberon::MoveAlpoToHost(hole, area, -1)
    return t


def make_dirt_here(run, x, y):
    """DownloadArea::MakeDirtHere 0x005294D0 (area vslot 0x88) -> the dirt."""
    import hold
    name = DIRT_NAMES.get(F.surface_at(run, x, y), 'Dirt')
    t, b = _new_sprite(run, 'Dirt', None, Dirt)
    b.init_dirt(run, t, x, y, name)
    hold.move_alpo_to_here(run, t, -1)
    return t


def is_hole(run, sp):
    return isinstance(sp, dict) and isinstance(run.beh.get(sp.get('id')), Hole)


def is_dirt(run, sp):
    return isinstance(sp, dict) and isinstance(run.beh.get(sp.get('id')), Dirt)
