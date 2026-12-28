#!/usr/bin/env python3
"""Goal Executes, the Plans they push and the States those plans use, for the goals a lone pet
picks (docs/reverse-engineering/notes/goalexec.md).  Transcribed from the disassembly of `Petz 4.exe`:

  goals   3 GoalAffectionToCursor::Execute 0x004D4910, 29 GoalFollowSprite::Execute 0x004DB5E0,
          30 GoalGiveGiftSolo::Execute 0x004DBE30, 38 GoalGroom::Execute 0x004DD470,
          56 GoalMarkTerritory::Execute 0x004E0E10, 70 GoalPlayFetch::Execute 0x004E37E0,
          97 GoalStalkAttackSprite::Execute 0x004EB850, 14 GoalChaseSprite::Execute 0x004D7EB0,
          15 GoalChewOnSprite::Execute 0x004D85A0, 71 GoalPlayWithSprite::Execute 0x004E4010,
          84 GoalSharpenClawsOnSprite::Execute 0x004E8020, 91 GoalSniffSprite::Execute 0x004EA1A0
  plans   2 PlanAffectionToCursor::Execute 0x004F07C0, 6 PlanBringSpriteToSprite::Execute
          0x004F1C70, 30 PlanFollowSprite::Execute 0x004F7D10, 65 PlanPickUpSprite::Execute
          0x004FFEC0, 70 PlanPushWithNose::Execute 0x00502120,
          52 PlanMarkTerritory::Execute 0x004FCCC0,
          66 PlanPlayFetch::Execute 0x00500A40, 84 PlanSnagHangFromSprite::Execute 0x00505F50,
          93 PlanStalkAttackSprite::Execute 0x00507F20, 97 PlanSwatSprite::Execute 0x00509160,
          108 PlanWantAttention::Execute 0x0050A780 (Groom uses petbrain's PlanMetascript 54),
          9 PlanCaptureSprite::Execute 0x004F2660, 15 PlanChaseSprite::Execute 0x004F41D0,
          16 PlanChewOnSprite::Execute 0x004F44C0, 67 PlanPlayWithCapturedSprite::Execute
          0x00501CD0, 79 PlanSharpenClawsOnSprite::Execute 0x00504990, 86 PlanSniffSprite::Execute
          0x00506720
  states  18 StateBlendDock::Execute 0x00497300, 19 StateBounceDock::Execute 0x004975E0, 20 StateSkidorJumpDock 0x00498360,
          24 StatePickUpSprite 0x00498840, 25 StateDropSprite 0x00498BF0, 26 StateThrowSprite
          0x00498E60, 30 StatePreStalking 0x004917A0, 31 StateCatStalking::Execute 0x00491A00,
          32 StatePouncing 0x00492020, 33 StateSnagPouncing::Execute 0x004925F0,
          29 StateLeanOnLedge 0x00499830, 34 StateSnagHanging::Execute 0x00492840, 62 StateSwatting
          0x00515CE0,
          63 StateMayEndSwatting 0x005169A0, 23 StateBounceToRotation::Execute 0x00498650
  plan primitives  BounceDockToSprite2 0x0048E3D0 (vslot 0x640), CatStalkSprite1 0x0048E690
          (0x658), SnagPounceOnSprite1 0x0048FBB0 (0x6EC), EyeTrackSprite1 0x0048E990 (0x678),
          ResetDockingVariables0 0x004902C0 (0x730), PreStalkSprite1, PounceOnSprite1,
          PickUpSprite4, ThrowSprite1, SkidorJumpDockToSprite2, DropSprite2, SwatSprite1,
          PlayDogAction4, WaitAndWatchSprite3, ResetPickUpVariables0, TargetACornerToAvoidSprite,
          BlendDockToSprite1 0x0048E2E0 (0x638), LeanOnLedge2 0x0048EFD0 (0x69C),
          IsThisADogLieDownNeutral 0x0051A710 (0x8D4), BounceToRotation1 0x0048E550 (0x648),
          TryToTargetAnEdge6 0x004905A0 (0x738, EdgeName 8 only)
  holding  CharacterSprite::AttachSprite 0x0052FE90, DetachSprites 0x005300E0, Set / End
          ControlSprite (+0x32FC, +0x330C, +0x3310)
  pet helpers  GetBounceDockPoint 0x00499130, GetBallPointAfterSimulation 0x0051B100,
          SetupPounce 0x00492CA0, SnagHangDraw 0x00492BB0, CharacterSprite::
          GetStrongestTerritoryMarking 0x00530C00 / SetTerritoryMarking 0x00530D90
          (s_TerritoryMarkings 0x00643430), PickFrom4 0x0046BF80, GetOrientationInfo
          0x00530860, GetSwatMissDistance 0x00516CB0, GetTargetHeight 0x00516E20, MapValue
          0x0046C080, Oberon::MoveAlpoToHere 0x0054A5D0

Conventions as in tools/petbrain.py / tools/locomote.py: states `state_x(b, enter, exit_)`, plans
`plan_x(b, pt)`, goals `goal_x_execute(b, g)`; registries STATES, PLANS, GOAL_EXECUTES (no Filters
here: tools/goalfilters.py has them all).  `b` is a petbrain.Brain; GoalExecMixin holds the
PetSprite members Brain lacks (call `b.init_goalexec()` once).  OVERRIDES names the mixin members
that replace a PORT stand-in Brain already has (locomote's docking stubs).  Every rand() draw is
made in the original's order.  Field names carry the PetSprite offset they stand for.  What the
port cannot know is a `PORT:` stand-in that logs `b.ev(...)`.

Self-test: `python tools/goalexec.py [variant ...] [seed ...]` runs each finished goal on a real Brain
(a calico in Family_Room, tools/sceneanim.py), forcing it with gm.add_goal(GoalToken(...)), and
prints the states, events and rand() draws.  The merge into petbrain is done inside the test only.
"""
import copy
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import spritesearch as SS  # noqa: E402
from spritesearch import get_speed as SS_get_speed, is_pet as SS_is_pet, is_toy as SS_is_toy  # noqa: E402
from petsensors import brain_of as PS_brain_of  # noqa: E402

EMPTY = None          # g_EmptySprite (as in petbrain)
CURSOR = 'cursor'     # g_CursorSprite (petbrain.CURSOR)
END = 0x40000063                  # script endPos
V_ALIGN_BALL_TO_PT_SETUP = 0x40000004
V_ENABLE_SWING = 0x40000010
V_SET_FUDGER_RATE = 0x40000039
V_SET_FUDGER_TARGET = 0x4000003A
V_TARGET_SPRITE = 0x40000061
V_THROW_ME = 0x40000062
NO_ROT = -999                     # 0xFFFFFC19: +0x3C88 "no docking rotation"

# PetState
ST_METASCRIPT = 1
ST_BLEND_DOCK = 0x12
ST_BOUNCE_DOCK = 0x13
ST_SKIDOR_JUMP_DOCK = 0x14
ST_BOUNCE_TO_ROTATION = 0x17
ST_PICK_UP_SPRITE = 0x18
ST_DROP_SPRITE = 0x19
ST_THROW_SPRITE = 0x1A
ST_LEAN_ON_LEDGE = 0x1D
ST_PRE_STALKING = 0x1E
ST_CAT_STALKING = 0x1F
ST_POUNCING = 0x20
ST_SNAG_POUNCING = 0x21
ST_SNAG_HANGING = 0x22
ST_SWATTING = 0x3E
ST_MAY_END_SWATTING = 0x3F
# PetPlanName
PLAN_AFFECTION_TO_CURSOR = 2
PLAN_MARK_TERRITORY = 0x34
PLAN_METASCRIPT = 0x36
PLAN_PLAY_FETCH = 0x42
PLAN_SNAG_HANG_FROM_SPRITE = 0x54
PLAN_STALK_ATTACK_SPRITE = 0x5D
PLAN_SWAT_SPRITE = 0x61
PLAN_WANT_ATTENTION = 0x6C
PLAN_FOLLOW_SPRITE = 0x1E
PLAN_BRING_SPRITE_TO_SPRITE = 6
PLAN_PICK_UP_SPRITE = 0x41
PLAN_PUSH_WITH_NOSE = 0x46
PLAN_CAPTURE_SPRITE = 9
PLAN_CHASE_SPRITE = 0xF
PLAN_CHEW_ON_SPRITE = 0x10
PLAN_PLAY_WITH_CAPTURED_SPRITE = 0x43
PLAN_SHARPEN_CLAWS_ON_SPRITE = 0x4F
PLAN_SNIFF_SPRITE = 0x56
PLAN_BE_ON_LEDGE = 5
# PetGoalName
GOAL_AFFECTION_TO_CURSOR = 3
GOAL_EAT = 0x18
GOAL_GROOM = 0x26
GOAL_MARK_TERRITORY = 0x38
GOAL_PLAY_FETCH = 0x46
GOAL_STALK_ATTACK_SPRITE = 0x61
GOAL_FOLLOW_SPRITE = 0x1D
GOAL_GIVE_GIFT_SOLO = 0x1E
GOAL_CHASE_SPRITE = 0xE
GOAL_CHEW_ON_SPRITE = 0xF
GOAL_GRAVITY_GAME = 0x21
GOAL_PLAY_WITH_SPRITE = 0x47
GOAL_RUN_AWAY_FROM_SPRITE = 0x52
GOAL_SHARPEN_CLAWS_ON_SPRITE = 0x54
GOAL_SNIFF_SPRITE = 0x5B


def crand(rng, n):
    """(rand() >> 2) % n."""
    return (rng.rand() >> 2) % n


def cdiv(a, b):
    return GM.c_div(a, b)


def xround(v):
    """The inline round-half-up of a non-negative double (fild / fsqrt / _ftol / 0.5 compare), and
    RoundHalfAway 0x00430D00 for the same values."""
    if v <= 0.0:
        return 0
    i = int(v)
    return i + 1 if v - i >= 0.5 else i


def round_dist(dx, dy):
    return xround(math.sqrt(float(dx * dx + dy * dy)))


def norm_angle(a):
    """NormalizeAngleFunc 0x0046BC80."""
    if a < -0x80:
        a += (((0x7F - a) & 0xFFFFFFFF) >> 8) << 8
    if a > 0x80:
        a -= (((a + 0x7F) & 0xFFFFFFFF) >> 8) << 8
    return a


def pick_from4(b, a1, a2, a3, a4):
    """PickFrom4 0x0046BF80 (cdecl): one draw, ((rand() >> 2) % 4): 0 -> a1 .. 3 -> a4."""
    return (a1, a2, a3, a4)[crand(b.rng, 4)]


def _plan_tail(b, pt, before):
    """The common end of the Plan::Execute bodies: plan unchanged -> phase 2: status 5 +
    UpdatePlan (vslot 0x50); phase 3: PlanFailure (vslot 0x58)."""
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 2:
        pt.status = 5
        b.gm.update_plan(pt)
    elif ph == 3:
        b.gm.plan_failure()


def _reward_and_succeed(b):
    """`HandleRewarded(GetActiveGoal()->sp1, g_EmptySprite, 1, 0)` (vslot 0x8A4) + PlanSuccess."""
    g = b.gm.active_goal_token()
    b.handle_rewarded(g.sp1)
    b.gm.plan_success()


# --------------------------------------------------------------------------------------------
class GoalExecMixin:
    """PetSprite / CharacterSprite members the goals here need that petbrain.Brain lacks."""

    def init_goalexec(self):
        """Fields read before anything here writes them (PetSprite ctor zero-fill)."""
        self.f4924 = 1            # byte: HandleCaseZSort on (the PetSprite ctor 0x0054CF90 sets 1; StateBounceDock 0 on enter, 1 on exit)
        self.f4954 = 0            # StateCatStalking: the stalk cat action (-1 = pick again)
        self.f4970 = 0            # byte: tugging (CleanUpAfterTugging on SnagHanging's way out)
        self.f3CD4 = 0            # BounceToRotation1: the rotation StateBounceToRotation turns to
        self.f32FC = None         # GetControlSprite: the sprite held (XTSmartPtr +0x32F0)
        self.f330C = None         # the sprite held at ball +0x3310 (XTSmartPtr +0x3300)
        self.f4940 = None         # the sprite last let go (XTSmartPtr +0x4934)
        self.f3CC4 = 0            # ResetPickUpVariables0: the E3DToyAttach of a pick-up
        self.f3CC8 = self.map_from_uball(3)   # ... and the ball it is held at
        self.f4944 = 0            # StateSwatting: which paw (0: MapFromUBall(6), else (7))
        self.f4948 = 0            # byte: StateSwatting missed once at this height
        self.f494C = 0            # StateSwatting: the last GetTargetHeight
        self.f4950 = 0            # StateSwatting: swat style (1 / 2; enter sets 1)
        self.reset_docking_variables0()

    # -- docking ------------------------------------------------------------------------------
    def reset_docking_variables0(self):
        """PetSprite::ResetDockingVariables0 0x004902C0 (vslot 0x730)."""
        self.f3C74 = 1                          # the docking UAction (bounce step)
        self.f3C7C = 0                          # byte
        self.f3C80 = self.map_from_uball(0x16)
        self.f3C84 = self.map_from_uball(0x11)  # ball of the target to dock at (-1: its location)
        self.f3C88 = NO_ROT                     # docking rotation (-999 none)
        self.f3C8C = 0                          # dock point offset x / y
        self.f3C90 = 0
        self.f3CB8 = self.map_from_uball(3)     # own ball to put on the dock point
        self.f3C78 = 2                          # arrival tolerance
        self.f4B30 = EMPTY                      # XTSmartPtr +0x4B24 cleared

    def bounce_dock_to_sprite2(self, sp, ball):
        """PetSprite::BounceDockToSprite2 0x0048E3D0 (vslot 0x640): +0x4B20 = +0x4B30 = sp,
        ResetStack(0, 5), +0x3C84 = ball, NewState(0x13)."""
        self.f4B20 = sp
        self.f4B30 = sp
        self.reset_stack(0, 5)
        self.f3C84 = ball
        self.new_state(ST_BOUNCE_DOCK)

    def eye_track_sprite1(self, sp, *, null=False):
        """PetSprite::EyeTrackSprite1 0x0048E990 (vslot 0x678) = SetHeadTracking(1, sp, 0, 0x9C4, 1).
        null: None is NULL here, not g_EmptySprite (SetHeadTracking(1, NULL) is the same as off)."""
        self.set_head_tracking(int(not (null and sp is None)), sp, 0, 0x9C4, 1)

    def get_bounce_dock_point(self, sp, ball):
        """PetSprite::GetBounceDockPoint 0x00499130 (vslot 0x4B0): ball -1 -> sp's location, moved
        to horizon + 1 when the location is above the horizon and sp's rect reaches it; ball ==
        MapFromUBall(0x1D) -> the location of +0x4AF0; else sp->GetBallPoint(ball)."""
        if ball == -1:
            x, y = self.get_sprite_location1(sp)
            h = self.area_horizon_at(x, y)
            if h > y:
                r = self.get_sprite_draw_rect1(sp)
                if r[3] >= h:
                    y = h + 1
            return (x, y)
        if ball == self.map_from_uball(0x1D):
            return self.get_sprite_location1(self.f4AF0)
        return self.get_ball_point(sp, ball)

    # PORT: ScriptSprite::SaveEnvironment(0) 0x00457510 / RestoreEnvironment 0x00457540 clone the
    # whole ScriptSprite (Clone 0x004570F0 -> CloneCopy 0x00457180, contents TBD); here: a deep copy
    # of the VM's own state (sprite references kept as they are), the pet's draw rect and +0x31F8.
    # The VM's +0x32EC flag is env.env_saved.
    _VM_SHARED = ('fd', 'env', 'rng', 'events', 'sprite', 'actions', 'pool', 'matrix',
                  'script_rand', 'tracked', 'target', 'swing',
                  'align_dry_events')   # alignreq's _NOT_CLONED: holds scene sprites

    def save_environment(self):
        """ScriptSprite::SaveEnvironment(0) 0x00457510 (see the PORT note above)."""
        vm = self.vm
        own = {k: v for k, v in vm.__dict__.items() if k not in self._VM_SHARED and k != 'fudge'}
        # the fudgers (petfudge.PetFudge at vm.fudge, +0x1E0) are part of the clone: their own
        # fields are copied, the back-references to the pet / VM / shared rand() kept
        f = vm.__dict__.get('fudge')
        fs = None if f is None else {k: (v if k in ('pet', 'vm', 'rng') else copy.deepcopy(v))
                                     for k, v in f.__dict__.items()}
        saved = {'vm': copy.deepcopy(own), 'fudge': (f, fs),
                 'keep': {k: vm.__dict__[k] for k in self._VM_SHARED if k in vm.__dict__},
                 'rect': list(self.pet.s['rect']), 'f31F8': self.f31F8, 'nev': len(vm.events)}
        vm.env.env_saved = 1
        return saved

    def restore_environment(self, saved):
        """ScriptSprite::RestoreEnvironment 0x00457540: back to the saved copy; the VM events the
        simulation logged are dropped."""
        vm = self.vm
        vm.__dict__.update(saved['vm'])
        vm.__dict__.update(saved['keep'])
        f, fs = saved.get('fudge', (None, None))
        if f is not None:
            f.__dict__.update(fs)
            vm.fudge = f
        self.pet.s['rect'] = saved['rect']
        self.f31F8 = saved['f31F8']
        del vm.events[saved['nev']:]
        vm.env.env_saved = 0

    def get_ball_point_after_simulation(self, ball, action, action2, rot, pt, ball2):
        """PetSprite::GetBallPointAfterSimulation 0x0051B100 (vslot 0x8F4): in a saved environment,
        head tracking off, rotation +0x31F8 = rot, head angles +0x320C/+0x3210/+0x3214 = 0; ball2 !=
        -1: ResetStack(2, 5), SupressNextAutoTransition, push action / action2 (when != -1), two
        ScriptSprite::PopScript; else ResetStack(0, 5), push them and PopScript until bit 0 (at most
        100).  -> GetBallPoint(ball), shifted by pt - GetBallPoint(ball2) when ball2 != -1."""
        saved = self.save_environment()
        vm = self.vm
        self.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
        vm.nbs['rot'] = rot
        self.f31F8 = rot
        vm.nbs['head'] = [0, 0, 0]
        if ball2 != -1:
            self.reset_stack(2, 5)
            vm.suppress = 1
            for a in (action, action2):
                if a != -1:
                    vm.push_stored_action(a, -1)
            vm.pop_script()
            vm.pop_script()
        else:
            self.reset_stack(0, 5)
            for a in (action, action2):
                if a != -1:
                    vm.push_stored_action(a, -1)
            for _ in range(100):
                if vm.pop_script() & 1:
                    break
        x, y = self.get_ball_point(self.sprite, ball)
        if ball2 != -1:
            qx, qy = self.get_ball_point(self.sprite, ball2)
            x += pt[0] - qx
            y += pt[1] - qy
        self.restore_environment(saved)
        return (x, y)

    def set_draw_rect(self, r):
        """AlpoSprite::SetDrawRect 0x005221C0 (vslot 0x2C) on this pet (petsprite.PetSprite)."""
        if hasattr(self.pet, 'set_draw_rect'):
            self.pet.set_draw_rect(r)
        else:
            self.pet.s['rect'] = list(r)

    # -- stalking / snagging ------------------------------------------------------------------
    def cat_stalk_sprite1(self, sp):
        """PetSprite::CatStalkSprite1 0x0048E690 (vslot 0x658): +0x4B20 = sp, ResetStack(0, 5),
        NewState(0x1F)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_CAT_STALKING)

    def snag_pounce_on_sprite1(self, sp):
        """PetSprite::SnagPounceOnSprite1 0x0048FBB0 (vslot 0x6EC): +0x4B20 = sp, ResetStack(0, 5),
        NewState(0x21)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_SNAG_POUNCING)

    def get_is_dependent(self):
        """PetSprite::GetIsDependent 0x0054C350 (vslot 0x138) = PetzInfo::GetIsDependent
        0x00556D40.  PORT: false (the scene pets are adults; PetzInfo is not ported)."""
        return False

    def pre_stalk_sprite1(self, sp):
        """PetSprite::PreStalkSprite1 0x0048F880 (vslot 0x6D8): +0x4B20 = sp, ResetStack(0, 5),
        NewState(0x1E)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_PRE_STALKING)

    def pounce_on_sprite1(self, sp):
        """PetSprite::PounceOnSprite1 0x0048F810 (vslot 0x6D4): +0x4B20 = sp, ResetStack(0, 5),
        NewState(0x20)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_POUNCING)

    def blend_dock_to_sprite1(self, sp):
        """PetSprite::BlendDockToSprite1 0x0048E2E0 (vslot 0x638): +0x4B20 = sp, ResetStack(1, 5),
        NewState(0x12)."""
        self.f4B20 = sp
        self.reset_stack(1, 5)
        self.new_state(ST_BLEND_DOCK)

    def lean_on_ledge2(self, ledge, sp):
        """PetSprite::LeanOnLedge2 0x0048EFD0 (vslot 0x69C)(XTSmartPtr<Ledge> const &, sp): +0x4B20 =
        sp (the ledge argument is not read), ResetStack(0, 5), NewState(0x1D)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_LEAN_ON_LEDGE)

    @staticmethod
    def is_this_a_dog_lie_down_neutral(n):
        """PetSprite::IsThisADogLieDownNeutral 0x0051A710 (vslot 0x8D4): n in (8, 0x59, 0x5A, 0x19)."""
        return n in (8, 0x59, 0x5A, 0x19)

    def reset_pick_up_variables0(self):
        """PetSprite::ResetPickUpVariables0 0x00490360 (vslot 0x734): +0x3CC4 = 0, +0x3CC8 =
        MapFromUBall(3)."""
        self.f3CC4 = 0
        self.f3CC8 = self.map_from_uball(3)

    def pick_up_sprite4(self, sp, ua, sp2, flag):
        """PetSprite::PickUpSprite4 0x0048F330 (vslot 0x6BC)(sp, UAction, sp2, bool): +0x4B20 = sp,
        +0x4B30 = sp2, +0x4B34 = ua, +0x4B98 = flag, ResetStack(0, 5), NewState(0x18)."""
        self.f4B20 = sp
        self.f4B30 = sp2
        self.f4B34 = ua
        self.f4B98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.new_state(ST_PICK_UP_SPRITE)

    def throw_sprite1(self, ua):
        """PetSprite::ThrowSprite1 0x0048FD70 (vslot 0x6FC): +0x4B34 = ua, ResetStack(0, 5),
        NewState(0x1A)."""
        self.f4B34 = ua
        self.reset_stack(0, 5)
        self.new_state(ST_THROW_SPRITE)

    def wait_and_watch_sprite3(self, sp, ua, flag):
        """PetSprite::WaitAndWatchSprite3 0x00490000 (vslot 0x70C)(sp, UAction, bool): sp the cursor
        and percentChance(90) (the draw only then) -> LookAtUser; else SetHeadTracking(1, sp, 0,
        0x9C4, 0).  +0x4B34 = ua, +0x4B20 = +0x4B30 = sp, +0x4B98 = flag, ResetStack(0, 5),
        NewState(1) (StateMetascript)."""
        if sp is self.cursor_sprite and GM.percent_chance(self, 0x5A):
            self.look_at_user()
        else:
            self.set_head_tracking(1, sp, 0, 0x9C4, 0)
        self.f4B34 = ua
        self.f4B20 = sp
        self.f4B30 = sp
        self.f4B98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.new_state(ST_METASCRIPT)

    def target_a_corner_to_avoid_sprite(self, sp):
        """PetSprite::TargetACornerToAvoidSprite 0x004C5F60 (vslot 0x52C)(sp, &pt) -> pt: the screen
        corner away from sp (screen centre (L + (R-L)/2, T + (B-T)/2)): sp left of the centre -> x
        = R - w/2, else L + w/2 (w = +0x3E08); sp above it -> y = B - 2(h/2), else T + 2(h/2) (h =
        +0x3E0C).  sp NULL (two percentChance(50) draws instead) does not occur: None is
        g_EmptySprite, at (0, 0)."""
        L, T, R, B = self.screen()
        cx = cdiv(R - L, 2) + L
        cy = cdiv(B - T, 2) + T
        left = self.get_sprite_location1(sp)[0] < cx
        above = self.get_sprite_location1(sp)[1] < cy
        hw = cdiv(self.f3E08, 2)
        x = R - hw if left else L + hw
        hh2 = cdiv(self.f3E0C, 2) * 2
        y = B - hh2 if above else T + hh2
        return (x, y)

    def setup_pounce(self):
        """PetSprite::SetupPounce 0x00492CA0 (vslot 0x48C): a cat not in the crouch pose
        MapFromUNeutral(0xC): from MapFromUNeutral(0xD) push cat action 0x353, else log."""
        if self.get_adj_value(1) != 0:
            return
        sp = self.vm.start_pose
        if sp == self.map_from_uneutral(0xC):
            return
        if sp == self.map_from_uneutral(0xD):
            self.push_cat_action(0x353)
            return
        self.ev('log', '### WARNING: JUST ENTERED A POUNCE WITHOUT BEING AT CROUCH NEUTRAL!')

    def snag_ball(self):
        """The paw ball SnagPouncing / SnagHanging use: cat MapFromUBall(0x14), dog (3)."""
        return self.map_from_uball(0x14 if self.get_adj_value(1) == 0 else 3)

    def is_safe_to_attach_sprite(self, sp, ball, d):
        """CharacterSprite::IsSafeToAttachSprite 0x0052FD20 (vslot 0x390)(sp, ball, d): false when sp
        is held by a pet or mouse (vslot 0x330), has adj 8 == 100, is a mouse in states 1 / 2, is in
        a container, or (this pet not in state 0x21) is grabbed by the cursor (sp vslot 0x220); else
        IsPositionSafeToAttachSprite.  A mouse in another state skips the last two tests.  No draws."""
        if self.is_sprite_being_held_by_a_pet_or_mouse1(sp):
            return False
        if self.get_adj_value_of(sp, 8) == 0x64:
            return False
        if self.is_this_a_mouse(sp):                  # its state (+0x3D08 vslot 8, tools/mice.py)
            if _mouse_state(sp) in (1, 2):
                return False
        else:
            grabbed = False
            if self.sm.cur != ST_SNAG_POUNCING:       # this pet: GetIsPetz (vslot 0x10) is true
                grabbed = self.get_grabbing_of(sp) is self.cursor_sprite
            if self.is_sprite_in_container1(sp) or grabbed:
                return False
        return self.is_position_safe_to_attach_sprite(sp, ball, d)

    def is_position_safe_to_attach_sprite(self, sp, ball, d):
        """CharacterSprite::IsPositionSafeToAttachSprite 0x0052FDD0 (vslot 0x394): the box of
        half-size d around own ball `ball` (a pet's; (0, 0) otherwise) overlaps sp's draw rect
        (GetSpriteDrawRect1; an empty one grown by 1 on each side)."""
        x, y = self.get_ball_point(self.sprite, ball)
        L, T, R, B = x - d, y - d, x + d, y + d
        r = self.get_sprite_draw_rect1(sp)
        if r[0] == r[2] and r[1] == r[3]:
            r = [r[0] - 1, r[1] - 1, r[2] + 1, r[3] + 1]
        return L < r[2] and T < r[3] and R > r[0] and B > r[1]

    def is_sprite_being_held_by_cursor1(self, sp):
        """CharacterSprite::IsSpriteBeingHeldByCursor1 0x0052EBF0 (vslot 0x334): NULL false;
        sp->GetGrabbing() == g_CursorSprite or sp == g_CursorSprite (= goalfilters.FilterMixin's;
        Brain has petsensors.SensorsWorld's `False` stand-in, which wins the merge there)."""
        if sp is None:
            return False
        return self.get_grabbing_of(sp) is self.cursor_sprite or sp is self.cursor_sprite

    def snag_hang_draw(self):
        """PetSprite::SnagHangDraw 0x00492BB0 (vslot 0x488): the pet's rect moved so that its paw
        ball (cat MapFromUBall(6), dog (3)) is at the mouse (g_ShlGlobals+0x2F8/+0x2FC) plus half
        the ball's size down.  PORT: the mouse is the cursor sprite's location."""
        ball = self.map_from_uball(6 if self.get_adj_value(1) == 0 else 3)
        r = list(self.pet.s['rect'])
        xb = getattr(self.pet, 'xb', None)
        size = xb.ball_size(self.vm.nbs, ball) if xb is not None else 0   # GetBallSize(+0x31B8)
        ox, oy = self.get_ball_point(self.sprite, ball)                   # GetBallOffset
        mx, my = self.get_sprite_location1(self.cursor_sprite)
        dx = mx - ox
        dy = my + cdiv(size, 2) - oy
        self.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])

    def force_feedback(self, *a):
        """g_ShlGlobals+0x2CC (a force-feedback device: 0x004CB9F0 DeviceIoControl, 0x004CBB10).
        PORT: event."""
        self.ev('forceFeedback', *a)

    def is_sprite_being_held_by_a_pet_or_mouse1(self, sp):
        """CharacterSprite::IsSpriteBeingHeldByAPetOrMouse1 0x0052E9F0 (vslot 0x330):
        Area_CollectHosts(g_CurrentArea, list, ChrzMatch, 0, 0) (the area's own pets and mice), true
        when one other than this has GetControlSprite (vslot 0x100) == sp.  No draws."""
        import spritesearch as SS
        lst = []
        SS.get_host_list(SS.area_host(self.pet.run), lst, SS.ChrzMatch(SS.M_ALL), 0, self.pet.run)
        for c in lst:
            if c is not self.sprite and SS.control_sprite(c) is sp:
                return True
        return False

    # -- holding (the control sprite) ---------------------------------------------------------
    def get_control_sprite(self):
        """ScriptSprite::GetControlSprite 0x0045D510 (vslot 0x100): +0x32FC."""
        return self.f32FC

    def vm_sprite_330C(self):
        """ScriptSprite +0x330C (XTSmartPtr +0x3300): the sprite this pet holds at ball +0x3310
        (SetControlSprite mode 0)."""
        return self.f330C

    def am_i_attached_to_sprite1(self, sp):
        """CharacterSprite::AmIAttachedToSprite1 0x0052F160 (vslot 0x370): GetControlSprite() == sp."""
        return self.get_control_sprite() is sp

    def _hold(self, sp, ball, shift, stack, free):
        """ScriptSprite::SetControlSprite(sp, EShiftMode, EStackMode, ball, free) 0x00459DB0 (vslot
        0xFC): +0x32FC set -> own EndControlSprite (vslot 0x104) first; +0x32FC = sp.  Shift 0
        (AttachSprite's flag set; it passes 0 or -1): sp's +0x3320 (XTSmartPtr +0x3314) = this,
        sp's +0x3310 = free, own +0x330C (+0x3300) = sp, own +0x3310 = ball, own SetDirty(sp's
        GetDrawRect, false) (vslots 0x28, 0x48); shift 1 (the other way round) is never passed.
        Then XBallz::SetStackedSprite(+0x31B8, sp, stack, ball) 0x0042A080: stack 0 -> the array
        +0xE4->+0 resized to ball + 1 entries (shrinking drops the ones past it), entry ball = sp;
        stack 1 -> +0xE4->+0xC (the sprite drawn at the head balls) = sp; else nothing.  Returns
        sp.  No draws.  The port's other readers of +0x32FC (locomote's control_sprite,
        spritesearch's s['vars']['held']) are kept in step."""
        import hold
        if self.f32FC is not None:
            self._end_control_sprite()
        self.f32FC = sp
        self.control_sprite = sp
        pv = self.pet.s.setdefault('vars', {})
        pv['held'] = sp
        if shift == 0:
            if isinstance(sp, dict) and SS_is_pet(sp):
                br = getattr(sp['pet'], 'brain', None)
                if br is not None:
                    br.f3320 = self.sprite
                    br.f3310 = free
            elif isinstance(sp, dict):
                v = sp.setdefault('vars', {})
                v['s3320'] = self.sprite
                v['s3310'] = free
            self.f330C = sp
            self.f3310 = ball
            if isinstance(sp, dict) and 'rect' in sp:
                hold.set_dirty_rect(self.pet.run, self.pet.s, sp['rect'], False)
        if stack == 0:
            arr = pv.setdefault('ballz_stacked', [])
            del arr[ball + 1:]
            arr.extend([None] * (ball + 1 - len(arr)))
            arr[ball] = sp
        elif stack == 1:
            pv['ballz_stacked1'] = sp
        return sp

    def _end_control_sprite(self):
        """ScriptSprite::EndControlSprite 0x00459F50 (vslot 0x104): the XBallz (+0x3080) ->
        XBallz::EndStackedSprite(+0x31B8) 0x0042A1B0 (every stacked entry dropped, the count 0, the
        head sprite NULL); +0x330C = NULL, +0x3310 = -1, +0x3320 = NULL; the held sprite (+0x32FC)
        too: its +0x330C = NULL, +0x3310 = -1, +0x3320 = NULL; +0x32FC = NULL.  -> the old held
        sprite."""
        import hold
        held = self.f32FC
        pv = self.pet.s.setdefault('vars', {})
        pv['ballz_stacked'] = []
        pv['ballz_stacked1'] = None
        self.f330C = None
        self.f3310 = -1
        self.f3320 = None
        if isinstance(held, dict):
            if SS_is_pet(held):
                br = getattr(held['pet'], 'brain', None)
                if br is not None:
                    br.f330C = None
                    br.f3310 = -1
                    br.f3320 = None
            else:
                hold.end_control_sprite_of(held)
        self.f32FC = None
        self.control_sprite = None
        pv['held'] = None
        return held

    def attach_sprite(self, sp, ball, attach3d=0, free_ball=-1, sp5=None, flag=1, stack=0):
        """CharacterSprite::AttachSprite 0x0052FE90 (vslot 0x398)(sp, ball, E3DToyAttach, int,
        sp5, bool, EStackMode): nothing for NULL, a sprite in a container, the cursor, adj 8 ==
        100, adj 2 == 0x10, not grabable (GetGrabable vslot 0x218: +0x3667), across the shelf edge
        (IsShelfHere0 and IsSpriteJuxtaposedWithShelf1(x, 1) of sp and self differ) or a mouse in
        states 1 / 2.  Then DetachSprites(-1, 0x29A); adj 5 == 100 and the 4th argument -1: sp's
        GetFreeBallToAttachTo (vslot 0x2B4)(attach3d, sp5 a pet ? sp5+0x3CBC : -1, &+0x3CBC,
        &+0x3CC0) picks the ball (own +0x3CBC) and an adj-0 6 sprite's +0x3CAC = (this is a pet and
        ball == MapFromUBall(0x14)); sp a pet: its DetachSprites(-1, 0x29A); a mouse: its fear
        biorhythm (+0x3D54 + 0x2C) vslot 0x10 SetVal(100) + DetachSprites; else sp's EndControlSprite (vslot 0x104),
        SetGrabbing(self, 0) (vslot 0x224), SetSpeed(0.0) (vslot 0x284).  SetControlSprite(sp, flag
        ? 0 : -1, stack, ball, the free ball) (_hold), Oberon::MoveAlpoToHost(sp, self+0x3430, 0)
        (tools/hold.py: sp leaves the area for this pet's Host slot 0).  No draws.  PORT:
        GetFreeBallToAttachTo: the toy behaviour's (tools/toybeh/_toy_sprite3d.py pet_get_free_ball); a
        sprite that is not a scene dict (a self-test stand-in) gets the effects as events."""
        import hold
        from toybeh import _grab
        if sp is None or self.is_sprite_in_container1(sp) or sp is self.cursor_sprite:
            return
        if self.get_adj_value_of(sp, 8) == 0x64 or self.get_adj_value_of(sp, 2) == 0x10:
            return
        if isinstance(sp, dict) and not SS_is_pet(sp) and not sp.get('vars', {}).get('f3667', True):
            return                                          # AlpoSprite::GetGrabable 0x00520A30
        if self.is_shelf_here():
            if self.is_sprite_juxtaposed_with_shelf1(sp, 1) != self.is_sprite_juxtaposed_with_shelf1(self.sprite, 1):
                return
        if self.is_this_a_mouse(sp) and _mouse_state(sp) in (1, 2):
            return                                          # 0x0052FF3B
        self.detach_sprites(-1, 0x29A)
        fb = free_ball
        if self.get_adj_value_of(sp, 5) == 0x64 and free_ball == -1:
            from toybeh._toy_sprite3d import pet_get_free_ball
            o = PS_brain_of(sp5) if self.is_this_a_pet(sp5) else None
            other = getattr(o, 'f3CBC', -1) if o is not None else -1
            if not pet_get_free_ball(self, sp, attach3d, other):
                self.ev('unported', 'GetFreeBallToAttachTo', sp)    # not reached: adj 5 == 100 is a ToySprite3D
            fb = getattr(self, 'f3CBC', -1)
            if self.get_adj_value_of(sp, 0) == 6 and isinstance(sp, dict):
                sp.setdefault('vars', {})['s3CAC'] = int(ball == self.map_from_uball(0x14))
        run = self.pet.run
        if self.is_this_a_pet(sp):
            br = getattr(sp.get('pet'), 'brain', None) if isinstance(sp, dict) else None
            if br is not None:
                br.detach_sprites(-1, 0x29A)
            else:
                self.ev('sprite.detachSprites', sp, -1, 0x29A)
        elif self.is_this_a_mouse(sp):                      # vslot 0x1C (tools/mice.py)
            sp['mouse_obj'].bio[1].set_val(100)             # its biorhythm 1 (fear), vslot 0x10
            sp['mouse_obj'].detach_sprites()                # vslot 0x3A4 (-1, 0x29A)
        elif isinstance(sp, dict):
            hold.end_control_sprite_of(sp)                  # vslot 0x104
            _grab.set_grabbing(run, sp, self.sprite, None)  # vslot 0x224
            hold.set_speed(sp, 0.0)                         # vslot 0x284
        else:
            self.ev('sprite.vslot104', sp)
            self.ev('sprite.setGrabbing', sp, self.sprite, 0)
            self.ev('sprite.setSpeed', sp, 0)
        self._hold(sp, ball, 0 if flag else -1, stack, fb)
        self.ev('attachSprite', sp, ball, attach3d, fb, int(bool(flag)), stack)
        if isinstance(sp, dict):
            hold.move_alpo_to_host(run, sp, self.sprite, 0)
        else:
            self.ev('moveAlpoToHost', sp, 'pet')

    def detach_sprites(self, a, b):
        """CharacterSprite::DetachSprites 0x005300E0 (vslot 0x3A4)(a, b): with a control sprite
        `held` (vslot 0x100): EndControlSprite 0x00459F50; a mouse: its +0x3D98 cleared; a toy
        (vslot 0x20): SetGrabbing(0, self) (vslot 0x224), SetSpeed(0) (vslot 0x284); a != -1 and
        held neither a pet nor a mouse (vslots 0x270 / 0x274): SetSpeed(a), SetAngle(b, or for b
        == 0x29A `(rand() >> 2) % 256 - 0x80`: one draw) (vslot 0x28C); Oberon::MoveAlpoToHere(held,
        -1) 0x0054A5D0 (tools/hold.py: back into the area, where the pet's ball left it, its
        physics on again).  Then (a pet): +0x3EF8 -> SetPetIAmCarrying(0); held: its +0x3B80 =
        self, +0x3B90 = 3 when |rotation| < 0x40 else 0; +0x4934 = held.  The event `detachSprites`
        is logged first.  PORT: a held sprite that is not a scene dict gets the effects as events."""
        import hold
        from toybeh import _grab
        self.ev('detachSprites', a, b)
        held = self.get_control_sprite()
        if held is None:
            return
        self._end_control_sprite()
        run = self.pet.run
        real = isinstance(held, dict)
        if self.is_this_a_mouse(held):
            self.ev('sprite.field', held, 0x3D98, None)
            if held.get('mouse_obj') is not None:
                held['mouse_obj'].grabber = None       # the mouse's +0x3D98 XTSmartPtr (tools/mice.py)
        if real and SS_is_toy(held):
            _grab.set_grabbing(run, held, None, self.sprite)
            hold.set_speed(held, 0.0)
        elif not real and not self.is_this_a_pet(held):
            self.ev('sprite.setGrabbing', held, None, self.sprite)
            self.ev('sprite.setSpeed', held, 0)
        if a != -1 and not self.is_this_a_pet(held) and not self.is_this_a_mouse(held):
            if real:
                hold.set_speed(held, a)
            else:
                self.ev('sprite.setSpeed', held, a)
            ang = b
            if b == 0x29A:
                ang = ((self.rng.rand() >> 2) & 0xFF) - 0x80
            if real:
                hold.set_angle(held, ang)
            else:
                self.ev('sprite.setAngle', held, ang)
        if real:
            hold.move_alpo_to_here(run, held, -1)
        else:
            self.ev('moveAlpoToHere', held, -1)
        if self.f3EF8:
            self.set_pet_i_am_carrying(None)
        r = self.get_sprite_rotation1(self.sprite)
        if real:                                           # the scene sprite's fields: in vars
            hold.set_zfix(held, self.sprite, 3 if abs(r) < 0x40 else 0)       # XTSmartPtr +0x3B80
        self.ev('sprite.field', held, 0x3B90, 3 if abs(r) < 0x40 else 0)
        self.f4940 = held                                   # XTSmartPtr +0x4934 (RunUpdate clears it)

    def set_used(self, sp):
        """sp->SetUsed(this pet) (vslot 0x278; AlpoSprite 0x00522A70 or the toy's override:
        tools/hold.py set_used).  A pet or a mouse has no filmstrip (+0x3C2C) and an empty foley sound
        (0x0054C2B0, 0x00547540): SetGrabbing(NULL, this pet) is all, so the user's pet is out of the
        hand.  Any other sprite: an event.
        The cursor (StateMetascript's cue 8 0x004A0823 and cue 6 0x004A07E0 on +0x4B20) needs no more: no filmstrip;
        SetGrabbing 0x00522860 stores this pet in +0x3C60, which only SetGrabbing reads, and z +0x3B70 = +0x3B74, both 0
        since the ctor (0x00520346; nothing else writes the cursor's); the foley sound 1 wants +0x3BD8 >= 30.0
        (0x00522AEA, c_Alpo_MinThrowSpeed), and cue 6 gives it 20 at most (0x004A075D)."""
        import hold
        if isinstance(sp, dict) and SS_is_pet(sp) and getattr(sp.get('pet'), 'brain', None) is not None:
            sp['pet'].brain.set_grabbing(None, self.sprite)
            return
        if isinstance(sp, dict) and sp.get('mouse_obj') is not None:
            from toybeh import _grab
            _grab.set_grabbing(self.pet.run, sp, None, self.sprite)
            return
        import spritesearch as SS
        case = SS.the_case(self.pet.run)
        if case is not None and sp is case.s:
            import caseshelf
            caseshelf.case_set_used(case, self.pet.run)
            return
        if not (isinstance(sp, dict) and SS_is_toy(sp)) or not hold.set_used(self.pet.run, sp, self.sprite):
            self.ev('setUsed', sp)

    def set_sprite_velocity(self, sp, x, y):
        """sp->SetVelocity(XTPoint<int>) (vslot 0x29C, AlpoSprite 0x00522B70: toybeh/_toy.py
        set_velocity; its physics then move it); on a pet or a mouse the fields alone (a pet has no physics,
        CharacterSprite::DoPhysics 0x00532380 is empty; GetSpeed tells it).  A sprite that is not a scene dict: an event."""
        b = self.pet.run.beh.get(sp.get('id')) if isinstance(sp, dict) and SS_is_toy(sp) else None
        if b is None:
            if isinstance(sp, dict) and 'vars' in sp:
                import hold
                hold.set_velocity(sp, x, y)
            else:
                self.ev('sprite.setVelocity', sp, x, y)
            return
        b.set_velocity(sp, x, y)

    def get_pet_i_am_carrying(self):
        """PetSprite::GetPetIAmCarrying 0x0054C400 (vslot 0x728): +0x3EF8."""
        return self.f3EF8 or None

    def set_pet_i_am_carrying(self, sp):
        """PetSprite::SetPetIAmCarrying 0x00490440 (vslot 0x724)(sp): the pet carried before
        (+0x3EF8): its +0x3EE8 = NULL, byte +0x4910 = 1, its vslot 0x224 SetGrabbing(NULL, 0).  sp:
        +0x3EF8 = sp, sp's +0x3EE8 = this, sp vslot 0x224(this, 0), the scale Fudger +0x4C0
        SetLowerLim(0x1E); NULL: +0x3EF8 = 0, SetLowerLim(PetzInfo+0x49CC).  There is no old == new
        test (picking up the pet already carried sets its +0x4910 again).  No draws.  Called by
        DetachSprites, StatePickUpSprite, StateDropSprite, StateBlendDock (here) and CarryBaby
        (tools/born.py)."""
        import petsensors
        old = petsensors.brain_of(self.f3EF8) if self.f3EF8 else None
        if old is not None:
            old.f3EE8 = 0
            old.f4910 = 1
            old.set_grabbing(None, 0)
        if sp is not None:
            self.f3EF8 = sp
            o = petsensors.brain_of(sp)
            if o is not None:
                o.f3EE8 = self.sprite
                o.set_grabbing(self.sprite, 0)
            self.ev('fudger.setLowerLim', 0x4C0, 0x1E)
        else:
            self.f3EF8 = 0
            self.ev('fudger.setLowerLim', 0x4C0, 'PetzInfo+0x49CC')

    def update_shift_sprite(self):
        """ScriptSprite::UpdateShiftSprite 0x0045A050 (vslot 0x108), from PetSprite::RunUpdate at
        0x0054ECE5 after HandleCaseZSort: +0x330C set and +0x3310 > -1 -> +0x330C->Shift(own
        GetHoldPoint()) (vslots 0x3C / 0x10C; a pet's GetHoldPoint is AlpoSprite::GetHoldPoint
        0x00522300 -> ScriptSprite::GetHoldPoint 0x00459CD0, no filmstrip: XBallz::GetBallOffset of
        ball +0x3310 = GetBallPoint; ScriptSprite::Shift 0x0045A0C0 = SetHoldPoint (vslot 0x40)):
        a toy's AlpoSprite::SetHoldPoint 0x00522440: tools/toybeh/_grab.py set_hold_point; a held
        pet's (any pet: a carried baby, a wrestling partner): +0x3BD0 = 1, +0x3BB4 cleared, its rect
        moved by (dp - hp + pt) - its centre with dp its GetDrawPoint (the rect centre) and hp its
        GetHoldPoint (its ball +0x3310 when > -1, else the rect centre): its hold point onto pt;
        SetDirty (to the host pet); ClipToPlaypen does nothing for a pet-hosted sprite.  Then
        +0x32FC set -> own SetDirty(its GetDrawRect, false) (vslot 0x48) and SetDirty(its new region
        +0x160, false) (vslot 0x44).  No draws."""
        import hold
        sp = self.f330C
        if self.f3310 > -1 and isinstance(sp, dict):
            self.shift_sprite(sp, *self.get_hold_point())
        held = self.f32FC
        if isinstance(held, dict) and 'rect' in held:
            run = self.pet.run
            hold.set_dirty_rect(run, self.pet.s, held['rect'], False)
            hold.set_dirty_region(run, self.pet.s, held, False)

    def get_hold_point(self):
        """The pet's own GetHoldPoint (vslot 0x3C) while its ball +0x3310 is one: see update_shift_sprite."""
        return self.get_ball_point(self.sprite, self.f3310)

    def shift_sprite(self, sp, x, y):
        """sp's ScriptSprite::Shift 0x0045A0C0 (vslot 0x10C): see update_shift_sprite."""
        import hold
        import petsensors
        from toybeh import _grab
        if sp.get('mouse_obj') is not None:                  # as a pet's (tools/mice.py)
            sp['mouse_obj'].set_hold_point(x, y)
            return
        if SS_is_toy(sp):
            run = self.pet.run
            _grab.set_hold_point(run, run.beh.get(sp['id']), sp, x, y)
            return
        o = petsensors.brain_of(sp)
        if o is None or o is self:
            return
        r = sp['rect']
        cx, cy = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        hx, hy = (o.get_ball_point(o.sprite, o.f3310) if o.f3310 > -1 else (cx, cy))
        mx, my = x - hx, y - hy
        sp['rect'] = [r[0] + mx, r[1] + my, r[2] + mx, r[3] + my]
        v = sp.setdefault('vars', {})
        v['moved'] = True
        v['s3BB4'] = [0, 0, 0, 0]
        if v.get('host_pet') is not None:
            hold.hosted_set_dirty(self.pet.run, sp, True)

    def is_sprite_being_held_by_sprite2(self, sp, holder):
        """CharacterSprite::IsSpriteBeingHeldBySprite2 0x0052EC20 (vslot 0x338)(sp, holder): holder
        the cursor -> IsSpriteBeingHeldByCursor1(sp); else IsSpriteBeingHeldByThisPetOrMouse2."""
        if holder is self.cursor_sprite:
            return self.is_sprite_being_held_by_cursor1(sp)
        return self.is_sprite_being_held_by_this_pet_or_mouse2(sp, holder)

    def is_sprite_being_held_by_this_pet_or_mouse2(self, sp, holder):
        """CharacterSprite::IsSpriteBeingHeldByThisPetOrMouse2 0x0052EC50 (vslot 0x33C): holder a
        pet or a mouse and holder->GetControlSprite() (vslot 0x100) == sp."""
        import spritesearch as SS
        if not (self.is_this_a_pet(holder) or self.is_this_a_mouse(holder)):
            return False
        if holder is self.sprite:
            return self.get_control_sprite() is sp
        return SS.control_sprite(holder) is sp

    def get_sprite_speed1(self, sp):
        """CharacterSprite::GetSpriteSpeed1 0x0052E830 (vslot 0x328): NULL -> 0; held by the cursor
        (vslot 0x334) -> the rounded length of the mouse motion (g_ShlGlobals +0x2F8..+0x304);
        else ftol(sp->GetSpeed()) (AlpoSprite::GetSpeed 0x00520CC0: the double +0x3BD8).  No draws.
        A scene toy's speed is toyphys' s3BD8; anything else 0."""
        if sp is None:
            return 0
        if self.is_sprite_being_held_by_cursor1(sp):
            g = self.shl
            return round_dist(getattr(g, 'f2F8', 0) - getattr(g, 'f300', 0), getattr(g, 'f2FC', 0) - getattr(g, 'f304', 0))
        return int(SS_get_speed(self.pet.run, sp))               # ftol: truncation

    @staticmethod
    def can_i_pounce():
        """CharacterSprite::CanIPounce 0x0052F230 (vslot 0x39C): true (no breed DLL overrides it:
        Calico.cat / Bulldog.dog checked with tools/dllvtbl.py)."""
        return True

    def push_event_to(self, sp, ev, a, b):
        """sp->PushEvent(ev, a, b) (vslot 0x77C on another pet): tools/petsensors.py SensorsMixin's
        (merged into Brain first, so this one is only a fallback)."""
        import petsensors
        petsensors.SensorsMixin.push_event_to(self, sp, ev, a, b)

    def play_dog_action4_full(self, a, flag, sp1, sp2):
        """PetSprite::PlayDogAction4 0x0048F4E0 (vslot 0x6C4)(a, flag, sp1, sp2): +0x4B98 = flag,
        ResetStack(0, 5), +0x4B34 = 0, +0x4B20 = sp1, +0x4B30 = sp2, PushDogAction(a), NewState(1).
        (petbrain.Brain.play_dog_action4 leaves the sprites out: see docs/reverse-engineering/notes/goalexec.md.)"""
        self.f4B98 = int(bool(flag))
        self.reset_stack(0, 5)
        self.f4B34 = 0
        self.f4B20 = sp1
        self.f4B30 = sp2
        self.push_dog_action(a)
        self.new_state(ST_METASCRIPT)

    def skidor_jump_dock_to_sprite2(self, sp, ua):
        """PetSprite::SkidorJumpDockToSprite2 0x0048FB30 (vslot 0x6E8): +0x4B20 = sp, +0x4B34 = ua,
        ResetStack(1, 5), NewState(0x14)."""
        self.f4B20 = sp
        self.f4B34 = ua
        self.reset_stack(1, 5)
        self.new_state(ST_SKIDOR_JUMP_DOCK)

    def get_swat_cone(self, flag):
        """PetSprite::GetSwatCone 0x0054C3A0 (vslot 0x470)(bool): 0x1E; the Labrador (Labrador.dog 0x100013E0):
        flag ? 0x3C : 0x1E."""
        lab = getattr(getattr(self.pet, 'drawer', None), 'breed', None) == 'Dogz/Labrador'
        return 0x3C if flag and lab else 0x1E

    def swat_sprite1(self, sp):
        """PetSprite::SwatSprite1 0x0048FD00 (vslot 0x6F8): ResetStack(0, 5), +0x4B20 = sp,
        NewState(0x3E) (StateSwatting 0x00515CE0)."""
        self.reset_stack(0, 5)
        self.f4B20 = sp
        self.new_state(0x3E)

    # -- swatting -----------------------------------------------------------------------------
    def get_orientation_info(self, ball, sp):
        """CharacterSprite::GetOrientationInfo 0x00530860 (vslot 0x3D8)(ball, &ballPt, sp, &loc,
        &FacingDirection, &delta) -> (ballPt, loc, dir, delta).  dir from the own rotation r
        (GetSpriteRotation1): sp not in the shelf (IsSpriteInShelf1): r in [-0x60, -0x20] -> 2,
        (-0x20, 0x20] -> 1, (0x20, 0x60] -> 0, else 3; in the shelf: r > 0x60 or r <= -0x60 -> 1,
        [0x40, 0x60] -> 2, (-0x40, 0x40) -> 3, (-0x60, -0x40] -> 0.  ballPt = own GetBallPoint(ball),
        loc = GetSpriteLocation1(sp), delta = loc - ballPt.  No draws."""
        shelf = self.is_sprite_in_shelf1(sp)
        r = self.get_sprite_rotation1(self.sprite)
        if not shelf:
            if -0x60 <= r <= -0x20:
                d = 2
            elif -0x20 < r <= 0x20:
                d = 1
            elif 0x20 < r <= 0x60:
                d = 0
            else:
                d = 3
        else:
            if r >= 0x40:
                d = 1 if r > 0x60 else 2
            elif r <= -0x60:
                d = 1
            else:
                d = 3 if r > -0x40 else 0
        bp = self.get_ball_point(self.sprite, ball)
        loc = self.get_sprite_location1(sp)
        return bp, loc, d, (loc[0] - bp[0], loc[1] - bp[1])

    def swat_paw(self):
        """The swatting paw: MapFromUBall(6) when +0x4944 == 0, else (7)."""
        return self.map_from_uball(6 if self.f4944 == 0 else 7)

    def get_swat_miss_distance(self):
        """PetSprite::GetSwatMissDistance 0x00516CB0 (vslot 0x5F8): p = the paw's ball point
        (MapFromUBall(6) and (7) both mapped, +0x4944 picks); d = RoundHalfAway(|location of
        +0x4B20 - p|); 0 when p is inside GetSpriteDrawRect1(+0x4B20) (L <= x < R, T <= y < B);
        1000 when IsShelfHere0, GetIsBehind(g_Case, 1) (vslot 0x1BC) and p inside the case's
        GetDrawRect.  No draws."""
        self.map_from_uball(6)
        self.map_from_uball(7)
        x, y = self.get_ball_point(self.sprite, self.swat_paw())
        tx, ty = self.get_sprite_location1(self.f4B20)
        d = round_dist(tx - x, ty - y)
        if _pt_in(self.get_sprite_draw_rect1(self.f4B20), x, y):
            d = 0
        if self.is_shelf_here() and self.get_is_behind_case():
            if _pt_in(self.sprite_rect(self.g_case_ptr()), x, y):
                return 1000
        return d

    def get_is_behind_case(self):
        """AlpoSprite::GetIsBehind(g_Case, true) 0x00521C00 (vslot 0x1BC) on this pet (a Match
        over the area: tools/toybeh/_sprite_spra.py get_is_behind)."""
        from toybeh._sprite_spra import get_is_behind
        return get_is_behind(self.pet.run, self.sprite, self.g_case_ptr())

    def case_set_velocity(self, x, y):
        """g_Case_ptr->SetVelocity(XTPoint<int>) (vslot 0x29C, tools/petcase.py set_velocity)."""
        SS.the_case(self.pet.run).set_velocity(x, y)

    def case_play_sound(self, idx):
        """g_Case_ptr->PlaySoundIndex(idx, 0, 100, 0, 0) (vslot 0x2A8, tools/petcase.py)."""
        self.pet.run.sound(self.g_case_ptr(), idx, 0, 100, 0, 0)

    def get_target_height(self, sp, ball):
        """PetSprite::GetTargetHeight 0x00516E20 (vslot 0x5FC)(sp, ball) -> 1..8: GetOrientationInfo
        (ball, sp); h = -delta.y (the own ball below sp's location), m = +0x3E08: h > ftol(m * 0.8)
        -> 8; > ftol(m * 0.45) -> 7; > ftol(m * 0.3) -> 6; > ftol(m * 0.2) -> facing 1 and delta.x
        > 0 -> 4, facing 1 and delta.x < -0x28 -> 5, else 3; else h > ftol(m * -0.2) -> 2, else 1
        (doubles 0x0059C360 / 0x0059C358 / 0x0059A7C8 / 0x0059C350 / 0x0059C348).  No draws."""
        _bp, _loc, d, delta = self.get_orientation_info(ball, sp)
        h = -delta[1]
        m = float(self.f3E08)
        if h > int(m * 0.8):
            return 8
        if h > int(m * 0.45):
            return 7
        if h > int(m * 0.3):
            return 6
        if h > int(m * 0.2):
            if delta[0] > 0 and d == 1:
                return 4
            if delta[0] < -0x28 and d == 1:
                return 5
            return 3
        return 2 if h > int(m * -0.2) else 1

    def host_alpo_of(self, sp):
        """dynamic_cast<AlpoSprite *>(sp->+0x3B68): the sprite whose Host list holds sp (None in an
        Area or for NULL)."""
        import spritesearch as SS
        if sp is None:
            return None
        return SS.host_sprite_of(self, sp)

    def move_sprite_to_here(self, sp):
        """Oberon::MoveAlpoToHere(sp, -1) 0x0054A5D0 on another sprite: Host::RemAlpo from its
        host, Host::AddAlpo into the current area, Oberon_NumberSprites (tools/hold.py; a pet's
        and a toy's Host too)."""
        import hold
        if isinstance(sp, dict):
            hold.move_alpo_to_here(self.pet.run, sp, -1)
        self.ev('moveAlpoToHere', sp, -1)

    def set_sprite_draw_point(self, sp, x, y):
        """sp->SetDrawPoint (vslot 0x38, AlpoSprite::SetDrawPoint 0x00522220: scenebeh/_engine.py
        set_draw_point, ClipToPlaypen included).  A sprite that is not a scene dict: an event."""
        if not isinstance(sp, dict) or 'rect' not in sp:
            self.ev('sprite.setDrawPoint', sp, (x, y))
            return
        from scenebeh._engine import set_draw_point
        set_draw_point(sp, x, y)

    def drop_sprite2(self, ua, sp):
        """PetSprite::DropSprite2 0x0048E840 (vslot 0x664)(ua, sp): ResetStack(0, 5), +0x4B34 = ua,
        +0x4B30 = sp, NewState(0x19)."""
        self.reset_stack(0, 5)
        self.f4B34 = ua
        self.f4B30 = sp
        self.new_state(ST_DROP_SPRITE)

    # -- turning / edges ----------------------------------------------------------------------
    def bounce_to_rotation1(self, rot):
        """PetSprite::BounceToRotation1 0x0048E550 (vslot 0x648)(int): +0x3CD4 = rot, ResetStack(0,
        5), NewState(0x17) (StateBounceToRotation 0x00498650).  (Replaces locomote's stand-in,
        which left +0x3CD4 out.)"""
        self.f3CD4 = rot
        self.reset_stack(0, 5)
        self.new_state(ST_BOUNCE_TO_ROTATION)

    def try_to_target_an_edge6(self, edge, flag, ledge):
        """PetSprite::TryToTargetAnEdge6 0x004905A0 (vslot 0x738)(EdgeName, bool, XTPoint *, int *a,
        int *b, XTSmartPtr<Ledge> const &) -> (edge, pt, a, b) (jump table 0x0049084C).
        1 / 2 (the left / right wall): beside it (+0x3E08) at the pet's own height; 5: under the ceiling,
        its own x, y + (dog 0x32 / else 0x96), so near the floor that it would not fit: from the top; no draws.
        8 (0x004906DF, a ledge): no ledge -> 0; the ledge rect
        (+0xC L, +0x10 T, +0x14 R), h = +0x3E08 / 2: the left side is usable when L - h > screen L
        + h and (T > screen T + 0x14 or not flag), the right side when R + h < screen R - h and
        the same T test; both -> percentChance(50) (vslot 0x2BC, one draw) ? 6 : 7; only left ->
        6, only right -> 7; neither -> 0.  6: pt = (L - +0x3E08, T + (dog 0x32 / else 0x96)), a =
        -0x80, b = 0; 7: pt = (R + +0x3E08, same y), a = 0, b = 0x80.  No other draws.
        Any other edge comes back as it is."""
        if edge in (1, 2, 5):
            sL, sT, sR, sB = self.screen()
            x, y = self.get_sprite_location1(self.sprite)
            if edge == 1:
                return 1, (sL + self.f3E08, y), 0, 0x80
            if edge == 2:
                return 2, (sR - self.f3E08, y), -0x80, 0
            y += 0x32 if self.get_adj_value(1) == 1 else 0x96
            h = cdiv(self.f3E0C, 2) * 2
            if y > sB - h:
                y = sT + h
            return 5, (x, y), -0x20, 0x20
        if edge != 8:
            return edge, None, 0, 0
        if ledge is None:
            return 0, None, 0, 0
        r = getattr(ledge, 'rect', ledge)
        L, T, R = r[0], r[1], r[2]
        sL, sT, sR, _sB = self.screen()
        h = cdiv(self.f3E08, 2)
        left = L - h > sL + h and (T > sT + 0x14 or not flag)
        right = h + R < sR - h and (T > sT + 0x14 or not flag)
        if left:
            e = (6 if GM.percent_chance(self, 0x32) else 7) if right else 6
        elif right:
            e = 7
        else:
            return 0, None, 0, 0
        y = (0x32 if self.get_adj_value(1) == 1 else 0x96) + T
        if e == 6:
            return 6, (L - self.f3E08, y), -0x80, 0
        return 7, (self.f3E08 + R, y), 0, 0x80

    # -- territory ----------------------------------------------------------------------------
    def _territory(self):
        """CharacterSprite::s_TerritoryMarkings 0x00643430: a static pfarray<TerritoryMarking, 2>
        (0x18 each: +0 word pet token (0 = free), +4 x, +8 y, +0xC strength, +0x10 byte valid,
        +0x14 g_ShlGlobals+0x360 when set).  Static, never cleared: the session's (a mark left in one area
        still counts in the next), or a lone run's."""
        run = getattr(self.pet.run, 'session', None) or self.pet.run
        t = getattr(run, 'territory_markings', None)
        if t is None:
            t = run.territory_markings = [[0, 0, 0, 0, 0, 0] for _ in range(2)]
        return t

    def _territory_token(self):
        """The word +0x3698 a marking stores: the pet's session id (a pet of a test without one: a stand-in)."""
        return getattr(self, 'pet_id', None) or self.sprite_token(self.sprite)

    def get_strongest_territory_marking(self):
        """CharacterSprite::GetStrongestTerritoryMarking 0x00530C00 (vslot 0x3EC) -> (x, y) or None:
        over the markings of other pets (token != 0 and != own +0x3698): score = strength /
        max(round(distance) / 10, 1), at least 1; the first strictly best wins."""
        me = self.get_sprite_location1(self.sprite)
        tok = self._territory_token()
        best, best_score = -1, 0
        for i, m in enumerate(self._territory()):
            if m[0] == 0 or m[0] == tok:
                continue
            d = cdiv(round_dist(me[0] - m[1], me[1] - m[2]), 10)
            s = cdiv(m[3], d if d > 1 else 1)
            s = s if s > 1 else 1
            if best == -1 or s > best_score:
                best, best_score = i, s
        if best == -1:
            return None
        m = self._territory()[best]
        return (m[1], m[2])

    def set_territory_marking(self, pt, strength):
        """CharacterSprite::SetTerritoryMarking 0x00530D90 (vslot 0x3F0): the first free slot; else
        the one its buggy "oldest" scan picks (it compares the kept time with the next slot's
        *token*: a slot is taken when the time so far is 0 or greater than that token)."""
        t = self._territory()
        free, old, old_t = -1, -1, 0
        for i, m in enumerate(t):
            if free != -1:
                break
            if m[0] == 0:
                free = i
            if old_t == 0 or old_t > _tok_num(m[0]):
                old_t = m[5]
                old = i
        k = free if free != -1 else old
        shl = getattr(self, 'shl', None)
        now = getattr(shl, 'f360', None)
        if now is None:
            now = self.pet.run.tick                    # PORT: g_ShlGlobals+0x360 = the frame counter
        t[k] = [self._territory_token(), pt[0], pt[1], strength, 1, now]
        self.ev('setTerritoryMarking', k, pt[0], pt[1], strength)


def _pt_in(r, x, y):
    """The inline point-in-rect test: L <= x < R and T <= y < B."""
    return r[0] <= x < r[2] and r[1] <= y < r[3]


def map_value(a, b, v):
    """MapValue 0x0046C080 (cdecl): a + (b - a) * v / 100 (C division)."""
    return a + cdiv((b - a) * v, 100)


def _mouse_state(sp):
    """A mouse's StateMachine state (+0x3D08 vslot 8): vars['mouse_state'] (tools/mice.py)."""
    return sp.get('vars', {}).get('mouse_state') if isinstance(sp, dict) else None


def _rooted(sp):
    """sp->GetRooted() (vslot 0x264; AlpoSprite 0x00520C50 false).  PORT: vars['rooted'], as
    spritesearch.is_sprite_in_container reads it."""
    return bool(sp.get('vars', {}).get('rooted', False)) if isinstance(sp, dict) else False


def _tok_num(tok):
    """A stored token as the (short) number the original compares a time with (a test pet's name
    counts as 1)."""
    return tok if isinstance(tok, int) else 1


OVERRIDES = ('bounce_to_rotation1',
             'get_sprite_speed1', 'reset_docking_variables0', 'bounce_dock_to_sprite2', 'is_sprite_being_held_by_cursor1',
             'detach_sprites', 'vm_sprite_330C', 'get_control_sprite')


# --------------------------------------------------------------------------------------------
# States

def state_bounce_dock(b, enter, exit_):
    """StateBounceDock::Execute 0x004975E0 (state 0x13): one hop that puts the pet's ball +0x3CB8
    on the dock point of +0x4B20 (GetBounceDockPoint(+0x4B20, +0x3C84) + (+0x3C8C, +0x3C90)).
    Enter: a dead percent draw (`% 100 < 0`), the hop UAction +0x4B34 (0x45 GetIsAdult (its draw) or 50 %, else
    0x46; 0x46 without g_ShlGlobals+0x30), the rotation (+0x3C88 relative to a pet target; else
    near the horizon a random sideways one, else facing the target), then where ball 6 will be after
    the hop (GetBallPointAfterSimulation) -> setFudgerRate(0, 2000) setFudgerTarget(0, rot)
    alignBallToPtSetup(ball 6, x, y), +0x4B80.  A dock point above the horizon or across the shelf
    edge: UAction 1 only.  Cue 0: the rect jumps so ball 6 is on +0x4B80.  Script end: within
    +0x3C78 of the dock point and ball 6 within 15 of +0x4B80 (and not UAction 1) -> step status 3,
    else 4."""
    rng = b.rng
    if enter:
        b.f4924 = 0
        crand(rng, 100)                         # `< 0`: never true (MapFromUNeutral(5) -> 0x48 dead)
        if b.vm.env.shl_30:
            if b.get_is_adult() or crand(rng, 100) >= 50:      # vslot 0x468 (0x00497660): its draw
                b.f4B34 = 0x45
            else:
                b.f4B34 = 0x46
        else:
            b.f4B34 = 0x46
        x, y = b.get_bounce_dock_point(b.f4B20, b.f3C84)
        b.f3CCC = [x + b.f3C8C, y + b.f3C90]
        across = False
        if b.is_shelf_here():
            across = b.is_sprite_juxtaposed_with_shelf1(b.sprite, 1) != \
                b.is_sprite_juxtaposed_with_shelf1(b.f4B20, 1)
        if b.is_point_above_horizon1(b.f3CCC[0], b.f3CCC[1]) or across:
            b.f4B34 = 1
        else:
            if b.f3C88 != NO_ROT:
                if b.is_this_a_pet(b.f4B30):
                    rot = norm_angle(b.get_sprite_rotation1(b.f4B30) + b.f3C88)
                else:
                    rot = b.f3C88
            elif b.f3CCC[1] - b.area_horizon_at(b.f3CCC[0], b.f3CCC[1]) < 0x32:
                r = b.get_sprite_rotation1(b.sprite)
                if r >= 0:
                    rot = GM.rand2(b, 0x60, 0x7F) if r < 0x60 else r
                else:
                    rot = GM.rand2(b, -0x7F, -0x60) if r > -0x60 else r
            else:
                rot = b.get_angle_between_sprites2(b.f4B20, b.sprite)
            rot = norm_angle(rot)
            ball6 = b.map_from_uball(6)
            bx, by = b.get_ball_point_after_simulation(ball6, b.map_from_uaction(b.f3C74), -1, rot,
                                                       (b.f3CCC[0], b.f3CCC[1]), b.f3CB8)
            b.vm.push_script_elements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, rot,
                                      V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(6), bx, by, END)
            b.f4B80 = (bx, by)
        b.push_uaction(b.f4B34)
    if exit_:
        b.f4924 = 1
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        px, py = b.get_ball_point(b.sprite, b.map_from_uball(6))
        rc = b.get_sprite_draw_rect1(b.sprite)
        dx = b.f4B80[0] - px
        dy = b.f4B80[1] - py
        b.set_draw_rect([rc[0] + dx, rc[1] + dy, rc[2] + dx, rc[3] + dy])
        if b.get_adj_value_of(b.f4B20, 2) == 0x16:
            b.set_used(b.f4B20)                       # +0x4B20 vslot 0x278 SetUsed(pet)
    if r & 1:
        x, y = b.get_bounce_dock_point(b.f4B20, b.f3C84)
        x += b.f3C8C
        y += b.f3C90
        near = round_dist(b.f3CCC[0] - x, b.f3CCC[1] - y) <= b.f3C78
        px, py = b.get_ball_point(b.sprite, b.map_from_uball(6))
        d = round_dist(b.f4B80[0] - px, b.f4B80[1] - py)
        if near and d <= 0xF and b.f4B34 != 1:
            b.set_plan_step_status(3)
            return
        b.set_plan_step_status(4)


def state_cat_stalking(b, enter, exit_):
    """StateCatStalking::Execute 0x00491A00 (state 0x1F): creep toward +0x4B20.  Enter: head
    tracking, transition to the crouch MapFromUNeutral(0xC), +0x4954 = -1, Fudger +0x4C0 lower
    limit 0.  Exit: SetTargetSprite(0), Fudger +0x1E0 Reset, +0x4C0 lower limit PetzInfo+0x49CC.
    Each time the script ends: facing away (|angle| > 100) -> cat actions 0x103, 0x350 (turn);
    close, in front and on screen: trait 3 <= 20 and 50 % -> 0x102, else a target above the horizon
    keeps stalking (`stuck`), else step status 3 (pounce).  Then: off screen -> rotation set at the
    target; 25 % with adj 0xC == 100 -> ear UAction 0x20B layered; 90 %: not stuck -> 20 %:
    0xAE / 0xAF (sniff) + PetGetsTiredAndHungry(1, 1), else the creep action +0x4954 (PickFrom4(0x69,
    0x14B, 0x14B, 0x14B), kept) with targetSprite(token, 5, 5, 3); stuck / 10 %: a third stuck stop
    50 % -> status 4, else 0x16 (pause).  PopScript again in the same tick."""
    rng = b.rng
    if enter:
        b.set_head_tracking(1, b.f4B20, 0, 0x9C4, 0)
        b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(0xC))
        b.f4954 = -1
        b.ev('fudger.setLowerLim', 0x4C0, 0)
    if exit_:
        b.vm.target = None
        b.ev('setTargetSprite', None)                           # vslot 0xD8
        b.ev('fudger.reset', 0x1E0)
        b.ev('fudger.setLowerLim', 0x4C0, 'PetzInfo+0x49CC')
        return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    me = b.get_sprite_location1(b.sprite)
    t = b.get_sprite_location1(b.f4B20)
    a = _pt_angle(b, me, t)
    diff = a - b.get_sprite_rotation1(b.sprite)            # kept unnormalised (the 0xAE / 0xAF test)
    dang = norm_angle(diff)
    dist = round_dist(me[0] - t[0], me[1] - t[1])
    if dang > 100 or dang < -100:
        b.push_cat_action(0x103)
        b.push_cat_action(0x350)
        b.pop_script()
        return
    stuck = False
    if (b.get_sprite_screen_area(b.f4B20) != 3 and -0x28 < dang < 0x28
            and dist <= 3 * b.f3E08):
        if b.get_trait_value2(b.sprite, 3) <= 0x14 and crand(rng, 100) < 0x32:
            b.push_cat_action(0x102)
        elif b.is_sprite_above_horizon1(b.f4B20):
            stuck = True
        else:
            b.set_plan_step_status(3)
            return
    L, T, R, B = b.screen()
    rc = b.sprite_rect(b.sprite)                           # vslot 0x28 GetDrawRect
    if not (rc[0] < R and rc[1] < B and rc[2] > L and rc[3] > T):
        t2 = b.get_sprite_location1(b.f4B20)
        me2 = b.get_sprite_location1(b.sprite)
        ang = _pt_angle(b, me2, t2)
        b.vm.nbs['rot'] = ang                              # +0x31F8
        b.f31F8 = ang
        b.ev('log', 'PET IS OFFSCREEN; ARTIFICIALLY ROTATING IT to angle %d' % ang)
    if crand(rng, 100) < 0x19 and b.get_adj_value_of(b.f4B20, 0xC) == 0x64 and b.vm.env.shl_30:
        b.push_layered_uaction(0x20B, 1, 0)
    if crand(rng, 100) < 0x5A and not stuck:
        b.f4B78 = 0
        if crand(rng, 100) >= 0x50 and b.vm.env.shl_30:
            b.f4954 = -1
            b.push_cat_action(0xAF if diff < 0 else 0xAE)
            b.pet_gets_tired_and_hungry(1, 1)
        else:
            if b.f4954 == -1:
                b.f4954 = pick_from4(b, 0x69, 0x14B, 0x14B, 0x14B)
            b.ev('fudger.setAimRate', 0x1E0, 100)
            if b.is_sprite_above_horizon1(b.f4B20):
                x, y = b.get_sprite_location1(b.f4B20)
                h = b.area_horizon_at(x, y)
                b.f4AE0.place(x, h)
                tgt = b.f4AE0
            else:
                tgt = b.f4B20
            b.vm.push_script_elements(V_TARGET_SPRITE, b.sprite_token(tgt), 5, 5, 3, END)
            b.push_cat_action(b.f4954)
            b.pet_gets_tired_and_hungry(1, 1)
    else:
        if stuck:
            old = b.f4B78
            b.f4B78 = old + 1
            if old > 2 and crand(rng, 100) < 0x32:
                b.set_plan_step_status(4)
                return
        b.push_cat_action(0x16)
        b.f4954 = -1
    b.pop_script()


def _pt_angle(b, p1, p2):
    """vslot 0x380 PtToPtAngle(p1, p2), 0x7FFF -> 0."""
    import locomote
    a = locomote.pt_to_pt_angle(p1, p2)
    return 0 if a == locomote.NO_ANGLE else a


def state_snag_pouncing(b, enter, exit_):
    """StateSnagPouncing::Execute 0x004925F0 (state 0x21): enter: SetupPounce; from the pose
    MapFromUNeutral(0xE) first back to (1); alignBallToPtSetup(paw ball, location of +0x4B20);
    transition to MapFromUNeutral(0xE) (the leap); PetGetsTiredAndHungry(5, 1).  Script end:
    IsSafeToAttachSprite(+0x4B20, paw, 0x1E) (the paw landed on its rect) -> NewState(0x22)
    SnagHanging, else step status 4."""
    if enter:
        b.setup_pounce()
        x, y = b.get_sprite_location1(b.f4B20)
        if b.vm.start_pose == b.map_from_uneutral(0xE):
            b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(1))
        b.vm.push_script_elements(V_ALIGN_BALL_TO_PT_SETUP, b.snag_ball(), x, y, END)
        b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(0xE))
        b.pet_gets_tired_and_hungry(5, 1)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    if b.is_safe_to_attach_sprite(b.f4B20, b.snag_ball(), 0x1E):
        b.new_state(ST_SNAG_HANGING)
        return
    b.set_plan_step_status(4)


def state_snag_hanging(b, enter, exit_):
    """StateSnagHanging::Execute 0x00492840 (state 0x22): hanging from +0x4B20 (the cursor).
    Enter: enableSwing(token), +0x214 = 0, force feedback.  Exit: throwMe, +0x358 = +0x2A0 = 0,
    Fudger +0x1E0 drift 0, +0x214 = 1, force feedback; +0x4970 -> CleanUpAfterTugging(0).  Tick:
    while +0x4B20 cannot be taken yet (IsSafeToAttachSprite(+0x4B20, paw, 0x1E) false: the paw is
    not on its rect), is not in a container, the button is down (g_ShlGlobals+0x2DA) and the cursor
    is on screen: at each script end 10 % -> step status 3 (hanging from the cursor) / 4, else
    drift rand2(-5, 5) and UAction 0x91; SnagHangDraw (hang at the mouse).  Otherwise: snag it
    (AttachSprite(+0x4B20, paw, 0, -1, 0, 1, 0) + SetUsed, when in no container, the cursor on
    screen and nothing else holds it), ResetStack(2, 5), status 4 (container / cursor off screen)
    or 3."""
    rng = b.rng
    if enter:
        b.vm.push_script_elements(V_ENABLE_SWING, b.sprite_token(b.f4B20), END)
        b.vm.f214 = 0
        b.force_feedback(0.8)                           # float 0x0059A8B8
    if exit_:
        b.vm.push_script_elements(V_THROW_ME, END)
        b.ev('fudger.setState', 0x350, 0)              # +0x358, +0x2A0: tilt and roll go idle
        b.ev('fudger.setState', 0x298, 0)
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        b.vm.f214 = 1
        b.force_feedback(1.0)                           # 0x004CB9F0(&1.0f)
        b.force_feedback('stop')                        # 0x004CBB10 (DeviceIoControl code 7)
        if b.f4970:
            b.clean_up_after_tugging(0)
        return
    popped, r = b.pop_script()
    if popped:
        return
    in_cont = b.is_sprite_in_container1(b.f4B20)
    up = not getattr(b.shl, 'b2DA', 0)                     # g_ShlGlobals+0x2DA == 0
    L, T, R, B = b.screen()
    cx, cy = b.draw_point(b.cursor_sprite)                 # g_CursorSprite vslot 0x34
    off = not (L <= cx < R and T <= cy < B)
    paw = b.snag_ball()
    if not b.is_safe_to_attach_sprite(b.f4B20, paw, 0x1E) and not in_cont and not up and not off:
        if r & 1:
            if crand(rng, 100) < 10:
                b.set_plan_step_status(3 if b.f4B20 is b.cursor_sprite else 4)
                return
            b.ev('fudger.setDriftTarget', 0x1E0, GM.rand2(b, -5, 5))
            b.push_uaction(0x91)
            popped, r = b.pop_script()
            if popped:
                return
        b.snag_hang_draw()
        return
    hold = True
    sp = b.f4B20
    if sp is None or b.is_sprite_being_held_by_a_pet_or_mouse1(sp) or b.get_adj_value_of(sp, 8) == 0x64:
        hold = False
    if not in_cont and not off and hold:
        b.attach_sprite(sp, paw, 0, -1, 0, 1, 0)
        b.set_used(sp)
    b.reset_stack(2, 5)
    if b.f4970:
        b.clean_up_after_tugging(1)
        return
    b.set_plan_step_status(4 if (in_cont or off) else 3)


def state_pre_stalking(b, enter, exit_):
    """StatePreStalking::Execute 0x004917A0 (state 0x1E): enter: SetHeadTracking(1, +0x4B20, 0,
    0x9C4, 0), PushUAction(0x61), cat action 0x13A.  Tick: PopScript; target closer than 3 x
    +0x3E08 (RoundHalfAway of the location distance) -> ResetStack(1, 5); script end -> step
    status 3.  No draws of its own."""
    if enter:
        b.set_head_tracking(1, b.f4B20, 0, 0x9C4, 0)
        b.push_uaction(0x61)
        b.push_cat_action(0x13A)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    me = b.get_sprite_location1(b.sprite)
    t = b.get_sprite_location1(b.f4B20)
    if round_dist(me[0] - t[0], me[1] - t[1]) < 3 * b.f3E08:
        b.reset_stack(1, 5)
    if r & 1:
        b.set_plan_step_status(3)


def state_pouncing(b, enter, exit_):
    """StatePouncing::Execute 0x00492020 (state 0x20): the leap at +0x4B20.  Enter: the landing
    point p: +0x4B20 held by the cursor -> its location (`off` when it is off the screen
    g_ShlGlobals+0x2AC..); a mouse -> ProjectPoint(its location, its +0x31F8, 0x32); else
    GetAndrewFuturePoint(n, GetSpriteDrawPointLog(+0x4B20, 0), (.., 1)) with n = 0xB for a cat, for
    a dog 0xE (0x11 from MapFromUNeutral(5)), + 0xC from (9), + 0xF from (10), and the ball
    MapFromUBall(0x14) instead of (6).  Farther than 3 x +0x3E08 -> `off`.  p above the horizon or
    off: UAction 1 only.  Else SetupPounce, setFudgerRate(0, 2000) setFudgerTarget(0, angle to p)
    alignBallToPtSetup(ball, p); UAction: g_ShlGlobals+0x30 and a cat: within 200 -> 0x8E / 0x8F
    (50 %), else 0x90 when both the own rotation and the angle to p are sideways (0x20 < |a| <
    0x60), else 0x8D; a dog or no shl+0x30 -> 0x8D; then PetGetsTiredAndHungry(5, 1).  Tick: cue 2
    and IsSafeToAttachSprite(+0x4B20, MapFromUBall(0x14), 0x1E) -> AttachSprite(.., 0, -1, 0, 1, 0)
    + SetUsed; script end -> step status 3 when +0x330C is +0x4B20 (caught), else 4."""
    if enter:
        off = False
        me = b.get_sprite_location1(b.sprite)
        t = b.get_sprite_location1(b.f4B20)
        ball = b.map_from_uball(6)
        if b.is_sprite_being_held_by_cursor1(b.f4B20):
            p = t
            L, T, R, B = b.screen()
            if not (L <= p[0] < R and T <= p[1] < B):
                off = True
        elif b.is_this_a_mouse(b.f4B20):
            import locomote
            mo = b.f4B20.get('mouse_obj') if isinstance(b.f4B20, dict) else None
            rot = mo.vm.nbs.get('rot', 0) if mo is not None else 0   # the mouse's +0x31F8 (tools/mice.py)
            p = locomote.project_point(b.get_sprite_location1(b.f4B20), rot, 0x32)
        else:
            if b.get_adj_value(1) == 1:
                ball = b.map_from_uball(0x14)
                n = 0xE
                if b.vm.start_pose == b.map_from_uneutral(5):        # +0x302C
                    n = 0x11
                if b.vm.start_pose == b.map_from_uneutral(9):
                    n += 0xC
                if b.vm.start_pose == b.map_from_uneutral(10):
                    n += 0xF
            else:
                n = 0xB
            import locomote
            q1 = b.get_sprite_draw_point_log(b.f4B20, 1)
            q0 = b.get_sprite_draw_point_log(b.f4B20, 0)
            p = locomote.andrew_future_point(n, q0, q1)
        dist = round_dist(me[0] - p[0], me[1] - p[1])
        if dist > 3 * b.f3E08:
            off = True
        if b.is_point_above_horizon1(p[0], p[1]) or off:
            b.push_uaction(1)
        else:
            a = _pt_angle(b, me, p)
            r = abs(b.get_sprite_rotation1(b.sprite))
            side = 0x20 < r < 0x60 and 0x20 < abs(a) < 0x60
            b.setup_pounce()
            b.vm.push_script_elements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, a,
                                      V_ALIGN_BALL_TO_PT_SETUP, ball, p[0], p[1], END)
            if b.vm.env.shl_30 and b.get_adj_value(1) != 1:
                if b.get_adj_value(1) == 0:
                    if dist <= 0xC8:
                        b.push_uaction(0x8E + int(crand(b.rng, 100) >= 0x32))
                    else:
                        b.push_uaction(0x90 if side else 0x8D)
            else:
                b.push_uaction(0x8D)
            b.pet_gets_tired_and_hungry(5, 1)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(2) and b.is_safe_to_attach_sprite(b.f4B20, b.map_from_uball(0x14), 0x1E):
        b.attach_sprite(b.f4B20, b.map_from_uball(0x14), 0, -1, 0, 1, 0)
        b.set_used(b.f4B20)                              # +0x4B20 vslot 0x278 SetUsed(pet)
    if r & 1:
        b.set_plan_step_status(3 if b.vm_sprite_330C() is b.f4B20 else 4)


def state_pick_up_sprite(b, enter, exit_):
    """StatePickUpSprite::Execute 0x00498840 (state 0x18): enter: LookForward; carrying a dependent
    pet (word +0x4904 != -1) that is +0x4B20, unless the plan is 0x24 GroomCapturedSprite ->
    +0x4B34 = 0x4D; PushUAction(+0x4B34).  Tick: cue 2: a dependent pet (vslot 0x138) and +0x4B20
    adj 8 >= 0x1E -> SetUsed + step status 4; else (+0x4B30 set: MoveAlpoToHere(+0x4B20, -1) and
    its SetDrawPoint(own ball +0x3CC8)) when IsSafeToAttachSprite(+0x4B20, +0x3CC8, 0x1E): a pet ->
    AttachSprite(.., +0x3CC8, 0, 0x24 cat / 0x36 dog, 0, 1, 0) + SetPetIAmCarrying; +0x4B98 (and
    +0x4B20 not a CharacterSprite) -> +0x4914 = 1, IngestSprite; else AttachSprite(+0x4B20,
    +0x3CC8, +0x3CC4, -1, 0, 1, 0) + SetUsed.  Script end: +0x330C or +0x3EF8 is +0x4B20, or
    +0x4B98 -> step status 3, else 4.  No draws."""
    if enter:
        b.look_forward()
        if b.f4904 != -1:
            p = b.find_pet_by_dependent_id(b.f4904)                # the g_PetSpriteList scan, inline
            if b.f4B20 is p and b.gm.active_goal_token().pt.plan != 0x24:
                b.f4B34 = 0x4D
        b.push_uaction(b.f4B34)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    sp = b.f4B20
    if b.cued(2):
        if b.get_is_dependent() and b.get_adj_value_of(sp, 8) >= 0x1E:
            b.set_used(sp)
            b.set_plan_step_status(4)
            return
        if b.f4B30 is not None:
            b.move_sprite_to_here(sp)                             # Oberon::MoveAlpoToHere(sp, -1)
            b.set_sprite_draw_point(sp, *b.get_ball_point(b.sprite, b.f3CC8))
        if b.is_safe_to_attach_sprite(sp, b.f3CC8, 0x1E):
            if b.is_this_a_pet(sp):
                b.attach_sprite(sp, b.f3CC8, 0, 0x24 if b.get_adj_value_of(sp, 1) == 0 else 0x36, 0, 1, 0)
                b.set_pet_i_am_carrying(sp)
            else:
                if b.f4B98 and (b.is_this_a_pet(sp) or b.is_this_a_mouse(sp)):   # sp vslot 0xC GetIsChrz
                    b.f4B98 = 0
                if b.f4B98:
                    b.f4914 = 1
                    b.ingest_sprite(sp)                           # vslot 0x4B8 (tools/goalsolo.py)
                else:
                    b.attach_sprite(sp, b.f3CC8, b.f3CC4, -1, 0, 1, 0)
                    b.set_used(sp)
    if r & 1:
        if b.vm_sprite_330C() is sp or (b.f3EF8 or None) is sp or b.f4B98:
            b.set_plan_step_status(3)
        else:
            b.set_plan_step_status(4)


def state_throw_sprite(b, enter, exit_):
    """StateThrowSprite::Execute 0x00498E60 (state 0x1A): enter: PushUAction(+0x4B34).  Tick: cue
    3: held = +0x330C, DetachSprites(-1, 0x29A); held: v = ProjectPoint((0, 0), rand2(0x60, 0x80)
    * PickFrom2(1, -1), 0x50 for a mouse else 0x32) -> held->SetVelocity(v) (vslot 0x29C).  Script
    end: step status 3."""
    import locomote
    if enter:
        b.push_uaction(b.f4B34)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(3):
        held = b.vm_sprite_330C()
        b.detach_sprites(-1, 0x29A)
        if held is not None:
            d = 0x50 if b.is_this_a_mouse(held) else 0x32
            a = GM.rand2(b, 0x60, 0x80)
            a *= locomote.pick_from2(b, 1, -1)
            v = locomote.project_point((0, 0), a, d)
            b.set_sprite_velocity(held, v[0], v[1])          # held vslot 0x29C
    if r & 1:
        b.set_plan_step_status(3)


def state_skidor_jump_dock(b, enter, exit_):
    """StateSkidorJumpDock::Execute 0x00498360 (state 0x14): the dog's catch.  Enter:
    alignBallToPtSetup(+0x3CB8, +0x3CCC, +0x3CD0) endPos; PushUAction(+0x4B34); t5 = trait 5
    (GetTraitValue2), young = age (GetPetBiorhythm2(self, 8)) < PetzInfo::GetAdultAge and t5 < 75;
    +0x4B98 = UAction 0x39 and (10 % [draw 1] or (t5 < 20 and 90 % [draw 2]) or young); then +0x4B98
    and t5 > 25 -> +0x4B98 = percent MapTraitToRange(5, 100, 0) [draw 3]; +0x4B98 -> PushUAction(0x3A)
    and young -> IncrementTraitValue3(self, 5, rand2(1, 3)) [draw 4].  Tick: cue 2,
    IsSafeToAttachSprite(+0x4B20, +0x3CB8, 0x32) and not +0x4B98 -> AttachSprite(+0x4B20, +0x3CB8,
    0, -1, 0, 1, 0), SetUsed, step status 3 (and return); script end -> step status 4."""
    if enter:
        b.vm.push_script_elements(V_ALIGN_BALL_TO_PT_SETUP, b.f3CB8, b.f3CCC[0], b.f3CCC[1], END)
        b.push_uaction(b.f4B34)
        t5 = b.get_trait_value2(b.sprite, 5)
        age = b.get_pet_biorhythm2_of(b.sprite, 8)
        young = age < b.get_adult_age() and t5 < 0x4B
        r = False
        if b.f4B34 == 0x39:
            if crand(b.rng, 100) < 10:
                r = True
            elif t5 < 0x14 and crand(b.rng, 100) < 0x5A:
                r = True
            elif young:
                r = True
        b.f4B98 = int(r)
        if r and t5 > 0x19:
            t = b.map_trait_to_range(5, 0x64, 0)
            b.f4B98 = int(crand(b.rng, 100) < t)
        if b.f4B98:
            b.push_uaction(0x3A)
            if young:
                b.increment_trait_value3(b.sprite, 5, GM.rand2(b, 1, 3))
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(2) and b.is_safe_to_attach_sprite(b.f4B20, b.f3CB8, 0x32) and not b.f4B98:
        b.attach_sprite(b.f4B20, b.f3CB8, 0, -1, 0, 1, 0)
        b.set_used(b.f4B20)
        b.set_plan_step_status(3)
        return
    if r & 1:
        b.set_plan_step_status(4)


def state_drop_sprite(b, enter, exit_):
    """StateDropSprite::Execute 0x00498BF0 (state 0x19).  Enter: carrying a dependent (word +0x4904
    != -1): the g_PetSpriteList pet with that id (NULL if none) == GetPetIAmCarrying (+0x3EF8) ->
    +0x4B34 = 0x4F; PushUAction(+0x4B34).  Tick: cue 3: held = GetControlSprite; +0x3EF8 ->
    SetPetIAmCarrying(0) and PlaySoundIndex(0x132 cat / 0x165 dog + (rand() >> 2) % 7, 0, 0x5A, 0,
    0) [one draw, after GetAdjValue(1)]; DetachSprites(-1, 0x29A); +0x4B30 and held ->
    (+0x4B30 +0x3430)->vslot 0x14(held, 0); script end -> step status 3."""
    if enter:
        if b.f4904 != -1:
            p = b.find_pet_by_dependent_id(b.f4904)
            if (b.f3EF8 or None) is p:               # nobody carried and no such pet: NULL == NULL
                b.f4B34 = 0x4F
        b.push_uaction(b.f4B34)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(3):
        held = b.get_control_sprite()
        if b.f3EF8:
            b.set_pet_i_am_carrying(None)
            base = 0x132 if b.get_adj_value(1) == 0 else 0x165
            b.play_sound_index(base + crand(b.rng, 7), 0, 0x5A, 0, 0)
        b.detach_sprites(-1, 0x29A)
        if b.f4B30 is not None and held is not None:               # (+0x4B30 +0x3430) vslot 0x14
            tgt = b.f4B30
            run = b.pet.run
            beh = run.beh.get(tgt.get('id')) if isinstance(tgt, dict) else None
            if beh is not None and hasattr(beh, 'move_alpo_inside'):
                beh.move_alpo_inside(run, tgt, held, None)          # Sprite_Hole 0x005791C0
            else:
                b.ev('unported', 'Host vslot 0x14', tgt, held, 0)  # not reached: only PlanDig gives one, a hole
    if r & 1:
        b.set_plan_step_status(3)


def _swat_hit(b, sp):
    """StateSwatting's cue 7 hit test (0x00515E55): sp in a container (IsSpriteInContainer1) ->
    its host (+0x3B68 as AlpoSprite; none -> miss) and the paw point inside the host's GetDrawRect;
    else GetSwatMissDistance() <= 50."""
    if b.is_sprite_in_container1(sp):
        host = b.host_alpo_of(sp)
        if host is None:
            return False
        x, y = b.get_ball_point(b.sprite, b.swat_paw())
        return _pt_in(b.sprite_rect(host), x, y)
    return not b.get_swat_miss_distance() > 0x32


# StateSwatting's script-end swat actions by GetTargetHeight (cat jump table 0x005168A8): (paw 6,
# paw 7) for types 1, 4, 5, 6; 2 and 3 depend on +0x4950, 7 and 8 are computed.
_SWAT_CAT_ACTIONS = {1: (0x5B, 0x5C), 4: (0x62, 0x62), 5: (0x65, 0x65), 6: (0x53, 0x58)}


def state_blend_dock(b, enter, exit_):
    """StateBlendDock::Execute 0x00497300 (state 0x12).  Enter: +0x3CCC / +0x3CD0 =
    GetSpriteLocation1(+0x4B20); +0x3C7C -> PushLayeredUAction(0x209, 1, 0);
    PushTransitionToNeutralPos(MapFromUNeutral(1)).  Tick: PopScript; +0x3C7C and (script end or
    cue 2 or layer cue 2) and IsSafeToAttachSprite(+0x4B20, +0x3CB8, 0x1E): a pet ->
    AttachSprite(.., +0x3CB8, 0, 0x24 cat / 0x36 dog, 0, 1, 0) + SetPetIAmCarrying, else
    AttachSprite(.., +0x3CB8, 0, -1, 0, 1, 0) + SetUsed.  Script end: holding nothing (+0x330C) and
    not carrying +0x4B20 (+0x3EF8): +0x3C7C -> step status 4, else IsPositionSafeToAttachSprite(
    +0x4B20, +0x3CB8, 0x1E) -> 3, else 4; otherwise step status 3.  No draws."""
    if enter:
        b.f3CCC = list(b.get_sprite_location1(b.f4B20))
        if b.f3C7C:
            b.push_layered_uaction(0x209, 1, 0)
        b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(1))
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    sp = b.f4B20
    if b.f3C7C and ((r & 1) or b.cued(2) or (b.vm.cue_layer >> 2) & 1):      # IsLayerCued 0x004591D0
        if b.is_safe_to_attach_sprite(sp, b.f3CB8, 0x1E):
            if b.is_this_a_pet(sp):
                b.attach_sprite(sp, b.f3CB8, 0, 0x24 if b.get_adj_value_of(sp, 1) == 0 else 0x36, 0, 1, 0)
                b.set_pet_i_am_carrying(sp)
            else:
                b.attach_sprite(sp, b.f3CB8, 0, -1, 0, 1, 0)
                b.set_used(sp)
    if r & 1:
        if b.vm_sprite_330C() is None and (b.f3EF8 or None) is not sp:
            if b.f3C7C or not b.is_position_safe_to_attach_sprite(sp, b.f3CB8, 0x1E):
                b.set_plan_step_status(4)
                return
        b.set_plan_step_status(3)


def state_lean_on_ledge(b, enter, exit_):
    """StateLeanOnLedge::Execute 0x00499830 (state 0x1D; dogs).  Enter: +0x4B7C = 0, LookForward,
    PushDogAction(0x355).  Tick: PopScript; cue 2 and IsSafeToAttachSprite(+0x4B20,
    MapFromUBall(3), 0x46) -> AttachSprite(.., MapFromUBall(3), 0, -1, 0, 1, 0) + SetUsed.  Script
    end: first time (+0x4B7C = 1): p = own GetBallPoint(MapFromUBall(3)); the box (p.x - 10,
    p.y - 0x1E, p.x + 10, p.y + 0x46) overlaps GetSpriteDrawRect1(+0x4B20) -> LookForward, +0x4B98
    = 1, PushDogAction(0x63F); else +0x4B98 = 0, PushDogAction(0x63E); PopScript.  Later: +0x4B98
    -> step status 3 when holding +0x4B20 (+0x330C), else 4; else 80 % [draw] -> (80 % [draw] ->
    0x63E, else 0x63D) + PopScript, else step status 4."""
    if enter:
        b.f4B7C = 0
        b.look_forward()
        b.push_dog_action(0x355)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(2):
        ball = b.map_from_uball(3)
        if b.is_safe_to_attach_sprite(b.f4B20, ball, 0x46):
            b.attach_sprite(b.f4B20, b.map_from_uball(3), 0, -1, 0, 1, 0)
            b.set_used(b.f4B20)
    if not r & 1:
        return
    if not b.f4B7C:
        b.f4B7C = 1
        px, py = b.get_ball_point(b.sprite, b.map_from_uball(3))
        L, T, R, B = px - 10, py - 0x1E, px + 10, py + 0x46
        rl, rt, rr, rb = b.get_sprite_draw_rect1(b.f4B20)
        if L < rr and T < rb and R > rl and B > rt:
            b.look_forward()
            b.f4B98 = 1
            b.push_dog_action(0x63F)
        else:
            b.f4B98 = 0
            b.push_dog_action(0x63E)
        b.pop_script()
        return
    if b.f4B98:
        b.set_plan_step_status(3 if b.vm_sprite_330C() is b.f4B20 else 4)
        return
    if crand(b.rng, 100) < 0x50:
        b.push_dog_action(0x63E if crand(b.rng, 100) < 0x50 else 0x63D)
        b.pop_script()
        return
    b.set_plan_step_status(4)


def state_swatting(b, enter, exit_):
    """StateSwatting::Execute 0x00515CE0 (state 0x3E): swat at +0x4B20.  Enter: +0x4948 = 0,
    +0x4B7C = 0; 50 % [draw] and (+0x4B20 the cursor or held by it) -> LookAtUser, else head
    tracking on it; +0x494C = 0, +0x4950 = 1, +0x4B78 = 0, +0x4944 (paw 7) = 50 % [draw].  Exit:
    nothing.  Tick: PopScript; cue 7 (the paw lands): GetOrientationInfo(MapFromUBall(4)) (its
    facing is always 0..3), head tracking; the hit test (_swat_hit):
      miss: second miss at this height (+0x4948) -> NewState(0x3F); else switch paws, +0x4948 = 1,
        25 % UAction 0x61, else 25 % UAction 0x62; on to the script-end part.
      hit: +0x4B7C = 1; in the shelf / shelf minimized / the pet over the case (case bottom more
        than 10 below the own bottom); in a container (not rooted) -> its host; angle = own
        rotation +- (rand() >> 2) % 50 (by paw).  The cursor (cursor+0x3CC4 < 0x16F8) -> the mouse
        pointer is moved 50 along the angle (XCursor::SetCursorPosition).  Else (angle negated in
        the shelf): minimized / over the case -> the case gets a velocity (25) and a sound
        (5 + (rand() >> 2) % 7); in the shelf (not the case itself) or in a container -> the case
        / the host gets a velocity (10) (+ the case's sound / the host's SetUsed), then unless the
        goal is TrainTricks / HoardSprites / Naughty, 50 % [draw] to stop here; a toy (adj 0 == 6):
        knocked out (Oberon::MoveAlpoToHere) with velocity 10 when in the shelf / a container,
        else velocity 100 - adj 8 / 2 (not rooted, not in the shelf) or SpurtFromShelf(0x1E,
        ((rand() >> 2) & 0xFF) - 0x80) in the shelf; SetUsed, adj 2 == 0x20 -> PlayFoleySound(1,
        -1), the debug log; in the shelf -> step status 3.  Then 75 % [draw] -> step status 3, else
        NewState(0x3E) (again).
    Script end: type = GetTargetHeight(+0x4B20, MapFromUBall(4)); the swat action (cat: by type,
    no g_ShlGlobals+0x30 turns 6 / 8 into 7; 7: biorhythm 8 / 4 percent [draw] -> 0x225, else
    0xF3 / 0xF4; 8 twice in a row: MapValue(10, 60, 100 - biorhythm 8) percent [draw] -> cat action
    0x135 and 75 % [draw] step status 4 / 25 % NewState(0x3E); dog: 1, 2 -> 0x137 / 0x138, else
    0x239 / 0x23C, 3 without shl+0x30), the paw-6 one when +0x4944 == 0; 75 % [draw] pet sound
    0x1F; Push{Cat,Dog}Action; PetGetsTiredAndHungry(1, 1); a new type -> +0x494C = type, +0x4948
    = 0; +0x4B78 += 2 (type 8) / 1; 30 % [draw] and shl+0x30 -> +0x4944 = 50 % [draw]; else 20 %
    [draw] and shl+0x30 -> +0x4950 = 1 + 50 % [draw]; +0x4B78 > biorhythm 0 / 20 and 50 % [draw],
    or +0x4B20 a mouse in state 1 -> NewState(0x3F); else PopScript."""
    rng = b.rng
    shl30 = b.vm.env.shl_30
    if enter:
        b.f4948 = 0
        b.f4B7C = 0
        held = b.is_sprite_being_held_by_cursor1(b.f4B20)
        if crand(rng, 100) < 0x32 and (b.f4B20 is b.cursor_sprite or held):
            b.look_at_user()
        else:
            b.set_head_tracking(1, b.f4B20, 0, 0x9C4, 0)
        d = crand(rng, 100)
        b.f494C = 0
        b.f4950 = 1
        b.f4B78 = 0
        b.f4944 = int(d >= 0x32)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(7):
        _bp, _loc, facing, _delta = b.get_orientation_info(b.map_from_uball(4), b.f4B20)
        b.set_head_tracking(1, b.f4B20, 0, 0x9C4, 0)
        if 0 <= facing <= 3:                              # always
            if not _swat_hit(b, b.f4B20):
                if b.f4948:
                    b.new_state(ST_MAY_END_SWATTING)
                    return
                b.f4944 = int(b.f4944 != 1)
                b.f4948 = 1
                if crand(rng, 100) < 0x19:
                    b.push_uaction(0x61)
                elif crand(rng, 100) < 0x19:
                    b.push_uaction(0x62)
            else:
                _swat_hit_tail(b)
                return
    if not r & 1:
        return
    tgt = b.f4B20
    typ = b.get_target_height(tgt, b.map_from_uball(4))
    a6 = a7 = -1
    if b.get_adj_value(1) == 0:
        if not shl30 and typ in (8, 6):
            typ = 7
        if typ in _SWAT_CAT_ACTIONS:
            a6, a7 = _SWAT_CAT_ACTIONS[typ]
            if typ == 6:
                b.f4950 = 2
        elif typ == 2:
            a6, a7 = (0x54, 0x59) if b.f4950 != 1 else (0x4B, 0x4F)
        elif typ == 3:
            a6, a7 = (0x52, 0x57) if b.f4950 != 1 else (0x4A, 0x4E)
        elif typ == 7:
            t = cdiv(b.biorhythm(8), 4)
            if crand(rng, 100) < t:
                a6 = a7 = 0x225
            else:
                a6, a7 = 0xF3, 0xF4
        elif typ == 8:
            a6, a7 = 0x5E, 0x5F
            if b.f494C == 8:
                t = map_value(10, 0x3C, 100 - b.biorhythm(8))
                if crand(rng, 100) < t:
                    b.push_cat_action(0x135)
                    if crand(rng, 100) < 0x4B:
                        b.set_plan_step_status(4)
                        return
                    b.new_state(ST_SWATTING)
                    return
    else:
        if not shl30:
            typ = 3
        if typ in (1, 2):
            a6, a7 = 0x137, 0x138
        elif 3 <= typ <= 8:
            a6, a7 = 0x239, 0x23C
    a = a7 if b.f4944 else a6
    if crand(rng, 100) < 0x4B:
        b.map_and_play_pet_sound(0x1F)
    if b.get_adj_value(1) == 0:
        b.push_cat_action(a)
    else:
        b.push_dog_action(a)
    b.pet_gets_tired_and_hungry(1, 1)
    if typ != b.f494C:
        b.f494C = typ
        b.f4948 = 0
    b.f4B78 += 2 if b.f494C == 8 else 1
    if crand(rng, 100) < 0x1E and shl30:
        b.f4944 = int(crand(rng, 100) >= 0x32)
    elif crand(rng, 100) < 0x14 and shl30:
        b.f4950 = int(crand(rng, 100) >= 0x32) + 1
    if b.f4B78 > cdiv(b.biorhythm(0), 0x14) and crand(rng, 100) < 0x32:
        b.new_state(ST_MAY_END_SWATTING)
        return
    if b.is_this_a_mouse(tgt) and _mouse_state(tgt) == 1:
        b.new_state(ST_MAY_END_SWATTING)
        return
    b.pop_script()


def _swat_hit_tail(b):
    """StateSwatting's hit (0x005160B3 .. 0x005165DA); returns with the state changed or a step
    status set."""
    import locomote
    rng = b.rng
    tgt = b.f4B20
    b.f4B7C = 1
    in_shelf = b.is_sprite_in_shelf1(tgt)
    minimized = in_shelf and b.is_shelf_minimized()
    over_case = False
    if in_shelf and b.is_shelf_here():
        L, T, R, B = b.sprite_rect(b.sprite)                  # own vslot 0x28 GetDrawRect
        cL, cT, cR, cB = b.sprite_rect(b.g_case_ptr())        # g_Case_ptr
        if L < cR and T < cB and R > cL and B > cT:
            over_case = cB - B > 10
    in_cont = False
    host = None
    if not in_shelf and b.is_sprite_in_container1(tgt) and not _rooted(tgt):
        in_cont = True
        host = b.host_alpo_of(tgt)
    d = crand(rng, 0x32)
    rot = b.get_sprite_rotation1(b.sprite)
    ang = norm_angle(rot + d if b.f4944 == 0 else rot - d)
    done = False                                              # -> 0x00516591
    if tgt is b.cursor_sprite and b.cursor_f3cc4() < 0x16F8:
        p = locomote.project_point(b.get_sprite_location1(tgt), ang, 0x32)
        b.set_cursor_position(p[0], p[1])                     # XCursor::SetCursorPosition 0x00434C70
        done = True
    if not done:
        if in_shelf:
            ang = -ang
        v = (0, 0)
        if minimized or over_case:
            v = locomote.project_point((0, 0), ang, 0x19)
            b.case_set_velocity(v[0], v[1])                   # g_Case vslot 0x29C
            b.case_play_sound(crand(rng, 7) + 5)              # g_Case vslot 0x2A8
            done = True
    if not done:
        go_on = True
        if (in_shelf and tgt is not b.g_case_ptr()) or (not in_shelf and in_cont):
            v2 = locomote.project_point((0, 0), ang, 10)
            if in_shelf:
                b.case_set_velocity(v2[0], v2[1])
                b.case_play_sound(crand(rng, 7) + 5)
            elif in_cont:
                b.set_sprite_velocity(host, v2[0], v2[1])    # host vslot 0x29C
                b.set_used(host)                             # host vslot 0x278 SetUsed(pet)
            goal = b.gm.active_goal_token().goal
            if goal not in (0x67, 0x2A, 0x3E) and not crand(rng, 100) < 0x32:
                go_on = False
        if go_on and b.get_adj_value_of(tgt, 0) == 6:
            if not in_shelf and not in_cont:
                v = locomote.project_point((0, 0), ang, 100 - cdiv(b.get_adj_value_of(tgt, 8), 2))
            else:
                b.move_sprite_to_here(tgt)
                v = locomote.project_point((0, 0), ang, 10)
            if not _rooted(tgt) and not in_shelf:
                b.set_sprite_velocity(tgt, v[0], v[1])       # vslot 0x29C
            elif in_shelf:
                a = ((rng.rand() >> 2) & 0xFF) - 0x80
                import caseshelf
                caseshelf.spurt_from_shelf(b.pet.run, tgt, 0x1E, a)  # vslot 0x1F4
            b.set_used(tgt)
            if b.get_adj_value_of(tgt, 2) == 0x20:
                b.sprite_play_foley_sound(tgt, 1, -1)              # vslot 0x2AC (goalmisc)
            b.ev('log', '### SWATTED TARGET %d to angle %d vector %d,%d pet %d ###' % (
                b.sprite_token(tgt), ang, v[0], v[1], b.get_sprite_rotation1(b.sprite)))
            if in_shelf:
                b.set_plan_step_status(3)
                return
    if b.f4B7C and crand(rng, 100) < 0x4B:
        b.set_plan_step_status(3)
        return
    b.new_state(ST_SWATTING)


def state_may_end_swatting(b, enter, exit_):
    """StateMayEndSwatting::Execute 0x005169A0 (state 0x3F): after the swats.  Enter: +0x4B78 =
    0, +0x4B7C = GetSwatMissDistance() < 50.  Tick: PopScript; caught = +0x4B20 a mouse in state
    1; within 50 (and, when it was already within 50 on entering, 20 % [draw]) and not caught ->
    ResetStack(1, 5), head tracking, NewState(0x3E) (swat again).  Script end: ++(+0x4B78) >
    biorhythm 0 / 20 -> (miss <= 50 and not caught: head tracking, NewState(0x3E); else step
    status 4); else from the second end 25 % [draw] LookAtRandomPoint; cat by +0x494C: 1 -> cat
    action 0x16, 2..6 -> +0x4950 == 1 ? (0x125 / 0x128, 0xD2 without g_ShlGlobals+0x30) : (50 %
    [draw] 0x124 / 0x255, 50 % [draw] 0x127 / 0x256), paw-6 / paw-7 by +0x4944; 7, 8 -> 0x3F; dog:
    +0x494C in 1..8 -> dog action 0x368 / 0x369 (+0x4944); PopScript."""
    rng = b.rng
    if enter:
        b.f4B78 = 0
        b.f4B7C = int(b.get_swat_miss_distance() < 0x32)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    tgt = b.f4B20
    caught = b.is_this_a_mouse(tgt) and _mouse_state(tgt) == 1
    if b.get_swat_miss_distance() < 0x32:
        if not b.f4B7C or crand(rng, 100) < 0x14:
            if not caught:
                b.reset_stack(1, 5)
                b.set_head_tracking(1, tgt, 0, 0x9C4, 0)
                b.new_state(ST_SWATTING)
                return
    if not r & 1:
        return
    b.f4B78 += 1
    if b.f4B78 > cdiv(b.biorhythm(0), 0x14):
        if b.get_swat_miss_distance() <= 0x32 and not caught:
            b.set_head_tracking(1, tgt, 0, 0x9C4, 0)
            b.new_state(ST_SWATTING)
            return
        b.set_plan_step_status(4)
        return
    if b.f4B78 > 1 and crand(rng, 100) < 0x19:
        b.look_at_random_point()
    t = b.f494C
    if b.get_adj_value(1) == 0:
        if t == 1:
            b.push_cat_action(0x16)
        elif 2 <= t <= 6:
            shl30 = b.vm.env.shl_30
            if b.f4950 == 1:
                a6 = 0x125 if shl30 else 0xD2
            else:
                a6 = 0x124 if crand(rng, 100) >= 0x32 else 0x255
            if b.f4950 == 1:
                a7 = 0x128 if shl30 else 0xD2
            else:
                a7 = 0x127 if crand(rng, 100) >= 0x32 else 0x256
            b.push_cat_action(a7 if b.f4944 else a6)
        elif t in (7, 8):
            b.push_cat_action(0x3F)
    elif 0 < t <= 8:
        b.push_dog_action(0x368 + int(b.f4944 != 0))
    b.pop_script()


def state_bounce_to_rotation(b, enter, exit_):
    """StateBounceToRotation::Execute 0x00498650 (state 0x17): a hop that turns the pet to +0x3CD4.
    Enter: setFudgerRate(0, 2000) setFudgerTarget(0, +0x3CD4); hop UAction +0x4B34:
    g_ShlGlobals+0x30 and (GetIsAdult (vslot 0x468) or crand(100) >= 50) -> 0x45, else 0x46 (no
    draw without shl+0x30 or when adult); PushUAction(+0x4B34).  Exit: Fudger +0x1E0 Reset.  Tick
    (also on enter): PopScript; not popped and script end: +0x31F8 == +0x3CD4 -> step status 3,
    else 4: a hop aims for 7, 10 or 15 frames, too few for some turns [ORIG-BUG OB-321]"""
    if enter:
        b.vm.push_script_elements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, b.f3CD4, END)
        if b.vm.env.shl_30 and (b.get_is_adult() or crand(b.rng, 100) >= 0x32):   # vslot 0x468 (0x004986B5)
            b.f4B34 = 0x45
        else:
            b.f4B34 = 0x46
        b.push_uaction(b.f4B34)
    if exit_:
        b.ev('fudger.reset', 0x1E0)
        return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    b.set_plan_step_status(3 if b.vm.nbs['rot'] == b.f3CD4 else 4)      # +0x31F8


STATES = {ST_BOUNCE_DOCK: state_bounce_dock, ST_CAT_STALKING: state_cat_stalking,
          ST_SNAG_POUNCING: state_snag_pouncing, ST_SNAG_HANGING: state_snag_hanging,
          ST_PRE_STALKING: state_pre_stalking, ST_POUNCING: state_pouncing,
          ST_PICK_UP_SPRITE: state_pick_up_sprite, ST_THROW_SPRITE: state_throw_sprite,
          ST_SKIDOR_JUMP_DOCK: state_skidor_jump_dock, ST_DROP_SPRITE: state_drop_sprite,
          ST_SWATTING: state_swatting, ST_MAY_END_SWATTING: state_may_end_swatting,
          ST_BLEND_DOCK: state_blend_dock, ST_LEAN_ON_LEDGE: state_lean_on_ledge,
          ST_BOUNCE_TO_ROTATION: state_bounce_to_rotation}


# --------------------------------------------------------------------------------------------
# Plans

def plan_affection_to_cursor(b, pt):
    """PlanAffectionToCursor::Execute 0x004F07C0 (plan 2; sp2 = the cursor, +0x58 rub count,
    +0x70/+0x74 the cursor location saved).  Steps: 0 walk to the cursor (+0x3D6C = 0x40), 0.2 save
    its location; 1 bounce-dock ball MapFromUBall(10) to it (rotation clamped to +-0x40), 1.1 cursor
    moved -> step 5, 1.3 retry until 10 step-ticks/14 then fail; 2 rub UAction 0x180 (third time ->
    step 3), 2.1 cursor moved -> ResetStack + step 5, 2.2 again (always before 10, then 50 %);
    3 UAction 0x1DF (purr) or step 4 without g_ShlGlobals+0x30; 4 reward + success; 5 UAction 0x181
    (or step 4), 5.2 -> step 4.  Phase 1 for over 30 ticks/14 fails."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
    s = pt.step
    if s == 0:
        pt.sp2 = b.cursor_sprite
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p2)
    elif s == 2:
        pt.f70, pt.f74 = b.get_sprite_location1(pt.sp2)
    elif s == 4:
        pt.goto = 0
        b.look_forward()
        b.eye_track_sprite1(pt.sp2)
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(10)
        r = b.get_sprite_rotation1(b.sprite)
        b.f3C88 = max(-0x40, min(0x40, r))
        b.bounce_dock_to_sprite2(pt.sp2, -1)
    elif s == 5:
        if b.get_sprite_location1(pt.sp2) != (pt.f70, pt.f74):
            b.gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 7:
        if pt.step_ticks14 > 10:
            b.gm.plan_failure()
            return
        b.gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        pt.f58 += 1
        if pt.f58 > 2:
            b.gm.setup_go_to_step(pt, 0xC)
            return
        b.look_forward()
        b.eye_track_sprite1(pt.sp2)
        b.play_uaction4(0x180, 0, pt.sp2, pt.sp2, True)
    elif s == 9:
        if b.get_sprite_location1(pt.sp2) != (pt.f70, pt.f74):
            b.reset_stack(0, 5)
            b.gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 10:
        if pt.step_ticks14 < 10 or crand(b.rng, 100) < 0x32:
            b.gm.setup_go_to_step(pt, 8)
            return
    elif s == 12:
        if b.vm.env.shl_30 == 0:
            b.gm.setup_go_to_step(pt, 0x10)
            return
        b.play_uaction4(0x1DF, 0, pt.sp2, pt.sp2, True)
    elif s == 16:
        _reward_and_succeed(b)
        return
    elif s == 20:
        if b.vm.env.shl_30 == 0:
            b.gm.setup_go_to_step(pt, 0x10)
            return
        b.play_uaction4(0x181, 0, pt.sp2, pt.sp2, True)
    elif s == 22:
        b.gm.setup_go_to_step(pt, 0x10)
        return
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 1 and pt.ticks14 > 0x1E:
        b.gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_mark_territory(b, pt):
    """PlanMarkTerritory::Execute 0x004FCCC0 (plan 0x34; +0x78/+0x7C the spot, +0x64 the sniff
    time).  Start: the strongest other pet's marking (GetStrongestTerritoryMarking), else a random
    spot 100 from the screen edges (rand2 x, then y; the screen centre when it is under 200 wide /
    high; the spot is not offset by the screen's left / top).  Step 0: walk there (walk mode 4, not
    social, 25 %: a gait-start UAction), LookForward.  Step 1: total ticks reset, +0x64 = rand2(1,
    10), walk to the spot again with +0x3D7C = -1 (never "arrives": circles / sniffs) until
    ticks/14 >= +0x64 -> step 2.  Step 2: SetTerritoryMarking(own location, 100), UAction 0x1A1
    (social, sprites passed).  Step 3: reward + success."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        spot = b.get_strongest_territory_marking()
        if spot is not None:
            pt.f78, pt.f7C = spot
        else:
            L, T, R, B = b.screen()
            if R - L >= 0xC8 and B - T >= 0xC8:
                pt.f78 = GM.rand2(b, 0x64, (R - L) - 0x64)
                pt.f7C = GM.rand2(b, 0x64, (B - T) - 0x64)
            else:
                pt.f78 = cdiv(R - L, 2) + L
                pt.f7C = cdiv(B - T, 2) + T
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        r = crand(b.rng, 100)
        b.f3D88 = 4
        b.f3D75 = 0
        b.f3D74 = int(r < 0x19)
        b.look_forward()
        b.locomote_to_point2(pt.f78, pt.f7C)
    elif s == 4:
        pt.ticks = 0
        pt.f64 = GM.rand2(b, 1, 10)
        b.reset_locomote_variables0()
        b.f3D88 = 4
        b.f3D75 = 0
        b.f3D7C = -1
        b.locomote_to_point2(pt.f78, pt.f7C)
    elif s == 5:
        if pt.ticks14 >= pt.f64:
            b.gm.setup_go_to_step(pt, 8)
            return
    elif s == 8:
        b.set_territory_marking(b.get_sprite_location1(b.sprite), 0x64)
        b.play_uaction4(0x1A1, 1, pt.sp1, pt.sp2, True)
    elif s == 12:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_snag_hang_from_sprite(b, pt):
    """PlanSnagHangFromSprite::Execute 0x00505F50 (plan 0x54, sp1 the sprite to hang from).
    Step 0: walk (arrival 2 x +0x3E08; dog: angle 0x20; 50 %: gait-start UAction); 0.1 / 1.1: not
    held by the cursor -> fail.  Step 1: dog -> step 2; cat: CatStalkSprite1.  Step 2: (+0x4C = 0)
    SnagPounceOnSprite1.  Step 3: reward + success.  Phase 1 with sp1 in a container fails."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08 * 2
        if b.get_adj_value(1) == 1:
            b.f3D6C = 0x20
        b.f3D74 = int(crand(b.rng, 100) < 0x32)
        b.locomote_to_sprite1(pt.p1)
    elif s in (1, 5):
        if not b.is_sprite_being_held_by_cursor1(pt.sp1):
            b.gm.plan_failure()
            return
    elif s == 4:
        if b.get_adj_value(1) == 1:
            b.gm.setup_go_to_step(pt, 8)
            return
        b.cat_stalk_sprite1(pt.sp1)
    elif s == 8:
        pt.goto = 0
        b.snag_pounce_on_sprite1(pt.sp1)
    elif s == 12:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and b.is_sprite_in_container1(pt.sp1):
        b.gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_want_attention(b, pt):
    """PlanWantAttention::Execute 0x0050A780 (plan 0x6C, dogs; sp1 = the cursor, +0x58 count).
    Step 0: walk to the cursor (+0x3D6C = 0x40).  Step 1: (+0x4C = 0) LookAtUser,
    ResetDockingVariables0, own ball MapFromUBall(0x11), +0x3C88 = -0x40 when the heading is in
    [-0x80, 0] else 0x40, BounceDockToSprite2(sp1, -1); 1.3 -> step 2.  Step 2: third time -> step 3,
    else LookForward + UAction 0x0C9 (sprites sp1), 2.1: the cursor farther than +0x3E08 ->
    ResetStack + step 0; 2.2: again (before 10 step-ticks/14 always, then 50 %).  Step 3: reward +
    success."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
    s = pt.step
    if s == 0:
        pt.sp1 = b.cursor_sprite
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        pt.goto = 0
        b.look_at_user()
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(0x11)
        r = b.get_sprite_rotation1(b.sprite)
        b.f3C88 = -0x40 if -0x80 <= r <= 0 else 0x40
        b.bounce_dock_to_sprite2(pt.sp1, -1)
    elif s == 7:
        b.gm.setup_go_to_step(pt, 8)
        return
    elif s == 8:
        pt.f58 += 1
        if pt.f58 > 2:
            b.gm.setup_go_to_step(pt, 0xC)
            return
        b.look_forward()
        b.play_uaction4(0xC9, 0, pt.sp1, pt.sp1, True)
    elif s == 9:
        if b.get_distance_to_sprite1(pt.sp1) > b.f3E08:
            b.reset_stack(0, 5)
            b.gm.setup_go_to_step(pt, 0)
            return
    elif s == 10:
        if pt.step_ticks14 < 10 or crand(b.rng, 100) < 0x32:
            b.gm.setup_go_to_step(pt, 8)
            return
    elif s == 12:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_stalk_attack_sprite(b, pt):
    """PlanStalkAttackSprite::Execute 0x00507F20 (plan 0x5D, cats; sp1 the prey; byte table
    0x00508690, dword table 0x00508638).  Status 0: ResetStack(0, 5), status 1; already holding sp1
    (AmIAttachedToSprite1) in the mouth (+0x3310 == MapFromUBall(3)) -> step 11.
    0.0 ResetLocomoteVariables0; 50 % -> step 2; else run to the corner away from sp1
    (TargetACornerToAvoidSprite, +0x3DDC = sp1, facing window -0x60..0x60, 50 % gait start),
    PushUAction(0x61) and on into 0.1: 0.1 within 3 x +0x3E08 of sp1 -> step 2; sp1 in a container
    -> fail.  1.0 PreStalkSprite1.  2.0 CatStalkSprite1 + PushUAction(0x61).  3.0 goto 8 (+0x4C),
    ResetDockingVariables0, PounceOnSprite1.  3.3 (missed) biorhythm 0 > 50 and 75 % -> step 2,
    else fail.  4.0 (caught) the goal is Eat and 80 % -> step 6; 80 % and g_ShlGlobals+0x30 ->
    UAction 0x99 (sprites sp1, sp2); else a mouse -> step 9, else step 5.  4.2 a mouse -> step 9.
    5.0 UAction PickFrom3(0x9A, 0x9E, 0x9D) (0x260 without shl+0x30).  6.0 reward + success.
    9.0 (mouse) MapTraitToRange(1, 90, 60) percent: 50 % step 14 / step 10; else UAction 0x9E.
    9.2 75 % -> step 6.  10.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(3), PickUpSprite4(sp1,
    0x5A, NULL, 0).  10.2 sp1's +0x3D98 = this pet.  11.0 ResetLocomoteVariables0, +0x3D78 = 1,
    +0x3D74 = 25 %, walk to a random screen point (rand2 y, then x).  11.2 25 % -> step 13.
    12.0 WaitAndWatchSprite3(cursor, 1, 0).  12.2 50 %: 50 % step 6 / step 11.  13.0
    ResetPickUpVariables0, +0x3CC8 = MapFromUBall(0x14), PickUpSprite4(sp1, 0x5C, NULL, 0).  14.0
    ThrowSprite1(0x51).  14.2 -> step 6.  Tail: phase 1: sp1 in a container -> fail; steps 4.x / 5.x
    not holding sp1 -> fail; phase 2 -> status 5 + UpdatePlan; phase 3 -> fail."""
    rng = b.rng
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        b.reset_stack(0, 5)
        pt.status = 1
        if b.am_i_attached_to_sprite1(pt.sp1) and b.f3310 == b.map_from_uball(3):
            gm.setup_go_to_step(pt, 0x2C)
            return
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        if crand(rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 8)
            return
        x, y = b.target_a_corner_to_avoid_sprite(pt.sp1)
        b.f3DE8 = pt.sp1                                   # XTSmartPtr +0x3DDC
        b.f3D64 = -0x60
        b.f3D68 = 0x60
        b.f3D74 = int(crand(rng, 100) < 0x32)
        b.locomote_to_point2(x, y)
        b.push_uaction(0x61)
        s = 1                                              # falls into 0.1
    if s == 1:
        if b.get_distance_to_sprite1(pt.sp1) < 3 * b.f3E08:
            gm.setup_go_to_step(pt, 8)
            return
        if b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
    elif s == 4:
        b.pre_stalk_sprite1(pt.sp1)
    elif s == 8:
        b.cat_stalk_sprite1(pt.sp1)
        b.push_uaction(0x61)
    elif s == 0xC:
        pt.goto = 8
        b.reset_docking_variables0()
        b.pounce_on_sprite1(pt.sp1)
    elif s == 0xF:
        if b.get_pet_biorhythm2(0) > 0x32 and crand(rng, 100) < 0x4B:
            gm.setup_go_to_step(pt, 8)
            return
        gm.plan_failure()
        return
    elif s == 0x10:
        if gm.active_goal_token().goal == GOAL_EAT and crand(rng, 100) < 0x50:
            gm.setup_go_to_step(pt, 0x18)
            return
        if crand(rng, 100) >= 0x14 and b.vm.env.shl_30:
            b.play_uaction4(0x99, 0, pt.sp1, pt.sp2, True)
        elif b.is_this_a_mouse(pt.sp1):
            gm.setup_go_to_step(pt, 0x24)
            return
        else:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0x12:
        if b.is_this_a_mouse(pt.sp1):
            gm.setup_go_to_step(pt, 0x24)
            return
    elif s == 0x14:
        if b.vm.env.shl_30 == 0:
            b.play_uaction4(0x260, 0, pt.sp1, pt.sp2, True)
        else:
            import locomote
            b.play_uaction4(locomote.pick_from3(b, 0x9A, 0x9E, 0x9D), 0, pt.sp1, pt.sp2, True)
    elif s == 0x18:
        _reward_and_succeed(b)
        return
    elif s == 0x24:
        t = b.map_trait_to_range(1, 0x5A, 0x3C)
        if crand(rng, 100) < t:
            gm.setup_go_to_step(pt, 0x38 if crand(rng, 100) < 0x32 else 0x28)
            return
        b.play_uaction4(0x9E, 0, pt.sp1, pt.sp2, True)
    elif s == 0x26:
        if crand(rng, 100) < 0x4B:
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 0x28:
        b.reset_pick_up_variables0()
        b.f3CC8 = b.map_from_uball(3)
        b.pick_up_sprite4(pt.sp1, 0x5A, None, 0)
    elif s == 0x2A:
        b.ev('sprite.field', pt.sp1, 0x3D98, 'pet')        # a mouse's captor (tools/mice.py +0x3DA4)
        if isinstance(pt.sp1, dict) and pt.sp1.get('mouse_obj') is not None:
            pt.sp1['mouse_obj'].grabber = b.sprite
    elif s == 0x2C:
        b.reset_locomote_variables0()
        b.f3D78 = 1
        b.f3D74 = int(crand(rng, 100) < 0x19)
        L, T, R, B = b.screen()
        y = GM.rand2(b, T, B)
        x = GM.rand2(b, L, R)
        b.locomote_to_point2(x, y)
    elif s == 0x2E:
        if crand(rng, 100) < 0x19:
            gm.setup_go_to_step(pt, 0x34)
            return
    elif s == 0x30:
        b.wait_and_watch_sprite3(b.cursor_sprite, 1, 0)
    elif s == 0x32:
        if crand(rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0x18 if crand(rng, 100) < 0x32 else 0x2C)
            return
    elif s == 0x34:
        b.reset_pick_up_variables0()
        b.f3CC8 = b.map_from_uball(0x14)
        b.pick_up_sprite4(pt.sp1, 0x5C, None, 0)
    elif s == 0x38:
        b.throw_sprite1(0x51)
    elif s == 0x3A:
        gm.setup_go_to_step(pt, 0x18)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
        if 0x10 <= pt.step < 0x18 and not b.am_i_attached_to_sprite1(pt.sp1):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def _fetch_reward_chance(b, pt):
    """PlanPlayFetch's `+0x3C > 15 and percent MapTraitToRange(2, 3, 8)` (one draw past the tick
    test)."""
    if pt.ticks14 > 0xF:
        t = b.map_trait_to_range(2, 3, 8)
        return crand(b.rng, 100) < t
    return False


def _fetch_beg_ua(b):
    """0x1D2 adult / 0x1D3 young (GetIsAdult, neg/sbb), 0x25A without g_ShlGlobals+0x30."""
    if b.vm.env.shl_30 == 0:
        return 0x25A
    return 0x1D2 if b.get_is_adult() else 0x1D3


def plan_play_fetch(b, pt):
    """PlanPlayFetch::Execute 0x00500A40 (plan 0x42; sp1 the toy, sp2 the thrower: the cursor or a
    pet; byte table 0x00501C3C, dword table 0x00501B84, steps 0..20).  Status 0: status 1; sp1 NULL
    or adj 8 == 100 -> fail; +0x6D = 20 % [draw] and a dog (adj 1 read only after a pass);
    LookAtSprite1(sp1); sp1 not held by sp2 (IsSpriteBeingHeldBySprite2) -> step 3.
     0.0 holding sp1 -> step 5; else walk to sp1 (ResetLocomoteVariables0, +0x3D60 = 2 x +0x3E08)
         + PushUAction(0x5D).  0.1 / 2.1 sp1 not held by sp2 -> ResetStack(1, 5), step 3.
     1.0 goto 0, LookAtSprite1, PlayUAction4(beg 0x1D2 / 0x1D3 / 0x25A, 1).  1.1 locomotion target
         sp1 not reached -> step 0; not held -> ResetStack, step 3; a dog and sp1's speed > 100 ->
         ResetStack, step 2.  1.2 sp2 a pet -> its PushEvent(0x18); held -> ResetStack, step 1.
     2.0 PushDogAction(0x144).  2.2 / 4.3 ResetStack, step 0.
     3.0 holding sp1 -> step 5; sp1 adj 0x22 >= 50 and moving -> step 14; else walk to sp1
         (+0x3D77 = 1, +0x3D7C = -1, CanIPounce -> +0x3D88 = 2: the catch walk).  3.1 +0x3D90 set
         (a catch UAction) -> step 4; held by sp2 -> ResetStack, step 0; held by a pet / mouse or
         the cursor -> ResetStack, step 5; speed < 5 -> +0x3D88 = 0, +0x3D7C = 5.  3.2 step 12
         (step 19 if not CanIPounce).
     4.0 goto 0, ResetDockingVariables0, SkidorJumpDockToSprite2(sp1, +0x3D90).  4.1 / 16.1 held
         by sp2 -> step 0.  4.2 reward chance -> reward + success.
     5.0 walk to sp2 (+0x3D60 = +0x3E08, +0x3D78 = 1, +0x3D6C = 0x40) + PushUAction(0x5D).
         5.2 not holding sp1 -> +0x58 = 0, ResetStack, step 7; +0x6D and 50 % -> step 8.
     6.0 not holding -> step 7; sp2 the cursor -> DropSprite2(0x4E, NULL), else
         ThrowSprite1(0x50).  6.2 reward chance -> reward + success; +0x6D -> remember both
         locations (+0x80, +0x88), step 8; else +0x58 = 0.
     7.0 remember sp1's location (+0x70); g_ShlGlobals+0x30 and 20 % -> PlayUAction4(0x1DF, 0);
         else PlayUAction4(PickFrom2(beg, 3), 1).  7.1 held by sp2 -> ResetStack, step 0; sp1
         moved more than +0x3E08: no holder -> step 3; a pet holder whose plan is not 0x42 (or a
         holder not a pet) -> fail.  7.2 sp2 a pet -> PushEvent(0x18); ++(+0x58) < 2 -> step 7;
         percent MapTraitToRange(2, 25, 75) -> step 18, else step 7.
     8.0 PlayDogAction4(0x149, 1, sp1, sp2).  8.1 held by sp2, or (not holding and sp1 moved) ->
         ResetStack, step 0; sp2 moved and nearer than 200 -> (not holding: ResetStack, step 9;
         holding: step 10); else 5 % -> step 18.
     9.0 / 20.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x4C, NULL, 0).  9.3 / 12.3 / 19.3 / 13.3
         step 0.  13.2 / 20.2 step 5.
    10.0 run to the corner away from sp2 (TargetACornerToAvoidSprite, +0x3D76 = 1, +0x3DDC = sp2).
    11.0 WaitAndWatchSprite3(sp2, 1, 1).  11.1 sp2 nearer than 2 x +0x3E08 -> 50 %: step 10 /
         straight to 11.2.  11.2 +0x6D = 0, step 5.
    12.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1).  13.0 ResetPickUpVariables0,
         PickUpSprite4(sp1, 0x5A, NULL, 0).  13.1 not holding -> step 0.
    14.0 walk under the flying toy: x = rand2 over the screen less 2 x +0x3E08 each side (the
         middle when too narrow), y = sp1's y + +0x3E08, +0x3D76 = 1, +0x3D75 = 0; plan unchanged
         -> LookAtSprite1(sp1).  14.1 sp1 stopped -> step 3.
    15.0 WaitAndWatchSprite3(sp1, 0x1E, 0).  15.1 sp1 stopped -> ResetStack, step 3; a dog right
         below it (dy < 2 x +0x3E08, |dx| < +0x3E08) in pose MapFromUNeutral(0xB) -> ResetStack,
         step 16; dy in 25..2 x +0x3E08 -> held by sp2: ResetStack, step 0; else step 14.
         15.2 step 15.
    16.0 goto 0, ResetDockingVariables0, +0x3CCC = GetAndrewFuturePoint(7, log 0, log 1),
         SkidorJumpDockToSprite2(sp1, 0x39).  16.2 reward chance -> reward + success, else step 5.
         16.3 step 17.
    17.0 WaitAndWatchSprite3(sp1, 1, 0).  17.2 step 14.  18.0 reward + success.
    19.0 ResetDockingVariables0, +0x3C74 = 0x4A, BounceDockToSprite2(sp1, -1).
    Tail: phase 1: sp1 in a container -> fail; phase 2 -> status 5 + UpdatePlan; 3 -> fail."""
    import locomote
    rng = b.rng
    before = pt.plan
    gm = b.gm
    sp1, sp2 = pt.sp1, pt.sp2

    def held():
        return b.is_sprite_being_held_by_sprite2(sp1, sp2)

    def go(step, reset=False):
        if reset:
            b.reset_stack(1, 5)
        gm.setup_go_to_step(pt, step)

    if pt.status == 0:
        pt.status = 1
        if sp1 is None:
            gm.plan_failure()
            return
        if b.get_adj_value_of(sp1, 8) == 0x64:
            gm.plan_failure()
            return
        pt.f6D = int(crand(rng, 100) < 0x14 and b.get_adj_value(1) == 1)
        b.look_at_sprite1(sp1)
        if not held():
            go(0xC)
            return
    s = pt.step
    if s == 0:
        if b.am_i_attached_to_sprite1(sp1):
            go(0x14)
            return
        b.reset_locomote_variables0()
        b.f3D60 = 2 * b.f3E08
        b.locomote_to_sprite1(pt.p1)
        b.push_uaction(0x5D)
    elif s in (1, 9):
        if not held():
            go(0xC, True)
            return
    elif s == 4:
        pt.goto = 0
        b.look_at_sprite1(sp1)
        b.play_uaction4(_fetch_beg_ua(b), 1, sp1, sp2, True)
    elif s == 5:
        if b.is_locomotion_target_reached(sp1) != 1:
            go(0)
            return
        if not held():
            go(0xC, True)
            return
        if held() and b.get_adj_value(1) == 1 and b.get_sprite_speed1(sp1) > 0x64:
            go(8, True)
            return
    elif s == 6:
        if b.is_this_a_pet(sp2):
            b.push_event_to(sp2, 0x18, EMPTY, b.sprite)
        if held():
            go(4, True)
            return
    elif s == 8:
        b.push_dog_action(0x144)
    elif s in (0xA, 0x13):
        go(0, True)
        return
    elif s == 0xC:
        if b.am_i_attached_to_sprite1(sp1):
            go(0x14)
            return
        if b.get_adj_value_of(sp1, 0x22) >= 0x32 and b.get_sprite_speed1(sp1) > 0:
            go(0x38)
            return
        b.reset_locomote_variables0()
        b.f3D77 = 1
        b.f3D7C = -1
        if b.can_i_pounce():
            b.f3D88 = 2
        b.locomote_to_sprite1(pt.p1)
    elif s == 0xD:
        if b.f3D90 != -1:
            go(0x10)
            return
        if held():
            go(0, True)
            return
        if b.is_sprite_being_held_by_a_pet_or_mouse1(sp1) or b.is_sprite_being_held_by_cursor1(sp1):
            go(0x14, True)
            return
        if b.get_sprite_speed1(sp1) < 5:
            b.f3D88 = 0
            b.f3D7C = 5
    elif s == 0xE:
        go(0x30 if b.can_i_pounce() else 0x4C)
        return
    elif s == 0x10:
        pt.goto = 0
        b.reset_docking_variables0()
        b.skidor_jump_dock_to_sprite2(sp1, b.f3D90)
    elif s in (0x11, 0x41):
        if held():
            go(0)
            return
    elif s == 0x12:
        if _fetch_reward_chance(b, pt):
            _reward_and_succeed(b)
            return
    elif s == 0x14:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08
        b.f3D78 = 1
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p2)
        b.push_uaction(0x5D)
    elif s == 0x16:
        if not b.am_i_attached_to_sprite1(sp1):
            pt.f58 = 0
            go(0x1C, True)
            return
        if pt.f6D and crand(rng, 100) < 0x32:
            go(0x20)
            return
    elif s == 0x18:
        if not b.am_i_attached_to_sprite1(sp1):
            go(0x1C)
            return
        if sp2 is b.cursor_sprite:
            b.drop_sprite2(0x4E, EMPTY)
        else:
            b.throw_sprite1(0x50)
    elif s == 0x1A:
        if _fetch_reward_chance(b, pt):
            _reward_and_succeed(b)
            return
        if pt.f6D:
            pt.f80, pt.f84 = b.get_sprite_location1(sp1)
            pt.f88, pt.f8C = b.get_sprite_location1(sp2)
            go(0x20)
            return
        pt.f58 = 0
    elif s == 0x1C:
        pt.f70, pt.f74 = b.get_sprite_location1(sp1)
        if b.vm.env.shl_30 and crand(rng, 100) < 0x14:
            b.play_uaction4(0x1DF, 0, sp1, sp2, True)
        else:
            ua = _fetch_beg_ua(b)
            b.play_uaction4(locomote.pick_from2(b, ua, 3), 1, sp1, sp2, True)
    elif s == 0x1D:
        if held():
            go(0, True)
            return
        x, y = b.get_sprite_location1(sp1)
        if round_dist(pt.f70 - x, pt.f74 - y) > b.f3E08:
            h = b.get_sprite_holding_sprite1(sp1)
            if h is None:
                go(0xC)
                return
            if not b.is_this_a_pet(h):
                gm.plan_failure()
                return
            # GetGoalInfo5(h, ...) 0x0052F310: h's active goal's plan (its GoalManager's vslot 0xC, +0x44)
            tok = b.get_active_goal_of(h)
            plan = tok.pt.plan if tok is not None else None
            if plan != PLAN_PLAY_FETCH:
                gm.plan_failure()
                return
    elif s == 0x1E:
        if b.is_this_a_pet(sp2):
            b.push_event_to(sp2, 0x18, EMPTY, b.sprite)
        pt.f58 += 1
        if pt.f58 < 2:
            go(0x1C)
            return
        t = b.map_trait_to_range(2, 0x19, 0x4B)
        go(0x48 if crand(rng, 100) < t else 0x1C)
        return
    elif s == 0x20:
        b.play_dog_action4_full(0x149, 1, sp1, sp2)
    elif s == 0x21:
        if held():
            go(0, True)
            return
        if not b.am_i_attached_to_sprite1(sp1):
            if tuple(b.get_sprite_location1(sp1)) != (pt.f80, pt.f84):
                go(0, True)
                return
        if (tuple(b.get_sprite_location1(sp2)) != (pt.f88, pt.f8C)
                and b.get_distance_to_sprite1(sp2) < 0xC8):
            if not b.am_i_attached_to_sprite1(sp1):
                go(0x24, True)
            else:
                go(0x28)
            return
        if crand(rng, 100) < 5:
            go(0x48)
            return
    elif s in (0x24, 0x50):
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(sp1, 0x4C, None, 0)
    elif s in (0x27, 0x33, 0x37, 0x4F):
        go(0)
        return
    elif s == 0x28:
        b.reset_locomote_variables0()
        x, y = b.target_a_corner_to_avoid_sprite(sp2)
        b.f3D76 = 1
        b.f3DE8 = sp2                                      # XTSmartPtr +0x3DDC
        b.locomote_to_point2(x, y)
    elif s == 0x2C:
        b.wait_and_watch_sprite3(sp2, 1, 1)
    elif s == 0x2D:
        if b.get_distance_to_sprite1(sp2) < 2 * b.f3E08:
            go(0x28 if crand(rng, 100) < 0x32 else 0x2E)
            return
    elif s == 0x2E:
        pt.f6D = 0
        go(0x14)
        return
    elif s == 0x30:
        pt.goto = 0
        b.reset_docking_variables0()
        b.pounce_on_sprite1(sp1)
    elif s == 0x34:
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(sp1, 0x5A, None, 0)
    elif s == 0x35:
        if not b.am_i_attached_to_sprite1(sp1):
            go(0)
            return
    elif s in (0x36, 0x52):
        go(0x14)
        return
    elif s == 0x38:
        b.reset_locomote_variables0()
        L, T, R, B = b.screen()
        m = 2 * b.f3E08
        lo, hi = L + m, R - m
        if lo > hi:
            hi = L + int((R - L) / 2)                       # cdq / sub / sar: toward zero
            lo = hi
        x = GM.rand2(b, lo, hi)
        y = b.get_sprite_location1(sp1)[1] + b.f3E08
        b.f3D76 = 1
        b.f3D75 = 0
        b.locomote_to_point2(x, y)
        if before != pt.plan:
            return
        b.look_at_sprite1(sp1)
    elif s == 0x39:
        if b.get_sprite_speed1(sp1) <= 0:
            go(0xC)
            return
    elif s == 0x3C:
        b.wait_and_watch_sprite3(sp1, 0x1E, 0)
    elif s == 0x3D:
        if b.get_sprite_speed1(sp1) <= 0:
            go(0xC, True)
            return
        mx, my = b.get_sprite_location1(b.sprite)
        tx, ty = b.get_sprite_location1(sp1)
        if (b.get_adj_value(1) == 1 and my - ty < 2 * b.f3E08 and abs(mx - tx) < b.f3E08
                and b.vm.start_pose == b.map_from_uneutral(0xB)):     # +0x302C
            go(0x40, True)
            return
        d = my - ty
        if d > 2 * b.f3E08 or d < 0x19:
            go(0x38)
            return
        if held():
            go(0, True)
            return
    elif s == 0x3E:
        go(0x3C)
        return
    elif s == 0x40:
        pt.goto = 0
        b.reset_docking_variables0()
        q1 = b.get_sprite_draw_point_log(sp1, 1)
        q0 = b.get_sprite_draw_point_log(sp1, 0)
        p = locomote.andrew_future_point(7, q0, q1)
        b.f3CCC = [p[0], p[1]]
        b.skidor_jump_dock_to_sprite2(sp1, 0x39)
    elif s == 0x42:
        if _fetch_reward_chance(b, pt):
            _reward_and_succeed(b)
            return
        go(0x14)
        return
    elif s == 0x43:
        go(0x44)
        return
    elif s == 0x44:
        b.wait_and_watch_sprite3(sp1, 1, 0)
    elif s == 0x46:
        go(0x38)
        return
    elif s == 0x48:
        _reward_and_succeed(b)
        return
    elif s == 0x4C:
        b.reset_docking_variables0()
        b.f3C74 = 0x4A
        b.bounce_dock_to_sprite2(sp1, -1)
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and b.is_sprite_in_container1(sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_swat_sprite(b, pt):
    """PlanSwatSprite::Execute 0x00509160 (plan 0x61; sp1 the sprite to knock about; jump table
    0x00509448, step fields 0..8).  cone = GetSwatCone(0) (0x1E: PetSprite 0x0054C3A0, no breed
    override).  Status 0: status 1, +0x6C = 0; sp1 in a container -> +0x50 = rand2(20, 30), cone =
    GetSwatCone(1); else +0x50 = rand2(10, 50 % [draw] ? 15 : 30).
     0.0 ResetLocomoteVariables0, +0x3D6C = cone, +0x3D60 = +0x3E08 / 2; the shelf is here and sp1
         in it -> sp1 less than 100 below the case's top: +0x3D60 = +0x3E08; +0x3D78 = +0x6C, +0x6C =
         0, +0x3D70 = 2, LocomoteToSprite1(sp1).
     1.0 goto 0, SwatSprite1(sp1).  1.1 sp1 out of its container and farther than +0x3E08 -> +0x6C
         = 1, step 0.  2.0 reward + success.
    Tail: phase 1: the plan's +0x3C > +0x50 -> reward + success; a mouse in a container -> fail;
    phase 2 -> status 5 + UpdatePlan; phase 3 -> fail."""
    rng = b.rng
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    cone = b.get_swat_cone(0)
    if pt.status == 0:
        pt.status = 1
        pt.f6C = 0
        if b.is_sprite_in_container1(sp1):
            pt.f50 = GM.rand2(b, 0x14, 0x1E)
            cone = b.get_swat_cone(1)
        else:
            hi = 0xF if crand(rng, 100) < 0x32 else 0x1E
            pt.f50 = GM.rand2(b, 0xA, hi)
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = cone
        b.f3D60 = int(b.f3E08 / 2)                      # cdq / sub / sar: toward zero
        if b.is_shelf_here() and b.is_sprite_in_shelf1(sp1):
            top = b.get_sprite_draw_rect1(b.g_case_ptr())[1]     # g_Case's rect top
            if b.get_sprite_location1(sp1)[1] - top < 0x64:
                b.f3D60 = b.f3E08
        b.f3D78 = pt.f6C
        pt.f6C = 0
        b.f3D70 = 2
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        pt.goto = 0
        b.swat_sprite1(sp1)
    elif s == 5:
        if not b.is_sprite_in_container1(sp1) and b.get_distance_to_sprite1(sp1) > b.f3E08:
            pt.f6C = 1
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 8:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if pt.ticks14 > pt.f50:
            _reward_and_succeed(b)
            return
        if b.is_this_a_mouse(sp1) and b.is_sprite_in_container1(sp1):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def _active_token_of(b, sp):
    """sp's GoalManager (+0x3D54) vslot 0xC GetActiveGoalToken, sp a pet.  This pet's own; another
    pet's when it runs a brain (its petsprite.PetSprite's .brain), else None (PORT)."""
    if sp is b.sprite:
        return b.gm.active_goal_token()
    pet = sp.get('pet') if isinstance(sp, dict) else None
    br = getattr(pet, 'brain', None)
    gm = getattr(br, 'gm', None)
    return gm.active_goal_token() if gm is not None else None


def plan_follow_sprite(b, pt):
    """PlanFollowSprite::Execute 0x004F7D10 (plan 0x1E; sp1 the sprite followed; a28 the arrival
    distance (-1 keeps the default), a2c the UAction to watch with, a30 == 1: tell sp1; dword
    table 0x004F7FE0, steps 0..6).  Status 0: status 1; a30 == 1 -> sp1->PushEvent(0x20,
    g_EmptySprite, this); +0x50 = rand2(10, 20).
     0.0 ResetLocomoteVariables0, +0x3D6C = 0x20, a28 != -1 -> +0x3D60 = a28; a2c == 0x1CF ->
         +0x3D84 = 0x19 (pet sound), +0x3D74 = 0; else +0x3D74 = (plan ticks/14 == 0 and 50 %
         [draw]); LocomoteToSprite1(sp1).
     1.0 goto 0, WaitAndWatchSprite3(sp1, a2c, 1).  1.1 IsLocomotionTargetReached(sp1) != 1 ->
         step 0.  1.2 sp1 a pet whose active plan is this one at the same step -> reward +
         success; else step ticks/14 > 5 -> reward + success, else step 1.
    Tail: phase 1: sp1 in a container and not rooted -> fail; ticks/14 >= +0x50 -> reward +
    success; phase 2 -> status 5 + UpdatePlan; phase 3 -> fail."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a30 == 1:
            b.push_event_to(pt.sp1, 0x20, EMPTY, b.sprite)
        pt.f50 = GM.rand2(b, 0xA, 0x14)
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        if pt.a28 != -1:
            b.f3D60 = pt.a28
        if pt.a2c == 0x1CF:
            b.f3D84 = 0x19
            b.f3D74 = 0
        else:
            b.f3D74 = int(pt.ticks14 == 0 and crand(b.rng, 100) < 0x32)
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        pt.goto = 0
        b.wait_and_watch_sprite3(pt.sp1, pt.a2c, 1)
    elif s == 5:
        if b.is_locomotion_target_reached(pt.sp1) != 1:
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 6:
        if b.is_this_a_pet(pt.sp1):
            tok = _active_token_of(b, pt.sp1)
            if (tok is not None and tok.pt.plan == pt.plan
                    and GM.c_div(tok.pt.step, 4) + 1 == GM.c_div(pt.step, 4) + 1):
                _reward_and_succeed(b)
                return
        if pt.step_ticks14 > 5:
            _reward_and_succeed(b)
            return
        gm.setup_go_to_step(pt, 4)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(pt.sp1) and not _rooted(pt.sp1):
            gm.plan_failure()
            return
        if pt.ticks14 >= pt.f50:
            _reward_and_succeed(b)
            return
    _plan_tail(b, pt, before)


def _forget_gift(b, pt):
    """PlanPickUpSprite 3.0 / 5.0 (0x0050037C / 0x0050053D): a2c == 1 and sp1 a CharacterSprite
    (vslot 0xC GetIsChrz) -> a2c = 0.  Still 1: the active goal's sp1, if it is the plan's sp1,
    and then the plan's sp1 become g_EmptySprite (the pet takes the sprite and forgets it); else
    +0x4C = 0."""
    if pt.a2c == 1:
        if b.is_this_a_pet(pt.sp1) or b.is_this_a_mouse(pt.sp1):
            pt.a2c = 0
    if pt.a2c != 1:
        pt.goto = 0
        return
    g = b.gm.active_goal_token()
    if pt.sp1 is g.sp1 and g.sp1 is not EMPTY:
        g.sp1 = EMPTY
    if pt.sp1 is not EMPTY:
        pt.sp1 = EMPTY


def plan_pick_up_sprite(b, pt):
    """PlanPickUpSprite::Execute 0x004FFEC0 (plan 0x41; sp1 the sprite, a28 the hold stack
    (+0x3CC4), a2c == 1: forget it once held; byte table 0x005009C8, dword table 0x0050096C, step
    fields 0..0x30).  Status 0: status 1, +0x6C = 0.
     0.0 sp1 g_EmptySprite -> fail.  sp1 on a ledge (+0x367C): a cat, or a dog younger than
         GetJuvenileAge (GetPetBiorhythm2(self, 8)) -> fail; plan ledge (+0xC0) = it; its
         +0x28 (the Ledge ctor's first bool) set -> step 9.  Holding sp1 at MapFromUBall(3) ->
         step 7; at MapFromUBall(0x14) -> step 5.  DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3D74 = crand(100) < 10;
         asleep -> +0x3D84 = 0; a2c == 0 -> +0x3D88 = 1; +0x3DA8 = 1; not CanISnagHang and sp1
         held by someone -> +0x3D6C = 0x20; +0x6C and IsShelfHere0 and sp1 / self on different
         sides of the shelf edge -> +0x3D78 = 1; +0x3D70 = 2; LocomoteToSprite1(sp1).
     0.1 +0x3D8C == 1 (blend align found) and sp1 not moving -> step 1.
     0.2 not CanISnagHang and sp1 held by another -> +0x58 = 0, step 6; sp1 speed > 5 -> step 4
         (CanIPounce) / 2; else step 2.
     1.0 goto 0, ResetDockingVariables0, +0x3C7C = 1, BlendDockToSprite1(sp1).  1.2 -> step 7.
         1.3 -> step 0.
     2.0 goto 0, ResetDockingVariables0, +0x3C74 = 0x4A, BounceDockToSprite2(sp1, -1).  2.3 +0x6C =
         1, step 0.
     3.0 sp1 g_EmptySprite -> fail; ResetPickUpVariables0, +0x3CC4 = a28, the a2c rule
         (_forget_gift), PickUpSprite4(sp1, 0x4C, NULL, a2c != 0).  3.2 -> step 7.
     4.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1).  4.3 +0x6C = 1, step 0.
     5.0 as 3.0 without the empty test, UAction: a dog 0x5B when IsThisADogLieDownNeutral(+0x302C)
         else 0x5A; a cat 0x5A.  5.2 -> step 7.
     6.0 PlayUAction4(0x262, 0, sp1, sp2, 1).  6.1 sp1 held and within 2 * +0x3E08: +0x58++ >
         14 * MapTraitToRange(2, 8, 2) -> ResetStack(0, 5) + fail; not -> ResetStack(0, 5), step 0.
         6.2 -> step 6.
     7.0 reward + success.
     9.0 goto 0; p = sp1's location - (0x19, 0), y = GetHorizonAt(p) + 5; +0x4AF0 there;
         ResetLocomoteVariables0, +0x3D64 = 100, +0x3D68 = -100, +0x3DDC = sp1,
         LocomoteToSprite1(+0x4AF0).
     10.0 goto 0, ResetDockingVariables0, +0x3CB8 = MapFromUBall(6), +0x3C88 = 0x80,
         BounceDockToSprite2(+0x4AF0, -1).  10.3 step ticks/14 > 10 -> fail, else step 10.
     11.0 goto 0, LeanOnLedge2(plan ledge, sp1).  12.0 reward + success.
    Tail: phase 1 and sp1 non-NULL: held by this pet -> (step < 0x10 and step >= 0x18: never)
    reward + success; held elsewhere: sp1 in a container -> fail, held by someone and
    CanISnagHang (all but the Pig) -> fail; phases 2 / 3 standard."""
    import locomote
    before = pt.plan
    gm = b.gm
    rng = b.rng
    snag = b.can_i_snag_hang()          # vslot 0x3A0 (0x005304C0: true; a Pig's false)
    if pt.status == 0:
        pt.status = 1
        pt.f6C = 0
    s = pt.step
    sp1 = pt.sp1
    if s == 0:
        if sp1 is EMPTY:
            gm.plan_failure()
            return
        ledge = b.ledge_of(sp1)                 # +0x367C (goalledge)
        if ledge is not None:
            if b.get_adj_value(1) != 1:
                gm.plan_failure()
                return
            if b.get_pet_biorhythm2_of(b.sprite, 8) < locomote.JUVENILE_AGE:
                gm.plan_failure()
                return
            pt.ledge1 = ledge
            if getattr(ledge, 'f28', 0):
                gm.setup_go_to_step(pt, 0x24)
                return
        if b.am_i_attached_to_sprite1(sp1) and b.f3310 == b.map_from_uball(3):
            gm.setup_go_to_step(pt, 0x1C)
            return
        if b.am_i_attached_to_sprite1(sp1) and b.f3310 == b.map_from_uball(0x14):
            gm.setup_go_to_step(pt, 0x14)
            return
        b.detach_sprites(-1, 0x29A)
        b.reset_locomote_variables0()
        b.f3D74 = int(crand(rng, 100) < 10)
        if b._asleep():
            b.f3D84 = 0
        if pt.a2c == 0:
            b.f3D88 = 1
        b.f3DA8 = 1
        if not snag and b.get_sprite_holding_sprite1(sp1) is not None:
            b.f3D6C = 0x20
        if pt.f6C and b.is_shelf_here():
            if b.is_sprite_juxtaposed_with_shelf1(sp1, 1) != b.is_sprite_juxtaposed_with_shelf1(b.sprite, 1):
                b.f3D78 = 1
        b.f3D70 = 2
        b.locomote_to_sprite1(pt.p1)
    elif s == 1:
        if b.f3D8C == 1 and b.get_sprite_speed1(sp1) == 0:
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 2:
        if not snag:
            h = b.get_sprite_holding_sprite1(sp1)
            if h is not None and h is not b.sprite:
                pt.f58 = 0
                gm.setup_go_to_step(pt, 0x18)
                return
        if b.get_sprite_speed1(sp1) > 5:
            gm.setup_go_to_step(pt, 0x10 if b.can_i_pounce() else 8)
        else:
            gm.setup_go_to_step(pt, 8)
        return
    elif s == 4:
        pt.goto = 0
        b.reset_docking_variables0()
        b.f3C7C = 1
        b.blend_dock_to_sprite1(sp1)
    elif s in (6, 0xE, 0x16):                   # 1.2, 3.2, 5.2
        gm.setup_go_to_step(pt, 0x1C)
        return
    elif s in (7, 0xB, 0x13):                   # 1.3; 2.3 / 4.3 first set +0x6C
        if s != 7:
            pt.f6C = 1
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 8:
        pt.goto = 0
        b.reset_docking_variables0()
        b.f3C74 = 0x4A
        b.bounce_dock_to_sprite2(sp1, -1)
    elif s in (0xC, 0x14):
        if s == 0xC and sp1 is EMPTY:
            gm.plan_failure()
            return
        b.reset_pick_up_variables0()
        b.f3CC4 = pt.a28
        sp = sp1
        _forget_gift(b, pt)
        if s == 0x14 and b.get_adj_value(1) == 1:
            ua = 0x5B if b.is_this_a_dog_lie_down_neutral(b.vm.start_pose) else 0x5A   # +0x302C
        else:
            ua = 0x4C if s == 0xC else 0x5A
        b.pick_up_sprite4(sp, ua, None, pt.a2c != 0)
    elif s == 0x10:
        pt.goto = 0
        b.reset_docking_variables0()
        b.pounce_on_sprite1(sp1)
    elif s == 0x18:
        b.play_uaction4(0x262, 0, sp1, pt.sp2, True)
    elif s == 0x19:
        if (b.get_sprite_holding_sprite1(sp1) is not None
                and b.get_distance_to_sprite1(sp1) <= b.f3E08 * 2):
            pt.f58 += 1
            if pt.f58 > 14 * b.map_trait_to_range(2, 8, 2):
                b.reset_stack(0, 5)
                gm.plan_failure()
                return
        else:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 0x1A:
        gm.setup_go_to_step(pt, 0x18)
        return
    elif s in (0x1C, 0x30):
        _reward_and_succeed(b)
        return
    elif s == 0x24:
        pt.goto = 0
        x, y = b.get_sprite_location1(sp1)
        x -= 0x19
        y = b.area_horizon_at(x, y) + 5
        b.f4AF0.place(x, y)
        b.reset_locomote_variables0()
        b.f3D64 = 100
        b.f3D68 = -100
        b.f3DE8 = sp1                               # XTSmartPtr +0x3DDC
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 0x28:
        pt.goto = 0
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(6)
        b.f3C88 = 0x80
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 0x2B:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0x28)
        return
    elif s == 0x2C:
        pt.goto = 0
        b.lean_on_ledge2(pt.ledge1, sp1)
    if before != pt.plan:
        return
    sp1 = pt.sp1
    if GM.c_rem(pt.step, 4) == 1 and sp1 is not None:
        h = b.get_sprite_holding_sprite1(sp1)
        if h is b.sprite:
            if 0x10 > pt.step >= 0x18:              # 0x0050018E: never true (kept)
                _reward_and_succeed(b)
                return
        else:
            if b.is_sprite_in_container1(sp1):
                gm.plan_failure()
                return
            if h is not None and snag:
                gm.plan_failure()
                return
    _plan_tail(b, pt, before)


def plan_bring_sprite_to_sprite(b, pt):
    """PlanBringSpriteToSprite::Execute 0x004F1C70 (plan 6; sp1 the sprite carried, sp2 the one it
    is brought to, a28 == 0: may wait again; byte table 0x004F1EA4, dword table 0x004F1E88, step
    fields 0..0x10).  Status 0: status 1; already holding at MapFromUBall(3) (+0x3310) -> step 1.
     0.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A, NULL, 0).
     1.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp2).
     2.0 goto 4; not holding sp1 -> step 3, else DropSprite2(0x4E, NULL).
     3.0 WaitAndWatchSprite3(sp2, 1, 0).  3.2 75 % [draw] and a28 == 0 -> step 3.
     4.0 reward + success.
    Tail: phase 1 before step 2 and not holding sp1 -> fail; phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if b.f3310 == b.map_from_uball(3):
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(pt.sp1, 0x5A, None, 0)
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D60 = GM.c_div(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p2)
    elif s == 8:
        pt.goto = 4
        if not b.am_i_attached_to_sprite1(pt.sp1):
            gm.setup_go_to_step(pt, 0xC)
            return
        b.drop_sprite2(0x4E, None)
    elif s == 0xC:
        b.wait_and_watch_sprite3(pt.sp2, 1, 0)
    elif s == 0xE:
        if crand(b.rng, 100) < 0x4B and pt.a28 == 0:
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 0x10:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and pt.step < 8 and not b.am_i_attached_to_sprite1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_push_with_nose(b, pt):
    """PlanPushWithNose::Execute 0x00502120 (plan 0x46; sp1 the sprite pushed, sp2 the one it goes
    to; +0x58 pushes made; byte table 0x00502580, dword table 0x00502550, step fields 0..0x18).
    Status 0: status 1, +0x4BA4 = 0 (tries; the spin state's field); sp1 adj 8 == 100 -> fail.
     0.0 DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3DA8 = 1, +0x3D6C = 0x20,
         LocomoteToSprite1(sp1).
     1.0 goto 0, ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x4AF0 at sp1's location,
         +0x3CB8 = MapFromUBall(0x18), SetHeadTracking(1, sp1, 1, 0x9C4, 0),
         BounceDockToSprite2(+0x4AF0, -1).  1.2 +0x4BA4 = 0.  1.3 +0x4BA4 < 3 -> +0x4BA4++, step
         0; else step 6.
     2.0 +0x4B9A = 1, LookForward; farther than +0x3E08 -> step 6; else PlayUAction4(0x56, 0, sp1,
         sp2, 1), +0x58++.
     3.0 LookAtSprite1(sp1), WaitAndWatchSprite3(sp1, PickFrom2(0x1B, 2), 1).  3.1 sp1's speed
         (vslot 0x280) == 0.0 -> step 4; step ticks/14 >= 10 -> step 6.  3.2 -> step 3.
     4.0 +0x4B9A = 0; sp2 NULL or g_EmptySprite and +0x58 < 4: crand(100) < (16 - +0x58) * 5 ->
         step 0.
     5.0 reward + success.  6.0 fail.
    Tail: phase 1 and sp1 non-NULL: sp1 held by someone or in a container -> fail; phases 2 / 3
    standard."""
    import locomote
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        b.f4BA4 = 0
        if b.get_adj_value_of(pt.sp1, 8) == 0x64:
            gm.plan_failure()
            return
    s = pt.step
    sp1 = pt.sp1
    if s == 0:
        b.detach_sprites(-1, 0x29A)
        b.reset_locomote_variables0()
        b.f3DA8 = 1
        b.f3D6C = 0x20
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        pt.goto = 0
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                      # Fudger::SetFudgerNow 0x00443F50
        x, y = b.get_sprite_location1(sp1)
        b.f4AF0.place(x, y)
        b.f3CB8 = b.map_from_uball(0x18)
        b.set_head_tracking(1, sp1, 1, 0x9C4, 0)
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 6:
        b.f4BA4 = 0
    elif s == 7:
        if b.f4BA4 < 3:
            b.f4BA4 += 1
            gm.setup_go_to_step(pt, 0)
        else:
            gm.setup_go_to_step(pt, 0x18)
        return
    elif s == 8:
        b.f4B9A = 1
        b.look_forward()
        if b.get_distance_to_sprite1(sp1) > b.f3E08:
            gm.setup_go_to_step(pt, 0x18)
            return
        b.play_uaction4(0x56, 0, sp1, pt.sp2, True)
        pt.f58 += 1
    elif s == 0xC:
        b.look_at_sprite1(sp1)
        b.wait_and_watch_sprite3(sp1, locomote.pick_from2(b, 0x1B, 2), 1)
    elif s == 0xD:
        if SS_get_speed(b.pet.run, sp1) == 0.0:
            gm.setup_go_to_step(pt, 0x10)
            return
        if pt.step_ticks14 >= 10:
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 0xE:
        gm.setup_go_to_step(pt, 0xC)
        return
    elif s == 0x10:
        b.f4B9A = 0
        if pt.sp2 is None or pt.sp2 is EMPTY:
            if pt.f58 < 4 and crand(b.rng, 100) < (0x10 - pt.f58) * 5:
                gm.setup_go_to_step(pt, 0)
                return
    elif s == 0x14:
        _reward_and_succeed(b)
        return
    elif s == 0x18:
        gm.plan_failure()
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and pt.sp1 is not None:
        if b.get_sprite_holding_sprite1(pt.sp1) is not None or b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_chew_on_sprite(b, pt):
    """PlanChewOnSprite::Execute 0x004F44C0 (plan 0x10; sp1 the toy, held in the mouth; byte table
    0x004F4A4C, dword table 0x004F4A20, step fields 0..0x16; +0x50 the turn angle, +0x5C the ball
    to hold it at, +0xB0 the pick-up UAction, +0xB4 the chew UAction (0 none yet)).  Status 0:
    status 1, +0xB4 = 0, +0x58 = 0.
     0.0 ResetLocomoteVariables0, +0x3D74 = crand(100) < 25, walk to a random screen point
         (rand2(T, B) for y first, then rand2(L, R) for x; LocomoteToPoint2).
     0.2 plan ticks/14 (+0x3C) = 0; own location vs the screen centre (L + (R-L)/2, T + (B-T)/2):
         left & above -> +0x50 = -0x20; else right & above -> 0x20; else left & below -> -0x40;
         else 0x40; |own rotation - +0x50| < 0x20 -> step 2; else +0x50 = rand2(+0x50 - 0x20,
         +0x50 + 0x20).
     1.0 LookForward, BounceToRotation1(+0x50).  1.3 step ticks/14 > 10 -> fail, else step 1.
     2.0 +0xB4 != 0 and crand(100) >= 10 -> step 4.  g_ShlGlobals+0x30 and a dog: crand(100) <
         MapTraitToRange(0, 10, 50) -> +0xB4 = 0xA0, +0x5C = MapFromUBall(3); held there (+0x3310)
         -> step 4, else +0xB0 = 0x5A.  Otherwise: no shl+0x30 -> +0xB4 = 0x25C; else +0xB4 = 0xA1
         + (crand(100) < (sp1 adj 7 == 0xC ? 90 : 50)) (adj read first); +0x5C =
         MapFromUBall(0x14); held there -> step 4, else +0xB0 = 0x5C.
     3.0 goto 0, ResetPickUpVariables0, +0x3CC8 = +0x5C, PickUpSprite4(sp1, +0xB0, NULL, 0).
     4.0 goto 0, PlayUAction4(+0xB4, 0, sp1, sp2, 0).  4.2 plan ticks/14 < 45 -> step 2;
         crand(100) < MapTraitToRange(0, 75, 25) -> step 2; held at MapFromUBall(3) -> reward +
         success; else on (step 5).
     5.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(3), PickUpSprite4(sp1, 0x5A, NULL, 0).
     5.2 reward + success.
    Tail: phase 1: sp1 in a container, or not held (AmIAttachedToSprite1) -> fail; phases 2 / 3
    standard."""
    before = pt.plan
    gm = b.gm
    rng = b.rng
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        pt.fB4 = 0
        pt.f58 = 0
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D74 = int(crand(rng, 100) < 0x19)
        L, T, R, B = b.screen()
        y = GM.rand2(b, T, B)
        x = GM.rand2(b, L, R)
        b.locomote_to_point2(x, y)
    elif s == 2:
        pt.ticks14 = 0
        x, y = b.get_sprite_location1(b.sprite)
        L, T, R, B = b.screen()
        cx = cdiv(R - L, 2) + L
        cy = cdiv(B - T, 2) + T
        if x <= cx and y <= cy:
            pt.f50 = -0x20
        elif x >= cx and y <= cy:
            pt.f50 = 0x20
        elif x <= cx and y >= cy:
            pt.f50 = -0x40
        else:
            pt.f50 = 0x40
        a = pt.f50
        if abs(b.get_sprite_rotation1(b.sprite) - a) < 0x20:
            gm.setup_go_to_step(pt, 8)
            return
        pt.f50 = GM.rand2(b, a - 0x20, a + 0x20)
    elif s == 4:
        b.look_forward()
        b.bounce_to_rotation1(pt.f50)
    elif s == 7:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        if pt.fB4 != 0 and crand(rng, 100) >= 10:
            gm.setup_go_to_step(pt, 0x10)
            return
        dog_done = False
        if b.vm.env.shl_30 and b.get_adj_value(1) == 1:
            t = b.map_trait_to_range(0, 10, 0x32)
            if crand(rng, 100) < t:
                pt.fB4 = 0xA0
                pt.f5C = b.map_from_uball(3)
                if b.f3310 == pt.f5C:
                    gm.setup_go_to_step(pt, 0x10)
                    return
                pt.fB0 = 0x5A
                dog_done = True
        if not dog_done:
            if not b.vm.env.shl_30:
                pt.fB4 = 0x25C
            else:
                a7 = b.get_adj_value_of(sp1, 7)
                thr = 0x5A if a7 == 0xC else 0x32
                pt.fB4 = 0xA1 + int(crand(rng, 100) < thr)
            pt.f5C = b.map_from_uball(0x14)
            if b.f3310 == pt.f5C:
                gm.setup_go_to_step(pt, 0x10)
                return
            pt.fB0 = 0x5C
    elif s == 0xC:
        pt.goto = 0
        b.reset_pick_up_variables0()
        b.f3CC8 = pt.f5C
        b.pick_up_sprite4(sp1, pt.fB0, None, 0)
    elif s == 0x10:
        pt.goto = 0
        b.play_uaction4(pt.fB4, 0, sp1, pt.sp2, False)
    elif s == 0x12:
        if pt.ticks14 < 0x2D:
            gm.setup_go_to_step(pt, 8)
            return
        t = b.map_trait_to_range(0, 0x4B, 0x19)
        if crand(rng, 100) < t:
            gm.setup_go_to_step(pt, 8)
            return
        if b.f3310 == b.map_from_uball(3):
            _reward_and_succeed(b)
            return
    elif s == 0x14:
        b.reset_pick_up_variables0()
        b.f3CC8 = b.map_from_uball(3)
        b.pick_up_sprite4(sp1, 0x5A, None, 0)
    elif s == 0x16:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(pt.sp1) or not b.am_i_attached_to_sprite1(pt.sp1):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_capture_sprite(b, pt):
    """PlanCaptureSprite::Execute 0x004F2660 (plan 9; sp1 the sprite; byte table 0x004F2AA8, dword
    table 0x004F2A80, step fields 0..0x30).  Status 0: status 1; AmIAttachedToSprite1(sp1) (the
    result is not used); sp1 adj 8 == 100 -> fail.
     0.0 sp1 on a ledge (+0x367C): not a dog, or younger than GetJuvenileAge (GetPetBiorhythm2(self,
         8)) -> fail; plan ledge (+0xC0) = it; its +0x28 (the Ledge ctor's first bool) set ->
         step 9.
         ResetLocomoteVariables0, crand(100) [draw], +0x3DA8 = 1, +0x3D6C = 0x40, +0x3D70 = 2,
         +0x3D74 = draw < 10, LocomoteToSprite1(sp1).
     1.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1).  1.3 step 0.
     2.0 reward + success.
     9.0 (as PlanPickUpSprite 9.0) +0x4AF0 at (sp1.x - 0x19, GetHorizonAt + 5),
         ResetLocomoteVariables0, +0x3D64 = 100, +0x3D68 = -100, +0x3DDC = sp1,
         LocomoteToSprite1(+0x4AF0).
     10.0 goto 0, ResetDockingVariables0, +0x3CB8 = MapFromUBall(6), +0x3C88 = 0x80,
         BounceDockToSprite2(+0x4AF0, -1).  10.3 step ticks/14 > 10 -> fail, else step 10.
     11.0 goto 0, LeanOnLedge2(plan ledge, sp1).  12.0 reward + success.
    Tail: phase 1: sp1 in a container, or held (GetSpriteHoldingSprite1) by someone else -> fail;
    phases 2 / 3 standard."""
    import locomote
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        b.am_i_attached_to_sprite1(sp1)
        if b.get_adj_value_of(sp1, 8) == 0x64:
            gm.plan_failure()
            return
    s = pt.step
    if s == 0:
        ledge = b.ledge_of(sp1)                 # +0x367C (goalledge)
        if ledge is not None:
            if b.get_adj_value(1) != 1:
                gm.plan_failure()
                return
            if b.get_pet_biorhythm2_of(b.sprite, 8) < locomote.JUVENILE_AGE:
                gm.plan_failure()
                return
            pt.ledge1 = ledge
            if getattr(ledge, 'f28', 0):
                gm.setup_go_to_step(pt, 0x24)
                return
        b.reset_locomote_variables0()
        r = crand(b.rng, 100)
        b.f3DA8 = 1
        b.f3D6C = 0x40
        b.f3D70 = 2
        b.f3D74 = int(r < 10)
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        pt.goto = 0
        b.reset_docking_variables0()
        b.pounce_on_sprite1(sp1)
    elif s == 7:
        gm.setup_go_to_step(pt, 0)
        return
    elif s in (8, 0x30):
        _reward_and_succeed(b)
        return
    elif s == 0x24:
        x, y = b.get_sprite_location1(sp1)
        x -= 0x19
        y = b.area_horizon_at(x, y) + 5
        b.f4AF0.place(x, y)
        b.reset_locomote_variables0()
        b.f3D64 = 100
        b.f3D68 = -100
        b.f3DE8 = sp1                               # XTSmartPtr +0x3DDC
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 0x28:
        pt.goto = 0
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(6)
        b.f3C88 = 0x80
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 0x2B:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0x28)
        return
    elif s == 0x2C:
        pt.goto = 0
        b.lean_on_ledge2(pt.ledge1, sp1)
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        h = b.get_sprite_holding_sprite1(pt.sp1)
        if b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
        if h is not None and h is not b.sprite:
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_play_with_captured_sprite(b, pt):
    """PlanPlayWithCapturedSprite::Execute 0x00501CD0 (plan 0x43; sp1 the toy, a28 the UAction to
    play).  Status 0: status 1; already held at MapFromUBall(0x14) (+0x3310) -> step 1 (return).
     0.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(0x14), PickUpSprite4(sp1, 0x5C, NULL, 0).
     1.0 PlayUAction4(a28, 0, sp1, sp2, 1).  2.0 reward + success.
    Tail: phase 1 and not holding sp1 (AmIAttachedToSprite1) -> fail; phases 2 / 3 standard.  No
    draws."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if b.f3310 == b.map_from_uball(0x14):
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        b.reset_pick_up_variables0()
        b.f3CC8 = b.map_from_uball(0x14)
        b.pick_up_sprite4(pt.sp1, 0x5C, None, 0)
    elif s == 4:
        b.play_uaction4(pt.a28, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and not b.am_i_attached_to_sprite1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_sharpen_claws_on_sprite(b, pt):
    """PlanSharpenClawsOnSprite::Execute 0x00504990 (plan 0x4F, cats; sp1 the scratching sprite or
    the point sprite +0x4AF0 (a spot of area region 9); byte table 0x00504F88, dword table
    0x00504F70, step fields 0..0xC; +0xA0..+0xAC sp1's rect, +0xBC the edge, +0x58 tries).
    Status 0: status 1, +0x58 = 0.
     0.0 ResetLocomoteVariables0.  sp1 the point sprite: (x, y) = its GetDrawPoint + (0, 0x32), a
         = 100, b = -100.  Else: +0xA0 = GetSpriteDrawRect1(sp1); sp1's Ledge (+0x3678) NULL ->
         fail; +0xBC = TryToTargetAnEdge6(8, 0, .., ledge), 0 -> fail; r = GetSpriteDrawRect1(sp1);
         x = edge 6 ? r.L - +0x3E08 : r.R + +0x3E08, y = r.B.  +0x3D64 = a, +0x3D68 = b, +0x3D74 =
         crand(100) < 50, +0x3DDC = sp1, LocomoteToPoint2(x, y).
     1.0 sp1 the point sprite: rot = 0x80.  Else: own +0x3B8C = sp1, +0x3B90 = 3 (-1 for NULL);
         loc = sp1's location, r = its draw rect; sp1 adj 2 == 0x17: x = loc.x - 10 (edge 6) / +
         10; else x = r.L (edge 6) / r.R; y = r.T + 0x14; rot = -0x40 (edge 6) / 0x40;
         p = GetBallPointAfterSimulation(MapFromUBall(4), MapFromUAction(0x4B), -1, rot, (x, y),
         MapFromUBall(6)); p.y = max(p.y, r.B - 0x14); +0x4AF0 at p.  Then ResetDockingVariables0,
         +0x3CB8 = MapFromUBall(4), +0x3C88 = rot, BounceDockToSprite2(+0x4AF0, -1).
     1.3 ++(+0x58) > 2 -> step 3, else step 1.
     2.0 PlayUAction4(0x1A3, 1, sp1, sp2, 1).
     3.0 sp1 not the point sprite -> own PushEvent(0x15, sp1, g_EmptySprite); reward + success.
    Tail: phase 1 and sp1 not the point sprite: sp1 not the case and in a container -> fail; sp1's
    rect left / right / top changed since 0.0 -> ResetStack(0, 5), step 0; phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        if sp1 is b.f4AF0:
            a, bb = 100, -100
            x, y = b.draw_point(b.f4AF0)                       # vslot 0x34 GetDrawPoint
            y += 0x32
        else:
            r = b.get_sprite_draw_rect1(sp1)
            pt.fA0, pt.fA4, pt.fA8, pt.fAC = r
            ledge = b.own_ledge_of(sp1)         # +0x3678 (goalledge)
            if ledge is None:
                gm.plan_failure()
                return
            e, _p, a, bb = b.try_to_target_an_edge6(8, 0, ledge)
            pt.fBC = e
            if e == 0:
                gm.plan_failure()
                return
            r = b.get_sprite_draw_rect1(sp1)
            x = r[0] - b.f3E08 if e == 6 else b.f3E08 + r[2]
            y = r[3]
        b.f3D64 = a
        b.f3D68 = bb
        b.f3D74 = int(crand(b.rng, 100) < 0x32)
        b.f3DE8 = sp1                                           # XTSmartPtr +0x3DDC
        b.locomote_to_point2(x, y)
    elif s == 4:
        if sp1 is b.f4AF0:
            rot = 0x80
        else:
            b.f3B8C = sp1                                       # XTSmartPtr +0x3B80
            b.f3B90 = 3 if sp1 is not None else -1
            lx, _ly = b.get_sprite_location1(sp1)
            r = b.get_sprite_draw_rect1(sp1)
            e = pt.fBC
            if b.get_adj_value_of(sp1, 2) == 0x17:
                x = lx + (-10 if e == 6 else 10)
            else:
                x = r[0] if e == 6 else r[2]
            y = r[1] + 0x14
            rot = -0x40 if e == 6 else 0x40
            ball6 = b.map_from_uball(6)
            ua = b.map_from_uaction(0x4B)
            px, py = b.get_ball_point_after_simulation(b.map_from_uball(4), ua, -1, rot, (x, y), ball6)
            d = r[3] - py - 0x14
            if d > 0:
                py += d
            b.f4AF0.place(px, py)
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(4)
        b.f3C88 = rot
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 7:
        pt.f58 += 1
        gm.setup_go_to_step(pt, 0xC if pt.f58 > 2 else 4)
        return
    elif s == 8:
        b.play_uaction4(0x1A3, 1, sp1, pt.sp2, True)
    elif s == 0xC:
        if sp1 is not b.f4AF0:
            b.push_event(0x15, sp1, EMPTY)
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and pt.sp1 is not b.f4AF0:
        sp1 = pt.sp1
        if sp1 is not b.g_case_ptr() and b.is_sprite_in_container1(sp1):
            gm.plan_failure()
            return
        r = b.get_sprite_draw_rect1(sp1)
        if not (r[0] == pt.fA0 and r[2] == pt.fA8 and r[1] == pt.fA4):
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0)
            return
    _plan_tail(b, pt, before)


def plan_chase_sprite(b, pt):
    """PlanChaseSprite::Execute 0x004F41D0 (plan 0xF; sp1 the pet chased, a28 = IsThisAPet(goal
    sp1); dword table 0x004F4444, steps 0..0xC).  Status 0: status 1; sp1 a pet and a28 == 1 ->
    step 0, else step 1 (both return).
     0.0 sp1->PushEvent(0x22, g_EmptySprite, this pet), LookAtSprite1(sp1), PlayUAction4(0x1CF, 0,
         sp1, sp2, 1).  0.1 sp1's active goal (its GoalManager vslot 0xC, +4) is 0x52
         RunAwayFromSprite -> ResetStack(1, 5), step 1 (return).  0.2 step ticks/14 > 5 -> fail,
         else step 0 (return).
     1.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D76 = 1, +0x3D78 = 1, +0x3D84 = 0x19,
         LocomoteToSprite1(sp1), PushUAction(0x61).
     2.0 PlayUAction4(0x1CF, 0, sp1, sp2, 1); plan unchanged -> LookAtSprite1(sp1).  2.1
         GetDistanceToSprite1(sp1) < a28 (0 / 1: never) -> fail.
     3.0 reward + success.
    Tail: phase 1: sp1 in a container -> fail; phases 2 / 3 standard.  No draws."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        if b.is_this_a_pet(sp1) and pt.a28 == 1:
            gm.setup_go_to_step(pt, 0)
        else:
            gm.setup_go_to_step(pt, 4)
        return
    s = pt.step
    if s == 0:
        b.push_event_to(sp1, 0x22, EMPTY, b.sprite)
        b.look_at_sprite1(sp1)
        b.play_uaction4(0x1CF, 0, sp1, pt.sp2, True)
    elif s == 1:
        tok = _active_token_of(b, sp1)
        if tok is not None and tok.goal == GOAL_RUN_AWAY_FROM_SPRITE:
            b.reset_stack(1, 5)
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 2:
        if pt.step_ticks14 > 5:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0)
        return
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D76 = 1
        b.f3D78 = 1
        b.f3D84 = 0x19
        b.locomote_to_sprite1(pt.p1)
        b.push_uaction(0x61)
    elif s == 8:
        b.play_uaction4(0x1CF, 0, sp1, pt.sp2, True)
        if before != pt.plan:
            return
        b.look_at_sprite1(sp1)
    elif s == 9:
        if b.get_distance_to_sprite1(sp1) < pt.a28:
            gm.plan_failure()
            return
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and b.is_sprite_in_container1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_sniff_sprite(b, pt):
    """PlanSniffSprite::Execute 0x00506720 (plan 0x56, dogs; sp1 the toy or g_EmptySprite (then the
    point sprite +0x4AF0 is walked to in step 2); byte table 0x005069A0, dword table 0x00506984,
    steps 0..0xC).  Status 0: status 1.
     0.0 sp1 g_EmptySprite -> fail; ResetLocomoteVariables0, +0x3D60 = 0x32, +0x3D6C = 0x20,
         +0x3D88 = 5, +0x3D75 = 0, +0x3D70 = 2, LocomoteToSprite1(sp1).
     1.0 PlayUAction4(0x1A2, 0, sp1, sp2, 1).  1.2 crand(100) < 80 -> step 3.
     2.0 goto 0, ResetLocomoteVariables0, +0x3D88 = 4, +0x3D75 = 0, +0x3D7C = -1 (the walk
         never arrives: speed <= -1 is asked for at 0x004C31AB), +0x3D78 = 1, LookForward,
         LocomoteToSprite1(sp1, or +0x4AF0 for g_EmptySprite).  2.2 plan ticks/14 < 15 -> step 2;
         crand(100) < 20 -> step 2; else on: the timer is asked only after an arrival, so the dog
         walks round the toy until another goal takes slot 0 [ORIG-BUG OB-320]
     3.0 reward + success.
    Tail: phase 1 and sp1 not g_EmptySprite: sp1 in a container, or held by someone else
    (GetSpriteHoldingSprite1) -> fail; phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        if sp1 is EMPTY:
            gm.plan_failure()
            return
        b.reset_locomote_variables0()
        b.f3D60 = 0x32
        b.f3D6C = 0x20
        b.f3D88 = 5
        b.f3D75 = 0
        b.f3D70 = 2
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        b.play_uaction4(0x1A2, 0, sp1, pt.sp2, True)
    elif s == 6:
        if crand(b.rng, 100) < 0x50:
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 8:
        pt.goto = 0
        b.reset_locomote_variables0()
        b.f3D88 = 4
        b.f3D75 = 0
        b.f3D7C = -1
        b.f3D78 = 1
        b.look_forward()
        b.locomote_to_sprite1(b.f4AF0 if pt.p1 is EMPTY else pt.p1)
    elif s == 0xA:
        if pt.ticks14 < 0xF or crand(b.rng, 100) < 0x14:
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and pt.sp1 is not EMPTY:
        h = b.get_sprite_holding_sprite1(pt.sp1)
        if b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
        if h is not None and h is not b.sprite:
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


PLANS = {PLAN_AFFECTION_TO_CURSOR: plan_affection_to_cursor, PLAN_MARK_TERRITORY: plan_mark_territory,
         PLAN_SNAG_HANG_FROM_SPRITE: plan_snag_hang_from_sprite, PLAN_WANT_ATTENTION: plan_want_attention,
         PLAN_STALK_ATTACK_SPRITE: plan_stalk_attack_sprite, PLAN_PLAY_FETCH: plan_play_fetch,
         PLAN_SWAT_SPRITE: plan_swat_sprite, PLAN_FOLLOW_SPRITE: plan_follow_sprite,
         PLAN_PICK_UP_SPRITE: plan_pick_up_sprite, PLAN_BRING_SPRITE_TO_SPRITE: plan_bring_sprite_to_sprite,
         PLAN_PUSH_WITH_NOSE: plan_push_with_nose, PLAN_CHEW_ON_SPRITE: plan_chew_on_sprite,
         PLAN_CAPTURE_SPRITE: plan_capture_sprite,
         PLAN_PLAY_WITH_CAPTURED_SPRITE: plan_play_with_captured_sprite,
         PLAN_SHARPEN_CLAWS_ON_SPRITE: plan_sharpen_claws_on_sprite,
         PLAN_CHASE_SPRITE: plan_chase_sprite, PLAN_SNIFF_SPRITE: plan_sniff_sprite}


# --------------------------------------------------------------------------------------------
# Goals

def _status_3_4_done(g):
    """The usual tail: status 3 or 4 -> 5."""
    if 2 < g.status <= 4:
        g.status = 5


def goal_affection_to_cursor_execute(b, g):
    """GoalAffectionToCursor::Execute 0x004D4910: status 0: +0x138 = 1; a draw against
    MapTraitToRange(0, 0, 25), then (if under) one against MapTraitToRange(1, 0, 25): both under ->
    plan 0x54 SnagHangFromSprite with plan and goal sp1 = the cursor, a28 = a2c = 0.  Otherwise a dog
    draws against MapTraitToRange(9, 0, 50) -> plan 0x6C WantAttention; else plan 2
    AffectionToCursor.  Status 3 / 4 -> 5."""
    g.f139 = 1
    if g.status != 0:
        _status_3_4_done(g)
        return
    g.f138 = 1
    t = b.map_trait_to_range(0, 0, 0x19)
    if crand(b.rng, 100) < t:
        t = b.map_trait_to_range(1, 0, 0x19)
        if crand(b.rng, 100) < t:
            pt = g.pt
            pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            pt.a28 = 0
            pt.a2c = 0
            pt.sp1 = b.cursor_sprite
            g.sp1 = b.cursor_sprite
            return
    if b.get_adj_value(1) == 1:
        t = b.map_trait_to_range(9, 0, 0x32)
        if crand(b.rng, 100) < t:
            g.pt.plan = PLAN_WANT_ATTENTION
            return
    g.pt.plan = PLAN_AFFECTION_TO_CURSOR


def goal_groom_execute(b, g):
    """GoalGroom::Execute 0x004DD470: status 0: DetachSprites(-1, 0x29A), +0x138 = 1, plan 0x36
    Metascript with UAction 0x194, a2c = 0 (not social), a30 = 0.  Status 3 / 4 -> 5."""
    g.f139 = 1
    if g.status != 0:
        _status_3_4_done(g)
        return
    b.detach_sprites(-1, 0x29A)
    g.f138 = 1
    g.pt.plan = PLAN_METASCRIPT
    g.pt.a28 = 0x194
    g.pt.a2c = 0
    g.pt.a30 = 0


def goal_mark_territory_execute(b, g):
    """GoalMarkTerritory::Execute 0x004E0E10: status 0: plan 0x34 (+0x138 is not set).  Status 3 /
    4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_MARK_TERRITORY
        return
    _status_3_4_done(g)


def goal_stalk_attack_sprite_execute(b, g):
    """GoalStalkAttackSprite::Execute 0x004EB850: status 0: plan 0x5D (no +0x138).  Status 3 / 4
    -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_STALK_ATTACK_SPRITE
        return
    _status_3_4_done(g)


def goal_play_fetch_execute(b, g):
    """GoalPlayFetch::Execute 0x004E37E0: +0x139 = 1.  Status 0: sp1 in a strong container
    (vslot 0x360) -> status 5; +0x3C = 0 when sp1 is in a container (vslot 0x35C), else 1; 0 ->
    plan 0x61 SwatSprite (knock it out first), 1 -> plan 0x42 PlayFetch.  Status 3: +0x3C >= 1 ->
    5; else (the swat is done) the active goal's status = 0 and UpdateGoals (vslot 0x14): the goal
    starts again.  Status 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        g.f3C = 0 if b.is_sprite_in_container1(g.sp1) else 1
        if g.f3C == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif g.f3C == 1:
            g.pt.plan = PLAN_PLAY_FETCH
        return
    if g.status == 3:
        if g.f3C >= 1:
            g.status = 5
            return
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
        return
    if g.status == 4:
        g.status = 5


def goal_follow_sprite_execute(b, g):
    """GoalFollowSprite::Execute 0x004DB5E0: +0x139 = 1.  Status 0: plan 0x1E; goal sp2 not
    g_EmptySprite -> plan sp1 = goal sp1 = goal sp2; plan a28 / a2c / a30 = the goal's (no
    +0x138).  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_FOLLOW_SPRITE
        if g.sp2 is not EMPTY:
            g.pt.sp1 = g.p2
            g.sp1 = g.sp2
        g.pt.a28 = g.a28
        g.pt.a2c = g.a2c
        g.pt.a30 = g.a30
        return
    _status_3_4_done(g)


def goal_give_gift_solo_execute(b, g):
    """GoalGiveGiftSolo::Execute 0x004DBE30 (sp1 the gift, sp2 who gets it; mode +0x3C, dword table
    0x004DC068): +0x139 = 1.  Status 0: sp1 in a strong container -> 5; mode 3 is kept, else 0 (sp1
    in a container) / 2 (already held: +0x330C == sp1) / 1.  0 -> plan 0x61 SwatSprite; 1 -> plan
    0x54 SnagHangFromSprite when CanISnagHang and sp1 held by the cursor and g_ShlGlobals+0x30,
    else plan 0x41 PickUpSprite, a28 = a2c = 0; 2 -> plan 6 BringSpriteToSprite, a28 = goal a28;
    3 -> sp1 in a strong container -> 5, else plan 0x46 PushWithNose, plan sp1 / sp2 = the goal's,
    plan +0x58 = 0.  Status 3: mode < 2 -> the active goal's status = 0 + UpdateGoals (vslot
    0x14); mode 2 -> crand(100) < 50 -> mode 3 and restart, else 5; mode 3 -> 5.  4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if g.f3C != 3:
            if b.is_sprite_in_container1(g.sp1):
                g.f3C = 0
            else:
                g.f3C = 2 if b.vm_sprite_330C() is g.sp1 else 1
        m = g.f3C
        if m == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif m == 1:
            if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(g.sp1) and b.vm.env.shl_30:
                g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            else:
                g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        elif m == 2:
            g.pt.plan = PLAN_BRING_SPRITE_TO_SPRITE
            g.pt.a28 = g.a28
        elif m == 3:
            if b.is_sprite_in_strong_container1(g.sp1):
                g.status = 5
                return
            g.pt.plan = PLAN_PUSH_WITH_NOSE
            g.pt.sp1 = g.p1
            g.pt.sp2 = g.p2
            g.pt.f58 = 0
        return
    if g.status == 3:
        if g.f3C < 2:
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        if g.f3C == 2 and crand(b.rng, 100) < 0x32:
            g.f3C = 3
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        g.status = 5
        return
    if g.status == 4:
        g.status = 5


def _goal_restart(b):
    """The active goal's status = 0 (GoalManager vslot 0xC) + UpdateGoals (vslot 0x14)."""
    b.gm.active_goal_token().status = 0
    b.gm.update_goals()


def _goal_status_4_retry(b, g):
    """The status-4 tail of ChewOnSprite / PlayWithSprite / ChaseSprite: sp1 in a container
    (vslot 0x35C) or above the horizon (vslot 0x368) -> 5; ++(+0x134) > 3 -> 5; else True (the
    caller restarts the goal)."""
    if b.is_sprite_in_container1(g.sp1) or b.is_sprite_above_horizon1(g.sp1):
        g.status = 5
        return False
    g.f134 += 1
    if g.f134 > 3:
        g.status = 5
        return False
    return True


def goal_chew_on_sprite_execute(b, g):
    """GoalChewOnSprite::Execute 0x004D85A0 (sp1 the toy; mode +0x3C): +0x139 = 1.  Status 0: sp1
    in a strong container -> 5; mode = 0 (sp1 in a container) / 2 (held: +0x330C == sp1) / 1;
    0 -> plan 0x61 SwatSprite; 1 -> plan 0x54 SnagHangFromSprite when CanISnagHang (true) and sp1
    held by the cursor and g_ShlGlobals+0x30, else plan 0x41 PickUpSprite, a28 = a2c = 0; 2 ->
    plan 0x10 ChewOnSprite.  Status 3: mode < 2 -> restart (status 0 + UpdateGoals: picked up ->
    chew); else DetachSprites(10, 0x29A) (drops it: one angle draw) and 5.  Status 4: sp1 in a
    container or above the horizon -> 5; ++(+0x134) > 3 -> 5; else restart."""
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        else:
            g.f3C = 2 if b.vm_sprite_330C() is g.sp1 else 1
        m = g.f3C
        if m == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif m == 1:
            if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(g.sp1) and b.vm.env.shl_30:
                g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            else:
                g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        elif m == 2:
            g.pt.plan = PLAN_CHEW_ON_SPRITE
        return
    if g.status == 3:
        if g.f3C < 2:
            _goal_restart(b)
            return
        b.detach_sprites(10, 0x29A)
        g.status = 5
        return
    if g.status == 4:
        if _goal_status_4_retry(b, g):
            _goal_restart(b)


def goal_play_with_sprite_execute(b, g):
    """GoalPlayWithSprite::Execute 0x004E4010 (sp1 the toy; mode +0x3C, dword table 0x004E445C):
    +0x139 = 1.  Status 0: sp1 in a strong container and not rooted (vslot 0x264) -> 5; mode = 0
    (in a container or rooted) / held (+0x330C == sp1): 2 + (crand(100) >= 50) / 1.
     0 -> plan 0x61 SwatSprite.
     1 -> (sp1 adj 8 read, adj 2 read, its ledge +0x367C) adj 8 == 100 or no g_ShlGlobals+0x30 ->
          0x61; adj 2 == 0xC and crand(100) < 90 -> 0x61; CanISnagHang (true) and sp1 held by the
          cursor: a cat: crand(100) >= 75 ? 0x54 SnagHang : 0x61; a dog 0x54.  Else a cat:
          crand(100) >= 75 ? 0x5D StalkAttackSprite : 0x61; a dog: crand(100) >= 25 and CanIPounce
          (true) -> 9 CaptureSprite, else 9 when sp1 is on a ledge, else 0x61.
     2 -> plan 0x43 PlayWithCapturedSprite, a28: a cat: plan sp1 not a mouse (vslot 0x274) and its
          adj 0x24 < 50 -> PickFrom4(0x9A, 0x9C, 0x9D, 0x9E); else crand(100) >= 75 ? 0x9E : 0x99; a
          dog: crand(100) >= 50 ? 0x9B : 0x9A (another species: >= 20 ? 0x9F : 0x9A).
     3 -> plan 6 BringSpriteToSprite, plan sp2 = goal sp2 = the cursor.
    Status 3: mode 0, plan 0x61 or mode 1 -> restart; else DetachSprites(10, 0x29A) and 5 (the
    `mode == 1: crand(100) < 25` test after it is dead code).  Status 4: as ChewOnSprite's."""
    rng = b.rng
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1) and not _rooted(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1) or _rooted(g.sp1):
            g.f3C = 0
        elif b.vm_sprite_330C() is g.sp1:
            g.f3C = 2 + int(crand(rng, 100) >= 0x32)
        else:
            g.f3C = 1
        m = g.f3C
        pt = g.pt
        if m == 0:
            pt.plan = PLAN_SWAT_SPRITE
        elif m == 1:
            heavy = b.get_adj_value_of(g.sp1, 8) == 0x64
            a2c = b.get_adj_value_of(g.sp1, 2) == 0xC
            on_ledge = b.ledge_of(g.sp1) is not None                # +0x367C (goalledge)
            if heavy or not b.vm.env.shl_30:
                pt.plan = PLAN_SWAT_SPRITE
            elif a2c and crand(rng, 100) < 0x5A:
                pt.plan = PLAN_SWAT_SPRITE
            elif b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(g.sp1):
                if b.get_adj_value(1) == 0:
                    pt.plan = PLAN_SNAG_HANG_FROM_SPRITE if crand(rng, 100) >= 0x4B else PLAN_SWAT_SPRITE
                else:
                    pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            elif b.get_adj_value(1) == 0:
                pt.plan = PLAN_STALK_ATTACK_SPRITE if crand(rng, 100) >= 0x4B else PLAN_SWAT_SPRITE
            else:
                if crand(rng, 100) >= 0x19 and b.can_i_pounce():
                    pt.plan = PLAN_CAPTURE_SPRITE
                else:
                    pt.plan = PLAN_CAPTURE_SPRITE if on_ledge else PLAN_SWAT_SPRITE
        elif m == 2:
            pt.plan = PLAN_PLAY_WITH_CAPTURED_SPRITE
            sp = pt.sp1                                               # +0x54: the plan's sp1
            if b.get_adj_value(1) == 0:
                if not b.is_this_a_mouse(sp) and b.get_adj_value_of(sp, 0x24) < 0x32:
                    pt.a28 = pick_from4(b, 0x9A, 0x9C, 0x9D, 0x9E)
                else:
                    pt.a28 = 0x9E if crand(rng, 100) >= 0x4B else 0x99
            elif b.get_adj_value(1) == 1:
                pt.a28 = 0x9B if crand(rng, 100) >= 0x32 else 0x9A
            else:
                pt.a28 = 0x9F if crand(rng, 100) >= 0x14 else 0x9A
        elif m == 3:
            pt.plan = PLAN_BRING_SPRITE_TO_SPRITE
            pt.sp2 = b.cursor_sprite
            g.sp2 = b.cursor_sprite
        return
    if g.status == 3:
        if g.f3C == 0 or g.pt.plan == PLAN_SWAT_SPRITE or g.f3C < 2:
            _goal_restart(b)
            return
        b.detach_sprites(10, 0x29A)
        g.status = 5
        return
    if g.status == 4:
        if _goal_status_4_retry(b, g):
            _goal_restart(b)


def goal_sharpen_claws_on_sprite_execute(b, g):
    """GoalSharpenClawsOnSprite::Execute 0x004E8020: +0x139 = 1; status 0: +0x138 = 1, plan 0x4F;
    status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_SHARPEN_CLAWS_ON_SPRITE
        return
    _status_3_4_done(g)


def goal_chase_sprite_execute(b, g):
    """GoalChaseSprite::Execute 0x004D7EB0: +0x139 = 1.  Status 0: plan 0xF; goal sp2 not
    g_EmptySprite -> plan sp1 = goal sp1 = goal sp2; plan a28 = IsThisAPet(goal sp1) (0 / 1).
    Status 3 -> 5.  Status 4: sp1 in a container or above the horizon -> 5; ++(+0x134) > 3 -> 5;
    else the active goal's status = 0, +0x3C = 0, UpdateGoals.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_CHASE_SPRITE
        if g.sp2 is not EMPTY:
            g.pt.sp1 = g.p2
            g.sp1 = g.sp2
        g.pt.a28 = int(bool(b.is_this_a_pet(g.sp1)))
        return
    if g.status == 3:
        g.status = 5
        return
    if g.status == 4:
        if _goal_status_4_retry(b, g):
            b.gm.active_goal_token().status = 0
            g.f3C = 0
            b.gm.update_goals()


def goal_sniff_sprite_execute(b, g):
    """GoalSniffSprite::Execute 0x004EA1A0: +0x139 = 1; status 0: plan 0x56 (no +0x138); status
    3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_SNIFF_SPRITE
        return
    _status_3_4_done(g)


GOAL_EXECUTES = {GOAL_AFFECTION_TO_CURSOR: goal_affection_to_cursor_execute,
                 GOAL_GROOM: goal_groom_execute, GOAL_MARK_TERRITORY: goal_mark_territory_execute,
                 GOAL_STALK_ATTACK_SPRITE: goal_stalk_attack_sprite_execute,
                 GOAL_PLAY_FETCH: goal_play_fetch_execute,
                 GOAL_FOLLOW_SPRITE: goal_follow_sprite_execute,
                 GOAL_GIVE_GIFT_SOLO: goal_give_gift_solo_execute,
                 GOAL_CHEW_ON_SPRITE: goal_chew_on_sprite_execute,
                 GOAL_PLAY_WITH_SPRITE: goal_play_with_sprite_execute,
                 GOAL_SHARPEN_CLAWS_ON_SPRITE: goal_sharpen_claws_on_sprite_execute,
                 GOAL_CHASE_SPRITE: goal_chase_sprite_execute,
                 GOAL_SNIFF_SPRITE: goal_sniff_sprite_execute}


# --------------------------------------------------------------------------------------------
# self-test

def merge_into(PB):
    """What wiring into petbrain would do (the self-test does it at runtime only): the mixin fills
    what Brain lacks, the OVERRIDES replace Brain's stand-ins; the dicts are merged.  Call before
    any Brain is started (Brain.start builds the registry from the dicts); then b.init_goalexec()."""
    for k, v in vars(GoalExecMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


CALICO = 'Catz/Calico/LNZ/CA.lnz'
BULLDOG = 'Dogz/Bulldog/LNZ/BD.lnz'
# name: (goal, sp1, sp2, lnz, trait forcing).  The forcing (test only) makes MapTraitToRange return 100
# for the listed traits so that a rare percent branch is always taken; the draws stay as they are.
SELFTEST_GOALS = {
    'groom': (GOAL_GROOM, None, None, CALICO, ()),
    'markterritory': (GOAL_MARK_TERRITORY, None, None, CALICO, ()),
    'affection': (GOAL_AFFECTION_TO_CURSOR, None, CURSOR, CALICO, ()),
    'affection-snag': (GOAL_AFFECTION_TO_CURSOR, None, CURSOR, CALICO, (0, 1)),
    'affection-dog': (GOAL_AFFECTION_TO_CURSOR, None, CURSOR, BULLDOG, (9,)),
    'stalk': (GOAL_STALK_ATTACK_SPRITE, 'toy:Blue Dog Brush@600,560', None, CALICO, ()),
    'stalk-far': (GOAL_STALK_ATTACK_SPRITE, 'toy:Blue Dog Brush@1000,375', None, CALICO, ()),
    'stalk-held': (GOAL_STALK_ATTACK_SPRITE, 'toy:Blue Dog Brush@600,560', None, CALICO, ()),
    'stalk-clock': (GOAL_STALK_ATTACK_SPRITE, 'toy:Cuckoo Clock', None, CALICO, ()),
    'fetch': (GOAL_PLAY_FETCH, 'toy:Blue Dog Brush@600,560', CURSOR, CALICO, ()),
    'fetch-dog': (GOAL_PLAY_FETCH, 'toy:Blue Dog Brush@600,560', CURSOR, BULLDOG, ()),
    'fetch-swat': (GOAL_PLAY_FETCH, 'hosted:Coal Bag', CURSOR, CALICO, ()),
    'fetch-swat-dog': (GOAL_PLAY_FETCH, 'hosted:Coal Bag', CURSOR, BULLDOG, ()),
    # FollowSprite as its Filter makes it for a lone pet: sp2 empty, a = +0x3E08, b = 0x1B / 1
    'follow': (GOAL_FOLLOW_SPRITE, 'toy:Blue Dog Brush@700,560', None, CALICO, (),
               lambda b: (b.f3E08, 0x1B, 0)),
    'follow-cursor': (GOAL_FOLLOW_SPRITE, CURSOR, None, BULLDOG, (), lambda b: (b.f3E08, 1, 0)),
    # GiveGiftSolo as its Filter makes it for a lone pet: the gift, the cursor (a = b = c = -1)
    'gift': (GOAL_GIVE_GIFT_SOLO, 'toy:Blue Dog Brush@600,560', CURSOR, CALICO, ()),
    'gift-dog': (GOAL_GIVE_GIFT_SOLO, 'toy:Blue Dog Brush@600,560', CURSOR, BULLDOG, ()),
    'gift-held': (GOAL_GIVE_GIFT_SOLO, 'toy:Blue Dog Brush@600,560', CURSOR, CALICO, ()),
    'gift-swat': (GOAL_GIVE_GIFT_SOLO, 'hosted:Coal Bag', CURSOR, CALICO, ()),
    # ChewOnSprite as its Filter makes it: the toy, sp2 empty
    'chew': (GOAL_CHEW_ON_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, ()),
    'chew-held': (GOAL_CHEW_ON_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, ()),
    'chew-dog': (GOAL_CHEW_ON_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, BULLDOG, ()),
    # PlayWithSprite: the toy, sp2 empty
    'play': (GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, ()),
    'play-held': (GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, ()),
    'play-dog': (GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, BULLDOG, ()),
    'play-dog-held': (GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, BULLDOG, ()),
    # SharpenClawsOnSprite: the point sprite +0x4AF0 on a spot (as on area region 9; no toy has a
    # Ledge in the port), right above the pet (see SELFTEST_SETUP)
    'sharpen-here': (GOAL_SHARPEN_CLAWS_ON_SPRITE, 'point:515,548', EMPTY, CALICO, ()),
    # ChaseSprite: a toy (not a pet: plan step 1, the run after it)
    'chase': (GOAL_CHASE_SPRITE, 'toy:Blue Dog Brush@700,560', EMPTY, BULLDOG, ()),
    # ChaseSprite as its Filter makes it: sp1 empty, sp2 another pet (a calico without a brain)
    'chase-pet': (GOAL_CHASE_SPRITE, EMPTY, 'pet:1', BULLDOG, ()),
    # SniffSprite (dogs): the toy
    'sniff': (GOAL_SNIFF_SPRITE, 'toy:Blue Dog Brush@650,560', EMPTY, BULLDOG, ()),
}
# test-only scene additions made before the warm-up ticks: (run)
SELFTEST_PREP = {
    # a Coal Bag (Snow_Scene's container toy) in front of the pet: its coal is in a container
    'fetch-swat': lambda run: run.make_toy("Coal Bag", (440, 610)),
    'fetch-swat-dog': lambda run: run.make_toy("Coal Bag", (440, 610)),
    'gift-swat': lambda run: run.make_toy("Coal Bag", (440, 610)),
}
# test-only scene additions made after the pet: (run)
SELFTEST_PREP_AFTER = {
    # a second pet (no brain: it plays nothing) for the chase
    'chase-pet': lambda run: run.add_pet(os.path.join(_scene_root(), 'res', CALICO), [], (760, 600)),
}
# variants that end before the goal leaves slot 0: (brain, goal token) -> done
SELFTEST_STOP = {
    # the container branch is over once GoalPlayFetch restarts as a fetch (plan 0x42); the fetch
    # itself is the 'fetch' variants' (a pounce from the floor loops in the port: see the notes)
    'fetch-swat': lambda b, g: g.pt.plan == PLAN_PLAY_FETCH,
    'fetch-swat-dog': lambda b, g: g.pt.plan == PLAN_PLAY_FETCH,
}
def _setup_fetch(b, toy):
    """The pet holds the toy in its mouth (PlanPlayFetch 3.0 -> step 5)."""
    b.attach_sprite(toy, b.map_from_uball(3), 0, -1, 0, 1, 0)


def _scene_root():
    import scene as S
    return S.ROOT


def _setup_face(b, heading):
    """PORT (test only): turn the pet (+0x31F8) so that its heading +0x32DC is `heading`."""
    b.vm.nbs['rot'] = norm_angle(b.vm.nbs['rot'] + heading - b.get_sprite_rotation1(b.sprite))
    b.vm.nbs['heading'] = heading
    b.f31F8 = b.vm.nbs['rot']


# test-only setups run (untraced) before the goal is added: (brain, sp1, sp2)
SELFTEST_SETUP = {
    # the cat already holds the toy in its mouth: PlanStalkAttackSprite starts at step 11
    'stalk-held': lambda b, sp1, sp2: b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, 0, 1, 0),
    # the pet brings the toy back: PlanPlayFetch 3.0 -> step 5 (a pounce from the floor misses
    # in the port: see docs/reverse-engineering/notes/goalexec.md)
    'fetch': lambda b, sp1, sp2: _setup_fetch(b, sp1),
    'fetch-dog': lambda b, sp1, sp2: _setup_fetch(b, sp1),
    # the gift is already in the mouth: mode 2, plan 6 BringSpriteToSprite
    'gift-held': lambda b, sp1, sp2: b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, 0, 1, 0),
    # the toy is in the mouth (+0x330C): mode 2, plan 0x10 / 0x43 / 6 straight away
    'chew-held': lambda b, sp1, sp2: b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, 0, 1, 0),
    'play-held': lambda b, sp1, sp2: b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, 0, 1, 0),
    'play-dog-held': lambda b, sp1, sp2: b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, 0, 1, 0),
    # PORT (test only): the cat already faces away from the viewer, under the spot, so that the walk
    # of PlanSharpenClawsOnSprite 0.0 (arrival heading window 100..-100) is over at once
    'sharpen-here': lambda b, sp1, sp2: _setup_face(b, 0x70),
}
QUIET_EVENTS = {'setHeadTracking', 'fudger.setAimTarget'}


def _trace_rng(rng, log):
    """Wrap rng.rand to log (who, value) for every draw: `who` is the function of this module that
    drew (through crand / percentChance / rand2 / PickFrom4), None for draws made elsewhere
    (animation, walking, sensors, filters...)."""
    orig = rng.rand
    me = globals()

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2', 'rand', 'percent_chance',
                                                       'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and f.f_globals is me else None
        log.append((who, v))
        return v
    rng.rand = rand


def _fmt_draws(ds):
    own = ['%s=%d' % (w, v) for w, v in ds if w is not None]
    n = sum(1 for w, v in ds if w is None)
    return ' '.join(own + (['+%d other' % n] if n else [])) or '-'


# Variants whose goal runs past the default 1500 ticks (chew seed 1 ends at t2112, chew-dog at t1512
# since HandleRewarded's percentChance(95) draw is made).
SELFTEST_TICKS = {'chew': 3000, 'chew-dog': 3000}


def selftest_goal(name, seed=1, ticks=1500, warm=3, cursor=(600, 560), verbose=True):
    """Force goal `name` (SELFTEST_GOALS) on a calico in Family_Room and run until it ends."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, sp1, sp2, lnz, forced = SELFTEST_GOALS[name][:5]
    gargs = SELFTEST_GOALS[name][5] if len(SELFTEST_GOALS[name]) > 5 else None
    run = SA.SceneRun('Family_Room', None, seed)
    if name in SELFTEST_PREP:
        SELFTEST_PREP[name](run)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = pet.brain
    b.init_goalexec()
    b.know_run_toys()
    if name in SELFTEST_PREP_AFTER:
        SELFTEST_PREP_AFTER[name](run)
    if forced:
        mt = b.map_trait_to_range

        def map_trait_to_range(trait, lo, hi):
            return 100 if trait in forced else mt(trait, lo, hi)
        b.map_trait_to_range = map_trait_to_range
    # PORT (test only): a cursor somewhere on the floor (petbrain's stand-in rect is all 0).
    b.cursor_rect = [cursor[0] - 16, cursor[1] - 16, cursor[0] + 16, cursor[1] + 16]
    for _ in range(warm):
        run.step()
    draws = []
    _trace_rng(b.rng, draws)
    nev = len(b.vm.events)
    nrun = len(run.events)
    sp1 = _selftest_sprite(b, sp1)
    sp2 = _selftest_sprite(b, sp2)
    if name in SELFTEST_SETUP:
        SELFTEST_SETUP[name](b, sp1, sp2)
    b.gm.add_goal(GM.GoalToken(goal, 100, sp1, sp2, *(gargs(b) if gargs else ())))
    g = b.gm.goals[0]
    d_add = len(draws)
    out = {'goal': name, 'seed': seed, 'added': g.goal == goal, 'plans': [], 'states': [],
           'events': [], 'end': None, 'draws': 0}
    if verbose:
        print('== %s (goal %d, %s%s) seed %d: slot 0 = goal %d prio %d status %d plan %d | AddGoal '
              'draws %s' % (name, goal, lnz.split('/')[1], ', MapTraitToRange of traits %s forced to 100' % (forced,)
                            if forced else '', seed, g.goal, g.priority, g.status, g.pt.plan,
                            _fmt_draws(draws)))
    last = None
    for t in range(ticks):
        d0 = len(draws) if t else d_add
        if t:
            run.step()
        g = b.gm.goals[0]
        key = (g.goal, g.status, g.pt.plan, g.pt.step, b.sm.cur)
        # the pet's VM events go to run.events at the end of its step (petsprite); before the first
        # step (t0: AddGoal's nested UpdateGoals) they are still in the VM
        if t == 0:
            raw = b.vm.events[nev:]
            nev = len(b.vm.events)
        else:
            raw = [list(a) for (_tk, _id, what, a) in run.events[nrun:] if what == 'pet'][nev:]
            nev = 0
            nrun = len(run.events)
        evs = [e for e in raw if e and e[0] == 'brain' and e[1] not in QUIET_EVENTS]
        for e in evs:
            out['events'].append((t, e[1:]))
            if e[1] == 'newState':
                out['states'].append(e[2])
        if g.goal == goal and g.pt.plan not in out['plans']:
            out['plans'].append(g.pt.plan)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or evs or own):
            print('  t%-4d goal %3d st %d plan %3d step %2d.%d state %2d | %s | draws %s' % (
                t, g.goal, g.status, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4),
                b.sm.cur, ' '.join(_fmt_ev(e) for e in evs),
                _fmt_draws(draws[d0:])))
        last = key
        if t and (g.goal != goal or (name in SELFTEST_STOP and SELFTEST_STOP[name](b, g))):
            out['end'] = t
            break
    out['draws'] = len(draws)
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


def _selftest_sprite(b, sp):
    """'toy:<name>' -> that toy of the scene (GetAllToys order); 'point:x,y' -> the point sprite
    +0x4AF0 put there; 'pet:<n>' -> the run's pet n; 'toy:<name>@x,y' also moves it there (PORT, test only: with the steering fudgers idle a stalking cat does not turn to a toy
    behind it, so the toy is put in front of it, on the floor); anything else as it is."""
    if isinstance(sp, str) and sp.startswith('pet:'):         # another pet of the run
        return b.pet.run.props[sp]
    if isinstance(sp, str) and sp.startswith('point:'):       # the point sprite +0x4AF0 at x,y
        x, y = (int(v) for v in sp[6:].split(','))
        b.f4AF0.place(x, y)
        return b.f4AF0
    if isinstance(sp, str) and sp.startswith('hosted:'):
        for t in b.get_all_toys(None):
            if isinstance(t, dict) and t.get('toy') == sp[7:] and t.get('vars', {}).get('hosted'):
                return t['vars']['hosted'][0]
        raise KeyError(sp)
    if isinstance(sp, str) and sp.startswith('toy:'):
        name, _, at = sp[4:].partition('@')
        for t in b.get_all_toys(None):
            if isinstance(t, dict) and t.get('toy') == name:
                if at:
                    x, y = (int(v) for v in at.split(','))
                    r = t['rect']
                    dx = x - GM.c_div(r[0] + r[2], 2)
                    dy = y - GM.c_div(r[1] + r[3], 2)
                    t['rect'] = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
                    v = t.get('vars', {})
                    if 's3C08' in v:                  # toyphys: on the floor, off its ledge
                        v['s3C08'] = list(t['rect'])
                        v['s367C'] = None
                        v['s3680'] = [0, 0, 0, 0]
                        v['s3C18'] = 1                # resting on the floor
                        v['s3BD8'] = 0.0
                        v['s3BF8'] = 0.0
                        v['s3C00'] = 0.0
                return t
        raise KeyError(sp)
    return sp


def _fmt_ev(e):
    def f(x):
        if isinstance(x, dict):
            return x.get('id', '?')
        if isinstance(x, (list, tuple)):
            return '(' + ','.join(f(y) for y in x) + ')'
        return str(x)
    return '[' + ' '.join(f(x) for x in e[1:]) + ']'


# the default runs (sniff: seed 1 draws the 20 % for PlanSniffSprite's step 2, which has no end, OB-320):
# every variant with seed 1 (MarkTerritory's circling walk fails there at 1.3),
# plus MarkTerritory seed 3, which marks, and the seeds below for the variants whose seed 1 path is
# a dull one (stalk: seed 1 misses every pounce, 6 catches; stalk-far: 22 reaches PreStalking;
# fetch-dog: 13 takes the dog's step 8, PlayDogAction4(0x149)).  (Since ChewOnSprite, PlayWithSprite,
# ChaseSprite and SniffSprite execute, the warm-up ticks' free goal (a bulldog's seed 1 SniffSprite,
# a calico's seed 2 ChewOnSprite) changes what follows: fetch-swat-dog 9 and gift-dog 4 replace
# 2 and 1, whose swat / walk to the cursor no longer end.)  PlayWithSprite's mode 3 (plan 6, a
# walk to the cursor) can outlast the run (as gift-held seed 1; docs/reverse-engineering/notes/behave.md): play 4 swats, stalks and brings
# the toy, 7 swats, stalks and plays with it (plan 0x43; 6 did, until a toy the pet lets go in its own Host sent
# event 3, tools/toybeh/_grab.py host_eopen3: it now ends in plan 6); play-held 1 brings it, 3 plays; play-dog 1
# captures and brings, 2 captures and plays; play-dog-held 3 brings, 4 plays
DEFAULT_SEEDS = {'sniff': (3,), 'stalk': (1, 6), 'stalk-far': (22,), 'fetch-dog': (1, 13), 'fetch-swat': (2, 8),
                 'fetch-swat-dog': (9,), 'gift-dog': (4,), 'gift-held': (2, 3), 'gift-swat': (2,),
                 'play': (4, 7), 'play-held': (1, 3), 'play-dog': (1, 2), 'play-dog-held': (3, 4)}
DEFAULT_RUNS = ([(n, sd) for n in SELFTEST_GOALS for sd in DEFAULT_SEEDS.get(n, (1,))]
                + [('markterritory', 3)])


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    runs = ([(n, sd) for n in (names or list(SELFTEST_GOALS)) for sd in (seeds or [1])]
            if names or seeds else DEFAULT_RUNS)
    ok = True
    for name, seed in runs:
        r = selftest_goal(name, seed, ticks=SELFTEST_TICKS.get(name, 1500))
        print('  -> added %s, plans %s, states %s, ended at tick %s, %d draws' % (
            r['added'], r['plans'], r['states'], r['end'], r['draws']))
        if not r['added'] or r['end'] is None:
            ok = False
    print('OK' if ok else 'SOME GOAL DID NOT RUN TO ITS END')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
