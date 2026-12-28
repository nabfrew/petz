#!/usr/bin/env python3
"""Every goal's Filter (Goal vslot 0xC), transcribed from `Petz 4.exe` (docs/reverse-engineering/notes/goalfilters.md).

`GoalManager::SearchGoals` 0x004B9B30 calls the Filter of all 109 registered goals, in registry
order, for every goal search (context 0 HandleEvents, 1 HandleBiorhythms, 2/3 GenerateNewGoal).
Many Filters draw MSVCRT rand() (one global stream, shared with the SCP VM), directly or through
the pet functions they call, so the port's random stream only matches the original's once every
Filter is here with its draws in order.  2-byte Filters (`xor eax, eax; ret 0x24`) are not
transcribed: they return 0 and draw nothing.  GoalIdle's Filter is petbrain.goal_idle_filter.

Python form (tools/goalmanager.py `_call_filter`):

    goal_x_filter(b, context, event, sp1, sp2) -> None | (w, prio) | (w, prio, sp1, sp2, a, b, c)

`b` is the pet (a Brain with the FilterMixin methods).  The original's signature is
`Filter(CharacterSprite &pet, GoalSearchContext, EventName, int &prio, XTSmartPtr &sp1,
XTSmartPtr &sp2, int &a, int &b, int &c)`; SearchGoals resets prio to 0, a/b/c to -1 and the
sprites to its own arguments before every Filter, and ignores the outputs when the weight is 0,
so a weight-0 return is None whatever the Filter wrote.  Sprites: None is g_EmptySprite (and
NULL; see goalmanager.EMPTY_SPRITE), `b.sprite` the pet itself, `b.cursor_sprite` the cursor.

Every pet / world query goes through a FilterMixin method named after the original function (VA in
its docstring).  A method called on the pet itself takes no receiver; when the original calls the
same virtual on another sprite, the `_of(sp, ...)` variant takes the receiver first.  Leaf data
(biorhythms, emotions, genome attitudes, relationships, sprite lists, other pets) are `PORT:`
stand-ins for a lone adult pet in a playscene with no toys and no user input; functions on the
path that draw rand() are transcribed with their draws.

    python tools/goalfilters.py        self-test: every Filter, contexts 1/2/3, MSVCRT rand seed 1
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import spritesearch as SS  # noqa: E402
from spritesearch import AdjMatch  # noqa: E402  (the Match family: Match / ManyMatch / AdjMatch)

EMPTY = GM.EMPTY_SPRITE        # g_EmptySprite 0x00644018 (None, as in petbrain / goalmanager)

MID_DATA_VALUE = 50            # Allele::cMidDataValueValue 0x0059D9E4
DEFAULT_SPREAD = 100           # the int after it (0x0059D9E8); also DataValue +0xC
PERCENT = 0.01                 # double 0x00597800


def is_empty(sp):
    """The inlined `sp == NULL || sp == g_EmptySprite` test."""
    return sp is None or sp is EMPTY


def c_div(a, b):
    """C integer division (truncates toward zero)."""
    return GM.c_div(a, b)


def ftol(x):
    """_ftol 0x00585200: truncation toward zero (the FPU is in chop mode for the conversion)."""
    return int(x)


# ------------------------------------------------------------------------------------------------
# DataValue (vtable 0x0059DA3C, an Allele; 0x20 bytes)

class DataValue:
    """DataValue: +4 value (-1 = unset), +8 spread, +0xC 100, +0x10 1, +0x11 0, +0x12 bool kind,
    +0x14 drift offset, +0x18 60 (centering rate), +0x1C last update.  Center() (vslot 4,
    0x0053A020) = Update() + offset + value.  Update 0x0053A290 drifts +0x14 toward 0 by
    timeGetTime()/17: a freshly constructed DataValue has offset 0, so it is a no-op here."""

    def __init__(self, value=-1, spread=0, kind=False):
        self.value = value       # +4
        self.spread = spread     # +8
        self.kind = kind         # +0x12 (DataValue(bool))
        self.offset = 0          # +0x14

    @classmethod
    def from_bool(cls, b):
        """DataValue(bool) 0x0053A1D0: value -1, spread 0, +0x12 = b."""
        return cls(-1, 0, bool(b))

    def center(self):
        """DataValue::Center 0x0053A020 (Update is a no-op with offset 0)."""
        return self.offset + self.value

    def overlap(self, other):
        """DataValue::Overlap 0x0053A330: 50 if either value is -1; bool kind: 100 if the values
        share a bit else 0; else max(0, 100 - |center(this) - center(other)| * 100 /
        (other.spread + this.spread + 1)) (C division)."""
        if self.value == -1 or other.value == -1:
            return 50
        if self.kind:
            return 100 if (other.value & self.value) else 0
        d = abs(self.center() - other.center()) * 100
        r = 100 - c_div(d, other.spread + self.spread + 1)
        return r if r >= 0 else 0


# ------------------------------------------------------------------------------------------------
# RelationshipRange (9 dwords, by value): MCIFilter / MatchRelationships / RangeCheck read only
# dwords 2, 3, 6, 7, 8.  The wrappers never write dwords 0, 1, 4, 5 (stack garbage, never read).

class RelationshipRange:
    def __init__(self, lo1, lo2, hi1, hi2, mode):
        self.lo1, self.lo2, self.hi1, self.hi2, self.mode = lo1, lo2, hi1, hi2, mode   # [2] [3] [6] [7] [8]


class Relationship:
    """The 0x10-byte struct GetSpriteRelationship (vslot 0x74C) fills: +0 read by IFeelOKAbout,
    +8 / +0xC by MatchRelationships (+4 unread here)."""

    def __init__(self, f0=50, f4=0, f8=0, fC=0):
        self.f0, self.f4, self.f8, self.fC = f0, f4, f8, fC


# ------------------------------------------------------------------------------------------------
# The prologue every non-stub Filter inlines

def _gate(b, gid):
    """dynamic_cast<PetSprite*>(pet), then: carrying a dependent (word +0x4904 != -1) needs Goal
    byte +0x19, a newborn (vslot 0x45C) +0x1A, an infant (vslot 0x460) +0x1B.  False = return 0."""
    g = GM.GOAL_BYTES[gid]
    if b.f4904 != -1 and not g[5]:
        return False
    if b.get_is_newborn() and not g[6]:
        return False
    if b.get_is_infant() and not g[7]:
        return False
    return True


# ------------------------------------------------------------------------------------------------
# The pet / world interface

class FilterMixin:
    """Every function the Filters call on the pet, the sprites and the world.  Mix into the Brain
    (class Brain(..., FilterMixin)); the names that petbrain.Brain / goalmanager.PetStub already
    define keep their signatures there.  `PORT:` marks a stand-in value (lone adult pet in a
    playscene, no toys, no other pets, no user input).  petbrain.Brain replaces the stand-ins the
    scene model answers (get_adj_region, get_is_catz_of / dogz / mice / toyz, area_collect_hosts,
    get_draw_point_of, get_draw_rect, get_grabbing_of, get_rooted_of, is_basket_like_of,
    get_sprite_holding_sprite1, shl_2b0): the ones here serve the self-test pet."""

    # PORT: the biorhythm value for every index (Brain / PetStub use 0x32 too).  With 50,
    # AmIOKToDoStuff draws percentChance(100 - bio3) (bio3 >= 50).
    PORT_BIORHYTHM = 0x32
    # PORT: g_ShlGlobals+0x30 when the brain has no script VM env (CShlGlobals::CShlGlobals
    # 0x004536A0 sets it to 1; no other writer found).  scriptvm's Env.shl_30 is 0.
    PORT_SHL_30 = 1

    # -- rand -------------------------------------------------------------------------------
    def rand(self):
        """MSVCRT rand() (the one global stream)."""
        return self.rng.rand()

    def percent_chance(self, n):
        """AlpoSprite::percentChance 0x00520D10 (vslot 0x2BC): (rand() >> 2) % 100 < n."""
        return ((self.rng.rand() >> 2) % 100) < n

    def rand2(self, lo, hi):
        """rand2 0x0046C0E0: no draw when hi <= lo."""
        return GM.rand2(self, lo, hi)

    # -- the pet's age / kind ---------------------------------------------------------------
    def get_is_newborn(self):
        """PetSprite::GetIsNewborn 0x0054C330 (vslot 0x45C)."""
        return bool(getattr(self, 'newborn', False))

    def get_is_infant(self):
        """PetSprite::GetIsInfant 0x0054C340 (vslot 0x460)."""
        return bool(getattr(self, 'infant', False))

    def get_is_adult(self):
        """PetSprite::GetIsAdult 0x0054C370 (vslot 0x468)."""
        return bool(getattr(self, 'adult', True))

    def get_is_catz(self):
        """vslot 0x14: CatSprite::GetIsCatz 0x0054F7E0 / DogSprite 0x0054F900."""
        return self.adj_species == 0

    def get_is_dogz(self):
        """vslot 0x18: CatSprite::GetIsDogz 0x0054F7D0 / DogSprite 0x0054F8F0."""
        return self.adj_species == 1

    def get_is_petz_of(self, sp):
        """vslot 0x10 GetIsPetz (PetSprite 0x0054C2E0 true; AlpoSprite/XSprite false) on any sprite.
        PORT: only the pet itself is a pet (no other pets in the scene)."""
        return sp is not None and sp is self.sprite

    def get_is_catz_of(self, sp):
        """vslot 0x14 on another sprite.  PORT: no other pets."""
        return sp is self.sprite and self.get_is_catz()

    def get_is_dogz_of(self, sp):
        """vslot 0x18 on another sprite.  PORT: no other pets."""
        return sp is self.sprite and self.get_is_dogz()

    def get_is_mice_of(self, sp):
        """vslot 0x1C XSprite::GetIsMice 0x0045D100 on a sprite.  PORT: no mice."""
        return False

    def get_is_toyz_of(self, sp):
        """vslot 0x20 XSprite::GetIsToyz 0x0045D110 on a sprite.  PORT: no toys (g_EmptySprite and
        the cursor are not toys)."""
        return False

    def is_this_a_pet(self, sp):
        """AlpoSprite::IsThisAPet 0x00520C80 (vslot 0x270): sp != NULL && sp->GetIsPetz()."""
        return sp is not None and self.get_is_petz_of(sp)

    def am_i_host_char(self):
        """PetSprite::AmIHostChar 0x0054C410 (vslot 0x92C).  PORT: false."""
        return False

    # -- adj values -------------------------------------------------------------------------
    def get_adj_value(self, n):
        """AlpoSprite::GetAdjValue 0x00520730 (vslot 0x18C) on the pet: adj[n] (+0x3AC8).
        adj 1 = species (0 cat, 1 dog).  PORT: the others as the AlpoSprite constructor leaves
        them (-1; adj 21 = 50, adj 22 = 0)."""
        if n == 1:
            return self.adj_species
        return {21: 50, 22: 0}.get(n, -1)

    def get_adj_value_of(self, sp, n):
        """GetAdjValue (vslot 0x18C) on another sprite.  g_EmptySprite is a Sprite_Util that
        Sprite_Util::InitUtil 0x00566FE0 initialises through vslot 0x1F8 with type -1: its adj
        values are the AlpoSprite constructor's (-1; adj 21 = 50, adj 22 = 0).  The cursor's adj 0 is
        4 (InitCursorSprite 0x005334D0).  PORT: anything else as the constructor's."""
        if sp is self.sprite:
            return self.get_adj_value(n)
        if n == 0 and sp == 'cursor':
            return 4
        return {21: 50, 22: 0}.get(n, -1)

    # -- biorhythms, traits, attitudes ------------------------------------------------------
    def get_pet_biorhythm2(self, n):
        """PetSprite::GetPetBiorhythm2(this, n) 0x00490390 (vslot 0x718): the XBrain at
        PetzInfo+0x9B0 + n*0x2C, its vslot 0xC.  PORT: PORT_BIORHYTHM."""
        return self.PORT_BIORHYTHM

    def get_pet_biorhythm2_of(self, sp, n):
        """GetPetBiorhythm2(sp, n): 0x32 when sp is not a pet (vslot 0x10), else its biorhythm."""
        if sp is self.sprite:
            return self.get_pet_biorhythm2(n)
        if not self.get_is_petz_of(sp):
            return 0x32
        return self.PORT_BIORHYTHM

    def get_behavioral_attitude(self, sp, trait):
        """Personality::GetBehavioralAttitude 0x004CD900 of sp's personality (vslot 0x2F0): the
        genome's BehaviorDescriptor entry (PetzInfo+0x5BB84, +4 data + trait*0x20), or
        DataValue(50, 0) when there is none.  PORT: DataValue(50, 0), the original's own fallback."""
        return DataValue(MID_DATA_VALUE, 0)

    def get_trait_value2(self, sp, trait):
        """CharacterSprite::GetTraitValue2(sp, trait) 0x00531BB0 (vslot 0x418): Center() of sp's
        behavioral attitude `trait`."""
        return self.get_behavioral_attitude(sp, trait).center()

    def map_trait_to_range(self, trait, a, b):
        """CharacterSprite::MapTraitToRange 0x00531A50 (vslot 0x414): v = Center() of the pet's
        attitude `trait`; b > a: a + ftol((b - a) * (v * 0.01)); else b + ftol((a - b) *
        (1 - v * 0.01))."""
        v = self.get_behavioral_attitude(self.sprite, trait).center()
        if b > a:
            lo, rng, f = a, b - a, v * PERCENT
        else:
            lo, rng, f = b, a - b, 1.0 - v * PERCENT
        return ftol(float(rng) * f) + lo

    def genome_behavior_attitude(self, trait):
        """The genome DataValue Personality::MatchAttitude(dv, int) 0x004CE060 copies: PetzInfo
        +0x5BB84 -> +4 + trait*0x20 (no NULL check there).  PORT: DataValue(50, 0), as
        GetBehavioralAttitude's fallback."""
        return DataValue(MID_DATA_VALUE, 0)

    def match_attitude(self, dv, trait):
        """Personality::MatchAttitude(DataValue const &, int) 0x004CE060: Overlap(genome attitude
        `trait`, dv)."""
        return self.genome_behavior_attitude(trait).overlap(dv)

    def sprite_attitude_value(self, sp):
        """MatchAttitude(dv, sprite) 0x004CE0E0's attitude toward a sprite (a pet: 50 for the Similarity):
        clamp(BehaviorDescriptor::Similarity(PetzInfo+0x5BB80, SpriteDescriptor(sp)) 0x004CFA80 +
        AssociationMatrix::GetAssociation(PetzInfo+0x5BB7C, sp, time(NULL)) 0x004CED90, 0, 100).
        PORT: 50."""
        return MID_DATA_VALUE

    def match_attitude_sprite(self, dv, sp):
        """Personality::MatchAttitude(DataValue const &, XTSmartPtr const &) 0x004CE0E0: a =
        cMidDataValueValue (50) for g_EmptySprite / NULL, else the attitude toward the sprite (a pet's: 50,
        another's: Similarity; + Association, clamped 0..100); Overlap(DataValue(a, 0), dv).
        (time(NULL) is read first and only passed to GetAssociation.)"""
        a = MID_DATA_VALUE if is_empty(sp) else self.sprite_attitude_value(sp)
        return DataValue(a, 0).overlap(dv)

    # -- moods ------------------------------------------------------------------------------
    def emotion_of(self, n, sp):
        """EmotionManager (+0x3D58) vslot 0x1C (n, sprite): the pet's emotion n toward sp.
        PORT: 0 (emotions not ported)."""
        return 0

    def am_i_ok_to_do_stuff(self):
        """PetSprite::AmIOKToDoStuff 0x004BD600 (vslot 0x7D8): b0, b1, b3 = biorhythms 0, 1, 3;
        all three tests are evaluated: (b0 > 20 or percentChance(b0)) and (b1 > 20 or
        percentChance(b1)) and (b3 < 50 or percentChance(100 - b3))."""
        b0 = self.get_pet_biorhythm2(0)
        b1 = self.get_pet_biorhythm2(1)
        b3 = self.get_pet_biorhythm2(3)
        ok0 = b0 > 0x14 or self.percent_chance(b0)
        ok1 = b1 > 0x14 or self.percent_chance(b1)
        ok3 = b3 < 0x32 or self.percent_chance(100 - b3)
        return ok0 and ok1 and ok3

    def get_sprite_relationship(self, sp):
        """PetSprite::GetSpriteRelationship 0x00512030 (vslot 0x74C)(sp, &rel, 0).  PORT: a
        neutral Relationship(50, 0, 0, 0)."""
        return Relationship()

    def get_sprite_relationship_of(self, who, sp):
        """GetSpriteRelationship called on another pet `who` (MatchRelationships).  PORT."""
        return Relationship()

    def i_feel_ok_about(self, sp):
        """PetSprite::IFeelOKAbout 0x004BD6B0 (vslot 0x7E0): true for NULL / g_EmptySprite; r =
        GetSpriteRelationship(sp); r.f0 < 50 and percentChance(100 - r.f0) -> false; else a pet
        with any of emotions 2, 4, 6, 8, 10 toward it > 50 -> false; else true."""
        if is_empty(sp):
            return True
        r = self.get_sprite_relationship(sp)
        if r.f0 < 0x32 and self.percent_chance(100 - r.f0):
            return False
        if self.is_this_a_pet(sp):
            for e in (2, 4, 6, 8, 10):
                if self.emotion_of(e, sp) > 0x32:
                    return False
        return True

    def meet_food_finickiness_requirement(self, sp):
        """PetSprite::MeetFoodFinickinessRequirement 0x0049A890 (vslot 0x4C0).  PORT: true
        (reached only for a sprite with adj 0xC > 0: food)."""
        return True

    def i_feel_finicky_about(self, sp):
        """PetSprite::IFeelFinickyAbout 0x004BD7B0 (vslot 0x7E4).  NULL -> false (g_EmptySprite is
        not NULL in the original: it goes on); trait 9 <= 50 -> false; bio1 > 90; sp is the
        cursor: (bio1 > 90 or percentChance(10)) and percentChance(25) -> true; adj 0xC > 0 ->
        !MeetFoodFinickinessRequirement; a toy (vslot 0x20): adj 0x1D > 0 or adj 0x1F > 0 ->
        false, else percentChance(50); a mouse (0x1C): percentChance(90); a pet: its trait 9 <=
        50; else false."""
        if sp is None and EMPTY is not None:
            return False
        if self.get_trait_value2(self.sprite, 9) <= 0x32:
            return False
        hi = self.get_pet_biorhythm2(1) > 0x5A
        if sp is self.cursor_sprite:
            if (hi or self.percent_chance(10)) and self.percent_chance(0x19):
                return True
        if self.get_adj_value_of(sp, 0xC) > 0:
            return not self.meet_food_finickiness_requirement(sp)
        if self.get_is_toyz_of(sp):
            if self.get_adj_value_of(sp, 0x1D) > 0:
                return False
            if self.get_adj_value_of(sp, 0x1F) > 0:
                return False
            return self.percent_chance(0x32)
        if self.get_is_mice_of(sp):
            return self.percent_chance(0x5A)
        if self.get_is_petz_of(sp):
            return self.get_trait_value2(sp, 9) <= 0x32
        return False

    # -- other pets (MCIFilter) -------------------------------------------------------------
    def already_involved_with(self, sp, event, flag):
        """PetSprite::AlreadyInvolvedWith 0x004BD440 (vslot 0x7D0).  PORT: false (reached only
        with another pet as sp2)."""
        return False

    def am_i_an_adult_to_you(self, sp):
        """PetSprite::AmIAnAdultToYou 0x0051C930 (vslot 0x91C) on the pet: own biorhythm 8 >= 50
        and sp's biorhythm 8 <= 30."""
        return self.get_pet_biorhythm2(8) >= 0x32 and self.get_pet_biorhythm2_of(sp, 8) <= 0x1E

    def am_i_an_adult_to_you_of(self, who, sp):
        """AmIAnAdultToYou called on another pet `who` with sp.  PORT: false (no other pets)."""
        return False

    def active_goal_id_of(self, sp):
        """sp's GoalManager (+0x3D54) vslot 0xC (the active GoalToken), its id (+4).  PORT: -1."""
        return -1

    def chance_of_interacting_with_nearby_pet(self):
        """PetSprite::ChanceOfInteractingWithNearbyPet 0x004BD8E0 (vslot 0x7E8): +0x3E20 < 0x1A4
        -> 90, < 0x348 -> 70, else 40."""
        v = self.f3E20
        if v < 0x1A4:
            return 0x5A
        return 0x46 if v < 0x348 else 0x28

    def match_relationships(self, sp2, rr, flag):
        """PetSprite::MatchRelationships 0x004EFAA0 (vslot 0x810)(XTSmartPtr &sp2, rr, flag):
        rr.lo1 == -1 -> true; A = GetSpriteRelationship(sp2), B = sp2->GetSpriteRelationship(pet);
        lo1 >= 1: IFeelOKAbout(sp2) and not IFeelFinickyAbout(sp2) and lo1 <= A.f8, B.f8 <= hi1
        and (lo1 < 2 or lo2 <= A.fC, B.fC <= hi2); lo1 < 1: not flag or lo1 <= A.f8 <= hi1."""
        if rr.lo1 == -1:
            return True
        ra = self.get_sprite_relationship(sp2)
        rb = self.get_sprite_relationship_of(sp2, self.sprite)
        if rr.lo1 >= 1:
            if not self.i_feel_ok_about(sp2):
                return False
            if self.i_feel_finicky_about(sp2):
                return False
            if not (rr.lo1 <= ra.f8 <= rr.hi1) or not (rr.lo1 <= rb.f8 <= rr.hi1):
                return False
            if rr.lo1 < 2:
                return True
            return rr.lo2 <= ra.fC <= rr.hi2 and rr.lo2 <= rb.fC <= rr.hi2
        if flag:
            return rr.lo1 <= ra.f8 <= rr.hi1
        return True

    # -- world ------------------------------------------------------------------------------
    def shl_30(self):
        """g_ShlGlobals+0x30 (TBD meaning).  The script VM's Env.shl_30 when the brain has one,
        else PORT_SHL_30."""
        vm = getattr(self, 'vm', None)
        env = getattr(vm, 'env', None)
        if env is not None:
            return env.shl_30
        return self.PORT_SHL_30

    def cursor_f3cc4(self):
        """g_CursorSprite+0x3CC4, the frames the cursor stayed still (Mate: > 0x20D0 refuses), mirrored
        into run.vars['cursorWiggles'] by tools/cursorsprite.py; 0 for this mixin's self-test pet."""
        run = getattr(getattr(self, 'pet', None), 'run', None)
        return run.vars.get('cursorWiggles', 0) if run is not None else 0

    def petzinfo_f5bb8c(self):
        """PetzInfo(+0x4B74)+0x5BB8C, the zygote (Mate: a pregnant pet refuses); 0 for this mixin's
        self-test pet."""
        return getattr(getattr(self, 'petzinfo', None), 'f5BB8C', 0)

    def did_goal_recently(self, goal, seconds):
        """GoalManager::DidGoalRecently 0x004B98D0 on the pet's GoalManager."""
        return self.gm.did_goal_recently(goal, seconds)

    # -- the area's adjective regions -------------------------------------------------------
    # The self-test pet's area regions, {n: [(left, top, right, bottom), ...]} (none).  The real
    # Brain reads the running scene's (petbrain: tools/xregion.py from the scene's adjRegion).
    PORT_AREA_ADJ_REGIONS = {}

    def get_adj_region(self, n):
        """Area::GetAdjRegion(EAreaAdj n) 0x00526EB0 (vslot 0x48) of the current area (g_Area
        0x00643AD0): the XRegion at [area+0x65C] + n*0x34 (+0x65C points to an array of 31).  The
        Filters read its rect count (+0x2C owner ? owner->vslot 8(+0x30) : +4; the areas' owners
        are NULL) and rect i (16 bytes; owner ? owner->vslot 0x10(+0x30) : +0 + i*16).  Returned
        as a list of (left, top, right, bottom).  Readers: 0 BurySprite / PlanDig, 4 RunAround,
        5 SniffSprite, 6 WatchClouds, 7 SunYourself, 8 RollOnGround, 9 SharpenClawsOnSprite, 10
        JumpThroughHoop (and 2 Sprite_Seed).  Here PORT_AREA_ADJ_REGIONS (petbrain.Brain overrides
        it with the scene's)."""
        return list(self.PORT_AREA_ADJ_REGIONS.get(n, ()))

    def area_adj_region_count(self, n):
        """The inlined rect count of Area::GetAdjRegion(n) 0x00526EB0 (see get_adj_region)."""
        return len(self.get_adj_region(n))

    # -- from the Filters (toys, area, other sprites) ----------------------------------------
    # -- the cursor / screen saver ----------------------------------------------------------
    def shl_2b(self):
        """g_ShlGlobals+0x2B (byte): the screen saver is running.  b.shl.b2B."""
        return self.shl.b2B
    # -- relationships -------------------------------------------------------------------------
    def match_relationship_range_check(self, rr, adult):
        """PetSprite::MatchRelationshipRangeCheck 0x004EFB90 (vslot 0x814)(RelationshipRange rr by
        value, bool adult): mode (rr[8]) 1 -> true; adult: mode 0 -> false; not adult: mode 2 ->
        false; else true.  (The same test MCIFilter inlines.)"""
        if rr.mode == 1:
            return True
        if adult:
            return rr.mode != 0
        return rr.mode != 2
    # -- containers / holding ---------------------------------------------------------------
    def is_sprite_in_strong_container1(self, sp):
        """CharacterSprite::IsSpriteInStrongContainer1 0x0052EF40 (vslot 0x360)(sp): NULL -> false;
        held by a pet (GetSpriteHoldingThis 0x005267C0, vslot 0x10) -> false; a mouse: its
        +0x3D08 vslot 8 == 1; else adj 2 == 10 and !+0x3C74, vslots 0x218 / 0x268 / 0x264, the
        case (g_Case_ptr) and +0x3B68->+0x353C tests.  No draws.  A bare filter's stand-in: the Brain's
        is spritesearch.is_sprite_in_strong_container."""
        return False
    # -- toy searches ---------------------------------------------------------------------------
    def get_favorite_toy(self):
        """PetSprite::GetFavoriteToy 0x00512410 (vslot 0x754): Personality::GetFavoriteSprite(6), returned
        only when it is among GetAllToys(1, NULL, &l, 1, 0).  No draws."""
        fav = self.get_favorite_sprite(6)
        if fav is None or not any(q is fav for q in self.get_all_toys(None, True, True)):
            return None
        return fav

    f3E08 = 0          # PORT: [pet+0x3E08] (Brain has it; the harness sets 0)
    # -- personality ---------------------------------------------------------------------------
    def get_sprite_attitude(self, n):
        """Personality::GetSpriteAttitude(int n, DataValue &out) 0x004CD990 (pet vslot 0x2F0's
        Personality): out = PetzInfo(+0x4B74)+0x5BB80 -> +4 data + n*0x20 (DataValue::operator=,
        no NULL check).  PORT: DataValue(50, 0), as the genome attitudes elsewhere."""
        return DataValue(MID_DATA_VALUE, 0)
    f3ED9 = 0          # PORT: byte [pet+0x3ED9] (Hairball): PetzInternals::Init 0x0054CD80 sets it to
    # -- transcribed --------------------------------------------------------------------------
    def find_something_to_eat(self):
        """PetSprite::FindSomethingToEat 0x0049ADF0 (vslot 0x4C4): bio1 < 50:
        MyGet1AlpoByAdj(0, NULL, 0xC,1,0x32, 7,3,0xE, 7,3,6, -1) else (0, NULL, 0xC,1,0x32,
        7,3,0xE, -1); nothing -> bio1 again, < 50: (1, NULL, 0xC,1,0x32, 7,3,0xE, 7,3,6, 2,3,0x21,
        -1) else (1, NULL, 0xC,1,0x32, 7,3,0xE, 2,3,0x21, -1).  Draws only through
        MyGet1AlpoByAdj (when something matches)."""
        if self.get_pet_biorhythm2(1) < 0x32:
            r = self.my_get1_alpo_by_adj(False, None, 0xC, 1, 0x32, 7, 3, 0xE, 7, 3, 6, -1)
        else:
            r = self.my_get1_alpo_by_adj(False, None, 0xC, 1, 0x32, 7, 3, 0xE, -1)
        if r is not None:
            return r
        if self.get_pet_biorhythm2(1) < 0x32:
            return self.my_get1_alpo_by_adj(True, None, 0xC, 1, 0x32, 7, 3, 0xE, 7, 3, 6,
                                            2, 3, 0x21, -1)
        return self.my_get1_alpo_by_adj(True, None, 0xC, 1, 0x32, 7, 3, 0xE, 2, 3, 0x21, -1)
    # -- rand helpers ---------------------------------------------------------------------------
    def pick_from2(self, a, b):
        """PickFrom2(int, int) 0x0046BF20 (cdecl): one rand(); r = (rand() >> 2) % 2 (C remainder,
        r >= 0 here); r == 0 -> a, r == 1 -> b."""
        r = (self.rand() >> 2) % 2
        return b if r == 1 else a
    # -- RunAwayFromSprite's z path (sp1 with adj 2 == 0x24) ----------------------------------
    f3EA4 = 0           # PORT: byte pet+0x3EA4 (RunAwayFromSprite: look at the sprite)
    # -- sprites the pet holds / contains ------------------------------------------------------
    def get_what_this_sprite_is_holding1(self, sp):
        """CharacterSprite::GetWhatThisSpriteIsHolding1 0x0052F1A0 (vslot 0x344)(sp): the sprite sp
        holds, or NULL.  PORT: None (as petbrain.Brain / goalmanager.PetStub: nothing held)."""
        return None

    def area_collect_hosts(self, match, flags, arg):
        """Area_CollectHosts 0x0048B340(g_Area, &list, Match &, flags, arg): Host::GetHostList
        0x0053D220 into a fresh list; returns the list (the original returns its size).  No draws
        (a sprite-list walk; Match::ScreenAlpo / Test read adj values).  PORT: [] (no toys)."""
        return []

    def area_get_has_climbable_walls(self):
        """[0x00643AD0 current Area] vslot 0xA0: Area::GetHasClimbableWalls 0x00526FE0 false;
        only Area_Playpen::GetHasClimbableWalls 0x0052B3D0 returns true (no Area DLL overrides the
        slot; tools/exeareas.py)."""
        u = getattr(getattr(getattr(self, 'pet', None), 'run', None), 'user', None)
        return u is not None and u.climbable

    def find_attackable_toy(self):
        """PetSprite::FindAttackableToy 0x005111B0 (vslot 0x870): A = GenericFindToyMatch(
        [(0x24, 1, 1), (8, 2, 0x63)], 0), B = ([(2, 0, 0xB)], 0), C = ([(0x18, 1, 0x32),
        (8, 2, 0x63)], 0) (AdjMatch entries (adj, op, value)).  C none or percentChance(50):
        A and B -> percentChance(50) ? A : B; only A -> A; only B -> B.  Then C and
        percentChance(75) -> C; else FindPlayToy."""
        a = self.generic_find_toy_match(_adj_match((0x24, 1, 1), (8, 2, 0x63)), False)
        b = self.generic_find_toy_match(_adj_match((2, 0, 0xB)), False)
        c = self.generic_find_toy_match(_adj_match((0x18, 1, 0x32), (8, 2, 0x63)), False)
        if c is None or self.percent_chance(0x32):
            if a is not None:
                if b is None:
                    return a
                return a if self.percent_chance(0x32) else b
            if b is not None:
                return b
        if c is not None and self.percent_chance(0x4B):
            return c
        return self.find_play_toy()

    def find_bury_toy(self):
        """PetSprite::FindBuryToy 0x0050EC60 (vslot 0x840).  percentChance(50): GenericFindToyMatch(
        AdjMatch(adj 8, mode 2, 0x63), 0).  Else t1 = Match(adj 2, mode 0, 0x1D), t2 = Match(adj 2,
        mode 0, 4); either found and percentChance(75): both -> percentChance(50) ? t1 : t2; else
        the one found; otherwise GenericFindToyMatch(AdjMatch (8,2,0x63) (0xF,2,0) (0x10,2,0)
        (0x12,2,0) (0x1E,2,0)).  Lone pet: 1 draw, None."""
        if self.percent_chance(0x32):
            return self.generic_find_toy_match(_adj_match((8, 2, 0x63)), False)
        t1 = self.generic_find_toy_match(_adj_match((2, 0, 0x1D)), False)
        t2 = self.generic_find_toy_match(_adj_match((2, 0, 4)), False)
        if t1 is not None or t2 is not None:
            if self.percent_chance(0x4B):
                if t1 is None:
                    return t2
                if t2 is None:
                    return t1
                return t1 if self.percent_chance(0x32) else t2
        return self.generic_find_toy_match(
            _adj_match((8, 2, 0x63), (0xF, 2, 0), (0x10, 2, 0), (0x12, 2, 0), (0x1E, 2, 0)), False)

    def find_chew_toy(self):
        """PetSprite::FindChewToy 0x0050F1B0 (vslot 0x844): percentChance(50) ?
        AdjMatch((0, 0, 6), (8, 2, 0x63)) : AdjMatch((0x13, 1, 1), (8, 2, 0x63)) (entries (adj,
        mode, value)); GenericFindToyMatch(match, true) (the favourite-toy branch).  Lone pet: 1
        draw, None."""
        if self.percent_chance(0x32):
            m = _adj_match((0, 0, 6), (8, 2, 0x63))
        else:
            m = _adj_match((0x13, 1, 1), (8, 2, 0x63))
        return self.generic_find_toy_match(m, True)

    def find_child_toy(self):
        """PetSprite::FindChildToy 0x0050FBF0 (vslot 0x854): t = GenericFindToyMatch(AdjMatch
        (0xC, 1, 1), 0); t and percentChance(50) -> t; else GenericFindToyMatch(AdjMatch (8, 2, 0x63)
        (0xF, 2, 0) (0x10, 2, 0) (0x12, 2, 0) (0x1E, 2, 0), 1)."""
        t = self.generic_find_toy_match(_adj_match((0xC, 1, 1)), False)
        if t is not None and self.percent_chance(0x32):
            return t
        return self.generic_find_toy_match(
            _adj_match((8, 2, 0x63), (0xF, 2, 0), (0x10, 2, 0), (0x12, 2, 0), (0x1E, 2, 0)), True)

    def find_fetch_partner(self):
        """PetSprite::FindFetchPartner 0x00511C10 (vslot 0x87C): p = GetOtherSuitablePet(-1)
        (vslot 0x428); p kept only if its trait 0x10 >= 100, GetSpriteRelationship(p).f8 != 0 and
        IFeelOKAbout(p); then if IFeelOKAbout(cursor) and the cursor is non-NULL: with p,
        percentChance(75) ? cursor : p; without, the cursor; else p."""
        p = self.get_other_suitable_pet()          # (&out, EChrz -1)
        if p is not None:
            if self.get_trait_value2(p, 0x10) >= 0x64:
                r = self.get_sprite_relationship(p)
                if r.f8 == 0 or not self.i_feel_ok_about(p):
                    p = None
            else:
                p = None
        cur = self.cursor_sprite
        if self.i_feel_ok_about(cur) and cur is not None:
            if p is not None:
                return cur if self.percent_chance(0x4B) else p
            return cur
        return p

    def find_fetch_toy(self):
        """PetSprite::FindFetchToy 0x005104D0 (vslot 0x860): percentChance(25) ->
        GenericFindToyMatch(adj 8 <= 99).  Else r1/r2/r3 = GenericFindToyMatch(adj 2 == 0x1D /
        == 1 / == 0x22); any found and percentChance(75): the first of r1, r2, r3 that is found
        and passes percentChance(30) (drawn only for found ones), else the first found; otherwise
        GenericFindToyMatch(adj 8 <= 99, adj 0xF / 0x10 / 0x12 / 0x1E <= 0).  All with flag
        false."""
        if self.percent_chance(0x19):
            return self.generic_find_toy_match(_adj_match((8, 2, 0x63)), False)
        r1 = self.generic_find_toy_match(_adj_match((2, 0, 0x1D)), False)
        r2 = self.generic_find_toy_match(_adj_match((2, 0, 1)), False)
        r3 = self.generic_find_toy_match(_adj_match((2, 0, 0x22)), False)
        if (r1 is not None or r2 is not None or r3 is not None) and self.percent_chance(0x4B):
            if r1 is not None and self.percent_chance(0x1E):
                return r1
            if r2 is not None and self.percent_chance(0x1E):
                return r2
            if r3 is not None and self.percent_chance(0x1E):
                return r3
            if r1 is not None:
                return r1
            return r2 if r2 is not None else r3
        m = _adj_match((8, 2, 0x63))
        for adj in (0xF, 0x10, 0x12, 0x1E):
            m.append(adj, 2, 0)
        return self.generic_find_toy_match(m, False)

    def find_groom_vanity_toy(self):
        """PetSprite::FindGroomVanityToy 0x0050F900 (vslot 0x850): t1 = GenericFindToyMatch(
        AdjMatch (0x1F, 1, 1), 0), t2 = GenericFindToyMatch(AdjMatch (0x1D, 1, 1), 0); t1 NULL -> t2; t2 NULL -> t1;
        both -> percentChance(50) ? t1 : t2."""
        t1 = self.generic_find_toy_match(_adj_match((0x1F, 1, 1)), False)
        t2 = self.generic_find_toy_match(_adj_match((0x1D, 1, 1)), False)
        if t1 is None:
            return t2
        if t2 is None:
            return t1
        return t1 if self.percent_chance(0x32) else t2

    def find_pet_by_dependent_id(self, i):
        """The g_PetSpriteList (0x00643B0C data / 0x00643B10 count) scan for the pet whose word
        +0x3698 == i (inlined in GoalSleep::Filter); NULL when none.  Same name / meaning as
        petbrain.Brain / goalmanager.PetStub.  PORT: None (no other pets)."""
        return None

    def find_play_toy(self):
        """PetSprite::FindPlayToy 0x0050F380 (vslot 0x848): percentChance(50) (always drawn) ->
        AdjMatch[(adj 0, op 0, 6)] else AdjMatch[(0xF, 2, 0), (0x10, 2, 0), (0x12, 2, 0),
        (0x1E, 2, 0)]; GenericFindToyMatch(match, true)."""
        if self.percent_chance(0x32):
            m = _adj_match((0, 0, 6))
        else:
            m = _adj_match((0xF, 2, 0), (0x10, 2, 0), (0x12, 2, 0), (0x1E, 2, 0))
        return self.generic_find_toy_match(m, True)

    def find_rideable_toy(self):
        """PetSprite::FindRideableToy 0x00510C40 (vslot 0x864): AdjMatch (0x23, 1, PickFrom2(50,
        90)) (the test and value pushed through 0x00511DA0 / 0x00446CA0), GenericFindToyMatch(match,
        0).  Draws: PickFrom2's rand() always, then
        GenericFindToyMatch's."""
        v = self.pick_from2(0x32, 0x5A)
        return self.generic_find_toy_match(_adj_match((0x23, 1, v)), False)

    def find_romantic_toy(self):
        """PetSprite::FindRomanticToy 0x00510200 (vslot 0x85C): t = GenericFindToyMatch(AdjMatch
        (0x1C, 1, 50) (8, 2, 0x63), 0); t and percentChance(50) -> t; else GenericFindToyMatch(
        AdjMatch (0x11, 1, 1) (8, 2, 0x63), 0)."""
        t = self.generic_find_toy_match(_adj_match((0x1C, 1, 0x32), (8, 2, 0x63)), False)
        if t is not None and self.percent_chance(0x32):
            return t
        return self.generic_find_toy_match(_adj_match((0x11, 1, 1), (8, 2, 0x63)), False)

    def find_sharpenable_toy(self):
        """PetSprite::FindSharpenableToy 0x00510E10 (vslot 0x868): v = PickFrom2(50, 90) (one
        rand(), always); toy = GenericFindToyMatch(AdjMatch(adj 0x23, op 1, v), false); none ->
        g_Case_ptr if IsShelfHere0 else NULL."""
        v = self.pick_from2(0x32, 0x5A)
        toy = self.generic_find_toy_match(_adj_match((0x23, 1, v)), False)
        if toy is None:
            toy = self.g_case_ptr() if self.is_shelf_here() else None
        return toy

    def find_sleep_toy(self, lst):
        """PetSprite::FindSleepToy 0x0051A8D0 (vslot 0x8DC)(pfvector const &): the first sprite of
        the list with GetGrabbing (vslot 0x220) NULL, not IsSpriteInStrongContainer1 (0x360) and
        GetSpriteHoldingSprite1 (0x340) NULL; else NULL.  No draws."""
        for sp in lst:
            if self.get_grabbing_of(sp) is not None:
                continue
            if self.is_sprite_in_strong_container1(sp):
                continue
            if self.get_sprite_holding_sprite1(sp) is not None:
                continue
            return sp
        return None

    def find_small_desktop_toy(self):
        """PetSprite::FindSmallDesktopToy 0x0050FF10 (vslot 0x858): GenericFindDesktopToyMatch(
        AdjMatch (8, 2, 0x28), 0); NULL -> GenericFindDesktopToyMatch(AdjMatch (8, 2, 0x50), 0).  No draws of its own (the callees draw only when toys exist)."""
        t = self.generic_find_desktop_toy_match(_adj_match((8, 2, 0x28)), 0)
        if t is None:
            t = self.generic_find_desktop_toy_match(_adj_match((8, 2, 0x50)), 0)
        return t

    def find_sniffable_toy(self):
        """PetSprite::FindSniffableToy 0x00510F80 (vslot 0x86C): toy = GenericFindToyMatch(
        AdjMatch(adj 8, op 0, 100), false); shelf = g_Case_ptr if IsShelfHere0 else NULL; no toy
        -> shelf; no shelf -> toy; both: percentChance(75) ? toy : shelf."""
        toy = self.generic_find_toy_match(_adj_match((8, 0, 100)), False)
        shelf = self.g_case_ptr() if self.is_shelf_here() else None
        if toy is None:
            return shelf
        if shelf is None:
            return toy
        return toy if self.percent_chance(0x4B) else shelf

    def find_sweet_kind_toy(self):
        """PetSprite::FindSweetKindToy 0x0050F580 (vslot 0x84C): t1 = GenericFindToyMatch(
        AdjMatch (2, 0, 0x12), 1), t2 = GenericFindToyMatch(AdjMatch (2, 0, 7), 1) (adj 2, the
        sprite type); neither -> FindChildToy; one ->
        it; both -> percentChance(50) ? t1 : t2."""
        t1 = self.generic_find_toy_match(_adj_match((2, 0, 0x12)), True)
        t2 = self.generic_find_toy_match(_adj_match((2, 0, 7)), True)
        if t1 is None:
            if t2 is None:
                return self.find_child_toy()
            return t2
        if t2 is None:
            return t1
        return t1 if self.percent_chance(0x32) else t2

    def find_toss_toy(self):
        """PetSprite::FindTossToy 0x00511640 (vslot 0x874): GenericFindToyMatch(AdjMatch (8, 2,
        0x28), 0); NULL -> GenericFindToyMatch(AdjMatch (8, 2, 0x50), 0)."""
        t = self.generic_find_toy_match(_adj_match((8, 2, 0x28)), False)
        if t is None:
            t = self.generic_find_toy_match(_adj_match((8, 2, 0x50)), False)
        return t

    def find_tug_toy(self):
        """PetSprite::FindTugToy 0x00511930 (vslot 0x878): AdjMatch searches through
        GenericFindToyMatch (vslot 0x838, 0x0050E8A0, which draws rand() and percentChance).
        PORT: None (no toys).  Reached only with another dog as sp2, after TugOnSprite's own draw,
        so not on the lone-pet path."""
        return None

    def g_case_ptr(self):
        """g_Case_ptr 0x00643E2C (the case's sprite); None in a run without a case (and for this
        mixin's own self-test pet, which has no scene)."""
        c = SS.the_case(getattr(getattr(self, 'pet', None), 'run', None))
        return c.s if c is not None else None

    def generic_find_desktop_toy_match(self, match, flag):
        """PetSprite::GenericFindDesktopToyMatch 0x0050EA80 (vslot 0x83C)(Match const &, bool).
        flag: fav = GetFavoriteToy(); not IsSpriteInContainer1(fav) and fav != NULL and not
        IsSpriteInContainer1(fav) (called twice) and not percentChance(40) -> fav.  GetAllToys(0,
        0, &l, 0, 0); RemoveRootedSprites == 0 -> NULL; ScreenList == 0 -> NULL; pick =
        l[(rand() >> 2) % n]; in a container: pick again (rand); still in one: NULL.  Lone pet:
        no toys, no draws."""
        if flag:
            fav = self.get_favorite_toy()
            if not self.is_sprite_in_container1(fav) and fav is not None \
                    and not self.is_sprite_in_container1(fav):
                if not self.percent_chance(0x28):
                    return fav
        lst = self.remove_rooted_sprites(list(self.get_all_toys(None)))
        if len(lst) == 0:
            return None
        lst = self.screen_list(match, lst)
        n = len(lst)
        if n == 0:
            return None
        pick = lst[(self.rand() >> 2) % n]
        if self.is_sprite_in_container1(pick):
            pick = lst[(self.rand() >> 2) % n]
            if self.is_sprite_in_container1(pick):
                pick = None
        return pick

    def generic_find_toy_match(self, match, flag):
        """PetSprite::GenericFindToyMatch 0x0050E8A0 (vslot 0x838)(Match const &, bool flag): flag:
        fav = GetFavoriteToy; a fav not in a container (vslot 0x35C) is returned unless
        percentChance(25) passes.  n = GetAllToys(around NULL); if n == 0 or percentChance(50):
        the shelf toys (GetAllToys(g_Case_ptr)) are added when IsShelfHere0 and not
        IsShelfMinimized0; RemoveSpritesWeDontKnowAbout; RemoveRootedSprites == 0 -> NULL;
        Match::ScreenList == 0 -> NULL; else list[(rand() >> 2) % count] (one draw)."""
        if flag:
            fav = self.get_favorite_toy()
            if fav is not None and not self.is_sprite_in_container1(fav):
                if not self.percent_chance(0x19):         # the test the wrong way round [ORIG-BUG OB-18]
                    return fav
        toys = list(self.get_all_toys(None))
        if len(toys) == 0 or self.percent_chance(0x32):
            if self.is_shelf_here() and not self.is_shelf_minimized():
                toys += self.get_all_toys('case')
        toys = self.remove_sprites_we_dont_know_about(toys)
        toys = self.remove_rooted_sprites(toys)
        if len(toys) == 0:
            return None
        toys = self.screen_list(match, toys)
        n = len(toys)
        if n == 0:
            return None
        return toys[(self.rand() >> 2) % n]

    def get_active_goal_token(self):
        """GoalManager::GetActiveGoalToken 0x004B93A0 (GoalManager +0x3D54 vslot 0xC): slot 0,
        never NULL."""
        return self.gm.active_goal_token()

    def get_active_of(self, sp):
        """AlpoSprite::GetActive 0x00520860 (vslot 0x1E8) on a sprite (the Kitchen sink's
        Sprite_Sink presumably overrides it).  PORT: false (no sink); draws nothing."""
        return False

    @staticmethod
    def get_adult_age():
        """PetzInfo::GetAdultAge 0x00556C70 (static): 0x1E."""
        return 0x1E

    def get_all_toys(self, around):
        """CharacterSprite::GetAllToys 0x0052F780 (vslot 0x388)(bool, AlpoSprite *around, pfvector
        &out, bool, bool) -> count; here the list it appends (around None or 'case' =
        g_Case_ptr 0x00643E2C).  PORT: [] (same signature as petbrain.Brain)."""
        return []

    def get_close_toy(self, sp):
        """PetSprite::GetCloseToy 0x0051D920 (vslot 0x954)(AlpoSprite *exclude): GetAllToys (vslot
        0x388); for each toy not in a strong container and not held, with a pet field +0x3B68
        (dynamic_cast) and within 2 * +0x3E08 (GetDistanceToSprite1): percentChance(90) (draws per
        such toy); adj 8 == 100 resets the pick.  A stand-in returning None: tools/goalsolo2.py overrides
        it with the real one."""
        return None

    def get_draw_point_of(self, sp):
        """XSprite::GetDrawPoint 0x0045D180 (vslot 0x34) on a sprite: (x, y).  PORT: (0, 0)."""
        return (0, 0)

    def get_draw_rect(self):
        """XSprite::GetDrawRect 0x0045D130 (vslot 0x28) on the pet: (left, top, right, bottom).
        PORT: (0, 0, 0, 0)."""
        return (0, 0, 0, 0)

    def get_grabbing_of(self, sp):
        """AlpoSprite::GetGrabbing 0x00520A50 (vslot 0x220) on sp: the sprite grabbing it.  PORT:
        None (nothing is grabbed; the cursor holds nothing)."""
        return None

    def get_hole_to_dig_up(self):
        """CharacterSprite::GetHoleToDigUp 0x00531040 (vslot 0x3F8): Area_CollectHosts with
        AdjMatch(adj 2 == 0x10, a hole), the first whose Host::GetHostSize is nonzero (something is
        buried in it), else NULL.  No draws.  Stand-in None; tools/goalmisc.py overrides it."""
        return None

    def get_is_newborn_of(self, sp):
        """vslot 0x45C GetIsNewborn on another pet.  PORT: false (no other pets)."""
        return False

    def get_name_of(self, sp):
        """The sprite's name string at +0x369A (strcmp'ed with "Sink" 0x006280D0).  PORT: '' (no
        sink; g_EmptySprite's name is not "Sink"; the original reads it from a NULL sprite
        without a test, the port returns '')."""
        return ''

    def get_other_suitable_pet(self):
        """CharacterSprite::GetOtherSuitablePet 0x00531EA0 (vslot 0x428)(XTSmartPtr<CharacterSprite>
        &out, EChrz) (the EChrz is unused): the pet, or None (the original returns false).  No
        draws.  Same signature as petbrain.Brain's (spritesearch.get_other_suitable_pet).  PORT:
        None (no other pets)."""
        return None

    def get_ppom_of(self, sp):
        """Sprite_Danc::GetPPom 0x005763E0: vslot 0x2F0 called on a sprite whose adj 2 == 0xB
        (the Yellow Cat Dancer's pom-pom, its +0x3C70: tools/toybeh/Yellow_Cat_Dancer.py)."""
        return sp.get('vars', {}).get('s3C70') if isinstance(sp, dict) else None

    def get_rooted_of(self, sp):
        """vslot 0x264 on a sprite: AlpoSprite::GetRooted 0x00520C50 returns false (the cursor
        does not override it); Sprite_Seed::GetRooted 0x0057F6F0 its live flag, kept as
        vars['rooted'] (tools/toybeh/_sprite_seed.py; spritesearch.get_rooted reads the same)."""
        return isinstance(sp, dict) and bool(sp.get('vars', {}).get('rooted', False))

    def get_sprite_holding_sprite1(self, sp):
        """CharacterSprite::GetSpriteHoldingSprite1 0x0052F180 (vslot 0x340) -> GetSpriteHoldingThis
        0x005267C0.  No rand().  PORT: None (nothing holds anything: the cursor holds nothing)."""
        return None

    def get_sprite_speed1(self, sp):
        """CharacterSprite::GetSpriteSpeed1 0x0052E830 (vslot 0x328): NULL -> 0; a sprite held by
        the cursor (vslot 0x334) -> rounded length of the cursor's motion vector (g_ShlGlobals
        +0x2F8..+0x304); else ftol(sp->GetSpeed()) (AlpoSprite::GetSpeed 0x00520CC0, vslot 0x280).
        No rand().  PORT: 0 (the cursor idle, nothing moving)."""
        return 0

    @staticmethod
    def has_state(dv, n):
        """Allele::HasState(int n) 0x00539CF0: value -1 -> true; else (value & (1 << n)) != 0."""
        if dv.value == -1:
            return True
        return bool(dv.value & (1 << n))

    def is_basket_like_of(self, sp):
        """AlpoSprite::IsBasketLike 0x00520BB0 (vslot 0x244) on sp: false in the exe (a basket toy
        overrides it in its DLL).  No draws.  PORT: false (no toys)."""
        return False

    def is_shelf_here(self):
        """CharacterSprite::IsShelfHere0 0x0052ED60 (vslot 0x354).  PORT: false (= petbrain)."""
        return False

    def is_shelf_minimized(self):
        """CharacterSprite::IsShelfMinimized0 0x0052ED30 (vslot 0x350).  PORT: false (= petbrain)."""
        return False

    def is_sprite_above_horizon1(self, sp):
        """CharacterSprite::IsSpriteAboveHorizon1 0x0052F0F0 (vslot 0x368)(sp).  PORT: false
        (reached only with a sprite from Area_CollectHosts, empty here)."""
        return False

    def is_sprite_being_held_by_cursor1(self, sp):
        """CharacterSprite::IsSpriteBeingHeldByCursor1 0x0052EBF0 (vslot 0x334)(sp): NULL -> false;
        sp->GetGrabbing() (vslot 0x220) == g_CursorSprite or sp == g_CursorSprite.  No draws.
        (g_EmptySprite is not NULL in the original: GetGrabbing on it is not the cursor, so false
        either way.)"""
        if sp is None:
            return False
        return self.get_grabbing_of(sp) is self.cursor_sprite or sp is self.cursor_sprite

    def is_sprite_in_container1(self, sp):
        """CharacterSprite::IsSpriteInContainer1 0x0052EEA0 (vslot 0x35C).  PORT: false (=
        petbrain / goalmanager.PetStub)."""
        return False

    def is_this_a_trainable_treat(self, sp):
        """PetSprite::IsThisATrainableTreat 0x0049CB00 (vslot 0x784): sp != NULL and adj 0xB >= 90
        and adj 2 != 5 and adj 0xC == 100.  No rand()."""
        if sp is None and EMPTY is not None:
            return False
        return (self.get_adj_value_of(sp, 0xB) >= 0x5A and self.get_adj_value_of(sp, 2) != 5
                and self.get_adj_value_of(sp, 0xC) == 0x64)

    def look_at_sprite1(self, sp):
        """PetSprite::LookAtSprite1 0x0048F150 (vslot 0x6AC): SetHeadTracking(1, sp, 0, 0x9C4, 0) (vslot 0xDC).  No draws."""
        self.set_head_tracking(1, sp, 0, 0x9C4, 0)

    def map_and_play_pet_sound(self, t):
        """PetSprite::MapAndPlayPetSound 0x0050B640 (vslot 0x81C) (petbrain.Brain has it).  PORT:
        no-op here."""
        pass

    def my_get1_alpo_by_adj(self, *a):
        """CharacterSprite::MyGet1AlpoByAdj 0x0052F450 (vslot 0x384, cdecl varargs (bool, AlpoSprite*,
        adj, op, value, ..., -1)): collects the hosts matching every (adj, op, value) triple and
        picks one with one rand() (`(rand() >> 2) % count`) only when count > 0; NULL when none.
        PORT: None (no hosts match: no toys / food), so no draw (petbrain.Brain's signature)."""
        return None

    def push_cat_layered_action(self, a, b, c):
        """PetSprite::PushCatLayeredAction 0x0051A630 (vslot 0x8C8)(a, b, c): adj 1 test, vslot
        0xB8.  PORT: no-op."""
        pass

    def remove_rooted_sprites(self, lst):
        """PetSprite::RemoveRootedSprites 0x0051E0A0 (vslot 0x964): drops the sprites whose
        GetRooted (vslot 0x264) is true; the count left.  No rand()."""
        return [s for s in lst if not self.get_rooted_of(s)]

    def remove_sprites_we_dont_know_about(self, lst):
        """PetSprite::RemoveSpritesWeDontKnowAbout 0x0051DEE0 (vslot 0x960)(pfvector &): drops the
        sprites the Personality does not know.  No draws."""
        return [s for s in lst if self.do_i_know_of_sprite(s)]

    def screen_list(self, match, lst):
        """Match::ScreenList 0x00545B50(pfvector &, false) -> count: every caller passes false,
        the path that keeps, in order, the sprites whose Match vslot 0xC ScreenAlpo is non-NULL
        (ManyMatch::ScreenAlpo 0x005467A0: NULL or GetShouldIBeDeleted -> NULL; EMatch 0 all
        Tests, 1 any, 2 none).  spritesearch.Match.screen_list.  No draws.  -> the new list."""
        lst = list(lst)
        match.screen_list(lst)
        return lst

    def shl_2b0(self):
        """g_ShlGlobals+0x2B0 (dword +4 of the rect at +0x2AC).  PORT: 0."""
        return 0

    def target_sprite_vslot38(self, x, y):
        """pet+0x4AF0 (the target sprite) vslot 0x38 AlpoSprite::SetDrawPoint 0x00522220 (x, y).
        PORT: no-op (petbrain.Brain has the same name)."""
        pass


# ------------------------------------------------------------------------------------------------
# MCIFilter and the "multi-character interaction" goals

def mci_filter(b, goal_index, context, event, sp1, sp2, rr, ev2, a=-1):
    """PetSprite::MCIFilter 0x004EF5A0 (vslot 0x80C)(goal index, pet, context, event, &prio, &sp1,
    &sp2, &a, &b, &c, RelationshipRange, EventName ev2).  `a` is the caller's out value so far.
    Only context 0, with g_ShlGlobals+0x30, AmIOKToDoStuff (draws), sp1 not of adj-0 type 4 or 5,
    sp2 a pet not already involved: adult = AmIAnAdultToYou both ways; mode (rr[8]) 0 refuses an
    adult pair, 2 a non-adult pair; ev2 == -1 and 0x18 <= event <= 0x25: sp2's active goal must be
    this goal (then ev2 = event); else event must be ev2 or 0x13; sp1 must be empty and becomes
    g_EmptySprite; a non-adult pair needs MatchRelationships(sp2, rr, event != ev2); att =
    MatchAttitude(DataValue(rr.lo1 >= 1 ? 100 : 0, 100), sp2) (0 when sp2 is g_EmptySprite);
    event 0x13: percentChance(ChanceOfInteractingWithNearbyPet) or 0, a = 1, x10; event == ev2:
    a = 0, x10; prio 0x62; weight = ftol((att / 3 + MatchAttitude(DataValue(100, 100), 2)) * k)."""
    if context != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    # the pointer test (+0xC != NULL): g_EmptySprite passes it (its adj 0 is -1), so None is
    # tested as g_EmptySprite; GetAdjValue draws nothing either way.
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not b.is_this_a_pet(sp2):
        return None
    if b.already_involved_with(sp2, event, 0):
        return None
    adult = b.am_i_an_adult_to_you(sp2) or b.am_i_an_adult_to_you_of(sp2, b.sprite)
    if rr.mode != 1:
        if adult:
            if rr.mode == 0:
                return None
        elif rr.mode == 2:
            return None
    if ev2 == -1 and 0x18 <= event <= 0x25:
        gid = b.active_goal_id_of(sp2)
        reg = b.gm.registry
        if gid < 0 or gid >= reg.goal_count():
            return None
        g = reg.goal(gid)
        if g is None or g.index != goal_index:
            return None
        ev2 = event
    elif event != ev2 and event != 0x13:
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not adult:
        if not b.match_relationships(sp2, rr, event != ev2):
            return None
    if sp2 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(100 if rr.lo1 >= 1 else 0, 100), sp2)
    k = 1.0
    if event == 0x13:
        if not b.percent_chance(b.chance_of_interacting_with_nearby_pet()):
            return None
        k = 10.0
        a = 1
    elif event == ev2:
        k = 10.0
        a = 0
    m = b.match_attitude(DataValue(100, 100), 2)
    w = ftol(float(c_div(att, 3) + m) * k)
    return w, 0x62, sp1, sp2, a, -1, -1


def _snake(name):
    """GoalName -> goal_name (the Filter function names)."""
    return ''.join('_' + c.lower() if c.isupper() else c for c in name).lstrip('_')


def _mci(gid, rr, ev2=-1):
    """The plain MCIFilter wrappers: gate, then MCIFilter(Goal+0x20, ..., rr, ev2)."""
    def f(b, context, event, sp1, sp2):
        if not _gate(b, gid):
            return None
        return mci_filter(b, gid, context, event, sp1, sp2, rr, ev2)
    import petbrain as PB
    f.__name__ = f.__qualname__ = 'goal_%s_filter' % _snake(PB.GOAL_NAMES[gid])
    return f


RR = RelationshipRange
goal_adult_and_child_together_filter = _mci(2, RR(1, 0, 1, 0, 2))
goal_adult_and_child_together_filter.__doc__ = 'GoalAdultAndChildTogether::Filter 0x004D4160: MCIFilter rr (1,0,1,0, mode 2).'
goal_batt_eyes_filter = _mci(4, RR(2, 1, 2, 3, 0))
goal_batt_eyes_filter.__doc__ = 'GoalBattEyes::Filter 0x004D4B10: MCIFilter rr (2,1,2,3, mode 0).'
goal_bond_with_buddy_filter = _mci(6, RR(2, 0, 2, 0, 1))
goal_bond_with_buddy_filter.__doc__ = 'GoalBondWithBuddy::Filter 0x004D5400: MCIFilter rr (2,0,2,0, mode 1).'
goal_chase_flirt_filter = _mci(13, RR(2, 1, 2, 2, 0))
goal_chase_flirt_filter.__doc__ = 'GoalChaseFlirt::Filter 0x004D77B0: MCIFilter rr (2,1,2,2, mode 0).'
goal_circle_together_filter = _mci(16, RR(2, 1, 2, 2, 0))
goal_circle_together_filter.__doc__ = 'GoalCircleTogether::Filter 0x004D8790: MCIFilter rr (2,1,2,2, mode 0).'
goal_comfort_pet_filter = _mci(19, RR(1, 0, 1, 0, 2))
goal_comfort_pet_filter.__doc__ = 'GoalComfortPet::Filter 0x004D90B0: MCIFilter rr (1,0,1,0, mode 2).'
goal_deal_with_enemy_filter = _mci(20, RR(0, 0, 0, 0, 0))
goal_deal_with_enemy_filter.__doc__ = 'GoalDealWithEnemy::Filter 0x004D92C0: MCIFilter rr (0,0,0,0, mode 0).'
goal_giving_gifts_together_filter = _mci(31, RR(2, 1, 2, 2, 1))
goal_giving_gifts_together_filter.__doc__ = 'GoalGivingGiftsTogether::Filter 0x004DC0D0: MCIFilter rr (2,1,2,2, mode 1).'
goal_groom_other_filter = _mci(40, RR(2, 2, 2, 3, 1))
goal_groom_other_filter.__doc__ = 'GoalGroomOther::Filter 0x004DDA00: MCIFilter rr (2,2,2,3, mode 1).'
goal_idle_with_pet_filter = _mci(45, RR(1, 0, 1, 0, 1))
goal_idle_with_pet_filter.__doc__ = 'GoalIdleWithPet::Filter 0x004DEAF0: MCIFilter rr (1,0,1,0, mode 1).'
goal_lick_noses_filter = _mci(50, RR(2, 2, 2, 3, 0))
goal_lick_noses_filter.__doc__ = 'GoalLickNoses::Filter 0x004DFDA0: MCIFilter rr (2,2,2,3, mode 0).'
goal_look_at_lover_filter = _mci(53, RR(2, 1, 2, 3, 0))
goal_look_at_lover_filter.__doc__ = 'GoalLookAtLover::Filter 0x004E00F0: MCIFilter rr (2,1,2,3, mode 0).'
goal_love_eyes_filter = _mci(54, RR(2, 2, 2, 3, 0))
goal_love_eyes_filter.__doc__ = 'GoalLoveEyes::Filter 0x004E02E0: MCIFilter rr (2,2,2,3, mode 0).'
goal_run_away_flirt_filter = _mci(81, RR(2, 1, 2, 2, 0))
goal_run_away_flirt_filter.__doc__ = 'GoalRunAwayFlirt::Filter 0x004E6CE0: MCIFilter rr (2,1,2,2, mode 0).'
goal_scare_pet_filter = _mci(83, RR(0, 0, 0, 0, 0))
goal_scare_pet_filter.__doc__ = 'GoalScarePet::Filter 0x004E7870: MCIFilter rr (0,0,0,0, mode 0).'
goal_show_off_filter = _mci(85, RR(2, 2, 2, 2, 0))
goal_show_off_filter.__doc__ = 'GoalShowOff::Filter 0x004E80B0: MCIFilter rr (2,2,2,2, mode 0).'
goal_sleep_together_filter = _mci(88, RR(2, 2, 2, 3, 1))
goal_sleep_together_filter.__doc__ = 'GoalSleepTogether::Filter 0x004E9500: MCIFilter rr (2,2,2,3, mode 1).'
goal_sniff_pet_filter = _mci(90, RR(2, 1, 2, 2, 0))
goal_sniff_pet_filter.__doc__ = 'GoalSniffPet::Filter 0x004E9AF0: MCIFilter rr (2,1,2,2, mode 0).'
del RR


def goal_cat_fight_filter(b, context, event, sp1, sp2):
    """GoalCatFight::Filter 0x004D6150: gate; the pet a cat (vslot 0x14); sp2 non-NULL and a cat;
    not for events 0x18..0x25; a = 1, then MCIFilter rr (0,0,0,0, mode 0)."""
    if not _gate(b, 11):
        return None
    if not b.get_is_catz():
        return None
    if sp2 is None and EMPTY is not None:                    # the pointer test (+0xC != 0)
        return None
    if not b.get_is_catz_of(sp2):
        return None
    if 0x18 <= event <= 0x25:
        return None
    return mci_filter(b, 11, context, event, sp1, sp2, RelationshipRange(0, 0, 0, 0, 0), -1, a=1)


def goal_greet_pet_filter(b, context, event, sp1, sp2):
    """GoalGreetPet::Filter 0x004DCCA0: only events 0x18..0x25 (tested before the gate); MCIFilter
    rr (-1,0,-1,0, mode 1) (lo1 -1: MatchRelationships passes)."""
    if event < 0x18 or event > 0x25:
        return None
    if not _gate(b, 34):
        return None
    return mci_filter(b, 34, context, event, sp1, sp2, RelationshipRange(-1, 0, -1, 0, 1), -1)


def goal_mate_filter(b, context, event, sp1, sp2):
    """GoalMate::Filter 0x004E0EA0: gate; g_CursorSprite+0x3CC4 <= 0x20D0; PetzInfo+0x5BB8C == 0;
    not carrying a dependent (+0x4904 == -1); not the host character; a cat or a dog; MCIFilter rr
    (2,4,2,4, mode 0) and the weight x20."""
    if not _gate(b, 57):
        return None
    if b.cursor_f3cc4() > 0x20D0:
        return None
    if b.petzinfo_f5bb8c() != 0:
        return None
    if b.f4904 != -1:
        return None
    if b.am_i_host_char():
        return None
    if not b.get_is_catz() and not b.get_is_dogz():
        return None
    r = mci_filter(b, 57, context, event, sp1, sp2, RelationshipRange(2, 4, 2, 4, 0), -1)
    if r is None:
        return None
    w = (r[0] * 20) & 0xFFFFFFFF
    w = w - (1 << 32) if w & 0x80000000 else w
    return (w,) + tuple(r[1:])


def goal_nip_at_pet_filter(b, context, event, sp1, sp2):
    """GoalNipAtPet::Filter 0x004E28B0: gate; the pet's adj 1 == 1 (a dog); MCIFilter rr
    (1,0,2,0, mode 0)."""
    if not _gate(b, 65):
        return None
    if b.get_adj_value(1) != 1:
        return None
    return mci_filter(b, 65, context, event, sp1, sp2, RelationshipRange(1, 0, 2, 0, 0), -1)


def goal_wrestle_pet_filter(b, context, event, sp1, sp2):
    """GoalWrestlePet::Filter 0x004EF160: gate; not for events 0x18..0x25; a = 1; MCIFilter rr
    (0,0,1,0, mode 0)."""
    if not _gate(b, 108):
        return None
    if 0x18 <= event <= 0x25:
        return None
    return mci_filter(b, 108, context, event, sp1, sp2, RelationshipRange(0, 0, 1, 0, 0), -1, a=1)


# ================================================================================================
# The per-goal Filters, in registry order

GM_CASE = 'case'   # g_Case_ptr 0x00643E2C (the toy case), as GetAllToys' `around`


def _ma(b, value, spread, trait):
    """Personality(vslot 0x2F0)::MatchAttitude(DataValue(value, spread), trait) 0x004CE060."""
    return b.match_attitude(DataValue(value, spread), trait)


def _adj04_or_05(b, sp1):
    """The inlined test `sp1 != NULL && (sp1->GetAdjValue(0) == 4 || == 5)` (vslot 0x18C, two
    calls).  None is tested as g_EmptySprite (non-NULL, adj 0 = -1): no draw either way."""
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return True
        if b.get_adj_value_of(sp1, 0) == 5:
            return True
    return False


# ================================================================================================
# The Filters, registry order


def goal_affection_to_cursor_filter(b, context, event, sp1, sp2):
    """GoalAffectionToCursor::Filter 0x004D43F0: contexts 0, 2, 3; no screen saver
    (g_ShlGlobals+0x2B); g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 not adj-0 type 4/5 and
    empty -> g_EmptySprite; sp2 empty -> the cursor, else it must be the cursor; IFeelOKAbout(sp2)
    and not IFeelFinickyAbout(sp2) (both can draw); prio 0x4B; att = MatchAttitude(DataValue(100,
    100), sp1) unless sp1 is g_EmptySprite (always is: 0); weight = (MA(0,150; 2) + MA(100,75; 7))
    / 2 + att / 3 + (MA(100,50; 3) + MA(100,50; 9)) / 6."""
    if not _gate(b, 3):
        return None
    if context not in (0, 2, 3):
        return None
    if b.shl_2b():
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if _adj04_or_05(b, sp1):
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
    else:
        sp2 = b.cursor_sprite
    if not b.i_feel_ok_about(sp2):
        return None
    if b.i_feel_finicky_about(sp2):
        return None
    if sp1 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    prio = 0x4B
    e = _ma(b, 0, 0x96, 2) + _ma(b, 100, 0x4B, 7)
    x = _ma(b, 100, 0x32, 3) + _ma(b, 100, 0x32, 9)
    w = c_div(e, 2) + c_div(att, 3) + c_div(x, 6)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_be_on_ledge_filter(b, context, event, sp1, sp2):
    """GoalBeOnLedge::Filter 0x004D4D00: contexts 0 (event 0x3E only), 2, 3; g_ShlGlobals+0x30;
    AmIOKToDoStuff (draws); not carrying a dependent; sp1 not adj-0 type 4/5; sp1 empty ->
    g_EmptySprite, else a cat's sp1 must be of adj-2 type 0x17; sp2 the cursor -> g_EmptySprite and
    k = 0.5, empty -> g_EmptySprite, else 0; event 0x3E: one rand(), k *= 1.5, prio 0x63 + (r >=
    50); else prio 0x4B; a = 0.  A cat: w = (MA(100,70; 0) + MA(100,100; 5)) / 2 + MA(100,50; 2) /
    3; else traits 3 and 5 must be > 75: w = (MA(100,70; 0) + MA(100,25; 3) + MA(100,25; 5)) / 3;
    weight ftol(w * k)."""
    if not _gate(b, 5):
        return None
    if context not in (0, 2, 3):
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.f4904 != -1:
        return None
    if _adj04_or_05(b, sp1):
        return None
    if context == 0 and event != 0x3E:
        return None
    k = 1.0
    if is_empty(sp1):
        sp1 = EMPTY
    else:
        if b.get_adj_value(1) == 1:
            return None
        if b.get_adj_value_of(sp1, 2) != 0x17:
            return None
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
        sp2 = EMPTY
        k = 0.5
    else:
        sp2 = EMPTY
    if event == 0x3E:
        r = (b.rand() >> 2) % 100
        k = k * 1.5                                   # double 0x0059BF40
        prio = 0x63 + (1 if r >= 0x32 else 0)
    else:
        prio = 0x4B
    a = 0
    if b.get_adj_value(1) == 0:
        e = _ma(b, 100, 0x46, 0) + _ma(b, 100, 100, 5)
        s = _ma(b, 100, 0x32, 2)
        w = c_div(e, 2) + c_div(s, 3)
    else:
        if b.get_trait_value2(b.sprite, 3) <= 0x4B:
            return None
        if b.get_trait_value2(b.sprite, 5) <= 0x4B:
            return None
        e = _ma(b, 100, 0x46, 0) + _ma(b, 100, 0x19, 3) + _ma(b, 100, 0x19, 5)
        w = c_div(e, 3)                               # the second term is 0 (count 0)
    w = ftol(float(w) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, a, -1, -1


def goal_bury_sprite_filter(b, context, event, sp1, sp2):
    """GoalBurySprite::Filter 0x004D5870: contexts 0, 2, 3; dogs only (adj 1 == 1);
    g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 not adj-0 type 4/5; the area's adj region 0 has
    rects; sp1 given: not in a strong container, not a mouse, not the cursor, adj 8 != 100; sp1
    empty: FindBuryToy (draws) and it must find one; IFeelOKAbout / not IFeelFinickyAbout(sp1)
    (draws); att = MatchAttitude(DataValue(100, 100), sp1) unless g_EmptySprite; sp2 the cursor ->
    g_EmptySprite, k = 0.25; sp2 empty -> g_EmptySprite; another sp2 only with event 0x3C; event
    0x3C: prio 0x63, +3000; else prio 0x4B (context != 0 or event 0x14/5/6/0x15/4) or 0x19;
    weight ftol(((MA(100,50; 1) + MA(100,50; 0)) / 2 + att / 3 + bonus + MA(0,50; 4) / 3) * k)."""
    if not _gate(b, 9):
        return None
    if context not in (0, 2, 3):
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if _adj04_or_05(b, sp1):
        return None
    if b.area_adj_region_count(0) == 0:
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_is_mice_of(sp1):
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
    else:
        sp1 = b.find_bury_toy()
        if sp1 is None:
            return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    k = 1.0
    bonus = 0
    if not is_empty(sp2):
        if sp2 is b.cursor_sprite:
            sp2 = EMPTY
            k = 0.25
        elif event != 0x3C:
            return None
    else:
        sp2 = EMPTY
    if event == 0x3C:
        bonus = 0xBB8
        prio = 0x63
    elif context != 0 or event in (0x14, 5, 6, 0x15, 4):
        prio = 0x4B
    else:
        prio = 0x19
    e = _ma(b, 100, 0x32, 1) + _ma(b, 100, 0x32, 0)
    s = _ma(b, 0, 0x32, 4)
    w = c_div(e, 2) + (c_div(att, 3) + bonus + c_div(s, 3))
    w = ftol(float(w) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_cat_nap_filter(b, context, event, sp1, sp2):
    """GoalCatNap::Filter 0x004D6440: contexts 2, 3; g_ShlGlobals+0x30; not a dog (adj 1 != 1);
    sp1 and sp2 empty -> g_EmptySprite; biorhythm 0 <= 80; prio 0x4B; weight (MA(0,50; 0) +
    MA(100,50; 7)) / 2 + MA(0,50; 2) / 3.  No draws."""
    if not _gate(b, 12):
        return None
    if context not in (2, 3):
        return None
    if b.shl_30() == 0:
        return None
    if b.get_adj_value(1) == 1:
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    if b.get_pet_biorhythm2(0) > 0x50:
        return None
    prio = 0x4B
    e = _ma(b, 0, 0x32, 0) + _ma(b, 100, 0x32, 7)
    s = _ma(b, 0, 0x32, 2)
    w = c_div(e, 2) + c_div(s, 3)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_chase_sprite_filter(b, context, event, sp1, sp2):
    """GoalChaseSprite::Filter 0x004D79A0: an inlined MCIFilter variant.  Context 0 only;
    g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 not adj-0 type 4/5; sp2 a pet (vslot 0x270) not
    AlreadyInvolvedWith(sp2, event, 0); adult = AmIAnAdultToYou both ways;
    MatchRelationshipRangeCheck(rr (0,0,0,0, mode 0), adult); event 0x23 or 0x13; sp1 empty ->
    g_EmptySprite; a non-adult pair needs MatchRelationships(sp2, rr, event != 0x23); att =
    MatchAttitude(DataValue(0, 100), sp2) (0 for g_EmptySprite); a dog with event 0x23: a = 0;
    else event 0x13 and an inline (rand() >> 2) % 100 < ChanceOfInteractingWithNearbyPet (called
    first): a = 1; prio 0x62; weight ftol((att / 3 + MA(100,100; 2)) * 10.0)."""
    if not _gate(b, 14):
        return None
    if context != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if _adj04_or_05(b, sp1):
        return None
    if not b.is_this_a_pet(sp2):
        return None
    if b.already_involved_with(sp2, event, 0):
        return None
    rr = RelationshipRange(0, 0, 0, 0, 0)
    adult = b.am_i_an_adult_to_you(sp2) or b.am_i_an_adult_to_you_of(sp2, b.sprite)
    if not b.match_relationship_range_check(rr, adult):
        return None
    if event != 0x23 and event != 0x13:
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not adult:
        if not b.match_relationships(sp2, rr, event != 0x23):
            return None
    if sp2 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(0, 100), sp2)
    if b.get_adj_value(1) == 1 and event == 0x23:
        a = 0
    else:
        if event != 0x13:
            return None
        chance = b.chance_of_interacting_with_nearby_pet()
        if (b.rand() >> 2) % 100 >= chance:
            return None
        a = 1
    prio = 0x62
    m = _ma(b, 100, 100, 2)
    w = ftol(float(c_div(att, 3) + m) * 10.0)          # double 0x00599198
    if w == 0:
        return None
    return w, prio, sp1, sp2, a, -1, -1


def goal_chew_on_sprite_filter(b, context, event, sp1, sp2):
    """GoalChewOnSprite::Filter 0x004D8060: contexts 0, 2, 3; AmIOKToDoStuff (draws; no
    g_ShlGlobals+0x30 test); sp1 not adj-0 type 4/5; sp1 given: not in a strong container, adj 8
    != 100, not the cursor, adj 0x13 >= 50 -> k = 2.0; sp1 empty: FindChewToy (draws) must find
    one; IFeelOKAbout / not IFeelFinickyAbout(sp1) (draws); att = MatchAttitude(DataValue(100,
    100), sp1) unless g_EmptySprite; sp2 the cursor -> g_EmptySprite, k *= 0.5; empty ->
    g_EmptySprite; another sp2 -> 0; prio 0x19 in context 0 unless event 0x14/5/6/0x15/4, else
    0x62 if sp2 is the cursor (never: it was just replaced) else 0x4B; m = MA(30,50; 0); a dog with
    biorhythm 8 == 100 and trait 0 < 20: k *= 3.0; weight ftol((att / 3 + m) * k)."""
    if not _gate(b, 15):
        return None
    if context not in (0, 2, 3):
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if _adj04_or_05(b, sp1):
        return None
    k = 1.0
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 0x13) >= 0x32:
            k = 2.0
    else:
        sp1 = b.find_chew_toy()
        if sp1 is None:
            return None
    if sp1 is None:                                   # the NULL test again (0x004D820C)
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
        sp2 = EMPTY
        k = k * 0.5                                   # k_dHalf 0x005982F8
    else:
        sp2 = EMPTY
    if context == 0 and event not in (0x14, 5, 6, 0x15, 4):
        prio = 0x19
    else:
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    m = _ma(b, 0x1E, 0x32, 0)
    if (b.get_adj_value(1) == 1 and b.get_pet_biorhythm2(8) == 0x64
            and b.get_trait_value2(b.sprite, 0) < 0x14):
        k = k * 3.0                                   # double 0x0059C110
    w = ftol(float(c_div(att, 3) + m) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_climb_wall_filter(b, context, event, sp1, sp2):
    """GoalClimbWall::Filter 0x004D8980: contexts 2, 3; a cat (adj 1 == 0); the area has
    climbable walls (vslot 0xA0: only Area_Playpen); g_ShlGlobals+0x30; AmIOKToDoStuff (draws); a
    cat or a dog (vslots 0x14 / 0x18); sp1 and sp2 empty -> g_EmptySprite; prio 0x4B, a = 0;
    weight (MA(100,75; 5) + MA(100,75; 0)) / 2."""
    if not _gate(b, 17):
        return None
    if context not in (2, 3):
        return None
    if b.get_adj_value(1) != 0:
        return None
    if not b.area_get_has_climbable_walls():
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not b.get_is_catz() and not b.get_is_dogz():
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    prio = 0x4B
    a = 0
    e = _ma(b, 100, 0x4B, 5) + _ma(b, 100, 0x4B, 0)
    w = c_div(e, 2)
    if w == 0:
        return None
    return w, prio, sp1, sp2, a, -1, -1


def goal_defend_toy_filter(b, context, event, sp1, sp2):
    """GoalDefendToy::Filter 0x004D9580: context 0, event 0x2A; a dog; g_ShlGlobals+0x30 (no
    AmIOKToDoStuff); sp1 not adj-0 type 4/5; sp2 a pet; adult = AmIAnAdultToYou both ways;
    MatchRelationshipRangeCheck(rr (0,0,1,0, mode 0), adult); sp1 non-empty; a non-adult pair
    needs MatchRelationships(sp2, rr, 0); prio 0x63, weight 10000.  No draws of its own."""
    if not _gate(b, 22):
        return None
    if context != 0:
        return None
    if event != 0x2A:
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl_30() == 0:
        return None
    if _adj04_or_05(b, sp1):
        return None
    if not b.is_this_a_pet(sp2):
        return None
    rr = RelationshipRange(0, 0, 1, 0, 0)
    adult = b.am_i_an_adult_to_you(sp2) or b.am_i_an_adult_to_you_of(sp2, b.sprite)
    if not b.match_relationship_range_check(rr, adult):
        return None
    if is_empty(sp1):
        return None
    if not adult:
        if not b.match_relationships(sp2, rr, False):
            return None
    return 0x2710, 0x63


def goal_dig_up_sprite_filter(b, context, event, sp1, sp2):
    """GoalDigUpSprite::Filter 0x004D97E0: contexts 0, 2, 3; a dog; AmIOKToDoStuff (draws), then
    g_ShlGlobals+0x30; sp1 not adj-0 type 4/5; sp1 given: it must be of adj-2 type 0x10 (a hole),
    it moves to sp2 and sp1 becomes g_EmptySprite; sp1 empty -> g_EmptySprite; then sp2 given: adj-2
    type 0x10, else sp2 = GetHoleToDigUp (vslot 0x3F8) and it must find one; prio 0x19 in context 0
    unless event 0x14/5/6/0x15/4, else 0x4B; weight (MA(100,50; 1) + MA(75,50; 0)) / 2 +
    (MA(100,50; 4) + MA(100,50; 10)) / 6."""
    if not _gate(b, 23):
        return None
    if context not in (0, 2, 3):
        return None
    if b.get_adj_value(1) != 1:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.shl_30() == 0:
        return None
    if _adj04_or_05(b, sp1):
        return None
    if not is_empty(sp1):
        if b.get_adj_value_of(sp1, 2) != 0x10:
            return None
        sp2 = sp1
        sp1 = EMPTY
    else:
        sp1 = EMPTY
    if not is_empty(sp2):
        if b.get_adj_value_of(sp2, 2) != 0x10:
            return None
    else:
        sp2 = b.get_hole_to_dig_up()
        if sp2 is None:
            return None
    if context == 0 and event not in (0x14, 5, 6, 0x15, 4):
        prio = 0x19
    else:
        prio = 0x4B
    e = _ma(b, 100, 0x32, 1) + _ma(b, 0x4B, 0x32, 0)
    x = _ma(b, 100, 0x32, 4) + _ma(b, 100, 0x32, 0xA)
    w = c_div(e, 2) + c_div(x, 6)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


# ================================================================================================
# Filters (registry order)

def goal_eat_filter(b, context, event, sp1, sp2):
    """GoalEat::Filter 0x004D9D20: contexts 0, 1, 3; g_ShlGlobals+0x30; sp1 not of adj-0 type 4/5.
    A given sp1 must be food (adj 0xC > 50), not the cursor, not in a strong container unless
    rooted, IFeelOKAbout (draws), and when bio1 > 10 and nobody (the cursor) holds it not
    IFeelFinickyAbout (draws); att = MatchAttitude(DataValue(100, 100), sp1).  No sp1:
    FindSomethingToEat (draws only when food is found), NULL -> 0, att 0.  sp2 empty -> sp2 =
    g_EmptySprite.  bowl = adj 7 == 0xE.  bio1 < 10, bio0 > 10, no bowl: prio 0x63 x10; bio1 < 95
    and held by the cursor, no bowl: 0x62 x10; a trainable treat: only events 3/5/6/0x13/0x15,
    finicky-OK and not already BringSpriteToSprite (goal 7) with it: 0x63 x10, else 0x4B x1; else
    bio1 < 20: 0x4B x1.  Weight ftol((att / 3 + 50) * k)."""
    if not _gate(b, 24):
        return None
    if context not in (0, 1, 3):
        return None
    if b.shl_30() == 0:
        return None
    if sp1 is not None or EMPTY is None:                     # the pointer test (+0xC != 0)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    bio1 = b.get_pet_biorhythm2(1)
    att = 0
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1) and not b.get_rooted_of(sp1):
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 0xC) <= 0x32:
            return None
        if not b.i_feel_ok_about(sp1):
            return None
        if bio1 > 0xA and b.get_sprite_holding_sprite1(sp1) is not b.cursor_sprite:
            if b.i_feel_finicky_about(sp1):
                return None
        if sp1 is not EMPTY:
            att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    else:
        sp1 = b.find_something_to_eat()
        if sp1 is None:                                       # NULL test
            return None
    if is_empty(sp2):
        sp2 = EMPTY
    elif sp1 is EMPTY:
        return None
    bio0 = b.get_pet_biorhythm2(0)
    bowl = (sp1 is not None or EMPTY is None) and b.get_adj_value_of(sp1, 7) == 0xE
    if bio1 < 0xA and bio0 > 0xA and not bowl:
        prio, k = 0x63, 10.0
    elif bio1 < 0x5F and b.get_sprite_holding_sprite1(sp1) is b.cursor_sprite and not bowl:
        prio, k = 0x62, 10.0
    elif b.is_this_a_trainable_treat(sp1):
        if event not in (3, 5, 6, 0x13, 0x15):               # jump table 0x004DA254
            return None
        if b.meet_food_finickiness_requirement(sp1):
            tok = b.get_active_goal_token()
            if tok.goal == 7 and tok.sp1 is sp1:
                prio, k = 0x4B, 1.0
            else:
                prio, k = 0x63, 10.0
        else:
            prio, k = 0x4B, 1.0
    elif bio1 < 0x14:
        prio, k = 0x4B, 1.0
    else:
        return None
    w = ftol(float(c_div(att, 3) + 0x32) * k)
    return (w, prio, sp1, sp2, -1, -1, -1) if w else None


def goal_fierce_infant_filter(b, context, event, sp1, sp2):
    """GoalFierceInfant::Filter 0x004DA9F0: context 3 only; g_ShlGlobals+0x30; AmIOKToDoStuff
    (draws); carrying a dependent (+0x4904 != -1), which the gate refuses (the goal's byte +0x19 is 0): the
    goal is never chosen [ORIG-BUG OB-360]; sp1 empty -> GetCloseToy(NULL) (draws only
    with toys), must be non-empty; sp2 empty -> g_EmptySprite; weight 100, prio 0x62."""
    if not _gate(b, 28):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.f4904 == -1:
        return None
    if not is_empty(sp1):
        return None
    sp1 = b.get_close_toy(None)
    if is_empty(sp1):
        return None
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    return 100, 0x62, sp1, sp2, -1, -1, -1


def goal_follow_sprite_filter(b, context, event, sp1, sp2):
    """GoalFollowSprite::Filter 0x004DAD10: contexts 0 and 3; AmIOKToDoStuff (draws); sp1 not of
    adj-0 type 4/5.  A given sp1 must not be in a strong container unless rooted; no sp1: sp2 if
    given, else the cursor.  speed = GetSpriteSpeed1(sp1); A = adj 0x22 >= 50 and speed > 0; B =
    adj 0x22 > 0 and adj 0x1C > 0 and genome sprite attitude 0x1C >= 50.  IFeelOKAbout (draws),
    not IFeelFinickyAbout (draws), a pet must pass MatchRelationships rr (1,0,2,1, mode 1).
    (A and a cat) or B: k 3.0 (sp2 = g_EmptySprite); else k 0.5 (moving) / 0.1.  Rooted sp1 done
    within 60 s (B) / 180 s: rand() % 100 < 95 -> 0.  att = MatchAttitude(DataValue(100, 100),
    sp1); sp2 = g_EmptySprite; prio 0x4B (context 3, or events 4/5/6/0x14/0x15) else 0x19;
    a = +0x3E08 (x2 when A or B); b = rand() % 100 >= (cat 50 / dog 80) ? 27 : 1 (always draws);
    c = 0; weight ftol(((m3 + m1 + m2) / 3 + att / 3 + m10 / 3) * k) with the genome matches m3 =
    (100,100) trait 3, m1 = (100,50) 1, m2 = (50,50) 2, m10 = (100,50) 10."""
    if not _gate(b, 29):
        return None
    if context not in (0, 3):
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                     # the pointer test (+0xC != 0)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1) and not b.get_rooted_of(sp1):
            return None
    elif not is_empty(sp2):
        sp1 = sp2
    else:
        sp1 = b.cursor_sprite
    speed = b.get_sprite_speed1(sp1)
    not_null = sp1 is not None or EMPTY is None
    flag_a = not_null and b.get_adj_value_of(sp1, 0x22) >= 0x32 and speed > 0
    dv = b.get_sprite_attitude(0x1C)
    flag_b = (not_null and b.get_adj_value_of(sp1, 0x22) > 0 and b.get_adj_value_of(sp1, 0x1C) > 0
              and dv.center() >= 0x32)
    rr = RelationshipRange(1, 0, 2, 1, 1)
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if b.is_this_a_pet(sp1):
        if not b.match_relationships(sp1, rr, 1):
            return None
    if (flag_a and b.get_adj_value(1) == 0) or flag_b:
        k = 3.0
        sp2 = EMPTY
    else:
        k = 0.5 if speed > 0 else 0.1                         # k_dHalf / 0x00599720
    if b.get_rooted_of(sp1):
        if b.did_goal_recently(29, 60 if flag_b else 180):   # Goal+0x20
            if ((b.rand() >> 2) % 100) < 0x5F:
                return None
    att = 0 if sp1 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp1)
    sp2 = EMPTY
    if context != 0 or event in (0x14, 5, 6, 0x15, 4):
        prio = 0x4B
    else:
        prio = 0x19
    a = b.f3E08 * 2 if (flag_a or flag_b) else b.f3E08
    cat = b.get_adj_value(1) == 0
    r = (b.rand() >> 2) % 100
    bb = 0x1B if r >= (0x32 if cat else 0x50) else 1
    c = 0
    m = b.match_attitude(DataValue(100, 100), 3)
    m += b.match_attitude(DataValue(100, 0x32), 1)
    m += b.match_attitude(DataValue(0x32, 0x32), 2)
    m10 = b.match_attitude(DataValue(100, 0x32), 0xA)
    w = ftol(float(c_div(m, 3) + c_div(att, 3) + c_div(m10, 3)) * k)
    return (w, prio, sp1, sp2, a, bb, c) if w else None


def goal_give_gift_solo_filter(b, context, event, sp1, sp2):
    """GoalGiveGiftSolo::Filter 0x004DB720: contexts 0 and 3; AmIOKToDoStuff (draws); sp1 not of
    adj-0 type 4/5.  A given sp2 must pass IFeelOKAbout (draws), not IFeelFinickyAbout (draws), and
    a pet MatchRelationships rr (2,0,2,2, mode 1); no sp2: FindFetchPartner (draws through
    IFeelOKAbout; the cursor for a lone pet), NULL -> 0.  att = MatchAttitude(DataValue(100, 100),
    sp2); prio 0x4B; sp1 must be empty.  The gift (sp1): a pet sp2 that AmIAnAdultToYou:
    FindChildToy, x10, prio 0x62; a pet with relationship f8 == 2, fC >= 1: FindRomanticToy, x5;
    else trait 1 == 100 and trait 2 < 30: FindPlayToy x3; trait 9 > 75: FindGroomVanityToy x3;
    trait 7 > 75 and rand() % 100 < 75: FindSweetKindToy x1.5; else FindPlayToy x1 (all draw).
    NULL or in a strong container -> 0.  Weight ftol((m3 / 3 + att / 3 + (m2 + m7) / 2) * k),
    genome matches m2 = (0,75) trait 2, m7 = (100,75) 7, m3 = (100,50) 3."""
    if not _gate(b, 30):
        return None
    if context not in (0, 3):
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                     # the pointer test (+0xC != 0)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    rr = RelationshipRange(2, 0, 2, 2, 1)
    if not is_empty(sp2):
        if not b.i_feel_ok_about(sp2):
            return None
        if b.i_feel_finicky_about(sp2):
            return None
        if b.is_this_a_pet(sp2):
            if not b.match_relationships(sp2, rr, 1):
                return None
    else:
        sp2 = b.find_fetch_partner()
        if sp2 is None:                                       # NULL test
            return None
    att = 0 if sp2 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp2)
    prio = 0x4B
    if not is_empty(sp1):
        return None
    is_pet = b.is_this_a_pet(sp2)
    rel = b.get_sprite_relationship(sp2)
    k = 1.0
    if is_pet and b.am_i_an_adult_to_you(sp2):
        sp1 = b.find_child_toy()
        k = 10.0
        prio = 0x62
    elif is_pet and rel.f8 == 2 and rel.fC >= 1:
        sp1 = b.find_romantic_toy()
        k = 5.0
    elif b.get_trait_value2(b.sprite, 1) == 0x64 and b.get_trait_value2(b.sprite, 2) < 0x1E:
        sp1 = b.find_play_toy()
        k = 3.0
    elif b.get_trait_value2(b.sprite, 9) > 0x4B:
        sp1 = b.find_groom_vanity_toy()
        k = 3.0
    elif b.get_trait_value2(b.sprite, 7) > 0x4B and ((b.rand() >> 2) % 100) < 0x4B:
        sp1 = b.find_sweet_kind_toy()
        k = 1.5
    else:
        sp1 = b.find_play_toy()
    if sp1 is None:                                           # NULL test
        return None
    if b.is_sprite_in_strong_container1(sp1):
        return None
    m2 = b.match_attitude(DataValue(0, 0x4B), 2)
    m7 = b.match_attitude(DataValue(100, 0x4B), 7)
    m3 = b.match_attitude(DataValue(100, 0x32), 3)
    w = ftol(float(c_div(m3, 3) + c_div(att, 3) + c_div(m2 + m7, 2)) * k)
    return (w, prio, sp1, sp2, -1, -1, -1) if w else None


def goal_gravity_game_filter(b, context, event, sp1, sp2):
    """GoalGravityGame::Filter 0x004DC510: contexts 0, 2, 3; cats only (adj 1 == 0);
    g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 not of adj-0 type 4/5; GetIsCatz or GetIsDogz.
    A given sp1: not in a strong container, not the cursor, adj 8 != 100, not a pet; no sp1:
    FindPlayToy (draws), NULL -> 0.  IFeelOKAbout (draws), not IFeelFinickyAbout (draws).  att =
    MatchAttitude(DataValue(100, 100), sp1).  sp2: given must be the cursor (k 0.5), else k 1;
    sp2 = g_EmptySprite either way; prio 0x4B, a = 0; weight ftol((att / 3 + (m1 + m5) / 2) * k)
    with genome matches (100,100) traits 1 and 5."""
    if not _gate(b, 33):
        return None
    if context not in (0, 2, 3):
        return None
    if b.get_adj_value(1) != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                     # the pointer test (+0xC != 0)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not b.get_is_catz() and not b.get_is_dogz():
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
        if b.is_this_a_pet(sp1):
            return None
    else:
        sp1 = b.find_play_toy()
        if sp1 is None:                                       # NULL test
            return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = 0 if sp1 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
        k = 0.5
    else:
        k = 1.0
    sp2 = EMPTY
    m = b.match_attitude(DataValue(100, 100), 1) + b.match_attitude(DataValue(100, 100), 5)
    w = ftol(float(c_div(att, 3) + c_div(m, 2)) * k)
    return (w, 0x4B, sp1, sp2, 0, -1, -1) if w else None


def goal_groom_filter(b, context, event, sp1, sp2):
    """GoalGroom::Filter 0x004DD1C0: contexts 1 and 3; g_ShlGlobals+0x30; sp1 and sp2 must be
    empty and become g_EmptySprite.  bio5 (0 while g_ShlGlobals+0x2B); prio 0x62 when bio5 > 90
    else 0x4B; base 100 when bio5 > 70, else context 1: rand() % 100 < 90 -> 0 (a draw), then base
    50 (cat) / 25 (dog).  Weight MatchAttitude(DataValue(100, 75), 9) + base."""
    if not _gate(b, 38):
        return None
    if context not in (1, 3):
        return None
    if b.shl_30() == 0:
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    bio5 = b.get_pet_biorhythm2(5)
    if b.shl.b2B:                                             # g_ShlGlobals != NULL && +0x2B
        bio5 = 0
    prio = 0x4B if bio5 <= 0x5A else 0x62
    if bio5 > 0x46:
        base = 0x64
    else:
        if context == 1 and ((b.rand() >> 2) % 100) < 0x5A:
            return None
        base = 0x32 if b.get_adj_value(1) == 0 else 0x19
    w = b.match_attitude(DataValue(100, 0x4B), 9) + base
    return (w, prio, sp1, sp2, -1, -1, -1) if w else None


def goal_groom_captured_sprite_filter(b, context, event, sp1, sp2):
    """GoalGroomCapturedSprite::Filter 0x004DD540: context 3 only; g_ShlGlobals+0x30; carrying a
    dependent (+0x4904 != -1); sp1 must be empty and becomes g_EmptySprite; dep =
    FindPetByDependentID(+0x4904) (inlined), must be a newborn (vslot 0x45C called on it without a
    NULL check: a NULL dep would crash the original); sp2 empty -> dep, else it must be dep.
    Weight 100, prio 0x62.  No draws."""
    if not _gate(b, 39):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if b.f4904 == -1:
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    dep = b.find_pet_by_dependent_id(b.f4904)
    if not b.get_is_newborn_of(dep):                          # TBD: NULL dep crashes the original
        return None
    if not is_empty(sp2):
        if sp2 is not dep:
            return None
    else:
        sp2 = dep
    return 100, 0x62, sp1, sp2, -1, -1, -1


def goal_hairball_filter(b, context, event, sp1, sp2):
    """GoalHairball::Filter 0x004DDBA0: contexts 1 and 3; cats only (adj 1 == 0);
    g_ShlGlobals+0x30; GetIsDogz or GetIsCatz; byte +0x3ED9 set; rand() % 100 < 5, else +0x3E20 <
    0x1A4 and rand() % 100 < 25 (a second draw); sp1 and sp2 must be empty and become
    g_EmptySprite; prio 0x63; trait 11 > 0: MatchAttitude(DataValue(100, 75), 11) else 200;
    x3 when biorhythm 3 > 10."""
    if not _gate(b, 41):
        return None
    if context not in (1, 3):
        return None
    if b.get_adj_value(1) != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.get_is_dogz() and not b.get_is_catz():
        return None
    if not b.f3ED9:
        return None
    if ((b.rand() >> 2) % 100) >= 5:
        if b.f3E20 >= 0x1A4:
            return None
        if ((b.rand() >> 2) % 100) >= 0x19:
            return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    if b.get_trait_value2(b.sprite, 0xB) > 0:
        total, n, base = b.match_attitude(DataValue(100, 0x4B), 0xB), 1, 0
    else:
        total, n, base = 0, 0, 0xC8
    k = 3.0 if b.get_pet_biorhythm2(3) > 0xA else 1.0      # PetzInfo+0x9B0 XBrain 3, inlined
    w = ftol(float((c_div(total, n) if n else 0) + base) * k)
    return (w, 0x63, sp1, sp2, -1, -1, -1) if w else None


def _adj_match(*tests):
    """An AdjMatch (EMatch 0) with AdjMatch::Append 0x004C11A0 (adj, test, value) for each entry, as
    the Find*Toy functions build them inline."""
    m = AdjMatch(SS.M_ALL)
    for adj, test, value in tests:
        m.append(adj, test, value)
    return m



# ------------------------------------------------------------------------------------------------
# Shared Filter bodies

def _mothering_filter(b, gid, context, event, sp1, sp2):
    """GoalMothering::Filter 0x004E11C0 and GoalMotheringGroom::Filter 0x004E1540 (identical
    code): context 3; g_ShlGlobals+0x30; carrying a dependent (word +0x4904 != -1); sp1 not of
    adj-0 type 4 / 5 (non-NULL pointer test) and empty -> g_EmptySprite; the dependent pet
    (FindPetByDependentID inlined, may be NULL): sp2 empty -> sp2 = it; a non-empty sp2 must be
    it; prio 0x62, weight 100.  No draws."""
    if not _gate(b, gid):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if b.f4904 == -1:
        return None
    if sp1 is not None or EMPTY is None:                 # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    dep = b.find_pet_by_dependent_id(b.f4904)
    if is_empty(sp2):
        sp2 = GM.null_if_none(dep)                       # NULL (not g_EmptySprite) when that pet is not out
    elif sp2 is not dep:
        return None
    return 0x64, 0x62, sp1, sp2, -1, -1, -1


# ------------------------------------------------------------------------------------------------
# The Filters (registry order)

def goal_hoard_sprites_filter(b, context, event, sp1, sp2):
    """GoalHoardSprites::Filter 0x004DDF90: context 2 only; no screen saver (g_ShlGlobals+0x2B,
    tested only when g_ShlGlobals is non-NULL); g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1
    and sp2 must be empty and become g_EmptySprite; prio 0x62; weight
    MatchAttitude(DataValue(100, 50), 12)."""
    if not _gate(b, 42):
        return None
    if context != 2:
        return None
    if b.shl is not None and b.shl.b2B:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    w = b.match_attitude(DataValue(100, 0x32), 0xC)
    return w, 0x62, sp1, sp2, -1, -1, -1


def goal_in_basket_filter(b, context, event, sp1, sp2):
    """GoalInBasket::Filter 0x004DED00: context 0 only; AmIOKToDoStuff (draws) or carrying a
    dependent (+0x4904 != -1); sp1 (non-NULL) not of adj-0 type 4 / 5; sp1 non-empty, not in a
    strong container (vslot 0x360), basket-like (vslot 0x244), IFeelOKAbout (may draw) and not
    IFeelFinickyAbout (may draw); att = MatchAttitude(DataValue(100, 100), sp1) (0 if sp1 is
    g_EmptySprite: cannot happen here); sp2 empty -> g_EmptySprite; prio 0x62; weight
    MatchAttitude(DataValue(100, 75), 7) + MatchAttitude(DataValue(0, 50), 3) / 3 + att / 3."""
    if not _gate(b, 46):
        return None
    if context != 0:
        return None
    if not b.am_i_ok_to_do_stuff() and b.f4904 == -1:
        return None
    if sp1 is not None or EMPTY is None:                 # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if is_empty(sp1):
        return None
    if b.is_sprite_in_strong_container1(sp1):
        return None
    if not b.is_basket_like_of(sp1):
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    m7 = b.match_attitude(DataValue(100, 0x4B), 7)
    m3 = b.match_attitude(DataValue(0, 0x32), 3)
    w = c_div(att, 3) + (m7 + c_div(m3, 3))
    return w, 0x62, sp1, sp2, -1, -1, -1


def goal_jump_through_hoop_filter(b, context, event, sp1, sp2):
    """GoalJumpThroughHoop::Filter 0x004DF860: context 0 only; AmIOKToDoStuff (draws) or carrying
    a dependent; sp1 (non-NULL) not of adj-0 type 4 / 5; a cat or a dog (vslots 0x14 / 0x18); sp1
    non-empty, not in a strong container, adj 2 == 0x28 (a hoop), held by the cursor (vslot
    0x334), IFeelOKAbout (may draw), not IFeelFinickyAbout (may draw); att = MatchAttitude(
    DataValue(100, 50), sp1); sp2 must be empty or the cursor and becomes g_CursorSprite; prio
    0x63; weight ftol((MatchAttitude(DataValue(100, 50), 5) + MatchAttitude(DataValue(100, 50),
    10) / 3 + att / 3) * k), k = 3.0 when the area's adj region 10 has rects, else 1.0."""
    if not _gate(b, 49):
        return None
    if context != 0:
        return None
    if not b.am_i_ok_to_do_stuff() and b.f4904 == -1:
        return None
    if sp1 is not None or EMPTY is None:                 # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not b.get_is_catz() and not b.get_is_dogz():
        return None
    if is_empty(sp1):
        return None
    if b.is_sprite_in_strong_container1(sp1):
        return None
    if b.get_adj_value_of(sp1, 2) != 0x28:
        return None
    if not b.is_sprite_being_held_by_cursor1(sp1):
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:
        att = 0
    else:
        att = b.match_attitude_sprite(DataValue(100, 0x32), sp1)
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
    else:
        sp2 = b.cursor_sprite
    m5 = b.match_attitude(DataValue(100, 0x32), 5)
    m10 = b.match_attitude(DataValue(100, 0x32), 10)
    k = 3.0 if b.area_adj_region_count(10) > 0 else 1.0      # double 0x0059C110 / 1.0
    w = ftol(float(c_div(att, 3) + (m5 + c_div(m10, 3))) * k)
    return w, 0x63, sp1, sp2, -1, -1, -1


def goal_lure_mouse_filter(b, context, event, sp1, sp2):
    """GoalLureMouse::Filter 0x004E0480: contexts 0 and 2; the pet's adj 1 == 0 (a cat); no screen
    saver; g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 (non-NULL) not of adj-0 type 4 / 5; a
    cat or a dog; GetTraitValue2(pet, 10) > 0x62; context 0 needs event 0x13; an empty sp1 is
    searched: Area_CollectHosts(AdjMatch adj 7 == 7, flags 2), none -> 0, else one rand() draw
    picks sp1 = list[(rand() >> 2) % n]; sp1 not in a strong container, adj 7 == 7, adj 8 != 100;
    sp2 empty -> g_EmptySprite; prio 0x62; weight MatchAttitude(DataValue(100, 100), 10)."""
    if not _gate(b, 55):
        return None
    if context != 0 and context != 2:
        return None
    if b.get_adj_value(1) != 0:
        return None
    if b.shl is not None and b.shl.b2B:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                 # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not b.get_is_catz() and not b.get_is_dogz():
        return None
    if b.get_trait_value2(b.sprite, 10) <= 0x62:
        return None
    if context == 0 and event != 0x13:
        return None
    if is_empty(sp1):
        lst = b.area_collect_hosts(_adj_match((7, 0, 7)), 2, 0)
        n = len(lst)
        if n == 0:
            return None
        sp1 = lst[(b.rand() >> 2) % n]
    if b.is_sprite_in_strong_container1(sp1):
        return None
    if b.get_adj_value_of(sp1, 7) != 7:
        return None
    if b.get_adj_value_of(sp1, 8) == 0x64:
        return None
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    w = b.match_attitude(DataValue(100, 100), 10)
    return w, 0x62, sp1, sp2, -1, -1, -1


def goal_mark_territory_filter(b, context, event, sp1, sp2):
    """GoalMarkTerritory::Filter 0x004E0B50: context 3 only; g_ShlGlobals+0x30 (no screen-saver
    test); AmIOKToDoStuff (draws); sp1 and sp2 empty -> g_EmptySprite; prio 0x19; weight
    (MatchAttitude(DataValue(50, 50), 2) + MatchAttitude(DataValue(50, 50), 7)) / 2."""
    if not _gate(b, 56):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    m2 = b.match_attitude(DataValue(0x32, 0x32), 2)
    m7 = b.match_attitude(DataValue(0x32, 0x32), 7)
    return c_div(m2 + m7, 2), 0x19, sp1, sp2, -1, -1, -1


def goal_mothering_filter(b, context, event, sp1, sp2):
    """GoalMothering::Filter 0x004E11C0: see _mothering_filter (context 3, carrying a dependent,
    sp2 = the dependent pet, prio 0x62, weight 100, no draws)."""
    return _mothering_filter(b, 59, context, event, sp1, sp2)


def goal_mothering_groom_filter(b, context, event, sp1, sp2):
    """GoalMotheringGroom::Filter 0x004E1540: the same code as GoalMothering's (_mothering_filter)."""
    return _mothering_filter(b, 60, context, event, sp1, sp2)


def goal_naughty_filter(b, context, event, sp1, sp2):
    """GoalNaughty::Filter 0x004E1A30: contexts 2 and 3; g_ShlGlobals+0x30; AmIOKToDoStuff
    (draws); sp1 and sp2 empty -> g_EmptySprite; prio 0x62; weight MatchAttitude(DataValue(100,
    50), 4)."""
    if not _gate(b, 62):
        return None
    if context != 2 and context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    w = b.match_attitude(DataValue(100, 0x32), 4)
    return w, 0x62, sp1, sp2, -1, -1, -1


def goal_nesting_filter(b, context, event, sp1, sp2):
    """GoalNesting::Filter 0x004E1D90: context 3; g_ShlGlobals+0x30; carrying a dependent
    (+0x4904 != -1); a non-empty sp1 needs adj 8 >= 0x4B and adj 0x17 >= 0x4B; an empty sp1: an
    AdjMatch (adj 0 == 6, adj 0x17 >= 0x4B, adj 8 >= 0x4B) is built and never used, and
    sp1 = FindSleepToy(a fresh, empty list) = NULL -> 0 (a faithful bug: the search list is never
    filled); sp2 = the dependent pet (FindPetByDependentID inlined) when empty, else it must be
    it; prio 0x62; weight 0x50 when the pet's biorhythm 0 <= 0x50, else 0.  No draws."""
    if not _gate(b, 63):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if b.f4904 == -1:
        return None
    if not is_empty(sp1):
        if b.get_adj_value_of(sp1, 8) < 0x4B:
            return None
        if b.get_adj_value_of(sp1, 0x17) < 0x4B:
            return None
    else:
        _adj_match((0, 0, 6), (0x17, 1, 0x4B), (8, 1, 0x4B))   # unused
        sp1 = b.find_sleep_toy([])
        if sp1 is None:                                  # NULL only (not g_EmptySprite)
            return None
    dep = b.find_pet_by_dependent_id(b.f4904)
    if is_empty(sp2):
        sp2 = GM.null_if_none(dep)                       # NULL (not g_EmptySprite) when that pet is not out
    elif sp2 is not dep:
        return None
    if b.get_pet_biorhythm2(0) > 0x50:
        return None
    return 0x50, 0x62, sp1, sp2, -1, -1, -1


def goal_newborn_wriggle_filter(b, context, event, sp1, sp2):
    """GoalNewbornWriggle::Filter 0x004E2470: contexts 2 and 3; a newborn (vslot 0x45C, again
    after the gate); sp1 and sp2 must be NULL (-> g_EmptySprite) or g_EmptySprite; prio 0x63,
    weight 100.  No draws."""
    if not _gate(b, 64):
        return None
    if context != 2 and context != 3:
        return None
    if not b.get_is_newborn():
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    return 0x64, 0x63, sp1, sp2, -1, -1, -1


def goal_nurse_filter(b, context, event, sp1, sp2):
    """GoalNurse::Filter 0x004E2BA0: as Mothering (context 3, g_ShlGlobals+0x30, carrying a
    dependent, sp1 not adj-0 type 4 / 5 and empty -> g_EmptySprite) and the dependent pet
    (FindPetByDependentID inlined) must be a newborn (its vslot 0x45C; called on NULL when there
    is none); sp2 empty -> it, else must be it; prio 0x62, a = 1, weight 100.  No draws."""
    if not _gate(b, 67):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if b.f4904 == -1:
        return None
    if sp1 is not None or EMPTY is None:                 # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    dep = b.find_pet_by_dependent_id(b.f4904)
    if not b.get_is_newborn_of(dep):
        return None
    if is_empty(sp2):
        sp2 = dep
    elif sp2 is not dep:
        return None
    return 0x64, 0x62, sp1, sp2, 1, -1, -1


def goal_play_fetch_filter(b, context, event, sp1, sp2):
    """GoalPlayFetch::Filter 0x004E3190: contexts 0 and 3; AmIOKToDoStuff (draws); sp1 (non-NULL)
    not of adj-0 type 4 / 5; trait 0x10 >= 50; a non-empty sp1 must not be in a strong
    container, the cursor, adj 8 == 100 or a pet (vslot 0x270); an empty sp1 = FindFetchToy
    (draws: percentChance(25), ...), NULL -> 0; IFeelOKAbout / not IFeelFinickyAbout sp1;
    att1 = MatchAttitude(DataValue(100, 100), sp1); an empty sp2 = FindFetchPartner (may draw),
    NULL -> 0; IFeelOKAbout / not IFeelFinickyAbout sp2; att2 likewise; k = 1.0, trait 0x10 > 75:
    3.0 for event 5 else 1.5; prio 0x19 in context 0 unless event is 0x14 / 5 / 6 / 0x15 / 4,
    else 0x62 with the cursor as sp2, 0x4B without; weight ftol((att1 / 3 + att2 / 3 +
    MatchAttitude(DataValue(0, 50), 2) / 3 + (MatchAttitude(DataValue(100, 75), 1) +
    MatchAttitude(DataValue(100, 75), 0)) / 2) * k)."""
    if not _gate(b, 70):
        return None
    if context != 0 and context != 3:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                 # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if b.get_trait_value2(b.sprite, 0x10) < 0x32:
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
        if b.is_this_a_pet(sp1):
            return None
    else:
        sp1 = b.find_fetch_toy()
        if sp1 is None:
            return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:
        att1 = 0
    else:
        att1 = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if is_empty(sp2):
        sp2 = b.find_fetch_partner()
        if sp2 is None:
            return None
    if not b.i_feel_ok_about(sp2):
        return None
    if b.i_feel_finicky_about(sp2):
        return None
    if sp2 is EMPTY:
        att2 = 0
    else:
        att2 = b.match_attitude_sprite(DataValue(100, 100), sp2)
    k = 1.0
    if b.get_trait_value2(b.sprite, 0x10) > 0x4B:
        k = 3.0 if event == 5 else 1.5                   # doubles 0x0059C110 / 0x0059BF40
    if context == 0 and event not in (0x14, 5, 6, 0x15, 4):
        prio = 0x19
    else:
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    m1 = b.match_attitude(DataValue(100, 0x4B), 1)
    m0 = b.match_attitude(DataValue(100, 0x4B), 0)
    m2 = b.match_attitude(DataValue(0, 0x32), 2)
    t = c_div(att1, 3) + (c_div(att2, 3) + c_div(m2, 3)) + c_div(m1 + m0, 2)
    w = ftol(float(t) * k)
    return w, prio, sp1, sp2, -1, -1, -1


def _shl_b2b(b):
    """g_ShlGlobals+0x2B (byte); False when g_ShlGlobals is NULL (the Filters test the pointer)."""
    return b.shl is not None and bool(b.shl.b2B)


def _att_dv100(b, sp1):
    """The inlined `sp1 == g_EmptySprite ? 0 : MatchAttitude(DataValue(100, 100), sp1)`."""
    if sp1 is EMPTY:
        return 0
    return b.match_attitude_sprite(DataValue(100, 100), sp1)


# ================================================================================================
# Filters, registry order

def goal_play_with_sprite_filter(b, context, event, sp1, sp2):
    """GoalPlayWithSprite::Filter 0x004E3910: contexts 0 and 3.  AmIOKToDoStuff (draws); sp1
    (pointer test) of adj-0 type 4 / 5 refused; sp1 with adj 2 == 0xB -> its PPom (if any).  sp1
    not empty: not in a strong container; factor 2.5 (cat) / 1.5 (dog) if adj 0x1B >= 50, else
    10 if adj 0x24 > 50, else 1.5 if adj 0xB > 40 and adj 0xC < 100, else 1.  sp1 empty: sp1 =
    FindPlayToy() (draws percentChance(50)), NULL -> 0.  IFeelOKAbout (draws), not
    IFeelFinickyAbout (draws).  sp2 empty or the cursor (factor x0.5) -> g_EmptySprite, else 0.
    prio 0x63 if sp1 adj 0x24 > 50 and not g_ShlGlobals+0x2B; else context 3 or one of events
    4, 5, 6, 0x14, 0x15: 0x62 if sp2 is the cursor (never: it was just emptied) else 0x4B; else
    0x19.  w = ftol((att/3 + MA(DV(0,50),2)/3 + (MA(DV(100,75),1) + MA(DV(100,75),0))/2) *
    factor), att = MatchAttitude(DV(100,100), sp1)."""
    if not _gate(b, 71):
        return None
    if context != 0 and context != 3:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                      # the pointer test
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 2) == 0xB:
            pp = b.get_ppom_of(sp1)
            if pp is not None:
                sp1 = pp
    factor = 1.0
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 0x1B) >= 0x32:
            factor = 2.5 if b.get_adj_value(1) == 0 else 1.5   # doubles 0x0059C118 / 0x0059BF40
        elif b.get_adj_value_of(sp1, 0x24) > 0x32:
            factor = 10.0
        elif b.get_adj_value_of(sp1, 0xB) > 0x28 and b.get_adj_value_of(sp1, 0xC) < 0x64:
            factor = 1.5
    else:
        sp1 = b.find_play_toy()
        if sp1 is None:                                       # NULL test only
            return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = _att_dv100(b, sp1)
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
        sp2 = EMPTY
        factor *= 0.5                                         # k_dHalf 0x005982F8
    else:
        sp2 = EMPTY
    if b.get_adj_value_of(sp1, 0x24) > 0x32 and not _shl_b2b(b):
        prio = 0x63
    elif context != 0 or event in (0x14, 5, 6, 0x15, 4):
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    else:
        prio = 0x19
    m1 = b.match_attitude(DataValue(100, 0x4B), 1)
    m0 = b.match_attitude(DataValue(100, 0x4B), 0)
    m2 = b.match_attitude(DataValue(0, 0x32), 2)
    s = c_div(att, 3) + c_div(m2, 3) + c_div(m1 + m0, 2)
    w = ftol(float(s) * factor)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_prop_used_filter(b, context, event, sp1, sp2):
    """GoalPropUsed::Filter 0x004E4530: context 0 only; not g_ShlGlobals+0x2B; g_ShlGlobals+0x30;
    AmIOKToDoStuff (draws); events 0x11 / 0x12; sp1 not empty; IFeelOKAbout (draws); not
    IFeelFinickyAbout (draws); sp2 NULL -> g_EmptySprite.  rand(): prio 0x63 if
    (rand() >> 2) % 100 >= 60 else 0x62.  w = MA(DV(100,75),10) + MA(DV(0,100),2)/3 + att/3."""
    if not _gate(b, 73):
        return None
    if context != 0:
        return None
    if _shl_b2b(b):
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if event != 0x11 and event != 0x12:
        return None
    if is_empty(sp1):
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = _att_dv100(b, sp1)
    if sp2 is None:                                           # NULL test only
        sp2 = EMPTY
    prio = 0x62 + (1 if (b.rand() >> 2) % 100 >= 0x3C else 0)
    m10 = b.match_attitude(DataValue(100, 0x4B), 10)
    m2 = b.match_attitude(DataValue(0, 0x64), 2)
    w = m10 + c_div(m2, 3) + c_div(att, 3)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_push_with_nose_filter(b, context, event, sp1, sp2):
    """GoalPushWithNose::Filter 0x004E4A70: contexts 2 and 3; not g_ShlGlobals+0x2B;
    g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 (pointer test) of adj-0 type 4 / 5 refused;
    **not an adult** (vslot 0x468).  sp1 not empty: not in a container, adj 8 <= 80, not the
    cursor; empty: sp1 = FindSmallDesktopToy(), NULL -> 0.  IFeelOKAbout, not IFeelFinickyAbout
    (draws); sp2 must be empty -> g_EmptySprite.  prio 0x62.  w = att/3 + MA(1-trait-10 DV)/3 +
    bonus + MA(DV(100,75),1); not an infant: bonus 25 and DV(0,50) for trait 10, an infant: 0 and
    DV(100,50)."""
    if not _gate(b, 74):
        return None
    if context != 3 and context != 2:
        return None
    if _shl_b2b(b):
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                      # the pointer test
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if b.get_is_adult():
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 8) > 0x50:
            return None
        if sp1 is b.cursor_sprite:
            return None
    else:
        sp1 = b.find_small_desktop_toy()
        if sp1 is None:
            return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = _att_dv100(b, sp1)
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    prio = 0x62
    bonus = 0
    if not b.get_is_infant():
        bonus = 0x19
        m10 = b.match_attitude(DataValue(0, 0x32), 10)
    else:
        m10 = b.match_attitude(DataValue(100, 0x32), 10)
    m1 = b.match_attitude(DataValue(100, 0x4B), 1)
    w = c_div(att, 3) + bonus + c_div(m10, 3) + m1
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_put_to_bed_filter(b, context, event, sp1, sp2):
    """GoalPutToBed::Filter 0x004E51B0: context 3; g_ShlGlobals+0x30 (no NULL test); carrying a
    dependent (+0x4904 != -1); sp1 (pointer test) of adj-0 type 4 / 5 refused.  sp1 not empty:
    adj 8 >= 75 and adj 0x17 >= 75.  sp1 empty: an AdjMatch (adj 0 == 6?, adj 0x17 >= 75, adj 8 >=
    75) is built but never used: FindSleepToy gets a fresh empty list, so sp1 = NULL and the
    Filter returns 0 (original bug).  The carried pet (FindPetByDependentId(+0x4904)) must be a
    newborn; sp2 empty -> the baby, else sp2 must be the baby.  prio 0x62, weight 100.  No draws."""
    if not _gate(b, 75):
        return None
    if context != 3:
        return None
    if b.shl_30() == 0:
        return None
    if b.f4904 == -1:
        return None
    if sp1 is not None or EMPTY is None:                      # the pointer test
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not is_empty(sp1):
        if b.get_adj_value_of(sp1, 8) < 0x4B:
            return None
        if b.get_adj_value_of(sp1, 0x17) < 0x4B:
            return None
    else:
        sp1 = b.find_sleep_toy([])                            # the empty pfvector (see above)
        if sp1 is None:
            return None
    baby = b.find_pet_by_dependent_id(b.f4904)                # inlined g_PetSpriteList scan (+0x3698)
    if baby is None or not b.get_is_newborn_of(baby):         # (NULL: the original calls through it)
        return None
    if not is_empty(sp2):
        if sp2 is not baby:
            return None
    else:
        sp2 = baby
    return 100, 0x62, sp1, sp2, -1, -1, -1


def goal_ride_on_sprite_filter(b, context, event, sp1, sp2):
    """GoalRideOnSprite::Filter 0x004E5CF0: context 0; g_ShlGlobals+0x30 (no NULL test);
    AmIOKToDoStuff (draws); sp1 (pointer test) of adj-0 type 4 / 5 refused.  sp1 not empty: not in
    a strong container, adj 8 != 100, not the cursor, adj 0x23 == 100; GetSpriteSpeed1(sp1) > 0 ->
    factor 2.  sp1 empty: sp1 = FindRideableToy() (draws PickFrom2), NULL -> 0, in a container ->
    0.  adj 0x23 == 100 -> factor x2; IFeelOKAbout (draws), not IFeelFinickyAbout (draws); sp2
    empty or the cursor (factor x0.5) -> g_EmptySprite, else 0.  prio: events 4, 5, 6, 0x14, 0x15
    -> 0x62 if sp2 is the cursor (never) else 0x4B; else 0x19.  w = ftol((att/3 +
    (MA(DV(100,100),5) + MA(DV(100,100),0))/2) * factor), att = MatchAttitude(DV(100,100), sp1)."""
    if not _gate(b, 78):
        return None
    if context != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                      # the pointer test
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    factor = 1.0
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 0x23) != 0x64:
            return None
        if b.get_sprite_speed1(sp1) > 0:
            factor = 2.0
    else:
        sp1 = b.find_rideable_toy()
        if sp1 is None:                                       # NULL test only
            return None
        if b.is_sprite_in_container1(sp1):
            return None
    if b.get_adj_value_of(sp1, 0x23) == 0x64:
        factor = factor + factor
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = _att_dv100(b, sp1)
    if not is_empty(sp2):
        if sp2 is not b.cursor_sprite:
            return None
        sp2 = EMPTY
        factor *= 0.5                                         # k_dHalf 0x005982F8
    else:
        sp2 = EMPTY
    if event in (0x14, 5, 6, 0x15, 4):
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    else:
        prio = 0x19
    m5 = b.match_attitude(DataValue(100, 100), 5)
    m0 = b.match_attitude(DataValue(100, 100), 0)
    w = ftol(float(c_div(att, 3) + c_div(m5 + m0, 2)) * factor)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_roll_on_ground_filter(b, context, event, sp1, sp2):
    """GoalRollOnGround::Filter 0x004E63C0: contexts 0, 2, 3.  AmIOKToDoStuff (draws); sp1
    (pointer test) of adj-0 type 4 / 5 refused; context 0 needs event 0x3D; sp1 must be empty; the
    area's adj region 8 must have rects; sp1 = g_EmptySprite; sp2 empty -> g_EmptySprite, else
    only with event 0x3D (kept).  Context 0 / event 0x3D: prio 0x63 and bonus 3000; else prio 0x4B.
    w = ftol((bonus + MA(DV(100,100),0)) * (context 3 ? 2.0 : 1.0))."""
    if not _gate(b, 79):
        return None
    if context != 0 and context != 3 and context != 2:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:                      # the pointer test
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if context == 0 and event != 0x3D:
        return None
    if not is_empty(sp1):
        return None
    if b.area_adj_region_count(8) == 0:
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        if event != 0x3D:
            return None
    else:
        sp2 = EMPTY
    if context == 0 and event == 0x3D:
        prio, bonus = 0x63, 0xBB8
    else:
        prio, bonus = 0x4B, 0
    m0 = b.match_attitude(DataValue(100, 100), 0)
    factor = 2.0 if context == 3 else 1.0                     # double 0x0059C120
    w = ftol(float(bonus + m0) * factor)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_run_around_filter(b, context, event, sp1, sp2):
    """GoalRunAround::Filter 0x004E67B0: z = sp1 (pointer test) has adj 2 == 0x24.  Contexts 2 /
    3, or 0 with z.  AmIOKToDoStuff (draws).  z path (also when sp1 is adj-0 type 4 / 5, which
    refuses otherwise): GetTraitValue2(pet, 3) >= 50, sp1 = g_EmptySprite, a = 0x24, prio 0x63,
    sum = MA(DV(100,100),3), n = 1.  Else: DidGoalRecently(RunAround, 180) -> rand(): (rand() >> 2)
    % 100 < 95 refuses; sp1 must be empty; the area's adj region 4 must have rects; sp1 =
    g_EmptySprite; prio 0x4B.  sp2 must be empty -> g_EmptySprite.  sum += MA(DV(100,100),0),
    n += 1; w = ftol(sum / n * (context 3 ? 2.0 : 1.0))."""
    if not _gate(b, 80):
        return None
    z = (sp1 is not None or EMPTY is None) and b.get_adj_value_of(sp1, 2) == 0x24
    if context != 3 and context != 2:
        if context != 0 or not z:
            return None
    if not b.am_i_ok_to_do_stuff():
        return None
    a = -1
    t45 = False
    if sp1 is not None or EMPTY is None:                      # the pointer test
        t45 = b.get_adj_value_of(sp1, 0) == 4 or b.get_adj_value_of(sp1, 0) == 5
    if t45 and not z:
        return None
    if z:
        if b.get_trait_value2(b.sprite, 3) < 0x32:
            return None
        sp1 = EMPTY
        a = 0x24
        prio = 0x63
        total = b.match_attitude(DataValue(100, 100), 3)
        n = 1
    else:
        if b.did_goal_recently(80, 0xB4):                     # Goal+0x20, 180 s
            if (b.rand() >> 2) % 100 < 0x5F:
                return None
        if not is_empty(sp1):
            return None
        if b.area_adj_region_count(4) == 0:
            return None
        sp1 = EMPTY
        prio = 0x4B
        total, n = 0, 0
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    total += b.match_attitude(DataValue(100, 100), 0)
    n += 1
    factor = 2.0 if context == 3 else 1.0                     # double 0x0059C120
    w = ftol(float(c_div(total, n)) * factor)
    if w == 0:
        return None
    return w, prio, sp1, sp2, a, -1, -1


def goal_run_away_from_sprite_filter(b, context, event, sp1, sp2):
    """GoalRunAwayFromSprite::Filter 0x004E6ED0: context 0; event 0x22 or z (sp1, pointer test,
    with adj 2 == 0x24).  Not z: sp1 adj-0 type 4 / 5 refuses; big = sp1 adj 0x24 > 50; scared =
    trait 3 < 25; z and not scared: a cat is scared, a dog with trait 3 < 50 if (rand() >> 2) %
    100 < MapTraitToRange(3, 50, 0).  sp1 empty -> sp2 (which must not be empty).  Not z:
    IFeelOKAbout(sp1) (draws) and not big / scared / event 0x22 -> 0; att = MA(DV(0,100), sp1);
    IFeelOKAbout again (draws) false -> factor 2; prio 0x63 for events 4, 5, 6, 0x14, 0x15 else
    0x62; sum = MA(DV(0,50),3), n = 1.  z: d = pet draw-rect bottom - g_ShlGlobals+0x2B0; look =
    +0x3EA4 and (d > 300 or (rand() >> 2) % 100 < 30); the target sprite (+0x4AF0) moves to sp1's
    draw point and becomes sp1; not scared: look -> LookAtSprite1(sp1); 0.  Scared: prio 0x63,
    a = 1; event 0xE: bonus 10000, a cat PushCatLayeredAction(PickFrom2(0x5B1, 0x412), 1, 0), a dog
    MapAndPlayPetSound(0x18); event 0xD: d < 450 -> look -> LookAtSprite1, 0; a cat: bonus 10000,
    (rand() >> 2) % 100 < 50 -> the cat action; a dog: sum = MA(DV(0,50),3), n = 1; other events
    0.  sp2 = g_EmptySprite; w = ftol((att/3 + (n ? sum/n : 0) + bonus) * factor)."""
    if not _gate(b, 82):
        return None
    ev22 = event == 0x22
    z = (sp1 is not None or EMPTY is None) and b.get_adj_value_of(sp1, 2) == 0x24
    if context != 0:
        return None
    if not ev22 and not z:
        return None
    if sp1 is not None or EMPTY is None:                      # the pointer test
        if b.get_adj_value_of(sp1, 0) == 4 or b.get_adj_value_of(sp1, 0) == 5:
            if not z:
                return None
    big = (sp1 is not None or EMPTY is None) and b.get_adj_value_of(sp1, 0x24) > 0x32
    scared = b.get_trait_value2(b.sprite, 3) < 0x19
    if z:
        if scared or b.get_adj_value(1) == 0:
            scared = True
        elif b.get_trait_value2(b.sprite, 3) >= 0x32:
            scared = False
        else:
            p = b.map_trait_to_range(3, 0x32, 0)
            scared = (b.rand() >> 2) % 100 < p
    if is_empty(sp1):
        if is_empty(sp2):
            return None
        sp1 = sp2
    att, total, n, bonus, factor, a = 0, 0, 0, 0, 1.0, -1
    if not z:
        if b.i_feel_ok_about(sp1) and not big and not scared and not ev22:
            return None
        if sp1 is EMPTY:
            att = 0
        else:
            att = b.match_attitude_sprite(DataValue(0, 100), sp1)
        if not b.i_feel_ok_about(sp1):
            factor = 2.0
        prio = 0x63 if event in (0x14, 5, 6, 0x15, 4) else 0x62
        total = b.match_attitude(DataValue(0, 0x32), 3)
        n = 1
    else:
        d = b.get_draw_rect()[3] - b.shl_2b0()
        if d > 0x12C:
            look = b.f3EA4 != 0
        elif (b.rand() >> 2) % 100 >= 0x1E:
            look = False
        else:
            look = b.f3EA4 != 0
        x, y = b.get_draw_point_of(sp1)
        b.target_sprite_vslot38(x, y)
        sp1 = b.f4AF0
        if not scared:
            if look:
                b.look_at_sprite1(sp1)
            return None
        prio = 0x63
        a = 1

        def cat_action():
            if b.get_adj_value(1) == 0:
                b.push_cat_layered_action(b.pick_from2(0x5B1, 0x412), 1, 0)
            else:
                b.map_and_play_pet_sound(0x18)

        if event == 0xE:
            bonus = 0x2710
            cat_action()
        elif event == 0xD:
            if d < 0x1C2:
                if look:
                    b.look_at_sprite1(sp1)
                return None
            if b.get_adj_value(1) == 0:
                bonus = 0x2710
                if (b.rand() >> 2) % 100 < 0x32:
                    cat_action()
            else:
                total = b.match_attitude(DataValue(0, 0x32), 3)
                n = 1
        else:
            return None
    sp2 = EMPTY
    s = c_div(att, 3) + (c_div(total, n) if n else 0) + bonus
    w = ftol(float(s) * factor)
    if w == 0:
        return None
    return w, prio, sp1, sp2, a, -1, -1


# ------------------------------------------------------------------------------------------------
# Shared tails of the "go to a toy or to a point of an area region" Filters
# (SharpenClawsOnSprite, SniffSprite): the same inlined code, only the region / toy finder /
# percent / constants differ.

def _toy_or_region_point(b, toy, region, pct):
    """With a region of the current area that has rects: a toy found -> inline rand():
    (rand() >> 2) % 100 >= pct keeps the toy; else (no toy, or the draw < pct) i = (rand() >> 2)
    % count, (+0x4AF0)->vslot 0x38(&tmp, rect[i].left, rect[i].top) and sp1 = +0x4AF0 (the
    pet's point sprite).  No rects (or the toy kept): sp1 = the toy; no toy -> None (weight 0)."""
    rects = b.get_adj_region(region)
    if len(rects) > 0:
        if toy is None or ((b.rand() >> 2) % 100) < pct:
            i = (b.rand() >> 2) % len(rects)
            r = rects[i]
            b.target_sprite_vslot38(r[0], r[1])
            return b.f4AF0
    if toy is None:
        return None
    return toy


def _sp2_empty_or_cursor(b, sp2):
    """sp2 NULL / g_EmptySprite -> g_EmptySprite, k 1.0; sp2 the cursor -> g_EmptySprite, k 0.5;
    else None (weight 0).  Returns (sp2, k) or None."""
    if is_empty(sp2):
        return EMPTY, 1.0
    if sp2 is b.cursor_sprite:
        return EMPTY, 0.5
    return None


def _att_unless_point(b, sp1):
    """sp1 != +0x4AF0: IFeelOKAbout(sp1) (false -> None) and not IFeelFinickyAbout(sp1) (true ->
    None); att = 0 for g_EmptySprite else MatchAttitude(DataValue(100, 100), sp1).  sp1 the point
    sprite: att 0, neither test.  Returns att or None (weight 0)."""
    if sp1 is b.f4AF0:
        return 0
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:
        return 0
    return b.match_attitude_sprite(DataValue(100, 100), sp1)


def _sp1_not_type_4_5(b, sp1):
    """The inlined `sp1 pointer != NULL: adj 0 of sp1 is not 4 and not 5` test (g_EmptySprite
    passes the pointer test; its adj 0 is -1).  False = weight 0."""
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return False
        if b.get_adj_value_of(sp1, 0) == 5:
            return False
    return True


# ================================================================================================
# The Filters, in registry order

def goal_sharpen_claws_on_sprite_filter(b, context, event, sp1, sp2):
    """GoalSharpenClawsOnSprite::Filter 0x004E7A10: contexts 0 and 3; the pet's adj 1 == 0 (a
    cat); g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 not of adj-0 type 4/5; a cat or a dog.
    sp1 given: not in a strong container and its adj 8 >= 100.  sp1 empty: toy =
    FindSharpenableToy (PickFrom2: one draw always), then a point of area region 9 (inline draws
    < 40 / % count) or the toy; nothing -> 0.  sp1 != the point sprite (+0x4AF0): IFeelOKAbout /
    not IFeelFinickyAbout, att = MatchAttitude(DV(100,100), sp1).  sp2 empty -> k 1, the cursor
    -> k 0.5, both leave sp2 = g_EmptySprite; else 0.  prio: context 0, event not 0x14/5/6/0x15/4
    and sp1 not the point sprite -> 0x19, else sp2 == cursor ? 0x62 : 0x4B (sp2 was just set to
    g_EmptySprite: 0x4B).  w = ftol((MatchAttitude(DV(100,100), 9) / 3 + att / 3 + 50) * k)."""
    if not _gate(b, 84):
        return None
    if context != 0 and context != 3:
        return None
    if b.get_adj_value(1) != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not _sp1_not_type_4_5(b, sp1):
        return None
    if not b.get_is_catz() and not b.get_is_dogz():
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 8) < 0x64:
            return None
    else:
        toy = b.find_sharpenable_toy()
        sp1 = _toy_or_region_point(b, toy, 9, 0x28)
        if sp1 is None:
            return None
    att = _att_unless_point(b, sp1)
    if att is None:
        return None
    r = _sp2_empty_or_cursor(b, sp2)
    if r is None:
        return None
    sp2, k = r
    if context == 0 and event not in (0x14, 5, 6, 0x15, 4) and sp1 is not b.f4AF0:
        prio = 0x19
    else:
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    m = b.match_attitude(DataValue(100, 100), 9)
    w = ftol(float(c_div(m, 3) + c_div(att, 3) + 0x32) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_sink_drink_filter(b, context, event, sp1, sp2):
    """GoalSinkDrink::Filter 0x004E8250: contexts 0 and 3; not the screen saver (g_ShlGlobals
    +0x2B); g_ShlGlobals+0x30; AmIOKToDoStuff (draws); a cat (vslot 0x14); event 0x11; sp1's
    name "Sink" (read before the NULL test), non-empty; IFeelOKAbout(sp1), not
    IFeelFinickyAbout(sp1); context 3: sp1->GetActive; att = MatchAttitude(DV(100,100), sp1);
    sp2 must be NULL / g_EmptySprite (-> g_EmptySprite).  One rand(): prio = 0x62 + ((rand() >> 2)
    % 100 >= 20); a = 0; w = MatchAttitude(DV(100,75), 15) + MatchAttitude(DV(100,50), 5) / 3 +
    att / 3."""
    if not _gate(b, 86):
        return None
    if context != 3 and context != 0:
        return None
    if b.shl is not None and b.shl.b2B:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not b.get_is_catz():
        return None
    if event != 0x11:
        return None
    if b.get_name_of(sp1) != 'Sink':
        return None
    if is_empty(sp1):
        return None
    if b.get_name_of(sp1) != 'Sink':
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if context == 3 and not b.get_active_of(sp1):
        return None
    att = 0 if sp1 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    prio = 0x62 + int(((b.rand() >> 2) % 100) >= 0x14)
    m15 = b.match_attitude(DataValue(100, 0x4B), 0xF)
    m5 = b.match_attitude(DataValue(100, 0x32), 5)
    w = m15 + c_div(m5, 3) + c_div(att, 3)
    if w == 0:
        return None
    return w, prio, sp1, sp2, 0, -1, -1


def goal_sleep_filter(b, context, event, sp1, sp2):
    """GoalSleep::Filter 0x004E8840: contexts 0 and 1; g_ShlGlobals+0x30; sp1 not of adj-0 type
    4/5.  Carrying a dependent (+0x4904 != -1): sp1 = that pet (g_PetSpriteList scan, NULL if
    gone), att 0; else sp1 empty -> g_EmptySprite, att 0; else not in a strong container,
    IFeelOKAbout, not IFeelFinickyAbout, att = MatchAttitude(DV(100,100), sp1).  sp2 must be
    NULL / g_EmptySprite (-> g_EmptySprite).  bio0 = GetPetBiorhythm2(0): < 10: prio 0x63, a 1,
    w = (att/3 + 25) * 10; < 30: prio 0x4B, a 0, w = att/3 + 25; else sp1 must not be
    g_EmptySprite, its adj 8 and adj 0x17 >= 75, bio0 < 75, one rand(): (rand() >> 2) % 100 <
    MapTraitToRange(0, 100, 25); prio = 0x19 (context 0, event not 0x14/5/6/0x15/4) or 0x4B,
    a = bio0 < 40, w = att/3 + MatchAttitude(DV(0,100), 0)."""
    if not _gate(b, 87):
        return None
    if context != 0 and context != 1:
        return None
    if b.shl_30() == 0:
        return None
    if not _sp1_not_type_4_5(b, sp1):
        return None
    att = 0
    if b.f4904 != -1:
        sp1 = b.find_pet_by_dependent_id(b.f4904)
    elif is_empty(sp1):
        sp1 = EMPTY
    else:
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if not b.i_feel_ok_about(sp1):
            return None
        if b.i_feel_finicky_about(sp1):
            return None
        att = 0 if sp1 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    bio0 = b.get_pet_biorhythm2(0)
    if bio0 < 0xA:
        base, k, prio, a, m = 0x19, 10.0, 0x63, 1, 0
    elif bio0 < 0x1E:
        base, k, prio, a, m = 0x19, 1.0, 0x4B, 0, 0
    else:
        # the g_EmptySprite test only (a NULL sp1, a dependent gone, would crash the original)
        if is_empty(sp1):
            return None
        if b.get_adj_value_of(sp1, 8) < 0x4B:
            return None
        if b.get_adj_value_of(sp1, 0x17) < 0x4B:
            return None
        if bio0 >= 0x4B:
            return None
        t = b.map_trait_to_range(0, 0x64, 0x19)
        if ((b.rand() >> 2) % 100) >= t:
            return None
        m = b.match_attitude(DataValue(0, 0x64), 0)
        if context == 0 and event not in (0x14, 5, 6, 0x15, 4):
            prio = 0x19
        else:
            prio = 0x4B
        a = int(bio0 < 0x28)
        base, k = 0, 1.0
    w = ftol(float(c_div(att, 3) + m + base) * k)
    if w == 0:
        return None
    if b.f4904 != -1:
        sp1 = GM.null_if_none(sp1)                            # NULL (not g_EmptySprite) when that pet is not out
    return w, prio, sp1, sp2, a, -1, -1


def goal_sniff_sprite_filter(b, context, event, sp1, sp2):
    """GoalSniffSprite::Filter 0x004E9C90: context 3; the pet's adj 1 == 1 (a dog);
    g_ShlGlobals+0x30; AmIOKToDoStuff (draws); sp1 not of adj-0 type 4/5 and empty (a given sp1
    -> 0).  toy = FindSniffableToy (draws only with a toy and the shelf), then a point of area
    region 5 (inline draws < 65 / % count) or the toy; nothing -> 0.  sp1 != the point sprite:
    IFeelOKAbout / not IFeelFinickyAbout, att = MatchAttitude(DV(100,100), sp1).  sp2 empty ->
    k 1, the cursor -> k 0.5 (sp2 = g_EmptySprite); else 0.  prio = sp2 == cursor ? 0x62 : 0x4B
    (0x4B).  w = ftol((att / 3 + 75) * k)."""
    if not _gate(b, 91):
        return None
    if context != 3:
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not _sp1_not_type_4_5(b, sp1):
        return None
    if not is_empty(sp1):
        return None
    toy = b.find_sniffable_toy()
    sp1 = _toy_or_region_point(b, toy, 5, 0x41)
    if sp1 is None:
        return None
    att = _att_unless_point(b, sp1)
    if att is None:
        return None
    r = _sp2_empty_or_cursor(b, sp2)
    if r is None:
        return None
    sp2, k = r
    prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    w = ftol(float(c_div(att, 3) + 0x4B) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_snub_sprite_filter(b, context, event, sp1, sp2):
    """GoalSnubSprite::Filter 0x004EA220: contexts 0 and 2; g_ShlGlobals+0x30; AmIOKToDoStuff
    (draws); sp1 not of adj-0 type 4/5.  sp1 given: in a strong container it must be GetRooted;
    sp1 empty: sp2 given -> sp1 = sp2; sp2 empty too -> context 2 only, sp1 = g_CursorSprite.
    IFeelOKAbout(sp1) (draws when the relationship +0 < 50) and IFeelFinickyAbout(sp1) must both
    hold; sp2 = g_EmptySprite.  prio 0x19 (context 0, event not 0x14/5/6/0x15/4) else 0x62.
    w = MatchAttitude(DV(100,50), 9) + (MatchAttitude(DV(100,50), 2) + MatchAttitude(DV(0,50), 7)
    + MatchAttitude(DV(0,50), 6)) / 9."""
    if not _gate(b, 92):
        return None
    if context != 0 and context != 2:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not _sp1_not_type_4_5(b, sp1):
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            if not b.get_rooted_of(sp1):
                return None
    elif not is_empty(sp2):
        # `sp2 == sp1` (NULL / g_EmptySprite) cannot hold here: sp1 = sp2
        sp1 = sp2
    else:
        if context != 2:
            return None
        sp1 = b.cursor_sprite
    if not b.i_feel_ok_about(sp1):
        return None
    if not b.i_feel_finicky_about(sp1):
        return None
    sp2 = EMPTY
    if context == 0 and event not in (0x14, 5, 6, 0x15, 4):
        prio = 0x19
    else:
        prio = 0x62
    m9 = b.match_attitude(DataValue(100, 0x32), 9)
    m2 = b.match_attitude(DataValue(100, 0x32), 2)
    m7 = b.match_attitude(DataValue(0, 0x32), 7)
    m6 = b.match_attitude(DataValue(0, 0x32), 6)
    w = c_div(m2 + m7 + m6, 9) + m9
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_spray_sprite_filter(b, context, event, sp1, sp2):
    """GoalSpraySprite::Filter 0x004EA840: context 0; g_ShlGlobals+0x30; AmIOKToDoStuff (draws);
    sp1 not of adj-0 type 4/5; sp2 a pet (vslot 0x270) not AlreadyInvolvedWith(sp2, event, 0).
    ev2 = -1; events 0x18..0x25: sp2's active goal must be this goal (then ev2 = event); else the
    event must be -1 or 0x13.  sp1 empty: Area_CollectHosts(area, AdjMatch[(2, 0, 0x1B)], 2, 0),
    none -> 0, else sp1 = list[(rand() >> 2) % n].  sp1 not in a strong container, its adj 2 ==
    0x1B, adj 8 != 100; MatchRelationships(sp2, RR(0,0,0,0,0), event != ev2).  Event 0x13: inline
    (rand() >> 2) % 100 < ChanceOfInteractingWithNearbyPet, a = 1, x10; event == ev2: a = 0, x10.
    prio 0x62; w = ftol(MatchAttitude(DV(100,100), 10) * k)."""
    if not _gate(b, 94):
        return None
    if context != 0:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if not _sp1_not_type_4_5(b, sp1):
        return None
    if not b.is_this_a_pet(sp2):
        return None
    if b.already_involved_with(sp2, event, 0):
        return None
    ev2 = -1
    if 0x18 <= event <= 0x25:
        gid = b.active_goal_id_of(sp2)
        reg = b.gm.registry
        if gid < 0 or gid >= reg.goal_count():
            return None
        g = reg.goal(gid)
        if g is None or g.index != 94:
            return None
        ev2 = event
    elif event != -1 and event != 0x13:
        return None
    if is_empty(sp1):
        hosts = b.area_collect_hosts(_adj_match((2, 0, 0x1B)), 2, 0)
        if len(hosts) == 0:
            return None
        sp1 = hosts[(b.rand() >> 2) % len(hosts)]
    if b.is_sprite_in_strong_container1(sp1):
        return None
    if b.get_adj_value_of(sp1, 2) != 0x1B:
        return None
    if b.get_adj_value_of(sp1, 8) == 0x64:
        return None
    if not b.match_relationships(sp2, RelationshipRange(0, 0, 0, 0, 0), event != ev2):
        return None
    k, a = 1.0, -1
    if event == 0x13:
        t = b.chance_of_interacting_with_nearby_pet()
        if ((b.rand() >> 2) % 100) >= t:
            return None
        k, a = 10.0, 1
    elif event == ev2:
        k, a = 10.0, 0
    m = b.match_attitude(DataValue(100, 100), 10)
    w = ftol(float(m) * k)
    if w == 0:
        return None
    return w, 0x62, sp1, sp2, a, -1, -1


def goal_stalk_attack_sprite_filter(b, context, event, sp1, sp2):
    """GoalStalkAttackSprite::Filter 0x004EB1D0: contexts 0, 2, 3; AmIOKToDoStuff (draws); the
    pet's adj 1 == 0 (a cat); sp1 not of adj-0 type 4/5 (no g_ShlGlobals+0x30 test).  sp1 given:
    not in a strong container, adj 8 != 100; adj 0x24 > 90 -> k 10; else GetSpriteSpeed1(sp1) > 0
    or held by the cursor -> k 2; else adj 0x24 > 50 -> k 1.5.  sp1 empty: sp1 =
    FindAttackableToy (draws: FindPlayToy's percentChance(50) at least), none -> 0.
    IFeelOKAbout / not IFeelFinickyAbout(sp1); att = MatchAttitude(DV(100,100), sp1).  sp2 empty
    -> g_EmptySprite; the cursor -> g_EmptySprite, k x0.75 (double 0x0059A850); else 0.  prio:
    sp1's adj 0x24 > 90 and not the screen saver -> 0x63; context 0, event not 0x14/5/6/0x15/4 ->
    0x19; else sp2 == cursor ? 0x62 : 0x4B (0x4B).  w = ftol((att / 3 + (MatchAttitude(DV(0,150),
    1) + MatchAttitude(DV(100,150), 0)) / 2) * k)."""
    if not _gate(b, 97):
        return None
    if context not in (0, 2, 3):
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.get_adj_value(1) != 0:
        return None
    if not _sp1_not_type_4_5(b, sp1):
        return None
    k = 1.0
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
        if b.get_adj_value_of(sp1, 0x24) > 0x5A:
            k = 10.0
        elif b.get_sprite_speed1(sp1) > 0 or b.is_sprite_being_held_by_cursor1(sp1):
            k = 2.0
        elif b.get_adj_value_of(sp1, 0x24) > 0x32:
            k = 1.5
    else:
        sp1 = b.find_attackable_toy()
        if sp1 is None:
            return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    att = 0 if sp1 is EMPTY else b.match_attitude_sprite(DataValue(100, 100), sp1)
    if is_empty(sp2):
        sp2 = EMPTY
    elif sp2 is b.cursor_sprite:
        sp2 = EMPTY
        k = k * 0.75
    else:
        return None
    if b.get_adj_value_of(sp1, 0x24) > 0x5A and not (b.shl is not None and b.shl.b2B):
        prio = 0x63
    elif context == 0 and event not in (0x14, 5, 6, 0x15, 4):
        prio = 0x19
    else:
        prio = 0x62 if sp2 is b.cursor_sprite else 0x4B
    m1 = b.match_attitude(DataValue(0, 0x96), 1)
    m0 = b.match_attitude(DataValue(100, 0x96), 0)
    w = ftol(float(c_div(att, 3) + c_div(m1 + m0, 2)) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def _w32(x):
    x &= 0xFFFFFFFF
    return x - (1 << 32) if x & 0x80000000 else x


# ================================================================================================

def goal_steal_toy_filter(b, context, event, sp1, sp2):
    """GoalStealToy::Filter 0x004EB8D0: context 0, event 0x13 / 0x15 / 0x21, the pet a dog (adj 1),
    g_ShlGlobals+0x30; sp1 not of adj-0 type 4/5; sp2 a dog (IsThisAPet + vslot 0x18) whose held
    sprite (GetWhatThisSpriteIsHolding1(sp2)) becomes sp1 (NULL -> 0); sp2's active goal 0xF, or
    0x68 with event 0x21; adult = AmIAnAdultToYou both ways; MatchRelationshipRangeCheck(rr
    (0,0,1,0, mode 0), adult); a non-adult pair needs MatchRelationships(sp2, rr, 1).  prio 0x62;
    event 0x21: weight 10000; else ftol(MatchAttitude(DataValue(100, 50), 4) * (trait 4 > 50 ? 10 :
    1)).  No draws of its own (the lone pet stops at sp2)."""
    if not _gate(b, 98):
        return None
    if context != 0:
        return None
    if event not in (0x13, 0x15, 0x21):
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl_30() == 0:
        return None
    if sp1 is not None or EMPTY is None:                    # the pointer test (+0xC != NULL)
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not b.is_this_a_pet(sp2):
        return None
    if not b.get_is_dogz_of(sp2):
        return None
    held = b.get_what_this_sprite_is_holding1(sp2)
    if held is None:                                        # NULL (the smart pointer's +0xC)
        return None
    sp1 = held
    gid = b.active_goal_id_of(sp2)
    if gid == 0xF:
        pass
    elif gid == 0x68 and event == 0x21:
        pass
    else:
        return None
    rr = RelationshipRange(0, 0, 1, 0, 0)
    adult = b.am_i_an_adult_to_you(sp2) or b.am_i_an_adult_to_you_of(sp2, b.sprite)
    if not b.match_relationship_range_check(rr, adult):
        return None
    if not adult:
        if not b.match_relationships(sp2, rr, True):
            return None
    prio = 0x62
    k = 1.0
    if event == 0x21:
        s = 0x2710
    else:
        m = b.match_attitude(DataValue(100, 0x32), 4)
        if b.get_trait_value2(b.sprite, 4) > 0x32:
            k = 10.0
        s = m + 0
    w = ftol(float(s) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_suckle_sprite_filter(b, context, event, sp1, sp2):
    """GoalSuckleSprite::Filter 0x004EC740: context 0, g_ShlGlobals b2B clear and +0x30 set; sp1
    not of adj-0 type 4/5; event 0x14; sp1 non-empty, not in a strong container, adj 2 == 0x12,
    IFeelOKAbout(sp1); m1 = MatchAttitude(DataValue(100, 100), sp1); sp2 the cursor,
    IFeelOKAbout(cursor), not IFeelFinickyAbout(cursor) (may draw); m2 the same for sp2; prio
    0x62; young (bio 8 <= GetAdultAge 30), IFeelFinickyAbout(sp1) (may draw), shy (traits 0 and 2
    <= 30 and trait 1 >= 70, short-circuit), HasState(GetSpriteAttitude(7), 4): young / shy /
    state -> weight 500 + m2/3 + m1/3; else finicky -> 0; else (MatchAttitude(DV(0,25), 0) +
    MatchAttitude(DV(0,25), 2) + MatchAttitude(DV(100,25), 1)) / 3 + m2/3 + m1/3.  Outputs:
    prio only.  The lone pet stops at the event test (no draws)."""
    if not _gate(b, 99):
        return None
    if context != 0:
        return None
    if b.shl is not None and b.shl.b2B:
        return None
    if b.shl_30() == 0:
        return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if event != 0x14:
        return None
    if is_empty(sp1):
        return None
    if b.is_sprite_in_strong_container1(sp1):
        return None
    if b.get_adj_value_of(sp1, 2) != 0x12:
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if sp1 is EMPTY:                                        # vs a local copy of g_EmptySprite
        m1 = 0
    else:
        m1 = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if is_empty(sp2):
        return None
    if sp2 is not b.cursor_sprite:
        return None
    if not b.i_feel_ok_about(sp2):
        return None
    if b.i_feel_finicky_about(sp2):
        return None
    if sp2 is EMPTY:
        m2 = 0
    else:
        m2 = b.match_attitude_sprite(DataValue(100, 100), sp2)
    prio = 0x62
    young = b.get_pet_biorhythm2_of(b.sprite, 8) <= b.get_adult_age()
    finicky = b.i_feel_finicky_about(sp1)
    shy = (b.get_trait_value2(b.sprite, 0) <= 0x1E and b.get_trait_value2(b.sprite, 2) <= 0x1E
           and b.get_trait_value2(b.sprite, 1) >= 0x46)
    state = b.has_state(b.get_sprite_attitude(7), 4)
    if young or shy or state:
        base, s3 = 0x1F4, 0
    else:
        if finicky:
            return None
        s = b.match_attitude(DataValue(0, 0x19), 0)
        s += b.match_attitude(DataValue(0, 0x19), 2)
        s += b.match_attitude(DataValue(100, 0x19), 1)
        base, s3 = 0, c_div(s, 3)
    w = _w32(s3 + c_div(m2, 3) + c_div(m1, 3) + base)
    if w == 0:
        return None
    return w, prio


def goal_sun_yourself_filter(b, context, event, sp1, sp2):
    """GoalSunYourself::Filter 0x004EBEC0: contexts 2 / 3; AmIOKToDoStuff (draws); sp1 not of adj-0
    type 4/5 and empty; the area's EAreaAdj region 7 (sunny spots) has rects; sp1 = sp2 =
    g_EmptySprite (sp2 must be empty); prio 0x62; weight ftol(MatchAttitude(DataValue(0, 100), 0)
    * (context 3 ? 3.0 : 1.0)).  Lone pet: AmIOKToDoStuff's draw in contexts 2/3, then 0 (no
    region 7)."""
    if not _gate(b, 100):
        return None
    if context != 3 and context != 2:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not is_empty(sp1):
        return None
    if b.area_adj_region_count(7) == 0:
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    prio = 0x62
    m = b.match_attitude(DataValue(0, 100), 0)
    k = 3.0 if context == 3 else 1.0                        # double 0x0059C110
    w = ftol(float(m) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_switch_sprite_filter(b, context, event, sp1, sp2):
    """GoalSwitchSprite::Filter 0x004EC240: context 2, the pet a dog (adj 1), g_ShlGlobals b2B clear
    and +0x274 set; AmIOKToDoStuff (draws); trait 10 >= 95; sp1 empty -> g_EmptySprite; the toy
    list: GetAllToys(around NULL), when it found any a draw (rand() >> 2) % 100 < 50 goes on to the
    shelf, else keeps it; shelf (IsShelfHere0): GetAllToys(around g_Case_ptr);
    RemoveSpritesWeDontKnowAbout must leave some; sp1 = the first toy with relationship +0 < 40;
    sp2 empty -> g_EmptySprite; prio 0x62; weight MatchAttitude(DataValue(100, 100), 10).  Lone
    pet: context 2 only, AmIOKToDoStuff's draw, then the trait test fails (trait 10 = 50)."""
    if not _gate(b, 101):
        return None
    if context != 2:
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl is not None and b.shl.b2B:
        return None
    if not b.shl.f274:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if b.get_trait_value2(b.sprite, 10) < 0x5F:
        return None
    if not is_empty(sp1):
        return None
    sp1 = EMPTY
    toys = b.get_all_toys(None)
    if len(toys) == 0 or ((b.rand() >> 2) % 100) < 0x32:
        if b.is_shelf_here():
            toys = b.get_all_toys('case')                   # g_Case_ptr 0x00643E2C
    b.toys = toys                                           # the pet's list +0x48E4
    toys = b.remove_sprites_we_dont_know_about(toys)
    b.toys = toys
    if len(toys) == 0:
        return None
    for t in toys:
        if sp1 is not EMPTY:
            break
        if b.get_sprite_relationship(t).f0 < 0x28 and t is not sp1:
            sp1 = t
    if sp1 is EMPTY:
        return None
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    prio = 0x62
    w = b.match_attitude(DataValue(100, 100), 10)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_toss_sprite_with_pet_filter(b, context, event, sp1, sp2):
    """GoalTossSpriteWithPet::Filter 0x004ECE50: context 0, the pet a dog (adj 1), g_ShlGlobals
    +0x30; AmIOKToDoStuff (draws); sp1 not of adj-0 type 4/5; sp2 a pet not already involved;
    ev2 as MCIFilter (events 0x18..0x25: sp2's active goal must be this goal; else the event must
    be -1 or 0x13); sp1 non-empty: not in a strong container, not the cursor, adj 8 < 50, not a
    pet, adj 0x19 > 50 and adj 0x1A > 50 -> k 1.5; sp1 empty: sp1 = FindTossToy() (NULL -> 0);
    MatchRelationships(sp2, rr (1,0,2,0, mode 0), event != ev2); m = MatchAttitude(DV(100, 100),
    sp2); event 0x13: rand() draw (rand() >> 2) % 100 < ChanceOfInteractingWithNearbyPet else 0,
    k x10, a = 1; event == ev2: k x10, a = 0; prio 0x62; weight ftol((m / 3 +
    MatchAttitude(DV(100, 50), 5)) * k).  Lone pet: context 0, AmIOKToDoStuff's draws, then 0."""
    if not _gate(b, 102):
        return None
    if context != 0:
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not b.is_this_a_pet(sp2):
        return None
    if b.already_involved_with(sp2, event, 0):
        return None
    ev2 = -1
    if 0x18 <= event <= 0x25:
        gid = b.active_goal_id_of(sp2)
        reg = b.gm.registry
        if gid < 0 or gid >= reg.goal_count():
            return None
        g = reg.goal(gid)
        if g is None or g.index != 102:                     # Goal+0x20 of both
            return None
        ev2 = event
    elif event != -1 and event != 0x13:
        return None
    k = 1.0
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if sp1 is b.cursor_sprite:
            return None
        if b.get_adj_value_of(sp1, 8) >= 0x32:
            return None
        if b.is_this_a_pet(sp1):
            return None
        if b.get_adj_value_of(sp1, 0x19) > 0x32 and b.get_adj_value_of(sp1, 0x1A) > 0x32:
            k = 1.5
    else:
        sp1 = b.find_toss_toy()
        if sp1 is None:                                     # NULL test
            return None
    if not b.match_relationships(sp2, RelationshipRange(1, 0, 2, 0, 0), event != ev2):
        return None
    if sp2 is EMPTY:
        m = 0
    else:
        m = b.match_attitude_sprite(DataValue(100, 100), sp2)
    a = -1
    if event == 0x13:
        c = b.chance_of_interacting_with_nearby_pet()
        if ((b.rand() >> 2) % 100) >= c:
            return None
        k *= 10.0                                           # double 0x00599198
        a = 1
    elif event == ev2:
        k *= 10.0
        a = 0
    prio = 0x62
    m2 = b.match_attitude(DataValue(100, 0x32), 5)
    w = ftol(float(c_div(m, 3) + m2) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, a, -1, -1


def goal_tug_on_sprite_filter(b, context, event, sp1, sp2):
    """GoalTugOnSprite::Filter 0x004ED940: context 0, the pet a dog (adj 1), g_ShlGlobals+0x30;
    AmIOKToDoStuff (draws); sp1 not of adj-0 type 4/5.  Event 0x13: sp2 a dog (IsThisAPet +
    vslot 0x18); a rand() draw (rand() >> 2) % 100 < ChanceOfInteractingWithNearbyPet; not
    AlreadyInvolvedWith(sp2, 0x13, 0); sp1 empty, sp1 = FindTugToy() (NULL -> 0); adult both ways;
    MatchRelationshipRangeCheck(rr (1,0,2,0, mode 0), adult); a non-adult pair needs
    MatchRelationships(sp2, rr, 1); A = MatchAttitude(DV(100,100), 1) + (.., 0), divided by 2.
    Event 0x14: sp1 non-empty, not in a strong container, adj 2 == 0x23; sp2 the cursor; bonus
    500; B = MatchAttitude(DV(100,50), 0) + (.., 1), divided by 3*2.  Then IFeelOKAbout(sp1), not
    IFeelFinickyAbout(sp1), m1 = MatchAttitude(DV(100,100), sp1), IFeelOKAbout(sp2), not
    IFeelFinickyAbout(sp2), m2 likewise; prio 0x62; weight m1/3 + B/(3*d2) + m2/3 + A/d1 + bonus.
    Lone pet: context 0, AmIOKToDoStuff's draws, then 0 (sp2 not a pet / not the cursor)."""
    if not _gate(b, 104):
        return None
    if context != 0:
        return None
    if b.get_adj_value(1) != 1:
        return None
    if b.shl_30() == 0:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    A = d1 = B = d2 = bonus = 0                             # [esp+0x40] [0x18] [0x3C] [0x48] [0x4C]
    if event == 0x13:
        if not b.is_this_a_pet(sp2):
            return None
        if not b.get_is_dogz_of(sp2):
            return None
        c = b.chance_of_interacting_with_nearby_pet()
        if ((b.rand() >> 2) % 100) >= c:
            return None
        if b.already_involved_with(sp2, 0x13, 0):
            return None
        if not is_empty(sp1):
            return None
        sp1 = b.find_tug_toy()
        if sp1 is None:                                     # NULL test
            return None
        rr = RelationshipRange(1, 0, 2, 0, 0)
        adult = b.am_i_an_adult_to_you(sp2) or b.am_i_an_adult_to_you_of(sp2, b.sprite)
        if not b.match_relationship_range_check(rr, adult):
            return None
        if not adult:
            if not b.match_relationships(sp2, rr, True):
                return None
        A = b.match_attitude(DataValue(100, 100), 1)
        A += b.match_attitude(DataValue(100, 100), 0)
        d1 = 2                                              # (its low byte held `adult` before)
    elif event == 0x14:
        if is_empty(sp1):
            return None
        if b.is_sprite_in_strong_container1(sp1):
            return None
        if b.get_adj_value_of(sp1, 2) != 0x23:
            return None
        if sp2 is not b.cursor_sprite:
            return None
        bonus = 0x1F4
        B = b.match_attitude(DataValue(100, 0x32), 0)
        B += b.match_attitude(DataValue(100, 0x32), 1)
        d2 = 2
    else:
        return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:                                        # vs a local copy of g_EmptySprite
        m1 = 0
    else:
        m1 = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not b.i_feel_ok_about(sp2):
        return None
    if b.i_feel_finicky_about(sp2):
        return None
    if sp2 is EMPTY:
        m2 = 0
    else:
        m2 = b.match_attitude_sprite(DataValue(100, 100), sp2)
    prio = 0x62
    qa = c_div(A, d1) if d1 else 0
    qb = c_div(B, d2 * 3) if d2 else 0
    w = _w32(c_div(m1, 3) + qb + c_div(m2, 3) + qa + bonus)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_watch_clouds_filter(b, context, event, sp1, sp2):
    """GoalWatchClouds::Filter 0x004EE530: contexts 2 / 3; AmIOKToDoStuff (draws); sp1 not of adj-0
    type 4/5 and empty; the area's EAreaAdj region 6 (the sky strip) has rects; sp1 = sp2 =
    g_EmptySprite (sp2 must be empty); prio 0x62; weight ftol((MatchAttitude(DV(100, 75), 10) / 3
    + MatchAttitude(DV(0, 150), 0)) * (context 3 ? 3.0 : 1.0)).  Lone pet: AmIOKToDoStuff's draws
    in contexts 2/3, then 0 (no region 6 in the PORT area)."""
    if not _gate(b, 106):
        return None
    if context != 3 and context != 2:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    if not is_empty(sp1):
        return None
    if b.area_adj_region_count(6) == 0:
        return None
    sp1 = EMPTY
    if not is_empty(sp2):
        return None
    sp2 = EMPTY
    prio = 0x62
    m = b.match_attitude(DataValue(0, 0x96), 0)
    k = 3.0 if context == 3 else 1.0
    m2 = b.match_attitude(DataValue(100, 0x4B), 10)
    w = ftol(float(c_div(m2, 3) + m) * k)
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


def goal_watch_object_filter(b, context, event, sp1, sp2):
    """GoalWatchObject::Filter 0x004EE910: NO gate (only the dynamic_cast: no +0x4904 / newborn /
    infant test); contexts 0 / 3; AmIOKToDoStuff (draws); sp1 not of adj-0 type 4/5; the pet's
    GoalManager has no current goal (GetCurrentGoalOf(active token's id, NULL, NULL, 0) == NULL);
    event 0x13 / 0x15.  sp1 non-empty: in a strong container only if rooted (vslot 0x264), adj
    0x1C >= 50, adj 8 != 100.  sp1 empty: Area_CollectHosts(g_Area, AdjMatch adj 2 == 0x15); none
    -> 0; else a draw picks sp1 = list[(rand() >> 2) % n]; NULL -> 0; it must be above the
    horizon (vslot 0x368).  Then sp1 rooted and DidGoalRecently(107, 180): a draw, (rand() >> 2) %
    100 < 95 -> 0; IFeelOKAbout(sp1), not IFeelFinickyAbout(sp1); m1 = MatchAttitude(DV(100,100),
    sp1); sp2 empty or the cursor, then sp2 = g_EmptySprite; prio 0x4B; weight
    MatchAttitude(DV(100, 75), 7) / 3 + adj 0x1C of sp1 + Center(GetSpriteAttitude(0x1C)) + m1/3.
    Lone pet: contexts 0 / 3, AmIOKToDoStuff's draws, then 0 (a current goal, or no hosts)."""
    if context != 0 and context != 3:
        return None
    if not b.am_i_ok_to_do_stuff():
        return None
    if sp1 is not None or EMPTY is None:
        if b.get_adj_value_of(sp1, 0) == 4:
            return None
        if b.get_adj_value_of(sp1, 0) == 5:
            return None
    gid = b.gm.active_goal_token().goal
    if b.gm.get_current_goal_of(gid, None, None, 0) is not None:
        return None
    if event != 0x13 and event != 0x15:
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_strong_container1(sp1):
            if not b.get_rooted_of(sp1):
                return None
        if b.get_adj_value_of(sp1, 0x1C) < 0x32:
            return None
        if b.get_adj_value_of(sp1, 8) == 0x64:
            return None
    else:
        hosts = b.area_collect_hosts(_adj_match((2, 0, 0x15)), 0, 0)
        if len(hosts) == 0:
            return None
        sp1 = hosts[(b.rand() >> 2) % len(hosts)]
        if sp1 is None:                                     # NULL test
            return None
        if not b.is_sprite_above_horizon1(sp1):
            return None
    if b.get_rooted_of(sp1):
        if b.did_goal_recently(107, 0xB4):                  # Goal+0x20
            if ((b.rand() >> 2) % 100) < 0x5F:
                return None
    if not b.i_feel_ok_about(sp1):
        return None
    if b.i_feel_finicky_about(sp1):
        return None
    if sp1 is EMPTY:                                        # vs a local copy of g_EmptySprite
        m1 = 0
    else:
        m1 = b.match_attitude_sprite(DataValue(100, 100), sp1)
    if not (is_empty(sp2) or sp2 is b.cursor_sprite):
        return None
    sp2 = EMPTY
    prio = 0x4B
    sa = b.get_sprite_attitude(0x1C)                        # DataValue::Update, then +4 / +0x14
    s = b.get_adj_value_of(sp1, 0x1C) + sa.offset + sa.value
    m3 = b.match_attitude(DataValue(100, 0x4B), 7)
    w = _w32(c_div(m3, 3) + s + c_div(m1, 3))
    if w == 0:
        return None
    return w, prio, sp1, sp2, -1, -1, -1


# ================================================================================================
# The registry

def _collect():
    """{goal id: Filter} for every transcribed Filter (GoalIdle's is petbrain.goal_idle_filter)."""
    import petbrain as PB
    out = {}
    g = globals()
    for i, name in enumerate(PB.GOAL_NAMES):
        fn = g.get('goal_%s_filter' % _snake(name))
        if fn is not None:
            out[i] = fn
    out[PB.GOAL_IDLE] = PB.goal_idle_filter
    return dict(sorted(out.items()))


GOAL_FILTERS = _collect()


# ================================================================================================
# self-test

class _FakeBrain(FilterMixin):
    """A lone adult pet in a playscene (the fields petbrain.Brain has, at its PORT values)."""
    def get_favorite_sprite(self, kind): return None         # it knows no toy

    def __init__(self, dog=False, shl_30=None):
        self.rng = GM.MsvcRand(1)
        self.sprite = 'pet'
        self.cursor_sprite = 'cursor'
        self.user_grab_sprite = None
        self.newborn = False
        self.infant = False
        self.adult = True
        self.adj_species = 1 if dog else 0
        self.f4904 = -1
        self.f3E20 = 0
        self.f3E08 = 0
        self.f3EF8 = 0
        self.f4B9A = 0
        self.shl = GM.ShlStub()
        self.shl.f274 = 2          # Area::GetShlMode 0x00527090: 2 in a playscene (as petbrain._Shl)
        self.petzinfo = GM.PetzInfoStub()
        # +0x4AF0: the pet's point sprite (a real sprite in the original, which 84 / 91 move to a
        # region point and compare sp1 with; petbrain.Brain still has None there: see the notes).
        self.f4AF0 = 'point'
        if shl_30 is not None:
            self.PORT_SHL_30 = shl_30
        import petbrain as PB
        reg = GM.Registry([GM.GoalEntry(i, n, GM.GOAL_BYTES[i]) for i, n in enumerate(PB.GOAL_NAMES)], [])
        self.gm = GM.GoalManager(reg, clock=lambda: 1000000)
        self.gm.init_goal_manager(self)


def _run(dog, shl_30, verbose):
    """Every Filter in registry order on one shared rand stream (as SearchGoals runs them), for
    contexts 1, 2, 3 (event -1, empty sprites).  -> {context: [(id, result, draws)]}."""
    import petbrain as PB
    out = {}
    for ctx in (1, 2, 3):
        b = _FakeBrain(dog, shl_30)
        rows = []
        for gid, fn in GOAL_FILTERS.items():
            d0 = b.rng.draws
            r = fn(b, ctx, -1, EMPTY, EMPTY)
            rows.append((gid, r, b.rng.draws - d0))
            if verbose:
                print('  ctx %d  %3d %-24s %-44r draws %d' % (ctx, gid, PB.GOAL_NAMES[gid], r, b.rng.draws - d0))
        out[ctx] = rows
    return out


def _selftest():
    import petbrain as PB
    print('%d Filters transcribed (of %d registered; the others are 2-byte stubs)' % (len(GOAL_FILTERS), len(PB.GOAL_NAMES)))
    for dog in (False, True):
        for shl_30 in (1, 0):
            label = '%s, g_ShlGlobals+0x30 = %d' % ('dog' if dog else 'cat', shl_30)
            print('== %s' % label)
            res = _run(dog, shl_30, verbose=(not dog and shl_30 == 1))
            for ctx, rows in res.items():
                draws = ['%s(%d)' % (PB.GOAL_NAMES[g], d) for g, r, d in rows if d]
                hits = ['%s=%r' % (PB.GOAL_NAMES[g], r[:2]) for g, r, d in rows if r is not None]
                print('ctx %d: %d draws; draw: %s' % (ctx, sum(d for _, _, d in rows), ', '.join(draws) or '-'))
                print('       nonzero: %s' % (', '.join(hits) or '-'))


if __name__ == '__main__':
    _selftest()
