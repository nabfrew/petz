#!/usr/bin/env python3
"""Births, newborns, mothering and growing up (docs/reverse-engineering/notes/newborn.md; mirror: faithful/born.js).  Transcribed
from the disassembly of `Petz 4.exe`:

  shell   PetSprite::DeliverOffspring 0x0051BBA0, the family branch of InitPetSprite_LearnAboutSelf
          (0x0054DDD1 .. 0x0054E26E: the birth, the carried baby coming out with its mother, the
          growing up), PetSprite::CarryBaby 0x0051DDF0, DoBirthDialog 0x00481800 (DIALOG 188, proc
          0x00480E80), DoGrowingUpDialog 0x00480BC0 (DIALOG 186 / 187, proc 0x004808A0),
          Sprite_Case::FixIconList 0x0055F0C0 (vslot 0x2EC)
  pet     (SetPetIAmCarrying 0x00490440 / GetPetIAmCarrying 0x0054C400: tools/goalexec.py),
          GetIsDependent 0x0054C350 (vslot 0x138 -> PetzInfo::GetIsDependent 0x00556D40),
          FindPetByDependentID 0x0049F6F0, CrawlToSprite1 0x0048E780 (vslot 0x660)
  goals   2 GoalAdultAndChildTogether::Execute 0x004D4270, 0x3B GoalMothering::Execute 0x004E1430,
          0x3C GoalMotheringGroom::Execute 0x004E17B0, 0x3F GoalNesting::Execute 0x004E2260,
          0x40 GoalNewbornWriggle::Execute 0x004E2750, 0x43 GoalNurse::Execute 0x004E2E40
  plans   0x37 PlanMothering::Execute 0x004FDCB0 (byte table 0x004FE0C8, dword table 0x004FE0A8),
          0x3C PlanNewbornCrawl::Execute 0x004FEA50, 0x3F PlanNurse::Execute 0x004FF3C0 (byte table
          0x004FFC84, dword table 0x004FFC2C)

Not ported (TBD, see docs/reverse-engineering/notes/newborn.md): LnzInfo::Mate's looks (breed vslots 0x474 / 0x478,
DoLnzMate 0x00465030: the newborn is drawn from its breed's kitten / puppy LNZ, PORT), the goals
whose plans are not transcribed (0xA CarryPet / plan 0xA 0x004F2B20, 0x1C FierceInfant / plan 0x1D
0x004F7670, 0x4B PutToBed / plan 0x47 0x005025E0, 0x63 SuckleSprite / plan 0x5F 0x005089F0) and the
states they reach (5 StateNewbornCrawl 0x004C4720, 0x16 StateCarryPetDock 0x00498010, 0x43 / 0x44
StateSucklingStand / StateSucklingOnBack), plan 0x52 SleepTogether (Nesting's third round).

Every rand() draw is made in the original's order and documented where it is made.

Self-test: `python tools/born.py [variant ...] [seed ...]` (no argument: the shell part too; `--shell`:
only it).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goallove as GLO  # noqa: E402
import goalpaint as GPA  # noqa: E402
import petsensors as PS  # noqa: E402
import petinit  # noqa: E402
from headshot import create_head_shot  # noqa: E402
from goalexec import crand, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402
from locomote import pick_from3, norm_angle  # noqa: E402

# PetPlanName
PLAN_METASCRIPT = GE.PLAN_METASCRIPT       # 0x36
PLAN_MOTHERING = 0x37
PLAN_NEWBORN_CRAWL = 0x3C
PLAN_NURSE = 0x3F
PLAN_SLEEP_ON_SPRITE = 0x51
PLAN_SLEEP_TOGETHER = 0x52
PLAN_SWAT_SPRITE = 0x61
# PetGoalName
GOAL_ADULT_AND_CHILD_TOGETHER = 2
GOAL_MOTHERING = 0x3B
GOAL_MOTHERING_GROOM = 0x3C
GOAL_NESTING = 0x3F
GOAL_NEWBORN_WRIGGLE = 0x40
GOAL_NURSE = 0x43
# PetState
ST_NEWBORN_CRAWL = 5                # StateNewbornCrawl 0x004C4720 (tools/goalinfant.py)
# UActions
UA_MOTHERING = 0x1B0                # PlanMothering 3.0 (MotheringGroom's a2c 0x1B1 is not read)
UA_MOTHERING_GROOM = 0x1B1
UA_NURSE_WAIT = 0x1B2               # PlanNurse 3.0
UA_NURSE_BABY = (0x1AE, 0x1AB)      # PlanNurse 8.0, 9.0 / 11.0
UA_WRIGGLE = (0x2A, 0x1AD)          # GoalNewbornWriggle: PlanMetascript a28
UA_CRAWL = (0x22, 0x21, 0x20)       # PlanNewbornCrawl 0.0 / 1.0 / 2.0
ACT_PAIRS = {1: (0x145, 0x146), 2: (0x147, 0x148), 3: (0x157, 0x158), 4: (0x159, 0x15A),
             5: (0x15B, 0x15C)}     # GoalAdultAndChildTogether
DETACH_ALL = 0x29A
NEWBORN_AGE = 0                     # PetzInfo::GetNewbornAge 0x00556B50
INFANT_AGE = 6                      # PetzInfo::GetInfantAge 0x00556B90
JUVENILE_AGE = 12                   # PetzInfo::GetJuvenileAge 0x00556BD0
POD_BIO = {0: 0x32, 1: 0x32, 2: 0x32, 3: 0, 4: 0, 5: 0, 6: 0xA, 7: 0, 8: 0}   # PetzInfoPOD 0x005532D0
WM_BIRTH = 10                       # CommandList request / WM_USER 0x864 -> DoBirthDialog
WM_GROWING_UP = 11                  # CommandList request / WM_USER 0x865 -> DoGrowingUpDialog
DLG_BIRTH = 188
DLG_GROWING_UP = 186                # 187 when the name is taken


def _brain(sp):
    return PS.brain_of(sp)


def pet_sprite_list(run):
    """g_PetSpriteList 0x00643B0C: every pet of the session (tools/oberon.py all_pets), else the
    self-test's run.brains, else the run's brain pets (tools/petsensors.py pet_brains)."""
    ob = getattr(run, 'session', None)
    if ob is not None:
        return ob.all_pets()
    if getattr(run, 'brains', None):
        return [b for b in run.brains if not getattr(b, 'deleted', False)]
    return PS.pet_brains(run)


def _phase(pt):
    return GM.c_rem(pt.step, 4)


# --------------------------------------------------------------------------------------------
# the pet

class BornMixin:
    """PetSprite members of the family: carrying the baby, the dependent flag and links."""

    def get_is_dependent(self):
        """PetSprite::GetIsDependent 0x0054C350 (vslot 0x138) -> PetzInfo::GetIsDependent
        0x00556D40: byte +0x5BBA2."""
        return bool(getattr(getattr(self, 'petzinfo', None), 'f5BBA2', 0))

    def find_pet_by_dependent_id(self, i):
        """FindPetByDependentID 0x0049F6F0 (cdecl)(short id): the first pet of g_PetSpriteList
        whose word +0x3698 == id, else NULL.  -> its sprite."""
        o = self.find_pet_by_id(i)
        return o.sprite if o is not None else None

    def find_pet_by_id(self, i):
        """The inlined g_PetSpriteList scan on +0x3698 (tools/petcase.py's, the pet door states,
        CarryBaby's callers) -> that pet's brain, else None."""
        for o in pet_sprite_list(self.pet.run):
            if getattr(o, 'pet_id', None) == i:
                return o
        return None

    # vslots 0x45C GetIsNewborn / 0x460 GetIsInfant (PetzInfo 0x00556B60 / 0x00556BA0: the age,
    # biorhythm 8, in 0..5 / 6..11; no draw): tools/petbrain.py's `newborn` / `infant` constants
    # become these (its __init__'s assignments are dropped); `adult` stays (GetIsAdult draws).
    newborn = property(lambda self: 0 <= self.bio[8].get_val() < INFANT_AGE, lambda self, v: None)
    infant = property(lambda self: INFANT_AGE <= self.bio[8].get_val() < JUVENILE_AGE, lambda self, v: None)

    def carry_baby(self):
        """PetSprite::CarryBaby 0x0051DDF0: dep = the g_PetSpriteList pet whose +0x3698 is +0x4904
        (-1 or none -> false); dep SetDrawPoint(GetBallPoint(MapFromUBall(3))) (vslot 0x38);
        IsSafeToAttachSprite(dep, +0x3CC8, 0x1E) false -> false; AttachSprite(dep, +0x3CC8, 0, dep a
        cat ? 0x24 : 0x36, 0, 1, 0); SetPetIAmCarrying(dep); true.  No draws."""
        if self.f4904 == -1:
            return False
        dep = self.find_pet_by_dependent_id(self.f4904)
        if dep is None:
            return False
        ball = getattr(self, 'f3CC8', None)
        if ball is None:
            ball = self.map_from_uball(3)
        x, y = self.get_ball_point(self.sprite, self.map_from_uball(3))
        self.set_sprite_draw_point(dep, x, y)
        if not self.is_safe_to_attach_sprite(dep, ball, 0x1E):
            return False
        self.attach_sprite(dep, ball, 0, 0x24 if self.get_adj_value_of(dep, 1) == 0 else 0x36, 0, 1, 0)
        self.set_pet_i_am_carrying(dep)
        return True

    def crawl_to_sprite1(self, sp):
        """PetSprite::CrawlToSprite1 0x0048E780 (vslot 0x660): +0x3DD8 = +0x4B30 = sp,
        ResetStack(0, 5), NewState(5) (StateNewbornCrawl: tools/goalinfant.py)."""
        self.f3DD8 = sp
        self.f4B30 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_NEWBORN_CRAWL)

    def eyes_closed(self):
        """CharacterSprite::EyesClosed 0x00530720 (vslot 0x3C0): the eyelid fudgers shut
        (petfudge 'closed')."""
        self.ev('eyes', 'closed')

    def map_from_uball_of(self, sp, n):
        """sp vslot 0xE8 MapFromUBall(n): this pet's or another pet's; -1 for anything else."""
        o = self if sp is self.sprite else _brain(sp)
        return o.map_from_uball(n) if o is not None else -1


OVERRIDES = ('get_is_dependent', 'find_pet_by_dependent_id', 'find_pet_by_id', 'carry_baby', 'newborn',
             'infant')


# --------------------------------------------------------------------------------------------
# goals

def _goal_tail_3_4(g):
    """The tail of these Goal::Execute bodies (`cmp 2; jle; cmp 4; jg`, 0x004E1443 / 0x004E17C3 /
    0x004E2E71): status 3 / 4 -> 5, others stay (a failed plan ends the goal)."""
    if 2 < g.status <= 4:
        g.status = 5


def goal_mothering_execute(b, g):
    """GoalMothering::Execute 0x004E1430 (goal 0x3B): +0x139 = 0.  Status 0: +0x138 = 1, plan
    0x37, plan sp2 = sp2, plan a2c = 0x1B0, plan a28 = crand(100) < 50 ? 0 : -2 [draw].  Status
    3 / 4 -> 5."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_MOTHERING
        g.pt.sp2 = g.p2
        g.pt.a2c = UA_MOTHERING
        g.pt.a28 = 0 if crand(b.rng, 100) < 0x32 else -2
    else:
        _goal_tail_3_4(g)


def goal_mothering_groom_execute(b, g):
    """GoalMotheringGroom::Execute 0x004E17B0 (goal 0x3C): +0x139 = 0.  Status 0: +0x138 = 1,
    plan 0x37, plan sp2 = sp2, a28 = -2, a2c = 0x1B1.  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_MOTHERING
        g.pt.sp2 = g.p2
        g.pt.a28 = -2
        g.pt.a2c = UA_MOTHERING_GROOM
    else:
        _goal_tail_3_4(g)


def goal_nurse_execute(b, g):
    """GoalNurse::Execute 0x004E2E40 (goal 0x43): +0x139 = 0.  Status 0: the active goal's
    priority < 100 -> 100; +0x138 = 0; plan 0x3F; plan a28 = !GetIsNewborn() (vslot 0x45C: the
    mother 1, the baby 0).  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        a = b.gm.active_goal_token()
        if a.priority < 100:
            a.priority = 100
        g.f138 = 0
        g.pt.plan = PLAN_NURSE
        g.pt.a28 = 0 if b.get_is_newborn() else 1
    else:
        _goal_tail_3_4(g)


def goal_newborn_wriggle_execute(b, g):
    """GoalNewbornWriggle::Execute 0x004E2750 (goal 0x40): +0x139 = 0.  Status 0: +0x138 = 1;
    EyesClosed (vslot 0x3C0); plan 0x36 (Metascript); age = biorhythm 8; age > GetNewbornAge (0)
    and crand(100) < 2 * age [draw] -> (crand(100) < 25 [draw] -> plan 0x3C NewbornCrawl, a2c =
    a30 = 0; else a28 = 0x2A, a2c = a30 = 0); else a28 = 0x1AD, a2c = a30 = 0.  Status 3 / 4 ->
    5."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        b.eyes_closed()
        g.pt.plan = PLAN_METASCRIPT
        age = b.bio[8].get_val()
        if age > NEWBORN_AGE and crand(b.rng, 100) < age * 2:
            if crand(b.rng, 100) < 0x19:
                g.pt.plan = PLAN_NEWBORN_CRAWL
            else:
                g.pt.a28 = UA_WRIGGLE[0]
        else:
            g.pt.a28 = UA_WRIGGLE[1]
        g.pt.a2c = g.pt.a30 = 0
    elif g.status in (3, 4):
        g.status = 5


def goal_nesting_execute(b, g):
    """GoalNesting::Execute 0x004E2260 (goal 0x3F): +0x139 = 1.  Status 0: +0x138 = 1;
    IsSpriteInStrongContainer1(sp1) (vslot 0x360) -> status 5; else IsSpriteInContainer1(sp1)
    (vslot 0x35C) -> +0x3C = 0, else +0x3C < 2 -> +0x3C = 1; then by +0x3C: 0 plan 0x61
    SwatSprite (plan sp1 = sp1); 1 plan 0x51 SleepOnSprite (sp1, a28 0, a2c 1, a30 0); 2 plan
    0x52 SleepTogether (a28 1, a2c = crand(100) < 0x46 [draw], a30 1).  Status 3: +0x3C >= 2 -> 5,
    else +0x3C += 1, the active goal's status 0 and UpdateGoals (GoalManager vslot 0x14).
    Status 4 -> 5.  Plan 0x52 is in tools/goalmore.py."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        elif g.f3C < 2:
            g.f3C = 1
        if g.f3C == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
            g.pt.sp1 = g.p1
        elif g.f3C == 1:
            g.pt.plan = PLAN_SLEEP_ON_SPRITE
            g.pt.sp1 = g.p1
            g.pt.a28, g.pt.a2c, g.pt.a30 = 0, 1, 0
        elif g.f3C == 2:
            g.pt.plan = PLAN_SLEEP_TOGETHER
            g.pt.a28 = 1
            g.pt.a2c = int(crand(b.rng, 100) < 0x46)
            g.pt.a30 = 1                     # plan 0x52 PlanSleepTogether: tools/goalmore.py
    elif g.status == 3:
        if g.f3C >= 2:
            g.status = 5
        else:
            g.f3C += 1
            b.gm.set_active_goal_status(0)
            b.gm.update_goals()
    elif g.status == 4:
        g.status = 5


def goal_adult_and_child_together_execute(b, g):
    """GoalAdultAndChildTogether::Execute 0x004D4270 (goal 2): +0x139 = 1; r = rand2(1, 5)
    [draw]; r 3 or 4 and sp2 and (this pet or sp2 a cat: GetAdjValue(1) == 0) -> r =
    PickFrom3(1, 2, 5) [draw]; (a, c) = r 1 (0x145, 0x146), 2 (0x147, 0x148), 3 (0x157, 0x158), 4
    (0x159, 0x15A), 5 (0x15B, 0x15C); AmIAnAdultToYou(sp2) (vslot 0x91C) ->
    StandardFaceToFaceGoalLogic(g, a, c, 0x4B), else (g, c, a, 0x4B) (tools/goalface.py)."""
    g.f139 = 1
    r = b.rand2(1, 5)
    if r in (3, 4) and g.sp2 is not None and g.sp2 is not EMPTY:
        if b.get_adj_value(1) == 0 or b.get_adj_value_of(g.sp2, 1) == 0:
            r = pick_from3(b, 1, 2, 5)
    a, c = ACT_PAIRS[r]
    if b.am_i_an_adult_to_you(g.sp2):
        b.standard_face_to_face_goal_logic(g, a, c, 0x4B)
    else:
        b.standard_face_to_face_goal_logic(g, c, a, 0x4B)


# --------------------------------------------------------------------------------------------
# plans

def plan_mothering(b, pt):
    """PlanMothering::Execute 0x004FDCB0 (plan 0x37).  Status 0 -> 1.
      0.0  ResetLocomoteVariables0; +0x3D6C = 0x20; +0x3DE8 = sp2; LocomoteToSprite1(sp2).
      0.1, 1.1  step ticks / 14 > 10 and crand(100) < MapTraitToRange(2, 3, 8) [draw] -> reward
           + PlanSuccess.
      1.0  DetachSprites(-1, 0x29A); n = sp2's GetNosePointIfFacingForward (vslot 0x8F0); d = a28
           -2 ? 10 : a28; +0x4AF0 SetDrawPoint(ProjectPointGivenRotation(n,
           GetSpriteRotation1(sp2), (0, d), 0)); ResetLocomoteVariables0; +0x3D6C = 0x20; byte
           +0x3D75 = 0; +0x3D84 = 5; LocomoteToSprite1(+0x4AF0); +0x303C = 4.
      2.0  LookForward; EyeTrackSprite1(sp2); ResetDockingVariables0; +0x3CB8 = +0x3C80 =
           MapFromUBall(10); a28 -2: (x, y) = GetBallPoint(sp2, sp2's MapFromUBall(0x10));
           GetSpriteRotation1(sp2) < 1 -> +0x3C88 = -0x28, x -= 15, else 0x28, x += 15; +0x4AF0
           SetDrawPoint(x, y); +0x3B8C = sp2, +0x3B90 = sp2 ? 3 : -1; else +0x3C88 = rand2(0x78,
           0x88) [draw]; +0x3C78 = 0x14; BounceDockToSprite2(sp2, MapFromUBall(0x1D)).
      2.3  SetupGoToStep(0).
      3.0  PlayUAction4(0x1B0, 0, sp1, sp2, 1).
      4.0  reward + PlanSuccess.
    Tail (plan unchanged): phase 1 and ticks / 14 > 10 -> reward + PlanSuccess; phase 2 ->
    status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    gm = b.gm
    before = pt.plan
    sp2 = pt.sp2
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3DE8 = sp2
        b.locomote_to_sprite1(pt.p2)
    elif s in (1, 5):
        if pt.step_ticks14 > 10:
            t = b.map_trait_to_range(2, 3, 8)
            if crand(b.rng, 100) < t:
                _reward_and_succeed(b)
                return
    elif s == 4:
        b.detach_sprites(-1, DETACH_ALL)
        o = _brain(sp2)
        nose = o.get_nose_point_if_facing_forward() if o is not None else b.get_sprite_location1(sp2)
        d = 10 if pt.a28 == -2 else pt.a28
        p = b.project_point_given_rotation(nose, b.get_sprite_rotation1(sp2), 0, d, 0)
        b.f4AF0.place(p[0], p[1])
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D75 = 0
        b.f3D84 = 5
        b.locomote_to_sprite1(b.f4AF0)
        b.vm.head_track_acuteness = 4                           # +0x303C
    elif s == 8:
        b.look_forward()
        b.eye_track_sprite1(sp2)
        b.reset_docking_variables0()
        m = b.map_from_uball(10)
        b.f3CB8 = b.f3C80 = m
        if pt.a28 == -2:
            x, y = b.get_ball_point(sp2, b.map_from_uball_of(sp2, 0x10))
            if b.get_sprite_rotation1(sp2) < 1:
                b.f3C88 = -0x28
                x -= 0xF
            else:
                b.f3C88 = 0x28
                x += 0xF
            b.f4AF0.place(x, y)
            b.f3B8C = sp2
            b.f3B90 = 3 if sp2 is not None else -1
        else:
            b.f3C88 = b.rand2(0x78, 0x88)
        b.f3C78 = 0x14
        b.bounce_dock_to_sprite2(sp2, b.map_from_uball(0x1D))
    elif s == 0xB:
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 0xC:
        b.play_uaction4(UA_MOTHERING, 0, pt.sp1, sp2, 1)
    elif s == 0x10:
        _reward_and_succeed(b)
        return
    if before == pt.plan and _phase(pt) == 1 and pt.ticks14 > 10:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def _nurse_fail(b, pt):
    """PlanNurse 6.3 / 12.0: sp2 ResetStack(0, 5) (vslot 0x84), PlanFailure."""
    b.reset_stack_of(pt.sp2, 0, 5)
    b.gm.plan_failure()


def plan_nurse(b, pt):
    """PlanNurse::Execute 0x004FF3C0 (plan 0x3F; steps 0..0x30).  Status 0: status 1; a28 1 (the
    mother) -> sp2 AddGoal(GoalToken(0x43 Nurse, the active goal's priority, this, this, -1, -1,
    -1)); else SetupGoToStep(0x20) (8.0) and return.  The steps' x.0 marked * set +0x4C (goto) =
    0x30 (the resume step).
    The mother:
      0.0* DetachSprites(-1, 0x29A); ResetLocomoteVariables0; +0x3D6C = 0x20; +0x3DE8 = sp2;
           LocomoteToSprite1(sp2).
      0.1  step ticks / 14 > 15 -> SetupGoToStep(0x1B) (6.3: fail).
      1.0  (x, y) = GetSpriteLocation1(sp2); +0x4AF0 SetDrawPoint(x, y - 0x37); crand(100) < 50
           [draw] -> byte +0x6C = 1, ball = MapFromUBall(0x10), else 0, MapFromUBall(10); +0x3CB8 =
           ball; +0x3DA8 = 1; +0x3C78 = 0; +0x3D64 = -0x40, +0x3D68 = 0x40;
           BounceDockToSprite2(+0x4AF0, -1).
      2.0* EyeTrackSprite1(sp2); ResetDockingVariables0; rot = GetSpriteRotation1(this); r = +0x6C
           ? (rot < 0 ? rand2(-0x46, -0x32) : rand2(0x32, 0x46)) : rand2(-0x14, 0x14) [draw];
           |r - rot| < 0x19 -> SetupGoToStep(0xC), return; else LookForward, BounceToRotation1(r).
      3.0* PlayUAction4(0x1B2, 0, sp1, sp2, 1).
      4.0* rot = GetSpriteRotation1(this); a28 != 1 -> ua 0 and nothing else; +0x6C: rot > 0 -> +0x4B9C = -5, ua 0x1B8, +0xB0 =
           0x166, else -6, 0x1B7, 0x165; not +0x6C: crand(100) < 50 [draw] -> -6, 0x1B5, 0x165,
           else -5, 0x1B6, 0x166; PlayUAction4(ua, 0, sp1, sp2, 1).
      5.0* crand(100) < 25 [draw] -> LookAtSprite1(sp2), else crand(100) < 25 [draw] ->
           LookAtUser; PlayUAction4(+0xB0 == 0x166 ? 0x1B4 : 0x1B3, 0, sp1, sp2, 1).
      5.1  o = sp2's active goal: its plan is this one at step >= 0x2C -> SetupGoToStep(0x18);
           else step ticks / 14 > 0x14 or not this plan -> SetupGoToStep(0x1B).
      5.2  SetupGoToStep(0x14).
      6.0* a28 1: ua = +0xB0 (0 too, when she gave up before she lay down), else (sp2's plan not
           this one -> SetupGoToStep(0x1B), return) ua = sp2's +0xB0, +0x3B8C = sp1, +0x3B90 = sp1
           ? 3 : -1, ua 0 -> SetupGoToStep(0x1B), return; PlayMaltoUAction4(ua, 0x167, 0, sp2).
      6.3, 12.0  sp2 ResetStack(0, 5), PlanFailure.
      7.0  reward + PlanSuccess.
    The baby:
      8.0* PlayUAction4(0x1AE, 0, sp1, sp2, 1).
      8.1  sp2's plan is this one: its step >= 0x14 -> SetupGoToStep(0x24); not this one ->
           SetupGoToStep(0x33) (fail).
      8.2  SetupGoToStep(0x20).
      9.0* ResetStack(0, 5), +0x3B8C = sp1, +0x3B90; PlayUAction4(0x1AB, 0, sp1, sp2, 1).
      10.0* +0x3B8C = sp1, +0x3B90; +0x3DB4 = sp2's MapFromUBall(0x10); CrawlToSprite1(sp2).
      10.1 step ticks / 14 > 0x14 or sp2's plan not this one -> SetupGoToStep(0x33).
      11.0* +0x3B8C = sp1, +0x3B90; PlayUAction4(0x1AB, 0, sp1, sp2, 1).
      11.1 sp2's plan is this one at step >= 0x18 -> SetupGoToStep(0x18) (6.0); else (sic: no test
           of the plan) SetupGoToStep(0x28) on 11.2.
      11.2 SetupGoToStep(0x28).
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    gm = b.gm
    before = pt.plan
    sp1, sp2 = pt.sp1, pt.sp2
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            pr = gm.active_goal_token().priority
            b.add_goal_to(sp2, GM.GoalToken(GOAL_NURSE, pr, b.sprite, b.sprite, -1, -1, -1))
        else:
            gm.setup_go_to_step(pt, 0x20)
            return
    o = b.get_active_goal_of(sp2)
    same = o is not None and o.pt.plan == pt.plan
    s = pt.step
    if s in (0, 8, 0xC, 0x10, 0x14, 0x18, 0x20, 0x24, 0x28, 0x2C):
        pt.goto = 0x30
    if s == 0:
        b.detach_sprites(-1, DETACH_ALL)
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3DE8 = sp2
        b.locomote_to_sprite1(pt.p2)
    elif s == 1:
        if pt.step_ticks14 > 0xF:
            gm.setup_go_to_step(pt, 0x1B)
            return
    elif s == 4:
        x, y = b.get_sprite_location1(sp2)
        b.f4AF0.place(x, y - 0x37)
        if crand(b.rng, 100) < 0x32:
            pt.f6C = 1
            ball = b.map_from_uball(0x10)
        else:
            pt.f6C = 0
            ball = b.map_from_uball(10)
        b.f3CB8 = ball
        b.f3DA8 = 1
        b.f3C78 = 0
        b.f3D64 = -0x40
        b.f3D68 = 0x40
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 8:
        b.eye_track_sprite1(sp2)
        b.reset_docking_variables0()
        rot = b.get_sprite_rotation1(b.sprite)
        if pt.f6C:
            r = b.rand2(-0x46, -0x32) if rot < 0 else b.rand2(0x32, 0x46)
        else:
            r = b.rand2(-0x14, 0x14)
        if abs(r - rot) < 0x19:
            gm.setup_go_to_step(pt, 0xC)
            return
        b.look_forward()
        b.bounce_to_rotation1(r)
    elif s == 0xC:
        b.play_uaction4(UA_NURSE_WAIT, 0, sp1, sp2, 1)
    elif s == 0x10:
        rot = b.get_sprite_rotation1(b.sprite)
        if pt.a28 != 1:                                         # 0x004FF72F: past the choice, no draw
            ua = 0
        elif pt.f6C:
            if rot > 0:
                b.f4B9C, ua, pt.fB0 = -5, 0x1B8, 0x166
            else:
                b.f4B9C, ua, pt.fB0 = -6, 0x1B7, 0x165
        elif crand(b.rng, 100) < 0x32:
            b.f4B9C, ua, pt.fB0 = -6, 0x1B5, 0x165
        else:
            b.f4B9C, ua, pt.fB0 = -5, 0x1B6, 0x166
        b.play_uaction4(ua, 0, sp1, sp2, 1)
    elif s == 0x14:
        if crand(b.rng, 100) < 0x19:
            b.look_at_sprite1(sp2)
        elif crand(b.rng, 100) < 0x19:
            b.look_at_user()
        b.play_uaction4(0x1B4 if pt.fB0 == 0x166 else 0x1B3, 0, sp1, sp2, 1)
    elif s == 0x15:
        if same and o.pt.step >= 0x2C:
            gm.setup_go_to_step(pt, 0x18)
            return
        if pt.step_ticks14 > 0x14 or not same:
            gm.setup_go_to_step(pt, 0x1B)
            return
    elif s == 0x16:
        gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0x18:
        if pt.a28 == 1:
            ua = pt.fB0
        else:
            if not same:
                gm.setup_go_to_step(pt, 0x1B)
                return
            ua = o.pt.fB0
            b.f3B8C = sp1
            b.f3B90 = 3 if sp1 is not None else -1
            if ua == 0:                     # 0x004FF949: the baby's only, the mother jumps past it (0x004FF8BE)
                gm.setup_go_to_step(pt, 0x1B)
                return
        b.play_malto_uaction4(ua, 0x167, 0, sp2)
    elif s in (0x1B, 0x30):
        _nurse_fail(b, pt)
        return
    elif s == 0x1C:
        _reward_and_succeed(b)
        return
    elif s == 0x20:
        b.play_uaction4(UA_NURSE_BABY[0], 0, sp1, sp2, 1)
    elif s == 0x21:
        if same:
            if o.pt.step >= 0x14:
                gm.setup_go_to_step(pt, 0x24)
                return
        else:
            gm.setup_go_to_step(pt, 0x33)
            return
    elif s == 0x22:
        gm.setup_go_to_step(pt, 0x20)
        return
    elif s == 0x24:
        b.reset_stack(0, 5)
        b.f3B8C = sp1
        b.f3B90 = 3 if sp1 is not None else -1
        b.play_uaction4(UA_NURSE_BABY[1], 0, sp1, sp2, 1)
    elif s == 0x28:
        b.f3B8C = sp1
        b.f3B90 = 3 if sp1 is not None else -1
        b.f3DB4 = b.map_from_uball_of(sp2, 0x10)
        b.crawl_to_sprite1(sp2)
    elif s == 0x29:
        if pt.step_ticks14 > 0x14 or not same:
            gm.setup_go_to_step(pt, 0x33)
            return
    elif s == 0x2C:
        b.f3B8C = sp1
        b.f3B90 = 3 if sp1 is not None else -1
        b.play_uaction4(UA_NURSE_BABY[1], 0, sp1, sp2, 1)
    elif s == 0x2D:
        if same and o.pt.step >= 0x18:
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 0x2E:
        gm.setup_go_to_step(pt, 0x28)
        return
    _plan_tail(b, pt, before)


def _crawl_edge(b):
    """PlanNewbornCrawl 2.0's test: r = GetSpriteRotation1(this), (x, y) =
    GetSpriteLocation1(this), w = +0x3E08 * 2, (L, T, R, B) = g_ShlGlobals+0x2AC..: -0x20 <= r <
    0x20 -> y >= B - w; 0x20 <= r < 0x60 -> x <= L + w; -0x60 <= r < -0x20 -> x >= R - w; else
    y >= g_CurrentArea vslot 0x6C GetHorizonAt((L, T)) + w (sic: >=)."""
    r = b.get_sprite_rotation1(b.sprite)
    x, y = b.get_sprite_location1(b.sprite)
    w = b.f3E08 * 2
    L, T, R, B = b.screen()
    if -0x20 <= r < 0x20:
        return y >= B - w
    if 0x20 <= r < 0x60:
        return x <= L + w
    if -0x60 <= r < -0x20:
        return x >= R - w
    return y >= b.area_horizon_at(L, T) + w


def plan_newborn_crawl(b, pt):
    """PlanNewbornCrawl::Execute 0x004FEA50 (plan 0x3C).  Status 0: byte +0x214 (the rotation
    Fudger +0x1E0's +0x34) = 0, Fudger +0x1E0 SetAimRate(1); status 1; +0x58 = 0; m = the
    g_PetSpriteList pet whose +0x3698 is +0x4906 (the mother; none: NULL); +0x4B9C =
    NormalizeAngle(GetAngleBetweenSprites2(this, m)) (vslot 0x320); crand(100) < 0x28 [draw] ->
    SetupGoToStep(8), return; crand(100) < 0x32 [draw] -> SetupGoToStep(4), return.
      0.0 / 1.0  Fudger +0x1E0 SetFudgerNow(NormalizeAngle(GetSpriteRotation1 +2 / -2)); +0x58
                 += 1; PlayUAction4(0x22 / 0x21, 0, sp1, sp2, 1).
      0.2 / 1.2  crand(100) < 0x4B [draw] and +0x58 < 11 -> SetupGoToStep(0 / 4); else
                 SetupGoToStep(0x10).
      2.0  the edge test (_crawl_edge) -> SetupGoToStep(0x14); else +0x58 += 1,
           PlayUAction4(0x20, 0, sp1, sp2, 1).
      2.2  crand(100) < 0x4B [draw] and +0x58 < 5 -> SetupGoToStep(8); else SetupGoToStep(0x14).
      4.0  Fudger +0x1E0 SetDriftTarget(0); byte +0x214 = 1; reward + PlanSuccess.
      5.0  the same, PlanFailure.
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure.
    PORT: the rotation Fudger is an event (as tools/goalevent.py's)."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        b.vm.f214 = 0
        b.ev('fudger.setAimRate', 0x1E0, 1)
        pt.status = 1
        pt.f58 = 0
        m = b.find_pet_by_dependent_id(getattr(b, 'f4906', -1))
        b.f4B9C = norm_angle(b.get_angle_between_sprites2(b.sprite, m)) if m is not None else 0
        if crand(b.rng, 100) < 0x28:
            gm.setup_go_to_step(pt, 8)
            return
        if crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s in (0, 4):
        b.get_sprite_rotation1(b.sprite)
        rot = b.get_sprite_rotation1(b.sprite)
        b.ev('fudger.setNow', 0x1E0, norm_angle(rot + (2 if s == 0 else -2)))
        pt.f58 += 1
        b.play_uaction4(UA_CRAWL[0] if s == 0 else UA_CRAWL[1], 0, pt.sp1, pt.sp2, 1)
    elif s in (2, 6):
        if crand(b.rng, 100) < 0x4B and pt.f58 < 0xB:
            gm.setup_go_to_step(pt, 0 if s == 2 else 4)
        else:
            gm.setup_go_to_step(pt, 0x10)
        return
    elif s == 8:
        if _crawl_edge(b):
            gm.setup_go_to_step(pt, 0x14)
            return
        pt.f58 += 1
        b.play_uaction4(UA_CRAWL[2], 0, pt.sp1, pt.sp2, 1)
    elif s == 0xA:
        if crand(b.rng, 100) < 0x4B and pt.f58 < 5:
            gm.setup_go_to_step(pt, 8)
        else:
            gm.setup_go_to_step(pt, 0x14)
        return
    elif s == 0x10:
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        b.vm.f214 = 1
        _reward_and_succeed(b)
        return
    elif s == 0x14:
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        b.vm.f214 = 1
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


STATES = {}
PLANS = {PLAN_MOTHERING: plan_mothering,
         PLAN_NEWBORN_CRAWL: plan_newborn_crawl,
         PLAN_NURSE: plan_nurse}
GOAL_EXECUTES = {GOAL_MOTHERING: goal_mothering_execute,
                 GOAL_MOTHERING_GROOM: goal_mothering_groom_execute,
                 GOAL_NURSE: goal_nurse_execute,
                 GOAL_NEWBORN_WRIGGLE: goal_newborn_wriggle_execute,
                 GOAL_NESTING: goal_nesting_execute,
                 GOAL_ADULT_AND_CHILD_TOGETHER: goal_adult_and_child_together_execute}


def merge_into(PB):
    """goallove.merge_into(PB) and goalpaint.merge_into(PB) unless already done, then this
    module's mixin (OVERRIDES and what Brain lacks) and dicts."""
    if not all(k in PB.GOAL_EXECUTES for k in GLO.GOAL_EXECUTES):
        GLO.merge_into(PB)
    if not all(k in PB.GOAL_EXECUTES for k in GPA.GOAL_EXECUTES):
        GPA.merge_into(PB)
    for k, v in vars(BornMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# the shell: the birth

def port_guid(*parts):
    """PORT: XGUID_Create (UuidCreate, no rand() draw) as 16 bytes hashed from `parts`
    (tools/petinit.py ident_hash)."""
    return petinit.ident_hash('born:' + ':'.join(str(p) for p in parts))


class _Delivery(petinit.NewPet):
    """The tools/petinit.py NewPet hook for the newborn DeliverOffspring makes: the PetSprite
    ctor's draw, then DeliverOffspring's middle (`middle(np, pet)`: the attitudes, the name, the
    arrays, InitNewPetSprite(0x32)), then InitPetSprite on the loading path (the newborn is
    s_AdoptedPet's last entry: no InitNewPetSprite, no genome; its +0x4C is the seed)."""

    def __init__(self, breed, female_pct, middle):
        super().__init__(breed, female_pct)
        self.loaded = {'newborn': True, 'pod': {'colors': None}}   # LoadChangedColors: no saved colours
        self.middle = middle
        self.zygote = self.sd = self.gd = None

    def coat_seed(self, run):
        self.coat = self.lnz_seed                                        # the zygote's +0x5A75C (>= 1)
        return self.coat

    def before_script_sprite(self, pet):
        rng = pet.run.rng
        self.f3ED9 = 1 if petinit.percent_chance(rng, 5) else 0          # the ctor's PetzInternals::Init
        self.middle(self, pet)
        self.f3ED9 = 1 if petinit.percent_chance(rng, 5) else 0          # InitPetSprite's

    def after_script_sprite(self, pet):
        run = pet.run
        rng = run.rng
        L, T, R, B = run.playpen
        x = petinit.c_rem(rng.rand() >> 2, R - L - 100) + L + 50          # GetHaulToPoint
        y = petinit.c_rem(rng.rand() >> 2, B - T - 100) + T + 50
        self.haul = (x, y)
        petinit.library_draws(run, self.pi.saved)
        seed = self.pi.f4C                                                # LnzInfo+0x5A75C (>= 1)
        if seed == 0:
            seed = max(rng.rand(), 1)
        self.seed = seed
        petinit.randomize(run)

    def after_load_scripts(self, pet):
        pass                        # LoadPetzInfo: the adopted PetzInfo is the newborn's own

    def init_personality(self, b, breed):
        import personality as PE
        b.personality = PE.Personality(self.zygote, self.sd, self.gd, 0, True)
        b.PORT_SAVED_BIO = dict(POD_BIO)
        b.PORT_MINUTES_SINCE_SAVE = petinit.PORT_EPOCH_MINUTES


def _make_pet(ob, run, module, li, np, lnz):
    """Oberon.new_pet's body (tools/oberon.py) with a given NewPet hook and LNZ names (adult, child)."""
    import genetics as G
    from petsprite import PetSprite
    import scene as S
    dl = next(d for d in ob.downloads.petz if d['module'] == module)
    np.li, np.cls = li, dl['id']                    # who it is: the GUID +0x39B8, the class +0x3696
    ident = 'pet:%d' % ob.pet_serial
    ob.pet_serial += 1
    ob.made.append(G.kit_name(*lnz))
    lnz, child = lnz
    pet = PetSprite(run, os.path.join(S.ROOT, 'res', lnz), [], (0, 0), ident=ident,
                    brain=True, newpet=np, start=False, child=child and os.path.join(S.ROOT, 'res', child))
    pet.s['sid'] = li['session_id']
    run.beh[pet.s['id']] = pet
    run.props[pet.s['id']] = pet.s
    b = pet.brain
    np.finish(b)
    b.shl = ob.shl
    if hasattr(pet, 'vm'):
        pet.vm.sprite = pet
    b.loadinfo = li
    b.module = module
    b.lnz = lnz
    b.display = dl['display']
    b.no_save = False
    b.freed = False
    pet.s.setdefault('dlinks', []).append(lambda: ob.pet_freed(b))
    return b


def _cstr(v):
    if isinstance(v, (bytes, bytearray)):
        return bytes(v).split(b'\0', 1)[0].decode('latin1')
    return v or ''


def _head_shot(ob, b):
    """vslot 0x450 CreateHeadShot(0xF3) (tools/headshot.py), logged."""
    ob.events.append((ob.tick, b.pet.s['id'], 'createHeadShot', (0xF3,)))
    create_head_shot(b.pet)


def update_pets_stuff(ob, unlisted=None):
    """PetzInfo::UpdatePetsStuff 0x005558C0 (tools/petmodule.py)."""
    import petmodule as PM
    return PM.update_pets_stuff(ob, unlisted)


def post_shell(ob, kind, idx):
    """g_NoSaveRetryDialog (inside a frame) ? CommandList::Push(kind, idx) : PostMessage(0x864 / 0x865,
    0x84A50000, idx), which comes before the next frame."""
    if ob.in_frame:
        ob.push_request(kind, idx)
    else:
        ob.posted.append((kind, idx))


def deliver_offspring(ob, mother):
    """PetSprite::DeliverOffspring 0x0051BBA0 on the mother -> the newborn's brain (None when the
    breed is missing: the original throws error 6).
      1. FindLoadInfo(pet list, _MatchByName(the offspring ancestry's breed +0xC) on LoadInfo
         +0x102) in s_DownloadedPetz; a copy of it (0x430 bytes).
      2. XDownload::DLLNew(LoadInfo+0x202, +0x308): the newborn (the PetSprite ctor: 1 draw).
      3. newborn PetzInfo: +0x5BB88 (genome) = the mother's +0x5BB8C, +0x5BBA4 (ancestry) = her
         +0x5BB90, LnzInfo::StreamIn(+0x1414, her +0x5BB9C), +0x4C = her LnzInfo+0x5A75C; her
         +0x5BB8C / +0x5BB90 / +0x5BB9C (deleted) / +0x5BB94 = 0; +0x5BB80 =
         Genome::CreateSpriteAttitudes, +0x5BB84 = CreateBehaviorAttitudes [Combine draws].
      4. the LoadInfo: +0x320 = the ancestry's GUID (+0x1C); +0 = GetNewSessionID(3000); the name
         from n = 2: "\\Adopted Petz\\%s%d.pet" (base = the copy's +2, the breed's default name)
         exists -> n + 1; "%s%d" _stricmp-equal to an adopted pet's LoadInfo+2 -> n + 1 and both
         tests again; -> LoadInfo+2; AncestryInfo::SetName, SetAdopter(g_ShlGlobals+0x240),
         ancestry +0x14 = time(NULL).
      5. newborn +0x5BBA2 = 1; the LoadInfo and PetzInfo appended to s_AdoptedPet*.
      6. vslot 0x988 InitNewPetSprite(0x32) [draws: tools/petinit.py], vslot 0x444
         InitPetSprite(the array's LoadInfo, 0) [the loading path's draws].
      7. newborn +0x5BBA0 = the mother's +0x5BB98, +0x3EA5 = 1; her +0x5BB98 = 0, her +0x4C =
         Linez::GetRandSeed(her +0x1414); her +0x5BBF4 (XTSmartPtr, +0x5BC00) = the newborn's
         PetzInfo; UpdatePetsStuff; newborn CreateHeadShot(0xF3); VoiceRec_RebuildPetNames; i =
         GetMyAdoptedPetIndex(1) (vslot 0x8F8); post_shell(10, i) (DoBirthDialog).
    The GUID is the one Mate made (port_guid only for a file of an older port)."""
    import genetics as G
    import adoption as AD
    import petmodule as PM
    pi = mother.petzinfo
    anc = dict(pi.f5BB90 or {})
    breed = _cstr(anc.get('breed', b''))
    dl = next((d for d in ob.downloads.petz if d['breed'] == breed), None)
    if dl is None:
        mother.ev('error', 6, 'DeliverOffspring: FindLoadInfo', breed)
        return None
    run = mother.pet.run
    module = dl['module']
    li = AD.make_loadinfo(dl, 0)
    zygote = pi.f5BB8C
    off_lnz = pi.f5BB9C if isinstance(pi.f5BB9C, dict) else {}
    u = off_lnz.get('u5a75c', 0)
    holder = {}

    def middle(np, pet):
        rng = pet.run.rng
        npi = np.pi
        npi.f4C = u
        pi.f5BB8C = 0
        pi.f5BB90 = None
        pi.f5BB9C = None
        pi.f5BB94 = 0
        np.sd = zygote.create_sprite_attitudes(rng)
        np.gd = zygote.create_behavior_attitudes(rng)
        if anc['guid'] == b'\0' * 16:                       # Mate's XGUID_Create.  PORT: a file of an older port
            anc['guid'] = port_guid(ob.time_now(), ob.tick, len(ob.adopted))
        li['guid'] = anc['guid']
        sid = ob.new_session_id(3000)
        li['session_id'] = sid
        base = _cstr(li['name'])
        n = 2
        while True:
            if '%s%d.pet' % (base, n) in ob.store:
                n += 1
                continue
            name = '%s%d' % (base, n)
            if any(e['name'].lower() == name.lower() for e in ob.adopted):
                n += 1
                continue
            break
        li['name'] = AD.strcpy(li['name'], name)             # 0x0051BEB0
        now = ob.time_now()
        anc['name'] = name.encode('latin1')
        anc['adopter'] = _cstr(ob.shl.f240).encode('latin1')
        anc['i14'] = now
        npi.f5BBA2 = 1
        e = {'id': sid, 'species': dl['dog'], 'module': module, 'lnz': None, 'name': name,
             'display': dl['display'], 'f314': li['flags'], 'loadinfo': li, 'petzinfo': None,
             'brain': None}
        ob.adopted.append(e)
        holder['entry'] = e
        # its species (+0x3ACC, GetAdjValue(1)) is still 0, InitPetSprite sets it later: a puppy gets
        # the cats' tricks [ORIG-BUG OB-411]
        petinit.init_new_pet_sprite(rng, npi, module, False, 0x32, (0, 0))
        npi.f30 = npi.f34 = npi.f3C = now
        npi.f38 = npi.f40 = npi.f44 = npi.f48 = 0
        npi.f4C = u                                         # (InitNewPetSprite leaves +0x4C)
        sv = petinit.default_saved(None)
        sv['ancestry'] = anc
        sv['comment']['i0c'] = now                          # CommentInfo::CommentInfo 0x00532BE0
        if off_lnz.get('linez_1e274') is not None:
            sv['lnz'] = dict(off_lnz, clothing_specs=b'\0' * 0xD04)
        sv['lnz'] = dict(sv['lnz'], u5a75c=u)
        npi.saved = sv

    lnz = G.pet_lnz(module, off_lnz)                         # LnzInfo::Mate's mixed Linez
    np = _Delivery(module, AD.female_pct(module), middle)
    np.lnz_seed = u
    np.zygote = zygote
    nb = _make_pet(ob, run, module, li, np, lnz)
    e = holder['entry']
    e['lnz'] = lnz[0]
    e['brain'] = nb
    nb.entry = e
    nb.ancestry_name = e['name']
    nb.ancestry_adopter = _cstr(ob.shl.f240)
    nb.ancestry_time = 0                                    # (+0x18; the birth is +0x14)
    nb.petzinfo.f5BBA0 = pi.f5BB98
    nb.f3EA5 = 1
    pi.f5BB98 = 0
    seed = getattr(getattr(mother, 'newpet', None), 'seed', None)
    if seed is not None:
        pi.f4C = seed                                       # Linez::GetRandSeed 0x00448A10
    e['petzinfo'] = PM.petzinfo_of(ob, nb)
    pi.f5BC00 = e
    ob.start_pet(nb, True)                                  # InitPetSprite's tail (+0x4912 = 0)
    nb.f3EA5 = 1
    update_pets_stuff(ob, mother)                           # (InitPetSprite adds her to the list later, 0x0054DF02)
    _head_shot(ob, nb)
    ob.events.append((ob.tick, None, 'voiceRebuildPetNames', ()))
    post_shell(ob, WM_BIRTH, PM.adopted_index(ob, nb.pet_id))
    return nb


def learn_about_self_family(ob, run, b):
    """InitPetSprite_LearnAboutSelf's family branch (0x0054DDD1 .. 0x0054E26E), before AddAlpo /
    MoveAlpoToHere; for a female (+0x5BBA0) only:
      pregnant (+0x5BB8C): PetzInfo+4 (a new day) -> biorhythm 2 vslot 0x14 += 400 /
        MapTraitToRange(0xF, 0x32, 0x19), biorhythm 0 += 250 / MapTraitToRange(0, 0x32, 0x19) (C
        divisions); IsOffspringDue (two days) -> nb = DeliverOffspring; nb: nb +0x491C = 0,
        biorhythm 0 vslot 0x18 -= 0x14, biorhythm 2 -= 0x32, then the link (below) with her
        CreateHeadShot(0xF3).
      not pregnant, +0x5BC00 (the baby's PetzInfo): i = the s_AdoptedPetLoadInfo entry whose +0x320
        UuidEqual the baby ancestry's GUID (none: i = the count, sic); DLLNew(LoadInfo[i]+0x202,
        +0x308): the baby (ctor draw); its own PetzInfo deleted, +0x4B68 = s_AdoptedPetPetzInfo[i];
        +0x491C = 0; vslot 0x444 InitPetSprite(LoadInfo[i], 0) [draws]; CreateHeadShot(0xF3); its
        age (biorhythm 8) >= GetJuvenileAge (12) -> grown up: baby +0x3EA5 = 0, +0x491C = 0; her
        +0x5BC00 = NULL, +0x4904 = -1; baby PetzInfo+0x5BBA2 = 0; UpdatePetsStuff; her
        CreateHeadShot; post_shell(11, the baby's index) (DoGrowingUpDialog); g_Case vslot 0x2EC
        FixIconList(her, the baby); her SetShouldIBeDeleted(1) (vslot 0x6C): she goes back in the
        case.  Not grown: baby +0x3EA5 = 1, +0x491C = 1, then the link.
      the link: her +0x4904 = baby +0x3698, baby +0x4906 = her +0x3698; g_ShlGlobals+0x30 and
        +0x274 -> CarryBaby.
    She joins g_PetSpriteList only after it (AddAlpo 0x0054DF02), so the baby, whose own InitPetSprite did,
    comes before her there.  No draws of its own (MapTraitToRange draws none)."""
    try:
        _learn_about_self_family(ob, run, b)
    finally:
        beh = getattr(run, 'beh', {})
        k = b.pet.s['id']
        if beh.get(k) is b.pet:
            beh[k] = beh.pop(k)                          # the list's end


def _learn_about_self_family(ob, run, b):
    import petmodule as PM
    pi = b.petzinfo
    if not getattr(pi, 'f5BBA0', 0):
        return
    shl = ob.shl
    nb = None
    if getattr(pi, 'f5BB8C', 0):
        import breeding as BR
        if getattr(pi, 'f4', 0):
            b.bio[2].increment(GM.c_div(400, b.map_trait_to_range(0xF, 0x32, 0x19)))
            b.bio[0].increment(GM.c_div(250, b.map_trait_to_range(0, 0x32, 0x19)))
        if not BR.is_offspring_due(pi, ob.time_now()):
            return
        nb = deliver_offspring(ob, b)
        if nb is None:
            return
        nb.f491C = 0
        b.bio[0].decrement(0x14)
        b.bio[2].decrement(0x32)
        headshot = True
    else:
        dep = getattr(pi, 'f5BC00', None)
        if dep is None:
            return
        de = dep if isinstance(dep, dict) and 'petzinfo' in dep else None
        if de is None:
            guid = dep['ancestry']['guid'] if isinstance(dep, dict) else None
            de = next((e for e in ob.adopted if e.get('petzinfo') is not None
                       and e['loadinfo'].get('guid') == guid and e['petzinfo'].get('dependent')), None)
        if de is None:
            b.ev('bug', 'LearnAboutSelf: the baby has no adopted entry (index = the count)')
            return
        pi.f5BC00 = de
        import adoption as AD
        np = petinit.NewPet(de['module'], AD.female_pct(de['module']), loaded=de['petzinfo'])
        import genetics as G
        lnz = G.pet_lnz(de['module'], (de['petzinfo'] or {}).get('lnz'))
        de['lnz'] = lnz[0]
        nb = _make_pet(ob, run, de['module'], de['loadinfo'], np, lnz)
        de['brain'] = nb
        nb.entry = de
        nb.f491C = 0
        ob.start_pet(nb, True)
        _head_shot(ob, nb)
        if nb.bio[8].get_val() >= JUVENILE_AGE:
            nb.f3EA5 = 0
            nb.f491C = 0
            pi.f5BC00 = None
            b.f4904 = -1
            nb.petzinfo.f5BBA2 = 0
            de['petzinfo']['dependent'] = 0
            update_pets_stuff(ob, b)
            _head_shot(ob, b)
            post_shell(ob, WM_GROWING_UP, PM.adopted_index(ob, nb.pet_id))
            fix_icon_list(ob, b, nb)
            b.set_should_i_be_deleted()
            return
        nb.f3EA5 = 1
        nb.f491C = 1
        headshot = False
    b.f4904 = nb.pet_id
    nb.f4906 = b.pet_id
    if headshot:
        _head_shot(ob, b)
    if shl.f30 and shl.f274:
        b.carry_baby()


def fix_icon_list(ob, a, c):
    """Sprite_Case::FixIconList 0x0055F0C0 (vslot 0x2EC)(a, c): the case slot (of 2) holding a
    now holds c (XTSmartPtr re-linked).  PORT: Sprite_Case::LoadPetz sets the slot after the
    port's make_pet: a.icon_fixed_to tells it (tools/petcase.py load_petz)."""
    a.icon_fixed_to = c
    case = getattr(ob, 'case', None)
    if case is None:
        return
    for i, q in enumerate(case.pick_slots[:2]):
        if q is a:
            case.pick_slots[i] = c
            return


def _find_out(ob, sid):
    """The ScreenList(g_PetSpriteList, PetzMatch) scan on +0x3698 the dialogs make (none: index 0
    of the list, sic)."""
    pets = ob.all_pets()
    for p in pets:
        if p.pet_id == sid:
            return p
    return pets[0] if pets else None


def do_birth_dialog(ob, idx):
    """DoBirthDialog 0x00481800 (WM_USER 0x864 / shell request 10), a generator (see
    tools/adoption.py).  Nothing while +0x4D8; g_AdoptFonts; +0x4D8 += 1; g_CursorSprite
    PlayFoleySound(0x12, -1) (vslot 0x2AC); g_DlgGlobals+0x34 += 1; DIALOG 188 (proc 0x00480E80:
    the user's name in 0x4AE; strings 0x1BF0..0x1BF4; female -> text 3 else 2) yields None
    (Cancel) or [pet name, your name]: OK -> g_DlgPetName = the name, g_ShlGlobals+0x240 = yours;
    ValidateNewPetName(idx) false -> its message box, again; StripTrailingBlanksAndNonLegalChars
    of yours, empty -> WarnErr_Message(0x1C, 0x158B, 0x1589), again.  Then +0x4D8 -= 1;
    AncestryInfo::SetName(g_DlgPetName) (sic: also after Cancel, whatever the buffer holds); [ORIG-BUG OB-25]
    LoadInfo+2 = it; TextInfo::AdoptText / AncestryInfo::SetAdopter(+0x240); the pet out with
    that id: +0x491B = 0, +0x491C = 1 (drawn).  No draws."""
    import adoption as AD
    shl, dlg = ob.shl, ob.dlg
    if shl.f4D8:
        return
    ob.events.append((ob.tick, None, 'adoptFonts', ()))
    shl.f4D8 += 1
    ob.cursor_foley(0x12)
    dlg.f34 += 1
    e = ob.adopted[idx]
    female = int(bool(e['petzinfo'].get('female'))) if e.get('petzinfo') else 0
    b = e.get('brain')
    if b is not None:
        female = b.petzinfo.f5BBA0
    while True:
        ans = yield {'kind': 'dialog', 'id': DLG_BIRTH, 'user': shl.f240, 'female': female,
                     'text': 3 if female else 2, 'breed': e['display'],
                     'dog': int(e['loadinfo']['load_type'] == 0)}
        if ans is None:
            break
        ob.dlg_pet_name = ans[0][:0xFF]
        shl.f240 = ans[1][:0x31]
        ok, name, err = AD.validate_new_pet_name(ob, ob.dlg_pet_name, idx)
        ob.dlg_pet_name = name
        if not ok:
            yield from ob.warn_err_message_box(err, 0x158B, 0x1589)
            continue
        shl.f240 = AD.strip_user_name(shl.f240)
        if not shl.f240:
            yield from ob.warn_err_message_box(AD.ERR_NAME_EMPTY, 0x158B, 0x1589)
            continue
        break
    shl.f4D8 -= 1
    name = getattr(ob, 'dlg_pet_name', '')
    e['name'] = name
    rename_entry(e, name)                                   # 0x00481909..0x00481938
    if b is not None:
        b.ancestry_name = name
        b.adopt_text = shl.f240
        b.ancestry_adopter = shl.f240
    if e.get('petzinfo') is not None:
        anc = dict(e['petzinfo']['ancestry'])
        anc['name'] = name.encode('latin1')
        anc['adopter'] = shl.f240.encode('latin1')
        e['petzinfo']['ancestry'] = anc
        e['petzinfo']['text'] = shl.f240.encode('latin1')
    p = _find_out(ob, e['id'])
    if p is not None:
        p.f491B = 0
        p.f491C = 1


def rename_entry(e, name):
    """The two dialogs' strcpy into s_AdoptedPetLoadInfo[idx]+2: what is behind the NUL stays, and the live pet's own LoadInfo
    (+0x369A), which the case's label shows (Sprite_Case::Draw 0x0055F348), keeps the old name [ORIG-BUG OB-510]"""
    import adoption as AD
    e['loadinfo'] = dict(e['loadinfo'], name=AD.strcpy(e['loadinfo']['name'], name))


def do_growing_up_dialog(ob, idx):
    """DoGrowingUpDialog 0x00480BC0 (WM_USER 0x865 / shell request 11), a generator: idx <
    count and not +0x4D8; dup = another adopted pet's LoadInfo+2 _stricmp-equals this one's;
    +0x4D8 += 1; g_DlgGlobals+0x34 += 1; DIALOG 186 + dup (proc 0x004808A0: the texts sprintf'd
    with the breed word; 187 holds the name in 0x4AC) yields True / False (186) or None / the
    new name (187; OK: g_DlgPetName = it, ValidateNewPetName(idx) false -> its box, again).
    +0x4D8 -= 1; dup -> SetName(g_DlgPetName), LoadInfo+2 = it (also after Cancel: the buffer); [ORIG-BUG OB-25]
    SaveAnAdoptedPet(.., true); the pet out with that id: +0x491B = 0, +0x491C = 1.  No draws."""
    import adoption as AD
    import petmodule as PM
    shl, dlg = ob.shl, ob.dlg
    if idx >= len(ob.adopted) or shl.f4D8:
        return
    e = ob.adopted[idx]
    dup = any(k != idx and q['name'].lower() == e['name'].lower() for k, q in enumerate(ob.adopted))
    shl.f4D8 += 1
    dlg.f34 += 1
    while True:
        ans = yield {'kind': 'dialog', 'id': DLG_GROWING_UP + int(dup), 'name': e['name'],
                     'breed': e['display'], 'dog': int(e['loadinfo']['load_type'] == 0)}
        if not dup or ans is None or ans is False:
            break
        ob.dlg_pet_name = ans if isinstance(ans, str) else ans[0]
        ok, name, err = AD.validate_new_pet_name(ob, ob.dlg_pet_name, idx)
        ob.dlg_pet_name = name
        if ok:
            break
        yield from ob.warn_err_message_box(err, 0x158B, 0x1589)
    shl.f4D8 -= 1
    if dup:
        name = getattr(ob, 'dlg_pet_name', '')
        e['name'] = name
        rename_entry(e, name)                               # 0x00480CF0..0x00480D28
        b = e.get('brain')
        if b is not None:
            b.ancestry_name = name
        if e.get('petzinfo') is not None:
            anc = dict(e['petzinfo']['ancestry'])
            anc['name'] = name.encode('latin1')
            e['petzinfo']['ancestry'] = anc
    PM.save_an_adopted_pet(ob, e, True)
    p = _find_out(ob, e['id'])
    if p is not None:
        p.f491B = 0
        p.f491C = 1


def handle_request(ob, kind, data):
    """PetzApp::HandleShlRequests 0x00472950's cases 10 (DoBirthDialog) and 11
    (DoGrowingUpDialog), also DoWndProc's WM_USER 0x864 / 0x865 -> its generator or None."""
    if kind == WM_BIRTH:
        return do_birth_dialog(ob, data)
    if kind == WM_GROWING_UP:
        return do_growing_up_dialog(ob, data)
    return None


def install(OB):
    """Wire the shell part into tools/oberon.py's Oberon (until oberon.py calls it itself):
    make_adopted_pet runs the family branch after InitPetSprite; shl_request takes
    requests 10 / 11."""
    if getattr(OB, '_born_installed', False):
        return
    OB._born_installed = True
    make = OB.make_adopted_pet
    request = OB.shl_request

    def make_adopted_pet(self, run, e):
        b = make(self, run, e)
        if b is not None and e.get('petzinfo') is not None:
            learn_about_self_family(self, run, b)
        return b

    def shl_request(self, kind, data):
        return handle_request(self, kind, data) or request(self, kind, data)
    OB.make_adopted_pet = make_adopted_pet
    OB.shl_request = shl_request


# --------------------------------------------------------------------------------------------
# self-test

BORN_GOALS = {
    # name: (goal, lnz of the pet given the goal (the mother), lnz of sp2 (the baby), scene,
    #        (a28, a2c, a30), the baby's age)
    'mothering': (GOAL_MOTHERING, GE.CALICO, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    'mothering-groom': (GOAL_MOTHERING_GROOM, GE.BULLDOG, GE.BULLDOG, 'Back_Yard', (-1, -1, -1), 3),
    'nurse': (GOAL_NURSE, GE.CALICO, GE.CALICO, 'Family_Room', (-1, -1, -1), 0),
    'nurse-dogs': (GOAL_NURSE, GE.BULLDOG, GE.BULLDOG, 'Kitchen', (-1, -1, -1), 4),
    'adult-and-child': (GOAL_ADULT_AND_CHILD_TOGETHER, GE.CALICO, GE.CALICO, 'Family_Room', (-1, -1, -1), 8),
    'wriggle': (GOAL_NEWBORN_WRIGGLE, GE.CALICO, GE.CALICO, 'Family_Room', (-1, -1, -1), 3),
    'wriggle-crawl': (GOAL_NEWBORN_WRIGGLE, GE.BULLDOG, GE.BULLDOG, 'Family_Room', (-1, -1, -1), 5),
}
BORN_SEEDS = {'nurse-dogs': (1, 2, 3, 4), 'wriggle-crawl': (23, 27, 4)}     # 23 / 27 reach plan 0x3C and end (17, 19 reach it, the baby
#                                                 then wriggles on: an action that does not end); nurse-dogs 1: the
#                                                 turn before nursing fails (OB-321) and with it the goal
WRIGGLE = (GOAL_NEWBORN_WRIGGLE,)


def make_family(b1, b2, age):
    """Self-test / harness set-up: b1 the mother (female), b2 her dependent baby of age `age`
    (PetzInfo+0x5BBA2 = 1, biorhythm 8), linked (+0x4904 / +0x4906)."""
    b1.petzinfo.f5BBA0 = 1
    b2.petzinfo.f5BBA2 = 1
    b2.bio[8].set_val(age)
    b1.f4904 = b2.pet_id
    b2.f4906 = b1.pet_id


def selftest(name, seed=1, ticks=3000, verbose=True):
    """Two brain pets made mother and baby (make_family); the goal forced on the mother (sp2 =
    the baby), or on the baby for NewbornWriggle (sp2 = the mother); run until both pets have left
    the forced goal (or the ticks run out)."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, lnz1, lnz2, scene, args, age = BORN_GOALS[name]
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
    make_family(b1, b2, age)
    draws = []
    GLO._trace_draws(b1.rng, draws)
    out = {'name': name, 'seed': seed, 'plans': [], 'states': [], 'end': None, 'unported': set(),
           'partner': []}
    if goal in WRIGGLE:
        b2.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b1.sprite, *args))
    else:
        b1.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, b2.sprite, *args))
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
        gs = (b1.gm.goals[0], b2.gm.goals[0])
        for g in gs:
            if g.goal in GOAL_EXECUTES and g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
        if gs[1].goal in GOAL_EXECUTES and gs[1].goal not in out['partner']:
            out['partner'].append(gs[1].goal)
        key = tuple((g.goal, g.status, g.f3C, g.pt.plan, g.pt.step) for g in gs) + (b1.sm.cur, b2.sm.cur)
        if verbose and key != last:
            print('  t%-4d %s | states %02X %02X | draws %d' % (
                run.tick, '  '.join('g%3d st%d m%d p%3d %2d.%d' % (
                    g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4))
                    for g in gs), b1.sm.cur, b2.sm.cur, len(draws) - d0))
        last = key
        busy = (gs[1] if goal in WRIGGLE else gs[0]).goal == goal     # the forced goal (it may come back:
        seen = seen or busy                                          # a mother keeps mothering)
        if seen and not busy:
            out['end'] = run.tick
            break
    return out


def _session(store, seed, now, frames, answers):
    """A tools/oberon.py session from `store` (Pets in Playpen = 3000), timer frames, dialog
    answers {frame: value} -> the Oberon and the dialogs it showed."""
    import oberon as OB
    import shell as SH
    import petbrain as PB
    merge_into(PB)
    install(OB.Oberon)
    reg = SH.Registry({'First Time Run': 0, 'Pets in Playpen': [3000, 0], 'Want Banner Help': 0})
    ob = OB.Oberon(seed, reg, [], stage='dirty', now=now, store=store)
    shown = []
    first = []
    for f in range(frames):
        if f in answers and ob.ui is not None:
            ob.answer(answers[f])
        ob.timer_frame()
        if ob.ui is not None and (not shown or shown[-1] is not ob.ui):
            shown.append(ob.ui)
        first += [b for b in ob.all_pets() if b not in first]
    ob.first_pets = first
    return ob, reg, shown


def shell_selftest():
    """The birth, the Birth dialog, quit and reload with the baby carried out, and growing up
    (tools/fixtures_born.py stores) -> True when each step does what the original does."""
    import fixtures_born as FB
    import oberon as OB
    import petfile as PF
    now = FB.NOW
    ok = True

    def check(what, cond):
        nonlocal ok
        print('  %-62s %s' % (what, 'OK' if cond else 'FAIL'))
        ok &= bool(cond)

    print('== shell: a pregnant Calico gives birth')
    ob, reg, shown = _session(FB.pregnant_store(now), 1, now, 60, {20: ['Junior', 'Me']})
    ids = [d.get('id') for d in shown]
    nb = next((e for e in ob.adopted if e['id'] != 3000), None)
    check('a newborn entry (dependent, breed name + 2)', nb is not None and nb['petzinfo']['dependent'] == 1)
    check('DIALOG 188 (Birth) shown, the baby renamed', DLG_BIRTH in ids and nb is not None and nb['name'] == 'Junior')
    mom = next(b for b in ob.all_pets() if b.pet_id == 3000)
    check('the mother linked to the baby (+0x4904 / +0x4906)', nb is not None and nb['brain'] is not None
          and mom.f4904 == nb['id'] and nb['brain'].f4906 == 3000)
    check('the mother no longer pregnant', not mom.petzinfo.f5BB8C)
    ob.quit()
    p = PF.read_pet(ob.store['Kitty.pet'])['petzinfo']
    check('saved: no file of the baby, its PetzInfo in hers', sorted(ob.store) == ['Kitty.pet']
          and p['dependent_pet'] is not None and p['dependent_pet']['dependent'] == 1)
    ob2 = OB.Oberon(3, reg, [], stage='dirty', now=now + 3600, store=ob.store)
    for _ in range(40):
        ob2.timer_frame()
    kid = next((e for e in ob2.adopted if e['name'] == 'Junior'), None)
    mom = next((b for b in ob2.all_pets() if b.pet_id == 3000), None)
    check('reloaded: the baby comes out with its mother', kid is not None and kid['brain'] is not None
          and mom is not None and mom.f4904 == kid['id'])

    print('== shell: a Bulldog puppy grown up')
    ob, reg, shown = _session(FB.family_store(now, 'Dogz/Bulldog', 'Bella', 11, 12, 'Rex'), 2, now, 60, {20: True})
    ids = [d.get('id') for d in shown]
    rex = next((e for e in ob.adopted if e['name'] == 'Rex'), None)
    check('DIALOG 186 (Growing Up) shown', DLG_GROWING_UP in ids)
    check('the puppy independent (+0x5BBA2 = 0), its .pet saved', rex is not None and rex['petzinfo']['dependent'] == 0
          and 'Rex.pet' in ob.store)
    first = ob.first_pets            # the mother loaded at frame 0 is freed in it (FixShouldIBeDeleted)
    check('the mother back in the case (freed), the puppy out', first and first[0].pet_id == rex['id']
          and first[0].pet.s['id'] == 'pet:1')
    return ok


def main(argv):
    if '--shell' in argv:
        ok = shell_selftest()
        print('OK' if ok else 'FAIL')
        return 0 if ok else 1
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    if not argv:
        ok = shell_selftest()
    for name in names or list(BORN_GOALS):
        for seed in seeds or BORN_SEEDS.get(name, (1, 2, 3)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                   or (u[0] == 'plan.unported' and u[1] in PLANS)
                   or (u[0] == 'state.unported' and u[1] in STATES)]
            print('  -> plans %s partner goals %s states %s, ended %s, unported %s'
                  % (r['plans'], r['partner'], ' '.join('%X' % v for v in r['states']), r['end'],
                     sorted(r['unported'])))
            if r['end'] is None or bad:
                print('  !! %s seed %d: %s' % (name, seed, 'not ended' if r['end'] is None else bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
