#!/usr/bin/env python3
"""Carrying a pet and the newborn's goals (docs/reverse-engineering/notes/infant.md; mirror: faithful/goalinfant.js).
Transcribed from the disassembly of `Petz 4.exe`:

  goals   0x0A GoalCarryPet::Execute 0x004D60C0, 0x27 GoalGroomCapturedSprite::Execute 0x004DD7B0,
          0x4B GoalPutToBed::Execute 0x004E56B0, 0x1C GoalFierceInfant::Execute 0x004DAC60,
          0x63 GoalSuckleSprite::Execute 0x004ECDD0
  plans   0x0A PlanCarryPet::Execute 0x004F2B20, 0x24 PlanGroomCapturedSprite::Execute 0x004F9AD0,
          0x47 PlanPutToBed::Execute 0x005025E0, 0x1D PlanFierceInfant::Execute 0x004F7670,
          0x5F PlanSuckleSprite::Execute 0x005089F0
  states  0x16 StateCarryPetDock::Execute 0x00498010, 0x43 StateSucklingStand::Execute 0x00515320,
          5 StateNewbornCrawl::Execute 0x004C4720,
          0x44 StateSucklingOnBack::Execute 0x005158B0
  pet     CarryPetDockToPet1 0x0048E580 (vslot 0x64C), SuckleSprite1 0x0048FC90, ILoveYouMom
          0x0051E6D0 (vslot 0x984), GetPetDoor 0x004F33E0 (petcase pick_door)

The baby's side of being carried (StateHeld 0x004A4040's carried branches) is in tools/pethand.py.

CarryPet (a28 1: the pet is already carried, walk somewhere and drop it; a2c 1: pick it up and
stop there; a30 1: play UAction 2 between the pick-ups): walk to sp2, wait and watch it, dock
(state 0x16), pick it up (UAction 0x4C), carry it to sp1 (or, a28 1, near the pet door / the screen
centre, else a random point), drop it (0x4E).  GroomCapturedSprite (a mother with a newborn):
CarryPet (a2c 1, a30 1), PlanGroomCapturedSprite (0x5C, 0x195, put down with 0x5A), CarryPet
(a28 1).  PutToBed: CarryPet (a2c 1) unless already carried, then the mother's plan 0x47 docks to
the bed, drops the baby in it, and adds PutToBed (a28 0) to the baby, whose plan 0x47 waits for the
mother to reach step 3 and plays its side.

FierceInfant (a28 1 the initiator) adds FierceInfant (a28 0) to sp2; both run plan 0x1D: the
initiator waits for sp2 to be in plan 0x1D, walks to sp1, docks and plays 0x1D1 twice, then stays at
5.1; sp2 walks to it and plays 0x1B0 until the initiator's step reaches 9.0 (it never does: the
original's plan never sets steps 6..12 from 5.x).

SuckleSprite (sp1 the Milk Bottle the user holds, goalfilters' filter): a newborn waits and watches
the bottle (5.0) until it is within 0x14 of its mouth, an older pet walks to it first (0.0, 1.1:
GetOtherSuitablePet not already suckling); SuckleSprite1 -> StateSucklingStand (0x43: UAction
0x118, a newborn 0x1AF; let go of by the user, a cat that is not a newborn takes it in its mouth and
rolls over: StateSucklingOnBack 0x44, UAction 0x11A) until full (biorhythm 1 > 0x5F and a draw).
The distances to the bottle are GetToyDistFromPetMouth / GetHandDistFromPetMouth (ToySprite3D
0x005698D0 / 0x00569980; PORT: a sprite without ballz, in self-tests only: its location to the
pet's mouth ball).

Every rand() draw is made in the original's order and documented where it is made.
SetPetIAmCarrying (vslot 0x724) and the held pet's UpdateShiftSprite are tools/goalexec.py's; a
GetBallPoint on another pet (vslot 0xF8) is tools/locomote.py's get_ball_point (that pet's drawer).

Self-test: `python tools/goalinfant.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import locomote as LO  # noqa: E402
import petsensors as PS  # noqa: E402
from goalexec import EMPTY, _plan_tail, _reward_and_succeed, crand  # noqa: E402

cdiv = GM.c_div

# PetGoalName / PetPlanName / PetState
GOAL_CARRY_PET = 0x0A
GOAL_ENTER_PET_DOOR = 0x1A
GOAL_FIERCE_INFANT = 0x1C
GOAL_FOLLOW_SPRITE = 0x1D
GOAL_GO_TO_SPRITE = 0x23
GOAL_GROOM_CAPTURED_SPRITE = 0x27
GOAL_PAUSE = 0x45
GOAL_PUT_TO_BED = 0x4B
GOAL_SUCKLE_SPRITE = 0x63
PLAN_CARRY_PET = 0x0A
PLAN_FIERCE_INFANT = 0x1D
PLAN_GROOM_CAPTURED_SPRITE = 0x24
PLAN_PUT_TO_BED = 0x47
PLAN_SUCKLE_SPRITE = 0x5F
PLAN_SWAT_SPRITE = 0x61
ST_CARRY_PET_DOCK = 0x16
ST_SUCKLING_STAND = 0x43            # StateSucklingStand 0x00515320
ST_SUCKLING_ON_BACK = 0x44          # StateSucklingOnBack 0x005158B0
ST_NEWBORN_CRAWL = 5                # StateNewbornCrawl 0x004C4720
DETACH_ALL = 0x29A


def _brain(sp):
    return PS.brain_of(sp)


def _phase(pt):
    return GM.c_rem(pt.step, 4)


def _rect_intersects(r, s):
    """XTRect intersection test as inlined (0x004F2C7C): s.L < r.R, s.T < r.B, s.R > r.L, s.B > r.T."""
    return s[0] < r[2] and s[1] < r[3] and s[2] > r[0] and s[3] > r[1]


class InfantMixin:
    """PetSprite members of carrying a pet and of the newborn's goals."""

    def carry_pet_dock_to_pet1(self, sp):
        """PetSprite::CarryPetDockToPet1 0x0048E580 (vslot 0x64C): +0x4B20 (XTSmartPtr +0x4B14) =
        sp, ResetStack(0, 5), NewState(0x16) (StateCarryPetDock).  No draws."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_CARRY_PET_DOCK)

    def suckle_sprite1(self, sp):
        """PetSprite::SuckleSprite1 0x0048FC90: +0x4B20 = sp, ResetStack(0, 5), NewState(0x43)
        (StateSucklingStand).  No draws."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_SUCKLING_STAND)

    def i_love_you_mom(self, goal):
        """PetSprite::ILoveYouMom 0x0051E6D0 (vslot 0x984)(goal): m = the g_PetSpriteList pet whose
        +0x3698 is +0x4906 (the mother; NULL is not tested: the original calls through it);
        m's GoalManager DeleteAllGoalsBeyondIndex(-1, 0) (vslot 0x34), m DetachSprites(-1, 0x29A);
        by goal: 0x1D -> m AddGoal(FollowSprite 0x1D, 0x63, Empty, this, 0, 0x1CF, -1); 0x45 ->
        AddGoal(Pause, 0x63, Empty, Empty, 3, -1, -1); 0xA -> AddGoal(CarryPet, 0x63, Empty, this, 0,
        0, 0) and on into 0x1A (no break in the original); 0x1A -> AddGoal(CarryPet, 0x64, Empty,
        this, 0, 1, -1) and AddGoal(EnterPetDoor 0x1A, 0x63, Empty, this, -1, -1, -1); anything
        else -> AddGoal(GoToSprite 0x23, 0x63, Empty, this, -1, -1, -1).  Then m LookAtSprite1(this)
        (vslot 0x6AC).  No draws.  PORT: no mother -> nothing (the
        original reads NULL+0x3D54 at 0x0051E725 and crashes)  [ORIG-BUG OB-400]"""
        m = self.find_pet_by_id(self.f4906)
        if m is None:
            self.ev('unported', 'ILoveYouMom without a mother', goal)
            return
        me = self.sprite
        m.gm.delete_all_goals_beyond_index(-1, False)
        m.detach_sprites(-1, DETACH_ALL)
        T = GM.GoalToken
        if goal == GOAL_FOLLOW_SPRITE:
            m.gm.add_goal(T(GOAL_FOLLOW_SPRITE, 0x63, EMPTY, me, 0, 0x1CF, -1))
        elif goal == GOAL_PAUSE:
            m.gm.add_goal(T(GOAL_PAUSE, 0x63, EMPTY, EMPTY, 3, -1, -1))
        elif goal in (GOAL_CARRY_PET, GOAL_ENTER_PET_DOOR):
            if goal == GOAL_CARRY_PET:
                m.gm.add_goal(T(GOAL_CARRY_PET, 0x63, EMPTY, me, 0, 0, 0))
            m.gm.add_goal(T(GOAL_CARRY_PET, 0x64, EMPTY, me, 0, 1, -1))
            m.gm.add_goal(T(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, me, -1, -1, -1))
        else:
            m.gm.add_goal(T(GOAL_GO_TO_SPRITE, 0x63, EMPTY, me, -1, -1, -1))
        m.look_at_sprite1(me)


# --------------------------------------------------------------------------------------------
# StateCarryPetDock

def state_carry_pet_dock(b, enter, exit_):
    """StateCarryPetDock::Execute 0x00498010 (state 0x16): docking the mouth to +0x4B20's ball
    MapFromUBall(2).  Enter: +0x3CB0/+0x3CB4 = +0x4B20's GetBallPoint(its MapFromUBall(2)) (its
    vslots 0xF8 / 0xE8); the shelf here (vslot 0x354) and IsSpriteJuxtaposedWithShelf1(+0x4B20, 1)
    != IsSpriteJuxtaposedWithShelf1(this, 1) -> +0x4B34 = 1; else +0x4B80 = +0x3CB0, +0x4B84 =
    +0x3CB4 - 0x14, script alignBallToPtSetup(MapFromUBall(3), +0x4B80, +0x4B84), +0x4B34 = 0x45;
    PushUAction(+0x4B34).  Exit: nothing.  Tick (the enter tick too): ArePointsTooFarApart(+0x4B20's
    ball-2 point now, (+0x3CB0, +0x3CB4), 15) (vslot 0x3DC: |dx| or |dy| > 15) ->
    SetPlanStepStatus(4); PopScript popped -> return; cue 0: the draw rect moved by +0x4B80 - own
    ball MapFromUBall(3) point (vslot 0x2C); script end: +0x4B34 == 1 -> status 4, else 3.
    No draws."""
    sp = b.f4B20
    if enter:
        o = _brain(sp)
        idx = o.map_from_uball(2) if o is not None else -1
        b.f3CB0, b.f3CB4 = b.get_ball_point(sp, idx)
        across = False
        if b.is_shelf_here():
            j = b.is_sprite_juxtaposed_with_shelf1(sp, 1)
            across = j != b.is_sprite_juxtaposed_with_shelf1(b.sprite, 1)
        if across:
            b.f4B34 = 1
        else:
            b.f4B80 = (b.f3CB0, b.f3CB4 - 0x14)
            b.vm.push_script_elements(GE.V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(3), b.f4B80[0], b.f4B80[1],
                                      GE.END)
            b.f4B34 = 0x45
        b.push_uaction(b.f4B34)
    if exit_:
        return
    o = _brain(sp)
    idx = o.map_from_uball(2) if o is not None else -1
    px, py = b.get_ball_point(sp, idx)
    if abs(px - b.f3CB0) > 0xF or abs(py - b.f3CB4) > 0xF:
        b.set_plan_step_status(4)
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        qx, qy = b.get_ball_point(b.sprite, b.map_from_uball(3))
        rc = b.get_sprite_draw_rect1(b.sprite)
        dx, dy = b.f4B80[0] - qx, b.f4B80[1] - qy
        b.set_draw_rect([rc[0] + dx, rc[1] + dy, rc[2] + dx, rc[3] + dy])
    if r & 1:
        b.set_plan_step_status(4 if b.f4B34 == 1 else 3)


# --------------------------------------------------------------------------------------------
# CarryPet

def goal_carry_pet_execute(b, g):
    """GoalCarryPet::Execute 0x004D60C0 (goal 0xA): +0x139 = 0.  Status 0: plan 0xA, plan a28 /
    a2c = the goal's, a30 = 0 (the plan's sprites are the goal's from UpdateGoals).  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.pt.plan = PLAN_CARRY_PET
        g.pt.a28 = g.a28
        g.pt.a2c = g.a2c
        g.pt.a30 = 0
    elif g.status in (3, 4):
        g.status = 5


def _carry_offscreen_test(b, pt):
    """0.1 / 1.1: own draw rect (vslot 0x32C) off g_ShlGlobals+0x2AC -> +0x6C =
    IfOffscreenThenAnimateOnscreen (vslot 0x4CC); nonzero -> SetupGoToStep(0x10), True."""
    if not _rect_intersects(b.get_sprite_draw_rect1(b.sprite), b.screen()):
        pt.f6C = int(bool(b.if_offscreen_then_animate_onscreen()))
        if pt.f6C:
            b.gm.setup_go_to_step(pt, 0x10)
            return True
    return False


def _held_or_contained(b, sp):
    """sp != g_EmptySprite and (IsSpriteInContainer1(sp) (vslot 0x35C) or
    GetSpriteHoldingSprite1(sp) (vslot 0x340) != g_EmptySprite) (0x004F2F2E, 0x004F317A).  What holds
    nothing answers NULL (0x005268CF), never g_EmptySprite: every sprite counts as held, so the pet
    never carries the other to sp1.  [ORIG-BUG OB-340]"""
    return sp is not EMPTY


def plan_carry_pet(b, pt):
    """PlanCarryPet::Execute 0x004F2B20 (plan 0xA; sp2 the pet carried, sp1 where to (or empty);
    +0x58 dock tries; byte +0x6C the offscreen flag; byte table 0x004F33AC, dword table 0x004F3360,
    steps 0..0x24).  Status 0: status 1, pet byte +0x4B9A = 0, +0x6C = 0; a28 == 1 ->
    SetupGoToStep(0x10) and return.
     0.0 +0x58 = 0 [ORIG-BUG OB-62], ResetLocomoteVariables0, +0x3DA8 = 1, +0x3D70 = 2, LocomoteToSprite1(sp2).
     0.1 the offscreen test.  0.2 a2c == 1 -> step 2.0.
     1.0 WaitAndWatchSprite3(sp2, 1, 1).
     1.1 sp2's pose (+0x302C) is its MapFromUNeutral(1), (2) or (0x17), or sp2 GetIsNewborn ->
         ResetStack(0, 5), step 2.0; else the offscreen test.
     1.2 step ticks/14 > 15 -> PlanFailure, else step 1.0.
     2.0 ResetDockingVariables0, CarryPetDockToPet1(sp2).  2.3 +0x58 += 1; > 3 -> PlanFailure,
         else step 0.
     3.0 goto 0, ResetPickUpVariables0, PickUpSprite4(sp2, 0x4C, 0, 0).  3.2 a2c == 1 -> a30 == 1
         ? step 7.0 : step 9.0.  3.3 ticks/14 < 20 -> step 0, else PlanFailure.
     4.0 goto 0; sp1 held or contained -> sp1 = g_EmptySprite; ResetLocomoteVariables0, +0x3DA8 =
         1, byte +0x3D78 = 1; sp1 set: +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1).  Else a28 ==
         1: the pet door (GetPetDoor: one crand(n) over the doors when there are any) rect centre,
         else g_ShlGlobals+0x2AC's; x += PickFrom2(rand2(-100, -50), rand2(50, 100)) [draws
         rand2(50, 100), rand2(-100, -50), PickFrom2], then y the same [3 draws]; x - L <= 300 ->
         x += 300; R - x <= 300 -> x -= 300; y likewise with T / B; +0x3D88 = 9, +0x3D60 = +0x3E08,
         +0x6C -> byte +0x3D74 = 1; LocomoteToPoint2(x, y).  Else LocomoteToPoint2(rand2(L, R),
         rand2(T, B)) [draws: y's first].
     4.1 sp1 held or contained -> sp1 = Empty, step 4.0; step ticks/14 > 8 and a28 == 1 -> 5.0.
     5.0 goto 0, DropSprite2(0x4E, 0).
     6.0 sp1 set -> sp2 PushEvent(0x15, sp1, Empty) (vslot 0x77C); reward + success.
     7.0 crand(100) < 50 [draw] -> LookAtUser; PlayUAction4(2, 0, sp1, sp2, 1).
     8.0 ResetPickUpVariables0, LookForward, +0x3CC8 = MapFromUBall(0x14), sp2 byte +0x4B99 = 1,
         PickUpSprite4(sp2, 0x5C, 0, 0).
     9.0 reward + success.
    Tail (plan unchanged): phase 1 and (IsSpriteInContainer1(sp2), IsSpriteBeingHeldByCursor1(sp2)
    or sp2 byte +0x3E10) -> PlanFailure; phase 2 -> status 5 + UpdatePlan; phase 3 ->
    PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        b.f4B9A = 0
        pt.f6C = 0
        if pt.a28 == 1:
            gm.setup_go_to_step(pt, 0x10)
            return
    s = pt.step
    sp1, sp2 = pt.sp1, pt.sp2
    o2 = _brain(sp2)
    if s == 0:
        pt.f58 = 0
        b.reset_locomote_variables0()
        b.f3DA8 = 1
        b.f3D70 = 2
        b.locomote_to_sprite1(pt.p2)
    elif s == 1:
        if _carry_offscreen_test(b, pt):
            return
    elif s == 2:
        if pt.a2c == 1:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 4:
        b.wait_and_watch_sprite3(sp2, 1, 1)
    elif s == 5:
        pose_ok = False
        if o2 is not None:
            sp_pose = o2.vm.start_pose                                    # sp2 +0x302C
            pose_ok = (sp_pose == o2.map_from_uneutral(1) or sp_pose == o2.map_from_uneutral(2)
                       or sp_pose == o2.map_from_uneutral(0x17))
        if pose_ok or b.get_is_newborn_of(sp2):
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 8)
            return
        if _carry_offscreen_test(b, pt):
            return
    elif s == 6:
        if pt.step_ticks14 > 0xF:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        b.reset_docking_variables0()
        b.carry_pet_dock_to_pet1(sp2)
    elif s == 11:
        pt.f58 += 1
        if pt.f58 > 3:  # [ORIG-BUG OB-24]
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0)
        return
    elif s == 12:
        pt.goto = 0
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(sp2, 0x4C, 0, 0)
    elif s == 14:
        if pt.a2c == 1:
            gm.setup_go_to_step(pt, 0x1C if pt.a30 == 1 else 0x24)
            return
    elif s == 15:
        if pt.ticks14 < 0x14:
            gm.setup_go_to_step(pt, 0)
        else:
            gm.plan_failure()
        return
    elif s == 16:
        pt.goto = 0
        if _held_or_contained(b, sp1):
            pt.sp1 = sp1 = EMPTY
        b.reset_locomote_variables0()
        b.f3DA8 = 1
        b.f3D78 = 1
        if sp1 is not None and sp1 is not EMPTY:
            b.f3D60 = cdiv(b.f3E08, 2)
            b.locomote_to_sprite1(pt.p1)
        elif pt.a28 == 1:
            L, T, R, B = b.screen()
            door = b.pick_door()                                           # GetPetDoor 0x004F33E0
            if door is None:
                x, y = cdiv(L + R, 2), cdiv(T + B, 2)
            else:
                dr = door.rect                                             # the door's +0x3C70
                x, y = cdiv(dr[0] + dr[2], 2), cdiv(dr[1] + dr[3], 2)
            hi = b.rand2(50, 100)
            lo = b.rand2(-100, -50)
            x += b.pick_from2(lo, hi)
            hi = b.rand2(50, 100)
            lo = b.rand2(-100, -50)
            y += b.pick_from2(lo, hi)
            if x - L <= 0x12C:
                x += 0x12C
            if R - x <= 0x12C:
                x -= 0x12C
            if y - T <= 0x12C:
                y += 0x12C
            if B - y <= 0x12C:
                y -= 0x12C
            b.f3D88 = 9
            b.f3D60 = b.f3E08
            if pt.f6C:
                b.f3D74 = 1
            b.locomote_to_point2(x, y)
        else:
            L, T, R, B = b.screen()
            y = b.rand2(T, B)
            x = b.rand2(L, R)
            b.locomote_to_point2(x, y)
    elif s == 17:
        if _held_or_contained(b, sp1):
            pt.sp1 = EMPTY
            gm.setup_go_to_step(pt, 0x10)
            return
        if pt.step_ticks14 > 8 and pt.a28 == 1:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 20:
        pt.goto = 0
        b.drop_sprite2(0x4E, EMPTY)
    elif s == 24:
        if sp1 is not None and sp1 is not EMPTY and o2 is not None:
            o2.push_event(0x15, sp1, EMPTY)
        _reward_and_succeed(b)
        return
    elif s == 28:
        if crand(b.rng, 100) < 0x32:
            b.look_at_user()
        b.play_uaction4(2, 0, sp1, sp2, True)
    elif s == 32:
        b.reset_pick_up_variables0()
        b.look_forward()
        b.f3CC8 = b.map_from_uball(0x14)
        if o2 is not None:
            o2.f4B99 = 1
        b.pick_up_sprite4(sp2, 0x5C, 0, 0)
    elif s == 36:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    ph = _phase(pt)
    if ph == 1:
        if (b.is_sprite_in_container1(sp2) or b.is_sprite_being_held_by_cursor1(sp2)
                or (o2 is not None and o2.f3E10)):
            gm.plan_failure()
    elif ph == 2:
        pt.status = 5
        gm.update_plan(pt)
    elif ph == 3:
        gm.plan_failure()


# --------------------------------------------------------------------------------------------
# GroomCapturedSprite

def _set_plan(g, plan, sp1, sp2, a28, a2c, a30):
    g.pt.plan = plan
    if sp1 is not False:
        g.pt.sp1 = sp1
    if sp2 is not False:
        g.pt.sp2 = sp2
    if a28 is not None:
        g.pt.a28, g.pt.a2c, g.pt.a30 = a28, a2c, a30


def goal_groom_captured_sprite_execute(b, g):
    """GoalGroomCapturedSprite::Execute 0x004DD7B0 (goal 0x27; sp2 the newborn; +0x3C the stage):
    +0x139 = 1.  Status 0: +0x138 = 1; stage 0: DetachSprites(-1, 0x29A), plan 0xA CarryPet, plan
    sp2 = sp2, (a28, a2c, a30) = (0, 1, 1); stage 1: LookAtSprite1(sp2), plan 0x24, sp2,
    (0x195, 1, 0); stage 2: plan 0xA, sp2, (1, 0, 0).  Status 3: stage < 2 -> stage + 1, the active
    goal's status 0, UpdateGoals (GM vslot 0x14); else DetachSprites(-1, 0x29A), status 5.
    Status 4: DetachSprites, status 5.  No draws."""
    g.f139 = 1
    gm = b.gm
    if g.status == 0:
        g.f138 = 1
        if g.f3C == 0:
            b.detach_sprites(-1, DETACH_ALL)
            _set_plan(g, PLAN_CARRY_PET, False, g.sp2, 0, 1, 1)
        elif g.f3C == 1:
            b.look_at_sprite1(g.sp2)
            _set_plan(g, PLAN_GROOM_CAPTURED_SPRITE, False, g.sp2, 0x195, 1, 0)
        elif g.f3C == 2:
            _set_plan(g, PLAN_CARRY_PET, False, g.sp2, 1, 0, 0)
    elif g.status == 3:
        if g.f3C < 2:
            g.f3C += 1
            gm.active_goal_token().status = 0
            gm.update_goals()
            return
        b.detach_sprites(-1, DETACH_ALL)
        g.status = 5
    elif g.status == 4:
        b.detach_sprites(-1, DETACH_ALL)
        g.status = 5


def plan_groom_captured_sprite(b, pt):
    """PlanGroomCapturedSprite::Execute 0x004F9AD0 (plan 0x24; byte table 0x004F9C14, dword table
    0x004F9C00, steps 0..0xC).  Status 0 -> 1.  0.0 PlayUAction4(0x5C, 0, sp1, sp2, 1).  1.0
    LookAtSprite1(sp2), PlayUAction4(0x195, 0, sp1, sp2, 1).  2.0 ResetPickUpVariables0,
    PickUpSprite4(sp2, 0x5A, 0, 0).  3.0 reward + success.  Tail: phases 2 / 3.  No draws."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.play_uaction4(0x5C, 0, pt.sp1, pt.sp2, True)
    elif s == 4:
        b.look_at_sprite1(pt.sp2)
        b.play_uaction4(0x195, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(pt.sp2, 0x5A, 0, 0)
    elif s == 12:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# PutToBed

def goal_put_to_bed_execute(b, g):
    """GoalPutToBed::Execute 0x004E56B0 (goal 0x4B; the mother: sp1 the bed, sp2 the baby, a28 1;
    the baby: sp1 = sp2 = the mother, a28 0): +0x139 = 1.  Status 0: +0x138 = 1;
    IsSpriteInStrongContainer1(sp1) (vslot 0x360) -> status 5, return; the stage (+0x3C): a28 == 0
    -> 2; IsSpriteInContainer1(sp1) -> 0; GetPetIAmCarrying() == sp2 -> 2; else 1.  Stage 0:
    DetachSprites(-1, 0x29A), plan 0x61 SwatSprite, plan sp1 = sp1; 1: DetachSprites, plan 0xA
    CarryPet, plan sp2 = sp2, (0, 1, 0); 2: plan 0x47, plan sp2 / sp1 = the goal's, a28 / a2c / a30
    the goal's.  Status 3: stage < 2 -> the active goal's status 0, UpdateGoals; else EyesNormal
    (vslot 0x3BC), status 5.  Status 4: DetachSprites(-1, 0x29A), EyesNormal, status 5.
    No draws."""
    g.f139 = 1
    gm = b.gm
    if g.status == 0:
        g.f138 = 1
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if g.a28 == 0:
            g.f3C = 2
        elif b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        else:
            g.f3C = 2 if b.get_pet_i_am_carrying() is g.sp2 else 1
        if g.f3C == 0:
            b.detach_sprites(-1, DETACH_ALL)
            _set_plan(g, PLAN_SWAT_SPRITE, g.sp1, False, None, None, None)
        elif g.f3C == 1:
            b.detach_sprites(-1, DETACH_ALL)
            _set_plan(g, PLAN_CARRY_PET, False, g.sp2, 0, 1, 0)
        elif g.f3C == 2:
            _set_plan(g, PLAN_PUT_TO_BED, g.sp1, g.sp2, g.a28, g.a2c, g.a30)
    elif g.status == 3:
        if g.f3C < 2:
            gm.active_goal_token().status = 0
            gm.update_goals()
            return
        b.eyes_normal()
        g.status = 5
    elif g.status == 4:
        b.detach_sprites(-1, DETACH_ALL)
        b.eyes_normal()
        g.status = 5


def plan_put_to_bed(b, pt):
    """PlanPutToBed::Execute 0x005025E0 (plan 0x47; byte table 0x00502B04, dword table
    0x00502AD0, steps 0..0x1A).  Status 0: status 1; a28 == 1 -> sp2's GoalManager AddGoal(GoalToken(
    PutToBed 0x4B, the active goal's priority, this, this, 0, 0, 0)); else SetupGoToStep(0x18) and
    return.
     0.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1).
     0.1 step ticks/14 >= 20 -> step 2.0.
     1.0 goto 0, ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x3CB8 = MapFromUBall(0x1C),
         +0x3C88 = rand2(0x20, 0x40) [draw], +0x3C78 = 0x14, BounceDockToSprite2(sp1, -1).
     1.1 step ticks/14 >= 15 -> step 2.0.  1.3 -> step 0.
     2.0 sp2's +0x3B80 (XTSmartPtr) = sp1, its +0x3B90 = sp1 ? 3 : -1; DropSprite2(0x4E, 0).
     3.0 crand(100) >= 1 [draw], or sp2 GetIsNewborn, or own GetIsNewborn ->
         PlayMaltoUAction4(0x163, 0x164, 0, sp2), else (0x161, 0x162, 0, sp2).
     4.0 a28 == 0 -> PlayUAction4(0x1C7, 0, sp1, sp2, 1); else step 5.0.
     5.0 reward + success.
     6.0 goto 0, WaitAndWatchSprite3(sp2, 0x1B, 1).
     6.1 sp2's active plan step (its goal +0x78) >= 0xC -> step 3.0; step ticks/14 > 10 ->
         PlanFailure; else SetupGoToStep(0x18) (the same step: the watch restarts every tick).
     6.2 -> step 6.0.
    Tail (plan unchanged): phase 1: sp2's active goal is not PutToBed -> PlanFailure; a28 == 1 and
    (step < 8 and GetPetIAmCarrying() != sp2, or sp1 in a container (vslot 0x35C) or held (vslot
    0x340)) -> PlanFailure.  Phase 2: status 5 + UpdatePlan.  Phase 3: sp2 ResetStack(0, 5),
    PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 != 1:
            gm.setup_go_to_step(pt, 0x18)
            return
        a = gm.active_goal_token()
        b.add_goal_to(pt.sp2, GM.GoalToken(GOAL_PUT_TO_BED, a.priority, b.sprite, b.sprite, 0, 0, 0))
    s = pt.step
    sp1, sp2 = pt.sp1, pt.sp2
    o2 = _brain(sp2)
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D60 = cdiv(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p1)
    elif s == 1:
        if pt.step_ticks14 >= 0x14:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 4:
        pt.goto = 0
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                      # Fudger::SetFudgerNow 0x00443F50
        b.f3CB8 = b.map_from_uball(0x1C)
        b.f3C88 = b.rand2(0x20, 0x40)
        b.f3C78 = 0x14
        b.bounce_dock_to_sprite2(sp1, -1)
    elif s == 5:
        if pt.step_ticks14 >= 0xF:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 7:
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 8:
        if o2 is not None:
            o2.f3B80 = o2.f3B8C = sp1                           # XTSmartPtr +0x3B80, its object +0x3B8C
            o2.f3B90 = 3 if sp1 is not None else -1
        b.drop_sprite2(0x4E, EMPTY)
    elif s == 12:
        r = crand(b.rng, 100)
        if r >= 1 or b.get_is_newborn_of(sp2) or b.get_is_newborn():         # 0x0050287D jge
            b.play_malto_uaction4(0x163, 0x164, 0, sp2)
        else:
            b.play_malto_uaction4(0x161, 0x162, 0, sp2)
    elif s == 16:
        if pt.a28 == 0:
            b.play_uaction4(0x1C7, 0, sp1, sp2, True)
        else:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 20:
        _reward_and_succeed(b)
        return
    elif s == 24:
        pt.goto = 0
        b.wait_and_watch_sprite3(sp2, 0x1B, 1)
    elif s == 25:
        og = b.get_active_goal_of(sp2)
        if og is not None and og.pt.step >= 0xC:
            gm.setup_go_to_step(pt, 0xC)
        elif pt.step_ticks14 > 0xA:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0x18)
        return
    elif s == 26:
        gm.setup_go_to_step(pt, 0x18)
        return
    if before != pt.plan:
        return
    ph = _phase(pt)
    if ph == 1:
        og = b.get_active_goal_of(sp2)
        if og is None or og.goal != GOAL_PUT_TO_BED:
            gm.plan_failure()
            return
        if pt.a28 == 1:
            if pt.step < 8 and b.get_pet_i_am_carrying() is not sp2:
                gm.plan_failure()
                return
            if b.is_sprite_in_container1(sp1) or b.get_sprite_holding_sprite1(sp1) is not EMPTY:
                gm.plan_failure()
                return
    elif ph == 2:
        pt.status = 5
        gm.update_plan(pt)
    elif ph == 3:
        b.reset_stack_of(sp2, 0, 5)
        gm.plan_failure()


# --------------------------------------------------------------------------------------------
# FierceInfant / SuckleSprite (the goals)

def goal_fierce_infant_execute(b, g):
    """GoalFierceInfant::Execute 0x004DAC60 (goal 0x1C): +0x139 = 0.  Status 0: +0x138 = 1, plan
    0x1D, plan a28 = a2c = a30 = the goal's a28.  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_FIERCE_INFANT
        g.pt.a28 = g.pt.a2c = g.pt.a30 = g.a28
    elif g.status in (3, 4):
        g.status = 5


def goal_suckle_sprite_execute(b, g):
    """GoalSuckleSprite::Execute 0x004ECDD0 (goal 0x63): +0x139 = 0.  Status 0: plan 0x5F.
    Status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.pt.plan = PLAN_SUCKLE_SPRITE
    elif g.status in (3, 4):
        g.status = 5


def _same_plan(b, sp, plan):
    """sp's active goal's plan (its goal +0x44) == plan."""
    og = b.get_active_goal_of(sp)
    return og is not None and og.pt.plan == plan


def plan_fierce_infant(b, pt):
    """PlanFierceInfant::Execute 0x004F7670 (plan 0x1D; byte table 0x004F7C90, dword table
    0x004F7C48, steps 0..0x3A).  Status 0: status 1; a28 == 1 -> sp2's GoalManager AddGoal(
    GoalToken(FierceInfant 0x1C, the active goal's priority, this, this, 0, 0, 0)); else
    SetupGoToStep(0x34) and return.
     0.0 +0x58 = 0, WaitAndWatchSprite3(sp2, 0x1E9, 0).
     0.1 sp2's active plan is this plan -> step 1.0; else step ticks/14 > 15 -> PlanFailure.
     0.2 -> step 0.
     1.0 ResetLocomoteVariables0, byte +0x3D75 = 0, +0x3D60 = +0x3E08, +0x3D6C = 0x20, +0x303C = 4,
         LocomoteToSprite1(sp1).
     2.0 goto 0, ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x4AF0 at
         GetSpriteLocation1(sp1), +0x3CB8 = MapFromUBall(0x18), a = NormalizeAngle(
         GetAngleBetweenSprites2(this, sp1) + 0x80); |a - GetSpriteRotation1(this)| > 0x19 ->
         +0x3C88 = a; BounceDockToSprite2(+0x4AF0, -1).  2.3 -> step 1.0.
     3.0 EyesWideOpen, PlayUAction4(0x1D1, 0, sp1, sp2, 1).
     4.0 EyesMean, PlayUAction4(0x1D1, 0, sp1, sp2, 1).
     6.0 byte +0x4B9A = 1, LookForward, PlayUAction4(0x56, 0, sp1, Empty, 1).
     7.0 PlayUAction4(0x1FE, 0, sp1, sp2, 1).
     8.0 ResetDockingVariables0; p = sp2's GetBallPoint(its MapFromUBall(0x10)); GetSpriteRotation1(
         sp2) > 0 -> +0x3C88 = 0x28, p.x += 15, else +0x3C88 = -0x28, p.x -= 15; +0x4AF0 at p;
         BounceDockToSprite2(+0x4AF0, -1).
     9.0 PlayMaltoUAction4(0x15F, 0x160, 0, sp2).
     12.0 reward + success.
     13.0 EyesNormal, ResetLocomoteVariables0, byte +0x3D75 = 1, +0x3D60 = +0x3E08 / 2, +0x3DB4 =
         sp2's MapFromUBall(0x11), +0x3D6C = 0x20, LocomoteToSprite1(sp2).
     14.0 PlayUAction4(0x1B0, 0, sp1, sp2, 1).
     14.1 sp2's active plan is this plan and its step (+0x78) >= 0x24 -> ResetStack(0, 5), step 9.0.
     14.2 -> step 13.0.
    (5.0, 10.0, 11.0 have no case: the plan sits in their phase 1.)  Tail (plan unchanged): phase
    1: IsSpriteInContainer1(sp1), IsSpriteBeingHeldByCursor1(sp2), sp2 byte +0x3E10, or sp2's
    active plan not this plan -> PlanFailure; phase 2: status 5 + UpdatePlan; phase 3: PlanFailure.
    No draws."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 != 1:
            gm.setup_go_to_step(pt, 0x34)
            return
        a = gm.active_goal_token()
        b.add_goal_to(pt.sp2, GM.GoalToken(GOAL_FIERCE_INFANT, a.priority, b.sprite, b.sprite, 0, 0, 0))
    s = pt.step
    sp1, sp2 = pt.sp1, pt.sp2
    o2 = _brain(sp2)
    if s == 0:
        pt.f58 = 0
        b.wait_and_watch_sprite3(sp2, 0x1E9, 0)
    elif s == 1:
        if _same_plan(b, sp2, pt.plan):
            gm.setup_go_to_step(pt, 4)
            return
        if pt.step_ticks14 > 0xF:
            gm.plan_failure()
            return
    elif s == 2:
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 11:
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = b.f3E08
        b.f3D6C = 0x20
        b.vm.head_track_acuteness = 4                           # +0x303C
        b.locomote_to_sprite1(pt.p1)
    elif s == 8:
        pt.goto = 0
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                      # Fudger::SetFudgerNow 0x00443F50
        x, y = b.get_sprite_location1(sp1)
        b.f4AF0.place(x, y)
        b.f3CB8 = b.map_from_uball(0x18)
        a = GE.norm_angle(b.get_angle_between_sprites2(b.sprite, sp1) + 0x80)
        if abs(a - b.get_sprite_rotation1(b.sprite)) > 0x19:
            b.f3C88 = a
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 12:
        b.eyes_wide_open()
        b.play_uaction4(0x1D1, 0, sp1, sp2, True)
    elif s == 16:
        b.eyes_mean()
        b.play_uaction4(0x1D1, 0, sp1, sp2, True)
    elif s == 24:
        b.f4B9A = 1
        b.look_forward()
        b.play_uaction4(0x56, 0, sp1, EMPTY, True)
    elif s == 28:
        b.play_uaction4(0x1FE, 0, sp1, sp2, True)
    elif s == 32:
        b.reset_docking_variables0()
        idx = o2.map_from_uball(0x10) if o2 is not None else -1
        x, y = b.get_ball_point(sp2, idx)
        if b.get_sprite_rotation1(sp2) > 0:
            b.f3C88 = 0x28
            x += 0xF
        else:
            b.f3C88 = -0x28
            x -= 0xF
        b.f4AF0.place(x, y)
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 36:
        b.play_malto_uaction4(0x15F, 0x160, 0, sp2)
    elif s == 48:
        _reward_and_succeed(b)
        return
    elif s == 52:
        b.eyes_normal()
        b.reset_locomote_variables0()
        b.f3D75 = 1
        b.f3D60 = cdiv(b.f3E08, 2)
        b.f3DB4 = o2.map_from_uball(0x11) if o2 is not None else -1
        b.f3D6C = 0x20
        b.locomote_to_sprite1(pt.p2)
    elif s == 56:
        b.play_uaction4(0x1B0, 0, sp1, sp2, True)
    elif s == 57:
        og = b.get_active_goal_of(sp2)
        if og is not None and og.pt.plan == pt.plan and og.pt.step >= 0x24:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x24)
            return
    elif s == 58:
        gm.setup_go_to_step(pt, 0x34)
        return
    if before != pt.plan:
        return
    ph = _phase(pt)
    if ph == 1:
        if (b.is_sprite_in_container1(sp1) or b.is_sprite_being_held_by_cursor1(sp2)
                or (o2 is not None and o2.f3E10) or not _same_plan(b, sp2, pt.plan)):
            gm.plan_failure()
    elif ph == 2:
        pt.status = 5
        gm.update_plan(pt)
    elif ph == 3:
        gm.plan_failure()


# --------------------------------------------------------------------------------------------
# SuckleSprite (the newborn and the milk bottle the user holds)

def _toy_dist_from_pet_mouth(b, sp, hand=False):
    """sp vslot 0x308 ToySprite3D::GetToyDistFromPetMouth 0x005698D0(this): ftol(distance) between
    the toy's ball +0x3C70 and this pet's ball MapFromUBall(toy vslot 0x318 GetSnapToUBall()); hand:
    vslot 0x30C GetHandDistFromPetMouth 0x00569980, the cursor instead of the toy's ball.  A scene
    ToySprite3D's own (tools/toybeh/_toy_sprite3d.py).  PORT: any other sprite (a self-test
    stand-in) measures its location to this pet's mouth ball (MapFromUBall(3)), truncated."""
    import math
    run = getattr(getattr(b, 'pet', None), 'run', None)
    beh = run.beh.get(sp.get('id')) if run is not None and isinstance(sp, dict) else None
    if beh is not None and hasattr(beh, 'toy_dist_from_pet_mouth') and sp.get('ballz') is not None \
            and isinstance(b.sprite, dict) and hasattr(b.sprite.get('pet'), 'xb'):
        if hand:
            return beh.hand_dist_from_pet_mouth(run, sp, b.sprite)
        return beh.toy_dist_from_pet_mouth(run, sp, b.sprite)
    x, y = b.get_sprite_location1(sp)
    mx, my = b.get_ball_point(b.sprite, b.map_from_uball(3))
    return int(math.sqrt(float((x - mx) ** 2 + (y - my) ** 2)))


def _other_pet_suckling(b):
    """GetOtherSuitablePet(&p, -1) (vslot 0x428) and GetPetCurrentState1(p) (vslot 0x714) is 0x43
    or 0x44."""
    p = b.get_other_suitable_pet()
    if p is None:
        return False
    o = _brain(p)
    return o is not None and o.sm.cur in (ST_SUCKLING_STAND, ST_SUCKLING_ON_BACK)


def plan_suckle_sprite(b, pt):
    """PlanSuckleSprite::Execute 0x005089F0 (plan 0x5F; sp1 the milk bottle, sp2 the cursor; byte
    table 0x00508E84, dword table 0x00508E54, steps 0..0x16).  Status 0: a newborn (vslot 0x45C) ->
    SetupGoToStep(0x14) and return; else status 1.
     0.0 DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3D64 = -0x40, +0x3D6C = +0x3D68 =
         0x40, byte +0x3D74 = crand(100) < 50 [draw], LocomoteToSprite1(sp1).
     1.0 WaitAndWatchSprite3(sp1, 1, 0).
     1.1 sp1 not held by the cursor (vslot 0x334) -> PlanFailure; IsLocomotionTargetReached(sp1)
         (vslot 0x524) != 1 -> step 0; sp1's GetToyDistFromPetMouth(this) < 20 and no other pet
         suckling -> step 2.0.
     1.2 -> step 1.0.
     2.0 goto 0, SuckleSprite1(sp1) (vslot 0x6F4: state 0x43).
     2.2 GetPetBiorhythm2(this, 1) < 0x5F or a newborn -> step 4.0.
     3.0 PlayUAction4(0x194, 0, sp1, sp2, 1).
     4.0 reward + success.
     5.0 WaitAndWatchSprite3(sp1, 0x1AD, 0).
     5.1 sp1 not held by the cursor -> PlanFailure; the distance < 20 and no other pet suckling ->
         step 2.0.
     5.2 -> step 5.0.
    Tail (plan unchanged): phase 1 and IsSpriteInContainer1(sp1) -> PlanFailure; phases 2 / 3."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        if b.get_is_newborn():
            gm.setup_go_to_step(pt, 0x14)
            return
        pt.status = 1
    s = pt.step
    sp1 = pt.sp1
    if s == 0:
        b.detach_sprites(-1, DETACH_ALL)
        b.reset_locomote_variables0()
        b.f3D64 = -0x40
        b.f3D6C = 0x40
        b.f3D68 = 0x40
        b.f3D74 = int(crand(b.rng, 100) < 0x32)
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        b.wait_and_watch_sprite3(sp1, 1, 0)
    elif s == 5:
        if not b.is_sprite_being_held_by_cursor1(sp1):
            gm.plan_failure()
            return
        if not b.is_locomotion_target_reached(sp1):
            gm.setup_go_to_step(pt, 0)
            return
        if _toy_dist_from_pet_mouth(b, sp1) < 0x14 and not _other_pet_suckling(b):
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 6:
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        pt.goto = 0
        b.suckle_sprite1(sp1)
    elif s == 10:
        if b.get_pet_biorhythm2(1) < 0x5F or b.get_is_newborn():
            gm.setup_go_to_step(pt, 0x10)
            return
    elif s == 12:
        b.play_uaction4(0x194, 0, sp1, pt.sp2, True)
    elif s == 16:
        _reward_and_succeed(b)
        return
    elif s == 20:
        b.wait_and_watch_sprite3(sp1, 0x1AD, 0)
    elif s == 21:
        if not b.is_sprite_being_held_by_cursor1(sp1):
            gm.plan_failure()
            return
        if _toy_dist_from_pet_mouth(b, sp1) < 0x14 and not _other_pet_suckling(b):
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 22:
        gm.setup_go_to_step(pt, 0x14)
        return
    if before != pt.plan:
        return
    ph = _phase(pt)
    if ph == 1:
        if b.is_sprite_in_container1(sp1):
            gm.plan_failure()
    elif ph == 2:
        pt.status = 5
        gm.update_plan(pt)
    elif ph == 3:
        gm.plan_failure()


def _toy_vars(sp):
    return sp.setdefault('vars', {}) if isinstance(sp, dict) else {}


def _show_or_hide_ball(b, sp, ball, show):
    """XBallz::ShowOrHideBall 0x0042C730 on sp's ballz (+0x3080; tools/draw_pet.py), and an event."""
    import draw_pet as DP
    DP.show_or_hide_ball(sp, ball, show)
    b.ev('ballz.showOrHideBall', 'self' if sp is b.sprite else (sp.get('id') if isinstance(sp, dict) else sp),
         ball, show)


def _suckle_script_end(b, ua):
    """StateSucklingStand 0x005156DC / StateSucklingOnBack 0x00515A42: the script end.  +0x4B78 % 10
    == 0 -> PetJustAteSomething(the bottle) (vslot 0x4BC); full = GetPetBiorhythm2(this, 1) > 0x5F
    and crand(100) < (GetTraitValue2(this, 0) >= 30 ? 20 : 5) [draw only when > 0x5F]; +0x4B78 += 1;
    full and +0x4B78 > 10 -> SetPlanStepStatus(3), True.  Else crand(100) [draw] picks the eyes and
    the UAction is pushed (`ua` does that; the stand and the back differ there)."""
    if b.f4B78 % 10 == 0:
        b.pet_just_ate_something(b.f4A90)
    full = False
    if b.get_pet_biorhythm2(1) > 0x5F:
        lim = 0x14 if b.get_trait_value2(b.sprite, 0) >= 0x1E else 5
        full = crand(b.rng, 100) < lim
    b.f4B78 += 1
    if full and b.f4B78 > 10:
        b.set_plan_step_status(3)
        return True
    ua(crand(b.rng, 100))
    b.pop_script()
    return False


def state_suckling_stand(b, enter, exit_):
    """StateSucklingStand::Execute 0x00515320 (state 0x43; +0x4B20 the bottle).  Enter: +0x4A90
    (XTSmartPtr +0x4A84) = +0x4B20; the bottle's +0x3CA8 = this, +0x3CAC = 3; ShowOrHideBall(own
    MapFromUBall(0x13), 0), the bottle's ShowOrHideBall(3, 0); the bottle's +0x3B80 = this, +0x3B90 =
    2; LookAtSprite1(g_CursorSprite); +0x4B78 = 0; +0x4B34 = newborn ? 0x1AF : 0x118,
    PushUAction(+0x4B34).  Exit: the bottle's +0x3CA8 / +0x3CAC = 0, +0x3B80 = NULL, +0x3B90 = -1;
    unless the next state is 0x44: the bottle's PlayFoleySound(5, -1) (vslot 0x2AC) and
    ShowOrHideBall(3, 1), own ShowOrHideBall(MapFromUBall(0x13), 1); then Fudgers +0x578 / +0x630 /
    +0x6E8 Reset, a newborn -> EyesClosed.
    Tick: d = the bottle's GetHandDistFromPetMouth(this) (vslot 0x30C); not a newborn, +0x4B34 !=
    0x119 and (d > 0x4B or rand2(0, 200) == 1 [draw only when d <= 0x4B]) -> ResetStack(1, 5),
    Fudger +0x1E0 SetAimRate(100), script targetSprite(the cursor's id +0x3698, +0x3E08, +0x3E0C,
    3), +0x4B34 = 0x119, PushUAction(0x119), script targetSprite(0, 0, 0, 0), the bottle's
    PlayFoleySound(0, -1).  d > 100 -> SetPlanStepStatus(4).  A dog, no g_ShlGlobals+0x30 or a
    newborn: the bottle not held by the cursor -> status 4.  A cat (with +0x30, not newborn) whose
    bottle is not held by the cursor: AttachSprite(the bottle, MapFromUBall(0x13), 0, -1, 0, 1, 0)
    (vslot 0x398), ResetStack(1, 5), NewState(0x44).  PopScript; script end: _suckle_script_end
    (eyes: crand(100) >= 20 and not a newborn -> EyesNormal, else EyesClosed; +0x4B34 = newborn ?
    0x1AF : 0x118, PushUAction) then PopScript.  The bottle's
    distance: _toy_dist_from_pet_mouth."""
    import hold
    toy = b.f4A90 if not enter else None
    if enter:
        b.f4A90 = toy = b.f4B20
        v = _toy_vars(toy)
        v['s3CA8'] = b.sprite
        v['s3CAC'] = 3
        _show_or_hide_ball(b, b.sprite, b.map_from_uball(0x13), 0)
        _show_or_hide_ball(b, toy, 3, 0)
        hold.set_zfix(toy, b.sprite, 2)
        b.look_at_sprite1(b.cursor_sprite)
        b.f4B78 = 0
        b.f4B34 = 0x1AF if b.get_is_newborn() else 0x118
        b.push_uaction(b.f4B34)
    if exit_:
        if toy is not None:
            v = _toy_vars(toy)
            v['s3CA8'] = 0
            v['s3CAC'] = 0
            hold.set_zfix(toy, None, -1)
        if b.sm.next != ST_SUCKLING_ON_BACK:
            if toy is not None:
                b.sprite_play_foley_sound(toy, 5, -1)
                _show_or_hide_ball(b, toy, 3, 1)
            _show_or_hide_ball(b, b.sprite, b.map_from_uball(0x13), 1)
        b.ev('fudger.reset', 0x578)
        b.ev('fudger.reset', 0x630)
        b.ev('fudger.reset', 0x6E8)
        if b.get_is_newborn():
            b.eyes_closed()
        return
    d = _toy_dist_from_pet_mouth(b, toy, hand=True)              # vslot 0x30C, 0x00515504
    if not b.get_is_newborn() and b.f4B34 != 0x119:
        if d > 0x4B or b.rand2(0, 0xC8) == 1:
            b.reset_stack(1, 5)
            b.ev('fudger.setAimRate', 0x1E0, 100)
            b.vm.push_script_elements(GE.V_TARGET_SPRITE, b.sprite_token(b.cursor_sprite), b.f3E08, b.f3E0C, 3,
                                      GE.END)                        # the cursor's word +0x3698
            b.f4B34 = 0x119
            b.push_uaction(0x119)
            b.vm.push_script_elements(GE.V_TARGET_SPRITE, 0, 0, 0, 0, GE.END)
            b.sprite_play_foley_sound(toy, 0, -1)
    if d > 0x64:
        b.set_plan_step_status(4)
        return
    cat_ok = b.get_adj_value(1) != 1 and b.shl_30() and not b.get_is_newborn()
    held = b.is_sprite_being_held_by_cursor1(toy)
    if not cat_ok and not held:
        b.set_plan_step_status(4)
        return
    if not held:
        b.attach_sprite(toy, b.map_from_uball(0x13), 0, -1, 0, 1, 0)
        b.reset_stack(1, 5)
        b.new_state(ST_SUCKLING_ON_BACK)
        return
    popped, r = b.pop_script()
    if popped or not (r & 1):
        return

    def ua(roll):
        if roll >= 0x14 and not b.get_is_newborn():
            b.eyes_normal()
        else:
            b.eyes_closed()
        b.f4B34 = 0x1AF if b.get_is_newborn() else 0x118
        b.push_uaction(b.f4B34)
    _suckle_script_end(b, ua)


def state_suckling_on_back(b, enter, exit_):
    """StateSucklingOnBack::Execute 0x005158B0 (state 0x44; +0x4A90 the bottle, attached to this
    cat's ball MapFromUBall(0x13)).  Enter: +0x4B78 = 0; the bottle's +0x3CA8 = this, +0x3CAC = 3;
    LookForward; ShowOrHideBall(own MapFromUBall(0x13), 0), the bottle's ShowOrHideBall(3, 0); the
    bottle's PlayFoleySound(0, -1); PushUAction(0x11A).  Exit: DetachSprites(-1, 0x29A);
    ShowOrHideBall(own MapFromUBall(0x13), 1); the bottle (if any): +0x3CA8 / +0x3CAC = 0,
    PlayFoleySound(5, -1), ShowOrHideBall(3, 1).  Tick: the bottle held by the cursor ->
    ResetStack(1, 5), SetPlanStepStatus(4).  PopScript; script end: _suckle_script_end (eyes:
    crand(100) < 20 -> EyesClosed, else EyesNormal; PushUAction(0x11A)) then PopScript."""
    toy = b.f4A90
    if enter:
        b.f4B78 = 0
        v = _toy_vars(toy)
        v['s3CA8'] = b.sprite
        v['s3CAC'] = 3
        b.look_forward()
        _show_or_hide_ball(b, b.sprite, b.map_from_uball(0x13), 0)
        _show_or_hide_ball(b, toy, 3, 0)
        b.sprite_play_foley_sound(toy, 0, -1)
        b.push_uaction(0x11A)
    if exit_:
        b.detach_sprites(-1, DETACH_ALL)
        _show_or_hide_ball(b, b.sprite, b.map_from_uball(0x13), 1)
        if toy is not None:
            v = _toy_vars(toy)
            v['s3CA8'] = 0
            v['s3CAC'] = 0
            b.sprite_play_foley_sound(toy, 5, -1)
            _show_or_hide_ball(b, toy, 3, 1)
        return
    if b.is_sprite_being_held_by_cursor1(toy):
        b.reset_stack(1, 5)
        b.set_plan_step_status(4)
        return
    popped, r = b.pop_script()
    if popped or not (r & 1):
        return

    def ua(roll):
        if roll < 0x14:
            b.eyes_closed()
        else:
            b.eyes_normal()
        b.push_uaction(0x11A)
    _suckle_script_end(b, ua)


# ---------------------------------------------------------------------------------------------
# StateNewbornCrawl (5): the newborn crawls to its mother (CrawlToSprite1 0x0048E580: +0x3DD8 =
# +0x4B30 = the mother)

def _crawl_sign(v):
    """v / |v| (0 stays 0), as 0x004C4942.."""
    return 0 if v == 0 else (1 if v > 0 else -1)


def _crawl_toward(b, x, y, tx, ty):
    """ArePointsTooFarApart((x, y), (tx, ty), 5) 0x00530990 (|dx| > 5 or |dy| > 5) -> SetDrawPoint
    (vslot 0x38) 3 px toward (tx, ty) on each axis."""
    if abs(x - tx) > 5 or abs(y - ty) > 5:
        b.alpo_set_draw_point(x - 3 * _crawl_sign(x - tx), y - 3 * _crawl_sign(y - ty))
        return True
    return False


def _crawl_mother_flag(b):
    """+0x4B30's +0x4B9C == -5 (the mother's field read as it is)."""
    o = _brain(b.f4B30)
    return o is not None and getattr(o, 'f4B9C', 0) == -5


def _crawl_turn_ua(b, rot):
    """0x004C4A3A / 0x004C4854 (after the window is set): rot beyond the window's far side ->
    +0x3DC4 = 0x22, +0x4BA4 = -2; before its near side -> 0x21, +2.  The window is (+0x4B9C,
    +0x4BA0) when the mother's +0x4B9C is -5, else (+0x4BA0, +0x4B9C)."""
    hi, lo = (b.f4B9C, b.f4BA0) if _crawl_mother_flag(b) else (b.f4BA0, b.f4B9C)
    if rot > hi:
        b.f3DC4 = 0x22
        b.f4BA4 = -2
    elif rot < lo:
        b.f3DC4 = 0x21
        b.f4BA4 = 2


def state_newborn_crawl(b, enter, exit_):
    """StateNewbornCrawl::Execute 0x004C4720 (5).  Enter: +0x3DC4 = 0, +0x4B9A = 0, +0x4BA4 = 0,
    +0x3E24 = 0; A = the mother's (+0x3DD8) GetBallPoint(this MapFromUBall(0x10)) + (0, 10), B / C
    = her balls MapFromUBall(6) / (8); +0x4B9C = Normalize(PtToPtAngle(B, A) + 0x80), +0x4BA0 =
    Normalize(PtToPtAngle(C, A) + 0x80); the mother's +0x4B9C == -5 -> +0x4B9C -= 0x14, +0x4BA0 +=
    0x14, else +0x4BA0 -= 0x14, +0x4B9C += 0x14; the turn (_crawl_turn_ua); 3 px toward A
    (_crawl_toward); +0x3DC4 still 0 -> 0x21 + (crand(100) >= 50); PushUAction(+0x3DC4).  Exit:
    SetTargetSprite(NULL).  Tick: PopScript; at a script end +0x4B9A -> SetPlanStepStatus(3)
    and done, else the turn, 3 px toward her RAW ball 0x10 + (0, 10) (sic: no MapFromUBall),
    +0x3DC4 0 -> the draw (never: enter set it), PushUAction(+0x3DC4), BumpAnyToys.  Then +0x4BA4
    != 0: +0x4B9A = 0; every 4th tick (+0x3E24) crand(100) < 0x46 -> a = Normalize(rot + +0x4BA4),
    Fudger +0x1E0 SetFudgerNow(a), a strictly inside the window -> +0x4BA4 = 0, +0x4B9A = 1;
    +0x4BA4 == 0 -> +0x4B9A = 1.  Then A again (MapFromUBall(0x10)): too far -> +0x4B9A = 0 and
    every 4th tick crand(100) < 0x3C -> 3 px toward it; else +0x4B9A = 1.  +0x3E24++ (not when
    the script was popped)."""
    m = b.f3DD8
    if enter:
        b.f3DC4 = 0
        b.f4B9A = 0
        b.f4BA4 = 0
        b.f3E24 = 0
        ax, ay = b.get_ball_point(m, b.map_from_uball(0x10))
        ay += 0xA
        bp = b.get_ball_point(m, b.map_from_uball(6))
        cp = b.get_ball_point(m, b.map_from_uball(8))
        b.f4B9C = GE.norm_angle(LO.pt_to_pt_angle(bp, (ax, ay)) + 0x80)
        b.f4BA0 = GE.norm_angle(LO.pt_to_pt_angle(cp, (ax, ay)) + 0x80)
        rot = b.get_sprite_rotation1(b.sprite)
        if _crawl_mother_flag(b):
            b.f4B9C -= 0x14
            b.f4BA0 += 0x14
        else:
            b.f4BA0 -= 0x14
            b.f4B9C += 0x14
        _crawl_turn_ua(b, rot)
        x, y = b.get_sprite_location1(b.sprite)
        _crawl_toward(b, x, y, ax, ay)
        if b.f3DC4 == 0:
            b.f3DC4 = 0x21 + (1 if crand(b.rng, 100) >= 0x32 else 0)
        b.push_uaction(b.f3DC4)
    if exit_:
        b.ev('setTargetSprite', None)                           # vslot 0xD8
        return
    popped, flags = b.pop_script()
    if popped:
        return
    if flags & 1:
        if b.f4B9A:
            b.set_plan_step_status(3)                           # GoalManager vslot 0x5C
            return
        _crawl_turn_ua(b, b.get_sprite_rotation1(b.sprite))
        tx, ty = b.get_ball_point(m, 0x10)
        x, y = b.get_sprite_location1(b.sprite)
        _crawl_toward(b, x, y, tx, ty + 0xA)
        if b.f3DC4 == 0:
            b.f3DC4 = 0x21 + (1 if crand(b.rng, 100) >= 0x32 else 0)
        b.push_uaction(b.f3DC4)
        b.bump_any_toys()
    if b.f4BA4 != 0:
        b.f4B9A = 0
        if GM.c_rem(b.f3E24, 4) == 0 and crand(b.rng, 100) < 0x46:
            a = GE.norm_angle(b.get_sprite_rotation1(b.sprite) + b.f4BA4)
            b.ev('fudger.setNow', 0x1E0, a)                     # Fudger::SetFudgerNow 0x00443F50
            b.f4B9A = 0
            hi, lo = (b.f4B9C, b.f4BA0) if _crawl_mother_flag(b) else (b.f4BA0, b.f4B9C)
            if lo < a < hi:
                b.f4BA4 = 0
                b.f4B9A = 1
    else:
        b.f4B9A = 1
    ax, ay = b.get_ball_point(m, b.map_from_uball(0x10))
    ay += 0xA
    x, y = b.get_sprite_location1(b.sprite)
    if abs(x - ax) > 5 or abs(y - ay) > 5:
        b.f4B9A = 0
        if GM.c_rem(b.f3E24, 4) == 0 and crand(b.rng, 100) < 0x3C:
            _crawl_toward(b, x, y, ax, ay)
            b.f4B9A = 0
    else:
        b.f4B9A = 1
    b.f3E24 += 1


STATES = {ST_CARRY_PET_DOCK: state_carry_pet_dock,
          ST_SUCKLING_STAND: state_suckling_stand,
          ST_SUCKLING_ON_BACK: state_suckling_on_back,
          ST_NEWBORN_CRAWL: state_newborn_crawl}
PLANS = {PLAN_CARRY_PET: plan_carry_pet,
         PLAN_SUCKLE_SPRITE: plan_suckle_sprite,
         PLAN_GROOM_CAPTURED_SPRITE: plan_groom_captured_sprite,
         PLAN_PUT_TO_BED: plan_put_to_bed,
         PLAN_FIERCE_INFANT: plan_fierce_infant}
GOAL_EXECUTES = {GOAL_CARRY_PET: goal_carry_pet_execute,
                 GOAL_GROOM_CAPTURED_SPRITE: goal_groom_captured_sprite_execute,
                 GOAL_PUT_TO_BED: goal_put_to_bed_execute,
                 GOAL_FIERCE_INFANT: goal_fierce_infant_execute,
                 GOAL_SUCKLE_SPRITE: goal_suckle_sprite_execute}


def merge_into(PB):
    """born.merge_into(PB) unless already done, then this module's mixin (it fills what Brain
    lacks) and dicts."""
    import born
    if not all(k in PB.GOAL_EXECUTES for k in born.GOAL_EXECUTES):
        born.merge_into(PB)
    for k, v in vars(InfantMixin).items():
        if not k.startswith('__') and not hasattr(PB.Brain, k):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

INFANT_CASES = {
    # name: (goal, lnz of the pet given the goal, lnz of the other pet, scene, (a28, a2c, a30),
    #        the baby's age, who gets the goal ('mother' / 'baby'), sp1 ('baby' / 'mother' / None /
    #        'toy:<name>'))
    'carry-pet': (GOAL_CARRY_PET, GE.CALICO, GE.CALICO, 'Family_Room', (0, 1, 0), 0, 'mother', None),
    'carry-pet-a30': (GOAL_CARRY_PET, GE.BULLDOG, GE.BULLDOG, 'Back_Yard', (0, 1, 1), 2, 'mother', None),
    'groom-captured': (GOAL_GROOM_CAPTURED_SPRITE, GE.CALICO, GE.CALICO, 'Family_Room', (-1, -1, -1), 0,
                       'mother', None),
    'groom-captured-dogs': (GOAL_GROOM_CAPTURED_SPRITE, GE.BULLDOG, GE.BULLDOG, 'Kitchen', (-1, -1, -1), 3,
                            'mother', None),
    'put-to-bed': (GOAL_PUT_TO_BED, GE.CALICO, GE.CALICO, 'Family_Room', (1, -1, -1), 0, 'mother',
                   'toy:Blue Pillow'),
    'put-to-bed-carried': (GOAL_PUT_TO_BED, GE.BULLDOG, GE.BULLDOG, 'Family_Room', (1, -1, -1), 3, 'mother',
                           'toy:White Pillow'),
    'fierce-infant': (GOAL_FIERCE_INFANT, GE.CALICO, GE.CALICO, 'Family_Room', (1, -1, -1), 8, 'baby', 'mother'),
}
INFANT_SEEDS = {}
# PutToBed: StateBounceDock onto the pillow ends with ball 6 20..50 px off its aim +0x4B80: that aim
# is above Family_Room's horizon and DoLocationClipping pushes the hopping pet down (faithful: the
# scene's pillows sit within ~62 px of the horizon; docs/reverse-engineering/notes/dock.md), so the mother never docks; the
# test checks the stages up to plan 0x47 and the baby's PutToBed goal.
INFANT_EXPECT = {'put-to-bed': ('reach', PLAN_PUT_TO_BED, GOAL_PUT_TO_BED, 1200),
                 'put-to-bed-carried': ('reach', PLAN_PUT_TO_BED, GOAL_PUT_TO_BED, 600)}


def selftest(name, seed=1, ticks=3000, verbose=True):
    """Two brain pets made mother and baby (born.make_family); the goal forced on the mother (sp2 =
    the baby) or on the baby (sp2 = the mother); run until that pet has left the goal."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    import born
    import goallove as GLO
    merge_into(PB)
    goal, lnz1, lnz2, scene, args, age, who, s1 = INFANT_CASES[name]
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
    if getattr(b1, 'pet_id', None) is None or b1.pet_id == b2.pet_id:
        p1.s['sid'], p2.s['sid'] = 3001, 3002
    born.make_family(b1, b2, age)
    draws = []
    GLO._trace_draws(b1.rng, draws)
    me, other = (b1, b2) if who == 'mother' else (b2, b1)
    if s1 and s1.startswith('toy:'):
        import spritesearch as SS
        sp1 = next(t for t in SS.get_all_toys(b1, False, None, [], False, False)
                   if isinstance(t, dict) and t.get('toy') == s1[4:])
    else:
        sp1 = {'baby': b2.sprite, 'mother': b1.sprite, None: EMPTY}[s1]
    if name == 'put-to-bed-carried':
        b1.carry_baby()                                 # already carrying it: stage 2 at once
    me.gm.add_goal(GM.GoalToken(goal, 100, sp1, other.sprite, *args))
    out = {'name': name, 'seed': seed, 'plans': [], 'states': [], 'end': None, 'unported': set(),
           'partner': [], 'carried': False}
    if verbose:
        print('== %s (%s, %s) seed %d' % (name, lnz1.split('/')[1], scene, seed))
    last = None
    nrun = len(run.events)
    seen = False
    for _t in range(ticks):
        d0 = len(draws)
        run.step()
        raw = [(i, a) for (_tk, i, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for _i, e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
            elif e[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                out['unported'].add(tuple(e[1:3]))
        if b1.f3EF8:
            out['carried'] = True
        gs = (b1.gm.goals[0], b2.gm.goals[0])
        for g in gs:
            if g.goal in GOAL_EXECUTES and g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
        og = gs[1] if who == 'mother' else gs[0]
        if og.goal != -1 and og.goal not in out['partner']:
            out['partner'].append(og.goal)
        key = tuple((g.goal, g.status, g.f3C, g.pt.plan, g.pt.step) for g in gs) + (b1.sm.cur, b2.sm.cur)
        if verbose and key != last:
            print('  t%-4d %s | states %02X %02X | draws %d' % (
                run.tick, '  '.join('g%3d st%d m%d p%3d %2d.%d' % (
                    g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4))
                    for g in gs), b1.sm.cur, b2.sm.cur, len(draws) - d0))
        last = key
        busy = me.gm.goals[0].goal == goal
        seen = seen or busy
        if seen and not busy:
            out['end'] = run.tick
            break
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(INFANT_CASES):
        for seed in seeds or INFANT_SEEDS.get(name, (1, 2, 3)):
            exp = INFANT_EXPECT.get(name)
            r = selftest(name, seed, ticks=exp[3] if exp else 3000)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)
                   or (u[0] == 'state.unported' and u[1] in STATES)
                   or u[1] in ('SetPetIAmCarrying', 'StateHeld carried rect', 'StateHeld enter +0x3EF8')]
            print('  -> plans %s partner goals %s states %s, carried %s, ended %s, unported %s'
                  % ([hex(p) for p in r['plans']], r['partner'], ' '.join('%X' % v for v in r['states']),
                     r['carried'], r['end'], sorted(r['unported'])))
            if exp:
                if exp[1] not in r['plans'] or exp[2] not in r['partner']:
                    bad.append('plan 0x%X / partner goal 0x%X not reached' % (exp[1], exp[2]))
            elif r['end'] is None:
                bad.append('not ended')
            if bad:
                print('  !! %s seed %d: %s' % (name, seed, bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
