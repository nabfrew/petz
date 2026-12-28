#!/usr/bin/env python3
"""More lovers' goals (docs/reverse-engineering/notes/goalsocial.md "Lovers: showing off, grooming, gifts, sleeping
together"): the face-to-face ones that only play a two-part Maltoscript, sleeping side by side and
the exchange of gifts.  Transcribed from the disassembly of `Petz 4.exe`:

  goals   0x55 GoalShowOff::Execute 0x004E81C0, 0x28 GoalGroomOther::Execute 0x004DDB10,
          0x5A GoalSniffPet::Execute 0x004E9C00, 0x58 GoalSleepTogether::Execute 0x004E9610,
          0x1F GoalGivingGiftsTogether::Execute 0x004DC1E0
  plans   0x52 PlanSleepTogether::Execute 0x00505630 (byte table 0x00505D40, dword table
          0x00505D00), 0x20 PlanGivingGifts::Execute 0x004F8950 (byte table 0x004F9144, dword
          table 0x004F90E0)
  (their Filters are tools/goalfilters.py's: MCIFilter for all five)

ShowOff, GroomOther and SniffPet are StandardFaceToFaceGoalLogic goals (tools/goalface.py): the
initiator walks up nose to nose, then both play the Maltoscript pair (ShowOff 0x14D / 0x14E at
distance 0x14, GroomOther 0x155 / 0x156 at -2, SniffPet 0x14B / 0x14C at 0).  ShowOff alone does
not set the goal's +0x139.  PlanSniffPet 0x00506190 (plan 0x55) is never set by any goal (no
`mov [reg+0x44], 0x55` in the code): GoalSniffPet runs the Maltoscript like the others; not
ported.

SleepTogether (plan 0x52): the initiator (a28 != 0) walks to a random point of the playpen, turns
to face the front within 0x20, then (a30 == 1: GoalNesting's mother) gives the partner the goal
itself (AddGoal 0x58 with a28 0) or pushes event 0x24 (a2c 0) / 0x25 (a2c != 0) to it (its
MCIFilter answers with SleepTogether a28 0) and plays 0x1BE (a2c 0) / 0x1C1 to sleep; with a30 ==
1, the partner then picked up (GetSpriteHoldingSprite1(sp1) != NULL) -> 6.0: 0x1FE.  The partner
(a28 0) plays UAction 1 facing the initiator, EyesTired, walks up to it (walk mode with +0x3DB0 =
-2 * +0x3E08) and docks at a side picked by one draw, the +0x3B80 head-tracking pointer set on
one of the two (whichever faces the other), then the 0x1BE / 0x1C1 path as well (13.0).  Either
fails when the other is put in a container, held by the cursor or its +0x3E10 is set.

GivingGifts (plan 0x20, GoalGivingGiftsTogether mode 1 after the face-to-face approach
SetupFaceToFaceMaltoscript(g, 0x14, event 0x1C, plan 0x20)): the giver (a28 != 0) watches the
other, picks the first toy of GetAllToys(0, NULL, +0x48E4, 1, 0) not yet in the gift list +0x48F0
(none -> 18.0 success), walks / pounces / picks it up (UAction 0x5A), brings it back to the
partner (+0x4AF0 placed at each other's ball 10 at the start), drops it (0x4E), adds it to both
pets' gift lists, plays 0x1FB; the receiver (a28 0) watches (UAction 1) until the giver's step is
in 5.0..9.3, plays 0x1F9, watches (0x1B) until the giver reaches 8.0, plays 0x1F8 then (one draw)
50 %: DeleteAllGoalsBeyondIndex(0, 0), event 0x15 (the gift list's entry +0x58) to itself, 18.0;
else +0x58++ and it becomes the giver (1.0).  Both fail when the other's active plan is not 0x20
(from 1.0 on) or the toy carried (2.0..9.3) goes into a container / the cursor's hand.

Every rand() draw, in order:
  PlanSleepTogether 0.0: crand(100) < 25 -> +0x3D74; rand2(L + e, R - e) x; rand2(horizon + e,
      B - e) y (e = 2 * +0x3E08); 0.2: rand2(-0x20, 0x20) (only when not already facing front);
      12.0: crand(100) >= 50 (the side), rand2(-0xF, 0xF) +0x3C88.
  PlanGivingGifts 13.2: crand(100) < 50.
  (StartFaceToFaceMaltoscript's SetFreshPetAffinity draws are tools/goalface.py's.)

PlanGivingGifts 13.2 reads the gift list at +0x58: the pet there is the receiver, whose own +0x58 does not
count the gift just given yet (8.0 counts the giver's), so it is that gift.

Same conventions as tools/goalsocial.py / goalface.py; MoreMixin holds the PetSprite members.

Self-test: `python tools/goalmore.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goaltricks as GTR  # noqa: E402
import petsensors as PS  # noqa: E402
from goalexec import crand, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402

GOAL_GIVING_GIFTS_TOGETHER = 0x1F
GOAL_GROOM_OTHER = 0x28
GOAL_SHOW_OFF = 0x55
GOAL_SLEEP_TOGETHER = 0x58
GOAL_SNIFF_PET = 0x5A

PLAN_GIVING_GIFTS = 0x20
PLAN_SLEEP_TOGETHER = 0x52

EV_GIFTS = 0x1C                        # SetupFaceToFaceMaltoscript's event for GivingGiftsTogether
EV_SLEEP = 0x24                        # PlanSleepTogether 2.0: 0x24 + (a2c != 0)
EV_GIFT_RECEIVED = 0x15                # PlanGivingGifts 13.2: to itself
UA_SLEEP = 0x1BE                       # + 3 when a2c != 0
UA_SLEEP_HELD = 0x1FE
UA_GIFT_PICK_UP = 0x5A
UA_GIFT_DROP = 0x4E
UA_GIFT_PICK_UP_AGAIN = 0x4C
UA_GIFT_GIVEN = 0x1FB
UA_GIFT_THANKS = 0x1F9
UA_GIFT_LOOK = 0x1F8
UA_GIFT_WATCH = 0x1B
DETACH_ALL = 0x29A


def _brain(sp):
    return PS.brain_of(sp)


def _map_from_uball_of(b, sp, n):
    """sp vslot 0xE8 MapFromUBall(n): this pet's or another pet's (-1 for anything else)."""
    o = b if sp is b.sprite else _brain(sp)
    return o.map_from_uball(n) if o is not None else -1


class GiftList:
    """pfvector<XTSmartPtr<AlpoSprite>> (+0 data, +4 count, +8 capacity) as PlanGivingGifts uses it.
    Allocate 0x0050AEE0: a larger block of max(2 * capacity, 1, needed) entries from OperatorNew
    (calloc: zeros), the `count` old ones copied.  Emptying destroys the entries, but ~XTSmartPtr
    0x00491150 leaves the object pointer (+0xC), so a slot past the count still names the gift of
    an earlier round, or NULL."""

    def __init__(self):
        self.slots = []                                     # capacity entries
        self.n = 0

    def __len__(self):
        return self.n

    def __iter__(self):
        return iter(self.slots[:self.n])

    def clear(self):
        self.n = 0

    def append(self, sp):
        if self.n + 1 > len(self.slots):
            cap = max(2 * len(self.slots), 1, self.n + 1)
            self.slots = self.slots[:self.n] + [None] * (cap - self.n)
        self.slots[self.n] = sp
        self.n += 1

    def at(self, i):
        """The entry's pointer with no bounds test (13.2 never reads past the end)."""
        return self.slots[i] if 0 <= i < len(self.slots) else None


def _gifts(b):
    """PetSprite +0x48F0 (count +0x48F4, capacity +0x48F8): the gift list."""
    if getattr(b, 'f48F0', None) is None:
        b.f48F0 = GiftList()
    return b.f48F0


class MoreMixin:
    """PetSprite members of the goals here (none of their own yet)."""


def _face_goal(ua1, ua2, n, f139=True):
    def execute(b, g):
        if f139:
            g.f139 = 1
        b.standard_face_to_face_goal_logic(g, ua1, ua2, n)
    return execute


goal_show_off_execute = _face_goal(0x14D, 0x14E, 0x14, f139=False)
goal_show_off_execute.__doc__ = """GoalShowOff::Execute 0x004E81C0 (goal 0x55):
StandardFaceToFaceGoalLogic(g, 0x14D, 0x14E, 0x14) (vslot 0x800, tools/goalface.py); +0x139 left
as it is."""
goal_groom_other_execute = _face_goal(0x155, 0x156, -2)
goal_groom_other_execute.__doc__ = """GoalGroomOther::Execute 0x004DDB10 (goal 0x28): +0x139 = 1;
StandardFaceToFaceGoalLogic(g, 0x155, 0x156, -2)."""
goal_sniff_pet_execute = _face_goal(0x14B, 0x14C, 0)
goal_sniff_pet_execute.__doc__ = """GoalSniffPet::Execute 0x004E9C00 (goal 0x5A): +0x139 = 1;
StandardFaceToFaceGoalLogic(g, 0x14B, 0x14C, 0)."""


def goal_sleep_together_execute(b, g):
    """GoalSleepTogether::Execute 0x004E9610 (goal 0x58): +0x139 = 0; status 0 -> +0x138 = 1,
    plan 0x52 with the goal's a28 / a2c (the plan's a30 is not written: -1 from
    InternalInitialize, so only GoalNesting's direct plan 0x52 has a30 == 1); status 3 / 4 -> 5.
    No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_SLEEP_TOGETHER
        g.pt.a28 = g.a28
        g.pt.a2c = g.a2c
    elif 2 < g.status < 5:
        g.status = 5


def goal_giving_gifts_together_execute(b, g):
    """GoalGivingGiftsTogether::Execute 0x004DC1E0 (goal 0x1F): +0x139 = 1; status 0: mode 0 ->
    DetachSprites(-1, 0x29A), SetupFaceToFaceMaltoscript(g, 0x14, 0x1C, 0x20) (vslot 0x804,
    tools/goalface.py); mode 1 -> plan 0x20 with the goal's a28.  Status 3: mode 0 -> the active
    goal's status 0, mode 1, UpdateGoals (GoalManager vslot 0x14); else 5.  Status 4 -> 5.  No
    draws."""
    g.f139 = 1
    st = g.status
    if st == 0:
        if g.f3C == 0:
            b.detach_sprites(-1, DETACH_ALL)
            b.setup_face_to_face_maltoscript(g, 0x14, EV_GIFTS, PLAN_GIVING_GIFTS)
        elif g.f3C == 1:
            g.pt.plan = PLAN_GIVING_GIFTS
            g.pt.a28 = g.a28
    elif st == 3:
        if g.f3C == 0:
            b.gm.active_goal_token().status = 0
            g.f3C = 1
            b.gm.update_goals()
            return
        g.status = 5
    elif st == 4:
        g.status = 5


# --------------------------------------------------------------------------------------------
# PlanSleepTogether

def _partner_gone(b, sp2):
    """The phase-1 test of both plans: sp2 in a container (vslot 0x35C), held by the cursor
    (vslot 0x334) or its +0x3E10 set."""
    o = _brain(sp2)
    return (b.is_sprite_in_container1(sp2) or b.is_sprite_being_held_by_cursor1(sp2)
            or (o is not None and getattr(o, 'f3E10', 0)))


def _track(holder, sp):
    """holder +0x3B80 XTSmartPtr = sp, +0x3B90 = 3 (-1 for NULL)."""
    holder.f3B8C = sp
    holder.f3B90 = 3 if sp is not None else -1


def plan_sleep_together(b, pt):
    """PlanSleepTogether::Execute 0x00505630 (plan 0x52).  Status 0 -> 1: a28 0 (the partner)
    -> SetupGoToStep(0x28); a30 == 1 -> SetupGoToStep(8).
      0.0 ResetLocomoteVariables0, +0x3D74 = crand(100) < 25 [draw], e = 2 * +0x3E08, x =
          rand2(L + e, R - e) [draw], y = rand2(GetHorizonAt(x) + e, B - e) [draw] (the playpen
          g_ShlGlobals +0x2AC..+0x2B8), LocomoteToPoint2(x, y).
      0.2 |rotation| < 0x20 -> SetupGoToStep(8); else +0x50 = rand2(-0x20, 0x20) [draw].
      1.0 LookForward, BounceToRotation1(+0x50).   1.3 +0x40 <= 10 -> SetupGoToStep(4), else fail.
      2.0 a30 == 1 -> sp2's GoalManager AddGoal(GoalToken(0x58, the active goal's priority, this,
          this, 0, a2c, a30)) (vslot 0x10); else sp2 PushEvent(0x24 + (a2c != 0), g_EmptySprite,
          this) (vslot 0x77C); then as 13.0.
      13.0 PlayUAction4(a2c ? 0x1C1 : 0x1BE, 0, sp2, sp2, 1).
      2.1 / 13.1 a30 == 1 and GetSpriteHoldingSprite1(sp1) (vslot 0x340) -> SetupGoToStep(0x18).
      3.0 / 14.0 / 7.0 RewardAndSucceed (the active goal's sp1).
      6.0 ResetStack(2, 5), SupressNextAutoTransition, PlayUAction4(0x1FE, 0, sp1, sp2, 1).
      10.0 PlayUAction4(1, 0, sp2, sp2, 1), EyesTired (vslot 0x3D4).
      11.0 ResetLocomoteVariables0, +0x3D75 = 0, +0x3D60 = +0x3E08, +0x3D74 = 1, +0x3D6C = 0x20,
           +0x3DB0 = -2 * +0x3E08, LocomoteToSprite1(sp2).   11.1 +0x40 > 5 -> fail.
      12.0 +0x4C = 0x28; side = crand(100) >= 50 ? 7 : 6 [draw]; o = 13 - side; r = sp2's
           rotation: (o == 7 and r < 0) or (o == 6 and r > 0) -> this +0x3B80 = sp2, else sp2
           +0x3B80 = this (+0x3B90 = 3); p = sp2's ball o point, ProjectPointGivenRotation(p,
           sp2's rotation, (o == 7 ? 10 : -10, 0), 0) -> +0x4AF0; ResetDockingVariables0,
           +0x3CB8 = +0x3C80 = MapFromUBall(side), +0x3C78 = 0x14, +0x3C88 = rand2(-0xF, 0xF)
           [draw], BounceDockToSprite2(sp2, MapFromUBall(0x1D)).
      12.3 SetupGoToStep(0x2C).
    Tail (plan unchanged): phase 1 -> sp2 in a container / held by the cursor / its +0x3E10 ->
    fail; phase 2 -> status 5 + UpdatePlan; phase 3 -> fail."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x28)
            return
        if pt.a30 == 1:
            gm.setup_go_to_step(pt, 8)
            return
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D74 = int(crand(b.rng, 100) < 0x19)
        e = b.f3E08 * 2
        L, _T, R, B = b.screen()
        x = b.rand2(L + e, R - e)
        y = b.rand2(b.area_horizon_at(x, 0) + e, B - e)
        b.locomote_to_point2(x, y)
    elif s == 2:
        if abs(b.get_sprite_rotation1(b.sprite)) < 0x20:
            gm.setup_go_to_step(pt, 8)
            return
        pt.f50 = b.rand2(-0x20, 0x20)
    elif s == 4:
        b.look_forward()
        b.bounce_to_rotation1(pt.f50)
    elif s == 7:
        if pt.step_ticks14 <= 10:
            gm.setup_go_to_step(pt, 4)
            return
        gm.plan_failure()
        return
    elif s in (8, 0x34):
        if s == 8:
            if pt.a30 == 1:
                prio = gm.active_goal_token().priority
                b.add_goal_to(sp2, GM.GoalToken(GOAL_SLEEP_TOGETHER, prio, b.sprite, b.sprite, 0, pt.a2c, pt.a30))
            else:
                b.push_event_to(sp2, EV_SLEEP + int(pt.a2c != 0), EMPTY, b.sprite)
        b.play_uaction4(UA_SLEEP + (3 if pt.a2c != 0 else 0), 0, sp2, sp2, 1)
    elif s in (9, 0x35):
        if pt.a30 == 1 and b.get_sprite_holding_sprite1(pt.sp1) is not None:
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s in (0xC, 0x1C, 0x38):
        _reward_and_succeed(b)
        return
    elif s == 0x18:
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.play_uaction4(UA_SLEEP_HELD, 0, pt.sp1, sp2, 1)
    elif s == 0x28:
        b.play_uaction4(1, 0, sp2, sp2, 1)
        b.eyes_tired()
    elif s == 0x2C:
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = b.f3E08
        b.f3D74 = 1
        b.f3D6C = 0x20
        b.f3DB0 = -2 * b.f3E08
        b.locomote_to_sprite1(pt.p2)
    elif s == 0x2D:
        if pt.step_ticks14 > 5:
            gm.plan_failure()
            return
    elif s == 0x30:
        pt.goto = 0x28
        side = 7 if crand(b.rng, 100) >= 0x32 else 6
        o = 7 if side == 6 else 6
        r = b.get_sprite_rotation1(sp2)
        if (o == 7 and r < 0) or (o == 6 and r > 0):
            _track(b, sp2)
        else:
            _track(_brain(sp2), b.sprite)
        p = b.get_ball_point(sp2, _map_from_uball_of(b, sp2, o))
        q = b.project_point_given_rotation(tuple(p), b.get_sprite_rotation1(sp2), 10 if o == 7 else -10, 0, 0)
        b.f4AF0.place(q[0], q[1])
        b.reset_docking_variables0()
        m = b.map_from_uball(side)
        b.f3CB8 = m
        b.f3C80 = m
        b.f3C78 = 0x14
        b.f3C88 = b.rand2(-0xF, 0xF)
        b.bounce_dock_to_sprite2(sp2, b.map_from_uball(0x1D))
    elif s == 0x33:
        gm.setup_go_to_step(pt, 0x2C)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and _partner_gone(b, sp2):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# PlanGivingGifts

def _partner_step(b, sp2):
    """sp2's active goal's plan step (GoalManager vslot 0xC, goal +0x78)."""
    return _brain(sp2).gm.active_goal_token().pt.step


def plan_giving_gifts(b, pt):
    """PlanGivingGifts::Execute 0x004F8950 (plan 0x20).  Status 0 -> 1: the gift list +0x48F0
    emptied, +0x58 = 0, +0x54 = this pet's rotation, DetachSprites(-1, 0x29A); a28 0 (the
    receiver): this +0x4AF0 = sp2's ball 10 point, sp2 +0x4AF0 = this pet's ball 10 point,
    SetupGoToStep(0x28).
      0.0 WaitAndWatchSprite3(sp2, 1, 0).
      1.0 GetAllToys(0, NULL, +0x48E4, 1, 0) (vslot 0x388): none -> SetupGoToStep(0x48); the
          first toy not in the gift list -> sp1, +0x70/+0x74 = this pet's location,
          SetupGoToStep(8); all given -> SetupGoToStep(0x48).
      2.0 ResetLocomoteVariables0, +0x3D74 = 1, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1).
      2.2 CanIPounce false -> SetupGoToStep(0x38).   3.0 ResetDockingVariables0,
          PounceOnSprite1(sp1).   3.3 / 14.3 SetupGoToStep(8).
      4.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A, NULL, 0).
      5.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D75 = 0, LocomoteToSprite1(+0x4AF0).
      6.0 ResetDockingVariables0, +0x3CB8 = +0x3C80 = MapFromUBall(10), +0x3C88 = +0x54,
          +0x3C78 = 0x14, BounceDockToSprite2(+0x4AF0, -1).   6.3 / 15.2 SetupGoToStep(0x14).
      7.0 DropSprite2(0x4E, NULL).
      8.0 sp1 appended to this pet's and sp2's gift lists, +0x58++, PlayUAction4(0x1FB, 0, sp1,
          sp2, 1).   8.2 / 10.2 SetupGoToStep(0x28).
      10.0 WaitAndWatchSprite3(sp2, 1, 0).   10.1 sp2's step in [0x14, 0x28) -> ResetStack(0, 5),
           SetupGoToStep(0x2C).
      11.0 PlayUAction4(0x1F9, 0, sp1, sp2, 1).   12.0 WaitAndWatchSprite3(sp2, 0x1B, 0).
      12.1 sp2's step >= 0x20 -> ResetStack(0, 5), SetupGoToStep(0x34).   12.2 SetupGoToStep(0x30).
      13.0 PlayUAction4(0x1F8, 0, sp1, sp2, 1).
      13.2 crand(100) < 50 [draw] -> DeleteAllGoalsBeyondIndex(0, 0) (GoalManager vslot 0x34),
           PushEvent(0x15, gift list[+0x58], g_EmptySprite) on itself, SetupGoToStep(0x48); else
           +0x58++, SetupGoToStep(4).
      14.0 +0x4C = 0, ResetDockingVariables0, +0x3C74 = 0x4A, BounceDockToSprite2(sp1, -1).
      15.0 ResetPickUpVariables0, +0x3CC4 = a28, PickUpSprite4(sp1, 0x4C, NULL, 0).
      18.0 RewardAndSucceed.
    Tail (plan unchanged): phase 1 -> sp2 in a container / held by the cursor / +0x3E10 -> fail;
    step >= 4 and sp2's active plan not this one -> fail; 8 <= step < 0x28 and sp1 in a
    container or held by the cursor -> fail; phase 2 -> status 5 + UpdatePlan; 3 -> fail."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
        _gifts(b).clear()
        pt.f58 = 0
        pt.f54 = b.get_sprite_rotation1(b.sprite)
        b.detach_sprites(-1, DETACH_ALL)
        if pt.a28 == 0:
            x, y = b.get_ball_point(sp2, _map_from_uball_of(b, sp2, 10))
            b.f4AF0.place(x, y)
            x, y = b.get_ball_point(b.sprite, b.map_from_uball(10))
            _brain(sp2).f4AF0.place(x, y)
            gm.setup_go_to_step(pt, 0x28)
            return
    s = pt.step
    if s in (0, 0x28):
        b.wait_and_watch_sprite3(sp2, 1, 0)
    elif s == 4:
        toys = b.get_all_toys(None, False, True)
        b.toys = toys
        given = _gifts(b)
        pick = next((t for t in toys if not any(t is g for g in given)), None)
        if pick is None:
            gm.setup_go_to_step(pt, 0x48)
            return
        pt.sp1 = pick
        pt.f70, pt.f74 = b.get_sprite_location1(b.sprite)
        gm.setup_go_to_step(pt, 8)
        return
    elif s in (0xF, 0x3B):
        gm.setup_go_to_step(pt, 8)
        return
    elif s == 8:
        b.reset_locomote_variables0()
        b.f3D74 = 1
        b.f3D60 = GM.c_div(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p1)
    elif s == 0xA:
        if not b.can_i_pounce():
            gm.setup_go_to_step(pt, 0x38)
            return
    elif s == 0xC:
        b.reset_docking_variables0()
        b.pounce_on_sprite1(pt.sp1)
    elif s == 0x10:
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(pt.sp1, UA_GIFT_PICK_UP, None, 0)
    elif s == 0x14:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D75 = 0
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 0x18:
        b.reset_docking_variables0()
        m = b.map_from_uball(10)
        b.f3CB8 = m
        b.f3C80 = m
        b.f3C88 = pt.f54
        b.f3C78 = 0x14
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s in (0x1B, 0x3E):
        gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0x1C:
        b.drop_sprite2(UA_GIFT_DROP, None)
    elif s == 0x20:
        _gifts(b).append(pt.sp1)
        _gifts(_brain(sp2)).append(pt.sp1)
        pt.f58 += 1
        b.play_uaction4(UA_GIFT_GIVEN, 0, pt.sp1, sp2, 1)
    elif s == 0x29:
        st = _partner_step(b, sp2)
        if 0x14 <= st < 0x28:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x2C)
            return
    elif s in (0x22, 0x2A):
        gm.setup_go_to_step(pt, 0x28)
        return
    elif s == 0x2C:
        b.play_uaction4(UA_GIFT_THANKS, 0, pt.sp1, sp2, 1)
    elif s == 0x30:
        b.wait_and_watch_sprite3(sp2, UA_GIFT_WATCH, 0)
    elif s == 0x31:
        if _partner_step(b, sp2) >= 0x20:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x34)
            return
    elif s == 0x32:
        gm.setup_go_to_step(pt, 0x30)
        return
    elif s == 0x34:
        b.play_uaction4(UA_GIFT_LOOK, 0, pt.sp1, sp2, 1)
    elif s == 0x36:
        if crand(b.rng, 100) < 0x32:
            gm.delete_all_goals_beyond_index(0, 0)
            # the receiver's own +0x58 does not count this gift yet (8.0 counts the giver's): the gift just given
            b.push_event(EV_GIFT_RECEIVED, _gifts(b).at(pt.f58), EMPTY)
            gm.setup_go_to_step(pt, 0x48)
            return
        pt.f58 += 1
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 0x38:
        pt.goto = 0
        b.reset_docking_variables0()
        b.f3C74 = 0x4A
        b.bounce_dock_to_sprite2(pt.sp1, -1)
    elif s == 0x3C:
        b.reset_pick_up_variables0()
        b.f3CC4 = pt.a28
        b.pick_up_sprite4(pt.sp1, UA_GIFT_PICK_UP_AGAIN, None, 0)
    elif s == 0x48:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if _partner_gone(b, sp2):
            gm.plan_failure()
            return
        if pt.step >= 4 and _brain(sp2).gm.active_goal_token().pt.plan != pt.plan:
            gm.plan_failure()
            return
        if 8 <= pt.step < 0x28 and (b.is_sprite_in_container1(pt.sp1)
                                    or b.is_sprite_being_held_by_cursor1(pt.sp1)):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


STATES = {}
PLANS = {PLAN_SLEEP_TOGETHER: plan_sleep_together,
         PLAN_GIVING_GIFTS: plan_giving_gifts}
GOAL_EXECUTES = {GOAL_SHOW_OFF: goal_show_off_execute,
                 GOAL_GROOM_OTHER: goal_groom_other_execute,
                 GOAL_SNIFF_PET: goal_sniff_pet_execute,
                 GOAL_SLEEP_TOGETHER: goal_sleep_together_execute,
                 GOAL_GIVING_GIFTS_TOGETHER: goal_giving_gifts_together_execute}
OVERRIDES = ()


def merge_into(PB):
    """goaltricks.merge_into(PB) unless already done, then this module's mixin and dicts."""
    if not all(k in PB.GOAL_EXECUTES for k in GTR.GOAL_EXECUTES):
        GTR.merge_into(PB)
    for k, v in vars(MoreMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test (as tools/goallove.py's: two lovers, the goal forced on the first)

MORE_GOALS = {
    'show-off': (GOAL_SHOW_OFF, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Family_Room', (1, -1, -1), True),
    'groom-other': (GOAL_GROOM_OTHER, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Kitchen', (1, -1, -1), True),
    'sniff-pet': (GOAL_SNIFF_PET, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Back_Yard', (1, -1, -1), True),
    'sleep-together': (GOAL_SLEEP_TOGETHER, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Family_Room', (1, 0, -1)),
    'sleep-together-dogs': (GOAL_SLEEP_TOGETHER, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Family_Room', (1, 1, -1)),
    # (in the Family Room the first toy of GetAllToys is the Blue Dog Brush up on the shelf: the
    # giver's plan fails there, so no gift)
    'giving-gifts': (GOAL_GIVING_GIFTS_TOGETHER, GE.BULLDOG, 'Dogz/Poodle/LNZ/PD.lnz', 'Back_Yard',
                     (1, -1, -1), True, ('Bone', 'Chewy Sneaker')),
    'giving-gifts-cats': (GOAL_GIVING_GIFTS_TOGETHER, GE.CALICO, 'Catz/Tabby/LNZ/TA.lnz', 'Kitchen',
                          (1, -1, -1), True, ('Bone', 'Chewy Sneaker')),
}
MORE_SEEDS = {}


def _trace_draws(rng, log):
    """goalrival._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goalmore.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest(name, seed=1, ticks=3000, verbose=True):
    import goallove as GLO
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    spec = MORE_GOALS[name]
    goal, lnz1, lnz2, scene, args = spec[:5]
    both = len(spec) > 5 and spec[5]
    toys = spec[6] if len(spec) > 6 else ()
    run = SA.SceneRun(scene, None, seed)
    for i, t in enumerate(toys):
        run.make_toy(t, (300 + 150 * i, 650))
    p1 = run.add_pet(os.path.join(S.ROOT, 'res', lnz1), [], (430, 600), brain=True)
    p2 = run.add_pet(os.path.join(S.ROOT, 'res', lnz2), [], (640, 610), brain=True)
    b1, b2 = p1.brain, p2.brain
    b1.init_goalexec()
    b1.know_run_toys()
    b2.init_goalexec()
    b2.know_run_toys()
    for _ in range(3):
        run.step()
    GLO.make_lovers(b1, b2)
    draws = []
    _trace_draws(b1.rng, draws)
    out = {'name': name, 'seed': seed, 'plans': [], 'steps': set(), 'states': [], 'end': None,
           'unported': set(), 'partner': [], 'gifts': 0}
    b1.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b2.sprite, args[0], args[1], args[2]))
    if both:
        b2.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b1.sprite, 0, -1, -1))
    if verbose:
        print('== %s (%s / %s, %s) seed %d' % (name, lnz1.split('/')[1], lnz2.split('/')[1], scene, seed))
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
                out['unported'].add(tuple(str(x) for x in e[1:3]))
        gs = (b1.gm.goals[0], b2.gm.goals[0])
        for g in gs:
            if g.goal in GOAL_EXECUTES:
                if g.pt.plan not in out['plans']:
                    out['plans'].append(g.pt.plan)
                if g.pt.plan in PLANS:
                    out['steps'].add((g.pt.plan, g.pt.step))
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
    out['gifts'] = len(_gifts(b1))
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(MORE_GOALS):
        for seed in seeds or MORE_SEEDS.get(name, (1, 2)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and int(u[1]) in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and int(u[1]) in PLANS)]
            mine = MORE_GOALS[name][0]
            good = not bad
            if mine in (GOAL_SHOW_OFF, GOAL_GROOM_OTHER, GOAL_SNIFF_PET):
                good = good and r['end'] is not None and mine in r['partner']
            if mine == GOAL_SLEEP_TOGETHER:
                good = good and PLAN_SLEEP_TOGETHER in r['plans']
            if mine == GOAL_GIVING_GIFTS_TOGETHER:
                good = good and PLAN_GIVING_GIFTS in r['plans'] and r['gifts'] > 0
            print('  -> plans %s partner goals %s, ended %s, gifts %d, own draws %d, unported %s  %s' % (
                r['plans'], r['partner'], r['end'], r['gifts'], len(r['own_draws']), sorted(r['unported']),
                'OK' if good else 'FAIL'))
            ok = ok and good
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
