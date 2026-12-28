#!/usr/bin/env python3
"""Trick training (a dog, a trainable treat held out by the user): the event, the goal, the wait,
the six trick plans and the trick memory.  Transcribed from the disassembly of `Petz 4.exe`
(docs/reverse-engineering/notes/tricks.md; mirror: faithful/goaltricks.js):

  event   PetSprite::EventTreat 0x0049F740 (vslot 0x7C0; petsensors' HandleEvents calls it for
          every event whose sp1 IsThisATrainableTreat, vslot 0x784)
  goal    0x67 GoalTrainTricks: Filter 0x004ED590 returns 0, Execute 0x004ED5A0 (mode table
          0x004ED8CC)
  plans   0x68 PlanTrickPreWait::Execute 0x0050C7A0 (byte table 0x0050CCC0, dword table 0x0050CC8C)
          0x64 PlanTrickBounceOnSprite::Execute 0x0050BC70 (tables 0x0050BFE0 / 0x0050BFC4)
          0x65 PlanTrickFetchSprite::Execute 0x0050C040 (tables 0x0050C328 / 0x0050C314)
          0x66 PlanTrickPerformLeftOrRight::Execute 0x0050C380
          0x67 PlanTrickPerformMetascript::Execute 0x0050C5C0
          0x69 PlanTrickSlideOnWall::Execute 0x0050CD30 (tables 0x0050D1A4 / 0x0050D18C)
          0x6A PlanTrickToyBalance::Execute 0x0050D200
  state   0x26 StateEatFromHand::Execute 0x0049A450
  pet     GetTrickToDo 0x005170B0 (vslot 0x890), LearnTrick 0x005173B0 (vslot 0x898),
          GetCurrentLearningRate 0x00517610 (vslot 0x89C), GetCurrentGesture 0x00517630 (vslot
          0x8A0), FindABouncyBallishProp 0x0050E460 (vslot 0x828), FindAFetchProp 0x0050E540
          (vslot 0x82C), EatFromHand0 0x0048E950 (vslot 0x670), JumpToEdgeAndClimb2 0x0048EB40
          (vslot 0x690)
  also    0x25 GoalGreetUser (tools/goalrival.py, held back there until its session fixture was
          re-picked) is registered here.

The trick memory: PetzInfo (+0x4B74) rows at +0x50 + 0x14k, k = (tier * 5 + gesture) * 3 + pick,
row = [plan, a28, a28 alternative, a2c, strength] (tools/petinit.py trick_memory: InitTrickMemory
fills every row with GetRandomNewTrickForThisGesture and strength 10).  tier = the treat's adj 7
(0..7), gesture = the cursor's +0x3CC8 (CursorSprite::HandleCursorWiggling 0x00533800,
tools/cursorsprite.py: 1..4 from GetCurrentGesture when the user wiggles a trainable treat, 0 with
a bouncy-ballish prop near it (FindBouncyBallishPropNearSprite), back to -1 once the cursor's
animation for it has played), pick = which of the three rows was drawn.

EventTreat(t): t.sp2 the cursor and id not 0x13 / 8 -> GotPlayedWith (vslot 0x7DC).
  GetTraitValue2(this, 0x10) != 100 -> nothing (0x10 is 100 for dogs, 0 for cats).  Ids 0, 2, 4,
  0x14 only (byte table 0x0049F96C): any of the 10 goal slots holding Eat (0x18) of a trainable
  treat not in a strong container (vslot 0x360) and not held by the cursor (0x334) -> nothing;
  t.sp2 this pet -> nothing; else AddGoal(GoalToken(0x67, 0x63, sp1, sp2, -1, -1, -1)).
GoalTrainTricks::Execute: +0x139 = 1.  Status 0: +0x138 = 1; by mode (+0x3C):
  0: +0x134 == 0 -> +0x3E28 = 0, +0x3E2C = +0x3E30 = -1; plan 0x68 PreWait, plan a28 = +0x134++.
  1: plan = goal a30, plan a28 / a2c = goal a28 / a2c, plan a30 = 0; +0x4B20 cleared.
  2: plan 0x61 SwatSprite, plan sp1 = +0x4B20.  3: plan 0x41 PickUpSprite, sp1 = +0x4B20, a28 =
  a2c = 0.  4: plan = goal a30, a28 / a2c = goal's, a30 = 3, sp1 = +0x4B20; banner 0x1D40.
  5: plan 0x36 Metascript a28 0x1FF a2c 0 a30 0, +0x3E30 = -1, +0x134 = 0; banner 0x18C0.
  Status 3: not IsSpriteBeingHeldBySprite2(goal sp1, goal sp2) (vslot 0x338) -> 5.  Else mode 0
  -> 1; 1: PetzInfo +8 > 0 and crand(100) < 0x5A -> +8 -= 1, mode 5; else by the plan's a30
  (+0x70): 1 -> 2, 2 -> 3, 3 -> 4; 2 / 3 -> 1; 4 / 5 -> 0; then the active goal's status = 0 and
  UpdateGoals.  Status 4 -> 5.
PlanTrickPreWait (sp1 the treat, sp2 the cursor; a28 = the round): status 0: 1, +0x58 = 0,
  banner PickFrom5(1..5) * 0x240.
  0.0  +0xE0 = -1, +0xF0 = NULL, DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3D60 =
       +0x3E08, LocomoteToSprite1(sp2), PushUAction(0x5E).
  0.2  +0x50 = rand2(-0x14, 0x14); |GetSpriteRotation1(self)| < 0x28 -> SetupGoToStep(8).
  1.0  BounceToRotation1(+0x50); the plan changed -> return; LookAtSprite1(sp1).
  1.3  SetupGoToStep(8).
  2.0  LookAtSprite1(sp1); PlayUAction4(a28 ? 0x212 : 0x210, 0, sp1, sp2, 1).
  2.1  p = GetBallPoint(MapFromUBall(10)); h = what the cursor holds (vslot 0x344): none ->
       PlanFailure; GetDistanceFromPointToSprite2(p, h) < 10 -> SetupGoToStep(0x28); distance to
       sp1 > 3 * +0x3E08 -> SetupGoToStep(0); cursor +0x3CC8 == -1 -> the tail; else a28 > 0 ->
       LearnTrick(0); +0xE0 = cursor +0x3CC8, +0xF0 = cursor +0x3CCC; ResetStack(1, 5);
       SetupGoToStep(0xC).
  2.2  ++(+0x58) <= 3 -> SetupGoToStep(8); else a28 > 0 -> LearnTrick(0); +0xE0 = 0, +0xF0 =
       NULL; SetupGoToStep(0x10).
  3.0  WaitAndWatchSprite3(sp1, 0x211, 0).
  4.0  GetTrickToDo(sp1, +0xE0, +0xF0, &plan, &a28, &a2c) -> the active goal's a28 / a2c / a30;
       HandleRewarded(the active goal's sp1, g_EmptySprite, 1, 0) (vslot 0x8A4) + PlanSuccess.
  10.0 EatFromHand0.  10.3 SetupGoToStep(0).
  11.0 +0x3E30 != -1 -> LearnTrick(1); HandleRewarded + PlanSuccess.
  Tail (plan unchanged): phase 1 and sp1 in a container (vslot 0x35C) -> PlanFailure; phase 2
  -> status 5 + UpdatePlan; phase 3 -> PlanFailure.
The trick plans (status 0 -> 1 first):
  PerformMetascript (0x67) / LeftOrRight (0x66) / SlideOnWall (0x69): plan a30 == 0 (goal mode 1)
  -> a30 = 3, +0x4B20 = sp1, HandleRewarded + PlanSuccess.  BounceOnSprite (0x64) / FetchSprite
  (0x65) / ToyBalance (0x6A): a30 == 3 (goal mode 4) -> SetupGoToStep(4); else 0.0 finds the prop
  (a2c != -1: the first sprite of g_PetSpriteList 0x00643B0C whose word +0x3698 == a2c, none ->
  PlanFailure; else FindABouncyBallishProp (Bounce, ToyBalance) / FindAFetchProp (Fetch), none
  -> PlanFailure), +0x4B20 = it, a30 = in a container (vslot 0x35C) ? 1 : Bounce 3 / others
  attached to it (vslot 0x370) ? 3 : 2; HandleRewarded + PlanSuccess.
  PerformMetascript: 0.0 LookAtSprite1(sp1), PlayUAction4(a28, 0, sp1, sp2, 1).  1.0 reward.
  LeftOrRight: status 0 with a30 set: |rotation - a2c| <= 0x10 -> SetupGoToStep(4); else +0x50 =
    NormalizeAngle(rand2(-0x10, 0x10) + a2c).  0.0 LookAtSprite1(sp1), BounceToRotation1(+0x50).
    1.0 LookAtSprite1(sp1), PlayUAction4(a28, 0, sp1, sp2, 1).  2.0 reward.
    Their tail: phase 1 and sp1 in a container -> PlanFailure; 2 -> status 5 + UpdatePlan; 3 ->
    PlanFailure.
  BounceOnSprite: 1.0 ResetLocomoteVariables0, +0x3DA8 = 1, byte +0x3D74 = 1, +0x3D75 = 0,
    LocomoteToSprite1(sp1).  2.0 plan +0x4C (its goto) = 0, ResetDockingVariables0, +0x3CB8 =
    MapFromUBall(0x14), +0x3CCC / +0x3CD0 = sp1's location, SkidorJumpDockToSprite2(sp1, 0x52).
    2.3 sp1 adj 8 == 100 -> SetupGoToStep(0x10) else SetupGoToStep(4).  3.0 PlayUAction4(a28, 0,
    sp1, sp2, 1).  4.0 DetachSprites(-1, 0x29A), reward.
  FetchSprite: 1.0 ResetLocomoteVariables0, +0x3D60 = +0x3E08, +0x3D6C = 0x40, byte +0x3D78 = 1,
    LocomoteToSprite1(sp2), PushUAction(0x5D).  2.0 not attached to sp1 -> SetupGoToStep(0xC);
    else DropSprite2(0x4E, NULL).  3.0 reward.
  ToyBalance: 1.0 DetachSprites, AttachSprite(sp1, MapFromUBall(0x14), 0, -1, 0, 1, 0),
    PlayUAction4(a28, 0, sp1, sp2, 1).  2.0 DetachSprites, reward.
    The tail of these three: phase 1 and sp1 in a container, held by the cursor (0x334) or by a
    pet or mouse (0x330) -> DetachSprites + PlanFailure; 2 -> status 5 + UpdatePlan; 3 ->
    DetachSprites (Bounce, Fetch, Balance) + PlanFailure.
  SlideOnWall (a28 the wall: 1 / 3 / 4 / else): status 0 with a30 set: +0x90..+0x9C = the
    playpen (g_ShlGlobals+0x2AC..+0x2B8), r = rotation, (x, y) = location; then the wall:
    1: +0xBC = 5 (the top), |r| < 0x32 -> step 8 else 4.  3: +0xBC = 1, x - L < 2 * +0x3E08 ->
    |r - 0x40| < 0x32 ? 8 : 4; else +0x4AF0 to (L + 2 * +0x3E08, y) and on to 0.0.  4: +0xBC = 2,
    R - x < 2 * +0x3E08 -> |r - 0x40| < 0x32 ? 8 : 4 (sic: the left wall's angle); else +0x4AF0 to
    (R - 2 * +0x3E08, y) and on.  Else: |r - 0x40| < 0x32 and x - L < 2 * +0x3E08 -> +0xBC = 1,
    step 8; |r + 0x40| < 0x32 and R - x < 2 * +0x3E08 -> +0xBC = 2, step 8; else +0xBC = 5,
    |r| < 0x32 ? 8 : 4.
    0.0 ResetLocomoteVariables0, +0x3D75 = 0, LocomoteToSprite1(+0x4AF0).  0.2 |r - (+0xBC == 1
    ? 0x40 : -0x40)| < 0x32 -> SetupGoToStep(8).  1.0 BounceToRotation1(0).  2.0
    JumpToEdgeAndClimb2(+0xBC, 1).  3.0 reward.  Tail: phase 1 and the playpen changed ->
    PlanFailure; 2 -> status 5 + UpdatePlan; 3 -> PlanFailure.
GetTrickToDo(treat, gesture, prop): tier = treat adj 7 (outside 0..7: 0); k0 = (tier * 5 +
  gesture) * 3; r = rand2(0, the three strengths' sum); pick = the first i with r <= w[i] (else r
  -= w[i]); plan = row[0]; a28 = row[2] when row[2] != -1, w[pick] >= 0x4B and percentChance(0x4B)
  (drawn only then), else row[1]; a2c = prop ? prop's word +0x3698 : row[3]; +0x3E28 = tier,
  +0x3E2C = gesture, +0x3E30 = pick.
LearnTrick(b): rate = b ? 30 : 20; w = the row's strength; b: min(w + 30, 100), banner 0x1F80;
  else max(w - 20, 0).  w < 1 -> the row = GetRandomNewTrickForThisGesture(+0x3E2C) (its draws),
  strength 10; else the strength = w.  (No bounds check: +0x3E2C / +0x3E30 are -1 only after mode
  0 reset them, and LearnTrick is not called then.)
GetCurrentGesture: a = GetAngleBetweenSprites2(cursor, this) (the pet -> cursor angle): |a| >
  0x60 -> 1; a < -0x20 -> 4; a >= 0x20 -> 3; else 2.
EatFromHand0: ResetStack(0, 5), NewState(0x26).
StateEatFromHand: enter: ResetLayeredAction(0) (vslot 0xB4), PushLayeredUAction(0x209, 1, 0),
  PushUAction(1).  Exit: StopAnySocialDiversion (vslot 0x5E4).  Else PopScript (already popped ->
  return); IsLayerCued(2), h = what the cursor holds, p = GetBallPoint(MapFromUBall(10)), h and
  GetDistanceFromPointToSprite2(p, h) < 0x14 -> AttachSprite(h, MapFromUBall(3), 0, -1, 0, 1, 0),
  IngestSprite(h), bytes +0x4914 = +0x3EA4 = +0x491A = 1, XCursor::PushTransitionToNeutral(0),
  SetPlanStepStatus(3); else the script done (result & 1) -> SetPlanStepStatus(4).
JumpToEdgeAndClimb2(edge, flag): PutUtilityAtJumpOnEdge(an empty Ledge pointer, edge) (vslot
  0x510; edges 1 / 2 / 5 draw crand(100)), +0x4B98 = flag, +0x495C = edge, ResetStack(0, 5),
  NewState(0x2B).

rand() draws: PreWait status 0 PickFrom5 (one); 0.2 rand2(-0x14, 0x14); GoalTrainTricks status 3
mode 1 crand(100) (only while PetzInfo +8 > 0); GetTrickToDo rand2(0, sum) (none when sum == 0)
then percentChance(0x4B) (only with an alternative and a strong row); LearnTrick's re-pick
(GetRandomNewTrickForThisGesture: dogPlus's percentChance when it applies, rand2(0, n - 1));
LeftOrRight status 0 rand2(-0x10, 0x10); FindABouncyBallishProp / FindAFetchProp one rand() per
MyGet1AlpoByAdj that matches something; JumpToEdgeAndClimb2's crand(100) (edges 1, 2, 5); the rest
are the shared helpers' (locomotion, PlayUAction4, HandleRewarded, IngestSprite).

FindBouncyBallishPropNearSprite(sp) 0x0050E620 (vslot 0x834; HandleCursorWiggling's): r =
  GetSpriteDrawRect1(sp) grown by 0x14 each way; GetAllToys(0, NULL, list, 1, 0) (vslot 0x388);
  the first toy that is not sp, has adj 0 == 6, is not held by the cursor (vslot 0x334) and whose
  draw rect overlaps r (strict on all four sides) -> it, else NULL.  No draws.

The cursor's +0x3CC8 (gesture) / +0x3CCC (prop) are tools/cursorsprite.py's (the real wiggle
detector on the mouse input).

Self-test: `python tools/goaltricks.py [name ...] [seed ...]`.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cursorsprite as CU  # noqa: E402
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalevent as GV  # noqa: E402
import goalrival as GRI  # noqa: E402
import goalvoice as GVO  # noqa: E402
import banner as BN  # noqa: E402
import spritesearch as SS  # noqa: E402
from goalexec import crand, EMPTY, _plan_tail, _reward_and_succeed, norm_angle  # noqa: E402

GOAL_EAT = 0x18
GOAL_TRAIN_TRICKS = 0x67
PLAN_METASCRIPT = 0x36
PLAN_PICK_UP_SPRITE = 0x41
PLAN_SWAT_SPRITE = 0x61
PLAN_BOUNCE_ON_SPRITE = 0x64
PLAN_FETCH_SPRITE = 0x65
PLAN_LEFT_OR_RIGHT = 0x66
PLAN_PERFORM_METASCRIPT = 0x67
PLAN_PRE_WAIT = 0x68
PLAN_SLIDE_ON_WALL = 0x69
PLAN_TOY_BALANCE = 0x6A
ST_EAT_FROM_HAND = 0x26
ST_PREPARE_FOR_JUMP = 0x2B
DETACH_ALL = 0x29A
PRIO_TRAIN = 0x63
UA_WAIT = 0x210                 # PreWait 2.0, first round
UA_WAIT_AGAIN = 0x212           # PreWait 2.0, later rounds
UA_WATCH = 0x211                # PreWait 3.0
UA_REFUSE = 0x1FF               # TrainTricks mode 5
UA_EAT_FROM_HAND = 0x209        # StateEatFromHand's layered action
TREAT_EVENTS = (0, 2, 4, 0x14)  # EventTreat's byte table 0x0049F96C
N_TRICKS = 120


def _cursor_gesture(b):
    """g_CursorSprite +0x3CC8 (tools/cursorsprite.py)."""
    return CU.get(b.pet.run).f3CC8


def _cursor_prop(b):
    """g_CursorSprite +0x3CCC (tools/cursorsprite.py)."""
    return CU.get(b.pet.run).f3CCC


def _round_dist(dx, dy):
    """The rounding of GetDistanceToSprite1 / GetDistanceFromPointToSprite2: fsqrt(int32 dx*dx +
    dy*dy), rounded half up; 0 when not > 0."""
    q = SS.s32(dx * dx + dy * dy)
    if q <= 0:
        return 0
    d = math.sqrt(q)
    i = int(d)
    return i if d - i < 0.5 else i + 1


def _all_alpos(b):
    """g_PetSpriteList 0x00643B0C (every AlpoSprite, in Oberon::AddAlpo order).  PORT: the area's
    sprites, recursively (only reached with the cursor's +0x3CCC prop, not ported)."""
    run = b.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst, SS.AdjMatch(SS.M_ALL), SS.F_ALL, run)
    return lst


class TricksMixin:
    """PetSprite members of trick training."""

    def get_current_learning_rate(self, b):
        """PetSprite::GetCurrentLearningRate 0x00517610 (vslot 0x89C): b ? 30 : 20."""
        return 0x1E if b else 0x14

    def get_current_gesture(self):
        """PetSprite::GetCurrentGesture 0x00517630 (vslot 0x8A0)."""
        a = self.get_angle_between_sprites2(self.cursor_sprite, self.sprite)
        if a > 0x60 or a < -0x60:
            return 1
        if a < -0x20:
            return 4
        return 3 if a >= 0x20 else 2

    def _trick_rows(self):
        return self.petzinfo.tricks

    def get_trick_to_do(self, treat, gesture, prop):
        """PetSprite::GetTrickToDo 0x005170B0 (vslot 0x890) -> (plan, a28, a2c)."""
        tier = self.get_adj_value_of(treat, 7)
        if not 0 <= tier < 8:
            tier = 0
        k0 = (tier * 5 + gesture) * 3
        rows = self._trick_rows()
        w = [rows[k0 + i][4] for i in range(3)]
        r = GM.rand2(self, 0, sum(w))
        pick = -1
        wp = w[0]
        for i in range(3):
            if pick != -1:
                break
            wp = w[i]
            if r <= wp:
                pick = i
            else:
                r -= wp
        row = rows[k0 + pick]
        plan = row[0]
        if row[2] != -1 and wp >= 0x4B and self.percent_chance(0x4B):
            a28 = row[2]
        else:
            a28 = row[1]
        a2c = self.sprite_token(prop) if prop is not None else row[3]
        self.f3E28 = tier
        self.f3E2C = gesture
        self.f3E30 = pick
        return plan, a28, a2c

    def learn_trick(self, b):
        """PetSprite::LearnTrick 0x005173B0 (vslot 0x898)(bool)."""
        k = (self.f3E28 * 5 + self.f3E2C) * 3 + self.f3E30
        rows = self._trick_rows()
        if not 0 <= k < N_TRICKS:
            self.ev('unported', 'LearnTrick out of the table', k)     # PORT: PetzInfo's other fields [ORIG-BUG OB-23]
            return
        w = rows[k][4]
        rate = self.get_current_learning_rate(b)
        if b:
            w = min(w + rate, 100)
            self.ev('bannerEvent', 0x1F80)
            BN.global_event(self.pet.run, 14)
        else:
            w = max(w - rate, 0)
        if w < 1:
            row = self.get_random_new_trick_for_this_gesture(self.f3E2C)
            rows[k] = list(row[:4]) + [10]
        else:
            rows[k][4] = w

    def get_distance_from_point_to_sprite2(self, p, sp):
        """CharacterSprite::GetDistanceFromPointToSprite2 0x0052E760 (vslot 0x324)."""
        x, y = self.get_sprite_location1(sp)
        return _round_dist(x - p[0], y - p[1])

    def find_a_bouncy_ballish_prop(self):
        """PetSprite::FindABouncyBallishProp 0x0050E460 (vslot 0x828): MyGet1AlpoByAdj(0, NULL,
        0x19 == 100, 0x1A == 100), then (0, NULL, 0x1A == 100), then (0, NULL, adj 0 == 6); none and
        the case here (vslot 0x354): (0, g_Case, 0x19, 0x1A) not in a strong container (vslot 0x360)
        -> it; else (0, g_Case, adj 0 == 6): none or in a strong container -> NULL."""
        r = self.my_get1_alpo_by_adj(0, None, 0x19, 0, 100, 0x1A, 0, 100, -1)
        if r is not None:
            return r
        r = self.my_get1_alpo_by_adj(0, None, 0x1A, 0, 100, -1)
        if r is not None:
            return r
        r = self.my_get1_alpo_by_adj(0, None, 0, 0, 6, -1)
        if r is not None or not self.is_shelf_here():
            return r
        r = self.my_get1_alpo_by_adj(0, SS.CASE, 0x19, 0, 100, 0x1A, 0, 100, -1)
        if r is not None and not self.is_sprite_in_strong_container1(r):
            return r
        r = self.my_get1_alpo_by_adj(0, SS.CASE, 0, 0, 6, -1)
        if r is None or self.is_sprite_in_strong_container1(r):
            return None
        return r

    def find_bouncy_ballish_prop_near_sprite(self, sp):
        """PetSprite::FindBouncyBallishPropNearSprite 0x0050E620 (vslot 0x834): see the docstring."""
        r = self.get_sprite_draw_rect1(sp)
        l, t, rr, bt = r[0] - 0x14, r[1] - 0x14, r[2] + 0x14, r[3] + 0x14
        for q in SS.get_all_toys(self, False, None, [], True, False):
            if q is None or q is sp:
                continue
            if self.get_adj_value_of(q, 0) != 6:
                continue
            if self.is_sprite_being_held_by_cursor1(q):
                continue
            qr = self.get_sprite_draw_rect1(q)
            if l < qr[2] and t < qr[3] and rr > qr[0] and bt > qr[1]:
                return q
        return None

    def find_a_fetch_prop(self):
        """PetSprite::FindAFetchProp 0x0050E540 (vslot 0x82C): fav = GetFavoriteToy (vslot 0x754); [ORIG-BUG OB-22]
        fav whose host (+0x3B68) is an AlpoSprite -> fav.  Else MyGet1AlpoByAdj(0, NULL, 0x19 ==
        100, 0x1A == 100), (0, NULL, 0x13 test 1 1), (0, NULL, adj 0 == 6); then fav (even
        hostless); none and the case here: (0, g_Case, adj 0 == 6) in a strong container -> NULL
        (vslot 0x360 is called on NULL too: false), else it."""
        fav = self.get_favorite_toy()
        if fav is not None and SS.host_of(fav, self.pet.run) is not None:
            return fav
        r = self.my_get1_alpo_by_adj(0, None, 0x19, 0, 100, 0x1A, 0, 100, -1)
        if r is not None:
            return r
        r = self.my_get1_alpo_by_adj(0, None, 0x13, 1, 1, -1)
        if r is not None:
            return r
        r = self.my_get1_alpo_by_adj(0, None, 0, 0, 6, -1)
        if r is not None:
            return r
        if fav is not None or not self.is_shelf_here():
            return fav
        r = self.my_get1_alpo_by_adj(0, SS.CASE, 0, 0, 6, -1)
        if self.is_sprite_in_strong_container1(r):
            return None
        return r

    def eat_from_hand0(self):
        """PetSprite::EatFromHand0 0x0048E950 (vslot 0x670)."""
        self.reset_stack(0, 5)
        self.new_state(ST_EAT_FROM_HAND)

    def jump_to_edge_and_climb2(self, edge, flag):
        """PetSprite::JumpToEdgeAndClimb2 0x0048EB40 (vslot 0x690)(EdgeName, bool)."""
        self.put_utility_at_jump_on_edge(None, edge)
        self.f4B98 = int(bool(flag))
        self.f495C = edge
        self.reset_stack(0, 5)
        self.new_state(ST_PREPARE_FOR_JUMP)


# --------------------------------------------------------------------------------------------
# the event

def event_treat(b, t):
    """PetSprite::EventTreat 0x0049F740 (vslot 0x7C0)."""
    if t.sp2 is b.cursor_sprite and t.id not in (0x13, 8):
        b.got_played_with()
    if b.get_trait_value2(b.sprite, 0x10) != 100:
        return
    if t.id not in TREAT_EVENTS:
        return
    for s in b.gm.goals:
        if s.goal == GOAL_EAT and b.is_this_a_trainable_treat(s.sp1) \
                and not b.is_sprite_in_strong_container1(s.sp1) \
                and not b.is_sprite_being_held_by_cursor1(s.sp1):
            return
    if t.sp2 is b.sprite:
        return
    b.gm.add_goal(GM.GoalToken(GOAL_TRAIN_TRICKS, PRIO_TRAIN, t.sp1, t.sp2, -1, -1, -1))


# --------------------------------------------------------------------------------------------
# the goal

def goal_train_tricks_execute(b, g):
    """GoalTrainTricks::Execute 0x004ED5A0 (see the module docstring)."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        m = g.f3C
        pt = g.pt
        if m == 0:
            if g.f134 == 0:
                b.f3E28 = 0
                b.f3E2C = -1
                b.f3E30 = -1
            pt.plan = PLAN_PRE_WAIT
            pt.a28 = g.f134
            g.f134 += 1
        elif m == 1:
            pt.plan = g.a30
            pt.a28 = g.a28
            pt.a2c = g.a2c
            pt.a30 = 0
            b.f4B20 = None
        elif m == 2:
            pt.plan = PLAN_SWAT_SPRITE
            pt.sp1 = b.f4B20
        elif m == 3:
            pt.plan = PLAN_PICK_UP_SPRITE
            pt.sp1 = b.f4B20
            pt.a28 = 0
            pt.a2c = 0
        elif m == 4:
            pt.a28 = g.a28
            pt.a2c = g.a2c
            pt.plan = g.a30
            pt.a30 = 3
            pt.sp1 = b.f4B20
            b.ev('bannerEvent', 0x1D40)
            BN.global_event(b.pet.run, 13)
        elif m == 5:
            pt.plan = PLAN_METASCRIPT
            pt.a28 = UA_REFUSE
            pt.a2c = 0
            pt.a30 = 0
            b.f3E30 = -1
            g.f134 = 0
            b.ev('bannerEvent', 0x18C0)
            BN.global_event(b.pet.run, 11)
        return
    if g.status == 4:
        g.status = 5
        return
    if g.status != 3:
        return
    if not b.is_sprite_being_held_by_sprite2(g.sp1, g.sp2):
        g.status = 5
        return
    m = g.f3C
    if m == 0:
        g.f3C = 1
    elif m == 1:
        pi = b.petzinfo
        if pi.f8 > 0 and crand(b.rng, 100) < 0x5A:
            pi.f8 -= 1
            g.f3C = 5
        elif g.pt.a30 == 1:
            g.f3C = 2
        elif g.pt.a30 == 2:
            g.f3C = 3
        elif g.pt.a30 == 3:
            g.f3C = 4
    elif m in (2, 3):
        g.f3C = 1
    elif m in (4, 5):
        g.f3C = 0
    b.gm.active_goal_token().status = 0
    b.gm.update_goals()


# --------------------------------------------------------------------------------------------
# the plans

def _ph(pt):
    return GM.c_rem(pt.step, 4)


def _container_tail(b, pt, before):
    """PreWait / PerformMetascript / LeftOrRight's tail: phase 1 and sp1 in a container
    (vslot 0x35C) -> PlanFailure; else _plan_tail."""
    if before != pt.plan:
        return
    if _ph(pt) == 1 and b.is_sprite_in_container1(pt.sp1):
        b.gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def _prop_tail(b, pt, before):
    """BounceOnSprite / FetchSprite / ToyBalance's tail: phase 1 and sp1 in a container, held by
    the cursor or by a pet or mouse -> DetachSprites + PlanFailure; 2 -> status 5 + UpdatePlan;
    3 -> DetachSprites + PlanFailure."""
    if before != pt.plan:
        return
    ph = _ph(pt)
    if ph == 1 and (b.is_sprite_in_container1(pt.sp1) or b.is_sprite_being_held_by_cursor1(pt.sp1)
                    or b.is_sprite_being_held_by_a_pet_or_mouse1(pt.sp1)):
        b.detach_sprites(-1, DETACH_ALL)
        b.gm.plan_failure()
        return
    if ph == 2:
        pt.status = 5
        b.gm.update_plan(pt)
    elif ph == 3:
        b.detach_sprites(-1, DETACH_ALL)
        b.gm.plan_failure()


def plan_trick_pre_wait(b, pt):
    """PlanTrickPreWait::Execute 0x0050C7A0 (see the module docstring)."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
        n = (1, 2, 3, 4, 5)[crand(b.rng, 5)]                  # PickFrom5(1, 2, 3, 4, 5)
        b.ev('bannerEvent', n * 0x240)
        BN.global_event(b.pet.run, n)
    s = pt.step
    if s == 0:
        pt.fE0 = -1
        pt.sp3 = None
        b.detach_sprites(-1, DETACH_ALL)
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08
        b.locomote_to_sprite1(pt.p2)
        b.push_uaction(0x5E)
    elif s == 2:
        pt.f50 = GM.rand2(b, -0x14, 0x14)
        if abs(b.get_sprite_rotation1(b.sprite)) < 0x28:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 4:
        b.bounce_to_rotation1(pt.f50)
        if before != pt.plan:
            return
        b.look_at_sprite1(pt.sp1)
    elif s == 7:
        gm.setup_go_to_step(pt, 8)
        return
    elif s == 8:
        b.look_at_sprite1(pt.sp1)
        b.play_uaction4(UA_WAIT_AGAIN if pt.a28 != 0 else UA_WAIT, 0, pt.sp1, pt.sp2, 1)
    elif s == 9:
        p = b.get_ball_point(b.sprite, b.map_from_uball(10))
        h = b.get_what_this_sprite_is_holding1(b.cursor_sprite)
        if h is None:
            gm.plan_failure()
            return
        if b.get_distance_from_point_to_sprite2(p, h) < 10:
            gm.setup_go_to_step(pt, 0x28)
            return
        if b.get_distance_to_sprite1(pt.sp1) > b.f3E08 * 3:
            gm.setup_go_to_step(pt, 0)
            return
        if _cursor_gesture(b) != -1:
            if pt.a28 > 0:
                b.learn_trick(0)
            pt.fE0 = _cursor_gesture(b)
            pt.sp3 = _cursor_prop(b)
            b.reset_stack(1, 5)
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 0xA:
        pt.f58 += 1
        if pt.f58 <= 3:
            gm.setup_go_to_step(pt, 8)
            return
        if pt.a28 > 0:
            b.learn_trick(0)
        pt.fE0 = 0
        pt.sp3 = None
        gm.setup_go_to_step(pt, 0x10)
        return
    elif s == 0xC:
        b.wait_and_watch_sprite3(pt.sp1, UA_WATCH, 0)
    elif s == 0x10:
        plan, a28, a2c = b.get_trick_to_do(pt.sp1, pt.fE0, pt.sp3)
        g = gm.active_goal_token()
        g.a28 = a28
        g.a2c = a2c
        g.a30 = plan
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        b.eat_from_hand0()
    elif s == 0x2B:
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 0x2C:
        if b.f3E30 != -1:
            b.learn_trick(1)
        _reward_and_succeed(b)
        return
    _container_tail(b, pt, before)


def _set_up_once(b, pt):
    """PerformMetascript / LeftOrRight / SlideOnWall with a30 == 0: a30 = 3, +0x4B20 = sp1,
    reward."""
    pt.a30 = 3
    b.f4B20 = pt.sp1
    _reward_and_succeed(b)


def plan_trick_perform_metascript(b, pt):
    """PlanTrickPerformMetascript::Execute 0x0050C5C0."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 0:
            _set_up_once(b, pt)
            return
    s = pt.step
    if s == 0:
        b.look_at_sprite1(pt.sp1)
        b.play_uaction4(pt.a28, 0, pt.sp1, pt.sp2, 1)
    elif s == 4:
        _reward_and_succeed(b)
        return
    _container_tail(b, pt, before)


def plan_trick_perform_left_or_right(b, pt):
    """PlanTrickPerformLeftOrRight::Execute 0x0050C380."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 0:
            _set_up_once(b, pt)
            return
        if abs(b.get_sprite_rotation1(b.sprite) - pt.a2c) <= 0x10:
            b.gm.setup_go_to_step(pt, 4)
            return
        pt.f50 = norm_angle(GM.rand2(b, -0x10, 0x10) + pt.a2c)
    s = pt.step
    if s == 0:
        b.look_at_sprite1(pt.sp1)
        b.bounce_to_rotation1(pt.f50)
    elif s == 4:
        b.look_at_sprite1(pt.sp1)
        b.play_uaction4(pt.a28, 0, pt.sp1, pt.sp2, 1)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _container_tail(b, pt, before)


def _find_trick_prop(b, pt, finder):
    """The 0.0 search of BounceOnSprite / FetchSprite / ToyBalance -> the prop or None."""
    if pt.a2c != -1:
        for sp in _all_alpos(b):
            if (b.sprite_token(sp) & 0xFFFF) == (pt.a2c & 0xFFFF):
                return sp
        return None
    return finder()


def _prop_step0(b, pt, finder, bounce):
    sp = _find_trick_prop(b, pt, finder)
    if sp is None:
        b.gm.plan_failure()
        return
    b.f4B20 = sp
    if b.is_sprite_in_container1(sp):
        pt.a30 = 1
    elif bounce:
        pt.a30 = 3
    else:
        pt.a30 = 3 if b.am_i_attached_to_sprite1(sp) else 2
    _reward_and_succeed(b)


def plan_trick_bounce_on_sprite(b, pt):
    """PlanTrickBounceOnSprite::Execute 0x0050BC70."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 3:
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        _prop_step0(b, pt, b.find_a_bouncy_ballish_prop, True)
        return
    if s == 4:
        b.reset_locomote_variables0()
        b.f3DA8 = 1
        b.f3D74 = 1
        b.f3D75 = 0
        b.locomote_to_sprite1(pt.p1)
    elif s == 8:
        pt.goto = 0                                             # plan +0x4C
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(0x14)
        b.f3CCC = tuple(b.get_sprite_location1(pt.sp1))              # +0x3CCC / +0x3CD0
        b.skidor_jump_dock_to_sprite2(pt.sp1, 0x52)
    elif s == 0xB:
        if b.get_adj_value_of(pt.sp1, 8) == 100:
            gm.setup_go_to_step(pt, 0x10)
        else:
            gm.setup_go_to_step(pt, 4)
        return
    elif s == 0xC:
        b.play_uaction4(pt.a28, 0, pt.sp1, pt.sp2, 1)
    elif s == 0x10:
        b.detach_sprites(-1, DETACH_ALL)
        _reward_and_succeed(b)
        return
    _prop_tail(b, pt, before)


def plan_trick_fetch_sprite(b, pt):
    """PlanTrickFetchSprite::Execute 0x0050C040."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 3:
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        _prop_step0(b, pt, b.find_a_fetch_prop, False)
        return
    if s == 4:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08
        b.f3D6C = 0x40
        b.f3D78 = 1
        b.locomote_to_sprite1(pt.p2)
        b.push_uaction(0x5D)
    elif s == 8:
        if not b.am_i_attached_to_sprite1(pt.sp1):
            gm.setup_go_to_step(pt, 0xC)
            return
        b.drop_sprite2(0x4E, None)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    _prop_tail(b, pt, before)


def plan_trick_toy_balance(b, pt):
    """PlanTrickToyBalance::Execute 0x0050D200."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 3:
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        _prop_step0(b, pt, b.find_a_bouncy_ballish_prop, False)
        return
    if s == 4:
        b.detach_sprites(-1, DETACH_ALL)
        b.attach_sprite(pt.sp1, b.map_from_uball(0x14), 0, -1, None, 1, 0)
        b.play_uaction4(pt.a28, 0, pt.sp1, pt.sp2, 1)
    elif s == 8:
        b.detach_sprites(-1, DETACH_ALL)
        _reward_and_succeed(b)
        return
    _prop_tail(b, pt, before)


def _wall_angle_ok(b, pt):
    r = b.get_sprite_rotation1(b.sprite)
    return abs(r - (0x40 if pt.fBC == 1 else -0x40)) < 0x32


def plan_trick_slide_on_wall(b, pt):
    """PlanTrickSlideOnWall::Execute 0x0050CD30."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 0:
            _set_up_once(b, pt)
            return
        L, T, R, B = b.screen()
        pt.f90, pt.f94, pt.f98, pt.f9C = L, T, R, B
        r = b.get_sprite_rotation1(b.sprite)
        x, y = b.get_sprite_location1(b.sprite)
        near = b.f3E08 * 2
        if pt.a28 == 1:
            pt.fBC = 5
            gm.setup_go_to_step(pt, 4 if abs(r) >= 0x32 else 8)
            return
        if pt.a28 == 3:
            pt.fBC = 1
            if x - L < near:
                gm.setup_go_to_step(pt, 4 if abs(r - 0x40) >= 0x32 else 8)
                return
            b.f4AF0.place(L + near, y)
        elif pt.a28 == 4:
            pt.fBC = 2
            if R - x < near:
                gm.setup_go_to_step(pt, 4 if abs(r - 0x40) >= 0x32 else 8)  # [ORIG-BUG OB-21]
                return
            b.f4AF0.place(R - near, y)
        else:
            if abs(r - 0x40) < 0x32 and x - L < near:
                pt.fBC = 1
                gm.setup_go_to_step(pt, 8)
                return
            if abs(r + 0x40) < 0x32 and R - x < near:
                pt.fBC = 2
                gm.setup_go_to_step(pt, 8)
                return
            pt.fBC = 5
            gm.setup_go_to_step(pt, 4 if abs(r) >= 0x32 else 8)
            return
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 2:
        if _wall_angle_ok(b, pt):
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 4:
        b.bounce_to_rotation1(0)
    elif s == 8:
        b.jump_to_edge_and_climb2(pt.fBC, 1)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if _ph(pt) == 1 and tuple(b.screen()) != (pt.f90, pt.f94, pt.f98, pt.f9C):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# the state

def state_eat_from_hand(b, enter, exit_):
    """StateEatFromHand::Execute 0x0049A450 (state 0x26)."""
    if enter:
        b.vm.reset_layered_action(0)
        b.push_layered_uaction(UA_EAT_FROM_HAND, 1, 0)
        b.push_uaction(1)
    if exit_:
        b.stop_any_social_diversion()
        return
    popped, r = b.pop_script()
    if popped:
        return
    if (b.vm.cue_layer >> 2) & 1:                               # IsLayerCued(2) 0x004591D0
        h = b.get_what_this_sprite_is_holding1(b.cursor_sprite)
        p = b.get_ball_point(b.sprite, b.map_from_uball(10))
        if h is not None and b.get_distance_from_point_to_sprite2(p, h) < 0x14:
            b.attach_sprite(h, b.map_from_uball(3), 0, -1, None, 1, 0)
            b.ingest_sprite(h)
            b.f4914 = 1
            b.f3EA4 = 1
            b.f491A = 1
            b.ev('cursor', 'PushTransitionToNeutral', 0)        # XCursor 0x00434540
            CU.xcursor(b.pet.run).push_transition_to_neutral(0)
            b.set_plan_step_status(3)
            return
    if r & 1:
        b.set_plan_step_status(4)


STATES = {ST_EAT_FROM_HAND: state_eat_from_hand}
PLANS = {PLAN_PRE_WAIT: plan_trick_pre_wait, PLAN_BOUNCE_ON_SPRITE: plan_trick_bounce_on_sprite,
         PLAN_FETCH_SPRITE: plan_trick_fetch_sprite,
         PLAN_LEFT_OR_RIGHT: plan_trick_perform_left_or_right,
         PLAN_PERFORM_METASCRIPT: plan_trick_perform_metascript,
         PLAN_SLIDE_ON_WALL: plan_trick_slide_on_wall, PLAN_TOY_BALANCE: plan_trick_toy_balance}
GOAL_EXECUTES = {GOAL_TRAIN_TRICKS: goal_train_tricks_execute,
                 GRI.GOAL_GREET_USER: GRI.goal_greet_user_execute}
EVENT_HANDLERS = {'EventTreat': event_treat}
OVERRIDES = ()


def merge_into(PB):
    """goalvoice.merge_into(PB) unless already done, then this module's mixin (what Brain lacks),
    dicts and event handler (goalevent's EVENT_HANDLERS)."""
    if not all(k in PB.GOAL_EXECUTES for k in GVO.GOAL_EXECUTES):
        GVO.merge_into(PB)
    for k, v in vars(TricksMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)
    GV.EVENT_HANDLERS.update(EVENT_HANDLERS)


# --------------------------------------------------------------------------------------------
# self-test

BULLDOG = GE.BULLDOG
CALICO = GE.CALICO
TREAT_BOX = 'Beef Treat Box'
# name: (lnz, scene, [(tick, action, args...)]): 'grab' x y = the user takes the treat there,
# 'move' x y, 'mouth' = the cursor (and the treat) to the pet's mouth (ball 10),
# 'wiggle' x y = the cursor (and the treat) to (x, y), then left and right by 6 px every frame for
# WIGGLE_TICKS frames (CursorSprite::HandleCursorWiggling sees a wiggle after 20 samples), 'drop' =
# the button up.
WIGGLE_TICKS = 24
TRICK_CASES = {
    # four waits, then the trick drawn for gesture 0 (no wiggle)
    'wait-timeout': (BULLDOG, 'Family_Room', [(4, 'grab', 600, 560), (5, 'move', 560, 540)]),
    # a wiggle beside the dog / above it: the gesture's trick (PerformMetascript / LeftOrRight /
    # SlideOnWall)
    'wiggle-side': (BULLDOG, 'Family_Room', [(4, 'grab', 600, 560), (5, 'move', 560, 540),
                                             (80, 'wiggle', 560, 540)]),
    'wiggle-above': (BULLDOG, 'Family_Room', [(4, 'grab', 600, 560), (5, 'move', 560, 540),
                                              (80, 'wiggle', 480, 380)]),
    # the treat to the mouth: EatFromHand, LearnTrick(1) (after a trick was drawn)
    'eat-from-hand': (BULLDOG, 'Family_Room', [(4, 'grab', 600, 560), (5, 'move', 560, 540),
                                               (80, 'wiggle', 560, 540), (150, 'mouth')]),
    # a cat with trait 0x10 = 0 (most; some have 100, docs/reverse-engineering/notes/tricks.md): no training
    'cat': (CALICO, 'Family_Room', [(4, 'grab', 600, 560), (5, 'move', 560, 540)]),
}
# wait-timeout: with the growth blend seed 1's dog takes the treat before the wait times out
TRICK_SEEDS = {'wait-timeout': (2, 5)}


def selftest(name, seed=1, ticks=1200, verbose=True):
    """A brain pet with a trick memory (tools/petinit.py trick_memory on a second generator) in a
    bare SceneRun, a Beef Treat (the Beef Treat Box's class 1) the user takes and holds; the
    schedule's mouse / gesture actions.  -> what happened."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    import petinit as PI
    import goallove as GLO
    merge_into(PB)
    lnz, scene, acts = TRICK_CASES[name]
    run = SA.SceneRun(scene, None, seed)
    run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (480, 600), brain=True)
    p = [x for x in run.beh.values() if getattr(x, 'brain', None) is not None][0]
    b = p.brain
    b.init_goalexec()
    b.know_run_toys()
    pi = PI.PetzInfo()
    pi.f8 = 0                                   # no refusals (InitPetSprite's rand2(1, 3) otherwise)
    PI.trick_memory(GM.MsvcRand(seed + 100), pi, b.get_adj_value(1) == 1)
    b.petzinfo = pi
    treat = run.make_toy(TREAT_BOX, (600, 560), index=1)
    for _ in range(3):
        run.step()
    draws = []
    GLO._trace_draws(b.rng, draws)
    out = {'name': name, 'goals': [], 'plans': [], 'modes': [], 'tricks': [], 'learnt': [],
           'ate': False, 'unported': set(), 'end': None}
    if verbose:
        print('== %s (%s) seed %d' % (name, lnz.split('/')[1], seed))
    learn = b.learn_trick

    def spy(flag):
        k = (b.f3E28 * 5 + b.f3E2C) * 3 + b.f3E30
        w0 = pi.tricks[k][4] if 0 <= k < N_TRICKS else None
        learn(flag)
        out['learnt'].append((flag, k, w0, pi.tricks[k][4] if 0 <= k < N_TRICKS else None))
    b.learn_trick = spy
    ingest = b.ingest_sprite

    def spy_ingest(sp):
        out['ate'] = out['ate'] or (sp is treat and b.sm.cur == ST_EAT_FROM_HAND)
        ingest(sp)
    b.ingest_sprite = spy_ingest
    last = None
    nrun = len(run.events)
    wig = None
    out['gestures'] = []
    for t in range(ticks):
        if wig is not None and t < wig[0] + WIGGLE_TICKS:
            run.move(wig[1] + (6 if (t - wig[0]) % 2 else -6), wig[2])
        for a in acts:
            if a[0] != t:
                continue
            if a[1] == 'grab':
                run.move(a[2], a[3])
                run.press(a[2], a[3])
            elif a[1] == 'move':
                run.move(a[2], a[3])
            elif a[1] == 'mouth':
                x, y = b.get_ball_point(b.sprite, b.map_from_uball(10))
                run.move(x, y)
            elif a[1] == 'wiggle':
                wig = (t, a[2], a[3])
                run.move(a[2], a[3])
            elif a[1] == 'drop':
                run.release(*run.at)
        if out['ate'] is False and any(a[1] == 'mouth' for a in acts if a[0] <= t) and t % 8 == 0:
            # (every 8th frame: a cursor following the mouth every frame is itself a wiggle)
            x, y = b.get_ball_point(b.sprite, b.map_from_uball(10))
            run.move(x, y)
        d0 = len(draws)
        run.step()
        for (_tk, _i, what, a) in run.events[nrun:]:
            if what == 'pet' and a and a[0] == 'brain':
                e = a[1:]
                if e[0] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                    out['unported'].add(tuple(e[:2]))
        nrun = len(run.events)
        gs = CU.get(run).f3CC8
        if gs != -1 and (not out['gestures'] or out['gestures'][-1][1] != gs):
            out['gestures'].append((run.tick, gs))
        g = b.gm.goals[0]
        if g.goal == GOAL_TRAIN_TRICKS:
            if g.goal not in out['goals']:
                out['goals'].append(g.goal)
            if g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
            if not out['modes'] or out['modes'][-1] != g.f3C:
                out['modes'].append(g.f3C)
            if g.f3C == 4 and (not out['tricks'] or out['tricks'][-1] != (g.a30, g.a28, g.a2c)):
                out['tricks'].append((g.a30, g.a28, g.a2c))
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d g%3d st%d m%d p%3d %2d.%d | state %02X | draws %s' % (
                run.tick, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4),
                GM.c_rem(g.pt.step, 4), b.sm.cur, GE._fmt_draws(draws[d0:])))
        last = key
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(TRICK_CASES):
        for seed in seeds or TRICK_SEEDS.get(name, (1, 2)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)
                   or (u[0] == 'state.unported' and u[1] in STATES)]
            print('  -> goals %s plans %s modes %s tricks %s learnt %s ate %s gestures %s unported %s' % (
                r['goals'], [hex(x) for x in r['plans']], r['modes'], r['tricks'], r['learnt'],
                r['ate'], r['gestures'], sorted(r['unported'])))
            good = not bad
            if name == 'cat':
                good = good and not r['goals']
            else:
                good = good and r['goals'] == [GOAL_TRAIN_TRICKS] and PLAN_PRE_WAIT in r['plans'] \
                    and bool(r['tricks'])
            if name == 'wait-timeout':
                good = good and r['tricks'][0][0] in (PLAN_BOUNCE_ON_SPRITE, PLAN_FETCH_SPRITE,
                                                      PLAN_TOY_BALANCE)
            if name.startswith('wiggle'):
                good = good and bool(r['gestures']) and r['tricks'][0][0] in (
                    PLAN_PERFORM_METASCRIPT, PLAN_LEFT_OR_RIGHT, PLAN_SLIDE_ON_WALL)
            if name == 'eat-from-hand':
                good = good and r['ate'] and any(f == 1 for f, *_ in r['learnt'])
            if not good:
                print('  !! %s seed %d' % (name, seed))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
