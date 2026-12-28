"""Sprite_PCan and Sprite_PBru: the exe's paint can and its brush (mirror: faithful/toybeh/_sprite_pcan.js).
The DLL (Toyz/Paint Can.toy, tools/toybeh/Paint_Can.py) adds only the two InitToyExtraCode (adj
values), the brush's InitToyResources, the two PlayFoleySound and the can's GetNew.

Sprite_PCan (the can; Host part +0x3430, EOpen 2):
  ctor 0x0057B1D0: +0x365C/D/E/+0x3660 = 1, +0x366C = 5, +0x3674 = 0x13, the mouth rect
    +0x3C70..+0x3C7C = 0, the paint countdown +0x3C80 = 0, the colour +0x3C84 = 7.  No rand().
  InitToyExtraCode 0x0057B4C0 (after the DLL's): CDataFile::GetInstData("%s %d's Paint Color"
    (name +0x369A, session id +0x3698), &+0x3C84, 4, 3, 0) (a missing value leaves it), then
    SetColor (vslot 0x2F4).
  InitToyHostStuff 0x0057B520: Host::InitHost(2, false, 0) (tools/toybeh/_toy_host.py: InitFillOnce).
  RealFillOnce(mode, refill) 0x0057B540: not refill -> GetNew (vslot 0x2FC, the DLL: DLLNew(2,
    "\\Resource\\Toyz\\Paint Can.toy", 1) = the brush), its InitToy(1, NULL) (vslot 0x2DC: its
    rand() draws), the Host vslot 0x14 MoveAlpoInside(brush, NULL).  So the brush comes only the
    first time the can is filled (the OnceOnly key); afterwards Host::LoadToyz brings it back.
  GetMoreRoom 0x0057B2E0: GetHostSize(0) == 0.  GetColor 0x0057B300: +0x3C84.
  RunUpdate 0x0057B590: AlpoSprite::RunUpdate, +0x3C80 = max(+0x3C80 - 1, 0), UpdateFilmstripAndRect.
  RunClicksClicked 0x0057B5E0 (the right click): AlpoSprite's (empty); DestroyMenu(shl+0x6E0),
    CreatePopupMenu -> shl+0x6E0; 14 items InsertMenuItem(pos i, MIIM_TYPE|MIIM_ID (0x13),
    MFT_OWNERDRAW (0x100), wID 100 + i); pt = (draw rect right - 3, (top + bottom) / 2 (C)),
    ClientToScreen(shl+0x4C8); shl+0x48C / +0x490 = pt, +0x494 = 0, +0x498 = this;
    CommandList::Push({9, the menu}) (PetzApp::HandleTrackPopupMenu 0x00475B30).  The owner draw:
    WinMenu::DoWMMeasureItem 0x00476B10 (ids 100..113: 0x4B x 0x12) and DoWMDrawItem 0x00476DE0
    (the item rect filled with GetSysColor(selected ? COLOR_HIGHLIGHT : shl+0x498's GetColor
    (vslot 0x2F0) == id - 100 ? COLOR_HIGHLIGHTTEXT : COLOR_MENU), InflateRect -2, then 10 bars of
    width / 10 (C) in g_PetzPalette entries 10c + 10 .. 10c + 19).  The pick:
    PetzApp_DoWMCommand 0x004740A0, ids 100..113 -> shl+0x498 vslot 0x2F4 SetColor(id - 100),
    shl+0x498 = NULL (tools/gotomenu.py).
  RunClicksGrabbed 0x0057B730 / RunClicksDropped 0x0057B760: ToySprite's with "GrabbedB" /
    ("DroppedB", "RestingB") while it hosts the brush, else the A groups.
  GetDropTest(d) 0x0057B7B0: d's draw point or the cursor (shl+0x2F8) in the mouth -> d's
    GetPCanable (vslot 0x150, +0x365F: the brush) and GetMoreRoom -> 2; else the host +0x3B68 an
    Area -> 1; else 0.
  MoveAlpoInside(d, by) 0x0057B890: d SetDrawPoint(the mouth's centre, C / 2), SetGrabRect(mouth)
    (vslot 0x230), by set -> PlayFoleySound(5, -1); Host::MoveAlpoInside (appended).
  SetUsed(who) 0x0057B910: +0x3C80 == 0 -> Paint (vslot 0x2F8); AlpoSprite::SetUsed.
  SetColor(c) 0x0057B940: +0x3C84 = c, RemapColor(0x50, 10c + 10, 10) of the main strip +0x3C2C
    and the _Away strip +0x3C68, every hosted sprite with adj[2] == 0x13 (the brush) SetColor(c)
    (vslot 0x2F0), SetDirty(1).
  Paint 0x0057BAB0: the brush's (below) at the can's own draw point, its colour +0x3C84; after a
    paint +0x3C80 = 0xE.
  MoveAwayFrameTo(off, ..) 0x0057BDA0: MoreAwayFrameTo(GetCommentIndex(hosting ? "AwayA" :
    "AwayB") + off) (the case shelf: tools/caseshelf.py away_index).
  AddAlpoExtraCode 0x0057BDF0 (the brush in): PushGroup("RestingB") (no Reset),
    UpdateFilmstripAndRect.  RemAlpoExtraCode 0x0057BE30 (out): PushGroup("RestingA"),
    UpdateFilmstripAndRect, PlayFoleySound(3, -1).
  RemInHostExtraCode 0x0057BE80: ToySprite's with (GrabbedB, RestingB) / (GrabbedA, RestingA).
  FixRects(flag) 0x0057BED0: the mouth = GetDrawRect with bottom = top + (the host is g_Case ?
    0xF : 0x1E) (every call); GetMoved (vslot 0x23C) or flag -> SetMoved(0) (vslot 0x240), each
    hosted sprite SetDrawPoint(the mouth's centre, C / 2); then each hosted sprite SetGrabRect(mouth)
    (vslot 0x230), this SetDirty(its draw rect, 0) (vslot 0x48) and SetDirty(its region +0x160, 0)
    (vslot 0x44, XSprite 0x0045D360: PORT, not modelled).
  ~Sprite_PCan 0x0057B340: as the brush's (below), for "%s %d's Paint Color" and +0x3C84.

Sprite_PBru (the brush; a plain ToySprite):
  ctor 0x0057A8F0: +0x365C..+0x3660 = 1 (+0x365F GetPCanable 0x00520650), +0x3670 = 0x14, the
    countdown +0x3C70 = 0, the colour +0x3C74 = 7.
  InitToyExtraCode 0x0057ABA0: GetInstData("%s %d's Paint Color", &+0x3C74, ..) then SetColor
    (vslot 0x2F0).  GetColor 0x0057A9E0 (vslot 0x2F4).
  RunUpdate 0x0057AC00: AlpoSprite::RunUpdate; +0x3C70 = max(+0x3C70 - 1, 0); grabbed (+0x3C40,
    by the cursor or a pet) and +0x3C70 == 0 -> Paint (vslot 0x2F8); UpdateFilmstripAndRect.
  SetUsed(who) 0x0057AC70: +0x3C70 == 0 -> Paint; AlpoSprite::SetUsed.
  SetColor(c) 0x0057ACA0: +0x3C74 = c, RemapColor(0x50, 10c + 10, 10) of both strips, SetDirty(1).
  Paint 0x0057ACF0: g_CursorSprite+0x3CC4 > 0x16F8 and not (shl and shl+0x2B, the screen saver)
    -> nothing.  Area_CollectHosts(g_CurrentArea, ChrzMatch, 0, 0) (the area's pets and mice);
    dp = GetDrawPoint + (-18, -10) (dwords 0x005A93E0 / 0x005A93E4: the bristles); the sprites
    last first, the first whose draw rect holds dp (half-open) is the only one looked at:
      its GetIsBehind(g_Case, 1) (vslot 0x1BC) and dp in the case's draw rect -> nothing;
      a pet (vslot 0x10): g = XBallz::HitColorGroupTest(its draw rect, its BallState +0x31B8, dp)
        0x0042D790 (tools/paint.py); g >= 0 and not (the screen saver and not (+0x39AC & 0x200)) ->
        XBallz::SetGroupColor(g, colour) 0x0042CB10, the pet's PushEvent(0xE, this, +0x3C40 or
        g_CursorSprite) (vslot 0x77C: EventPaint, tools/goalpaint.py), not the screen saver ->
        CreateHeadShot(0xF3) (vslot 0x450), painted;
      a mouse (vslot 0x1C): XBallz SetGroupBallColor(9, colour) (tools/mice.py) and painted;
      not painted -> nothing.  Painted: +0x3C70 = GetCommentCount(GetCommentIndex("UsedA")) (10);
      grabbed and the main strip's stack empty -> PushGroup("UsedA"); PlayFoleySound(8, -1).
  AddInHostExtraCode(host) 0x0057B010: ToySprite's; the host an AlpoSprite with adj[2] == 0x14
    (the can: AdjMatch(2, 0, 0x14)) -> SetColor(the host's GetColor) (vslot 0x2F0 both).
  ~Sprite_PBru 0x0057AA20: shl, shl+0x2C, shl+0x30, not g_SSvGlobals+0x10, GetSaveable (vslot
    0x178) and not (+0x39AC & 0x200): shl+0x2D (shutting down) -> SetInstData("%s %d's Paint
    Color", &+0x3C74, 4, 3); else DelInstData.

Filmstrip::RemapColor(src, dst, n) 0x00442D50: the filmstrip already remapped (+0x29) -> its data
reloaded first; the header unshared (0x0043EE60: this sprite's own copy); for k = 0..n-1 every
byte of the FLM data equal to T[fix(src + k)] becomes T[fix(dst + k)] (fix: 0xFF -> 0xF4, 0 ->
0xF5, 8 -> 7, 9 -> 0xF8; T = XDrawPort::sColorIndexTranslateTable, identity on 10..149, so for
these ranges the bytes 80..89 become 10c + 10 .. 10c + 19).  Colour 7 is the strips' own (80).

rand() draws: none here (the DLL: 7 per InitToyExtraCode when `first`, 1 or 2 per PlayFoleySound;
the pets' goal / plan code draws for the painted pet).
"""
import copy

import paint as PA
import spritesearch as SS
from headshot import create_head_shot
from scenebeh._engine import cdiv, get_draw_point, set_draw_point
from toybeh._grab import GrabToy, cursor_in, toy_run_clicks_grabbed, toy_run_clicks_dropped
from toybeh._sprite_box import set_grab_rect
from toybeh._sprite_spra import get_is_behind
from toybeh._toy import Toy
from toybeh._toy_host import ToyHost, beh_of, init_host, fix_session_id, host_name, registry
import hold

NATIVE = 7                     # the colour the strips are drawn in (index 0x50)
SRC = 0x50                     # RemapColor's source range start
N_COLORS = 14                  # the popup's items (ids 100..113)
MENU_ID = 100
BRUSH_OFF = (-18, -10)         # dwords 0x005A93E0 / 0x005A93E4
WIGGLE_MAX = 0x16F8            # g_CursorSprite+0x3CC4 above this: no paint
CAN_PAINT_WAIT = 0xE           # Sprite_PCan::Paint's +0x3C80
HEAD_SHOT = 0xF3
EV_PAINTED = 0xE
ADJ_BRUSH = 0x13               # adj[2] of the brush (SetColor passes the colour to it)
ADJ_CAN = 0x14                 # adj[2] of the can (the brush takes its colour in it)
COLOR_KEY = "%s %d's Paint Color"


def remap_color(orig, src, dst, n):
    """Filmstrip::RemapColor(src, dst, n) 0x00442D50 on this sprite's copy of `orig` (see the module
    docstring): a new Strip sharing the header, its FLM bytes remapped from the original's."""
    if orig is None:
        return None
    assert 10 <= src and src + n <= 150 and 10 <= dst and dst + n <= 150
    data = bytes(orig.flm)
    for k in range(n):
        if src + k != dst + k:
            data = data.replace(bytes([src + k]), bytes([dst + k]))
    s = copy.copy(orig)
    s.flm = data
    return s


def _shl(run):
    ob = getattr(run, 'session', None)
    return getattr(ob, 'shl', None) if ob is not None else None


def _screen_saver(run):
    """g_ShlGlobals+0x2B (the screen saver)."""
    shl = _shl(run)
    return bool(shl is not None and getattr(shl, 'f2B', 0))


def _inst_color(run, t, c):
    """CDataFile::GetInstData("%s %d's Paint Color", &c, 4, 3, 0): the stored value, else c."""
    reg = registry(run)
    if reg is None:
        return c
    return reg.get(COLOR_KEY % (t['vars'].get('name') or t['toy'], t.get('sid', 0)), c)


def save_color(ob, t):
    """The dtors' tail (~Sprite_PBru 0x0057AA20 / ~Sprite_PCan 0x0057B340): shl+0x2C,
    +0x30, GetSaveable -> shl+0x2D set: SetInstData(key, colour), else DelInstData."""
    if not (ob.shl.f2C and ob.shl.f30) or not t['vars'].get('saveable', True):
        return
    key = COLOR_KEY % (t['vars'].get('name') or t['toy'], t.get('sid', 0))
    if getattr(ob.shl, 'f2D', 0):
        ob.reg.set(key, t['vars']['color'])
    else:
        ob.reg.delete(key)


def _in(r, x, y):
    return r[0] <= x < r[2] and r[1] <= y < r[3]


def paint(run, beh, t, off, color):
    """Sprite_PBru::Paint 0x0057ACF0 / Sprite_PCan::Paint 0x0057BAB0 up to the painted branch ->
    True when something was painted (the caller's tail)."""
    if run.vars.get('cursorWiggles', 0) > WIGGLE_MAX and not _screen_saver(run):
        return False                     # g_CursorSprite+0x3CC4 (cursorsprite.py)
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.ChrzMatch(), 0, run)
    x, y = get_draw_point(t)
    x, y = x + off[0], y + off[1]
    case = getattr(run, 'case', None)
    cs = case.s if case is not None else None
    for q in reversed(lst):
        if not _in(q['rect'], x, y):
            continue
        if cs is not None and get_is_behind(run, q, cs) and _in(cs['rect'], x, y):
            return False
        painted = False
        if SS.is_pet(q):
            import petsensors as PS
            br = PS.brain_of(q)
            if br is not None:           # PORT: a pet without a brain has no BallState here
                g = PA.hit_color_group_test(br, q['rect'], (x, y))
                ss = _screen_saver(run)
                if g >= 0 and not (ss and not q['vars'].get('f39AC_200')):
                    pd = q['pet'].drawer
                    PA.set_group_color(pd, g, color, ss)
                    PA.apply_to_scene(pd)
                    run.event(q, 'painted', g, color)
                    who = t['vars'].get('s3C40')
                    br.push_event(EV_PAINTED, t, who if who is not None else SS.CURSOR)
                    if not ss:
                        run.event(q, 'createHeadShot', HEAD_SHOT)
                        create_head_shot(q['pet'])
                    painted = True
        if SS.is_mouse(q):
            mo = q.get('mouse_obj')
            if mo is not None:                   # XBallz::SetGroupBallColor 0x0042CCB0 (tools/mice.py)
                PA.set_group_ball_color(mo.drawer, 9, color, _screen_saver(run))
                PA.apply_to_scene(mo.drawer)
            run.event(q, 'painted', 9, color)
            return True
        return painted
    return False


def _paint_tail(run, beh, t):
    """The painted tail: grabbed and the main strip's stack empty -> PushGroup("UsedA");
    PlayFoleySound(8, -1)."""
    p = t.get('player')
    if t['vars'].get('s3C40') is not None and p is not None and p.empty():
        p.push_group('UsedA')
    beh.foley(run, t, 8, -1)


def set_strips(t, c):
    """RemapColor(0x50, 10c + 10, 10) of the main strip and the _Away strip."""
    v = t['vars']
    t['strip'] = remap_color(v['strip0'], SRC, 10 * c + 10, 10)
    t['away'] = remap_color(v['away0'], SRC, 10 * c + 10, 10)


def menu_items(c):
    """The popup's 14 owner-drawn items (wID 100 + i): the swatch is palette entries 10i + 10 ..
    10i + 19, `current` the item DoWMDrawItem highlights (the can's colour)."""
    return [{'id': MENU_ID + i, 'text': '', 'swatch': list(range(10 * i + 10, 10 * i + 20)),
             'current': i == c} for i in range(N_COLORS)]


def menu_pick(ob, c):
    """PetzApp_DoWMCommand 0x004741B3: ids 100..113 -> shl+0x498 vslot 0x2F4 SetColor(id - 100) (the
    can that opened the popup), shl+0x498 = NULL."""
    import caseshelf as CS
    t = getattr(ob.shl, 'f498', None)
    if t is not None:
        r = CS.owner_run(ob, t)
        b = r.beh.get(t['id']) if r is not None else None
        if b is not None:
            b.set_color(r, t, c)
    ob.shl.f498 = None


class SpritePCan(ToyHost):
    """The can (the DLL module sets ADJ and its foley)."""
    GRAB_CURS = 5           # +0x366C: Sprite_PCan ctor 0x0057B286

    EOPEN = 2
    ADJ = ()

    def __init__(self, run, t):
        """Sprite_PCan::Sprite_PCan 0x0057B1D0."""
        super().__init__(run, t)
        v = t['vars']
        v.update(f365C=True, f365D=True, f365E=True, f3660=True, s366C=5, s3674=0x13)
        v['mouth'] = [0, 0, 0, 0]        # +0x3C70..+0x3C7C
        v['s3C80'] = 0                   # the paint countdown
        v['color'] = NATIVE              # +0x3C84
        v['hosted'] = []
        v['eopen'] = 2
        v['strip0'], v['away0'] = t['strip'], t['away']
        t['drop_test'] = lambda r, d: self.get_drop_test(r, t, d)
        t['move_inside'] = lambda r, d, by: self.move_alpo_inside(r, t, d, by)

    def exe_init_extra(self, run, t, first):
        """Sprite_PCan::InitToyExtraCode 0x0057B4C0.  PORT: the session id is fixed here (the
        original's InitAlpoSprite -> SetLoadInfo -> FixSessionID ran before)."""
        fix_session_id(run, t)
        self.set_color(run, t, _inst_color(run, t, t['vars']['color']))

    def init_host_stuff(self, run, t):
        """InitToyHostStuff 0x0057B520: InitHost(2, false, 0)."""
        init_host(run, t, 2, lambda m, r: self.real_fill_once(run, t, m, r))

    def real_fill_once(self, run, t, mode, refill):
        """RealFillOnce 0x0057B540."""
        if refill:
            return
        q = self.new_child(run, t, 1)
        self.move_alpo_inside(run, t, q, None)

    def load_toyz(self, run, t):
        """Host::LoadToyz 0x0053DB60 (Host vslot 0xC, from the host loading the can): "Host %s's
        ListSize" / AlpoInfo of this can (the brush): each one made (tools/caseshelf.py load_one)
        and MoveAlpoInside(it, NULL) (Host vslot 0x14)."""
        import caseshelf as CS
        reg = registry(run)
        if reg is None:
            return
        for rec in CS.saved(reg, host_name(t)):
            q = CS.load_one(run, rec)
            self.move_alpo_inside(run, t, q, None)

    def destroy(self, ob, run, t):
        """At shutdown: ~Sprite_PCan 0x0057B340's colour, then Host::~Host 0x0053CB20's
        SaveToyz(true) of the brush, then the brush's own destructor."""
        import caseshelf as CS
        save_color(ob, t)
        kids = [q for q in self.hosted(t) if q is not None]
        CS.save_toyz(ob, host_name(t), kids)
        for q in kids:
            b = beh_of(run, q)
            if b is not None and hasattr(b, 'destroy'):
                b.destroy(ob, run, q)

    def freed(self, ob, run, t):
        """Freed in play: the colour's DelInstData, then ToyHost's."""
        save_color(ob, t)
        super().freed(ob, run, t)

    def get_color(self, run, t):
        """GetColor 0x0057B300 (vslot 0x2F0)."""
        return t['vars']['color']

    def set_color(self, run, t, c):
        """SetColor 0x0057B940 (vslot 0x2F4)."""
        v = t['vars']
        v['color'] = c
        set_strips(t, c)
        for q in self.hosted(t):
            if q is not None and q['vars']['adj'][2] == ADJ_BRUSH:
                b = beh_of(run, q)
                if b is not None:
                    b.set_color(run, q, c)
        hold.hosted_set_dirty(run, t, True)
        return c

    def get_more_room(self, run, t):
        """GetMoreRoom 0x0057B2E0: GetHostSize(0) == 0."""
        return not [q for q in self.hosted(t) if q is not None]

    def hosting(self, t):
        return bool([q for q in self.hosted(t) if q is not None])

    def get_drop_test(self, run, t, d):
        """GetDropTest(d) 0x0057B7B0."""
        r = t['vars']['mouth']
        x, y = get_draw_point(d)
        if not (_in(r, x, y) or cursor_in(run, r)):
            return 0
        if d['vars'].get('pcanable', False) and self.get_more_room(run, t):
            return 2
        return 1 if run.in_area(t) else 0

    def move_alpo_inside(self, run, t, q, by):
        """MoveAlpoInside(q, by) 0x0057B890."""
        r = t['vars']['mouth']
        set_draw_point(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        set_grab_rect(q, r)
        if by is not None:
            self.foley(run, t, 5, -1)
        self.host_add(run, t, q)
        return True

    def add_alpo_extra(self, run, t, q):
        """AddAlpoExtraCode 0x0057BDF0: PushGroup("RestingB"), UpdateFilmstripAndRect."""
        if t.get('player') is not None:
            t['player'].push_group('RestingB')
        run.update_filmstrip_and_rect(t)

    def rem_alpo_extra(self, run, t, q):
        """RemAlpoExtraCode 0x0057BE30: PushGroup("RestingA"), UpdateFilmstripAndRect,
        PlayFoleySound(3, -1)."""
        if t.get('player') is not None:
            t['player'].push_group('RestingA')
        run.update_filmstrip_and_rect(t)
        self.foley(run, t, 3, -1)

    def rem_in_host_extra(self, run, t, grabbed, resting):
        """RemInHostExtraCode 0x0057BE80."""
        h = self.hosting(t)
        super().rem_in_host_extra(run, t, 'GrabbedB' if h else 'GrabbedA', 'RestingB' if h else 'RestingA')

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x0057B730."""
        toy_run_clicks_grabbed(run, self, t, 'GrabbedB' if self.hosting(t) else 'GrabbedA')

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped 0x0057B760."""
        h = self.hosting(t)
        toy_run_clicks_dropped(run, self, t, 'DroppedB' if h else 'DroppedA', 'RestingB' if h else 'RestingA')

    def run_clicks_clicked(self, run, t):
        """RunClicksClicked 0x0057B5E0: the colour popup (ShellRequest 9)."""
        ob = getattr(run, 'session', None)
        r = t['rect']
        pt = [r[2] - 3, cdiv(r[1] + r[3], 2)]          # PORT: ClientToScreen: the client point
        if ob is None:
            run.event(t, 'popupMenu', 'paint', pt)
            return
        shl = ob.shl
        shl.f48C, shl.f490 = pt
        shl.f494 = 0
        shl.f498 = t
        ob.push_request(9, {'items': menu_items(t['vars']['color']), 'at': pt, 'menu': 'paint'})

    def away_index(self, run, t):
        """MoveAwayFrameTo 0x0057BDA0: "AwayA" while hosting, else "AwayB"."""
        return t['away'].comment_index('AwayA' if self.hosting(t) else 'AwayB')

    def in_case(self, run, t):
        return bool(t['vars'].get('in_case'))

    def fix_rects(self, run, t, flag):
        """FixRects 0x0057BED0."""
        v = t['vars']
        r = list(t['rect'])
        r[3] = r[1] + (0xF if self.in_case(run, t) else 0x1E)
        v['mouth'] = r
        kids = [q for q in self.hosted(t) if q is not None]
        if v.get('moved') or flag:
            v['moved'] = False
            for q in kids:
                set_draw_point(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
                self.child_set_dirty(run, t, q)                  # SetDrawPoint's SetDirty(true)
        for q in kids:
            set_grab_rect(q, r)
            hold.set_dirty_rect(run, t, q['rect'], False)        # 0x0057C063
            hold.set_dirty_region(run, t, q, False)              # 0x0057C07A

    def update(self, run, t):
        """RunUpdate 0x0057B590."""
        self.alpo_run_update(run, t)
        v = t['vars']
        v['s3C80'] = max(v['s3C80'] - 1, 0)
        run.update_filmstrip_and_rect(t)

    def set_used(self, run, t, who=None):
        """SetUsed 0x0057B910."""
        if t['vars']['s3C80'] == 0:
            self.paint(run, t)
        super().set_used(run, t, who)

    def paint(self, run, t):
        """Paint 0x0057BAB0."""
        if paint(run, self, t, (0, 0), t['vars']['color']):
            t['vars']['s3C80'] = CAN_PAINT_WAIT
            _paint_tail(run, self, t)


class SpritePBru(GrabToy):
    """The brush (the DLL module sets BASE, ADJ and its foley)."""

    BASE = 'PBRU_X1'
    ADJ = ()

    @staticmethod
    def name_of(index):
        return 'Paint Brush'

    def __init__(self, run, t):
        """Sprite_PBru::Sprite_PBru 0x0057A8F0."""
        super().__init__(run, t)
        v = t['vars']
        v.update(f365C=True, f365D=True, f365E=True, pcanable=True, f3660=True, s3670=0x14)
        v['name'] = 'Paint Brush'        # its LoadInfo name (RCDATA 1003 #1)
        v['s3C70'] = 0                   # the paint countdown
        v['color'] = NATIVE              # +0x3C74

    def init_resources(self, run, t):
        """The DLL's InitToyResources: \\Art\\Sprites\\Toyz\\PCan_X1\\PBru_X1.flm (+0x3C2C, frame 0)
        and PBru_X1_Away.flm (+0x3C68)."""
        t['strip'] = run.toy_strip(t['toy'], self.BASE)
        t['away'] = run.toy_strip(t['toy'], self.BASE + '_AWAY')
        v = t['vars']
        v['strip0'], v['away0'] = t['strip'], t['away']
        run.new_player(t)
        t['player'].cur = 0
        t['frame'] = 0

    def exe_init_extra(self, run, t, first):
        """Sprite_PBru::InitToyExtraCode 0x0057ABA0 (session id: as the can's)."""
        fix_session_id(run, t)
        self.set_color(run, t, _inst_color(run, t, t['vars']['color']))

    def destroy(self, ob, run, t):
        """~Sprite_PBru 0x0057AA20: the colour (save_color)."""
        save_color(ob, t)

    freed = destroy                              # freed in play (SceneRun.fix_should_i_be_deleted)

    def get_color(self, run, t):
        """GetColor 0x0057A9E0 (vslot 0x2F4)."""
        return t['vars']['color']

    def set_color(self, run, t, c):
        """SetColor 0x0057ACA0 (vslot 0x2F0)."""
        t['vars']['color'] = c
        set_strips(t, c)
        hold.hosted_set_dirty(run, t, True)
        return c

    def add_in_host_extra(self, run, t, host_open):
        """AddInHostExtraCode 0x0057B010."""
        super().add_in_host_extra(run, t, host_open)
        h = t['vars'].get('host_toy')
        if h is not None and h['vars']['adj'][2] == ADJ_CAN:
            b = beh_of(run, h)
            if b is not None and hasattr(b, 'get_color'):
                self.set_color(run, t, b.get_color(run, h))

    def update(self, run, t):
        """RunUpdate 0x0057AC00."""
        self.alpo_run_update(run, t)
        v = t['vars']
        v['s3C70'] = max(v['s3C70'] - 1, 0)
        if v.get('s3C40') is not None and v['s3C70'] == 0:
            self.paint(run, t)
        run.update_filmstrip_and_rect(t)

    def set_used(self, run, t, who=None):
        """SetUsed 0x0057AC70."""
        if t['vars']['s3C70'] == 0:
            self.paint(run, t)
        Toy.set_used(self, run, t, who)

    def paint(self, run, t):
        """Paint 0x0057ACF0."""
        if paint(run, self, t, BRUSH_OFF, t['vars']['color']):
            st = t['strip']
            t['vars']['s3C70'] = st.comment_count(st.comment_index('UsedA'))
            _paint_tail(run, self, t)
