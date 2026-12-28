#!/usr/bin/env python3
"""Pet-side leftovers (docs/reverse-engineering/notes/pet2.md; mirror: faithful/goalpet2.js): the tug of war with the user and
between dogs (TugOnSprite), the climb up a wall and along the ceiling, InfectOthers.
Transcribed from the disassembly of `Petz 4.exe`:

  goal    0x68 GoalTugOnSprite::Execute 0x004EE140
  plan    0x6B PlanTugOnSprite::Execute 0x0050A2E0 (dword table 0x0050A6C8, byte table 0x0050A6FC)
  state   0x3D StateUserTugToyTugging::Execute 0x00519960
  pet     UserTugSprite1 0x0048FF90 (vslot 0x708), EndUserTugToyTugging 0x0051A250 (vslot 0x60C),
          PushDogLayeredAction 0x0051A670 (vslot 0x8CC), FindTugToy 0x00511930 (vslot 0x878)
  climb   0x2C StateJumpToEdge 0x004BEB60, 0x2D StateCrawlUpEdge 0x004BEE30, 0x2E
          StateCrawlAlongCeiling 0x004BF420 (SlideOnWall's jump: plan 0x69 with a30 1),
          CanWeClimbInThisDirection 0x004C1C50 (vslot 0x51C)
  sick    InfectOthers 0x00514670 (vslot 0x5F4: HandleBiorhythms for the Alley Cat, the gait's
          sneeze / cough in tools/locomote.py)

How it starts (goalfilters' GoalTugOnSprite filter 0x004EDAD0): the user holds the Tug Toy (adj 2
== 0x23) near a dog (HandleSocialAwareness' event 0x14 from the cursor, bonus 500), or a dog sees
another dog (event 0x13: FindTugToy picks the toy).  The goal (sp1 the toy, sp2 the cursor or the
other dog) looks at who holds the toy: nobody -> PickUpSprite (plan 0x41, a28 1, a2c 0) first;
in a container -> SwatSprite (0x61); held (by the cursor, by this pet or another) -> plan 0x6B.

PlanTugOnSprite, sp2 the cursor: walk to the toy (0.0, its one draw), wait and watch it (1.0, UAction
0xDE) until it is within 0x14 of the mouth (GetToyDistFromPetMouth), then UserTugSprite1 (2.0):
state 0x3D, the tug.  sp2 a pet: walk to it (11.0), turn side-on to it (12.0), push it event 0x21
(13.0: its StealToy filter answers with weight 10000 when this pet is in goal 0x68) and watch it
(UAction 0x10A) up to six times.  Steps 3.0 / 14.0 reward and succeed.

StateUserTugToyTugging (the toy +0x4B20 into +0x4AA0; its +0x3CA8 = this pet, +0x3CAC = 3): the
pet takes the toy's mouth end (SetControlSprite shift -1, its ball 0xD hidden), looks at the cursor,
eyes mean, layered UAction 0x209, +0x4B34 = 0xCD (UAction 0xCD).  Each tick d = |mouth - cursor| -
|mouth - the toy's hand ball| and s = the toy's stretch (BallState +0x10 = toy +0x31C8, written by
ToySprite3D::AlignToPoints): a 5% draw (with layer 2 idle) plays layered 0x2D3 (a dog), a 10% draw
the pet sound 0x26; the user let go -> AttachSprite (the pet has it), and the pet wins (0xCE, or 0xCD
and a 50% draw: UAction 0xD5) or the step ends (status 3); pulled (d > 0x32 or s > 0x1E) in 0xD3 (or
0xCB and a 50% draw) -> the user wins (UAction 0xD1, EndUserTugToyTugging), else the step ends.  At
each script end: d < 0 and s == 0 -> 0xCD / 0xCE alternate; d <= 0x14 and s <= 0 -> 0xCE -> 0xCD,
0xD3 -> 0xCB; else 0xCB -> 0xD3 (aim rate 100, target the cursor) and anything else -> 0xCB.

The toy's hand ball and stretch come from its ballz (tools/toyballz.py; a toy without them: its
draw point and 0); GetToyDistFromPetMouth is tools/goalinfant.py's; XBallz::ShowOrHideBall, the force
feedback device and the Fudgers are events.

Every rand() draw is made in the original's order and documented where it is made.

Self-test: `python tools/goalpet2.py [case ...] [seed ...]` (an Oberon session: the Tug Toy dragged
from the case and held beside a Bulldog, tools/fixtures_pet2.py; EDGE_CASES: SlideOnWall forced to
jump, each climb must reach states 0x2C and 0x2D; 'infect': InfectOthers on a pet beside / far off).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalexec as GE  # noqa: E402
import locomote as LO  # noqa: E402
from petsensors import round_half_away  # noqa: E402
from goalexec import EMPTY, _reward_and_succeed, crand, round_dist  # noqa: E402

GOAL_TUG_ON_SPRITE = 0x68
PLAN_PICK_UP_SPRITE = 0x41
PLAN_SWAT_SPRITE = 0x61
PLAN_TUG_ON_SPRITE = 0x6B
ST_USER_TUG_TOY_TUGGING = 0x3D
ST_JUMP_TO_EDGE = 0x2C              # StateJumpToEdge 0x004BEB60
ST_CRAWL_UP_EDGE = 0x2D             # StateCrawlUpEdge 0x004BEE30
ST_CRAWL_ALONG_CEILING = 0x2E       # StateCrawlAlongCeiling 0x004BF420
V_ALIGN_BALL_TO_PT_SETUP = 0x40000004
V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007
DETACH_ALL = 0x29A
EV_TUG_PUSH = 0x21                  # sp2.PushEvent(0x21, Empty, this): its StealToy filter
UA_LAYERED_TUG = 0x209
UA_WATCH_TOY = 0xDE
UA_WATCH_PET = 0x10A
UA_DOG_GROWL_LAYER = 0x2D3          # PushDogLayeredAction(0x2D3, 1, 2): a raw action
TUG_CD, TUG_CE, TUG_CB, TUG_D3 = 0xCD, 0xCE, 0xCB, 0xD3
TUG_WON, TUG_LOST = 0xD5, 0xD1
FF_TUGGING_LEVEL = 0.30000001192092896      # float 0x0059C3AC (== pethand's 0x0059C3A8 value)
ADJ_TUG = 0x23                      # adj 2 of the Tug Toy
ADJ_TUG2 = 0x1D                     # adj 2 FindTugToy falls back to


def _toy_vars(sp):
    return sp.setdefault('vars', {}) if isinstance(sp, dict) else {}


def _show_or_hide_ball(b, sp, ball, show):
    """XBallz::ShowOrHideBall 0x0042C730 on sp's ballz (+0x3080; tools/draw_pet.py), and an event."""
    import draw_pet as DP
    DP.show_or_hide_ball(sp, ball, show)
    b.ev('ballz.showOrHideBall', 'self' if sp is b.sprite else (sp.get('id') if isinstance(sp, dict) else sp),
         ball, show)


def _toy_hand_point(b, t):
    """XBallz::GetBallOffset(t's ballz, t's BallState +0x31B8, t vslot 0x28(t +0x3C74)) 0x0042A880:
    the toy's hand ball (its behaviour's HAND_BALL; locomote get_ball_point: the draw point of a
    sprite without ballz)."""
    run = getattr(getattr(b, 'pet', None), 'run', None)
    beh = run.beh.get(t.get('id')) if run is not None and isinstance(t, dict) else None
    return b.get_ball_point(t, getattr(beh, 'HAND_BALL', 0x10))


def _toy_stretch(t):
    """t +0x31C8 (its BallState +0x31B8 +0x10, the size difference ToySprite3D::AlignToPoints
    0x00569AA0 writes as the toy stretches): its ballz' next BallState scale_xyz[2]; 0 for a sprite
    without ballz."""
    body = t.get('ballz') if isinstance(t, dict) else None
    if body is None or body.vm is None:
        return 0
    return body.vm.nbs['scale_xyz'][2]


class Pet2Mixin:
    """PetSprite members of the tug of war."""

    def user_tug_sprite1(self, sp):
        """PetSprite::UserTugSprite1 0x0048FF90 (vslot 0x708): +0x4B20 (XTSmartPtr +0x4B14) = sp,
        ResetStack(0, 5), NewState(0x3D).  Only caller: PlanTugOnSprite 2.0.  No draws."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_USER_TUG_TOY_TUGGING)

    def end_user_tug_toy_tugging(self):
        """PetSprite::EndUserTugToyTugging 0x0051A250 (vslot 0x60C; only from state 0x3D): +0x4B98
        clear -> DetachSprites(-1, 0x29A); the force feedback level (g_ShlGlobals+0x2CC +0x1C) ==
        0.3 -> SetLevel(1.0) 0x004CB9F0, Stop 0x004CBB10; the toy (+0x4AA0) set: its +0x3CA8 = NULL,
        +0x3CAC = (own +0x330C == it) ? 1 : 0, ShowOrHideBall(its ballz, 0xD, true); the Fudgers
        +0x578 / +0x630 / +0x6E8 Reset.  No draws.  PORT: the device level is not kept: the
        level-0.3 test is taken as true (state 0x3D's enter set it)."""
        if not self.f4B98:
            self.detach_sprites(-1, DETACH_ALL)
        self.force_feedback(1.0)
        self.force_feedback('stop')
        t = getattr(self, 'f4AA0', None)
        if t is not None:
            v = _toy_vars(t)
            v['s3CA8'] = 0
            v['s3CAC'] = 1 if self.f330C is t else 0
            _show_or_hide_ball(self, t, 0xD, True)
        for f in (0x578, 0x630, 0x6E8):
            self.ev('fudger.reset', f)

    def push_dog_layered_action(self, a, rep, layer):
        """PetSprite::PushDogLayeredAction 0x0051A670 (vslot 0x8CC)(action, repeat, layer): a dog
        (GetAdjValue(1) == 1) -> PushLayeredAction(action, -1, repeat, layer, -1) (vslot 0xB8, the
        raw action); a cat nothing.  No draws."""
        if self.get_adj_value(1) == 1:
            self.vm.push_layered_action(a, -1, rep, layer, -1)

    def find_tug_toy(self):
        """PetSprite::FindTugToy 0x00511930 (vslot 0x878): GenericFindToyMatch(AdjMatch(adj 2 ==
        0x23), false) (vslot 0x838: its percentChance(50) and pick draws), NULL ->
        GenericFindToyMatch(AdjMatch(adj 2 == 0x1D), false).  (Replaces goalfilters' None.)"""
        import goalfilters as GF
        sp = self.generic_find_toy_match(GF._adj_match((2, 0, ADJ_TUG)), False)
        if sp is None:
            sp = self.generic_find_toy_match(GF._adj_match((2, 0, ADJ_TUG2)), False)
        return sp


    def infect_others(self, flag):
        """PetSprite::InfectOthers 0x00514670 (vslot 0x5F4)(bool): o = GetOtherSuitablePet(-1)
        (vslot 0x428); none -> return.  The draw rects of this pet and o (GetSpriteDrawRect1)
        overlap (A.L < B.R, A.T < B.B, A.R > B.L, A.B > B.T): (flag and percentChance(20)) or
        percentChance(1) [draws: the 20 only with flag, the 1 when that fails] -> o's biorhythm 3
        Increment(flag ? 5 : 1) (PetzInfo+0x9B0 [3] vslot 0x14); the same again (fresh draws) for
        biorhythm 5.  Callers: HandleBiorhythms (trait 0xB == 100, the Alley Cat: flag 1) and the
        locomotion gait's sneeze / cough (biorhythms 5 / 3 >= 50: flag 0).  (Replaces the
        petsensors event.)"""
        import petsensors as PS
        o = self.get_other_suitable_pet()
        if o is None:
            return
        a = self.get_sprite_draw_rect1(self.sprite)
        r = self.get_sprite_draw_rect1(o)
        if not (a[0] < r[2] and a[1] < r[3] and a[2] > r[0] and a[3] > r[1]):
            return
        ob = PS.brain_of(o)
        n = 5 if flag else 1
        for k in (3, 5):
            if (flag and self.percent_chance(0x14)) or self.percent_chance(1):
                if ob is not None:
                    ob.bio[k].increment(n)
                else:
                    self.ev('sprite.bioIncrement', o, k, n)


OVERRIDES = ('find_tug_toy', 'infect_others')


# --------------------------------------------------------------------------------------------
# the goal

def goal_tug_on_sprite_execute(b, g):
    """GoalTugOnSprite::Execute 0x004EE140 (goal 0x68; sp1 the toy, sp2 the cursor or a dog):
    +0x139 = 1.  Status 0: h = GetSpriteHoldingSprite1(sp1) (vslot 0x340); IsSpriteInStrong-
    Container1(sp1) (0x360) -> status 5; mode (+0x3C): IsSpriteInContainer1(sp1) (0x35C) -> 0;
    h NULL -> 1 and a28 = 1; h == this -> 2, a28 = 1; else a28 = 0, 2.  Mode 0 -> plan 0x61;
    1 -> plan 0x41, plan a28 = 1, a2c = 0; 2 -> +0x138 = 1, plan 0x6B.  Status 3: mode < 2 -> the
    active goal's status 0, UpdateGoals (GM vslot 0x14); else status 5.  Status 4: h (again) the
    cursor -> the same; else status 5.  No draws."""
    g.f139 = 1
    gm = b.gm
    if g.status == 0:
        h = b.get_sprite_holding_sprite1(g.sp1)
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        elif h is None:
            g.f3C = 1
            g.a28 = 1
        elif h is b.sprite:
            g.f3C = 2
            g.a28 = 1
        else:
            g.a28 = 0
            g.f3C = 2
        if g.f3C == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif g.f3C == 1:
            g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 1
            g.pt.a2c = 0
        elif g.f3C == 2:
            g.f138 = 1
            g.pt.plan = PLAN_TUG_ON_SPRITE
    elif g.status == 3:
        if g.f3C < 2:
            gm.active_goal_token().status = 0
            gm.update_goals()
            return
        g.status = 5
    elif g.status == 4:
        if b.get_sprite_holding_sprite1(g.sp1) is b.cursor_sprite:
            gm.active_goal_token().status = 0
            gm.update_goals()
            return
        g.status = 5


# --------------------------------------------------------------------------------------------
# the plan

def plan_tug_on_sprite(b, pt):
    """PlanTugOnSprite::Execute 0x0050A2E0 (plan 0x6B; sp1 the toy, sp2 the cursor or a pet).
    Status 0: status 1, +0x58 = 0; IsThisAPet(sp2) (vslot 0x270) -> SetupGoToStep(0x2C), return.
      0.0 ResetLocomoteVariables0 (vslot 0x72C), +0x3D64 = -0x40, +0x3D6C = +0x3D68 = 0x40, byte
          +0x3D74 = crand(100) < 50 [draw], LocomoteToSprite1(sp1) (vslot 0x6A4).
      1.0 WaitAndWatchSprite3(sp1, 0xDE, 0) (vslot 0x70C), EyesMean (0x3CC).
      1.1 not IsSpriteBeingHeldByCursor1(sp1) (0x334) -> PlanFailure; IsLocomotionTargetReached(sp1)
          (0x524) != 1 -> SetupGoToStep(0); sp1 GetToyDistFromPetMouth(this) (its vslot 0x308) <
          0x14 -> SetupGoToStep(8).
      1.2 SetupGoToStep(4).
      2.0 +0x4C = 0, UserTugSprite1(sp1) (vslot 0x708).
      3.0 / 14.0 the reward (vslot 0x8A4(active goal sp1, Empty, 1, 0)) and PlanSuccess.
      11.0 GetAffinity(sp2) (its GUID +0x39B8) descriptor[0] == 0 -> EyesMean; ResetLocomote-
          Variables0, +0x3D75 = 0, +0x3D60 = 2 * +0x3E08, LocomoteToSprite1(sp2).
      12.0 r = GetSpriteDrawRect1(this); t = playpen R (g_ShlGlobals+0x2B4) - r.R >= +0x3E08 ?
          -0x40 : 0x40; |t - GetSpriteRotation1(this)| < 0x19 -> SetupGoToStep(0x34);
          BounceToRotation1(t) (vslot 0x648); the plan unchanged -> LookAtSprite1(sp2) (0x6AC),
          +0x303C = 4.
      12.3 step ticks (+0x40) > 10 -> PlanFailure; else SetupGoToStep(0x30).
      13.0 sp2 PushEvent(0x21, Empty, this) (its vslot 0x77C), WaitAndWatchSprite3(sp2, 0x10A, 0).
      13.1 +0x58 > 5 -> PlanFailure.   13.2 +0x58 += 1, SetupGoToStep(0x34).
    Tail (the plan unchanged): phase 1 and IsSpriteInContainer1(sp1) -> PlanFailure; 2 -> status
    5 + UpdatePlan; 3 -> PlanFailure.  rand(): 0.0 only."""
    gm = b.gm
    before = pt.plan
    sp1, sp2 = pt.sp1, pt.sp2
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
        if b.is_this_a_pet(sp2):
            gm.setup_go_to_step(pt, 0x2C)
            return
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D64 = -0x40
        b.f3D6C = 0x40
        b.f3D68 = 0x40
        b.f3D74 = 1 if crand(b.rng, 100) < 0x32 else 0
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        b.wait_and_watch_sprite3(sp1, UA_WATCH_TOY, 0)
        b.eyes_mean()
    elif s == 5:
        if not b.is_sprite_being_held_by_cursor1(sp1):
            gm.plan_failure()
            return
        if not b.is_locomotion_target_reached(sp1):
            gm.setup_go_to_step(pt, 0)
            return
        import goalinfant as GI
        if GI._toy_dist_from_pet_mouth(b, sp1) < 0x14:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 6:
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        pt.goto = 0
        b.user_tug_sprite1(sp1)
    elif s in (0xC, 0x38):
        _reward_and_succeed(b)
        return
    elif s == 0x2C:
        _ok, d = b.get_affinity(sp2)
        if d[0] == 0:
            b.eyes_mean()
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = b.f3E08 * 2
        b.locomote_to_sprite1(pt.p2)
    elif s == 0x30:
        r = b.get_sprite_draw_rect1(b.sprite)
        t = -0x40 if b.pet.run.playpen[2] - r[2] >= b.f3E08 else 0x40
        if abs(t - b.get_sprite_rotation1(b.sprite)) < 0x19:
            gm.setup_go_to_step(pt, 0x34)
            return
        b.bounce_to_rotation1(t)
        if before != pt.plan:
            return
        b.look_at_sprite1(sp2)
        b.vm.head_track_acuteness = 4                           # +0x303C
    elif s == 0x33:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0x30)
        return
    elif s == 0x34:
        b.push_event_to(sp2, EV_TUG_PUSH, EMPTY, b.sprite)
        b.wait_and_watch_sprite3(sp2, UA_WATCH_PET, 0)
    elif s == 0x35:
        if pt.f58 > 5:
            gm.plan_failure()
            return
    elif s == 0x36:
        pt.f58 += 1
        gm.setup_go_to_step(pt, 0x34)
        return
    if before != pt.plan:
        return
    ph = pt.step & 3
    if ph == 1:
        if b.is_sprite_in_container1(sp1):
            gm.plan_failure()
    elif ph == 2:
        pt.status = 5
        gm.update_plan(pt)
    elif ph == 3:
        gm.plan_failure()


# --------------------------------------------------------------------------------------------
# the state

def _tug_won(b, ua):
    """+0x4B7C = 1, ResetStack(2, 5), SupressNextAutoTransition (vslot 0xBC), PushUAction(ua)."""
    b.f4B7C = 1
    b.reset_stack(2, 5)
    b.supress_next_auto_transition()
    b.push_uaction(ua)


def state_user_tug_toy_tugging(b, enter, exit_):
    """StateUserTugToyTugging::Execute 0x00519960 (state 0x3D; the toy +0x4B20).
    Enter: +0x4B7C = 0, +0x4B98 = 0; +0x4AA0 (XTSmartPtr +0x4A94) = +0x4B20 (T); T +0x3CA8 = this,
    T +0x3CAC = 3; SetControlSprite(T, shift -1, stack 0, MapFromUBall(3), free 0xD) (vslot 0xFC);
    ShowOrHideBall(T's ballz, 0xD, false); LookAtSprite1(the cursor); +0x4B78 = 0; the force
    feedback level != 0.3 -> SetLevel(0.3); EyesMean; ResetLayeredAction(0) (0xB4);
    PushLayeredUAction(0x209, 1, 0) (0x8C4); +0x4B34 = 0xCD, PushUAction(0xCD).  Then the tick.
    Exit: EndUserTugToyTugging (vslot 0x60C).
    Tick: P = T's hand ball (GetBallOffset of T +0x3C74), M = own GetBallPoint(MapFromUBall(3))
    (vslot 0xF8), C = the cursor's GetDrawPoint (vslot 0x34); d = round|M - C| - round|M - P|;
    s = T +0x31C8.  +0x4B7C clear: crand(100) < 5 [draw A] and GetLayeredFramesRemaining(2) == 0
    (vslot 0x94) -> PushDogLayeredAction(0x2D3, 1, 2); crand(100) < 10 [draw B] -> pet sound
    0x26 (vslot 0x81C); T not held by the cursor (vslot 0x334): AttachSprite(T, MapFromUBall(3),
    1, -1, +0x4B20, 1, 0) (vslot 0x398), +0x4B98 = 1, T +0x3CAC = 1; +0x4B34 == 0xCE, or 0xCD and
    crand(100) < 50 [draw C, only then] -> won (+0x4B7C = 1, ResetStack(2, 5), Supress, UAction
    0xD5) and on; else SetPlanStepStatus(3), return.  Then d > 0x32 or s > 0x1E: +0x4B34 == 0xD3,
    or 0xCB and crand(100) < 50 [draw D, only then] -> +0x4B7C = 1, ResetStack(2, 5), Supress,
    UAction 0xD1, EndUserTugToyTugging, and on; else ResetLayeredAction(0), PushLayeredUAction(0x209,
    1, 0), SetPlanStepStatus(3), return.  PopScript (vslot 0x484): popped, or not a script end ->
    return.  +0x4B7C -> SetPlanStepStatus(3), return.  d < 0 and s == 0: +0x4B34 = 0xCD +
    (+0x4B34 == 0xCD); else d <= 0x14 and s <= 0: 0xCE -> 0xCD, 0xD3 -> 0xCB; else +0x4B34 == 0xCB
    -> 0xD3, Fudger +0x1E0 SetAimRate(100), PushScriptElements(targetSprite, the cursor's id
    +0x3698, +0x3E08, +0x3E0C, 3, END); else 0xCB.  PushUAction(+0x4B34); 0xD3 ->
    PushScriptElements(targetSprite, 0, 0, 0, 0, END); PopScript.
    rand(): A, B (every tick with +0x4B7C clear), C, D as above; PopScript's."""
    cursor = b.cursor_sprite
    if enter:
        b.f4B7C = 0
        b.f4B98 = 0
        t = b.f4B20
        b.f4AA0 = t
        v = _toy_vars(t)
        v['s3CA8'] = b.sprite
        v['s3CAC'] = 3
        b._hold(t, b.map_from_uball(3), -1, 0, 0xD)
        _show_or_hide_ball(b, t, 0xD, False)
        b.look_at_sprite1(cursor)
        b.f4B78 = 0
        b.force_feedback(FF_TUGGING_LEVEL)                      # 0x004CB9F0(&0.3f)
        b.eyes_mean()
        b.vm.reset_layered_action(0)
        b.push_layered_uaction(UA_LAYERED_TUG, 1, 0)
        b.f4B34 = TUG_CD
        b.push_uaction(TUG_CD)
    if exit_:
        b.end_user_tug_toy_tugging()
        return
    t = b.f4AA0
    px, py = _toy_hand_point(b, t)
    mx, my = b.get_ball_point(b.sprite, b.map_from_uball(3))
    cx, cy = b.draw_point(cursor)
    d = round_dist(mx - cx, my - cy) - round_dist(mx - px, my - py)
    s = _toy_stretch(t)
    rng = b.rng
    if not b.f4B7C:
        if crand(rng, 100) < 5 and b.vm.layered_frames_remaining(2) == 0:
            b.push_dog_layered_action(UA_DOG_GROWL_LAYER, 1, 2)
        if crand(rng, 100) < 0xA:
            b.map_and_play_pet_sound(0x26)
        if not b.is_sprite_being_held_by_cursor1(t):
            b.attach_sprite(t, b.map_from_uball(3), 1, -1, b.f4B20, 1, 0)
            b.f4B98 = 1
            _toy_vars(t)['s3CAC'] = 1
            if b.f4B34 == TUG_CE or (b.f4B34 == TUG_CD and crand(rng, 100) < 0x32):
                _tug_won(b, TUG_WON)
            else:
                b.set_plan_step_status(3)
                return
        if d > 0x32 or s > 0x1E:
            if b.f4B34 == TUG_D3 or (b.f4B34 == TUG_CB and crand(rng, 100) < 0x32):
                _tug_won(b, TUG_LOST)
                b.end_user_tug_toy_tugging()
            else:
                b.vm.reset_layered_action(0)
                b.push_layered_uaction(UA_LAYERED_TUG, 1, 0)
                b.set_plan_step_status(3)
                return
    popped, flags = b.pop_script()
    if popped or not flags & 1:
        return
    if b.f4B7C:
        b.set_plan_step_status(3)
        return
    if d < 0 and s == 0:
        b.f4B34 = TUG_CD + (1 if b.f4B34 == TUG_CD else 0)
    elif d <= 0x14 and s <= 0:
        if b.f4B34 == TUG_CE:
            b.f4B34 = TUG_CD
        elif b.f4B34 == TUG_D3:
            b.f4B34 = TUG_CB
    elif b.f4B34 == TUG_CB:
        b.f4B34 = TUG_D3
        b.ev('fudger.setAimRate', 0x1E0, 100)
        b.vm.push_script_elements(GE.V_TARGET_SPRITE, b.sprite_token(cursor), b.f3E08, b.f3E0C, 3, GE.END)
    else:
        b.f4B34 = TUG_CB
    b.push_uaction(b.f4B34)
    if b.f4B34 == TUG_D3:
        b.vm.push_script_elements(GE.V_TARGET_SPRITE, 0, 0, 0, 0, GE.END)
    b.pop_script()


# --------------------------------------------------------------------------------------------
# Jumping onto a wall / the ceiling (SlideOnWall's JumpToEdgeAndClimb2 -> StatePrepareForJump ->
# SetupForJump's state for edges 1, 2, 5)

def can_we_climb_in_this_direction(b, a):
    """PetSprite::CanWeClimbInThisDirection 0x004C1C50 (vslot 0x51C)(UAction): r = own GetDrawRect
    (vslot 0x28), h = +0x3E08 / 2 (C division), the playpen (g_ShlGlobals+0x2AC..+0x2B8): 0x1D0 ->
    r.T - T > h; 0x34D -> R - r.R > h; 0x34E -> r.L - L > h; 0x34F -> B - r.B > h; else false.
    No draws."""
    r = b.sprite_rect(b.sprite)
    h = GE.cdiv(b.f3E08, 2)
    L, T, R, B = b.screen()
    if a == 0x1D0:
        return r[1] - T > h
    if a == 0x34D:
        return R - r[2] > h
    if a == 0x34E:
        return r[0] - L > h
    if a == 0x34F:
        return B - r[3] > h
    return False


def _bio0(b):
    """PetzInfo+0x9B0 (the XBrain array) [0] vslot 0xC: biorhythm 0, inlined."""
    return b.get_pet_biorhythm2(0)


def _to_neutral(b):
    """+0x4B7C = 1, PushTransitionToNeutralPos(MapFromUNeutral(1)) (vslot 0x8B0, 0x0045AEE0)."""
    b.f4B7C = 1
    b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(1))


def state_jump_to_edge(b, enter, exit_):
    """StateJumpToEdge::Execute 0x004BEB60 (state 0x2C; edge +0x495C 1, 2 or 5).
    Enter: +0x4B7C = 0; b6 = MapFromUBall(6); (ballPt, loc, dir, delta) = GetOrientationInfo(b6,
    +0x4AF0) (vslot 0x3D8); a cat (GetAdjValue(1) == 0) -> PushCatAction(0x12E);
    PushScriptElements(alignFudgeBallToPtSetup, 0, +0x3CD4, END); edge != 5 -> PushScriptElements(
    alignBallToPtSetup, b6, loc, END); a cat -> PushCatAction(0x3A8), a dog -> PushDogAction(0xC4);
    PetGetsTiredAndHungry(2, 1) (vslot 0x8D8: its draws); +0x4B88..+0x4B94 = the playpen.
    Exit: nothing.  Tick (also on enter): +0x4B7C clear, the playpen changed and edge != 1 ->
    MapAndPlayPetSound(0x20), +0x4B7C = 1, ResetStack(0, 5), SetPlanStepStatus(4), return.
    PopScript; not popped and a script end -> NewState(0x2D).  No draws of its own."""
    if enter:
        b.f4B7C = 0
        b6 = b.map_from_uball(6)
        _bp, loc, _dir, _delta = b.get_orientation_info(b6, b.f4AF0)
        cat = b.get_adj_value(1) == 0
        if cat:
            b.push_cat_action(0x12E)
        b.vm.push_script_elements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4, GE.END)
        if b.f495C != 5:
            b.vm.push_script_elements(V_ALIGN_BALL_TO_PT_SETUP, b6, loc[0], loc[1], GE.END)
        if b.get_adj_value(1) == 0:
            b.push_cat_action(0x3A8)
        else:
            b.push_dog_action(0xC4)
        b.pet_gets_tired_and_hungry(2, 1)
        b.f4B88 = list(b.screen())                              # +0x4B88..+0x4B94
    if exit_:
        return
    if not b.f4B7C:
        if tuple(b.screen()) != tuple(b.f4B88) and b.f495C != 1:
            b.map_and_play_pet_sound(0x20)
            b.f4B7C = 1
            b.reset_stack(0, 5)
            b.set_plan_step_status(4)
            return
    popped, flags = b.pop_script()
    if not popped and flags & 1:
        b.new_state(ST_CRAWL_UP_EDGE)


def state_crawl_up_edge(b, enter, exit_):
    """StateCrawlUpEdge::Execute 0x004BEE30 (state 0x2D).
    Enter: +0x3EA4 = 1, +0x4B7C = 0; a cat: +0x4958 = crand(100) [draw] < bio 0 ? 0x1D0 : 0x12F;
    a dog: 0xC3; PetGetsTiredAndHungry(2, 1).  Exit: StopAnySocialDiversion (vslot 0x5E4).
    Tick: PopScript (popped or not a script end -> return); +0x4B7C -> SetPlanStepStatus(3).
    A cat: loc = GetSpriteLocation1(self); +0x3E0C < loc.y - playpen T < 3 * +0x3E0C and edge
    (+0x495C) != 5 -> NewState(0x2E), return.  ceil = MatchAttitude(DataValue(100, 1), 5) and
    edge == 5:
      ceil: LookForward (vslot 0x3B0); +0x4B78 == 0 or not CanWeClimbInThisDirection(+0x4958):
        PushCatAction(0x1EA), +0x4B78 = rand2(2, 8) [draw], +0x4BA0 += 1; +0x4BA0 > 3 and
        crand(100) < 25 [draw, only then] -> to neutral (+0x4B7C = 1, PushTransitionToNeutralPos(
        MapFromUNeutral(1))); else the first of 0x1D0 (crand < 20), 0x34F (< 25), 0x34E (< 50) that
        CanWeClimb and is not +0x4958 (each draw only when those hold) -> +0x4958; else +0x4958 =
        +0x4958 == 0x34D ? PickFrom3(0x1D0, 0x34F, 0x34E) [draw] : 0x34D.  Then +0x4B7C clear ->
        PushCatAction(+0x4958), +0x4B78 -= 1.
      else: crand(100) < 20 [draw] -> PushCatAction(0x18A), else LookForward; crand(100) < 90
        [draw] and GetSpriteScreenArea(self) != 3: n = rand2(1, 4) [draw]; crand(100) < 25 [draw]:
        crand(100) < (100 - bio 0) / 2 [draw] -> 0x1EA and n = 1; else crand(100) < 25 [draw] ->
        0x1EB; else crand(100) [draw] < bio 0 ? 0x1D0 : 0x12F; else crand(100) < 25 [draw] ->
        PickFrom3(0x34D, 0x34E, 0x34F) [draw]; then PushCatAction(+0x4958) n times.  Otherwise to
        neutral.
    A dog: PushDogAction(+0x4958), +0x4B7C = crand(100) < 50 [draw].
    Then PopScript."""
    rng = b.rng
    if enter:
        b.f3EA4 = 1
        b.f4B7C = 0
        if b.get_adj_value(1) == 0:
            v = _bio0(b)
            b.f4958 = 0x12F if crand(rng, 100) >= v else 0x1D0
        else:
            b.f4958 = 0xC3
        b.pet_gets_tired_and_hungry(2, 1)
    if exit_:
        b.stop_any_social_diversion()
        return
    popped, flags = b.pop_script()
    if popped or not flags & 1:
        return
    if b.f4B7C:
        b.set_plan_step_status(3)
        return
    if b.get_adj_value(1) != 0:
        b.push_dog_action(b.f4958)
        b.f4B7C = 1 if crand(rng, 100) < 0x32 else 0
        b.pop_script()
        return
    _lx, ly = b.get_sprite_location1(b.sprite)
    d = ly - b.screen()[1]
    if b.f3E0C < d < 3 * b.f3E0C and b.f495C != 5:
        b.new_state(ST_CRAWL_ALONG_CEILING)
        return
    import goalfilters as GF
    ceil = bool(b.match_attitude(GF.DataValue(100, 1), 5)) and b.f495C == 5
    if ceil:
        b.look_forward()
        if b.f4B78 == 0 or not can_we_climb_in_this_direction(b, b.f4958):
            b.push_cat_action(0x1EA)
            b.f4B78 = b.rand2(2, 8)
            b.f4BA0 += 1
            if b.f4BA0 > 3 and crand(rng, 100) < 0x19:
                _to_neutral(b)
            elif can_we_climb_in_this_direction(b, 0x1D0) and b.f4958 != 0x1D0 and crand(rng, 100) < 0x14:
                b.f4958 = 0x1D0
            elif can_we_climb_in_this_direction(b, 0x34F) and b.f4958 != 0x34F and crand(rng, 100) < 0x19:
                b.f4958 = 0x34F
            elif can_we_climb_in_this_direction(b, 0x34E) and b.f4958 != 0x34E and crand(rng, 100) < 0x32:
                b.f4958 = 0x34E
            elif b.f4958 == 0x34D:
                b.f4958 = LO.pick_from3(b, 0x1D0, 0x34F, 0x34E)
            else:
                b.f4958 = 0x34D
        if not b.f4B7C:
            b.push_cat_action(b.f4958)
            b.f4B78 -= 1
    else:
        if crand(rng, 100) < 0x14:
            b.push_cat_action(0x18A)
        else:
            b.look_forward()
        if crand(rng, 100) < 0x5A and b.get_sprite_screen_area(b.sprite) != 3:
            n = b.rand2(1, 4)
            if crand(rng, 100) < 0x19:
                v = GE.cdiv(100 - _bio0(b), 2)
                if crand(rng, 100) < v:
                    b.f4958 = 0x1EA
                    n = 1
                elif crand(rng, 100) < 0x19:
                    b.f4958 = 0x1EB
                else:
                    v = _bio0(b)
                    b.f4958 = 0x12F if crand(rng, 100) >= v else 0x1D0
            elif crand(rng, 100) < 0x19:
                b.f4958 = LO.pick_from3(b, 0x34D, 0x34E, 0x34F)
            for _ in range(n):
                b.push_cat_action(b.f4958)
        else:
            _to_neutral(b)
    b.pop_script()


def state_crawl_along_ceiling(b, enter, exit_):
    """StateCrawlAlongCeiling::Execute 0x004BF420 (state 0x2E; a cat).
    Enter: +0x4B78 = 0, +0x3EA4 = 1, +0x4B7C = 0; loc = GetSpriteLocation1(self); x = loc.x >
    playpen L + (R - L) / 2 ? R - +0x3E08 * 1.5 : +0x3E08 * 1.5 + L (k_d1_5, rounded);
    PushScriptElements(alignBallToPtSetup, MapFromUBall(6), x, playpen T, END);
    PetGetsTiredAndHungry(2, 1).  Exit: StopAnySocialDiversion.
    Tick: PopScript (popped or not a script end -> return); +0x4B7C -> SetPlanStepStatus(3).
    crand(100) < 25 [draw] -> PushCatAction(0x18A), else LookForward; crand(100) < 80 [draw] or
    +0x4B78 == 0, and L < loc.x < R: +0x4B78 += 1; it was > 3 and crand(100) < bio 0 [draw, only
    then] -> PushCatAction(0x1BD); else crand(100) < 20 [draw] and edge (+0x495C) == 1 ->
    PushCatAction(0x28D); else PushCatAction(0x1D3).  Otherwise +0x4B7C = 1,
    PushTransitionToNeutralPos(MapFromUNeutral(1)), crand(100) < 50 [draw] -> PushCatAction(0xD2).
    Then PopScript."""
    rng = b.rng
    if enter:
        b.f4B78 = 0
        b.f3EA4 = 1
        b.f4B7C = 0
        L, T, R, _B = b.screen()
        lx, _ly = b.get_sprite_location1(b.sprite)
        if lx > L + GE.cdiv(R - L, 2):
            x = float(R) - b.f3E08 * 1.5
        else:
            x = b.f3E08 * 1.5 + L
        b.vm.push_script_elements(V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(6), round_half_away(x), T, GE.END)
        b.pet_gets_tired_and_hungry(2, 1)
    if exit_:
        b.stop_any_social_diversion()
        return
    popped, flags = b.pop_script()
    if popped or not flags & 1:
        return
    if b.f4B7C:
        b.set_plan_step_status(3)
        return
    if crand(rng, 100) < 0x19:
        b.push_cat_action(0x18A)
    else:
        b.look_forward()
    go = crand(rng, 100) < 0x50 or b.f4B78 == 0
    if go:
        L, _T, R, _B = b.screen()
        lx, _ly = b.get_sprite_location1(b.sprite)
        go = L < lx < R
    if go:
        old = b.f4B78
        b.f4B78 = old + 1
        if old > 3 and crand(rng, 100) < _bio0(b):
            b.push_cat_action(0x1BD)
        elif crand(rng, 100) < 0x14 and b.f495C == 1:
            b.push_cat_action(0x28D)
        else:
            b.push_cat_action(0x1D3)
    else:
        _to_neutral(b)
        if crand(rng, 100) < 0x32:
            b.push_cat_action(0xD2)
    b.pop_script()


STATES = {ST_USER_TUG_TOY_TUGGING: state_user_tug_toy_tugging, ST_JUMP_TO_EDGE: state_jump_to_edge,
          ST_CRAWL_UP_EDGE: state_crawl_up_edge, ST_CRAWL_ALONG_CEILING: state_crawl_along_ceiling}
PLANS = {PLAN_TUG_ON_SPRITE: plan_tug_on_sprite}
GOAL_EXECUTES = {GOAL_TUG_ON_SPRITE: goal_tug_on_sprite_execute}


def merge_into(PB):
    """goalinfant.merge_into(PB) unless already done, then this module's mixin (it fills what Brain
    lacks; OVERRIDES replace) and dicts."""
    import goalinfant
    if not all(k in PB.GOAL_EXECUTES for k in goalinfant.GOAL_EXECUTES):
        goalinfant.merge_into(PB)
    for k, v in vars(Pet2Mixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test: the fixtures of tools/fixtures_pet2.py run as Oberon sessions

def run_fixture(c, frames=None):
    """-> (the Oberon, per-frame [(pet id, state, goal, plan)], the brain events) of fixture c, run as
    tools/gen_sceneanim_fixtures.py does (with the drawing: the line fuzz draws from the stream)."""
    import oberon as OB
    import shell as SH
    import petbrain as PB
    merge_into(PB)
    adopted = [dict(e) for e in c.get('adopted', [])]
    mk = OB.make_lnz_pet(adopted[0]['lnz']) if adopted else None
    reg = SH.Registry({'Want Banner Help': 0, **c.get('registry', {})})   # as the generator: no tips bar
    import mice as MI
    store0 = None
    if c.get('store'):
        import fixtures_born as FB
        store0 = FB.store(c)
    ob = OB.Oberon(c.get('seed', 1), reg, adopted, stage='dirty', make_pet=mk, now=c.get('now', 0),
                   store=dict(store0) if store0 else None, reseed=c.get('reseed', MI.SAME_STREAM))
    if c.get('knows_toys'):
        ob.let_pets_know_toys()
    mouse = {int(k): v for k, v in c.get('mouse', {}).items()}
    import gen_sceneanim_fixtures as G                   # its test setup too, or the pets have another stream
    follow = G.Follow(c.get('follow', ()))
    again = any(t in 'session: ' + c.get('name', '') for t in G.PLAYPEN_AGAIN)
    trace = []
    evs = []
    for f in range(frames or c.get('frames', 100)):
        if again and f == 2:
            ob.shl.f348 = list(reg.get('Pets in Playpen', [0, 0]))
        for op in mouse.get(f, []) + follow.ops(ob, f):
            getattr(ob.run, op[0])(*op[1:])
        n = len(ob.events)
        ob.timer_frame() if c.get('timer') else ob.step()
        evs += [(f,) + tuple(e[2:]) for e in ob.events[n:]]
        row = []
        for b in ob.all_pets():
            g = b.gm.active_goal_token() if hasattr(b, 'gm') else None
            row.append((b.pet.s['id'], b.sm.cur, g.goal if g is not None else None,
                        g.pt.plan if g is not None else None, getattr(b, 'f4B34', None)))
        trace.append(row)
    return ob, trace, evs


EDGE_CASES = {
    # name: (lnz, scene, SlideOnWall a28 (the wall: 1 top, 3 left, 4 right, else the nearest),
    #        the states the climb must reach)
    'edge-top-cat': (GE.CALICO, 'Family_Room', 1, (ST_JUMP_TO_EDGE, ST_CRAWL_UP_EDGE)),
    'edge-left-cat': (GE.CALICO, 'Back_Yard', 3, (ST_JUMP_TO_EDGE, ST_CRAWL_UP_EDGE)),
    'edge-right-dog': (GE.BULLDOG, 'Kitchen', 4, (ST_JUMP_TO_EDGE, ST_CRAWL_UP_EDGE)),
}
# the dog's seeds 2..5, 7: the turn to the wall (SlideOnWall 1.0, StateBounceToRotation 0x17) ends
# the plan before the jump
EDGE_SEEDS = {'edge-right-dog': (1, 6)}


def edge_selftest(name, seed=1, ticks=1500, verbose=True):
    """One pet; a stand-in goal (Pause's id, its registry Execute replaced for the test) runs
    PlanTrickSlideOnWall (plan 0x69, a28 the wall, a30 1 as GoalTrainTricks' mode 4 sets it) until
    the plan ends: the states it passes through (0x2B PrepareForJump, 0x2C .. 0x2E)."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    import goalmanager as GM
    merge_into(PB)
    lnz, scene, wall, want = EDGE_CASES[name]
    run = SA.SceneRun(scene, None, seed)
    p = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = p.brain
    b.init_goalexec()
    b.know_run_toys()
    for _ in range(3):
        run.step()
    gid = 0x45

    def execute(bb, g):
        if g.status == 0:
            g.f138 = 1
            g.pt.plan = 0x69
            g.pt.a28, g.pt.a2c, g.pt.a30 = wall, -1, 1
        elif g.status in (3, 4):
            g.f3C = g.status
            g.status = 5
    entry = b.gm.registry.goal(gid)
    old = entry._execute
    entry._execute = execute
    try:
        b.gm.add_goal(GM.GoalToken(gid, 100, EMPTY, EMPTY, -1, -1, -1))
        states, unported, end = [], set(), None
        nrun = len(run.events)
        for t in range(ticks):
            run.step()
            for (_tk, _i, what, a) in run.events[nrun:]:
                if what == 'pet' and a and a[0] == 'brain' and a[1] in ('unported', 'state.unported', 'plan.unported'):
                    unported.add(tuple(a[1:3]))
            nrun = len(run.events)
            if not states or states[-1] != b.sm.cur:
                states.append(b.sm.cur)
            g = b.gm.goals[0]
            if os.environ.get('GP2_TRACE'):
                print('  t%d goal %X st%d plan %X step %d.%d state %X' % (
                    t, g.goal, g.status, g.pt.plan, g.pt.step // 4, g.pt.step % 4, b.sm.cur))
            if g.goal != gid:
                end = t
                break
    finally:
        entry._execute = old
    if verbose:
        print('== %s seed %d: states %s, ended %s, unported %s'
              % (name, seed, ' '.join('%X' % s for s in states), end, sorted(unported)))
    bad = [('state 0x%X not reached' % s) for s in want if s not in states]
    bad += [u for u in unported if u[0] == 'state.unported' and u[1] in STATES]
    return bad


def infect_selftest(tries=200):
    """InfectOthers(1) from an Alley Cat onto a Calico beside it, `tries` times: the Calico's
    biorhythms 3 / 5 only go up, by 5 (flag 1) each time; a far-off Calico is never touched."""
    import os
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    out = []
    for at, want in (((540, 600), True), ((60, 600), False)):
        run = SA.SceneRun('Family_Room', None, 1)
        p1 = run.add_pet(os.path.join(S.ROOT, 'res', 'Catz/Alley_Cat/LNZ/AC.lnz'), [], (500, 600), brain=True)
        p2 = run.add_pet(os.path.join(S.ROOT, 'res', GE.CALICO), [], at, brain=True)
        b1, b2 = p1.brain, p2.brain
        b1.init_goalexec()
        b1.know_run_toys()
        b2.init_goalexec()
        b2.know_run_toys()
        run.step()
        b2.bio[3].set_val(0)
        b2.bio[5].set_val(0)
        for _ in range(tries):
            b1.infect_others(1)
        v3, v5 = b2.bio[3].get_val(), b2.bio[5].get_val()
        if want and (v3 + v5 == 0 or v3 % 5 or v5 % 5):
            out.append('beside: biorhythms 3 / 5 %d %d' % (v3, v5))
        if not want and v3 + v5:
            out.append('far off: biorhythms 3 / 5 %d %d' % (v3, v5))
    return out


def main(argv):
    import fixtures_pet2 as FP
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for c in FP.FIXTURES:
        if names and not any(n in c['name'] for n in names):
            continue
        _ob, trace, _evs = run_fixture(c)
        exp = c.get('expect', {})
        seen_states = set()
        seen_goals = set()
        seen_ua = set()
        for row in trace:
            for (_pid, st, goal, _plan, ua) in row:
                seen_states.add(st)
                seen_goals.add(goal)
                if st == ST_USER_TUG_TOY_TUGGING:
                    seen_ua.add(ua)
        first = next((f for f, row in enumerate(trace) if any(r[1] == ST_USER_TUG_TOY_TUGGING for r in row)), None)
        print('== %s: TugOnSprite %s, state 0x3D from frame %s, +0x4B34 %s'
              % (c['name'], GOAL_TUG_ON_SPRITE in seen_goals, first, sorted('%X' % u for u in seen_ua if u)))
        bad = []
        for st in exp.get('states', ()):
            if st not in seen_states:
                bad.append('state 0x%X not reached' % st)
        for g in exp.get('goals', ()):
            if g not in seen_goals:
                bad.append('goal 0x%X not reached' % g)
        if bad:
            print('  !! %s' % bad)
            ok = False
    seeds = [int(a) for a in argv if a.isdigit()]
    for name in EDGE_CASES:
        if names and not any(n in name for n in names):
            continue
        for seed in seeds or EDGE_SEEDS.get(name, (1, 2)):
            bad = edge_selftest(name, seed)
            if bad:
                print('  !! %s seed %d: %s' % (name, seed, bad))
                ok = False
    if not names or any(n in 'infect' for n in names):
        bad = infect_selftest()
        print('== infect: %s' % (bad or 'ok'))
        ok = ok and not bad
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
