#!/usr/bin/env python3
"""Love (docs/reverse-engineering/notes/goallove.md): the courtship goals two pets reach once ModifyCourtshipStage
(tools/goalsocial.py) has made them lovers, mating and conception (the genetics in
tools/breeding.py; delivery, nesting and the newborns' goals are not ported yet).  Transcribed
from the disassembly of `Petz 4.exe`:

  courtship
  goals   4 GoalBattEyes::Execute 0x004D4C20, 0xD GoalChaseFlirt::Execute 0x004D78C0,
          0x10 GoalCircleTogether::Execute 0x004D88A0, 0x32 GoalLickNoses::Execute 0x004DFEB0,
          0x35 GoalLookAtLover::Execute 0x004E0200, 0x36 GoalLoveEyes::Execute 0x004E03F0,
          0x51 GoalRunAwayFlirt::Execute 0x004E6DF0
  plans   4 PlanBattEyes::Execute 0x004F10B0 (byte table 0x004F1510, dword table 0x004F14E0),
          0xE PlanChaseFlirt::Execute 0x004F3E50 (byte 0x004F4170, dword 0x004F4144),
          0x11 PlanCircleTogether::Execute 0x004F4AB0 (dword table 0x004F4E40),
          0x31 PlanLookAtLover::Execute 0x004FC2B0 (byte 0x004FC558, dword 0x004FC540),
          0x4C PlanRunAwayFlirt::Execute 0x005036D0 (byte 0x00503D8C, dword 0x00503D48)
  pet     GimmeSpace0 0x0048E9B0 (vslot 0x67C), EyesPleased 0x005307E0 (vslot 0x3D0)

The flirts come in pairs: the pet whose goal has a28 1 gives the other pet the matching goal
(its GoalManager vslot 0x10 AddGoal, with the active goal's priority): RunAwayFlirt gives
ChaseFlirt, LookAtLover gives LookAtLover, CircleTogether gives CircleTogether, BattEyes (a28 1
and a2c 1) gives BattEyes; each Goal::Execute flips a28 (or a2c) when the partner's active goal is
the same one with the same value, so that the two sides differ.  LoveEyes and LickNoses are
face-to-face Maltoscripts (StandardFaceToFaceGoalLogic, tools/goalface.py).

Same conventions as tools/goalrival.py; LoveMixin holds the PetSprite members.  Every rand() draw
is made in the original's order and documented where it is made.

Self-test: `python tools/goallove.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalrival as GRI  # noqa: E402
import petsensors as PS  # noqa: E402
from goalexec import crand, cdiv, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402
from locomote import pick_from2, pick_from3, norm_angle  # noqa: E402
import breeding as BR  # noqa: E402
import hart as HT  # noqa: E402

# PetState
ST_GIMME_SPACE = 0x0B               # StateGimmeSpace 0x004A6A00 (tools/pethand.py)
ST_CONCEIVE = 0x48                  # StateConceive 0x004C71E0
# PetPlanName
PLAN_BATT_EYES = 4
PLAN_CHASE_FLIRT = 0xE
PLAN_CIRCLE_TOGETHER = 0x11
PLAN_LOOK_AT_LOVER = 0x31
PLAN_MATE = 0x35
PLAN_POST_MATING = 0x44
PLAN_RUN_AWAY_FLIRT = 0x4C
# PetGoalName
GOAL_BATT_EYES = 4
GOAL_CHASE_FLIRT = 0xD
GOAL_CIRCLE_TOGETHER = 0x10
GOAL_LICK_NOSES = 0x32
GOAL_LOOK_AT_LOVER = 0x35
GOAL_LOVE_EYES = 0x36
GOAL_MATE = 0x39
GOAL_POST_MATING = 0x48
GOAL_RUN_AWAY_FLIRT = 0x51
# UActions
UA_FLIRT_LOOK = 0x1D6               # ChaseFlirt 1.0, LookAtLover 0.0, RunAwayFlirt 0.0 / 7.0 / 10.0
UA_FLIRT_BATT = 0x1D7               # BattEyes 2.0 / 3.0, ChaseFlirt 2.0, CircleTogether 1.0
UA_FLIRT_CHASE = 0x1FA              # ChaseFlirt 4.0
UA_FLIRT_COY = 0x1DC                # RunAwayFlirt 3.0
UA_FLIRT_WALK = 0x5E                # ChaseFlirt 3.0 PushUAction
UA_LOVE_EYES = (0x149, 0x14A)       # GoalLoveEyes: StandardFaceToFaceGoalLogic(g, 0x149, 0x14A, 0x14)
UA_LICK_NOSES = (0x135, 0x136)      # GoalLickNoses: StandardFaceToFaceGoalLogic(g, 0x135, 0x136, 0)
UA_MATE_WAIT = 0x1D8                # PlanMate 5.0 / 10.0 WaitAndWatchSprite3, 11.0 Conceive2
UA_MATE_MALTO = (0x14F, 0x150)      # PlanMate 3.0 PlayMaltoUAction4
UA_MATE_SNIFF = 0x185               # PlanMate 14.0 WaitAndWatchSprite3
UA_CONCEIVE_EXIT = 4                # StateConceive exit: PushUAction(4)
DETACH_ALL = 0x29A


def _brain(sp):
    return PS.brain_of(sp)


def _phase(pt):
    return GM.c_rem(pt.step, 4)


class LoveMixin:
    """PetSprite members of the courtship / mating / mothering chains."""

    def gimme_space0(self):
        """PetSprite::GimmeSpace0 0x0048E9B0 (vslot 0x67C): ResetStack(0, 5), NewState(0xB)
        (StateGimmeSpace, tools/pethand.py).  No draws."""
        self.reset_stack(0, 5)
        self.new_state(ST_GIMME_SPACE)

    def eyes_pleased(self):
        """CharacterSprite::EyesPleased 0x005307E0 (vslot 0x3D0): eyelid fudgers +0x6E8 / +0x630
        aim 0x41, +0x858 / +0x7A0 aim 0x14 (petfudge 'pleased')."""
        self.ev('eyes', 'pleased')

    def reset_stack_of(self, sp, kind, keep):
        """vslot 0x84 ResetStack(kind, keep) called on another pet sp."""
        o = _brain(sp) if sp is not self.sprite else self
        if o is not None:
            o.reset_stack(kind, keep)

    def add_goal_to(self, sp, tok):
        """sp's GoalManager (+0x3D54) vslot 0x10 AddGoal(tok)."""
        o = _brain(sp) if sp is not self.sprite else self
        if o is not None and getattr(o, 'gm', None) is not None:
            o.gm.add_goal(tok)

    def conceive2(self, ua, sp):
        """PetSprite::Conceive2 0x0048E700 (vslot 0x65C)(UAction ua, sp): +0x4B30 (XTSmartPtr
        +0x4B24) = sp, +0x4B34 = ua, ResetStack(0, 5), NewState(0x48) (StateConceive)."""
        self.f4B30 = sp
        self.f4B34 = ua
        self.reset_stack(0, 5)
        self.new_state(ST_CONCEIVE)


OVERRIDES = ('gimme_space0',)


# --------------------------------------------------------------------------------------------
# courtship: the goals

def _flip_if_partner(b, g, goal, field):
    """The Goal::Execute idiom: sp2's active goal (its GoalManager vslot 0xC) is `goal` and its
    `field` (a28 / a2c) equals this one's -> this one's = (its == 0)."""
    o = b.get_active_goal_of(g.sp2)
    if o is not None and o.goal == goal and getattr(o, field) == getattr(g, field):
        setattr(g, field, int(getattr(o, field) == 0))


def goal_batt_eyes_execute(b, g):
    """GoalBattEyes::Execute 0x004D4C20 (goal 4): +0x139 = 1.  Status 0: plan 4; sp2's active
    goal BattEyes with the same a2c -> a2c = (its a2c == 0); plan a28 / a2c / a30 = the goal's.
    Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_BATT_EYES
        _flip_if_partner(b, g, GOAL_BATT_EYES, 'a2c')
        g.pt.a28, g.pt.a2c, g.pt.a30 = g.a28, g.a2c, g.a30
    elif 2 < g.status < 5:
        g.status = 5


def goal_chase_flirt_execute(b, g):
    """GoalChaseFlirt::Execute 0x004D78C0 (goal 0xD): +0x139 = 1.  Status 0: +0x138 = 0, plan 0xE;
    sp2's active goal ChaseFlirt with the same a28 -> a28 = (its a28 == 0); plan a28 = a28.
    Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 0
        g.pt.plan = PLAN_CHASE_FLIRT
        _flip_if_partner(b, g, GOAL_CHASE_FLIRT, 'a28')
        g.pt.a28 = g.a28
    elif g.status in (3, 4):
        g.status = 5


def goal_run_away_flirt_execute(b, g):
    """GoalRunAwayFlirt::Execute 0x004E6DF0 (goal 0x51): +0x139 = 1.  Status 0: +0x138 = 1, plan
    0x4C; sp2's active goal RunAwayFlirt with the same a28 -> a28 = (its a28 == 0); plan a28 =
    a28.  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_RUN_AWAY_FLIRT
        _flip_if_partner(b, g, GOAL_RUN_AWAY_FLIRT, 'a28')
        g.pt.a28 = g.a28
    elif g.status in (3, 4):
        g.status = 5


def goal_look_at_lover_execute(b, g):
    """GoalLookAtLover::Execute 0x004E0200 (goal 0x35): +0x139 = 1; on every call: sp2's active
    goal LookAtLover with the same a28 -> a28 = (its a28 == 0), plan a28 = a28.  Status 0: +0x138
    = 1, plan 0x31.  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    _flip_if_partner(b, g, GOAL_LOOK_AT_LOVER, 'a28')
    g.pt.a28 = g.a28
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_LOOK_AT_LOVER
    elif 2 < g.status < 5:
        g.status = 5


def goal_circle_together_execute(b, g):
    """GoalCircleTogether::Execute 0x004D88A0 (goal 0x10): +0x139 = 1.  Status 0: EyesPleased
    (vslot 0x3D0); +0x138 = 0; plan a28 = a28; plan 0x11; plan a2c = a2c == -1 ? rand2(8, 12)
    [draw] : a2c (the step ticks / 14 to circle); plan a30 = a30; plan +0x58 = 0 (rounds).
    Status 3 / 4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        b.eyes_pleased()
        g.f138 = 0
        g.pt.a28 = g.a28
        g.pt.plan = PLAN_CIRCLE_TOGETHER
        g.pt.a2c = b.rand2(8, 0xC) if g.a2c == -1 else g.a2c
        g.pt.a30 = g.a30
        g.pt.f58 = 0
    elif 2 < g.status < 5:
        g.status = 5


def goal_love_eyes_execute(b, g):
    """GoalLoveEyes::Execute 0x004E03F0 (goal 0x36): +0x139 = 1; StandardFaceToFaceGoalLogic(g,
    0x149, 0x14A, 0x14) (vslot 0x800, tools/goalface.py)."""
    g.f139 = 1
    b.standard_face_to_face_goal_logic(g, UA_LOVE_EYES[0], UA_LOVE_EYES[1], 0x14)


def goal_lick_noses_execute(b, g):
    """GoalLickNoses::Execute 0x004DFEB0 (goal 0x32): +0x139 = 1; StandardFaceToFaceGoalLogic(g,
    0x135, 0x136, 0)."""
    g.f139 = 1
    b.standard_face_to_face_goal_logic(g, UA_LICK_NOSES[0], UA_LICK_NOSES[1], 0)


# --------------------------------------------------------------------------------------------
# courtship: the plans

def _give_partner(b, pt, goal, same_sp, a28, a2c, a30):
    """The flirt plans' status 0 (a28 1): sp2's GoalManager vslot 0x10 AddGoal(GoalToken(goal,
    this pet's active goal's priority, sp1, sp2 = this pet, a28, a2c, a30)); sp1 = this pet
    (`same_sp`) or g_EmptySprite (BattEyes)."""
    pr = b.gm.active_goal_token().priority
    b.add_goal_to(pt.sp2, GM.GoalToken(goal, pr, b.sprite if same_sp else EMPTY, b.sprite, a28, a2c, a30))


def _partner_goal(b, pt):
    return b.get_active_goal_of(pt.sp2)


def plan_batt_eyes(b, pt):
    """PlanBattEyes::Execute 0x004F10B0 (plan 4; byte table 0x004F1510).  Status 0: status 1; a28
    1 and a2c 1 -> sp2 AddGoal(BattEyes, prio, Empty, this, 1, 0, 0), step 0; a28 1, a2c != 1 ->
    step 0x18 (6.0); a28 != 1 -> step 0.
      0.0  ResetLocomoteVariables0 (vslot 0x72C); +0x3D6C = 0x20, +0x3D75 = 0, +0x3D74 = 0,
           +0x3D60 = 2 * +0x3E08, +0x3D84 = 5; LocomoteToSprite1(sp2) (vslot 0x6A4).
      1.0  GimmeSpace0 (vslot 0x67C).
      1.2  a28 1 and a2c 1 -> SetupGoToStep(0x14); else SetupGoToStep(8); return.
      2.0 / 3.0  LookAtSprite1(sp2) (vslot 0x6AC); PlayUAction4(0x1D7, 0, sp1, sp2, 1).
      4.0  a28 1 and a2c 1 -> sp2 ResetStack(0, 5); HandleRewarded + PlanSuccess; return.
      5.0  goto (+0x4C) = 0; WaitAndWatchSprite3(sp2, 0x1B, 1) (vslot 0x70C).
      5.1  sp2's active plan (+0x44) is this plan -> SetupGoToStep(8), return; step ticks / 14
           (+0x40) > 8 -> SetupGoToStep(0x10), return.
      6.0  goto = 0x18; WaitAndWatchSprite3(sp2, 0x1B, 1).
      6.1  sp2's active plan is this plan and its step (+0x78) >= 8 -> SetupGoToStep(8), return;
           +0x40 > 10 -> SetupGoToStep(0x10), return.
      6.2  SetupGoToStep(0x18); return.
    Tail (plan unchanged): phase 1, a28 1 and sp2's active plan not this plan -> sp2 ResetStack(0,
    5), PlanFailure; phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure.  No draws."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            if pt.a2c == 1:
                _give_partner(b, pt, GOAL_BATT_EYES, False, 1, 0, 0)
                pt.step = 0
            else:
                pt.step = 0x18
        else:
            pt.step = 0
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D75 = 0
        b.f3D74 = 0
        b.f3D60 = b.f3E08 * 2
        b.f3D84 = 5
        b.locomote_to_sprite1(pt.p2)
    elif s == 4:
        b.gimme_space0()
    elif s == 6:
        gm.setup_go_to_step(pt, 0x14 if (pt.a28 == 1 and pt.a2c == 1) else 8)
        return
    elif s in (8, 0xC):
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_BATT, 0, pt.sp1, sp2, True)
    elif s == 0x10:
        if pt.a28 == 1 and pt.a2c == 1:
            b.reset_stack_of(sp2, 0, 5)
        _reward_and_succeed(b)
        return
    elif s == 0x14:
        pt.goto = 0
        b.wait_and_watch_sprite3(sp2, 0x1B, 1)
    elif s == 0x15:
        o = _partner_goal(b, pt)
        if o is not None and o.pt.plan == pt.plan:
            gm.setup_go_to_step(pt, 8)
            return
        if pt.step_ticks14 > 8:
            gm.setup_go_to_step(pt, 0x10)
            return
    elif s == 0x18:
        pt.goto = 0x18
        b.wait_and_watch_sprite3(sp2, 0x1B, 1)
    elif s == 0x19:
        o = _partner_goal(b, pt)
        if o is not None and o.pt.plan == pt.plan and o.pt.step >= 8:
            gm.setup_go_to_step(pt, 8)
            return
        if pt.step_ticks14 > 10:
            gm.setup_go_to_step(pt, 0x10)
            return
    elif s == 0x1A:
        gm.setup_go_to_step(pt, 0x18)
        return
    if before != pt.plan:
        return
    if _phase(pt) == 1 and pt.a28 == 1:
        o = _partner_goal(b, pt)
        if o is None or o.pt.plan != pt.plan:
            b.reset_stack_of(sp2, 0, 5)
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_chase_flirt(b, pt):
    """PlanChaseFlirt::Execute 0x004F3E50 (plan 0xE; byte table 0x004F4170).  Status 0 -> 1.
      0.0  GimmeSpace0.
      1.0  LookAtSprite1(sp2); PlayUAction4(0x1D6, 0, sp1, sp2, 1).
      2.0  PlayUAction4(0x1D7, 0, sp1, sp2, 1).
      2.1  sp2's active goal RunAwayFlirt (0x51) at plan step (+0x78) >= 0x10 (4.0) ->
           ResetStack(1, 5), SetupGoToStep(0xC), return.
      2.2  SetupGoToStep(8); return.
      3.0  ResetLocomoteVariables0; +0x3DE8 (XTSmartPtr +0x3DDC) = sp2; +0x3D6C = 0x20, byte
           +0x3D78 = 1, +0x3D84 = PickFrom3(0x1B, 8, 0x1F) [draw]; LocomoteToSprite1(sp2);
           PushUAction(0x5E) (vslot 0x8B4).
      4.0  LookAtSprite1(sp2); PlayUAction4(0x1FA, 0, sp1, sp2, 1).
      4.1  sp2's active goal RunAwayFlirt at step >= 0x20 (8.0) -> ResetStack(1, 5),
           SetupGoToStep(0xC), return.
      4.2  sp2's active goal RunAwayFlirt -> SetupGoToStep(0x10), else SetupGoToStep(0x14);
           return.
      5.0  HandleRewarded + PlanSuccess; return.
    Tail (plan unchanged): phase 1 and sp2's active plan (+0x44) not 0x4C -> PlanFailure; phase 2
    -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.gimme_space0()
    elif s == 4:
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_LOOK, 0, pt.sp1, sp2, True)
    elif s == 8:
        b.play_uaction4(UA_FLIRT_BATT, 0, pt.sp1, sp2, True)
    elif s in (9, 0x11):
        o = _partner_goal(b, pt)
        if o is not None and o.goal == GOAL_RUN_AWAY_FLIRT and o.pt.step >= (0x10 if s == 9 else 0x20):
            b.reset_stack(1, 5)
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 0xA:
        gm.setup_go_to_step(pt, 8)
        return
    elif s == 0xC:
        b.reset_locomote_variables0()
        b.f3DE8 = sp2                                           # XTSmartPtr +0x3DDC
        b.f3D6C = 0x20
        b.f3D78 = 1
        b.f3D84 = pick_from3(b, 0x1B, 8, 0x1F)
        b.locomote_to_sprite1(pt.p2)
        b.push_uaction(UA_FLIRT_WALK)
    elif s == 0x10:
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_CHASE, 0, pt.sp1, sp2, True)
        if before != pt.plan:
            return
    elif s == 0x12:
        o = _partner_goal(b, pt)
        gm.setup_go_to_step(pt, 0x10 if (o is not None and o.goal == GOAL_RUN_AWAY_FLIRT) else 0x14)
        return
    elif s == 0x14:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if _phase(pt) == 1:
        o = _partner_goal(b, pt)
        if o is None or o.pt.plan != PLAN_RUN_AWAY_FLIRT:
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_run_away_flirt(b, pt):
    """PlanRunAwayFlirt::Execute 0x005036D0 (plan 0x4C; byte table 0x00503D8C).  Status 0: status
    1, +0x58 = 0 (rounds); a28 1 -> sp2 AddGoal(ChaseFlirt 0xD, prio, this, this, 0, 0, 0).
      0.0  EyesPleased (vslot 0x3D0), then as 10.0 (no break).
      1.0  ResetLocomoteVariables0; +0x3D60 = 3 * +0x3E08; +0x3DE8 = sp2; +0x3D6C = 0x20, +0x3D84
           = 5; LocomoteToSprite1(sp2).
      1.1  step ticks / 14 (+0x40) > 5 -> SetupGoToStep(8), return.
      2.0  GimmeSpace0.
      3.0  LookAtSprite1(sp2); PlayUAction4(0x1DC, 0, sp1, sp2, 1).
      3.2  sp2's active goal ChaseFlirt (0xD) -> SetupGoToStep(0x10), else SetupGoToStep(0xC);
           return.
      4.0  ResetLocomoteVariables0; pt = TargetACornerToAvoidSprite(sp2) (vslot 0x52C); +0x3DE8 =
           sp2; byte +0x3D78 = 1, +0x3D84 = 0x1F; +0x58 = 0; LocomoteToPoint2(pt) (vslot 0x6A0).
      5.0  as 4.0 without the +0x58 store.
      5.2  +0x58 <= 2 and crand(100) < 0x28 [draw, only when +0x58 <= 2] -> SetupGoToStep(0x14),
           return.
      6.0  GetOnscreenIfNeeded(&pt) (vslot 0x528) false -> SetupGoToStep(0x1C), return;
           ResetLocomoteVariables0, LocomoteToPoint2(pt).
      7.0  LookAtSprite1(sp2); PlayUAction4(0x1D6, 0, sp1, sp2, 1).
      8.0  ResetLocomoteVariables0; pt = TargetACornerToAvoidSprite(sp2); +0x3DE8 = sp2; byte
           +0x3D78 = 1, +0x3D84 = 0x1F; ResetStack(0, 5); LocomoteToPoint2(pt).
      9.0  as 8.0 with +0x58++ after the ResetStack.
      9.2  +0x58 <= 2 and crand(100) < 0x19 [draw, only then] -> SetupGoToStep(0x20), return.
      10.0 PlayUAction4(0x1D6, 0, sp1, sp2, 1).
      11.0 HandleRewarded + PlanSuccess; return.
    Tail (plan unchanged): phase 1, ticks / 14 (+0x3C) > 10 and sp2's active goal not ChaseFlirt
    -> HandleRewarded + PlanSuccess; else phase 2 -> status 5 + UpdatePlan, phase 3 ->
    PlanFailure."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    rng = b.rng
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
        if pt.a28 == 1:
            _give_partner(b, pt, GOAL_CHASE_FLIRT, True, 0, 0, 0)
    s = pt.step
    if s in (0, 0x28):
        if s == 0:
            b.eyes_pleased()
        b.play_uaction4(UA_FLIRT_LOOK, 0, pt.sp1, sp2, True)
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08 * 3
        b.f3DE8 = sp2
        b.f3D6C = 0x20
        b.f3D84 = 5
        b.locomote_to_sprite1(pt.p2)
    elif s == 5:
        if pt.step_ticks14 > 5:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 8:
        b.gimme_space0()
    elif s == 0xC:
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_COY, 0, pt.sp1, sp2, True)
    elif s == 0xE:
        o = _partner_goal(b, pt)
        gm.setup_go_to_step(pt, 0x10 if (o is not None and o.goal == GOAL_CHASE_FLIRT) else 0xC)
        return
    elif s in (0x10, 0x14):
        b.reset_locomote_variables0()
        p = b.target_a_corner_to_avoid_sprite(sp2)
        b.f3DE8 = sp2
        b.f3D78 = 1
        b.f3D84 = 0x1F
        if s == 0x10:
            pt.f58 = 0
        b.locomote_to_point2(p[0], p[1])
    elif s == 0x16:
        if pt.f58 <= 2 and crand(rng, 100) < 0x28:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0x18:
        ok, p = b.get_onscreen_if_needed()
        if not ok:
            gm.setup_go_to_step(pt, 0x1C)
            return
        b.reset_locomote_variables0()
        b.locomote_to_point2(p[0], p[1])
    elif s == 0x1C:
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_LOOK, 0, pt.sp1, sp2, True)
    elif s in (0x20, 0x24):
        b.reset_locomote_variables0()
        p = b.target_a_corner_to_avoid_sprite(sp2)
        b.f3DE8 = sp2
        b.f3D78 = 1
        b.f3D84 = 0x1F
        b.reset_stack(0, 5)
        if s == 0x24:
            pt.f58 += 1
        b.locomote_to_point2(p[0], p[1])
    elif s == 0x26:
        if pt.f58 <= 2 and crand(rng, 100) < 0x19:
            gm.setup_go_to_step(pt, 0x20)
            return
    elif s == 0x2C:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if _phase(pt) == 1 and pt.ticks14 > 10:
        o = _partner_goal(b, pt)
        if o is None or o.goal != GOAL_CHASE_FLIRT:
            _reward_and_succeed(b)
            return
    _plan_tail(b, pt, before)


def plan_look_at_lover(b, pt):
    """PlanLookAtLover::Execute 0x004FC2B0 (plan 0x31; byte table 0x004FC558).  Status 0: status
    1; a28 1 -> sp2 AddGoal(LookAtLover 0x35, prio, this, this, 0, 0, 0), SetupGoToStep(8), return.
      0.0  LookAtSprite1(sp2); PlayUAction4(0x1D6, 0, sp2, sp2, 1).
      1.0  HandleRewarded + PlanSuccess; return.
      2.0  goto (+0x4C) = 0; WaitAndWatchSprite3(sp2, PickFrom2(0x1B, 1) [draw], 1).
      2.1  sp2's active plan (+0x44) is this plan -> SetupGoToStep(0), return; step ticks / 14
           (+0x40) > 4 -> SetupGoToStep(0xC), return.
      3.0  HandleRewarded + PlanSuccess; return.
    Tail: phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            _give_partner(b, pt, GOAL_LOOK_AT_LOVER, True, 0, 0, 0)
            gm.setup_go_to_step(pt, 8)
            return
    s = pt.step
    if s == 0:
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_LOOK, 0, sp2, sp2, True)  # [ORIG-BUG OB-28]
    elif s in (4, 0xC):
        _reward_and_succeed(b)
        return
    elif s == 8:
        pt.goto = 0
        ua = pick_from2(b, 0x1B, 1)
        b.wait_and_watch_sprite3(sp2, ua, 1)
    elif s == 9:
        o = _partner_goal(b, pt)
        if o is not None and o.pt.plan == pt.plan:
            gm.setup_go_to_step(pt, 0)
            return
        if pt.step_ticks14 > 4:
            gm.setup_go_to_step(pt, 0xC)
            return
    _plan_tail(b, pt, before)


def plan_circle_together(b, pt):
    """PlanCircleTogether::Execute 0x004F4AB0 (plan 0x11; dword table 0x004F4E40).  Status 0:
    status 1; a28 1 -> sp2 AddGoal(CircleTogether 0x10, prio, this, this, 0, a2c, 0).
      0.0  goto = 0; ResetLocomoteVariables0; crand(100) < 0x28 [draw] -> +0x3D84 = PickFrom2(0x1B,
           8) [draw]; +0x3D6C = 0x20; +0x3DE8 = sp2; +0x3D7C = -1; +0x3D60 = +0x3E08 / 2; +0x58++;
           +0x3D84 = 5 (sic: the pick is overwritten); LocomoteToSprite1(sp2).
      0.1  step ticks / 14 (+0x40) >= a2c -> SetupGoToStep(4), return.
      1.0  goto = 4; LookAtSprite1(sp2); PlayUAction4(0x1D7, 0, sp1, sp2, 1).
      1.2  (sp2's active goal fetched, unused) +0x58 < 3 and crand(100) < (4 - +0x58) * 20 [draw,
           only when +0x58 < 3] -> SetupGoToStep(0), return; else HandleRewarded + PlanSuccess,
           return.
    Tail (plan unchanged): phase 1 and sp2's active plan not this plan -> HandleRewarded +
    PlanSuccess; phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    rng = b.rng
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            _give_partner(b, pt, GOAL_CIRCLE_TOGETHER, True, 0, pt.a2c, 0)
    s = pt.step
    if s == 0:
        pt.goto = 0
        b.reset_locomote_variables0()
        if crand(rng, 100) < 0x28:
            b.f3D84 = pick_from2(b, 0x1B, 8)
        b.f3D6C = 0x20
        b.f3DE8 = sp2
        b.f3D7C = -1
        b.f3D60 = cdiv(b.f3E08, 2)
        pt.f58 += 1
        b.f3D84 = 5
        b.locomote_to_sprite1(pt.p2)
    elif s == 1:
        if pt.step_ticks14 >= pt.a2c:
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 4:
        pt.goto = 4
        b.look_at_sprite1(sp2)
        b.play_uaction4(UA_FLIRT_BATT, 0, pt.sp1, sp2, True)
    elif s == 6:
        _partner_goal(b, pt)
        n = pt.f58
        if n < 3 and crand(rng, 100) < (4 - n) * 0x14:
            gm.setup_go_to_step(pt, 0)
            return
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if _phase(pt) == 1:
        o = _partner_goal(b, pt)
        if o is None or o.pt.plan != pt.plan:
            _reward_and_succeed(b)
            return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# mating

def goal_mate_execute(b, g):
    """GoalMate::Execute 0x004E1030 (goal 0x39): +0x139 = 0.  Status 0: +0x138 = 0, plan 0x35;
    sp2's active goal Mate with the same a28 -> a28 = (its a28 == 0); plan a28 = a28.  Status 3 /
    4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 0
        g.pt.plan = PLAN_MATE
        _flip_if_partner(b, g, GOAL_MATE, 'a28')
        g.pt.a28 = g.a28
    elif g.status in (3, 4):
        g.status = 5


def goal_post_mating_execute(b, g):
    """GoalPostMating::Execute 0x004E44D0: empty (`ret 8`)."""


def plan_post_mating(b, pt):
    """PlanPostMating::Execute 0x00501E80: empty (`ret 8`)."""


def _mate_spot(b):
    """PlanMate 0.0 / 6.0: x = L + (R - L) / 2 (g_ShlGlobals+0x2AC.. the screen); h = g_CurrentArea
    vslot 0x6C GetHorizonAt(x, an unset y: the horizon only reads x); y = h + ((T + (B - T) / 2) -
    h) / 2 (C divisions)."""
    L, T, R, B = b.screen()
    x = L + cdiv(R - L, 2)
    h = b.area_horizon_at(x, 0)
    y = h + cdiv(T + cdiv(B - T, 2) - h, 2)
    return x, y


def _mate_fail(b, pt):
    """0x004FD553 / 0x004FD983: sp2 ResetStack(0, 5) (vslot 0x84), PlanFailure."""
    b.reset_stack_of(pt.sp2, 0, 5)
    b.gm.plan_failure()


def plan_mate(b, pt):
    """PlanMate::Execute 0x004FCFF0 (plan 0x35; byte table 0x004FDA3C, dword table 0x004FD9BC).
    Status 0: status 1; a28 1 -> sp2 AddGoal(Mate 0x39, this pet's active priority, this, this, 0,
    0, 0); a28 != 1 -> SetupGoToStep(0x34) (13.0), return.  The initiator (a28 1) walks to the mate
    spot, faces +0x4BA4 and waits; the partner (a28 0) docks nose-first to it; both PlayMalto the
    mating (0x14F, 0x150), walk to the spot again facing opposite ways (+0x4BA4 = +-0x40), then
    Conceive2 (StateConceive; the initiator's +0x4BA0 = 1 makes the conception there).
      0.0  AmIHostChar (vslot 0x92C) of this pet or sp2, or this pet neither a cat (vslot 0x14) nor
           a dog (vslot 0x18) -> fail (sp2 ResetStack(0, 5), PlanFailure); DetachSprites(-1,
           0x29A) (vslot 0x3A4); ResetLocomoteVariables0; byte +0x3D75 = 0; +0x3D60 = +0x3E08 /
           2; (x, y) = the mate spot (_mate_spot); +0x4BA4 = PickFrom2(0x40, -0x40) [draw];
           +0x3D64 = 0x40, +0x3D68 = -0x40; +0x4AF0 SetDrawPoint(x, y) (vslot 0x38);
           LocomoteToPoint2(x, y).
      0.1  step ticks / 14 (+0x40) > 10 -> PlanFailure (sp2 kept), return.
      1.0  d = NormalizeAngle(GetSpriteRotation1(this) - +0x4BA4); |d| > 0x14 ->
           BounceToRotation1(d) (sic: the difference), else SetupGoToStep(8), return.
      2.0  WaitAndWatchSprite3(sp2, 0x1D7, 1).
      2.1  sp2's active plan (+0x44) is this plan at step (+0x78) 8 <= s < 0x14 ->
           SetupGoToStep(0xC), return; +0x40 > 0x14 -> SetupGoToStep(0xF) (3.3: fail), return.
      2.2  SetupGoToStep(8); return.
      3.0  PlayMaltoUAction4(0x14F, 0x150, 0, sp2) (vslot 0x6D0).
      3.3  fail.
      4.0  a28 1 -> byte +0x6C = 1; +0x4BA4 = PickFrom2(0x40, -0x40) [draw]; sp2 +0x4BA4 = -it;
           SetupGoToStep(0x18), return.
      5.0  WaitAndWatchSprite3(sp2, 0x1D8, 1).
      5.1  sp2's active plan is this plan at step >= 0x24 -> byte +0x6C = 1, SetupGoToStep(0x18),
           return.
      5.2  SetupGoToStep(0x14); return.
      6.0  ResetLocomoteVariables0; +0x3D6C = 0x20; +0x3D60 = +0x3E08 / 2; crand(100) < 0x32
           [draw] -> +0x3D84 = 5; +0x3DE8 (XTSmartPtr +0x3DDC) = sp2; (x, y) = the mate spot;
           +0x3D60 = +0x3E08 / 2; LocomoteToPoint2(x, y).
      7.0  |GetSpriteRotation1(this) - +0x4BA4| > 0x14 -> BounceToRotation1(+0x4BA4).
      7.2  SetupGoToStep(0x28); return.
      10.0 a28 != 1 -> SetupGoToStep(0x2C), return; else as 5.0 (WaitAndWatchSprite3(sp2, 0x1D8,
           1)).
      10.1 sp2's active plan is this plan at step >= 0x2C -> byte +0x6C = 1, SetupGoToStep(0x2C),
           return.
      10.2 SetupGoToStep(0x28); return.
      11.0 +0x4BA0 = a28; Conceive2(0x1D8, sp2) (vslot 0x65C).
      12.0 HandleRewarded + PlanSuccess; return.
      13.0 AmIHostChar of this pet or sp2 -> fail; DetachSprites(-1, 0x29A); GimmeSpace0.
      14.0 WaitAndWatchSprite3(sp2, 0x185, 1).
      14.1 sp2's active plan is this plan at step 8 <= s <= 10 -> SetupGoToStep(0x3C), return;
           +0x40 > 0x19 -> SetupGoToStep(0xF), return.
      14.2 SetupGoToStep(0x38); return.
      15.0 ResetLocomoteVariables0; +0x3D6C = 0x20; +0x3D60 = +0x3E08; crand(100) < 0x32 [draw]
           -> +0x3D84 = 5; LocomoteToSprite1(sp2).
      15.1 +0x40 > 0x14 -> fail.
      16.0 ResetLocomoteVariables0; +0x3D88 = 1; +0x3DB4 = sp2's MapFromUBall(10) (vslot 0xE8);
           +0x3D6C = 0x20; LocomoteToSprite1(sp2).
      17.0 n = sp2's GetNosePointIfFacingForward (vslot 0x8F0); p = ProjectPointGivenRotation(n,
           GetSpriteRotation1(sp2), (0, 0xF), 0); IsPointAboveHorizon1(p) -> p.y = GetHorizonAt(p)
           + 10; +0x4AF0 SetDrawPoint(p); ResetLocomoteVariables0; +0x3D6C = 0x20; byte +0x3D75 =
           0; +0x303C = 4; byte +0x3D81 = 1; LocomoteToSprite1(+0x4AF0).
      18.0 LookForward (vslot 0x3B0); EyeTrackSprite1(sp2); ResetDockingVariables0; +0x3CB8 =
           +0x3C80 = MapFromUBall(10); +0x3C88 = rand2(0x78, 0x88) [draw]; +0x3C78 = 0x14;
           BounceDockToSprite2(sp2, MapFromUBall(0x1D)).
      18.2 SetupGoToStep(0xC); return.
      18.3 SetupGoToStep(0x3C); return.
    Tail (plan unchanged): phase 1 and sp2's active plan not this plan -> fail; phase 2 -> status
    5 + UpdatePlan; phase 3 -> fail (sp2 ResetStack too)."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    rng = b.rng
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            pr = gm.active_goal_token().priority
            b.add_goal_to(sp2, GM.GoalToken(GOAL_MATE, pr, b.sprite, b.sprite, 0, 0, 0))
        else:
            gm.setup_go_to_step(pt, 0x34)
            return
    o = _partner_goal(b, pt)
    ostep = o.pt.step if (o is not None and o.pt.plan == pt.plan) else None
    s = pt.step
    if s == 0:
        p2 = _brain(sp2)
        if b.am_i_host_char() or (p2 is not None and p2.am_i_host_char()) or b.get_adj_value(1) not in (0, 1):
            _mate_fail(b, pt)
            return
        b.detach_sprites(-1, DETACH_ALL)
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = cdiv(b.f3E08, 2)
        x, y = _mate_spot(b)
        b.f4BA4 = pick_from2(b, 0x40, -0x40)
        b.f3D64 = 0x40
        b.f3D68 = -0x40
        b.f4AF0.place(x, y)
        b.locomote_to_point2(x, y)
    elif s == 1:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
            return
    elif s == 4:
        d = norm_angle(b.get_sprite_rotation1(b.sprite) - b.f4BA4)
        if abs(d) > 0x14:
            b.bounce_to_rotation1(d)
        else:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 8:
        b.wait_and_watch_sprite3(sp2, UA_FLIRT_BATT, 1)
    elif s == 9:
        if ostep is not None and 8 <= ostep < 0x14:
            gm.setup_go_to_step(pt, 0xC)
            return
        if pt.step_ticks14 > 0x14:
            gm.setup_go_to_step(pt, 0xF)
            return
    elif s == 0xA:
        gm.setup_go_to_step(pt, 8)
        return
    elif s == 0xC:
        b.play_malto_uaction4(UA_MATE_MALTO[0], UA_MATE_MALTO[1], 0, sp2)
    elif s == 0xF:
        _mate_fail(b, pt)
        return
    elif s == 0x10:
        if pt.a28 == 1:
            pt.f6C = 1
            b.f4BA4 = pick_from2(b, 0x40, -0x40)
            p2 = _brain(sp2)
            if p2 is not None:
                p2.f4BA4 = -b.f4BA4
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s in (0x14, 0x28):
        if s == 0x28 and pt.a28 != 1:
            gm.setup_go_to_step(pt, 0x2C)
            return
        b.wait_and_watch_sprite3(sp2, UA_MATE_WAIT, 1)
    elif s in (0x15, 0x29):
        if ostep is not None and ostep >= (0x24 if s == 0x15 else 0x2C):
            pt.f6C = 1
            gm.setup_go_to_step(pt, 0x18 if s == 0x15 else 0x2C)
            return
    elif s == 0x16:
        gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0x2A:
        gm.setup_go_to_step(pt, 0x28)
        return
    elif s == 0x18:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D60 = cdiv(b.f3E08, 2)
        if crand(rng, 100) < 0x32:
            b.f3D84 = 5
        b.f3DE8 = sp2
        x, y = _mate_spot(b)
        b.f3D60 = cdiv(b.f3E08, 2)
        b.locomote_to_point2(x, y)
    elif s == 0x1C:
        if abs(b.get_sprite_rotation1(b.sprite) - b.f4BA4) > 0x14:
            b.bounce_to_rotation1(b.f4BA4)
    elif s == 0x1E:
        gm.setup_go_to_step(pt, 0x28)
        return
    elif s == 0x2C:
        b.f4BA0 = pt.a28
        b.conceive2(UA_MATE_WAIT, sp2)
    elif s == 0x30:
        _reward_and_succeed(b)
        return
    elif s == 0x34:
        p2 = _brain(sp2)
        if b.am_i_host_char() or (p2 is not None and p2.am_i_host_char()):
            _mate_fail(b, pt)
            return
        b.detach_sprites(-1, DETACH_ALL)
        b.gimme_space0()
    elif s == 0x38:
        b.wait_and_watch_sprite3(sp2, UA_MATE_SNIFF, 1)
    elif s == 0x39:
        if ostep is not None and 8 <= ostep <= 10:
            gm.setup_go_to_step(pt, 0x3C)
            return
        if pt.step_ticks14 > 0x19:
            gm.setup_go_to_step(pt, 0xF)
            return
    elif s == 0x3A:
        gm.setup_go_to_step(pt, 0x38)
        return
    elif s == 0x3C:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D60 = b.f3E08
        if crand(rng, 100) < 0x32:
            b.f3D84 = 5
        b.locomote_to_sprite1(pt.p2)
    elif s == 0x3D:
        if pt.step_ticks14 > 0x14:
            _mate_fail(b, pt)
            return
    elif s == 0x40:
        b.reset_locomote_variables0()
        b.f3D88 = 1
        p2 = _brain(sp2)
        b.f3DB4 = p2.map_from_uball(10) if p2 is not None else b.map_from_uball(10)
        b.f3D6C = 0x20
        b.locomote_to_sprite1(pt.p2)
    elif s == 0x44:
        p2 = _brain(sp2)
        nose = p2.get_nose_point_if_facing_forward() if p2 is not None else b.get_sprite_location1(sp2)
        x, y = b.project_point_given_rotation(nose, b.get_sprite_rotation1(sp2), 0, 0xF, 0)
        if b.is_point_above_horizon1(x, y):
            y = b.area_horizon_at(x, y) + 10
        b.f4AF0.place(x, y)
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D75 = 0
        b.vm.head_track_acuteness = 4                           # +0x303C
        b.f3D81 = 1
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 0x48:
        b.look_forward()
        b.eye_track_sprite1(sp2)
        b.reset_docking_variables0()
        v = b.map_from_uball(10)
        b.f3CB8 = v
        b.f3C80 = v
        b.f3C88 = b.rand2(0x78, 0x88)
        b.f3C78 = 0x14
        b.bounce_dock_to_sprite2(sp2, b.map_from_uball(0x1D))
    elif s == 0x4A:
        gm.setup_go_to_step(pt, 0xC)
        return
    elif s == 0x4B:
        gm.setup_go_to_step(pt, 0x3C)
        return
    if before != pt.plan:
        return
    ph = _phase(pt)
    if ph == 1:
        o = _partner_goal(b, pt)
        if o is None or o.pt.plan != pt.plan:
            _mate_fail(b, pt)
            return
    elif ph == 3:
        _mate_fail(b, pt)
        return
    _plan_tail(b, pt, before)


def state_conceive(b, enter, exit_):
    """StateConceive::Execute 0x004C71E0 (state 0x48).  Enter: +0x3E24 = 0, byte +0x4B7C = 0,
    +0x4B78 = 0; +0x4B34 -> PushUAction(+0x4B34); +0x4BA0 (the initiator) and PetSprite::Mate(this,
    +0x4B30) (tools/breeding.py: 12 + 2 draws) -> the conception: "CONCEPTION HAPPENS HERE" logs;
    biorhythm 0 of both -= 0x14 (XBrain vslot 0x18); g_CursorSprite PlaySoundIndex(3, 0, 100, 0,
    0) (vslot 0x2A8); the parents' ancestry names and "puppy" / "kitten" (GetIsDogz); +0x4B80 =
    the midpoint of the two GetSpriteLocation1s (C / 2), partner +0x4B80 = it + rand2(-10, 10)
    [draw], partner +0x4B84 = this +0x4B84 + rand2(-10, 10) [draw]; this +0x4B84 + 0x96 > screen
    bottom -> +0x4B84 = (bottom + top) / 2; g_Hart Sprite_Hart::Start(&+0x4B80, the mother's
    name, the father's, the word) (tools/hart.py; this pet's PetzInfo+0x5BBA0, female, puts its
    own AncestryInfo name first).  Exit: byte +0x491C = 1 (drawn again),
    ResetStack(2, 5), PushUAction(4); return.  Tick (also on the enter call): +0x3E24 == 7 ->
    byte +0x491C = 0 on this pet and +0x4B30 (hidden behind the heart), SetDrawPoint(+0x4B80,
    +0x4B84) (vslot 0x38); +0x4BA0 and g_Hart and the Hart's area (+0x3B68) not g_CurrentArea ->
    SetPlanStepStatus(3) (GoalManager vslot 0x5C).  +0x3E24 += 1.  So the initiator stays in the
    state, both pets hidden from tick 7, until the heart goes away (its button clicked, Enter, or
    the area left: tools/hart.py)."""
    if enter:
        b.f3E24 = 0
        b.f4B7C = 0
        b.f4B78 = 0
        if b.f4B34:
            b.push_uaction(b.f4B34)
        if getattr(b, 'f4BA0', 0):
            p2 = _brain(b.f4B30)
            if p2 is not None and BR.mate(b, p2):
                b.ev('log', 'CONCEPTION HAPPENS HERE')
                for p in (b, p2):
                    bio = getattr(p, 'bio', None)
                    if bio is not None:
                        bio[0].decrement(0x14)
                b.ev('port', 'g_CursorSprite PlaySoundIndex', 3)
                b.pet.run.event(None, 'cursor.playSoundIndex', 3, 0, 100, 0, 0)     # the player's
                x1, y1 = b.get_sprite_location1(b.sprite)
                x2, y2 = b.get_sprite_location1(b.f4B30)
                mx, my = cdiv(x2 + x1, 2), cdiv(y2 + y1, 2)
                px = b.rand2(-10, 10) + mx
                py = b.rand2(-10, 10) + my
                p2.f4B80 = (px, py)                       # +0x4B80 / +0x4B84 (an XTPoint)
                L, T, R, B = b.screen()
                if my + 0x96 > B:
                    my = cdiv(B + T, 2)
                b.f4B80 = (mx, my)
                # the names: AncestryInfo (PetzInfo+0x5BBA4) +8 of each; this pet's PetzInfo+0x5BBA0
                # (female) puts its own first: Start(pt, the mother's, the father's, the word)
                n_me = BR._ancestry_of(b)['name']
                n_p2 = BR._ancestry_of(p2)['name']
                word = b'puppy' if b.get_is_dogz() else b'kitten'
                if getattr(b.petzinfo, 'f5BBA0', 0):
                    n1, n2 = n_me, n_p2
                else:
                    n1, n2 = n_p2, n_me
                HT.hart_of(b.pet.run).start(b.pet.run, b.f4B80, n1, n2, word)
    if exit_:
        b.f491C = 1
        b.reset_stack(2, 5)
        b.push_uaction(UA_CONCEIVE_EXIT)
        return
    if getattr(b, 'f3E24', 0) == 7:
        b.f491C = 0
        p2 = _brain(b.f4B30)
        if p2 is not None:
            p2.f491C = 0
        pt = getattr(b, 'f4B80', None) or (0, 0)
        b.set_draw_point(pt[0], pt[1])
    if getattr(b, 'f4BA0', 0) and not HT.hart_of(b.pet.run).in_area(b.pet.run):
        b.set_plan_step_status(3)                 # g_Hart's host not g_CurrentArea: it went away
    b.f3E24 = getattr(b, 'f3E24', 0) + 1


STATES = {ST_CONCEIVE: state_conceive}
PLANS = {PLAN_BATT_EYES: plan_batt_eyes,
         PLAN_CHASE_FLIRT: plan_chase_flirt,
         PLAN_RUN_AWAY_FLIRT: plan_run_away_flirt,
         PLAN_LOOK_AT_LOVER: plan_look_at_lover,
         PLAN_CIRCLE_TOGETHER: plan_circle_together,
         PLAN_MATE: plan_mate,
         PLAN_POST_MATING: plan_post_mating}
GOAL_EXECUTES = {GOAL_BATT_EYES: goal_batt_eyes_execute,
                 GOAL_CHASE_FLIRT: goal_chase_flirt_execute,
                 GOAL_RUN_AWAY_FLIRT: goal_run_away_flirt_execute,
                 GOAL_LOOK_AT_LOVER: goal_look_at_lover_execute,
                 GOAL_CIRCLE_TOGETHER: goal_circle_together_execute,
                 GOAL_LOVE_EYES: goal_love_eyes_execute,
                 GOAL_LICK_NOSES: goal_lick_noses_execute,
                 GOAL_MATE: goal_mate_execute,
                 GOAL_POST_MATING: goal_post_mating_execute}


def merge_into(PB):
    """goalrival.merge_into(PB) unless already done, then this module's mixin (OVERRIDES and what
    Brain lacks) and dicts."""
    if not all(k in PB.GOAL_EXECUTES for k in GRI.GOAL_EXECUTES):
        GRI.merge_into(PB)
    for k, v in vars(LoveMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

TABBY = 'Catz/Tabby/LNZ/TA.lnz'
POODLE = 'Dogz/Poodle/LNZ/PD.lnz'

# name: (goal, lnz of the pet given the goal, lnz of the other (sp2), scene, (a28, a2c, a30),
#        the partner given the goal too (a28 0))
LOVE_GOALS = {
    'batt-eyes': (GOAL_BATT_EYES, GE.CALICO, TABBY, 'Family_Room', (1, 1, 0)),
    'batt-eyes-unanswered': (GOAL_BATT_EYES, GE.CALICO, TABBY, 'Family_Room', (1, 0, 0)),
    'run-away-flirt': (GOAL_RUN_AWAY_FLIRT, TABBY, GE.CALICO, 'Family_Room', (1, -1, -1)),
    'run-away-flirt-dogs': (GOAL_RUN_AWAY_FLIRT, POODLE, GE.BULLDOG, 'Back_Yard', (1, -1, -1)),
    'look-at-lover': (GOAL_LOOK_AT_LOVER, GE.CALICO, TABBY, 'Family_Room', (1, -1, -1)),
    'circle-together': (GOAL_CIRCLE_TOGETHER, GE.BULLDOG, POODLE, 'Family_Room', (1, -1, -1)),
    'love-eyes': (GOAL_LOVE_EYES, GE.CALICO, TABBY, 'Family_Room', (1, -1, -1), True),
    'lick-noses': (GOAL_LICK_NOSES, GE.BULLDOG, POODLE, 'Kitchen', (1, -1, -1), True),
    'mate': (GOAL_MATE, GE.BULLDOG, POODLE, 'Family_Room', (1, -1, -1)),
    'mate-cats': (GOAL_MATE, GE.CALICO, TABBY, 'Kitchen', (1, -1, -1)),
}
LOVE_SEEDS = {'batt-eyes-unanswered': (1, 2, 5)}


def make_lovers(b1, b2, stage=2):
    """Self-test / harness set-up: b1 male, b2 female (PetzInfo+0x5BBA0), both unneutered, and
    each other's lover at courtship stage `stage` (temporary affinity (2, stage) both ways, as
    ModifyCourtshipStage leaves them)."""
    for b, fem in ((b1, 0), (b2, 1)):
        pi = b.petzinfo
        pi.f5BBA0 = fem
        pi.f5BBA1 = 0
    if not b1.get_affinity(b2.sprite)[0]:
        b1.set_fresh_pet_affinity(b2.sprite)
    if not b2.get_affinity(b1.sprite)[0]:
        b2.set_fresh_pet_affinity(b1.sprite)
    b1.set_temporary_affinity(b2.sprite, [2, stage])
    b2.set_temporary_affinity(b1.sprite, [2, stage])


def _trace_draws(rng, log):
    """goalrival._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goallove.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest(name, seed=1, ticks=3000, verbose=True):
    """Two brain pets made lovers (make_lovers); the goal forced on the first (sp2 = the second);
    run until both pets have left it (or the ticks run out)."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    spec = LOVE_GOALS[name]
    goal, lnz1, lnz2, scene, args = spec[:5]
    both = len(spec) > 5 and spec[5]
    run = SA.SceneRun(scene, None, seed)
    p1 = run.add_pet(os.path.join(S.ROOT, 'res', lnz1), [], (430, 600), brain=True)
    p2 = run.add_pet(os.path.join(S.ROOT, 'res', lnz2), [], (640, 610), brain=True)
    b1, b2 = p1.brain, p2.brain
    b1.init_goalexec()
    b1.know_run_toys()
    b2.init_goalexec()
    b2.know_run_toys()
    for _ in range(3):
        run.step()
    make_lovers(b1, b2)
    draws = []
    _trace_draws(b1.rng, draws)
    out = {'name': name, 'seed': seed, 'plans': [], 'states': [], 'end': None, 'unported': set(),
           'partner': []}
    b1.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b2.sprite, args[0], args[1], args[2]))
    if both:
        b2.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b1.sprite, 0, -1, -1))
    if verbose:
        print('== %s (%s / %s, %s) seed %d' % (name, lnz1.split('/')[1], lnz2.split('/')[1], scene, seed))
    last = None
    nrun = len(run.events)
    seen = False
    hart_seen = None
    for _t in range(ticks):
        d0 = len(draws)
        h = getattr(run, 'hart', None)
        if h is not None and h.in_area(run) and h.countdown == 0 and h.state == 0 and not run.button:
            # harness: the user clicks the heart's button once it shows (the initiator waits for
            # it): down this frame, up the next (the release on it sends the heart away)
            run.click(*HT.button_point(run))
        run.step()
        if hart_seen is None and h is not None and h.in_area(run):
            hart_seen = run.tick
        raw = [(i, a) for (_tk, i, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for _i, e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
            elif e[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                out['unported'].add(tuple(e[1:3]))
        gs = (b1.gm.goals[0], b2.gm.goals[0])
        for g in gs:
            if g.goal in GOAL_EXECUTES and g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
        if gs[1].goal in GOAL_EXECUTES and gs[1].goal not in out['partner']:
            out['partner'].append(gs[1].goal)
        key = tuple((g.goal, g.status, g.f3C, g.pt.plan, g.pt.step) for g in gs) + (b1.sm.cur, b2.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d %s | states %02X %02X | draws %s' % (
                run.tick, '  '.join('g%3d st%d m%d p%3d %2d.%d' % (
                    g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4))
                    for g in gs), b1.sm.cur, b2.sm.cur, GE._fmt_draws(draws[d0:])))
        last = key
        busy = any(g.goal in GOAL_EXECUTES for g in gs)
        seen = seen or busy
        if seen and not busy:
            out['end'] = run.tick
            break
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    out['conceived'] = bool(getattr(b2.petzinfo, 'f5BB8C', 0))
    out['hart'] = hart_seen
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(LOVE_GOALS):
        for seed in seeds or LOVE_SEEDS.get(name, (1, 2, 3)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)
                   or (u[0] == 'state.unported' and u[1] in STATES)]
            print('  -> plans %s partner goals %s states %s, ended %s, own draws %d, conceived %s, heart %s, unported %s'
                  % (r['plans'], r['partner'], ' '.join('%X' % v for v in r['states']), r['end'],
                     len(r['own_draws']), r['conceived'], r['hart'], sorted(r['unported'])))
            if r['conceived'] and r['hart'] is None:
                print('  !! %s seed %d: conceived without the heart' % (name, seed))
                ok = False
            if r['end'] is None or bad:
                print('  !! %s seed %d: %s' % (name, seed, 'not ended' if r['end'] is None else bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
