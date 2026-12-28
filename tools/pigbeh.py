#!/usr/bin/env python3
"""Pig.dog (class PigSprite): the only breed whose DLL changes behaviour.  Module addresses are
Pig.dog's (image base 0x10000000), read in its disassembly (tools/dlldis.py).  faithful/pigbeh.js is the twin.

InitPet 0x10001120 registers, in this order (register()):
  goals   rooting 0x4E90 (+0x4BF0), "make a mess" 0x4E9A (+0x4BEC), pigRollOnGround 0x4E99 (+0x4BF4),
          pigPushWithNose 0x4E9B (+0x4BF8), all 'DEF '
  plans   rooting (+0x4BE4), pigRollOnGround (+0x4BE0), 'PIG '
  state   StatePigSwatting (class word [0x1000B14E], +0x4BE8)
and +0x4C0C = timeGetTime() / 17.  The registry is global, so every pet asks these Filters once a Pig was
made; all of them want a pet that is neither a Catz nor a Dogz and a PigSprite, some after AmIOKToDoStuff's
draws.

PigSprite overrides (vtable 0x10007E90): CanIPounce (0x39C) / CanISnagHang (0x3A0) false; PetJustAteSomething
(0x4BC); MeetFoodFinickinessRequirement (0x4C0): any sprite; HandleMiscEnvironment (0x4D8); GetSwatMissDistance
(0x5F8); SwatSprite1 (0x6F8); EventDisciplineToy (0x7A0, tools/goalevent.py); FindSomethingToEat (0x4C4) is the
exe's again.  The rest (InitPet's files, genome, eyes, icons) is data: faithful/breedinit.js, faithful/breedgenome.js."""
import petbrain  # noqa: F401  (first: petbrain loads goalfilters / goalexec)
import goalexec as GE
import goalmanager as GM
import locomote as LO
from goalfilters import DataValue, EMPTY, _att_dv100, c_div, is_empty
from goalexec import cdiv, crand, norm_angle, round_dist

BREED = 'Dogz/Pig'
STATE_SWATTING_CLS = 0x6200              # the word at 0x1000B14E
PLAN_PICK_UP_SPRITE, PLAN_PUSH_WITH_NOSE, PLAN_NAUGHTY_MAKE_A_MESS = 0x41, 0x46, 0x3B
REGION_ROOT = 8                          # Area::GetAdjRegion's number of the ground a pig rolls on


def _is_pig(b):
    """Neither GetIsDogz (0x18) nor GetIsCatz (0x14), and a PigSprite (dynamic_cast)."""
    return getattr(b, 'is_pig', False)


def _gate(b, b19, b1a, b1b):
    """The Goal bytes' test (goalfilters._gate) for a goal of this DLL."""
    if b.f4904 != -1 and not b19:
        return False
    if b.get_is_newborn() and not b1a:
        return False
    if b.get_is_infant() and not b1b:
        return False
    return True


def _toy_4_5(b, sp1):
    """The pointer test sp1 != NULL && adj 0 == 4 / 5 (NULL and g_EmptySprite: adj 0 is neither)."""
    return b.get_adj_value_of(sp1, 0) in (4, 5)


# -- goals ----------------------------------------------------------------------------------------
def rooting_filter(b, context, event, sp1, sp2):
    """GoalRooting::Filter 0x10003830: contexts 0, 1, 3; g_ShlGlobals+0x30; sp1 and sp2 empty.  Hungry
    (biorhythm 1 < 10) and awake (biorhythm 0 > 20): prio 0x62, weight 75 * 1.2; else 0x4B, 75.  No draws."""
    if not _gate(b, 0, 0, 0) or context not in (0, 1, 3) or not b.shl_30():
        return None
    if _toy_4_5(b, sp1) or not _is_pig(b) or not is_empty(sp1) or not is_empty(sp2):
        return None
    hunger, energy = b.get_pet_biorhythm2(1), b.get_pet_biorhythm2(0)
    if hunger < 10 and energy > 0x14:
        return int(75.0 * 1.2), 0x62, EMPTY, EMPTY, -1, -1, -1
    return 75, 0x4B, EMPTY, EMPTY, -1, -1, -1


def rooting_execute(b, g, plan):
    """GoalRooting::Execute 0x10003B70.  Mode +0x3C: 0 root about (its plan; sp1 = NULL; 70 % a28 = 1: run on
    screen first), 1 pick up what was found.  Status 3: mode 0 with a28 == 1 -> 5; nothing found -> as it
    is; else mode 1; after mode 1 90 % mode 0 again, else 5.  Status 4 -> 5."""
    if g.status == 0:
        g.f138 = 1
        if g.f3C == 0:
            b.detach_sprites(5, 0x29A)
            g.pt.plan = plan
            g.sp1 = GM.NULL                          # not g_EmptySprite (0x10003CE7)
            if crand(b.rng, 100) < 0x46:
                g.pt.a28 = 1
        elif g.f3C == 1:
            g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.sp1 = g.p1
            g.pt.a28 = 0
            g.pt.a2c = 1
    elif g.status == 3:
        if g.f3C == 0:
            if g.pt.a28 == 1:
                g.status = 5
                return
            if g.sp1 is None:
                return
            g.f3C = 1
        elif crand(b.rng, 100) < 0x5A:
            g.f3C = 0
        else:
            g.status = 5
            return
        g.status = 0
        b.gm.update_goals()
    elif g.status == 4:
        g.status = 5


def mess_filter(b, context, event, sp1, sp2):
    """GoalNaughtyMakeAMess::Filter 0x10002780: contexts 2 and 3; g_ShlGlobals+0x30; AmIOKToDoStuff (draws);
    sp1 and sp2 empty.  Prio 0x62, weight 100."""
    if not _gate(b, 0, 0, 0) or context not in (2, 3) or not b.shl_30() or not b.am_i_ok_to_do_stuff():
        return None
    if not _is_pig(b) or not is_empty(sp1) or not is_empty(sp2):
        return None
    return 100, 0x62, EMPTY, EMPTY, -1, -1, -1


def mess_execute(b, g):
    """GoalNaughtyMakeAMess::Execute 0x10002A10."""
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_NAUGHTY_MAKE_A_MESS
    elif 2 < g.status <= 4:
        g.status = 5


def roll_filter(b, context, event, sp1, sp2):
    """GoalPigRollOnGround::Filter 0x10002AE0: contexts 2 and 3 (no test of the Goal bytes); AmIOKToDoStuff
    (draws); sp1 and sp2 empty; the area has a region 8.  Prio 0x62, weight 100."""
    if context not in (2, 3) or not b.am_i_ok_to_do_stuff():
        return None
    if _toy_4_5(b, sp1) or not _is_pig(b) or not is_empty(sp1):
        return None
    if not b.get_adj_region(REGION_ROOT) or not is_empty(sp2):
        return None
    return 100, 0x62, EMPTY, EMPTY, -1, -1, -1


def roll_execute(b, g, plan):
    """GoalPigRollOnGround::Execute 0x10002D70."""
    if g.status == 0:
        b.detach_sprites(5, 0x29A)
        g.f138 = 1
        g.pt.plan = plan
    elif 2 < g.status <= 4:
        g.status = 5


def push_filter(b, context, event, sp1, sp2):
    """GoalPigPushWithNose::Filter 0x100030C0: GoalPushWithNose's (0x004E4A70) for a Pig of any age: no
    bonus, trait 10 against DataValue(100, 50)."""
    if not _gate(b, 0, 0, 1) or context not in (2, 3) or b.shl_2b() or not b.shl_30():
        return None
    if not b.am_i_ok_to_do_stuff() or _toy_4_5(b, sp1) or not _is_pig(b):
        return None
    if not is_empty(sp1):
        if b.is_sprite_in_container1(sp1) or b.get_adj_value_of(sp1, 8) > 0x50 or sp1 is b.cursor_sprite:
            return None
    else:
        sp1 = b.find_small_desktop_toy()
        if sp1 is None:
            return None
    if not b.i_feel_ok_about(sp1) or b.i_feel_finicky_about(sp1):
        return None
    att = _att_dv100(b, sp1)
    if not is_empty(sp2):
        return None
    m10 = b.match_attitude(DataValue(100, 0x32), 10)
    m1 = b.match_attitude(DataValue(100, 0x4B), 1)
    return c_div(att, 3) + c_div(m10, 3) + m1, 0x62, sp1, EMPTY, -1, -1, -1


def push_execute(b, g):
    """GoalPigPushWithNose::Execute 0x10003570: GoalPushWithNose's (0x004E4F30) without +0x139 = 1."""
    if g.status == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            g.status = 5
            return
        g.pt.plan = PLAN_PUSH_WITH_NOSE
        g.pt.sp1 = g.sp2 if g.sp2 is not None and g.sp2 is not EMPTY else g.sp1
        g.pt.sp2 = g.p2
        g.pt.f58 = 0
    elif g.status == 3:
        b.eyes_normal()
        g.status = 5
    elif g.status == 4:
        g.status = 5


# -- plans ----------------------------------------------------------------------------------------
def _rooting_point(b):
    """0x10004280(pet, &pt): +0x3E08 ahead of the pet, 15 / 256 of a turn either way [draw]; off the playpen:
    behind it instead [draw] -> (it is in the playpen, the point)."""
    loc = b.get_sprite_location1(b.sprite)
    rot = b.get_sprite_rotation1(b.sprite)
    L, T, R, B = b.pet.run.playpen
    p = loc
    for turn in (0, 0x80):
        p = LO.project_point(loc, norm_angle(GM.rand2(b, -0xF, 0xF) + rot + turn), b.f3E08)
        if L <= p[0] < R and T <= p[1] < B:
            return True, p
    return False, p


def plan_rooting(b, pt):
    """PlanRooting::Execute 0x10003D50 (dword table 0x10004238, byte table 0x10004260, steps 0..0x10).  Status 0:
    status 1; a28 == 1 -> step 2.0.
      0.0  _rooting_point, none -> PlanFailure; ResetLocomoteVariables0; +0x3D88 = 4, +0x3D75 = 0, LookForward,
           +0x3D78 = 1, +0x3D6C = 0x40; LocomoteToPoint2.
      0.1  every 10th g_ShlGlobals+0x360, from step ticks / 14 > 0: GetAllToys(0, 0, &l, 1, 0); none -> reward +
           PlanSuccess; the first toy within +0x3E08 and 0x20 of straight ahead -> the goal's and the plan's
           sp1, step 1.0.   0.2 -> step 0.0.
      1.0  +0x6C = adj 8 <= 30 and adj 4 == -1; +0x6C and 80 % [draw, always] -> reward + PlanSuccess; else
           PlayUAction4(0x183, 0, sp1, itself, 1), LookAtSprite1(sp1).  1.2 +0x6C -> reward + PlanSuccess, else a
           grunt (sound 7), step 0.0.  1.3 PlanFailure.
      2.0  GetOnscreenIfNeeded -> LocomoteToPoint2 there, else step 3.0.
      3.0  PlayDogAction4(0x668, 0, sp1, sp2).   4.0 reward + PlanSuccess."""
    before, gm = pt.plan, b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 1:
            pt.step = 8
    s = pt.step
    if s == 0:
        ok, p = _rooting_point(b)
        pt.f70, pt.f74 = p
        if not ok:
            gm.plan_failure()
            return
        b.reset_locomote_variables0()
        b.f3D88 = 4
        b.f3D75 = 0
        b.look_forward()
        b.f3D78 = 1
        b.f3D6C = 0x40
        b.locomote_to_point2(pt.f70, pt.f74)
    elif s == 1:
        if b.shl.f360 % 10 == 0 and pt.step_ticks14 > 0:
            toys = b.get_all_toys(None, False, True)
            if not toys:
                GE._reward_and_succeed(b)
                return
            for t in toys:
                if b.get_distance_to_sprite1(t) >= b.f3E08:
                    continue
                a = b.get_angle_between_sprites2(t, b.sprite)
                if abs(norm_angle(b.get_sprite_rotation1(b.sprite) - a)) < 0x20:
                    gm.active_goal_token().sp1 = t
                    pt.sp1 = t
                    gm.setup_go_to_step(pt, 4)
                    return
    elif s == 2:
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 4:
        pt.f6C = int(b.get_adj_value_of(pt.sp1, 8) <= 0x1E and b.get_adj_value_of(pt.sp1, 4) == -1)
        if crand(b.rng, 100) < 0x50 and pt.f6C:
            GE._reward_and_succeed(b)
            return
        b.play_uaction4(0x183, 0, pt.sp1, b.sprite, True)
        b.look_at_sprite1(pt.sp1)
    elif s == 6:
        if pt.f6C:
            GE._reward_and_succeed(b)
            return
        b.map_and_play_pet_sound(7)
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 7:
        gm.plan_failure()
        return
    elif s == 8:
        ok, p = b.get_onscreen_if_needed()
        if not ok:
            gm.setup_go_to_step(pt, 0xC)
            return
        b.reset_locomote_variables0()
        b.locomote_to_point2(*p)
    elif s == 0xC:
        b.play_dog_action4_full(0x668, 0, pt.sp1, pt.sp2)
    elif s == 0x10:
        GE._reward_and_succeed(b)
        return
    GE._plan_tail(b, pt, before)


def plan_roll(b, pt):
    """PlanPigRollOnGround::Execute 0x10002E30.  0.0: the area's region 0, when empty made a copy of region 8 (the
    area keeps it); still empty -> PlanFailure; a rect of it [draw], a point in that [2 draws],
    ResetLocomoteVariables0, LocomoteToPoint2.  1.0 goto 0, PlayUAction4(0x1AA, 0, sp1, sp2, 1).  2.0 reward +
    PlanSuccess."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    if pt.step == 0:
        if not b.get_adj_region(0):
            b.copy_adj_region(REGION_ROOT, 0)
        r = b.pick_area_region_rect(0)
        if r is None:
            b.gm.plan_failure()
            return
        pt.f70 = GM.rand2(b, r[0], r[2])
        pt.f74 = GM.rand2(b, r[1], r[3])
        b.reset_locomote_variables0()
        b.locomote_to_point2(pt.f70, pt.f74)
    elif pt.step == 4:
        pt.goto = 0
        b.play_uaction4(0x1AA, 0, pt.sp1, pt.sp2, True)
    elif pt.step == 8:
        GE._reward_and_succeed(b)
        return
    GE._plan_tail(b, pt, before)


# -- the state ------------------------------------------------------------------------------------
def state_pig_swatting(b, enter, exit_):
    """StatePigSwatting::Execute 0x100044B0: StateSwatting's (0x00515CE0) with one action (0x4F) for every
    height.  Cue 7: a miss (GetSwatMissDistance > 60, unless the target is in a container and it is < 100) -> step
    status 4; what is not in the shelf (or no shelf here) -> step status 4 as well; else _pig_hit."""
    rng = b.rng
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
    tgt = b.f4B20
    if b.cued(7):
        facing = b.get_orientation_info(b.map_from_uball(4), tgt)[2]
        b.set_head_tracking(1, tgt, 0, 0x9C4, 0)
        if 0 <= facing <= 3:                                  # always
            miss = b.get_swat_miss_distance()
            if miss > 0x3C and not (b.is_sprite_in_container1(tgt) and miss < 0x64):
                b.set_plan_step_status(4)
                return
            _pig_hit(b, tgt)
            return
    if not r & 1:
        return
    typ = b.get_target_height(tgt, b.map_from_uball(4))
    if not b.vm.env.shl_30:
        typ = 2
    a = 0x4F if 1 <= typ <= 8 else -1
    if crand(rng, 100) < 0x4B:
        b.map_and_play_pet_sound(0x1F)
    b.push_dog_action(a)
    b.pet_gets_tired_and_hungry(1, 1)
    if typ != b.f494C:
        b.f494C = typ
        b.f4948 = 0
    b.f4B78 += 2 if b.f494C == 8 else 1
    if crand(rng, 100) < 0x14 and b.vm.env.shl_30:
        b.f4950 = int(crand(rng, 100) >= 0x32) + 1
    if b.f4B78 > cdiv(b.biorhythm(0), 0x14) and crand(rng, 100) < 0x32 \
            or b.is_this_a_mouse(tgt) and GE._mouse_state(tgt) == 1:
        b.set_plan_step_status(4)
        return
    b.pop_script()


def _pig_hit(b, tgt):
    """0x1000466B .. 0x10004A96: the angle = the own rotation +- (rand() >> 2) % 50 by the paw; the case is shoved,
    a toy knocked out of it (SpurtFromShelf(10, ...)) unless one draw in 100 is 70 or more (not asked while the goal
    is TrainTricks / HoardSprites / Naughty)."""
    import caseshelf
    rng = b.rng
    b.f4B7C = 1
    in_shelf = b.is_sprite_in_shelf1(tgt)
    minimized = in_shelf and b.is_shelf_minimized()
    if not in_shelf or not b.is_shelf_here():
        b.set_plan_step_status(4)
        return
    case = b.g_case_ptr()
    L, T, R, B = b.sprite_rect(b.sprite)
    cL, cT, cR, cB = b.sprite_rect(case)
    over_case = L < cR and T < cB and R > cL and B > cT and cB - B > 10
    d = crand(rng, 0x32)
    rot = b.get_sprite_rotation1(b.sprite)
    ang = norm_angle(rot + d if b.f4944 == 0 else rot - d)
    if tgt is b.cursor_sprite and b.cursor_f3cc4() < 0x16F8:
        p = LO.project_point(b.get_sprite_location1(tgt), ang, 0x32)
        b.set_cursor_position(p[0], p[1])
    else:
        ang = -ang
        if minimized or over_case:
            v = LO.project_point((0, 0), ang, 0x19)
            b.case_set_velocity(v[0], v[1])
            b.case_play_sound(crand(rng, 7) + 5)
        else:
            out = True
            if tgt is not case:
                v = LO.project_point((0, 0), ang, 10)
                b.case_set_velocity(v[0], v[1])
                b.case_play_sound(crand(rng, 7) + 5)
                if b.gm.active_goal_token().goal not in (0x67, 0x2A, 0x3E):
                    out = crand(rng, 100) < 0x46
            if out and b.get_adj_value_of(tgt, 0) == 6:
                b.move_sprite_to_here(tgt)
                a = ((rng.rand() >> 2) & 0xFF) - 0x80
                caseshelf.spurt_from_shelf(b.pet.run, tgt, 10, a)
                b.set_used(tgt)
                if b.get_adj_value_of(tgt, 2) == 0x20:
                    b.sprite_play_foley_sound(tgt, 1, -1)
                b.set_plan_step_status(3)
                return
    if b.f4B7C and crand(rng, 100) < 0x4B:
        b.set_plan_step_status(3)
        return
    b.new_state(b.f4BE8)


# -- PigSprite ------------------------------------------------------------------------------------
class PigBrain(petbrain.Brain):
    """The brain of a PigSprite: petbrain.Brain with the DLL's overrides."""
    is_pig = True

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.f4BE8 = register(self.pet.run)
        import petinit
        self.f4C0C = petinit.time_get_time(self.pet.run) // 17                      # timeGetTime() / 17, InitPet 0x100011A9

    @staticmethod
    def can_i_pounce():
        return False                                          # 0x10002550

    @staticmethod
    def can_i_snag_hang():
        return False                                          # 0x10002560

    def meet_food_finickiness_requirement(self, sp):
        return sp is not None                                 # 0x10002720

    def pet_just_ate_something(self, sp):
        """0x10002450: PetSprite's, then a food of no weight (adj 13 == 0): biorhythm 2 += 1."""
        super().pet_just_ate_something(sp)
        if self.get_adj_value_of(sp, 0xD) == 0:
            self.bio[2].increment(1)

    def handle_misc_environment(self):
        """0x10001E10: PetSprite's; every rand2(5, 10) minutes (of timeGetTime() / 17) biorhythm 1 falls by 1
        while it stays above 60 [draw]; in state 9: trait 2 > 60, emotion 4 < 50 and 30 % [draw] -> emotion 4 (55),
        else trait 3 < 30, emotion 6 < 50 and 30 % [draw] -> emotion 6 (55), toward +0x3EE8 or the cursor."""
        super().handle_misc_environment()
        t = self.sm.clock()
        if self.f4C0C < t:
            v = self.get_pet_biorhythm2(1) - 1
            if v > 0x3C:
                self.set_pet_biorhythm3(1, v)
            self.f4C0C = t + 60 * GM.rand2(self, 5, 10)
        if self.sm.cur != 9:
            return
        if self.get_trait_value2(self.sprite, 2) > 0x3C and self.get_overall_emotion_value(4) < 0x32 \
                and GM.percent_chance(self, 0x1E):
            e = 4
        elif self.get_trait_value2(self.sprite, 3) < 0x1E and self.get_overall_emotion_value(6) < 0x32 \
                and GM.percent_chance(self, 0x1E):
            e = 6
        else:
            return
        sp = self.f3EE8 or self.cursor_sprite
        self.emotions.add_emotion(self.EmotionToken(e, sp, sp, 0, 0x37))

    def get_swat_miss_distance(self):
        """0x10004C60: PetSprite's 0x00516CB0 from ball MapFromUBall(10) (the nose), whether or not the shelf is
        here."""
        x, y = self.get_ball_point(self.sprite, self.map_from_uball(0xA))
        tx, ty = self.get_sprite_location1(self.f4B20)
        d = round_dist(tx - x, ty - y)
        if GE._pt_in(self.get_sprite_draw_rect1(self.f4B20), x, y):
            d = 0
        if self.g_case_ptr() is not None and self.get_is_behind_case() \
                and GE._pt_in(self.sprite_rect(self.g_case_ptr()), x, y):
            return 1000
        return d

    def swat_sprite1(self, sp):
        """0x100043F0: ResetStack(0, 5), +0x4B20 = sp, NewState(StatePigSwatting)."""
        self.reset_stack(0, 5)
        self.f4B20 = sp
        self.new_state(self.f4BE8)


def register(run):
    """InitPet 0x100011C6 .. 0x1000141E's registrations -> the state's index (+0x4BE8)."""
    plan = {}
    d = 'DEF '
    GM.register_goal(run, d, 0x4E90, 'rooting', (0, 0, 0x20, 0, 0, 0, 0, 0),
                     lambda b, g: rooting_execute(b, g, plan['rooting']), rooting_filter)
    GM.register_goal(run, d, 0x4E9A, 'make a mess', (0, 0, 0x20, 0, 0, 0, 0, 0), mess_execute, mess_filter)
    GM.register_goal(run, d, 0x4E99, 'pigRollOnGround', (0, 0, 0x20, 0, 0, 0, 0, 0),
                     lambda b, g: roll_execute(b, g, plan['roll']), roll_filter)
    GM.register_goal(run, d, 0x4E9B, 'pigPushWithNose', (0, 0, 1, 0, 0, 0, 0, 1), push_execute, push_filter)
    plan['rooting'] = GM.register_plan(run, 'PIG ', 'rooting', plan_rooting)
    plan['roll'] = GM.register_plan(run, 'PIG ', 'pigRollOnGround', plan_roll)
    return GM.register_state(run, STATE_SWATTING_CLS, d, 'StatePigSwatting', state_pig_swatting)


def brain_class(breed):
    return PigBrain if breed == BREED else petbrain.Brain
