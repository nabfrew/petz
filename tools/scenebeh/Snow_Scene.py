"""Snow Scene.env: the chimney smoke (Sprite_Smoke, vtable 0x10007DDC), the two flights of geese
(Sprite_GeeseNS 0x10008124, Sprite_GeeseEW 0x1000846C, both kept in the Crib between flights) and
the area's every-14th-tick timers (Area_SnowScene RunUpdate 0x100027B0): wind, creaks, distant
sounds, pet events, the geese honk + launch, and the host visit.

Not animated: the trees (no RunUpdate override) and the snow field (Sprite_Snow, vtable
0x10007718: SnowField below), whose RunClicks makes a snowball (tools/toybeh/Snowballz.py) on a
press-and-drag.

Area fields (run.vars, area offsets): h918 host (the smart pointer +0x90C's object),
h91C a host has appeared, h930 wind on, h931/h934/h938 creak on / next time / pan,
h93C/h940/h944 the second ambient on / next time / pan, h950 honked (a flight is due),
h954 honk time + 28, actCold +0x95C / runAndSlide +0x960 (goal carriers, pet events only).
"""
import math

import cursorsprite as CU
import spritesearch as SS
from scenebeh._engine import PLAYPEN, area_sound, choice, intersects, pct, set_draw_point, smooth_polar_offset
from toybeh import _grab
import hostchar as HC


# ----------------------------------------------------------------------------- the props
class Smoke:
    """Init 0x10001B50: Reset(0), PushGroup("Smoke"), rect = Smoke's first bounds at (583, 0),
    UpdateFilmstripAndRect 0x10001CB6 (pops frame 0); see init()."""

    def __init__(self, run, p):
        pass

    def update(self, run, p):
        """RunUpdate 0x10001CE0: every 3rd tick, PushGroup("Smoke") when the stack is empty, then
        UpdateFilmstripAndRect."""
        if run.tick % 3 == 0:
            if p['player'].empty():
                p['player'].push_group('Smoke')
            run.update_filmstrip_and_rect(p)


class GeeseNS:
    """ctor 0x10001D90: flying (h838 = s3C68) 0.  Init 0x10001E70: Gees_V1.flm, Reset(0), z, in
    the Crib.  Launched by the area (launch 0x10001FE0)."""

    def __init__(self, run, p):
        p['vars']['h838'] = False

    def update(self, run, p):
        """RunUpdate 0x10001F70: at the end of the flight back to the Crib (no frame advance that
        tick), else UpdateFilmstripAndRect."""
        v = p['vars']
        if v['h838'] and p['player'].empty():
            run.move_to_crib(p)
            v['h838'] = False
            return
        run.update_filmstrip_and_rect(p)

    @staticmethod
    def launch(run, p):
        """0x10001FE0: FlyA (rand even) or FlyB; x = (rand()>>2) % (700 - width - playpen.left),
        +200 when >= 480 (FlyA) / 420 (FlyB); the group's first bounds moved to (playpen.left + x,
        playpen.top); SetDrawRect, flying, MoveAlpoToHere(-1), sort flag, UpdateFilmstripAndRect."""
        fly_a = (run.rand() >> 2) % 2 == 0
        g = 'FlyA' if fly_a else 'FlyB'
        fp, st = p['player'], p['strip']
        fp.reset(False)
        fp.push_group(g)
        b = st.bounds(st.comment_index(g))
        pl, pt = PLAYPEN[0], PLAYPEN[1]
        x = (run.rand() >> 2) % (b[0] - b[2] - pl + 700)
        if x >= (480 if fly_a else 420):
            x += 200
        dx, dy = x - b[0] + pl, pt - b[1]
        p['rect'] = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
        p['vars']['h838'] = True
        run.move_to_area(p)
        p['flag'] = True
        run.update_filmstrip_and_rect(p)


class GeeseEW:
    """ctor 0x100021A9: flying (h83C = s3C6C) 0, group (h838 = s3C68) NULL; speed h7A8 (s3BD8)
    and angle h7B0 (s3BE0) doubles, the AlpoSprite ctor zeroes them.  Init 0x10002260:
    Gees_H1.flm, Reset(0), z, in the Crib.  Launched by the area (launch 0x10002480)."""

    def __init__(self, run, p):
        p['vars'].update({'h83C': False, 'h838': None, 'h7A8': 0.0, 'h7B0': 0.0,
                          's3BE8': 0.0, 's3BF0': 0.0})

    def update(self, run, p):
        """RunUpdate 0x10002360: while flying, SmoothPolarOffset(speed, angle); when the group
        ends, loop it while the rect still meets the playpen, else back to the Crib (speed = 0)."""
        v = p['vars']
        if v['h83C']:
            smooth_polar_offset(p, v['h7A8'], v['h7B0'])
            if p['player'].empty():
                if not intersects(p['rect'], PLAYPEN):
                    run.move_to_crib(p)
                    v['h83C'] = False
                    v['h7A8'] = 0.0
                    run.update_filmstrip_and_rect(p)
                    return
                p['player'].push_group(v['h838'])
        run.update_filmstrip_and_rect(p)

    @staticmethod
    def launch(run, p):
        """0x10002480: FlyA (rand odd: from the playpen's right edge, angle = pi, the static
        0x1000BAC8 set by 0x10001010) or FlyB (from the left edge, angle 0); speed =
        ((rand()>>2) % 200) * 0.02 + 4.0; the group's first bounds placed just outside the playpen
        at its top; SetDrawRect, flying, MoveAlpoToHere(-1), +0x3694 = 1 (re-armed),
        UpdateFilmstripAndRect, then the sort flag."""
        v, fp, st = p['vars'], p['player'], p['strip']
        fly_a = (run.rand() >> 2) % 2 != 0
        v['h7A8'] = ((run.rand() >> 2) % 200) * 0.02 + 4.0
        if fly_a:
            v['h838'], v['h7B0'] = 'FlyA', math.pi
        else:
            v['h838'], v['h7B0'] = 'FlyB', 0.0
        fp.reset(False)
        fp.push_group(v['h838'])
        b = st.bounds(st.comment_index(v['h838']))
        dx = PLAYPEN[2] - b[0] if fly_a else PLAYPEN[0] - b[2]
        dy = PLAYPEN[1] - b[1]
        p['rect'] = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy]
        v['h83C'] = True
        run.move_to_area(p)
        p['armed'] = True
        run.update_filmstrip_and_rect(p)
        p['flag'] = True


class SnowField:
    """Sprite_Snow (vtable 0x10007718, Host 0x100076E4): the ctor clears +0x3665 / +0x3667 (not
    grabbable) / +0x3668 / +0x3669 / +0x366A and the pressed flag +0x3C68 (h838); RunUpdate is
    AlpoSprite::RunUpdate (nothing for it).  No rand()."""

    def __init__(self, run, p):
        p['vars']['h838'] = False

    def update(self, run, p):
        """Host RunUpdate: AlpoSprite::RunUpdate 0x005217F0 (not grabbed, not physical)."""

    def click(self, run, p):
        """RunClicks 0x10001660: AlpoSprite::RunClicks (+0x3667 clear: nothing but the old-grabber
        link); count_ok and drag_test -> pressed = 0, XCursor PushTransitionToNeutral(5), DLLNew(2, "\\Resource\\Toyz\\Snowballz.toy", 0) + dynamic_cast<ToySprite *>,
        InitToy (vslot 0x2DC)(1, 0) (the snowball's 8 rand()), SetDrawPoint(the cursor +0x2F8)
        (vslot 0x38), Oberon::MoveAlpoToHere(-1), SetGrabbing(g_CursorSprite, 0) (vslot 0x224)."""
        if not (count_ok(run) and drag_test(run, p)):
            return
        p['vars']['h838'] = False
        CU.xcursor(run).push_transition_to_neutral(5)            # 0x100016A1
        t = run.dll_new('Snowballz')
        run.init_toy(t, True)
        x, y = run.chist[0]
        set_draw_point(t, x, y)
        run.move_to_area(t)
        _grab.set_grabbing(run, t, _grab.CURSOR, None)


def count_ok(run):
    """0x10001390: the current area's sprites (GetHostList with a Match, flags 8) with adj[2] ==
    0x33 (snowballs) counted, stopping at 30 -> fewer than 30."""
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.Match(SS.M_ALL), SS.F_AREAS, run)
    n = 0
    for sp in lst:
        if n >= 30:
            break
        if SS.get_adj(sp, 2) == 0x33:
            n += 1
    return n < 30


def drag_test(run, p):
    """0x100014C0: pressed (h838) and the button up -> pressed = 0.  Not grabbed (vslot 0x220),
    s_UserGrab and s_UserStop empty, a press frame (+0x2DA and not +0x2DB), count_ok and the
    cursor in the draw rect: s_UserStop = this (its host is an Area), and pressed is set on the
    way out.  -> pressed (as it was before this call) and the cursor moved more than 20.0 this
    frame (sqrt((+0x300 - +0x2F8)^2 + (+0x304 - +0x2FC)^2) > 0x10007A08)."""
    v = p['vars']
    if v['h838'] and not _grab.button_down(run):
        v['h838'] = False
    press = False
    if (_grab.user_grab(run) is None and not _grab.user_stopped(run) and _grab.press_frame(run)
            and count_ok(run) and _grab.cursor_in(run, p['rect'])):
        if run.in_area(p):
            _grab.set_user_stop(run, p)
        press = True
    moved = bool(v['h838']) and _grab.distance(run) > 20.0
    if press:
        v['h838'] = True
    return moved


PROPS = {'smoke': Smoke, 'geeseNS': GeeseNS, 'geeseEW': GeeseEW, 'snowField': SnowField}


# ----------------------------------------------------------------------------- the area
# CreateHostCharacter's entries (0x100040A6..0x100040D4): (breed, LNZ, BEvent, info key, flag)
FOLDER = '\\Art\\Sprites\\Area\\SnowScene\\'
DOG = (0x3F9, 'sd-snowhost.lnz', 'BEvent_Dog_Sd_snowhost.txt', 'Snow DogHostInfo Key', 0)
CAT = (0x3EF, 'rd-snowhost.lnz', 'BEvent_Cat_Rd_snowhost.txt', 'Snow CatHostInfo Key', 1)


def spawn_host(run):
    """SpawnHost 0x10004060 (vslot +0x134): once a host has appeared (h91C), (rand()>>2) % 100 < 80
    skips the try (0x10004090); CreateHostCharacter (+0x130, tools/hostchar.py: its own draws) into
    the smart pointer +0x90C (h918); none -> return.  h91C = 1; (rand()>>2) % 100 < 40 (0x1000413F):
    DeleteAllGoalsBeyondIndex(-1, 0) and AddGoal(HostPassThrough 0x2B, 0x63, g_EmptySprite,
    g_EmptySprite) (0x10004155..0x100041C9)."""
    v = run.vars
    if v['h91C'] and pct(run) < 80:
        return
    b = HC.create_host_character(run, 'Snow_Scene', FOLDER, DOG, CAT)
    v['h918'] = b
    if b is None:
        return
    HC.dismiss_on_delete(run, b)
    v['h91C'] = True
    if pct(run) < 40:
        HC.add_host_goal(b, HC.EMPTY, HC.EMPTY)


def pet_event(run, carrier):
    """PushEventToAllPetz(0xD, carrier, g_EmptySprite, 0) 0x0054B3B0: logged."""
    run.event(None, 'petEvent', 0x0D, carrier)


def update(run):
    """RunUpdate 0x100027B0, after Area::RunUpdate: every 14th tick."""
    if run.tick % 14:
        return
    v = run.vars
    if v['h930']:                                             # wind (0x100027DC)
        if pct(run) < 30:
            r = run.rand() >> 2
            area_sound(run, r % 6 + 0xF2, 0, 100, run.rand2(-100, 100), 0)
        elif pct(run) < 30:
            r = run.rand() >> 2
            area_sound(run, r % 3 + 0xF8, 0, 100, run.rand2(-100, 100), 0)
        v['h930'] = pct(run) < 50
    else:
        v['h930'] = pct(run) < 2
    if pct(run) < 3:                                          # 0x100028C5
        pet_event(run, 'runAndSlide')
    if pct(run) < 1 and pct(run) < 20:
        pet_event(run, 'actCold')
    if not v['h918'] and run.tick > 50:                       # 0x10002933
        spawn_host(run)
    if v['h931']:                                             # creak (0x10002958)
        if v['h934'] < run.tick:
            v['h934'] = run.tick + 0x70
            v['h931'] = pct(run) < 10
            area_sound(run, 0xFB, 0, 100, v['h938'], 0)
    else:
        v['h931'] = pct(run) < 1 and pct(run) < 20
    if v['h93C']:                                             # 0x100029F1
        if v['h940'] < run.tick:
            v['h940'] = run.tick + 0x8C
            v['h93C'] = pct(run) < 10
            area_sound(run, (run.rand() >> 2) % 3 + 0x101, 0, 100, v['h944'], 0)
    else:
        v['h93C'] = pct(run) < 1 and pct(run) < 10
    ns, ew = run.props['geeseNS'], run.props['geeseEW']
    if v['h950'] and v['h954'] >= run.tick:                   # the flight (0x10002AA6)
        if not ns['vars']['h838'] and not ew['vars']['h83C']:
            if (run.rand() >> 2) % 2 == 0:
                GeeseEW.launch(run, ew)
            else:
                GeeseNS.launch(run, ns)
            v['h950'] = False
    if pct(run) >= 20:                                        # 0x10002B18: else return
        return
    if pct(run) < 6:
        area_sound(run, (run.rand() >> 2) % 4 + 0xFD, 0, 100, 0, 0)
        if pct(run) < 20:
            pet_event(run, 'actCold')
    else:
        played = False
        if pct(run) < 1 and pct(run) < 7:                     # 0x10002BA1
            r = run.rand() >> 2
            area_sound(run, r % 2 + 0xF0, 0, 100, run.rand2(-100, 100), 0)
            played = True
        if not played and pct(run) < 1 and pct(run) < 7:      # 0x10002C09
            area_sound(run, 0xFC, 0, 100, run.rand2(-100, 100), 0)
    if not ns['vars']['h838'] and not ew['vars']['h83C'] and not v['h950']:   # 0x10002C50
        if pct(run) < 3:
            v['h950'] = True
            run.sound(None, (run.rand() >> 2) % 2 + 0xF0, 0, 100, 0, 0)       # PlaySoundIndex +0x128
            v['h954'] = run.tick + 28


LATE = ['smoke']


def init(run):
    """A first visit on its own (no session)."""
    init_area(run)
    init_temp_alpo(run)


def init_area(run):
    """RealInitArea 0x10002FF0, once at start-up (fields, 7 draws from 0x100031DE)."""
    v = run.vars
    v['h918'] = None
    v['h930'] = pct(run) < 25
    v['h934'] = 0
    v['h931'] = pct(run) < 5
    v['h938'] = run.rand2(-90, -50) if pct(run) < 50 else run.rand2(50, 90)
    v['h940'] = 0
    v['h93C'] = pct(run) < 5
    v['h944'] = run.rand2(-90, -50) if pct(run) < 50 else run.rand2(50, 90)
    v['h950'] = False
    v['h954'] = 0
    v['h91C'] = False
    import areagoals
    areagoals.register_snow_scene(run)       # 0x100034B0..0x10003665


def init_temp_alpo(run):
    """InitTempAlpo 0x10003A20, every visit (KillTempAlpo 0x10003DA0 deletes what it made): after the
    snow field, the trees and the geese its one rand() (0x10003C78) picks the smoke
    (_engine.choice), whose Init is Reset, PushGroup, UpdateFilmstripAndRect.  The wind, the creak,
    the honk due (h950 / h954) stay as the last visit left them."""
    smoke = choice(run, 'smoke', (run.rand() >> 2) % 2 == 0)
    if run.session is not None and smoke:
        run.make_temp(['smoke'])
        run._make_props(['smoke'])
    p = run.props.get('smoke')
    if p is not None:
        p['player'].reset(False)
        p['player'].push_group('Smoke')
        run.update_filmstrip_and_rect(p)


def real_exit_area(run):
    """RealExitArea 0x10002790: DismissHost 0x10004390 (vslot 0x138; it saves the host,
    SetHostCharacterInfo, where the other scenes' drop what it holds)."""
    HC.dismiss_host(run, 'h91C', save=True)


# tools/gen_sceneanim_fixtures.py cases
FIXTURES = [
    {'name': 'default', 'ticks': 600},
    {'name': 'geese EW + NS, host', 'ticks': 2000, 'seed': 0, 'tick0': 60},
    # a host (the Chinchilla Persian, rd-snowhost) with HostPassThrough: to the open area, then
    # straight off the left edge (step 0 -> 3), freed at tick 165
    {'name': 'host visits and leaves', 'ticks': 200, 'seed': 34, 'tick0': 60},
    {'name': 'no smoke, three NS flights', 'choices': {'smoke': False}, 'ticks': 1400, 'seed': 8},
    # the snow field makes a snowball (tools/toybeh/Snowballz.py) on a press and a 30-pixel drag;
    # held still it stops growing (percentChance(50)), let go it rolls to rest
    {'name': 'snowball dragged out, held, let go', 'ticks': 70, 'seed': 3,
     'mouse': {'10': [['press', 500, 500]], '12': [['move', 530, 500]], '20': [['move', 560, 500]],
               '21': [['move', 590, 495]], '22': [['move', 620, 480]], '23': [['move', 650, 470]],
               '24': [['release', 675, 460]]}},
    # grown big by a fast drag on the snow, thrown up at the sled: splat, deleted
    {'name': 'snowball grown, thrown at the sled', 'ticks': 60, 'seed': 3,
     'mouse': {'10': [['press', 300, 460]], '12': [['move', 330, 460]], '16': [['move', 360, 460]],
               '20': [['move', 395, 455]], '21': [['move', 435, 445]], '22': [['release', 480, 425]]}},
]
