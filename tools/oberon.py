#!/usr/bin/env python3
"""The session: Oberon (g_Oberon 0x00643AC0) and the frame of PetModule::DoDrawFrame 0x0056F3C0
over every area (docs/reverse-engineering/shell.md §4), mirrored by faithful/oberon.js.

  python tools/oberon.py [--ticks N] [--seed S] [--goto T:NAME ...]   -> per-frame log

Model:
- `Oberon(...)` is Oberon::InitOberon 0x00549150 at start-up: the case (Sprite_Case ctor: 9 rand()
  draws), g_Hart (tools/hart.py, into the Crib, no draws), the tips bar (tools/banner.py, likewise), Family Room, Adoption Center, Clothes Closet, Toy Closet, Editor, then the exe areas
  (Area_ScreenSaver, Area_Fullscreen, Area_Playpen: tools/exeareas.py), then Oberon::LoadArea
  0x0054AD90: every other installed area in DownloadInfo's order (tools/shell.py Downloads: by
  name), each a SceneRun(session=self) built once (DLL ctor, RealFillOnce toys, the RealInitArea
  tail) and never rebuilt: an area keeps its toys, props and timers between visits.  Then
  "Oberon's Area" (registry, default "Family Room"; strcmp over the table, unknown -> Family
  Room, as the catch path 0x00549811 also does) becomes current and pending and its GoToArea runs
  directly (no exit, no RunTransitions).  Then (PetzApp::Init step 31/32) Number Times Run + 1 and,
  with no adopted pet, GoToAreaByName("Adoption Center"): the first frame is a switch frame.
- `go_to_area_by_name` = Oberon GoToAreaByName 0x0054AF90: pending = the area whose name
  (area+0x322) strcmp-equals, else NULL (no switch).
- `step` = one PetModule::DoDrawFrame 0x0056F3C0: PetzApp::PrepareDrawFrame (before it) and the
  cursor sprite's SetDrawPoint (SceneRun.prepare_draw_frame), RunTransitions 0x0054A090 (a switch
  ends the frame: no frame counter increment, no Oberon::Run, nothing drawn), g_ShlGlobals+0x360
  += 1, CheckForPetToComeOut 0x0056EC60 (tools/petcase.py), XCursor::Update 0x00434BB0 (its only
  rand() is Stack::ResolveRand for a cursor animation's random frame; the port's cursor plays no
  stored animation: no draws), Oberon::Run 0x0054A260 on the current area (SceneRun.run_frame).
  A transition scene's GoToAreaByName (its 'goToArea' event) sets pending for the next frame.
- `run_transitions`: old ExitArea (exit_area), FixShouldIBeDeleted, previous = old, current =
  pending, new GoToArea (go_to_area), FixShouldIBeDeleted.
- `exit_area` = the DLL override's own part (Adoption Center 0x10001CA0: Sprite_Adpt::KillPetz,
  then straight to Area::RealExitArea; Arabia, Gypsy Circus, Snow Scene, South Seas Island, Wild West:
  DismissHost, tools/hostchar.py dismiss_host) -> DownloadArea::RealExitArea 0x005299B0 (XSoundStopAll) ->
  Area::RealExitArea 0x005282D0: KillTempAlpo; every sprite of the area recursively: FixSound
  (PORT: sounds are events), a pet ResetPet (reset_pet), a toy with adj 5 == 100 +0x3CA8 = 0;
  g_Hart to the Crib (tools/hart.py); HidePetz 0x00528440.  A Trn: TransitionArea::RealExitArea
  0x0052A3B0 (KillTempAlpo, Hart) only.
- `hide_petz` = Area::HidePetz 0x00528440: nothing when no pet is a direct child; else the old
  s_PetzList pets get SetShouldIBeDeleted(1), s_PetzList = the area's pets, and the case's
  GetIconList 0x0055EF30 (its 2 pet buttons) when it is in this area (Sprite_Adpt's: PORT).
- `go_to_area` = the DLL RealGoToArea -> Area::RealGoToArea 0x005280D0: +0x274 = GetShlMode (0 in
  the Adoption Center, 2 else), LoadBackground (the stage's tile: a full redraw), InitTempAlpo,
  Oberon::MoveCase 0x0054A650 if GetMoveCase (false in the Adoption Center), MovePetz 0x005285F0
  if GetMovePetz (same), FixSpritesOffscreen 0x0054A9A0, FixZOrder(true).  A Trn:
  TransitionArea::RealGoToArea 0x0052A2A0 (GetShlMode, its counter, LoadBackground,
  InitTempAlpo, FixSpritesOffscreen, FixZOrder(true); no case, no pets).
- `move_petz` = Area::MovePetz: each s_PetzList pet Oberon::MoveAlpoToHere(pet, -1) and
  SwitchToNewEnvironment 0x0051B700 (tools/hostchar.py, with reset_pet), the case's SetIconList
  0x0055F030, both lists emptied.

The toys (tools/caseshelf.py): InitCase fills the case's shelf (Host::InitFillOnce ->
Sprite_Case::RealFillOnce, then LoadToyz: the toys saved at the last quit, each MoveAlpoInside with
its draw), each area's RealInitArea the same with its DLL's RealFillOnce (the scene JSON's toys) and
LoadToyz; `quit` ends with every host's SaveToyz.  The toys made before any area exists live in
`crib_run`, a SceneRun over the Crib.

rand() draws, in order: start-up: the case ctor (9), its LoadToyz (one per saved toy), each area's
DLL ctor / RealInitArea draws in the table order above, then the
first area's RealGoToArea / InitTempAlpo (Family Room: the window's percentChance(25)).  A switch:
the exit's draws (a host leaving with something in its mouth: 1, DetachSprites' angle), the new area's DLL RealGoToArea (Adoption
Center: the door delay ((rand()>>2) % 5 + 15) * 14, none on a first run at frame 0), its
InitTempAlpo (Family Room 1; Kitchen 9 + 2 + 2 + 4 + 4 shelf jitter, 2 windows, the sink), then
per moved pet SwitchToNewEnvironment: GetHaulToPoint (2) and the y rand2 (1).  Per frame:
CheckForPetToComeOut's (tools/petcase.py), then the area's.

The shell around the frame (tools/adoption.py, tools/petmodule.py):
- `timer_frame` = PetzApp_TimerFrame 0x00473B30 (one per WM_TIMER): g_DlgGlobals+0x34 > 0 (the
  timer messages each DialogBoxParam asks to skip) -> decrement, nothing else; else DoDrawFrame
  (`step`) then PetzApp::HandleShlRequests 0x00472950 (`handle_shl_requests`: the CommandList,
  request 4 RunAdoptCertificate, 9 TrackPopupMenu (HandleTrackPopupMenu 0x00475B30: +0x4DC = 1),
  others logged).
- A modal dialog, message box or popup menu is a task (a generator yielding UI requests): `ui` is
  the request waiting for the user, `answer(value)` resumes it.  The frames go on meanwhile (the
  modal loops dispatch WM_TIMER; +0x4D8 / +0x4DC keep pets from coming out).  PORT: a WarnErr box
  asked for inside a frame (RunClicks) opens after that frame.
- A menu pick or an accelerator is a WM_COMMAND (`wm_command`): PetzApp::DoWndProc 0x00472D90 gives
  every message to Oberon::HandleWindozMessage 0x0054AAB0 first (`handle_windoz_message`): ids
  3000..3999 in the Adoption Center -> Sprite_Adpt::LoadPetz(id, true, true); else
  ThisPetIsStillHere(id) -> Sprite_Case::LoadPetz(id, true, true, true) (vslot 0x2E0); the rest goes
  to PetzApp_DoWMCommand 0x004740A0 (tools/gotomenu.py do_wm_command: the Go To ids, "Trn",
  DIALOG 215).  `accelerator(code)` = WinMain's TranslateAccelerator(table 125) between frames
  (none while a modal loop runs).  The Go To menu: tools/gotomenu.py (BuildGotoMenu at
  InitOberon, PickArea from the case's ButtD / Sprite_Adpt).
- The camera (the case's ButtC: shell request 5, HandleShlRequest_Photo 0x00475A90): with no
  photo dialog up (g_DlgGlobals+0x28 / +0x24 zero) g_DlgGlobals+0x29 = 1; the next TimerFrame
  (0x00473B9B) calls DoPhotoDialog(g_DlgGlobals+0x38) 0x004880F0 before DoDrawFrame and clears
  +0x29 unless Camera Movie Mode (shl+0x37A).  PORT: DoPhotoDialog is an event ('photo', kind)
  (faithful/index.html shows a snapshot of the screen); its PushEventToAllPetz(0x30) is not sent.
- start-up: CShlGlobals::LoadGlobals' tail: "Time Last Launched" -> +0x358, +0x35C = a new day
  (localtime's tm_yday differs), LoadAdoptedPets from `store` ("\Adopted Petz\"), "Time Last
  Launched" = now; after Init, shl+0x2C = 1.  `quit` = PetzApp::Cleanup's saves.

PORT: the stream at InitOberon stands for srand(timeGetTime() / 17) (InitMath) and the draws
before it (XStage's circle lookup, the PlanSwitchSprite ctor), or `uptime` makes them; the MouseSprite made after
InitOberon (tools/mice.py) reseed with Randomize at each Linez load: `reseed` (None: no reseed,
the stream goes on).  Not built: the Editor (going there is refused with an 'unported' event).  The cursor sprite, the menu icons, the Petz Photo
dialog, the window placement and size checks: none modelled.
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.append(HERE)
sys.setrecursionlimit(max(sys.getrecursionlimit(), 20000))
import scene as S  # noqa: E402
import sceneanim as SA  # noqa: E402
import shell as SH  # noqa: E402
import spritesearch as SS  # noqa: E402
from goalssv import EngineError  # noqa: E402
from render_ballz import MsvcRand  # noqa: E402
from scenebeh._engine import PLAYPEN  # noqa: E402

FIXED_AREAS = ['Family Room', 'Adoption Center', 'Clothes Closet', 'Toy Closet', 'Editor']
EXE_AREAS = ['Screen Saver', 'Fullscreen', 'Playpen']   # Area_ScreenSaver / _Fullscreen / _Playpen
NOT_BUILT = {'Editor'}       # PORT: extract/scenes/Editor.json has no playscene to build
NO_MOVE = {'Adoption Center'}    # GetMoveCase / GetMovePetz false (AdoptionCenter!0x10001220 / 0x10001230)
# GetShlMode (vslot 0xE4): Area 0x00527090 2; Adoption Center 0; Toy Closet 1 (ToyCloset!0x100011E0)
SHL_MODE = {'Adoption Center': 0, 'Toy Closet': 1}


def scene_dir(name):
    """An area's name (area+0x322, STRING 1000) -> its extract/scenes / res/Area folder."""
    return name.replace(' ', '_')


class AreaEntry:
    """One entry of Oberon's area table (+0x34 / +0x38): the name, its RC1003 kind (+0x314; bit
    5 (32) = a transition scene, bit 6 (64) = GetIsTravelEnv), the SceneRun (None: not built)."""

    def __init__(self, name, kind=0, run=None):
        self.name = name
        self.kind = kind
        self.run = run

    @property
    def trn(self):
        return self.name.endswith('Trn') and getattr(self.run, 'user', None) is None

    def __repr__(self):
        return 'AreaEntry(%r)' % self.name


def process_start(rng, statics):
    """The rand() draws between InitMath's srand (0x0046BAB0) and InitOberon: XStage's circle tables
    (_initStaticCircleLookup 0x0043A390, one set for every sprite of the process) and the one of the
    PlanSwitchSprite ctor 0x00509470 (SBehaviorRegistry::RegisterDefaultPlans)."""
    from render_ballz import CircleTables
    statics['circles'] = CircleTables(rng)
    statics['PlanSwitchSprite+18'] = 4 if (rng.rand() >> 2) % 100 >= 50 else 0x1D


class Oberon:
    def __init__(self, seed=1, registry=None, adopted=(), stage='dirty', product=2, now=0,
                 make_pet=None, reseed=None, states=None, only=None, store=None, work_h=None,
                 intro=False, pictures=None, user_env=None, tz=None, uptime=None, screen=None, desktop=None):
        """seed: the rand() stream at InitOberon (PORT, see the docstring).  uptime: timeGetTime() at the
        start (Windows' uptime in ms) instead: InitMath's srand(it / 17), the draws of the process up to
        InitOberon, every later clock and Randomize (`reseed` too) from it; registry: a
        tools/shell.py Registry (default: empty, a first run); adopted: PetzInfo::
        s_AdoptedPetLoadInfo entries ({'id', 'species', ...}, tools/petcase.py load_petz);
        make_pet(session, run, entry) -> a Brain whose start is deferred (Sprite_Case::LoadPetz
        starts it); states: {area name: scene state} (default the scene JSON's); only: build only
        these areas (a test speed-up; PORT, the others' start-up draws are then missing);
        store: the "\\Adopted Petz\\" folder {file name: bytes} (tools/petmodule.py), kept and
        written to; now: time(NULL) at start-up (seconds); work_h: the work area's height
        (g_ShlGlobals+0x2A0..+0x2A8, BuildGotoMenu's caps; default tools/gotomenu.py WORK_AREA_H);
        screen: the screen's (width, height) (GetDeviceCaps in the CShlGlobals ctor 0x004536A0 -> +0x29C..+0x2A8):
        CreateMainWindow 0x0047603F makes it the playpen until the window is shown, so the toys the areas
        make at start-up are clipped to it (Arabia's lamp and basket, at y 900; default the window's 1024 x 768);
        desktop: ((width, height), (width, height)), the screen and its work area: the sizes of the screen saver, the
        Desktop and at most the Playpen (tools/exeareas.py set_desktop; `screen` then too, if not given);
        intro: PetzApp::Init step 29's start-up pages (tools/shellmenu.py startup_intro) as the first
        task (faithful/index.html; the fixtures leave them out).  The user's own files, {name: bytes}: pictures,
        the BMPs chosen for the picture frames (tools/sprite_pict.py load_picture_dialog adds none: the
        page does); user_env, the Playscene Editor's scenes ("\\Resource\\Area\\<name>.env",
        tools/shell.py find_user_areas)."""
        import petmodule as PM
        self.uptime = uptime or 0
        self.rng = MsvcRand(seed if uptime is None else uptime // 17)
        self.statics = {}
        if uptime is not None:
            reseed = uptime // 17
            process_start(self.rng, self.statics)
        self.now = now
        self.reg = registry if registry is not None else SH.Registry()
        self.shl = SH.ShlGlobals().load_globals(self.reg, product, now)
        self.sid_runs, self.more_sids = [], set()  # (new_session_id)
        self.shl.f2C = 0                            # init done: set at the end of PetzApp::Init
        self.shl.f2D = 0                            # shutting down
        self.shl.f240 = self.shl.f240 or ''
        self.dlg = SH.DlgGlobals().load_globals(self.reg)
        self.dlg.f34 = 0                            # timer messages to skip (WM_CREATE: 0)
        self.dlg.f60 = 0                            # the Adopt Petz Now menu's simulated ButtC
        self.dlg.f24 = 0                            # the photo dialog's HWND (none: PORT)
        self.dlg.f28 = 0                            # the photo dialog is up
        self.photo_post = False                     # a message 0x85D waits for it
        self.dlg.f29 = 0                            # a photo asked for (request 5 / space bar)
        self.dlg.f30 = 0                            # in a transition scene (XxxTrn, the journey): no photos (go_to_area)
        self.dlg.photo_def = 1052                   # the photo dialog's default button (DM_SETDEFID)
        self.dlg.photo_bg = None                    # its check box 1055
        self.dlg.photo_cmd = None                   # a WM_COMMAND posted to it
        self.dlg.f38 = 0                            # the last photo kind
        import gotomenu as GM
        self.shl.f2A0 = 0                           # the work area (SetShlRect(&shl+0x29C)): top
        self.shl.f2A8 = GM.WORK_AREA_H if work_h is None else work_h    # bottom
        self.winmenu = None
        self.downloads = SH.Downloads(product, user_env=user_env)
        self.pictures = pictures if pictures is not None else {}
        self.store = store if store is not None else {}
        self.store_runaway = {}
        self.store_returned = {}
        self.store_missing = {}                      # "\\Petz Missing Breedz\\", "\\Invalid Petz II Petz\\"
        self.store_invalid = {}
        self.load_boxes = []                         # LoadAdoptedPets' boxes (tools/petmodule.py)
        self.disk = {}                               # the user's files elsewhere (tools/petimport.py)
        self.last_cleared_error = 0                  # XApex::lastClearedError 0x006416CC
        self.store_pix = {}                          # "%s\\PetzPix\\" (tools/shellmenu.py)
        self.diary_file = None                       # "%s\\Travel Diary.dat" (tools/diary.py), its DlgProc's statics
        self.diary_dlg = None
        self.diary_seq = 0
        self.fun_pack = True                         # the Web Fun Pack is installed (tools/shellmenu.py)
        self.publisher = True                        # and the Petz Publisher
        self.photo = None                            # the modeless photo dialog 135 while it is up
        self.photo_dib = None                        # g_PhotoDIB 0x006424E8
        self.menubar = None
        self.requests = []                          # PetzApp::CommandList (DAT_00641A58)
        self.posted = []                            # WM_USER messages in the queue: they come before the next WM_TIMER
        self.in_frame = False                       # PetzApp+0x10 (g_NoSaveRetryDialog 0x00641A48): DoDrawFrame runs
        # WarnErr's statics: theirError, the two strings, s_ErrorCaptionID, s_ErrorPrologID, s_ErrorIndex, s_ShutOff
        self.werr = {'their': 0, 'args': (), 'caption': 0, 'prologue': 0, 'index': 0, 'shut': None}
        self.tasks = []                             # the modal loops in progress: [generator, its UI request]
        self.pet_serial = 0
        self.made = []                               # the LNZ of each pet new_pet made (the JS kits)
        self.qpc_n = 0
        self.events = []
        self.crib = []              # Area_Crib (RealInitArea 0x005498F0): its host list
        self.area = []              # (the Crib as the case's first parent: not an area)
        self.tick = 0
        self.playpen = PLAYPEN
        screen = screen or desktop and desktop[1]
        self.start_rect = [0, 0, *screen] if screen else list(PLAYPEN)
        self.shl.r2AC = tuple(PLAYPEN)               # g_ShlGlobals+0x2AC..+0x2B8: the playpen rect
        self.adopted = list(adopted)
        self.make_pet = make_pet
        self.states = states or {}
        self.only = only
        self.petz_list = []         # Area::s_PetzList 0x00643260 (brains)
        self.icon_list = []         # Area::s_IconList 0x00643288
        self.current = self.pending = self.previous = None
        if stage not in ('dirty', None):
            raise ValueError("a session's stage: 'dirty' or None")
        self.stage = stage
        self.pal = S.P.game_palette('8bpp')
        self.itable = S.P.build_itable(self.pal)
        S.set_stage_size(1024, 768, (1280, 1024))
        self.desk = self.work = self.playpen_size = None     # (tools/exeareas.py set_desktop)
        if desktop:
            import exeareas as XA
            XA.set_desktop(self, *desktop[0], desktop[1])
        self.xstage = None
        if stage == 'dirty':
            from xstage import XStage
            self.xstage = XStage(bytes(S.W * S.H), PLAYPEN)
        self.areas = []
        last = self.reg.get('Time Last Launched', now)      # LoadGlobals' tail; none: the CShlGlobals ctor's time(NULL) 0x00453A3D
        self.shl.f358 = last
        self.tz = tz or (lambda t: 0)
        self.has_tz = tz is not None
        self.shl.f35C = int(self.localtime(last).tm_yday != self.localtime(now).tm_yday)
        PM.load_adopted_pets(self)
        self.reg.set('Time Last Launched', now)
        self.ssv = SH.SSvGlobals().load_globals(self.reg)     # CSSvGlobals::LoadGlobals 0x00454F90
        PM.set_num_adopted_petz(self)
        self.verify_password = None                  # the screen saver's and the Desktop's outside
        self.desktop_picture = None                  # (tools/exeareas.py)
        self.cursor_hidden = False                   # ShowCursor
        self.ended = False                           # an error ended the game (step)
        self.slideshow = None                        # Petz 4.scr's Slide Show while it is up
        self.init_oberon()
        import shellmenu as SM
        SM.init_menus(self)                         # PetzApp::InitMenus 0x00476090
        if intro:
            g = SM.startup_intro(self)
            if g is not None:
                self.start_task(g)
        import voice as VO                          # VOICE: PetzApp::Init step 21 (tools/voice.py); its
        VO.init_voice(self, warn=intro)             # warnings go above the start-up pages (shown first)
        if self.load_boxes:
            self.start_task(self.show_load_boxes())
        self.starting = bool(intro or self.load_boxes)      # Init has not returned while its boxes are up
        import mice as MI                           # PetModule::InitPetModule 0x0056E390 after
        MI.init_pet_module(self, reseed)            # InitOberon: the 5 MouseSprites (tools/mice.py);
        #                                             each Linez load reseeds (Randomize: `reseed`, PORT)
        # PetzApp::Init step 31 / 32 (docs/reverse-engineering/shell.md §1.3)
        self.shl.f350 += 1
        if self.shl.f387:                            # "Start in Fullscreen": cmdline 2
            self.go_to_area_by_name('Fullscreen')
        elif not self.adopted:
            self.go_to_area_by_name('Adoption Center')
        self.shl.f2C = 1
        import oldpets as OP
        OP.fix_up_v2(self, False)                   # PetzApp::Init's last step (0x00472534)

    def show_load_boxes(self):
        for g in self.load_boxes:
            yield from g

    # -- the shell around the frame -------------------------------------------------------
    def time_now(self):
        """time(NULL) (PORT: the start-up time plus the frames' 30 ms)."""
        return self.now + self.tick * 30 // 1000

    def qpc(self):
        """QueryPerformanceCounter's low dword (PetzInfo+0x9BC; PORT: a counter from the clock)."""
        self.qpc_n += 1
        return ((self.now * 1000 + self.tick * 30) * 3 + self.qpc_n) & 0xFFFFFFFF or 1

    def local_date(self):
        """GetLocalTime (the pledge's date) -> (day, month, year)."""
        t = self.localtime(self.time_now())
        return [t.tm_mday, t.tm_mon, t.tm_year]

    def localtime(self, t):
        """localtime(t) -> a struct_time.  PORT: `tz`(t) = the seconds local time is ahead of UTC (faithful/index.html:
        the browser's zone); without it UTC, so that the fixtures do not depend on the machine."""
        import time as T
        return T.gmtime(t + self.tz(t))

    def wall_clock(self):
        t = self.localtime(self.time_now())
        return t.tm_hour, t.tm_min, t.tm_sec

    def sprite_ids(self, going, but=None):
        """The ids of g_PetSpriteList (every sprite there is, not only the pets), those about to be deleted too if
        `going`, without `but`'s.  PORT: the sprites without an object of their own here (the case's door, the
        cursor, g_EmptySprite, the Editor's lair): `more_sids`."""
        used = [q['sid'] for r in self.sid_runs for q in r.props.values()
                if q is not but and q.get('sid') is not None
                and ('toy' not in q or q['id'] in r.beh and (going or not q['vars'].get('delete')))]
        used += [m.sid for m in getattr(self, 'mice', ())] + list(self.more_sids)
        return [b.pet_id for b in self.all_pets() if going or not b.pet.s.get('vars', {}).get('delete')] + used

    def new_session_id(self, start):
        """GetNewSessionID 0x00526690 over the sprites and s_AdoptedPetLoadInfo; Match::ScreenAlpo 0x00545980
        leaves out what is to be deleted."""
        return SH.get_new_session_id(start, self.sprite_ids(False), [e['id'] for e in self.adopted])

    def push_request(self, kind, data=None):
        """PetzApp::CommandList::Push (ShellRequest {kind, ..})."""
        self.requests.append((kind, data))

    def timer_frame(self):
        """PetzApp_TimerFrame 0x00473B30 -> None (a skipped timer message) or step()'s result."""
        if self.starting:
            # WinMain's SetTimer 0x00471B45 comes after PetzApp::Init 0x00471B23: no frame runs, and none
            # is counted, behind the start-up boxes; Init's end (step 34) clears both dialog counters
            if self.tasks:
                return None
            self.starting = False
            self.shl.f4D8 = 0
            self.dlg.f34 = 0
        self.dispatch_posted()
        if self.dlg.f34 > 0:
            self.dlg.f34 -= 1                       # "Skipping WM_TIMER"
            return None
        if self.dlg.f29 and not self.dlg.f28:       # 0x00473B9B
            self.do_photo_dialog(self.dlg.f38)
            if not self.shl.f37A:
                self.dlg.f29 = 0
        self.photo_message()
        ran = self.step()
        self.photo_message()
        self.handle_shl_requests()
        return ran

    def photo_message(self):
        """The message 0x85D posted to the photo dialog (shell.post_photo), read by the message loop between frames."""
        if self.photo_post:
            self.photo_post = False
            import shellmenu as SM
            SM.photo_pets_changed(self)

    def dispatch_posted(self):
        """The WM_USER messages posted since the last WM_TIMER (which GetMessage gives only with nothing else in the
        queue): PetzApp::DoWndProc 0x00472D90."""
        if self.dlg.photo_cmd is not None and not self.tasks:
            cid, self.dlg.photo_cmd = self.dlg.photo_cmd, None
            self.photo_command(cid, None, self.dlg.photo_bg)
        while self.posted:
            g = self.shl_request(*self.posted.pop(0))
            if g is not None:
                self.start_task(g)

    def handle_shl_requests(self):
        """PetzApp::HandleShlRequests 0x00472950: takes the list, then each request, the next when the box of the one before
        is closed."""
        todo, self.requests = self.requests, []
        if todo:
            self.start_task(self._serve(todo))

    def _serve(self, todo):
        for kind, data in todo:
            g = self.shl_request(kind, data)
            if g is not None:
                yield from g

    def shl_request(self, kind, data):
        """One request -> its modal loop (a generator) or None."""
        if kind == 4:                                   # 0x00472A0B
            adpt = getattr(self.run, 'adpt', None)
            if adpt is not None:
                import adoption
                return adoption.run_adopt_certificate(self, adpt)
        elif kind == 5:                                 # HandleShlRequest_Photo 0x00475A90
            self.handle_shl_request_photo()
        elif kind == 6:                                 # WarnErr::EngineErrorMessage 0x00470B10
            if self.werr['index'] and not self.werr['their']:
                self.werr['their'] = self.werr['index']
            return self._error_box()
        elif kind == 7:                                 # WarnErr::EngineWarningWithShutoff 0x004713B0
            return self._shutoff_box()
        elif kind == 9:                                 # HandleTrackPopupMenu 0x00475B30: WinMenu's is not modal
            self.shl.f4DC = 1
            self.start_task(self._popup(data))
        elif kind == 0xC and data is not None:          # DoLoadPictureDialog (0x00472BA5)
            import sprite_pict as SP
            return SP.load_picture_dialog(self, data)
        else:
            self.event(None, 'shellRequest', kind)
        return None

    def _popup(self, data):
        pick = yield dict(data, kind='menu')
        self.shl.f4DC = 0
        self.shl.f48C = self.shl.f490 = self.shl.f494 = 0
        if pick is not None:
            yield from self.wm_command(pick)

    def wm_command(self, menu_id):
        """A WM_COMMAND through PetzApp::DoWndProc 0x00472D90: Oberon::HandleWindozMessage first
        (0x00472DFB), then PetzApp_DoWMCommand 0x004740A0 (tools/gotomenu.py).  A generator."""
        import gotomenu as GM
        if (yield from self.handle_windoz_message(menu_id)):
            return
        yield from GM.do_wm_command(self, menu_id)

    def accelerator(self, code):
        """WinMain's TranslateAccelerator(ACCELERATOR 125) for a Ctrl+letter typed between frames
        (`code` = the control code, letter - 'A' + 1) -> True when it made a WM_COMMAND.  Inside a
        modal loop (DialogBoxParam, TrackPopupMenu) the main loop's TranslateAccelerator does not
        run: nothing."""
        import gotomenu as GM
        if self.tasks or code not in GM.ACCELERATORS:
            return False
        self.start_task(self.wm_command(GM.ACCELERATORS[code]))
        return True

    def command(self, menu_id):
        """A menu item picked between frames (the main menu's WM_COMMAND, PetzApp::DoWndProc ->
        wm_command); none inside a modal loop.  PORT: the menu's enable state (PetzApp_OnInitMenuPopup
        0x00473E70, e.g. the Cleanup items only in their closet) is the caller's."""
        if self.tasks:
            return False
        self.start_task(self.wm_command(menu_id))
        return True

    def handle_shl_request_photo(self):
        """PetzApp::HandleShlRequest_Photo 0x00475A90 (the space bar's code too): mode != 5 and not
        g_DlgGlobals+0x30: the photo dialog up (+0x28), the main window in front and +0x24 set ->
        to the front, DM_GETDEFID (0x400) and a WM_COMMAND of that default button posted to it;
        else +0x29 = 1."""
        if self.shl.f274 == 5 or self.dlg.f30:
            return
        if self.dlg.f28 and self.dlg.f24:
            self.event(None, 'photoDialog', 'front')
            self.dlg.photo_cmd = self.dlg.photo_def
            return
        self.dlg.f29 = 1

    def space_bar(self, down):
        """The space bar in the game's window: PetzApp::DoWndProc's WM_KEYDOWN 0x004732EB (also each repeat
        while it is held) and WM_KEYUP 0x004733AF, which takes back a photo no frame has taken yet.  In a
        modal loop the key is the box's: False."""
        if self.tasks:
            return False
        if down:
            self.handle_shl_request_photo()
        else:
            self.dlg.f29 = 0
        return True

    def do_photo_dialog(self, kind):
        """DoPhotoDialog(kind) 0x004880F0 (tools/shellmenu.py do_photo_dialog: a task, for its
        warning boxes)."""
        import shellmenu as SM
        self.start_task(SM.do_photo_dialog(self, kind))

    def photo_command(self, cid, auto=None, bg=None):
        """A button of the modeless photo dialog (PhotoDlgProc 0x00487690, tools/shellmenu.py)."""
        import shellmenu as SM
        return SM.photo_command(self, cid, auto, bg)

    def handle_windoz_message(self, menu_id):
        """Oberon::HandleWindozMessage 0x0054AAB0 for a WM_COMMAND 3000..3999, a generator -> True
        when it took the message."""
        import petmodule as PM
        if not 3000 <= menu_id <= 3999:
            return False
        adpt = getattr(self.run, 'adpt', None)
        if self.current.name == 'Adoption Center' and adpt is not None:
            adpt.load_petz(menu_id, True, True)
            return True
        still = yield from PM.this_pet_is_still_here(self, menu_id)
        if not still:
            return True
        import petcase as PC
        run = self.run                               # MoveAlpoToHere 0x0054A5D0: Oberon+0x10, also a Trn, where the case is not
        PC.load_petz(self.case, self.shl, self.adopted, menu_id, True,
                     lambda e: self.make_adopted_pet(run, e), self.all_pets(), True)
        return True

    def start_task(self, gen):
        """A modal loop begins: run the generator up to its first UI request."""
        self.tasks.append([gen, None])
        self._advance(None, True)

    def _advance(self, value, first=False):
        t = self.tasks[-1]
        try:
            t[1] = next(t[0]) if first else t[0].send(value)
        except StopIteration:                       # (t may have started one of its own: DIALOG 167)
            self.tasks = [x for x in self.tasks if x is not t]

    @property
    def ui(self):
        """The dialog / message box / menu waiting for the user (the innermost modal loop)."""
        return self.tasks[-1][1] if self.tasks else None

    def answer(self, value):
        """The user's answer to `ui` (the dialog's result, the menu id or None)."""
        if not self.tasks:
            raise ValueError('no dialog or menu is up')
        self._advance(value)

    def warn_err_text(self, err, caption, prologue, args=()):
        import re
        from shellmenu import _s as petz_string
        text, left = petz_string(err + 0x15DF), list(args)
        if args:                                    # (C's sprintf: strings too many are left out)
            text = re.sub('%[sd]', lambda m: str(left.pop(0)) if left else m.group(0), text)
        return petz_string(caption), petz_string(prologue) + text

    def warn_err_message_box(self, err, caption, prologue, args=()):
        """WarnErr_Message 0x00470B50 outside a frame -> WarnErr_MessageBox 0x00470960: LoadString caption /
        prologue / STRING 0x15DF + error, +0x4D8 += 1, g_DlgGlobals+0x34 += 1, MessageBoxA, +0x4D8
        -= 1.  A generator (inside a task)."""
        self.werr.update(their=err, args=tuple(args), caption=caption, prologue=prologue)
        yield from self._error_box()

    def _error_box(self):
        w = self.werr
        err = w['their']
        cap, text = self.warn_err_text(err, w['caption'], w['prologue'], w['args'])
        self.shl.f4D8 += 1
        self.dlg.f34 += 1
        yield {'kind': 'message', 'caption': cap, 'text': text, 'err': err}
        self.shl.f4D8 -= 1
        self.last_cleared_error = err               # 0x00470AD6
        w['their'] = 0

    def warn_err_message(self, err, caption, prologue, args=()):
        """WarnErr_Message* where nothing waits for the box.  Inside a frame request 6: the box opens after the frame, its text
        from the statics, so two errors of one frame show the later one twice [ORIG-BUG OB-550]."""
        if not self.in_frame:
            self.start_task(self.warn_err_message_box(err, caption, prologue, args))
            return
        self.werr.update(their=err, args=tuple(args), caption=caption, prologue=prologue, index=err)
        self.push_request(6)

    def warning_with_shutoff(self, err, caption, prologue, flag):
        """WarnErr::WarningMessageWithShutoff 0x00471460: with the g_DlgGlobals flag clear,
        nothing; else DIALOG 0xB0 (proc 0x00470E20: the message and a "don't show again" box;
        +0x4D8, g_DlgGlobals+0x34 += 1), inside a frame after it (request 7).  The answer True clears the
        flag."""
        w = self.werr
        w.update(their=err, shut=flag)
        if not getattr(self.dlg, flag, 1):
            self.last_cleared_error = err
            w['their'] = 0
            return
        cap, text = self.warn_err_text(err, caption, prologue)
        w['args'] = (text, cap)                     # (theirErrorParamString1 and 2)
        if self.in_frame:
            w['index'] = err
            self.push_request(7)
        else:
            self.start_task(self._shutoff_box())

    def _shutoff_box(self):
        w = self.werr
        text, cap = (tuple(w['args']) + ('', ''))[:2]
        self.shl.f4D8 += 1
        self.dlg.f34 += 1
        off = yield {'kind': 'message', 'caption': cap, 'text': text, 'err': w['their'], 'shutoff': True}
        self.shl.f4D8 -= 1
        if off:
            setattr(self.dlg, w['shut'], 0)
        self.last_cleared_error, w['their'] = w['their'], 0

    def files_changed(self):
        """The page changed `store` itself: DirSpyTask (tools/petimport.py)."""
        import petimport as PI
        PI.files_changed(self)

    def cursor_foley(self, kind):
        """g_CursorSprite->PlayFoleySound(kind, -1) (vslot 0x2AC): tools/cursorsprite.py
        cursor_foley."""
        import cursorsprite
        cursorsprite.cursor_foley(self, kind)

    def push_event_to_all_petz(self, e):
        """PushEventToAllPetz(e, g_EmptySprite, g_CursorSprite, 0) (tools/petsensors.py)."""
        import petsensors as PS
        PS.push_event_to_all_petz(self.run, e, PS.EMPTY, PS.CURSOR, None)

    def wm_close(self):
        """WM_CLOSE in PetzApp::DoWndProc 0x00472D90: refused (-> False) while the current area is a
        transition scene (LoadInfo flag 32, +0x534 bit 5); else the window is destroyed, the message loop
        ends and Cleanup runs (`quit`).  A Windows shutdown (WM_ENDSESSION) is not handled: nothing is saved."""
        if self.current.trn:
            return False
        self.quit()
        return True

    def quit(self):
        """PetzApp::Cleanup 0x00472560 (docs/reverse-engineering/notes/quit.md): CShlGlobals::SaveGlobals 0x004549E0 with
        SavePetsLeftOut, PetzInfo::SaveAdoptedPets, DontSavePetsInPetSpriteDestructor (tools/petmodule.py
        quit), CDlgGlobals::SaveGlobals, g_ShlGlobals+0x2D = 1, then ~PetModule -> KillOberon."""
        import petmodule as PM
        import shellmenu as SM
        SM.save_globals(self)
        PM.quit(self)
        self.dlg.save_globals(self.reg)
        self.shl.f2D = 1
        self.kill_oberon()

    def kill_oberon(self):
        """Oberon::KillOberon 0x00549AF0: the current area's ExitArea (vslot 0xFC; its draws and saves; no
        FixShouldIBeDeleted after it), its name (+0x322) into "Oberon's Area" (0x00549B66) unless it is
        "Screen Saver", then every area deleted in the table's order, the Crib first (0x0054B680)."""
        import caseshelf as CS
        self.exit_area(self.current)
        if self.current.name != 'Screen Saver':
            self.reg.set("Oberon's Area", self.current.name)
        if self.playpen_size is not None:
            self.reg.set("Playpen's AreaRect", [0, 0, *self.playpen_size])   # ~Area_Playpen 0x0052B420
        CS.save_all(self)

    # -- the pets the session makes ---------------------------------------------------------
    def new_pet(self, run, module, li, saved):
        """XDownload::DLLNew of a breed + its vslot 0x444 InitPetSprite (tools/petinit.py NewPet:
        every draw; `saved` = the adopted PetzInfo for LoadPetzInfo, None for a new pet): a brain
        PetSprite in `run`, its start deferred (start_pet / Sprite_Case::LoadPetz).  The sprite's free (Oberon::FixShouldIBeDeleted) runs
        ~PetSprite's save tail (tools/petmodule.py pet_destroyed)."""
        import adoption as AD
        import petinit
        from petsprite import PetSprite
        import genetics as G
        lnz, child = G.pet_lnz(module, (saved or {}).get('lnz'))        # a mixed pet: its own two Linez
        np = petinit.NewPet(module, AD.female_pct(module), loaded=saved)
        dl = next(d for d in self.downloads.petz if d['module'] == module)
        np.li, np.cls = li, dl['id']                # who it is: the GUID +0x39B8, the class +0x3696
        ident = 'pet:%d' % self.pet_serial
        self.pet_serial += 1
        self.made.append(G.kit_name(lnz, child))
        pet = PetSprite(run, os.path.join(S.ROOT, 'res', lnz), [], (0, 0), ident=ident,
                        brain=True, newpet=np, start=False, child=child and os.path.join(S.ROOT, 'res', child))
        # +0x3698 (FixSessionID: OB-459's gets another, so it is not saved either)
        pet.s['sid'] = self.new_session_id(max(li['session_id'], 100)) if np.unfound() else li['session_id']
        run.beh[pet.s['id']] = pet
        run.props[pet.s['id']] = pet.s
        b = pet.brain
        np.finish(b)
        b.shl = self.shl
        if hasattr(pet, 'vm'):
            pet.vm.sprite = pet                     # the door's first PopScript has a rect
        b.loadinfo = li
        b.module = module
        b.lnz = lnz
        b.display = dl['display']
        b.no_save = False
        b.freed = False
        pet.s.setdefault('dlinks', []).append(lambda: self.pet_freed(b))
        return b

    def pet_freed(self, b):
        """The XDLinks to a freed pet go empty (the case's and Sprite_Adpt's slots, the entry's
        live pointer), after ~PetSprite's save tail."""
        import petmodule as PM
        PM.pet_destroyed(self, b)
        b.pet.run.props.pop(b.pet.s['id'], None)
        self.case.pick_slots = [None if q is b else q for q in self.case.pick_slots]
        for r in self.runs():
            a = getattr(r, 'adpt', None)
            if a is not None:
                a.slots = [None if q is b else q for q in a.slots]
        for e in self.adopted:
            if e.get('brain') is b:
                e['brain'] = None

    def start_pet(self, b, was_out):
        """Brain.start's case path (InitPetSprite's tail: the pet comes out of the door) for a pet
        made where run.case is not set (the Adoption Center: Sprite_Adpt's door)."""
        import goalmanager as GM
        import petbrain as PB
        import petcase as PC
        run = b.pet.run
        import petinit
        b.sm.clock = lambda: petinit.time_get_time(run) // 17
        b.gm = GM.GoalManager(PB.make_registry(), self.time_now)
        b.f3ED0 = self.time_now()                    # PetzInternals::Init 0x0054CD80
        b.gm.init_goal_manager(b)
        PC.init_pet_sprite_tail(b, was_out)

    def make_adopted_pet(self, run, e):
        """Sprite_Case::LoadPetz's DLLNew + vslot 0x444 for an adopted entry: with a PetzInfo, the
        loading path (NewPet(loaded=)); a fixture's LNZ-only entry: make_pet."""
        if e.get('petzinfo') is None:
            return self.make_pet(self, run, e) if self.make_pet is not None else None
        b = self.new_pet(run, e['module'], e['loadinfo'], e['petzinfo'])
        e['brain'] = b
        b.entry = e
        return b

    def make_saver_pet(self, run, e):
        """CheckForPetToComeOut 0x0056EFD3 in the screen saver: a second sprite of an adopted pet, DLLNew'd,
        with the entry's own PetzInfo and InitPetSprite(.., 1) (a new id from 4000 up: SetLoadInfo), then
        +0x39AC |= 0x200."""
        import petmodule as PM
        if e.get('petzinfo') is None:
            b = self.make_pet(self, run, e) if self.make_pet is not None else None
            if b is None:
                return None
            b.pet.s['sid'] = self.new_session_id(4000)
        else:
            b = self.new_pet(run, e['module'], dict(e['loadinfo'], session_id=self.new_session_id(4000)), e['petzinfo'])
            b.pet.s['dlinks'].append(lambda: PM.sync_saver_pet(self, b))
        b.ssv_entry = e                              # +0x3E1A
        b.start(was_out=False)                       # (InitPetSprite's second argument is 1: +0x4912)
        b.no_save = True
        return b

    # -- start-up ---------------------------------------------------------------------------
    def init_oberon(self):
        """Oberon::InitOberon 0x00549150 (see the module docstring)."""
        import petcase as PC
        import caseshelf as CS
        self.crib_run = CS.crib_run(self)            # (where the case's shelf toys are DLLNew'd)
        self.sid_runs.append(self.crib_run)
        self.case = PC.Case(self, self.reg.get('Case Size', 1), self.reg.get('Case Spot', None))
        #                                              ctor: 9 draws; InitCase into the Crib (its shelf)
        self.case.s['case_draw'] = self.case.draw_ops
        self.case.s['own_dirty'] = self.case.hosted_ids
        self.more_sids.add(self.case.sid)
        self.more_sids.add(self.new_session_id(1000))         # its door (0x0055CB61)
        import hart as HT
        HT.init_oberon(self)                         # g_Hart (0x005492A6): InitHart into the Crib
        import banner as BN
        self.more_sids.add(self.hart.s['vars']['sid'])
        self.more_sids.add(self.new_session_id(1000))         # g_CursorSprite (0x005492DB..)
        BN.init_oberon(self)                         # g_BannerSprite (0x00549357), into the Crib (no draws)
        self.more_sids.add(self.banner.s['vars']['sid'])
        self.more_sids.add(self.new_session_id(1000))         # g_EmptySprite
        kinds = {e['name']: e['flags'] for e in self.downloads.areas}
        for name in FIXED_AREAS:
            self.areas.append(self.build(name, kinds.get(name, 0)))
            if name == 'Editor' and self.only is None:
                self.more_sids.add(self.new_session_id(1000))      # its lair (Editor.env 0x1000BF1D)
        for name in EXE_AREAS:
            self.areas.append(self.build_exe(name))
        for e in self.downloads.areas:               # Oberon::LoadArea 0x0054AD90
            if not any(a.name == e['name'] for a in self.areas):
                self.areas.append(self.build(e['name'], e['flags']))
        for name in self.downloads.user_areas:       # -> Area_Editor::CreateSiblingArea (Editor.env
            if not any(a.name == name for a in self.areas):    # 0x1000BD20): another Area_Editor that
                self.areas.append(self.build_user(name))     # loads the file (tools/userscene.py)
        import gotomenu as GM
        GM.build_goto_menu(self)                     # WinMenu::BuildGotoMenu 0x00478DB0 (no draws)
        name = self.reg.get("Oberon's Area", 'Family Room')
        a = self.find(name)
        if a is None or a.run is None:
            a = self.find('Family Room')
        self.current = self.pending = a
        if self.has_tz:                              # time(0) + localtime for the clocks (toybeh/Cuckoo_Clock.py)
            for r in self.runs() + [self.crib_run]:
                r.clock = self.wall_clock
        self.go_to_area(a)

    def build(self, name, kind):
        """DLLNew(4, "\\Resource\\Area\\<name>.env") of one area: a SceneRun of the session."""
        if name in NOT_BUILT or (self.only is not None and name not in self.only):
            return AreaEntry(name, kind)
        sc = scene_dir(name)
        st = self.states.get(name)
        if st is None:
            st = S.default_state(S.load_scene(sc), self.shl.f278)
        return AreaEntry(name, kind, SA.SceneRun(sc, st, session=self))

    def build_user(self, name):
        """Area_Editor::CreateSiblingArea 0x1000BD20.  PORT: a file that cannot be read (it would end the
        program at the entry) is left without a run: going there is the event 'unported'."""
        import userscene as US
        if self.only is not None and name not in self.only:
            return AreaEntry(name)
        try:
            user = US.UserScene(name, self.downloads.user_env[name])
        except US.BadScene:
            return AreaEntry(name)
        st = {'product': self.shl.f278, 'flags': {}, 'choices': {}}
        return AreaEntry(name, 0, SA.SceneRun(name, st, session=self, user=user))

    def build_exe(self, name):
        """The areas inside the exe (tools/exeareas.py)."""
        import exeareas as XA
        if self.only is not None and name not in self.only:
            return AreaEntry(name)
        st = {'product': self.shl.f278, 'flags': {}, 'choices': {}}
        return AreaEntry(name, 0, SA.SceneRun(name, st, session=self, user=XA.AREAS[name]()))

    def find(self, name):
        for a in self.areas:
            if a.name == name:                       # strcmp: case-sensitive
                return a
        return None

    def runs(self):
        return [a.run for a in self.areas if a.run is not None]

    # -- requests ---------------------------------------------------------------------------
    def go_to_area_by_name(self, name):
        """Oberon GoToAreaByName 0x0054AF90: pending = the named area, NULL when none."""
        a = self.find(name)
        if a is not None and a.run is None:
            self.event(None, 'unported', 'GoToArea', name)
            a = None
        self.pending = a
        return a

    def event(self, p, what, *args):
        self.events.append((self.tick, p['id'] if p else None, what, args))

    # -- the frame ----------------------------------------------------------------------------
    @property
    def run(self):
        return self.current.run

    def step(self):
        """PetModule::DoDrawFrame 0x0056F3C0 (PetzApp::PrepareDrawFrame first)."""
        self.run.prepare_draw_frame()
        self.in_frame = True
        try:
            return self._draw_frame()
        finally:
            self.in_frame = False

    def _draw_frame(self):
        import voice as VO
        VO.expire_focus(self)
        if self.run_transitions():
            return False
        self.tick += 1                               # g_ShlGlobals+0x360
        for r in self.runs():
            r.tick = self.tick
        self.shl.f360 = self.tick
        run = self.run
        self.check_for_pet_to_come_out()
        # XCursor::Update 0x00434BB0: run_frame's first call
        n = len(self.events)
        # VOICE: DoDrawFrame's events 0x35 / 0x34 (tools/voice.py)
        VO.frame_events(self)
        try:
            run.run_frame()                          # Oberon::Run 0x0054A260 ..
        except EngineError:                          # 0x00471C75: PostQuitMessage; the caller's: `quit`
            self.ended = True
            return False
        VO.frame_end(self)                           # VOICE: g_VoiceRec+0xC = -1
        for e in self.events[n:]:
            if e[2] == 'goToArea':                   # a Trn's GoToAreaByName (or the case's)
                self.go_to_area_by_name(scene_dir(e[3][0]).replace('_', ' '))
        return True

    @property
    def screen(self):
        return self.xstage.screen if self.xstage is not None else None

    def pets_out(self, run):
        """PetModule::GetNonDependentPetsArray 0x0056E600: GetHostList(current, PetzMatch, 2)
        (recursive: the pets in the case door too) -> their brains, without the babies (vslot 0x138
        GetIsDependent): a mother with hers is one pet out."""
        out = []
        SS.get_host_list(SS.area_host(run), out, SS.PetzMatch(), SS.F_ALL, run)
        pets = [sp['pet'].brain for sp in out]
        return [b for b in pets if b is not None and not (b.petzinfo is not None and getattr(b.petzinfo, 'f5BBA2', 0))]

    pets_know_toys = False                          # test setup: Brain.know_all_toys (tools/personality.py)

    def let_pets_know_toys(self):
        """PORT (test setup, no original): the session's pets have lived with every toy."""
        self.pets_know_toys = True
        for b in self.all_pets():
            b.know_all_toys()

    def all_pets(self):
        """g_PetSpriteList (ScreenList over every pet sprite), in its order (SceneRun.stamp)."""
        out = []
        for r in self.runs():
            for b in list(r.beh.values()):
                br = getattr(b, 'brain', None)
                if br is not None and 'pet' in b.s and br not in out:
                    out.append(br)
        return sorted(out, key=lambda b: b.pet.s.get('alpo_n', 0))

    def check_for_pet_to_come_out(self):
        """PetModule::CheckForPetToComeOut 0x0056EC60 (tools/petcase.py) with g_Case_ptr, the
        pets out in the current area and LoadPetz's make_pet in the current area."""
        import petcase as PC
        import petmodule as PM
        run = self.run
        PM.refresh_entries(self)
        mk = lambda e: self.make_adopted_pet(run, e)   # noqa: E731
        return PC.check_for_pet_to_come_out(run, self.shl, self.adopted, mk, case=self.case,
                                            pets=self.pets_out(run), all_pets=self.all_pets())

    # -- RunTransitions --------------------------------------------------------------------
    def run_transitions(self):
        """Oberon::RunTransitions 0x0054A090: true when it switched (the frame ends there)."""
        new = self.pending
        if new is None or new is self.current:
            return False
        old = self.current
        self.exit_area(old)                          # vslot 0xFC ExitArea -> 0x104 RealExitArea
        old.run.fix_should_i_be_deleted()            # Oberon::FixShouldIBeDeleted 0x0054A690
        self.previous = old
        self.current = new
        self.copy_input(old.run, new.run)
        self.go_to_area(new)                         # vslot 0xF8 GoToArea -> 0x100 RealGoToArea
        new.run.fix_should_i_be_deleted()
        return True

    @staticmethod
    def copy_input(a, b):
        """The input state is the shell's (g_ShlGlobals, PetzApp, g_CursorSprite): one copy."""
        for k in ('mouse', 'cursor', 'button', 'button_prev', 'pending', 'down', 'rdown', 'ldbl', 'rdbl', 'at',
                  'lhist', 'rhist', 'chist', 'mouse_hist', 'cursor_rect'):
            setattr(b, k, getattr(a, k))
        b.vars['sUserGrab'] = a.vars.get('sUserGrab')    # AlpoSprite::s_UserGrab: a static, one for all areas
        a.vars['sUserGrab'] = None

    def exit_area(self, a):
        """Area::RealExitArea 0x005282D0 and its overrides (see the module docstring)."""
        run = a.run
        if a.trn:                                    # TransitionArea::RealExitArea 0x0052A3B0
            run.real_exit_area()
            run.kill_temp_alpo()
            import hart as HT
            HT.exit_area(run)                        # g_Hart to the Crib (0x0052A3FE)
            return
        run.real_exit_area()                         # the DLL's own part (Adoption Center: KillPetz)
        user = run.user
        if a.name != 'Adoption Center' and (user is None or user.stops_sound):   # its override calls Area::RealExitArea directly
            run.event(None, 'XSoundStopAll')         # DownloadArea::RealExitArea 0x005299B0
        run.kill_temp_alpo()                         # vslot 0x114
        snap = []
        SS.get_host_list(SS.area_host(run), snap, SS.Match(), SS.F_ALL, run)
        for sp in snap:                              # FixSound (vslot 0x1B4): PORT, events only
            if SS.is_pet(sp) and sp['pet'].brain is not None:
                reset_pet(sp['pet'].brain)           # vslot 0x914
            elif sp.get('mouse_obj') is not None:
                sp['mouse_obj'].reset_mouse()        # vslot 0x46C ResetMouse (tools/mice.py)
            elif SS.is_toy(sp) and hasattr(run.beh.get(sp.get('id')), 'fix_sound'):
                run.beh[sp['id']].fix_sound(run, sp)  # a DLL override (toybeh/Music_Box.py)
            elif SS.is_toy(sp) and SS.get_adj(sp, 5) == 100:
                sp['vars']['s3CA8'] = 0
        import hart as HT
        HT.exit_area(run)                            # g_Hart to the Crib (0x005283DC)
        if user is None or user.hides_petz:
            self.hide_petz(run)                      # vslot 0x108

    def hide_petz(self, run):
        """Area::HidePetz 0x00528440 (VERIFIED)."""
        m = SS.PetzMatch()                           # GetHostSize(PetzMatch, 0): direct children;
        pets = [sp for sp in run.area if m.screen_alpo(sp) is not None]   # ScreenAlpo skips deleted
        if not pets:
            return
        for b in self.petz_list:                     # the old list: vslot 0x6C SetShouldIBeDeleted(1)
            if b is not None:
                b.set_should_i_be_deleted()
        self.petz_list = [sp['pet'].brain for sp in pets]      # GetHostList(PetzMatch, 0x10)
        adpt = getattr(run, 'adpt', None)
        if adpt is not None and any(q is adpt.s for q in run.area):
            self.icon_list = adpt.get_icon_list(run)            # vslot 0x2DC 0x00559CE0
        if self.case.run is run and any(q is self.case.s for q in run.area):
            self.icon_list = list(self.case.pick_slots)          # vslot 0x2E4 GetIconList 0x0055EF30

    def load_tile_port(self, run):
        """Area vslot 0x44 LoadBackground -> XStage::LoadTilePort: the area's background is the
        new tile and the next DrawSprites redraws everything (+0x10).  The sprites of the old
        area are not FixStage'd (they were not RemAlpo'd)."""
        if self.xstage is not None:
            self.xstage.tile = bytes(run.bg)
            self.xstage.f10 = True
            self.xstage.last = []
            self.xstage.fixed = []

    def go_to_area(self, a):
        """Area::RealGoToArea 0x005280D0 and its overrides (see the module docstring)."""
        run = a.run
        run.before_cursor = None                     # g_CursorSprite appended (0x00528108): SceneRun.cursor_slot
        import exeareas as XA
        XA.set_up_window(self, run)
        if a.trn:                                    # TransitionArea::RealGoToArea 0x0052A2A0
            self.shl.f274 = 2
            self.dlg.f30 = 1                         # 0x0052A2F9; the photo dialog hidden (0x0052A32A)
            if self.dlg.f24 and self.dlg.f28:
                self.event(None, 'photoDialog', 'hide')
            run.real_go_to_area()
            self.load_tile_port(run)
            run.init_temp_alpo()
            self.fix_sprites_offscreen(run)
            run.fix_zorder(True)
            return
        run.real_go_to_area()                        # the DLL's own part first
        user = run.user
        self.shl.f274 = SHL_MODE.get(a.name, 2) if user is None else user.shl_mode     # vslot 0xE4 GetShlMode
        if self.xstage is not None:
            self.xstage.mode = self.shl.f274
        if user is None:
            self.load_tile_port(run)
        else:
            user.load_background(run)
        run.init_temp_alpo()                         # vslot 0x110
        for b in self.pets_out(run):     # a pet that jumped, from another area, into a basket it
            self.transfer_pet(b, run)                #   had chosen before it was taken there: it goes on here
        if a.name not in NO_MOVE and (user is None or user.moves_case):
            self.move_case(a)                        # GetMoveCase (vslot 0xC8)
            self.move_petz(run)                      # GetMovePetz (vslot 0xCC) -> vslot 0x10C
        if getattr(self, 'mice', None):
            import mice as MI
            MI.move_mice(self, run)                  # vslot 0xD8 Area::MoveMice 0x005286D0
        self.fix_sprites_offscreen(run)
        run.fix_zorder(True)      # Host::FixZOrder(true)
        if self.dlg.f24 and self.dlg.f28 and self.dlg.f30:   # 0x005281A0: shown again, in front, 0x85D posted to it
            self.event(None, 'photoDialog', 'show')
            self.photo_post = True
        self.dlg.f30 = 0
        if user is not None:
            user.after_go_to_area(run)

    def move_case(self, a):
        """Oberon::MoveCase 0x0054A650: Host::RemAlpo from its old parent, appended to the current
        area, Oberon_NumberSprites, Sprite_Case::AreaMoveCode 0x0055E4B0 (the size group by the
        area's GetIsTravelEnv, kind bit 6).  The pets behind the door travel with it."""
        case, run = self.case, a.run
        old = case.run
        if old is not self:
            old.area[:] = [q for q in old.area if q is not case.s]
            old.props.pop(case.s['id'], None)
            old.beh.pop(case.s['id'], None)
            old.case = None
        self.crib[:] = [q for q in self.crib if q is not case.s]
        run.area.append(case.s)
        run.props[case.s['id']] = case.s
        run.beh[case.s['id']] = case
        run.case = case
        case.run = case.door.run = run
        for b in list(case.door.inside):
            self.transfer_pet(b, run)
        run.number_sprites()
        case.area_move_code(bool(a.kind & 0x40))

    def transfer_pet(self, b, run):
        """The pet's sprite, behaviour and PetSprite move to `run` (the port's per-area dicts)."""
        old = b.pet.run
        sid = b.pet.s['id']
        if old is not run:
            old.beh.pop(sid, None)
            old.props.pop(sid, None)
            run.beh[sid] = b.pet
            run.props[sid] = b.pet.s
            b.pet.run = run

    def move_petz(self, run):
        """Area::MovePetz 0x005285F0 (VERIFIED)."""
        import hostchar as HC
        for b in self.petz_list:
            if b is None:
                continue
            b.leave_host()                           # Host::RemAlpo from the old area
            self.transfer_pet(b, run)
            b.move_alpo_to_here()                    # Oberon::MoveAlpoToHere(pet, -1)
            run.number_sprites()
            HC.switch_to_new_environment(b)   # vslot 0x918
        if self.icon_list:
            self.case.pick_slots = list(self.icon_list)   # vslot 0x2E8 SetIconList 0x0055F030
        self.petz_list = []
        self.icon_list = []

    def fix_sprites_offscreen(self, run):
        """Oberon::FixSpritesOffscreen 0x0054A9A0: the area's direct children (GetHostList flags
        0x10), each vslot 0x20C ClipToPlaypen (AlpoSprite 0x00522540: props have their clip off;
        the case's clip is its own)."""
        from toybeh._foley import clip_to_playpen
        for sp in list(run.area):
            if sp is self.case.s:
                self.case.clip_to_playpen()
            elif SS.is_toy(sp) and 'clip' in sp:
                sp['clip']()
            elif SS.is_pet(sp):
                clip_to_playpen(run, sp)


def reset_pet(b):
    """PetSprite::ResetPet 0x0051B5F0 (tools/petcase.py CaseMixin.reset_pet)."""
    b.reset_pet()


# tools/gen_sceneanim_fixtures.py session cases (tests/sceneanim_cases.mjs): `goto` {frame: area}
def _drag(f0, a, b, n=8):
    """A left-button drag for a fixture's `mouse`: press at a on frame f0, n moves, release at b."""
    m = {str(f0): [['press', a[0], a[1]]]}
    for k in range(1, n + 1):
        m[str(f0 + k)] = [['move', a[0] + (b[0] - a[0]) * k // n, a[1] + (b[1] - a[1]) * k // n]]
    m[str(f0 + n + 1)] = [['release', b[0], b[1]]]
    return m


def _info(toy, sid, rect, adj):
    """An AlpoInfo as SaveToyz writes it (tools/caseshelf.py alpo_info), adj {index: value}."""
    return {'toy': toy, 'name': toy, 'index': 0, 'sid': sid, 'rect': rect,
            'adj': [adj.get(i, -1) for i in range(37)]}


FIXTURES = [
    # no adopted pet: the first frame is the switch to the Adoption Center (door delay 14, no draw on
    # a first run at frame 0); the run stops before its CheckForPetToComeOut draw A at frame 14 (it
    # brings a pet out now, whatever the seed: the case shelf's Tug Toy clock reseed + 151 rand() +
    # GetRestingZ fix the stream, and tools/gen_sceneanim_fixtures.py keeps the made pets of
    # timer sessions only)
    {'name': 'no adopted pet: the Adoption Center', 'seed': 2, 'frames': 14},
    # a pet left out at the last exit (Pets in Playpen) comes out of the case at frame 1; Go To the
    # Kitchen (the case and the pet move: ResetPet, HidePetz, MovePetz, SwitchToNewEnvironment), then
    # back to the Family Room (its fire and window made again, its toys as they were)
    {'name': 'Family Room, Kitchen, Family Room with a pet out', 'seed': 1, 'frames': 130,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'goto': {'50': 'Kitchen', '90': 'Family Room'}},
    # through a transition scene: Wild WestTrn (56 updates on its first visit) asks for Wild West;
    # the pet waits in s_PetzList and comes out in Wild West
    {'name': 'Family Room, Wild WestTrn, Wild West with a pet out', 'seed': 3, 'frames': 100,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 1, 'lnz': 'Dogz/Bulldog/LNZ/BD.lnz'}],
     'goto': {'20': 'Wild WestTrn'}},
    # the Gypsy Circus: the wagon shelves' first fill (23 draws, "Host Circus_Shelves A <sid>'s
    # OnceOnly" written); quit and started again, the next visit fills nothing
    {'name': 'Gypsy Circus: the shelves filled once, quit, back again', 'seed': 4, 'reseed': 4,
     'now': 946684800, 'timer': True, 'frames': 70,
     'goto': {'8': 'Gypsy Circus', '43': 'Gypsy Circus'},
     'quit_reload': {'frame': 35, 'seed': 5, 'now': 946684800 + 3600}},
    # toy hosts across a quit (tools/toybeh/_toy_host.py save_hosted / load_hosted): the Kitchen's
    # Goldfish Bowl makes its fish on the first visit and finds the saved one after the reload; the
    # island's Treasure Chest (as a last session left it, a shell inside) is opened, the shell shown;
    # quit with it open, it comes back closed, centred on its open rect (OB-160: the shell, where it was,
    # is then behind the front), and is opened again
    {'name': 'Goldfish Bowl and Treasure Chest: the fish and the shell kept by quit and reload', 'seed': 2,
     'now': 946684800, 'timer': True, 'frames': 130,
     'registry': {'First Time Run': 0, "Host Kitchen's OnceOnly": 2, "Host South Seas Island's OnceOnly": 2,
                  "Host Kitchen's ListSize": 1,
                  "Host Kitchen's AlpoInfo": [_info('Goldfish Bowl', 151, [383, 284, 457, 351], {
                      0: 6, 2: 0x34, 6: 0xB, 8: 76, 9: 96, 10: 28, 13: 0, 21: 50, 22: 0, 26: 22})],
                  "Host South Seas Island's ListSize": 1,
                  "Host South Seas Island's AlpoInfo": [_info('Treasure Chest', 152, [301, 557, 419, 624], {
                      0: 6, 2: 0x3F, 6: 9, 7: 0xC, 8: 100, 9: 51, 10: 54, 21: 50, 22: 0})],
                  "Host Treasure Chest 152's ListSize": 1,
                  "Host Treasure Chest 152's AlpoInfo": [_info('Green Shell', 0, [335, 565, 391, 589], {
                      0: 6, 2: 0x1A, 6: 0, 7: 15, 8: 15, 9: 25, 10: 28, 21: 50, 22: 0, 26: 24})]},
     'goto': {'3': 'Kitchen', '20': 'South Seas Island', '73': 'South Seas Island', '110': 'Kitchen'},
     'mouse': {'32': [['press', 372, 590]], '33': [['release', 372, 590]],
               '86': [['press', 363, 572]], '87': [['release', 363, 572]]},
     'quit_reload': {'frame': 65, 'seed': 5, 'now': 946684800 + 3600}},
    # adopting (`timer`: PetzApp_TimerFrame, tools/gen_sceneanim_fixtures.py): no pet adopted ->
    # the Adoption Center; with reseed 39 a Siamese comes out of Sprite_Adpt's door at frame 14 (re-timed
    # from reseed 1 for the mice: tools/mice.py reseeds at each of the 5 InitMouseSprite);
    # ButtC (Adopt) pressed and released at frames 45 / 46 -> HandleShlRequests runs
    # RunAdoptCertificate: the name dialog (163) answered at frame 47 (a skipped timer message), the
    # pledge (164) at 48 -> SaveAnAdoptedPet (Kitty.pet), the Family Room.  PetzApp quits at frame 75
    # (SavePetsLeftOut: Pets in Playpen = 3000) and starts again an hour later: LoadAdoptedPets, and
    # the pet left out comes out of the case at frame 1 (NewPet with its PetzInfo)
    {'name': 'adoption: a Siamese named and adopted, quit and reload with the pet out', 'seed': 1,
     'reseed': 39, 'now': 946684800, 'timer': True, 'frames': 115,
     'mouse': {'45': [['press', 498, 238]], '46': [['release', 498, 238]]},
     'answers': {'47': ['Kitty', 'Me'], '48': True},
     'quit_reload': {'frame': 75, 'seed': 5, 'now': 946684800 + 3600}},
    # a Dachshund adopted as above (reseed 11, was 16: with the growth blend that Sheepdog walks along the
    # left edge and never stands), grabbed with the right button at frame 100 at (319, 581), where it
    # stands from frame 80, carried to the case's door and dropped at 112: StateDropped ->
    # EnterPetDoor (0xD), the sprite freed before 160 (~PetSprite: SaveAnAdoptedPet).  Quit at 170
    # (no pet out) and start again the next day
    # (a new day: the age +3); ButtA at frame 180 / 181 -> Sprite_Case::PickPetz's menu, Rex picked at
    # 182 -> HandleWindozMessage -> ThisPetIsStillHere, Sprite_Case::LoadPetz: out of the case door
    {'name': 'adoption, put away at the case door, quit, a day later taken out with the menu',
     'seed': 1, 'reseed': 11, 'now': 946684800, 'timer': True, 'frames': 240,
     'mouse': dict({'45': [['press', 498, 238]], '46': [['release', 498, 238]],
                    '100': [['move', 319, 581], ['press', 319, 581, 'right']],
                    '112': [['release', 92, 573, 'right']],
                    '180': [['press', 91, 509]], '181': [['release', 91, 509]]},
                   **{str(100 + k): [['move', 319 + (92 - 319) * k // 8, 581 + (573 - 581) * k // 8]]
                      for k in range(1, 9)}),
     'answers': {'47': ['Rex', 'Me'], '48': True, '182': 3000},
     'quit_reload': {'frame': 170, 'seed': 3, 'reseed': 3, 'now': 946684800 + 86400 + 3600}},
    # the Go To menu (tools/gotomenu.py): the case's ButtD pressed / released at frames 10 / 11 ->
    # PickArea -> the popup (request 9); Arabia (11505) picked at 12 -> SetAreaByMenuText + "Trn" ->
    # ArabiaTrn, then Arabia; Ctrl+K at frame 100 -> Kitchen directly (the accelerators skip the
    # transition); the camera (ButtC) at 140 / 141 -> request 5 -> DoPhotoDialog at frame 142 (PORT:
    # an event), pressed where the case then is: the cat behind it has pushed it 7 pixels
    {'name': 'Go To: the case menu to Arabia through ArabiaTrn, Ctrl+K to the Kitchen, the camera',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 150,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'age': 100}],
     'mouse': {'10': [['press', 70, 460]], '11': [['release', 70, 460]],
               '140': [['press', 107, 452]], '141': [['release', 107, 452]]},
     'answers': {'12': 11505}, 'keys': {'100': [11]}},
    # a 600-pixel work area: max 8, the travel group cut to 3 + "More Travel Scenes..." (11998) ->
    # DIALOG 215 (a skipped timer message), South Seas Island (index 3) picked -> its Trn, then it
    {'name': 'Go To: More Travel Scenes (600-pixel work area) to South Seas Island',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 80, 'work_h': 600,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'mouse': {'10': [['press', 70, 460]], '11': [['release', 70, 460]]},
     'answers': {'12': 11998, '13': 3}},
    # the case shelf (tools/caseshelf.py): no pet (the Adoption Center first), Ctrl+K to the Kitchen;
    # the Jingle Ball (slot 5) taken off the shelf (MoveAlpoToHere) and dropped on the floor; Ctrl+F to
    # the Family Room and Ctrl+K back: the ball still there; picked up and dropped on the shelf
    # (GetDropTest 2 -> MoveAlpoInside: the nearest empty slot, 5 again, one draw)
    {'name': 'case shelf: a toy off the shelf left in the Kitchen, away and back, put back',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 80,
     'registry': {'First Time Run': 0},
     'mouse': {**_drag(10, (259, 545), (600, 600)), **_drag(60, (600, 600), (259, 590))},
     'keys': {'5': [11], '30': [6], '45': [11]}},
    # the user picks up shelf toys and room toys (toybeh/_grab.py): Ctrl+F to the Family Room; the
    # Jingle Ball (slot 5) off the shelf dropped on the White Pillow (Sprite_Pill::GetDropTest: the
    # pillow's SetUsed); the Cuckoo Clock moved along the wall (Sprite_Cloc::RunClicksDropped:
    # mounted again, foley 5)
    {'name': 'shelf toys: a ball off the shelf dropped on the pillow, the clock moved on the wall',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 90,
     'registry': {'First Time Run': 0},
     'mouse': {**_drag(10, (259, 545), (355, 395)), **_drag(45, (140, 50), (300, 60))},
     'keys': {'5': [6]}},
    # quit and reload: the shelf (Host Case 1000's AlpoInfo, LoadToyz -> MoveAlpoInside, a draw per
    # toy) and the Paint Can left in the Kitchen (Host Kitchen's AlpoInfo) come back: no pet, so the
    # Adoption Center first again, then Ctrl+K
    {'name': 'case shelf: quit and reload keep the shelf and a toy left in the Kitchen',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 60,
     'registry': {'First Time Run': 0},
     'mouse': _drag(10, (163, 480), (500, 610)),
     'keys': {'5': [11], '35': [11]},
     'quit_reload': {'frame': 30, 'seed': 5, 'now': 946684800 + 3600}},
    # the shelf toys (tools/toybeh): the Bone Treat Box (slot 8) dragged onto the Family Room floor, a
    # bone treat taken out of it (Oberon::MoveAlpoToHere: the box's RemAlpoExtraCode makes the next
    # one, GetNewTrea) and dropped; the Calico out of the case tracks it and picks it up (frame 97;
    # reseed 21: re-timed for the mice, tools/mice.py)
    {'name': 'shelf toys: a treat out of the Bone Treat Box, the pet picks it up',
     'expect': {'events': {'attachSprite': 1}},
     'seed': 1, 'reseed': 21, 'now': 946684800, 'timer': True, 'frames': 240,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'mouse': {**_drag(10, (260, 593), (500, 600), 6), **_drag(40, (502, 575), (400, 600), 6)}},
    # the Wood Cat Brush (slot 4) rubbed over the Calico (sitting at about (650, 490) from frame 100):
    # Sprite_Brus::RunUpdate's UsedA and foley 5
    {'name': 'shelf toys: the Wood Cat Brush rubbed on the pet', 'knows_toys': True,
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 170,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'age': 100}],
     'mouse': {'105': [['press', 213, 549]],
               **{str(106 + i): [['move', x, y]] for i, (x, y) in enumerate(
                   [(213 + (650 - 213) * k // 5, 549 + (520 - 549) * k // 5) for k in range(1, 6)]
                   + [(650 + (12 if k % 2 else -12), 520 - k % 5) for k in range(36)])},
               '147': [['release', 662, 516]]}},
    # the Water Spray Bottle (slot 2) let go 40 pixels right of the Calico's middle (`follow`): Sprite_Spra's
    # RunClicksDropped moves its Sprite_Mist into the area (UsedA); at the mist's frame 2 the pet
    # gets PushEvent(0xE, bottle, cursor) -> EventDisciplineToy (the bottle's adj 0x12 = 100) ->
    # HandleDisciplined and the Sprayed goal (state 64); the mist goes back to the Crib when its stack empties
    {'name': 'shelf toys: the Water Spray Bottle sprays the pet', 'knows_toys': True,
     'expect': {'states': (0x40,), 'events': {'pushEvent:14': 1}},
     'seed': 1, 'reseed': 1, 'now': 946684800, 'timer': True, 'frames': 300,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'age': 100}],
     'follow': [{'from': 40, 'mouse': {0: [['press', 257, 465]], 3: [['move', 300, 455]], 6: [['move', ('pet', 40, 0)]],
                                       9: [['release', ('pet', 40, 0)]]}}]},
    # the Paint Can (slot 0, tools/toybeh/_sprite_pcan.py) put on the floor; a right click opens the
    # colour popup (ShellRequest 9), item 103 picked (SetColor(3): the can and the brush in it
    # remapped); the brush taken out of its mouth and rubbed over the Calico: the grabbed toy near
    # the pet (event 0x14) starts GoalPainted / StatePainted, Sprite_PBru::Paint paints colour groups
    # (HitColorGroupTest, SetGroupColor, event 0xE: EventPaint again) and the pet is drawn painted
    {'name': 'Paint Can: a colour picked, the brush paints the pet', 'knows_toys': True,
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 80,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'age': 100}],
     'mouse': {**_drag(10, (163, 480), (500, 640), 6),
               '20': [['press', 490, 640, 'right']], '21': [['release', 490, 640, 'right'], ['move', 540, 700]],
               '26': [['press', 488, 615]],
               **{str(27 + k): [['move', 488 - 6 * k, 615 + 32 * k]] for k in range(6)},
               **{str(33 + i): [['move', 455 + (10 if i % 2 else -10), 805 - (i % 4) * 4]] for i in range(28)},
               '61': [['release', 455, 805]]},
     'answers': {'22': 103}},
    # the Paint Can to the Kitchen, colour 105 picked, the brush taken out and left on the floor;
    # quit and reload: the InstData "%s %d's Paint Color" of both, the Kitchen's AlpoInfo and Host
    # "Paint Can 100" (the can's SaveToyz: empty) bring them back in colour 5
    {'name': 'Paint Can: the colour and the brush left out kept by quit and reload',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 60,
     'registry': {'First Time Run': 0},
     'mouse': {**_drag(10, (163, 480), (500, 640), 6),
               '20': [['press', 490, 640, 'right']], '21': [['release', 490, 640, 'right'], ['move', 540, 700]],
               **_drag(24, (488, 615), (300, 650), 6)},
     'answers': {'22': 105}, 'keys': {'5': [11], '45': [11]},
     'quit_reload': {'frame': 40, 'seed': 5, 'now': 946684800 + 3600}},
    # the Music Box (slot 1) put on the floor near the Calico; a click on its lid strip opens it
    # (OpenA, a song from Songz, events 0x11 then 0xD every 42 ticks: the pet looks), a click on
    # its PushA button plays the next song (the button drawn over the box), a click on the lid
    # closes it (ShutA, XSoundStopMine).  The box's MusicBox goal Filter answers the Calico's
    # events from frame 201 (its draws; the dance: tools/fixtures_mbox.py)
    {'name': 'shelf toys: the Music Box opened, next song, closed', 'knows_toys': True,
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 330,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'mouse': {**_drag(200, (207, 468), (400, 640), 3), '215': [['click', 400, 625]],
               '260': [['click', 400, 658]], '300': [['click', 400, 610]]}},
    # a seed packet (slot 3, Daisy Seeds) to the Back Yard, a seed out of it dropped on the lawn:
    # Sprite_Seed::RunAlways counts its timer down and plants it (GetAdjRegion(2), SetLive, BloomCA)
    {'name': 'shelf toys: a seed planted in the Back Yard',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 1000,
     'registry': {'First Time Run': 0}, 'goto': {'5': 'Back Yard'},
     'mouse': {**_drag(20, (161, 541), (300, 650), 6), **_drag(60, (300, 640), (520, 560), 6)}},
    # the Toy Closet (tools/closet.py): Ctrl+T; the first RunAlways loads the list (an empty
    # registry: every item new, scroll column 6; ListSize / NameInfo saved); ButtB held 8 frames (2
    # columns on), ButtA clicked; an item taken out and dropped on the floor, another dropped back
    # on the shelf (MoveAlpoInside: deleted), the taken cells' countdown sounds; Cleanup Toy Closet
    # (NukeToyz) deletes the one on the floor.  Quit and reload, Ctrl+T again: the saved names
    # are all known (no badge; the first half of the list, then the other half)
    {'name': 'Toy Closet: scroll, take out, put back, cleanup, quit and come back',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 95,
     'registry': {'First Time Run': 0},
     'mouse': {'10': [['press', 468, 190]], '18': [['release', 468, 190]],
               '22': [['press', 104, 190]], '23': [['release', 104, 190]],
               **_drag(26, (300, 180), (420, 470), 4), **_drag(40, (200, 120), (240, 200), 3)},
     'keys': {'5': [20], '80': [20]},
     'commands': {'60': [20045]},
     'quit_reload': {'frame': 70, 'seed': 5, 'now': 946684800 + 3600}},
    # the stools (tools/toybeh/_sprite_stol.py): Ctrl+T, ButtA held 10 frames (3 columns back: the
    # stools in the first column); the Short Stool taken out (the Crib's AddInHostExtraCode makes
    # two ledges, RemInHostExtraCode deletes them, the area's add two more: Area::AddLedge) and left
    # on the floor (resting: RunUpdate moves the ledges to its top), picked up again (its ledges to
    # the bottom strip of the playpen, (pp.l - 1, pp.b - 1, pp.r, pp.b)) and moved, then dropped
    # back on the shelf (MoveAlpoInside: SetShouldIBeDeleted, into the Crib: RemInHostExtraCode's
    # Area::RemoveLedge, the Crib's two new).  (A Calico let out here jumps onto a stool's second
    # ledge near frame 200 in the Python run, z-fixed after it; not a fixture: a pet that comes out
    # in the Toy Closet already differs between Python and JS at its first frame, the renderer's
    # line draws.)
    {'name': 'Toy Closet: a Short Stool taken out, moved, put back on the shelf',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 110,
     'registry': {'First Time Run': 0},
     'mouse': {'10': [['press', 104, 190]], '20': [['release', 104, 190]], **_drag(25, (140, 138), (420, 520), 6),
               **_drag(60, (420, 585), (650, 560), 6), **_drag(90, (650, 590), (300, 200), 6)},
     'keys': {'5': [20]}},
    # the Carrot Seeds' carrot as the Snow Scene snowman's nose (tools/toybeh/Carrot_Seeds.py): a
    # registry as a last session left it (Host Snow Scene's AlpoInfo: the carrot, LoadInfo 1; one
    # "Carrot 0's Location" record at its draw point, orientation 0); its InitToyExtraCode finds
    # the record (vslot 0x300, PushGroup(UsedBE): sic, then RemInHostExtraCode's UsedBA as it moves
    # in).  Pulled off and dropped in the snow (physical again, GrabbedB / RestingB), carried back
    # onto the snowman slowly (adj region 11; region 12's first rect: orientation 3 + rand % 3,
    # PushEventToAllPetz(0xD), PlayFoleySound(5)); quit and reload: the dtor appends record 1 (the
    # oldest stays first), the reloaded carrot matches it
    {'name': 'Carrot Seeds: the snowman\'s carrot nose pulled off, put back, kept by quit and reload',
     'seed': 1, 'reseed': 677355730, 'now': 946684800, 'timer': True, 'frames': 115,
     'registry': {'First Time Run': 0, "Host Snow Scene's ListSize": 1,
                  "Host Snow Scene's AlpoInfo": [{'toy': 'Carrot Seeds', 'name': 'Carrot', 'index': 1, 'sid': 0,
                                                  'rect': [150, 140, 190, 160], 'adj': [6] + [-1] * 36}],
                  'Carrot IDTotal Key': 1, "Carrot 0's Location": [170, 150], "Carrot 0's Physical": False,
                  "Carrot 0's Orientation": 0},
     'goto': {'5': 'Snow Scene', '90': 'Snow Scene'},
     'mouse': {**_drag(15, (170, 150), (400, 500), 6), **_drag(60, (400, 520), (175, 150), 6)},
     'quit_reload': {'frame': 85, 'seed': 5, 'now': 946684800 + 3600}},
    # the Clothes Closet: Ctrl+C; ButtA held 20 frames (5 columns back), a clothing item taken out
    # onto the floor (PORT: a generic toy, no Sprite_Clot class), another dropped back on the shelf;
    # Cleanup Clothes Closet (NukeClot)
    {'name': 'Clothes Closet: scroll, take out, put back, cleanup',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 70,
     'registry': {'First Time Run': 0},
     'mouse': {'10': [['press', 150, 190]], '30': [['release', 150, 190]],
               **_drag(35, (330, 130), (420, 470), 4), **_drag(45, (400, 200), (420, 240), 3)},
     'keys': {'5': [3]},
     'commands': {'60': [20046]}},
    # the menu bar (tools/shellmenu.py): a Siamese adopted as above (reseed 39, was 1 before the mice);
    # General Options
    # (DIALOG 128) at frame 60, OK with Play Environment Sounds off, the tips bar left off and the fourth wallpaper; the
    # Profile (183: its MatchStatus code, four draws) with a comment; Rename (160) to Tom; About
    # (129); Help > Startup Screens (the Intro Retail.dll pages 2006, 2007: Next, Previous, Done);
    # Options > Cleanup Area (CleanUpPlaypen: the toys on the floor into the case); Return a Petz
    # (161, 162, then the pet-out box 0x49)
    {'name': 'menu bar: General Options, Profile, Rename, About, Startup Screens, Cleanup, Return',
     'seed': 1, 'reseed': 39, 'now': 946684800, 'timer': True, 'frames': 110,
     'mouse': {'45': [['press', 498, 238]], '46': [['release', 498, 238]]},
     'commands': {'60': [20010], '65': [28000], '70': [22000], '75': [20024], '80': [20022],
                  '85': [20014], '95': [23500]},
     'answers': {'47': ['Kitty', 'Me'], '48': True,
                 '61': {'id': 1, 'checks': [False, False, False, False, True, False, False, False,
                                            False, False, False], 'index': 3, 'reset': False},
                 '66': 'a nice cat', '71': ['Tom', 'Me'], '76': True, '81': 10001, '82': 10000,
                 '83': 10002, '96': True, '97': True, '98': True}},
    # the photo dialog: a pet out (Pets in Playpen), the camera (ButtC) at frames 20 / 21 ->
    # DoPhotoDialog at 22: the subject's rect, PushEventToAllPetz(0x30), the modeless DIALOG 135;
    # its Next Pet (1053, one pet: the same) at 30, Group (1054, background on) at 35, Save (with
    # Auto Save on) at 40 -> petz0.bmp; the camera again at 50 / 51 -> auto-saved as petz1.bmp
    {'name': 'photo: the Petz Photo dialog, Next Pet, Group, Save, then an auto-saved photo',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 60,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'mouse': {'20': [['press', 100, 460]], '21': [['release', 100, 460]],
               '50': [['press', 100, 460]], '51': [['release', 100, 460]]},
     'commands': {'30': [['photo', 1053, None, None]], '35': [['photo', 1054, None, True]],
                  '40': [['photo', 1, True, True]]}},
    # the space bar: down at 20 -> the dialog; again at 30 -> its default button (Take Another); Group at 34 makes
    # that the default: 38 takes it again; Cancel at 42; down and up before the same frame at 46: none; the dialog
    # again at 50, hidden on the way to Arabia (ArabiaTrn), where the key does nothing, and shown again there
    {'name': 'photo: the space bar', 'seed': 1, 'now': 946684800, 'timer': True, 'frames': 260,
     'expect': {'events': {'None.photoDialog:open': 2, 'None.photoDialog:repaint': 2, 'None.photoDialog:hide': 1,
                           'None.photoDialog:show': 1, 'None.photoDialog:pets': 1}},
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'commands': {'20': [['space', True]], '22': [['space', False]], '30': [['space', True]],
                  '34': [['photo', 1054, None, True]], '38': [['space', True]], '42': [['photo', 2, None, None]],
                  '46': [['space', True], ['space', False]], '50': [['space', True]], '51': [['space', False]],
                  '70': [['space', True]], '71': [['space', False]]},
     'goto': {'60': 'ArabiaTrn'}},
    # three adopted pets: a Bulldog picked with the Adoption Center's ButtA (its menu at frame 7),
    # Adopt Now -> Care Alert (DIALOG 177, cursor foley 0x13) before the name dialog: cancelled the
    # first time, then on to the pledge, cancelled
    {'name': 'adoption: the Care Alert with three pets, cancelled, then accepted',
     'seed': 1, 'reseed': 1, 'now': 946684800, 'timer': True, 'frames': 65,
     'registry': {'First Time Run': 0},
     'adopted': [{'id': 3000 + k, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz', 'name': n}
                 for k, n in enumerate(('Callie', 'Tom', 'Kitty'))],
     'goto': {'1': 'Adoption Center'},
     'mouse': {'5': [['press', 231, 238]], '6': [['release', 231, 238]],
               '45': [['press', 498, 238]], '46': [['release', 498, 238]],
               '55': [['press', 498, 238]], '56': [['release', 498, 238]]},
     'answers': {'7': 3000, '47': False, '57': True, '58': ['Rex', 'Me'], '59': False}},
    # dressing (tools/clothes.py): a Calico in the playpen, Ctrl+C at frame 60 (it walks in); the
    # Giraffe Sweater (Sprite_Clot_Flat) taken from the shelf and dropped above the case rect, the
    # Witch Hat (Sprite_Clot_More) dropped near it.  NB: the Calico sits at the left edge then (rect
    # x -66..75), so both drops miss it (DropOnPet false: ToySprite's / ToySprite3D's RunClicksDropped,
    # pet event 3) and the press at frame 121 grabs nothing; the hat lies on the floor as the CLOTHES
    # ballz wearing it (re-timed when ClotMore got its ballz: its RunClicksDropped is ToySprite3D's,
    # the resting draw).  The Calico looks at the sweater from frame 119 (the clothes' CLZ loads reseed the
    # stream) and goes for the hat at 148.  A pet dressed and undressed: tools/fixtures_clothes.py
    {'name': 'Clothes Closet: a sweater put on and pulled off, a hat put on',
     'seed': 1, 'now': 946684800, 'timer': True, 'frames': 165,
     'registry': {'First Time Run': 0, 'Pets in Playpen': [3000, 0]},
     'adopted': [{'id': 3000, 'species': 0, 'lnz': 'Catz/Calico/LNZ/CA.lnz'}],
     'mouse': {**_drag(100, (248, 139), (236, 395), 6), **_drag(121, (270, 381), (380, 220), 4),
               **_drag(140, (380, 139), (235, 370), 6)},
     'keys': {'60': [3]}},
    # the adoption above (reseed 39) with the Siamese dressed at frame 70 (PORT test setup: a Flat sweater and an
    # Add hat, tools/clothes.py dress_for_test): Kitty.pet saves their ClothingSpecs (SaveClothingSpec)
    # and the reloaded pet comes out wearing them (LnzInfo::LoadClothes, PutOnAll)
    {'name': 'adoption: a Siamese dressed, quit and reload wearing its clothes', 'seed': 1,
     'reseed': 39, 'now': 946684800, 'timer': True, 'frames': 115,
     'mouse': {'45': [['press', 498, 238]], '46': [['release', 498, 238]]},
     'answers': {'47': ['Kitty', 'Me'], '48': True},
     'dress': {'70': ['Argyle Sweater', 'Witch Hat']},
     'quit_reload': {'frame': 75, 'seed': 5, 'now': 946684800 + 3600}},
]


# ----------------------------------------------------------------------------- a fixture pet
def make_lnz_pet(lnz_rel, at=(512, 600)):
    """-> make_pet(session, run, entry) for adopted entries: the breed's LNZ (res/<lnz_rel>)
    as a brain PetSprite in `run` whose start Sprite_Case::LoadPetz makes (PORT: the adopted
    pet's InitPetSprite draws and PetzInfo are not modelled; tools/petsprite.py).  An entry's 'age'
    (test setup): the pet's biorhythm 8 instead of the 30 of a grown pet never saved; 100 = drawn from
    its adult Linez alone, the size the cases with a mouse aimed at the pet were timed for.  Its 'bio'
    (test setup): {biorhythm index: value}.  'played' (test setup): the user has just played with it (PetzInfo +0x30, +0x44).
    Such a pet has no PetzInfo of its own (limits and times 0), so without this it is neglected from the start: ActNeglected
    (goal 0, 0x63) keeps it at the door, deaf to most of what a case does, until the first play."""
    from petsprite import PetSprite

    def make(session, run, e):
        n = sum(1 for r in session.runs() for q in r.beh.values() if hasattr(q, 's') and 'pet' in q.s)
        pet = PetSprite(run, os.path.join(S.ROOT, 'res', e.get('lnz', lnz_rel)), [], at,
                        ident='pet:%d' % n, brain=True, start=False)
        if 'age' in e:
            pet.brain.bio[8].set_val(e['age'])
            pet.brain.init_linez_file_stuff()
        for i, v in e.get('bio', {}).items():
            pet.brain.bio[int(i)].set_val(v)
        if e.get('played'):
            pet.brain.petzinfo.f30 = pet.brain.petzinfo.f44 = session.time_now()
        pet.s['sid'] = e['id']                       # +0x3698 = the LoadInfo id (3000..)
        run.beh[pet.s['id']] = pet
        run.props[pet.s['id']] = pet.s
        return pet.brain
    return make


def main(argv):
    import argparse
    import json
    ap = argparse.ArgumentParser()
    ap.add_argument('--ticks', type=int, default=60)
    ap.add_argument('--seed', type=int, default=1)
    ap.add_argument('--goto', action='append', default=[], help='T:NAME = Go To NAME before frame T')
    ap.add_argument('--pet', help='an adopted pet out at start-up: its LNZ under res/ (Pets in Playpen)')
    a = ap.parse_args(argv)
    reg = SH.Registry()
    adopted = []
    mk = None
    if a.pet:
        reg.set('First Time Run', 0)
        reg.set('Pets in Playpen', [3000, 0])
        adopted = [{'id': 3000, 'species': 0 if '/Catz/' in '/' + a.pet else 1, 'lnz': a.pet}]
        mk = make_lnz_pet(a.pet)
    ob = Oberon(a.seed, reg, adopted, stage=None, make_pet=mk)
    gotos = {}
    for g in a.goto:
        t, _, name = g.partition(':')
        gotos[int(t)] = name
    for f in range(a.ticks):
        if f in gotos:
            ob.go_to_area_by_name(gotos[f])
        n = len(ob.events)
        ran = ob.step()
        pets = ['%s@%s%s' % (b.pet.s['id'], b.pet.run.name, b.pet.s['rect'][:2]) for b in ob.all_pets()]
        print(f, ob.tick, ob.current.name, 'run' if ran else 'switch', ob.rng.s, pets,
              json.dumps([[e[1], e[2]] for e in ob.events[n:]], default=str)[:200])
    return 0


# births and growing up (tools/born.py): make_adopted_pet runs the family branch of
# InitPetSprite_LearnAboutSelf, handle_shl_requests sends requests 10 / 11 to born.
import born as _BO  # noqa: E402
_BO.install(Oberon)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
