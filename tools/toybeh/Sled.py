"""Sled (Toyz/Sled.toy, Sprite_Sled_X1, base Sled_X1; Snow_Scene's toys): mirror
faithful/toybeh/Sled.js.  The method names are the DLL's debug symbols.

DLL class (main vtable 0x10005540, Host vtable 0x1000550C):
  ctor (0x100011DF..0x100011F0): +0x3C90 ride wait = -1 (var 'wait'), +0x3C94 = 1 (var 'flip': it
    slides left), +0x3C95 = 0 (var 'ride_sound'); physical untouched (1).
  InitToyExtraCode 0x100012E0: adj values, 2 rand() when `first`; then always: dl_time[4]
    +0x3C78..+0x3C87 zeroed (0x10003710), dl_pet / dl_idx +0x3C88 / +0x3C8C = 0, and the pets'
    "ride the sled" behaviour registered with SBehaviorRegistry: Goal 0x4E9F "sled_rideOnSled"
    (vtable 0x10005868, byte +0x18 = 1), Plan -1 "sled_runAndSlidePlan" (0x10005854) -> +0x3C70,
    State 0x6202 StateJumpOnAndRideSled (0x10005844) -> +0x3C74.  No rand().
  Host RunUpdate 0x10001A10: physical (always, until a pet rides it) -> AlpoSprite::RunUpdate +
    UpdateFilmstripAndRect only.  Not physical: the ride (wait countdown, a ride sound, the
    SmoothPolarOffset by speed / angle, and PickNextState when the filmstrip's stack is empty).
  PlayFoleySound 0x10001B20: kinds 0 and 5 are silent; others -> AlpoSprite::PlayFoleySound.
  RunClicksGrabbed 0x100019F0 (the cursor's pick-up): ToySprite's, then +0x3C94 = 1.
  PatchDownloadedScripts 0x10001B40: the Plush toys' (tools/toybeh/_plush_pet.py).  Never reached:
    the only callers of vslot 0x1F0 are the Music Box's and the Plush toys' goals, each for its own
    toy (tools/vcallscan.py over the exe and every .toy), and the DLL has no .scp.

The ride: the goal's Filter wants the sled lying still on the snow field (a sprite of EType 4 named
"Snow" under its draw point); the plan walks the pet to it, the state jumps on (cue 0: StartRiding:
not physical, not grabable, not clipable; speed 10..29, the angle 0.95 pi to the left or
0.05 pi to the right) and keeps the pet's ball 0x14 ten pixels above the sled's draw point.  Out of
the playpen the sled turns round, at a random height below the horizon, and comes back in after
6..15 ticks; each filmstrip loop takes 2.0 off the speed, below 10.0 the ride is over.
"""
import math

import petbrain  # noqa: F401  (first: petbrain loads goalfilters / goalexec)
import goalmanager as GM
import goalexec as GE
import spritesearch as SS
from goalfilters import _adj04_or_05, is_empty, DataValue, EMPTY
from toybeh import _plush_pet as PP
from toybeh._foley import horizon_at
from toybeh._toy import Toy
from scenebeh._engine import cmod, get_draw_point, set_draw_point, smooth_polar_offset

K_SLOWEST = 10.0                          # c_Sled_SlowestSpeed 0x100054C0
K_DECREASE = 2.0                          # c_Sled_SpeedDecrease 0x100054B8
K_LOOP = 33.0                             # 0x10005878
ANGLE_L, ANGLE_R = 0.95, 0.05             # 0x10005888 / 0x10005880 (times pi 0x10007728)
GOAL_BYTES = (0, 0, 1, 0, 1, 0, 0, 0)     # +0x14..+0x1B (Goal::Goal(.., 1, ..) then +0x18 = 1)
PLAN_SWAT_SPRITE = 0x61

FIXTURES = [{'scene': 'Snow_Scene', 'name': 'sled', 'ticks': 200, 'seed': 3}]


class _DlCfg:
    own = ('Toyz/Sled',)                  # the DLL's library list (+4); no .scp in it


def _r(b, n):
    return cmod(b.rng.rand() >> 2, n)


# -- the goal sled_rideOnSled ------------------------------------------------------------------
def on_snow(b, sp):
    """The Filter's search (0x10001ECC..0x10002036): the current area's sprites (GetHostList, flags
    0) of adj 0 == 4 (AdjMatch) named "Snow" (+0x369A) with sp's GetDrawPoint (vslot 0x34) in their
    draw rect (vslot 0x28; right and bottom excluded).  All are looked at; no draws."""
    run = b.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.AdjMatch(SS.M_ALL, [(0, SS.T_EQ, 4)]), 0, run)
    hit = False
    for q in lst:
        if b.get_name_of(q) != 'Snow':
            continue
        x, y = get_draw_point(sp)
        r = q['rect']
        if r[0] <= x < r[2] and r[1] <= y < r[3]:
            hit = True
    return hit


def goal_filter(b, context, event, sp1, sp2):
    """GoalRideOnSled::Filter 0x10001D60: the goal's own bytes +0x19 / +0x1A / +0x1B gate (all 0: no
    pet carrying a dependent, newborn or infant); context 0; g_ShlGlobals+0x30; AmIOKToDoStuff (vslot
    0x7D8, draws); sp1 not adj-0 type 4 / 5, not NULL / g_EmptySprite, a toy (vslot 0x20), adj 2 ==
    0x30 (a sled), not in a container (0x35C); on_snow; GetSpeed (0x280) <= 0; IFeelOKAbout (0x7E0) and
    not IFeelFinickyAbout (0x7E4) (draws).  att = MatchAttitude(DataValue(100, 100), sp1); sp2 empty
    -> factor 1.0, the cursor -> 0.5, both g_EmptySprite after; any other -> 0.  prio 0x62;
    -> ftol((att / 3 + (MA(DV(100, 100), 5) + MA(DV(100, 100), 0)) / 2) * factor)."""
    if b.f4904 != -1 and not GOAL_BYTES[5]:
        return None
    if b.get_is_newborn() and not GOAL_BYTES[6]:
        return None
    if b.get_is_infant() and not GOAL_BYTES[7]:
        return None
    if context != 0 or b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if _adj04_or_05(b, sp1):
        return None
    if sp1 is None or sp1 is EMPTY:
        return None
    if not SS.is_toy(sp1):
        return None
    if b.get_adj_value_of(sp1, 2) != 0x30:
        return None
    if b.is_sprite_in_container1(sp1):
        return None
    if not on_snow(b, sp1) or SS.get_speed(b.pet.run, sp1) > 0.0:
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    factor = 1.0
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
        factor = 0.5
    m = b.match_attitude(DataValue(100, 100), 5)
    m += b.match_attitude(DataValue(100, 100), 0)
    return int((GM.c_div(att, 3) + GM.c_div(m, 2)) * factor), 0x62, sp1, EMPTY, -1, -1, -1


def goal_execute(b, g):
    """GoalRideOnSled::Execute 0x10002620.  Status 0: sp1 not a sled -> 5; plan = +0x134 <= 1 ? sp1's
    +0x3C70 : 0x61 SwatSprite.  Status 3: 5.  Status 4 (the plan failed): +0x134 == 0 and sp1 held by
    nobody (vslot 0x340) -> crand(100) < 50 [draw] -> +0x134 += 1; the active goal's status 0 +
    UpdateGoals (vslot 0x14); else 5.  (+0x134 never passes 1, so the swat is not reached.)"""
    st = g.status
    if st == 0:
        if b.get_adj_value_of(g.sp1, 2) != 0x30:
            g.status = 5
            return
        g.pt.plan = g.sp1['vars']['s3C70'] if g.f134 <= 1 else PLAN_SWAT_SPRITE
    elif st == 3:
        g.status = 5
    elif st == 4:
        if g.f134 == 0 and b.get_sprite_holding_sprite1(g.sp1) is None:
            if _r(b, 100) < 0x32:
                g.f134 += 1
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        g.status = 5


# -- the plan sled_runAndSlidePlan -------------------------------------------------------------
def plan_execute(b, pt):
    """PlanRideOnSled::Execute 0x10002740 (dword table 0x10002974, steps 0..8).  Status 0: status 1,
    +0x58 (the rides tried) = 0.
      0.0 ResetLocomoteVariables0, +0x3D6C = 0x40, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1).
      1.0 goto = 0; (+0x3CCC, +0x3CD0) = sp1's GetDrawPoint; +0x4BBC = sp1; RideOnSled2(sp1).
      1.3 +0x58 += 1; >= 2 and crand(100) < 50 [draw, only then] -> PlanFailure; else
          SetupGoToStep(0) (return).
      2.0 reward + success.
    Tail (plan unchanged): phase 1: sp1 in a container (vslot 0x35C) or held (vslot 0x340) ->
    ResetStack(2, 5) (vslot 0x84), PlanFailure; phase 2 status 5 + UpdatePlan; phase 3 PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.f3D60 = GM.c_div(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        pt.goto = 0
        b.f3CCC = list(get_draw_point(pt.sp1))
        b.f4BBC = pt.sp1
        ride_on_sled2(b, pt.sp1)
    elif s == 7:
        pt.f58 += 1
        if pt.f58 >= 2 and _r(b, 100) < 0x32:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 8:
        GE._reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and (b.is_sprite_in_container1(pt.sp1)
                                      or b.get_sprite_holding_sprite1(pt.sp1) is not None):
        b.reset_stack(2, 5)
        gm.plan_failure()
        return
    GE._plan_tail(b, pt, before)


def ride_on_sled2(b, sp):
    """PlanRideOnSled::RideOnSled2 0x100029A0 (vslot 0xC): ResetStack(1, 5), +0x4B20 = sp,
    NewState(sp's +0x3C74)."""
    b.reset_stack(1, 5)
    b.f4B20 = sp
    b.new_state(sp['vars']['s3C74'])


# -- the state StateJumpOnAndRideSled ----------------------------------------------------------
def start_riding(b, sp, fast):
    """Sprite_Sled_X1::StartRiding(bool) (inlined four times in the state): SetPhysical(0) (vslot
    0x174), SetGrabable(0) (0x21C), SetClipable(0) (0x164); speed +0x3BD8 = crand(10) [draw] + (fast ?
    20 : 10); the angle; then PlaySledSound: speed > 33 (never) -> 3 + crand(2), else crand(3)
    [draw], PlaySoundIndex(it, 0, 100, 0, 0)."""
    run = b.pet.run
    v = sp['vars']
    v['physical'] = v['f3667'] = v['clipable'] = False
    v['s3BD8'] = float(_r(b, 10) + (20 if fast else 10))
    v['s3BE0'] = pick_angle(v)
    play_sled_sound(run, sp)


def pick_angle(v):
    return math.pi * (ANGLE_L if v['flip'] else ANGLE_R)


def play_sled_sound(run, t):
    """PlaySledSound: the loops (3, 4) above speed 33, else sled01..03."""
    if t['vars']['s3BD8'] > K_LOOP:
        idx = cmod(run.rand() >> 2, 2) + 3
    else:
        idx = cmod(run.rand() >> 2, 3)
    run.sound(t, idx, 0, 100, 0, 0)


def state_execute(b, enter, exit_):
    """StateJumpOnAndRideSled::Execute 0x10002A60: StateJumpOnAndRideSprite's (tools/goalsolo2.py)
    with the sled (+0x4B20) started by the jump and other tests for getting off.
    Enter: +0x4B7C (on it) = +0x4B98 (getting off) = 0, +0x4B78 (loops) = +0x4B9C (drift) = 0,
    ScriptSprite +0x214 = 0; the rotation fudger (+0x1E0) SetDriftTarget(0); +0x3B8C = the sled,
    +0x3B90 = it ? 3 : -1; PushScriptElements(alignBallToPtSetup(MapFromUBall(0x14), +0x3CCC,
    +0x3CD0), END); PushUAction(0x53).
    Exit: +0x3B8C = NULL, SetDriftTarget(0), +0x3B90 = -1, +0x214 = 1.
    Tick (also on enter): crand(100) < 10 [draw] -> MakeVocalSound(NULL); PopScript popped ->
    return.  Cue 0: round(|(+0x3CCC, +0x3CD0) - GetSpriteLocation1(sled)|) > 0x19 ->
    SetPlanStepStatus(4), return; else rot = GetSpriteRotation1(this), StartRiding(fast: 0 < rot <
    0x40 when the sled slides left, -0x40 < rot < 0 when right) [2 draws], +0x4B7C = 1, LookAtUser.
    Cue 3: +0x4B7C = 0.  +0x4B7C: SetDrawPoint(GetDrawPoint + the sled's location -
    GetBallPoint(MapFromUBall(0x14)) - (0, 10)).  Script end: +0x4B98 -> SetPlanStepStatus(3); else
    +0x4B78 += 1; > 3 and the sled's GetSpeed < 5.0: GetTraitValue2(this, 5) > 0x32 and crand(100)
    < 75 [draw] -> +0x4B98 = 1, PushUAction(0x55) (and on), else SetPlanStepStatus(3), return.
    Then as StateJumpOnAndRideSprite: crand < 10 LookAtRandomPoint, else crand < 10 LookAtUser; not
    +0x4B98 -> PushUAction(0x54); the drift +-1 (each a crand < 10); SetDriftTarget; PopScript.

    The ride is over at speed < 10.0 and the sled is physical again, so < 5.0 comes from the
    physics' friction (or a user's drop)."""
    rng = b.rng
    if enter:
        b.f4B7C = 0
        b.f4B98 = 0
        b.f4B78 = 0
        b.f4B9C = 0
        b.vm.f214 = 0
        b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C)
        b.f3B8C = b.f4B20
        b.f3B90 = 3 if b.f4B20 is not None else -1
        x, y = b.f3CCC
        b.vm.push_script_elements(GE.V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(0x14), x, y, GE.END)
        b.push_uaction(0x53)
    if exit_:
        b.f3B8C = None
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        b.f3B90 = -1
        b.vm.f214 = 1
        return
    if GE.crand(rng, 100) < 10:
        b.make_vocal_sound(None, null=True)
    popped, r = b.pop_script()
    if popped:
        return
    sled = b.f4B20
    if b.cued(0):
        px, py = b.get_sprite_location1(sled)
        dx = b.f3CCC[0] - px
        dy = b.f3CCC[1] - py
        d = math.sqrt(float(dx * dx + dy * dy))
        n = int(d)                                              # the inline rounding 0x10003740
        if (n + 1 if d - n >= 0.5 else n) > 0x19:
            b.set_plan_step_status(4)
            return
        rot = b.get_sprite_rotation1(b.sprite)
        start_riding(b, sled, 0 < rot < 0x40 if sled['vars']['flip'] else -0x40 < rot < 0)
        b.f4B7C = 1
        b.look_at_user()
    if b.cued(3):
        b.f4B7C = 0
    if b.f4B7C:
        lx, ly = b.get_sprite_location1(sled)
        bx, by = b.get_ball_point(b.sprite, b.map_from_uball(0x14))
        rr = b.get_sprite_draw_rect1(b.sprite)
        dx, dy = lx - bx, ly - by - 10
        b.set_draw_rect([rr[0] + dx, rr[1] + dy, rr[2] + dx, rr[3] + dy])
    if not r & 1:
        return
    if b.f4B98:
        b.set_plan_step_status(3)
        return
    b.f4B78 += 1
    if b.f4B78 > 3 and SS.get_speed(b.pet.run, sled) < 5.0:
        if b.get_trait_value2(b.sprite, 5) > 0x32 and GE.crand(rng, 100) < 0x4B:
            b.f4B98 = 1
            b.push_uaction(0x55)
        else:
            b.set_plan_step_status(3)
            return
    if GE.crand(rng, 100) < 10:
        b.look_at_random_point()
    elif GE.crand(rng, 100) < 10:
        b.look_at_user()
    if not b.f4B98:
        b.push_uaction(0x54)
    if GE.crand(rng, 100) < 10:
        b.f4B9C = min(b.f4B9C + 1, 5)
    elif GE.crand(rng, 100) < 10:
        b.f4B9C = max(b.f4B9C - 1, -5)
    b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C)
    b.pop_script()


# -- the toy -------------------------------------------------------------------------------------
class T(Toy):
    def __init__(self, run, t):
        super().__init__(run, t)
        v = t['vars']
        v['wait'] = -1                    # +0x3C90 (0x100011DF)
        v['flip'] = True                  # +0x3C94
        v['ride_sound'] = False           # +0x3C95

    def init_extra(self, run, t, first):
        """InitToyExtraCode 0x100012E0."""
        if first:
            self.set_adj(t, 2, 0x30)
            self.set_adj(t, 6, 9)
            self.set_adj(t, 7, 12)
            self.set_adj(t, 8, 100)
            self.set_adj(t, 9, 100)
            self.set_adj(t, 10, (run.rand() >> 2) % 5 + 20)
            self.set_adj(t, 26, (run.rand() >> 2) % 11 + 15)
            self.set_adj(t, 35, 100)
        PP.init_dl(None, t)
        GM.register_goal(run, 'DEF ', 0x4E9F, 'sled_rideOnSled', GOAL_BYTES, goal_execute, goal_filter)
        t['vars']['s3C70'] = GM.register_plan(run, 'DEF ', 'sled_runAndSlidePlan', plan_execute)
        t['vars']['s3C74'] = GM.register_state(run, 0x6202, 'DEF ', 'StateJumpOnAndRideSled', state_execute)

    def patch_downloaded_scripts(self, run, t, b, name, load_frames):
        """PatchDownloadedScripts 0x10001B40 (vslot 0x1F0; never reached)."""
        return PP.patch_downloaded_scripts(_DlCfg, run, t, b, name, load_frames)

    def update(self, run, t):
        """Host RunUpdate 0x10001A10."""
        self.alpo_run_update(run, t)
        v = t['vars']
        if not self.get_physical(run, t):
            if v['wait'] >= 0:
                v['wait'] -= 1
            else:
                if v['ride_sound']:
                    play_sled_sound(run, t)
                v['ride_sound'] = False
                smooth_polar_offset(t, v['s3BD8'], v['s3BE0'])   # vslot 0x2CC
                if t['player'].empty():
                    self.pick_next_state(run, t)
        run.update_filmstrip_and_rect(t)

    def pick_next_state(self, run, t):
        """PickNextState 0x10001840: speed -= 2.0; below 10.0 StopRiding: SetPhysical(1), SetGrabable(1),
        SetClipable(1).  Else, the draw rect wholly out of the playpen (g_ShlGlobals+0x2AC) to a side
        (r < pp.l or l > pp.r): flip = !flip, the angle; h = the current area's GetHorizonAt(GetDrawPoint)
        (vslot 0x6C), n = the draw point's y - h - 50; y = h + (n > 0 ? crand(n) [draw] : 0);
        SetDrawPoint(5 pixels out on the side it left, y); ride_sound = 1, wait =
        crand(10) [draw] + 6.  Then PushGroup(flip ? "MoveL" : "MoveR")."""
        v = t['vars']
        v['s3BD8'] -= K_DECREASE
        if v['s3BD8'] < K_SLOWEST:
            v['physical'] = v['f3667'] = v['clipable'] = True
            return
        l, _, r, _ = t['rect']
        pl, _, pr, _ = run.playpen
        if r < pl or l > pr:
            v['flip'] = not v['flip']
            v['s3BE0'] = pick_angle(v)
            x, y = get_draw_point(t)
            h = horizon_at(run, x, y)
            n = y - h - 0x32
            y = h
            if n > 0:
                y += cmod(run.rand() >> 2, n)
            half = GM.c_div(r - l, 2)
            x = pr + half + 5 if v['flip'] else pl - half - 5
            set_draw_point(t, x, y)
            v['ride_sound'] = True
            v['wait'] = cmod(run.rand() >> 2, 10) + 6
        t['player'].push_group('MoveL' if v['flip'] else 'MoveR')

    def run_clicks_grabbed(self, run, t, group):
        """RunClicksGrabbed 0x100019F0 (vslot 0x19C): ToySprite::RunClicksGrabbed, +0x3C94 = 1."""
        from toybeh._grab import toy_run_clicks_grabbed
        toy_run_clicks_grabbed(run, self, t, group)
        t['vars']['flip'] = True

    def foley(self, run, t, kind, flavor):
        """PlayFoleySound 0x10001B20."""
        if kind == 0 or kind == 5:
            return
        super().foley(run, t, kind, flavor)
