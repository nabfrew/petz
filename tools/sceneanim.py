#!/usr/bin/env python3
"""Animate a playscene: the per-tick prop updates on top of the static composition (scene.py).

  python tools/sceneanim.py Snow_Scene --ticks 300 --seed 1     -> per-tick frame/rect log
  python tools/sceneanim.py Family_Room --flag fireBurning --ticks 60 --png 60

The tick (docs/reverse-engineering/areas.md "Scene animation"):
  PetModule::DoDrawFrame 0x0056F3C0 increments g_ShlGlobals+0x360 and then calls Oberon::Run
  0x0054A260, which runs the current area (Oberon +0x10) through its Host vtable:
    +0 RunClicks  (Host::RunClicks 0x0053D0E0)       - every child in reverse list order: the
       mouse PetzApp::PrepareDrawFrame 0x00472BC0 sampled (prepare_draw_frame); a sprite under
       the cursor may claim AlpoSprite::s_UserStop, which Oberon::Run clears after DrawSprites
       (run.vars['sUserStop'] == run.tick: set this tick)
    +4 RunAlways  (Host::RunAlways 0x0053D150)        - every child in reverse list order:
       AlpoSprite::RunAlways 0x00521680 re-arms the filmstrip advance (+0x3694 = 1)
    +8 RunUpdate  (the DLL's area override, which first calls Area::RunUpdate 0x005272C0 ->
       Host::RunUpdate 0x0053D1B0: every child's Host-vtable RunUpdate in reverse list order,
       count read once), then the area's own timers
  then Host::FixZOrder(false) 0x0053E260 and XStage::DrawSprites 0x00469830 (stage='dirty':
  tools/xstage.py; stage='full': the whole composition each frame; None: no drawing, so the pets'
  draw-time rand() draws (whiskers) are not made), then Oberon::FixShouldIBeDeleted.  The whole
  frame and its pacing: docs/reverse-engineering/architecture_exe.md "Per-frame tick".

A prop animates only when its DLL class overrides RunUpdate in the Host sub-object vtable
(tools/dllvtbl.py --host): the override pushes a frame group when the filmstrip's frame stack
is empty and calls AlpoSprite::UpdateFilmstripAndRect 0x005220F0 (vslot 0x1FC).  Plain props
(AlpoSprite::RunUpdate 0x005217F0) never advance.

Per-scene code: tools/scenebeh/<Scene>.py (mirrored by faithful/scenebeh/<Scene>.js), with
  init(run)    after the static build: the filmstrip state each DLL Init leaves
  update(run)  the area's RunUpdate tail (timers), called after the props
  PROPS = {sprite id: class with update(run, p)}

  ctor(run)    optional: the DLL Area ctor's draws (they come before the toys)

Toys (tools/toybeh/, docs/reverse-engineering/toy_physics.md): the scene JSON's `toys` that hold on a first fill are
made between the module's ctor and init: DownloadArea::RealInitArea -> Host::InitHost ->
InitFillOnce -> RealFillOnce -> Host::InitFillToyz 0x0053CF80, each by make_toy (ToySprite::
InitToy, SetDrawPoint, appended to the area, before the DLL's own sprites; PORT: a SceneRun
without a session appends them after the props).  Their
RunUpdate is the toy's class in tools/toybeh/<Name>.py or the exe default (physics + filmstrip).
"""
import argparse
import glob
import importlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
# The brain nests as deep as the original's stack: e.g. PlanRunAround whose every LocomoteToPoint2
# target counts as reached at once re-enters UpdateGoals -> UpdatePlan -> the plan from
# StatePerformLocomote's SetPlanStepStatus(3) until plan ticks/14 >= 15 (some 420 rounds, ~10 Python
# frames each), more than Python's default 1000 frames
sys.setrecursionlimit(max(sys.getrecursionlimit(), 20000))
import scene as S  # noqa: E402
from scenebeh._engine import PLAYPEN, alpo_run_always, log_rect  # noqa: E402
from scriptvm import Stack, RAND  # noqa: E402
from render_ballz import MsvcRand  # noqa: E402

STACK_CAP = 0x100      # Filmstrip::LoadFilmstrip 0x0043F580: Stack::InitStack(0x100)


def cmod(a, b):
    """C '%' (sign of the dividend)."""
    r = abs(a) % abs(b)
    return r if a >= 0 else -r


# ----------------------------------------------------------------------------- the sequencer
class FilmPlayer:
    """The sequencing half of class Filmstrip (ctor 0x0043F280): frame stack +0x14, 'a frame is
    shown' +0x18, current frame +0x1A, current comment +0x1C, delay reload +0x11C and countdown
    +0x120."""

    def __init__(self, strip):
        self.strip = strip
        self.stack = Stack(STACK_CAP)
        self.shown = False          # +0x18
        self.cur = -1               # +0x1A (ctor: or eax,-1 at 0x0043F2DA)
        self.comment = ''           # +0x1C
        self.reload = 0             # +0x11C
        self.countdown = 0          # +0x120

    def empty(self):
        """The DLLs' inlined test: stack count (+0x90) <= cursor (+0x98)."""
        return self.stack.count <= self.stack.cursor

    def push_group(self, name):
        """PushGroup(char const *) 0x0043FAD0: no-op for an unknown group; else Compress and
        append GetCommentCount frames from GetCommentIndex; +0x1A = first if it was -1."""
        i = self.strip.comment_index(name)
        if i < 0:
            return
        self.push_group_index(i)

    def push_group_index(self, i):
        """PushGroup(short) 0x0043FB50: the same without the >= 0 test."""
        self.stack.compress()
        for f in range(i, i + self.strip.comment_count(i)):
            self.stack.append(f)
        if self.cur == -1:
            self.cur = i

    def push_frame(self, f):
        """PushFrame 0x0043FBB0: Compress + append."""
        self.stack.compress()
        self.stack.append(f)

    def reset(self, shown):
        """Reset(bool) 0x0043FBF0."""
        self.stack.cursor = self.stack.count = 0
        self.shown = bool(shown)

    def jump_cut(self, f):
        """JumpCut 0x0043FC10."""
        self.stack.cursor = self.stack.count = 0
        self.cur = f

    def update(self, rect, rng):
        """Filmstrip::Update(XTRect &) 0x0043FC30.  rect is changed in place; returns whether a
        frame was taken (the caller then SetDrawRects it)."""
        if self.reload > 0:
            old = self.countdown
            self.countdown = old - 1
            if old > 0:
                return True
            self.countdown = self.reload
        if self.stack.count <= self.stack.cursor:
            self.shown = True
            return False
        f = self.stack.read(rng)
        if self.shown:
            ob, nb = self.strip.bounds(self.cur), self.strip.bounds(f)
            rect[0] += nb[0] - ob[0]
            rect[1] += nb[1] - ob[1]
            rect[2] = rect[0] - nb[0] + nb[2]
            rect[3] = rect[1] - nb[1] + nb[3]
        else:
            b = self.strip.bounds(f)
            dx = S.cdiv(rect[0] + rect[2], 2) - S.cdiv(b[0] + b[2], 2)
            dy = S.cdiv(rect[1] + rect[3], 2) - S.cdiv(b[1] + b[3], 2)
            rect[:] = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
        self.cur = f
        self.shown = True
        c = self.strip.comment(f)
        if c:
            self.comment = c
        return True


def init_alpo(s, a):
    """A prop's adjective array and name: the AlpoSprite ctor 0x00520110 leaves +0x3AC8 at -1 but
    adj[21] = 50, adj[22] = 0 (0x0052055D); AlpoSprite::InitAlpoSprite (vslot 0x1F8) 0x00520FA0
    then SetLoadInfo 0x00521010 (the name +0x369A: vars['name']) and SetAdjValue(0, EType)
    (vslot 0x190, 0x00520FB8); the DLL's later SetAdjValue calls follow.  `a` is the scene JSON's
    "alpo" entry (name, etype, adj [[i, v], ...], va), read from each Init (docs/reverse-engineering/areas.md).  A
    sprite whose Init never calls InitAlpoSprite has etype -1 and the ctor's empty name.  No rand()."""
    adj = [-1] * 21 + [50, 0] + [-1] * 14
    adj[0] = a['etype']
    for i, v in a.get('adj') or ():
        adj[i] = v
    s['vars']['adj'] = adj
    s['vars']['name'] = a['name']


# GetNewSessionID's argument in the DLLs' Inits, where it is not 1000
SID_FROM = {'Circus_Shelves A': 3000, 'DistantDog': 4000}


def give_sid(ob, s, scene=''):
    """The id +0x3698 a prop's Init passes on: GetNewSessionID(1000) (0x00526690, the first one no sprite has),
    4000 for the Snow Scene's but its lairs, 5000 + i for the Kitchen's cabinets (0x10002E59)."""
    name = s['vars']['name']
    start = 5000 if name.startswith('Kitchen_Cabinet') else 4000 if scene == 'Snow_Scene' and name != 'Lair' else \
        SID_FROM.get(name, 1000)
    s['sid'] = ob.new_session_id(start)


# ----------------------------------------------------------------------------- the run
class SceneRun:
    """A playscene ticking on its own (a first visit: ctor, RealFillOnce toys, init), or, with
    `session` (tools/oberon.py), one area of the session: built once at start-up (ctor, toys,
    the module's init_area = the DLL RealInitArea tail), entered and left by the session
    (enter / leave_temp: RealGoToArea's InitTempAlpo, RealExitArea's KillTempAlpo).  A session's
    areas share its rand() stream, events, Crib, toy statics, g_ShlGlobals and stage.

    Session hooks of a scenebeh module (all optional): init_area(run) once at start-up;
    real_go_to_area(run) the DLL's RealGoToArea before Area::RealGoToArea; init_temp_alpo(run)
    after the sprites whose JSON `created` is InitTempAlpo are rebuilt (TEMP; KillTempAlpo
    removes them); kill_temp_alpo(run) what the DLL's KillTempAlpo does besides (its random toys);
    real_exit_area(run) the DLL's RealExitArea before Area::RealExitArea.  Module lists: TEMP, the
    InitTempAlpo sprites whose JSON `created` names another function (the pump's parts); FLAGGED, those
    KillTempAlpo only flags (SetShouldIBeDeleted: gone with the frame, after what it destroys itself); LATE, the
    sprites init_temp_alpo makes itself (make_temp) once their draws are known.  Every scene's module has the
    hooks its DLL overrides (docs/reverse-engineering/notes/sceneinit.md)."""

    def __init__(self, scene, st=None, seed=1, tick0=0, case=False, stage=None, session=None, user=None):
        self.name = scene
        self.user = user            # a Playscene Editor scene (tools/userscene.py UserScene) or an area of the exe
        #                             (tools/exeareas.py): `mod` and `sc`, and what the area's vslots answer (AreaHooks)
        self.sc = S.load_scene(scene) if user is None else user.sc
        self.st = st or S.default_state(self.sc)
        self.res_dir = os.path.join(S.ROOT, 'res', 'Area', scene)
        self.session = session
        self.rng = MsvcRand(seed) if session is None else session.rng
        self.tick = tick0 if session is None else session.tick   # g_ShlGlobals+0x360; PORT: frames since start-up in the original
        self.events = [] if session is None else session.events  # (tick, sprite id, what, args)
        # the virtual-key codes held down (XSystem::NonTestingKeyIsPressed 0x00416560: GetAsyncKeyState
        # while the game has the focus): one keyboard for the session's areas
        self.keys_down = set() if session is None else session.__dict__.setdefault('keys_down', set())
        # The mouse as PetzApp::PrepareDrawFrame 0x00472BC0 samples it at the start of a frame
        # (see prepare_draw_frame): the left button g_ShlGlobals+0x2DA (this frame) / +0x2DB (the
        # last), the cursor +0x2F8/+0x2FC.  `mouse` is the cursor on a press frame (+0x2DA and not
        # +0x2DB, the RunClicks test), else None.
        self.mouse = None
        self.cursor = None          # PORT: None until the first click / move (no cursor yet)
        self.button = False         # +0x2DA
        self.button_prev = False    # +0x2DB
        self.pending = None         # click(): a press seen by the next tick
        self.down = False           # PetzApp+0x2C (WM_LBUTTONDOWN / WM_LBUTTONUP 0x00472D90)
        self.rdown = False          # PetzApp+0x2D (WM_RBUTTONDOWN / WM_RBUTTONUP)
        self.ldbl = False           # PetzApp+0x2E (WM_LBUTTONDBLCLK), for one frame
        self.rdbl = False           # PetzApp+0x2F (WM_RBUTTONDBLCLK)
        self.at = None              # where the cursor is between frames (GetCursorPos)
        # the 10-frame histories, [0] = this frame: the left button +0x2DA.., the right +0x2D0..,
        # the cursor +0x2F8/+0x2FC, +0x300/+0x304 .. (PORT: (0, 0) before the first click / move)
        self.lhist = [0] * 10
        self.rhist = [0] * 10
        self.chist = [(0, 0)] * 10
        self.mouse_hist = self.chist[:3]   # g_ShlGlobals+0x2F8.. for the throw (petfudge)
        # g_CursorSprite (0x00643548) +0x140, its draw rect: zeroed by the XSprite ctor 0x00468080 and
        # never given a size (CursorSprite::InitCursorSprite 0x005334D0 loads no filmstrip: the
        # cursor image is the Windows cursor, XCursor); PetModule::DoDrawFrame moves it onto the
        # cursor every frame (prepare_draw_frame).  The one cursor model: every reader of the cursor
        # sprite's draw rect / point (GetDrawRect vslot 0x28, GetDrawPoint vslot 0x34) reads this.
        self.cursor_rect = [0, 0, 0, 0]
        self.vars = {}              # the DLL area's own fields
        # the toy DLLs' module statics (their .data; PORT: per run, the original's live as
        # long as the DLL stays loaded): {toy name: {field: value}}
        self.statics = {} if session is None else session.statics
        self.strips = {}
        self.props = {}
        self.before_cursor = None                    # (cursor_slot)
        if session is not None:
            session.sid_runs.append(self)
        try:
            self.mod = user or importlib.import_module('scenebeh.' + scene)
        except ModuleNotFoundError:
            self.mod = None
        # the session's split modules (see the class docstring): the InitTempAlpo sprites are
        # made per visit, not at start-up
        self.split = session is not None and self.mod is not None and any(
            hasattr(self.mod, k) for k in ('init_area', 'real_go_to_area', 'init_temp_alpo', 'real_exit_area'))
        self.temp_ids = [sp['id'] for sp in self.sc.get('sprites', [])
                         if self.split and (str(sp.get('created', '')).startswith('InitTempAlpo')
                                            or sp['id'] in getattr(self.mod, 'TEMP', ()))]
        self.late_ids = list(getattr(self.mod, 'LATE', ())) if self.split else []
        not_yet = self.temp_ids + [i for i in self.late_ids if i not in self.temp_ids]
        self.visits = 0
        area = S.build_sprites(self._sc_without(not_yet), self.res_dir, self.st, self.strips)
        for s in area:
            self._prep(s)
        self.area = S.fix_zorder(area)
        crib = [self._prep(s) for s in self._crib_sprites(skip=not_yet)]
        if session is None:
            self.crib = crib
        else:
            self.crib = session.crib                 # Oberon's one Crib (Area_Crib)
            self.crib.extend(crib)
        self.beh = {}
        self.playpen = PLAYPEN
        self.surface = self._surface()
        # the stage (XStage, g_Stage 0x00640E30): what DrawSprites draws into each frame.
        # 'dirty': the original's dirty-rect compositor (tools/xstage.py), `screen` = the window;
        # 'full': the whole composition each frame into `screen`; None: nothing drawn in step.
        self.stage = stage
        self.xstage = None
        self.screen = None
        if session is not None and session.stage is not None:
            # the session's one stage; this area's background is its tile (LoadTilePort at entry)
            self.bg = (bytes(S.background(self.res_dir, self.sc['background'], session.pal, session.itable))
                       if user is None else b'')     # (each InitTempAlpo makes it)
            self.stage = session.stage
            self.xstage = session.xstage
            self.screen = session.xstage.screen if session.xstage is not None else None
        elif stage is not None:
            if stage not in ('dirty', 'full'):
                raise ValueError('stage: dirty, full or None')
            pal = S.P.game_palette('8bpp')
            self.bg = bytes(S.background(self.res_dir, self.sc['background'], pal, S.P.build_itable(pal)))
            if stage == 'dirty':
                from xstage import XStage
                self.xstage = XStage(self.bg, PLAYPEN)   # LoadTilePort: a full redraw first
                self.screen = self.xstage.screen
        # Area +0x650: the Ledges its RealInitArea made (scene JSON `ledges`), in order.  The toy
        # physics asks GetLedgeList(.., .., true) (every ledge, whatever its +0x29 flag).
        self.ledges = [(i, list(l['rect'])) for i, l in enumerate(self.sc.get('ledges') or [])
                       if S.holds(l.get('when'), self.st)]
        self.toys = []
        self.gone = []              # Host::RemAlpo'd during the Host pass going on (area_remove)
        self.case = None
        if session is not None:
            self.shl = session.shl                   # g_ShlGlobals
        if case and session is None:
            # The carrying case (tools/petcase.py): made at start-up by Oberon::InitOberon, moved into
            # the area by RealGoToArea (Oberon::MoveCase).  PORT: both here, before the area's own
            # sprites run their code (its 9 ctor draws come first, as at start-up).
            import petcase as PC
            self.shl = PC.run_shl(self)
            PC.add_case(self)
            self.area = S.fix_zorder(self.area)
        if self.mod and hasattr(self.mod, 'ctor'):
            self.mod.ctor(self)                      # the DLL's Area ctor (at DLLNew)
        # DownloadArea::RealInitArea 0x00528E40 (every DLL override calls it first): InitHost
        # 0x0053CC90 ends with InitFillOnce (0x0053CDC7) -> RealFillOnce(runMode, refill = false);
        # in a session InitFillOnce reads "Host <area>'s OnceOnly" and LoadToyz (vslot 0xC, 0x0052904C)
        # the toys saved at the last exit (tools/caseshelf.py); a Trn (TransitionArea::RealInitArea
        # 0x0052A0B0: InitHost(3, false, 0) at 0x0052A1F1) has no LoadToyz (0x0052A000 is empty)
        if session is not None:
            import caseshelf as CS
            # the DLL's own RealInitArea sprites (lairs, closets, the distant dog) come after the toys, unsorted:
            # FixZOrder first runs at the area's first RealGoToArea
            made, self.area = area, []
            area = scene.replace('_', ' ') if user is None else scene
            CS.init_fill_once(session.reg, session.shl, area, self.real_fill_once)
            if not scene.endswith('Trn') or user is not None:
                CS.load_toyz_area(self, area)
            self.area += made
        else:
            self.real_fill_once(self.st['product'], False)
        if session is not None:
            if self.split and hasattr(self.mod, 'init_area'):
                self.mod.init_area(self)             # the DLL's RealInitArea tail
            if self.split:
                self._make_props([sid for sid in self.props if sid not in self.temp_ids])
            for sp in self.sc['sprites']:            # Sprite_Lair::InitLair: InitHost(3, false, 0) 0x0057A1FC
                if 'Sprite_Lair' in str(sp.get('class', '')) and S.holds(sp.get('when'), self.st):
                    CS.init_lair_host(session, self.props[sp['id']])
        elif self.mod:
            self.mod.init(self)                      # the DLL's RealInitArea tail, RealGoToArea, InitTempAlpo
            self._make_props(list(self.props))
        if self.case is not None:
            self.fix_zorder(True)    # RealGoToArea's FixZOrder(true), after MoveCase

    def _make_props(self, ids):
        """The PROPS classes (the DLL sprite classes' ctor / Init state) for the sprites `ids`."""
        for sid, cls in getattr(self.mod, 'PROPS', {}).items() if self.mod else ():
            if sid in self.props and sid in ids:
                self.beh[sid] = cls(self, self.props[sid])

    def _sc_without(self, ids, keep=False):
        """The scene JSON with the sprites `ids` left out (keep: only those)."""
        if not ids:
            return self.sc if not keep else dict(self.sc, sprites=[])
        return dict(self.sc, sprites=[sp for sp in self.sc.get('sprites', []) if (sp['id'] in ids) == keep])

    # -- the session's visit (tools/oberon.py) ----------------------------------------------
    def real_go_to_area(self):
        """The DLL's RealGoToArea before it calls Area::RealGoToArea 0x005280D0 (the Adoption
        Center's door delay, the Beach's timers, a Trn's counter)."""
        if self.split and hasattr(self.mod, 'real_go_to_area'):
            self.mod.real_go_to_area(self)

    def init_temp_alpo(self):
        """Area vslot 0x110 InitTempAlpo (Area::RealGoToArea step 6): the TEMP sprites made
        again and appended (Oberon::MoveAlpoToHere(sp, -1)), the module's draws, their PROPS."""
        self.visits += 1
        if not self.split:
            return
        ids = [i for i in self.temp_ids if i not in self.late_ids]
        self.make_temp(ids)
        if hasattr(self.mod, 'init_temp_alpo'):
            self.mod.init_temp_alpo(self)
        self._make_props(ids)

    def make_temp(self, ids):
        """The scene JSON's sprites `ids` (whose `when` holds) made now: appended to the area, or
        left in the Crib (no rect yet)."""
        for s in S.build_sprites(self._sc_without(ids, keep=True), self.res_dir, self.st, self.strips):
            self._prep(s)
            self.area.append(s)
        self.crib.extend([self._prep(s) for s in self._crib_sprites(only=ids)])

    def kill_temp_alpo(self):
        """Area vslot 0x114 KillTempAlpo: the TEMP sprites deleted (vslot 0 dtor: the class's own
        part, then ~AlpoSprite: event 0xB to the pets, Oberon::RemAlpo; the stage is reloaded at the
        next entry anyway)."""
        for sid in self.temp_ids:
            p = self.props.pop(sid, None)
            b = self.beh.pop(sid, None)
            if p is not None and hasattr(b, 'kill'):           # its dtor (the wagon shelves')
                b.kill(self, p)
            if p is not None and hasattr(b, 'save_prop') and self.session is not None:
                b.save_prop(self.session, p)                   # ... its SetInstData calls
            if p is not None and self.session is not None and sid in getattr(self.mod, 'FLAGGED', ()):
                p['vars']['delete'] = True                     # vslot 0x6C (1): freed by fix_should_i_be_deleted
                self.move_to_crib(p)
            elif p is not None:
                self.area[:] = [q for q in self.area if q is not p]
                self.crib[:] = [q for q in self.crib if q is not p]
                self._destroyed(p)
        if hasattr(self.mod, 'kill_temp_alpo'):
            self.mod.kill_temp_alpo(self)

    def real_exit_area(self):
        """The DLL's RealExitArea before Area::RealExitArea (a Trn's sound flag)."""
        if self.split and hasattr(self.mod, 'real_exit_area'):
            self.mod.real_exit_area(self)

    def _surface(self):
        """DownloadArea's SurfaceMap (+0x8C8): SRF/<background>.bin."""
        import toyphys as TP
        if self.user is not None:
            return self.user.surface(self)
        f = os.path.join(self.res_dir, 'SRF', self.sc['background'].upper() + '.bin')
        return TP.SurfaceMap(S.A.read_srf(f), self.playpen) if os.path.exists(f) else None

    # -- toys --------------------------------------------------------------------------
    def real_fill_once(self, mode, refill):
        """The DLL's RealFillOnce(mode, refill): the scene JSON's toys whose `when` holds for that
        product and refill flag, each InitFillToyz."""
        st = dict(self.st, product=mode, refill=refill)
        for ty in self.sc.get('toys') or []:
            if S.holds(ty.get('when'), st):
                self.make_toy(ty['name'], ty['at'])

    def make_toy(self, name, at=None, first=True, index=0):
        """Host::InitFillToyz(name, 0, at) 0x0053CF80: DLLNew, ToySprite::InitToy(first, NULL)
        0x00567BA0, SetDrawPoint(at) 0x00522220, MoveAlpoInside (appended).  -> the sprite.
        at = None: DLLNew + InitToy only (the Area DLLs' own toys draw their position after
        InitToy); the caller then calls place_toy."""
        t = self.dll_new(name, index)
        self.init_toy(t, first)
        if at is not None:
            self.place_toy(t, at[0], at[1])
        return t

    def dll_new(self, name, index=0):
        """XDownload::DLLNew(2, "\\Resource\\Toyz\\<name>.toy", index) 0x00439070 +
        dynamic_cast<ToySprite *>: the DLL's GetSprite makes class `index` of its RCDATA 1003
        table (0 = the toy itself; the module's CLASSES[index] otherwise, e.g. Flowers.toy's
        butterfly): the AlpoSprite ctor's fields, then the class ctor (its rand() draws).  The
        Area DLLs that make a toy themselves draw its position between this and init_toy."""
        from toybeh._toy import Toy, new_toy_vars
        try:
            mod = importlib.import_module('toybeh.' + name.replace(' ', '_'))
        except ModuleNotFoundError:
            mod = None
        if index:
            cls = mod.CLASSES[index]
            label, strip, away = cls.name_of(index), None, None      # its InitToyResources loads them
        else:
            cls = getattr(mod, 'T', Toy) if mod is not None else Toy
            if mod is None and S.toy_dir(name).replace('\\', '/').split('/')[-2] == 'Clothes':
                import clothes
                cls = clothes.toy_class(name)        # Sprite_Clot_Flat / _More (tools/clothes.py)
            label = name
            key = 'Toyz/' + name
            if key not in self.strips:
                d, base = S.toy_dir(name), S.toy_base(name).upper()
                away = os.path.exists(os.path.join(d, 'FLH', base + '_AWAY.flh'))   # not every toy has one
                # a 3D toy may have no <base>.flm at all (Fish Bone: its body is the ballz only)
                main = os.path.exists(os.path.join(d, 'FLH', base + '.flh'))
                self.strips[key] = (S.Strip(d, base) if main else None,
                                    S.Strip(d, base + '_AWAY') if away else None)
            strip, away = self.strips[key]
        n = sum(1 for q in self.toys if q['toy'] == name and q.get('cls', 0) == index)
        while 'toy:%s:%d' % (label, n) in self.beh:      # (an earlier one is gone, a later one still there)
            n += 1
        t = {'id': 'toy:%s:%d' % (label, n), 'toy': name, 'strip': strip, 'away': away, 'frame': 0,
             'rect': [0, 0, 0, 0], 'z': 0, 'flag': True, 'draw': None, 'zfix': None,
             'zmode': None, 'stacked': False}
        if index:
            t['cls'] = index
        self._prep(t)
        t['vars'] = new_toy_vars()                   # ctor + InitAlpoSprite (adj[0] = 6)
        if index:                                    # +0x369A: RCDATA 1003's name of the class
            t['vars']['name'] = {'Seed': name.replace(' Seeds', ''), 'Mist': name.split()[0] + ' Mist'}.get(label, label)
        b = cls(self, t)
        self.beh[t['id']] = b
        from toybeh import _flags
        _flags.apply(t, index, hasattr(b, 'init_toy_after'))   # +0x365C.. as the ctors leave them
        t['generic'] = cls is Toy                    # no tools/toybeh module: exe defaults only
        from toybeh._foley import clip_to_playpen
        t['clip'] = lambda: clip_to_playpen(self, t)   # SetDrawPoint's ClipToPlaypen (vslot 0x20C)
        if hasattr(b, 'draw_items'):
            t['toy_draw'] = lambda: b.draw_items(self, t)
        return t

    def init_toy(self, t, first=True):
        """ToySprite::InitToy(first, NULL) (vslot 0x2DC) 0x00567BA0 on a sprite from dll_new."""
        from toybeh._toy_host import fix_session_id
        b = self.beh[t['id']]
        fix_session_id(self, t)                      # vslot 0x1F8 InitAlpoSprite: SetLoadInfo 0x0052116B
        b.init_resources(self, t)                    # vslot 0x2E4 (+0x1A = 0)
        b.init_extra(self, t, first)                 # vslot 0x2E8
        self.crib.append(t)                          # Oberon::AddAlpo 0x0054A3D0: the Crib host
        self.stamp(t)
        b.add_in_host_extra(self, t, 3)              # Host::AddAlpo -> vslot 0x200 (Crib: EOpen 3)
        self.renumber()
        b.init_host_stuff(self, t)                   # vslot 0x2EC
        b.fix_rects(self, t, False)                  # vslot 0x1B0
        self.toys.append(t)
        if hasattr(b, 'init_toy_after'):             # a class's InitToy after ToySprite::InitToy
            b.init_toy_after(self, t, first)         # (Sprite_Clot_*: tools/clothes.py)
        return t

    def toy_strip(self, name, base):
        """A filmstrip of a toy DLL other than its own <base>.flm (Filmstrip::LoadFilmstrip of
        \\Art\\Sprites\\Toyz\\<dir>\\<base>.flm in an InitToyResources override)."""
        key = 'Toyz/%s/%s' % (name, base)
        if key not in self.strips:
            self.strips[key] = S.Strip(S.toy_dir(name), base)
        return self.strips[key]

    def new_player(self, t):
        """new Filmstrip (ctor 0x0043F280: +0x1A = -1) for t['strip'], re-armed as _prep does."""
        t['player'] = FilmPlayer(t['strip']) if t['strip'] is not None else None

    def place_toy(self, t, x, y):
        """SetDrawPoint (vslot 0x38) 0x00522220, then MoveAlpoInside / Oberon::MoveAlpoToHere
        0x0054A5D0: appended to the area."""
        from scenebeh._engine import set_draw_point
        set_draw_point(t, x, y)                      # +0x3BD0 = 1
        self.move_to_area(t)

    def add_pet(self, lnz_path, actions, at, lnz_seed=1, brain=False):
        """PORT: a pet put straight into the area at `at`, playing `actions` (tools/petsprite.py);
        the case / pet door entry and the brain are not modelled."""
        from petsprite import PetSprite
        n = sum(1 for q in self.area if 'pet' in q)
        pet = PetSprite(self, lnz_path, actions, at, lnz_seed, ident='pet:%d' % n, brain=brain)
        self.beh[pet.s['id']] = pet
        self.props[pet.s['id']] = pet.s
        if not any(q is pet.s for q in self.area) and not (brain and self.case is not None):
            self.area.append(pet.s)                  # (with a case the brain's start placed it)
        return pet

    def toy_services(self, beh):
        from toybeh._toy import ToyServices
        return ToyServices(self, beh)

    def _crib_sprites(self, skip=(), only=None):
        """Sprites created but kept in the Crib host (no rect yet): filmstrip loaded, Reset."""
        out = []
        for sp in self.sc.get('sprites', []):
            if not S.holds(sp.get('when'), self.st) or sp['id'] in self.props or sp['id'] in skip:
                continue
            if only is not None and sp['id'] not in only:
                continue
            if not sp.get('filmstrip') or sp.get('z') is None:
                continue
            name = sp['filmstrip']
            if name not in self.strips:
                d = os.path.join(S.ROOT, 'res', sp['filmstripDir']) if sp.get('filmstripDir') else self.res_dir
                self.strips[name] = S.Strip(d, name)
            out.append({'id': sp['id'], 'strip': self.strips[name], 'frame': -1, 'rect': [0, 0, 0, 0],
                        'z': sp['z'], 'flag': bool(sp.get('sortFlag')), 'draw': sp.get('draw'),
                        'zfix': None, 'zmode': None, 'stacked': bool(sp.get('stacked'))})
        return out

    def _prep(self, s):
        s['player'] = FilmPlayer(s['strip']) if s['strip'] is not None else None
        if s['player'] is not None:
            s['player'].cur = s['frame']
        s['armed'] = True           # +0x3694, set in the ctor (0x00520399)
        s['vars'] = {}
        a = next((sp.get('alpo') for sp in self.sc.get('sprites', []) if sp['id'] == s['id']), None)
        if a is not None:
            init_alpo(s, a)
            if self.session is not None and a['name']:
                give_sid(self.session, s, self.name)
        self.props[s['id']] = s
        self.stamp(s)
        return s

    def stamp(self, s):
        """The sprite's place in g_Oberon+0x4C (Oberon::AddAlpo appends, RemAlpo closes the gap): the order
        fix_should_i_be_deleted frees in.  PORT: stamped when made (the AddAlpo ends its Init)."""
        o = self.session if self.session is not None else self
        s['alpo_n'] = o.__dict__['alpo_n'] = o.__dict__.get('alpo_n', 0) + 1

    # -- engine services the DLL code calls --------------------------------------------
    def rand(self):
        return self.rng.rand()

    def rand2(self, lo, hi):
        """rand2 0x0046C0E0: hi <= lo -> lo without a draw."""
        if hi - lo <= 0:
            return lo
        return lo + cmod(self.rng.rand() >> 2, hi - lo + 1)

    def percent_chance(self, n):
        """AlpoSprite::percentChance(int) 0x00520D10: (rand()>>2) % 100 < n."""
        return cmod(self.rng.rand() >> 2, 100) < n

    def sound(self, p, idx, *args):
        """AlpoSprite::PlaySoundIndex 0x00522E60 (XSound::XSoundPlay): no rand(); logged."""
        self.events.append((self.tick, p['id'] if p else None, 'sound', (idx,) + args))

    def event(self, p, what, *args):
        """Things outside the scene model (sound stops ...): logged; a pet event also reaches the pets."""
        self.events.append((self.tick, p['id'] if p else None, what, args))
        if what in ('petEvent', 'pet event', 'petEventFrom', 'pushEvent'):
            import petsensors
            petsensors.deliver_scene_event(self, self.events[-1])

    def click(self, x, y):
        """A left click, seen by RunClicks on the next tick: the button is down for that frame
        only (a fresh press: +0x2DB reads up) and up again from the frame after."""
        self.pending = (x, y)

    def modal(self):
        """g_ShlGlobals+0x4D8 (the modal dialogs up) or +0x4DC (a popup menu tracked): the mouse messages
        do nothing and no button is sampled.  [ORIG-BUG OB-261]: a button let go meanwhile stays down."""
        shl = getattr(self, 'shl', None)
        return shl is not None and bool(getattr(shl, 'f4D8', 0) or getattr(shl, 'f4DC', 0))

    def press(self, x, y, button='left'):
        """WM_LBUTTONDOWN 0x004734B8 (PetzApp::DoWndProc 0x00472D90): PetzApp+0x2C = 1, seen by the next
        frame's PrepareDrawFrame; already set (its WM_LBUTTONUP never came): first cleared and a
        PetzApp::DoDrawFrame run at once (0x004734F3).  WM_RBUTTONDOWN 0x00473540 (button 'right'): the same
        with +0x2D."""
        if self.user is not None and self.user.message(self, 'button', x, y):     # Oberon::HandleWindozMessage first
            return
        self.at = (x, y)
        if self.modal():
            return
        k = 'rdown' if button == 'right' else 'down'
        run = self
        if getattr(self, k):
            setattr(self, k, False)
            if self.session is not None:
                self.session.step()                  # PetzApp::DoDrawFrame 0x004728D0 (no shell requests)
                run = self.session.run
            else:
                self.step()
        setattr(run, k, True)

    def release(self, x, y, button='left'):
        """WM_LBUTTONUP 0x0047351B: PetzApp+0x2C = 0 (WM_RBUTTONUP 0x0047359B: +0x2D)."""
        self.at = (x, y)
        if self.modal():
            return
        if button == 'right':
            self.rdown = False
        else:
            self.down = False

    def dblclick(self, x, y, button='left'):
        """WM_LBUTTONDBLCLK 0x0047347F, what Windows sends for the second press of a double click (the window
        class has CS_DBLCLKS, 0x00475E90): PetzApp+0x2E = 1 and +0x2C = 0, so that press is no press and
        picks nothing up [ORIG-BUG OB-262].  WM_RBUTTONDBLCLK 0x00473672: +0x2F, +0x2D."""
        self.at = (x, y)
        if self.modal():
            return
        if button == 'right':
            self.rdbl, self.rdown = True, False
        else:
            self.ldbl, self.down = True, False

    def activate(self, on):
        """WM_ACTIVATEAPP 0x00473D30: g_ShlGlobals+0x28 = active (no buttons are sampled while it is clear);
        "Only Sound in Front" (+0x382): XSound::XSoundMuteAll(not active) 0x00467C70, an event (tools/xsound.py);
        activated: XCursor::JumpCutToCursor(0, 0), then the warnings held back (petimport.held_warnings).
        PORT: the force feedback mouse (+0x2CC) is not here."""
        shl = getattr(self, 'shl', None)
        if shl is not None:
            shl.f28 = int(bool(on))
            if shl.f382:
                self.event(None, 'XSoundMuteAll', int(not on))
        if self.user is not None:
            self.user.message(self, 'activate', int(bool(on)))
        if on:
            import cursorsprite as CU
            CU.xcursor(self).jump_cut_to_cursor(0, False)
            if self.session is not None:
                import petimport
                petimport.warn_held(self.session)

    def move(self, x, y):
        if self.user is not None and self.user.message(self, 'move', x, y):
            return
        self.at = (x, y)

    def keydown(self, vk):
        if self.user is not None and self.user.message(self, 'key', vk):
            return
        self.keys_down.add(vk)

    def keyup(self, vk):
        self.keys_down.discard(vk)

    def prepare_draw_frame(self):
        """PetzApp::PrepareDrawFrame(1) 0x00472BC0, from PetzApp::DoDrawFrame 0x004728D0 before
        PetModule::DoDrawFrame: the 10-frame histories shift (+0x2DA -> +0x2DB .., the cursor
        +0x2F8 -> +0x300 ..), +0x2DA = PetzApp+0x2C (the button now), +0x2D0 = +0x2D, the double clicks
        +0x2EE = +0x2E, +0x2E4 = +0x2F: all four 0 unless (g_ShlGlobals+0x28 (active) or +0x274 == 5)
        and +0x4D8 / +0x4DC are clear.  Then +0x2E = +0x2F = 0: a double click is kept for the next
        frame, a press is not, so one let go again before the frame is never seen [ORIG-BUG OB-260].
        The cursor = GetCursorPos in the window now, not where the click was.  click(): the button
        reads down this frame and up the last."""
        shl0 = getattr(self, 'shl', None)
        ok = not self.modal() and (shl0 is None or bool(getattr(shl0, 'f28', 1)) or shl0.f274 == 5)
        self.button_prev = self.button
        if self.pending is not None:
            self.at = self.pending
            self.button, self.button_prev, self.down = ok, False, False
            self.pending = None
        else:
            self.button = ok and self.down
        rbutton, ldbl, rdbl = ok and self.rdown, ok and self.ldbl, ok and self.rdbl
        self.ldbl = self.rdbl = False
        self.cursor = self.at
        self.mouse = self.cursor if self.button and not self.button_prev else None
        self.lhist = [int(self.button), int(self.button_prev)] + self.lhist[1:9]
        self.rhist = [int(rbutton)] + self.rhist[:9]
        self.chist = [tuple(self.cursor) if self.cursor is not None else self.chist[0]] + self.chist[:9]
        self.mouse_hist = self.chist[:3]
        shls = [self.shl] if self.case is not None or self.session is not None else []
        for b in self.beh.values():
            br = getattr(b, 'brain', None)
            if br is None:
                continue
            if br.shl not in shls:
                shls.append(br.shl)
        for shl in shls:
            shl.b2DA, shl.b2DB, shl.b2DC, shl.b2DD = self.lhist[:4]
            shl.b2D0, shl.b2D1 = self.rhist[:2]
            shl.b2EE, shl.b2E4 = int(ldbl), int(rdbl)
            (shl.f2F8, shl.f2FC), (shl.f300, shl.f304) = self.chist[:2]
        self.set_cursor_draw_point(*self.chist[0])

    def set_cursor_draw_point(self, x, y):
        """PetModule::DoDrawFrame 0x0056F3C0 first: g_CursorSprite->SetDrawPointForSpriteOnly(
        g_ShlGlobals+0x2F8, +0x2FC) (vslot 0x2DC, CursorSprite 0x00533740 -> AlpoSprite::SetDrawPoint
        0x00522220): the rect moves by the point minus its centre (C division).  Its ClipToPlaypen
        does nothing (the ctor 0x005333A0 clears +0x3665) and its 0-size rect stays 0-size: the
        cursor sprite's rect is [x, y, x, y] and its draw point (x, y)."""
        r = self.cursor_rect
        dx = x - S.cdiv(r[0] + r[2], 2)
        dy = y - S.cdiv(r[1] + r[3], 2)
        self.cursor_rect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]

    def cursor_point(self):
        """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34) of g_CursorSprite: its rect's centre."""
        r = self.cursor_rect
        return S.cdiv(r[0] + r[2], 2), S.cdiv(r[1] + r[3], 2)

    def update_filmstrip_and_rect(self, p):
        """AlpoSprite::UpdateFilmstripAndRect 0x005220F0: at most once per RunAlways."""
        if not p['armed']:
            return
        if 'toy' in p and p['id'] not in self.beh and self.session is not None:
            import caseshelf as CS                   # PORT: a toy host on the case's shelf: its own run's
            o = CS.owner_run(self.session, p)
            if o is not None and o is not self and p['id'] in o.beh:
                o.update_filmstrip_and_rect(p)
                return
        p['armed'] = False
        if p['player'] is None:
            return
        r = list(p['rect'])
        if p['player'].update(r, self.rng):
            if 'toy' in p:                           # SetDrawRect 0x005221C0: +0x3BD0, clip
                from toybeh._foley import set_draw_rect
                set_draw_rect(self, p, r)
                h = p['vars'].get('host_toy')
                hb = self.beh.get(h['id']) if h is not None else None
                if hb is not None:
                    # its host an AlpoSprite (0x0052214F): the host's FixRects(1) (0x0052219F).
                    hb.fix_rects(self, h, True)
                elif p['vars'].get('shelf_host') is not None:      # just put on a shelf (tools/caseshelf.py)
                    p['vars']['shelf_host']()
                elif p['vars'].get('in_case') and self.session is not None:
                    self.session.case.fix_rects(True)              # (a brush taken from a Paint Can on its shelf)
            else:
                p['rect'] = r                        # the props' clip is off (+0x3665 = 0)
                p['xs_dirty'] = p['xs_whole'] = True     # SetDrawRect's SetDirty(true)
                if hasattr(self.beh.get(p['id']), 'prop_fix_rects'):
                    p['vars']['moved'] = True        # SetDrawRect's +0x3BD0 (read by its FixRects)
        p['frame'] = p['player'].cur
        if 'toy' in p:                               # FixRects(0) (vslot 0x1B0): AlpoSprite's is
            self.beh[p['id']].fix_rects(self, p, False)   # empty, as the props' all are but
        elif hasattr(self.beh.get(p['id']), 'prop_fix_rects'):  # the wanted poster's (scenebeh/Wild_West)
            self.beh[p['id']].prop_fix_rects(self, p, False)

    def in_area(self, p):
        """p is in the current area's host list (identity, not dict equality)."""
        return any(q is p for q in self.area)

    def move_to_area(self, p):
        """Oberon::MoveAlpoToHere 0x0054A5D0 -> Host::AddAlpo 0x0053E570: appended."""
        if any(q is p for q in self.crib):           # Host::RemAlpo(Crib) 0x0053E760
            self.crib[:] = [q for q in self.crib if q is not p]
            self._rem_in_host(p)
        if not self.in_area(p):
            self.area.append(p)
            self._add_in_host(p)
        self.renumber()

    def move_to_crib(self, p):
        """Oberon::MoveAlpoToHost(p, GetArea("Crib")) 0x0054A610.  Host::RemAlpo from the current
        area calls Area::RemAlpoExtraCode 0x005286B0 -> XSprite::FixStage 0x00468570; from a pet's
        or a toy's Host (what it holds deleting itself), or the case, tools/hold.py rem_alpo."""
        if self.in_area(p):
            if self.xstage is not None:
                self.xstage.fix_stage(p)
            self.area_remove(p)
            self._rem_in_host(p)
        elif p.get('vars', {}).get('host_pet') is not None or p.get('vars', {}).get('host_toy') is not None \
                or p.get('vars', {}).get('in_case'):
            import hold
            hold.rem_alpo(self, p)
        if not any(q is p for q in self.crib):
            self.crib.append(p)
            self._add_in_host(p)
        self.renumber()

    def area_remove(self, p):
        """Host::RemAlpo 0x0053E760's removal from the area's array: the slot goes NULL, the array
        is compacted only by the next FixZOrder (Host::FixZOrder / GetHostList).  The port removes
        the entry and remembers it for the Host passes going on (step: they skip it, as the
        original's NULL slot)."""
        self.area[:] = [q for q in self.area if q is not p]
        self.gone.append(p)

    def _rem_in_host(self, p):
        """Host::RemAlpo 0x0053E760 ends with the sprite's RemInHostExtraCode(host, NULL, NULL)
        (vslot 0x204): only the toys' does anything here (AlpoSprite's acts on a pet holder)."""
        b = self.beh.get(p['id'])
        if 'toy' in p and b is not None:
            b.rem_in_host_extra(self, p, None, None)

    def _add_in_host(self, p):
        """Host::AddAlpo 0x0053E570 ends with AddInHostExtraCode(host) (vslot 0x200); the Crib
        and every playscene are Areas, InitHost(EOpen 3)."""
        b = self.beh.get(p['id'])
        if 'toy' in p and b is not None:
            b.add_in_host_extra(self, p, 3)

    # -- the tick ------------------------------------------------------------------------
    def _pass(self):
        """A Host pass over the area (Host::RunClicks 0x0053D0E0 / RunAlways 0x0053D150 / RunUpdate
        0x0053D1B0): the children last first, the count read once (what is appended meanwhile is
        not visited), a slot Host::RemAlpo emptied meanwhile skipped (`gone`; area_remove)."""
        snap = list(self.area)
        self.gone = []
        for i in range(len(snap) - 1, -1, -1):
            p = snap[i]
            if any(q is p for q in self.gone):
                continue
            yield p

    def run_always_one(self, p):
        """A sprite's Host vslot 4 RunAlways: an override (it calls AlpoSprite's), else
        AlpoSprite::RunAlways 0x00521680: Host::RunAlways on its own children first (a pet or a
        mouse: what it holds, tools/hold.py), then UpdateFilmstripAndRect re-armed."""
        if 'pet' in p or p.get('mouse'):
            import hold
            hold.host_run_always(self, p)
        b = self.beh.get(p['id'])
        if b is not None and hasattr(b, 'run_always'):
            b.run_always(self, p)
        else:
            alpo_run_always(p)

    def step(self):
        self.tick += 1
        if self.case is not None:
            self.shl.f360 = self.tick                # g_ShlGlobals+0x360, the frame counter
        self.prepare_draw_frame()
        self.run_frame()

    def run_frame(self):
        """Oberon::Run 0x0054A260 on this area, then FixZOrder, DrawSprites and
        Oberon::FixShouldIBeDeleted (the session calls it after its own frame start).  XCursor::Update
        0x00434BB0 first (PetModule::DoDrawFrame 0x0056F448 calls it just before Oberon::Run);
        g_CursorSprite's RunUpdate in the RunUpdate pass (tools/cursorsprite.py: PORT, the cursor is
        not in the area's list, its slot is run_update_slot)."""
        import cursorsprite as CU
        CU.xcursor(self).update()
        self.number_sprites()                        # Oberon::Run 0x0054A260 first
        for p in self._pass():                       # RunClicks
            b = self.beh.get(p['id'])
            if b is not None and hasattr(b, 'click'):
                b.click(self, p)
        for p in self._pass():                       # RunAlways (vslot +4 of the Host part)
            self.run_always_one(p)
        log_rect(CU.get(self).vars, self.cursor_rect)   # the cursor's own (nothing else reads its other fields)
        slot = CU.run_update_slot(self)              # RunUpdate, the cursor between slot - 1 and slot
        snap = list(self.area)
        self.gone = []
        for i in range(len(snap) - 1, -1, -1):
            if i == slot - 1:
                CU.run_update(self)
            p = snap[i]
            if any(q is p for q in self.gone):
                continue
            b = self.beh.get(p['id'])
            if b is not None:
                b.update(self, p)
        if slot == 0:
            CU.run_update(self)
        self.gone = []
        g = getattr(self.session, 'banner', None)    # Area::RunUpdate 0x005272C0 after its children; not a
        if g is not None and not self.name.endswith('Trn') \
                and (self.user is None or self.user.banner):  # TransitionArea's 0x0052A210; the screen saver's
            g.area_run_update(self)
        if self.mod and hasattr(self.mod, 'update'):
            self.mod.update(self)
        self.fix_zorder()
        # GetHostList(area, Match(), 0x10) 0x0054B930 -> XStage::DrawSprites 0x00469830
        if self.stage is not None:
            self.draw_stage()
        self.fix_should_i_be_deleted()
        self.release_user_grab()
        CU.cursor_reload(self)                       # PetModule::DoDrawFrame 0x0056F4CB

    def release_user_grab(self):
        """Oberon::Run's end (after FixShouldIBeDeleted): neither button down (+0x2DA, +0x2D0) and
        AlpoSprite::s_UserGrab_ptr 0x00643204 still set (a sprite whose own RunClicks did not let go: one
        left behind in another area, in a host that runs none) -> its SetGrabbing(NULL, NULL) (vslot
        0x224), s_UserGrab = NULL."""
        g = self.vars.get('sUserGrab')
        if g is None or self.lhist[0] or self.rhist[0]:
            return
        if 'pet' in g:
            b = getattr(g['pet'], 'brain', None)
            if b is not None:
                b.set_grabbing(None, 0)
        elif g.get('mouse_obj') is not None:
            g['mouse_obj'].set_grabbing(None)
        else:
            from toybeh._grab import set_grabbing
            set_grabbing(self, g, None, None)
        self.vars['sUserGrab'] = None

    def number_sprites(self):
        """Oberon::Run's first call, 0x0054A160: GetHostList(area, Match(), 2) (0x0048B340: every
        sprite in the area and, depth first, the sprites they host; Match drops the ones flagged
        SetShouldIBeDeleted) and each one's +0x3B98 = its index (the AlpoSprite ctor's -1 until
        then).  GetIsBefore 0x00521AD0 / GetIsBehind 0x00521C00 compare it (the toy physics'
        is_before).  A pet's Host (what it holds: tools/hold.py) is recursed into."""
        import spritesearch as SS
        out = []
        SS.get_host_list(SS.area_host(self), out, SS.Match(), SS.F_ALL, self)
        for i, q in enumerate(out):
            q.setdefault('vars', {})['s3B98'] = i

    def add_h(self, p):
        """AlpoSprite::GetAddH 0x00523B60: 0 unless the physics state +0x3C18 is 0 or 3 (flying); then how
        far the horizon over its rect (area vslot 0x70) is below its ground rect's bottom +0x3C14, >= 0."""
        v = p.get('vars') or {}
        if v.get('s3C18', 1) not in (0, 3) or 's3C08' not in v:
            return 0
        h = self.surface.lowest_horizon(p['rect'][0], p['rect'][2]) if self.surface is not None else 0
        return max(0, h - v['s3C08'][3])

    def fix_zorder(self, force=False):
        """Host::FixZOrder 0x0053E260 on the area; at its end each child's own Host is sorted too (0x0053E46F,
        never forced; a slotted one, the pets' and the case's, is left alone 0x0053E2A1).  g_CursorSprite is in
        the list (cursor_slot): what sorts past the cursor's point stops at it."""
        import cursorsprite as CU
        i, r = CU.run_update_slot(self), self.cursor_rect
        c = {'id': 'cursor', 'rect': list(r), 'z': 0, 'flag': False, 'zfix': None, 'zmode': None}
        out = S.fix_zorder(self.area[:i] + [c] + self.area[i:], force, self.add_h)
        i = next(k for k, q in enumerate(out) if q is c)
        self.before_cursor, self.area = out[:i], out[:i] + out[i + 1:]
        for p in self.area:
            self._fix_host(p)

    def cursor_slot(self):
        """PORT: g_CursorSprite is an area's child (Area::RealGoToArea 0x00528108 appends it) but not in
        `self.area`: how many of the list are before it, from where the last FixZOrder left it."""
        for i, p in enumerate(self.area):
            if self.before_cursor is not None and not any(q is p for q in self.before_cursor):
                return i
        return len(self.area)

    def _fix_host(self, p):
        v = p.get('vars') or {}
        kids = v.get('hosted')
        if not kids or v.get('slotted'):
            return
        kids[:] = S.fix_zorder([q for q in kids if q is not None], False, self.add_h)
        for q in kids:
            self._fix_host(q)

    def renumber(self):
        """Oberon::AddAlpo 0x0054A46B, MoveAlpoToHere 0x0054A5F8, MoveAlpoToHost 0x0054A639 and MoveCase
        0x0054A677 all end with 0x0054A160 again: the current area's sprites renumbered, so what was
        moved in the middle of a frame is compared (GetIsBefore) by its new place at once."""
        cur = self
        if self.session is not None:
            a = getattr(self.session, 'current', None)
            cur = a.run if a is not None else None
        if cur is not None:
            cur.number_sprites()

    def draw_stage(self):
        """XStage::DrawSprites 0x00469830 on the area's list (tools/xstage.py), or with stage
        'full' the port's whole composition (background, then S.draw_sprites).  The list is GetHostList's
        (0x0054B930): Match::ScreenAlpo 0x00545980 passes over a sprite flagged by SetShouldIBeDeleted
        (vslot 0x68), e.g. the baby its mother's DetachSprites put back into the area as both go home."""
        area = [q for q in self.area if not q.get('vars', {}).get('delete')]
        if self.xstage is not None:
            self.xstage.draw_sprites(area, self.st, self.tick)
        else:
            port = bytearray(self.bg)
            S.draw_sprites(port, area, self.st)
            self.screen = port

    def fix_should_i_be_deleted(self):
        """Oberon::FixShouldIBeDeleted 0x0054A690, after XStage::DrawSprites: the sprites
        SetShouldIBeDeleted put in the Crib (+0x1C8, vslot 0x68 GetShouldIBeDeleted) are
        collected, then each one's scalar deleting destructor runs: ~AlpoSprite 0x00520D90
        (g_ShlGlobals+0x2D clear, as in play) PushEventToAllPetz(0xB, it, it, it) (every other pet:
        +0x4B58 = 1, HandleSpriteDestroyed), Oberon::RemAlpo; then ~XSmartObject 0x004291E0 empties
        every smart pointer to it (XDLink: `dlinks`, e.g. a travel scene's host in
        tools/hostchar.py, and the pets' pointers: petbrain Brain.sprite_freed).  A flagged pet with
        a dependent (+0x4904): the first pet of g_PetSpriteList with that id is listed before it when it
        is not flagged itself (0x0054A6FA .. 0x0054A783); no such pet: the original calls vslot 0x68 on
        NULL [ORIG-BUG OB-61] (here: a 'bug' event)."""
        import petsensors as PS
        import born as BO
        # the scan is g_Oberon+0x4C (every AddAlpo'd sprite, 0x0054A6C9): a pet flagged and then
        # moved out of the Crib again (InitPetSprite's AddAlpo / MoveAlpoToHere after
        # LearnAboutSelf's SetShouldIBeDeleted: tools/born.py, the mother of a grown-up baby) goes too
        for b in PS.pet_brains(self):
            s = b.pet.s
            if s.get('vars', {}).get('delete') and s not in self.crib and hasattr(b, 'leave_host'):
                b.leave_host()
                self.crib.append(s)
        # and a toy (a mist sprayed in the very tick its bottle was put back into the Toy Closet)
        for q in [q for q in self.area if 'toy' in q and q['vars'].get('delete')]:
            self.area_remove(q)
            self.crib.append(q)
        for p in sorted((q for q in self.crib if q.get('vars', {}).get('delete')), key=lambda q: q.get('alpo_n', 0)):
            b = getattr(p.get('pet'), 'brain', None)
            if getattr(b, 'f4904', -1) != -1:
                o = next((q for q in BO.pet_sprite_list(self) if q.pet_id == b.f4904), None)
                if o is None:
                    b.ev('bug', 'FixShouldIBeDeleted: no pet has the id +0x4904', b.f4904)
                elif not o.pet.s.get('vars', {}).get('delete'):
                    self.free_pet(o)
            if any(q is p for q in self.crib):       # else freed with its dependent (~PetSprite)
                self.free_sprite(p)

    def free_pet(self, b):
        """The scalar deleting destructor of a pet wherever it is (~AlpoSprite's Oberon::RemAlpo)."""
        s = b.pet.s
        if not any(q is s for q in self.crib):
            b.leave_host()
            self.crib.append(s)
        self.free_sprite(s)

    def free_sprite(self, p):
        """The scalar deleting destructor of a sprite in the Crib (see fix_should_i_be_deleted).  A pet
        that is someone's dependent (+0x4906): ~PetSprite 0x0054C88C first deletes the pet of
        g_PetSpriteList with that id, its mother, there and then."""
        import born as BO
        mum = getattr(getattr(p.get('pet'), 'brain', None), 'f4906', -1)
        if mum != -1:
            m = next((q for q in BO.pet_sprite_list(self) if q.pet_id == mum), None)
            if m is not None:
                self.free_pet(m)
        self.crib[:] = [q for q in self.crib if q is not p]
        b = self.beh.get(p['id'])
        if self.session is not None and hasattr(b, 'freed'):     # the class dtor's own part (Xmas Tree, ...)
            b.freed(self.session, self, p)
        elif self.session is None and hasattr(b, 'free_own'):    # what of it needs no registry
            b.free_own(self, p)
        self._destroyed(p)
        self.event(p, 'freed')

    def _destroyed(self, p):
        """~AlpoSprite 0x00520D90 (event 0xB) and ~XSmartObject 0x004291E0."""
        import petsensors as PS
        import cursorsprite as CU
        if self.vars.get('sUserGrab') is p:                       # 0x00520DE5: s_UserGrab = NULL (a held bubble bursts)
            self.vars['sUserGrab'] = None
        if self.session is None or not self.session.shl.f2D:      # 0x00520E33: not while shutting down
            b = getattr(p.get('pet'), 'brain', None)              # ~PetSprite 0x0054CA7B: its own three points go first
            for q in (getattr(b, n, None) for n in ('f4B00', 'f4AF0', 'f4AE0')):
                if q is not None:
                    PS.push_event_to_all_petz(self, 0xB, q, q, p)
            PS.push_event_to_all_petz(self, 0xB, p, p, p)
        for f in p.pop('dlinks', ()):
            f()
        run = getattr(p.get('pet'), 'run', None) or self          # a pet left in the area before this one: that one's
        run.beh.pop(p['id'], None)
        for b in PS.pet_brains(self):
            b.sprite_freed(p)
        # ... a toy's grabber, last frame's and the pending one (+0x3C34 / +0x3C44 / +0x3C54): a toy its host drops
        # as it goes is not GetDropped; and its z-fix (+0x3B80)
        for q in self.area + self.crib:
            v = q.get('vars') or {}
            for k in ('s3C40', 'f3C50', 'f3C60', 's3B8C'):
                if v.get(k) is p:
                    v[k] = None
                    if k == 's3B8C':
                        q['zfix'] = q['zmode'] = None
        for m in getattr(self.session, 'mice', None) or ():
            m.sprite_freed(p)
        CU.sprite_freed(self, p)

    def delete_alpo(self, p):
        """A sprite's scalar deleting destructor called directly (vslot 0 (1): the DLLs' KillTempAlpo
        on a toy of theirs), wherever it is: ~AlpoSprite's Oberon::RemAlpo takes it out of its host
        first (the carrying case: tools/caseshelf.py)."""
        if p['vars'].get('in_case'):
            import caseshelf as CS
            CS.move_alpo_to_here(self.session, self, p)
        self.move_to_crib(p)
        self.free_sprite(p)

    def snapshot(self):
        return [[p['id'], p['frame'], list(p['rect'])] for p in self.area]

    def compose(self, pal=None, it=None):
        if pal is None:
            pal = S.P.game_palette('8bpp')
            it = S.P.build_itable(pal)
        port = bytearray(self.bg or S.W * S.H) if self.user is not None else S.background(self.res_dir, self.sc['background'], pal, it)
        S.draw_sprites(port, self.area, self.st)
        return port


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('scene')
    ap.add_argument('--ticks', type=int, default=100)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--tick0', type=int, default=0)
    ap.add_argument('--flag', action='append', default=[])
    ap.add_argument('--choice', action='append', default=[])
    ap.add_argument('--product', type=int, default=2)
    ap.add_argument('--png', type=int, help='write gfx/scene/<scene>_t<N>.png at tick N')
    ap.add_argument('--click', action='append', default=[], help='T:X,Y = click at (X, Y) before tick T')
    ap.add_argument('--stage', choices=('dirty', 'full'), help='draw each frame (--png writes the screen)')
    a = ap.parse_args(argv)
    sc = S.load_scene(a.scene)
    st = S.default_state(sc, a.product)
    for f in a.flag:
        k, _, v = f.partition('=')
        st['flags'][k] = S.parse_value(v) if v else True
    for c in a.choice:
        k, _, v = c.partition('=')
        st['choices'][k] = S.parse_value(v)
    run = SceneRun(a.scene, st, a.seed, a.tick0, stage=a.stage)
    clicks = {}
    for c in a.click:
        t, _, xy = c.partition(':')
        clicks[int(t)] = tuple(int(v) for v in xy.split(','))
    for t in range(a.ticks):
        if run.tick + 1 in clicks:
            run.click(*clicks[run.tick + 1])
        run.step()
        changed = [x for x in run.snapshot() if x[0] in run.beh]
        print(run.tick, json.dumps(changed))
        if a.png == run.tick:
            pal = S.P.game_palette('8bpp')
            port = run.screen if run.screen is not None else run.compose(pal, S.P.build_itable(pal))
            out = os.path.join(S.ROOT, 'gfx', 'scene', '%s_t%d.png' % (a.scene, run.tick))
            os.makedirs(os.path.dirname(out), exist_ok=True)
            S.A.save_indexed(out, S.W, S.H, [bytes(port[y * S.W:(y + 1) * S.W]) for y in range(S.H)], pal)
            print('wrote', out)
    for e in run.events:
        print('event', e)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
