"""The cursor picking a toy up and letting it go (mirror: faithful/toybeh/_grab.js).

The exe code every grabbable ToySprite runs from its Host RunClicks slot (AlpoSprite::RunClicks
0x00521210) and RunUpdate (AlpoSprite::RunUpdate 0x005217F0 -> RunUpdateGrabbed), with the
RunClicksGrabbed / RunClicksDropped defaults of AlpoSprite and ToySprite (GrabToy; `click` is
the Host RunClicks slot); Toy.alpo_run_update calls run_update_grabbed while the cursor holds the
toy.

Every ToySprite runs it: the GrabToy methods are installed on toybeh._toy.Toy at the end of this
module (GRAB_METHODS; tools/toybeh/_toy.py imports this module), so a toy class overrides only the
slots its DLL / exe class overrides (docs/reverse-engineering/notes/grab.md lists them).
SetDirty is not modelled (no rand()).  The drop test asks every sprite its GetDropTest (vslot
0x1A8): the default AlpoSprite::GetDropTest 0x00521A20 (no side effects), the case's
(Sprite_Case::GetDropTest 0x0055D3B0 -> 2 -> MoveAlpoInside 0x0055D510, tools/caseshelf.py), and
a sprite's own `drop_test` / `move_inside` (the closets 0x00566080 / 0x00566180, tools/closet.py;
the toy hosts: Sprite_Bask, Sprite_TBox / SBox, Sprite_PCan, the Treasure Chest; Sprite_Pill 0x0057D3D0; the Circus
Cannon 0x10001AF0; the Gypsy Circus wagon shelves 0x10001790, tools/scenebeh/Gypsy_Circus.py)."""
import math

import banner as BN
import spritesearch as SS
import toyphys as TP
from scenebeh._engine import cdiv, get_draw_point
from toybeh import _foley as F
from toybeh._toy import Toy

CURSOR = SS.CURSOR          # g_CursorSprite 0x00643548
Z_GRABBED = 10000           # SetGrabbing: +0x3B70 = 0x2710

K_STILL = 0.5               # 0x0059C4E0
K_MAX = 200.0               # 0x0059C4D8
K_DROP = 30.0               # 0x0059C4D0


# ---------------------------------------------------------------------------- the mouse
# g_ShlGlobals as SceneRun.prepare_draw_frame samples it (tools/petcase.py has the same helpers):
# +0x2DA / +0x2DB the left button this frame / the last, +0x2D0 / +0x2D1 the right, +0x2F8 the
# cursor (chist[0]) and +0x300 the last frame's (chist[1]).
def button_down(run):
    return bool(run.button)


def press_frame(run):
    return bool(run.button) and not run.button_prev


def right_press(run):
    return bool(run.rhist[0]) and not run.rhist[1]


def cursor_in(run, r):
    """The cursor +0x2F8/+0x2FC in [l, r) x [t, b) (PORT: no cursor before the first click / move)."""
    c = run.cursor
    return c is not None and r[0] <= c[0] < r[2] and r[1] <= c[1] < r[3]


def user_stopped(run):
    """AlpoSprite::s_UserStop (0x00643208, the sprite at +0xC; cleared each frame by Oberon::Run)."""
    return run.vars.get('sUserStop') == run.tick


def set_user_stop(run, t):
    run.vars['sUserStop'] = run.tick
    run.vars['sUserStopSprite'] = t


def user_grab(run):
    """AlpoSprite::s_UserGrab_ptr 0x00643204: the sprite the cursor holds (run.vars['sUserGrab'],
    shared with tools/pethand.py)."""
    return run.vars.get('sUserGrab')


def was_clicked(run, t):
    """AlpoSprite::WasClicked 0x00526580: not grabbed (vslot 0x220), s_UserGrab and s_UserStop
    empty, a left press this frame (+0x2DA and not +0x2DB) and the cursor in GetDrawRect (vslot
    0x28) -> s_UserStop = this, g_ShlGlobals+0x49C = 10, true.  (A toy's own AlpoSprite::RunClicks
    has already claimed s_UserStop when the cursor is over it, so for a ToySprite in an Area this
    is false whenever the cursor is in its rect.)"""
    if get_grabbing(t) is not None or user_grab(run) is not None or user_stopped(run):
        return False
    if not press_frame(run) or not cursor_in(run, t['rect']):
        return False
    set_user_stop(run, t)
    set_49c(run)
    return True


# ---------------------------------------------------------------------------- the fields
def get_grabbing(t):
    """GetGrabbing (vslot 0x220) 0x00520A50: +0x3C40."""
    return t['vars'].get('s3C40')


def get_grabbed(t):
    """GetGrabbed (vslot 0x1D4): grabbed now (+0x3C40) and not last frame (+0x3C50)."""
    v = t['vars']
    return v.get('s3C40') is not None and v.get('f3C50') is None


def get_dropped(t):
    """GetDropped (vslot 0x1D8) 0x00520800: not grabbed now, grabbed last frame (+0x3C50)."""
    v = t['vars']
    return v.get('s3C40') is None and v.get('f3C50') is not None


def set_grabbing(run, t, grabber, who=None):
    """AlpoSprite::SetGrabbing(grabber, who) 0x00522860 (vslot 0x224) on a toy: the old grabber was
    the cursor and s_UserGrab is set -> s_UserGrab = NULL.  The cursor: s_UserGrab = this (unless
    it already is), +0x3BC4 = 0, +0x3B74 = +0x3B70 (z), +0x3B70 = 10000, +0x3B7C = 1 (re-sort),
    +0x3B80 detached, +0x3B90 = -1.  Then NULL -> +0x3B70 = +0x3B74; any grabber (the cursor
    too: 0x00522984 tests the argument again) -> +0x3BA2 = 0, +0x3C18 = 1.  +0x3C40 = grabber,
    +0x3C60 = who."""
    v = t['vars']
    if v.get('s3C40') == CURSOR and run.vars.get('sUserGrab') is not None:
        run.vars['sUserGrab'] = None
    if grabber == CURSOR:
        if run.vars.get('sUserGrab') is not t:
            run.vars['sUserGrab'] = t
        v['f3BC4'] = 0
        v['f3B74'] = t['z']
        t['z'] = Z_GRABBED
        t['flag'] = True
        v['f3B80'] = None
        v['f3B90'] = -1
        if t.get('zfix') is not None:                # the z sort's view of +0x3B80 (a stool's
            v['s3B8C'] = None                        # z-fix: toybeh/_sprite_stol.py)
            v['s3B90'] = -1
            t['zfix'] = t['zmode'] = None
    if grabber is None:
        t['z'] = v.get('f3B74', 0)
    else:
        v['s3BA2'] = False
        v['s3C18'] = 1
    v['s3C40'] = grabber
    v['f3C60'] = who


# ---------------------------------------------------------------------------- RunClicks
def run_clicks(run, beh, t):
    """AlpoSprite::RunClicks 0x00521210 (the Host RunClicks slot of every ToySprite):
      Host::RunClicks (the toy hosts nothing); +0x3C50 = +0x3C40 (last frame's grabber), then a
        pending +0x3C60 (SetGrabbing's `who`) replaces it and is cleared;
      +0x3667 (grabbable) clear -> done;
      not grabbed, s_UserGrab and s_UserStop empty: the cursor in GetDrawRect (vslot 0x28) ->
        s_UserStop = this (its host is an Area), a right press -> RunClicksClicked (vslot 0x198,
        AlpoSprite's is empty); the cursor in GetGrabRect (vslot 0x22C) and a left press ->
        SetGrabbing(cursor, NULL), XCursor JumpCutToCursor(0, 0) 0x005213CD and
        PushTransitionToNeutral(GetGrabCurs()) 0x005213E3 (the grab cursor, tools/cursorsprite.py),
        then its host not g_CurrentArea (a toy on the case's shelf) and adj[4] == -1 ->
        Oberon::MoveAlpoToHere(this, -1) (0x0052142B: into the area, grabbed); g_ShlGlobals+0x49C =
        10 (0x00521436: the double click blocked);
      grabbed by the cursor and the button up -> SetGrabbing(NULL, NULL), PushTransitionToNeutral(0)
        (0x00521477), SetVelocity(cursor - last frame's) (vslot 0x29C), |speed| < 0.5 -> 0, > 200 -> 200; < 30 -> the drop test:
        the area's sprites (Area_CollectHosts(host, .., Match, 4 = F_OPEN)) last first, not this
        one, not GetIsInside(this) (vslot 0x1C0: false in an Area): GetDropTest(this) (vslot
        0x1A8) 1 -> stop, 2 -> its Host vslot 0x14 MoveAlpoInside(this, cursor) and stop;
      GetGrabbed and the host's EOpen 3 -> RunClicksGrabbed(NULL) (vslot 0x19C);
      GetDropped and EOpen 3 -> RunClicksDropped(NULL, NULL) (vslot 0x1A0)."""
    v = t['vars']
    v['f3C50'] = v.get('s3C40')
    if v.get('f3C60') is not None:
        v['f3C50'] = v['f3C60']
        v['f3C60'] = None
    if not v.get('f3667', True):
        return
    if v.get('s3C40') is None and user_grab(run) is None and not user_stopped(run):
        if cursor_in(run, hit_rect(beh, t)):
            if run.in_area(t):
                set_user_stop(run, t)
            if right_press(run):
                beh.run_clicks_clicked(run, t)
        if cursor_in(run, hit_rect(beh, t, TP.grab_rect(t))) and press_frame(run):
            set_grabbing(run, t, CURSOR, None)
            grab_cursor(run, beh, t)
            if v.get('in_case') and beh.get_adj(t, 4) == -1:
                import caseshelf as CS
                CS.move_alpo_to_here(run.session, run, t)
            elif v.get('host_toy') is not None and beh.get_adj(t, 4) == -1:
                from toybeh._toy_host import take_out          # a toy hosting it (a treat box)
                take_out(run, t)
            elif v.get('host_pet') is not None and beh.get_adj(t, 4) == -1:
                import hold                                    # out of a pet's mouth (it still counts as holding it)
                hold.move_alpo_to_here(run, t)
            set_49c(run)
    if v.get('s3C40') == CURSOR and not button_down(run):
        set_grabbing(run, t, None, None)
        import cursorsprite as CU
        CU.xcursor(run).push_transition_to_neutral(0)              # 0x00521477
        (x0, y0), (x1, y1) = run.chist[0], run.chist[1]
        beh.set_velocity(t, x0 - x1, y0 - y1)
        s = v['s3BD8']
        if s < K_STILL and -K_STILL < s:
            v['s3BD8'] = 0.0
        if v['s3BD8'] > K_MAX:
            v['s3BD8'] = K_MAX
        if v['s3BD8'] < K_DROP:
            drop_test(run, t)
    if get_grabbed(t) and host_eopen3(run, t):
        beh.run_clicks_grabbed(run, t, None)
    if get_dropped(t) and host_eopen3(run, t):
        beh.run_clicks_dropped(run, t, None, None)


def host_eopen3(run, t):
    """AlpoSprite::RunClicks's `host +0x10C == 3` tests (0x00521609, 0x00521635): every Area is InitHost(3, ..);
    the Crib is one (RealInitArea 0x005498F0): a toy a box deletes in its drop test (SetShouldIBeDeleted
    moves it there) still gets RunClicksDropped; a pet's Host (InitHost(3, true, 1)) and a toy host with
    EOpen 3 (Sprite_Bask: tools/toybeh/_sprite_bask.py) too."""
    if run.in_area(t) or any(q is t for q in run.crib) or t['vars'].get('host_pet') is not None:
        return True
    h = t['vars'].get('host_toy')
    return h is not None and h['vars'].get('eopen') == 3


def grab_cursor(run, beh, t):
    """XCursor::theirCursor JumpCutToCursor(0, 0) 0x00434B10, PushTransitionToNeutral(GetGrabCurs
    (vslot 0x180)) 0x00434540: the pick-up's cursor look (tools/cursorsprite.py)."""
    import cursorsprite as CU
    xc = CU.xcursor(run)
    xc.jump_cut_to_cursor(0, False)
    xc.push_transition_to_neutral(beh.get_grab_curs(t))


def set_49c(run):
    """g_ShlGlobals+0x49C = 10 (CursorSprite::RunUpdate's double click waits for it to count
    down; the shl as tools/cursorsprite.py finds it)."""
    import cursorsprite as CU
    shl = CU._shl(run)
    if shl is not None:
        shl.f49C = 10


def drop_test(run, t):
    """The let-go drop test of AlpoSprite::RunClicks (0x00521523..0x005215EE)."""
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), SS.F_OPEN, run)
    for sp in reversed(lst):
        if sp is t:
            continue
        r = get_drop_test(run, sp, t)
        if r == 1:
            return
        if r == 2:
            case = getattr(run, 'case', None)
            if case is not None and sp is case.s and getattr(case, 'shelf', False):
                import caseshelf as CS                     # the case host's vslot 0x14
                CS.move_alpo_inside(case, run, t, CURSOR)
            elif sp.get('move_inside') is not None:        # the closets (tools/closet.py), the toy hosts ...
                sp['move_inside'](run, t, CURSOR)
            else:
                run.event(t, 'dropTestTBD', sp.get('id'))
            return


def get_drop_test(run, sp, t):
    """GetDropTest(dropped) (vslot 0x1A8), AlpoSprite 0x00521A20: the dropped sprite's draw point
    or the cursor in this one's draw rect, and this one's host an Area -> 1, else 0.  PORT: the
    overrides are the sprites' own `drop_test`; the case without a shelf (no session) is read as returning 2
    when the default test hits, so the caller logs it."""
    case = getattr(run, 'case', None)
    if case is not None and sp is case.s and getattr(case, 'shelf', False):
        import caseshelf as CS
        return CS.get_drop_test(case, run, t)          # Sprite_Case::GetDropTest 0x0055D3B0
    if sp.get('drop_test') is not None:                # Sprite_TClo / CClo 0x00566080 (tools/closet.py)
        return sp['drop_test'](run, t)
    r = sp.get('rect')
    if r is None:
        return 0
    x, y = get_draw_point(t)
    hit = (r[0] <= x < r[2] and r[1] <= y < r[3]) or cursor_in(run, r)
    if not hit or not run.in_area(sp):
        return 0
    if sp is getattr(getattr(run, 'case', None), 's', None):
        return 2
    return 1


def hit_rect(beh, t, r=None):
    """The draw rect (GetDrawRect vslot 0x28) RunClicks tests the cursor against (a ToySprite3D's
    comes from its ballz: RunUpdate -> PopScriptOnHoldPoint 0x00459D60 -> PopScriptLight
    0x0045D730 -> XBallz::MoveFrameRect, SetDrawRect)."""
    return t['rect'] if r is None else r


def move_frame_rect(t, idx):
    """Filmstrip::MoveFrameRect(rect, idx, cur) 0x0043FE50 on the draw rect: bounds(idx) moved by
    rect.topleft - bounds(the frame shown +0x1A)'s."""
    s, r = t['strip'], t['rect']
    b0, b1 = s.bounds(t['player'].cur), s.bounds(idx)
    dx, dy = r[0] - b0[0], r[1] - b0[1]
    return (b1[0] + dx, b1[1] + dy, b1[2] + dx, b1[3] + dy)


def play_cursor_animation(run, t, seq):
    """g_CursorSprite vslot 0x2E0 CursorSprite::PlayCursorAnimation 0x00533770 (as tools/pethand.py
    has it): 0xA -> the cursor's PlaySoundIndex(0xA + (rand()>>2) % 4, ..); 0xB / 0xE -> 0xE +
    (rand()>>2) % 4; then XCursor::PushStoredAction(seq, 1).  PORT: the cursor's sound is an
    event."""
    import cursorsprite as CU
    if seq == 0xA:
        run.event(t, 'cursor.playSoundIndex', 0xA + (run.rand() >> 2) % 4)
    elif seq in (0xB, 0xE):
        run.event(t, 'cursor.playSoundIndex', 0xE + (run.rand() >> 2) % 4)
    CU.xcursor(run).push_stored_action(seq, 1)


def get_grabable(sp):
    """GetGrabable (vslot 0x218) AlpoSprite 0x00520A30: +0x3667 (the AlpoSprite ctor sets 1: toys,
    pets).  The other scene sprites read 0 unless they say: Sprite_Prop's ctor 0x00563BB6 clears it, and so
    does every class of the area DLLs that calls AlpoSprite's (counted in all 18 .env files)."""
    if not isinstance(sp, dict):
        return False
    v = sp.get('vars') or {}
    if 'toy' in sp or SS.is_pet(sp):
        return v.get('f3667', True)
    return v.get('f3667', False)                     # (the case says 1: tools/petcase.py)


def _wall_region(run):
    """Area::GetAdjRegion(3) (vslot 0x48) of the toy's host, the area (tools/xregion.py; built
    once per run)."""
    reg = getattr(run, '_wall_region', None)
    if reg is None or reg[0] is not run.sc:
        import xregion
        reg = run._wall_region = (run.sc, xregion.area_adj_xregion(run.sc, 3))
    return reg[1]


def wall_mount_test(run, t, r, grabable=True):
    """The wall test of Sprite_Cloc::RunClicksDropped 0x00572E20 and Sprite_Pict::RunClicksDropped
    0x0057C650 (r: the clock's draw rect; the picture's with bottom + 7): no other grabable sprite
    of the area (Area_CollectHosts(Match, 0); not this one, not g_CursorSprite; GetGrabable vslot
    0x218) whose draw rect overlaps r; speed +0x3BD8 <= 1.0 (c_One_double); the host
    dynamic_cast to an Area; its GetAdjRegion(3) (+0x2C NULL: no owner test): r inside the bound
    +0x1C (0x00573560: every side within, inclusive) and the areas (b - t) * (r - l) of r
    intersected (0x004560B0) with the region's rects, summed in order, reach r's own area.
    grabable False (the Xmas lights, Xmas Light Box 0x10001C1E): any other sprite counts."""
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), 0, run)
    for q in lst:
        if q is t or q == CURSOR or (grabable and not get_grabable(q)):
            continue
        o = q['rect']
        if o[0] < r[2] and o[1] < r[3] and o[2] > r[0] and o[3] > r[1]:
            return False
    if t['vars']['s3BD8'] > 1.0:
        return False
    if not run.in_area(t):
        return False                    # PORT: the cast is NULL (a crash in the original)
    reg = _wall_region(run)
    b = reg.bound
    if not (b[0] <= r[0] <= b[2] and b[1] <= r[1] <= b[3] and b[0] <= r[2] <= b[2] and b[1] <= r[3] <= b[3]):
        return False
    if reg.count <= 0:
        return False
    whole = (r[3] - r[1]) * (r[2] - r[0])
    acc = 0
    for q in reg.rect_list():
        if r[0] < q[2] and r[1] < q[3] and r[2] > q[0] and r[3] > q[1]:
            i = (max(r[0], q[0]), max(r[1], q[1]), min(r[2], q[2]), min(r[3], q[3]))
        else:
            i = (0, 0, 0, 0)
        acc += (i[3] - i[1]) * (i[2] - i[0])
        if acc >= whole:
            return True
    return False


def wall_mount_dropped(run, beh, t, r, dropped, resting):
    """The tail of the two RunClicksDropped: on the wall -> SetPhysical(0) (vslot 0x174), z +0x3B70
    = -50000, the re-sort byte +0x3B7C, PlayFoleySound(5, -1), ToySprite::RunClicksDropped(
    "MountedA", "HangingA"); else SetPhysical(1), z 0, ToySprite::RunClicksDropped(dropped,
    resting)."""
    v = t['vars']
    if wall_mount_test(run, t, r):
        v['physical'] = False
        t['z'] = -50000
        t['flag'] = True
        beh.foley(run, t, 5, -1)
        toy_run_clicks_dropped(run, beh, t, 'MountedA', 'HangingA')
    else:
        v['physical'] = True
        t['z'] = 0
        toy_run_clicks_dropped(run, beh, t, dropped, resting)


# ---------------------------------------------------------------------------- RunUpdate
def run_update_grabbed(run, beh, t):
    """AlpoSprite::RunUpdateGrabbed 0x00521910 (vslot 0x1A4): +0x3BB0 (1 from the AlpoSprite ctor;
    only the case clears it) -> SetHoldPoint(XCursor::OffsetPointALittle(cursor)) (the offset table
    0x005983C8 is all zero: the cursor itself)."""
    x, y = run.chist[0]
    set_hold_point(run, beh, t, x, y)


def set_hold_point(run, beh, t, x, y):
    """AlpoSprite::SetHoldPoint(pt) 0x00522440 (vslot 0x40): +0x3BD0 = 1, the grab rect +0x3BB4
    cleared; hp = GetHoldPoint (vslot 0x3C), dp = GetDrawPoint (vslot 0x34); the rect moves by
    (dp - hp + pt) - its centre (C division), i.e. the hold point onto pt; SetDirty (vslot 0x4C),
    ClipToPlaypen (vslot 0x20C)."""
    from toybeh.Flowers import hold_point
    v = t['vars']
    v['moved'] = True
    v['s3BB4'] = [0, 0, 0, 0]
    hx, hy = hold_point(run, t)
    dx, dy = get_draw_point(t)
    nx, ny = dx - hx + x, dy - hy + y
    r = t['rect']
    mx, my = nx - cdiv(r[0] + r[2], 2), ny - cdiv(r[1] + r[3], 2)
    t['rect'] = [r[0] + mx, r[1] + my, r[2] + mx, r[3] + my]
    if v.get('host_pet') is not None:                # held by a pet: SetDirty goes to the pet
        import hold
        hold.hosted_set_dirty(run, t, True)
    elif v.get('host_toy') is not None:              # in a toy (the Dancer's pom-pom): to the toy
        import hold
        hold.set_dirty_region(run, v['host_toy'], t, True)
    F.clip_to_playpen(run, t)


# ---------------------------------------------------------------------------- RunClicksGrabbed / Dropped
def alpo_run_clicks_grabbed(run, beh, t):
    """AlpoSprite::RunClicksGrabbed 0x00521880: PlayFoleySound(0, -1) (vslot 0x2AC),
    PushEventToAllPetz(2, this, +0x3C40, 0): logged as 'petEventFrom' (the 'petEvent' log carries
    g_EmptySprite as the second sprite, this one the grabber); petsensors.scene_event_args
    delivers it."""
    beh.foley(run, t, 0, -1)
    run.event(t, 'petEventFrom', 2, t['vars'].get('s3C40'))


def toy_run_clicks_grabbed(run, beh, t, group):
    """ToySprite::RunClicksGrabbed(group) 0x00567E00: AlpoSprite's; then +0x3666, a main strip and
    adj[5] == -1 -> Reset(true), PushGroup(group or "GrabbedA"), UpdateFilmstripAndRect (vslot
    0x1FC; RunAlways re-arms it only after the clicks, so it does nothing when last frame's
    RunUpdate already took a frame); its first BEvent, if any, to BannerAble::s_BEvent."""
    alpo_run_clicks_grabbed(run, beh, t)
    BN.toy_event(run, t)                             # (0x00567E5F, at the end: nothing here reads it)
    p = t.get('player')
    if not t['vars'].get('f3666', True) or p is None or beh.get_adj(t, 5) != -1:
        return
    p.reset(True)
    p.push_group(group or 'GrabbedA')
    run.update_filmstrip_and_rect(t)


def alpo_run_clicks_dropped(run, beh, t):
    """AlpoSprite::RunClicksDropped 0x005218B0: speed +0x3BD8 < 30.0 -> PlayFoleySound(1, -1),
    PushEventToAllPetz(3, this, +0x3C50, 0); else PushEventToAllPetz(5, this, +0x3C50, 0)
    (logged as 'petEventFrom', see alpo_run_clicks_grabbed)."""
    v = t['vars']
    if v['s3BD8'] < K_DROP:
        beh.foley(run, t, 1, -1)
        run.event(t, 'petEventFrom', 3, v.get('f3C50'))
    else:
        run.event(t, 'petEventFrom', 5, v.get('f3C50'))


def toy_run_clicks_dropped(run, beh, t, dropped, resting):
    """ToySprite::RunClicksDropped(a, b) 0x00567E80: AlpoSprite's; then +0x3666, a main strip and
    adj[5] == -1 -> Reset(false), PushGroup(a or "DroppedA"), PushGroup(b or "RestingA"); else
    ClipToPlaypen (vslot 0x20C)."""
    alpo_run_clicks_dropped(run, beh, t)
    p = t.get('player')
    if not t['vars'].get('f3666', True) or p is None or beh.get_adj(t, 5) != -1:
        F.clip_to_playpen(run, t)
        return
    p.reset(False)
    p.push_group(dropped or 'DroppedA')
    p.push_group(resting or 'RestingA')


def speed_of(q):
    """GetSpeed (vslot 0x280) AlpoSprite 0x00520CC0: +0x3BD8."""
    return float(q.get('vars', {}).get('s3BD8') or 0.0)


def angle_of(q):
    """GetAngle (vslot 0x288) AlpoSprite 0x00520CE0: +0x3BE0."""
    return float(q.get('vars', {}).get('s3BE0') or 0.0)


def distance(run):
    """sqrt((+0x300 - +0x2F8)^2 + (+0x304 - +0x2FC)^2): how far the cursor moved this frame."""
    (x0, y0), (x1, y1) = run.chist[0], run.chist[1]
    dx, dy = float(x1 - x0), float(y1 - y0)
    return math.sqrt(dy * dy + dx * dx)


class GrabToy(Toy):
    """The AlpoSprite / ToySprite click slots (installed on Toy below: every ToySprite has them)."""

    def click(self, run, t):
        """Host RunClicks slot: AlpoSprite::RunClicks 0x00521210."""
        run_clicks(run, self, t)

    def run_update_grabbed(self, run, t):
        """RunUpdateGrabbed (vslot 0x1A4) AlpoSprite 0x00521910."""
        run_update_grabbed(run, self, t)

    def run_clicks_clicked(self, run, t):
        """RunClicksClicked (vslot 0x198) AlpoSprite 0x00521870: empty."""

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed (vslot 0x19C) ToySprite 0x00567E00."""
        toy_run_clicks_grabbed(run, self, t, group)

    def run_clicks_dropped(self, run, t, dropped, resting):
        """RunClicksDropped (vslot 0x1A0) ToySprite 0x00567E80."""
        toy_run_clicks_dropped(run, self, t, dropped, resting)


# Every ToySprite's Host RunClicks slot is AlpoSprite::RunClicks 0x00521210 and its vslots 0x198 /
# 0x19C / 0x1A0 / 0x1A4 the AlpoSprite / ToySprite defaults (vtable 0x005A3388): Toy has them.
GRAB_METHODS = ('click', 'run_update_grabbed', 'run_clicks_clicked', 'run_clicks_grabbed',
                'run_clicks_dropped')
for _k in GRAB_METHODS:
    setattr(Toy, _k, GrabToy.__dict__[_k])
