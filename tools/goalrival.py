#!/usr/bin/env python3
"""Two pets at odds (docs/reverse-engineering/notes/goalsocial.md "Rivals"): scaring another pet, the cat fight and a dog
stealing the toy another dog chews.  Transcribed from the disassembly of `Petz 4.exe`:

  goals   0x53 GoalScarePet::Execute 0x004E7980, 0xB GoalCatFight::Execute 0x004D62A0,
          0x62 GoalStealToy::Execute 0x004EBC80, 0x25 GoalGreetUser::Execute 0x004DD040,
          1 GoalAdoptionKitFaceoff::Execute 0x004D40E0
  plans   0x4E PlanScarePet::Execute 0x00504250 (byte table 0x0050490C, dword table 0x005048C0),
          0xB PlanCatFight::Execute 0x004F3540 (byte table 0x004F3744, dword table 0x004F3734),
          0x5E PlanStealToy::Execute 0x00508710 (byte table 0x00508998 from step 8, dword table
          0x0050896C), 1 PlanAdoptionKitFaceoff::Execute 0x004F0540 (byte table 0x004F0768)
  states  0x52 StateCatFighter::Execute 0x00495040, 0x53 StateCatFightee::Execute 0x004954C0,
          0x54 StateCatFightEnd::Execute 0x00495B80, 0x39 StateStealToyAttempt::Execute 0x005196E0,
          0x3A StateTugger::Execute 0x00518660
  pet     CatFight2 0x0048E5F0 (vslot 0x650), CleanUpAfterCatFighting 0x00495C50 (0x4A4),
          GetCatFighterAction 0x00495CC0 (0x4AC), MapCatFighterMasterToSlave 0x00495D00 (0x4A8),
          StealToyFromSprite1 0x0048FC20 (0x6F0), BounceDockToSpriteHeldBySprite2 0x0048E490
          (0x644)

ScarePet: the scarer (a28 1) pushes event 0x1E to the other pet, whose MCIFilter gives it ScarePet
with a28 0 (event 0x1E is in 0x18..0x25 and the scarer's active goal is ScarePet); the scared pet
walks to a random point in the lower half of the playpen, turns to face the front and plays 0x1BE
until the scarer, waiting at a top corner, sneaks up from behind (walk modes 6 then 7) and plays
0x1D5 when the rects touch; both run off after.  Either fails as soon as the other is not running
plan 0x4E any more.

CatFight (cats only): GoalCatFight runs PlanAmbushPet first (as WrestlePet does), then
PlanCatFight: the attacker (a28 1) pushes event 0x29 (EventPet: CatFight with a28 0, a2c 1 on the
other) and becomes the CatFighter (on top, AttachSprite), the other the CatFightee; either may end
it (StateCatFightEnd, UAction 0x111), then the goal's mode 2 plays Metascript 0x194.

StealToy (dogs): PlanStealToy walks to the toy (sp1) the other dog (sp2, in ChewOnSprite) holds,
docks to it and, from StateStealToyAttempt, takes it out of its mouth (AttachSprite) and starts the
tug (state 0x3A StateTugger; the robbed dog's answer, event 0x2A -> DefendToy -> StateTuggee, is
in tools/goalcarry.py; TugOnSprite is TBD).

GreetUser (goal 0x25) and AdoptionKitFaceoff (goal / plan 1), which EventPet and the events add,
are here too.

Same conventions as tools/goalsocial.py / goalface.py; RivalMixin holds the PetSprite members.
Every rand() draw is made in the original's order and documented where it is made.

Self-test: `python tools/goalrival.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalsocial as GSO  # noqa: E402
import goalface as GFA  # noqa: E402
import petsensors as PS  # noqa: E402
import spritesearch as SS  # noqa: E402
from goalexec import crand, cdiv, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402
from goalexec import norm_angle  # noqa: E402
from locomote import pick_from3  # noqa: E402

# PetState
ST_STEAL_TOY_ATTEMPT = 0x39
ST_TUGGER = 0x3A                    # StateTugger 0x00518660
ST_TUGGEE = 0x3B                    # StateTuggee 0x00518AC0 (tools/pethand.py; its pet-tugger branch: TBD)
ST_TUG_END = 0x3C                   # StateTugEnd 0x005193F0 (tools/pethand.py)
ST_CAT_FIGHTER = 0x52
ST_CAT_FIGHTEE = 0x53
ST_CAT_FIGHT_END = 0x54
# PetPlanName
PLAN_ADOPTION_KIT_FACEOFF = 1
PLAN_AMBUSH_PET = GSO.PLAN_AMBUSH_PET
PLAN_CAT_FIGHT = 0xB
PLAN_GO_TO_SPRITE = 0x23            # locomote.plan_go_to_sprite
PLAN_SCARE_PET = 0x4E
PLAN_METASCRIPT = GE.PLAN_METASCRIPT
PLAN_STEAL_TOY = 0x5E
# PetGoalName
GOAL_ADOPTION_KIT_FACEOFF = 1
GOAL_CAT_FIGHT = 0xB
GOAL_GREET_USER = 0x25
GOAL_CHEW_ON_SPRITE = 0xF
GOAL_SCARE_PET = 0x53
GOAL_STEAL_TOY = 0x62
GOAL_NUDGED = GSO.GOAL_NUDGED
# events
EV_SCARE_PET = 0x1E                 # PlanScarePet's status 0 (the scarer) to sp2
EV_CAT_FIGHT = 0x29                 # PlanCatFight 0.0 to sp2 (EventPet: CatFight a28 0, a2c 1)
EV_TOY_STOLEN = 0x2A                # StateStealToyAttempt to the dog robbed (DefendToy's filter)
# UActions
UA_HISS = 0x61
UA_SCARE = 0x1D5                    # PlanScarePet 4.0 (the scarer)
UA_SCARED_WAIT = 0x1BE              # PlanScarePet 12.0 (the one scared)
UA_CAT_FIGHT_END = 0x111            # StateCatFightEnd
UA_CAT_FIGHT_AFTER = 0x194          # GoalCatFight mode 2: plan 0x36 Metascript
UA_STEAL_ATTEMPT = 0xD6             # StateStealToyAttempt
CAT_FIGHT_MASTER_TO_SLAVE = {0x10B: 0x10E, 0x10C: 0x10F, 0x10D: 0x110}
DETACH_ALL = 0x29A
FUDGER_ROTATION = 0x1E0
FUDGER_20C8 = 0x20C8


def _brain(sp):
    return PS.brain_of(sp)


class RivalMixin:
    """PetSprite members of the scare / cat fight / steal-toy chains."""

    def cat_fight2(self, sp, flag):
        """PetSprite::CatFight2 0x0048E5F0 (vslot 0x650)(sp, bool): +0x4B20 (XTSmartPtr +0x4B14) =
        sp, +0x4B7C = 0, ResetStack(0, 5), NewState(flag ? 0x52 CatFighter : 0x53 CatFightee)."""
        self.f4B20 = sp
        self.f4B7C = 0
        self.reset_stack(0, 5)
        self.new_state(ST_CAT_FIGHTER if flag else ST_CAT_FIGHTEE)

    def clean_up_after_cat_fighting(self, flag):
        """PetSprite::CleanUpAfterCatFighting 0x00495C50 (vslot 0x4A4)(bool): +0x499C (cat
        fighting) set -> +0x499C = 0; GetControlSprite (vslot 0x100) a pet (vslot 0x270) ->
        DetachSprites(-1, 0x29A); flag -> ResetStack(0, 5), GoalManager vslot 0x5C
        SetPlanStepStatus(3).  No draws."""
        if not getattr(self, 'f499C', 0):
            return
        self.f499C = 0
        if self.is_this_a_pet(self.get_control_sprite()):
            self.detach_sprites(-1, DETACH_ALL)
        if flag:
            self.reset_stack(0, 5)
            self.set_plan_step_status(3)

    def get_cat_fighter_action(self):
        """PetSprite::GetCatFighterAction 0x00495CC0 (vslot 0x4AC): +0x4B98 = 1 (a new action for
        the fightee); r = (rand() >> 2) % 101 [draw]: < 30 -> 0x10B, < 60 -> 0x10C, else 0x10D."""
        self.f4B98 = 1
        r = crand(self.rng, 0x65)
        if r < 0x1E:
            return 0x10B
        return 0x10D if r >= 0x3C else 0x10C

    def map_cat_fighter_master_to_slave(self, master):
        """PetSprite::MapCatFighterMasterToSlave 0x00495D00 (vslot 0x4A8)(master): its +0x4B98 0
        -> 0; else its +0x4B98 = 0 and its +0x4B34: 0x10B -> 0x10E, 0x10C -> 0x10F, 0x10D ->
        0x110, else 0.  No draws."""
        m = _brain(master)
        if m is None or not getattr(m, 'f4B98', 0):
            return 0
        m.f4B98 = 0
        return CAT_FIGHT_MASTER_TO_SLAVE.get(getattr(m, 'f4B34', 0), 0)

    def steal_toy_from_sprite1(self, sp):
        """PetSprite::StealToyFromSprite1 0x0048FC20 (vslot 0x6F0)(sp): ResetStack(0, 5), +0x4B20
        (XTSmartPtr +0x4B14) = sp, NewState(0x39 StealToyAttempt)."""
        self.reset_stack(0, 5)
        self.f4B20 = sp
        self.new_state(ST_STEAL_TOY_ATTEMPT)

    def bounce_dock_to_sprite_held_by_sprite2(self, sp, holder):
        """PetSprite::BounceDockToSpriteHeldBySprite2 0x0048E490 (vslot 0x644)(sp, holder): +0x4B20
        (XTSmartPtr +0x4B14) = sp, +0x4B30 (+0x4B24) = holder, ResetStack(0, 5), NewState(0x13
        BounceDock): +0x3C84 is the caller's (BounceDockToSprite2 sets it; this one does not) and
        +0x3C88 is relative to the holder (a pet)."""
        self.f4B20 = sp
        self.f4B30 = holder
        self.reset_stack(0, 5)
        self.new_state(GE.ST_BOUNCE_DOCK)


# --------------------------------------------------------------------------------------------
# ScarePet

def _scare_tail(b, pt, before):
    """PlanScarePet's tail (0x005045DF; plan unchanged): phase 1: sp2 in a container (vslot
    0x35C), held by the cursor (0x334) or behind the pet door (sp2 +0x3E10) -> PlanFailure; step >
    0 and sp2's active goal's plan (its GoalManager vslot 0xC, +0x44) is not this plan ->
    PlanFailure (and return).  Phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        sp2 = pt.sp2
        p = _brain(sp2)
        if (b.is_sprite_in_container1(sp2) or b.is_sprite_being_held_by_cursor1(sp2)
                or (p is not None and getattr(p, 'f3E10', 0))):
            b.gm.plan_failure()
            return
        if pt.step > 0:
            o = b.get_active_goal_of(sp2)
            if o is None or o.pt.plan != pt.plan:
                b.gm.plan_failure()
                return
    _plan_tail(b, pt, before)


def _scare_corner(b):
    """The top corner PlanScarePet 0.0 / 5.0 walk to: crand(100) < 50 [draw] ? playpen L + 0x32
    : R - 0x32 (g_ShlGlobals+0x2AC / +0x2B4), y = T + 0x14 (+0x2B0); LocomoteToPoint2 (vslot
    0x6A0), EyesMean (vslot 0x3CC)."""
    p0, p1, p2, _p3 = b.pet.run.playpen
    x = p0 + 0x32 if crand(b.rng, 100) < 0x32 else p2 - 0x32
    b.locomote_to_point2(x, p1 + 0x14)
    b.eyes_mean()


def plan_scare_pet(b, pt):
    """PlanScarePet::Execute 0x00504250 (plan 0x4E; byte table 0x0050490C, dword table 0x005048C0;
    a28 1 the scarer, 0 the one scared).  Status 0: status 1; a28 == 0 -> SetupGoToStep(0x28) and
    return; else sp2 PushEvent(0x1E, Empty, this) (vslot 0x77C) and on.
      0.0  ResetLocomoteVariables0 (vslot 0x72C); XTSmartPtr +0x3DDC = sp2; _scare_corner [draw].
      1.0  WaitAndWatchSprite3(sp2, 1, 0) (vslot 0x70C).
      1.2  sp2's active goal's plan step (+0x78) >= 0x30 (12.0) and crand(100) < 50 [draw; only
           when the step test passes] -> ResetStack(0, 5), SetupGoToStep(8); else
           SetupGoToStep(4); return.
      2.0  |GetSpriteRotation1(sp2)| > 0x32 -> PlanFailure and return; ResetLocomoteVariables0,
           +0x3D75 = 0, +0x3D60 = +0x3E08, +0x3D6C = 0x20, +0x3D88 = 6, LocomoteToSprite1(sp2).
      2.1  own location y > sp2's (vslot 0x31C) -> PlanFailure and return.
      3.0  as 2.0 (no rotation test) with +0x3D60 = 0, +0x3D88 = 7.
      3.1  the draw rects (vslot 0x32C) overlap (own L < its R, own T < its B, own R > its L, own
           B > its T) -> ResetStack(0, 5), SetupGoToStep(0x10) and return; own y > sp2's ->
           PlanFailure and return.
      4.0  PlayUAction4(0x1D5, 0, sp2, sp2, 1) (vslot 0x6CC).
      5.0  ResetLocomoteVariables0, +0x3DDC = sp2, +0x3D76 = 1 (run); _scare_corner [draw].
      6.0 / 14.0  HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess, return.
      10.0 ResetLocomoteVariables0; +0x3D74 = crand(100) < 0x19 [draw]; e = +0x3E08; y = rand2(T
           + (B - T) / 2, B - e) [draw], x = rand2(L + e, R - e) [draw] (playpen); LocomoteToPoint2(
           x, y).
      10.2 |GetSpriteRotation1(this)| < 0x20 -> SetupGoToStep(0x30) and return; plan +0x50 =
           rand2(-0x20, 0x20) [draw].
      11.0 LookForward (vslot 0x3B0), BounceToRotation1(+0x50) (vslot 0x648).
      11.3 step ticks / 14 (+0x40) > 10 -> PlanFailure; else SetupGoToStep(0x2C); return.
      12.0 PlayUAction4(0x1BE, 0, sp2, sp2, 1).
      12.2 sp2's active goal's plan step < 0x14 (5.0) -> SetupGoToStep(0x30); else
           SetupGoToStep(0x34); return.
      13.0 +0x3E39 = 0; WaitAndWatchSprite3(sp2, 1, 0); EyesMean.
      13.2 crand(100) < 50 [draw] -> SetupGoToStep(0x34) and return.
    Tail: _scare_tail.  (The decompiler's case labels are the byte-table indexes, not steps.)"""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    rng = b.rng
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x28)
            return
        b.push_event_to(sp2, EV_SCARE_PET, EMPTY, b.sprite)
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3DE8 = sp2                                           # XTSmartPtr +0x3DDC
        _scare_corner(b)
    elif s == 4:
        b.wait_and_watch_sprite3(sp2, 1, 0)
    elif s == 6:
        o = b.get_active_goal_of(sp2)
        if o is not None and o.pt.step >= 0x30 and crand(rng, 100) < 0x32:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 8)
        else:
            gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        if abs(b.get_sprite_rotation1(sp2)) > 0x32:
            gm.plan_failure()
            return
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = b.f3E08
        b.f3D6C = 0x20
        b.f3D88 = 6
        b.locomote_to_sprite1(pt.p2)
    elif s == 9:
        if b.get_sprite_location1(b.sprite)[1] > b.get_sprite_location1(sp2)[1]:
            gm.plan_failure()
            return
    elif s == 0xC:
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = 0
        b.f3D6C = 0x20
        b.f3D88 = 7
        b.locomote_to_sprite1(pt.p2)
    elif s == 0xD:
        r1 = b.get_sprite_draw_rect1(sp2)
        r2 = b.get_sprite_draw_rect1(b.sprite)
        if r2[0] < r1[2] and r2[1] < r1[3] and r2[2] > r1[0] and r2[3] > r1[1]:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x10)
            return
        if b.get_sprite_location1(b.sprite)[1] > b.get_sprite_location1(sp2)[1]:
            gm.plan_failure()
            return
    elif s == 0x10:
        b.play_uaction4(UA_SCARE, 0, sp2, sp2, True)
    elif s == 0x14:
        b.reset_locomote_variables0()
        b.f3DE8 = sp2                                           # XTSmartPtr +0x3DDC (inlined =)
        b.f3D76 = 1
        _scare_corner(b)
    elif s == 0x18 or s == 0x38:
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        b.reset_locomote_variables0()
        b.f3D74 = int(crand(rng, 100) < 0x19)
        e = b.f3E08
        p0, p1, p2, p3 = b.pet.run.playpen
        y = b.rand2(cdiv(p3 - p1, 2) + p1, p3 - e)
        x = b.rand2(p0 + e, p2 - e)
        b.locomote_to_point2(x, y)
    elif s == 0x2A:
        if abs(b.get_sprite_rotation1(b.sprite)) < 0x20:
            gm.setup_go_to_step(pt, 0x30)
            return
        pt.f50 = b.rand2(-0x20, 0x20)
    elif s == 0x2C:
        b.look_forward()
        b.bounce_to_rotation1(pt.f50)
    elif s == 0x2F:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0x2C)
        return
    elif s == 0x30:
        b.play_uaction4(UA_SCARED_WAIT, 0, sp2, sp2, True)
    elif s == 0x32:
        o = b.get_active_goal_of(sp2)
        if o is not None and o.pt.step > 0x13:
            gm.setup_go_to_step(pt, 0x34)
        else:
            gm.setup_go_to_step(pt, 0x30)
        return
    elif s == 0x34:
        b.f3E39 = 0
        b.wait_and_watch_sprite3(sp2, 1, 0)
        b.eyes_mean()
    elif s == 0x36:
        if crand(rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0x34)
            return
    _scare_tail(b, pt, before)


def goal_scare_pet_execute(b, g):
    """GoalScarePet::Execute 0x004E7980 (goal 0x53): +0x139 = 1.  Status 0: +0x138 = 1, plan 0x4E,
    plan a28 = a28.  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_SCARE_PET
        g.pt.a28 = g.a28
    elif 2 < g.status <= 4:
        g.status = 5


# --------------------------------------------------------------------------------------------
# CatFight

def goal_cat_fight_execute(b, g):
    """GoalCatFight::Execute 0x004D62A0 (goal 0xB; a28 1 the attacker, a2c 1 asked by event 0x29;
    f3C the mode): +0x139 = 0.  Status 0: +0x138 = 1; a28 == 0 and a2c != 0 and mode 0 -> mode 1.
    Mode 0: plan 3 AmbushPet; sp2 not a pet (vslot 0x270) or g_EmptySprite -> status 5; sp2's
    active goal a CatFight with this a28 -> status 5; else plan a28 / a2c = the goal's.  Mode 1:
    priority 100, plan 0xB CatFight, plan a28 = a28.  Mode 2: GoalManager vslot 0x34
    DeleteAllGoalsBeyondIndex(0, 0), priority 0x62, plan 0x36 Metascript (a28 0x194, a2c 0, a30
    0).  Status 3: mode 1, or mode 0 with the plan's a2c (+0x6C) != 0 -> mode + 1, the active
    goal's status = 0, UpdateGoals (vslot 0x14); else 5.  Status 4 -> 5.  No draws.  (WrestlePet
    0x004EF280 tests sp2 against this pet, this one against g_EmptySprite.)"""
    g.f139 = 0
    st = g.status
    if st == 0:
        g.f138 = 1
        if g.a28 == 0 and g.a2c != 0 and g.f3C == 0:
            g.f3C = 1
        if g.f3C == 0:
            g.pt.plan = PLAN_AMBUSH_PET
            if not b.is_this_a_pet(g.sp2) or g.sp2 is EMPTY:
                g.status = 5
                return
            o = b.get_active_goal_of(g.sp2)
            if o is not None and o.goal == GOAL_CAT_FIGHT and o.a28 == g.a28:
                g.status = 5
                return
            g.pt.a28 = g.a28
            g.pt.a2c = g.a2c
        elif g.f3C == 1:
            g.priority = 100
            g.pt.plan = PLAN_CAT_FIGHT
            g.pt.a28 = g.a28
        elif g.f3C == 2:
            b.gm.delete_all_goals_beyond_index(0, False)
            g.priority = 0x62
            g.pt.plan = PLAN_METASCRIPT
            g.pt.a28 = UA_CAT_FIGHT_AFTER
            g.pt.a2c = 0
            g.pt.a30 = 0
        return
    if st == 3:
        if g.f3C == 1 or (g.f3C == 0 and g.pt.a2c != 0):
            g.f3C += 1
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        g.status = 5
        return
    if st == 4:
        g.status = 5


def plan_cat_fight(b, pt):
    """PlanCatFight::Execute 0x004F3540 (plan 0xB; byte table 0x004F3744: 0 -> 0.0, 4 / 0x2C ->
    1.0 / 11.0, 0x28 -> 10.0; dword table 0x004F3734; a28 1 the attacker, 0 the other).  Status 0:
    status 1, +0x499C (cat fighting) = 1; a28 == 0 -> SetupGoToStep(0x28) and return.
      0.0  pose (+0x302C) != MapFromUNeutral(0x10) (vslot 0x8B0) -> PlanFailure and return; +0x499C
           == 0 -> SetupGoToStep(4) and return; goto (+0x4C) = 0; sp2 PushEvent(0x29, Empty, this);
           CatFight2(sp2, 1).
      1.0 / 11.0  reward + PlanSuccess, return.
      10.0 +0x499C == 0 -> SetupGoToStep(0x2C) and return; CatFight2(sp2, 0) (no goto, unlike
           PlanWrestlePet).
    Tail: goalsocial._pet_plan_tail.  No draws."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        b.f499C = 1
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x28)
            return
    s = pt.step
    if s == 0:
        if b.vm.start_pose != b.map_from_uneutral(0x10):
            gm.plan_failure()
            return
        if not b.f499C:
            gm.setup_go_to_step(pt, 4)
            return
        pt.goto = 0
        b.push_event_to(pt.sp2, EV_CAT_FIGHT, EMPTY, b.sprite)
        b.cat_fight2(pt.sp2, 1)
    elif s == 4 or s == 0x2C:
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        if not b.f499C:
            gm.setup_go_to_step(pt, 0x2C)
            return
        b.cat_fight2(pt.sp2, 0)
    GSO._pet_plan_tail(b, pt, before)


def _fight_hiss(b):
    """The cat fight states' sound: ResetLayeredAction(0) (vslot 0xB4), MapAndPlayPetSound(...)
    (vslot 0x81C)."""
    b.vm.reset_layered_action(0)


def state_cat_fighter(b, enter, exit_):
    """StateCatFighter::Execute 0x00495040 (state 0x52): the attacker, on top.  Enter: +0x3EA4 =
    0, +0x4B98 = 0, LookForward; +0x4B7C == 0 (the first fight state) -> ResetStack(2, 5),
    SupressNextAutoTransition, AttachSprite(+0x4B20, MapFromUBall(0x14), 0, +0x4B20's
    MapFromUBall(0x10), NULL, 1, 0), ResetLayeredAction(0), MapAndPlayPetSound(PickFrom2(0x20,
    0x18) [draw]); +0x4B7C = 1, +0x4B34 = GetCatFighterAction() [draw], +0x4BA0 = +0x4B78 =
    +0x49A0 = 0, +0x4B9C = rand2(-1, 1) [draw]; PushUAction(0x61), PushUAction(+0x4B34).  Exit:
    the next state 0x53 / 0x54 -> nothing; else CleanUpAfterCatFighting(0).
    Tick (not on the enter tick): the partner's state (+0x3D08 vslot 8) 0x52 -> ResetStack(2, 5),
    SupressNextAutoTransition, NewState(0x53) (the roles swap); not 0x53 -> NewState(0x54).  Then
    PopScript (vslot 0x484) still playing -> return; +0x49A0 = 5; crand(100) < 10 [draw] ->
    ResetLayeredAction(0), MapAndPlayPetSound(PickFrom3(0x37, 0x38, 0x18) [draw]).  Script end:
    the draw rect (vslot 0x32C) not inside the playpen (L < +0x2AC, R > +0x2B4, T < +0x2B0 or B >
    +0x2B8) -> +0x4BA0++; (crand(100) < 50 [draw] or +0x4BA0 > 2) and +0x4B78 > 3 ->
    NewState(0x54); both IsPointAboveHorizon1(own location x, own rect B) and (the partner's x,
    its rect B) (vslot 0x36C) -> NewState(0x54); else +0x4B34 = GetCatFighterAction() [draw],
    +0x4B9C != 0 -> +0x4B9C = PickFrom2(-1, 1) [draw]; PushUAction(+0x4B34); PopScript not done ->
    +0x4B78++."""
    rng = b.rng
    if enter:
        b.f3EA4 = 0
        b.f4B98 = 0
        b.look_forward()
        if not b.f4B7C:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            sp = b.f4B20
            p = _brain(sp)
            fb = p.map_from_uball(0x10) if p is not None else -1
            b.attach_sprite(sp, b.map_from_uball(0x14), 0, fb, None, 1, 0)
            _fight_hiss(b)
            b.map_and_play_pet_sound(b.pick_from2(0x20, 0x18))
        b.f4B7C = 1
        b.f4B34 = b.get_cat_fighter_action()
        b.f4BA0 = 0
        b.f4B78 = 0
        b.f49A0 = 0
        b.f4B9C = b.rand2(-1, 1)
        b.push_uaction(UA_HISS)
        b.push_uaction(b.f4B34)
    if exit_:
        if b.sm.next in (ST_CAT_FIGHTEE, ST_CAT_FIGHT_END):
            return
        b.clean_up_after_cat_fighting(0)
        return
    if not enter:
        ps = GSO._partner_state(b)
        if ps == ST_CAT_FIGHTER:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            b.new_state(ST_CAT_FIGHTEE)
            return
        if ps != ST_CAT_FIGHTEE:
            b.new_state(ST_CAT_FIGHT_END)
            return
    popped, r = b.pop_script()
    if popped:
        return
    b.f49A0 = 5
    if crand(rng, 100) < 0xA:
        _fight_hiss(b)
        b.map_and_play_pet_sound(pick_from3(b, 0x37, 0x38, 0x18))
    if not r & 1:
        return
    rc = b.get_sprite_draw_rect1(b.sprite)
    px0, py0, px1, py1 = b.pet.run.playpen
    if rc[0] < px0 or rc[2] > px1 or rc[1] < py0 or rc[3] > py1:
        b.f4BA0 += 1
    if (crand(rng, 100) < 0x32 or b.f4BA0 > 2) and b.f4B78 > 3:
        b.new_state(ST_CAT_FIGHT_END)
        return
    x0, _y0 = b.get_sprite_location1(b.sprite)
    b0 = rc[3]
    sp = b.f4B20
    x1, _y1 = b.get_sprite_location1(sp)
    b1 = b.get_sprite_draw_rect1(sp)[3]
    if b.is_point_above_horizon1(x0, b0) and b.is_point_above_horizon1(x1, b1):
        b.new_state(ST_CAT_FIGHT_END)
        return
    b.f4B34 = b.get_cat_fighter_action()
    if b.f4B9C != 0:
        b.f4B9C = b.pick_from2(-1, 1)
    b.push_uaction(b.f4B34)
    popped, _r = b.pop_script()
    if not popped:
        b.f4B78 += 1


def _fightee_grab_toy(b):
    """StateCatFightee's script end with nothing held (0x004956F2..0x004959AD): U = the union of
    the partner's GetSpriteDrawRect1 (vslot 0x32C) and the own GetDrawRect (vslot 0x28); GetAllToys(
    1, NULL, list, 1, 0) (vslot 0x388); for each entry while none was grabbed, non-NULL, whose
    location (vslot 0x31C) is in U (L <= x < R, T <= y < B): IsShelfHere0 (vslot 0x354), its host
    (dynamic_cast<AlpoSprite>(+0x3B68)) g_Case and not IsShelfMinimized0 (vslot 0x350) ->
    Oberon::MoveAlpoToHere(toy, -1), vx = rand2(-20, 20) [draw], vy = rand2(-20, 20) [draw], g_Case
    SetVelocity(vx, vy) (vslot 0x29C), g_Case PlaySoundIndex((rand() >> 2) % 7 + 5 [draw], 0,
    100, 0, 0) (vslot 0x2A8); then its host an Area -> AttachSprite(toy, MapFromUBall(3), 0, -1,
    NULL, 1, 0), grabbed, toy SetUsed(this) (vslot 0x278)."""
    run = b.pet.run
    r1 = b.get_sprite_draw_rect1(b.f4B20)
    r2 = b.sprite_rect(b.sprite)
    L, T = min(r2[0], r1[0]), min(r2[1], r1[1])
    R, B = max(r2[2], r1[2]), max(r2[3], r1[3])
    for t in b.get_all_toys(None, True, True):
        if t is None:
            continue
        x, y = b.get_sprite_location1(t)
        if not (L <= x < R and T <= y < B):
            continue
        case = b.case_sprite()
        if b.is_shelf_here() and case is not None and b.host_alpo_of(t) is case and not b.is_shelf_minimized():
            b.move_sprite_to_here(t)
            vx = b.rand2(-0x14, 0x14)
            vy = b.rand2(-0x14, 0x14)
            run.case.set_velocity(vx, vy)                      # g_Case vslot 0x29C
            run.case.play_sound(run, crand(b.rng, 7) + 5)      # g_Case vslot 0x2A8
        if b.is_sprite_directly_in_area(t):
            b.attach_sprite(t, b.map_from_uball(3), 0, -1, None, 1, 0)
            b.set_used(t)
            return


def state_cat_fightee(b, enter, exit_):
    """StateCatFightee::Execute 0x004954C0 (state 0x53): the cat underneath.  Enter: +0x3EA4 = 0,
    +0x4B78 = 0, LookForward; +0x4B7C == 0 -> ResetStack(2, 5), SupressNextAutoTransition, Fudger
    +0x1E0 SetFudgerNow(NormalizeAngle(the partner's +0x31F8 + 0x40)), ResetLayeredAction(0),
    MapAndPlayPetSound(PickFrom2(0x20, 0x18) [draw]); +0x4B7C = 1; +0x4B34 =
    MapCatFighterMasterToSlave(+0x4B20); non-zero -> PushUAction(it), PushUAction(0x61).  Exit:
    the next state 0x52 / 0x54 -> nothing; else CleanUpAfterCatFighting(0).
    Tick (the enter tick too): GetControlSprite (vslot 0x100) and crand(100) < 25 [draw; only
    when holding] -> DetachSprites(0x12C, 0x29A) (its angle draw).  The partner's state not 0x52
    -> NewState(0x54).  The partner's +0x49A0 != 0 -> Fudger +0x1E0 SetFudgerNow(NormalizeAngle(
    +0x31F8 + it)).  PopScript still playing -> return.  crand(100) < 10 [draw] ->
    ResetLayeredAction(0), MapAndPlayPetSound(PickFrom3(0x37, 0x38, 0x18) [draw]).  Script end:
    nothing held -> _fightee_grab_toy [draws]; +0x4B34 = MapCatFighterMasterToSlave(+0x4B20);
    crand(100) < 25 [draw] and +0x4B34 != 0 -> ResetStack(2, 5), SupressNextAutoTransition, the
    partner's DetachSprites(-1, 0x29A), AttachSprite(+0x4B20, MapFromUBall(0x14), 0, its
    MapFromUBall(0x10), NULL, 1, 0), NewState(0x52) (the roles swap); else +0x4B34 != 0 ->
    PushUAction(it), PopScript not done -> +0x4B78++; +0x4B34 == 0 -> +0x4B78++."""
    rng = b.rng
    sp = b.f4B20
    p = _brain(sp)
    if enter:
        b.f3EA4 = 0
        b.f4B78 = 0
        b.look_forward()
        if not b.f4B7C:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            b.set_fudger_now(FUDGER_ROTATION, norm_angle((p.f31F8 if p is not None else 0) + 0x40))
            _fight_hiss(b)
            b.map_and_play_pet_sound(b.pick_from2(0x20, 0x18))
        b.f4B7C = 1
        b.f4B34 = b.map_cat_fighter_master_to_slave(sp)
        if b.f4B34 != 0:
            b.push_uaction(b.f4B34)
            b.push_uaction(UA_HISS)
    if exit_:
        if b.sm.next in (ST_CAT_FIGHTER, ST_CAT_FIGHT_END):
            return
        b.clean_up_after_cat_fighting(0)
        return
    if b.get_control_sprite() is not None and crand(rng, 100) < 0x19:
        b.detach_sprites(0x12C, DETACH_ALL)
    if GSO._partner_state(b) != ST_CAT_FIGHTER:
        b.new_state(ST_CAT_FIGHT_END)
        return
    a = getattr(p, 'f49A0', 0) if p is not None else 0
    if a != 0:
        b.set_fudger_now(FUDGER_ROTATION, norm_angle(b.f31F8 + a))
    popped, r = b.pop_script()
    if popped:
        return
    if crand(rng, 100) < 0xA:
        _fight_hiss(b)
        b.map_and_play_pet_sound(pick_from3(b, 0x37, 0x38, 0x18))
    if not r & 1:
        return
    if b.get_control_sprite() is None:
        _fightee_grab_toy(b)
    b.f4B34 = b.map_cat_fighter_master_to_slave(sp)
    if crand(rng, 100) < 0x19 and b.f4B34 != 0:
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        if p is not None:
            p.detach_sprites(-1, DETACH_ALL)
        fb = p.map_from_uball(0x10) if p is not None else -1
        b.attach_sprite(sp, b.map_from_uball(0x14), 0, fb, None, 1, 0)
        b.new_state(ST_CAT_FIGHTER)
        return
    if b.f4B34 != 0:
        b.push_uaction(b.f4B34)
        popped, _r = b.pop_script()
        if popped:
            return
    b.f4B78 += 1


def state_cat_fight_end(b, enter, exit_):
    """StateCatFightEnd::Execute 0x00495B80 (state 0x54).  Enter: DetachSprites(-1, 0x29A),
    ResetStack(2, 5), SupressNextAutoTransition, PushUAction(0x111), ResetLayeredAction(0),
    MapAndPlayPetSound(PickFrom2(0x20, 0x18) [draw]).  Exit: CleanUpAfterCatFighting(1).  Tick (the
    enter tick too): PopScript done and the script ended -> CleanUpAfterCatFighting(1)."""
    if enter:
        b.detach_sprites(-1, DETACH_ALL)
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.push_uaction(UA_CAT_FIGHT_END)
        _fight_hiss(b)
        b.map_and_play_pet_sound(b.pick_from2(0x20, 0x18))
    if exit_:
        b.clean_up_after_cat_fighting(1)
        return
    popped, r = b.pop_script()
    if not popped and r & 1:
        b.clean_up_after_cat_fighting(1)


# --------------------------------------------------------------------------------------------
# StealToy

def goal_steal_toy_execute(b, g):
    """GoalStealToy::Execute 0x004EBC80 (goal 0x62; sp1 the toy, sp2 the dog holding it): +0x139 =
    1.  Status 0: plan 0x5E.  Status 3 -> 5.  Status 4 -> 5, then sp1 not held by the cursor
    (vslot 0x334) -> AddGoal(GoalToken(0xF ChewOnSprite, the goal's priority, sp1, Empty, -1, -1,
    -1)) (GoalManager vslot 0x10).  No draws."""
    g.f139 = 1
    st = g.status
    if st == 0:
        g.pt.plan = PLAN_STEAL_TOY
    elif st == 3:
        g.status = 5
    elif st == 4:
        g.status = 5
        if b.is_sprite_being_held_by_cursor1(g.sp1):
            return
        b.gm.add_goal(GM.GoalToken(GOAL_CHEW_ON_SPRITE, g.priority, g.sp1, EMPTY, -1, -1, -1))


def plan_steal_toy(b, pt):
    """PlanStealToy::Execute 0x00508710 (plan 0x5E; byte table 0x00508998 indexed by step - 8,
    dword table 0x0050896C; sp1 the toy, sp2 the dog holding it).  Status 0: status 1,
    SetupGoToStep(8) and return.
      2.0  ResetLocomoteVariables0, Fudger +0x20C8 SetFudgerNow(100), +0x3CB8 = MapFromUBall(0x17),
           +0x3D6C = 0x40, LocomoteToSprite1(sp1).
      2.1  +0x3D8C == 1 (blend align) -> SetupGoToStep(0xC) and return.
      2.2  SetupGoToStep(0x14) and return.
      3.0  goto = 8; ResetDockingVariables0, +0x3CB8 = MapFromUBall(0x17), BlendDockToSprite1(+0x4AE0)
           (vslot 0x638).
      3.2  SetupGoToStep(0x18) and return.     3.3  SetupGoToStep(0x14) and return.
      5.0  goto = 8; ResetDockingVariables0, +0x3CB8 = MapFromUBall(0x17), +0x3C78 = 0x19, +0x3C88
           = 0x80, +0x3C84 = -1; BounceDockToSpriteHeldBySprite2(sp1, sp2) (vslot 0x644).
      5.3  SetupGoToStep(8) and return.
      6.0  goto = 0x1C; StealToyFromSprite1(sp2) (vslot 0x6F0).
      7.0  reward + PlanSuccess, return.
    Tail (plan unchanged): phase 1 and sp1 in a container (vslot 0x35C) -> PlanFailure; phase 2 ->
    status 5 + UpdatePlan; phase 3 -> PlanFailure.  No draws of its own."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        gm.setup_go_to_step(pt, 8)
        return
    s = pt.step
    if s == 8:
        b.reset_locomote_variables0()
        b.set_fudger_now(FUDGER_20C8, 100)
        b.f3CB8 = b.map_from_uball(0x17)
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p1)
    elif s == 9:
        if b.f3D8C == 1:
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 0xA:
        gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0xC:
        pt.goto = 8
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(0x17)
        b.blend_dock_to_sprite1(b.f4AE0)
    elif s == 0xE:
        gm.setup_go_to_step(pt, 0x18)
        return
    elif s == 0xF:
        gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0x14:
        pt.goto = 8
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(0x17)
        b.f3C78 = 0x19
        b.f3C88 = 0x80
        b.f3C84 = -1
        b.bounce_dock_to_sprite_held_by_sprite2(pt.sp1, pt.sp2)
    elif s == 0x17:
        gm.setup_go_to_step(pt, 8)
        return
    elif s == 0x18:
        pt.goto = 0x1C
        b.steal_toy_from_sprite1(pt.sp2)
    elif s == 0x1C:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and b.is_sprite_in_container1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def state_steal_toy_attempt(b, enter, exit_):
    """StateStealToyAttempt::Execute 0x005196E0 (state 0x39).  Enter: +0x4AC0 (XTSmartPtr +0x4AB4)
    = the partner's (+0x4B20) +0x330C (what it holds at a ball); NULL -> SetPlanStepStatus(4) and
    return; else SetHeadTracking(1, +0x4AC0, 1, 0x9C4, 0) (vslot 0xDC), +0x303C = 4,
    PushUAction(0xD6).  Exit: nothing.  Tick (the enter tick too): PopScript still playing ->
    return; the partner's +0x330C not +0x4AC0 any more -> SetPlanStepStatus(4) and return.  Script
    end: IsPositionSafeToAttachSprite(+0x4AC0, MapFromUBall(3), 0x1E) (vslot 0x394) -> the
    partner's DetachSprites(-1, 0x29A) (its angle draw), AttachSprite(+0x4AC0, MapFromUBall(3), 1,
    -1, the partner, 1, 0), +0x4AC0 SetUsed(this), the partner PushEvent(0x2A, +0x4AC0, this),
    NewState(0x3A Tugger); else SetPlanStepStatus(4)."""
    sp = b.f4B20
    p = _brain(sp)
    if enter:
        b.f4AC0 = p.vm_sprite_330C() if p is not None else None
        if b.f4AC0 is None:
            b.set_plan_step_status(4)
            return
        b.set_head_tracking(1, b.f4AC0, 1, 0x9C4, 0)
        b.vm.head_track_acuteness = 4                           # +0x303C
        b.push_uaction(UA_STEAL_ATTEMPT)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    toy = b.f4AC0
    if (p.vm_sprite_330C() if p is not None else None) is not toy:
        b.set_plan_step_status(4)
        return
    if not r & 1:
        return
    if b.is_position_safe_to_attach_sprite(toy, b.map_from_uball(3), 0x1E):
        if p is not None:
            p.detach_sprites(-1, DETACH_ALL)
        b.attach_sprite(toy, b.map_from_uball(3), 1, -1, sp, 1, 0)
        b.set_used(toy)
        b.push_event_to(sp, EV_TOY_STOLEN, toy, b.sprite)
        b.new_state(ST_TUGGER)
        return
    b.set_plan_step_status(4)


def state_tugger(b, enter, exit_):
    """StateTugger::Execute 0x00518660 (state 0x3A): the dog that took the toy (StateStealToyAttempt)
    tugs.  Enter: GoalManager SetGoalProcessing(0), +0x3EA4 = 0, +0x4970 (tugging) = 1, LookForward,
    EyeTrackSprite1(+0x4B20) (vslot 0x678); |GetSpriteRotation1(this)| > 0x40 -> the z-fix on the
    partner (its XTSmartPtr +0x3B80 emptied, +0x3B90 = -1; this pet's = +0x4B20, +0x3B90 = 2,
    +0x3B7C = 1: goalface._nip_zfix); PushUAction(0x61), +0x4B34 = 0xCD, PushUAction(0xCD),
    MapAndPlayPetSound(0x26).  Exit: own +0x3B80 emptied, +0x3B90 = -1; the next state 0x3B / 0x3C ->
    nothing, else CleanUpAfterTugging(0) (vslot 0x604).
    Tick (the enter tick too): crand(100) < 0x19 [draw] -> MapAndPlayPetSound(0x26); the held sprite
    (+0x330C) with adj 5 == 100 -> its SetXYZRotation(0x29A, NormalizeAngle(GetSpriteRotation1(this)
    + +0x3CC0 + +0x320C), 0x29A, 1) (vslot 0x110; the compiler pushes the last two arguments before
    the GetSpriteRotation1 call).  PopScript (vslot 0x484) still playing -> return.  Not the enter
    tick: the partner's state 0x3A -> ResetStack(2, 5), SupressNextAutoTransition, +0x4B34 = 0xCF,
    PushUAction(0xCF), NewState(0x3B Tuggee); not 0x3B -> +0x4B34 = crand(100) < 0x32 [draw] ?
    0xD5 : 1 (`setge; dec; and 0xD4; inc`), NewState(0x3C TugEnd).  Then the partner's +0x4B34 0xDB
    with own +0x4B34 != 0xD9, or 0xDC with own != 0xDA -> ResetStack(2, 5), Supress.  Script end:
    +0x4B34 = 0xD9 / 0xDA for the partner's 0xDB / 0xDC, else crand(100) < 0x32 [draw] ? 0xCE :
    0xCD; PushUAction(+0x4B34), PopScript.
    +0x320C = the next BallState's head rotation (+0x31B8 + 0x54)."""
    sp = b.f4B20
    p = _brain(sp)
    if enter:
        b.gm.set_goal_processing(False)
        b.f3EA4 = 0
        b.f4970 = 1
        b.look_forward()
        b.eye_track_sprite1(sp)
        if abs(b.get_sprite_rotation1(b.sprite)) > 0x40:
            GFA._nip_zfix(b)
        b.push_uaction(UA_HISS)
        b.f4B34 = 0xCD
        b.push_uaction(0xCD)
        b.map_and_play_pet_sound(0x26)
    if exit_:
        if getattr(b, 'f3B8C', None) is not None:
            b.f3B80 = b.f3B8C = None
        b.f3B90 = -1
        if b.sm.next in (ST_TUGGEE, ST_TUG_END):
            return
        b.clean_up_after_tugging(0)
        return
    if crand(b.rng, 100) < 0x19:
        b.map_and_play_pet_sound(0x26)
    held = b.vm_sprite_330C()
    if held is not None and b.get_adj_value_of(held, 5) == 100:
        a = norm_angle(b.get_sprite_rotation1(b.sprite) + getattr(b, 'f3CC0', 0) + b.vm.nbs['head'][0])
        b.ev('sprite.setXYZRotation', held, 0x29A, a, 0x29A, 1)
        t = b.pet.run.beh.get(held['id']) if isinstance(held, dict) else None
        if t is not None and hasattr(t, 'body'):
            t.body(held).set_xyz_rotation(0x29A, a, 0x29A, True)
    popped, r = b.pop_script()
    if popped:
        return
    if not enter:
        ps = GSO._partner_state(b)
        if ps == ST_TUGGER:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            b.f4B34 = 0xCF
            b.push_uaction(0xCF)
            b.new_state(ST_TUGGEE)
            return
        if ps != ST_TUGGEE:
            b.f4B34 = 0xD5 if crand(b.rng, 100) < 0x32 else 1
            b.new_state(ST_TUG_END)
            return
    pa = getattr(p, 'f4B34', 0) if p is not None else 0
    if (pa == 0xDB and b.f4B34 != 0xD9) or (pa == 0xDC and b.f4B34 != 0xDA):
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
    if r & 1:
        if pa == 0xDB:
            b.f4B34 = 0xD9
        elif pa == 0xDC:
            b.f4B34 = 0xDA
        else:
            b.f4B34 = 0xCE if crand(b.rng, 100) < 0x32 else 0xCD
        b.push_uaction(b.f4B34)
        b.pop_script()


# --------------------------------------------------------------------------------------------
# Leftovers of EventPet / the event goals: GreetUser, AdoptionKitFaceoff

def goal_greet_user_execute(b, g):
    """GoalGreetUser::Execute 0x004DD040 (goal 0x25): +0x139 = 1.  Status 0: +0x138 = 1; mode 0:
    plan 0x23 GoToSprite, plan sp1 (XTSmartPtr +0x48) = g_CursorSprite, a28 = 0, a2c = +0x3E08,
    a30 = 1; mode 1: plan 0x36 Metascript, a28 = g_ShlGlobals+0x30 ? 0x18E : 0x258 (sic: `neg; sbb;
    and dl, 0x36; add 0x258` masks only the low byte of -1, so 0xFFFFFF36 + 0x258), a2c = 1, a30 =
    1.  Status 3 / 4: mode < 1 -> mode + 1, the active goal's status = 0, UpdateGoals; else 5.  No
    draws."""
    g.f139 = 1
    st = g.status
    if st == 0:
        g.f138 = 1
        if g.f3C == 0:
            g.pt.plan = PLAN_GO_TO_SPRITE
            g.pt.sp1 = b.cursor_sprite
            g.pt.a28 = 0
            g.pt.a2c = b.f3E08
            g.pt.a30 = 1
        elif g.f3C == 1:
            g.pt.plan = PLAN_METASCRIPT
            g.pt.a28 = 0x18E if b.shl_30() else 0x258
            g.pt.a2c = 1
            g.pt.a30 = 1
        return
    if 2 < st <= 4:
        if g.f3C < 1:
            g.f3C += 1
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        g.status = 5


def goal_adoption_kit_faceoff_execute(b, g):
    """GoalAdoptionKitFaceoff::Execute 0x004D40E0 (goal 1): +0x139 = 0; status 0 -> plan 1; status 3 /
    4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.pt.plan = PLAN_ADOPTION_KIT_FACEOFF
    elif 2 < g.status <= 4:
        g.status = 5


def plan_adoption_kit_faceoff(b, pt):
    """PlanAdoptionKitFaceoff::Execute 0x004F0540 (plan 1; byte table 0x004F0768, dword table
    0x004F0750; sp2 the other pet).  Status 0: status 1, plan +0x58 = 0.
      0.0  ResetLocomoteVariables0; (x, y) = GetSpriteLocation1(sp2); +0x3D6C = 0x80; XTSmartPtr
           +0x3DDC = sp2; LocomoteToPoint2(x + 0xC8, y + 0x64); plan unchanged -> LookAtSprite1(sp2)
           (vslot 0x6AC).
      1.0  ResetLocomoteVariables0, +0x3D6C = 0x40, LocomoteToSprite1(sp2).
      2.0  PlayUAction4(0x261, 0, sp2, sp2, 1).
      2.2  crand(100) < 0x4B [draw] -> SetupGoToStep(8) (2.0 again) and return.
      3.0  reward + PlanSuccess, return.
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        x, y = b.get_sprite_location1(sp2)
        b.f3D6C = 0x80
        b.f3DE8 = sp2
        b.locomote_to_point2(x + 0xC8, y + 0x64)
        if before != pt.plan:
            return
        b.look_at_sprite1(sp2)
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p2)
    elif s == 8:
        b.play_uaction4(0x261, 0, sp2, sp2, True)
    elif s == 0xA:
        if crand(b.rng, 100) < 0x4B:
            b.gm.setup_go_to_step(pt, 8)
            return
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


STATES = {ST_CAT_FIGHTER: state_cat_fighter,
          ST_CAT_FIGHTEE: state_cat_fightee,
          ST_CAT_FIGHT_END: state_cat_fight_end,
          ST_STEAL_TOY_ATTEMPT: state_steal_toy_attempt,
          ST_TUGGER: state_tugger}
PLANS = {PLAN_ADOPTION_KIT_FACEOFF: plan_adoption_kit_faceoff,
         PLAN_SCARE_PET: plan_scare_pet,
         PLAN_CAT_FIGHT: plan_cat_fight,
         PLAN_STEAL_TOY: plan_steal_toy}
GOAL_EXECUTES = {GOAL_SCARE_PET: goal_scare_pet_execute,
                 GOAL_CAT_FIGHT: goal_cat_fight_execute,
                 GOAL_STEAL_TOY: goal_steal_toy_execute,
                 GOAL_ADOPTION_KIT_FACEOFF: goal_adoption_kit_faceoff_execute}
# Registered by goaltricks (tools/goaltricks.py), not here; this module's self-test registers it for its own run.
HELD_BACK_GOALS = {GOAL_GREET_USER: goal_greet_user_execute}
HELD_BACK_PLANS = {}
OVERRIDES = ()


def merge_into(PB):
    """goalface.merge_into(PB) unless already done, then this module's mixin (OVERRIDES and what
    Brain lacks) and dicts."""
    if not all(k in PB.GOAL_EXECUTES for k in GFA.GOAL_EXECUTES):
        GFA.merge_into(PB)
    for k, v in vars(RivalMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

# name: (goal, lnz of the pet given the goal, lnz of the other (sp2), scene, (a28, a2c, a30),
#        the partner given the goal too (a28 0), the partner chews a toy first)
RIVAL_GOALS = {
    'scare-cats': (GOAL_SCARE_PET, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Family_Room', (1, -1, -1)),
    'scare-dogs': (GOAL_SCARE_PET, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Kitchen', (1, -1, -1)),
    'scare-cat-dog': (GOAL_SCARE_PET, GE.CALICO, GE.BULLDOG, 'Kitchen', (1, -1, -1)),
    'catfight': (GOAL_CAT_FIGHT, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Family_Room', (1, 0, -1)),
    'catfight-asked': (GOAL_CAT_FIGHT, 'Catz/Tabby/LNZ/TA.lnz', GE.CALICO, 'Back_Yard', (1, 0, -1), True),
    'steal-dogs': (GOAL_STEAL_TOY, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Family_Room', (-1, -1, -1), False, True),
    'greet-user': (GOAL_GREET_USER, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Family_Room', (-1, -1, -1)),
    'kit-faceoff': (GOAL_ADOPTION_KIT_FACEOFF, GE.BULLDOG, GE.CALICO, 'Family_Room', (-1, -1, -1)),
}
# The seeds run by default: on the others the pet given the goal is busy with a goal of higher
# priority when it is added (scare-cats 2 and 5: goal 0x34; scare-dogs 3; scare-cat-dog 2, 5, 6), so the
# forced goal never reaches slot 0.
RIVAL_SEEDS = {'scare-cats': (1, 3, 4), 'scare-dogs': (1, 4, 5), 'scare-cat-dog': (1, 4, 7)}


def _trace_draws(rng, log):
    """goalsocial._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goalrival.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest(name, seed=1, ticks=3000, verbose=True):
    """Two brain pets; the goal forced on the first (sp2 = the second); run until both pets have
    left it (or the ticks run out).  steal-dogs: the second dog is given ChewOnSprite on the
    scene's first toy and the steal is forced once it holds it."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    spec = RIVAL_GOALS[name]
    goal, lnz1, lnz2, scene, args = spec[:5]
    both = len(spec) > 5 and spec[5]
    chew = len(spec) > 6 and spec[6]
    run = SA.SceneRun(scene, None, seed)
    held = goal in HELD_BACK_GOALS
    if held:                                    # registered while the pets' registries are built
        PB.GOAL_EXECUTES.update(HELD_BACK_GOALS)
        PB.PLANS.update(HELD_BACK_PLANS)
    try:
        p1 = run.add_pet(os.path.join(S.ROOT, 'res', lnz1), [], (430, 600), brain=True)
        p2 = run.add_pet(os.path.join(S.ROOT, 'res', lnz2), [], (640, 610), brain=True)
    finally:
        if held:
            for k in HELD_BACK_GOALS:
                PB.GOAL_EXECUTES.pop(k, None)
            for k in HELD_BACK_PLANS:
                PB.PLANS.pop(k, None)
    b1, b2 = p1.brain, p2.brain
    b1.init_goalexec()
    b1.know_run_toys()
    b2.init_goalexec()
    b2.know_run_toys()
    for _ in range(3):
        run.step()
    draws = []
    _trace_draws(b1.rng, draws)
    out = {'name': name, 'seed': seed, 'plans': [], 'states': [], 'end': None, 'unported': set()}
    toy = None
    if chew:
        # the other dog already chews the Blue Dog Brush (goalexec 'chew-held'): in its mouth
        # (+0x330C), goal ChewOnSprite on it
        toy = next(t for t in SS.get_all_toys(b2, False, None, [], False, False)
                   if isinstance(t, dict) and t.get('toy') == 'Blue Dog Brush')
        b2.attach_sprite(toy, b2.map_from_uball(3), 0, -1, 0, 1, 0)
        b2.gm.add_goal(GM.GoalToken(GOAL_CHEW_ON_SPRITE, 100, toy, EMPTY, -1, -1, -1))
    else:
        b1.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b2.sprite, args[0], args[1], args[2]))
    if both:
        b2.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b1.sprite, 0, 1, -1))
    if verbose:
        print('== %s (%s / %s, %s) seed %d' % (name, lnz1.split('/')[1], lnz2.split('/')[1], scene, seed))
    last = None
    nrun = len(run.events)
    seen = False
    for _t in range(ticks):
        d0 = len(draws)
        if chew and _t == 1:
            # its Filter's priority 0x62: with 100, HandleUserTugging's "a goal of priority >= 100"
            # ends the tug with CleanUpAfterTugging(0) and goal processing stays off
            b1.gm.add_goal(GM.GoalToken(goal, 0x62, toy, b2.sprite, -1, -1, -1))
        run.step()
        raw = [(i, a) for (_tk, i, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for _i, e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
            elif e[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                out['unported'].add(tuple(e[1:3]))
        gs = (b1.gm.goals[0], b2.gm.goals[0])
        for g in gs:
            if g.goal == goal and g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
        key = tuple((g.goal, g.status, g.f3C, g.pt.plan, g.pt.step) for g in gs) + (b1.sm.cur, b2.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d %s | states %02X %02X | draws %s' % (
                run.tick, '  '.join('g%3d st%d m%d p%3d %2d.%d' % (
                    g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4))
                    for g in gs), b1.sm.cur, b2.sm.cur, GE._fmt_draws(draws[d0:])))
        last = key
        busy = any(g.goal == goal for g in gs)
        seen = seen or busy
        if seen and not busy:
            out['end'] = run.tick
            break
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(RIVAL_GOALS):
        for seed in seeds or RIVAL_SEEDS.get(name, (1, 2, 3)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)
                   or (u[0] == 'state.unported' and u[1] in STATES)]
            print('  -> plans %s states %s, ended %s, own draws %d, unported %s' % (
                r['plans'], ' '.join('%X' % v for v in r['states']), r['end'], len(r['own_draws']),
                sorted(r['unported'])))
            if r['end'] is None or bad:
                print('  !! %s seed %d: %s' % (name, seed, 'not ended' if r['end'] is None else bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
