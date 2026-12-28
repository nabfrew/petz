#!/usr/bin/env python3
"""The solo goals that still ended at once (docs/reverse-engineering/notes/goalsolo2.md), their plans, and the two event
handlers that start them.  Mirror: faithful/goalsolo2.js.  Transcribed from the disassembly of
`Petz 4.exe`:

  goals   0x3A GoalMetascript::Execute 0x004E1100, 0x12 GoalClothed::Execute 0x004D8DA0,
          0x4A GoalPushWithNose::Execute 0x004E4F30, 0x59 GoalSleepWalk::Execute 0x004E96C0
          (mode table 0x004E9A78), 0x00 GoalActNeglected::Execute 0x004D3FB0,
          0x15 GoalDefendMe::Execute 0x004D94B0, 0x33 GoalLonely::Execute 0x004DFF50,
          0x13 GoalComfortPet::Execute 0x004D91C0, 0x6B GoalWatchObject::Execute 0x004EEFF0,
          0x5E GoalSpraySprite::Execute 0x004EADE0; 0x0C GoalCatNap::Execute 0x004D6780,
          0x2E GoalInBasket::Execute 0x004DF110, 0x4E GoalRideOnSprite::Execute 0x004E62B0,
          0x31 GoalJumpThroughHoop::Execute 0x004DFC90, 0x2A GoalHoardSprites::Execute 0x004DE210,
          0x66 GoalTossSpriteWithPet::Execute 0x004ED3F0
  plans   0x00 PlanActNeglected::Execute 0x004F0300, 0x14 PlanDefendMe::Execute 0x004F55D0,
          0x2F PlanLonely::Execute 0x004FBC50 (table 0x004FC120), 0x13 PlanComfortPet::Execute
          0x004F5210 (byte table 0x004F5550, dword table 0x004F5520), 0x5A PlanSpraySprite::
          Execute 0x00507540 (byte table 0x0050775C, dword table 0x00507744), 0x17 PlanDropZone::
          Execute 0x004F6370 (tools/hostchar.py's transcription, registered here too: SleepWalk
          uses it outside the travel scenes; setdefault, so hostchar's own stays when loaded);
          0x0D PlanCatNap 0x004F38D0, 0x29 PlanInBasket 0x004FA5B0, 0x49 PlanRideOnSprite
          0x00502E10, 0x2C PlanJumpThroughHoop 0x004FB5D0, 0x28 PlanHoardSprites 0x004FA400,
          0x25 PlanGuardSprites 0x004F9C70, 0x63 PlanTossSpriteWithPet 0x00509CC0
  states  0x1C StateJumpOnAndRideSprite 0x00499300, 0x4F StateTosser 0x00496C00, 0x50 StateTossee
          0x00496E20, 0x51 StateTosseeCatch 0x00497000 (the basket states 0x27..0x2A: TBD)
  events  PetSprite::EventClothed 0x0049D3A0 (vslot 0x798), PetSprite::EventBackgroundChange
          0x0049D020 (vslot 0x790): goalevent.EVENT_HANDLERS entries
  helper  PetSprite::GetCloseToy 0x0051D920 (vslot 0x954): `get_close_toy(b, exclude)` (module
          function: goalfilters' FilterMixin stand-in, which FierceInfant's Filter calls, is left
          as it is: see docs/reverse-engineering/notes/goalsolo2.md)
  (their Filters are tools/goalfilters.py's)

The other goals of the list in docs/reverse-engineering/notes/goalsolo2.md are not here: their plans / states are not
transcribed (porting only the Execute would leave the pet stuck in an unported plan instead of
ending the goal at once), they are dead code, or they belong to modes the port does not have.

Every rand() draw, in order:
  GoalClothed 0: crand(100) < 25 (only when IFeelOKAbout(sp1), not IFeelFinickyAbout(sp1), trait
      9 <= 75 and trait 6 < 10).
  GoalSleepWalk 0 mode 1: GetCloseToy's percentChance(90) per toy in reach (up to 9 calls), then
      crand(100) < 60 (with a toy); rand2(-30, 30) x, rand2(-30, 30) y (the drop point).
      3: mode 4 crand(100) < 10; mode 2 crand(100) >= 50.
  PlanActNeglected 0.0: crand(100) >= 50 (UAction 0x43 / 0x42; only when turned away by >= 0x60);
      1.0: PickFrom2(0x10, 0x11) (the banner).
  PlanLonely 0.0: rand2(-10, 10); 1.2 crand(100) < 75 (from the third time on).
  PlanComfortPet 0.2 / 2.2 / 12.2: crand(100) < 50.
  PlanSpraySprite 1.0: rand2(0x20, 0x40) (+0x3C88).
  PlanDropZone: none.
  The second batch's (CatNap .. TossSpriteWithPet): in each function's docstring and
  docs/reverse-engineering/notes/goalsolo2.md "The second batch".

Conventions as tools/goalexec.py / goalmore.py; SoloTwoMixin holds the PetSprite members.

Self-test: `python tools/goalsolo2.py [variant ...] [seed ...]`.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalmore as GMO  # noqa: E402
import locomote as LM  # noqa: E402
import petsensors as PS  # noqa: E402
import banner as BN  # noqa: E402
import spritesearch as SS  # noqa: E402
from goalexec import crand, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402

GOAL_ACT_NEGLECTED = 0x00
GOAL_CAT_NAP = 0x0C
GOAL_CLOTHED = 0x12
GOAL_COMFORT_PET = 0x13
GOAL_DEFEND_ME = 0x15
GOAL_GO_TO_SPRITE = 0x23
GOAL_HOARD_SPRITES = 0x2A
GOAL_LURE_MOUSE = 0x37
GOAL_IN_BASKET = 0x2E
GOAL_JUMP_THROUGH_HOOP = 0x31
GOAL_LONELY = 0x33
GOAL_METASCRIPT = 0x3A
GOAL_PUSH_WITH_NOSE = 0x4A
GOAL_RIDE_ON_SPRITE = 0x4E
GOAL_SLEEP_WALK = 0x59
GOAL_SPRAY_SPRITE = 0x5E
GOAL_TOSS_SPRITE_WITH_PET = 0x66
GOAL_WATCH_OBJECT = 0x6B

PLAN_ACT_NEGLECTED = 0x00
PLAN_CAT_NAP = 0x0D
PLAN_COMFORT_PET = 0x13
PLAN_DEFEND_ME = 0x14
PLAN_DROP_ZONE = 0x17
PLAN_FOLLOW_SPRITE = 0x1E
PLAN_GO_TO_SPRITE = 0x23
PLAN_GUARD_SPRITES = 0x25
PLAN_HOARD_SPRITES = 0x28
PLAN_IN_BASKET = 0x29
PLAN_JUMP_THROUGH_HOOP = 0x2C
PLAN_LONELY = 0x2F
PLAN_METASCRIPT = 0x36
PLAN_PICK_UP_SPRITE = 0x41
PLAN_PUSH_WITH_NOSE = 0x46
PLAN_RIDE_ON_SPRITE = 0x49
PLAN_SNAG_HANG_FROM_SPRITE = 0x54
PLAN_SPRAY_SPRITE = 0x5A
PLAN_SWAT_SPRITE = 0x61
PLAN_TOSS_SPRITE_WITH_PET = 0x63
PLAN_LURE_MOUSE = 0x32

ST_JUMP_ON_AND_RIDE_SPRITE = 0x1C
ST_JUMP_INTO_BASKET = 0x27
ST_PEEK_FROM_BASKET = 0x28
ST_END_PEEK_FROM_BASKET = 0x29
ST_JUMP_OUT_OF_BASKET = 0x2A
ST_TOSSER, ST_TOSSEE, ST_TOSSEE_CATCH = 0x4F, 0x50, 0x51

DETACH_ALL = 0x29A
C_HAUL_DISTANCE = 0x96                 # PetSprite::cHaulDistance 0x0059EF48
EV_COMFORT = 0x1F                      # PlanComfortPet: to the other pet, from the young one
EV_CLOTHED_ON, EV_CLOTHED_OFF = 0xF, 0x10


def _brain(sp):
    return PS.brain_of(sp)


def _cursor_wiggles(b):
    """g_CursorSprite+0x3CC4 (tools/cursorsprite.py mirrors it into run.vars['cursorWiggles'])."""
    return b.pet.run.vars.get('cursorWiggles', 0)


class SoloTwoMixin:
    """PetSprite members of the goals here."""

    def get_close_toy(self, sp):
        """PetSprite::GetCloseToy 0x0051D920 (vslot 0x954): the module's get_close_toy, replacing
        goalfilters' stand-in (OVERRIDES)."""
        return get_close_toy(self, sp)

    def get_other_pet_in_basket(self, sp):
        """PetSprite::GetOtherPetInBasket 0x00494830 (vslot 0x494)(AlpoSprite *sp): GetOtherSuitable-
        Pet (vslot 0x428) finds none -> NULL; else that pet when its GetIsInside(sp) (vslot 0x1C0)
        holds, else NULL.  No draws."""
        o = self.get_other_suitable_pet()
        if o is None:
            return None
        return o if get_is_inside(self, o, sp) else None

    def is_sprite_in_this_container2(self, sp, cont):
        """CharacterSprite::IsSpriteInThisContainer2 0x0052F0B0 (vslot 0x364)(sp, container): (its
        DebugLog "a crappy old function"); both non-NULL and sp->GetIsInside(container)."""
        if sp is None or cont is None:
            return False
        return get_is_inside(self, sp, cont)

    def in_basket3(self, basket, jump_in, end_peek):
        """PetSprite::InBasket3 0x0048E9D0 (vslot 0x680)(AlpoSprite *, bool, bool): the active
        goal's priority (+0x38) = 100, PrintOutGoals (GoalManager vslot 0x28), +0x4B20 = basket
        (XTSmartPtr +0x4B14), ResetStack(0, 5) (vslot 0x84); end_peek -> NewState(0x29
        EndPeekFromBasket); jump_in -> 0x27 JumpIntoBasket; +0x3E88 (the peek type) == 1 -> 0x28
        PeekFromBasket; else 0x29 (the basket states: tools/petbasket.py)."""
        self.gm.active_goal_token().priority = 100
        self.gm.print_out_goals()
        self.f4B20 = basket
        self.reset_stack(0, 5)
        if end_peek:
            self.new_state(ST_END_PEEK_FROM_BASKET)
        elif jump_in:
            self.new_state(ST_JUMP_INTO_BASKET)
        elif getattr(self, 'f3E88', 0) == 1:
            self.new_state(ST_PEEK_FROM_BASKET)
        else:
            self.new_state(ST_END_PEEK_FROM_BASKET)

    def determine_distance(self, p1, p2):
        """PetSprite::DetermineDistance 0x0051CDB0 (vslot 0x940)(XTPoint, XTPoint): |dx|^2 + |dy|^2
        (32-bit, read as an unsigned 64-bit fild), sqrt, rounded (ftol, +1 when the rest >= 0.5)."""
        dx = abs(p1[0] - p2[0])
        dy = abs(p1[1] - p2[1])
        return _round_half_away(math.sqrt(float((dx * dx + dy * dy) & 0xFFFFFFFF)))

    def put_utility_at_mouse_hole(self):
        """PetSprite::PutUtilityAtMouseHole 0x0051CAF0 (vslot 0x930): +0x4AF0 to one of the area's
        lairs [draw], on the horizon + 1 below its middle; False in the screen saver, without a lair
        or offscreen."""
        from mice import lair_list
        run = self.pet.run
        lairs = lair_list(run)
        if getattr(self.shl, 'f2B', 0) or len(lairs) < 1:
            return False
        r = lairs[crand(self.rng, len(lairs))]['rect']
        x = GM.c_div(r[0] + r[2], 2)
        y = self.area_horizon_at(x, GM.c_div(r[1] + r[3], 2)) + 1
        L, T, R, B = run.playpen
        if x < L or x >= R or y < T or y >= B:
            return False
        self.f4AF0.place(x, y)
        return True

    def get_point_near_mouse_hole(self):
        """PetSprite::GetPointNearMouseHole 0x0051CBD0 (vslot 0x938): 0x32 below +0x4AF0, 3 x +0x3E08
        to the side with room for it (both: a draw); None without room."""
        x, y = self.draw_point(self.f4AF0)
        L, _, R, _ = self.pet.run.playpen
        d = self.f3E08 * 3
        if x - L > d:
            return (LM.pick_from2(self, d, -d) + x if R - x > d else x - d), y + 0x32
        return (x + d, y + 0x32) if R - x > d else None

    def are_any_mice_out(self, flag):
        """PetSprite::AreAnyMiceOut 0x0051CC80 (vslot 0x934): a mouse of the area not in its hole
        (state 1), nor, with the flag, peeking (2)."""
        return any(st != 1 and not (flag and st == 2) for st in map(self.sprite_state, self.mice_in_area()))

    def get_hoarding_sprite(self):
        """PetSprite::GetHoardingSprite 0x0051CE70 (vslot 0x93C): m = AdjMatch(adj 0 == 6, adj 2 !=
        0x1B, adj 2 != 0x10, adj 8 <= 0x63).  IsShelfHere0 (vslot 0x354) and percentChance(0x32)
        (vslot 0x2BC) [draw, only with the shelf] -> the case's GetHostList(m); those not in a strong
        container (vslot 0x360) -> one of them, l[(rand() >> 2) % n] [draw].  Else (none) the list
        cleared, Area_CollectHosts(m); those farther than cHaulDistance (0x0059EF48 = 150) from the
        haul-to point +0x4908 / +0x490C (DetermineDistance of GetSpriteLocation1) -> one of them
        [draw]; none -> NULL."""
        m = _adj((0, 0, 6), (2, 3, 0x1B), (2, 3, 0x10), (8, 2, 0x63))
        lst = []
        if self.is_shelf_here() and self.percent_chance(0x32):
            _case_list(self, lst, m)
        ok = [sp for sp in lst if not self.is_sprite_in_strong_container1(sp)]
        if ok:
            return ok[crand(self.rng, len(ok))]
        lst = []
        _area_list(self, lst, m)
        haul = getattr(self, 'f4908', None) or (0, 0)        # PORT: the zero-filled ctor's (0, 0)
        far = [sp for sp in lst if self.determine_distance(self.get_sprite_location1(sp), haul) > C_HAUL_DISTANCE]
        if not far:
            return None
        return far[crand(self.rng, len(far))]

    def toss_sprite_with_pet2(self, sp1, sp2):
        """PetSprite::TossSpriteWithPet2 0x0048FDA0 (vslot 0x700)(AlpoSprite *toy, AlpoSprite *pet):
        +0x4B30 = pet, ResetStack(0, 5); toy set and AmIAttachedToSprite1(toy) (vslot 0x370) ->
        +0x4B20 = toy, NewState(0x4F) StateTosser; else +0x4B20 = GetWhatThisSpriteIsHolding1(pet)
        (vslot 0x344), NewState(0x50) StateTossee.  No draws."""
        self.f4B30 = sp2
        self.reset_stack(0, 5)
        if sp1 is not None and self.am_i_attached_to_sprite1(sp1):
            self.f4B20 = sp1
            self.new_state(ST_TOSSER)
            return
        self.f4B20 = self.get_what_this_sprite_is_holding1(sp2)
        self.new_state(ST_TOSSEE)

    def ride_on_sprite1(self, sp):
        """PetSprite::RideOnSprite1 0x0048F960 (vslot 0x6E0): ResetStack(1, 5) (vslot 0x84),
        +0x4B20 = sp (XTSmartPtr +0x4B14), NewState(0x1C StateJumpOnAndRideSprite)."""
        self.reset_stack(1, 5)
        self.f4B20 = sp
        self.new_state(ST_JUMP_ON_AND_RIDE_SPRITE)


def get_is_inside(b, sp, x):
    """AlpoSprite::GetIsInside 0x00521D40 (vslot 0x1C0)(AlpoSprite const &x) on sp: sp's host
    (+0x3B68) an Area -> false; the host (dynamic_cast<AlpoSprite>) is x -> true; else the host's
    GetIsInside(x) (up the host chain; a NULL host reads through NULL in the original: PORT false).
    No draws."""
    h = b.host_alpo_of(sp)
    while h is not None:
        if h is x:
            return True
        h = b.host_alpo_of(h)
    return False


# --------------------------------------------------------------------------------------------
# GetCloseToy

def get_close_toy(b, exclude):
    """PetSprite::GetCloseToy 0x0051D920 (vslot 0x954)(AlpoSprite *exclude): GetAllToys(1, NULL,
    &list, 1, 0) (vslot 0x388); reach = ftol(2.0 * +0x3E08).  For each toy in order: in a strong
    container (vslot 0x360) or held (GetSpriteHoldingSprite1, vslot 0x340) -> next; hosted by the
    area itself (+0x3B68 an Area) and GetDistanceToSprite1 <= reach -> percentChance(90) [draw]
    picks it; then (picked or not) adj 8 == 100 -> unpicked; picked: == exclude -> unpicked,
    else -> it.  None: NULL."""
    lst = b.get_all_toys(None, True, True)
    reach = int(2.0 * b.f3E08)
    for sp in lst:
        if b.is_sprite_in_strong_container1(sp):
            continue
        if b.get_sprite_holding_sprite1(sp) is not None:
            continue
        picked = False
        if b.host_alpo_of(sp) is None \
                and b.get_distance_to_sprite1(sp) <= reach:
            if b.percent_chance(0x5A):
                picked = True
        if b.get_adj_value_of(sp, 8) == 0x64:
            continue
        if picked and sp is not exclude:
            return sp
    return None


# --------------------------------------------------------------------------------------------
# goals

def goal_metascript_execute(b, g):
    """GoalMetascript::Execute 0x004E1100 (goal 0x3A; Filter 0x004E10F0 returns 0: explicit only):
    +0x139 = 1; status 0 -> plan 0x36 with the goal's a28 / a2c / a30 (+0x138 left as it is);
    status 3 / 4 -> the active goal's status 5 (GoalManager vslot 0xC).  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.a28, g.pt.a2c, g.pt.a30 = g.a28, g.a2c, g.a30
        g.pt.plan = PLAN_METASCRIPT
    elif 2 < g.status <= 4:
        b.gm.active_goal_token().status = 5


def goal_clothed_execute(b, g):
    """GoalClothed::Execute 0x004D8DA0 (goal 0x12; explicit only: EventClothed id 0xF): +0x139 =
    1.  Status 0: a newborn (vslot 0x45C) -> status 5; else +0x138 = 1, plan 0x36; t9 =
    GetTraitValue2(this, 9), t6 = GetTraitValue2(this, 6) (vslot 0x418); IFeelOKAbout(sp1) and not
    IFeelFinickyAbout(sp1) (vslots 0x7E0 / 0x7E4) and t9 <= 75 and (t6 >= 10 or crand(100) >= 25
    [draw]) -> UAction 0x17C; else GetTraitValue2(this, 7) < 50 -> 0x17D, else 0x17E; plan a2c =
    a30 = 0; goal sp1 = plan sp1 = g_EmptySprite.  Status 3 / 4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        if b.get_is_newborn():
            g.status = 5
            return
        g.f138 = 1
        g.pt.plan = PLAN_METASCRIPT
        t9 = b.get_trait_value2(b.sprite, 9)
        t6 = b.get_trait_value2(b.sprite, 6)
        ok = False
        if b.i_feel_ok_about(g.sp1) and not b.i_feel_finicky_about(g.sp1) and t9 <= 0x4B:
            ok = t6 >= 10 or crand(b.rng, 100) >= 0x19
        if ok:
            g.pt.a28 = 0x17C
        elif b.get_trait_value2(b.sprite, 7) < 0x32:
            g.pt.a28 = 0x17D
        else:
            g.pt.a28 = 0x17E
        g.pt.a2c = 0
        g.pt.a30 = 0
        g.sp1 = EMPTY
        g.pt.sp1 = EMPTY
    elif 2 < g.status <= 4:
        g.status = 5


def goal_push_with_nose_execute(b, g):
    """GoalPushWithNose::Execute 0x004E4F30 (goal 0x4A; Filter 0x004E4A70): +0x139 = 1.  Status 0:
    sp1 in a strong container (vslot 0x360) -> 5; else plan 0x46 (tools/goalexec.py); plan sp1 =
    the goal's sp2 when it is neither NULL nor g_EmptySprite, else the goal's sp1; plan sp2 = the
    goal's sp2; plan +0x58 = 0.  Status 3: EyesNormal (vslot 0x3BC), 5.  Status 4: 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        g.pt.plan = PLAN_PUSH_WITH_NOSE
        g.pt.sp1 = g.sp2 if g.sp2 is not EMPTY else g.sp1
        g.pt.sp2 = g.p2
        g.pt.f58 = 0
    elif g.status == 3:
        b.eyes_normal()
        g.status = 5
    elif g.status == 4:
        g.status = 5


def goal_sleep_walk_execute(b, g):
    """GoalSleepWalk::Execute 0x004E96C0 (goal 0x59; explicit only: GoalSleep's mode 2 adds it for
    a dog with trait 1 >= 70, tools/goalsolo.py): +0x139 = 0.
    Status 0: GetAdjValue(1) != 1 (not a dog) -> status 5.  EyesClosed (vslot 0x3C0), LookForward
    (0x3B0), +0x138 = 1, plan a28 / a2c / a30 = 0, plan -1; mode (+0x3C, table 0x004E9A78):
      0  plan 0x36, UAction 0x1C3 (lie down asleep)
      1  repeat: +0x134 += 1; >= 10 -> stop; sp = GetCloseToy(NULL) [draws]; until a toy.  No toy
         or crand(100) < 60 [draw] -> as mode 3.  Else +0x4BBC = sp; +0x4B80 = rand2(-30, 30) [draw]
         + (R - L) / 2 + L, +0x4B84 = rand2(-30, 30) [draw] + (B - T) / 2 + T (the playpen,
         g_ShlGlobals+0x2AC..+0x2B8); plan sp1 = goal sp1 = sp; plan 0x41 PickUpSprite, a2c = 0
      2  plan sp1 = goal sp1 = +0x4BBC; plan 0x17 DropZone (to +0x4B80), a28 = 0
      3  plan 0x36, UAction 0x1C2; goal a28 = 1
      4  plan 0x36, UAction 0x1C4
    Status 3: goal a28 == 1 -> a28 = 0, mode 4; else mode 4 -> crand(100) < 10 [draw] -> mode 3,
    else the active goal's status 5 (return); mode 2 -> crand(100) >= 50 [draw] ? 4 : 3; else
    mode + 1.  Then the active goal's status 0 and UpdateGoals (vslot 0x14).
    Status 4: the active goal's status 5."""
    g.f139 = 0
    st = g.status
    if st == 0:
        if b.get_adj_value(1) != 1:
            g.status = 5
            return
        b.eyes_closed()
        b.look_forward()
        g.f138 = 1
        g.pt.a28 = g.pt.a2c = g.pt.a30 = 0
        g.pt.plan = -1
        m = g.f3C
        if m == 0:
            g.pt.plan = PLAN_METASCRIPT
            g.pt.a28 = 0x1C3
        elif m == 1:
            sp = None
            while True:
                g.f134 += 1
                if g.f134 >= 10:
                    break
                sp = get_close_toy(b, None)
                if sp is not None:
                    break
            if sp is None or crand(b.rng, 100) < 0x3C:
                g.pt.plan = PLAN_METASCRIPT
                g.pt.a28 = 0x1C2
                g.a28 = 1
                return
            b.f4BBC = sp
            L, T, R, B = b.screen()
            x = GM.rand2(b, -0x1E, 0x1E) + GM.c_div(R - L, 2) + L
            y = GM.rand2(b, -0x1E, 0x1E) + GM.c_div(B - T, 2) + T
            b.f4B80 = (x, y)
            g.pt.sp1 = sp
            g.sp1 = sp
            g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a2c = 0
        elif m == 2:
            sp = getattr(b, 'f4BBC', None)
            g.pt.sp1 = sp
            g.sp1 = sp
            g.pt.a28 = 0
            g.pt.plan = PLAN_DROP_ZONE
        elif m == 3:
            g.pt.plan = PLAN_METASCRIPT
            g.pt.a28 = 0x1C2
            g.a28 = 1
        elif m == 4:
            g.pt.plan = PLAN_METASCRIPT
            g.pt.a28 = 0x1C4
    elif st == 3:
        if g.a28 == 1:
            g.a28 = 0
            g.f3C = 4
        elif g.f3C == 4:
            if crand(b.rng, 100) >= 10:
                b.gm.active_goal_token().status = 5
                return
            g.f3C = 3
        elif g.f3C == 2:
            g.f3C = 4 if crand(b.rng, 100) >= 0x32 else 3
        else:
            g.f3C += 1
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
    elif st == 4:
        b.gm.active_goal_token().status = 5


def goal_act_neglected_execute(b, g):
    """GoalActNeglected::Execute 0x004D3FB0 (goal 0; explicit only: GenerateNewGoal's neglect
    block, tools/goalmanager.py): +0x139 = 0; status 0: +0x138 = 1, plan 0, plan sp2 = plan sp1 =
    g_CursorSprite; status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_ACT_NEGLECTED
        g.pt.sp2 = b.cursor_sprite
        g.pt.sp1 = b.cursor_sprite
    elif 2 < g.status <= 4:
        g.status = 5


def goal_defend_me_execute(b, g):
    """GoalDefendMe::Execute 0x004D94B0 (goal 0x15; explicit only: HandleEvents adds it for a
    newborn on event 0x13 from another pet, tools/petsensors.py): +0x139 = 0; status 0: +0x138 =
    1, plan 0x14, plan sp2 = the goal's sp2; status 3 / 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_DEFEND_ME
        g.pt.sp2 = g.p2
    elif 2 < g.status <= 4:
        g.status = 5


def goal_lonely_execute(b, g):
    """GoalLonely::Execute 0x004DFF50 (goal 0x33; explicit only: EventCursor 0x31, the wiggled
    cursor, tools/goalevent.py): +0x139 = 1.  Status 0: +0x138 = 1; mode 0 -> plan 0x2F Lonely;
    mode 1 -> plan 0x1E FollowSprite with a28 = +0x3E08, a2c = 0x1F9, a30 = 0.  Status 3: mode >= 1
    -> 5; else mode + 1, the active goal's status 0, UpdateGoals.  Status 4: 5.  No draws."""
    g.f139 = 1
    st = g.status
    if st == 0:
        g.f138 = 1
        if g.f3C == 0:
            g.pt.plan = PLAN_LONELY
        elif g.f3C == 1:
            g.pt.plan = PLAN_FOLLOW_SPRITE
            g.pt.a28 = b.f3E08
            g.pt.a2c = 0x1F9
            g.pt.a30 = 0
    elif st == 3:
        if g.f3C >= 1:
            g.status = 5
            return
        g.f3C += 1
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
    elif st == 4:
        g.status = 5


def goal_comfort_pet_execute(b, g):
    """GoalComfortPet::Execute 0x004D91C0 (goal 0x13; Filter 0x004D90B0, context 0 MCI): +0x139 =
    1.  Status 0: +0x138 = 1, plan 0x13; a = AmIAnAdultToYou(sp2) (vslot 0x91C), c = sp2's
    AmIAnAdultToYou(this); both or neither -> status 5; else plan a28 = a.  Status 3 / 4 -> 5.
    No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_COMFORT_PET
        sp2 = g.sp2
        a = bool(b.am_i_an_adult_to_you(sp2))
        o = _brain(sp2)
        c = bool(o.am_i_an_adult_to_you(b.sprite)) if o is not None else False
        if a == c:
            g.status = 5
            return
        g.pt.a28 = int(a)
    elif 2 < g.status <= 4:
        g.status = 5


def goal_watch_object_execute(b, g):
    """GoalWatchObject::Execute 0x004EEFF0 (goal 0x6B; Filter 0x004EE910): +0x139 = 1.  Status 0:
    +0x138 = 1; mode 0 -> plan 0x23 GoToSprite, plan sp1 = the goal's sp1, a28 = 0, a2c = 2 *
    +0x3E08, a30 = 1; mode 1 -> LookAtSprite1(sp1) (vslot 0x6AC), plan 0x36 UAction 0x1CE, a2c =
    1, a30 = 0; another mode -> 5.  Status 3: mode 0 -> mode 1, the GoalManager's slot 0 status 0
    (+0x14 read directly), UpdateGoals; else 5.  Status 4: 5.  No draws."""
    g.f139 = 1
    st = g.status
    if st == 0:
        g.f138 = 1
        if g.f3C == 0:
            g.pt.plan = PLAN_GO_TO_SPRITE
            g.pt.sp1 = g.p1
            g.pt.a28 = 0
            g.pt.a2c = 2 * b.f3E08
            g.pt.a30 = 1
            return
        if g.f3C == 1:
            b.look_at_sprite1(g.sp1)
            g.pt.plan = PLAN_METASCRIPT
            g.pt.a28 = 0x1CE
            g.pt.a2c = 1
            g.pt.a30 = 0
            return
        st = 3                                    # (falls into the status-3 code: mode != 0 -> 5)
    if st == 3:
        if g.f3C != 0:
            g.status = 5
            return
        g.f3C = 1
        b.gm.goals[0].status = 0
        b.gm.update_goals()
    elif st == 4:
        g.status = 5


def goal_spray_sprite_execute(b, g):
    """GoalSpraySprite::Execute 0x004EADE0 (goal 0x5E; Filter 0x004EA840: sp1 the spray bottle,
    adj 2 == 0x1B, sp2 the pet to spray): +0x139 = 1.  Status 0: +0x138 = 1; sp1 in a strong
    container (vslot 0x360) -> 5; mode = in a container (vslot 0x35C) ? 0 : (+0x330C == sp1 ? 2 :
    1).  Mode 0: plan 0x61 SwatSprite (knock it down); 1: plan = CanISnagHang (vslot 0x3A0) and
    IsSpriteBeingHeldByCursor1(sp1) and g_ShlGlobals+0x30 ? 0x54 SnagHangFromSprite : 0x41
    PickUpSprite, a28 = a2c = 0; 2: plan 0x5A SpraySprite.  Status 3: mode < 2 -> the active
    goal's status 0, UpdateGoals; else 5.  Status 4: 5.  No draws."""
    g.f139 = 1
    st = g.status
    if st == 0:
        g.f138 = 1
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        elif b.f330C is not g.sp1:
            g.f3C = 1
        else:
            g.f3C = 2
        _carry_mode(b, g, PLAN_SPRAY_SPRITE)
    elif st == 3:
        if g.f3C >= 2:
            g.status = 5
            return
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
    elif st == 4:
        g.status = 5


def _case_list(b, lst, match):
    """Host::GetHostList(g_Case_ptr+0x3430, lst, match, 0) 0x0053D220: the case shelf's own children
    appended to lst (spritesearch.get_host_list; no case -> nothing)."""
    run = b.pet.run
    SS.get_host_list(SS.host_of(SS.CASE, run), lst, match, 0, run)


def _area_list(b, lst, match):
    """Area_CollectHosts 0x0048B340(g_CurrentArea, lst, match, 0, 0): the area's sprites appended
    to lst (the wrapper appends: the CatNap searches keep one list)."""
    lst.extend(b.area_collect_hosts(match, 0, 0))


def _adj(*terms):
    """An AdjMatch (EMatch 0, the ManyMatch(0) ctor 0x004CB120) with Append (adj, test, value)
    entries, inline as GoalCatNap::Execute builds them."""
    return SS.AdjMatch(SS.M_ALL, terms)


def goal_cat_nap_execute(b, g):
    """GoalCatNap::Execute 0x004D6780 (goal 0x0C; Filter 0x004D6440): **+0x139 = 0**.  One list
    (local, operator new(0) at entry) collects every search below: Area_CollectHosts and
    Host::GetHostList append, so a later FindSleepToy (vslot 0x8DC) also sees the earlier hits.
    Status 0: +0x138 = 1, plan -1; holding a mouse (GetWhatThisSpriteIsHolding1 + IsThisAMouse) ->
    DetachSprites(-1, 0x29A).
      mode 1: age (biorhythm 8, PetzInfo+0x9B0+0x160 vslot 0xC) <= PetzInfo::GetAdultAge 0x00556C70:
          area AdjMatch(2 == 2) (baskets) -> sp; sp NULL or crand(100) >= 90 [draw, only with sp]
          or carrying (+0x4904 != -1): IsShelfHere0 -> case list AdjMatch(2 == 2) -> sp; sp and
          crand(100) < 45 [draw, only with sp] and GetOtherPetInBasket(sp) (vslot 0x494) NULL ->
          mode 8; else (the area basket) GetOtherPetInBasket(sp) NULL -> mode 7.
        still mode 1: area AdjMatch(2 == 7) -> sp; sp NULL or crand(100) < 10 [draw, only with sp]
          -> area AdjMatch(2 == 0x12) -> sp.  sp NULL -> mode 2; else not held (vslot 0x340) ->
          goal sp1 = plan sp1 = sp, plan 0x41 PickUpSprite, a2c = 0 (held: plan stays -1).
      mode 2: IsShelfHere0 -> case AdjMatch(2 == 7); sp = FindSleepToy; sp NULL or crand(100) < 10
          [draw, only with sp] -> case AdjMatch(2 == 0x12) (no shelf test), sp = FindSleepToy.  NULL
          -> mode 3; else goal / plan sp1 = sp, plan 0x61 SwatSprite.
      mode 3: (sp from above NULL) area AdjMatch(0 == 6, 0x17 >= 75, 8 >= 75) -> sp; NULL -> mode
          4; else goal / plan sp1 = sp, plan 0xD CatNap.
      mode 4: the same AdjMatch, IsShelfHere0 -> case list; sp -> goal / plan sp1 = sp, plan 0x61;
          NULL -> mode 5.
      mode 7: goal / plan sp1 = sp, plan 0x29 InBasket, a28 = 0, byte plan+0x6C = 0.
      mode 8: goal / plan sp1 = sp, plan 0x61.
    Then a2c = a30 = 0 and (table 0x004D7734) mode 0: DetachSprites(-1, 0x29A), goal sp1 = NULL,
    plan 0xD, a28 = 0x24, a2c = 0x1BB; 1: a28 = a2c = 0; 2 / 3: a28 = 0; 5: plan 0xD, a28 = 8,
    a30 = 1, plan sp1 = goal sp1; 6: plan 0x36 Metascript, a28 = 0x1C7; 4 / 7 / 8: nothing.
    Status 3 (table 0x004D7714 on mode - 1): 1 / 4 -> 3; 2 / 8 -> 1; 3 / 7 -> 6; 6 -> the active
    goal's status 5 (return); else mode + 1; then the active goal's status 0, UpdateGoals.
    Status 4: the active goal's status 5."""
    g.f139 = 0
    st = g.status
    if st == 3:
        m = g.f3C
        if m in (1, 4):
            g.f3C = 3
        elif m in (2, 8):
            g.f3C = 1
        elif m in (3, 7):
            g.f3C = 6
        elif m == 6:
            b.gm.active_goal_token().status = 5
            return
        else:
            g.f3C = m + 1
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
        return
    if st == 4:
        b.gm.active_goal_token().status = 5
        return
    if st != 0:
        return
    lst = []
    g.f138 = 1
    g.pt.plan = -1
    sp = None
    if b.is_this_a_mouse(b.get_what_this_sprite_is_holding1(b.sprite)):
        b.detach_sprites(-1, DETACH_ALL)
    if g.f3C == 1:
        if b.get_pet_biorhythm2(8) <= b.get_adult_age():
            _area_list(b, lst, _adj((2, 0, 2)))
            sp = b.find_sleep_toy(lst)
            if sp is None or crand(b.rng, 100) >= 0x5A or b.f4904 != -1:
                if b.is_shelf_here():
                    _case_list(b, lst, _adj((2, 0, 2)))
                    sp = b.find_sleep_toy(lst)
                    if sp is not None and crand(b.rng, 100) < 0x2D \
                            and b.get_other_pet_in_basket(sp) is None:
                        g.f3C = 8
            elif b.get_other_pet_in_basket(sp) is None:
                g.f3C = 7
        if g.f3C == 1:
            _area_list(b, lst, _adj((2, 0, 7)))
            sp = b.find_sleep_toy(lst)
            if sp is None or crand(b.rng, 100) < 10:
                _area_list(b, lst, _adj((2, 0, 0x12)))
                sp = b.find_sleep_toy(lst)
            if sp is None:
                g.f3C = 2
            elif b.get_sprite_holding_sprite1(sp) is None:
                g.pt.sp1 = sp
                g.sp1 = sp
                g.pt.plan = PLAN_PICK_UP_SPRITE
                g.pt.a2c = 0
    if g.f3C == 2:
        if b.is_shelf_here():
            _case_list(b, lst, _adj((2, 0, 7)))
        sp = b.find_sleep_toy(lst)
        if sp is None or crand(b.rng, 100) < 10:
            _case_list(b, lst, _adj((2, 0, 0x12)))
            sp = b.find_sleep_toy(lst)
        if sp is None:
            g.f3C = 3
        else:
            g.pt.sp1 = sp
            g.sp1 = sp
            g.pt.plan = PLAN_SWAT_SPRITE
    bed = ((0, 0, 6), (0x17, 1, 0x4B), (8, 1, 0x4B))
    if g.f3C == 3:
        if sp is None:
            _area_list(b, lst, _adj(*bed))
            sp = b.find_sleep_toy(lst)
        if sp is None:
            g.f3C = 4
        else:
            g.pt.sp1 = sp
            g.sp1 = sp
            g.pt.plan = PLAN_CAT_NAP
    if g.f3C == 4:
        if b.is_shelf_here():
            _case_list(b, lst, _adj(*bed))
        sp = b.find_sleep_toy(lst)
        if sp is not None:
            g.pt.sp1 = sp
            g.sp1 = sp
            g.pt.plan = PLAN_SWAT_SPRITE
        else:
            g.f3C = 5
    if g.f3C == 7:
        g.pt.sp1 = sp
        g.sp1 = sp
        g.pt.plan = PLAN_IN_BASKET
        g.pt.a28 = 0
        g.pt.f6C = 0
    if g.f3C == 8:
        g.pt.sp1 = sp
        g.sp1 = sp
        g.pt.plan = PLAN_SWAT_SPRITE
    g.pt.a2c = 0
    g.pt.a30 = 0
    m = g.f3C
    if m == 0:
        b.detach_sprites(-1, DETACH_ALL)
        g.sp1 = GM.NULL                              # not g_EmptySprite (0x004D7648)
        g.pt.plan = PLAN_CAT_NAP
        g.pt.a28 = 0x24
        g.pt.a2c = 0x1BB
    elif m == 1:
        g.pt.a28 = 0
        g.pt.a2c = 0
    elif m in (2, 3):
        g.pt.a28 = 0
    elif m == 5:
        g.pt.a28 = 8
        g.pt.a30 = 1
        g.pt.plan = PLAN_CAT_NAP
        g.pt.sp1 = g.p1
    elif m == 6:
        g.pt.plan = PLAN_METASCRIPT
        g.pt.a28 = 0x1C7
        g.pt.a2c = 0
        g.pt.a30 = 0


def goal_in_basket_execute(b, g):
    """GoalInBasket::Execute 0x004DF110 (goal 0x2E; Filter 0x004DED00; also AddGoal'ed by
    StateDroppedInBasket +0x3FD, ForcePetInBasket +0xD6, EventCursor 0x33): **+0x139 = 0**.
    Status 0: +0x138 = 1, priority +0x38 = 0x62, PrintOutGoals (GoalManager vslot 0x28); sp1 in a
    strong container (vslot 0x360) -> status 5; mode = in a container (vslot 0x35C) ? 0 : 1; mode
    0 -> plan 0x61 SwatSprite; 1 -> plan 0x29 InBasket, plan a28 = the goal's a28.  Status 3:
    mode 0 -> the active goal's status 0, UpdateGoals; else 5.  Status 4: 5.  No draws."""
    g.f139 = 0
    st = g.status
    if st == 0:
        g.f138 = 1
        g.priority = 0x62
        b.gm.print_out_goals()
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        g.f3C = 0 if b.is_sprite_in_container1(g.sp1) else 1
        if g.f3C == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif g.f3C == 1:
            g.pt.plan = PLAN_IN_BASKET
            g.pt.a28 = g.a28
    elif st == 3:
        if g.f3C == 0:
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        g.status = 5
    elif st == 4:
        g.status = 5


def goal_ride_on_sprite_execute(b, g):
    """GoalRideOnSprite::Execute 0x004E62B0 (goal 0x4E; Filter 0x004E5FA0): **+0x139 = 0**.
    Status 0: plan = +0x134 ? 0x61 SwatSprite : 0x49 RideOnSprite.  Status 3: 5.  Status 4: +0x134
    == 0 and sp1 not held (vslot 0x340) -> crand(100) < 50 [draw] -> +0x134 = 1; either way the
    active goal's status 0 + UpdateGoals (vslot 0x14); else 5."""
    g.f139 = 0
    st = g.status
    if st == 0:
        g.pt.plan = PLAN_SWAT_SPRITE if g.f134 else PLAN_RIDE_ON_SPRITE
    elif st == 3:
        g.status = 5
    elif st == 4:
        if g.f134 == 0 and b.get_sprite_holding_sprite1(g.sp1) is None:
            if crand(b.rng, 100) < 0x32:
                g.f134 = 1
            b.gm.active_goal_token().status = 0
            b.gm.update_goals()
            return
        g.status = 5


def plan_ride_on_sprite(b, pt):
    """PlanRideOnSprite::Execute 0x00502E10 (plan 0x49; sp1 the moving sprite; +0x58 the rides
    tried; dword table 0x00502FF8, steps 0..2).  Status 0: status 1, +0x58 = 0.
      0.0 ResetLocomoteVariables0, +0x3D88 = 3 (the RideOnSprite walk), +0x3D7C = -1,
          LocomoteToSprite1(sp1).
      0.1 +0x3D90 (the intercept UAction) != -1 -> SetupGoToStep(4), return; GetSpriteSpeed1(sp1)
          (vslot 0x328) < 5 -> PlanFailure, return.
      0.2 PlanFailure.
      1.0 goto = 0, RideOnSprite1(sp1) (vslot 0x6E0: StateJumpOnAndRideSprite).
      1.3 +0x58 += 1; >= 2 and crand(100) < 50 [draw, only then] -> PlanFailure; else
          SetupGoToStep(0) (return).
      2.0 reward + success.
    Tail (plan unchanged): phase 1: sp1 in a container (vslot 0x35C) or held (vslot 0x340) ->
    PlanFailure; phase 2 status 5 + UpdatePlan; phase 3 PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D88 = 3
        b.f3D7C = -1
        b.locomote_to_sprite1(pt.p1)
    elif s == 1:
        if b.f3D90 != -1:
            gm.setup_go_to_step(pt, 4)
            return
        if b.get_sprite_speed1(pt.sp1) < 5:
            gm.plan_failure()
            return
    elif s == 2:
        gm.plan_failure()
        return
    elif s == 4:
        pt.goto = 0
        b.ride_on_sprite1(pt.sp1)
    elif s == 7:
        pt.f58 += 1
        if pt.f58 >= 2 and crand(b.rng, 100) < 0x32:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 8:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and (b.is_sprite_in_container1(pt.sp1)
                                       or b.get_sprite_holding_sprite1(pt.sp1) is not None):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def goal_hoard_sprites_execute(b, g):
    """GoalHoardSprites::Execute 0x004DE210 (goal 0x2A; Filter 0x004DDF90): **+0x139 = 1**.
    Status 0: sp1 not g_EmptySprite and in a strong container (vslot 0x360) -> 5.  Mode 0: sp1 =
    plan sp1 = GetHoardingSprite (vslot 0x93C); NULL -> 5.  Mode != 4: mode = in a container
    (vslot 0x35C) ? 1 : (+0x330C == sp1 ? 3 : 2).  Mode 1: plan 0x61 SwatSprite; 2: plan = held by
    the cursor (vslot 0x334) and g_ShlGlobals+0x30 ? 0x54 SnagHangFromSprite : 0x41 PickUpSprite,
    a28 = a2c = 0; 3: plan 0x28 HoardSprites (to the haul-to point); 4: plan 0x25 GuardSprites.
    Status 3: mode >= 4 and crand(100) >= 90 [draw, only then] -> 5; mode 3 -> a cat (adj 1 == 0)
    and crand(100) < 25 [draw, cats only] ? 4 : 0; then the active goal's status 0, UpdateGoals.
    Status 4: 5."""
    g.f139 = 1
    st = g.status
    if st == 4:
        g.status = 5
        return
    if st == 3:
        if g.f3C >= 4 and crand(b.rng, 100) >= 0x5A:
            g.status = 5
            return
        if g.f3C == 3:
            g.f3C = 4 if b.get_adj_value(1) == 0 and crand(b.rng, 100) < 0x19 else 0
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
        return
    if st != 0:
        return
    if g.sp1 is not EMPTY and b.is_sprite_in_strong_container1(g.sp1):
        g.status = 5
        return
    if g.f3C == 0:
        sp = b.get_hoarding_sprite()
        g.pt.sp1 = sp
        g.sp1 = sp
        if g.sp1 is None:
            g.status = 5
            return
    if g.f3C != 4:
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 1
        else:
            g.f3C = 3 if b.f330C is g.sp1 else 2
    m = g.f3C
    if m == 1:
        g.pt.plan = PLAN_SWAT_SPRITE
    elif m == 2:
        held = b.is_sprite_being_held_by_cursor1(g.sp1)
        g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE if held and b.shl_30() else PLAN_PICK_UP_SPRITE
        g.pt.a28 = 0
        g.pt.a2c = 0
    elif m == 3:
        g.pt.plan = PLAN_HOARD_SPRITES
    elif m == 4:
        g.pt.plan = PLAN_GUARD_SPRITES


def plan_hoard_sprites(b, pt):
    """PlanHoardSprites::Execute 0x004FA400 (plan 0x28; sp1 the sprite carried; dword table
    0x004FA548 on step - 4).  Status 0: status 1, SetupGoToStep(4), return.
      1.0 ResetLocomoteVariables0, +0x3D75 = 0, LocomoteToPoint2(+0x4908, +0x490C) (the haul-to
          point).
      1.1 GetSpriteHoldingSprite1(sp1) (vslot 0x340) is not this pet -> PlanFailure.
      2.0 goto = 4, DropSprite2(0x4E, NULL) (vslot 0x664).
      3.0 reward + success.
    Tail (plan unchanged): phase 2 status 5 + UpdatePlan; phase 3 PlanFailure.  No draws."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        gm.setup_go_to_step(pt, 4)
        return
    s = pt.step
    if s == 4:
        b.reset_locomote_variables0()
        x, y = getattr(b, 'f4908', None) or (0, 0)
        b.f3D75 = 0
        b.locomote_to_point2(x, y)
    elif s == 5:
        if b.get_sprite_holding_sprite1(pt.sp1) is not b.sprite:
            gm.plan_failure()
            return
    elif s == 8:
        pt.goto = 4
        b.drop_sprite2(0x4E, None)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_guard_sprites(b, pt):
    """PlanGuardSprites::Execute 0x004F9C70 (plan 0x25; byte table 0x004F9DD8, dword table
    0x004F9DC4).  Status 0: status 1.
      0.0 ResetLocomoteVariables0, +0x3D75 = 0, LocomoteToPoint2(+0x4908, +0x490C).
      1.0 / 2.0 goto = 0, PlayUAction4(0x1A4, 0, sp1, +0x4AF0, 1).
      1.2 crand(100) < 50 [draw] -> SetupGoToStep(0xC), return (else on to 2.0).
      3.0 reward + success.
    Tail (plan unchanged): phase 2 status 5 + UpdatePlan; phase 3 PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        x, y = getattr(b, 'f4908', None) or (0, 0)
        b.f3D75 = 0
        b.locomote_to_point2(x, y)
    elif s in (4, 8):
        pt.goto = 0
        b.play_uaction4(0x1A4, 0, pt.sp1, b.f4AF0, True)
    elif s == 6:
        if crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def goal_lure_mouse_execute(b, g):
    """GoalLureMouse::Execute 0x004E09A0 (goal 0x37; Filter 0x004E0480: a cat with trait 10 > 0x62, sp1
    a cheese, adj 7 == 7): +0x139 = 1.  Status 3: mode >= 3 -> 5; mode 0 -> 1; status 0, UpdateGoals.
    Status 4: 5.  Status 0: sp1 in a strong container (vslot 0x360) -> 5; mode >= 1: mode = in a
    container (vslot 0x35C) ? 1 : (+0x330C == sp1 ? 3 : 2).  Mode 0: plan 0x32 LureMouse, a28 = 0 (a
    look at the hole); 1: plan 0x61 SwatSprite; 2: plan = CanISnagHang (vslot 0x3A0), held by the
    cursor (vslot 0x334) and g_ShlGlobals+0x30 ? 0x54 : 0x41 PickUpSprite, a28 = a2c = 0; 3: plan 0x32,
    a28 = 1.  No draws."""
    g.f139 = 1
    st = g.status
    if st == 4 or (st == 3 and g.f3C >= 3):
        g.status = 5
        return
    if st == 3:
        if g.f3C == 0:
            g.f3C = 1
        g.status = 0
        b.gm.update_goals()
        return
    if st != 0:
        return
    if b.is_sprite_in_strong_container1(g.sp1):
        g.status = 5
        return
    if g.f3C >= 1:
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 1
        else:
            g.f3C = 3 if b.f330C is g.sp1 else 2
    m = g.f3C
    if m in (0, 3):
        g.pt.plan = PLAN_LURE_MOUSE
        g.pt.a28 = 1 if m == 3 else 0
    elif m == 1:
        g.pt.plan = PLAN_SWAT_SPRITE
    elif m == 2:
        snag = b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(g.sp1) and b.shl_30()
        g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE if snag else PLAN_PICK_UP_SPRITE
        g.pt.a28 = 0
        g.pt.a2c = 0


def plan_lure_mouse(b, pt):
    """PlanLureMouse::Execute 0x004FC5B0 (plan 0x32; byte table 0x004FCB10 on the step, dword table
    0x004FCAC4).  Status 0: status 1; a28 == 1 -> SetupGoToStep(4), return.
      0.0 PutUtilityAtMouseHole [draw] or PlanFailure; PlayUAction4(0x92, 0, sp1, +0x4AF0, 1).
      0.2 / 8.0 reward + success.
      1.0 g_ShlGlobals+0x383 ("Cover Mouse Hole") -> SetupGoToStep(0x38), return; GetPointNearMouseHole
          [draw] into +0x70 / +0x74 and then PutUtilityAtMouseHole [draw], or PlanFailure (the point is
          by the hole of the last PutUtility: [ORIG-BUG OB-391]); +0x78 / +0x7C = the hole;
          ResetLocomoteVariables0, +0x3DE8 = +0x4AF0, +0x3D75 = 0, +0x3D64 / +0x3D68 = -0x60 / -0x20
          (the point left of the hole) or 0x20 / 0x60, LocomoteToPoint2(the point), EyesMean.
      1.1 / 2.1 / 3.1 GetSpriteHoldingSprite1(sp1) not this pet -> PlanFailure.
      2.0 goto = 0, PlayUAction4(0x93, 0, sp1, sp2, 1).
      3.0 goto = 0, +0x4AF0 back to the hole, ResetLocomoteVariables0, +0x3D75 = 0, +0x3D6C = 0x40,
          +0x3D88 = 6, +0x3D60 = +0x3E08 / 3, LocomoteToSprite1(+0x4AF0).
      4.0 goto = 0, +0x58 = 0, DropSprite2(0x4E, NULL).
      5.0 goto = 0, PlayUAction4(7, 0, sp1, sp2, 1).
      5.2 the draw rect does not reach +0x70 yet -> ++(+0x58) < 4: SetupGoToStep(0x14), return.
      6.0 goto = 0, PlayUAction4(0x95, 0, sp1, sp2, 1).
      6.1 AreAnyMiceOut(0) -> SetupGoToStep(0x1C), return; else as 6.2.
      6.2 +0x40 >= MapBiorhythmToRange(1, 0x2D, 0xF) -> PlanFailure, else SetupGoToStep(0x18); return.
      7.0 goto = 0, PlayUAction4(0x1C, 0, sp1, sp2, 1).     7.2 SetupGoToStep(0x1C), return.
      14.0 as 3.0 without +0x3D88 / +0x3D60.   15.0 goto = 0, PlayUAction4(0x94, 0, +0x4AF0, sp2, 1).
      16.0 PlanFailure.
    Tail (plan unchanged): phase 1: +0x4AF0 back to the hole, AreAnyMiceOut(1) -> reward + success;
    phase 2 status 5 + UpdatePlan; phase 3 PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step

    def play(ua, sp1, sp2):
        pt.goto = 0
        b.play_uaction4(ua, 0, sp1, sp2, True)

    def to_hole():
        pt.goto = 0
        b.f4AF0.place(pt.f78, pt.f7C)
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D6C = 0x40

    if s == 0:
        if not b.put_utility_at_mouse_hole():
            gm.plan_failure()
            return
        b.play_uaction4(0x92, 0, pt.sp1, b.f4AF0, True)
    elif s in (2, 0x20):
        _reward_and_succeed(b)
        return
    elif s == 4:
        if getattr(b.shl, 'f383', 0):                       # "Cover Mouse Hole"
            gm.setup_go_to_step(pt, 0x38)
            return
        p = b.get_point_near_mouse_hole()                   # [ORIG-BUG OB-391]
        if p is None:
            gm.plan_failure()
            return
        pt.f70, pt.f74 = p
        if not b.put_utility_at_mouse_hole():
            gm.plan_failure()
            return
        pt.f78, pt.f7C = b.draw_point(b.f4AF0)
        b.reset_locomote_variables0()
        b.f3DE8 = b.f4AF0
        b.f3D75 = 0
        b.f3D64, b.f3D68 = (-0x60, -0x20) if pt.f70 < pt.f78 else (0x20, 0x60)
        b.locomote_to_point2(pt.f70, pt.f74)
        b.eyes_mean()
    elif s in (5, 9, 0xD):
        if b.get_sprite_holding_sprite1(pt.sp1) is not b.sprite:
            gm.plan_failure()
            return
    elif s == 8:
        play(0x93, pt.sp1, pt.sp2)
    elif s == 0xC:
        to_hole()
        b.f3D88 = 6
        b.f3D60 = GM.c_div(b.f3E08, 3)
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 0x10:
        pt.goto = 0
        pt.f58 = 0
        b.drop_sprite2(0x4E, None)
    elif s == 0x14:
        play(7, pt.sp1, pt.sp2)
    elif s == 0x16:
        r = b.get_sprite_draw_rect1(b.sprite)
        left = pt.f70 < b.draw_point(b.f4AF0)[0]
        if not (r[0] <= pt.f70 if left else r[2] >= pt.f70):
            pt.f58 += 1
            if pt.f58 < 4:
                gm.setup_go_to_step(pt, 0x14)
                return
    elif s == 0x18:
        play(0x95, pt.sp1, pt.sp2)
    elif s in (0x19, 0x1A):
        if s == 0x19 and b.are_any_mice_out(False):
            gm.setup_go_to_step(pt, 0x1C)
        elif pt.step_ticks14 >= b.map_biorhythm_to_range(1, 0x2D, 0xF):
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0x18)
        return
    elif s == 0x1C:
        play(0x1C, pt.sp1, pt.sp2)
    elif s == 0x1E:
        gm.setup_go_to_step(pt, 0x1C)
        return
    elif s == 0x38:
        to_hole()
        b.locomote_to_sprite1(b.f4AF0)
    elif s == 0x3C:
        play(0x94, b.f4AF0, pt.sp2)
    elif s == 0x40:
        gm.plan_failure()
        return
    if pt.plan == before and math.fmod(pt.step, 4) == 1:
        b.f4AF0.place(pt.f78, pt.f7C)
        if b.are_any_mice_out(True):
            _reward_and_succeed(b)
            return
    _plan_tail(b, pt, before)


def goal_toss_sprite_with_pet_execute(b, g):
    """GoalTossSpriteWithPet::Execute 0x004ED3F0 (goal 0x66; Filter 0x004ECE50: a dog, sp1 the toy,
    sp2 the other pet; a28 = 0 when sp2 started it, by PushEvent 0x1D): +0x139 = 1.  Status 0:
    +0x138 = 1; a28 != 0: sp1 in a strong container (vslot 0x360) -> 5; mode = in a container
    (vslot 0x35C) ? 0 : (+0x330C != sp1 ? 1 : 2); a28 == 0: mode 2.  Mode 0: plan 0x61 SwatSprite;
    1: plan = CanISnagHang (vslot 0x3A0) and held by the cursor (vslot 0x334) and
    g_ShlGlobals+0x30 ? 0x54 SnagHangFromSprite : 0x41 PickUpSprite, a28 = a2c = 0; 2: plan 0x63
    TossSpriteWithPet, plan a28 = goal a28.  Status 3: mode < 2 -> the active goal's status 0,
    UpdateGoals; else 5.  Status 4: 5.  No draws."""
    g.f139 = 1
    st = g.status
    if st == 4:
        g.status = 5
        return
    if st == 3:
        if g.f3C >= 2:
            g.status = 5
            return
        b.gm.active_goal_token().status = 0
        b.gm.update_goals()
        return
    if st != 0:
        return
    g.f138 = 1
    if g.a28 != 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 0
        elif b.f330C is not g.sp1:
            g.f3C = 1
        else:
            g.f3C = 2
    else:
        g.f3C = 2
    _carry_mode(b, g, PLAN_TOSS_SPRITE_WITH_PET)
    if g.f3C == 2:
        g.pt.a28 = g.a28


def _toss_ball_point(b, rot, pt, ball, ball2):
    """GetBallPointAfterSimulation(MapFromUBall(ball), MapFromUAction(0x208), -1, rot, pt,
    MapFromUBall(ball2)) (vslots 0x8F4, 0x0E8, 0x8B8)."""
    b2 = b.map_from_uball(ball2)
    ua = b.map_from_uaction(0x208)
    return b.get_ball_point_after_simulation(b.map_from_uball(ball), ua, -1, rot, pt, b2)


def plan_toss_sprite_with_pet(b, pt):
    """PlanTossSpriteWithPet::Execute 0x00509CC0 (plan 0x63; byte table 0x0050A260, dword table
    0x0050A220; sp1 the toy, sp2 the other pet).  Status 0: status 1; a28 == 0 (the catcher) ->
    SetupGoToStep(0x28), return.  The thrower:
      0.0 goto = 0, ResetLocomoteVariables0, +0x3D60 = +0x3E08 / 2, LocomoteToPoint2(playpen L +
          0x32, playpen B - 0x96) (g_ShlGlobals+0x2AC / +0x2B8).
      1.0 |-0x40 - GetSpriteRotation1(this)| < 10 -> SetupGoToStep(8), return; else
          BounceToRotation1(-0x40) (vslot 0x648).
      1.3 step ticks > 10 -> PlanFailure; else SetupGoToStep(4); return.
      2.0 +0x4B80 = _toss_ball_point(rot = GetSpriteRotation1(this), GetBallPoint(MapFromUBall(4)),
          0x14, 4) (where the throw lands); sp2->PushEvent(0x1D, sp1, this) (vslot 0x77C);
          SetupGoToStep(0xC), return.
      3.0 / 4.0 WaitAndWatchSprite3(sp2, 1, 0) (vslot 0x70C).
      4.1 sp2's active goal's plan step (token +0x78) >= 0x34 (the catcher at 13.0) -> ResetStack(0,
          5), SetupGoToStep(0x14), return.
      4.2 SetupGoToStep(0x10), return.
      5.0 TossSpriteWithPet2(sp1, sp2).
      6.0 / 14.0 reward + success.
    The catcher:
     10.0 +0x54 = NormalizeAngle(GetSpriteRotation1(sp2) + 0x80); +0x4B80 = _toss_ball_point(+0x54,
          sp2's +0x4B80, 4, 0x14) (to stand under the landing point); SetupGoToStep(0x2C), return.
     11.0 goto = 0, ResetLocomoteVariables0, +0x3D60 = +0x3E08 / 2, +0x3DE8 (XTSmartPtr +0x3DDC) =
          sp2, LocomoteToPoint2(+0x4B80).
     12.0 +0x4AF0 SetDrawPoint(+0x4B80) (vslot 0x38), ResetDockingVariables0, +0x3CB8 = +0x3C80 =
          MapFromUBall(4), +0x3C88 = +0x54, BounceDockToSprite2(+0x4AF0, -1); plan unchanged ->
          LookAtSprite1(sp2) (vslot 0x6AC).
     12.3 step ticks > 10 -> PlanFailure; else SetupGoToStep(0x30); return.
     13.0 TossSpriteWithPet2(NULL, sp2).
    Tail (plan unchanged): phase 1: sp2 in a container, held by the cursor or its +0x3E10 set ->
    PlanFailure; step >= 0x10 and sp2's active goal's plan (token +0x44) not this plan ->
    PlanFailure; sp1 in a container or held by the cursor -> PlanFailure.  Phase 2: status 5 +
    UpdatePlan; phase 3: PlanFailure.  No draws (the simulation's own aside)."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x28)
            return
    s = pt.step
    other = _brain(pt.sp2)
    if s == 0:
        pt.goto = 0
        b.reset_locomote_variables0()
        b.f3D60 = GM.c_div(b.f3E08, 2)
        L, T, R, B = b.pet.run.playpen
        b.locomote_to_point2(L + 0x32, B - 0x96)
    elif s == 4:
        if abs(-0x40 - b.get_sprite_rotation1(b.sprite)) < 0xA:
            gm.setup_go_to_step(pt, 8)
            return
        b.bounce_to_rotation1(-0x40)
    elif s == 7:
        if pt.step_ticks14 > 0xA:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        p = b.get_ball_point(b.sprite, b.map_from_uball(4))
        rot = b.get_sprite_rotation1(b.sprite)
        b.f4B80 = _toss_ball_point(b, rot, p, 0x14, 4)
        b.push_event_to(pt.sp2, 0x1D, pt.sp1, b.sprite)
        gm.setup_go_to_step(pt, 0xC)
        return
    elif s in (0xC, 0x10):
        b.wait_and_watch_sprite3(pt.sp2, 1, 0)
    elif s == 0x11:
        if other is not None and other.gm.active_goal_token().pt.step >= 0x34:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0x12:
        gm.setup_go_to_step(pt, 0x10)
        return
    elif s == 0x14:
        b.toss_sprite_with_pet2(pt.sp1, pt.sp2)
    elif s in (0x18, 0x38):
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        pt.f54 = GE.norm_angle(b.get_sprite_rotation1(pt.sp2) + 0x80)
        q = tuple(other.f4B80) if other is not None else (0, 0)
        b.f4B80 = _toss_ball_point(b, pt.f54, q, 4, 0x14)
        gm.setup_go_to_step(pt, 0x2C)
        return
    elif s == 0x2C:
        pt.goto = 0
        b.reset_locomote_variables0()
        b.f3D60 = GM.c_div(b.f3E08, 2)
        b.f3DE8 = pt.sp2
        b.locomote_to_point2(b.f4B80[0], b.f4B80[1])
    elif s == 0x30:
        b.f4AF0.place(b.f4B80[0], b.f4B80[1])
        b.reset_docking_variables0()
        b.f3CB8 = b.f3C80 = b.map_from_uball(4)
        b.f3C88 = pt.f54
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
        if before != pt.plan:
            return
        b.look_at_sprite1(pt.sp2)
    elif s == 0x33:
        if pt.step_ticks14 > 0xA:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0x30)
        return
    elif s == 0x34:
        b.toss_sprite_with_pet2(None, pt.sp2)
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if (b.is_sprite_in_container1(pt.sp2) or b.is_sprite_being_held_by_cursor1(pt.sp2)
                or (other is not None and other.f3E10)):
            gm.plan_failure()
            return
        if pt.step >= 0x10 and (other is None or other.gm.active_goal_token().pt.plan != pt.plan):
            gm.plan_failure()
            return
        if b.is_sprite_in_container1(pt.sp1) or b.is_sprite_being_held_by_cursor1(pt.sp1):
            gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def _stack_remaining(o):
    """ScriptSprite::GetStackRemaining 0x0045C710: the current stack (+0x3418)'s count (+0x90) -
    cursor (+0x98)."""
    st = o.vm.cur
    return st.count - st.cursor


def state_tosser(b, enter, exit_):
    """StateTosser::Execute 0x00496C00 (state 0x4F; +0x4B20 the toy, +0x4B30 the other pet).
    Enter: the pose (+0x302C) not MapFromUNeutral(0x1A) -> +0x4B7C = 0,
    PushTransitionToNeutralPos(MapFromUNeutral(1)); else +0x4B7C = 1, PushUAction(0x206).  Tick:
    PopScript ends (bit 0): +0x4B7C -> DetachSprites(-1, 0x29A) (the throw), NewState(0x50) (now
    the catcher); else +0x4B7C = 1, DetachSprites(-1, 0x29A), AttachSprite(+0x4B20,
    MapFromUBall(0x14), 0, -1, 0, 1, 0), PushUAction(0x204), PushUAction(0x206), PopScript.  No
    draws."""
    if enter:
        if b.vm.start_pose != b.map_from_uneutral(0x1A):
            b.f4B7C = 0
            b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(1))
        else:
            b.f4B7C = 1
            b.push_uaction(0x206)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped or not (r & 1):
        return
    if b.f4B7C:
        b.detach_sprites(-1, DETACH_ALL)
        b.new_state(ST_TOSSEE)
        return
    b.f4B7C = 1
    b.detach_sprites(-1, DETACH_ALL)
    b.attach_sprite(b.f4B20, b.map_from_uball(0x14), 0, -1, 0, 1, 0)
    b.push_uaction(0x204)
    b.push_uaction(0x206)
    b.pop_script()


def state_tossee(b, enter, exit_):
    """StateTossee::Execute 0x00496E20 (state 0x50; +0x4B30 the thrower).  Enter: +0x4B7C = 0,
    SetHeadTracking(1, +0x4B20, 1, 0x9C4, 0) (vslot 0xDC), PushUAction(0x1B).  Tick: PopScript not
    done: +0x4B7C set and the thrower in state 0x4F with its +0x4B7C set -> LookForward, and its
    GetStackRemaining() == 4 -> NewState(0x51) and done; then the script end (bit 0): +0x4B7C = 1,
    PushUAction(0x1B), PopScript.  No draws."""
    if enter:
        b.f4B7C = 0
        b.set_head_tracking(1, b.f4B20, 1, 0x9C4, 0)
        b.push_uaction(0x1B)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    o = _brain(b.f4B30)
    if b.f4B7C and o is not None and o.sm.cur == ST_TOSSER and o.f4B7C:
        b.look_forward()
        if _stack_remaining(o) == 4:
            b.new_state(ST_TOSSEE_CATCH)
            return
    if r & 1:
        b.f4B7C = 1
        b.push_uaction(0x1B)
        b.pop_script()


def state_tossee_catch(b, enter, exit_):
    """StateTosseeCatch::Execute 0x00497000 (state 0x51).  Enter: +0x4B78 = 0, ResetStack(2, 5),
    SupressNextAutoTransition (vslot 0xBC), PushUAction(0x207), PushUAction(0x205).  Tick: ++0x4B78
    == 2 -> LookForward, the thrower's DetachSprites(-1, 0x29A), AttachSprite(+0x4B20,
    MapFromUBall(0x14), 0, -1, 0, 1, 0), +0x4B20 SetUsed(this) (vslot 0x278).  PopScript ends (bit
    0): crand(100) < 15 [draw] -> SetPlanStepStatus(3) (the game over); else NewState(0x4F) (throw
    it back)."""
    if enter:
        b.f4B78 = 0
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.push_uaction(0x207)
        b.push_uaction(0x205)
    if exit_:
        return
    b.f4B78 += 1
    if b.f4B78 == 2:
        b.look_forward()
        o = _brain(b.f4B30)
        if o is not None:
            o.detach_sprites(-1, DETACH_ALL)
        b.attach_sprite(b.f4B20, b.map_from_uball(0x14), 0, -1, 0, 1, 0)
        b.set_used(b.f4B20)
    popped, r = b.pop_script()
    if popped or not (r & 1):
        return
    if crand(b.rng, 100) < 0xF:
        b.set_plan_step_status(3)
        return
    b.new_state(ST_TOSSER)


def goal_jump_through_hoop_execute(b, g):
    """GoalJumpThroughHoop::Execute 0x004DFC90 (goal 0x31; Filter 0x004DF860: a hoop, adj 2 ==
    0x28, held by the cursor): **+0x139 = 0**.  Status 0: sp1 not held by the cursor (vslot 0x334)
    -> 5; mode (+0x3C) 0 -> plan 0x2C JumpThroughHoop, plan sp1 = sp1.  Status 3 / 4: 5.  No
    draws."""
    g.f139 = 0
    st = g.status
    if st == 0:
        if not b.is_sprite_being_held_by_cursor1(g.sp1):
            g.status = 5
            return
        if g.f3C == 0:
            g.pt.plan = PLAN_JUMP_THROUGH_HOOP
            g.pt.sp1 = g.p1
    elif st in (3, 4):
        g.status = 5


def plan_jump_through_hoop(b, pt):
    """PlanJumpThroughHoop::Execute 0x004FB5D0 (plan 0x2C; sp1 the hoop the cursor holds; +0x58
    the retries, +0x70 / +0x74 where the hoop was; byte table 0x004FBA94, dword table 0x004FBA6C).
    Status 0: +0x58 = 0, status 1.
      0.0 ResetLocomoteVariables0, +0x3D6C = 0x40, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1).
      0.2 (+0x70, +0x74) = GetSpriteLocation1(sp1).
      1.0 goto = 0; LookForward (vslot 0x3B0), EyeTrackSprite1(sp1) (0x678), ResetDockingVariables0,
          SetFudgerNow(+0x20C8, 100); GetSpriteRotation1(this) > 0 -> +0x3C88 = rand2(-10, 10) + 0x40
          [draw], +0x3CB8 = MapFromUBall(0xA); else +0x3C88 = rand2(-10, 10) - 0x40 [draw], +0x3CB8 =
          MapFromUBall(0x16); +0x4AF0 SetDrawPoint(the hoop's location + (0, 0x19));
          BounceDockToSprite2(+0x4AF0, -1).
      1.1 the hoop moved (location != +0x70 / +0x74): +0x58 <= 2 and crand(100) >= 70 [draw, only
          when +0x58 <= 2] -> +0x58 += 1, SetupGoToStep(0); else SetupGoToStep(0x10) (return).
      1.3 step ticks / 14 (+0x40) > 10 -> PlanFailure; else SetupGoToStep(4) (return).
      2.0 +0x58 = 0; +0x3B8C = sp1 (XTSmartPtr +0x3B80), +0x3B90 = sp1 ? (+0x3C88 == 0x40 ? 2 : 1) :
          -1, byte +0x3B7C = 1; PlayUAction4(0x20E, 0, sp1, sp2, 1).
      2.1 +0x58 += 1; > 2 -> +0x3B8C = sp1, +0x3B90 = sp1 ? (+0x3C88 == 0x40 ? 1 : 2) : -1, +0x3B7C
          = 1.
      3.0 reward + success.  4.0 PlanFailure.  (return)
    Tail (plan unchanged): phase 1: sp1 not held by the cursor (vslot 0x334) -> PlanFailure; phase 2
    status 5 + UpdatePlan; phase 3 PlanFailure."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.f58 = 0
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.f3D60 = GM.c_div(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p1)
    elif s == 2:
        pt.f70, pt.f74 = b.get_sprite_location1(pt.sp1)
    elif s == 4:
        pt.goto = 0
        b.look_forward()
        b.eye_track_sprite1(pt.sp1)
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                       # Fudger::SetFudgerNow 0x00443F50
        if b.get_sprite_rotation1(b.sprite) > 0:
            b.f3C88 = GM.rand2(b, -10, 10) + 0x40
            b.f3CB8 = b.map_from_uball(0xA)
        else:
            b.f3C88 = GM.rand2(b, -10, 10) - 0x40
            b.f3CB8 = b.map_from_uball(0x16)
        x, y = b.get_sprite_location1(pt.sp1)
        b.f4AF0.place(x, y + 0x19)
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 5:
        x, y = b.get_sprite_location1(pt.sp1)
        if (x, y) != (pt.f70, pt.f74):
            if pt.f58 <= 2 and crand(b.rng, 100) >= 0x46:
                pt.f58 += 1
                gm.setup_go_to_step(pt, 0)
                return
            gm.setup_go_to_step(pt, 0x10)
            return
    elif s == 7:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        pt.f58 = 0
        b.f3B8C = pt.sp1
        b.f3B90 = (2 if b.f3C88 == 0x40 else 1) if pt.sp1 is not None else -1
        b.f3B7C = 1
        b.play_uaction4(0x20E, 0, pt.sp1, pt.sp2, True)
    elif s == 9:
        pt.f58 += 1
        if pt.f58 > 2:
            b.f3B8C = pt.sp1
            b.f3B90 = (1 if b.f3C88 == 0x40 else 2) if pt.sp1 is not None else -1
            b.f3B7C = 1
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    elif s == 0x10:
        gm.plan_failure()
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and not b.is_sprite_being_held_by_cursor1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def _round_half_away(v):
    """The inline rounding of StateJumpOnAndRideSprite (ftol, then +-1 when the rest is >= 0.5;
    the sqrt is >= 0, so only the positive branch runs)."""
    n = int(v)
    return n + 1 if v - n >= 0.5 else n


def state_jump_on_and_ride_sprite(b, enter, exit_):
    """StateJumpOnAndRideSprite::Execute 0x00499300 (state 0x1C; the ridden sprite +0x4B20).
    Enter: bytes +0x4B7C (on it) = +0x4B98 (getting off) = 0, +0x4B78 (rides) = 0, +0x4B9C (drift)
    = 0, ScriptSprite +0x214 = 0; the rotation fudger (+0x1E0) SetDriftTarget(0); +0x3B8C = +0x4B20
    (XTSmartPtr +0x3B80), +0x3B90 = it ? 3 : -1; PushScriptElements(alignBallToPtSetup(
    MapFromUBall(0x14), +0x3CCC, +0x3CD0), END) (vslot 0x90); PushUAction(0x53) (vslot 0x8B4).
    Exit: +0x3B8C = NULL, +0x3B90 = -1, SetDriftTarget(0), +0x214 = 1.
    Tick (also on enter): crand(100) < 10 [draw] -> MakeVocalSound(NULL) (vslot 0x818); PopScript
    popped -> return.  Cue 0: d = round(|(+0x3CCC, +0x3CD0) - GetSpriteLocation1(+0x4B20)|) > 0x19
    -> SetPlanStepStatus(4), return; else +0x4B7C = 1, LookAtUser (vslot 0x3B4).  Cue 3: +0x4B7C =
    0.  +0x4B7C: SetDrawPoint(GetDrawPoint + sprite location - GetBallPoint(MapFromUBall(0x14)))
    (vslot 0x34 / 0x31C / 0xF8 / 0x38: ball 0x14 on the ridden sprite).  Script end: +0x4B98 ->
    SetPlanStepStatus(3); else +0x4B78 += 1; the sprite's GetSpeed (vslot 0x280) < 5.0
    (k_dSpeedFast) or (+0x4B78 > 3 and MapTraitToRange(5, 0x32, 5) (never 0)) -> GetTraitValue2
    (this, 5) > 0x32 and crand(100) < 75 [draw, only when the trait is] -> +0x4B98 = 1,
    PushUAction(0x55) (and on), else SetPlanStepStatus(3), return.  Then crand(100) < 10 [draw]
    -> LookAtRandomPoint, else crand(100) < 10 [draw] -> LookAtUser; not +0x4B98 ->
    PushUAction(0x54); crand(100) < 10 [draw] -> +0x4B9C = min(+0x4B9C + 1, 5), else crand(100) <
    10 [draw] -> max(+0x4B9C - 1, -5); SetDriftTarget(+0x4B9C); PopScript."""
    import goalexec as GEX
    rng = b.rng
    if enter:
        b.f4B7C = 0
        b.f4B98 = 0
        b.f4B78 = 0
        b.f4B9C = 0
        b.vm.f214 = 0
        b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C)
        b.f3B8C = b.f4B20
        b.f3B90 = 3 if b.f4B20 is not None else -1
        x, y = b.f3CCC
        b.vm.push_script_elements(GEX.V_ALIGN_BALL_TO_PT_SETUP, b.map_from_uball(0x14), x, y, GEX.END)
        b.push_uaction(0x53)
    if exit_:
        b.f3B8C = None
        b.f3B90 = -1
        b.ev('fudger.setDriftTarget', 0x1E0, 0)
        b.vm.f214 = 1
        return
    if crand(rng, 100) < 10:
        b.make_vocal_sound(None, null=True)
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        px, py = b.get_sprite_location1(b.f4B20)
        dx = b.f3CCC[0] - px
        dy = b.f3CCC[1] - py
        d = _round_half_away(math.sqrt(float(dx * dx + dy * dy)))
        if d > 0x19:
            b.set_plan_step_status(4)
            return
        b.f4B7C = 1
        b.look_at_user()
    if b.cued(3):
        b.f4B7C = 0
    if b.f4B7C:
        lx, ly = b.get_sprite_location1(b.f4B20)
        bx, by = b.get_ball_point(b.sprite, b.map_from_uball(0x14))
        x, y = b.draw_point(b.sprite)                   # vslot 0x34, 0x38: never the case's rect
        b.alpo_set_draw_point(x + lx - bx, y + ly - by)
    if not r & 1:
        return
    if b.f4B98:
        b.set_plan_step_status(3)
        return
    b.f4B78 += 1
    off = SS.get_speed(b.pet.run, b.f4B20) < 5.0
    if not off and b.f4B78 > 3 and b.map_trait_to_range(5, 0x32, 5) != 0:
        off = True
    if off:
        if b.get_trait_value2(b.sprite, 5) > 0x32 and crand(rng, 100) < 0x4B:
            b.f4B98 = 1
            b.push_uaction(0x55)
        else:
            b.set_plan_step_status(3)
            return
    if crand(rng, 100) < 10:
        b.look_at_random_point()
    elif crand(rng, 100) < 10:
        b.look_at_user()
    if not b.f4B98:
        b.push_uaction(0x54)
    if crand(rng, 100) < 10:
        b.f4B9C = min(b.f4B9C + 1, 5)
    elif crand(rng, 100) < 10:
        b.f4B9C = max(b.f4B9C - 1, -5)
    b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C)
    b.pop_script()


def _carry_mode(b, g, plan2):
    """The mode switch SpraySprite / TossSpriteWithPet share (0 swat it out, 1 pick it up, 2 the
    goal's own plan)."""
    m = g.f3C
    if m == 0:
        g.pt.plan = PLAN_SWAT_SPRITE
    elif m == 1:
        if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(g.sp1) and b.shl_30() != 0:
            g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
        else:
            g.pt.plan = PLAN_PICK_UP_SPRITE
        g.pt.a28 = 0
        g.pt.a2c = 0
    elif m == 2:
        g.pt.plan = plan2


# --------------------------------------------------------------------------------------------
# plans

def plan_act_neglected(b, pt):
    """PlanActNeglected::Execute 0x004F0300 (plan 0; sp1 = sp2 = the cursor).  Status 0 -> 1.
      0.0 EyesSad (vslot 0x3C8); |GetSpriteRotation1(this)| < 0x60 -> SetupGoToStep(4), return;
          else PlayUAction4(crand(100) >= 50 [draw] ? 0x43 : 0x42, 0, sp1, sp1, 1).
      1.0 PickFrom2(0x10, 0x11) [draw]: that g_BannerSprite BEvent (+0x3650, 0x240 bytes each)
          copied to BannerAble::s_BEvent (tools/banner.py; a 'banner' event too); PlayUAction4(0x1F5, 0, sp1,
          sp1, 1).
      2.0 reward + success.
    Every phase 1: GetPetBiorhythm2(this, 7) (vslot 0x718) < PetzInfo+0x1C -> ResetStack(0, 5),
    reward + success (the pet feels better).  Then the standard tail."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.eyes_sad()
        d = b.get_sprite_rotation1(b.sprite)
        if abs(d) < 0x60:
            b.gm.setup_go_to_step(pt, 4)
            return
        ua = 0x43 if crand(b.rng, 100) >= 0x32 else 0x42
        b.play_uaction4(ua, 0, pt.sp1, pt.sp1, True)
    elif s == 4:
        k = LM.pick_from2(b, 0x10, 0x11)
        b.ev('banner', 'BEvent', k)
        BN.global_event(b.pet.run, k)
        b.play_uaction4(0x1F5, 0, pt.sp1, pt.sp1, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    if GM.c_rem(pt.step, 4) == 1:
        if b.get_pet_biorhythm2(7) < b.petzinfo.f1C:
            b.reset_stack(0, 5)
            _reward_and_succeed(b)
            return
    _plan_tail(b, pt, before)


def plan_defend_me(b, pt):
    """PlanDefendMe::Execute 0x004F55D0 (plan 0x14; a newborn; sp2 the pet it is afraid of).
    Status 0 -> 1.  Every call: mom = the g_PetSpriteList pet whose +0x3698 is +0x4906 (PORT: none
    -> the original reads through NULL: a `defendMe.noMother` event and failure); g = mom's
    GetActiveGoal (vslot 0x904, the registry Goal).
      0.0 g set and its non-interruptible byte +0x17 -> PlanFailure; else mom AddGoal(GoalToken(
          0x23 GoToSprite, 0x63, g_EmptySprite, this, -1, -1, -1)) (her GoalManager vslot 0x10);
          PlayUAction4(0x1AB, 0, sp1, sp2, 1).
      1.0 the same test; mom AddGoal(GoalToken(0x3A Metascript, 0x63, sp2, sp2, 0x1D1, 0, -1));
          PlayUAction4(0x1AB, 0, sp1, sp2, 1).
      2.0 reward + success.
    Standard tail.  No draws of its own."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    mom = b.find_pet_by_dependent_id(getattr(b, 'f4906', -1))
    mb = _brain(mom) if mom is not None else None
    if mb is None:
        b.ev('defendMe.noMother')                            # PORT: NULL read in the original
        b.gm.plan_failure()
        return
    g = GM.get_active_goal(mb)
    s = pt.step
    if s in (0, 4):
        if g is not None and g.f17:
            b.gm.plan_failure()
            return
        if s == 0:
            mb.gm.add_goal(GM.GoalToken(GOAL_GO_TO_SPRITE, 0x63, EMPTY, b.sprite, -1, -1, -1))
        else:
            mb.gm.add_goal(GM.GoalToken(GOAL_METASCRIPT, 0x63, pt.sp2, pt.sp2, 0x1D1, 0, -1))
        b.play_uaction4(0x1AB, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_lonely(b, pt):
    """PlanLonely::Execute 0x004FBC50 (plan 0x2F; table 0x004FC120, steps 0..3).  Status 0: status
    1, +0x58 = 0; +0x4BBC = GetOtherSuitablePet (vslot 0x428; NULL if none).
      0.0 r = rand2(-10, 10) [draw]; |r - GetSpriteRotation1(this)| < 0x19 -> SetupGoToStep(4),
          return; else BounceToRotation1(r) (vslot 0x648), LookForward.
      0.3 step ticks / 14 (+0x40) > 10 -> PlanFailure; else SetupGoToStep(0).  (return)
      1.0 PlayUAction4(0x1F6, 0, sp1, sp2, 1), EyesSad.
      1.1 the cursor's still-frames count (+0x3CC4) < 10 -> plan sp1 = the cursor, ResetStack(1, 5),
          SetupGoToStep(8), return; else +0x4BBC NULL and GetOtherSuitablePet finds one -> plan
          sp1 = it, ResetStack(1, 5), SetupGoToStep(8), return.
      1.2 +0x58 += 1; < 3 -> SetupGoToStep(4); else crand(100) < 75 [draw] -> SetupGoToStep(4),
          else PlanFailure.  (return)
      2.0 PlayUAction4(0x1F9, 0, sp1, sp2, 1); sp1 the cursor -> LookAtUser (vslot 0x3B4),
          EyesNormal; else (plan unchanged) LookAtSprite1(sp1), EyesNormal.
      3.0 the active goal's sp1 = plan sp1; reward + success.  (return)
    Standard tail."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        pt.f58 = 0
        b.f4BBC = b.get_other_suitable_pet()
    s = pt.step
    if s == 0:
        r = GM.rand2(b, -10, 10)
        if abs(r - b.get_sprite_rotation1(b.sprite)) < 0x19:
            gm.setup_go_to_step(pt, 4)
            return
        b.bounce_to_rotation1(r)
        b.look_forward()
    elif s == 3:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 0)
        return
    elif s == 4:
        b.play_uaction4(0x1F6, 0, pt.sp1, pt.sp2, True)
        b.eyes_sad()
    elif s == 5:
        if _cursor_wiggles(b) < 10:
            pt.sp1 = b.cursor_sprite
            b.reset_stack(1, 5)
            gm.setup_go_to_step(pt, 8)
            return
        if getattr(b, 'f4BBC', None) is None:
            o = b.get_other_suitable_pet()
            if o is not None:
                pt.sp1 = o
                b.reset_stack(1, 5)
                gm.setup_go_to_step(pt, 8)
                return
    elif s == 6:
        pt.f58 += 1
        if pt.f58 < 3 or crand(b.rng, 100) < 0x4B:
            gm.setup_go_to_step(pt, 4)
        else:
            gm.plan_failure()
        return
    elif s == 8:
        b.play_uaction4(0x1F9, 0, pt.sp1, pt.sp2, True)
        if pt.sp1 is b.cursor_sprite:
            b.look_at_user()
            b.eyes_normal()
        else:
            if before != pt.plan:
                return
            b.look_at_sprite1(pt.sp1)
            b.eyes_normal()
    elif s == 0xC:
        gm.active_goal_token().sp1 = pt.sp1
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_comfort_pet(b, pt):
    """PlanComfortPet::Execute 0x004F5210 (plan 0x13; sp2 the other pet; a28 = AmIAnAdultToYou:
    1 the grown-up comforting, 0 the young one; byte table 0x004F5550 / dword table 0x004F5520,
    steps 0..13).  Status 0: status 1; a28 == 0 -> sp2 PushEvent(0x1F, g_EmptySprite, this)
    (vslot 0x77C), SetupGoToStep(10), return.
      0.0 / 2.0 WaitAndWatchSprite3(sp2, 1, 0) (vslot 0x70C).
      0.2 crand(100) < 50 [draw] -> SetupGoToStep(0), return.
      1.0 ResetLocomoteVariables0, +0x3D75 = 0, +0x3D60 = +0x3E08 / 2, +0x3D6C = 0x20,
          LocomoteToSprite1(sp2).
      2.2 crand(100) < 50 [draw] -> SetupGoToStep(2), return.
      3.0 / 13.0 reward + success.  (return)
      10.0 PlayUAction4(1, 0, sp1, sp2, 1), EyesSad.
      11.0 PlayUAction4(0x1E1, 0, sp1, sp2, 1).
      11.1 GetDistanceToSprite1(sp2) < +0x3E08 -> ResetStack(0, 5), SetupGoToStep(12), return.
      11.2 SetupGoToStep(11), return.
      12.0 WaitAndWatchSprite3(sp2, 0x1F8, 0).
      12.2 crand(100) < 50 [draw] -> SetupGoToStep(12), return.
    Tail (plan unchanged): phase 1: sp2 in a container (vslot 0x35C), held by the cursor (0x334)
    or its +0x3E10 set -> PlanFailure; at steps <= 9.0 or >= 11.0, sp2's active plan (its active
    GoalToken +0x44) not this plan -> PlanFailure.  Then phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 0:
            o = _brain(pt.sp2)
            if o is not None:
                o.push_event(EV_COMFORT, EMPTY, b.sprite)
            gm.setup_go_to_step(pt, 0x28)
            return
    s = pt.step
    if s in (0, 8):
        b.wait_and_watch_sprite3(pt.sp2, 1, 0)
    elif s == 2:
        if crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0)
            return
    elif s == 4:
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.f3D60 = GM.c_div(b.f3E08, 2)
        b.f3D6C = 0x20
        b.locomote_to_sprite1(pt.p2)
    elif s == 0xA:
        if crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 8)
            return
    elif s in (0xC, 0x34):
        _reward_and_succeed(b)
        return
    elif s == 0x28:
        b.play_uaction4(1, 0, pt.sp1, pt.sp2, True)
        b.eyes_sad()
    elif s == 0x2C:
        b.play_uaction4(0x1E1, 0, pt.sp1, pt.sp2, True)
    elif s == 0x2D:
        if b.get_distance_to_sprite1(pt.sp2) < b.f3E08:
            b.reset_stack(0, 5)
            gm.setup_go_to_step(pt, 0x30)
            return
    elif s == 0x2E:
        gm.setup_go_to_step(pt, 0x2C)
        return
    elif s == 0x30:
        b.wait_and_watch_sprite3(pt.sp2, 0x1F8, 0)
    elif s == 0x32:
        if crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0x30)
            return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        sp2 = pt.sp2
        o = _brain(sp2)
        if b.is_sprite_in_container1(sp2) or b.is_sprite_being_held_by_cursor1(sp2) \
                or (o is not None and getattr(o, 'f3E10', 0)):
            gm.plan_failure()
            return
        if (pt.step <= 0x24 or pt.step >= 0x2C) and \
                (o is None or o.gm.active_goal_token().pt.plan != pt.plan):
            gm.plan_failure()
            return
    _plan_tail(b, pt, before)


def plan_spray_sprite(b, pt):
    """PlanSpraySprite::Execute 0x00507540 (plan 0x5A; sp1 the bottle the pet holds, sp2 the pet
    to spray; byte table 0x0050775C, dword table 0x00507744).  Status 0 -> 1.
      0.0 ResetLocomoteVariables0, +0x3D6C = 0x40, LocomoteToSprite1(sp2).
      1.0 goto = 0; +0x4AF0 at GetSpriteLocation1(sp2) + (+0x3E08, 0) (vslot 0x38),
          ResetDockingVariables0, +0x3CB8 = MapFromUBall(10), +0x3C88 = rand2(0x20, 0x40) [draw],
          +0x3C78 = 0x14, BounceDockToSprite2(+0x4AF0, -1).
      1.3 step ticks / 14 (+0x40) > 10 -> PlanFailure, else SetupGoToStep(4).  (return)
      2.0 goto = 0; DropSprite2(0x4E, 0) (the bottle sprays as it is let go).
      3.0 reward + success.  (return)
    Tail: phase 1 before step 2.0 and not AmIAttachedToSprite1(sp1) (vslot 0x370) -> PlanFailure;
    phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D6C = 0x40
        b.locomote_to_sprite1(pt.p2)
    elif s == 4:
        pt.goto = 0
        x, y = b.get_sprite_location1(pt.sp2)
        b.f4AF0.place(x + b.f3E08, y)
        b.reset_docking_variables0()
        b.f3CB8 = b.map_from_uball(10)
        b.f3C88 = GM.rand2(b, 0x20, 0x40)
        b.f3C78 = 0x14
        b.bounce_dock_to_sprite2(b.f4AF0, -1)
    elif s == 7:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 4)
        return
    elif s == 8:
        pt.goto = 0
        b.drop_sprite2(0x4E, None)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and pt.step < 8 and not b.am_i_attached_to_sprite1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_cat_nap(b, pt):
    """PlanCatNap::Execute 0x004F38D0 (plan 0xD; sp1 the bed or g_EmptySprite / NULL; a28 the
    first step or -1, a2c the UAction of step 9.0; byte table 0x004F3DDC, dword table 0x004F3DA4,
    steps 0..9).  Status 0: status 1; a28 != -1 -> SetupGoToStep(a28), return (GoalCatNap passes
    0x24 / 8 / 0).
      0.0 ResetLocomoteVariables0, +0x3D74 = crand(100) < 10 [draw], LocomoteToSprite1(sp1).
      0.1 / 1.1 step ticks / 14 (+0x40) >= 8 -> sp1 = g_EmptySprite, SetupGoToStep(8), return.
      1.0 goto = 0; +0x3B8C = sp1 (XTSmartPtr +0x3B80), +0x3B90 = sp1 ? 3 : -1; ResetDocking-
          Variables0, SetFudgerNow(+0x20C8, 100), +0x3CB8 = MapFromUBall(0x1B), +0x3C88 =
          GetSpriteRotation1(this), BounceDockToSprite2(sp1, -1).
      1.3 SetupGoToStep(0), return.
      2.0 goto = 0; PlayUAction4(0x1B9, 0, sp1, sp2, 1).
      2.1 / 3.1 sp1 non-NULL, held (vslot 0x340) and not by this pet (GetWhatThisSpriteIsHolding1)
          -> SetupGoToStep(0x14), return.
      3.0 goto = 0; PlayUAction4(0x1C6, 0, sp1, sp2, 1).
      4.0 / 9.2 reward + success (return).
      5.0 +0x3B8C = NULL, +0x3B90 = -1, ResetStack(2, 5), SupressNextAutoTransition (vslot 0xBC),
          PlayUAction4(0x1FE, 0, sp1, sp2, 1).   5.2 PlanFailure (return).
      9.0 PlayUAction4(a2c, 0, sp1, sp2, 1).
    Tail (plan unchanged): phase 1: sp1 non-NULL, not g_EmptySprite and in a container (vslot
    0x35C) -> PlanFailure; then step < 8 and plan ticks / 14 (+0x3C) >= 0x14 -> sp1 =
    g_EmptySprite, SetupGoToStep(8).  Phases 2 / 3 standard."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 != -1:
            gm.setup_go_to_step(pt, pt.a28)
            return
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D74 = int(crand(b.rng, 100) < 10)
        b.locomote_to_sprite1(pt.p1)
    elif s in (1, 5):
        if pt.step_ticks14 >= 8:
            pt.sp1 = EMPTY
            gm.setup_go_to_step(pt, 8)
            return
    elif s == 4:
        pt.goto = 0
        b.f3B8C = pt.sp1
        b.f3B90 = 3 if pt.sp1 is not None else -1
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                       # Fudger::SetFudgerNow 0x00443F50
        b.f3CB8 = b.map_from_uball(0x1B)
        b.f3C88 = b.get_sprite_rotation1(b.sprite)
        b.bounce_dock_to_sprite2(pt.sp1, -1)
    elif s == 7:
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 8:
        pt.goto = 0
        b.play_uaction4(0x1B9, 0, pt.sp1, pt.sp2, True)
    elif s in (9, 0xD):
        sp1 = pt.sp1
        if sp1 is not None and b.get_sprite_holding_sprite1(sp1) is not None \
                and b.get_what_this_sprite_is_holding1(b.sprite) is not sp1:
            gm.setup_go_to_step(pt, 0x14)
            return
    elif s == 0xC:
        pt.goto = 0
        b.play_uaction4(0x1C6, 0, pt.sp1, pt.sp2, True)
    elif s in (0x10, 0x26):
        _reward_and_succeed(b)
        return
    elif s == 0x14:
        b.f3B8C = None
        b.f3B90 = -1
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.play_uaction4(0x1FE, 0, pt.sp1, pt.sp2, True)
    elif s == 0x16:
        gm.plan_failure()
        return
    elif s == 0x24:
        b.play_uaction4(pt.a2c, 0, pt.sp1, pt.sp2, True)
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1:
        if pt.sp1 is not None and pt.sp1 is not EMPTY and b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
        if pt.step < 8 and pt.ticks14 >= 0x14:
            pt.sp1 = EMPTY
            gm.setup_go_to_step(pt, 8)
            return
    _plan_tail(b, pt, before)


def plan_in_basket(b, pt):
    """PlanInBasket::Execute 0x004FA5B0 (plan 0x29; sp1 the basket; a28 1: jump straight in).
    Status 0: status 1; byte +0x6C = IsSpriteInThisContainer2(this, sp1) (vslot 0x364); set ->
    SetupGoToStep(8), return; sp1 held by someone (vslot 0x340) -> SetupGoToStep(4), return.
      0.0 WaitAndWatchSprite3(sp1, 1, 0).
      0.2 held -> step ticks / 14 (+0x40) < 11 -> SetupGoToStep(0), return; else PlanFailure.
      1.0 ResetLocomoteVariables0; (x, y) = GetSpriteLocation1(sp1) (vslot 0x31C); +0x3D6C = 0x80;
          +0x3DE8 = sp1 (XTSmartPtr +0x3DDC); LocomoteToPoint2(x, y - 200); plan unchanged ->
          LookAtSprite1(sp1).
      2.0 InBasket3(sp1, !+0x6C, a28 == 1) (vslot 0x680: the basket states).
      3.0 reward + success.  (return)
    Tail (plan unchanged): phase 1: sp1 in a container (vslot 0x35C) -> PlanFailure; held and 1.0
    <= step < 2.0 -> SetupGoToStep(0).  Phase 2 standard; phase 3 PlanFailure.  No draws."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        pt.f6C = int(b.is_sprite_in_this_container2(b.sprite, pt.sp1))
        if pt.f6C:
            gm.setup_go_to_step(pt, 8)
            return
        if b.get_sprite_holding_sprite1(pt.sp1) is not None:
            gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        b.wait_and_watch_sprite3(pt.sp1, 1, 0)
    elif s == 2:
        if b.get_sprite_holding_sprite1(pt.sp1) is not None:
            if pt.step_ticks14 < 0xB:
                gm.setup_go_to_step(pt, 0)
                return
            gm.plan_failure()
            return
    elif s == 4:
        b.reset_locomote_variables0()
        x, y = b.get_sprite_location1(pt.sp1)
        b.f3D6C = 0x80
        b.f3DE8 = pt.sp1
        b.locomote_to_point2(x, y - 200)
        if before != pt.plan:
            return
        b.look_at_sprite1(pt.sp1)
    elif s == 8:
        b.in_basket3(pt.sp1, not pt.f6C, pt.a28 == 1)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 1:
        if b.is_sprite_in_container1(pt.sp1):
            gm.plan_failure()
            return
        if b.get_sprite_holding_sprite1(pt.sp1) is not None and 3 < pt.step < 8:
            gm.setup_go_to_step(pt, 0)
            return
    _plan_tail(b, pt, before)


def plan_drop_zone(b, pt):
    """PlanDropZone::Execute 0x004F6370 (plan 0x17; steps by the table 0x004F6504): the
    transcription of tools/hostchar.py (same code, registered here for SleepWalk outside the
    travel scenes).  Status 0 -> 1, a28 == 1 -> SetupGoToStep(4), return.  Step 0: goto = 8,
    ResetLocomoteVariables0, +0x3D60 = +0x3E08 / 3, +0x3D75 = 0, LocomoteToPoint2(+0x4B80).  Step
    1: GetSpriteHoldingSprite1(sp1) is not this pet -> PlanFailure; step ticks / 14 >= 10 ->
    SetupGoToStep(4), return.  Step 4: goto = 8; AmIAttachedToSprite1(sp1) -> DropSprite2(0x4E,
    0), else PlanFailure.  Step 8: reward + success.  Then the tail.  No draws."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            b.gm.setup_go_to_step(pt, 4)
            return
    s = pt.step
    if s == 0:
        pt.goto = 8
        b.reset_locomote_variables0()
        b.f3D60 = GM.c_div(b.f3E08, 3)
        b.f3D75 = 0
        b.locomote_to_point2(b.f4B80[0], b.f4B80[1])
    elif s == 1:
        if b.get_sprite_holding_sprite1(pt.sp1) is not b.sprite:
            b.gm.plan_failure()
            return
        if pt.step_ticks14 >= 10:
            b.gm.setup_go_to_step(pt, 4)
            return
    elif s == 4:
        pt.goto = 8
        if pt.sp1 is EMPTY or not b.am_i_attached_to_sprite1(pt.sp1):
            b.gm.plan_failure()
            return
        b.drop_sprite2(0x4E, None)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# the event handlers

def event_clothed(b, t):
    """PetSprite::EventClothed 0x0049D3A0 (vslot 0x798, from HandleEvents for ids 0xF / 0x10):
    0xF (put on) -> AddGoal(GoalToken(0x12 Clothed, 0x63, t.sp1, t.sp2, -1, -1, -1)); 0x10
    (taken off) -> AddGoal(GoalToken(0x3A Metascript, 0x63, t.sp1, t.sp2, 0x17F, 1, -1)).  No
    draws."""
    if t.id == EV_CLOTHED_ON:
        b.gm.add_goal(GM.GoalToken(GOAL_CLOTHED, 0x63, t.sp1, t.sp2, -1, -1, -1))
    elif t.id == EV_CLOTHED_OFF:
        b.gm.add_goal(GM.GoalToken(GOAL_METASCRIPT, 0x63, t.sp1, t.sp2, 0x17F, 1, -1))


def event_background_change(b, t):
    """PetSprite::EventBackgroundChange 0x0049D020 (vslot 0x790, HandleEvents id 0x3B):
    DeleteAllGoalsBeyondIndex(-1, 0) (GoalManager vslot 0x34); HandleOnLedge(t) (vslot 0x788) ->
    nothing more; else DetachSprites(0x14, 0x29A), AddGoal(GoalToken(0x3A Metascript, 0x63,
    g_EmptySprite x2, 0x17B, 1, 0)).  No draws."""
    b.gm.delete_all_goals_beyond_index(-1, False)
    if b.handle_on_ledge(t):
        return
    b.detach_sprites(0x14, DETACH_ALL)
    b.gm.add_goal(GM.GoalToken(GOAL_METASCRIPT, 0x63, EMPTY, EMPTY, 0x17B, 1, 0))


EVENT_HANDLERS = {'EventClothed': event_clothed, 'EventBackgroundChange': event_background_change}

STATES = {ST_JUMP_ON_AND_RIDE_SPRITE: state_jump_on_and_ride_sprite,
          ST_TOSSER: state_tosser,
          ST_TOSSEE: state_tossee,
          ST_TOSSEE_CATCH: state_tossee_catch}
PLANS = {PLAN_ACT_NEGLECTED: plan_act_neglected,
         PLAN_DEFEND_ME: plan_defend_me,
         PLAN_LONELY: plan_lonely,
         PLAN_COMFORT_PET: plan_comfort_pet,
         PLAN_SPRAY_SPRITE: plan_spray_sprite,
         PLAN_CAT_NAP: plan_cat_nap,
         PLAN_IN_BASKET: plan_in_basket,
         PLAN_RIDE_ON_SPRITE: plan_ride_on_sprite,
         PLAN_JUMP_THROUGH_HOOP: plan_jump_through_hoop,
         PLAN_HOARD_SPRITES: plan_hoard_sprites,
         PLAN_GUARD_SPRITES: plan_guard_sprites,
         PLAN_TOSS_SPRITE_WITH_PET: plan_toss_sprite_with_pet, PLAN_LURE_MOUSE: plan_lure_mouse}
PLANS_DEFAULT = {PLAN_DROP_ZONE: plan_drop_zone}
GOAL_EXECUTES = {GOAL_METASCRIPT: goal_metascript_execute,
                 GOAL_CLOTHED: goal_clothed_execute,
                 GOAL_PUSH_WITH_NOSE: goal_push_with_nose_execute,
                 GOAL_SLEEP_WALK: goal_sleep_walk_execute,
                 GOAL_ACT_NEGLECTED: goal_act_neglected_execute,
                 GOAL_DEFEND_ME: goal_defend_me_execute,
                 GOAL_LONELY: goal_lonely_execute,
                 GOAL_COMFORT_PET: goal_comfort_pet_execute,
                 GOAL_WATCH_OBJECT: goal_watch_object_execute,
                 GOAL_SPRAY_SPRITE: goal_spray_sprite_execute,
                 GOAL_CAT_NAP: goal_cat_nap_execute,
                 GOAL_IN_BASKET: goal_in_basket_execute,
                 GOAL_RIDE_ON_SPRITE: goal_ride_on_sprite_execute,
                 GOAL_JUMP_THROUGH_HOOP: goal_jump_through_hoop_execute,
                 GOAL_HOARD_SPRITES: goal_hoard_sprites_execute,
                 GOAL_TOSS_SPRITE_WITH_PET: goal_toss_sprite_with_pet_execute,
                 GOAL_LURE_MOUSE: goal_lure_mouse_execute}
OVERRIDES = ('get_close_toy',)


def merge_into(PB):
    """goalmore.merge_into(PB) unless already done, then this module's mixin, dicts and event
    handlers (goalevent.EVENT_HANDLERS)."""
    import goalevent as GV
    if not all(k in PB.GOAL_EXECUTES for k in GMO.GOAL_EXECUTES):
        GMO.merge_into(PB)
    for k, v in vars(SoloTwoMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    for k, v in PLANS_DEFAULT.items():
        PB.PLANS.setdefault(k, v)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)
    GV.EVENT_HANDLERS.update(EVENT_HANDLERS)


# --------------------------------------------------------------------------------------------
# self-test: the goal forced on the first pet (gm.add_goal), run until it is left

# name: (goal, lnz, scene, (a28, a2c, a30), options).  Options: 'pet2' another pet's LNZ, 'family'
# (age: the second pet is the first one's mother, the first the baby), 'toys' made at the floor,
# 'sp1' / 'sp2' (goalexec._selftest_sprite forms), 'mode' the goal's +0x3C, 'expect' the plans
# ('states' the pet states) that must be seen, 'trait' traits forced to 100 (MapTraitToRange / GetTraitValue2: test only).
SOLO2_GOALS = {
    'metascript': (GOAL_METASCRIPT, GE.CALICO, 'Family_Room', (0x17F, 1, -1), {'expect': (PLAN_METASCRIPT,)}),
    'clothed': (GOAL_CLOTHED, GE.CALICO, 'Family_Room', (-1, -1, -1), {'expect': (PLAN_METASCRIPT,)}),
    'clothed-dog': (GOAL_CLOTHED, GE.BULLDOG, 'Kitchen', (-1, -1, -1), {'expect': (PLAN_METASCRIPT,)}),
    'push-with-nose': (GOAL_PUSH_WITH_NOSE, GE.BULLDOG, 'Back_Yard', (-1, -1, -1),
                       {'sp1': 'toy:Stick@560,640', 'expect': (PLAN_PUSH_WITH_NOSE,)}),
    'sleep-walk': (GOAL_SLEEP_WALK, GE.BULLDOG, 'Back_Yard', (-1, -1, -1),
                   {'expect': (PLAN_METASCRIPT,), 'ticks': 6000}),
    'sleep-walk-toy': (GOAL_SLEEP_WALK, GE.BULLDOG, 'Family_Room', (-1, -1, -1),
                       {'mode': 1, 'toys': (('Bone', (560, 640)),), 'near': ('Bone',), 'expect': (PLAN_PICK_UP_SPRITE,),
                        'ticks': 6000}),
    'sleep-walk-cat': (GOAL_SLEEP_WALK, GE.CALICO, 'Back_Yard', (-1, -1, -1), {'expect': ()}),
    'act-neglected': (GOAL_ACT_NEGLECTED, GE.CALICO, 'Family_Room', (-1, -1, -1), {'expect': (PLAN_ACT_NEGLECTED,)}),
    'act-neglected-dog': (GOAL_ACT_NEGLECTED, GE.BULLDOG, 'Back_Yard', (-1, -1, -1), {'expect': (PLAN_ACT_NEGLECTED,)}),
    'defend-me': (GOAL_DEFEND_ME, 'Catz/Calico/LNZ/CAKIT.lnz', 'Family_Room', (-1, -1, -1),
                  {'family': 1, 'pet2': GE.CALICO, 'sp2': 'pet2', 'noticed': 1, 'expect': (PLAN_DEFEND_ME,)}),
    'lonely': (GOAL_LONELY, GE.CALICO, 'Family_Room', (-1, -1, -1), {'expect': (PLAN_LONELY, PLAN_FOLLOW_SPRITE)}),
    'lonely-dog': (GOAL_LONELY, GE.BULLDOG, 'Back_Yard', (-1, -1, -1), {'expect': (PLAN_LONELY, PLAN_FOLLOW_SPRITE)}),
    'comfort-pet': (GOAL_COMFORT_PET, 'Catz/Calico/LNZ/CAKIT.lnz', 'Family_Room', (-1, -1, -1),
                    {'pet2': GE.CALICO, 'family': 5, 'age2': 80, 'sp2': 'pet2', 'expect': (PLAN_COMFORT_PET,)}),
    'comfort-pair': (GOAL_COMFORT_PET, 'Catz/Calico/LNZ/CAKIT.lnz', 'Family_Room', (-1, -1, -1),
                     {'pet2': GE.CALICO, 'family': 5, 'age2': 80, 'sp2': 'pet2', 'goal2': True,
                      'expect': (PLAN_COMFORT_PET,), 'expect2': ((GOAL_COMFORT_PET, PLAN_COMFORT_PET),)}),
    'comfort-pet-adult': (GOAL_COMFORT_PET, GE.CALICO, 'Family_Room', (-1, -1, -1),
                          {'pet2': 'Catz/Calico/LNZ/CAKIT.lnz', 'family2': 5, 'age1': 80, 'sp2': 'pet2'}),
    'watch-object': (GOAL_WATCH_OBJECT, GE.CALICO, 'Back_Yard', (-1, -1, -1),
                     {'sp1': 'toy:Stick@600,640', 'expect': (PLAN_GO_TO_SPRITE, PLAN_METASCRIPT)}),
    'spray-sprite': (GOAL_SPRAY_SPRITE, GE.BULLDOG, 'Back_Yard', (-1, -1, -1),
                     {'pet2': GE.CALICO, 'toys': (('Water Spray Bottle', (560, 640)),),
                      'sp1': 'toy:Water Spray Bottle', 'sp2': 'pet2', 'expect': (PLAN_PICK_UP_SPRITE,)}),
    # mode 0 (a nap where it is: PlanCatNap from step 9, UAction 0x1BB), then mode 1: no basket /
    # doll / 0x12 toy -> mode 2 (no shelf) -> mode 3: the White Pillow (adj 0 == 6, 0x17 >= 75, 8 >= 75)
    'cat-nap': (GOAL_CAT_NAP, GE.CALICO, 'Family_Room', (-1, -1, -1),
                {'toys': (('White Pillow', (560, 640)),), 'expect': (PLAN_CAT_NAP,), 'ticks': 6000}),
    'cat-nap-doll': (GOAL_CAT_NAP, GE.CALICO, 'Family_Room', (-1, -1, -1),
                     {'mode': 1, 'toys': (('Wool Chew Doll', (560, 640)),), 'expect': (PLAN_PICK_UP_SPRITE,),
                      'ticks': 6000}),
    # GoalInBasket on the Wicker Basket: PlanInBasket walks to it and InBasket3 has the pet jump in
    # (StateJumpIntoBasket 0x27, tools/petbasket.py), peek and jump out
    'in-basket': (GOAL_IN_BASKET, GE.CALICO, 'Family_Room', (-1, -1, -1),
                  {'toys': (('Wicker Basket', (560, 640)),), 'sp1': 'toy:Wicker Basket', 'expect': (PLAN_IN_BASKET,),
                   'states': (ST_JUMP_INTO_BASKET, ST_PEEK_FROM_BASKET, ST_JUMP_OUT_OF_BASKET), 'ticks': 3000}),
    # a ball at rest: PlanRideOnSprite walks to it (the RideOnSprite walk, +0x3D88 = 3) and fails
    # at 0.1 on its first tick (speed < 5); GoalRideOnSprite's status 4 draw (< 50 with seeds 1, 2)
    # -> SwatSprite
    'ride-on-sprite': (GOAL_RIDE_ON_SPRITE, GE.CALICO, 'Family_Room', (-1, -1, -1),
                       {'toys': (('Beach Ball', (560, 640)),), 'sp1': 'toy:Beach Ball', 'expect': (PLAN_SWAT_SPRITE,)}),
    # test only: the ball's speed (+0x3BD8) held at 6 every tick: the walk catches it, RideOnSprite1
    # -> StateJumpOnAndRideSprite
    'ride-on-sprite-moving': (GOAL_RIDE_ON_SPRITE, GE.CALICO, 'Family_Room', (-1, -1, -1),
                              {'toys': (('Beach Ball', (560, 640)),), 'sp1': 'toy:Beach Ball', 'speed': 6.0,
                               'expect': (PLAN_RIDE_ON_SPRITE,)}),
    # test only: the cursor sprite itself as the held sprite (IsSpriteBeingHeldByCursor1(g_CursorSprite)
    # holds)
    'jump-through-hoop': (GOAL_JUMP_THROUGH_HOOP, GE.BULLDOG, 'Family_Room', (-1, -1, -1),
                          {'sp1': 'cursor', 'expect': (PLAN_JUMP_THROUGH_HOOP,)}),
    # the Silver Hoop (tools/toybeh/_sprite_hoop.py, adj 2 == 0x28) picked up by the cursor where it
    # lies (test only: the button pressed on it after the warm-up and held, the cursor kept still)
    'jump-through-hoop-held': (GOAL_JUMP_THROUGH_HOOP, GE.BULLDOG, 'Family_Room', (-1, -1, -1),
                               {'toys': (('Silver Hoop', (600, 520)),), 'sp1': 'toy:Silver Hoop', 'held': True,
                                'expect': (PLAN_JUMP_THROUGH_HOOP,)}),
    # two dogs: pet 1 picks the Bone up, takes it to the bottom left, throws (PushEvent 0x1D to pet 2:
    # its own TossSpriteWithPet, a28 = 0, the catcher)
    'toss-sprite-with-pet': (GOAL_TOSS_SPRITE_WITH_PET, GE.BULLDOG, 'Family_Room', (1, -1, -1),
                             {'pet2': GE.BULLDOG, 'toys': (('Bone', (560, 640)),), 'sp1': 'toy:Bone',
                              'sp2': 'pet2', 'expect': (PLAN_PICK_UP_SPRITE, PLAN_TOSS_SPRITE_WITH_PET),
                              'expect2': ((GOAL_TOSS_SPRITE_WITH_PET, PLAN_TOSS_SPRITE_WITH_PET),), 'ticks': 5000}),
    # GetHoardingSprite: no shelf -> a toy of the area farther than 150 from the haul-to point
    'hoard-sprites': (GOAL_HOARD_SPRITES, GE.BULLDOG, 'Family_Room', (-1, -1, -1),
                      {'toys': (('Bone', (560, 640)),), 'expect': (PLAN_PICK_UP_SPRITE,), 'ticks': 4000}),
    'hoard-sprites-cat': (GOAL_HOARD_SPRITES, GE.CALICO, 'Family_Room', (-1, -1, -1),
                          {'toys': (('Bone', (560, 640)),), 'expect': (PLAN_PICK_UP_SPRITE,), 'ticks': 4000}),
}
# The Bone's InitToyLnzAndScp reseeds rand() from the clock (Randomize) when it is made, and its GetResting* draws (5) moved
# what follows: toss-sprite-with-pet
# seeds 1..19, 21..45: the other dog never takes TossSpriteWithPet up (20 does).
SOLO2_SEEDS = {'toss-sprite-with-pet': (20,)}


def _trace_draws(rng, log):
    """goalmore._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance',
                                                       'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goalsolo2.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest(name, seed=1, ticks=None, verbose=True):
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, lnz, scene, args, o = SOLO2_GOALS[name]
    ticks = ticks or o.get('ticks', 3000)
    run = SA.SceneRun(scene, None, seed)
    for t, at in o.get('toys', ()):
        run.make_toy(t, at)
    p1 = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (430, 600), brain=True)
    b1 = p1.brain
    b1.init_goalexec()
    b1.know_run_toys()
    p2 = b2 = None
    if o.get('pet2'):
        p2 = run.add_pet(os.path.join(S.ROOT, 'res', o['pet2']), [], (640, 610), brain=True)
        b2 = p2.brain
        b2.init_goalexec()
        b2.know_run_toys()
    if o.get('noticed'):                                 # test only: the pets saw each other just now
        b1.set_frame_last_noticed(b1.sprite_id(p2.s), b1.frame())
        b2.set_frame_last_noticed(b2.sprite_id(b1.sprite), b2.frame())
    for _ in range(3):
        run.step()
    if b2 is not None and (o.get('family') or o.get('family2')):
        import born as BO
        if getattr(b1, 'pet_id', None) is None or b1.pet_id == b2.pet_id:
            p1.s['sid'], p2.s['sid'] = 3001, 3002
        if o.get('family'):
            BO.make_family(b2, b1, o['family'])          # pet 2 the mother, pet 1 her baby
        else:
            BO.make_family(b1, b2, o['family2'])         # pet 1 the mother of pet 2
    if o.get('age1'):
        b1.bio[8].set_val(o['age1'])                    # test only: a grown-up (adult cats start at 30)
    if o.get('age2'):
        b2.bio[8].set_val(o['age2'])
    for t in o.get('near', ()):                          # test only: the toy put by the pet, on the floor
        x, y = b1.get_sprite_location1(b1.sprite)
        GE._selftest_sprite(b1, 'toy:%s@%d,%d' % (t, x + 80, y + 20))
    draws = []
    _trace_draws(b1.rng, draws)

    def spr(x):
        if x == 'pet2':
            return p2.s
        if x == 'cursor':
            return b1.cursor_sprite
        return GE._selftest_sprite(b1, x)
    sp1 = spr(o['sp1']) if o.get('sp1') else EMPTY
    sp2 = spr(o['sp2']) if o.get('sp2') else EMPTY
    if o.get('held') and isinstance(sp1, dict):          # test only: the cursor picks sp1 up
        from scenebeh._engine import get_draw_point      # (the button held down from here on)
        run.press(*get_draw_point(sp1))
        for _ in range(2):
            run.step()
    out = {'name': name, 'seed': seed, 'plans': [], 'steps': set(), 'states': [], 'end': None,
           'unported': set()}
    tok = GM.GoalToken(goal, 100, sp1, sp2, *args)
    b1.gm.add_goal(tok)
    if o.get('goal2'):                                   # the other pet given the same goal on pet 1
        b2.gm.add_goal(GM.GoalToken(goal, 100, EMPTY, p1.s, *args))
    g0 = b1.gm.goals[0]
    if o.get('mode') and g0.goal == goal:                # test only: restart it in another mode
        g0.f3C = o['mode']
        g0.status = 0
        b1.gm.update_goals()
    if verbose:
        print('== %s (%s, %s) seed %d' % (name, lnz.split('/')[1], scene, seed))
    last = None
    nrun = len(run.events)
    seen = any(x.goal == goal for x in b1.gm.goals)
    if not seen:                                         # ended (or refused) at once
        out['end'] = run.tick
        ticks = 0
    out['goals2'] = []
    for _t in range(ticks):
        d0 = len(draws)
        if o.get('speed') is not None and isinstance(sp1, dict):
            sp1.setdefault('vars', {})['s3BD8'] = o['speed']      # test only: a moving sprite
        run.step()
        raw = [(i, a) for (_tk, i, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for _i, e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
            elif e[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                out['unported'].add(tuple(str(x) for x in e[1:3]))
        if b2 is not None:
            g2 = b2.gm.goals[0]
            if (g2.goal, g2.pt.plan) not in out['goals2']:
                out['goals2'].append((g2.goal, g2.pt.plan))
        g = b1.gm.goals[0]
        mine = g.goal == goal
        if mine:
            if g.pt.plan not in out['plans']:
                out['plans'].append(g.pt.plan)
            out['steps'].add((g.pt.plan, g.pt.step))
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b1.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d g%3d st%d m%d p%3d %2d.%d | state %02X | draws %s' % (
                run.tick, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4),
                GM.c_rem(g.pt.step, 4), b1.sm.cur, GE._fmt_draws(draws[d0:])))
        last = key
        seen = seen or mine
        if seen and not mine and not any(x.goal == goal for x in b1.gm.goals):
            out['end'] = run.tick
            break
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(SOLO2_GOALS):
        for seed in seeds or SOLO2_SEEDS.get(name, (1, 2)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and int(u[1]) in GOAL_EXECUTES)
                   or u[0] == 'plan.unported']
            exp = SOLO2_GOALS[name][4].get('expect', ())
            exp2 = SOLO2_GOALS[name][4].get('expect2', ())
            open_ = SOLO2_GOALS[name][4].get('open', False)
            good = not bad and all(p in r['plans'] for p in exp) and (open_ or r['end'] is not None) \
                and all(p in r['goals2'] for p in exp2) \
                and all(st in r['states'] for st in SOLO2_GOALS[name][4].get('states', ()))
            print('  -> plans %s, ended %s, own draws %d, unported %s%s  %s' % (
                r['plans'], r['end'], len(r['own_draws']), sorted(r['unported']),
                ', pet 2 %s' % r['goals2'] if r['goals2'] else '', 'OK' if good else 'FAIL'))
            ok = ok and good
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
