#!/usr/bin/env python3
"""GoalManager (pet +0x3D54, vtable 0x0059BE24, 27 slots) and the pet-side goal generation,
transcribed from `Petz 4.exe` (docs/reverse-engineering/notes/goalmanager.md has the evidence, the field tables and the TBDs).

Reference implementation for the JS mirror: it does what the original does, quirks included, with
every rand() draw at the original's place.  Re-entrancy is the original's: UpdateGoals recurses
(goal finished -> next goal in the same tick), AddGoal -> UpdateGoals when it puts a goal in slot 0,
SetPlanStepStatus / PlanSuccess / PlanFailure -> UpdateGoals, SetupGoToStep -> UpdatePlan.

Memory model.  The goal stack is 10 GoalToken objects that never move: CopyGoal / DeleteGoal /
ClearGoal copy *fields* between them, as the original copies bytes.  So a PlanToken reference held
across a call (UpdatePlan's `pt`, a Goal::Execute's token) keeps pointing at "slot 0" even when slot 0
now holds another goal, exactly like the original's pointers.  Do not replace list elements.

Sprite arguments are Python object references.  None is NULL; EMPTY_SPRITE stands for g_EmptySprite
(0x00644018, a real Sprite_Util).  By default EMPTY_SPRITE is None too (petbrain.EMPTY), which merges
the two; the code still tests them the way the original does (`_is_empty` where it accepts both,
`is EMPTY_SPRITE` where it tests g_EmptySprite only), so setting EMPTY_SPRITE to a sentinel object
makes the distinction exact.  Equality of sprites is pointer identity (`is`).

Token field names follow tools/petbrain.py (goal / plan, sp1, sp2, a28, a2c, a30, status, priority,
pt, step, goto, f134, f138, f139); every field carries its offset in a comment.

Registry (SBehaviorRegistry::s_registeredGoals 0x00642888 / s_registeredPlans 0x006428A0): a
`Registry` of GoalEntry / PlanEntry; `registry_from_petbrain()` builds it from petbrain's GOAL_FILTERS /
GOAL_EXECUTES / PLANS plus GOAL_BYTES (the Goal object bytes +0x14..+0x1B of every goal class,
extracted from the 109 constructors; ComfortPet's from its copy constructor, which Clone uses).  Filter convention (Goal vslot 0xC, called by SearchGoals):
  filter(pet, context, event, sp1, sp2) -> None (weight 0) | (weight, priority)
                                          | (weight, priority, sp1, sp2, a28, a2c, a30)
The original passes (pet, context, event, int& prio = 0, XTSmartPtr& sp1, XTSmartPtr& sp2,
int& a = -1, int& b = -1, int& c = -1) and returns the weight; the 2-tuple form leaves the sprites as
passed in and a/b/c at -1.

Pet interface (the object passed as `pet`; petbrain.Brain is meant to be it).  Fields named by offset
are PetSprite fields; PORT defaults are in PetStub below.
  pet.gm                         GoalManager (+0x3D54); its .registry is the SBehaviorRegistry
  pet.rng.rand()                 MSVCRT rand(), the one global stream (percentChance vslot 0x2BC
                                 0x00520D10 and rand2 0x0046C0E0 are computed here from it)
  pet.ev(*a)                     optional event log (unported registry ids, out-of-range dispatch)
  pet.sprite                     the AlpoSprite* of this pet as it appears in sprite arguments
                                 (SearchGoals replaces it by g_EmptySprite; DeleteAll* pass it to 0x35C)
  pet.newborn                    vslot 0x45C GetIsNewborn (PetzInfo)
  pet.attitude_towards_goal(tok) Personality::GetAttitudeTowardsGoal 0x004CD290 -> int 0..100
  pet.do_i_know_of_sprite(sp)    Personality::DoIKnowOfSprite 0x004CD690 (via vslot 0x2F0)
  pet.is_sprite_in_container1(sp) vslot 0x35C CharacterSprite::IsSpriteInContainer1 0x0052EEA0
  pet.map_from_uball(n)          vslot 0xE8 PetSprite::MapFromUBall 0x0051A6E0
  pet.detach_sprites(a, b)       vslot 0x3A4 CharacterSprite::DetachSprites 0x005300E0
  pet.get_distance_to_sprite1(sp) vslot 0x318 CharacterSprite::GetDistanceToSprite1 0x0052E550
  pet.get_what_this_sprite_is_holding1(sp) vslot 0x344 0x0052F1A0
  pet.my_get1_alpo_by_adj(*6)    vslot 0x384 CharacterSprite::MyGet1AlpoByAdj 0x0052F450 (cdecl, pet first)
  pet.get_pet_biorhythm2(n)      vslot 0x718 PetSprite::GetPetBiorhythm2(pet, n) 0x00490390
  pet.am_i_host_char()           vslot 0x92C PetSprite::AmIHostChar 0x0054C410
  pet.get_any_off_edge_point(sp) vslot 0x980 PetSprite::GetAnyOffEdgePoint(sp, &+0x4B80) -> (x, y)
  pet.target_sprite_vslot38(x, y)  (+0x4AF0)->vslot 0x38(&tmp, x, y); TBD what it does (moves the
                                 pet's own target sprite?), result unused
  pet.find_pet_by_dependent_id(id) 0x0049F6F0: the pet in 0x00643B0C[] whose word +0x3698 == id, or None
  pet.cursor_sprite              g_CursorSprite 0x00643548
  pet.user_grab_sprite           AlpoSprite::s_UserGrab_ptr 0x00643204 (None = nothing dragged)
  pet.shl                        g_ShlGlobals 0x00640A40: .b2B screen saver, .f274, .f4D8 (TBD meaning)
  pet.petzinfo                   PetzInfo (+0x4B74): .f1C (bio-7 threshold), .f44 (a time_t)
  pet.f4904  word: id of the dependent pet this one carries (-1 none)  (GetDependentID 0x0049F730)
  pet.f3EF8, pet.f3E20           dependent-pet flag / tick (GenerateNewGoal, CleanUpAfterPreviousGoal)
  pet.f3E08                      a distance (x2 in MaybeAddPauseGoal; GoToSprite's a28)
  pet.f3310                      compared with MapFromUBall(3) in MaybeAddPauseGoal
  pet.f4AF0, pet.f4B80, pet.f4B9A  host-leaves path of GenerateNewGoal (sprite, point, flag)
  pet.f338C, pet.f3388, pet.f3389, pet.f3CE8  downloaded-action removal (UpdateGoals)
  pet.f3B8C, pet.f3B90, pet.f3F08  cleared by CleanUpAfterPreviousGoal (smart ptrs at +0x3B80, +0x3EFC)

usage: python tools/goalmanager.py      (runs the self-test trace)
"""
import os
import sys
import time as _time

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

EMPTY_SPRITE = None     # g_EmptySprite 0x00644018 (see the module docstring)
NUM_SLOTS = 10          # GoalManager +0x1C (capacity), +0x18 (size, 10 after the constructor)

# PetGoalName ids used by the code here
GOAL_ACT_NEGLECTED = 0x00
GOAL_CARRY_PET = 0x0A
GOAL_EAT = 0x18
GOAL_ENTER_PET_DOOR = 0x1A
GOAL_GO_TO_SPRITE = 0x23
GOAL_GREET_USER = 0x25
GOAL_INVESTIGATE_SPRITE = 0x30
GOAL_LOOK_AROUND_AT_TOYS = 0x34
GOAL_PAUSE = 0x45
GOAL_RUN_AWAY_FROM_SPRITE = 0x52
GOAL_SLEEP = 0x57
GOAL_SLEEP_TOGETHER = 0x58
GOAL_SLEEP_WALK = 0x59
GOAL_SS_BRING_PROP = 0x5F
GOAL_STALK_ATTACK_SPRITE = 0x61
GOAL_SUCKLE_SPRITE = 0x63
GOAL_TUG_ON_SPRITE = 0x68

SECONDS_TO_DAYS = 1.1574074074074073e-05     # double at 0x0059BED8 (1/86400)
ATTITUDE_SLOPE = 0.02                         # k_ZShadeSlopeScale 0x00598310
DETACH_ALL = 0x29A                            # 2nd arg of every DetachSprites call here

# Goal object bytes +0x14..+0x1B per registry id, from each GoalXxx constructor (Goal::Goal 0x004B8520
# writes +0x16 = its bool argument, the others 0; the class constructor then sets bytes).  Read here:
#   +0x15 (MaybeAddPauseGoal: no pause after it), +0x16 (AddGoal: save a pushed-down running goal at
#   GoalManager+0x24), +0x17 (non-interruptible: SearchAndAddGoal / GenerateNewGoal / MaybeAddPause).
GOAL_BYTES = {
    0: (0, 0, 1, 0, 0, 0, 0, 0),   # ActNeglected
    1: (0, 0, 0, 0, 0, 0, 0, 0),   # AdoptionKitFaceoff
    2: (1, 1, 1, 0, 0, 0, 0, 0),   # AdultAndChildTogether
    3: (0, 0, 1, 0, 0, 1, 0, 0),   # AffectionToCursor
    4: (1, 1, 1, 0, 0, 1, 0, 0),   # BattEyes
    5: (0, 0, 1, 1, 0, 0, 0, 0),   # BeOnLedge
    6: (1, 1, 1, 0, 0, 1, 0, 0),   # BondWithBuddy
    7: (1, 0, 1, 0, 0, 0, 0, 0),   # BringSpriteToSprite
    8: (0, 0, 0, 0, 0, 0, 0, 0),   # BringToyInShame
    9: (0, 0, 1, 0, 0, 0, 0, 0),   # BurySprite
    10: (1, 0, 1, 1, 0, 1, 0, 0),  # CarryPet
    11: (1, 0, 1, 0, 0, 0, 0, 0),  # CatFight
    12: (0, 0, 1, 0, 0, 0, 0, 0),  # CatNap
    13: (1, 0, 1, 0, 0, 0, 0, 0),  # ChaseFlirt
    14: (1, 0, 1, 0, 0, 0, 0, 0),  # ChaseSprite
    15: (0, 0, 1, 0, 0, 0, 0, 0),  # ChewOnSprite
    16: (1, 0, 1, 0, 0, 0, 0, 0),  # CircleTogether
    17: (0, 0, 1, 0, 0, 0, 0, 0),  # ClimbWall
    18: (0, 0, 0, 0, 0, 0, 0, 0),  # Clothed
    19: (1, 0, 1, 0, 0, 1, 0, 1),  # ComfortPet (+0x19 and +0x1B from its copy constructor 0x004D9080)
    20: (1, 1, 1, 0, 0, 1, 0, 0),  # DealWithEnemy
    21: (0, 0, 1, 0, 0, 0, 1, 0),  # DefendMe
    22: (1, 0, 1, 0, 0, 0, 0, 0),  # DefendToy
    23: (0, 0, 1, 0, 0, 0, 0, 0),  # DigUpSprite
    24: (0, 0, 1, 0, 0, 1, 0, 1),  # Eat
    25: (0, 0, 0, 0, 0, 0, 0, 0),  # Emotional
    26: (0, 0, 1, 1, 0, 0, 0, 0),  # EnterPetDoor
    27: (0, 0, 1, 0, 0, 0, 0, 0),  # ExploreOceanWaves
    28: (0, 0, 1, 0, 0, 0, 0, 1),  # FierceInfant
    29: (0, 0, 1, 0, 0, 0, 0, 1),  # FollowSprite
    30: (0, 0, 1, 0, 0, 1, 0, 0),  # GiveGiftSolo
    31: (1, 1, 1, 0, 0, 0, 0, 0),  # GivingGiftsTogether
    32: (0, 0, 0, 0, 0, 0, 0, 0),  # GoToOpenFullscreenArea
    33: (0, 0, 1, 0, 0, 0, 0, 0),  # GravityGame
    34: (1, 1, 1, 1, 0, 1, 0, 1),  # GreetPet
    35: (0, 0, 1, 0, 0, 0, 0, 0),  # GoToSprite
    36: (0, 0, 1, 1, 0, 1, 0, 1),  # GreetNewSpecies
    37: (0, 0, 1, 1, 0, 0, 0, 0),  # GreetUser
    38: (0, 0, 1, 0, 0, 1, 0, 0),  # Groom
    39: (0, 0, 1, 0, 0, 1, 0, 0),  # GroomCapturedSprite
    40: (1, 1, 1, 0, 0, 1, 0, 0),  # GroomOther
    41: (0, 0, 0, 0, 0, 0, 0, 0),  # Hairball
    42: (0, 0, 1, 0, 0, 0, 0, 0),  # HoardSprites
    43: (0, 0, 1, 0, 0, 0, 0, 0),  # HostPassThrough
    44: (0, 0, 0, 0, 0, 1, 0, 1),  # Idle
    45: (1, 1, 1, 0, 0, 1, 0, 1),  # IdleWithPet
    46: (0, 0, 1, 0, 0, 0, 0, 0),  # InBasket
    47: (0, 0, 1, 0, 0, 0, 0, 0),  # Insanity
    48: (0, 0, 0, 0, 0, 0, 0, 0),  # InvestigateSprite
    49: (0, 0, 1, 0, 0, 0, 0, 0),  # JumpThroughHoop
    50: (1, 1, 1, 0, 0, 1, 0, 0),  # LickNoses
    51: (0, 0, 1, 0, 0, 0, 0, 0),  # Lonely
    52: (0, 0, 0, 0, 0, 0, 0, 0),  # LookAroundAtToys
    53: (0, 0, 1, 0, 0, 1, 0, 0),  # LookAtLover
    54: (1, 1, 1, 0, 0, 1, 0, 0),  # LoveEyes
    55: (0, 0, 1, 1, 0, 0, 0, 0),  # LureMouse
    56: (0, 0, 1, 0, 0, 0, 0, 0),  # MarkTerritory
    57: (1, 1, 1, 1, 0, 0, 0, 0),  # Mate
    58: (0, 0, 1, 0, 0, 0, 0, 0),  # Metascript
    59: (1, 0, 1, 0, 0, 1, 0, 0),  # Mothering
    60: (1, 0, 1, 0, 0, 1, 0, 0),  # MotheringGroom
    61: (1, 0, 1, 0, 0, 0, 0, 0),  # MountSprite
    62: (0, 0, 1, 0, 0, 0, 0, 0),  # Naughty
    63: (0, 0, 1, 0, 0, 1, 0, 0),  # Nesting
    64: (1, 0, 1, 0, 0, 0, 1, 0),  # NewbornWriggle
    65: (1, 1, 1, 0, 0, 0, 0, 0),  # NipAtPet
    66: (0, 0, 0, 0, 0, 0, 0, 0),  # Nudged
    67: (1, 0, 0, 0, 0, 1, 0, 0),  # Nurse
    68: (0, 0, 0, 0, 0, 0, 0, 0),  # Painted
    69: (0, 0, 0, 0, 0, 0, 0, 0),  # Pause
    70: (1, 0, 1, 0, 0, 0, 0, 0),  # PlayFetch
    71: (0, 0, 1, 0, 0, 0, 0, 1),  # PlayWithSprite
    72: (1, 1, 1, 1, 0, 0, 0, 0),  # PostMating
    73: (0, 0, 1, 0, 0, 1, 0, 0),  # PropUsed
    74: (0, 0, 1, 0, 0, 0, 0, 1),  # PushWithNose
    75: (1, 0, 1, 0, 0, 1, 0, 0),  # PutToBed
    76: (0, 0, 1, 0, 0, 0, 0, 0),  # ReactToSound
    77: (0, 0, 1, 0, 0, 0, 0, 0),  # ReactToYesNo
    78: (0, 0, 1, 0, 0, 0, 0, 0),  # RideOnSprite
    79: (0, 0, 1, 0, 0, 0, 0, 0),  # RollOnGround
    80: (0, 0, 1, 0, 0, 0, 0, 0),  # RunAround
    81: (1, 0, 1, 0, 0, 0, 0, 0),  # RunAwayFlirt
    82: (0, 0, 1, 0, 0, 0, 0, 0),  # RunAwayFromSprite
    83: (1, 0, 1, 0, 0, 0, 0, 0),  # ScarePet
    84: (0, 0, 1, 0, 0, 0, 0, 0),  # SharpenClawsOnSprite
    85: (1, 1, 1, 0, 0, 0, 0, 0),  # ShowOff
    86: (0, 0, 1, 1, 0, 0, 0, 0),  # SinkDrink
    87: (0, 0, 1, 0, 0, 1, 0, 1),  # Sleep
    88: (0, 0, 1, 0, 0, 0, 0, 0),  # SleepTogether
    89: (0, 0, 1, 1, 0, 0, 0, 0),  # SleepWalk
    90: (1, 1, 1, 0, 0, 1, 0, 1),  # SniffPet
    91: (0, 0, 1, 0, 0, 0, 0, 1),  # SniffSprite
    92: (0, 0, 1, 0, 0, 0, 0, 0),  # SnubSprite
    93: (0, 0, 0, 0, 0, 0, 0, 0),  # Sprayed
    94: (1, 0, 1, 0, 0, 0, 0, 0),  # SpraySprite
    95: (0, 0, 0, 0, 0, 1, 0, 0),  # SSBringProp
    96: (0, 0, 0, 0, 0, 1, 0, 1),  # SSIdle
    97: (0, 0, 1, 0, 0, 0, 0, 0),  # StalkAttackSprite
    98: (1, 0, 1, 0, 0, 0, 0, 0),  # StealToy
    99: (0, 0, 1, 0, 0, 1, 1, 1),  # SuckleSprite
    100: (0, 0, 1, 0, 0, 0, 0, 0), # SunYourself
    101: (0, 0, 1, 0, 0, 0, 0, 0), # SwitchSprite
    102: (1, 0, 1, 0, 0, 0, 0, 0), # TossSpriteWithPet
    103: (0, 0, 1, 0, 0, 0, 0, 0), # TrainTricks
    104: (1, 0, 1, 0, 0, 0, 0, 0), # TugOnSprite
    105: (0, 0, 1, 0, 0, 0, 0, 1), # VoiceBringSprite
    106: (0, 0, 1, 0, 0, 0, 0, 1), # WatchClouds
    107: (0, 0, 1, 0, 0, 0, 0, 1), # WatchObject
    108: (1, 0, 1, 0, 0, 0, 0, 0), # WrestlePet
}


# ------------------------------------------------------------------------------------------------
# helpers

def c_div(a, b):
    """C integer division (truncates toward zero), as MSVC's idiv / the `cdq; and edx,3` idiom."""
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q


def c_rem(a, b):
    """C remainder (sign of the dividend), as the `and eax, 0x80000003` idiom for b = 4."""
    return a - b * c_div(a, b)


def _is_empty(sp):
    """The original's `sp == NULL || sp == g_EmptySprite` test."""
    return sp is None or sp is EMPTY_SPRITE


def percent_chance(pet, n):
    """AlpoSprite::percentChance 0x00520D10 (pet vslot 0x2BC, not overridden by Cat/Dog):
    one rand() draw, (rand() >> 2) % 100 < n."""
    return ((pet.rng.rand() >> 2) % 100) < n


def rand2(pet, lo, hi):
    """rand2 0x0046C0E0: hi <= lo returns lo without drawing; else lo + (rand() >> 2) % (hi - lo + 1)."""
    if hi - lo <= 0:
        return lo
    return lo + ((pet.rng.rand() >> 2) % (hi - lo + 1))


def _ev(pet, *a):
    """Optional event log on the pet (PORT: unported ids, the original's out-of-range reads)."""
    f = getattr(pet, 'ev', None)
    if f is not None:
        f(*a)


# ------------------------------------------------------------------------------------------------
# Tokens.  InteractionToken (vtable 0x0059A98C): +4 id, +8 XTSmartPtr sp1 (pointer at +0x14),
# +0x18 XTSmartPtr sp2 (pointer at +0x24).  BehaviorToken (0x0059A9DC) adds +0x28/+0x2C/+0x30.

class _Null:
    """The NULL of an XTSmartPtr<AlpoSprite>, where a pointer is compared with others or stored."""
    __slots__ = ()

    def __repr__(self):
        return 'NULL'


NULL = _Null()


class SpritePair:
    """InteractionToken's two XTSmartPtr<AlpoSprite>.  sp1 / sp2 read None for NULL and for
    g_EmptySprite alike, as the callees take them; sp1_null / sp2_null say which of the two it is.
    Storing NULL makes a NULL, storing None g_EmptySprite (EMPTY); p1 / p2 are the pointers as they
    are, for the places that compare them (docs/reverse-engineering/notes/livingpet2.md)."""

    def __init__(self):
        self._sp1 = self._sp2 = None
        self.sp1_null = self.sp2_null = True

    @property
    def sp1(self):
        return self._sp1

    @sp1.setter
    def sp1(self, sp):
        self.sp1_null = sp is NULL
        self._sp1 = None if sp is NULL else sp

    @property
    def sp2(self):
        return self._sp2

    @sp2.setter
    def sp2(self, sp):
        self.sp2_null = sp is NULL
        self._sp2 = None if sp is NULL else sp

    @property
    def p1(self):
        return NULL if self.sp1_null else self._sp1

    @property
    def p2(self):
        return NULL if self.sp2_null else self._sp2

    def copy_sprites(self, o):
        """Both pointers as they are (XTSmartPtr::operator= 0x00491100)."""
        self._sp1, self._sp2, self.sp1_null, self.sp2_null = o._sp1, o._sp2, o.sp1_null, o.sp2_null

    def forget_sprite(self, sp):
        """sp was freed: XTSmartPtr<AlpoSprite>::vf00 0x004910D0 stores NULL."""
        if self._sp1 is sp:
            self.sp1 = NULL
        if self._sp2 is sp:
            self.sp2 = NULL


def null_if_none(sp):
    """What a lookup returned (NULL when nothing was found), to be stored in a token."""
    return NULL if sp is None else sp


_PT_DWORDS = (0x50, 0x54, 0x58, 0x5C, 0x60, 0x64, 0x68) + tuple(range(0x70, 0xC0, 4))
_PT_BYTES = (0x6C, 0x6D, 0x6E)


class PlanToken(SpritePair):
    """PlanToken (vtable 0x0059A974, 0xF4 bytes; at GoalToken +0x40).  PlanToken() 0x004B70C0 =
    InteractionToken(), args -1, the three XTSmartPtr sub-objects (0x004BA240 inline), then
    InternalInitialize 0x004B7540."""

    def __init__(self):
        self.plan = -1          # +0x04 PetPlanName (registry index), -1 none
        SpritePair.__init__(self)   # sp1 +0x14 (XTSmartPtr at +0x08), sp2 +0x24 (at +0x18): NULL
        self.a28 = -1           # +0x28 plan arguments (e.g. the UAction for PlanMetascript)
        self.a2c = -1           # +0x2C
        self.a30 = -1           # +0x30
        self.ledge1 = None      # +0xCC (XTSmartPtr<Ledge> at +0xC0)
        self.ledge2 = None      # +0xDC (XTSmartPtr<Ledge> at +0xD0)
        self.internal_initialize()

    def internal_initialize(self):
        """PlanToken::InternalInitialize 0x004B7540: status 0, step -1, tick counters 0, goto -1,
        the plan scratch dwords +0x50..+0xBC and bytes +0x6C..+0x6E 0, both Ledge pointers NULL,
        +0xE0 = -1, the third sprite pointer (+0xF0) NULL."""
        self.status = 0         # +0x34 PlanStatus: 0 start, 1 running, 2 go-to-step, 3 step ok,
        #                                 4 step failed, 5 advance
        self.step = -1          # +0x38 PlanStepIndex = step * 4 + phase (0 enter, 1 run, 2 ok, 3 fail)
        self.ticks14 = 0        # +0x3C ticks / 14
        self.step_ticks14 = 0   # +0x40 step_ticks / 14
        self.ticks = 0          # +0x44 UpdatePlan calls since the plan started
        self.step_ticks = 0     # +0x48 UpdatePlan calls in this step
        self.goto = -1          # +0x4C pending step for a resume / go-to (-1 none)
        for off in _PT_DWORDS:  # +0x50..+0x68, +0x70..+0xBC: per-plan scratch (named fXX)
            setattr(self, 'f%X' % off, 0)
        for off in _PT_BYTES:   # +0x6C, +0x6D, +0x6E
            setattr(self, 'f%X' % off, 0)
        self.ledge1 = None
        self.ledge2 = None
        self.fE0 = -1           # +0xE0
        self.sp3 = None         # +0xF0 (XTSmartPtr<AlpoSprite> at +0xE4)

    def initialize(self):
        """PlanToken::Initialize 0x004B76F0 (vslot 4): id -1, both sprites NULL, args -1,
        InternalInitialize."""
        self.plan = -1
        self.sp1 = self.sp2 = NULL
        self.a28 = self.a2c = self.a30 = -1
        self.internal_initialize()

    def assign(self, o):
        """PlanToken::operator= 0x004B7770: copies every field except the two Ledge pointers
        (+0xC0 / +0xD0 are not copied: a quirk of the original)."""
        self.plan = o.plan
        self.copy_sprites(o)
        self.a28, self.a2c, self.a30 = o.a28, o.a2c, o.a30
        self.status = o.status
        self.step = o.step
        self.ticks14 = o.ticks14
        self.step_ticks14 = o.step_ticks14
        self.ticks = o.ticks
        self.step_ticks = o.step_ticks
        self.goto = o.goto
        for off in _PT_DWORDS + _PT_BYTES:
            n = 'f%X' % off
            setattr(self, n, getattr(o, n))
        self.fE0 = o.fE0
        self.sp3 = o.sp3
        return self


class GoalToken(SpritePair):
    """GoalToken (vtable 0x0059A980, 0x140 bytes).  GoalToken() 0x004B7980 and
    GoalToken(id, prio, sp1, sp2, a, b, c) 0x004B7AF0: BehaviorToken part, a fresh PlanToken,
    +0x34/+0x38/+0x3C/+0x134/+0x138/+0x13C = 0, PlanToken::Initialize, then +0x38 = prio."""

    def __init__(self, goal=-1, priority=0, sp1=None, sp2=None, a28=-1, a2c=-1, a30=-1):
        self.goal = goal        # +0x04 PetGoalName (registry index), -1 = empty slot
        self.sp1 = sp1          # +0x14 (XTSmartPtr at +0x08)
        self.sp2 = sp2          # +0x24 (XTSmartPtr at +0x18)
        self.a28 = a28          # +0x28 goal arguments
        self.a2c = a2c          # +0x2C
        self.a30 = a30          # +0x30
        self.status = 0         # +0x34 GoalStatus: 0 new, 1 running, 2 interrupted (resume),
        #                                 3 plan succeeded, 4 plan failed, 5 finished
        self.priority = priority  # +0x38
        self.f3C = 0            # +0x3C (copied / reset; GoalInsanity's mode, tools/goalevent.py)
        self.pt = PlanToken()   # +0x40
        self.f134 = 0           # +0x134 repeat counter (goals' Execute)
        self.f138 = 0           # +0x138 byte: replaceable in place (AddGoal / SetGoalProcessing)
        self.f139 = 0           # +0x139 byte: written by Goal::Execute, read by
        #   PetSprite::ReactToVoiceInterpretation 0x0056C510.  NOT copied by operator= / CopyGoal and
        #   NOT reset by Initialize: it stays with the stack slot.  Uninitialised in temporaries (0 here);
        #   0 in the GoalManager's slots (its constructor zeroes the array before constructing).
        self.f13C = 0           # +0x13C counter bumped by FilterGoal

    @classmethod
    def from_request(cls, r):
        """GoalToken(GoalRequestToken const&) 0x004B7C60 (inlined in NewAddGoalFromToDoList): id,
        sprites and args from the request, priority = request +0x38; the weight is dropped."""
        t = cls(r.goal, 0, r.p1, r.p2, r.a28, r.a2c, r.a30)
        t.priority = r.priority
        return t

    def internal_initialize(self):
        """GoalToken::InternalInitialize 0x004B7FA0: +0x38/+0x34/+0x3C/+0x134/+0x138/+0x13C = 0,
        then PlanToken::Initialize (id, sprites and args are kept)."""
        self.priority = 0
        self.status = 0
        self.f3C = 0
        self.f134 = 0
        self.f138 = 0
        self.f13C = 0
        self.pt.initialize()

    def initialize(self):
        """GoalToken::Initialize 0x004B7F10 (vslot 4; ClearGoal): id -1, sprites NULL, args -1,
        the InternalInitialize fields 0, PlanToken::Initialize.  +0x139 is left alone."""
        self.goal = -1
        self.sp1 = self.sp2 = NULL
        self.a28 = self.a2c = self.a30 = -1
        self.priority = 0
        self.status = 0
        self.f3C = 0
        self.f134 = 0
        self.f138 = 0
        self.f13C = 0
        self.pt.initialize()

    def assign(self, o):
        """GoalToken::operator= 0x004B7FD0 (= CopyGoal 0x004B8DE0 and AddGoal's save): every field
        but +0x139."""
        self.goal = o.goal
        self.copy_sprites(o)
        self.a28, self.a2c, self.a30 = o.a28, o.a2c, o.a30
        self.status = o.status
        self.priority = o.priority
        self.f3C = o.f3C
        self.pt.assign(o.pt)
        self.f134 = o.f134
        self.f138 = o.f138
        self.f13C = o.f13C
        return self

    def __repr__(self):
        return ('GoalToken(goal=%d prio=%d status=%d plan=%d pstatus=%d step=%d)'
                % (self.goal, self.priority, self.status, self.pt.plan, self.pt.status, self.pt.step))


class GoalRequestToken(SpritePair):
    """GoalRequestToken (0x3C bytes; the to-do list).  GoalRequestToken(weight, id, prio, sp1, sp2,
    a, b, c) 0x004B8200; default 0x004B80D0 has weight -1, priority 0; Initialize 0x004B83D0 /
    InternalInitialize 0x004B83E0 set only those two; operator= 0x004B83F0 copies all."""

    def __init__(self, weight=-1, goal=-1, priority=0, sp1=None, sp2=None, a28=-1, a2c=-1, a30=-1):
        self.goal = goal          # +0x04
        self.sp1 = sp1            # +0x14
        self.sp2 = sp2            # +0x24
        self.a28 = a28            # +0x28
        self.a2c = a2c            # +0x2C
        self.a30 = a30            # +0x30
        self.weight = weight      # +0x34
        self.priority = priority  # +0x38


# ------------------------------------------------------------------------------------------------
# Registry

class GoalEntry:
    """One s_registeredGoals entry (a Goal object): +0x1C name, +0x20 registry index
    (Goal::GetRegistryIndex 0x004B9F40), bytes +0x14..+0x1B (`b[0]..b[7]`; f15/f16/f17 used here),
    vslot 4 Execute, vslot 0xC Filter."""

    def __init__(self, index, name, bytes_=(0, 0, 1, 0, 0, 0, 0, 0), filter_=None, execute=None):
        self.index = index
        self.name = name
        self.b = tuple(bytes_)
        self.f15, self.f16, self.f17 = self.b[1], self.b[2], self.b[3]
        self._filter = filter_
        self._execute = execute

    def filter(self, pet, context, event, sp1, sp2):
        """Goal vslot 0xC; the base Goal::Filter 0x004B8690 returns 0."""
        if self._filter is None:
            return None
        return self._filter(pet, context, event, sp1, sp2)

    def execute(self, pet, token):
        """Goal vslot 4 Execute(pet, GoalToken&) (via DispatchGoals); unported ids log an event."""
        if self._execute is None:
            _ev(pet, 'goal.unported', self.index, self.name)
            return
        self._execute(pet, token)


class PlanEntry:
    """One s_registeredPlans entry (a Plan object): vslot 4 Execute(pet, PlanToken&)."""

    def __init__(self, index, name, execute=None):
        self.index = index
        self.name = name
        self._execute = execute

    def execute(self, pet, pt):
        """Plan vslot 4 Execute(pet, PlanToken&) (via DispatchPlans); unported ids log an event."""
        if self._execute is None:
            _ev(pet, 'plan.unported', self.index, self.name)
            return
        self._execute(pet, pt)


class Registry:
    """SBehaviorRegistry::s_registeredGoals (pfvector: data 0x00642888, count 0x0064288C) and
    s_registeredPlans (0x006428A0)."""

    def __init__(self, goals, plans):
        self.goals = list(goals)
        self.plans = list(plans)

    def goal_count(self):
        """s_registeredGoals count (0x0064288C)."""
        return len(self.goals)

    def goal(self, i):
        """The inlined `0 <= i < count ? data[i] : NULL` (AddGoal, SearchGoals, GetActiveGoal,
        MaybeAddPauseGoal)."""
        if 0 <= i < len(self.goals):
            return self.goals[i]
        return None


N_EXE_GOALS = 109           # the goals SBehaviorRegistry::Initialize 0x004A85D0 registers (GOAL_NAMES)


def reg_list(run, key):
    """The run's list of DLL-registered goals / plans / states ('dll_goals', ...): in a session's
    run.statics (shared by its areas, as the original's one global registry), else the run's own."""
    if run is None:
        return []
    st = getattr(run, 'statics', None)
    d = st if isinstance(st, dict) else run.__dict__
    return d.setdefault(key, [])


def register_goal(run, fourcc, cls, name, bytes_, execute, filter_=None):
    """SBehaviorRegistry::RegisterGoal 0x004A87F0 (static cdecl, Goal const &, XLibraryList *) for a
    goal a DLL registers at run time: a registered goal with the same +0x24 (fourcc) and +0x28
    (class word) -> its index; else a Clone is appended (+0x20 = its index).  -> the index (a
    PetGoalName).  The registry is global in the original; the run keeps the DLL goals here
    (reg_list(run, 'dll_goals')) and each pet's registry takes them on when one is handed to it
    (extend_registry).  The exe's 109 goals come first, then
    these in run order: three areas' (tools/areagoals.py) and the toys' (tools/toybeh/).  `filter_`: the Goal's vslot 0xC
    (None: Goal::Filter 0x004B8690, 0)."""
    lst = reg_list(run, 'dll_goals')
    for i, e in enumerate(lst):
        if e[0] == (fourcc, cls):
            return N_EXE_GOALS + i
    lst.append(((fourcc, cls), name, tuple(bytes_), execute, filter_))
    return N_EXE_GOALS + len(lst) - 1


N_EXE_PLANS = 111           # the plans SBehaviorRegistry::Initialize registers (PLAN_NAMES)
N_EXE_STATES = 86           # and its states (petbrain.STATE_NAMES)


def register_plan(run, fourcc, name, execute):
    """SBehaviorRegistry::RegisterPlan 0x004A88C0 (Plan const &, XLibraryList *): a registered plan
    with the same +0x10 (fourcc) and +8 (the name pointer: here the name) -> its index; else a
    Clone is appended (+0xC = its index).  The run keeps them (run.dll_plans, as register_goal)."""
    lst = reg_list(run, 'dll_plans')
    for i, e in enumerate(lst):
        if e[0] == (fourcc, name):
            return N_EXE_PLANS + i
    lst.append(((fourcc, name), name, execute))
    return N_EXE_PLANS + len(lst) - 1


def register_state(run, cls, fourcc, name, execute):
    """SBehaviorRegistry::RegisterState 0x004A8990 (State const &, XLibraryList *): a registered
    state with the same +0x10 (class short) and +0xC (fourcc) -> its index; else a Clone is
    appended (+8 = its index).  The run keeps them (run.dll_states; tools/petbrain.py
    Brain._dispatch runs a state id >= 86 from there).  `execute(b, enter, exit_)`: State vslot 4."""
    lst = reg_list(run, 'dll_states')
    for i, e in enumerate(lst):
        if e[0] == (cls, fourcc):
            return N_EXE_STATES + i
    lst.append(((cls, fourcc), name, execute))
    return N_EXE_STATES + len(lst) - 1


def dll_state(run, idx):
    """s_registeredStates[idx] for a DLL-registered state (None: not registered)."""
    k = idx - N_EXE_STATES
    lst = reg_list(run, 'dll_states')
    return lst[k] if 0 <= k < len(lst) else None


def extend_registry(reg, run):
    """Give a pet's registry the run's DLL-registered goals (with their Filter; None: Goal's 0)
    and plans."""
    if run is None or len(reg.goals) < N_EXE_GOALS:    # (the self-tests' fake registries)
        return
    for i, e in enumerate(reg_list(run, 'dll_goals')):
        idx = N_EXE_GOALS + i
        if idx >= len(reg.goals):
            reg.goals.append(GoalEntry(idx, e[1], e[2], e[4] if len(e) > 4 else None, e[3]))
    if len(reg.plans) >= N_EXE_PLANS:
        for i, e in enumerate(reg_list(run, 'dll_plans')):
            idx = N_EXE_PLANS + i
            if idx >= len(reg.plans):
                reg.plans.append(PlanEntry(idx, e[1], e[2]))


def _pet_run(pet):
    """The run of a GoalManager's pet (a Brain: pet.pet.run), for extend_registry."""
    p = getattr(pet, 'pet', None)
    return getattr(p, 'run', None)


def registry_from_petbrain(pb=None):
    """Registry built from tools/petbrain.py: 109 goals (GOAL_NAMES, GOAL_BYTES, GOAL_FILTERS,
    GOAL_EXECUTES) and 111 plans (PLAN_NAMES, PLANS).  Unported ids are no-ops that log an event."""
    if pb is None:
        import petbrain as pb
    goals = [GoalEntry(i, n, GOAL_BYTES[i], pb.GOAL_FILTERS.get(i), pb.GOAL_EXECUTES.get(i))
             for i, n in enumerate(pb.GOAL_NAMES)]
    plans = [PlanEntry(i, n, pb.PLANS.get(i)) for i, n in enumerate(pb.PLAN_NAMES)]
    return Registry(goals, plans)


def _call_filter(entry, pet, context, event, sp1, sp2):
    """Goal::Filter through vslot 0xC as SearchGoals calls it: prio starts 0, a/b/c -1, the sprite
    smart pointers hold sp1/sp2 (reset before every goal).  -> (w, prio, sp1, sp2, a, b, c)."""
    r = entry.filter(pet, context, event, sp1, sp2)
    if r is None:
        return 0, 0, sp1, sp2, -1, -1, -1
    if len(r) == 2:
        return r[0], r[1], sp1, sp2, -1, -1, -1
    return tuple(r)


# ------------------------------------------------------------------------------------------------
# GoalManager

class GoalManager:
    """GoalManager (vtable 0x0059BE24; the pet's at +0x3D54).  Constructor 0x004B88A0:
      +0x04/+0x08/+0x0C  to-do list (pfvector<GoalRequestToken>: data, count, capacity) -> self.todo
      +0x10              the pet (set by InitGoalManager)                              -> self.pet
      +0x14/+0x18/+0x1C  the goal stack: 10 GoalTokens (zeroed, then constructed); slot 0 is the
                         active goal                                                   -> self.goals
      +0x20              goal processing enabled (0 after construction)                -> self.processing
      +0x24              GoalToken: copy of a running goal pushed down by AddGoal      -> self.saved
      +0x164             time(NULL): at construction, then when +0x24 is written       -> self.saved_time
      +0x168/+0x16C/+0x170 goal history (pfvector<GoalHistoryToken>, 0xC bytes:
                         vtable 0x0059BE1C, +4 goal id, +8 time_t)                     -> self.history
    `clock` stands for MSVCRT time(NULL) (PORT: the wall clock; pass a stand-in)."""

    def __init__(self, registry, clock=None, trace=None):
        self.registry = registry
        self.clock = clock if clock is not None else (lambda: int(_time.time()))
        self.trace = trace                  # optional callable(str) for the debug prints
        self.todo = []
        self.pet = None
        self.goals = [GoalToken() for _ in range(NUM_SLOTS)]
        self.processing = False
        self.saved = GoalToken()
        self.saved_time = self.clock()
        self.history = []                   # [[goal id, time_t], ...] in insertion order

    def _log(self, s):
        if self.trace is not None:
            self.trace(s)

    # -- vslots 0x04..0x2C ------------------------------------------------------------------------
    def init_goal_manager(self, pet):
        """InitGoalManager 0x004B8C40 (vslot 0x04): +0x10 = pet, PrintOutGoals."""
        self.pet = pet
        self.print_out_goals()

    def get_current_goal_of(self, goal, sp1, sp2, min_priority):
        """GetCurrentGoalOf 0x004B9310 (vslot 0x08): NULL when asked for nothing (goal -1, priority 0,
        both sprites empty); else the first slot whose sprites match (an empty argument matches
        anything), whose id matches (-1 matches anything) and whose priority >= min_priority."""
        if goal == -1 and min_priority == 0 and _is_empty(sp1) and _is_empty(sp2):
            return None
        for s in self.goals:
            if ((s.sp1 is sp1 or _is_empty(sp1)) and (s.sp2 is sp2 or _is_empty(sp2))
                    and (s.goal == goal or goal == -1) and s.priority >= min_priority):
                return s
        return None

    def active_goal_token(self):
        """GetActiveGoalToken 0x004B93A0 (vslot 0x0C): slot 0 (never NULL)."""
        return self.goals[0]

    def add_goal(self, tok):
        """AddGoal 0x004B8EF0 (vslot 0x10).  Rejects: while asleep (pet vslot 0x314) anything but
        priority 100; priority 0; a slot with the same goal id and sp1 and priority >= the request's
        (unfiltered) priority.  Then FilterGoal (pet vslot 0x2E8) may change the priority; a slot with
        the same goal id and sp1 and priority >= the filtered one rejects, a lower one is deleted
        (except goal 10 CarryPet, which may be on the stack twice; the scan continues at i + 1, so
        the slot shifted into i is skipped).  Insert before the first slot of lower priority (>= 98:
        lower or equal); none -> warning, not added.  A running goal there becomes status 2 and, if
        its Goal byte +0x16 is set, is saved at +0x24 with time(NULL) at +0x164.  At slot 0 with its
        +0x138 set the goal is replaced in place; otherwise slots i..8 move down (slot 9 is lost).
        Then ClearGoal(i), copy id / filtered priority / sprites / args, TrimGoals(50, 2),
        TrimGoals(25, 2), PrintOutGoals, and if i == 0: CleanUpAfterPreviousGoal (pet vslot 0x2E4),
        then (unless replaced in place and MaybeAddPauseGoal(new id) returned true) UpdateGoals."""
        pet = self.pet
        replaced = False
        if are_we_asleep(pet) and tok.priority != 100:
            return
        prio = tok.priority
        if prio == 0:
            return
        for s in self.goals:
            if s.goal == tok.goal and s.p1 is tok.p1 and s.priority >= prio:
                return
        prio = filter_goal(pet, tok.goal, prio, tok.p1, tok.p2)
        for i in range(NUM_SLOTS):
            s = self.goals[i]
            if s.goal == tok.goal and s.p1 is tok.p1 and s.goal != GOAL_CARRY_PET:
                if s.priority >= prio:
                    return
                self.delete_goal(i, False)
        idx = NUM_SLOTS
        for i in range(NUM_SLOTS):
            p = self.goals[i].priority
            if (prio >= 0x62 and prio >= p) or prio > p:
                idx = i
                break
        if idx >= NUM_SLOTS:
            self._log('## WARNING: Cannot add goal %d, all other goals are of higher priority'
                      % tok.goal)
            return
        s = self.goals[idx]
        if s.status == 1:
            s.status = 2
            entry = self.registry.goal(s.goal)
            if entry is None:
                # TBD: the original reads byte +0x16 of a NULL Goal* here (access violation).  Only
                # reachable with an empty slot 0 left at status 1 (see dispatch_goals).
                _ev(pet, 'goal.null_registry', s.goal)
            elif entry.f16:
                self.saved.assign(s)
                self.saved_time = self.clock()
        if idx == 0 and self.goals[0].f138:
            replaced = True
        elif idx <= 8:
            for j in range(8, idx - 1, -1):
                self.copy_goal(j, j + 1)
        self.clear_goal(idx)
        s = self.goals[idx]
        s.goal = tok.goal
        s.priority = prio
        s.sp1 = tok.sp1
        s.sp2 = tok.sp2
        s.a28 = tok.a28
        s.a2c = tok.a2c
        s.a30 = tok.a30
        self.trim_goals(0x32, 2)
        self.trim_goals(0x19, 2)
        self.print_out_goals()
        if idx != 0:
            return
        clean_up_after_previous_goal(pet)
        if replaced and maybe_add_pause_goal(pet, self.goals[0].goal):
            return
        self.update_goals()

    def update_goals(self):
        """UpdateGoals 0x004B8C50 (vslot 0x14; once per tick from RunUpdate, re-entered from AddGoal,
        SetPlanStepStatus, PlanSuccess/Failure, SetGoalProcessing, goals' Execute and itself).
        Nothing unless +0x20.  Empty slot 0 -> GenerateNewGoal (pet vslot 0x2DC); else priority 0x3C
        or 0x32 (demoted by FilterGoal) goes back to 0x4B.  Downloaded-action removal request.
        status 0: PlanToken::Initialize, plan sprites = goal sprites, SetGoalHistory(id, time(NULL));
        status 2: status 1, plan step = plan +0x4C if set, plan status 2.  Status != 1: DispatchGoals
        (pet vslot 0x2F8 -> Goal::Execute) and PrintOutGoals.  0 -> 1.  5: DeleteGoal(0, true),
        MaybeAddPauseGoal(old id) (pet vslot 0x2E0), UpdateGoals again.  1: UpdatePlan.
        Note: when GenerateNewGoal's AddGoal already ran a nested UpdateGoals for the new goal, this
        outer call goes on with it at status 1 and calls UpdatePlan a second time in the same tick."""
        if not self.processing:
            return
        pet = self.pet
        g = self.goals[0]
        if g.goal == -1:
            generate_new_goal(pet)
        elif g.priority == 0x3C or g.priority == 0x32:
            g.priority = 0x4B
        if g.goal != -1 and pet.f338C > 0 and g.goal != pet.f3CE8:
            if not get_has_remove_download_action_request(pet):
                pet.f3388 = 0
                pet.f3389 = 1
                pet.f3CE8 = -1
        if g.status == 0:
            g.pt.initialize()
            g.pt.copy_sprites(g)
            self.set_goal_history(g.goal, self.clock())
        elif g.status == 2:
            g.status = 1
            if g.pt.goto != -1:
                g.pt.step = g.pt.goto
            g.pt.status = 2
        if g.status != 1:
            dispatch_goals(pet, g.goal, g)
            self.print_out_goals()
        if g.status == 0:
            g.status = 1
        if g.status == 5:
            old = g.goal
            self.delete_goal(0, True)
            maybe_add_pause_goal(pet, old)
            self.update_goals()
            return
        if g.status == 1:
            self.update_plan(g.pt)

    def set_active_goal_status(self, status):
        """SetActiveGoalStatus 0x004B93B0 (vslot 0x18): slot 0 +0x34 = status (no update)."""
        self.goals[0].status = status

    def clear_goal(self, i):
        """ClearGoal 0x004B8DC0 (vslot 0x1C): GoalToken::Initialize on slot i."""
        self.goals[i].initialize()

    def copy_goal(self, src, dst):
        """CopyGoal 0x004B8DE0 (vslot 0x20): slot dst = slot src (operator=, +0x139 not copied)."""
        self.goals[dst].assign(self.goals[src])

    def delete_goal(self, i, print_):
        """DeleteGoal 0x004B9250 (vslot 0x24): slots i+1..9 move up one, ClearGoal(9),
        PrintOutGoals if asked."""
        while i < 9:
            self.copy_goal(i + 1, i)
            i += 1
        self.clear_goal(9)
        if print_:
            self.print_out_goals()

    def print_out_goals(self):
        """PrintOutGoals 0x004B93C0 (vslot 0x28): writes the stack into the debug WatchWindow
        (no game state).  Here: the optional trace."""
        if self.trace is not None:
            self.trace('    stack: ' + (' | '.join(
                '%d p%d s%d' % (s.goal, s.priority, s.status)
                for s in self.goals if s.goal != -1) or 'empty'))

    def set_goal_processing(self, on):
        """SetGoalProcessing 0x004B95F0 (vslot 0x2C): on a change to true: slot 0 with +0x138 set ->
        DeleteGoal(0, true) + UpdateGoals; else a goal in slot 0 -> SetPlanStepStatus(2)."""
        on = bool(on)
        if on == self.processing:
            return
        self.processing = on
        if not on:
            return
        if self.goals[0].f138:
            self.delete_goal(0, True)
            self.update_goals()
            return
        if self.goals[0].goal != -1:
            self.set_plan_step_status(2)

    # -- vslots 0x30..0x4C ------------------------------------------------------------------------
    def delete_all_goals_with_sprite(self, sprite, force):
        """DeleteAllGoalsWithSprite 0x004B9640 (vslot 0x30): nothing for an empty sprite, nor while
        pet vslot 0x35C IsSpriteInContainer1(pet) unless forced.  Deletes every goal that has the
        sprite as goal or plan sprite 1/2, restarting the scan from slot 0 after each; stops at the
        first empty slot or after 11 deletions."""
        if _is_empty(sprite):
            return
        pet = self.pet
        if pet.is_sprite_in_container1(pet.sprite) and not force:
            return
        i = 0
        deleted = 0
        while i < NUM_SLOTS:
            s = self.goals[i]
            if s.goal == -1 or deleted > 10:
                break
            if s.sp1 is sprite or s.sp2 is sprite or s.pt.sp1 is sprite or s.pt.sp2 is sprite:
                self.delete_goal(i, False)
                i = -1
                deleted += 1
            i += 1

    def delete_all_goals_beyond_index(self, index, force):
        """DeleteAllGoalsBeyondIndex 0x004B96C0 (vslot 0x34): same IsSpriteInContainer1 gate; from
        slot 9 down to index + 1, DeleteGoal every non-empty slot; PrintOutGoals."""
        pet = self.pet
        if pet.is_sprite_in_container1(pet.sprite) and not force:
            return
        i = 9
        while i > index:
            if self.goals[i].goal != -1:
                self.delete_goal(i, False)
            i -= 1
        self.print_out_goals()

    def trim_goals(self, priority, keep):
        """TrimGoals 0x004B9720 (vslot 0x38): n = number of slots 1..9 at exactly `priority`, [ORIG-BUG OB-13]
        first = the first of them; DeleteGoal(i, true) for i = first .. first + n - keep - 1.
        Quirk: each delete shifts the stack up, so the loop removes every other slot from `first`
        on (whatever their priority) rather than the n - keep extra ones."""
        first = -1
        n = 0
        for i in range(1, NUM_SLOTS):
            if self.goals[i].priority == priority:
                if first == -1:
                    first = i
                n += 1
        end = n - keep + first
        i = first
        while i < end:
            self.delete_goal(i, True)
            i += 1

    def get_goal_from_history(self, goal):
        """GetGoalFromHistory 0x004B9780 -> time_t, or None (false)."""
        for h in self.history:
            if h[0] == goal:
                return h[1]
        return None

    def set_goal_history(self, goal, t):
        """SetGoalHistory 0x004B97D0: the history entry of `goal` gets time t, or a new entry
        (goal, t) is appended.  Called with goal -1 too (an empty slot 0 at status 0)."""
        for h in self.history:
            if h[0] == goal:
                h[1] = t
                return
        self.history.append([goal, t])

    def did_goal_recently(self, goal, seconds):
        """DidGoalRecently 0x004B98D0: ftol(difftime(time(NULL), history time)) < seconds; false
        when the goal is not in the history.  (The original calls time() once more first and drops
        the result.)"""
        t = self.get_goal_from_history(goal)
        if t is None:
            return False
        return int(float(self.clock() - t)) < seconds

    def search_and_add_goal(self, context, event, sp1, sp2, flag):
        """SearchAndAddGoal 0x004B9940 (vslot 0x3C): nothing while the active goal's Goal byte +0x17
        is set; nothing if sp1 (unless `flag`) or sp2 is a sprite the Personality does not know;
        else NewResetToDoList, SearchGoals, NewAddGoalFromToDoList(false)."""
        pet = self.pet
        g = get_active_goal(pet)
        if g is not None and g.f17:
            return
        if not _is_empty(sp1) and not flag:
            if not pet.do_i_know_of_sprite(sp1):
                return
        if not _is_empty(sp2):
            if not pet.do_i_know_of_sprite(sp2):
                return
        self.new_reset_to_do_list()
        self.search_goals(context, event, sp1, sp2)
        self.new_add_goal_from_to_do_list(False)

    def search_goals(self, context, event, sp1, sp2):
        """SearchGoals 0x004B9B30 (vslot 0x40): a sprite argument that is the pet itself becomes
        g_EmptySprite.  For every registry goal in order: w = Filter(...); if w != 0 (negative
        counts): att = GetAttitudeTowardsGoal(GoalToken(index, prio, sp1', sp2', a, b, c)),
        f = ftol((att - 50) * 0.02 + 1.0) (0, 1 or 2: an attitude below 50 drops the goal), and the
        to-do list gets GoalRequestToken(f * w, index, prio, sp1', sp2', a, b, c)."""
        pet = self.pet
        found = False
        if sp1 is pet.sprite:
            sp1 = EMPTY_SPRITE
        if sp2 is pet.sprite:
            sp2 = EMPTY_SPRITE
        if pet is not None:
            extend_registry(self.registry, _pet_run(pet))   # the global registry's DLL goals
        n = self.registry.goal_count()
        for i in range(n):
            goal = self.registry.goal(i)
            if goal is None or pet is None:
                continue
            w, prio, o1, o2, a, b, c = _call_filter(goal, pet, context, event, sp1, sp2)
            if w == 0:
                continue
            found = True
            att = pet.attitude_towards_goal(GoalToken(goal.index, prio, o1, o2, a, b, c))
            f = int((att - 50) * ATTITUDE_SLOPE + 1.0)     # _ftol: truncation toward zero
            weight = f * w
            self._log('##### %d Adding %s (%d) to ToDoList' % (len(self.todo), goal.name, weight))
            self.todo.append(GoalRequestToken(weight, goal.index, prio, o1, o2, a, b, c))
        if not found:
            self._log('##### No goals found')

    def new_already_doing_something_on_to_do_list(self):
        """NewAlreadyDoingSomethingOnToDoList 0x004B9F50 (vslot 0x44): false as soon as a request
        outranks the active goal; else true if some request matches a slot (same id and sprites,
        request priority <= the slot's)."""
        result = False
        for r in self.todo:
            if r.priority > self.goals[0].priority:
                return False
            for s in self.goals:
                if (r.goal == s.goal and r.priority <= s.priority and s.p1 is r.p1
                        and r.p2 is s.p2):
                    result = True
        return result

    def new_add_goal_from_to_do_list(self, flag):
        """NewAddGoalFromToDoList 0x004B9FE0 (vslot 0x48; the bool is unused): S = sum of the
        weights; S <= 0 -> nothing.  r = rand2(0, S) (one draw); the first request with r <= w and
        w != 0 wins, else r -= w (r ranges over S + 1 values, so the first nonzero entry gets one
        extra chance).  The winner becomes a GoalToken (its priority) and goes to AddGoal."""
        n = len(self.todo)
        if n == 0:
            return
        s = 0
        for r in self.todo:
            s += r.weight
        if s <= 0:
            return
        r = rand2(self.pet, 0, s)
        pick = -1
        j = 0
        while pick == -1 and j < n:
            w = self.todo[j].weight
            if r <= w and w != 0:
                pick = j
            else:
                r -= w
            j += 1
        if pick == -1:
            # TBD: only possible with negative Filter weights; the original reads todo[-1]
            # (memory before the array).  PORT: nothing is added.
            _ev(self.pet, 'todo.no_pick', s)
            return
        self.add_goal(GoalToken.from_request(self.todo[pick]))
        self._log('#####->Chose goal %d' % pick)

    def new_reset_to_do_list(self):
        """NewResetToDoList 0x004B8AA0 (vslot 0x4C): destroy the requests, count 0."""
        self.todo = []

    # -- plans: vslots 0x50..0x68 -----------------------------------------------------------------
    def update_plan(self, pt):
        """UpdatePlan 0x004BA290 (vslot 0x50): tick counters (+0x44 / +0x48, /14 into +0x3C / +0x40);
        by plan status (jump table 0x004BA398): 0 -> step 0 (status stays 0: each Plan::Execute
        sets 1 itself on entry); 2 -> status 1 and step = goto (+0x4C; step ticks 0) or
        MoveToPhase(0); 3 -> MoveToPhase(2); 4 -> MoveToPhase(3); 5 -> AdvanceToNextStep, status 1,
        goto -1; (1 and anything else: nothing).  DispatchPlans (pet vslot 0x2FC -> Plan::Execute);
        then if the phase is 0, MoveToPhase(1) -- on whatever plan sits at `pt` now (slot 0's, which
        may hold another goal's plan by then); PrintOutGoals when the step number changed."""
        old_step = pt.step
        pt.ticks += 1
        pt.ticks14 = c_div(pt.ticks, 14)
        pt.step_ticks += 1
        pt.step_ticks14 = c_div(pt.step_ticks, 14)
        st = pt.status
        if st == 0:
            pt.step = 0
        elif st == 2:
            pt.status = 1
            if pt.goto != -1:
                pt.step = pt.goto
                pt.step_ticks = 0
                pt.step_ticks14 = 0
            else:
                self.move_to_phase(pt, 0)
        elif st == 3:
            self.move_to_phase(pt, 2)
        elif st == 4:
            self.move_to_phase(pt, 3)
        elif st == 5:
            self.advance_to_next_step(pt)
            pt.status = 1
            pt.goto = -1
        dispatch_plans(self.pet, pt)
        if c_rem(pt.step, 4) == 0:
            self.move_to_phase(pt, 1)
        if c_div(old_step, 4) + 1 != c_div(pt.step, 4) + 1:
            self.print_out_goals()

    def plan_success(self):
        """PlanSuccess 0x004B92B0 (vslot 0x54): CleanUpAfterPreviousGoal, goal status 3, UpdateGoals."""
        clean_up_after_previous_goal(self.pet)
        self.goals[0].status = 3
        self.update_goals()

    def plan_failure(self):
        """PlanFailure 0x004B92E0 (vslot 0x58): CleanUpAfterPreviousGoal, goal status 4, UpdateGoals."""
        clean_up_after_previous_goal(self.pet)
        self.goals[0].status = 4
        self.update_goals()

    def set_plan_step_status(self, status):
        """SetPlanStepStatus 0x004B9290 (vslot 0x5C): slot 0's plan status = status, UpdateGoals."""
        self.goals[0].pt.status = status
        self.update_goals()

    def advance_to_next_step(self, pt):
        """AdvanceToNextStep 0x004BA3B0 (vslot 0x60): step = step - phase + 4, step ticks 0."""
        pt.step = pt.step - c_rem(pt.step, 4) + 4
        pt.step_ticks = 0
        pt.step_ticks14 = 0

    def move_to_phase(self, pt, phase):
        """MoveToPhase 0x004BA3E0 (vslot 0x64): step = step - phase + `phase`."""
        pt.step = pt.step - c_rem(pt.step, 4) + phase

    def setup_go_to_step(self, pt, step):
        """SetupGoToStep 0x004BA410 (vslot 0x68): step ticks 0 if the step number changes;
        step = `step`, status 2, goto -1, then UpdatePlan at once."""
        if c_div(step, 4) + 1 != c_div(pt.step, 4) + 1:
            pt.step_ticks = 0
            pt.step_ticks14 = 0
        pt.step = step
        pt.status = 2
        pt.goto = -1
        self.update_plan(pt)


# ------------------------------------------------------------------------------------------------
# Pet side (PetSprite vslots; CatSprite 0x0059FA30 / DogSprite 0x005A0448 override none of them)

def generate_new_goal(pet):
    """PetSprite::GenerateNewGoal 0x004BCC70 (vslot 0x2DC; UpdateGoals with an empty slot 0).
    The blocks are not exclusive: several goals can be added in one call, and every AddGoal that
    lands in slot 0 runs UpdateGoals (and the goal's Execute and plan) before the next block.
      A. screen saver (g_ShlGlobals+0x2B): prop = MyGet1AlpoByAdj(0,0,0,0,6,-1); with a prop,
         percentChance(30) is drawn and must pass; unless the active goal is SSBringProp already:
         SSBringProp(0x5F) priority 0x63, a28 = 1 if there is no prop else 0.
      B. g_ShlGlobals+0x274 set and no screen saver: bio7 = GetPetBiorhythm2(7); if
         bio7 >= PetzInfo+0x1C and ftol(difftime(now, PetzInfo+0x44) / 86400) > 0:
         percentChance(bio7 / 5) -> host character (AmIHostChar): off-edge point into +0x4B80,
         (+0x4AF0)->vslot 0x38(x, y), DeleteAllGoalsBeyondIndex(-1, false), DetachSprites(5, 0x29A),
         +0x4B9A = 1, GoToSprite(0x23, 0x63, sp1 = +0x4AF0, a28 = +0x3E08); else EnterPetDoor(0x1A,
         0x63); failed draw -> ActNeglected(0, 0x63).
      C. g_ShlGlobals+0x274 == 0 and percentChance(3) and g_ShlGlobals+0x4D8 == 0:
         EnterPetDoor(0x1A, 0x62).
      D. carrying a dependent pet (word +0x4904 != -1, +0x3EF8 != 0, +0x3E20 < 0x46):
         CarryPet(0x0A, 0x63, sp2 = that pet, a28 = 1) and return;
         else, unless the active goal is non-interruptible (+0x17): context = 3 if
         percentChance(50) (always drawn) or slot 0 is (still) empty, else 2;
         SearchAndAddGoal(context, -1, g_EmptySprite, g_EmptySprite, false)."""
    gm = pet.gm
    shl = pet.shl
    if shl is not None and shl.b2B:
        prop = pet.my_get1_alpo_by_adj(0, 0, 0, 0, 6, -1)
        cur = gm.active_goal_token()
        bringing = cur is not None and cur.goal == GOAL_SS_BRING_PROP
        go = True
        if prop is not None and not percent_chance(pet, 30):
            go = False
        if go and not bringing:
            gm.add_goal(GoalToken(GOAL_SS_BRING_PROP, 0x63, EMPTY_SPRITE, EMPTY_SPRITE,
                                  int(prop is None), -1, -1))
    shl = pet.shl
    if shl.f274 != 0 and not (shl is not None and shl.b2B):
        bio7 = pet.get_pet_biorhythm2(7)
        if bio7 >= pet.petzinfo.f1C:
            days = int(float(gm.clock() - pet.petzinfo.f44) * SECONDS_TO_DAYS)   # difftime, _ftol
            if days > 0:
                if percent_chance(pet, c_div(bio7, 5)):
                    if pet.am_i_host_char():
                        pet.f4B80 = pet.get_any_off_edge_point(gm.pet.sprite)
                        pet.target_sprite_vslot38(pet.f4B80[0], pet.f4B80[1])
                        gm.delete_all_goals_beyond_index(-1, False)
                        pet.detach_sprites(5, DETACH_ALL)
                        pet.f4B9A = 1
                        gm.add_goal(GoalToken(GOAL_GO_TO_SPRITE, 0x63, pet.f4AF0, EMPTY_SPRITE,
                                              pet.f3E08, -1, -1))
                    else:
                        gm.add_goal(GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY_SPRITE, EMPTY_SPRITE))
                else:
                    gm.add_goal(GoalToken(GOAL_ACT_NEGLECTED, 0x63, EMPTY_SPRITE, EMPTY_SPRITE))
    if pet.shl.f274 == 0 and percent_chance(pet, 3) and pet.shl.f4D8 == 0:
        gm.add_goal(GoalToken(GOAL_ENTER_PET_DOOR, 0x62, EMPTY_SPRITE, EMPTY_SPRITE))
    if pet.f4904 != -1 and pet.f3EF8 != 0 and pet.f3E20 < 0x46:
        dep = null_if_none(pet.find_pet_by_dependent_id(pet.f4904))        # 0x0049F6F0(GetDependentID())
        gm.add_goal(GoalToken(GOAL_CARRY_PET, 0x63, EMPTY_SPRITE, dep, 1, -1, -1))
        return
    g = get_active_goal(pet)
    if g is not None and g.f17:
        return
    if percent_chance(pet, 50):
        context = 3
    else:
        context = 2 if gm.goals[0].goal != -1 else 3
    gm.search_and_add_goal(context, -1, EMPTY_SPRITE, EMPTY_SPRITE, False)


def maybe_add_pause_goal(pet, old_goal):
    """PetSprite::MaybeAddPauseGoal 0x004EFD10 (vslot 0x2E0) -> bool (a goal was added).
    Called by UpdateGoals with the finished goal's id and by AddGoal (replace-in-place) with the
    *new* goal's id.  No pause after Pause (0x45) / LookAroundAtToys (0x34), for a newborn, while the
    active goal is non-interruptible (+0x17).  DetachSprites(-1) if +0x3310 != MapFromUBall(3).
    `near`: the active goal involves the cursor, or the user drags a sprite closer than 2 * +0x3E08.
    No pause when the active goal's priority >= 0x62, its Goal byte +0x15 is set, or it is GreetUser,
    RunAwayFromSprite, SuckleSprite, TugOnSprite, StalkAttackSprite; if near, percentChance(90) ->
    no pause.  Then percentChance(20) -> LookAroundAtToys(0x34) priority 0x4B, else Pause(0x45)
    priority 0x63."""
    gm = pet.gm
    if old_goal == GOAL_PAUSE or old_goal == GOAL_LOOK_AROUND_AT_TOYS:
        return False
    if pet.newborn:
        return False
    g = get_active_goal(pet)
    if g is not None and g.f17:
        return False
    if pet.f3310 != pet.map_from_uball(3):
        pet.detach_sprites(-1, DETACH_ALL)
    tok = gm.active_goal_token()
    cursor = pet.cursor_sprite
    grab = pet.user_grab_sprite
    if tok.sp1 is cursor or tok.sp2 is cursor:
        near = True
    elif grab is not None and pet.get_distance_to_sprite1(grab) < pet.f3E08 * 2:
        near = True
    else:
        near = False
    if tok.priority >= 0x62:
        return False
    gid = tok.goal
    if gid != -1:
        e = gm.registry.goal(gid)
        if e is None:
            _ev(pet, 'goal.null_registry', gid)    # TBD: the original reads NULL+0x15 (crash)
        elif e.f15:
            return False
    if gid in (GOAL_GREET_USER, GOAL_RUN_AWAY_FROM_SPRITE, GOAL_SUCKLE_SPRITE, GOAL_TUG_ON_SPRITE,
               GOAL_STALK_ATTACK_SPRITE):
        return False
    if near and percent_chance(pet, 90):
        return False
    if percent_chance(pet, 20):
        gm.add_goal(GoalToken(GOAL_LOOK_AROUND_AT_TOYS, 0x4B, EMPTY_SPRITE, EMPTY_SPRITE))
        return True
    gm.add_goal(GoalToken(GOAL_PAUSE, 0x63, EMPTY_SPRITE, EMPTY_SPRITE))
    return True


def clean_up_after_previous_goal(pet):
    """PetSprite::CleanUpAfterPreviousGoal 0x004F0130 (vslot 0x2E4; AddGoal at slot 0, PlanSuccess,
    PlanFailure): the smart pointers +0x3B80 (-> +0x3B8C) and +0x3EFC (-> +0x3F08) NULL, +0x3B90 = -1;
    if +0x3EF8 and no dependent pet carried (word +0x4904 == -1) and +0x3E20 < 0x8C:
    DetachSprites(-1, 0x29A)."""
    pet.f3B8C = None
    pet.f3B90 = -1
    pet.f3F08 = None
    if pet.f3EF8 != 0 and pet.f4904 == -1 and pet.f3E20 < 0x8C:
        pet.detach_sprites(-1, DETACH_ALL)


def filter_goal(pet, goal, priority, sp1, sp2):
    """PetSprite::FilterGoal 0x004BD4C0 (vslot 0x2E8; AddGoal): FilterGoal(int goal, int *prio,
    sp1, sp2); returns the new *prio.  Only for priority 0x4B:
      1. the first slot with the same sprites and goal and priority < 0x4B gets +0x13C += 1;
      2. held = GetWhatThisSpriteIsHolding1(g_CursorSprite) (pet vslot 0x344); for every slot at
         priority 0x4B: demote it if sp1 is `held`, or if (sp1 is g_EmptySprite, sp2 the cursor and
         the slot's sp1 is not `held`); otherwise, if the new goal is Eat (0x18) or
         InvestigateSprite (0x30), the *new* goal gets priority 0x32 instead; otherwise demote.
         Demote = slot priority 0x3C and every later slot at 0x3C -> 0x32.
         (UpdateGoals puts 0x3C / 0x32 back to 0x4B when such a goal reaches slot 0.)"""
    if priority != 0x4B:
        return priority
    gm = pet.gm
    for s in gm.goals:
        if s.p1 is sp1 and s.p2 is sp2 and s.goal == goal and s.priority < 0x4B:
            s.f13C += 1
            break
    # NULL when the hand is empty, which is not a goal's g_EmptySprite (0x004BD56E, 0x004BD58C)
    held = null_if_none(pet.get_what_this_sprite_is_holding1(pet.cursor_sprite))
    for idx in range(NUM_SLOTS):
        s = gm.goals[idx]
        if s.priority != 0x4B:
            continue
        eat_like = goal == GOAL_EAT or goal == GOAL_INVESTIGATE_SPRITE
        if held is sp1:
            demote = True
        elif sp1 is EMPTY_SPRITE and sp2 is pet.cursor_sprite and s.p1 is not held:
            demote = True
        elif eat_like:
            priority = 0x32
            demote = False
        else:
            demote = True
        if demote:
            s.priority = 0x3C
            for j in range(idx + 1, NUM_SLOTS):
                if gm.goals[j].priority == 0x3C:
                    gm.goals[j].priority = 0x32
    return priority


def dispatch_goals(pet, goal, token):
    """PetSprite::DispatchGoals 0x004EFCD0 (vslot 0x2F8): MapGoal (vslot 0x7F4, identity
    0x004EFD00), then SBehaviorRegistry::DispatchGoal 0x004A8A90: s_registeredGoals[id] without a
    bounds check; non-NULL -> Goal::Execute(pet, token) (Goal vslot 4).
    TBD: id -1 happens (an empty slot 0 at status 0 after GenerateNewGoal added nothing); the
    original then reads data[-1] (heap memory before the array).  PORT: event, no call."""
    mapped = goal
    reg = pet.gm.registry
    if mapped >= reg.goal_count():
        extend_registry(reg, _pet_run(pet))
    if not 0 <= mapped < reg.goal_count():
        _ev(pet, 'goal.dispatch_out_of_range', mapped)
        return
    entry = reg.goals[mapped]
    if entry is not None:
        entry.execute(pet, token)


def dispatch_plans(pet, pt):
    """PetSprite::DispatchPlans 0x0050B130 (vslot 0x2FC; one argument, the PlanToken, whose +4 is
    the plan id): MapPlan (vslot 0x7F8, identity 0x0050B160), then SBehaviorRegistry::DispatchPlan
    0x004A8AC0: s_registeredPlans[id] without a bounds check; non-NULL -> Plan::Execute(pet, pt).
    TBD: plan id -1 (a goal whose Execute set no plan, or the empty slot) reads data[-1] in the
    original.  PORT: event, no call."""
    mapped = pt.plan
    reg = pet.gm.registry
    if mapped >= len(reg.plans):
        extend_registry(reg, _pet_run(pet))
    if not 0 <= mapped < len(reg.plans):
        _ev(pet, 'plan.dispatch_out_of_range', mapped)
        return
    entry = reg.plans[mapped]
    if entry is not None:
        entry.execute(pet, pt)


def are_we_asleep(pet):
    """PetSprite::AreWeAsleep 0x0051B4B0 (vslot 0x314): active goal Sleep (0x57) or SleepTogether
    (0x58) with a28 == 1, or SleepWalk (0x59)."""
    t = pet.gm.active_goal_token()
    if (t.goal == GOAL_SLEEP or t.goal == GOAL_SLEEP_TOGETHER) and t.a28 == 1:
        return True
    return t.goal == GOAL_SLEEP_WALK


def get_active_goal(pet):
    """PetSprite::GetActiveGoal 0x0051B400 (vslot 0x904): the registry Goal of the active goal's id
    (bounds-checked: NULL for -1 or out of range)."""
    return pet.gm.registry.goal(pet.gm.active_goal_token().goal)


def get_has_remove_download_action_request(pet):
    """ScriptSprite::GetHasRemoveDownloadActionReqest 0x0045D560 (vslot 0x134): byte +0x3389."""
    return pet.f3389


# ------------------------------------------------------------------------------------------------
# The pet interface with PORT defaults (also the self-test's fake pet)

class ShlStub:
    """g_ShlGlobals 0x00640A40 bytes read here (PORT defaults: no screen saver, +0x274 = 0,
    +0x4D8 = 0).  TBD: what +0x274 and +0x4D8 mean (+0x274 gates the neglect / host-leaves branch,
    +0x4D8 the pet-door branch)."""

    def __init__(self):
        self.b2B = 0
        self.f274 = 0
        self.f4D8 = 0


class PetzInfoStub:
    """PetzInfo fields read by GenerateNewGoal: +0x1C (compared with biorhythm 7), +0x44 (a time_t)."""

    def __init__(self):
        self.f1C = 0
        self.f44 = 0


class PetStub:
    """Every member the module reads or calls on `pet`, with PORT stand-in values (see the module
    docstring for the original's functions).  Subclass or set attributes to drive it."""

    def __init__(self, gm, rng, sprite='pet'):
        self.gm = gm
        self.rng = rng
        self.sprite = sprite
        self.events = []
        self.newborn = False
        self.shl = ShlStub()
        self.petzinfo = PetzInfoStub()
        self.cursor_sprite = 'cursor'
        self.user_grab_sprite = None
        self.f4904 = -1
        self.f3EF8 = 0
        self.f3E20 = 0
        self.f3E08 = 0
        self.f3310 = 0
        self.f4AF0 = None
        self.f4B80 = (0, 0)
        self.f4B9A = 0
        self.f338C = 0
        self.f3388 = 0
        self.f3389 = 0
        self.f3CE8 = -1
        self.f3B8C = None
        self.f3B90 = -1
        self.f3F08 = None

    def ev(self, *a):
        self.events.append(a)

    def attitude_towards_goal(self, tok):
        return 50

    def do_i_know_of_sprite(self, sp):
        return True

    def is_sprite_in_container1(self, sp):
        return False

    def map_from_uball(self, n):
        return 0

    def detach_sprites(self, a, b):
        self.ev('detach_sprites', a, b)

    def get_distance_to_sprite1(self, sp):
        return 1 << 30

    def get_what_this_sprite_is_holding1(self, sp):
        return None

    def my_get1_alpo_by_adj(self, *a):
        return None

    def get_pet_biorhythm2(self, n):
        return 0x32

    def am_i_host_char(self):
        return False

    def get_any_off_edge_point(self, sp):
        return (0, 0)

    def target_sprite_vslot38(self, x, y):
        pass

    def find_pet_by_dependent_id(self, i):
        return None


class MsvcRand:
    """MSVCRT rand(): seed = seed * 214013 + 2531011, (seed >> 16) & 0x7FFF."""

    def __init__(self, seed=1):
        self.seed = seed & 0xFFFFFFFF
        self.draws = 0

    def rand(self):
        self.seed = (self.seed * 214013 + 2531011) & 0xFFFFFFFF
        self.draws += 1
        return (self.seed >> 16) & 0x7FFF


# ------------------------------------------------------------------------------------------------
# self-test

def _selftest(json_out=None):
    """Three traced cases (also the fixture of tests/goalmanager.test.mjs with --json OUT)."""
    out = []
    log = out.append
    tick = [0]
    clock = lambda: 1000000 + tick[0]

    # A fake registry: real ids (so GOAL_BYTES apply) with test filters / executes / plans.
    def idle_filter(pet, ctx, ev, sp1, sp2):
        return (0x32, 0x4B) if ctx == 3 and sp1 is EMPTY_SPRITE else None

    def eat_filter(pet, ctx, ev, sp1, sp2):
        return (0x14, 0x4B, 'bowl', EMPTY_SPRITE, 7, -1, -1)

    def repeat_tail(pet, g):
        if g.status == 3:
            g.status = 5
        elif g.status == 4:
            g.status = 5

    def make_exec(plan):
        def ex(pet, g):
            g.f139 = 1
            log('    execute goal %d status %d' % (g.goal, g.status))
            if g.status == 0:
                g.f138 = 1
                g.pt.plan = plan
                g.pt.a28 = g.goal
                return
            repeat_tail(pet, g)
        return ex

    def plan_tail(pet, pt, before):
        # the common Plan::Execute ending (as petbrain._plan_tail): ok phase -> status 5 +
        # UpdatePlan (advance), fail phase -> PlanFailure
        if before != pt.plan:
            return
        if pt.step & 3 == 2:
            pt.status = 5
            pet.gm.update_plan(pt)
        elif pt.step & 3 == 3:
            pet.gm.plan_failure()

    def two_step_plan(pet, pt):
        """Like the real plans: status 0 -> 1 on entry (UpdatePlan leaves it at 0).  Step 0 runs
        2 ticks then SetPlanStepStatus(3) (ok -> advance to step 1); step 1 goes back to step 0
        once with SetupGoToStep, the second time PlanSuccess."""
        before = pt.plan
        n, ph = c_div(pt.step, 4), pt.step & 3
        log('    plan %d step %d.%d ticks %d/%d' % (pt.plan, n, ph, pt.ticks, pt.step_ticks))
        if pt.status == 0:
            pt.status = 1
        if n == 0 and ph == 1 and pt.step_ticks >= 2:
            pet.gm.set_plan_step_status(3)
            return
        if n == 1 and ph == 1:
            if pt.f50 == 0:
                pt.f50 = 1
                pet.gm.setup_go_to_step(pt, 0)
            else:
                pet.gm.plan_success()
            return
        plan_tail(pet, pt, before)

    def pause_plan(pet, pt):
        before = pt.plan
        n, ph = c_div(pt.step, 4), pt.step & 3
        log('    plan %d step %d.%d' % (pt.plan, n, ph))
        if pt.status == 0:
            pt.status = 1
        if ph == 1 and pt.step_ticks >= 1:
            pet.gm.plan_success()
            return
        plan_tail(pet, pt, before)

    goals = [GoalEntry(i, 'G%d' % i, GOAL_BYTES[i]) for i in range(109)]
    goals[44] = GoalEntry(44, 'Idle', GOAL_BYTES[44], idle_filter, make_exec(54))
    goals[24] = GoalEntry(24, 'Eat', GOAL_BYTES[24], eat_filter, make_exec(54))
    goals[69] = GoalEntry(69, 'Pause', GOAL_BYTES[69], None, make_exec(1))
    goals[52] = GoalEntry(52, 'LookAroundAtToys', GOAL_BYTES[52], None, make_exec(1))
    plans = [PlanEntry(i, 'P%d' % i) for i in range(111)]
    plans[54] = PlanEntry(54, 'TwoStep', two_step_plan)
    plans[1] = PlanEntry(1, 'Pause', pause_plan)
    reg = Registry(goals, plans)

    # 1. The tick loop from an empty stack.
    gm = GoalManager(reg, clock, trace=log)
    pet = PetStub(gm, MsvcRand(1))
    pet.attitude_towards_goal = lambda tok: 100 if tok.goal == 24 else 75
    gm.init_goal_manager(pet)
    gm.set_goal_processing(True)
    for t in range(12):
        tick[0] = t
        log('tick %d (rand draws so far %d)' % (t, pet.rng.draws))
        gm.update_goals()
    trace1 = list(out)

    # 2. AddGoal ordering and pre-emption.
    out.clear()
    gm2 = GoalManager(reg, clock, trace=log)
    pet2 = PetStub(gm2, MsvcRand(7))
    gm2.init_goal_manager(pet2)
    gm2.processing = True
    log('add Eat 0x4B (empty stack -> slot 0, runs at once)')
    gm2.add_goal(GoalToken(24, 0x4B, 'bowl', EMPTY_SPRITE))
    assert gm2.goals[0].goal == 24 and gm2.goals[0].status == 1
    log('add Idle 0x19 (lower: slot 1, not run)')
    gm2.add_goal(GoalToken(44, 0x19, EMPTY_SPRITE, EMPTY_SPRITE))
    assert [s.goal for s in gm2.goals[:2]] == [24, 44]
    log('add Eat 0x4B again with the same sprite: rejected')
    gm2.add_goal(GoalToken(24, 0x4B, 'bowl', EMPTY_SPRITE))
    assert [s.goal for s in gm2.goals[:3]] == [24, 44, -1]
    # Eat has +0x138 set by its Execute, so a pre-empting goal replaces it in place.
    gm2.goals[0].f138 = 0
    log('add Pause 0x63 (pre-empts: Eat -> slot 1, status 2, saved at +0x24 as Eat +0x16 = 1)')
    gm2.add_goal(GoalToken(69, 0x63, EMPTY_SPRITE, EMPTY_SPRITE))
    assert [s.goal for s in gm2.goals[:3]] == [69, 24, 44]
    assert gm2.goals[1].status == 2 and gm2.saved.goal == 24
    # +0x139 stays with the slot: Eat ran in slot 0 (f139 1), its copy in slot 1 has slot 1's 0
    assert gm2.goals[0].f139 == 1 and gm2.goals[1].f139 == 0
    log('add Pause 0x63 again while +0x138 set: same id and sp1 at >= priority -> rejected')
    gm2.add_goal(GoalToken(69, 0x63, EMPTY_SPRITE, EMPTY_SPRITE))
    assert [s.goal for s in gm2.goals[:3]] == [69, 24, 44]
    log('add Eat 0x63, same sprite: the Eat at 0x4B in slot 1 is deleted (loop 2), and Pause in')
    log('slot 0 (+0x138 set) is replaced in place; MaybeAddPauseGoal(24) -> false (priority 0x63)')
    gm2.add_goal(GoalToken(24, 0x63, 'bowl', EMPTY_SPRITE))
    assert [(s.goal, s.priority) for s in gm2.goals[:3]] == [(24, 0x63), (44, 0x19), (-1, 0)]
    trace2 = list(out)

    # 3. TrimGoals: deletes every other slot from the first match.
    out.clear()
    gm3 = GoalManager(reg, clock)
    pet3 = PetStub(gm3, MsvcRand(3))
    gm3.init_goal_manager(pet3)
    layout = [(1, 0x63), (2, 0x32), (3, 0x32), (4, 0x19), (5, 0x32), (6, 0x32), (7, 0x32)]
    for i, (gid, p) in enumerate(layout):
        gm3.goals[i].goal, gm3.goals[i].priority = gid, p
    gm3.trim_goals(0x32, 2)
    left = [(s.goal, s.priority) for s in gm3.goals if s.goal != -1]
    log('TrimGoals(0x32, 2) on %s -> %s' % (layout, left))
    assert left == [(1, 0x63), (3, 0x32), (5, 0x32), (7, 0x32)], left
    trace3 = list(out)

    print('== 1. empty stack, GenerateNewGoal, plans, goal end -> next goal in the same tick')
    print('\n'.join(trace1))
    print('== 2. AddGoal ordering / pre-emption')
    print('\n'.join(trace2))
    print('== 3. TrimGoals quirk')
    print('\n'.join(trace3))
    # sanity on test 1
    assert any('Chose goal' in s for s in trace1)
    assert pet.events == [] or all(e[0] != 'goal.dispatch_out_of_range' for e in pet.events), \
        pet.events
    print('events of test 1:', pet.events)
    try:
        r = registry_from_petbrain()
        print('registry_from_petbrain: %d goals, %d plans' % (len(r.goals), len(r.plans)))
    except Exception as e:      # petbrain is being edited in parallel
        print('registry_from_petbrain failed:', e)
    if json_out:
        import json
        with open(json_out, 'w', encoding='utf-8') as f:
            json.dump({'trace1': trace1, 'trace2': trace2, 'trace3': trace3,
                       'events1': [list(e) for e in pet.events], 'draws1': pet.rng.draws}, f, indent=0)
        print('wrote', json_out)
    print('ok')


if __name__ == '__main__':
    _selftest(sys.argv[2] if len(sys.argv) > 2 and sys.argv[1] == '--json' else None)
