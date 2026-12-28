#!/usr/bin/env python3
"""Goal Executes and the Plans they push for the solo goals a lone pet picks on its own (sleep,
grooming-like and region goals; docs/reverse-engineering/notes/goalsolo.md).  Transcribed from the disassembly of
`Petz 4.exe`:

  goals   87 GoalSleep::Execute 0x004E8E50, 41 GoalHairball::Execute 0x004DDEE0,
          79 GoalRollOnGround::Execute 0x004E6720, 80 GoalRunAround::Execute 0x004E6C50,
          100 GoalSunYourself::Execute 0x004EC1B0, 106 GoalWatchClouds::Execute 0x004EE880,
          24 GoalEat::Execute 0x004DA270
  plans   38 PlanHairball::Execute 0x004F9E30, 74 PlanRollOnGround::Execute 0x00503060,
          75 PlanRunAround::Execute 0x00503290, 81 PlanSleepOnSprite::Execute 0x005051A0,
          96 PlanSunYourself::Execute 0x00508EE0, 109 PlanWatchClouds::Execute 0x0050AA60,
          24 PlanEatCapturedSprite::Execute 0x004F6570, 25 PlanEatDrinkFromBowl::Execute
          0x004F6700, 87 PlanSnubSprite::Execute 0x005069F0
          (Sleep also uses petbrain's PlanMetascript 54 and locomote's PlanGoToSprite 35; Eat
          also goalexec's PickUpSprite 65, SnagHangFromSprite 84, StalkAttackSprite 93,
          SwatSprite 97 and PlanMetascript 54)
  states  36 StateEatCapturedSprite::Execute 0x00499C40, 37 StateEatDrinkFromBowl::Execute
          0x00499E40; else StateMetascript (petbrain), the walk (locomote), StateBounceDock /
          WaitAndWatchSprite3 / PlayDogAction4 / StatePickUpSprite (tools/goalexec.py)
  pet     IngestSprite 0x0049A5C0, PetJustAteSomething 0x0049A700, MeetFoodFinickiness-
          Requirement 0x0049A890 (replaces goalfilters' stand-in), GetIsEatableSizeObject
          0x0051B4F0, EatCapturedSprite0 0x0048E8C0, EatDrinkFromBowl1 0x0048E8E0, EyesMean
          0x005307A0; the food's vslots 0x254..0x260 / 0x2F8 / 0x2FC (AlpoSprite defaults here,
          Sprite_Bowl's in tools/toybeh/_sprite_bowl.py)

Not here: 12 CatNap (its Execute's modes 1..8 search the area and the case with AdjMatch lists
through vslot 0x8DC / 0x494, and mode 7 pushes PlanInBasket 0x29 with the basket states 39..42
and 17: see docs/reverse-engineering/notes/goalsolo.md).

Same conventions as tools/goalexec.py (whose helpers, states and plans are reused, never
redefined): states `state_x(b, enter, exit_)`, plans `plan_x(b, pt)`, goals
`goal_x_execute(b, g)`; registries STATES, PLANS, GOAL_EXECUTES; GoalSoloMixin holds the
PetSprite members Brain lacks; OVERRIDES names the ones that replace a stand-in Brain already has
(goalfilters' MeetFoodFinickinessRequirement).  merge_into(petbrain) first runs
goalexec.merge_into.  Every rand() draw is made in the original's order.

Self-test: `python tools/goalsolo.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
from goalexec import crand, cdiv, EMPTY, CURSOR, NO_ROT, _plan_tail, _reward_and_succeed, _status_3_4_done, _rooted  # noqa: E402
from spritesearch import AdjMatch, M_ALL  # noqa: E402
from locomote import pick_from2  # noqa: E402
from toybeh._sprite_bowl import SpriteBowl  # noqa: E402

# PetState
ST_EAT_CAPTURED_SPRITE = 0x24
ST_EAT_DRINK_FROM_BOWL = 0x25
# PetPlanName
PLAN_EAT_CAPTURED_SPRITE = 0x18
PLAN_EAT_DRINK_FROM_BOWL = 0x19
PLAN_SNUB_SPRITE = 0x57
PLAN_GO_TO_SPRITE = 0x23        # locomote.plan_go_to_sprite
PLAN_HAIRBALL = 0x26
PLAN_ROLL_ON_GROUND = 0x4A
PLAN_RUN_AROUND = 0x4B
PLAN_SLEEP_ON_SPRITE = 0x51
PLAN_SUN_YOURSELF = 0x60
PLAN_WATCH_CLOUDS = 0x6D
# PetGoalName
GOAL_EAT = 0x18
GOAL_TRAIN_TRICKS = 0x67
GOAL_HAIRBALL = 0x29
GOAL_ROLL_ON_GROUND = 0x4F
GOAL_RUN_AROUND = 0x50
GOAL_SLEEP = 0x57
GOAL_SLEEP_WALK = 0x59
GOAL_SUN_YOURSELF = 0x64
GOAL_WATCH_CLOUDS = 0x6A
# EAreaAdj regions (Area::GetAdjRegion 0x00526EB0)
REGION_RUN = 4
REGION_SKY = 6
REGION_SUN = 7
REGION_ROLL = 8
# UActions of the eating
UA_EAT = 0x19C                  # StateEatDrinkFromBowl: eat from a bowl
UA_DRINK = 0x19D                # ... drink (a SpriteDrinkable, or adj 7 == 0xE: water)
# PORT: GoalEat mode 4's difftime(time(NULL), +0x4920): the PetSprite ctor's 0 is 1970 in the
# original (>= 30 s ago); the port's time(NULL) stand-in starts at 0, so "never snubbed" is None.
SNUB_NEVER = None


def pick_state(dv):
    """Allele::PickState 0x00539D20: value -1 -> -1; else the index of the lowest set bit (the
    original loops forever on 0; PORT: -1).  No draws."""
    v = dv.value
    if v == -1 or v == 0:
        return -1
    n = 0
    while not (v >> n) & 1:
        n += 1
    return n


# --------------------------------------------------------------------------------------------
class GoalSoloMixin:
    """PetSprite members the goals here need that petbrain.Brain (with goalexec's mixin) lacks."""

    def is_sprite_directly_in_area(self, sp):
        """The GoalSleep test `sp != g_EmptySprite && sp->+0x3B68 && dynamic_cast<Area *>(Host
        sp->+0x3B68)`: sp's host is the area itself: a scene sprite whose host
        (spritesearch.host_sprite_of) is None (a held toy is in its pet's Host: tools/hold.py
        move_alpo_to_host; the control-sprite test is redundant since); the cursor and NULL:
        false."""
        if sp is None or not isinstance(sp, dict):
            return False
        if self.get_control_sprite() is sp:
            return False
        return self.host_alpo_of(sp) is None

    def pick_area_region_rect(self, n):
        """The inlined `Area::GetAdjRegion(n)` (vslot 0x48) pick of Plans RollOnGround /
        RunAround / SunYourself: count (owner +0x2C ? owner vslot 8(+0x30) : +4) <= 0 -> None (the
        caller fails the plan, no draw); else rect (rand() >> 2) % count (one draw) ->
        +0x4B88..+0x4B94 (b.f4B88 = [L, T, R, B]).  Regions: goalfilters' get_adj_region."""
        rects = self.get_adj_region(n)
        if len(rects) <= 0:
            return None
        r = rects[crand(self.rng, len(rects))]
        self.f4B88 = [r[0], r[1], r[2], r[3]]
        return self.f4B88

    def eyes_tired(self):
        """CharacterSprite::EyesTired 0x00530820 (vslot 0x3D4): eyelid fudgers +0x6E8 / +0x630
        aim 0x46, +0x858 / +0x7A0 aim 10 (petfudge 'tired')."""
        self.ev('eyes', 'tired')

    def eyes_mean(self):
        """CharacterSprite::EyesMean 0x005307A0 (vslot 0x3CC): eyelid fudgers +0x6E8 / +0x630 aim
        0x1E, +0x858 / +0x7A0 aim -0x28 (petfudge 'mean')."""
        self.ev('eyes', 'mean')

    def vet_record(self, code, value, n):
        """VeterinaryHistory::Record 0x0056A970 on PetzInfo(+0x4B74)+0x5BB78 (code a FourCC, as
        the C literal reads); an event besides (as petsensors' 'PLAY' / 'CATN')."""
        import petinit
        self.ev('vetRecord', code, value, n)
        petinit.vet_record(self, code, value, n)

    # -- eating: the pet --------------------------------------------------------------------
    def eat_captured_sprite0(self):
        """PetSprite::EatCapturedSprite0 0x0048E8C0 (vslot 0x668): ResetStack(0, 5),
        NewState(0x24)."""
        self.reset_stack(0, 5)
        self.new_state(ST_EAT_CAPTURED_SPRITE)

    def eat_drink_from_bowl1(self, sp):
        """PetSprite::EatDrinkFromBowl1 0x0048E8E0 (vslot 0x66C): +0x4B20 = sp (XTSmartPtr
        +0x4B14), ResetStack(0, 5), NewState(0x25)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_EAT_DRINK_FROM_BOWL)

    def get_is_eatable_size_object(self, sp):
        """PetSprite::GetIsEatableSizeObject 0x0051B4F0 (vslot 0x8FC): sp adj 2 == 5 (a bowl), or
        adj 2 == 0x1F and sp->GetRooted() (vslot 0x264)."""
        if self.get_adj_value_of(sp, 2) == 5:
            return True
        return self.get_adj_value_of(sp, 2) == 0x1F and _rooted(sp)

    def get_is_at_breedable_age(self):
        """PetSprite::GetIsAtBreedableAge 0x0054C380 (vslot 0x46C) -> PetzInfo::
        GetIsAtBreedableAge 0x00556D20: XBrain 8 (the age) >= 30."""
        return self.get_pet_biorhythm2(8) >= 0x1E

    @staticmethod
    def can_i_snag_hang():
        """CharacterSprite::CanISnagHang 0x005304C0 (vslot 0x3A0): true (`mov al, 1`)."""
        return True

    def pet_just_ate_something(self, sp):
        """PetSprite::PetJustAteSomething 0x0049A700 (vslot 0x4BC)(sp): a = sp adj 0x11;
        GetIsAtBreedableAge and a > 0: GetPetBiorhythm2(self, 6) < 50 -> XBrain 6 Increment(a);
        MapAndPlayPetSound(1).  sp adj 7 == 6 (catnip): XBrain 4 Increment(10), +0x3F38
        (XTSmartPtr +0x3F2C) = sp, return.  Else XBrain 1 Increment(MapTraitToRange(0xF, 3, 6));
        n = sp adj 0xD; q = n / MapTraitToRange(0xF, 0x32, 0x14) (C division); n > 0 and q == 0
        and percentChance(25) (the only draw) -> q = 1; XBrain 2 Increment(q); PetzInfo+0x38 =
        time(NULL)."""
        a = self.get_adj_value_of(sp, 0x11)
        if self.get_is_at_breedable_age() and a > 0:
            if self.get_pet_biorhythm2(6) < 0x32:
                self.bio[6].increment(a)
            self.map_and_play_pet_sound(1)
        if self.get_adj_value_of(sp, 7) == 6:
            self.bio[4].increment(0xA)
            self.f3F38 = sp
            return
        self.bio[1].increment(self.map_trait_to_range(0xF, 3, 6))
        n = self.get_adj_value_of(sp, 0xD)
        q = cdiv(n, self.map_trait_to_range(0xF, 0x32, 0x14))
        if n > 0 and q == 0 and self.percent_chance(0x19):
            q = 1
        self.bio[2].increment(q)
        self.petzinfo.f38 = self.time_now()

    def ingest_sprite(self, sp):
        """PetSprite::IngestSprite 0x0049A5C0 (vslot 0x4B8)(sp): PetJustAteSomething(sp); sp adj
        0x10 == 100 or adj 0x11 == 100 -> PushEvent(0xE, sp, g_EmptySprite); PushEvent(0xA, sp,
        g_EmptySprite); s = PickState(GetSpriteAttitude(0x25)); (adj 7, s) in (0, 3), (1, 4), (2,
        5), (3, 6), (7, 7) -> byte +0x3E39 = 1.  Draws: PetJustAteSomething's."""
        self.pet_just_ate_something(sp)
        if self.get_adj_value_of(sp, 0x10) == 0x64 or self.get_adj_value_of(sp, 0x11) == 0x64:
            self.push_event(0xE, sp, EMPTY)
        self.push_event(0xA, sp, EMPTY)
        s = pick_state(self.get_sprite_attitude(0x25))
        if (self.get_adj_value_of(sp, 7), s) in ((0, 3), (1, 4), (2, 5), (3, 6), (7, 7)):
            self.f3E39 = 1

    def meet_food_finickiness_requirement(self, sp):
        """PetSprite::MeetFoodFinickinessRequirement 0x0049A890 (vslot 0x4C0)(sp) -> bool (replaces
        goalfilters' `true` stand-in).  NULL -> false.  t = sp adj 7; has = Allele::HasState(
        GetSpriteAttitude(7), t); A = GetSpriteAttitude(0x28).  f = t == 1, sp adj 2 == 5, trait
        0x10 == 0 and (trait 2 < 50 or trait 9 > 0) (GetTraitValue2, vslot 0x418); g = (not f)
        and t == 7 and (trait 0xA > 90 or trait 0 > 80).  not has and (f or g) -> false.  t ==
        0xE or 6, or has -> true.  GetPetBiorhythm2(self, 1) <= A.Update() + value (+4 + +0x14)
        -> true.  Then PickState(GetSpriteAttitude(0x27)) (table 0x0049ADD4 on state - 1): 1 ->
        false; 2 -> sp adj 0xE > 0; 3 -> Area_CollectHosts(g_CurrentArea, AdjMatch(8 >= 75, 0x17
        >= 75), 0, 0): some host's GetSpriteDrawRect1 narrowed by 0x14 on the left and the right
        holds sp's GetSpriteLocation1 (L <= x < R, T <= y < B); 4 -> GetPetBiorhythm2(self, 4) >
        0; else true.  No draws.  PORT: the genome attitudes are goalfilters' DataValue(50, 0)
        (bits 1, 4, 5: HasState(1) true, PickState 1)."""
        if sp is None:
            return False
        t = self.get_adj_value_of(sp, 7)
        has = self.has_state(self.get_sprite_attitude(7), t & 0x1F)    # shl masks the count
        att = self.get_sprite_attitude(0x28)
        tv = lambda n: self.get_trait_value2(self.sprite, n)       # noqa: E731
        f = (t == 1 and self.get_adj_value_of(sp, 2) == 5 and tv(0x10) == 0
             and (tv(2) < 0x32 or tv(9) > 0))
        g = (not f) and t == 7 and (tv(0xA) > 0x5A or tv(0) > 0x50)
        if not has and (f or g):
            return False
        if t in (0xE, 6) or has:
            return True
        if self.get_pet_biorhythm2(1) <= att.center():
            return True
        s = pick_state(self.get_sprite_attitude(0x27)) - 1
        if s == 0:
            return False
        if s == 1:
            return self.get_adj_value_of(sp, 0xE) > 0
        if s == 2:
            m = AdjMatch(M_ALL, ((8, 1, 0x4B), (0x17, 1, 0x4B)))
            hosts = self.area_collect_hosts(m, 0, 0)
            x, y = self.get_sprite_location1(sp)
            hit = False
            for h in hosts:
                r = self.get_sprite_draw_rect1(h)
                if r[0] + 0x14 <= x < r[2] - 0x14 and r[1] <= y < r[3]:
                    hit = True
            return hit
        if s == 3:
            return self.get_pet_biorhythm2(4) > 0
        return True

    # -- eating: the food's vslots (AlpoSprite defaults; the bowls' in toybeh/_sprite_bowl) ----
    def _beh_of(self, sp):
        """The scene object (tools/toybeh / scenebeh) behind a sprite dict, or None."""
        if isinstance(sp, dict):
            return self.pet.run.beh.get(sp.get('id'))
        return None

    def is_sprite_bowl(self, sp):
        """dynamic_cast<Sprite_Bowl *>(sp) (RTTI 0x006244A8)."""
        return isinstance(self._beh_of(sp), SpriteBowl)

    def is_sprite_drinkable(self, sp):
        """dynamic_cast<SpriteDrinkable *>(sp) (RTTI 0x006244C8): a behaviour with a true DRINKABLE
        (the exe's Sprite_HotC: tools/toybeh/_sprite_hotc.py; WildWest.dll's Sprite_Trough is one
        too, but no pet gets there: it is an EType 5 prop, adj 2 is not a bowl's 5)."""
        return bool(getattr(self._beh_of(sp), 'DRINKABLE', False))

    def get_eaten_size_of(self, sp):
        """sp vslot 0x254 GetEatenSize: AlpoSprite 0x00520C10 -> 0; Sprite_Bowl's +0x3C74."""
        b = self._beh_of(sp)
        return b.get_eaten_size(self.pet.run, sp) if hasattr(b, 'get_eaten_size') else 0

    def get_fully_eaten_size_of(self, sp):
        """sp vslot 0x260 GetFullyEatenSize: AlpoSprite 0x00520C40 -> 0; Sprite_Bowl's +0x3C88."""
        b = self._beh_of(sp)
        return b.get_fully_eaten_size(self.pet.run, sp) if hasattr(b, 'get_fully_eaten_size') else 0

    def sprite_eat(self, sp):
        """sp vslot 0x258 Eat: AlpoSprite 0x00520C20 -> false; Sprite_Bowl::Eat (one draw)."""
        b = self._beh_of(sp)
        return b.eat(self.pet.run, sp) if hasattr(b, 'eat') else False

    def get_eat_offset_of(self, sp, a):
        """sp vslot 0x25C GetEatOffset(a): AlpoSprite 0x00520C30 -> (0, 0); Sprite_Bowl's."""
        b = self._beh_of(sp)
        return b.get_eat_offset(a) if hasattr(b, 'get_eat_offset') else (0, 0)

    def get_medicated_of(self, sp):
        """Sprite_Bowl vslot 0x2F8 GetMedicated (only called on a Sprite_Bowl)."""
        return self._beh_of(sp).get_medicated(self.pet.run, sp)

    def set_medicated_of(self, sp, on):
        """Sprite_Bowl vslot 0x2FC SetMedicated(bool) (only called on a Sprite_Bowl)."""
        self._beh_of(sp).set_medicated(self.pet.run, sp, on)

    def drinkable_drink(self, sp):
        """StateEatDrinkFromBowl's SpriteDrinkable calls: its vslot 0(pet) DoDrink, then vslot 4()
        IsMoreToDrink -> bool (the mugs: tools/toybeh/_sprite_hotc.py).  A DRINKABLE behaviour
        without them: an event, true."""
        b = self._beh_of(sp)
        if not hasattr(b, 'do_drink'):
            self.ev('unported', 'SpriteDrinkable vslot 0 / 4', sp)
            return True
        b.do_drink(self.pet.run, sp, self.pet)
        return b.is_more_to_drink(self.pet.run, sp)


OVERRIDES = ('meet_food_finickiness_requirement',)


def _area_horizon_y(b, x, y):
    """g_CurrentArea vslot 0x6C GetHorizonAt(&pt) -> y (locomote.area_horizon_at)."""
    return b.area_horizon_at(x, y)


# --------------------------------------------------------------------------------------------
# Plans

def plan_hairball(b, pt):
    """PlanHairball::Execute 0x004F9E30 (plan 0x26; byte table 0x004FA054, dword table
    0x004FA038, steps 0..5).  Status 0: status 1.  0.0 ResetLocomoteVariables0, crand(100),
    +0x3D64 = -0x40, +0x3D68 = 0x40, +0x3D74 = draw < 25; walk to (rand2(L + 100, R - 100),
    rand2(T + 100, B - 100)) of the screen, **y drawn first**.  1.0 (+0x4C = 0) UAction 0x19A.
    2.0 crand(100) < 10 -> step 4 (return); else (+0x4C = 0) UAction 0x19B.  3.0
    WaitAndWatchSprite3(sp1, 1, 0).  4.0 +0x4C = 0x14, UAction 0x194.  5.0 reward + success.
    The UActions: PlayUAction4(ua, 0, sp1, sp2, 1).  Standard tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        r = crand(b.rng, 100)
        b.f3D64 = -0x40
        b.f3D68 = 0x40
        b.f3D74 = int(r < 0x19)
        L, T, R, B = b.screen()
        y = GM.rand2(b, T + 0x64, B - 0x64)
        x = GM.rand2(b, L + 0x64, R - 0x64)
        b.locomote_to_point2(x, y)
    elif s == 4:
        pt.goto = 0
        b.play_uaction4(0x19A, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        if crand(b.rng, 100) < 0xA:
            b.gm.setup_go_to_step(pt, 0x10)
            return
        pt.goto = 0
        b.play_uaction4(0x19B, 0, pt.sp1, pt.sp2, True)
    elif s == 12:
        b.wait_and_watch_sprite3(pt.sp1, 1, 0)
    elif s == 16:
        pt.goto = 0x14
        b.play_uaction4(0x194, 0, pt.sp1, pt.sp2, True)
    elif s == 20:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_roll_on_ground(b, pt):
    """PlanRollOnGround::Execute 0x00503060 (plan 0x4A, steps 0..2).  Status 0: status 1.  0.0
    the area's region 8 empty -> PlanFailure; else a rect of it (one draw), x = rand2(L, R) ->
    +0x70, y = rand2(T, B) -> +0x74 (x first), ResetLocomoteVariables0, LocomoteToPoint2(x, y).
    1.0 (+0x4C = 0) PlayUAction4(0x1AA, 0, sp1, sp2, 1).  2.0 reward + success.  Standard tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        r = b.pick_area_region_rect(REGION_ROLL)
        if r is None:
            b.gm.plan_failure()
            return
        pt.f70 = GM.rand2(b, r[0], r[2])
        pt.f74 = GM.rand2(b, r[1], r[3])
        b.reset_locomote_variables0()
        b.locomote_to_point2(pt.f70, pt.f74)
    elif s == 4:
        pt.goto = 0
        b.play_uaction4(0x1AA, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_run_around(b, pt):
    """PlanRunAround::Execute 0x00503290 (plan 0x4B; byte table 0x00503674, dword table
    0x00503654, steps 0..3; a28 == 0x24: the run the Filter starts for a sprite with adj 2 ==
    0x24 (z)).  Status 0: status 1.
    0.0 z: the rect +0x4B88 = the screen, +0x4AF0 placed (vslot 0x38) at (L + (R - L) / 2, B +
    1000), then L += 50, R -= 50, T = B - 50, B = B - 25; else a rect of the area's region 4 (empty
    -> PlanFailure; one draw).  +0x70 = PickFrom2(L, R), SetupGoToStep(4) (return).
    1.0 (+0x4C = 0) ResetLocomoteVariables0, +0x3D76 = 1, +0x3D60 = 2 x +0x3E08, +0x3D70 = 2; x =
    the other side (+0x70 == L ? R : L) -> +0x70, y = PickFrom2(T, B) -> +0x74,
    LocomoteToPoint2(x, y).  1.1 z: LookAtSprite1(+0x4AF0).  1.2 z: rand2(4, 7) > plan ticks/14
    -> step 1, else a dog and crand(100) < 50 -> step 3, else on (tail: status 5); not z: ticks/14
    >= 15 -> crand(100) < 50 -> step 1, else on; < 15 -> step 1.  2.0 reward + success.  3.0
    PlayDogAction4(0x7D, 1, sp1, sp2).  3.2 -> step 2.  Standard tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    gm = b.gm
    if s == 0:
        if pt.a28 == 0x24:
            L, T, R, B = b.screen()
            b.f4B88 = [L, T, R, B]
            b.f4AF0.place(cdiv(R - L, 2) + L, B + 0x3E8)
            b.f4B88 = [L + 0x32, B - 0x32, R - 0x32, B - 0x19]
        else:
            if b.pick_area_region_rect(REGION_RUN) is None:
                gm.plan_failure()
                return
        r = b.f4B88
        pt.f70 = pick_from2(b, r[0], r[2])
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 4:
        pt.goto = 0
        b.reset_locomote_variables0()
        b.f3D76 = 1
        b.f3D60 = b.f3E08 * 2
        b.f3D70 = 2
        r = b.f4B88
        pt.f70 = r[2] if pt.f70 == r[0] else r[0]
        pt.f74 = pick_from2(b, r[1], r[3])
        b.locomote_to_point2(pt.f70, pt.f74)
    elif s == 5:
        if pt.a28 == 0x24:
            b.look_at_sprite1(b.f4AF0)
    elif s == 6:
        if pt.a28 == 0x24:
            if pt.ticks14 < GM.rand2(b, 4, 7):
                gm.setup_go_to_step(pt, 4)
                return
            if b.get_adj_value(1) == 1 and crand(b.rng, 100) < 0x32:
                gm.setup_go_to_step(pt, 0xC)
                return
        else:
            if pt.ticks14 < 0xF or crand(b.rng, 100) < 0x32:
                gm.setup_go_to_step(pt, 4)
                return
    elif s == 8:
        _reward_and_succeed(b)
        return
    elif s == 12:
        b.play_dog_action4_full(0x7D, 1, pt.sp1, pt.sp2)
    elif s == 14:
        gm.setup_go_to_step(pt, 8)
        return
    _plan_tail(b, pt, before)


def plan_sleep_on_sprite(b, pt):
    """PlanSleepOnSprite::Execute 0x005051A0 (plan 0x51; byte table 0x005055D4, dword table
    0x005055A0, steps 0..6; sp1 the bed, a28 the sleep UAction, a2c == 1: no settling step, a30 ==
    1: start at step 3).  Status 0: status 1; sp1 held by someone (GetSpriteHoldingSprite1, vslot
    0x340) -> step 1 (return); a30 == 1 -> step 3 (return).
    0.0 WaitAndWatchSprite3(sp1, 1, 0), EyesTired.  0.2 sp1 held: step ticks/14 > 10 ->
    PlanFailure, else step 0 (return).  1.0 ResetLocomoteVariables0, +0x3D74 = crand(100) < 10,
    LocomoteToSprite1(sp1).  2.0 (+0x4C = 0) +0x3B8C = sp1, +0x3B90 = 3 (-1 for NULL),
    ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x3CB8 = MapFromUBall(0x1B), +0x3C88 = own
    rotation, BounceDockToSprite2(sp1, -1).  2.3 -> step 1.  3.0 crand(100) < 50 and a2c == 0 ->
    step 4; sp1 a pet -> step 4; else (+0x4C = 0) UAction 0x1B9.  3.1 / 4.1 sp1 held -> step 6.
    3.2 a2c == 1 -> step 5 (else on).  4.0 (+0x4C = 0) UAction a28.  5.0 reward + success.  6.0
    +0x3B8C = NULL, +0x3B90 = -1, ResetStack(2, 5), SupressNextAutoTransition, UAction 0x1FE.  6.2 -> step 0.
    (UActions: PlayUAction4(ua, 0, sp1, sp2, 1).)  Tail: phase 1: sp1 in a container ->
    PlanFailure; sp1 held and 4 <= step < 12 -> step 0 (return).  Then phase 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        if b.get_sprite_holding_sprite1(sp1) is not None:
            gm.setup_go_to_step(pt, 4)
            return
        if pt.a30 == 1:
            gm.setup_go_to_step(pt, 0xC)
            return
    s = pt.step
    if s == 0:
        b.wait_and_watch_sprite3(sp1, 1, 0)
        b.eyes_tired()
    elif s == 2:
        if b.get_sprite_holding_sprite1(sp1) is not None:
            if pt.step_ticks14 > 0xA:
                gm.plan_failure()
                return
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D74 = int(crand(b.rng, 100) < 0xA)
        b.locomote_to_sprite1(pt.p1)
    elif s == 8:
        pt.goto = 0
        b.f3B8C = sp1                                   # XTSmartPtr +0x3B80
        b.f3B90 = 3 if sp1 is not None else -1
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)              # Fudger::SetFudgerNow 0x00443F50
        b.f3CB8 = b.map_from_uball(0x1B)
        b.f3C88 = b.get_sprite_rotation1(b.sprite)
        b.bounce_dock_to_sprite2(sp1, -1)
    elif s == 11:
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 12:
        if (crand(b.rng, 100) < 0x32 and pt.a2c == 0) or b.is_this_a_pet(sp1):
            gm.setup_go_to_step(pt, 0x10)
            return
        pt.goto = 0
        b.play_uaction4(0x1B9, 0, sp1, pt.sp2, True)
    elif s in (13, 17):
        if b.get_sprite_holding_sprite1(sp1) is not None:
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 14:
        if pt.a2c == 1:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 16:
        pt.goto = 0
        b.play_uaction4(pt.a28, 0, sp1, pt.sp2, True)
    elif s == 20:
        _reward_and_succeed(b)
        return
    elif s == 24:
        b.f3B8C = None
        b.f3B90 = -1
        b.reset_stack(2, 5)
        b.vm.suppress = 1                               # vslot 0xBC SupressNextAutoTransition
        b.play_uaction4(0x1FE, 0, sp1, pt.sp2, True)
    elif s == 26:                                       # 0x00505542
        gm.setup_go_to_step(pt, 0)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
        if b.get_sprite_holding_sprite1(pt.sp1) is not None and 4 <= pt.step < 12:
            gm.setup_go_to_step(pt, 0)
            return
    _plan_tail(b, pt, before)


def plan_sun_yourself(b, pt):
    """PlanSunYourself::Execute 0x00508EE0 (plan 0x60; byte table 0x00509104, dword table
    0x005090F0, steps 0..3).  Status 0: status 1.  0.0 the area's region 7 (sunny spots) empty
    -> PlanFailure; else a rect of it (one draw), x = rand2(L, R) -> +0x70, y = rand2(T, B) ->
    +0x74 (x first), ResetLocomoteVariables0, +0x3D64 = -0x40, +0x3D68 = 0x40, LocomoteToPoint2.
    1.0 (+0x4C = 0) PlayUAction4(1, 0, sp1, sp2, 1).  2.0 (+0x4C = 0) PlayUAction4(0x1A8, 0, sp1,
    sp2, 1).  3.0 reward + success.  Standard tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        r = b.pick_area_region_rect(REGION_SUN)
        if r is None:
            b.gm.plan_failure()
            return
        pt.f70 = GM.rand2(b, r[0], r[2])
        pt.f74 = GM.rand2(b, r[1], r[3])
        b.reset_locomote_variables0()
        b.f3D64 = -0x40
        b.f3D68 = 0x40
        b.locomote_to_point2(pt.f70, pt.f74)
    elif s == 4:
        pt.goto = 0
        b.play_uaction4(1, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        pt.goto = 0
        b.play_uaction4(0x1A8, 0, pt.sp1, pt.sp2, True)
    elif s == 12:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_watch_clouds(b, pt):
    """PlanWatchClouds::Execute 0x0050AA60 (plan 0x6D, steps 0..2).  Status 0: status 1.  0.0 the
    area's region 6 (sky) empty -> PlanFailure (its count only: no rect is picked);
    ResetLocomoteVariables0, +0x3D64 = 100, +0x3D68 = -100, x = rand2(-200, 200) + L + (R - L) / 2
    -> +0x70, y = the area's GetHorizonAt(&(+0x70, +0x74)) + 0x1E -> +0x74, LocomoteToPoint2.  1.0
    (+0x4C = 0) LookForward, PlayUAction4(0x1A9, 0, sp1, sp2, 1).  2.0 reward + success.  Standard
    tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        if len(b.get_adj_region(REGION_SKY)) <= 0:
            b.gm.plan_failure()
            return
        b.reset_locomote_variables0()
        b.f3D64 = 0x64
        b.f3D68 = -0x64
        d = GM.rand2(b, -0xC8, 0xC8)
        L, T, R, B = b.screen()
        pt.f70 = d + cdiv(R - L, 2) + L
        pt.f74 = _area_horizon_y(b, pt.f70, pt.f74) + 0x1E
        b.locomote_to_point2(pt.f70, pt.f74)
    elif s == 4:
        pt.goto = 0
        b.look_forward()
        b.play_uaction4(0x1A9, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_eat_captured_sprite(b, pt):
    """PlanEatCapturedSprite::Execute 0x004F6570 (plan 0x18; sp1 the food, if-chain, steps 0..2).
    Status 0: status 1; already holding at the mouth (+0x3310 == MapFromUBall(3)) -> step 1
    (return).  0.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A, NULL, 1).  1.0
    VeterinaryHistory::Record('TREA', GetPetBiorhythm2(self, 2), 0x3C), EatCapturedSprite0
    (state 0x24).  2.0 reward + success.  Standard tail.  No draws of its own."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if b.f3310 == b.map_from_uball(3):
            b.gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        b.reset_pick_up_variables0()
        b.pick_up_sprite4(pt.sp1, 0x5A, None, 1)
    elif s == 4:
        b.vet_record('TREA', b.get_pet_biorhythm2(2), 0x3C)
        b.eat_captured_sprite0()
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_eat_drink_from_bowl(b, pt):
    """PlanEatDrinkFromBowl::Execute 0x004F6700 (plan 0x19; sp1 the bowl / food; byte table
    0x004F6CBC, dword table 0x004F6C80, steps 0..18).  Status 0: status 1, byte +0x6C = 0.
     0.0 AmIAttachedToSprite1(sp1) -> DetachSprites(-1, 0x29A); ResetLocomoteVariables0,
         crand(100), +0x3DA8 = 1, +0x3D6C = 0x40, +0x3D74 = draw < 10, +0x3D78 = +0x6C,
         LocomoteToSprite1(sp1).
     1.0 DetachSprites(-1, 0x29A), (+0x4C = 0) ResetDockingVariables0, +0x3C74 = 0x49, +0x3CB8 =
         MapFromUBall(10), LookForward, EyeTrackSprite1(sp1), r = own GetSpriteRotation1; sp1 adj
         7 == 6: +0x3B8C = sp1, +0x3B90 = 3 (-1 for NULL); else +0x3C88 = 0x32 (0x40 < r < 0x80) /
         -0x32 (-0x80 < r < -0x40) / r, +0x3B8C = sp1, +0x3B90 = 1; (+0x3C8C, +0x3C90) =
         sp1->GetEatOffset(+0x3C88, r when it is -999) (vslot 0x25C); BounceDockToSprite2(sp1,
         -1).  1.1 plan ticks/14 > 30 -> PlanFailure.  1.3 +0x6C = 1, step 0.
     2.0 (+0x4C = 0) EatDrinkFromBowl1(sp1) (state 0x25), Record('BFED', GetPetBiorhythm2(self,
         2), 0x3C).  2.2 crand(100) < MapTraitToRange(0, 25, 90) -> step 18.
     3.0 +0x4C = 0x48, PlayUAction4(GetPetBiorhythm2(self, 1) <= 95 ? 0x19E : 0x200, 1, sp1, the
         cursor, 1).  3.2 step 18.
     9.0 ResetLocomoteVariables0, +0x3D6C = 0x20, LocomoteToSprite1(sp1).  9.1 nobody holds sp1
         (GetSpriteHoldingSprite1) -> ResetStack(0, 5), step 0.
     10.0 +0x4C = 0x24, PlayUAction4(0x210, 0, sp1, its holder, 1).  10.1 IsLocomotionTargetReached
         (sp1) != 1 -> step 9; else as 9.1.  10.2 step ticks/14 > 10 -> PlanFailure, else step 10.
     18.0 reward + success.
    Tail: phase 1: sp1 in a container, not rooted and step != 3 -> PlanFailure; sp1 held by
    another (not this pet) and step < 3 -> step 9.  Phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        pt.f6C = 0
    s = pt.step
    if s == 0:
        if b.am_i_attached_to_sprite1(sp1):
            b.detach_sprites(-1, 0x29A)
        b.reset_locomote_variables0()
        r = crand(b.rng, 100)
        b.f3DA8 = 1
        b.f3D6C = 0x40
        b.f3D74 = int(r < 0xA)
        b.f3D78 = pt.f6C
        b.locomote_to_sprite1(pt.p1)
    elif s == 4:
        b.detach_sprites(-1, 0x29A)
        pt.goto = 0
        b.reset_docking_variables0()
        b.f3C74 = 0x49
        b.f3CB8 = b.map_from_uball(0xA)
        b.look_forward()
        b.eye_track_sprite1(sp1)
        r = b.get_sprite_rotation1(b.sprite)
        if b.get_adj_value_of(sp1, 7) == 6:
            b.f3B8C = sp1                                   # XTSmartPtr +0x3B80
            b.f3B90 = 3 if sp1 is not None else -1
        else:
            if 0x40 < r < 0x80:
                b.f3C88 = 0x32
            elif -0x80 < r < -0x40:
                b.f3C88 = -0x32
            else:
                b.f3C88 = r
            b.f3B8C = sp1
            b.f3B90 = 1 if sp1 is not None else -1
        a = r if b.f3C88 == NO_ROT else b.f3C88
        b.f3C8C, b.f3C90 = b.get_eat_offset_of(sp1, a)
        b.bounce_dock_to_sprite2(sp1, -1)
    elif s == 5:
        if pt.ticks14 > 0x1E:
            gm.plan_failure()
            return
    elif s == 7:
        pt.f6C = 1
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 8:
        pt.goto = 0
        b.eat_drink_from_bowl1(sp1)
        b.vet_record('BFED', b.get_pet_biorhythm2(2), 0x3C)
    elif s == 10:
        t = b.map_trait_to_range(0, 0x19, 0x5A)
        if crand(b.rng, 100) < t:
            gm.setup_go_to_step(pt, 0x48)
            return
    elif s == 12:
        pt.goto = 0x48
        ua = 0x19E if b.get_pet_biorhythm2(1) <= 0x5F else 0x200
        b.play_uaction4(ua, 1, sp1, CURSOR, True)
    elif s == 14:
        gm.setup_go_to_step(pt, 0x48)
        return
    elif s == 36:
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.locomote_to_sprite1(pt.p1)
    elif s == 40:
        pt.goto = 0x24
        b.play_uaction4(0x210, 0, sp1, b.get_sprite_holding_sprite1(sp1), True)
    elif s == 42:
        if pt.step_ticks14 > 0xA:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0x28)
        return
    elif s == 72:
        _reward_and_succeed(b)
        return
    if s in (37, 41):
        if s == 41 and b.is_locomotion_target_reached(sp1) != 1:
            gm.setup_go_to_step(pt, 0x24)
            return
        if b.get_sprite_holding_sprite1(sp1) is None:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0)
            return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if (b.is_sprite_in_container1(sp1) and not _rooted(sp1)
                and GM.c_div(pt.step, 4) + 1 != 4):
            gm.plan_failure()
            return
        h = b.get_sprite_holding_sprite1(sp1)
        if h is not None and h is not b.sprite and pt.step < 0xC:
            gm.setup_go_to_step(pt, 0x24)
            return
    _plan_tail(b, pt, before)


def plan_snub_sprite(b, pt):
    """PlanSnubSprite::Execute 0x005069F0 (plan 0x57; sp1 the food snubbed; byte table
    0x00506DA0, dword table 0x00506D78, steps 0..5).  Status 0: status 1.
     0.0 EyesMean, ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D60 = +0x3E08 / 2,
         LocomoteToSprite1(sp1).
     1.0 PlayUAction4(0x130, 0, sp1, sp2, 1), SetHeadTracking(1, sp1, 1, 0x9C4, 0).  1.2 (*).
     2.0 PlayUAction4(0x132, 0, sp1, sp2, 1), SetHeadTracking(1, sp1, 1, 0x9C4, 0).  2.2 (*);
         crand(100) < 50 -> step 4.
     3.0 ResetLocomoteVariables0, (+0x70, +0x74) = TargetACornerToAvoidSprite(sp1) (vslot
         0x52C), +0x3D76 = 1, +0x3D84 = 7, +0x3DE8 (XTSmartPtr +0x3DDC) = sp1,
         LocomoteToPoint2(+0x70, +0x74).  3.2 (*); the corner now differs from (+0x70, +0x74)
         -> step 3.
     4.0 reward + success.  5.0 PushEvent(0x15, sp1, g_EmptySprite), reward + success.
    (*) the active goal is Eat (0x18) and MeetFoodFinickinessRequirement(sp1) -> step 5.
    Tail: phase 1: sp1 in a container and not rooted -> PlanFailure; phases 2 / 3 standard.
    Draws: 2.2's crand(100) only (when the (*) test fails)."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
    s = pt.step

    def changed_mind():
        return (gm.active_goal_token().goal == GOAL_EAT
                and b.meet_food_finickiness_requirement(sp1))

    if s == 0:
        b.eyes_mean()
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.f3D60 = cdiv(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p1)
    elif s in (4, 8):
        b.play_uaction4(0x130 if s == 4 else 0x132, 0, sp1, pt.sp2, True)
        b.set_head_tracking(1, sp1, 1, 0x9C4, 0)
    elif s in (6, 10, 14):
        if changed_mind():
            gm.setup_go_to_step(pt, 0x14)
            return
        if s == 10 and crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0x10)
            return
        if s == 14 and tuple(b.target_a_corner_to_avoid_sprite(sp1)) != (pt.f70, pt.f74):
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 12:
        b.reset_locomote_variables0()
        pt.f70, pt.f74 = b.target_a_corner_to_avoid_sprite(sp1)
        b.f3D76 = 1
        b.f3D84 = 7
        b.f3DE8 = sp1                                       # XTSmartPtr +0x3DDC
        b.locomote_to_point2(pt.f70, pt.f74)
    elif s in (16, 20):
        if s == 20:
            b.push_event(0x15, sp1, EMPTY)
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.is_sprite_in_container1(sp1) and not _rooted(sp1):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# States

def state_eat_captured_sprite(b, enter, exit_):
    """StateEatCapturedSprite::Execute 0x00499C40 (state 0x24).  Enter: byte +0x4B7C = 0,
    PushUAction(0x9F).  Exit: StopAnySocialDiversion (and return).  Tick: PopScript (popped ->
    return); cue 2 and +0x3310 != MapFromUBall(3) -> AttachSprite(+0x4B20, MapFromUBall(3), 0,
    -1, 0, 1, 0).  +0x4B7C or +0x330C: cue 0 -> +0x4B7C = 1, IngestSprite(+0x330C), +0x3EA4 = 1,
    step status 3; else script end -> 4.  Neither -> step status 4.  Draws: IngestSprite's."""
    if enter:
        b.f4B7C = 0
        b.push_uaction(0x9F)
    if exit_:
        b.stop_any_social_diversion()
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(2) and b.f3310 != b.map_from_uball(3):
        b.attach_sprite(b.f4B20, b.map_from_uball(3), 0, -1, None, 1, 0)
    if b.f4B7C or b.vm_sprite_330C() is not None:
        if b.cued(0):
            b.f4B7C = 1
            b.ingest_sprite(b.vm_sprite_330C())
            b.f3EA4 = 1
            b.set_plan_step_status(3)
            return
        if r & 1:
            b.set_plan_step_status(4)
        return
    b.set_plan_step_status(4)


def state_eat_drink_from_bowl(b, enter, exit_):
    """StateEatDrinkFromBowl::Execute 0x00499E40 (state 0x25; +0x4B20 the bowl).
    Enter: +0x4B34 = 0x19D (drink) for a SpriteDrinkable (RTTI 0x006244C8) or adj 7 == 0xE (water),
    else 0x19C (eat); PushUAction(+0x4B34); +0x4B78 = 0; |own rotation| <= 0x40 and adj 7 != 6
    -> AttachSprite(+0x4B20, MapFromUBall(3), 0, -1, 0, 0, 1) (held stacked, not at the mouth);
    +0x4B80 = GetSpriteLocation1(+0x4B20).
    Exit: GetPetBiorhythm2(self, 4) > 10 -> byte +0x3ED8 = 1 (HandleCatnipped next tick);
    DetachSprites(-1, 0x29A); return.
    Tick: PopScript (popped -> return).  Cue 4: LookForward, EyeTrackSprite1(+0x4B20).  Cue 0x11:
    adj 2 == 5, a Sprite_Bowl (RTTI 0x006244A8) and GetMedicated -> SetMedicated(0),
    Record('MSCK', GetPetBiorhythm2(self, 3), 0x3C), SetPetBiorhythm3(self, 3, 0); then eating:
    crand(100) < 75 or adj 7 == 6 -> PetJustAteSomething; sp->Eat() (vslot 0x258);
    GetEatenSize <= GetFullyEatenSize -> ResetStack(0, 5); drinking: a SpriteDrinkable -> its
    vslot 0(pet), vslot 4() false -> ResetStack(0, 5); byte +0x3E39 = 0.
    Then: the bowl moved (GetSpriteLocation1 != +0x4B80) by >= 3 in x or y -> step status 4
    (return), else +0x4B80 = it; the chin (own GetBallPoint(MapFromUBall(3)).y) at or below the
    bowl's GetSpriteDrawRect1 bottom -> DebugLog "chin diff %d", step status 4 (return).
    Script end: ++(+0x4B78); drinking and > 3 and crand(100) < 10 -> step status 3; eating:
    GetPetBiorhythm2(self, 1) == 100 (inlined XBrain 1) -> crand(100) < MapTraitToRange(0, 0,
    100) -> 3; else GetEatenSize <= GetFullyEatenSize -> 3.  Otherwise PushUAction(+0x4B34)
    again, PopScript and (not popped) cue 4 -> LookForward, EyeTrackSprite1."""
    if enter:
        sp = b.f4B20
        if b.is_sprite_drinkable(sp) or b.get_adj_value_of(sp, 7) == 0xE:
            b.f4B34 = UA_DRINK
        else:
            b.f4B34 = UA_EAT
        b.push_uaction(b.f4B34)
        b.f4B78 = 0
        if abs(b.get_sprite_rotation1(b.sprite)) <= 0x40 and b.get_adj_value_of(b.f4B20, 7) != 6:
            b.attach_sprite(b.f4B20, b.map_from_uball(3), 0, -1, None, 0, 1)
        b.f4B80 = tuple(b.get_sprite_location1(b.f4B20))
    if exit_:
        if b.get_pet_biorhythm2(4) > 0xA:
            b.f3ED8 = 1
        b.detach_sprites(-1, 0x29A)
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(4):
        b.look_forward()
        b.eye_track_sprite1(b.f4B20, null=True)
    if b.cued(0x11):
        sp = b.f4B20
        if (b.get_adj_value_of(sp, 2) == 5 and b.is_sprite_bowl(sp) and b.get_medicated_of(sp)):
            b.set_medicated_of(sp, 0)
            b.vet_record('MSCK', b.get_pet_biorhythm2(3), 0x3C)
            b.set_pet_biorhythm3(3, 0)
        if b.f4B34 != UA_DRINK:
            if crand(b.rng, 100) < 0x4B or b.get_adj_value_of(b.f4B20, 7) == 6:
                b.pet_just_ate_something(b.f4B20)
            b.sprite_eat(b.f4B20)
            full = b.get_fully_eaten_size_of(b.f4B20)
            if b.get_eaten_size_of(b.f4B20) <= full:
                b.reset_stack(0, 5)
        else:
            if b.is_sprite_drinkable(sp) and not b.drinkable_drink(sp):
                b.reset_stack(0, 5)
            b.f3E39 = 0
    x, y = b.get_sprite_location1(b.f4B20)
    if (x, y) != tuple(b.f4B80):
        if abs(b.f4B80[0] - x) >= 3 or abs(b.f4B80[1] - y) >= 3:
            b.set_plan_step_status(4)
            return
        b.f4B80 = (x, y)
    chin = b.get_ball_point(b.sprite, b.map_from_uball(3))[1]
    d = chin - b.get_sprite_draw_rect1(b.f4B20)[3]
    if d >= 0:
        b.ev('log', 'chin diff %d' % d)                     # DebugLog_stub 0x00411440 (level 0x20)
        b.set_plan_step_status(4)
        return
    if not r & 1:
        return
    b.f4B78 += 1
    if b.f4B34 == UA_DRINK and b.f4B78 > 3 and crand(b.rng, 100) < 0xA:
        b.set_plan_step_status(3)
        return
    if b.f4B34 == UA_EAT:
        if b.get_pet_biorhythm2(1) == 0x64:
            t = b.map_trait_to_range(0, 0, 0x64)
            if crand(b.rng, 100) < t:
                b.set_plan_step_status(3)
                return
        else:
            full = b.get_fully_eaten_size_of(b.f4B20)
            if b.get_eaten_size_of(b.f4B20) <= full:
                b.set_plan_step_status(3)
                return
    b.push_uaction(b.f4B34)
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(4):
        b.look_forward()
        b.eye_track_sprite1(b.f4B20, null=True)


STATES = {ST_EAT_CAPTURED_SPRITE: state_eat_captured_sprite,
          ST_EAT_DRINK_FROM_BOWL: state_eat_drink_from_bowl}
PLANS = {PLAN_HAIRBALL: plan_hairball, PLAN_ROLL_ON_GROUND: plan_roll_on_ground,
         PLAN_RUN_AROUND: plan_run_around, PLAN_SLEEP_ON_SPRITE: plan_sleep_on_sprite,
         PLAN_SUN_YOURSELF: plan_sun_yourself, PLAN_WATCH_CLOUDS: plan_watch_clouds,
         PLAN_EAT_CAPTURED_SPRITE: plan_eat_captured_sprite,
         PLAN_EAT_DRINK_FROM_BOWL: plan_eat_drink_from_bowl, PLAN_SNUB_SPRITE: plan_snub_sprite}


# --------------------------------------------------------------------------------------------
# Goals

def _restart_goal(b):
    """`GetActiveGoal()->status = 0` (GoalManager vslot 0xC) + UpdateGoals (vslot 0x14)."""
    b.gm.active_goal_token().status = 0
    b.gm.update_goals()


def goal_sleep_execute(b, g):
    """GoalSleep::Execute 0x004E8E50 (sp1 the bed or g_EmptySprite, a28 == 1: very tired; mode
    +0x3C, dword table 0x004E9494): **+0x139 = 0**.
    Status 0: +0x138 = 1; holding a mouse (GetWhatThisSpriteIsHolding1 + IsThisAMouse) ->
    DetachSprites(-1, 0x29A).  sp1 not g_EmptySprite, hosted by the area itself and mode < 3 ->
    plan 0x51 SleepOnSprite, mode 2 (bed); else plan 0x36 Metascript, plan a2c = a30 = 0; goal a2c
    == 1 and mode 1 -> mode 2; not carrying (+0x4904 == -1), not GetIsDependent and mode < 1 ->
    mode 1.  Mode 0: plan 0x23 GoToSprite, plan sp1 = goal sp1, plan sp2 = the pet whose token is
    +0x4904 (else +0x4906), a28 = 1, a30 = 1, a2c = +0x3E08 / 2.  1: a28 = 0x1BA.  2: a30 = goal
    a30, a28 = (goal a28 == 1 ? 0x1C1 : 0x1BE) on a bed, (0x1C0 : 0x1BD) else.  3: a28 = 0x1C7.
    Status 3: mode 0 -> 1, restart; 1 -> crand(100) < (dog 60 / cat 90) -> mode 2, restart; 3 ->
    5; 2: GetTraitValue2(self, 1) >= 70 and crand(100) < 30 and a dog -> AddGoal(SleepWalk 0x59,
    this priority, empty, empty) and return; else bio0 = GetPetBiorhythm2(self, 0), m =
    MapTraitToRange(0, 90, 50) (a28 == 1) / (0, 75, 40): (bio0 < m and crand(100) < 50) or bio0 >
    90 -> mode 3; restart.  Status 4 -> 5."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        held = b.get_what_this_sprite_is_holding1(b.sprite)
        if b.is_this_a_mouse(held):
            b.detach_sprites(-1, 0x29A)
        bed = g.sp1 is not EMPTY and b.is_sprite_directly_in_area(g.sp1) and g.f3C < 3
        pt = g.pt
        if bed:
            pt.plan = PLAN_SLEEP_ON_SPRITE
            g.f3C = 2
        else:
            pt.plan = GE.PLAN_METASCRIPT
            pt.a2c = 0
            pt.a30 = 0
            if g.a2c == 1 and g.f3C == 1:
                g.f3C = 2
            if b.f4904 == -1 and not b.get_is_dependent() and g.f3C < 1:
                g.f3C = 1
        m = g.f3C
        if m == 0:
            pt.plan = PLAN_GO_TO_SPRITE
            pt.sp1 = g.p1
            # PORT: g_PetSpriteList scans by token (+0x3698): find_pet_by_dependent_id (None)
            if b.f4904 != -1:
                pt.sp2 = GM.null_if_none(b.find_pet_by_dependent_id(b.f4904))
            else:
                pt.sp2 = GM.null_if_none(b.find_pet_by_dependent_id(getattr(b, 'f4906', -1)))
            pt.a28 = 1
            pt.a30 = 1
            pt.a2c = cdiv(b.f3E08, 2)
        elif m == 1:
            pt.a28 = 0x1BA
        elif m == 2:
            pt.a30 = g.a30
            if bed:
                pt.a28 = 0x1C1 if g.a28 == 1 else 0x1BE
            else:
                pt.a28 = 0x1C0 if g.a28 == 1 else 0x1BD
        elif m == 3:
            pt.a28 = 0x1C7
        return
    if g.status == 3:
        m = g.f3C
        if m == 0:
            g.f3C = 1
        elif m == 1:
            dog = b.get_adj_value(1) == 1
            if crand(b.rng, 100) < (0x3C if dog else 0x5A):
                g.f3C = 2
        elif m == 3:
            g.status = 5
            return
        else:
            if (b.get_trait_value2(b.sprite, 1) >= 0x46 and crand(b.rng, 100) < 0x1E
                    and b.get_adj_value(1) == 1):
                b.gm.add_goal(GM.GoalToken(GOAL_SLEEP_WALK, g.priority, EMPTY, EMPTY, -1, -1, -1))
                return
            bio = b.get_pet_biorhythm2(0)
            if g.a28 == 1:
                t = b.map_trait_to_range(0, 0x5A, 0x32)
            else:
                t = b.map_trait_to_range(0, 0x4B, 0x28)
            if (bio < t and crand(b.rng, 100) < 0x32) or bio > 0x5A:
                g.f3C = 3
        _restart_goal(b)
        return
    if g.status == 4:
        g.status = 5


def goal_hairball_execute(b, g):
    """GoalHairball::Execute 0x004DDEE0: **+0x139 = 0**.  Status 0: DetachSprites(-1, 0x29A),
    plan 0x26 Hairball (+0x138 not set).  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        b.detach_sprites(-1, 0x29A)
        g.pt.plan = PLAN_HAIRBALL
        return
    _status_3_4_done(g)


def _simple_execute(plan):
    def execute(b, g):
        g.f139 = 1
        if g.status == 0:
            g.f138 = 1
            g.pt.plan = plan
            return
        _status_3_4_done(g)
    return execute


def goal_roll_on_ground_execute(b, g):
    """GoalRollOnGround::Execute 0x004E6720: +0x139 = 1; status 0: +0x138 = 1, plan 0x4A; status
    3 / 4 -> 5.  No draws."""
    _simple_execute(PLAN_ROLL_ON_GROUND)(b, g)


def goal_run_around_execute(b, g):
    """GoalRunAround::Execute 0x004E6C50: +0x139 = 1; status 0: +0x138 = 1, plan 0x4B (the
    plan's a28 is the goal's only through AddGoal's copy: the Filter's 0x24); status 3 / 4 -> 5."""
    _simple_execute(PLAN_RUN_AROUND)(b, g)


def goal_sun_yourself_execute(b, g):
    """GoalSunYourself::Execute 0x004EC1B0: +0x139 = 1; status 0: +0x138 = 1, plan 0x60; status 3
    / 4 -> 5."""
    _simple_execute(PLAN_SUN_YOURSELF)(b, g)


def goal_watch_clouds_execute(b, g):
    """GoalWatchClouds::Execute 0x004EE880: +0x139 = 1; status 0: +0x138 = 1, plan 0x6D; status 3
    / 4 -> 5."""
    _simple_execute(PLAN_WATCH_CLOUDS)(b, g)


def goal_eat_execute(b, g):
    """GoalEat::Execute 0x004DA270 (sp1 the food; mode +0x3C, dword table 0x004DA538): +0x139 = 1.
    Status 0: ++(+0x134) > 3 -> +0x138 = 1, plan 0x36 Metascript with a28 = 0x1F3, a2c = 1, a30
    = 0 (give up; return).  sp1 NULL / g_EmptySprite -> 5; in a strong container (vslot 0x360)
    and not rooted (sp1 vslot 0x264) -> 5.  Mode: in a container (vslot 0x35C) and not rooted ->
    0; not MeetFoodFinickinessRequirement (vslot 0x4C0) -> 4; GetIsEatableSizeObject (vslot
    0x8FC) -> 3; held at the mouth (+0x330C == sp1) -> 2; else 1.
     0 -> plan 0x61 SwatSprite.
     1 -> ResetStack(1, 5); CanISnagHang (true), sp1 held by the cursor (vslot 0x334) and
          g_ShlGlobals+0x30 -> plan 0x54 SnagHangFromSprite; else a cat (adj 1 == 0) plan 0x5D
          StalkAttackSprite, any other species plan 0x41 PickUpSprite; a28 = 0, a2c = 1.
     2 -> plan 0x18 EatCapturedSprite.  3 -> plan 0x19 EatDrinkFromBowl.
     4 -> +0x138 = 1; ftol(difftime(time(NULL), +0x4920)) < 30 -> plan 0x61 SwatSprite, else plan
          0x57 SnubSprite (+0x4920: PlanSnubSpriteFinicky 0x00506E00 writes time(); PORT None =
          never, i.e. the ctor's 0).
    Status 3: plan 0x41 -> 5; mode >= 2 -> 5; +0x134 > 3 and crand(100) < 50 -> 5 (the only
    draw, 0x004DA321); else +0x134 = 0, the active goal's status 0 + UpdateGoals.  Status 4: sp1
    held by the cursor and GetCurrentGoalOf(0x67 TrainTricks, sp1, NULL, 0) (vslot 8) -> 5; else
    the active goal's status 0 + UpdateGoals."""
    g.f139 = 1
    if g.status == 0:
        g.f134 += 1
        if g.f134 > 3:
            g.f138 = 1
            g.pt.plan = GE.PLAN_METASCRIPT
            g.pt.a28 = 0x1F3
            g.pt.a2c = 1
            g.pt.a30 = 0
            return
        sp = g.sp1
        if sp is None or sp is EMPTY:
            g.status = 5
            return
        if b.is_sprite_in_strong_container1(sp) and not _rooted(sp):
            g.status = 5
            return
        if b.is_sprite_in_container1(sp) and not _rooted(sp):
            g.f3C = 0
        elif not b.meet_food_finickiness_requirement(sp):
            g.f3C = 4
        elif b.get_is_eatable_size_object(sp):
            g.f3C = 3
        elif b.vm_sprite_330C() is sp:
            g.f3C = 2
        else:
            g.f3C = 1
        m = g.f3C
        pt = g.pt
        if m == 0:
            pt.plan = GE.PLAN_SWAT_SPRITE
        elif m == 1:
            b.reset_stack(1, 5)
            if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(sp) and b.vm.env.shl_30:
                pt.plan = GE.PLAN_SNAG_HANG_FROM_SPRITE
            else:
                pt.plan = GE.PLAN_PICK_UP_SPRITE if b.get_adj_value(1) != 0 else GE.PLAN_STALK_ATTACK_SPRITE
            pt.a28 = 0
            pt.a2c = 1
        elif m == 2:
            pt.plan = PLAN_EAT_CAPTURED_SPRITE
        elif m == 3:
            pt.plan = PLAN_EAT_DRINK_FROM_BOWL
        elif m == 4:
            g.f138 = 1
            t = getattr(b, 'f4920', SNUB_NEVER)
            if t is not SNUB_NEVER and int(float(b.time_now() - t)) < 0x1E:
                pt.plan = GE.PLAN_SWAT_SPRITE
            else:
                pt.plan = PLAN_SNUB_SPRITE
        return
    if g.status == 3:
        if g.pt.plan == GE.PLAN_PICK_UP_SPRITE or g.f3C >= 2:
            g.status = 5
            return
        if g.f134 > 3 and crand(b.rng, 100) < 0x32:
            g.status = 5
            return
        g.f134 = 0
        _restart_goal(b)
        return
    if g.status == 4:
        if (b.is_sprite_being_held_by_cursor1(g.sp1)
                and b.gm.get_current_goal_of(GOAL_TRAIN_TRICKS, g.sp1, None, 0) is not None):
            g.status = 5
            return
        _restart_goal(b)


GOAL_EXECUTES = {GOAL_EAT: goal_eat_execute,
                 GOAL_SLEEP: goal_sleep_execute, GOAL_HAIRBALL: goal_hairball_execute,
                 GOAL_ROLL_ON_GROUND: goal_roll_on_ground_execute,
                 GOAL_RUN_AROUND: goal_run_around_execute,
                 GOAL_SUN_YOURSELF: goal_sun_yourself_execute,
                 GOAL_WATCH_CLOUDS: goal_watch_clouds_execute}


def merge_into(PB):
    """goalexec.merge_into(PB), then this module's mixin (only what Brain lacks; OVERRIDES is
    OVERRIDES: the real MeetFoodFinickinessRequirement) and dicts.  Call before any Brain is started; then b.init_goalexec()."""
    GE.merge_into(PB)
    for k, v in vars(GoalSoloMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

# name: (goal, sp1, sp2, lnz, scene, (a28, a2c, a30) as the Filter gives them, trait forcing)
SOLO_GOALS = {
    'sleep': (GOAL_SLEEP, None, None, GE.CALICO, 'Family_Room', (0, -1, -1), ()),
    'sleep-tired': (GOAL_SLEEP, None, None, GE.CALICO, 'Family_Room', (1, -1, -1), ()),
    'sleep-dog': (GOAL_SLEEP, None, None, GE.BULLDOG, 'Family_Room', (0, -1, -1), ()),
    'sleep-pillow': (GOAL_SLEEP, 'toy:Blue Tasselled Pillow@600,560', None, GE.CALICO, 'Family_Room',
                     (0, -1, -1), ()),
    'hairball': (GOAL_HAIRBALL, None, None, GE.CALICO, 'Family_Room', (-1, -1, -1), ()),
    'roll': (GOAL_ROLL_ON_GROUND, None, None, GE.BULLDOG, 'Beach', (-1, -1, -1), ()),
    'runaround': (GOAL_RUN_AROUND, None, None, GE.CALICO, 'Beach', (-1, -1, -1), ()),
    # the Filter's z run (a28 = 0x24) never reaches the plan: UpdateGoals' PlanToken::Initialize
    # sets the plan's a28 to -1 and GoalRunAround::Execute does not copy it (docs/reverse-engineering/notes/goalsolo.md)
    'runaround-z': (GOAL_RUN_AROUND, None, None, GE.BULLDOG, 'Beach', (0x24, -1, -1), ()),
    'sun': (GOAL_SUN_YOURSELF, None, None, GE.CALICO, 'Beach', (-1, -1, -1), ()),
    'clouds': (GOAL_WATCH_CLOUDS, None, None, GE.CALICO, 'Beach', (-1, -1, -1), ()),
    # Eat (the Filter's sp1, sp2 g_EmptySprite, args -1) on the Kitchen's bowls (product 2: all four)
    'eat': (GOAL_EAT, 'toy:Green Cat Food Bowl', None, GE.CALICO, 'Kitchen', (-1, -1, -1), ()),
    'eat-dog': (GOAL_EAT, 'toy:Gray Dog Food Bowl', None, GE.BULLDOG, 'Kitchen', (-1, -1, -1), ()),
    'drink': (GOAL_EAT, 'toy:Brown Water Bowl', None, GE.CALICO, 'Kitchen', (-1, -1, -1), ()),
    'drink-dog': (GOAL_EAT, 'toy:White Water Bowl', None, GE.BULLDOG, 'Kitchen', (-1, -1, -1), ()),
}
# test-only scene additions made before the pet: (run)
SOLO_PREP = {
    'sleep-pillow': lambda run: run.make_toy('Blue Tasselled Pillow', (600, 560)),
}
# a longer run for the variants whose sleep lasts (sleep-pillow seed 1: the bed's sleep script and
# the wake script 0x1C7 run ~1300 ticks each, SCP loops with rand counts; it ends at t2911)
SOLO_TICKS = {'sleep': 4000, 'sleep-tired': 6000, 'sleep-dog': 4000, 'sleep-pillow': 4000}


def _trace_draws(rng, log):
    """Wrap rng.rand to log (who, value): `who` = the function of this module, of goalexec or of
    the bowls (toybeh/_sprite_bowl) that drew (through crand / rand2 / PickFrom2 / percentChance
    / refill_timer), None for the others."""
    import toybeh._sprite_bowl as BOWL
    orig = rng.rand
    gs = sys.modules.get('goalsolo')       # petbrain's import (this file runs as __main__)
    mods = (globals(), vars(GE), vars(BOWL)) + ((vars(gs),) if gs is not None else ())

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'rand', 'percent_chance', 'rand2',
                                                       'refill_timer'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and any(f.f_globals is m for m in mods) else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest_solo(name, seed=1, ticks=2500, warm=3, cursor=(600, 560), verbose=True):
    """Force goal `name` (SOLO_GOALS) on a pet in its scene and run until it leaves slot 0."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, sp1, sp2, lnz, scene, args, forced = SOLO_GOALS[name]
    run = SA.SceneRun(scene, None, seed)
    if name in SOLO_PREP:
        SOLO_PREP[name](run)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = pet.brain
    b.init_goalexec()
    b.know_run_toys()
    if forced:
        mt = b.map_trait_to_range

        def map_trait_to_range(trait, lo, hi):
            return 100 if trait in forced else mt(trait, lo, hi)
        b.map_trait_to_range = map_trait_to_range
    b.cursor_rect = [cursor[0] - 16, cursor[1] - 16, cursor[0] + 16, cursor[1] + 16]
    for _ in range(warm):
        run.step()
    draws = []
    _trace_draws(b.rng, draws)
    nev = len(b.vm.events)
    nrun = len(run.events)
    sp1 = GE._selftest_sprite(b, sp1)
    sp2 = GE._selftest_sprite(b, sp2)
    b.gm.add_goal(GM.GoalToken(goal, 100, sp1, sp2, *args))
    g = b.gm.goals[0]
    d_add = len(draws)
    out = {'goal': name, 'seed': seed, 'added': g.goal == goal, 'plans': [], 'states': [],
           'end': None, 'draws': 0}
    if verbose:
        print('== %s (goal %d, %s, %s) seed %d: slot 0 = goal %d prio %d status %d plan %d | AddGoal '
              'draws %s' % (name, goal, lnz.split('/')[1], scene, seed, g.goal, g.priority, g.status,
                            g.pt.plan, GE._fmt_draws(draws)))
    last = None
    for t in range(ticks):
        d0 = len(draws) if t else d_add
        if t:
            run.step()
        g = b.gm.goals[0]
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b.sm.cur)
        if t == 0:
            raw = b.vm.events[nev:]
            nev = len(b.vm.events)
        else:
            raw = [list(a) for (_tk, _id, what, a) in run.events[nrun:] if what == 'pet'][nev:]
            nev = 0
            nrun = len(run.events)
        evs = [e for e in raw if e and e[0] == 'brain' and e[1] not in GE.QUIET_EVENTS]
        for e in evs:
            if e[1] == 'newState':
                out['states'].append(e[2])
        if g.goal == goal and g.pt.plan not in out['plans']:
            out['plans'].append(g.pt.plan)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d goal %3d st %d mode %d plan %3d step %2d.%d state %2d | %s | draws %s' % (
                t, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4),
                b.sm.cur, ' '.join(GE._fmt_ev(e) for e in evs if e[1] != 'newState'),
                GE._fmt_draws(draws[d0:])))
        last = key
        if t and g.goal != goal:
            out['end'] = t
            break
    out['draws'] = len(draws)
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


# clouds: since the walks steer (790fb33) seeds 1..4 all arrive (they used to circle); seed 4 kept.
# runaround-z (a Bulldog): its z branch is dead from the goal (docs/reverse-engineering/notes/goalsolo.md); seeds 1..4 end.
SOLO_DEFAULT_SEEDS = {'clouds': (4,), 'eat-dog': (2,)}
SOLO_NOT_DEFAULT = ('runaround-z',)


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    runs = [(n, sd) for n in (names or [k for k in SOLO_GOALS if k not in SOLO_NOT_DEFAULT])
            for sd in (seeds or SOLO_DEFAULT_SEEDS.get(n, (1,)))]
    ok = True
    for name, seed in runs:
        r = selftest_solo(name, seed, SOLO_TICKS.get(name, 2500))
        print('  -> added %s, plans %s, states %s, ended at tick %s, %d draws' % (
            r['added'], r['plans'], r['states'], r['end'], r['draws']))
        if not r['added'] or r['end'] is None:
            ok = False
    print('OK' if ok else 'SOME GOAL DID NOT RUN TO ITS END')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
