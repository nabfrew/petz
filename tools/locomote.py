#!/usr/bin/env python3
"""Walking: the pet's locomotion states, the plan primitives that start them and GoToSprite
(docs/reverse-engineering/notes/locomote.md).  Transcribed from the disassembly of `Petz 4.exe`:

  states  3 StateLocomote::Execute 0x004C2210, 4 StatePerformLocomote::Execute 0x004C26A0,
          6 StateSpinOnAFoot::Execute 0x004C4E00, 7 StateTripAndSkid::Execute 0x004C4F70,
          8 StateWaitBelowHorizon::Execute 0x004C5100
  plan    35 PlanGoToSprite::Execute 0x004F9560
  goal    35 GoalGoToSprite (Filter 0x004DC390 stub, Execute 0x004DC3A0)
  plan primitives  LocomoteToPoint2 0x0048F040 (vslot 0x6A0), LocomoteToSprite1 0x0048F0B0 (0x6A4),
                   ResetLocomoteVariables0 0x00490190 (0x72C)
  pet helpers  GetSpriteScreenArea 0x004C60D0, IsLocomotionTargetReached 0x004C5B70,
          CheckForCustomLocomoteConditions 0x004C6460, CheckForBlendAlign 0x004C69A0,
          BumpAnyToys 0x004C61A0, Start/StopLocomotionLayering 0x004C6D60 / 0x004C6E30,
          DoLocomoteHeadTracking 0x004C6F00, GetNumFramesInJumpOrSkid 0x004C6640,
          GetMyLocomoteFuturePt 0x004C6D20, PetGetsTiredAndHungry 0x0051A830,
          MakeVocalSound 0x0050B260, MapFromUNeutral 0x0051A6B0, and the CharacterSprite geometry
          they call (GetSpriteLocation1, GetSpriteDrawRect1, PtToPtAngle, GetAngleBetweenSprites2,
          GetAndrewFuturePoint, ProjectPoint, IsPointAboveHorizon1, MapTraitToRange ...).

Conventions as in tools/petbrain.py: states `state_x(b, enter, exit_)`, plans `plan_x(b, pt)`,
goals `goal_x_execute(b, g)` / `goal_x_filter(b, context, event, sp1, sp2)`; registries STATES,
PLANS, GOAL_FILTERS, GOAL_EXECUTES to merge into petbrain's.  `b` is a petbrain.Brain that also
inherits LocomoteMixin (call `b.init_locomote()` after Brain.__init__).  Every rand() draw is made
in the original's order (crand / percent_chance / rand2 / PickFrom2/3).  Field names carry the
PetSprite offset they stand for.  What the port cannot know yet is a `PORT:` stand-in that logs
`b.ev(...)`.

Self-test: `python tools/locomote.py [seed]` walks a fake pet (fake VM) to a toy through
GoalGoToSprite -> PlanGoToSprite -> StateLocomote -> StatePerformLocomote and prints the trace.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import spritesearch as SS  # noqa: E402
from shell import post_photo  # noqa: E402
import fdlibm  # noqa: E402  PORT: fdlibm (= V8 Math) instead of the x87 fsin/fcos/fpatan

# as in tools/petbrain.py (not imported from it: petbrain imports this module)
EMPTY = None          # g_EmptySprite
CURSOR = 'cursor'     # g_CursorSprite


def crand(rng, n):
    """(rand() >> 2) % n."""
    return (rng.rand() >> 2) % n

ST_METASCRIPT = 1
ST_LOCOMOTE = 3
ST_PERFORM_LOCOMOTE = 4
ST_SPIN_ON_A_FOOT = 6
ST_TRIP_AND_SKID = 7
ST_WAIT_BELOW_HORIZON = 8
PLAN_GO_TO_SPRITE = 0x23
PLAN_SWITCH_SPRITE = 0x62        # its steps 0x24/0x25, 0x2C/0x2D/0x30/0x31, 0x34/0x35 change walking
GOAL_ENTER_PET_DOOR = 0x1A
GOAL_GO_TO_SPRITE = 0x23
GOAL_METASCRIPT = 0x3A
GOAL_TRAIN_TRICKS = 0x67

END = 0x40000063                 # script endPos
V_SET_FUDGER_RATE = 0x40000039   # setFudgerRate(f, #)
V_SET_FUDGER_TARGET = 0x4000003A  # setFudgerTarget(f, #)
V_TARGET_SPRITE = 0x40000061     # targetSprite(o, #, #, #)

FUDGER_ROTATION = 0x1E0          # ScriptSprite +0x1E0 "rotation" fudger (BallState +0x40 = +0x31F8)
ADULT_AGE = 0x1E                 # PetzInfo::GetAdultAge 0x00556C70 (biorhythm 8 = age)
JUVENILE_AGE = 0x0C              # PetzInfo::GetJuvenileAge 0x00556BD0
SPEED_FAST = 5.0                 # double 0x0059ABA8, compared with AlpoSprite::GetSpeed (+0x3BD8)
NO_ANGLE = 0x7FFF                # PtToPtAngle of two equal points

# MapFromUNeutral 0x0051A6B0 (vslot 0x8B0): neutral-pose index -> the species' pose id
# (cat table 0x0062C014, dog table 0x0062C088; 29 entries).
U_NEUTRAL = (
    (-1, 130, 116, 116, 67, 146, -1, -1, 148, 40, 40, 130, 24, 129, 122, 170, 172, 174, 175, 176,
     177, 12, 61, 118, 1, 5, -1, 163, 166),
    (-1, 61, 47, 49, 25, 67, 105, 95, 74, 17, 18, 37, -1, 60, 57, 70, 0, 81, 82, 91, 92, 6, 53,
     52, 125, 150, 66, -1, -1),
)

# InitMath 0x0046BAB0: theSinTable 0x00641078 / theCosTable 0x0064147C, index -128..128
_PI = 3.141592653589793
TWO_PI = 6.283185307179586       # double 0x0059D520 -> 0x00643480 (static init 0x0052E3D0)


def xround(v):
    """The inline x87 rounding (fcom 0 / _ftol / compare 0.5): half away from zero."""
    if v > 0.0:
        n = int(v)
        return n if v - n < 0.5 else n + 1
    if v < 0.0:
        n = int(v)
        return n if n - v < 0.5 else n - 1
    return 0


SIN = {i - 128: xround(fdlibm.sin(float(i - 128) * _PI * 0.0078125) * 256.0) for i in range(257)}
COS = {i - 128: xround(fdlibm.cos(float(i - 128) * _PI * 0.0078125) * 256.0) for i in range(257)}


def cdiv(a, b):
    """C integer division (truncates toward zero)."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b >= 0) else -q


def norm_angle(a):
    """NormalizeAngleFunc 0x0046BC80 -> [-128, 128] (256 units a turn)."""
    if a < -0x80:
        a += (((0x7F - a) & 0xFFFFFFFF) >> 8) << 8
    if a > 0x80:
        a -= (((a + 0x7F) & 0xFFFFFFFF) >> 8) << 8
    return a


def round_dist(dx, dy):
    """The inline round(sqrt(dx*dx + dy*dy)) (fild / fsqrt / _ftol / +0.5 compare)."""
    return xround(math.sqrt(float(dx * dx + dy * dy)))


def pt_to_pt_angle(p1, p2):
    """CharacterSprite::PtToPtAngle 0x0052F350 (vslot 0x380): dx = p1.x - p2.x, dy = p1.y - p2.y;
    both 0 -> 0x7FFF; else Normalize(round(atan2(dy, dx) * 256 / 2pi) + 0x40)."""
    dx = p1[0] - p2[0]
    dy = p1[1] - p2[1]
    if dx == 0 and dy == 0:
        return NO_ANGLE
    v = fdlibm.atan2(float(dy), float(dx)) * 256.0 / TWO_PI
    return norm_angle(xround(v) + 0x40)


def _angle_or_0(a):
    return 0 if a == NO_ANGLE else a


def andrew_future_point(n, p1, p2):
    """CharacterSprite::GetAndrewFuturePoint 0x005309D0 (vslot 0x3E0): p1 + n * (p1 - p2)."""
    return (p1[0] + n * (p1[0] - p2[0]), p1[1] + n * (p1[1] - p2[1]))


def project_point(p, angle, dist):
    """ProjectPoint 0x0046BDA0 (cdecl): x -= sin[a] * d / 256, y += cos[a] * d / 256 (C division).
    The table index is a - 256 above 0x80 but -256 - a below -0x80 (a sign bug, kept)."""
    def idx(a):
        if a > 0x80:
            return a - 0x100
        if a < -0x80:
            return -0x100 - a
        return a
    i = idx(angle)
    x = p[0] - cdiv(SIN[i] * dist, 256)
    y = p[1] + cdiv(COS[i] * dist, 256)
    return (x, y)


def pick_from2(b, x, y):
    """PickFrom2 0x0046BF20: one draw, (rand() >> 2) % 2: 0 -> x, 1 -> y."""
    return x if crand(b.rng, 2) == 0 else y


def pick_from3(b, x, y, z):
    """PickFrom3 0x0046BF50: one draw, (rand() >> 2) % 3: 0 -> x, 1 -> y, 2 -> z."""
    r = crand(b.rng, 3)
    return x if r == 0 else (y if r == 1 else z)


def pt_in_rect(p, r):
    """XTRect::Contains (half-open): x0 <= x < x1, y0 <= y < y1."""
    return r[0] <= p[0] < r[2] and r[1] <= p[1] < r[3]


def rects_overlap(a, b):
    """The inline strict rect overlap: a.x0 < b.x1, a.y0 < b.y1, a.x1 > b.x0, a.y1 > b.y0."""
    return a[0] < b[2] and a[1] < b[3] and a[2] > b[0] and a[3] > b[1]


class PointSprite:
    """The pet's internal XSprites used as walk targets: +0x4AE0 (the point target of
    LocomoteToPoint2 and every off-screen / below-horizon / dock-offset stand-in), +0x4B00 (the
    walk-around-the-case point), +0x4AF0 (the dock point of PlanGoToSprite step 3).  They are Sprite_Util
    objects (InitUtil 0x00566FE0: Oberon::AddAlpo puts them in the area without a name, so their host is an
    Area), of no size."""

    def __init__(self, name, token, owner=None):
        self.owner = owner         # the pet's Brain
        self.name = name
        self.token = token          # word +0x3698 (PORT: made-up sprite tokens)
        self.rect = [0, 0, 0, 0]

    def place(self, x, y):
        """vslot 0x38(&out, x, y) AlpoSprite::SetDrawPoint 0x00522220: its ClipToPlaypen (0x005222B5) keeps the point
        in the current area's GetWorldBoundary, right, bottom, left, top (0x00522642..0x005226AE)."""
        run = getattr(getattr(self.owner, 'pet', None), 'run', None)
        if hasattr(run, 'name'):                  # (not the tests' stand-ins)
            from toybeh._foley import world_boundary
            bl, bt, br, bb = world_boundary(run)
            x, y = max(min(x, br), bl), max(min(y, bb), bt)
        self.rect = [x, y, x, y]

    def __repr__(self):
        return '<%s %d,%d>' % (self.name, self.rect[0], self.rect[1])


# --------------------------------------------------------------------------------------------
class LocomoteMixin:
    """PetSprite members the walking code needs that petbrain.Brain does not have.  Call
    init_locomote() once after Brain.__init__.  Sprite arguments follow petbrain: EMPTY (None) is
    g_EmptySprite, CURSOR the cursor, `self.sprite` this pet, other sprites are scene dicts
    ({'rect', 'token', 'speed', 'pet', ...}) or PointSprite."""

    def init_locomote(self):
        """The fields ResetLocomoteVariables0 does not set, with their constructor / Init values."""
        # PetzInternals::Init 0x0054CD80 (PetzInternals at +0x3E08)
        self.f3E08 = 0x82         # +0x3E08 nominal pet width (also the targetSprite verb's 2nd arg)
        self.f3E0C = 0x46         # +0x3E0C nominal pet height
        self.f3E24 = 0            # +0x3E24 PerformLocomote tick counter (PetzInternals +0x1C)
        # internal walk-target sprites
        self.f4AE0 = PointSprite('pt4AE0', 0x4AE, self)
        self.f4B00 = PointSprite('pt4B00', 0x4B0, self)
        if getattr(self, 'f4AF0', None) is None:
            self.f4AF0 = PointSprite('pt4AF0', 0x4AF, self)
        # PerformLocomote's per-walk state
        self.f3C68 = 0            # byte: CheckForBlendAlign found a close future point
        self.f3C6C = 0            # closest future-point distance (CheckForBlendAlign)
        self.f3C70 = 0            # closest dry-run ball distance (CheckForBlendAlign)
        self.f3CB8 = 0            # ball index for the blend align (MapFromUBall(3) by default)
        self.f3D8C = 0            # byte: blend align found (read by the blend-dock states, TBD)
        self.f3DC4 = 0            # the gait UAction chosen this cycle (0 = none / handled)
        self.f3DD8 = None         # the walk target sprite (XTSmartPtr +0x3DCC -> pointer +0x3DD8)
        self.f3DD8_null = True    # None there is NULL (walk to the point +0x3CCC), else g_EmptySprite
        self.look_at_none()       # head-track override sprite (XTSmartPtr +0x3DDC -> +0x3DE8)
        self.f4B9C = 0            # StateWaitBelowHorizon: script runs so far
        self.f4BA4 = 0            # StateSpinOnAFoot: signed angle still to turn
        self.f4928 = 0            # HandleCaseZSort: 1 the hand met the case's bottom edge from below, 2 from above
        self.f3F38 = None         # the catnip eaten (goalsolo.pet_just_ate_something): its foley (5, -1)
        self.control_sprite = None    # vslot 0x100 GetControlSprite (PORT: none)
        self.reset_locomote_variables0()

    @property
    def cursor_rect(self):
        """g_CursorSprite's draw rect (vslot 0x28, +0x140): the run's (sceneanim.SceneRun.cursor_rect,
        a 0-size rect PetModule::DoDrawFrame 0x0056F3C0 puts on the cursor every frame)."""
        r = getattr(self.pet.run, 'cursor_rect', None)
        return list(r) if r is not None else [0, 0, 0, 0]

    @cursor_rect.setter
    def cursor_rect(self, r):
        """PORT (self-tests only): put the cursor at the rect's centre, as a mouse move does
        (SceneRun.move: the next frame's g_ShlGlobals+0x2F8 / +0x2FC and the cursor sprite)."""
        run = self.pet.run
        x, y = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        if hasattr(run, 'move'):
            run.move(x, y)
        if hasattr(run, 'set_cursor_draw_point'):
            run.set_cursor_draw_point(x, y)

    # the eyelids +0x3228 / +0x322C are BallState +0x70 / +0x74 (scriptvm's nbs['lids'])
    @property
    def f3228(self):
        return self.vm.nbs['lids'][0]

    @property
    def f322C(self):
        return self.vm.nbs['lids'][1]

    # -- ResetLocomoteVariables0 and the plan primitives ---------------------------------------
    def reset_locomote_variables0(self):
        """PetSprite::ResetLocomoteVariables0 0x00490190 (vslot 0x72C): the locomotion parameter
        block +0x3D60..+0x3DE8, set by plans before LocomoteTo*."""
        self.f3D60 = self.f3E08   # arrival distance (beyond both half widths, unless +0x3D80)
        self.f3D64 = -0x80        # arrival heading window low (GetSpriteRotation1)
        self.f3D68 = 0x80         # arrival heading window high
        self.f3D6C = 0x80         # max |heading - angle to the target| on arrival
        self.f3D70 = 1            # wanted screen area (GetSpriteScreenArea): 1 fully on screen
        self.f3D74 = 0            # byte: StateLocomote pushes a gait-start UAction
        self.f3D75 = 1            # byte: "social" (+0x3EA4) while walking
        self.f3D76 = 0            # byte: always run (0x13/0x14)
        self.f3D77 = 0            # byte: run when the target is fast; long walk from 250
        self.f3D78 = 0            # byte: never arrive before one gait was pushed
        self.f3D79 = 0            # byte: arrival needs the rects to overlap
        self.f3D7C = 10000        # max target speed on arrival
        self.f3D80 = 0            # byte: arrival distance is centre to centre
        self.f3D81 = 0            # byte: a below-horizon target is not waited for (state 8)
        self.f3D84 = 0            # PetSoundType made while walking (0 = MakeVocalSound at 3 %)
        self.f3D88 = 0            # walk mode: 1 SniffPet, 2 PlayFetch, 3 RideOnSprite, 4 Mark /
        #   Sniff, 5 Sniff, 6 ScarePet / LureMouse, 7 ScarePet / SwitchSprite, 8 HideBehind, 9 Carry
        self.f3D8C = 0
        self.f3D90 = -1           # UAction for the catch / intercept (0x53), read by PlayFetch
        self.f3D94 = 0            # this tick's own location (x, y)
        self.f3D98 = 0
        self.f3D9C = 0            # last tick's own location
        self.f3DA0 = 0
        self.f3DA8 = 0            # SetHeadTracking mode for the target
        self.f3DAC = 0            # dock offset (ProjectPointGivenRotation off.x: across, off.y: along)
        self.f3DB0 = 0
        self.f3DB4 = self.map_from_uball(0)   # ball of a pet target to walk to (UBall 0 = none)
        self.f3CB8 = self.map_from_uball(3)   # own ball for the blend align
        self.f3DB8 = 1            # byte: locomotion layering allowed
        self.f3DBC = 0            # the layered UAction while walking (0x67/0x6A/0x6D/0x70)
        self.f3DC0 = 0            # the layered UAction now running
        self.f3DC4 = 0
        self.f3DC8 = 0            # byte: walking around the case (target +0x4B00)
        self.look_at_none()       # +0x3DE8

    def locomote_to_point2(self, x, y):
        """PetSprite::LocomoteToPoint2 0x0048F040 (vslot 0x6A0)."""
        self.f3CCC = [x, y]
        self.f3DD8 = None
        self.f3DD8_null = True
        self.reset_stack(0, 5)
        self.new_state(ST_LOCOMOTE)

    def locomote_to_sprite1(self, sp):
        """PetSprite::LocomoteToSprite1 0x0048F0B0 (vslot 0x6A4): the point +0x3CCC is left as it is.
        sp a pointer as it is (a token's p1 / p2): GM.NULL walks to that point, None is g_EmptySprite and walks to it."""
        self.f3DD8_null = sp is GM.NULL
        self.f3DD8 = None if sp is GM.NULL else sp
        self.reset_stack(0, 5)
        self.new_state(ST_LOCOMOTE)

    # -- species / personality / biorhythms ------------------------------------------------------
    def map_from_uneutral(self, n):
        """PetSprite::MapFromUNeutral 0x0051A6B0 (vslot 0x8B0)."""
        return U_NEUTRAL[self.adj_species][n]

    def get_trait_value(self, trait):
        """Personality::GetBehavioralAttitude(trait) value (DataValue +4 + +0x14).
        PORT: Personality is not ported; 50 for every trait."""
        return 50

    def get_trait_value2(self, sp, trait):
        """CharacterSprite::GetTraitValue2(CharacterSprite const *, BehaviorTrait) 0x00531BB0
        (vslot 0x418): sp's Personality (vslot 0x2F0) GetBehavioralAttitude(trait), +4 + +0x14.
        PORT: every pet's traits are get_trait_value's."""
        return self.get_trait_value(trait)

    def map_trait_to_range(self, trait, lo, hi):
        """CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414): v = the trait value;
        hi > lo: lo + ftol((hi - lo) * v * 0.01); else hi + ftol((lo - hi) * (1 - v * 0.01))."""
        v = self.get_trait_value(trait)
        if hi > lo:
            return int(float(hi - lo) * (float(v) * 0.01)) + lo
        return int(float(lo - hi) * (1.0 - float(v) * 0.01)) + hi

    def sprite_attitude_state(self, n):
        """Allele::PickState 0x00539D20 of Personality::GetSpriteAttitude 0x004CD990(n): the index
        of the lowest set bit of the allele value (-1 for -1).  No rand().  PORT: 0."""
        return 0

    def get_biorhythm(self, n):
        """XBrain[n] (PetzInfo +0x4B74 -> +0x9B0, 0x2C each) vslot 0xC = GetPetBiorhythm2(self, n)."""
        return self.get_pet_biorhythm2(n)

    def petzinfo_5BB8C(self):
        """dword PetzInfo(+0x4B74)+0x5BB8C, the unborn baby: a pregnant pet walks with the
        slow gaits 9 / 0xF, as a fat one does."""
        return getattr(getattr(self, 'petzinfo', None), 'f5BB8C', 0)

    def emotion_toward(self, n, sp):
        """(+0x3D58) vslot 0x1C(n, sp): emotion n toward a sprite.  PORT: 0."""
        return 0

    def sprite_adj_value(self, sp, n):
        """sp vslot 0x18C GetAdjValue(n) (AlpoSprite::GetAdjValue 0x00520730, spritesearch.get_adj).
        PORT: 0 for what is not a scene dict."""
        if isinstance(sp, dict):
            return SS.get_adj(sp, n)
        return 0

    def _asleep(self):
        """PetSprite::AreWeAsleep 0x0051B4B0 (vslot 0x314)."""
        return GM.are_we_asleep(self) if self.gm is not None else False

    def _goal_non_interruptible(self):
        """`GetActiveGoal() && GetActiveGoal()->byte +0x17` (vslot 0x904)."""
        g = GM.get_active_goal(self) if self.gm is not None else None
        return g is not None and g.f17 != 0

    # -- sprite geometry (CharacterSprite) -------------------------------------------------------
    def screen(self):
        """g_ShlGlobals+0x2AC..+0x2B8 (left, top, right, bottom)."""
        return self.vm.env.screen()

    def sprite_rect(self, sp):
        """sp vslot 0x28 GetDrawRect (+0x140).  PORT: scene dicts / PointSprite / this pet."""
        if sp is self.sprite:
            return list(self.pet.s['rect'])
        if isinstance(sp, PointSprite):
            return list(sp.rect)
        if sp is CURSOR:
            return list(self.cursor_rect)
        if isinstance(sp, dict) and 'rect' in sp:
            return list(sp['rect'])
        return [0, 0, 0, 0]

    def draw_point(self, sp):
        """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34): the centre of +0x140 (C division)."""
        r = self.sprite_rect(sp)
        return (cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))

    def _shelf_stand_in(self):
        """The sprite GetSpriteLocation1 / DrawRect1 use for a sprite in a minimized shelf:
        (g_ShlGlobals+0x274 && +0x30) ? the case : g_Adpt_ptr 0x00643D94.  PORT: the case (a
        minimized case and the Adoption Center's shell without its pets: never together)."""
        return self.g_case_ptr()

    def get_sprite_location1(self, sp):
        """CharacterSprite::GetSpriteLocation1 0x0052E630 (vslot 0x31C); None is g_EmptySprite, at (0, 0) (tools/spritesearch.py)."""
        if sp is None:
            return (0, 0)
        if self.is_sprite_in_shelf1(sp) and self.is_shelf_minimized():
            return self.draw_point(self._shelf_stand_in())
        return self.draw_point(sp)

    def get_sprite_draw_rect1(self, sp):
        """CharacterSprite::GetSpriteDrawRect1 0x0052E920 (vslot 0x32C); None is g_EmptySprite, its rect empty."""
        if sp is None:
            return [0, 0, 0, 0]
        if self.is_sprite_in_shelf1(sp) and self.is_shelf_minimized():
            x, y = self.draw_point(self._shelf_stand_in())
            return [x - 10, y - 10, x + 10, y + 10]
        return self.sprite_rect(sp)

    def is_sprite_in_shelf1(self, sp):
        """CharacterSprite::IsSpriteInShelf1 0x0052ECA0 (vslot 0x34C): a mouse -> its state 1;
        else IsShelfHere0 and the sprite's host is the case (tools/spritesearch.py)."""
        if sp is None:
            return False
        if isinstance(sp, dict) and sp.get('mouse'):
            return sp.get('state') == 1
        return SS.is_sprite_in_shelf(self, sp)

    def is_this_a_pet(self, sp):
        """sp vslot 0x270 IsThisAPet."""
        return sp is self.sprite or (isinstance(sp, dict) and sp.get('pet') is not None)

    def get_sprite_rotation1(self, sp=None):
        """CharacterSprite::GetSpriteRotation1 0x0052F2C0 (vslot 0x378): a pet -> its heading
        +0x32DC; a mouse -> +0x31F8; else 0.  (sp None = this pet, for petsprite.must_do_horizon.)"""
        if sp is None or sp is self.sprite:
            return self.vm.nbs.get('heading', 0)
        if isinstance(sp, dict):
            if sp.get('pet') is not None:
                return sp['pet'].vm.nbs.get('heading', 0)
            if sp.get('mouse'):
                m = sp.get('mouse_obj')
                return m.vm.nbs.get('rot', 0) if m is not None else sp.get('rot', 0)
        return 0

    def get_angle_between_sprites2(self, a, bsp):
        """CharacterSprite::GetAngleBetweenSprites2 0x0052E6F0 (vslot 0x320):
        PtToPtAngle(loc(b), loc(a)), 0x7FFF -> 0."""
        return _angle_or_0(pt_to_pt_angle(self.get_sprite_location1(bsp),
                                          self.get_sprite_location1(a)))

    def sprite_speed(self, sp):
        """sp vslot 0x280 AlpoSprite::GetSpeed 0x00520CC0 (spritesearch.get_speed: the double +0x3BD8, and
        three toys' own constant); the self-test toy's 'speed'."""
        if isinstance(sp, dict) and 'speed' in sp and 's3BD8' not in (sp.get('vars') or {}):
            return float(sp['speed'])
        return SS.get_speed(self.pet.run, sp)

    def sprite_token(self, sp):
        """word sp+0x3698: the AlpoSprite's session id (LoadInfo +0), the token the targetSprite
        verb takes.  The VM's GetSpritePtrFromGenericType 0x0052FBA0 finds every id >= 100 in
        g_Oberon+0x4C, the list Oberon::AddAlpo 0x0054A3D0 fills with every AlpoSprite (toys, the
        cursor, the Sprite_Util point targets +0x4AE0 / +0x4AF0 / +0x4B00, pets), so the walk's
        targetSprite resolves to its target whatever it is.  PORT: the ids are scriptvm.Env's
        (a PointSprite's made-up token, a pet's s['sid'], else one made up on first use); g_EmptySprite
        (None) gives 0 (no target)."""
        if sp is None:
            return 0
        env = self.vm.env
        if isinstance(sp, PointSprite):
            return env.session_id(sp, sp.token)
        if isinstance(sp, dict) and 'token' in sp:
            return env.session_id(sp, sp['token'])
        if isinstance(sp, dict):
            return env.session_id(sp, sp.get('sid') if isinstance(sp.get('sid'), int) else None)
        return env.session_id(sp)

    def area_horizon_at(self, x, y):
        """[0x643AD0] (the Area) vslot 0x6C GetHorizonAt(&pt) -> y."""
        run = getattr(self.pet, 'run', None)
        if run is None or getattr(run, 'surface', None) is None:
            return 0
        from toybeh._foley import horizon_at
        return horizon_at(run, x, y)

    def is_point_above_horizon1(self, x, y):
        """CharacterSprite::IsPointAboveHorizon1 0x0052F140 (vslot 0x36C): horizon(x, y) > y."""
        return self.area_horizon_at(x, y) > y

    def is_sprite_above_horizon1(self, sp):
        """CharacterSprite::IsSpriteAboveHorizon1 0x0052F0F0 (vslot 0x368)."""
        if sp is None:
            return False
        x, y = self.get_sprite_location1(sp)
        return self.is_point_above_horizon1(x, y)

    def am_i_overlapping_with_sprite1(self, sp):
        """CharacterSprite::AmIOverlappingWithSprite1 0x0052F240 (vslot 0x374)."""
        return rects_overlap(self.sprite_rect(self.sprite), self.get_sprite_draw_rect1(sp))

    def get_ball_point(self, sp, ball):
        """sp vslot 0xF8 GetBallPoint (ScriptSprite::GetBallPoint 0x00459C80 -> XBallz::
        GetBallOffset 0x0042A880 on sp's next BallState and its draw rect +0x140): this pet's or
        another pet's (a run sprite with a PetSprite drawer: its own xb, BallState and rect; the
        ball index is the caller's, as in the original, which never maps it for the other pet).
        A ToySprite3D (t['ballz'], tools/toyballz.py): its own ball.  No draws.  PORT: a sprite
        without ballz (a 2D toy, a point, the cursor) answers its draw point, and a ball index
        outside the other pet's ballz too (the original reads past the array)."""
        if sp is self.sprite and hasattr(self.pet, 'xb'):
            import petsprite
            return petsprite.get_ball_point(self.pet.xb, self.vm.nbs, self.pet.s['rect'], ball)
        body = sp.get('ballz') if isinstance(sp, dict) else None
        if body is not None and body.vm is not None and 0 <= ball < body.xb.nb:
            return body.ball_offset(ball)
        p = sp.get('pet') if isinstance(sp, dict) else None
        if p is not None and hasattr(p, 'xb') and hasattr(p, 'vm'):
            fx = p.xb.get_cartesian(p.vm.nbs)
            if 0 <= ball < len(fx['balls']):
                r = p.s['rect']
                return (fx['balls'][ball][0] - fx['bbox'][0] + r[0], fx['balls'][ball][1] - fx['bbox'][1] + r[1])
        return self.draw_point(sp)

    def get_sprite_draw_point_log(self, sp, i):
        """PetSprite::GetSpriteDrawPointLog 0x0051E530 (vslot 0x978): the centre of the i-th
        logged draw rect (+0x3BA4, count +0x3BA8) when there are more than i, else GetDrawPoint.
        The log (vars 's3BA4', newest first; the cursor's on tools/cursorsprite.py) is written by
        AlpoSprite::RunAlways 0x00521680 (_engine.alpo_run_always); a point sprite has none."""
        if sp is self.sprite:
            sp = self.pet.s
        elif sp is CURSOR:
            run = getattr(self.pet, 'run', None)
            sp = getattr(getattr(run, 'session', None) or run, 'cursor_sprite_state', None)
            sp = {'vars': sp.vars} if sp is not None else None
        log = (sp.get('vars') or {}).get('s3BA4', []) if isinstance(sp, dict) else []
        if len(log) > i:
            r = log[i]
            return (cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        return self.draw_point(sp)

    def project_point_given_rotation(self, p, rot, offx, offy, flag):
        """CharacterSprite::ProjectPointGivenRotation 0x00530A10 (vslot 0x3E4)(p, rot, XTPoint off,
        bool flag): off.x != 0 -> ProjectPoint(p, NormalizeAngle(rot + 0x40), off.x); off.y != 0
        -> ProjectPoint(p, rot, off.y) (rot not normalised); a = PtToPtAngle (vslot 0x380)(the
        result, p); flag and a pet (vslot 0x10) -> +0x3D64 = NormalizeAngle(a - 0x20), +0x3D68 =
        NormalizeAngle(a + 0x20).  No draws.  (StatePerformLocomote passes off = (+0x3DAC,
        +0x3DB0), flag 1; PlanGetFaceToFace 5.0 (0, d), flag 0.)"""
        q = p
        if offx:
            q = project_point(q, norm_angle(rot + 0x40), offx)
        if offy:
            q = project_point(q, rot, offy)
        if flag:
            a = pt_to_pt_angle(q, p)
            self.f3D64 = norm_angle(a - 0x20)
            self.f3D68 = norm_angle(a + 0x20)
        return q

    # -- pet helpers (PetSprite) ---------------------------------------------------------------
    def get_sprite_screen_area(self, sp):
        """PetSprite::GetSpriteScreenArea 0x004C60D0 (vslot 0x520): 1 when the sprite's location
        is at least half the nominal pet size (+0x3E08 / +0x3E0C) inside the screen, 2 inside the
        screen, 3 outside."""
        x, y = self.get_sprite_location1(sp)
        hw = cdiv(self.f3E08, 2)
        hh = cdiv(self.f3E0C, 2)
        L, T, R, B = self.screen()
        if T + hh <= y <= B - hh and L + hw <= x <= R - hw:
            return 1
        if T <= y <= B and L <= x <= R:
            return 2
        return 3

    def is_locomotion_target_reached(self, sp):
        """PetSprite::IsLocomotionTargetReached 0x004C5B70 (vslot 0x524).  While walking around
        the case (+0x3DC8) the window is (+0x3E08, -0x80, 0x80, 0x80) and edge distance; else
        +0x3D60..+0x3D6C and +0x3D80.  Distance (rounded, centre to centre, minus both half widths
        unless +0x3D80) <= limit; facing: a target in the shelf or above the horizon needs
        |rotation| >= 0x40 (turned away), else rotation within [lo, hi (+0x100 when lo > hi)];
        and |Normalize(rotation - PtToPtAngle(me, loc(+0x3DD8)))| <= max angle (note: the angle is
        to +0x3DD8 even when `sp` is another sprite)."""
        if sp is None:
            return False
        if self.f3DC8:
            limit, lo, hi, max_ang, centre = self.f3E08, -0x80, 0x80, 0x80, 0
        else:
            limit, lo, hi, max_ang, centre = self.f3D60, self.f3D64, self.f3D68, self.f3D6C, self.f3D80
        t = self.get_sprite_location1(sp)
        p = self.get_sprite_location1(self.sprite)
        d = round_dist(t[0] - p[0], t[1] - p[1])
        if not centre:
            rt = self.get_sprite_draw_rect1(sp)
            rs = self.get_sprite_draw_rect1(self.sprite)
            d = d - cdiv(rt[2] - rt[0], 2) - cdiv(rs[2] - rs[0], 2)
        if d > limit:
            return False
        if self.is_sprite_in_shelf1(sp) or self.is_sprite_above_horizon1(sp):
            rot = self.get_sprite_rotation1(self.sprite)
            facing = rot >= 0x40 or rot <= -0x40
        else:
            top = hi + 0x100 if lo > hi else hi
            rot = self.get_sprite_rotation1(self.sprite)
            facing = lo <= rot <= top
        tt = self.get_sprite_location1(self.f3DD8)
        a = _angle_or_0(pt_to_pt_angle(p, tt))
        e = abs(norm_angle(self.get_sprite_rotation1(self.sprite) - a))
        return facing and max_ang >= e

    def get_my_locomote_future_pt(self, n):
        """PetSprite::GetMyLocomoteFuturePt 0x004C6D20 (vslot 0x544): own location extrapolated
        from the last two ticks: (+0x3D94) + n * ((+0x3D94) - (+0x3D9C))."""
        return (self.f3D94 + n * (self.f3D94 - self.f3D9C), self.f3D98 + n * (self.f3D98 - self.f3DA0))

    def get_num_frames_in_jump_or_skid(self, ua):
        """PetSprite::GetNumFramesInJumpOrSkid 0x004C6640 (vslot 0x538): UActions 0x31..0x3D via
        the table 0x004C667C: 0x31 -> 15, 0x33 / 0x3C -> 9, 0x3B -> 7, 0x3D -> 8; others 10."""
        return {0x31: 15, 0x33: 9, 0x3B: 7, 0x3C: 9, 0x3D: 8}.get(ua, 10)

    def compute_catch_toy_stuff(self, my_pt, toy_pt, prev_ua):
        """PetSprite::ComputeCatchToyStuff 0x004C66B0 (vslot 0x53C)(XTPoint my, XTPoint toy, UAction *,
        XTPoint *, UAction prev) -> (ok, UAction, the toy's point): a = PtToPtAngle(own location,
        toy) (0x7FFF -> 0), d = RoundHalfAway(|toy - my|), pose = +0x302C, young = GetPetBiorhythm2(
        this, 8) <= 0x19.
        |a| > 0x60 (the toy behind, up the screen), toy.y < my.y, d < 400 and the pose
        MapFromUNeutral(young ? 10 : 9) -> a leap: prev -> that UAction again; else biorhythm 8 < 5
        and percentChance(50) [draw] -> no; young and percentChance(MapTraitToRange(5, 100, 50))
        [draw] -> no; no g_ShlGlobals+0x30 -> 0x3C; t = percentChance(MapTraitToRange(5, 0, 100))
        [draw]: young -> 0x3C + t; else t ? PickFrom2(0x33, 0x34) [draw] : 0x32.
        Otherwise |Normalize(own rotation - a)| < 0x20 and the same pose -> a skid: prev, or (biorhythm
        8 > 25 and g_ShlGlobals+0x30) ? 0x31 : 0x3B; d < 10 * GetNumFramesInJumpOrSkid(it), else no."""
        no = (False, prev_ua, (0, 0))
        a = _angle_or_0(pt_to_pt_angle(self.get_sprite_location1(self.sprite), toy_pt))
        d = round_dist(toy_pt[0] - my_pt[0], toy_pt[1] - my_pt[1])
        pose = self.vm.start_pose
        young = self.get_pet_biorhythm2(8) <= 0x19
        toy = (toy_pt[0], toy_pt[1])
        if (abs(a) > 0x60 and toy_pt[1] < my_pt[1] and d < 400
                and pose == self.map_from_uneutral(10 if young else 9)):
            if prev_ua:
                return True, prev_ua, toy
            if self.get_pet_biorhythm2(8) < 5 and GM.percent_chance(self, 0x32):
                return no
            if young and GM.percent_chance(self, self.map_trait_to_range(5, 100, 50)):
                return no
            if not self.vm.env.shl_30:
                return True, 0x3C, toy
            t = GM.percent_chance(self, self.map_trait_to_range(5, 0, 100))
            if young:
                return True, 0x3C + int(t), toy
            return True, pick_from2(self, 0x33, 0x34) if t else 0x32, toy
        if abs(norm_angle(self.get_sprite_rotation1(self.sprite) - a)) >= 0x20:
            return no
        if pose != self.map_from_uneutral(10 if young else 9):
            return no
        ua = prev_ua
        if not ua:
            ua = 0x31 if self.get_pet_biorhythm2(8) > 0x19 and self.vm.env.shl_30 else 0x3B
        if d >= self.get_num_frames_in_jump_or_skid(ua) * 10:
            return no
        return True, ua, toy

    def check_for_custom_locomote_conditions(self):
        """PetSprite::CheckForCustomLocomoteConditions 0x004C6460 (vslot 0x534): a dog playing
        fetch (+0x3D88 == 2) after the first tick: catch the toy where it will be."""
        if not (self.f3E24 > 0 and self.f3D88 == 2 and self.adj_species == 1):
            return False
        L, T, R, B = self.screen()
        tgt = self.f3DD8
        a = self.get_sprite_draw_point_log(tgt, 1)
        bp = self.get_sprite_draw_point_log(tgt, 0)
        f = andrew_future_point(10, bp, a)
        m = self.get_my_locomote_future_pt(10)
        if not (L <= f[0] < R and T <= f[1] < B):
            return False
        ok, ua, pt = self.compute_catch_toy_stuff(m, f, 0)
        if not ok:
            return False
        n = self.get_num_frames_in_jump_or_skid(ua)
        a = self.get_sprite_draw_point_log(tgt, 1)
        bp = self.get_sprite_draw_point_log(tgt, 0)
        f = andrew_future_point(n, bp, a)
        m = self.get_my_locomote_future_pt(n)
        if not (L <= f[0] < R and T <= f[1] < B):
            return False
        ok, ua2, pt = self.compute_catch_toy_stuff(m, f, ua)
        if not ok:
            return False
        self.f3CCC = [pt[0], pt[1]]
        self.f3D90 = ua2
        return True

    def dry_run_neutral_ball_point(self):
        """CheckForBlendAlign's dry run: SaveEnvironment(0), ResetStack(1, 5),
        PushTransitionToNeutralPos(MapFromUNeutral(1)), PopScript until bit 0, GetBallPoint(+0x3CB8),
        RestoreEnvironment (goalexec's save_environment: rand() goes on, as in the original)."""
        saved = self.save_environment()
        self.reset_stack(1, 5)
        self.vm.push_transition_to_neutral_pos(self.map_from_uneutral(1))
        for _ in range(1000):                       # PORT: a bound; the original loops until bit 0
            if self.vm.pop_script() & 1:
                break
        pt = self.get_ball_point(self.sprite, self.f3CB8)
        self.restore_environment(saved)
        return pt

    def check_for_blend_align(self):
        """PetSprite::CheckForBlendAlign 0x004C69A0 (vslot 0x540): walk modes 1 / 2 only.  Where the
        target will be (k = 4 ticks ahead in a walk pose MapFromUNeutral(5), else 15); if close and
        in front, dry-run the transition to neutral and blend into it when the ball lands within
        0x1E -> target point +0x3CCC, +0x3D8C = 1, true.  Sets +0x3DA4 (no more aligning this walk)
        when it gets worse."""
        mode = self.f3D88
        if mode <= 0 or mode > 2:
            self.f3DA4 = 1
            return False
        pose = self.vm.start_pose
        if pose in (self.map_from_uneutral(9), self.map_from_uneutral(10), self.map_from_uneutral(1)):
            return False
        k = 4 if pose == self.map_from_uneutral(5) else 15
        tgt = self.f3DD8
        a = self.get_sprite_draw_point_log(tgt, 1)
        bp = self.get_sprite_draw_point_log(tgt, 0)
        f = andrew_future_point(k, bp, a)
        p = self.get_sprite_location1(self.sprite)
        ang = _angle_or_0(pt_to_pt_angle(p, f))
        d = round_dist(f[0] - p[0], f[1] - p[1])
        if d < 0x4B:
            if d <= self.f3C6C:
                self.f3C6C = d
                self.f3C68 = 1
            elif self.f3C68:
                self.f3DA4 = 1
                return False
        L, T, R, B = self.screen()
        if L <= f[0] < R and T <= f[1] < B:
            e = abs(norm_angle(self.get_sprite_rotation1(self.sprite) - ang))
            if e < 0x20 and d < 0x4B:
                self.f4B7C = 1
                bpt = self.dry_run_neutral_ball_point()
                d2 = round_dist(bpt[0] - f[0], bpt[1] - f[1])
                if d2 < 0x1E:
                    self.f3CCC = [f[0], f[1]]
                    self.f3D8C = 1
                    return True
                if d2 > self.f3C70:
                    self.f3DA4 = 1
                    return False
                self.f3C70 = d2
                return False
        if self.f4B7C:
            self.f3DA4 = 1
        return False

    def bump_any_toys(self):
        """PetSprite::BumpAnyToys 0x004C61A0 (vslot 0x530): nothing while the pet is behind the
        case and overlapping it; else every toy (GetAllToys) whose rect overlaps the pet's rect
        shrunk by 10, that is not the walk target, not held, GetAdjValue(8) < 100 and in an area:
        unrooted ones get SetVelocity(ProjectPoint(rot + rand2(-0x28, 0x28), rand2(5, 15)));
        then percentChance(0x50) -> SetUsed(pet).  (In an area: +0x3B68 cast to Area; not held:
        GetSpriteHoldingSprite1, vslot 0x340, NULL; rooted: vslot 0x264.)"""
        if self.is_shelf_here() and self.get_is_behind_case() \
                and rects_overlap(self.sprite_rect(self.g_case_ptr()), self.sprite_rect(self.sprite)):
            return
        r = self.sprite_rect(self.sprite)
        r = [r[0] + 10, r[1] + 10, r[2] - 10, r[3] - 10]
        for t in self.get_all_toys(None):
            if t is None or t is self.f3DD8:
                continue
            if self.get_sprite_holding_sprite1(t) is not None or self.sprite_adj_value(t, 8) >= 100:
                continue
            if SS.host_sprite_of(self, t) is not None:
                continue
            if not rects_overlap(r, self.get_sprite_draw_rect1(t)):
                continue
            if not self.get_rooted_of(t):
                speed = GM.rand2(self, 5, 0xF)
                ang = self.get_sprite_rotation1(self.sprite) + GM.rand2(self, -0x28, 0x28)
                v = project_point((0, 0), ang, speed)
                self.set_sprite_velocity(t, v[0], v[1])         # vslot 0x29C
            if GM.percent_chance(self, 0x50):
                self.set_used(t)                                # vslot 0x278

    def knock_random_toy_off_shelf(self):
        """PetSprite::KnockRandomToyOffShelf 0x0051D4B0 (vslot 0x94C): not IsShelfHere0 -> nothing.
        ResetStack(2, 5), SupressNextAutoTransition, r = own rotation: 0 < r < 0x4B -> Fudger +0x1E0
        SetFudgerNow(rand2(0x5A, 0x64)), -0x4B < r < 0 -> (rand2(-0x64, -0x5A)); g_Case
        SetVelocity(ProjectPoint((0, 0), r, 0x19)), PlaySoundIndex((rand() >> 2) % 7 + 5, 0, 100, 0,
        0); then a toy out of the shelf (tools/goalevent.py knock_case_toy)."""
        if not self.is_shelf_here():
            return
        from goalevent import knock_case_toy
        self.reset_stack(2, 5)
        self.supress_next_auto_transition()
        r = self.get_sprite_rotation1(self.sprite)
        if 0 < r < 0x4B:
            self.ev('fudger.setNow', FUDGER_ROTATION, GM.rand2(self, 0x5A, 0x64))
        elif -0x4B < r < 0:
            self.ev('fudger.setNow', FUDGER_ROTATION, GM.rand2(self, -0x64, -0x5A))
        v = project_point((0, 0), self.get_sprite_rotation1(self.sprite), 0x19)
        self.case_set_velocity(v[0], v[1])
        self.case_play_sound(crand(self.rng, 7) + 5)
        knock_case_toy(self)

    def start_locomotion_layering(self, ua):
        """PetSprite::StartLocomotionLayering 0x004C6D60 (vslot 0x548)."""
        if self.f3DC0 == 0 and self.vm.env.shl_30 and ua:
            start = {0x67: 0x66, 0x6A: 0x69, 0x6D: 0x6C, 0x70: 0x6F}.get(ua)
            if start is not None:
                self.push_layered_uaction(start, 1, 1)
            self.f3DC0 = ua

    def stop_locomotion_layering(self):
        """PetSprite::StopLocomotionLayering 0x004C6E30 (vslot 0x54C)."""
        if self.f3DC0 and self.vm.env.shl_30:
            stop = {0x67: 0x68, 0x6A: 0x6B, 0x6D: 0x6E, 0x70: 0x71}.get(self.f3DC0)
            if stop is not None:
                self.push_layered_uaction(stop, 1, 1)
            self.f3DC0 = 0

    def get_posture_layer_to_do(self):
        """PetSprite::GetPostureLayerToDo 0x0054C3E0 (vslot 0x554): 0; five breed DLLs override it
        with a constant (faithful/breedinit.js postureLayer: B+W Shorthair, Bunny 0x10001770, Bulldog
        0x67; Siamese, Poodle 0x6A)."""
        import draw_pet as DP
        e = DP.breed_entry(getattr(getattr(self.pet, 'drawer', None), 'breed', None)) or {}
        return e.get('postureLayer') or 0

    def snooty_nose(self):
        """PetSprite::SnootyNose 0x00490E70 (vslot 0x744): the eyes on +0x3DE8, the head aimed
        level, tilted up (0x2A) and straight, tired eyes (vslot 0x3D4)."""
        self.eye_track_sprite1(self.f3DE8, null=True)
        self.ev('fudger.setAimTarget', 0x408, 0)
        self.ev('fudger.setAimTarget', 0x4C0, 0x2A)
        self.ev('fudger.setAimTarget', 0x578, 0)
        self.eyes('tired')

    @property
    def f3DE8(self):
        """+0x3DE8, the sprite looked at while walking (XTSmartPtr +0x3DDC).  A plan stores its sprite here, and that can
        be g_EmptySprite, which is not NULL: the pet looks at (0, 0).  `looks_at_empty` keeps the difference; only
        ResetLocomoteVariables0 (look_at_none) makes it NULL."""
        return self.__dict__.get('_f3DE8')

    @f3DE8.setter
    def f3DE8(self, sp):
        self._f3DE8, self.looks_at_empty = sp, sp is None

    def look_at_none(self):
        self.f3DE8 = None
        self.looks_at_empty = False

    def do_locomote_head_tracking(self, dist):
        """PetSprite::DoLocomoteHeadTracking 0x004C6F00 (vslot 0x550)."""
        snooty = self.get_trait_value2(self.sprite, 9) > 0x32
        if self.f3DE8 is not None or self.__dict__.get('looks_at_empty'):
            mode = 1 if self.is_sprite_in_shelf1(self.f3DE8) else self.f3DA8
            self.set_head_tracking(1, self.f3DE8, mode, 0x9C4, 0)
        elif snooty and dist > 300:
            self.snooty_nose()                                     # vslot 0x744
        elif self.f3EF8:
            self.eye_track_sprite1(None, null=True)                           # vslot 0x678
        elif self.f3D88 == 4:
            self.look_forward()                                    # vslot 0x3B0
        elif self.f3DD8 is CURSOR:
            self.look_at_user()
        elif dist > 300 and GM.percent_chance(self, 50):
            self.look_at_user()
        else:
            mode = 1 if self.is_sprite_in_shelf1(self.f3DD8) else self.f3DA8
            self.set_head_tracking(1, self.f3DD8, mode, 0x9C4, 0)

    def pet_gets_tired_and_hungry(self, a, c):
        """PetSprite::PetGetsTiredAndHungry 0x0051A830 (vslot 0x8D8): percentChance(
        MapTraitToRange(0, 10, 5)) -> XBrain[0] vslot 0x18(a); percentChance(c == 1 ? 10 : 15) ->
        XBrain[1] vslot 0x18(c) and then percentChance(0x32) -> XBrain[2] vslot 0x18(c); vslot 0x18
        is XBrain::Decrement 0x004310C0: energy, fullness, fatness down."""
        if GM.percent_chance(self, self.map_trait_to_range(0, 10, 5)):
            self.bio[0].decrement(a)
        if GM.percent_chance(self, 10 if c == 1 else 15):
            self.bio[1].decrement(c)
            if GM.percent_chance(self, 0x32):
                self.bio[2].decrement(c)

    def make_vocal_sound(self, sp, *, null=False):
        """PetSprite::MakeVocalSound 0x0050B260 (vslot 0x818): a PetSoundType chosen from the
        emotions toward `sp`, the relationship and energy (biorhythm 0); eye expressions on the way.
        `empty`: a None `sp` is g_EmptySprite, not NULL (which has no relationship: no draw, no event).
        Draws: percentChance(0x32) (energy within 10 of the trait range), percentChance(10) (tired),
        and one PickFrom2/PickFrom3.  sp None is g_EmptySprite (a goal token's sp2), a real Sprite_Util: its
        relationship is asked, and may draw; null: the callers that pass 0."""
        if self.f3310 == self.map_from_uball(3) or self.f3EF8 != 0:
            return
        e6 = self.emotion_toward(6, sp)
        e1 = self.emotion_toward(1, sp)
        e2 = self.emotion_toward(2, sp)
        e8 = self.emotion_toward(8, sp)
        e4 = self.emotion_toward(4, sp)
        friend = 0                # [esp+0x14]
        foe = 0                   # [esp+0x54] (the argument slot reused)
        rival = 0                 # ebx
        rel = 0x32                # [esp+0x10]
        energy = self.get_pet_biorhythm2(0)
        dog = self.adj_species == 1
        if not null and sp is not GM.NULL:
            if self.is_this_a_pet(sp):
                # AmIAnAdultToYou (0x91C) / AmIAChildToYou (0x920), Personality::GetAffinity
                aff, kind = self.affinity_toward(sp)
                if aff == 2:
                    friend = 1
                elif aff == 0:
                    if kind == 5:
                        rival = 1
                    else:
                        foe = 1
            else:
                # vslot 0x74C (sp, &rec, 0), then rec+0.  petbrain's Brain gets FilterMixin's record;
                # LocomoteMixin's own stand-in returns the int.
                rel = self.get_sprite_relationship(sp)
                rel = getattr(rel, 'f0', rel)
        m = self.map_trait_to_range(0, 0x28, 0x14)
        if (self.get_trait_value2(self.sprite, 0xA) == 0 and self.get_trait_value2(self.sprite, 0xF) < 0x28
                and self._asleep()):
            self.map_and_play_pet_sound(pick_from2(self, 0x16, 0x2E if dog else 0x39))
            return
        if e6 > 0x32 or rival:
            self.ev('eyes', 'sad')                                  # vslot 0x3C8 EyesSad
            self.map_and_play_pet_sound(pick_from2(self, 0x16, 0x2E if dog else 0x39))
            return
        tired = energy < m or (energy < m + 10 and GM.percent_chance(self, 0x32))
        if tired:
            self.ev('eyes', 'tired')                                # vslot 0x3D4 EyesTired
            if GM.percent_chance(self, 10):
                self.map_and_play_pet_sound(0x17)
            elif dog:
                self.map_and_play_pet_sound(pick_from3(self, 3, 0x28, 0x2A))
            else:
                self.map_and_play_pet_sound(pick_from3(self, 0x1C, 0x1B, 0x1F))
            return
        if e2 > 0x32:
            self.ev('eyes', 'sad')
            self.map_and_play_pet_sound(pick_from2(self, 0x33, 0x2E) if dog
                                        else pick_from2(self, 0x16, 0x39))
            return
        if e8 > 0x32:
            self.ev('eyes', 'mean')                                 # vslot 0x3CC EyesMean
            self.map_and_play_pet_sound(pick_from2(self, 0x19, 7) if dog
                                        else pick_from3(self, 0x19, 7, 0x36))
            return
        if e4 <= 0x32 and not foe and rel >= 0x19:
            if e1 <= 0x32 and not friend and rel != 0x64:
                self.map_and_play_pet_sound(pick_from2(self, 0x1B, 0x1C))
                return
            self.ev('eyes', 'normal')                               # vslot 0x3BC EyesNormal
            self.map_and_play_pet_sound(pick_from2(self, 0x1B, 0x2F) if dog
                                        else pick_from3(self, 0x1C, 0x1B, 0x1F))
            return
        self.ev('eyes', 'mean')
        self.map_and_play_pet_sound(pick_from2(self, 0x19, 0x30) if dog
                                    else pick_from3(self, 0x19, 7, 0x36))

    def affinity_toward(self, sp):
        """MakeVocalSound's pet branch: (AffinityDescriptor value, kind) from
        Personality::GetAffinity 0x004CDE30, skipped (-1, -1) when AmIAnAdultToYou / AmIAChildToYou."""
        if self.am_i_an_adult_to_you(sp) or self.am_i_a_child_to_you(sp):
            return -1, -1
        d = self.get_affinity(sp)[1]                     # not known: (1, 0)
        return d[0], d[1]

    def get_sprite_relationship(self, sp):
        """PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C).  PORT: 0x32."""
        return 0x32

    def get_other_suitable_pet(self):
        """vslot 0x428 GetOtherSuitablePet(&sp, -1).  PORT: no other pet."""
        return None

    def am_i_a_child_to_you(self, sp):
        """vslot 0x920.  PORT: false."""
        return False

    def reset_docking_variables0(self):
        """PetSprite::ResetDockingVariables0 0x004902C0 (vslot 0x730).  PORT: not transcribed."""
        self.ev('port', 'ResetDockingVariables0')

    def bounce_to_rotation1(self, rot):
        """PetSprite::BounceToRotation1 0x0048E550 (vslot 0x648) -> state 0x17.  PORT: unported state."""
        self.ev('bounceToRotation1', rot)
        self.reset_stack(0, 5)
        self.new_state(0x17)

    def bounce_dock_to_sprite2(self, sp, n):
        """PetSprite::BounceDockToSprite2 0x0048E3D0 (vslot 0x640) -> state 0x13.  PORT: unported state."""
        self.ev('bounceDockToSprite2', sp, n)
        self.reset_stack(0, 5)
        self.new_state(0x13)

    def push_target_sprite(self, g):
        """PushScriptElements(targetSprite(token(G), +0x3E08, +0x3E0C, 3), endPos) (vslot 0x90)."""
        self.vm.push_script_elements(V_TARGET_SPRITE, self.sprite_token(g), self.f3E08, self.f3E0C, 3, END)


# --------------------------------------------------------------------------------------------
# States: Execute(brain, enter, exit)

def _switch_sprite_flags(b):
    """The three PlanSwitchSprite (0x62) step tests both locomote states make on the active goal's
    PlanToken (+0x44 plan id, +0x78 step)."""
    pt = b.gm.active_goal_token().pt
    sw = pt.plan == PLAN_SWITCH_SPRITE
    s = pt.step
    return (sw and s in (0x24, 0x25), sw and s in (0x2C, 0x30, 0x2D, 0x31), sw and s in (0x34, 0x35))


def state_locomote(b, enter, exit_):
    """StateLocomote::Execute 0x004C2210 (state 3): the start of a walk.  Enter: eyelids, detach
    held sprites, the point target (+0x4AE0) for LocomoteToPoint2, optional gait-start UAction
    (+0x3D74), sad eyes, head tracking (rand 75 %).  Then: when the (start) script runs out ->
    StatePerformLocomote."""
    rng = b.rng
    if enter:
        if not b._asleep() and b.f322C == 100 and b.f3228 == 100:
            b.ev('eyes', 'resetEyelids')                            # vslot 0x3B8
        if b.control_sprite is not None and b.f3310 != b.map_from_uball(3) \
                and b.f3310 != b.map_from_uball(2):
            b.detach_sprites(-1, 0x29A)
        b.f3EA4 = int(bool(b.f3D75) and b.f3EF8 == 0)
        if b.f3DD8 is None and b.f3DD8_null:
            bA, bB, bC = _switch_sprite_flags(b)
            if not b.shl.b2B and not bB and not bA and not bC:
                L, T, R, B = b.screen()
                x, y = b.f3CCC
                x = L if x < L else x
                y = T if y < T else y
                x = R if x > R else x
                y = B if y > B else y
                b.f3CCC = [x, y]
            b.f3DD8 = b.f4AE0
            b.f3DD8.place(b.f3CCC[0], b.f3CCC[1])
        b.f4B98 = 1
        if b.f3D74 and b.get_sprite_screen_area(b.sprite) == 1 and not b._goal_non_interruptible():
            g = 0
            if b.vm.env.shl_30:
                g = b.sprite_attitude_state(0x25)
            ua = g + 0x23C if 8 <= g <= 0x18 else 0
            if b.vm.env.shl_30 == 0:
                start = 1
            elif ua != 0 and crand(rng, 100) < 10:
                start = ua
            else:
                start = 0x1E0
            b.push_uaction(start)
        if b.emotion(6) > 0x32:
            b.ev('eyes', 'sad')                                     # vslot 0x3C8
        if b.f3EF8:
            b.eye_track_sprite1(b.f3DD8)                            # vslot 0x678
        elif b.f3D88 != 4:
            if crand(rng, 100) < 0x4B:
                mode = 1 if b.is_sprite_in_shelf1(b.f3DD8) else b.f3DA8
                b.set_head_tracking(1, b.f3DD8, mode, 0x9C4, 0)
            else:
                b.look_at_user()
        b.f3D74 = 0
    if exit_:
        return
    popped, r = b.pop_script()
    if not popped and r & 1:
        b.new_state(ST_PERFORM_LOCOMOTE)


def state_perform_locomote(b, enter, exit_):
    """StatePerformLocomote::Execute 0x004C26A0 (state 4): the walk loop.  Each tick: pick the
    effective target (off screen -> clamped point, below the horizon -> horizon point / wait, dock
    offset, ball of a pet, intercept of a moving ride target, around the case), PopScript; while a
    gait script plays: blend align, sounds; when it ends: arrived? -> SetPlanStepStatus(3); else
    choose the next gait (_choose_gait) and push it with the targetSprite verb."""
    area = b.get_sprite_screen_area(b.sprite)
    bA, bB, bC = _switch_sprite_flags(b)
    if enter:
        b.f3E24 = 0
        b.f3C68 = 0
        b.f3C6C = 10000
        b.f3C70 = 10000
        b.f4B78 = 0
        b.f3DA4 = int(b.f3D88 != 1)     # byte: no blend align this walk
        b.f4B7C = 0
        b.f3EA4 = int(bool(b.f3D75) and b.f3EF8 == 0 and not b._asleep())
        b.do_locomote_head_tracking(0)
    if exit_:
        b.stop_any_social_diversion()
        b.stop_locomotion_layering()
        b.vm.target = None                                          # vslot 0xD8 SetTargetSprite(0)
        b.ev('setTargetSprite', None)
        b.ev('fudger.reset', FUDGER_ROTATION)
        return
    L, T, R, B = b.screen()
    tl = b.get_sprite_location1(b.f3DD8)
    p = b.get_sprite_location1(b.sprite)
    b.f3D9C, b.f3DA0 = b.f3D94, b.f3D98
    b.f3D94, b.f3D98 = p
    q = list(tl)
    below = False                    # [esp+0x13]: the target is below the horizon (state 8)
    if b.shl.b2B or bB or bC:
        tgt = b.f3DD8
    else:
        offs = False
        r = b.get_sprite_draw_rect1(b.f3DD8)
        if r[2] < L:
            q[0], offs = L, True
        elif r[0] > R:
            q[0], offs = R, True
        if r[3] < T:
            q[1], offs = T, True
        elif r[1] > B:
            q[1], offs = B, True
        h = b.area_horizon_at(q[0], q[1])
        if h > r[3]:
            q[1] = h
            below = b.f3D81 == 0
            b.f4AE0.place(q[0], q[1])
            tgt = b.f4AE0
        elif offs:
            b.f4AE0.place(q[0], q[1])
            tgt = b.f4AE0
        else:
            tgt = b.f3DD8
    if (b.f3DAC or b.f3DB0) and b.is_this_a_pet(b.f3DD8):
        pt = b.project_point_given_rotation(b.get_sprite_location1(b.f3DD8),
                                            b.get_sprite_rotation1(b.f3DD8), b.f3DAC, b.f3DB0, 1)
        b.f4AE0.place(pt[0], pt[1])
        tgt = b.f4AE0
    if b.f3DB4 != b.map_from_uball(0) and b.is_this_a_pet(b.f3DD8):
        pt = b.get_ball_point(b.f3DD8, b.f3DB4)
        b.f4AE0.place(pt[0], pt[1])
        tgt = b.f4AE0
        b.set_head_tracking(1, b.f4AE0, 1, 0x9C4, 0)
    if (b.f3D88 == 3 and b.vm.start_pose == b.map_from_uneutral(5)
            and not b.is_sprite_being_held_by_cursor1(tgt) and b.sprite_speed(tgt) >= SPEED_FAST):
        a = b.get_sprite_draw_point_log(tgt, 1)
        bp = b.get_sprite_draw_point_log(tgt, 0)
        f = andrew_future_point(10 if b.adj_species == 1 else 12, bp, a)
        ang = _angle_or_0(pt_to_pt_angle(p, f))
        d = abs(norm_angle(ang - b.get_sprite_rotation1(b.sprite)))
        if L <= f[0] < R and T <= f[1] < B and d < 0x5A and round_dist(f[0] - p[0], f[1] - p[1]) < 2 * b.f3E08:
            b.f3CCC = [f[0], f[1]]
            b.f3D90 = 0x53
    shelf_over = False
    if b.is_sprite_in_shelf1(b.f3DD8) and b.is_shelf_here():
        me = b.sprite_rect(b.sprite)                                 # own vslot 0x28 (0x004C2DC9)
        c = b.sprite_rect(b.g_case_ptr())
        shelf_over = rects_overlap(me, c) and c[3] - me[3] > 10
    if b.f3DC8 == 0 and (shelf_over or (b.f4928 != 0 and (not b.is_sprite_in_shelf1(b.f3DD8)
                                                          or b.f4928 != 1))):
        b.f3DC8 = 1
        c = b.get_sprite_draw_rect1(b._shelf_stand_in())             # the case (g_Case_ptr)
        x = c[0] - 100 if c[0] - L > R - c[2] else c[2] + 100
        y = c[3] - (60 if b.f4928 == 1 else 0)
        h = b.area_horizon_at(x, y) + 25
        if y <= h:
            y = h
        b.f4B00.place(x, y)
        b.map_and_play_pet_sound(7 if crand(b.rng, 100) < 50 else 9)
    g = b.f4B00 if b.f3DC8 else tgt
    popped, r = b.pop_script()
    if popped:
        return
    if not b.f3DA4 and not b.f3DC8 and b.check_for_blend_align():
        return
    if b.f3D84:
        if crand(b.rng, 100) < 10 or b.f3D84 == 0x21:
            b.map_and_play_pet_sound(b.f3D84)
    elif crand(b.rng, 100) < 3:
        tok = b.gm.active_goal_token()
        s1 = tok.sp1
        if (tok.goal == GOAL_TRAIN_TRICKS and s1 is not None and b.sprite_adj_value(s1, 0xB) >= 0x4B
                and b.sprite_adj_value(s1, 0xC) > 0):
            b.push_layered_uaction(0x20B, 1, 0)
        else:
            b.make_vocal_sound(tok.sp2)
    if not r & 1:
        b.f3E24 += 1
        return
    # -- the gait script ended ---------------------------------------------------------------
    if b.f3DC4 in (0x13, 0x14, 0x15, 0x35):
        other = b.get_other_suitable_pet()
        if other is not None:
            bpt = b.get_ball_point(b.sprite, b.map_from_uball(0xF))
            if not b.am_i_a_child_to_you(other) and pt_in_rect(bpt, b.sprite_rect(other)):
                b.push_event_to(other, 0x26, EMPTY, b.sprite)    # other vslot 0x77C
    overlap = b.am_i_overlapping_with_sprite1(b.f3DD8) if b.f3D79 else True
    slow = b.f3D7C >= b.sprite_speed(b.f3DD8)
    if not rects_overlap(b.get_sprite_draw_rect1(b.sprite), [L, T, R, B]) and not bB and not bC:
        a = _angle_or_0(pt_to_pt_angle(p, tl))
        b.vm.nbs['rot'] = a                                         # +0x31F8
        b.f31F8 = a
        b.ev('log', 'pet IS OFFSCREEN; ARTIFICIALLY ROTATING IT to angle %d' % a)
    else:
        if not b.f3DC8 and b.check_for_custom_locomote_conditions():
            return
        go = False
        if not b.f3DA4 and b.f3E24 != 0 and not b.f3DC8:
            go = True
        elif not b.is_locomotion_target_reached(g):
            go = True
        elif area != b.f3D70 and area != 1 and b.f3D70 != 0 and not b.f3DC8:
            go = True
        elif b.f3D78 and b.f4B78 == 0:
            go = True
        elif below and not b.is_sprite_in_shelf1(b.f3DD8):
            b.new_state(ST_WAIT_BELOW_HORIZON)
            return
        elif b.f3DC8:
            b.f3DC8 = 0
            go = True
        elif not overlap or not slow:
            go = True
        if not go:
            b.set_plan_step_status(3)
            return
    _choose_gait(b, area, tl, p, g, bA, bB)


def _choose_gait(b, area, tl, p, g, bA, bB):
    """StatePerformLocomote 0x004C3252..0x004C4683: choose and push the next gait UAction
    (+0x3DC4), with its rand() draws in order."""
    rng = b.rng
    shl30 = b.vm.env.shl_30
    prev = b.vm.start_pose                       # +0x302C: the pose the last action started from
    b.f3DC4 = 0
    bC = False
    clumsy = b.get_trait_value2(b.sprite, 5) == 0 or b.infant
    dist = round_dist(tl[0] - p[0], tl[1] - p[1])
    lazy = dist < 500 and b.get_trait_value2(b.sprite, 3) <= 0x14
    walk_n = prev in (b.map_from_uneutral(5), b.map_from_uneutral(8), b.map_from_uneutral(9),
                      b.map_from_uneutral(10))
    layer = False                                # [esp+0x13]: locomotion layering for this gait
    dog = b.adj_species == 1
    rate = None

    def aim(n):
        b.ev('fudger.setAimRate', FUDGER_ROTATION, n)              # Fudger::SetAimRate(+0x1E0, n)

    while True:                                  # a block with `break` = goto POST
        if prev == b.map_from_uneutral(0xB) and shl30:
            a = b.get_angle_between_sprites2(g, b.sprite)
            if abs(norm_angle(b.get_sprite_rotation1(b.sprite) - a)) > 0x40:
                b.f3DC4 = 0x35
                break
        e = cdiv(b.get_biorhythm(4), 4)
        if crand(rng, 100) < e and area == 1:
            k = b.sprite_attitude_state(0x26)
            if k != 0 and crand(rng, 100) < 50:
                b.handle_catnipped(True)                           # vslot 0x4F4
            else:
                b.f3DC4 = 0x12F
                if b.f3F38 is not None:
                    b.sprite_play_foley_sound(b.f3F38, 5, -1)       # its vslot 0x2AC
            break
        if b.f3D76 or (b.f3D77 and b.sprite_speed(g) >= SPEED_FAST):
            aim(800)
            b.f3DC4 = 0x13 if b.get_biorhythm(8) > ADULT_AGE and not clumsy else 0x14
            break
        if area == 3 and not bB and not bC and not b.f3D76 and not b.f3D77 and b.f3D88 != 8:
            aim(600)
            b.f3DC4 = 0xC
            layer = True
            break
        tok = b.gm.active_goal_token()
        if (b.f3EF8 and b.f4904 == -1 and tok.goal != GOAL_ENTER_PET_DOOR) or b.f3D88 in (5, 6):
            aim(100)
            b.f3DC4 = 6
            layer = True
            break
        mode_gaits = {4: (100, 8), 7: (100, 0x1F), 8: (800, 0x15), 3: (600, 0xC)}
        if b.f3D88 in mode_gaits:
            rate, b.f3DC4 = mode_gaits[b.f3D88]
            aim(rate)
            break
        # POST2 cases (same POST code)
        if not b._goal_non_interruptible() and b.get_biorhythm(5) >= 0x32 and shl30:
            t = cdiv(b.get_pet_biorhythm2(5) - 0x32, 2)
            if crand(rng, 100) < t and walk_n and b.emotion(6) <= 0x32 and area == 1 and b.f3EF8 == 0:
                b.infect_others(0)                  # vslot 0x5F4 InfectOthers 0x00514670 (goalpet2)
                b.f3DC4 = 0x197
                break
        if b.get_biorhythm(3) >= 0x32 and shl30 and b.f3310 != b.map_from_uball(3):
            t = cdiv(b.get_pet_biorhythm2(3) - 0x32, 2)
            if crand(rng, 100) < t and walk_n and b.emotion(6) <= 0x32 and area == 1 and not b.f3EF8:
                b.infect_others(0)
                b.f3DC4 = 0x198
                break
        if b.get_pet_biorhythm2(1) > 0x62 or b.get_pet_biorhythm2(2) > 0x5F:
            if crand(rng, 100) < 3 and shl30 and area == 1:
                b.f3DC4 = 0x200
                break
        if (dist > 300 or (b.f3D77 and dist > 250)) and not bA:
            if (b.get_pet_biorhythm2(0) > b.map_trait_to_range(0, 0x28, 0x14)
                    and b.get_pet_biorhythm2(2) < 0x5A):
                aim(800)
                b.f3DC4 = 0x13 if b.get_pet_biorhythm2(8) >= ADULT_AGE and not clumsy else 0x14
                break
        if shl30 and crand(rng, 100) < 10 and b.emotion(6) > 0x32 and walk_n and area == 1:
            b.f3DC4 = 0x1DC
            break
        bio0 = b.get_pet_biorhythm2(0)
        if shl30 and b.emotion(6) <= 0x32 and (bio0 < 10 or (dist < 250 and bio0 < 30) or lazy):
            if b.get_pet_biorhythm2(8) < ADULT_AGE and crand(rng, 100) < 10 and shl30:
                b.f3DC4 = 0xB
                layer = True
                break
            aim(100)
            b.f3DC4 = 4
            layer = True
            if lazy:
                b.ev('eyes', 'sad')
                b.stop_locomotion_layering()
                if b.vm.layered_frames_remaining(1) == 0:
                    b.push_layered_uaction(0x72, 1, 1)
            break
        if shl30 and (b.get_pet_biorhythm2(2) > 0x5A or b.petzinfo_5BB8C()):
            if dist < 250:
                aim(100)
                b.f3DC4 = 9
            else:
                aim(600)
                b.f3DC4 = 0xF
            break
        if b.get_pet_biorhythm2(8) < ADULT_AGE and crand(rng, 100) < 10 and shl30:
            b.f3DC4 = 0x11
        else:
            aim(600)
            b.f3DC4 = 0xC
        layer = True
        break
    _post_gait(b, area, p, g, dist, clumsy, walk_n, layer, dog)


def _hits_case(b, clumsy, raw_ball=False):
    """The case half of 0x004C3EA3 / 0x004C401B: IsShelfHere0 (vslot 0x354), a clumsy pet, the gait 0x14
    / 0x13, the ball MapFromUBall(10)'s point (the second test: ball 10 itself, 0x004C4076) inside the case's draw rect shrunk
    by 0x14, |own rotation| > 0x4B and the last pose MapFromUNeutral(5 / 8 / 9 / 10).  No draws."""
    if not (b.is_shelf_here() and clumsy and b.f3DC4 in (0x14, 0x13)):
        return False
    c = b.sprite_rect(b.g_case_ptr())
    # the second test asks for ball 10 without MapFromUBall [ORIG-BUG OB-220]
    pt = b.get_ball_point(b.sprite, 10 if raw_ball else b.map_from_uball(10))
    if not pt_in_rect(pt, [c[0] + 0x14, c[1] + 0x14, c[2] - 0x14, c[3] - 0x14]):
        return False
    if abs(b.get_sprite_rotation1(b.sprite)) <= 0x4B:
        return False
    return b.vm.start_pose in [b.map_from_uneutral(n) for n in (5, 8, 9, 10)]


def _post_gait(b, area, p, g, dist, clumsy, walk_n, layer, dog):
    """StatePerformLocomote 0x004C3CE1 (POST): spin first if facing away near the target; trips,
    shelf knocks, hops; push the targetSprite verb and the gait; tiredness, toy bumps, PopScript,
    head tracking."""
    rng = b.rng
    shl30 = b.vm.env.shl_30
    if b.vm.start_pose == b.map_from_uneutral(1) and b.f3DC4 == 0xC and b.f4B98:
        a = b.get_angle_between_sprites2(g, b.sprite)
        d = norm_angle(b.get_sprite_rotation1(b.sprite) - a)
        if abs(d) > 0x14 and dist < 2 * b.f3E08:
            b.f4BA0 = a
            b.f4BA4 = d
            b.new_state(ST_SPIN_ON_A_FOOT)
            return
    b.f4B98 = 1
    free = not b._goal_non_interruptible()
    if free:
        t = (25 if clumsy else 10) - cdiv(b.get_pet_biorhythm2(8), 12)
        if crand(rng, 100) < t and walk_n and (dog or shl30) and area == 1:
            if b.f3DC4 == 0x14 and b.get_pet_biorhythm2(8) < 0x19:
                b.f3DC4 = pick_from3(b, 0x17, 0x18, 0x18)
            elif b.f3DC4 == 0x13:
                b.new_state(ST_TRIP_AND_SKID)
                return
    if not b._goal_non_interruptible() and _hits_case(b, clumsy) and (b.adj_species != 0 or shl30):
        if crand(rng, 100) < 0x19:                                   # 0x004C3FC9
            b.f3DC4 = 0x3E
            b.knock_random_toy_off_shelf()
            layer = True
    if not b._goal_non_interruptible() and dog and _hits_case(b, clumsy, True):
        if crand(rng, 100) < 0x3C:                                   # 0x004C4152
            b.f3DC4 = 0x3E
            b.gm.add_goal(GM.GoalToken(GOAL_METASCRIPT, 0x63, b.g_case_ptr(), EMPTY, 0x1D0, 0, 0))
            layer = True
    if (not b._goal_non_interruptible() and not clumsy and b.f3DC4 == 0x14
            and b.get_pet_biorhythm2(8) >= JUVENILE_AGE and shl30 and dog):
        if crand(rng, 100) < b.map_trait_to_range(5, 0, 10):
            b.f3DC4 = 0x19
    b.push_target_sprite(g)
    if b.f3DC4 != 0:
        if layer and b.f3DB8 and shl30:
            b.start_locomotion_layering(b.f3DBC or b.get_posture_layer_to_do())
        else:
            b.stop_locomotion_layering()
        if b.f3DC0 and b.vm.layered_frames_remaining(1) == 0:
            b.push_layered_uaction(b.f3DC0, 1, 1)
        if clumsy and dog:
            if b._asleep():
                b.ev('eyes', 'closed')                              # vslot 0x3C0
                b.push_dog_action(0xBC if dist < 2 * b.f3E08 else 0x54A)
            elif b.f3DC4 == 4 and crand(rng, 100) < 60:
                b.f3DC4 = 0
                b.push_uaction(5)
            elif b.f3DC4 == 0xC and crand(rng, 100) < 60:
                b.f3DC4 = 0
                b.push_uaction(0xD)
            else:
                b.push_uaction(b.f3DC4)
        else:
            b.push_uaction(b.f3DC4)
        b.f4B78 += 1
    if b.f3DC4 in (0x13, 0x14) or crand(rng, 100) < 20:
        b.pet_gets_tired_and_hungry(1, 1)
    b.bump_any_toys()
    popped, r = b.pop_script()
    if popped:
        return
    b.do_locomote_head_tracking(dist)
    b.f3E24 += 1


def state_spin_on_a_foot(b, enter, exit_):
    """StateSpinOnAFoot::Execute 0x004C4E00 (state 6): turn on the spot toward +0x4BA0 (spin
    UAction 0x25..0x28 by side and size of +0x4BA4) with the rotation fudger aimed at rate 1000."""
    if enter:
        d = b.f4BA4
        if abs(d) > 0x40:
            ua = 0x28 if d <= 0 else 0x26
        else:
            ua = 0x27 if d <= 0 else 0x25
        b.vm.push_script_elements(V_SET_FUDGER_RATE, 0, 0x3E8, V_SET_FUDGER_TARGET, 0, b.f4BA0, END)
        b.push_uaction(ua)
    if exit_:
        b.ev('fudger.reset', FUDGER_ROTATION)
        return
    popped, r = b.pop_script()
    if not popped and r & 1:
        b.f4B98 = 0
        b.new_state(ST_PERFORM_LOCOMOTE)


def state_trip_and_skid(b, enter, exit_):
    """StateTripAndSkid::Execute 0x004C4F70 (state 7): UAction 0x16; on cue 0xC: 15 % drop what
    is held, random rotation drift (rand % 8 - 4)."""
    if enter:
        b.f4B7C = 0
        b.push_uaction(0x16)
    if exit_:
        b.ev('fudger.setDriftTarget', FUDGER_ROTATION, 0)
        b.vm.f214 = 1                                               # byte +0x214 = 1 (rotation aim off)
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0xC):
        if crand(b.rng, 100) < 15:
            b.detach_sprites(0xA, b.get_sprite_rotation1(b.sprite))
        b.vm.f214 = 0
        b.ev('fudger.setDriftTarget', FUDGER_ROTATION, crand(b.rng, 8) - 4)
    if r & 1:
        if not b.f4B7C:
            b.ev('fudger.setDriftTarget', FUDGER_ROTATION, 0)
            b.vm.f214 = 1
        b.new_state(ST_PERFORM_LOCOMOTE)


def state_wait_below_horizon(b, enter, exit_):
    """StateWaitBelowHorizon::Execute 0x004C5100 (state 8): stand (UAction 1) while the target is
    below the horizon; walk on when it comes back up; after 3 stands, 25 % per stand: give up
    (SetPlanStepStatus(4))."""
    if enter:
        b.push_uaction(1)
        b.do_locomote_head_tracking(0)
        b.f4B9C = 0
    if exit_:
        return
    x, y = b.get_sprite_location1(b.f3DD8)
    if b.area_horizon_at(x, y) < y:
        b.reset_stack(0, 5)
        b.new_state(ST_PERFORM_LOCOMOTE)
        return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    c = b.f4B9C
    b.f4B9C = c + 1
    if c > 2 and crand(b.rng, 100) < 0x19:
        b.set_plan_step_status(4)
        return
    b.push_uaction(1)
    if crand(b.rng, 100) < 0x32:
        b.do_locomote_head_tracking(0)
    else:
        b.look_at_user()
    b.pop_script()


STATES = {ST_LOCOMOTE: state_locomote, ST_PERFORM_LOCOMOTE: state_perform_locomote,
          ST_SPIN_ON_A_FOOT: state_spin_on_a_foot, ST_TRIP_AND_SKID: state_trip_and_skid,
          ST_WAIT_BELOW_HORIZON: state_wait_below_horizon}


# --------------------------------------------------------------------------------------------
# Plans

def _screen_changed(b, pt):
    """PlanGoToSprite: the screen rect saved at the start (+0x90..+0x9C) differs from now."""
    L, T, R, B = b.screen()
    return (pt.f90, pt.f94, pt.f98, pt.f9C) != (L, T, R, B)


def _pet_offscreen_leave(b):
    """PlanGoToSprite, a host character (AmIHostChar) with +0x4B9A whose draw rect left the screen
    (0x004F97F4): g_CurrentArea vslot 0xBC SetHostCharacterInfo(pet) (tools/hostchar.py; PORT: an
    event), SetShouldIBeDeleted(1) (vslot 0x6C: to the Crib, freed at the end of the tick) and,
    with a dialog window (g_DlgGlobals+0x24), PostMessage(0x85D, 0x84A50000, 0) (an event)."""
    f = getattr(b, 'area_set_host_character_info', None)
    if f is not None:
        f()
    else:
        b.ev('area.setHostCharacterInfo', None)
    b.ev('setShouldIBeDeleted', 1)
    b.set_should_i_be_deleted()
    b.ev('postMessage', 0x85D, 0x84A50000, 0)
    post_photo(b.pet.run)


def _host_offscreen(b):
    L, T, R, B = b.screen()
    return not rects_overlap([L, T, R, B], b.sprite_rect(b.sprite))


def plan_go_to_sprite(b, pt):
    """PlanGoToSprite::Execute 0x004F9560 (plan 35).  Token: sp1 the target (falls back to sp2;
    neither -> PlanFailure), a28 == 1: head-track acuteness 4 and arrival angle 0x20, a2c the arrival
    distance (+0x3D60), a30 (+0x3D81, then overwritten with 1), -3 / -4 in a28 jump to step 2 / 3
    after arriving.  Steps: 0 walk; 1 reward; 2 BounceToRotation(+-0x40); 3 dock beside the target."""
    before = pt.plan
    if pt.status == 0:
        if pt.sp1 is None:
            if pt.sp2 is None:
                b.gm.plan_failure()
                return
            pt.sp1 = pt.sp2
        pt.status = 1
        pt.f90, pt.f94, pt.f98, pt.f9C = b.screen()
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        if pt.a28 == 1:
            b.vm.head_track_acuteness = 4                           # +0x303C
            b.f3D6C = 0x20
        b.f3D60 = pt.a2c
        if pt.a30 != -1:
            b.f3D81 = int(pt.a30 != 0)
        b.f3D81 = 1                                                 # overwritten (kept)
        b.locomote_to_sprite1(pt.p1)
    elif s == 1:
        if b.am_i_host_char() and b.f4B9A and _host_offscreen(b):
            _pet_offscreen_leave(b)
    elif s == 2:
        if b.am_i_host_char() and b.f4B9A and _host_offscreen(b):
            _pet_offscreen_leave(b)
        elif pt.a28 == -3:
            b.gm.setup_go_to_step(pt, 8)
            return
        elif pt.a28 == -4:
            b.gm.setup_go_to_step(pt, 0xC)
            return
    elif s in (4, 10, 14):
        g = b.gm.active_goal_token()
        b.handle_rewarded(g.sp1)                                    # vslot 0x8A4(sp1, empty, 1, 0)
        b.gm.plan_success()
        return
    elif s == 8:
        b.bounce_to_rotation1(pick_from2(b, 0x40, -0x40))
    elif s == 12:
        pt.goto = 0
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                          # Fudger::SetFudgerNow
        x, y = b.get_sprite_location1(pt.sp1)
        x += GM.rand2(b, 10, 0x14)
        y += GM.rand2(b, 10, 0x14)
        if b.is_point_above_horizon1(x, y):
            b.bounce_to_rotation1(norm_angle(b.get_sprite_rotation1(pt.sp1) + 0x80))
        else:
            b.f4AF0.place(x, y)
            b.f3CB8 = b.map_from_uball(0x18)
            b.bounce_dock_to_sprite2(b.f4AF0, -1)
    if before != pt.plan:
        return
    if b.am_i_host_char() and b.f4B9A and GM.c_rem(pt.step, 4) == 1 and _screen_changed(b, pt):
        b.gm.plan_failure()
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 2:
        pt.status = 5
        b.gm.update_plan(pt)
    elif ph == 3:
        b.gm.plan_failure()


PLANS = {PLAN_GO_TO_SPRITE: plan_go_to_sprite}


# --------------------------------------------------------------------------------------------
# Goals

def goal_go_to_sprite_filter(b, context, event, sp1, sp2):
    """GoalGoToSprite::Filter 0x004DC390: returns 0 (added explicitly only)."""
    return None


def goal_go_to_sprite_execute(b, g):
    """GoalGoToSprite::Execute 0x004DC3A0: status 0 -> plan 35 with the goal's sprites, a28 = 1,
    a2c = the goal's a28 (0 or -1 -> +0x3E08 / 2), a30 = 1; status 3 / 4 -> the active goal's
    status 5.  (+0x138 is not set.)"""
    g.f139 = 1
    if g.status == 0:
        pt = g.pt
        pt.plan = PLAN_GO_TO_SPRITE
        pt.sp1 = g.p1
        pt.sp2 = g.p2
        pt.a28 = 1
        pt.a2c = g.a28 if g.a28 not in (0, -1) else cdiv(b.f3E08, 2)
        pt.a30 = 1
    elif 2 < g.status <= 4:
        b.gm.active_goal_token().status = 5


GOAL_FILTERS = {GOAL_GO_TO_SPRITE: goal_go_to_sprite_filter}
GOAL_EXECUTES = {GOAL_GO_TO_SPRITE: goal_go_to_sprite_execute}


# --------------------------------------------------------------------------------------------
# Self-test: a fake VM and pet, the real petbrain.Brain + this mixin + the real GoalManager.

GAIT_SPEED = {3: 3, 4: 2, 5: 2, 6: 2, 8: 2, 9: 3, 0xB: 2, 0xC: 4, 0xD: 4, 0xF: 5, 0x11: 4,
              0x13: 9, 0x14: 7, 0x15: 6, 0x17: 7, 0x18: 7, 0x19: 7, 0x1F: 2, 0x35: 3}


class _FakeEnv:
    def __init__(self):
        self.shl_30 = 1                      # the test runs as in a full game (not a playscene)
        self.screen = lambda: (0, 0, 640, 480)
        self.sprites = {}
        self.alpo = {}
        self.alpo_ids = {}
        self.next_session_id = 0x7000

    def session_id(self, sp, sid=None):
        import scriptvm
        return scriptvm.Env.session_id(self, sp, sid)

    def sprite(self, token):
        return self.alpo.get(token, self.sprites.get(token))


class _FakeVM:
    """Plays every action as a few frames (identity UAction -> action ids); a gait frame moves the
    pet's rect toward the targetSprite and turns its heading toward it by at most 24 per frame."""

    def __init__(self, pet):
        self.pet = pet
        self.env = _FakeEnv()
        self.events = []
        self.queue = []
        self.nbs = {'rot': 0, 'heading': 0x40, 'frame': 0, 'lids': [0, 0], 'head': [0, 0]}
        self.start_pose = 130                # MapFromUNeutral(1) for a cat: standing
        self.head_track_acuteness = 0x18
        self.head_track_mode_3240 = 0
        self.cue_main = 0
        self.suppress = 0
        self.target = None
        self.target_args = []
        self.layer = [0, 0]
        self.last_tick = None
        self.action = None

    def ev(self, *a):
        self.events.append(list(a))

    def push_script_elements(self, *el):
        i = 0
        while i < len(el) and el[i] != END:
            v = el[i]
            if v == V_TARGET_SPRITE:
                self.queue.append(('target', el[i + 1], list(el[i + 2:i + 5])))
                i += 5
            elif v in (V_SET_FUDGER_RATE, V_SET_FUDGER_TARGET):
                self.queue.append(('fudger', v, el[i + 1], el[i + 2]))
                i += 3
            else:
                i += 1

    def push_stored_action(self, a, idx):
        n = 6 if a in GAIT_SPEED else 3
        for k in range(n):
            self.queue.append(('frame', a, k))
        self.ev('action', a)

    def push_layered_action(self, a, idx, repeat, layer, base):
        self.layer[layer] = 4
        self.ev('layered', a, layer)

    def layered_frames_remaining(self, layer):
        return self.layer[layer]

    def reset_layered_action(self, layer):
        self.layer[layer] = 0

    def handle_callbacks(self, n, x):
        return 1

    def reset_stack(self, kind, keep):
        self.queue = []

    def pet_pop_script(self, tick):
        if self.last_tick == tick:
            return None
        r = self.pop_script()
        if not r & 1:
            self.last_tick = tick
        return r

    def pop_script(self):
        self.layer = [max(0, n - 1) for n in self.layer]
        while self.queue:
            it = self.queue.pop(0)
            if it[0] == 'target':
                self.target = self.env.sprite(it[1])
                self.target_args = it[2]
                continue
            if it[0] == 'fudger':
                self.ev('fudger', it[1] & 0xFF, it[2], it[3])
                continue
            _, a, k = it
            if k == 0:
                self.action = a
                # the pose the action starts from: walking poses for gaits (MapFromUNeutral(5) = 146)
                self.start_pose = 146 if a in GAIT_SPEED else 130
            self._move(a)
            return 0
        return 1

    def _move(self, a):
        sp = GAIT_SPEED.get(a)
        if sp is None or self.target is None:
            return
        r = self.pet.s['rect']
        p = (cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2))
        tr = self.target.rect if isinstance(self.target, PointSprite) else self.target['rect']
        t = (cdiv(tr[0] + tr[2], 2), cdiv(tr[1] + tr[3], 2))
        want = pt_to_pt_angle(p, t)
        if want == NO_ANGLE:
            return
        d = norm_angle(want - self.nbs['heading'])
        self.nbs['heading'] = norm_angle(self.nbs['heading'] + max(-24, min(24, d)))
        th = (self.nbs['heading'] - 0x40) * TWO_PI / 256.0     # direction of (me - target)
        dx = -int(round(fdlibm.cos(th) * sp))
        dy = -int(round(fdlibm.sin(th) * sp))
        self.pet.s['rect'] = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]


class _FakeRun:
    def __init__(self, rng):
        self.rng = rng
        self.tick = 0
        self.playpen = (0, 0, 640, 480)
        self.surface = None
        self.area = []
        self.vars = {}


class _FakePet:
    species = 1                              # 1 = cat (petbrain: adj_species 0)

    def __init__(self, rng):
        self.run = _FakeRun(rng)
        self.s = {'id': 'pet:0', 'rect': [100, 300, 230, 370]}
        self.vm = _FakeVM(self)

    def map_from_uball(self, u):
        return u


def _selftest(seed=1, ticks=200):
    import types
    import petbrain as PB

    class TestBrain(LocomoteMixin, PB.Brain):
        def _dispatch(self, enter, exit_):
            fn = ALL_STATES.get(self.sm.cur)
            if fn is None:
                if enter:
                    self.ev('state.unported', self.sm.cur)
                return
            fn(self, enter, exit_)

    ALL_STATES = dict(PB.STATES)
    ALL_STATES.update(STATES)
    class _TracedRand(GM.MsvcRand):
        def rand(self):
            v = GM.MsvcRand.rand(self)
            self.log.append(v >> 2)       # what the draw sites use: (rand() >> 2) % n
            return v

    rng = _TracedRand(seed)
    rng.log = []
    pet = _FakePet(rng)
    ident = list(range(0x2D8))
    tables = {'uaCat': ident, 'uaDog': ident, 'petSound': [(0, 0)] + [(0x200 + i, 0x200 + i)
                                                                    for i in range(1, 0x3A)],
              'breed': [0] * (0x2D8 - 0x26C)}
    b = TestBrain(pet, tables)
    b.init_locomote()
    toy = {'rect': [480, 330, 500, 350], 'token': 5, 'speed': 0.0}
    pet.vm.env.sprites = {5: toy, b.f4AE0.token: b.f4AE0}
    ns = types.SimpleNamespace(GOAL_NAMES=PB.GOAL_NAMES, PLAN_NAMES=PB.PLAN_NAMES,
                               GOAL_FILTERS={**PB.GOAL_FILTERS, **GOAL_FILTERS},
                               GOAL_EXECUTES={**PB.GOAL_EXECUTES, **GOAL_EXECUTES},
                               PLANS={**PB.PLANS, **PLANS})
    reg = GM.registry_from_petbrain(ns)
    b.gm = GM.GoalManager(reg, clock=lambda: pet.run.tick * 30 // 1000)
    b.gm.init_goal_manager(b)
    b.gm.processing = True
    b.sm.cur = ST_METASCRIPT

    def draws():
        return rng.draws

    def flush(tick):
        for e in pet.vm.events:
            if e[0] == 'brain':
                e = e[1:]
                if e[0] in ('setHeadTracking',):
                    e = [e[0], e[1], getattr(e[2], 'name', e[2] if not isinstance(e[2], dict) else 'toy')] + e[3:]
            print('  t%03d  %s' % (tick, ' '.join(str(x) for x in e)))
        pet.vm.events.clear()

    print('locomote self-test: seed %d, cat at %s, toy at %s' % (seed, pet.s['rect'], toy['rect']))
    b.gm.add_goal(GM.GoalToken(GOAL_GO_TO_SPRITE, 0x63, toy, EMPTY, 0, -1, -1))
    print('t000 AddGoal(GoToSprite, 0x63, toy): state %d, rand>>2: %s' % (
        b.sm.cur, ' '.join(str(v) for v in rng.log)))
    rng.log.clear()
    flush(0)
    last_state = None
    arrived = None
    for tick in range(1, ticks + 1):
        pet.run.tick = tick
        d0 = draws()
        b.gm.update_goals()           # the brain part of RunUpdate that walking needs
        b.sm.update_state()
        r = pet.s['rect']
        st = b.sm.cur
        g = b.gm.active_goal_token()
        line = 't%03d state %-2d goal %-3d step %-3d gait 0x%03X pos (%d,%d) hd %4d rand +%d' % (
            tick, st, g.goal, g.pt.step, b.f3DC4, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2),
            pet.vm.nbs['heading'], draws() - d0)
        if rng.log:
            line += '  (rand>>2: %s)' % ' '.join(str(v) for v in rng.log)
            rng.log.clear()
        if st != last_state or pet.vm.events or tick % 10 == 0 or '(rand' in line:
            print(line)
        flush(tick)
        last_state = st
        if arrived is None and g.goal != GOAL_GO_TO_SPRITE:
            arrived = tick
            print('GoToSprite finished at tick %d; %d rand() draws in all' % (tick, draws()))
            break
    if arrived is None:
        print('GoToSprite still running after %d ticks' % ticks)
    return arrived


if __name__ == '__main__':
    _selftest(int(sys.argv[1]) if len(sys.argv) > 1 else 1)
