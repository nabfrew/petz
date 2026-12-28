"""The goals the Area DLLs register with SBehaviorRegistry in their RealInitArea (once, at start-up, after the
exe's 109 and among the toy DLLs' own): mirror faithful/areagoals.js.  Every pet's Filters run over them in every
scene, so AmIOKToDoStuff's draws in them are part of the session's rand() stream.

Family Room.env  0x10002DCC  goal 0x4E94 "familyRoom_watchFire" (the fire burns: the pet goes to it and lies down)
Back Yard.env    0x100028C9  goal 0x4E93 "backyard_distantDogBarking" (dogs answer the distant dog)
Snow Scene.env   0x100034B0  goal 0x4E9C "snowscene_actCold"
                 0x10003510  goal 0x4E9E "snowscene_runAndSlide", its plan and the state 0x6201 (ids kept in the
                             RunAndSlide Sprite_Util, area +0x960: +0x3C68 / +0x3C6C)
                 0x10003654  goal 0x4E9D "snowscene_watchSnowman" (never picked: OB-490)

All Filters start with the goal's own bytes +0x19 / +0x1A / +0x1B (no pet carrying a dependent, newborn or
infant), not the screen saver (g_ShlGlobals+0x2B) and g_ShlGlobals+0x30; each test's place relative to
AmIOKToDoStuff (vslot 0x7D8, draws) is the DLL's."""
import petbrain  # noqa: F401  (first: petbrain loads goalfilters / goalexec)
import goalmanager as GM
import goalexec as GE
import locomote as LM
import petsensors as PS
import x87
from goalfilters import is_empty, DataValue, EMPTY
from toybeh import _plush_pet as PP
from toybeh._foley import horizon_at

PLAN_GO_TO_SPRITE = 0x23
PLAN_METASCRIPT = 0x36
C_1_1, C_005 = 1.1, 0.005                 # Snow Scene 0x100092D0, 0x100092C8

FIRE = 'familyRoom_watchFire'
FIRE_BYTES = (0, 0, 1, 0, 0, 0, 0, 1)     # +0x14..+0x1B
DOG_BYTES = (0, 0, 1, 0, 1, 0, 0, 0)
SNOW_BYTES = (0, 0, 1, 0, 1, 0, 0, 1)


def _gate(b, bytes_):
    if b.f4904 != -1 and not bytes_[5]:
        return False
    if b.get_is_newborn() and not bytes_[6]:
        return False
    return not (b.get_is_infant() and not bytes_[7])


def _shl_ok(b):
    return not (b.shl is not None and b.shl.b2B) and b.shl_30() != 0


def _ma(b, x, y, trait):
    return b.match_attitude(DataValue(x, y), trait)


def _active_goal_name(b):
    e = b.gm.registry.goal(b.gm.active_goal_token().goal)
    return e.name if e is not None else ''


def _r100(b):
    return (b.rng.rand() >> 2) % 100


def _metascript(g, a28, a2c, a30):
    g.pt.plan = PLAN_METASCRIPT
    g.pt.a28, g.pt.a2c, g.pt.a30 = a28, a2c, a30


def _done(g):
    if 2 < g.status <= 4:
        g.status = 5


# -- Family Room: familyRoom_watchFire ----------------------------------------------------------
def fire_filter(b, context, event, sp1, sp2):
    """Filter 0x10001B50: context 3 or 0; AmIOKToDoStuff before the event test (0x11 lit / 0x12 put out);
    sp1's name "Fire"; event 0x12: only while the active goal's GetGoalStringName (vslot 0x304) is this goal's.
    (The search for a fire with sp1 NULL / Empty, 0x10001D56, is dead: their name is not "Fire".)  Context 3:
    sp1's GetActive (0x10001260: +0x3C78, it burns).  IFeelOKAbout, not IFeelFinickyAbout; att =
    MatchAttitude(DV(100, 100), sp1); sp2 NULL -> g_EmptySprite, else it must be that.
    Event 0x12: prio 100, a28 = 1, att / 3 + 500 (the fire went out: 0x10002286); else prio 99, a28 = 0,
    att / 3 + MA(DV(100, 75), 6) + MA(DV(0, 50), 0) / 3."""
    if not _gate(b, FIRE_BYTES) or context not in (0, 3) or not _shl_ok(b):
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if event not in (0x11, 0x12) or b.get_name_of(sp1) != 'Fire':
        return None
    if event == 0x12 and _active_goal_name(b) != FIRE:
        return None
    if context == 3 and not b.get_active_of(sp1):
        return None
    if not b.i_feel_ok_about(sp1) or b.i_feel_finicky_about(sp1):
        return None
    att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        return None
    if event == 0x12:
        return GM.c_div(att, 3) + 500, 100, sp1, EMPTY, 1, -1, -1
    m6 = _ma(b, 100, 0x4B, 6)
    m0 = _ma(b, 0, 0x32, 0)
    return GM.c_div(att, 3) + m6 + GM.c_div(m0, 3), 0x63, sp1, EMPTY, 0, -1, -1


def fire_execute(b, g):
    """Execute 0x10002390.  Status 0: +0x138 = 1; a28 != 0 -> mode (+0x3C) 2.  Mode 0: plan 0x23 to sp1, args
    (-4, +0x3E08, 1); mode 1: Metascript with UAction 0x1C8, or 0x1C9 (crand < 1 and then crand < 20: 0x1000245B),
    social; mode 2: ResetStack(1, 5), UAction 0x1E9, social.  Status 3 in mode 0 -> mode 1, the active goal's
    status 0, UpdateGoals; else, and status 4, 5."""
    st = g.status
    if st == 0:
        g.f138 = 1
        if g.a28 != 0:
            g.f3C = 2
        if g.f3C == 0:
            g.pt.plan = PLAN_GO_TO_SPRITE
            g.pt.sp1 = g.sp1
            g.pt.a28, g.pt.a2c, g.pt.a30 = -4, b.f3E08, 1
            return
        if g.f3C == 1:
            ua = 0x1C8
            if _r100(b) < 1 and _r100(b) < 0x14:
                ua = 0x1C9
            _metascript(g, ua, 1, 0)
            return
        if g.f3C == 2:
            b.reset_stack(1, 5)
            _metascript(g, 0x1E9, 1, 0)
            return
    if st == 4:
        g.status = 5
    elif st in (0, 3):
        if g.f3C != 0:
            g.status = 5
            return
        g.f3C = 1
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()


# -- Back Yard: backyard_distantDogBarking ------------------------------------------------------
class _BackYardCfg:
    own = ('Area/Back_Yard',)             # the DLL's library list; no .scp in it


def dog_filter(b, context, event, sp1, sp2):
    """Filter 0x10001200: context 0; a dog (GetAdjValue(1) == 1); AmIOKToDoStuff (draws); not a newborn; event
    0xD with the DistantDog Sprite_Util; both sprites -> g_EmptySprite; prio 0x62; GetTraitValue2(3) > 0x4B and
    crand(100) < MapTraitToRange(3, 0, 100) [the trait first, then the draw] -> MA(DV(100, 75), 3)."""
    if not _gate(b, DOG_BYTES) or context != 0 or b.get_adj_value(1) != 1 or not _shl_ok(b):
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.get_is_newborn() or event != 0xD or b.get_name_of(sp1) != 'DistantDog':
        return None
    if b.get_trait_value2(b.sprite, 3) <= 0x4B:
        return None
    n = b.map_trait_to_range(3, 0, 100)
    if _r100(b) >= n:
        return None
    return _ma(b, 100, 0x4B, 3), 0x62, EMPTY, EMPTY, -1, -1, -1


def dog_execute(b, g):
    """Execute 0x10001520.  Status 0: no downloaded actions yet (+0x338C < 1) and the area's
    PatchDownloadedScripts (vslot 0xA8, 0x10002D10: the Plush toys' code) with
    "\\ptzfiles\\dog\\_dog_backyard\\_dog_backyard.scp" -> +0x3CE8 = the active goal, DetachSprites(-1, 0x29A),
    +0x138 = 1, Metascript (100000, 0, 0); else 5.  No library on the CD has that .scp, so the load always
    fails.  [ORIG-BUG OB-491]"""
    if g.status != 0:
        _done(g)
        return
    if b.f338C <= 0:
        run = b.pet.run
        name = '\\ptzfiles\\dog\\_dog_backyard\\_dog_backyard.scp' if b.get_adj_value(1) == 1 else 'none'
        area = {'vars': run.vars}
        if PP.patch_downloaded_scripts(_BackYardCfg, run, area, b, name, 0):
            b.f3CE8 = b.gm.active_goal_token().goal
            b.detach_sprites(-1, 0x29A)
            g.f138 = 1
            _metascript(g, 100000, 0, 0)
            return
    g.status = 5


# -- Snow Scene: snowscene_actCold --------------------------------------------------------------
def _worn(b):
    """Clothing::GetBallzWornOn 0x00404D90: the first flat item's +0xC8, else (no flat) the first add item's."""
    drawer = getattr(b.pet, 'drawer', None)
    cl = getattr(getattr(drawer, 'L', None), 'clothing', None)
    if cl is None:
        return None
    if cl.flat:
        return cl.flat[0]['xb']
    return cl.add[0]['xb'] if cl.add else None


def cold_filter(b, context, event, sp1, sp2):
    """Filter 0x10004470 (no AmIOKToDoStuff): context 0; event 0xD with the ActCold Sprite_Util; nothing worn;
    both sprites -> g_EmptySprite; prio 0x62; GetTraitValue2(0xE) < 0x4B; att = MA(DV(0, 75), 0xE); biorhythm 8
    (the age) < GetAdultAge -> ftol(att * 1.1); else biorhythm 3 > 60 -> ftol(att * (it * 0.005 + 1.0)); else att."""
    if not _gate(b, SNOW_BYTES) or context != 0 or not _shl_ok(b):
        return None
    if event != 0xD or b.get_name_of(sp1) != 'ActCold' or _worn(b) is not None:
        return None
    if b.get_trait_value2(b.sprite, 0xE) >= 0x4B:
        return None
    att = _ma(b, 0, 0x4B, 0xE)
    if b.bio[8].get_val() < b.get_adult_age():
        w = int(att * C_1_1)
    else:
        v = b.bio[3].get_val()
        w = int(att * (v * C_005 + 1.0)) if v > 0x3C else att
    return w, 0x62, EMPTY, EMPTY, -1, -1, -1


def cold_execute(b, g):
    """Execute 0x100047B0.  Status 0: +0x138 = 1, Metascript (0x1CB, 0, 0); biorhythm 0 down (XBrain vslot 0x18)
    and biorhythm 3 up (vslot 0x14) by 100 / MapTraitToRange(0xE, 1, 50) each."""
    if g.status != 0:
        _done(g)
        return
    g.f138 = 1
    _metascript(g, 0x1CB, 0, 0)
    d = GM.c_div(100, b.map_trait_to_range(0xE, 1, 0x32))
    u = GM.c_div(100, b.map_trait_to_range(0xE, 1, 0x32))
    b.bio[0].decrement(d)
    b.bio[3].increment(u)


# -- Snow Scene: snowscene_runAndSlide -----------------------------------------------------------
def slide_filter(b, context, event, sp1, sp2):
    """Filter 0x10004CC0: context 0; AmIOKToDoStuff (draws) before the g_ShlGlobals tests; event 0xD with the
    RunAndSlide Sprite_Util; sp2 -> g_EmptySprite; prio 0x62; (MA(DV(100, 50), 1) + MA(DV(100, 50), 0)) / 2."""
    if not _gate(b, SNOW_BYTES) or context != 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not _shl_ok(b) or sp1 is None or event != 0xD or b.get_name_of(sp1) != 'RunAndSlide':
        return None
    m = _ma(b, 100, 0x32, 1)
    m += _ma(b, 100, 0x32, 0)
    return GM.c_div(m, 2), 0x62, sp1, EMPTY, -1, -1, -1


def slide_execute(b, g):
    """Execute 0x10004F50.  Status 0: +0x138 = 1, plan = sp1's +0x3C68 with sp1, a28 = 0x1CC."""
    if g.status != 0:
        _done(g)
        return
    g.f138 = 1
    g.pt.plan = g.sp1['vars']['s3C68']
    g.pt.a28 = 0x1CC
    g.pt.sp1 = g.sp1


def slide_plan(b, pt):
    """Plan Execute 0x10005020 (byte table 0x100052C0, dword table 0x100052A8).  Status 0: status 1, +0x50 (the
    slides) = 0; a30 == 1 -> SetupGoToStep(0xC), return.
      0.0 DetachSprites(-1, 0x29A); turned more than 0x60 away and less than +0x3E08 under the horizon ->
          PlayUAction4(crand(100) >= 50 ? 0x43 : 0x42, sp1, sp1, reset); else SetupGoToStep(4), return.
      1.0 +0x4BA4 = NormalizeAngle(rotation - 0x80); RunAndSlide (0x100052D0 a dog's / 0x100053C0 a cat's); +0x50 += 1.
      2.0 crand(100) < (+0x50 > 6 ? 0x62 : +0x50 * 15) -> reward + success, else SetupGoToStep(0); return.
      3.0 GimmeSpace0.   3.2 SetupGoToStep(0), return."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        pt.f50 = 0
        if pt.a30 == 1:
            gm.setup_go_to_step(pt, 0xC)
            return
    s = pt.step
    if s == 0:
        b.detach_sprites(-1, 0x29A)
        x, y = b.get_sprite_location1(b.sprite)
        if not (abs(b.get_sprite_rotation1(b.sprite)) > 0x60 and y - horizon_at(b.pet.run, x, y) < b.f3E08):
            gm.setup_go_to_step(pt, 4)
            return
        b.play_uaction4(0x42 + int(_r100(b) >= 0x32), 0, pt.sp1, pt.sp1, 1)
    elif s == 4:
        b.f4BA4 = LM.norm_angle(b.get_sprite_rotation1(b.sprite) - 0x80)
        run_and_slide(b, pt.a28, 0, pt.sp1, pt.sp2)
        pt.f50 += 1
    elif s == 8:
        n = 0x62 if pt.f50 > 6 else pt.f50 * 15
        if _r100(b) < n:
            GE._reward_and_succeed(b)
        else:
            gm.setup_go_to_step(pt, 0)
        return
    elif s == 0xC:
        b.gimme_space0()
    elif s == 0xE:
        gm.setup_go_to_step(pt, 0)
        return
    GE._plan_tail(b, pt, before)


def run_and_slide(b, action, flag, sp1, sp2):
    """0x100052D0 (a dog) / 0x100053C0 (a cat): +0x4B98 = flag, ResetStack(0, 5), +0x4B34 = 0, +0x4B20 = sp1,
    +0x4B30 = sp2, PushDogAction / PushCatAction, NewState(sp1's +0x3C6C)."""
    b.f4B98 = int(bool(flag))
    b.reset_stack(0, 5)
    b.f4B34 = 0
    b.f4B20 = sp1
    b.f4B30 = sp2
    if b.get_adj_value(1) == 1:
        b.push_dog_action(action)
    else:
        b.push_cat_action(action)
    b.new_state(sp1['vars']['s3C6C'])


def slide_state(b, enter, exit_):
    """State Execute 0x100054F0 (State 0x6201).  Enter: +0x3EA4 = +0x4B98, +0x4B7C = +0x4B99 (sliding) = 0,
    +0x4BA4 = NormalizeAngle(rotation - 0x80), +0x4BA0 = 0, +0x4B34 -> PushUAction.  Exit: +0x4AD0 vslot 0x6C(1) and
    cleared, StopAnySocialDiversion, the fudger +0x1E0 SetDriftTarget(0).  Else IfOffscreenThenAnimateOnscreen,
    PopScript (popped -> return); cues 5 / 4: the looks; cue 0x1B and not sliding: +0x4B99 = 1, +0x4BA0 =
    MapTraitToRange(0, 25, 15) (the speed); over the shelf's case -> SetPlanStepStatus(3); less than +0x3E08 under
    the horizon -> SetPlanStepStatus(3); sliding: +0x4BA0 <= 0 -> no more after this; SetDrawPoint(location +
    ftol(cos(a) * v), ftol(sin(a) * v)), v -= 1; the script's bit 0 and not sliding -> SetPlanStepStatus(3).
    The angle +0x4BA4 is in 256ths of a turn and goes to fcos / fsin as it is.  [ORIG-BUG OB-492]"""
    if enter:
        b.f3EA4 = b.f4B98
        b.f4B7C = 0
        b.f4B99 = 0
        b.f4BA4 = LM.norm_angle(b.get_sprite_rotation1(b.sprite) - 0x80)
        b.f4BA0 = 0
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
    if exit_:
        if b.f4AD0 is not None:
            petbrain._delete_dig_sprite(b)
            b.f4AD0 = None
        b.stop_any_social_diversion()
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        return
    b.if_offscreen_then_animate_onscreen()
    popped, r = b.pop_script()
    if popped:
        return
    run = b.pet.run
    if b.cued(5):
        b.look_at(b.f4B30)
    if b.cued(4) and b.vm_sprite_330C() != b.f4B20:
        b.look_at(b.f4B20)
    if b.cued(0x1B) and not b.f4B99:
        b.f4B99 = 1
        b.f4BA0 = b.map_trait_to_range(0, 0x19, 0xF)
    if b.is_shelf_here():
        p, c = b.sprite['rect'], run.case.s['rect']
        if c[0] < p[2] and c[1] < p[3] and c[2] > p[0] and c[3] > p[1]:
            b.set_plan_step_status(3)
    x, y = b.get_draw_point()
    if y - horizon_at(run, x, y) < b.f3E08:
        b.set_plan_step_status(3)
    if b.f4B99:
        if b.f4BA0 <= 0:
            b.f4B99 = 0
        x, y = b.get_sprite_location1(b.sprite)
        a, v = float(b.f4BA4), float(b.f4BA0)
        b.set_draw_point(x + int(x87.cos_mul(a, v)), y + int(x87.sin_mul(a, v)))
        b.f4BA0 -= 1
    if r & 1 and not b.f4B99:
        b.set_plan_step_status(3)


# -- Snow Scene: snowscene_watchSnowman ----------------------------------------------------------
def snowman_filter(b, context, event, sp1, sp2):
    """Filter 0x100048F0: context 0, AmIOKToDoStuff (draws), ..., sp1 a toy whose GetAdjValue(2) must be 0x2E
    (0x10004A04) and 0x2F (0x10004A19) at once: always 0.  Its Execute 0x10004B30 (go to the snowman, look at it,
    half the time UAction 0x1CD) never runs.  [ORIG-BUG OB-490]"""
    if _gate(b, SNOW_BYTES) and context == 0:
        b.am_i_ok_to_do_stuff()
    return None


# -- the registrations -----------------------------------------------------------------------------
# PORT: in a session only: a scene run on its own keeps the exe's goals and its toys'.
def register_family_room(run):
    if getattr(run, 'session', None) is not None:
        GM.register_goal(run, 'DEF ', 0x4E94, FIRE, FIRE_BYTES, fire_execute, fire_filter)


def register_back_yard(run):
    if getattr(run, 'session', None) is not None:
        PP.init_dl(None, {'vars': run.vars})                    # area +0x94C dl_pet, +0x954 dl_idx, +0x958 dl_time[4]
        GM.register_goal(run, 'DEF ', 0x4E93, 'backyard_distantDogBarking', DOG_BYTES, dog_execute, dog_filter)


def register_snow_scene(run):
    if getattr(run, 'session', None) is None:
        return
    GM.register_goal(run, 'DEF ', 0x4E9C, 'snowscene_actCold', SNOW_BYTES, cold_execute, cold_filter)
    GM.register_goal(run, 'DEF ', 0x4E9E, 'snowscene_runAndSlide', SNOW_BYTES, slide_execute, slide_filter)
    v = PS.util_sprite(run, 'runAndSlide')['vars']
    v['s3C68'] = GM.register_plan(run, 'DEF ', 'snowscene_runAndSlide', slide_plan)
    v['s3C6C'] = GM.register_state(run, 0x6201, 'DEF ', 'StateRunAndSlide', slide_state)
    GM.register_goal(run, 'DEF ', 0x4E9D, 'snowscene_watchSnowman', SNOW_BYTES, None, snowman_filter)
