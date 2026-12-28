#!/usr/bin/env python3
"""The three areas inside Petz 4.exe: the Playpen, the Desktop ("Fullscreen") and the screen saver, and the
screen saver's own program Petz 4.scr (docs/reverse-engineering/notes/playpen.md; mirror: faithful/exeareas.js).

  python tools/exeareas.py           the self-test

They derive from Area, not from DownloadArea: no DLL, no playscene, no SRF map, no ledges, lairs or mice, no
sprites of their own and no draws.  Each is a `user` object of a SceneRun (as tools/userscene.py's scenes) with the
answers of its virtual functions as attributes (AreaHooks: Area's own).

Area_Playpen (ctor 0x0052B320, "Playpen"): UsesBackground 0x0052B3C0 true, the wallpaper shl+0x388 tiled;
  GetHasClimbableWalls 0x0052B3D0 true; DoPhysics 0x0052B910 = AlpoSprite::Do2DPhysics (no gravity: a flat field with
  four walls); GetShlMode 2; the case and the pets come along as anywhere.  Its window can have any size
  (resize_playpen; "Playpen's AreaRect", 0x0052B4C0 / 0x0052B420).
Area_Transitory, the base of the other two: +0x690 = the area before (RealGoToArea 0x0052ADB0), a popup window
  over the whole work area without a menu (SetUpMyWindow 0x0052AE80; GetPetzMenuEnabled 0x0052BB10 false).
Area_Fullscreen (RealInitArea 0x0052AFA0, "Fullscreen", in the menus "Desktop"): GetShlMode 0x00549960 3,
  Do2DPhysics.  RealGoToArea 0x0052AFE0: the photo dialog closed, SetUpMyWindow, every window asked to redraw and
  XStage::FillStage(3): the save port is a copy of the screen, and that picture is the background; then event 0x32
  to all pets.  No tile port.  HandleWindozMessage 0x0052B140: back after another program was in front: the
  picture is taken again.  The interface to what is outside: `ob.desktop_picture`, a function () -> W * H palette
  indices (the screen without the game).  PORT: none given: one plain colour.
Area_ScreenSaver (ctor 0x0052BA30, "Screen Saver"): UsesBackground 0x0052BB30 = "SSV Use Wallpaper", without it
  the whole stage is filled with the colour 0xF4 every time (XStage+0xB4); GetShlMode 4, Do2DPhysics; no case, no pets
  come along (GetMoveCase, GetMovePetz false) and none are remembered at the exit (HidePetz 0x0052BB70 empty):
  g_ShlGlobals+0x2B set, PetModule::CheckForPetToComeOut (tools/petcase.py) lets out one or two adopted pets,
  who fetch toys (tools/goalssv.py).  RunUpdate is the Host's: no tips bar.
  RealGoToArea 0x0052C6D0, HandleScreenSaverMessage 0x0052C4B0 (a key, a button, the mouse 2 pixels away),
  EndScreenSaver 0x0052CB20 (the password, back to the area before), RealExitArea 0x0052C850.
  The interface to what is outside: `ob.verify_password`, a function () -> bool standing for VerifyScreenSavePwd of
  PASSWORD.CPL.  PORT: none given: no password (as in Windows without one).
  Nothing in the game measures idle time: Windows starts Petz 4.scr.  PORT: only the menu does.

The window's size: the Playpen's is the user's, the Desktop's the work area (g_ShlGlobals+0x29C), the screen saver's the
whole screen (+0x288); every other area's is the 1024 x 768 of its picture.  PORT: whoever runs the session tells the
screen (set_desktop); until then all of them are 1024 x 768.

Petz 4.scr (32-bit exe, WndProc 0x00401000): "SSV Mode" 0 Showcase, 1 Slide Show, 2 one of the two at random (its own
  rand(), srand(time(NULL))).  Showcase: it asks the running game with message 0x857 (DoWM_USER_SSVACTIVATE
  0x0052C000).  No adopted pet that could come ("SSV Num Adopted" 0): the Slide Show with DIALOG 10067.
  SlideShow: the photos of "PetzPix\\" and the default picture, one every "SSV Slide Delay" "seconds" of 60 / 17ths of a
  thousand ms (1.02 s).  Its options are DIALOG 2003 (DlgProc 0x0040275C)."""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.append(HERE)

import scene as S  # noqa: E402

STAGE = (1024, 768)                                  # an ordinary area's window
ARROW = -100                                         # CursorType: IDC_ARROW
NOT_GRABBED = 0x29A
FILL = 0xF4                                          # XStage+0xB0
DESKTOP_FILL = 0xF4                                  # PORT: the plain picture of a desktop
DEFAULT_PICTURE = (406, 396)                         # Petz 4.scr BITMAP 503; one product: Petz 4.exe 501 (Dogz) / 502 (Catz)
BORDER = 10                                          # 0x0041431C
MODES = ('Showcase', 'Slide Show', 'RANDOM')         # DIALOG 2003's 3129


def set_desktop(ob, w, h, work=None):
    """The screen (CShlGlobals' ctor: GetDeviceCaps -> +0x288) and its work area (SPI_GETWORKAREA -> +0x29C) in pixels.
    PORT: between two frames, and an area that is up keeps its window until it is gone to again."""
    ob.desk, ob.work = (w, h), tuple(work or (w, h))
    S.set_stage_size(S.W, S.H, (max(w, STAGE[0]), max(h, STAGE[1])))


def fit(ob, run):
    if isinstance(run.user, ExeArea) and run.playpen != ob.playpen:
        run.playpen = ob.playpen
        run.surface = run.user.surface(run)


def set_shl_rect(ob, size):
    """CShlGlobals::SetShlRect 0x00453CE0: g_ShlGlobals+0x2AC = (0, 0) to `size`, and theirScreenDrawPort's size."""
    rect = (0, 0, *size)
    if tuple(ob.playpen) == rect:
        return
    S.set_stage_size(*size)
    ob.playpen = ob.shl.r2AC = rect
    for run in ob.runs():
        fit(ob, run)
    if ob.xstage is not None:
        ob.xstage.resize(rect)
        for run in ob.runs():
            run.screen = ob.xstage.screen


def set_up_window(ob, run):
    """The window of the area gone to: MoveMyWindow (vslot 0xD4) with its WM_SIZE, or SetUpMyWindow (vslot 0x120)."""
    size = run.user.window_size(ob) if isinstance(run.user, ExeArea) else None
    set_shl_rect(ob, size or STAGE)
    fit(ob, run)


def resize_playpen(ob, w, h):
    """The user gives the Playpen's window another size: WM_SIZE, PetzApp::DoWM_SIZE 0x004751A0, no larger than the work area
    (GetMaxWindowSize 0x0052B6E0).  Everything outside is moved back in (Oberon::FixSpritesOffscreen).  PORT: the client
    area's size; in the original the frame and the menu bar are inside the limit."""
    run = ob.current.run
    if ob.work is not None:
        w, h = min(w, ob.work[0]), min(h, ob.work[1])
    if not isinstance(run.user, PlaypenArea) or w <= 0 or h <= 0:     # (0x00472FBA)
        return
    ob.playpen_size = (w, h)
    set_shl_rect(ob, (w, h))
    run.user.load_background(run)
    ob.fix_sprites_offscreen(run)


class AreaHooks:
    """What the rest asks an area that is not one of the game's playscenes: Area's own answers."""

    shl_mode = 2                                     # GetShlMode 0x00527090
    moves_case = moves_petz = True                   # GetMoveCase, GetMovePetz
    hides_petz = True                                # vslot 0x108 HidePetz 0x00528440
    grow = (0, 0, 0)                                 # GetWorldBoundary 0x00527C50 and nothing more
    indoor = True                                    # Area::GetIsIndoor
    climbable = False                                # GetHasClimbableWalls 0x00526FE0
    physics_2d = False                               # DoPhysics (vslot 0xAC): Do2DPhysics
    stops_sound = False                              # DownloadArea::RealExitArea's XSoundStopAll
    footsteps = True                                 # PlayFootstep (vslot 0x80) does something
    banner = True                                    # Area::RunUpdate 0x005272C0
    menu = True                                      # GetPetzMenuEnabled

    def uses_background(self, ob):
        return False

    def load_background(self, run):
        """Area::LoadBackground 0x005273F0 (vslot 0x44)."""
        run.session.load_tile_port(run)

    def after_go_to_area(self, run):
        """What an override of RealGoToArea does after Area's."""

    def message(self, run, kind, x=0, y=0):
        """HandleWindozMessage: 'key', 'button', 'move', 'activate' (x = 1 / 0) -> it took the message."""
        return False


class ExeArea(AreaHooks):
    name = ''

    def window_size(self, ob):
        """Its window's client size, None: as the playscenes'."""

    physics_2d = True
    footsteps = False                                # Area's empty 0x00526F70

    def __init__(self):
        self.sc = {'scene': self.name, 'background': '', 'sprites': [], 'ledges': [], 'toys': [], 'adjRegion': [],
                   'flags': {}, 'random': {}}

    def lairs(self, run):
        return []

    def has_mice(self):
        return False

    def move_mice(self, ses, run):
        """Area::MoveMice 0x005286D0: without a lair nothing."""

    def hole_type(self, x, y):
        return None

    def surface(self, run):
        """Area's own answers: surface 0, horizon 0, no walls."""
        import toyphys as TP
        cols, rows = ((n + 7) // 8 for n in run.playpen[2:])
        return TP.SurfaceMap({'cellSize': 8, 'cols': cols, 'rows': rows, 'map': [0] * (cols * rows),
                              'horizon': [0] * cols, 'wall': [0] * cols}, run.playpen)

    def init_area(self, run):
        """Area::RealInitArea: nothing of its own."""

    def load_background(self, run):
        """Area::LoadBackground 0x005273F0: the wallpaper as the tile port, or XStage::KillTilePort 0x00469560."""
        ob = run.session
        if self.uses_background(ob):
            import shellmenu as SM
            SM.load_wallpaper(ob, run)
            ob.load_tile_port(run)
        elif ob.xstage is not None:
            ob.xstage.kill_tile_port()


class PlaypenArea(ExeArea):
    name = 'Playpen'
    climbable = True

    def window_size(self, ob):
        if ob.playpen_size is None:                  # RealInitArea 0x0052B4C0
            r = ob.reg.get("Playpen's AreaRect", None)
            ob.playpen_size = (r[2] - r[0], r[3] - r[1]) if r else None
        if ob.playpen_size and ob.work:
            return tuple(map(min, ob.playpen_size, ob.work))
        return ob.playpen_size

    def uses_background(self, ob):
        return True


class TransitoryArea(ExeArea):
    menu = False

    def __init__(self):
        super().__init__()
        self.before = None                           # +0x690

    def real_go_to_area(self, run):
        self.before = run.session.previous


class FullscreenArea(TransitoryArea):
    name = 'Fullscreen'
    shl_mode = 3

    def __init__(self):
        super().__init__()
        self.f694 = 0                                # minimized: another program is in front

    def window_size(self, ob):
        """Area_Transitory::SetUpMyWindow 0x0052AE80: the work area."""
        return ob.work

    def fill_stage(self, ob):
        """XStage::FillStage 0x004693A0(3)."""
        if ob.xstage is not None:
            pic = ob.desktop_picture() if ob.desktop_picture is not None else None
            ob.xstage.fill_stage(3, pic if pic is not None else bytes([DESKTOP_FILL]) * len(ob.xstage.save))

    def real_go_to_area(self, run):
        ob = run.session
        self.f694 = 0
        ob.photo = None                              # DestroyWindow(g_DlgGlobals+0x24)
        ob.dlg.f28 = 0
        self.fill_stage(ob)
        super().real_go_to_area(run)

    def after_go_to_area(self, run):
        run.session.push_event_to_all_petz(0x32)

    def message(self, run, kind, x=0, y=0):
        if kind == 'activate':
            if not x:
                self.f694 = 1
            elif self.f694:
                self.f694 = 0
                self.fill_stage(run.session)
        return False


class ScreenSaverArea(TransitoryArea):
    name = 'Screen Saver'
    shl_mode = 4
    moves_case = moves_petz = hides_petz = banner = False

    def __init__(self):
        super().__init__()
        self.at = (0, 0)                             # +0x698 / +0x69C
        self.password = False                        # +0x6A4
        self.checked = None                          # DoPasswordCheck's last time
        self.rect = STAGE                            # +0x6AC: the window before (RealGoToArea 0x0052C6D0)

    def window_size(self, ob):
        """Area_ScreenSaver::SetUpMyWindow 0x0052BCC0: the whole screen."""
        self.rect = tuple(ob.playpen[2:])
        return ob.desk

    def uses_background(self, ob):
        return bool(ob.ssv.f9)

    def real_go_to_area(self, run):
        """RealGoToArea 0x0052C6D0 up to Area_Transitory's."""
        import cursorsprite as CU
        ob = run.session
        if not ob.shl.f7:                            # "Debug Screen Saver"
            ob.cursor_hidden = True                  # ShowCursor(0)
        self.at = tuple(run.at) if run.at is not None else (0, 0)
        self.password = bool(ob.ssv.fA and ob.verify_password is not None)
        ob.shl.f29 = 0                               # SetUpMyWindow 0x0052BCC0
        if ob.xstage is not None:
            ob.xstage.fill_stage(4)
            ob.xstage.fB4 = not ob.ssv.f9
        CU.xcursor(run).jump_cut_to_cursor(ARROW, True)
        super().real_go_to_area(run)

    def after_go_to_area(self, run):
        run.shl.f2B = 1
        run.shl.f368 = 0                             # CheckForPetToComeOut at once

    def message(self, run, kind, x=0, y=0):
        """HandleScreenSaverMessage 0x0052C4B0."""
        if not run.shl.f2B or kind not in ('key', 'button', 'move'):
            return False
        if kind != 'key':
            run.at = (x, y)                          # (GetCursorPos)
        if kind == 'move':
            if abs(x - self.at[0]) < 2 and abs(y - self.at[1]) < 2:
                return True
        self.end_screen_saver(run)
        return True

    def do_password_check(self, run):
        """DoPasswordCheck 0x0052CD40: true without a password; not again within 200 ms."""
        if not self.password:
            return True
        now = run.tick * 30
        if self.checked is not None and now - self.checked < 200:
            return False
        ok = bool(run.session.verify_password())
        self.checked = now
        return ok

    def end_screen_saver(self, run):
        """EndScreenSaver 0x0052CB20."""
        import cursorsprite as CU
        ob = run.session
        if not ob.shl.f2B:
            return
        if ob.ssv.fA and not self.do_password_check(run):
            self.at = tuple(run.at) if run.at is not None else (0, 0)
            return
        ob.shl.f2B = 0
        ob.cursor_hidden = False
        CU.xcursor(run).jump_cut_to_cursor(0, True)
        if self.before is not None and self.before.run is not run:
            ob.pending = self.before
        else:
            ob.go_to_area_by_name('Family Room')

    def real_exit_area(self, run):
        """RealExitArea 0x0052C850: the pets and the mice drop what they hold; the copies (+0x39AC & 0x200) and
        the mice are deleted, then the toys.  A pet of the game itself stays the area's child until the area
        gone back to has it (Area::MovePetz: it is still in Area::s_PetzList)."""
        import spritesearch as SS
        from goalssv import delete_sprite
        ob = run.session
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        for sp in lst:
            b = sp['pet'].brain if SS.is_pet(sp) else sp.get('mouse_obj')
            if b is None:
                continue
            b.detach_sprites(-1, NOT_GRABBED)
            if not SS.is_pet(sp) or getattr(b, 'no_save', False):
                delete_sprite(run, sp)
        lst = []
        SS.get_host_list(SS.area_host(run), lst, SS.Match(), 0, run)
        for sp in lst:
            if SS.is_toy(sp):
                delete_sprite(run, sp)
        if ob.xstage is not None:
            ob.xstage.fB4 = False
        set_shl_rect(ob, self.rect)
        ob.shl.f2B = 0
        ob.cursor_hidden = False


AREAS = {c.name: c for c in (ScreenSaverArea, FullscreenArea, PlaypenArea)}


# ------------------------------------------------------------------------------------- Petz 4.scr
def crand(rng, n):
    """(rand() >> 2) % n as C has it.  PORT: 0 for n = 0 (there a division by zero) [ORIG-BUG OB-462]."""
    v = rng.rand() >> 2
    return v % abs(n) if n else 0


def do_wm_user_ssvactivate(ob, password):
    """DoWM_USER_SSVACTIVATE 0x0052C000."""
    if ob.shl.f2B or not ob.shl.f2C:
        return
    ob.ssv.fA = int(bool(password))
    ob.go_to_area_by_name('Screen Saver')


def activate_ssv(ob):
    """WM_COMMAND 20001, Area_ScreenSaver::DoIDM_FILE_ACTIVATESSV 0x0052C130: ShellExecute("Petz 4.scr", "/s"),
    then Petz 4.scr's WM_CREATE 0x004012EF.  Its globals are the registry's.  PORT: a generator that asks nothing;
    the Slide Show is `ob.slideshow`, which faithful/index.html draws over the page."""
    import shell as SH
    from render_ballz import MsvcRand
    rng = MsvcRand(ob.time_now() & 0xFFFFFFFF)       # srand(time(NULL))
    rng.rand()                                       # CShlGlobals' constructor 0x0040528D, in the globals 0x00402BFD
    ssv = SH.SSvGlobals().load_globals(ob.reg)
    mode = ssv.f0
    if mode == 2:
        mode = crand(rng, 2)
    alone = mode == 0 and ob.reg.get('SSV Num Adopted', 0) == 0
    if mode == 0 and not alone:
        do_wm_user_ssvactivate(ob, ob.verify_password is not None)
        return
    ob.slideshow = SlideShow(ob, rng, ssv, alone)
    yield from ()


class SlideShow:
    """Petz 4.scr's Slide Show: SSvInit 0x0040186D, the picture 0x00401E59 (every 50 ms), WndProc's messages.
    draw() gives what is new to paint: {'wallpaper': name or None (black), 'picture': 'default' or the file's name,
    'rect': [l, t, r, b], 'border': 10 or 0, 'text': the STRING below it and its rect, or None, 'scale': [a, b]}.
    In a window under 640 x 480 (the Display Properties' preview, 0x004015BA) everything is a / b its size, but for the
    wallpaper's tile, which is drawn whole and only steps that far (0x00401DDE), and there is no border and no text."""

    def __init__(self, ob, rng, ssv, nag=False):
        self.ob, self.rng, self.ssv = ob, rng, ssv
        self.pictures = sorted(n for n in ob.store_pix if n.lower().endswith('.bmp'))
        self.count = len(self.pictures) + 1          # the last one: the default picture
        self.next = 0                                # in 17 ms
        self.nag = nag                               # DIALOG 10067 is up
        self.nag_ms = None
        self.at = None                               # the pointer when it started, 0x004167B0 (or its first move)
        self.near = False                            # 0x00416855: its last move was next to there
        self.done = False

    def size(self, name):
        d = self.ob.store_pix[name]
        return struct.unpack_from('<ii', d, 18) if len(d) >= 26 else None

    def draw(self, ms, W, H):
        """0x00401E59 at timeGetTime() `ms` in a W x H window -> what to paint, or None."""
        t = ms // 17
        if t <= self.next:
            return None
        k = crand(self.rng, self.count)
        out = {'wallpaper': self.ob.reg.get('Playpen Wallpaper', 'Logo') if self.ssv.f9 else None, 'picture': None,
               'rect': None, 'border': 0, 'text': None, 'scale': None}
        small = W < 640 or H < 480
        if small:
            out['scale'] = [3 * W, 1280] if 640 // max(1, W) > 3 else [W, 640]
        name = 'default' if k == self.count - 1 else self.pictures[k]
        size = DEFAULT_PICTURE if name == 'default' else self.size(name)
        if size is not None:
            w, h = size
            if small:
                w, h = (n * out['scale'][0] // out['scale'][1] for n in size)
            border = 0 if small else BORDER
            # the default picture: 20 from the left, but at the top edge itself (0x004020FB pushes the bare remainder)
            m, bx, by = (40, 20, 0) if name == 'default' else (2 * border, border, border)
            x = crand(self.rng, W - w - m) + bx
            y = crand(self.rng, H - h - m) + by
            out.update(picture=name, rect=[x, y, x + w, y + h], border=0 if name == 'default' else border)
            if name == 'default' and self.count == 1 and not small:
                out['text'] = [5303, [x - 25, y + h + 7, x + w + 25, y + h + 0x50]]
        self.next = t + self.ssv.f4 * 60
        return out

    def nag_place(self, ms, W, H, w, h):
        """DlgProc 0x00402636's timer: every 10 s the dialog (w x h) elsewhere -> (x, y) or None."""
        if self.nag_ms is None:
            self.nag_ms = ms
        if ms - self.nag_ms < 10000:
            return None
        self.nag_ms = ms
        return crand(self.rng, W - w - 20) + 10, crand(self.rng, H - h - 20) + 10

    def message(self, kind, x=0, y=0):
        """A key (x its code), a button, a mouse move -> the show is over.  Space: the next picture at once
        (0x00401839; the caller draws).  Under the dialog the window gets nothing; its answer posts a key (0x0040118A).
        A key and a button post WM_CLOSE, and so does the pointer more than 4 pixels away, |dx| + |dy|
        (DefScreenSaverProc 0x00405F18).  WndProc drops a WM_CLOSE after a move of less than 2 (0x0040106C), so a key
        or click with the mouse just nudged does nothing the first time [ORIG-BUG OB-570]."""
        if self.nag:
            if kind != 'nag':
                return False
        elif kind == 'key' and x == 0x20:
            self.next = 0
            return False
        elif kind == 'move':
            if self.at is None:
                self.at = (x, y)
            dx, dy = abs(x - self.at[0]), abs(y - self.at[1])
            self.near = dx < 2 and dy < 2
            if dx + dy <= 4:                         # 0x004155DC
                return False
        if self.near and kind != 'nag':
            self.near = False
            return False
        self.done = True
        self.ob.slideshow = None
        return True


def do_ssv_options(ob):
    """WM_COMMAND 20012, DoIDM_OPTIONS_SCREENSAVER 0x0052C2A0, a generator.  PORT: the original writes Petz 4.scr into
    SYSTEM.INI and opens Windows' Display Properties, whose Settings button shows DIALOG 2003 of Petz 4.scr
    (0x0040275C); here that dialog at once.  The answer {'id': 1, 'mode', 'seconds', 'sound', 'wallpaper'} or None;
    the seconds are held to 1..300 (0x004028D1)."""
    import shell as SH
    ssv = SH.SSvGlobals().load_globals(ob.reg)
    ans = yield {'kind': 'dialog', 'id': 2003, 'modes': list(MODES), 'mode': ssv.f0, 'seconds': ssv.f4,
                 'sound': bool(ssv.f8), 'wallpaper': bool(ssv.f9)}
    if not ans or ans.get('id') != 1:
        return
    ssv.f0 = max(0, min(2, int(ans['mode'])))
    ssv.f4 = max(1, min(300, int(ans['seconds'])))
    ssv.f8, ssv.f9 = int(bool(ans['sound'])), int(bool(ans['wallpaper']))
    ssv.save_options(ob.reg)
    ob.ssv.load_globals(ob.reg)                      # message 0x85C to the game: LoadGlobals 0x00454F90


def _self_test():
    from render_ballz import MsvcRand

    class Ob:
        store_pix = {'b.bmp': b'BM' + bytes(16) + struct.pack('<ii', 100, 80) + bytes(8), 'a.txt': b''}
        reg = {}
    import shell as SH
    ssv = SH.SSvGlobals().load_globals(SH.Registry())
    s = SlideShow(Ob(), MsvcRand(1), ssv)
    assert s.count == 2
    seen = set()
    for i in range(20):
        d = s.draw(100 + i * 20 * 1021, 1024, 768)
        assert d is not None and s.draw(101 + i * 20 * 1021, 1024, 768) is None
        l, t, r, b = d['rect']
        assert l >= d['border'] and t >= d['border'] and r <= 1024 - d['border'] and b <= 768 - d['border']
        seen.add(d['picture'])
    assert seen == {'default', 'b.bmp'}
    assert not s.message('move', 5, 5) and not s.message('move', 6, 6) and not s.message('key', 0x20)
    assert s.message('move', 8, 7) and s.done
    print('exeareas self-test: ok')
    return 0


if __name__ == '__main__':
    sys.exit(_self_test())
