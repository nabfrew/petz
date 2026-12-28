#!/usr/bin/env python3
"""The user's hand on the pet: picking it up, holding it, dropping / throwing it, and petting it.
Transcribed from the disassembly of Petz 4.exe (docs/reverse-engineering/notes/hand.md); merged into tools/petbrain.py's
Brain by merge_into (OVERRIDES replace the sensors' stand-ins; the rest fills what Brain lacks).

  python tools/pethand.py          the self-test: a cat and a dog picked up, carried, dropped;
                                    then rubbed (petting), in the Family Room

The chain
  SceneRun.step RunClicks -> PetSprite::RunClicks 0x0054E510 (this = pet+0x3430): over a ball
    (XBallz::HitTest 0x0042D3D0) claims s_UserStop; a RIGHT press (g_ShlGlobals+0x2D0 and not
    +0x2D1) inside the 150-ish square around ball MapFromUBall(2) and GetOkToBeGrabbed 0x0051E250
    -> AlpoSprite::SetGrabbing(cursor, 0) 0x00522860 (s_UserGrab = the pet, z 10000) and
    NewState(9).
  PetSprite::RunUpdate 0x0054E9A0 first calls AlpoSprite::RunUpdate 0x005217F0: grabbed by the
    cursor -> RunUpdateGrabbed 0x00521910 (vslot 0x1A4): the draw point follows the cursor's
    motion (+0x3BC8 += cursor delta, SetDrawPoint 0x00522220).
  StateHeld::Execute 0x004A4040 (9): goal processing off, UAction 0x73 and an enableSwing on the
    cursor; every tick the rect is put so that ball MapFromUBall(2) is at the cursor (+ half its
    size down); at each script end the held reactions (afraid / angry / sleepy / squirm); the
    right button up -> NewState(10).
  StateDropped::Execute 0x004A5170 (10): the throw (throwMe with the cursor history), the fall /
    land UActions; at the end NewState(0xB) StateGimmeSpace 0x004A6A00 or ResumeAfterHeld.
  StateGimmeSpace (0xB): a shake-off UAction, then ResumeAfterHeld 0x004A7E90 -> goal processing
    back on.
  Petting (the LEFT button held over the pet): RunUpdate's HandlePetting 0x004BBFC0 ->
    WhichBallBeingPet 0x005515F0 (HitTest), HandleRewarded 0x00517670, GotPlayedWith 0x004BD910,
    ResetStack(1, 5), PetRegionSwitch 0x005519D0 -> StatePetting 0x0054FFC0 (0x34) /
    StateUpsetPetting 0x00551410 (0x37); StateMayEndPetting 0x00550F90 (0x35), StateAfterPetting
    0x005512A0 (0x36); while petting UpdatePettingCursor 0x00551D30 / UpdatePettingFuzz 0x00551E60.

rand() draws (MSVCRT rand, the run's single stream), in order:
  RunClicks              GetOkToBeGrabbed: state 0xC percentChance(10), state 0x41 percentChance(20).
  StateHeld enter        none of its own (PushUAction / ResetStack draw as the VM does).
  StateHeld tick         not carried, not near the pet door, +0x4B7C clear: (rand()>>2)%100 < 50
                         then rand2(-3, -1) or rand2(1, 3) (the swing drift, once per hold).
                         AreWeNearPetDoor draws (rand()>>2) % n over the doors (the case's) first.
                         PopScript (script draws).  At a script end: emotion 6 <= 50 -> one draw
                         (afraid test); trait 2 >= 50 -> one draw; trait 7 == 100 -> one draw; then
                         the reaction tree (see state_held) draws as it goes.
  StateDropped           see state_dropped (pet door / basket peek / throw twist / landing).
  StateGimmeSpace enter  rotated (|rot| > 0x60): one draw (< 75: the shake UActions); otherwise
                         or failed: one draw (< 75: UAction 0x1DF).
  HandlePetting start    PickState(attitude 0x25) == 1 -> percentChance(75); ResetStack(1, 5);
                         PetRegionSwitch: regions 3..5 ResetStack again, region 5 percentChance(50).
  petting ticks          UpdatePettingCursor: PlayCursorAnimation one rand() every 2nd tick over a
                         region; the petting states (state_petting etc.) as documented there.

Fields (PetSprite offsets) this module adds: f3C40 the grabber (AlpoSprite +0x3C40), f3C60,
f3B74 (the saved z bias), f3BC4 / f3BC8 / f3BCC (RunUpdateGrabbed's point), f3BA2, f3C18, f4915,
f4906, f3F18 (pillow, XTSmartPtr +0x3F0C), f3F28 (+0x3F1C), f496C (ledge), f49B0 (petting modes),
f4A68 / f4A6C / f4A70.  The z bias +0x3B70 is the scene dict's 'z' (set_z writes both).
"""
import x87
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cursorsprite as CU  # noqa: E402
import goalmanager as GM  # noqa: E402
import petcase as PC  # noqa: E402
import spritesearch as SS  # noqa: E402
from shell import post_photo  # noqa: E402
import ledges as LG  # noqa: E402
import draw_pet as DP  # noqa: E402
from goalsolo import pick_state  # noqa: E402
from goalexec import CURSOR, EMPTY  # noqa: E402
import banner as BN  # noqa: E402
from petsensors import brain_of as PS_brain_of  # noqa: E402
from locomote import cdiv, crand, norm_angle, project_point, pt_to_pt_angle, round_dist, NO_ANGLE  # noqa: E402

# PetState
ST_HELD = 0x09
ST_DROPPED = 0x0A
ST_GIMME_SPACE = 0x0B
ST_ENTER_PET_DOOR = 0x0D          # StateEnterPetDoor 0x004A3720
ST_DROPPED_IN_BASKET = 0x11       # StateDroppedInBasket 0x004934E0 (tools/petbasket.py)
ST_SNAG_HANGING = 0x22            # StateSnagHanging 0x00492840 (tools/goalexec.py)
ST_DROPPED_ONTO_LEDGE = 0x31      # StateDroppedOntoLedge 0x004C1580 (tools/goalledge.py, with the Ledges)
ST_TUGGING_TO_SNAGGING = 0x38     # StateTuggingToSnagging 0x00519570
ST_TUGGER = 0x3A                  # StateTugger 0x00518660 (tools/goalrival.py)
ST_TUGGEE = 0x3B                  # StateTuggee 0x00518AC0
ST_TUG_END = 0x3C                 # StateTugEnd 0x005193F0
ST_PETTING = 0x34
ST_MAY_END_PETTING = 0x35
ST_AFTER_PETTING = 0x36
ST_UPSET_PETTING = 0x37
# PetGoalName
GOAL_PUT_TO_BED = 0x4B
GOAL_SLEEP = 0x57
GOAL_CARRY_PET = 0x0A
GOAL_ENTER_PET_DOOR = 0x1A
GOAL_GO_TO_SPRITE = 0x23
GOAL_PAUSE = 0x45
# script elements
END = 0x40000063
V_ENABLE_SWING = 0x40000010
V_ALIGN_BALL_TO_PT_SETUP = 0x40000004
V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007
V_THROW_ME = 0x40000062
UA_FALL = 0x84
UA_LAND = 0x85
SPEED_SWING = 10.0                # k_FudgerSwingGravity double 0x00599198
FF_PETTING_LEVEL = 0.6000000238418579     # float 0x005A0E18
FF_TUGGING_LEVEL = 0.30000001192092896    # float 0x0059C3A8
Z_GRABBED = 10000
N_PETTING_MODES = 0x28

# WhichRegionBeingPet 0x00551750: ball + 1 -> PettingRegion (byte tables 0x0055182C cat /
# 0x00551890 dog into the jump tables 0x0055180C / 0x00551870); ball + 1 > 0x41 -> 6
REGION_CAT = (0, 4, 4, 6, 7, 2, 2, 2, 2, 1, 1, 1, 1, 6, 6, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 1, 7, 7,
              1, 1, 2, 2, 2, 6, 6, 3, 3, 2, 2, 2, 2, 2, 4, 4, 5, 5, 5, 5, 5, 5, 4, 4, 4, 4, 4, 4,
              2, 2, 1, 1, 1, 1, 1, 1, 3, 3)
REGION_DOG = (0, 4, 1, 1, 1, 1, 1, 1, 6, 1, 3, 3, 3, 4, 3, 1, 2, 6, 1, 2, 7, 4, 4, 4, 3, 4, 1, 1,
              1, 1, 1, 1, 6, 1, 3, 3, 3, 4, 3, 1, 2, 6, 1, 2, 7, 4, 4, 4, 3, 6, 7, 2, 2, 1, 2, 2,
              1, 2, 5, 5, 5, 5, 5, 5, 2, 2)


def in_rect(x, y, r):
    """l <= x < r and t <= y < b (XTRect::Contains)."""
    return r[0] <= x < r[2] and r[1] <= y < r[3]


def ftol(x):
    return int(x)


# ================================================================================================
class HandMixin:
    """PetSprite / AlpoSprite members for the user's hand (Brain methods; `self` is the Brain)."""

    # -- the scene ------------------------------------------------------------------------------
    def set_z(self, v):
        """AlpoSprite +0x3B70 (the z bias): the scene dict's 'z' and the brain's f3B70."""
        self.f3B70 = v
        self.pet.s['z'] = v

    def case_sprite(self):
        """g_Case_ptr: the carrying case's scene dict when the run has one (goalfilters' g_case_ptr
        is the Filters' stand-in, None)."""
        c = SS.the_case(self.pet.run)
        return c.s if c is not None else None

    def hit_test(self, rect, pt):
        """XBallz::HitTest(rect, BallState +0x31B8, pt) 0x0042D3D0 on +0x3080: GetCartesian; origin
        = rect's top-left - the projection's (s16) bbox min; the balls from the front of the draw
        order (+0x9A20, j from Linez+8 + Linez+0xC - 1 down to 0): skip an added ball (>= +0x150)
        whose +0x9CC entry is <= 0 and an omitted ball (Linez +0x35CC); hit when x - r < pt.x <
        x + r and y - r < pt.y < y + r (the projected point, radius word +0x144) -> that ball;
        none -> -1.  No draws.  The order is the one the last draw left (ballz_pose.zorder)."""
        xb = self.pet.xb
        fx = xb.get_cartesian(self.vm.nbs)
        ox = rect[0] - fx['bbox'][0]
        oy = rect[1] - fx['bbox'][1]
        L = xb.L
        n = L.numBallz + L.numAddBallz
        balls, radii = fx['balls'], fx['radii']
        for j in range(n - 1, -1, -1):
            i = xb.order[j]
            if i >= xb.nb and xb.add_active[i - xb.nb] <= 0:
                continue
            if L.omit[i]:
                continue
            if i >= len(balls):
                continue                      # PORT: past the projected balls (not reached)
            x = balls[i][0] + ox
            y = balls[i][1] + oy
            r = radii[i]
            if x - r < pt[0] < x + r and y - r < pt[1] < y + r:
                return i
        return -1

    def get_ball_size(self, ball):
        """XBallz::GetBallSize(BallState +0x31B8, ball) 0x0042A050: ((base + fat) * +0x3C) >> 8."""
        xb = self.pet.xb
        return ((xb.base[ball] + xb.fat[ball]) * self.vm.nbs['ball_scale']) >> 8

    # -- grabbing ---------------------------------------------------------------------------------
    def run_clicks(self):
        """PetSprite::RunClicks 0x0054E510 (with this = pet+0x3430).  No draws except
        GetOkToBeGrabbed's."""
        run = self.pet.run
        shl = self.shl
        cx, cy = shl.f2F8, shl.f2FC                                  # the cursor, saved first
        rect = list(self.pet.s['rect'])                               # GetDrawRect copy
        import hold
        hold.host_run_clicks(run, self.pet.s)                         # Host::RunClicks 0x0054E563
        if self.get_grabbing() is not None or PC.user_grab(run) or PC.user_stopped(run):
            return self._run_clicks_tail()
        lpress = shl.b2DA and not shl.b2DB
        rpress = shl.b2D0 and not shl.b2D1
        clothes = lpress and not rpress and run.name == 'Clothes_Closet' and not self.f3E10
        if not in_rect(cx, cy, rect):
            return self._run_clicks_tail()
        import clothes as CL
        if clothes:                                                   # HitTestForClothes(+0x31B8, 10)
            ball = CL.hit_test_for_clothes(self.pet.xb, rect, self.vm.nbs, (cx, cy), 10)
        else:
            ball = self.hit_test(rect, (cx, cy))                      # XBallz::HitTest(+0x31B8)
        if ball < 0:
            return self._run_clicks_tail()
        if any(q is self.pet.s for q in run.area):                    # host dynamic_casts to Area
            PC.set_user_stop(run, self.pet.s)                         # s_UserStop = this
        if clothes:                                                   # 0x0054E6F3..0x0054E7B4
            CL.take_off(run, self.pet, ball)                          # RemoveItemFromPet, DLLNew ..
        if rpress and not self.f3E10:
            if self.f3EE8:
                return self._run_clicks_tail()
            if not self.shl_30() and self.state() == 0xD:
                return
            f13 = self.f3B70 == -30000
            # IsShelfHere0, g_Case vslot 0x1C4 and the pet's draw point in g_Case's draw rect: a pet behind
            # the case is out of reach
            f12 = f13 and self.is_shelf_here() and self.case_is_in_here() \
                and in_rect(*self.get_draw_point(), run.case.s['rect'])
            size = cdiv(self.vm.nbs['pet_scale'] * 150, self.petzinfo_12d10())
            bx, by = self.get_ball_point(self.sprite, self.map_from_uball(2))
            l, t = bx - cdiv(size, 2), by - cdiv(size, 2)             # (0, 0, size, size) centred on bp
            if in_rect(cx, cy, (l, t, l + size, t + size)) and not (f13 and f12) \
                    and self.get_ok_to_be_grabbed():
                self.set_grabbing(self.cursor_sprite, 0)              # vslot 0x224
                self.new_state(ST_HELD)
        return self._run_clicks_tail()

    def _run_clicks_tail(self):
        """RunClicks' tail: carried by a pet (+0x3EE8) and not in state 9 -> NewState(9)."""
        if self.f3EE8 and self.state() != ST_HELD:
            self.new_state(ST_HELD)

    def petzinfo_12d10(self):
        """PetzInfo+0x12D10, the LNZ's [Default Scales] scale (the working Linez's)
        UpdateLinezFileStuff puts in +0x31CC."""
        return self.pet.xb.L.defaultScales[0]

    def case_is_in_here(self):
        """g_Case vslot 0x1C4 AlpoSprite::GetIsInHere 0x00521DF0: its host is g_CurrentArea, the test
        IsShelfHere0 (vslot 0x354) already made."""
        return self.is_shelf_here()

    def get_ok_to_be_grabbed(self):
        """PetSprite::GetOkToBeGrabbed 0x0051E250: state 0xC -> percentChance(10); 0x41 ->
        percentChance(20); else true."""
        s = self.state()
        if s == 0xC:
            return self.percent_chance(10)
        if s == 0x41:
            return self.percent_chance(20)
        return True

    def get_grabbing(self):
        """AlpoSprite::GetGrabbing 0x00520A50 (vslot 0x220): +0x3C40."""
        return self.f3C40

    def set_grabbing(self, grabber, arg):
        """AlpoSprite::SetGrabbing 0x00522860 (vslot 0x224): the old grabber was the cursor and
        s_UserGrab is set -> s_UserGrab = NULL.  The cursor: s_UserGrab = this, +0x3BC4 = 0, +0x3B74
        = +0x3B70, +0x3B70 = 10000, +0x3B7C = 1 (re-sort), +0x3B80 = NULL, +0x3B90 = -1.  NULL:
        +0x3B70 = +0x3B74.  Another grabber: +0x3BA2 = 0, +0x3C18 = 1.  Then +0x3C40 = grabber,
        +0x3C60 = arg.  (0x00522984 tests the argument again after the cursor block: the cursor
        too gets +0x3BA2 = 0, +0x3C18 = 1.)"""
        run = self.pet.run
        if self.f3C40 == CURSOR and run.vars.get('sUserGrab') is not None:
            run.vars['sUserGrab'] = None
        if grabber == CURSOR:
            run.vars['sUserGrab'] = self.pet.s
            self.f3BC4 = 0
            self.f3B74 = self.pet.s['z']
            self.set_z(Z_GRABBED)
            self.pet.s['flag'] = True
            self.f3B80 = None
            self.f3B90 = -1
        if grabber is None:
            self.set_z(self.f3B74)
        else:
            self.f3BA2 = 0
            self.f3C18 = 1
        self.f3C40 = grabber
        self.f3C60 = arg

    def alpo_run_update(self):
        """AlpoSprite::RunUpdate 0x005217F0, the head of PetSprite::RunUpdate: Host::RunUpdate
        (what the pet holds, before the pet itself is moved to the hand), grabbed by the cursor ->
        RunUpdateGrabbed (vslot 0x1A4); not grabbed, GetPhysical and an Area host -> DoPhysics (vslot
        0x2C0: empty for pets)."""
        import hold
        hold.host_run_update(self.pet.run, self.pet.s)
        if self.f3C40 == CURSOR:
            self.run_update_grabbed()

    def run_update_grabbed(self):
        """AlpoSprite::RunUpdateGrabbed 0x00521910 (vslot 0x1A4): +0x3BB0 (1 from the AlpoSprite
        ctor 0x00520433; only the case clears it) -> SetHoldPoint(the cursor +0x2F8); +0x3BC4 -> +0x3BC8 += +0x2F8 - +0x300, +0x3BCC += +0x2FC - +0x304; else
        +0x3BC8/+0x3BCC = GetDrawPoint, +0x3BC4 = 1.  Then SetDrawPoint(OffsetPointALittle(point))
        (XCursor::OffsetPointALittle 0x00434360 adds the all-zero table 0x005983C8: the point)."""
        shl = self.shl
        if self.f3BB0:
            self.set_hold_point(shl.f2F8, shl.f2FC)
            return
        if self.f3BC4:
            self.f3BC8 += shl.f2F8 - shl.f300
            self.f3BCC += shl.f2FC - shl.f304
        else:
            self.f3BC8, self.f3BCC = self.get_draw_point()
            self.f3BC4 = 1
        self.alpo_set_draw_point(self.f3BC8, self.f3BCC)

    def set_hold_point(self, x, y):
        """AlpoSprite::SetHoldPoint 0x00522440 (vslot 0x40): SetDrawPoint(GetDrawPoint + pt - GetHoldPoint);
        a pet's GetHoldPoint 0x00522300 (no filmstrip) is ScriptSprite's 0x00459CD0: its ball +0x3310 when
        > -1, else the rect's centre.  A pet picked up hangs from the cursor by that ball."""
        r = self.pet.s['rect']
        cx, cy = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        hx, hy = self.get_ball_point(self.sprite, self.f3310) if self.f3310 > -1 else (cx, cy)
        self.alpo_set_draw_point(cx + x - hx, cy + y - hy)

    def alpo_set_draw_point(self, x, y):
        """AlpoSprite::SetDrawPoint 0x00522220 (vslot 0x38) on this pet: the rect moved by (x, y) -
        its centre (C division), +0x3BD0 (moved), +0x3BB4 cleared, ClipToPlaypen when the parent
        is an Area: the pet's scene dict in run.area (petcase's set_draw_point reads its own
        `host`, which only the case runs set)."""
        s = self.pet.s
        r = s['rect']
        dx = x - cdiv(r[0] + r[2], 2)
        dy = y - cdiv(r[1] + r[3], 2)
        s['rect'] = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
        v = s.setdefault('vars', {})
        v['moved'] = True
        v['s3BB4'] = [0, 0, 0, 0]
        if any(q is s for q in self.pet.run.area):
            from toybeh._foley import clip_to_playpen
            clip_to_playpen(self.pet.run, s)

    @property
    def user_grab_sprite(self):
        """AlpoSprite::s_UserGrab_ptr 0x00643204: run.vars['sUserGrab'] (the held scene dict)."""
        return self.pet.run.vars.get('sUserGrab')

    @user_grab_sprite.setter
    def user_grab_sprite(self, v):
        self.pet.run.vars['sUserGrab'] = v

    def user_grab(self):
        return self.user_grab_sprite

    # -- held / dropped helpers ---------------------------------------------------------------------
    def eyes(self, preset):
        """CharacterSprite::Eyes* (vslots 0x3BC..0x3D4) through petfudge's 'eyes' event."""
        self.ev('eyes', preset)

    def am_i_never_afraid(self):
        """PetSprite::AmINeverAfraid 0x00512520 (vslot 0x748): GetTraitValue2(this, 3) == 100."""
        return self.get_trait_value2(self.sprite, 3) == 100

    def are_we_near_pet_door(self):
        """CharacterSprite::AreWeNearPetDoor 0x00530AD0 (vslot 0x3E8): door = GetPetDoor 0x004F33E0
        (petcase pick_door: one draw over the doors when there are any); the round-half-up distance
        from GetSpriteLocation1(this) to the centre of the door rect +0x3C70 < 75."""
        door = self.pick_door()
        if door is None:
            return False
        lx, ly = self.get_sprite_location1(self.sprite)
        r = door.rect
        return round_dist(lx - cdiv(r[0] + r[2], 2), ly - cdiv(r[1] + r[3], 2)) < 0x4B

    def get_basket_nearby(self):
        """CharacterSprite::GetBasketNearby 0x00531240 (vslot 0x3FC): Area_CollectHosts(BaskMatch);
        the first basket whose draw rect r has r.l <= loc.x < r.r and r.t - 50 <= loc.y < r.b - 50."""
        out = self.area_collect_hosts(SS.BaskMatch(), 0, 0)
        x, y = self.get_sprite_location1(self.sprite)
        for bk in out:
            r = self.get_sprite_draw_rect1(bk)
            if r[0] <= x < r[2] and r[1] - 0x32 <= y < r[3] - 0x32:
                return bk
        return None

    def get_initial_basket_peek_type(self, bk):
        """PetSprite::GetInitialBasketPeekType 0x00494730 (vslot 0x490): +0x30 == 0 -> 1; below
        the basket -> 2; age > 30 -> 1; else percentChance(50) ? 1 : 2.  The self-test's; the
        brain's (with another pet in the basket) is tools/petbasket.py's."""
        if not self.shl_30():
            return 1
        age = self.get_pet_biorhythm2(8)
        if self.get_sprite_location1(self.sprite)[1] > self.get_sprite_location1(bk)[1]:
            return 2
        if age > 30:
            return 1
        return 1 if self.percent_chance(50) else 2

    def area_ledges(self):
        """Area::GetLedgeList 0x00527670 (area vslot 0x50)(list, false, false): the ledges whose
        byte +0x29 (scene JSON ledges[i].args[1]; a stool's second ledge) is set (the list:
        tools/ledges.py)."""
        return [L for L in LG.run_ledges(self.pet.run) if L.f29]

    def get_ledge_nearby(self):
        """PetSprite::GetLedgeNearby 0x0051DB00 (vslot 0x958): p6 / p8 = the ball points of
        MapFromUBall(6) / (8); the first ledge with L.l - 20 < p6.x < L.r + 20, L.l - 20 < p8.x <
        L.r + 20 and L.t - 150 < p8.y < L.t."""
        p6 = self.get_ball_point(self.sprite, self.map_from_uball(6))
        p8 = self.get_ball_point(self.sprite, self.map_from_uball(8))
        for L in self.area_ledges():
            l, t, r, _ = L.rect
            if l - 0x14 < p6[0] < r + 0x14 and l - 0x14 < p8[0] < r + 0x14 and t - 0x96 < p8[1] < t:
                return L
        return None

    def map_biorhythm_to_range(self, bio, a, c):
        """CharacterSprite::MapBiorhythmToRange 0x005319E0 (vslot 0x410)."""
        v = self.get_pet_biorhythm2(bio)
        if c > a:
            return a + int(float(c - a) * (v * 0.01))
        return c + int(float(a - c) * (1.0 - v * 0.01))

    def get_pillow_we_were_dropped_on(self):
        """CharacterSprite::GetPillowWeWereDroppedOn 0x005316D0 (vslot 0x40C): x = GetDrawPoint().x,
        y = GetDrawRect().b + 15; AdjMatch(all: adj 8 >= 0x4B, adj 0x17 >= 0x4B) over the area;
        the first r = GetSpriteDrawRect1 with r.l <= x < r.r and r.t <= y < r.b + 40."""
        x = self.get_draw_point()[0]
        y = self.pet.s['rect'][3] + 0xF
        m = SS.AdjMatch(SS.M_ALL, ((8, SS.T_GE, 0x4B), (0x17, SS.T_GE, 0x4B)))
        for sp in self.area_collect_hosts(m, 0, 0):
            r = self.get_sprite_draw_rect1(sp)
            if r[0] <= x < r[2] and r[1] <= y < r[3] + 0x28:
                return sp
        return None

    def bump_nearby_toys(self):
        """PetSprite::BumpNearbyToys 0x0051D750 (vslot 0x950): GetAllToys(1, 0, list, 1, 0); each
        toy nearer than 100 (GetDistanceToSprite1) in an Area host and GetGrabable (+0x3667):
        SetAngle(atan2 from the pet) (+0x3BE0), SetSpeed(5.0) (+0x3BD8), SetUsed(this).  No draws
        of its own."""
        me = self.get_sprite_location1(self.sprite)
        run = self.pet.run
        for t in self.get_all_toys(None, True, True):
            if t is None or self.get_distance_to_sprite1(t) >= 100:
                continue
            if not any(q is t for q in run.area) or not (isinstance(t, dict) and 'toy' in t):
                continue
            if not t.get('vars', {}).get('f3667', True):             # GetGrabable (vslot 0x218)
                continue
            p = self.get_sprite_location1(t)
            dy, dx = p[1] - me[1], p[0] - me[0]
            a = 0.0 if dx == 0 and dy == 0 else x87.atan2(float(dy), float(dx))
            v = t.setdefault('vars', {})
            v['s3BE0'] = a                                           # vslot 0x28C
            v['s3BD8'] = 5.0                                         # vslot 0x284
            self.set_used(t)                                         # vslot 0x278

    def resume_after_held(self, flag):
        """PetSprite::ResumeAfterHeld 0x004A7E90 (vslot 0x4D0): flag and goal processing off ->
        SetGoalProcessing(1); else SetPlanStepStatus(3)."""
        if flag and not self.gm.processing:
            self.gm.set_goal_processing(True)
        else:
            self.gm.set_plan_step_status(3)

    def get_speed(self):
        """AlpoSprite::GetSpeed 0x00520CC0 (vslot 0x280): the double +0x3BD8, 0.0 until another pet's push or swat
        (hold.set_speed / set_velocity) or a stool pulled away under it writes it; nothing slows a pet down."""
        return float(self.sprite['vars'].get('s3BD8', 0.0))

    def am_i_too_close_to_sprite(self, sp):
        """PetSprite::AmITooCloseToSprite 0x004A78C0 (vslot 0x4C8): sp's +0x3B68 must be an Area
        (dynamic_cast<Area *>; PORT: sp in no sprite's Host list, tools/spritesearch.py
        host_sprite_of); mine = GetSpriteDrawRect1(this), its = GetSpriteDrawRect1(sp) (vslot
        0x32C); the rects overlap (mL < iR, mT < iB, mR > iL, mB > iT) and iB - mT > 0x32; then
        true when my rect's centre (cdiv) is inside the screen (g_ShlGlobals+0x2AC..+0x2B8, right /
        bottom exclusive), else true when its centre is.  No draws."""
        if sp is None or self.host_alpo_of(sp) is not None:
            return False
        mL, mT, mR, mB = self.get_sprite_draw_rect1(self.sprite)
        iL, iT, iR, iB = self.get_sprite_draw_rect1(sp)
        if not (mL < iR and mT < iB and mR > iL and mB > iT and iB - mT > 0x32):
            return False
        sL, sT, sR, sB = self.screen()
        for x, y in ((cdiv(mR + mL, 2), cdiv(mB + mT, 2)), (cdiv(iL + iR, 2), cdiv(iT + iB, 2))):
            if sL <= x < sR and sT <= y < sB:
                return True
        return False

    # -- petting ------------------------------------------------------------------------------------
    def handle_user_tugging(self):
        """PetSprite::HandleUserTugging 0x004BBD70 (vslot 0x4E4).  Being tugged (+0x4970): a goal
        of priority >= 100 present -> CleanUpAfterTugging(0); return.  Else with a held non-pet
        sprite (GetControlSprite) under the cursor on a left press (+0x2DA, not +0x2DB):
        percentChance(MapTraitToRange(2, 0x50, 0)) and, only if it passed,
        percentChance(MapTraitToRange(4, 0x64, 0)) = let go; a dog holding by the mouth starts
        tugging (StateTuggee 0x3B), else DetachSprites, the sprite's AttachedToGrabbing, sound 9."""
        if self.f4970:
            if self.gm.get_current_goal_of(-1, None, None, 100) is not None:
                self.clean_up_after_tugging(0)                       # vslot 0x604
            return
        ctl = self.get_control_sprite()                              # vslot 0x100
        if ctl is None or self.is_this_a_pet(ctl):
            return
        if not self.shl.b2DA or self.shl.b2DB:
            return
        cx, cy = self.get_sprite_location1(self.cursor_sprite)
        if not in_rect(cx, cy, self.get_sprite_draw_rect1(ctl)):
            return
        basket = False
        h = self.host_alpo()
        if h is not None:
            basket = self.is_basket_like_of(h)                       # h vslot 0x244
        let_go = False
        if self.percent_chance(self.map_trait_to_range(2, 0x50, 0)):
            if self.percent_chance(self.map_trait_to_range(4, 0x64, 0)):
                let_go = True
        if self.f3310 == self.map_from_uball(3) and self.shl_30() and self.get_adj_value(1) != 0 \
                and not basket and not let_go:
            self.f4970 = 1
            self.f4B20 = self.cursor_sprite
            self.reset_stack(1, 5)
            self.new_state(ST_TUGGEE)
            return
        self.detach_sprites(-1, 0x29A)
        self.attached_to_grabbing(ctl)                               # ctl vslot 0x228
        self.map_and_play_pet_sound(9)

    # -- tugging: the user pulls at what a dog holds in its mouth -----------------------------------
    def clean_up_after_tugging(self, flag):
        """PetSprite::CleanUpAfterTugging 0x00519F70 (vslot 0x604): only while tugging (+0x4970):
        +0x4970 = 0, +0x3CBC = -1; flag -> ResetStack(0, 5) and SetGoalProcessing(1) (GM vslot
        0x2C).  No draws."""
        if not self.f4970:
            return
        self.f4970 = 0
        self.f3CBC = -1
        if flag:
            self.reset_stack(0, 5)
            self.gm.set_goal_processing(True)

    def attached_to_grabbing(self, sp):
        """AlpoSprite::AttachedToGrabbing 0x00522A30 (vslot 0x228) on sp: SetGrabbing(g_CursorSprite,
        0) (vslot 0x224: s_UserGrab = sp) and SetHoldPoint (vslot 0x40) at the cursor (g_ShlGlobals
        +0x2F8 / +0x2FC): the user now holds sp (tools/toybeh/_grab.py); a sprite that is not a
        scene toy (a self-test stand-in): the event alone."""
        from toybeh import _grab
        self.ev('sprite.attachedToGrabbing', sp, self.shl.f2F8, self.shl.f2FC)
        if SS.is_mouse(sp):                                    # (its own AlpoSprite part: tools/mice.py)
            sp['mouse_obj'].set_grabbing(self.cursor_sprite)
            sp['mouse_obj'].set_hold_point(self.shl.f2F8, self.shl.f2FC)
        elif SS.is_toy(sp):
            run = self.pet.run
            _grab.set_grabbing(run, sp, self.cursor_sprite, None)
            _grab.set_hold_point(run, run.beh.get(sp['id']), sp, self.shl.f2F8, self.shl.f2FC)

    def set_cursor_position(self, x, y):
        """XCursor::SetCursorPosition 0x00434C70 (XCursor::theirCursor): topmost (+0x28), not
        minimised (+0x29), +0x4D8 clear -> ClipCursor(NULL), SetCursorPos(client (x, y) + the window
        offset): the next frame's GetCursorPos reads (x, y).  PORT: the run's `at` (the scripted
        mouse moves from there on its next event); the window is taken as topmost."""
        run = self.pet.run
        if hasattr(run, 'at'):
            run.at = (x, y)
        self.ev('cursor.setCursorPosition', x, y)

    def tuggee_becomes_tugger(self, sp):
        """PetSprite::TuggeeBecomesTugger 0x00519FC0 (vslot 0x600)(sp, the toy; only with a pet
        tugger): the tugger (+0x4B20) DetachSprites(-1, 0x29A) (vslot 0x3A4: its angle draw);
        AttachSprite(sp, MapFromUBall(3), 1, -1, +0x4B20, 1, 0); MapAndPlayPetSound(0x26);
        PushUAction(0xD0); NewState(0x3A StateTugger)."""
        p = PS_brain_of(self.f4B20)
        if p is not None:
            p.detach_sprites(-1, 0x29A)
        self.attach_sprite(sp, self.map_from_uball(3), 1, -1, self.f4B20, 1, 0)
        self.map_and_play_pet_sound(0x26)
        self.push_uaction(0xD0)
        self.new_state(ST_TUGGER)

    def sound_stop_mine(self):
        """XSound::XSoundStopMine 0x00467D60 on the pet's own XSound: its sounds stop."""
        self.ev('soundStopMine')
        run = self.pet.run
        if hasattr(run, 'event'):
            run.event(self.sprite, 'sound_stop_mine')

    def tuggee_draw(self, toy):
        """PetSprite::TuggeeDraw 0x0051A030 (vslot 0x608)(toy): p = GetBallPoint(MapFromUBall(3))
        (vslot 0xF8), r = GetSpriteDrawRect1(this).  The cursor tugging (+0x4B20): not in the pose
        MapFromUNeutral(0xF) (+0x302C) -> toy->SetDrawPoint(p) (vslot 0x38), then the cursor is put
        on GetSpriteLocation1(toy) (XCursor::SetCursorPosition); in that pose -> r moves by the
        cursor's motion (+0x2F8 - +0x300, +0x2FC - +0x304).  A pet tugging (0x0051A146): q = the toy's
        GetBallPoint(+0x3CBC) (its vslot 0xF8) for a toy with adj 5 == 100 and +0x3CBC >= 0, else
        GetSpriteLocation1(toy); in the pose MapFromUNeutral(0xF) with the tugger's +0x4B34 != 0xCE
        and q within 5 of p on both axes -> p = q; r moves by q - p.
        Then SetDrawRect(r) (vslot 0x2C).  No draws."""
        p = self.get_ball_point(self.sprite, self.map_from_uball(3))
        r = list(self.get_sprite_draw_rect1(self.sprite))
        if self.f4B20 is self.cursor_sprite:
            if self.vm.start_pose != self.map_from_uneutral(0xF):
                self.set_sprite_draw_point(toy, *p)
                self.set_cursor_position(*self.get_sprite_location1(toy))
            else:
                shl = self.shl
                dx = shl.f2F8 - shl.f300
                dy = shl.f2FC - shl.f304
                r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
        else:
            if toy is not None and self.get_adj_value_of(toy, 5) == 0x64 and getattr(self, 'f3CBC', -1) >= 0:
                q = self.get_ball_point(toy, self.f3CBC)
            else:
                q = self.get_sprite_location1(toy)
            q = tuple(q)
            p = tuple(p)
            pb = PS_brain_of(self.f4B20)
            pa = getattr(pb, 'f4B34', 0) if pb is not None else 0
            if self.vm.start_pose == self.map_from_uneutral(0xF) and pa != 0xCE \
                    and abs(q[0] - p[0]) <= 5 and abs(q[1] - p[1]) <= 5:
                p = q
            dx, dy = q[0] - p[0], q[1] - p[1]
            r = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]
        self.set_draw_rect(r)

    def handle_petting(self):
        """PetSprite::HandlePetting 0x004BBFC0 (vslot 0x4E8).  Not petting (AmIPetting, +0x4A78,
        +0x4A80 clear): the rect (the case's), +0x491A clear, a ball under the cursor
        (WhichBallBeingPet != MapFromUBall(0)), not (+0x3B70 == -30000 with the pet inside it);
        then no goal of priority >= 100, not state 0x30, no dragged non-brush, not 0x43 / 0x3D:
        HandleRewarded(grab or Empty, cursor, 0, 1), GotPlayedWith, PickState(attitude 0x25) == 1
        -> percentChance(75) -> +0x3E39 = 1, DetachSprites unless held by the mouth, modes reset,
        banner event, ResetStack(1, 5), PetRegionSwitch(WhichRegionBeingPet()).  Petting (or
        +0x4A80 / state 0x30): a goal of priority >= 100 -> CleanUpAfterPetting; else
        UpdatePettingCursor + UpdatePettingFuzz."""
        f12 = False
        if self.f4970 or not self.gm.processing or self.state() == 0x41:
            return
        if not (self.am_i_petting() or self.f4A78 or self.f4A80):
            r = self.petting_rect()                                   # 0x004BC03E: g_Adpt's (+0x274 == 0) or g_Case's
            x, y = self.get_sprite_location1(self.sprite)
            inside = in_rect(x, y, r)
            if self.f491A:
                return self._petting_tail(f12)
            none = self.map_from_uball(0)
            if self.which_ball_being_pet() == none:                   # vslot 0x5A4
                return self._petting_tail(f12)
            if self.f3B70 == -30000 and inside:
                return self._petting_tail(f12)
            busy = self.gm.get_current_goal_of(-1, None, None, 100) is not None
            ug = self.user_grab()
            st = self.state()
            f12 = st == 0x30
            if ug is None:
                f11 = st in (0x43, 0x3D)
            else:
                f11 = self.get_adj_value_of(ug, 2) != 6
            for k in range(3):
                self.f4A50[k] = self.map_from_uball(0)
                self.f4A5C[k] = 0
            h = self.host_alpo()
            if not f11 and h is not None and self.is_basket_like_of(h):
                self.reset_stack(0, 5)                                # a pet in the Wicker Basket
                self.f4A80 = 1
                return
            if busy or f12 or f11:
                return self._petting_tail(f12)
            sp1 = ug if ug is not None else EMPTY
            self.handle_rewarded4(sp1, self.cursor_sprite, False, True)   # vslot 0x8A4
            self.got_played_with()                                    # vslot 0x7DC
            if pick_state(self.get_sprite_attitude(0x25)) == 1:
                if self.percent_chance(0x4B):
                    self.f3E39 = 1
            if self.f3310 != self.map_from_uball(3):
                self.detach_sprites(-1, 0x29A)
            self.f4A79 = 0
            self.init_petting_modes()
            self.f4A7A = 0
            self.f4A7C = 6
            self.f4BA0 = 0
            self.ev('bannerEvent')
            BN.global_event(self.pet.run, 0)
            if self.get_is_newborn():
                _i_love_you_mom(self, 0x23)                          # vslot 0x984
            region = self.which_region_being_pet()
            self.reset_stack(1, 5)
            self.pet_region_switch(region)
            return
        return self._petting_tail(f12)

    def _petting_tail(self, f12):
        """HandlePetting 0x004BC34B."""
        if not (self.am_i_petting() or self.f4A80 or f12):
            return
        if self.gm.get_current_goal_of(-1, None, None, 100) is not None \
                and not self.f4A80 and not f12:
            self.clean_up_after_petting()
            return
        ug = self.user_grab()
        if ug is not None and self.get_adj_value_of(ug, 2) != 6:
            return
        self.update_petting_cursor()
        self.update_petting_fuzz()

    def which_ball_being_pet(self):
        """PetSprite::WhichBallBeingPet 0x005515F0 (vslot 0x5A4): MapFromUBall(0) when a dragged
        sprite's adj 2 != 6, the left button is up (+0x2DA), or the case shelf is here, the pet is
        behind the case and the cursor's draw point is in the case's rect; else HitTest(own
        rect, cursor location): a miss, a ball >= MapFromUBall(0x1E) or == MapFromUBall(0x15) /
        (0x14) -> MapFromUBall(0)."""
        ug = self.user_grab()
        ok = ug is None or self.get_adj_value_of(ug, 2) == 6
        if not self.shl.b2DA or not ok:
            return self.map_from_uball(0)
        if self.is_shelf_here() and self.get_is_behind_case():
            x, y = self.draw_point(self.cursor_sprite)
            if in_rect(x, y, self.sprite_rect(self.case_sprite())):
                return self.map_from_uball(0)
        rect = self.get_sprite_draw_rect1(self.sprite)
        pt = self.get_sprite_location1(self.cursor_sprite)
        ball = self.hit_test(rect, pt)
        if ball < 0 or ball >= self.map_from_uball(0x1E) or ball == self.map_from_uball(0x15) \
                or ball == self.map_from_uball(0x14):
            return self.map_from_uball(0)
        return ball

    def which_region_being_pet(self):
        """PetSprite::WhichRegionBeingPet 0x00551750 (vslot 0x5BC)."""
        ball = self.which_ball_being_pet()
        if self.get_adj_value(1) == 0:
            tbl = REGION_CAT
        elif self.get_adj_value(1) == 1:
            tbl = REGION_DOG
        else:
            return 6
        i = (ball + 1) & 0xFFFFFFFF
        if i > 0x41:
            return 6
        return tbl[i]

    def pet_region_switch(self, region):
        """PetSprite::PetRegionSwitch 0x005519D0 (vslot 0x5AC): no +0x30 -> region 6.  3 / 4 / 5:
        mode 1, ResetStack(1, 5), UA 0xBE / 0xC1 / GetBadPetReaction (3: cat action 0x6C, dog
        action 0xDB; 4: UA 1), NewState(0x37).  Else mode 3 (state 0x34 and +0x4A79) or 2,
        +0x4A79 = 0, NewState(0x34)."""
        r = region if self.shl_30() else 6
        if r in (3, 4, 5):
            self.set_petting_mode(1)
            self.reset_stack(1, 5)
            if r == 3:
                self.push_uaction(0xBE)
            elif r == 4:
                self.push_uaction(0xC1)
            else:
                rr = self.get_bad_pet_reaction()
                if rr == 3:
                    if self.get_adj_value(1) == 0:
                        self.push_cat_action(0x6C)
                    else:
                        self.push_dog_action(0xDB)
                elif rr == 4:
                    self.push_uaction(1)
            self.new_state(ST_UPSET_PETTING)
            return
        if self.state() == ST_PETTING and self.f4A79:
            self.set_petting_mode(3)
        else:
            self.set_petting_mode(2)
        self.f4A79 = 0
        self.new_state(ST_PETTING)

    def get_bad_pet_reaction(self):
        """PetSprite::GetBadPetReaction 0x00551D10 (vslot 0x5CC): percentChance(50) ? 3 : 4."""
        return 3 if self.percent_chance(0x32) else 4

    def init_petting_modes(self):
        """PetSprite::InitPettingModes 0x00551490 (vslot 0x5A0): 40 dwords at +0x49B0 = 0."""
        self.f49B0 = [0] * N_PETTING_MODES

    def set_petting_mode(self, mode):
        """PetSprite::SetPettingMode 0x005514B0 (vslot 0x5B0): the history shifts, [0] = mode."""
        self.f49B0 = [mode] + list(self.f49B0[:N_PETTING_MODES - 1])

    def get_petting_mode_history(self, i):
        """PetSprite::GetPettingModeHistory 0x005514E0 (vslot 0x5B4)."""
        return self.f49B0[i]

    def is_pet_getting_more_intimate(self):
        """PetSprite::IsPetGettingMoreIntimate 0x005514F0 (vslot 0x5B8): n = MapTraitToRange(1, 10,
        6); the newest n modes equal, else false (no draw); then mode 5 percentChance(5), mode 3
        dog percentChance(75), mode 4 dog percentChance(5), else percentChance(15)."""
        n = self.map_trait_to_range(1, 10, 6)
        for i in range(n - 1):
            if self.get_petting_mode_history(i) != self.get_petting_mode_history(i + 1):
                return False
        m = self.get_petting_mode_history(0)
        dog = self.get_adj_value(1) == 1
        if m == 5:
            return self.percent_chance(5)
        if m == 3 and dog:
            return self.percent_chance(0x4B)
        if m == 4 and dog:
            return self.percent_chance(5)
        return self.percent_chance(0xF)

    def get_cursor_movement(self):
        """PetSprite::GetCursorMovement 0x005518E0 (vslot 0x5C0): +0x4A68 == -1 -> 1; else the
        rounded distance from (+0x4A68, +0x4A6C) to the cursor's location."""
        if self.f4A68 == -1:
            return 1
        x, y = self.get_sprite_location1(self.cursor_sprite)
        return round_dist(x - self.f4A68, y - self.f4A6C)

    def has_user_stopped_petting(self):
        """PetSprite::HasUserStoppedPetting 0x00551B70 (vslot 0x5C4): own rect grown by 10; the
        button in any of the last 4 frames (+0x2DA..+0x2DD); no cursor movement and no brush ->
        true; else false only with the cursor in the rect and the button down."""
        l, t, r, bt = self.get_sprite_draw_rect1(self.sprite)
        l, t, r, bt = l - 10, t - 10, r + 10, bt + 10
        shl = self.shl
        down = shl.b2DA or shl.b2DB or shl.b2DC or shl.b2DD
        mov = self.get_cursor_movement()
        x, y = self.get_sprite_location1(self.cursor_sprite)
        if mov == 0 and not self.is_user_holding_brush():
            return True
        if l <= x < r and t <= y < bt and down:
            return False
        return True

    def update_petting_cursor(self):
        """PetSprite::UpdatePettingCursor 0x00551D30 (vslot 0x5D0): with the XCursor stack empty
        and no brush; +0x4A7C = WhichRegionBeingPet; every second eligible call: region 0 ->
        XCursor PushStoredAction(4, 1), (5, 1); else PlayCursorAnimation(seq) (one rand())."""
        if not self.cursor_stack_empty():
            return
        if self.is_user_holding_brush():
            return
        reg = self.which_region_being_pet()
        self.f4A7C = reg
        if reg == 0 and not self.f4A7A:
            return
        if not self.f4A7A:
            self.f4A7A = 1
            return
        self.f4A7A = 0
        if reg == 0:
            self.ev('cursor.pushStoredAction', 4, 1)
            CU.xcursor(self.pet.run).push_stored_action(4, 1)
            self.ev('cursor.pushStoredAction', 5, 1)
            CU.xcursor(self.pet.run).push_stored_action(5, 1)
            return
        mode = self.get_petting_mode_history(0)
        if reg in (1, 5, 7):
            seq = 0xB
        elif reg == 2:
            seq = 0xE if mode == 2 else 0xA
        elif reg in (3, 4):
            seq = 0xB if mode == 2 else 0xA
        elif reg == 6:
            seq = 0xA
        else:
            return
        self.play_cursor_animation(seq)

    def play_cursor_animation(self, seq):
        """CursorSprite::PlayCursorAnimation 0x00533770 (cursor vslot 0x2E0): 0xA -> the cursor's
        PlaySoundIndex(0xA + (rand()>>2) % 4, 0, 100, 0, 0); 0xB / 0xE -> 0xE + (rand()>>2) % 4;
        then XCursor::PushStoredAction(seq, 1) (tools/cursorsprite.py)."""
        base = 0xA if seq == 0xA else 0xE if seq in (0xB, 0xE) else None
        if base is not None:
            snd = base + crand(self.rng, 4)
            self.ev('cursor.playSoundIndex', snd, 0, 100, 0, 0)
            if hasattr(self.pet.run, 'event'):
                self.pet.run.event(None, 'cursor.playSoundIndex', snd, 0, 100, 0, 0)   # the player's (faithful/xsound.js)
        self.ev('cursor.pushStoredAction', seq, 1)
        CU.xcursor(self.pet.run).push_stored_action(seq, 1)

    def cursor_stack_empty(self):
        """XCursor::IsCursorStackEmpty 0x00434E80 (tools/cursorsprite.py)."""
        return CU.xcursor(self.pet.run).is_cursor_stack_empty()

    def update_petting_fuzz(self):
        """PetSprite::UpdatePettingFuzz 0x00551E60 (vslot 0x5D4): the last 3 petted balls and
        their fuzz amounts; DefuzzPet, then Linez::SetExtraFuzz for each.  No draws."""
        ball = self.which_ball_being_pet()
        if ball != self.f4A50[0] and all(ball != self.map_from_uball(u)
                                         for u in (0xA, 0xB, 0xC, 0xD, 0xE)):
            self.f4A50[2] = self.f4A50[1]
            self.f4A5C[2] = self.f4A5C[1]
            self.f4A50[1] = self.f4A50[0]
            self.f4A5C[1] = self.f4A5C[0]
            self.f4A50[0] = ball
        self.f4A5C[0] += 1
        if self.f4A5C[0] > 7:
            self.f4A5C[0] -= 2
        for k in (1, 2):
            self.f4A5C[k] -= 1
            if self.f4A5C[k] < 0:
                self.f4A5C[k] = 0
        self.defuzz_pet()
        for k in range(3):
            if self.f4A50[k] != self.map_from_uball(0):
                self.ev('linez.setExtraFuzz', self.f4A50[k], self.f4A5C[k])
                L = DP.linez_of(self)
                if L is not None:
                    DP.set_extra_fuzz(L, self.f4A50[k], self.f4A5C[k])

    def defuzz_pet(self):
        """PetSprite::DefuzzPet 0x00551C50 (vslot 0x5A8): Linez::ClearExtraFuzz (tools/draw_pet.py)."""
        self.ev('linez.clearExtraFuzz')
        L = DP.linez_of(self)
        if L is not None:
            DP.clear_extra_fuzz(L)

    def clean_up_after_petting(self):
        """PetSprite::CleanUpAfterPetting 0x00551C70 (vslot 0x5C8): XCursor PushTransitionToNeutral
        (0); DefuzzPet; ResetEyelids (newborn: EyesClosed); LookForward; slot 0's +0x138 and
        +0x4A78 clear -> DeleteGoal(0, 1) + UpdateGoals; else SetPlanStepStatus(2)."""
        self.ev('cursor.pushTransitionToNeutral', 0)
        CU.xcursor(self.pet.run).push_transition_to_neutral(0)
        self.defuzz_pet()
        if self.get_is_newborn():
            self.eyes('closed')
        else:
            self.eyes('resetEyelids')
        self.look_forward()
        g = self.gm.active_goal_token()
        if g.f138 and not self.f4A78:
            self.gm.delete_goal(0, True)
            self.gm.update_goals()
        else:
            self.gm.set_plan_step_status(2)

    def can_go_to_sleep_after_petting(self):
        """PetSprite::CanGoToSleepAfterPetting 0x00551F70 (vslot 0x5D8): always true: +0x4A78 = 1,
        DeleteAllGoalsBeyondIndex(-1, 0), AddGoal(Sleep 0x57, 0x62, Empty, Empty, 1, 1, 0),
        CleanUpAfterPetting."""
        self.f4A78 = 1
        self.gm.delete_all_goals_beyond_index(-1, False)
        self.gm.add_goal(GM.GoalToken(GOAL_SLEEP, 0x62, EMPTY, EMPTY, 1, 1, 0))
        self.clean_up_after_petting()
        return True

    def am_i_petting(self):
        """PetSprite::AmIPetting 0x00552180 (vslot 0x5DC): state 0x34..0x37."""
        return self.state() in (0x34, 0x35, 0x36, 0x37)

    def got_played_with(self):
        """PetSprite::GotPlayedWith 0x004BD910 (vslot 0x7DC): ftol(difftime(now, PetzInfo+0x30) *
        c_SecondsToDays (1/86400, 0x0059BED8)) > 0 -> b7.Decrement(PetzInfo+0x18);
        VeterinaryHistory::Record('PLAY', 100 - bio 7, 0x3C); PetzInfo+0x30 = +0x44 = time(NULL)."""
        pi = self.petzinfo
        now = self.time_now()
        if ftol(float(now - getattr(pi, 'f30', 0)) * (1.0 / 86400.0)) > 0:
            self.bio[7].decrement(getattr(pi, 'f18', 0))
        self.ev('vetRecord', 'PLAY', 100 - self.get_pet_biorhythm2(7), 0x3C)
        import petinit
        petinit.vet_record(self, 'PLAY', 100 - self.get_pet_biorhythm2(7), 0x3C)
        pi.f30 = now
        pi.f44 = now

    def handle_rewarded4(self, sp1, sp2, b3, b4, null=False):
        """PetSprite::HandleRewarded(sp1, sp2, b3, b4) 0x00517670 (vslot 0x8A4) as HandlePetting
        calls it.  Both Empty -> nothing (`null`: sp1 is NULL, which goes on).  b3 and percentChance(0x5F) -> return.
        LearnByReinforcement(active goal, 1, b3, b4), LearnByReinforcement(GoalToken() with sp1 /
        sp2, 1, b3, b4); b3 -> return; IncrementTraitValue3 (no-op); AddEmotion(EmotionToken(5,
        100, sp1, sp2 == this ? cursor : sp2))."""
        if sp1 is EMPTY and sp2 is EMPTY and not null:
            return
        if b3 and self.percent_chance(0x5F):
            return
        self.learn_by_reinforcement(self.gm.active_goal_token(), True, b3, b4)
        tok = GM.GoalToken()
        tok.sp1 = sp1
        tok.sp2 = sp2
        self.learn_by_reinforcement(tok, True, b3, b4)
        if b3:
            return
        self.increment_trait_value3(self.sprite, 3, 3)
        s2 = self.cursor_sprite if sp2 is self.sprite else sp2
        self.emotions.add_emotion(self.EmotionToken(5, sp1, s2, 0, 100))

    def learn_by_reinforcement(self, tok, b1, b2, b3):
        """PetSprite::LearnByReinforcement 0x00518220 (vslot 0x8AC)(GoalToken &, b1, b2, b3): goal
        -1 or the registered goal's byte +0x16 (an id outside the registry reads a NULL Goal in the
        original; skipped here) -> Personality::ReinforceAssociation(tok, b1, b2) 0x004CDB30, then
        b1 && !b2 && b3 -> the banner's BEvent (s_BEvent = g_BannerSprite +0x3650 +0x1F80, 0x240
        bytes: tools/banner.py).  Then the control sprite (vslot 0x100), when set and not the token's
        plan sp1 (+0x54) -> ReinforceAssociation(GoalToken() with sp1 = it, b1, b2) (goal -1: word
        0x4E20).  The "(small)" / "REWARD" / "DISCIPLINE" debug prints are not made."""
        g = tok.goal
        e = self.gm.registry.goal(g)
        if g == -1 or (e is not None and e.f16):
            self.ev('reinforceAssociation', tok.goal, tok.sp1, tok.sp2, int(b1), int(b2))
            self.reinforce_association(tok, b1, b2)
            if b1 and not b2 and b3:
                self.ev('bannerEvent', 0x1F80)
                BN.global_event(self.pet.run, 14)
        ctl = self.get_control_sprite()
        if ctl is not None and ctl is not tok.pt.sp1:
            self.ev('reinforceAssociation', -1, ctl, None, int(b1), int(b2))
            t = GM.GoalToken()
            t.sp1 = ctl
            self.reinforce_association(t, b1, b2)

    def EmotionToken(self, *a):
        import petsensors
        return petsensors.EmotionToken(*a)

    def set_purring(self, level):
        """PetSprite::SetPurring 0x0050BAD0 (vslot 0x824): dogs nothing; cats: a purr starts ->
        layered UA 0x266, stops -> 0x269; +0x3EA0 = level."""
        if self.get_adj_value(1) == 1:
            return
        old = self.f3EA0
        if level:
            if old == 0:
                self.push_layered_uaction(0x266, 1, 0)
        elif old:
            self.push_layered_uaction(0x269, 1, 0)
        self.f3EA0 = level

    def is_user_holding_brush(self):
        """CharacterSprite::IsUserHoldingBrush 0x005316A0 (vslot 0x408): what the cursor holds has
        adj 2 == 6."""
        h = self.get_what_this_sprite_is_holding1(self.cursor_sprite)
        return h is not None and self.get_adj_value_of(h, 2) == 6

    def get_stack_remaining(self):
        """ScriptSprite::GetStackRemaining 0x0045C710: the current stack's count - cursor."""
        st = self.vm.cur
        return st.count - st.cursor

    def ff_level(self):
        """(g_ShlGlobals+0x2CC)->+0x1C, the force-feedback mouse's level.  PORT: no device, 0.0."""
        return getattr(self.shl, 'ff_level', 0.0)

    def pick_from(self, *args):
        """PickFrom2..6 0x0046BF20.. (cdecl): args[(rand() >> 2) % N]."""
        return args[crand(self.rng, len(args))]


# ================================================================================================
# StateHeld::Execute 0x004A4040 (9)

def _carrier(b):
    """The pet carrying b (+0x3EE8, a sprite: tools/born.py set_pet_i_am_carrying) -> its brain."""
    sp = b.f3EE8
    p = sp.get('pet') if isinstance(sp, dict) else None
    return getattr(p, 'brain', None)


def state_held(b, enter, exit_):
    """StateHeld::Execute 0x004A4040.  size = GetBallSize(MapFromUBall(2)); f12 = carried by a pet
    (+0x3EE8); f13 = trait 7 == 100.  Enter, exit, tick as documented inline."""
    shl = b.shl
    size = b.get_ball_size(b.map_from_uball(2))
    f12 = b.f3EE8 != 0
    f13 = b.get_trait_value2(b.sprite, 7) == 100
    if enter:                                                       # 0x004A40D5
        b.gm.set_goal_processing(False)                              # GM vslot 0x2C
        b.f4930 = 0
        shl.f2C8 = b.sprite
        b.f3B80 = None
        b.f3B90 = -1
        b.f3EA4 = int(not f13)
        b.f4B7C = 0
        b.f4915 = 0
        b.f3E84 = 0
        b.f4A80 = 0
        b.reset_stack(2, 5)
        b.vm.suppress = 1                                            # vslot 0xBC
        b.vm.target = None                                           # vslot 0xD8 SetTargetSprite(0)
        if not f12:
            b.f4B99 = 1
            b.ev('cursor.jumpCutToCursor', 0, 0)                     # XCursor 0x00434B10
            CU.xcursor(b.pet.run).jump_cut_to_cursor(0, False)
            b.ev('cursor.pushTransitionToNeutral', 1)                # 0x00434540
            CU.xcursor(b.pet.run).push_transition_to_neutral(1)
            b.ev('forceFeedback.setLevel', 'g_0x59ACC0')             # 0x004CB9F0
        else:
            b.f4B99 = 0
        if b.vm_sprite_330C() is not None and b.f3310 != b.map_from_uball(3):
            b.detach_sprites(0x32, 0x29A)
        if b.f3EF8:                                                  # 0x004A41D1: carrying a pet
            # keep it only when it is this pet's own dependent (+0x4904 -> g_PetSpriteList +0x3698)
            if b.f4904 == -1 or b.find_pet_by_dependent_id(b.f4904) is not b.f3EF8:
                b.detach_sprites(-1, 0x29A)
        if b.is_sprite_in_container1(b.sprite):                      # vslot 0x35C
            b.move_sprite_to_here(b.sprite)                          # 0x004A42B1: Oberon::MoveAlpoToHere
        b.vm.reset_layered_action(0)                                 # vslot 0xB4
        b.sound_stop_mine()
        if GM.are_we_asleep(b) and b.shl_30() and b.f4904 == -1:     # vslot 0x314
            b.eyes('closed')
            b.push_uaction(0x80)
            if f13:
                b.map_and_play_pet_sound(0x13)
            b.f3E84 = 100
        elif b.get_is_newborn():                                     # vslot 0x45C
            # 0x004A434A: carried and the carrier's +0x3310 != MapFromUBall(3) -> 0x75, else 0x77
            c = _carrier(b) if f12 else None
            b.push_uaction(0x75 if c is not None and c.f3310 != b.map_from_uball(3) else 0x77)
        else:
            b.push_uaction(0x73 if b.shl_30() else 0x255)
        # 0x004A43A6: enableSwing to the carrier (+0x3EE8) when carried, else g_CursorSprite
        b.vm.push_script_elements(V_ENABLE_SWING, b.sprite_token(b.f3EE8 if f12 else b.cursor_sprite), END)
        b.vm.f214 = 0                                                # byte +0x214
        b.look_forward()
        b.f4B78 = 0
        b.f4B98 = 0
        b.f4B9C = 0
        if b.get_is_dependent():                                     # vslot 0x138, 0x004A4404
            # carried by someone other than its mother (+0x4906), or held by the cursor
            if not f12 or b.f3EE8 is not b.find_pet_by_dependent_id(b.f4906):
                _i_love_you_mom(b, 0x1D)                             # vslot 0x984
    if exit_:                                                       # 0x004A4520
        b.stop_any_social_diversion()
        if not f12:
            b.ev('cursor.pushTransitionToNeutral', 0)
            CU.xcursor(b.pet.run).push_transition_to_neutral(0)
            b.ev('forceFeedback.setLevel', 1.0)
            b.ev('forceFeedback.stop')
        if b.sm.next != ST_DROPPED:                                  # +0x3D08 vslot 0xC
            b.ev('fudger.setDriftTarget', 0x1E0, 0)
            b.vm.f214 = 1
            b.ev('fudger.reset', 0x350)
            b.ev('fudger.reset', 0x298)
        b.vm.swing = None                                            # 0x0045CC50(+0x3358, 0)
        b.set_grabbing(None, 0)                                      # vslot 0x224
        return
    # 0x004A45E2 tick
    if b.f4910 or (not f12 and not shl.b2D0):
        b.reset_stack(2, 5)
        b.vm.suppress = 1
        b.new_state(ST_DROPPED)
        return
    f14 = False
    if f12:
        b.vm.f214 = 0
        b.ev('fudger.setAimTarget', 0x1E0, norm_angle(b.get_sprite_rotation1(b.f3EE8) + 0x40))
    elif b.are_we_near_pet_door():                                   # vslot 0x3E8 (draws)
        b.vm.f214 = 0
        b.ev('fudger.setAimTarget', 0x1E0, 0x80 if b.get_sprite_rotation1(b.sprite) > 0 else -0x80)
        b.f4B7C = 0
        f14 = True
    elif not b.f4B7C:
        v = b.rand2(-3, -1) if crand(b.rng, 100) < 0x32 else b.rand2(1, 3)
        b.ev('fudger.setDriftTarget', 0x1E0, v)
        b.f4B7C = 1
    popped, flags = b.pop_script()                                  # 0x004A46E5
    if popped:
        return
    if flags & 1:
        _held_script_end(b, f12, f13, f14)
    # 0x004A4F17 every tick: ball MapFromUBall(2) at the cursor (+ half its size down)
    bx, by = b.get_ball_point(b.sprite, b.map_from_uball(2))
    r = b.get_sprite_draw_rect1(b.sprite)
    if not f12:
        dx = shl.f2F8 - bx
        dy = shl.f2FC + cdiv(size, 2) - by
        b.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])   # vslot 0x2C
    else:
        # 0x004A4FC9: this pet's ball at the CARRIER's MapFromUBall(3) index (sic) minus its ball 2, [ORIG-BUG OB-33]
        # plus half the ball size for a cat
        c = _carrier(b)
        px, py = b.get_ball_point(b.sprite, c.map_from_uball(3) if c is not None else -1)
        half = cdiv(size, 2) if b.get_adj_value(1) == 0 else 0
        dx = px - bx
        dy = py - by + half
        b.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])   # vslot 0x2C


def _i_love_you_mom(b, goal):
    """PetSprite::ILoveYouMom 0x0051E6D0 (vslot 0x984): tools/goalinfant.py."""
    f = getattr(b, 'i_love_you_mom', None)
    if f is None:
        b.ev('unported', 'ILoveYouMom', goal)
    else:
        f(goal)


def _baby_far(b):
    """StateHeld 0x004A47E8..0x004A49AC: dep = the pet with id +0x4904; dep is not the pet carried
    (+0x3EF8) and the rounded distance between GetSpriteLocation1(dep) (the list scanned again;
    NULL when the baby is gone: this pet's own GetLocation) and this pet's > +0x3E08 * 2."""
    dep = b.find_pet_by_dependent_id(b.f4904)
    if dep is (b.f3EF8 or None):
        return False
    dx, dy = b.get_sprite_location1(dep)
    x, y = b.get_sprite_location1(b.sprite)
    return round_dist(dx - x, dy - y) > b.f3E08 * 2


def _held_script_end(b, f12, f13, f14):
    """StateHeld 0x004A46FE..0x004A4F11: the reaction at each script end."""
    rng = b.rng
    if b.get_overall_emotion_value(6) > 0x32:                       # vslot 0x2EC
        afraid = True
    else:
        m = b.map_trait_to_range(3, 0x19, 0)
        afraid = crand(rng, 100) < m and not b.am_i_never_afraid()
    angry = b.get_overall_emotion_value(4) > 0x32
    f15 = False
    if b.get_trait_value2(b.sprite, 2) >= 0x32:
        f15 = crand(rng, 100) < 0x5A
    if f13:
        b.f3E84 = 100 if crand(rng, 100) < 0x41 else 0x41
    dog = b.get_adj_value(1) == 1
    if not b.shl_30():
        b.push_uaction(0x256)
    elif b.f4904 != -1 and _baby_far(b):                             # 0x004A47D7
        b.map_and_play_pet_sound(0x15)                               # vslot 0x81C
        b.push_uaction(0x79)
        if b.f4B78 >= 1:
            b.reset_stack(2, 5)
            b.f4BA0 = 1
            b.vm.suppress = 1                                        # vslot 0xBC
            b.new_state(ST_DROPPED)
    elif f12:                                                        # 0x004A4A07
        c = _carrier(b)
        b.eyes('closed')
        if b.get_is_newborn() and c is not None and c.f3310 != b.map_from_uball(3):
            b.push_uaction(0xA7)
        else:
            b.push_uaction(0x75)
        b.f4B9C = 0
    elif b.get_is_newborn():
        b.eyes('closed')
        b.push_uaction(0x75)
    else:
        _held_adult(b, afraid, angry, f15, f14, dog)
    b.f4B78 += 1                                                     # 0x004A4F03
    b.f4915 = 0


def _held_adult(b, afraid, angry, f15, f14, dog):
    """0x004A4A9A: the adult's reactions (draws as they go)."""
    rng = b.rng
    if afraid or (f15 and b.f4B78 > 10) or f14:
        if crand(rng, 100) < 0x5A and b.f3E84 == 0:                  # 0x004A4AC5
            if afraid:
                b.eyes('sad')
                b.map_and_play_pet_sound(b.pick_from(0x16, 0x2E if dog else 0x39, 0x20))
            else:
                if crand(rng, 100) < 0x32:
                    b.eyes('mean')
                    b.map_and_play_pet_sound(0x15)
            b.push_uaction(0x78)
            b.f4B9C = 0
            return
        if afraid:
            go = 'X'
        elif f14 and b.f4B78 > 4:
            go = 'ANGRY'
        else:
            go = 'ANGRYTEST'
    else:
        go = 'ANGRYTEST'
    if go == 'ANGRYTEST':
        go = 'ANGRY' if angry else 'X'
    if go == 'ANGRY':                                                # 0x004A4B89
        if crand(rng, 100) < 0x4B and b.f3E84 == 0:
            b.eyes('mean')
            b.map_and_play_pet_sound(b.pick_from(0x19, 7, 0x30 if dog else 0x36))
            b.push_uaction(0x78)
            b.f4B9C = 0
            return
    # X 0x004A4BEB
    if b.f4915:
        return _held_y(b)
    if f15 or b.f4B78 > 10:
        if crand(rng, 100) < 0x4B and b.f3E84 == 0:
            if b.f4915:
                return _held_y(b)
            if crand(rng, 100) < 0x1E:                               # Z 0x004A4EC1
                b.map_and_play_pet_sound(0x15)
            return _held_w(b)
    b.f4B9C += 1                                                     # 0x004A4C29
    if b.f4B9C == 5:
        chance = cdiv(100 - b.get_pet_biorhythm2(8), 3)              # PetzInfo+0x9B0 [8] vslot 0xC
        if crand(rng, 100) < chance:
            b.f3E84 = min(b.f3E84 + 0x32, 100)
            b.f4B9C = 0
    if b.f3E84 == 100:
        b.eyes('closed')
        b.look_forward()
        b.push_uaction(0x81)
        if crand(rng, 100) < 0x14:
            b.map_and_play_pet_sound(0x13)
        elif crand(rng, 100) < 0x14:
            b.map_and_play_pet_sound(0x14)
        elif crand(rng, 100) < 0xA:
            b.eyes('tired')
            b.f3E84 = 0
    elif b.f3E84 >= 0x32:
        b.eyes('tired')
        b.push_uaction(0x7C)
    else:
        b.push_uaction(0x74)


def _held_y(b):
    """0x004A4D88: fear (6) or anger (4) at the cursor, a squeal; then W."""
    m = b.map_trait_to_range(3, 100, 0)
    e = 6 if crand(b.rng, 100) < m and not b.am_i_never_afraid() else 4
    b.emotions.add_emotion(b.EmotionToken(e, CURSOR, CURSOR, 0, 0x5A))   # (+0x3D58) vslot 0x14
    b.map_and_play_pet_sound(b.pick_from(0x16, 0x18, 0x15))
    _held_w(b)


def _held_w(b):
    """0x004A4EDF."""
    b.eyes('mean')
    b.push_uaction(0x7B)
    b.f4B9C = 0
    b.f3E84 = 0


# ================================================================================================
# StateDropped::Execute 0x004A5170 (10)

def state_dropped(b, enter, exit_):
    """StateDropped::Execute 0x004A5170: enter (the throw, fall / land; may leave at once for
    0xD / 0x11 / 0x31), exit, tick (also on the enter call)."""
    juxt = b.is_sprite_juxtaposed_with_shelf1(b.sprite, 1)          # vslot 0x358
    if enter:
        if _dropped_enter(b, juxt):
            return
    if exit_:                                                       # 0x004A6217
        b.stop_any_social_diversion()
        b.f3E84 = 0
        b.f4919 = 0
        b.set_z(0x32)
        return
    if not enter:                                                   # 0x004A6545
        b.f4919 = 0
    popped, flags = b.pop_script()
    if popped:
        return
    if b.get_is_newborn():                                          # 0x004A6574
        _newborn_drift(b)
    if juxt:
        b.set_z(20000)
    if b.cued(0):                                                   # 0x004A6665 a pillow
        b.f3F18 = b.get_pillow_we_were_dropped_on()
        if b.f3F18 is not None:
            import hold
            hold.set_zfix(b.f3F18, b.sprite, 0)                     # its XTSmartPtr +0x3B80 = this pet
            b.set_used(b.f3F18)                                     # vslot 0x278
    if b.cued(6) and b.get_trait_value2(b.sprite, 5) == 0:          # 0x004A673D
        b.f3F18 = b.get_pillow_we_were_dropped_on()
        if b.f3F18 is None:
            b.detach_sprites(-1, 0x29A)
            b.bump_nearby_toys()
    if not flags & 1:
        return
    if b.f4B34 == UA_FALL:                                          # 0x004A67E6
        l, t, r, bt = b.pet.s['rect']
        x, y = b.get_draw_point()
        above = b.area_horizon_at(x, y) - y
        if above > cdiv(bt - t, 3) or juxt or b.get_speed() > SPEED_SWING:
            b.f4B34 = UA_FALL
            b.push_uaction(UA_FALL)
        else:
            b.f4B34 = UA_LAND
            b.push_uaction(UA_LAND)
        b.pop_script()
    elif b.f3E84 == 100:
        b.resume_after_held(1)
    elif not b.get_is_newborn() and b.gm.active_goal_token().goal != GOAL_PUT_TO_BED:
        b.new_state(ST_GIMME_SPACE)
    else:
        b.resume_after_held(1)


def _dropped_enter(b, juxt):
    """0x004A51D0..0x004A6211.  -> True when it left the state."""
    shl = b.shl
    b.f4B34 = 0
    b.ev('fudger.setDriftTarget', 0x1E0, 0)
    b.vm.f214 = 1
    b.f3EA4 = 1
    b.f4919 = 1
    b.f4B80 = b.get_ball_point(b.sprite, b.map_from_uball(15))
    if b.am_i_host_char() and b.are_we_near_pet_door():
        b.f4B80 = b.get_any_off_edge_point(b.sprite)                # 0x004A524D: a host leaves (one draw)
        b.target_sprite_vslot38(*b.f4B80)
        b.gm.delete_all_goals_beyond_index(-1, False)
        b.detach_sprites(5, 0x29A)
        b.f4B9A = 1
        b.gm.add_goal(GM.GoalToken(GOAL_GO_TO_SPRITE, 0x63, b.f4AF0, EMPTY, b.f3E08, -1, -1))
    flag13 = False                                                  # byte [esp+0x13]
    if b.f4904 != -1:                                               # 0x004A5347 a mother
        flag13 = _dropped_mother(b)
    if b.get_is_newborn():                                          # 0x004A57F4 far from mother
        m = b.find_pet_by_id(b.f4906)                               # NULL: GetSpriteLocation1 = own
        mx, my = b.get_sprite_location1(m.sprite if m is not None else None)
        lx, ly = b.get_sprite_location1(b.sprite)
        if round_dist(lx - mx, ly - my) > cdiv(b.f3E08, 2):
            b.i_love_you_mom(GOAL_GO_TO_SPRITE)
    # 0x004A58C8: a dependent dropped at the pet door (AreWeNearPetDoor draws)
    if b.get_is_dependent() and b.are_we_near_pet_door() and not b.f4910:
        b.ev('banner', 'BEvent', 0x2880 // 0x240)
        BN.global_event(b.pet.run, 18)
        b.i_love_you_mom(GOAL_ENTER_PET_DOOR)
        if b.get_is_infant():
            b.gm.delete_all_goals_beyond_index(-1, False)
            b.gm.add_goal(GM.GoalToken(GOAL_PAUSE, 0x63, EMPTY, EMPTY, 5, -1, -1))
    # 0x004A59F3: near the pet door -> go in (AreWeNearPetDoor draws first)
    if b.are_we_near_pet_door() and not b.get_is_dependent() and not flag13 \
            and not b.am_i_host_char():
        b.vm.f214 = 1
        b.ev('fudger.setNow', 0x1E0, 0x80)
        b.pop_script()
        if b.f4904 != -1:
            b.f4B98 = 1                                             # going in with the baby
        b.new_state(ST_ENTER_PET_DOOR)
        return True
    bk = b.get_basket_nearby()                                      # 0x004A5A6E
    if bk is not None and b.get_initial_basket_peek_type(bk) and not b.get_is_dependent():
        if b.f4904 == -1:
            b.f4B20 = bk
            b.new_state(ST_DROPPED_IN_BASKET)                        # tools/petbasket.py
            return True
    b.f496C = b.get_ledge_nearby()                                  # 0x004A5B00
    L = b.f496C
    if L is not None and L.rect[0] <= L.rect[2] and L.rect[1] <= L.rect[3] \
            and not b.get_is_newborn() and b.f4904 == -1 and L.f29:
        if not any(p is b.sprite for p in L.interested):            # +0x1C: XTSmartPtr(this)
            L.interested.append(b.sprite)
        b.new_state(ST_DROPPED_ONTO_LEDGE)                           # tools/goalledge.py
        return True
    if b.f4904 != -1:                                               # 0x004A5C4E carrying its dependent
        dep = b.find_pet_by_id(b.f4904)
        if dep is None:
            # PORT: dep NULL and +0x3EF8 NULL compare equal: the original adds the goal with a NULL
            # sp2.  Not reached there: FixShouldIBeDeleted deletes the partners together
            b.ev('unported', 'StateDropped mother without her dependent')
        elif dep.sprite is b.f3EF8:
            b.gm.delete_all_goals_beyond_index(-1, False)           # GoalManager vslot 0x34
            b.gm.add_goal(GM.GoalToken(GOAL_CARRY_PET, 0x63, EMPTY, dep.sprite, 1, -1, -1))
    # 0x004A5DC1 the throw: the cursor's motion over the last frame
    dx = shl.f2F8 - shl.f300
    dy = shl.f2FC - shl.f304
    speed = round_dist(dx, dy)
    v = speed
    if b.get_adj_value(1) == 0 and b.shl_30() and not b.get_is_newborn():
        flag13 = False
        if 0x28 < speed < 0x96:
            v = dx                                                  # QUIRK (kept): ebx := dx [ORIG-BUG OB-34]
            x3 = b.get_sprite_location1(b.sprite)[0] + 3 * dx
            px0, py0, px1, py1 = b.pet.run.playpen
            if b.get_sprite_rotation1(b.sprite) > 0 and abs(x3 - px0) < b.f3E08:
                flag13 = True
            elif b.get_sprite_rotation1(b.sprite) < 0 and abs(x3 - px1) < b.f3E08:
                flag13 = True
    else:
        flag13 = False
    if not flag13:
        b.vm.push_script_elements(V_THROW_ME, END)
    l, t, r, bt = b.pet.s['rect']                                   # 0x004A5EBC
    h = bt - t
    x, y = b.get_draw_point()
    hz = b.area_horizon_at(x, y)
    ang = pt_to_pt_angle((shl.f300, shl.f304), (shl.f2F8, shl.f2FC))
    if ang == NO_ANGLE:
        ang = 0
    if hz - y > cdiv(h, 2) or juxt or ((ang > 0x50 or ang < -0x50) and v > 0x32):
        b.f4B34 = UA_FALL
        b.push_uaction(UA_FALL)
    ly = b.get_sprite_location1(b.sprite)[1]
    near_bottom = b.pet.run.playpen[3] - ly < b.f3E0C * 4
    wall = False
    if b.f4B34 != UA_FALL and b.get_adj_value(1) == 0 and b.shl_30() and abs(v) > 0x1E:
        if flag13:
            wall = True
        elif not b.get_is_newborn():
            b.push_cat_action(b.pick_from(0x20B, 0x181))            # a mid-air twist
            return False
    elif flag13:
        wall = True
    if wall and not b.get_is_newborn():
        _wall_bounce(b)
        return False
    if b.f4B34 == UA_FALL:                                          # 0x004A6251 the landing
        return False
    if not b.shl_30():
        b.push_uaction(0x257)
        return False
    if not near_bottom and not b.get_is_newborn() and _upset_landing(b):
        b.push_uaction(0x7E)
        return False
    if b.f3E84 == 100:
        b.push_uaction(0x83)
        b.gm.delete_all_goals_beyond_index(-1, False)
        b.gm.add_goal(GM.GoalToken(GOAL_SLEEP, 0x62, EMPTY, EMPTY, 1, 1, 0))
        return False
    if b.get_is_newborn():                                          # 0x004A64AA
        b.eyes_closed()
        if getattr(b, 'f4B9A', 0) == 1:
            b.f4B9A = 0
            b.push_uaction(0x1AD)
        elif getattr(b, 'f4B99', 0) == 1:
            b.f4B99 = 0
            b.eyes_closed()
            b.push_uaction(0x83)
        else:
            b.eyes_closed()
            b.push_uaction(0x76)
        return False
    b.push_uaction(0x7D)
    return False


def _dropped_mother(b):
    """0x004A5347..0x004A57EF: a pet with a dependent (word +0x4904 != -1) dropped.  Near the
    pet door (AreWeNearPetDoor: one draw when there are doors) with the baby (the g_PetSpriteList
    pet whose +0x3698 is +0x4904, NULL if none) not the one it carries (+0x3EF8): -> True (byte
    [esp+0x13], it keeps the pet out of the door at 0x004A59F3); g_BannerSprite's BEvent 19
    (+0x2AC0) copied to BannerAble::s_BEvent; the baby an infant (vslot 0x460) -> its GM
    DeleteAllGoalsBeyondIndex(-1, 0), its DetachSprites(-1, 0x29A) (no draw: a == -1) and its
    AddGoal(Pause 0x45, 0x63, Empty, Empty, 5, -1, -1); then own DeleteAllGoalsBeyondIndex(-1, 0),
    LookAtUser (vslot 0x3B4), AddGoal(EnterPetDoor 0x1A, 0x63, Empty, baby, -1, -1, -1),
    AddGoal(CarryPet 0xA, 0x64, Empty, baby, 0, 1, -1).  Not near the door: the round-half-away
    distance between the baby's and its own GetSpriteLocation1 > 2 * +0x3E08 -> AddGoal(
    GoToSprite 0x23, 0x63, Empty, baby, -1, -1, -1) (no baby: GetSpriteLocation1(NULL) is its own
    location, distance 0).  No draws of its own.  PORT: near the door with no baby but carrying
    one -> True and nothing more (the original calls GetIsInfant through NULL)."""
    dep = b.find_pet_by_id(b.f4904)
    if b.are_we_near_pet_door():
        dsp = dep.sprite if dep is not None else None
        if dsp is (b.f3EF8 or None):
            return False
        b.ev('banner', 'BEvent', 0x2AC0 // 0x240)
        BN.global_event(b.pet.run, 19)
        if dep is None:
            b.ev('unported', 'StateDropped mother at the pet door without its baby')
            return True
        if dep.get_is_infant():
            dep.gm.delete_all_goals_beyond_index(-1, False)
            dep.detach_sprites(-1, 0x29A)
            dep.gm.add_goal(GM.GoalToken(GOAL_PAUSE, 0x63, EMPTY, EMPTY, 5, -1, -1))
        b.gm.delete_all_goals_beyond_index(-1, False)
        b.look_at_user()
        b.gm.add_goal(GM.GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, dsp, -1, -1, -1))
        b.gm.add_goal(GM.GoalToken(GOAL_CARRY_PET, 0x64, EMPTY, dsp, 0, 1, -1))
        return True
    dsp = dep.sprite if dep is not None else None                  # NULL: GetSpriteLocation1 = own
    dx, dy = b.get_sprite_location1(dsp)
    lx, ly = b.get_sprite_location1(b.sprite)
    if round_dist(lx - dx, ly - dy) > 2 * b.f3E08:
        b.gm.add_goal(GM.GoalToken(GOAL_GO_TO_SPRITE, 0x63, EMPTY, dsp, -1, -1, -1))
    return False


def _newborn_drift(b):
    """0x004A6574..0x004A6650 (every tick of a newborn's StateDropped): EyesClosed (vslot 0x3C0);
    not falling / landing (+0x4B34 not 0x84 / 0x85) and not IsSpriteAboveHorizon1(this): +0x4B80's
    y (+0x4B84) += 1 and the draw rect (GetSpriteDrawRect1) moved so its ball MapFromUBall(15)
    lands on +0x4B80 (SetDrawRect, vslot 0x2C): the newborn sinks a pixel a tick.  No draws."""
    b.eyes_closed()
    if b.f4B34 in (UA_FALL, UA_LAND) or b.is_sprite_above_horizon1(b.sprite):
        return
    b.f4B80 = (b.f4B80[0], b.f4B80[1] + 1)
    x, y = b.get_ball_point(b.sprite, b.map_from_uball(15))
    r = b.get_sprite_draw_rect1(b.sprite)
    mx, my = b.f4B80[0] - x, b.f4B80[1] - y
    b.set_draw_rect([r[0] + mx, r[1] + my, r[2] + mx, r[3] + my])


def _upset_landing(b):
    """0x004A6297..0x004A6372: True -> UAction 0x7E."""
    rng = b.rng
    if b.get_trait_value2(b.sprite, 5) == 0:
        return True
    if b.get_pet_biorhythm2(1) > 0x62:
        if crand(rng, 100) < 10:
            return True
    if b.get_pet_biorhythm2(2) > 0x4B:
        m = b.map_biorhythm_to_range(2, 0, 10)
        if crand(rng, 100) < m:
            return True
    if b.get_adj_value(1) != 0:
        return False
    if crand(rng, 100) >= 0x19:
        return False
    return (b.get_trait_value2(b.sprite, 0) < 0x14 and b.get_trait_value2(b.sprite, 1) > 0x50
            and b.get_trait_value2(b.sprite, 2) < 0x14)


def _wall_bounce(b):
    """0x004A60EB..0x004A6211 (cats): bounce off the playpen wall."""
    b.vm.swing = None
    b.ev('fudger.reset', 0xA80)
    b.ev('fudger.reset', 0xB38)
    px0, py0, px1, py1 = b.pet.run.playpen
    x = px0 + 4 if b.get_sprite_rotation1(b.sprite) > 0 else px1 - 4
    y = b.get_sprite_location1(b.sprite)[1] + b.f3E0C
    ball = b.map_from_uball(4)
    f0 = 0x40 if b.get_sprite_rotation1(b.sprite) > 0 else -0x40
    b.vm.push_script_elements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, f0,
                              V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 1, 0,
                              V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 2, 0,
                              V_ALIGN_BALL_TO_PT_SETUP, ball, x, y, END)
    b.push_cat_action(0x20C)
    b.push_cat_action(0x130)
    b.map_and_play_pet_sound(b.pick_from(0x20, 0x19, 0x15, 0x18))


# ================================================================================================
# StateGimmeSpace::Execute 0x004A6A00 (0xB)

def state_gimme_space(b, enter, exit_):
    """StateGimmeSpace::Execute 0x004A6A00.  off = goal processing off (GM +0x20 == 0), read on
    every call.  Enter: +0x3F28 = the first other pet AmITooCloseToSprite says is too close (the
    area's pets, then GetOtherPetSprites(-1)); one -> head-track it and PushTransitionToNeutralPos(
    MapFromUNeutral(9)); else, when off: a pillow (+0x3F18) and the active goal's priority <= 0x62
    -> AddGoal(Sleep, 0x62, pillow, Empty, bio0 < 40, 0, 1), ResumeAfterHeld(off), return;
    otherwise the shake-off UActions (draws).  Exit: no +0x3F28 -> StopAnySocialDiversion.  Tick:
    PopScript; a script end with +0x3F28 -> UA 0x13 / 0x14 while still too close; then no +0x3F28
    and +0x4B7C clear -> +0x4B7C = 1, ResumeAfterHeld(off)."""
    off = not b.gm.processing
    if enter:
        b.f3F28 = None
        b.f4B7C = 0
        for p in b.other_pets():                                    # Match_FindInHosts(PetzMatch)
            if b.f3F28 is not None:
                break
            if p is b.sprite or p is b.f3EF8:
                continue
            if b.am_i_too_close_to_sprite(p):
                b.f3F28 = p
        # vslot 0x424; its bool answer is taken for the count: the first alone (0x004A6B98) [ORIG-BUG OB-370]
        for p in b.get_other_pet_sprites(-1)[:1]:
            if b.f3F28 is not None:
                break
            if p is b.sprite or p is b.f3EF8:
                continue
            if b.am_i_too_close_to_sprite(p):
                b.f3F28 = p
        if b.f3F28 is not None:
            b.set_head_tracking(1, b.f3F28, 0, 0x9C4, 0)
            b.vm.push_transition_to_neutral_pos(b.map_from_uneutral(9))
        elif off:
            if b.f3F18 is not None and b.gm.active_goal_token().priority <= 0x62:
                pillow = b.f3F18
                b.gm.add_goal(GM.GoalToken(GOAL_SLEEP, 0x62, pillow, EMPTY,
                                           int(b.get_pet_biorhythm2(0) < 0x28), 0, 1))
                b.f3F18 = None
                b.resume_after_held(off)
                return
            b.f3F18 = None
            b.f3EA4 = 1
            lx = b.get_sprite_location1(b.sprite)[0]
            px0, _, px1, _ = b.pet.run.playpen
            left = lx < px0 + cdiv(px1 - px0, 2)
            rot = b.get_sprite_rotation1(b.sprite)
            done = False
            if rot < -0x60 or rot > 0x60:
                if crand(b.rng, 100) < 0x4B:
                    if b.get_pet_biorhythm2(0) >= 0x32:
                        b.push_uaction(0x40 + int(left))
                    else:
                        b.push_uaction(0x42 + int(left))
                    b.push_uaction(0x44)
                    done = True
            if not done and crand(b.rng, 100) < 0x4B and b.shl_30():
                b.push_uaction(0x1DF)
    if exit_:
        if b.f3F28 is None:
            b.stop_any_social_diversion()
        return
    popped, flags = b.pop_script()
    if popped:
        return
    if flags & 1 and b.f3F28 is not None:
        if b.am_i_too_close_to_sprite(b.f3F28):
            b.push_uaction(0x13 if b.get_is_adult() else 0x14)
            popped, flags = b.pop_script()
            if popped:
                return
        else:
            b.f3F28 = None
    if b.f3F28 is None and not b.f4B7C:
        b.f4B7C = 1
        b.resume_after_held(off)


# ================================================================================================
# The petting states (0x34..0x37)

def state_petting(b, enter, exit_):
    """StatePetting::Execute 0x0054FFC0 (0x34).  Enter: +0x2C8 = pet, counters reset; a draw < 50
    -> a pet sound PickFrom5 (draw); LookAtUser, EyesNormal (the breed's: 4 rand2).  Exit: the next
    state is not 0x34 -> SetPurring(0).  Tick: PopScript; +0x4BA0 += 1; the button down: a cat's
    purr draws, the mode's sounds / looks (draws); the button up: force feedback off; the cursor
    point at a script start; another pet told (event 0x2B); at a script end the next mode and
    UAction (draws) - see the inline addresses."""
    rng = b.rng
    dog = b.get_adj_value(1) == 1
    cat = b.get_adj_value(1) == 0
    if enter:                                                       # 0x0055000F
        b.shl.f2C8 = b.sprite
        b.f4B7C = 0
        b.f4A68 = -1
        b.f4A6C = -1
        b.f4BA0 = 0
        b.f4B78 = 0
        if crand(rng, 100) < 0x32:
            if b.get_is_newborn():
                b.map_and_play_pet_sound(b.pick_from(0xD, 0xE))
            else:
                s = 0x2F if dog else 0x1F
                b.map_and_play_pet_sound(b.pick_from(s, s, s, 0x1E, 0x1E))
        if not b.get_is_newborn():
            b.look_at_user()
            b.eyes('normal')
        else:
            b.eyes('closed')
    if exit_:                                                       # 0x0055011D
        if b.sm.next != ST_PETTING:
            b.set_purring(0)
        return
    popped, r = b.pop_script()
    if popped:
        return
    b.f4BA0 += 1
    if b.shl.b2DA:                                                  # 0x00550171
        if b.ff_level() != FF_PETTING_LEVEL:
            b.ev('forceFeedback.setLevel', FF_PETTING_LEVEL)
        if not b.get_is_newborn() and cat:
            if crand(rng, 100) < 1:
                if b.f3EA0 == 0:
                    b.set_purring(1 + int(b.get_trait_value2(b.sprite, 1) >= 0x32))
                elif not b.get_is_newborn() and crand(rng, 100) < 0x19:
                    b.set_purring(0)
        if b.get_is_newborn():
            if crand(rng, 100) < 0x14:
                b.map_and_play_pet_sound(b.pick_from(0xD, 0xE))
        elif _petting_button_mode(b, dog, cat):
            return
    else:                                                           # 0x00550690
        if b.ff_level() == FF_PETTING_LEVEL:
            b.ev('forceFeedback.setLevel', 1.0)
            b.ev('forceFeedback.stop')
    if b.get_stack_remaining() < 5 and b.f4B7C == 1:                # 0x005506CE
        b.f4A68, b.f4A6C = b.get_sprite_location1(b.cursor_sprite)
        b.f4B7C = 0
    if b.f4BA0 == 1 or crand(rng, 100) < 1:
        other = b.get_other_suitable_pet()                          # vslot 0x428
        if other is not None:
            b.push_event_to(other, 0x2B, EMPTY, b.sprite)       # other vslot 0x77C
    if not (r & 1):
        return
    b.increment_trait_value3(b.sprite, 3, 1)
    mov = b.get_cursor_movement()
    region = b.which_region_being_pet()
    if not b.get_is_newborn() and b.get_petting_mode_history(0) == 2 \
            and crand(rng, 100) < 0x1E and 3 <= region <= 5:
        b.pet_region_switch(region)
        return
    stopped = b.has_user_stopped_petting()
    if stopped and crand(rng, 100) < 0x14:
        if b.get_is_newborn():
            b.clean_up_after_petting()
        else:
            b.new_state(ST_MAY_END_PETTING)
        return
    b.f4B7C = 1
    if b.get_is_newborn():
        b.push_uaction(0x1AC)
        _petting_end(b)
        return
    if b.is_pet_getting_more_intimate() and not stopped:            # 0x005508B8
        b.set_petting_mode(b.get_petting_mode_history(0) + 1)
        if b.get_petting_mode_history(0) == 3 and dog and crand(rng, 100) < 0x32:
            b.set_petting_mode(b.get_petting_mode_history(0) + 1)
        b.look_forward()
    else:
        b.set_petting_mode(b.get_petting_mode_history(0))
    if b.is_user_holding_brush() or not b.shl_30():
        b.set_petting_mode(2)
    m = b.get_petting_mode_history(0)
    if cat and m == 4:
        m = 5
    if m == 2:
        _petting_mode2_action(b, region, mov, cat)
    elif m == 3:
        if stopped:
            b.look_at_user()
            b.push_uaction(0xA4)
        else:
            b.push_uaction(0xA9 + int(mov >= 10))
    elif m == 4:
        if stopped:
            b.look_at_user()
            b.push_uaction(b.pick_from(0xA5, 0xC8))
        else:
            b.push_uaction(b.pick_from(0xBB, 0xBB, 0xBB, 0xBB, 0xC5, 0xC6))
    elif m == 5:
        if stopped:
            b.look_at_user()
            b.push_uaction(0xA5)
        elif crand(rng, 100) < 0x32:
            b.push_uaction(0xBB)
        elif b.get_petting_mode_history(0) == 5:
            b.push_uaction(0xA6)
        else:
            b.push_uaction(0xBA)
    elif m == 6:
        b.new_state(ST_AFTER_PETTING)
        return
    _petting_end(b)


def _petting_end(b):
    """StatePetting 0x00550B93."""
    b.f4B78 += 1
    popped, _ = b.pop_script()
    if not popped:
        b.shl.f2C8 = b.sprite


def _petting_button_mode(b, dog, cat):
    """StatePetting 0x0055026E: the button-down switch on the mode (jump table 0x00550EA0).  True
    when CanGoToSleepAfterPetting ran (Execute returns)."""
    rng = b.rng
    m = b.get_petting_mode_history(0)
    if m == 2:                                                      # 0x0055028D
        sp = b.vm.start_pose
        flag = (sp == b.map_from_uneutral(0x17) or sp == b.map_from_uneutral(0x16)
                or sp == b.map_from_uneutral(2) or sp == b.map_from_uneutral(4)
                or sp == b.map_from_uneutral(0xC))
        if crand(rng, 100) < (2 if cat else 10) and b.f3EA0 == 0:
            if not flag and b.f4B78 >= 3:
                s = b.pick_from(0x27 if dog else 0x1B, 0x34 if dog else 0x1C, 0x1A, 0xF)
            else:
                s = b.pick_from(0x1A, 0xF)
            b.map_and_play_pet_sound(s)
        if crand(rng, 100) < 5:
            if crand(rng, 2) == 0:
                b.look_at_user()
            else:
                b.look_forward()
        if crand(rng, 100) < 5:
            if crand(rng, 2) == 0:
                b.eyes('normal')
            else:
                b.eyes('pleased')
    elif m == 3:                                                    # 0x0055041F
        if crand(rng, 100) < (5 if cat else 0x14):
            b.map_and_play_pet_sound(b.pick_from(0x2D if dog else 0x1F, 0x34 if dog else 0x1F,
                                                 0x1D, 0xF))
        if crand(rng, 100) < 5:
            k = crand(rng, 3)
            if k == 0:
                b.look_at_user()
                b.look_forward()                                    # falls through (sic) [ORIG-BUG OB-35]
            elif k == 1:
                b.look_at_random_point()
            else:
                b.look_forward()
        if crand(rng, 100) < 5:
            k = crand(rng, 3)
            if k == 0:
                b.eyes('normal')
            elif k == 1:
                b.eyes('closed')
            else:
                b.eyes('pleased')
    elif m == 4:                                                    # 0x0055053D
        if crand(rng, 100) < 0x1E:
            if dog:
                b.map_and_play_pet_sound(b.pick_from(0x34, 0x1D, 0x2D, 0x34, 0xF))
            elif crand(rng, 100) < 0x14:
                b.map_and_play_pet_sound(b.pick_from(0x1F, 0xF))
            if b.f4BA0 > 0x118 and crand(rng, 100) < 3:
                return b.can_go_to_sleep_after_petting()
    elif m == 5:                                                    # 0x005505E5
        if crand(rng, 100) < 0x1E:
            d1 = 0x34 if dog else 0x1F
            b.map_and_play_pet_sound(b.pick_from(9, d1, d1, 0x2D if dog else 0x1F, 0xF))
            if b.f4BA0 > 0x276 and crand(rng, 100) < 10:
                return b.can_go_to_sleep_after_petting()
    return False


def _petting_mode2_action(b, region, mov, cat):
    """StatePetting 0x005509B1: the mode-2 UAction (start_pose = +0x302C)."""
    rng = b.rng
    shl30 = b.shl_30()
    if region == 0:
        b.push_uaction(1)
        return
    sp = b.vm.start_pose
    if sp == b.map_from_uneutral(0x17) and b.f4B78 < 5 and shl30:
        b.push_uaction(0xA7 + int(mov >= 10))
        return
    if sp == b.map_from_uneutral(0x16) and b.f4B78 < 5 and shl30:
        b.push_uaction(0xA9 + int(mov >= 10))
        return
    if (sp == b.map_from_uneutral(2) or sp == b.map_from_uneutral(3)) and b.f4B78 < 5:
        b.push_uaction(0xAB + int(mov >= 10) if shl30 else 0x1B)
        return
    if sp == b.map_from_uneutral(0xC) and b.f4B78 < 5 and shl30:
        b.push_uaction(0xAD)
        return
    if sp == b.map_from_uneutral(4) and b.f4B78 < 5 and shl30:
        b.push_uaction(0xAE)
        return
    p = b.map_trait_to_range(0, 3, 8)
    if crand(rng, 100) < p:
        b.push_uaction(0xBC if shl30 else 0x25B)
        return
    if region == 1:
        b.push_uaction(0xB0 if (mov >= 10 and shl30) else 0xAF)
    elif region == 2:
        b.push_uaction(0xB2 if (mov >= 10 and shl30) else 0xB1)
    elif region == 7:
        if not shl30 and cat:
            b.push_uaction(0xB4)
        elif mov < 10:
            b.push_uaction(b.pick_from(0xB3, 0xC2))
        else:
            b.push_uaction(b.pick_from(0xB4, 0xC3, 0xC4))
    elif mov > 0x1E and shl30:
        if crand(rng, 100) < 0x4B:
            b.push_uaction(0xB6 + int(crand(rng, 100) >= 0x32))
            return
        rr = b.get_bad_pet_reaction()
        if rr == 3:
            b.push_uaction(0x61)
            b.set_head_tracking(1, b.cursor_sprite, 0, 0x9C4, 0)
            if cat:
                b.push_cat_action(b.pick_from(0x6C, 0x257))
            else:
                b.push_dog_action(0xDB)
        elif rr == 4:
            b.push_uaction(0xB5)
    elif shl30:
        b.push_uaction(0xB8 + int(mov < 10))
    else:
        b.push_uaction(0xB4 if cat else 0xB3)


def state_may_end_petting(b, enter, exit_):
    """StateMayEndPetting::Execute 0x00550F90 (0x35): enter LookAtUser + eyes (one draw: normal
    (4 rand2) / wide open / sad); tick: a 5% sound (two draws); at a script end back to petting if
    the user is rubbing again, else the mode decays (draws) until CleanUpAfterPetting."""
    rng = b.rng
    if enter:
        b.f4A70 = b.get_petting_mode_history(0)
        b.look_at_user()
        k = crand(rng, 4)
        if k == 0:
            b.eyes('normal')
        elif k == 1:
            b.eyes('wide_open')
        else:
            b.eyes('sad')
    if exit_:
        b.look_forward()
        return
    popped, r = b.pop_script()
    if popped:
        return
    if crand(rng, 100) < 5:
        b.map_and_play_pet_sound(b.pick_from(3, 0x1A, 0x2F if b.get_adj_value(1) == 1 else 0x1F, 0x1C))
    if not (r & 1):
        return
    b.look_at_user()
    mov = b.get_cursor_movement() if (b.f4A68 != -1 and b.f4A6C != -1) else 0
    region = b.which_region_being_pet()
    if region and mov and b.shl.b2DA:
        b.pet_region_switch(region)
        return
    if b.get_petting_mode_history(0) <= 1:
        b.clean_up_after_petting()
        return
    m = b.get_petting_mode_history(0)
    p = b.map_trait_to_range(2, 0x14, 0x32)
    if (m != 2 and crand(rng, 100) < p) or crand(rng, 100) < cdiv(p, 2):
        b.set_petting_mode(m - 1)
    ua = {2: 1, 3: 0xA4, 4: 0xA5, 5: 0xA5, 6: 0xA5}.get(b.f4A70)
    if ua is not None:
        b.push_uaction(ua)
    b.pop_script()


def state_after_petting(b, enter, exit_):
    """StateAfterPetting::Execute 0x005512A0 (0x36): enter ResetStack(1, 5), a draw < 50 ->
    CanGoToSleepAfterPetting (return), else UA 0xBD; exit ResetEyelids; tick: a script end ->
    CleanUpAfterPetting."""
    if enter:
        b.reset_stack(1, 5)
        if crand(b.rng, 100) < 0x32:
            if b.can_go_to_sleep_after_petting():
                return
        else:
            b.push_uaction(0xBD)
    if exit_:
        b.eyes('resetEyelids')
        return
    popped, r = b.pop_script()
    if not popped and (r & 1):
        b.clean_up_after_petting()


def state_upset_petting(b, enter, exit_):
    """StateUpsetPetting::Execute 0x00551410 (0x37): no draws; the enter flag is not read.  Exit
    ResetEyelids; a script end: mode > 2 -> NewState(0x34), else CleanUpAfterPetting."""
    if exit_:
        b.eyes('resetEyelids')
        return
    popped, r = b.pop_script()
    if popped or not (r & 1):
        return
    if b.get_petting_mode_history(0) > 2:
        b.new_state(ST_PETTING)
    else:
        b.clean_up_after_petting()


# ================================================================================================
# Dropped at the pet door (the carrying case's): in through it
def _is_me(b, v):
    """g_ShlGlobals+0x2C8 == this: the port keeps a brain there (tools/petcase.py) or the pet's
    sprite (StateHeld / the petting states here)."""
    return v is not None and (v is b or v is b.sprite)


def state_enter_pet_door(b, enter, exit_):
    """StateEnterPetDoor::Execute 0x004A3720 (0xD).  Every call: the doors (DoorMatch over the area,
    0x004A8110) and, when there are any, one (rand() >> 2) % n draw picks one (pick_door).  Not
    exiting with a carried pet (+0x4904): it must still be GetPetIAmCarrying (vslot 0x728), else
    "Mommy Abandoned Baby" and SetPlanStepStatus(4).  No door: nothing.
    Enter: was goal processing off (GM+0x20) -> ResetStack(2, 5) + SupressNextAutoTransition after
    the rest; carrying nothing -> DetachSprites(0x4B, 0x5A); +0x4B78 = 0, +0x4B7C = 0,
    SetGoalProcessing(0), LookForward; a script setFudgerRate(0, 2000), setFudgerTarget(0, rot > 0 ?
    0x80 : -0x80), alignBallToPtSetup(MapFromUBall(1), door centre x, y + 0x14 (processing was off;
    +0x4B34 = 0x7F) / y - 0x14 (+0x4B34 = 0x86)), PushUAction(+0x4B34); +0x4B80 = the door centre.
    Tick: +0x4B7C set -> with g_ShlGlobals+0x4D8 clear: +0x3B80 = NULL, +0x3B90 = -1, EnterBackyard.
    Else follow the door's centre (SetDrawPoint, clip rect); PopScript; at a script end: +0x4B34 ==
    0x3E -> SetGoalProcessing(1), SetPlanStepStatus(4); 0x86 at a locked door with +0x30 and no
    carried pet -> UAction 0x3E, the case shoved (SetVelocity(ProjectPoint(rotation, 0x19))) and a
    bump sound ((rand() >> 2) % 7 + 5, the case's PlaySoundIndex); else UAction 0x13 and by +0x4B78:
    0 -> clipped to the door rect, the door opens backwards held (SetOpen(2, 1)); 1 -> in the door's
    host (MoveAlpoInside), the door let go (SetOpen(0, 1)), g_ShlGlobals+0x2C8 handed on, +0x4913
    cleared, PostMessage 0x85D, PushEventToAllPetz(1); >= 1 -> out of the door rect -> +0x4B7C = 1.
    rand(): pick_door every call, the bump sound, SetOpen's DoorOpen sound (petcase Door)."""
    door = b.pick_door()
    shl = b.shl
    carried = None
    if not exit_ and b.f4904 != -1:                                 # 0x004A37F5
        carried = b.find_pet_by_id(b.f4904)
        mine = b.get_pet_i_am_carrying()                            # +0x3EF8, a sprite
        if mine is not (carried.sprite if carried is not None else None):
            b.ev('log', '====> Mommy Abadandoned Baby!!! <====')
            b.gm.set_plan_step_status(4)
            return
    if door is None:
        return
    if enter:                                                       # 0x004A3889
        was_off = not b.gm.processing
        if b.f4904 == -1:
            b.detach_sprites(0x4B, 0x5A)
        b.f4B78 = 0
        b.f4B7C = 0
        b.gm.set_goal_processing(False)
        if was_off:
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
        r = door.rect
        cx, cy = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
        b.look_forward()                                            # vslot 0x3B0
        ball = b.map_from_uball(1)
        tgt = 0x80 if b.get_sprite_rotation1(b.sprite) > 0 else -0x80
        y = cy + 0x14 if was_off else cy - 0x14
        b.vm.push_script_elements(0x40000039, 0, 2000, 0x4000003A, 0, tgt,
                                  V_ALIGN_BALL_TO_PT_SETUP, ball, cx, y, END)
        b.f4B34 = 0x7F if was_off else 0x86
        b.push_uaction(b.f4B34)
        b.f4B80 = (cx, cy)
    if exit_:
        return
    if b.f4B7C:                                                     # 0x004A3A3D
        if not getattr(shl, 'f4D8', 0):
            b.f3B80 = None
            b.f3B90 = -1
            b.enter_backyard()                                      # vslot 0x3A8
        return
    r = door.rect
    cx, cy = cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
    if (cx, cy) != tuple(b.f4B80):                                  # the case moved
        lx, ly = b.get_sprite_location1(b.sprite)
        b.alpo_set_draw_point(lx + cx - b.f4B80[0], ly + cy - b.f4B80[1])
        b.clip_rect = list(door.rect)
        b.f4B80 = (cx, cy)
    popped, flags = b.pop_script()
    if popped or not flags & 1:
        return
    if b.f4B34 == 0x3E:                                             # 0x004A3B62
        b.gm.set_goal_processing(True)
        b.gm.set_plan_step_status(4)
        return
    if b.f4B34 == 0x86 and door.locked and b.shl_30() and b.f4904 == -1:   # 0x004A3B8C
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.f4B34 = 0x3E
        b.push_uaction(0x3E)
        pt = project_point((0, 0), b.get_sprite_rotation1(b.sprite), 0x19)
        if b.f4904 == -1:
            b.detach_sprites(0x4B, 0x5A)
        case = SS.the_case(b.pet.run)                               # (0x004A3C35: no IsShelfHere0; the Adoption Center's door too)
        case.set_velocity(pt[0], pt[1])                             # g_Case vslot 0x29C
        case.play_sound(b.pet.run, crand(b.rng, 7) + 5)             # g_Case vslot 0x2A8
        b.pop_script()
        return
    b.f4B34 = 0x13                                                  # 0x004A3C93
    b.push_uaction(0x13)
    if b.f4B78 == 1:
        door.move_alpo_inside(b)                                    # door Host vslot 0x14
        b.vm.f214 = 0
        b.ev('fudger.setDriftTarget', 0x1E0, 2)
        door.set_open(0, 1)
        if _is_me(b, shl.f2C8):
            sp = b.get_other_suitable_pet()                         # vslot 0x428
            shl.f2C8 = sp
        if carried is not None and getattr(b, 'f4B98', 0):
            carried.f4913 = 0
        b.f4913 = 0
        b.ev('postMessage', 0x85D)                                  # to g_DlgGlobals+0x24, if any
        post_photo(b.pet.run)
        b.push_event_to_all_petz(1, b.sprite, b.sprite, b.sprite)
        if carried is not None and getattr(b, 'f4B98', 0):
            b.push_event_to_all_petz(1, carried.sprite, carried.sprite, carried.sprite)
    if b.f4B78 == 0:                                                # 0x004A3DDB
        b.f3E10 = 1
        b.set_clip(door.rect, -32000, 0)
        if carried is not None and getattr(b, 'f4B98', 0):
            carried.f3E10 = 1
            carried.set_clip(door.rect, -32000, 0)
        b.ev('fudger.setNow', 0x1E0, 0x80)
        b.ev('fudger.setAimOff', 0x350, 0)                          # byte +0x384
        b.ev('fudger.setAimTarget', 0x350, 10)
        if getattr(shl, 'f274', 0):
            for off in (0xE18, 0xED0):
                b.ev('fudger.setDefaultAimRate', off, 200, 3, 0x5A, 0)
                b.ev('fudger.setAimOff', off, 0)                    # byte +0xE4C / +0xF04
                b.ev('fudger.setAimTarget', off, -0x1E)
        door.set_open(2, 1)
    else:                                                           # 0x004A3EF7
        d = door.rect
        p = b.get_sprite_draw_rect1(b.sprite)
        if not (d[0] < p[2] and d[1] < p[3] and d[2] > p[0] and d[3] > p[1]):
            b.f4B7C = 1
    b.f4B78 += 1


# ================================================================================================
# Tugging: the user pulls at the toy a dog holds in its mouth (HandleUserTugging -> 0x3B)
def _tug_zfix(b):
    """StateTuggee's enter with a pet tugger, |GetSpriteRotation1(this)| > 0x40 (as the nip states,
    tools/goalface.py _nip_zfix): the tugger's XTSmartPtr +0x3B80 = NULL, its +0x3B90 = -1; this
    pet's +0x3B80 = +0x4B20, +0x3B90 = it ? 2 : -1, +0x3B7C = 1."""
    sp = b.f4B20
    p = PS_brain_of(sp)
    if p is not None:
        p.f3B80 = p.f3B8C = None
        p.f3B90 = -1
    b.f3B80 = b.f3B8C = sp
    b.f3B90 = 2 if sp is not None else -1
    b.f3B7C = 1


def state_tuggee(b, enter, exit_):
    """StateTuggee::Execute 0x00518AC0 (0x3B).
    Enter: SetGoalProcessing(0), +0x3EA4 = 0, +0x4970 = 1; the cursor tugging (+0x4B20): the toy
    +0x4AB0 = +0x330C, force feedback 0.3, +0x4988 = 1 (a pet tugging: PORT, not ported); +0x4974 =
    +0x497C = GetSpriteLocation1(toy), +0x4984 = own rotation, LookForward, EyeTrackSprite1(+0x4B20);
    a dog lie-down neutral (+0x302C) -> ResetStack(2, 5), Supress, UAction 0xD8; +0x4B34 = 0xCB,
    UActions 0x61 and 0xCB, pet sound 0x26, +0x4B98 = 0, +0x4B78 = 0; then the tick.
    Exit: +0x3B80 = NULL, +0x3B90 = -1, +0x214 = 1, force feedback off; the next state not 0x38 /
    0x3C / 0x3A -> CleanUpAfterTugging(0).
    Tick: rand() < 25 -> pet sound 0x26; PopScript (popped: done); +0x4974 = the toy's location; done
    = the button up (+0x2DA and +0x2DB clear; a pet: its state != 0x3A); ang = PtToPtAngle(+0x497C,
    +0x4974) (0x7FFF -> 0), d its rounded length.  Done: d <= 10 or +0x4B34 == 0xD2 ->
    CleanUpAfterTugging(1), else +0x4B34 = 0xD5 (0xD4 for a pet) and NewState(0x3C).  Pulled away
    (|norm(+0x4984 - ang)| > 0x5A in the pose MapFromUNeutral(0xF), or d > 0x1E) by the cursor:
    the user has it (DetachSprites(-1, 0x29A), its AttachedToGrabbing), then CanISnagHang -> a draw
    < (MapTraitToRange(1, 0x4B, 0x19) and the toy's adj 5 != 100) -> +0x4B20 = the toy and
    NewState(0x38); otherwise ResetStack(1, 5) and CleanUpAfterTugging(1).  The cursor: turn
    (+0x4984, at most 2 a tick toward ang + 0x80) unless d <= 0x14 and |norm(+0x4984 - ang)| <=
    0x3C; +0x214 = 0, rotation fudger aim rate 600, target +0x4984.  A script end: a draw <
    MapTraitToRange(1, 0x14, 0x4B) (the cursor's first round; else (1, 5, 0x1E)) -> let go (the
    cursor: DetachSprites, AttachedToGrabbing) and CleanUpAfterTugging(1); a pet tugger: draw < 25
    -> TuggeeBecomesTugger, draws for +0x4B34; the cursor: +0x4B34 = 0xCB (+8 with +0x4B98, which is
    cleared); UAction +0x4B34, PopScript, +0x4B78++.  Always last: TuggeeDraw(toy).
    rand(): the sound draw, PopScript's, the win draw, the script-end draw, DetachSprites' angle."""
    rng = b.rng
    cursor = b.cursor_sprite
    if enter:
        b.gm.set_goal_processing(False)
        b.f3EA4 = 0
        b.f4970 = 1
        if b.f4B20 is cursor:
            b.f4AB0 = b.f330C
            b.force_feedback(FF_TUGGING_LEVEL)                      # 0x004CB9F0(&0.3f)
            b.f4988 = 1
        else:                                                       # 0x00518B81: a pet tugger
            if abs(b.get_sprite_rotation1(b.sprite)) > 0x40:
                _tug_zfix(b)
            p = PS_brain_of(b.f4B20)
            b.f4AB0 = p.vm_sprite_330C() if p is not None else None  # the tugger's +0x330C
            b.f4988 = 0
        loc = b.get_sprite_location1(b.f4AB0)
        b.f4974 = tuple(loc)
        b.f497C = tuple(loc)
        b.f4984 = b.get_sprite_rotation1(b.sprite)
        b.look_forward()
        b.eye_track_sprite1(b.f4B20, null=True)                                # vslot 0x678
        if b.is_this_a_dog_lie_down_neutral(b.vm.start_pose):       # +0x302C
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            b.push_uaction(0xD8)
        b.f4B34 = 0xCB
        b.push_uaction(0x61)
        b.push_uaction(b.f4B34)
        b.map_and_play_pet_sound(0x26)
        b.f4B98 = 0
        b.f4B78 = 0
    if exit_:
        b.f3B80 = None
        b.f3B90 = -1
        b.vm.f214 = 1
        if b.f4988:
            b.force_feedback(1.0)
            b.force_feedback('stop')                                # 0x004CBB10
        if b.sm.next in (ST_TUGGING_TO_SNAGGING, ST_TUG_END, ST_TUGGER):
            return
        b.clean_up_after_tugging(0)
        return
    if crand(rng, 100) < 0x19:
        b.map_and_play_pet_sound(0x26)
    popped, flags = b.pop_script()
    if popped:
        return
    b.f4974 = tuple(b.get_sprite_location1(b.f4AB0))
    if b.f4B20 is cursor:
        done = not b.shl.b2DA and not b.shl.b2DB
    else:
        p = PS_brain_of(b.f4B20)                                    # its +0x3D08 vslot 8
        done = (p.sm.cur if p is not None else -1) != ST_TUGGER
    ang = pt_to_pt_angle(b.f497C, b.f4974)                          # vslot 0x380
    if ang == NO_ANGLE:
        ang = 0
    d = round_dist(b.f497C[0] - b.f4974[0], b.f497C[1] - b.f4974[1])
    if done:
        if d <= 0xA or b.f4B34 == 0xD2:
            b.clean_up_after_tugging(1)
            return
        b.f4B34 = 0xD4 + (1 if b.f4B20 is cursor else 0)
        b.new_state(ST_TUG_END)
        return
    pulled = abs(norm_angle(b.f4984 - ang)) > 0x5A and b.vm.start_pose == b.map_from_uneutral(0xF)
    if (pulled or d > 0x1E) and b.f4B20 is cursor:                  # 0x00518F98: the user has it
        b.detach_sprites(-1, 0x29A)
        b.attached_to_grabbing(b.f4AB0)
        if b.can_i_snag_hang():                                     # vslot 0x3A0
            chance = 1 if (b.map_trait_to_range(1, 0x4B, 0x19) != 0
                           and b.get_adj_value_of(b.f4AB0, 5) != 0x64) else 0
            if crand(rng, 100) < chance:
                b.f4B20 = b.f4AB0                                   # XTSmartPtr +0x4B14
                b.new_state(ST_TUGGING_TO_SNAGGING)
                return
        b.reset_stack(1, 5)
        b.clean_up_after_tugging(1)
        return
    if b.f4988:                                                     # 0x0051909C: turn with the pull
        if d > 0x14 or abs(norm_angle(b.f4984 - ang)) > 0x3C:
            a = ang + 0x80
            cur = b.f4984 + 0x80
            if a > cur:
                cur += min(a - cur, 2)
            elif a < cur:
                cur -= min(cur - a, 2)
            b.f4984 = norm_angle(cur - 0x80)
            b.f497C = b.f4974
        b.vm.f214 = 0
        b.ev('fudger.setAimRate', 0x1E0, 600)
        b.ev('fudger.setAimTarget', 0x1E0, b.f4984)
    if flags & 1:                                                   # 0x0051918D
        if b.f4B20 is cursor and b.f4B78 == 0:
            chance = b.map_trait_to_range(1, 0x14, 0x4B)
        else:
            chance = b.map_trait_to_range(1, 5, 0x1E)
        if crand(rng, 100) < chance:                                # let go
            if b.f4B20 is cursor:
                b.detach_sprites(-1, 0x29A)
                b.attached_to_grabbing(b.f4AB0)
            b.clean_up_after_tugging(1)
            return
        if b.is_this_a_pet(b.f4B20) and crand(rng, 100) < 0x19:
            b.tuggee_becomes_tugger(b.f4AB0)
            return
        p = PS_brain_of(b.f4B20)
        if b.is_this_a_pet(b.f4B20) and (getattr(p, 'f4B34', 0) if p is not None else 0) != 0xCE \
                and crand(rng, 100) < 0x32:
            b.f4B34 = 0xDB + (1 if crand(rng, 100) >= 0x32 else 0)
        else:
            b.f4B34 = 0xCB + (8 if b.f4B98 else 0)
            b.f4B98 = 0
        b.push_uaction(b.f4B34)
        popped, flags = b.pop_script()
        if popped:
            return
        b.f4B78 += 1
    b.tuggee_draw(b.f4AB0)                                          # vslot 0x608


def state_tug_end(b, enter, exit_):
    """StateTugEnd::Execute 0x005193F0 (0x3C).  Enter: +0x4B7C = 0, ResetStack(2, 5), Supress,
    ResetLayeredAction(0) (vslot 0xB4), XSoundStopMine, UAction +0x4B34 (StateTuggee's 0xD4 /
    0xD5).  Exit: +0x4B7C clear -> CleanUpAfterTugging(0).  Tick: PopScript; at a script end
    +0x4B7C = 1 and CleanUpAfterTugging(1).  No draws of its own."""
    if enter:
        b.f4B7C = 0
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.vm.reset_layered_action(0)
        b.sound_stop_mine()
        b.push_uaction(b.f4B34)
    if exit_:
        if not b.f4B7C:
            b.clean_up_after_tugging(0)
        return
    popped, flags = b.pop_script()
    if not popped and flags & 1:
        b.f4B7C = 1
        b.clean_up_after_tugging(1)


def state_tugging_to_snagging(b, enter, exit_):
    """StateTuggingToSnagging::Execute 0x00519570 (0x38): the user won the toy and the dog hangs on.
    Enter: ResetStack(2, 5), Supress, UAction 0xCC.  Exit: the next state not 0x22 ->
    CleanUpAfterTugging(0).  Tick: PopScript; a script end -> NewState(0x22) (StateSnagHanging on
    +0x4B20, the toy); else SnagHangDraw (vslot 0x488).  No draws of its own."""
    if enter:
        b.reset_stack(2, 5)
        b.supress_next_auto_transition()
        b.push_uaction(0xCC)
    if exit_:
        if b.sm.next != ST_SNAG_HANGING:
            b.clean_up_after_tugging(0)
        return
    popped, flags = b.pop_script()
    if popped:
        return
    if flags & 1:
        b.new_state(ST_SNAG_HANGING)
        return
    b.snag_hang_draw()


STATES = {ST_HELD: state_held, ST_DROPPED: state_dropped, ST_GIMME_SPACE: state_gimme_space,
          ST_ENTER_PET_DOOR: state_enter_pet_door,
          ST_PETTING: state_petting, ST_MAY_END_PETTING: state_may_end_petting,
          ST_AFTER_PETTING: state_after_petting, ST_UPSET_PETTING: state_upset_petting,
          ST_TUGGING_TO_SNAGGING: state_tugging_to_snagging, ST_TUGGEE: state_tuggee,
          ST_TUG_END: state_tug_end}

# members replacing Brain's (the sensors' stand-ins and the property)
OVERRIDES = ('handle_user_tugging', 'handle_petting', 'which_ball_being_pet', 'got_played_with',
             'get_grabbing', 'user_grab', 'user_grab_sprite', 'am_i_petting', 'clean_up_after_tugging')
# the fields this module adds (class defaults; assignment makes them per pet)
FIELDS = {'f3C40': None, 'f3C60': 0, 'f3B74': 0, 'f3BC4': 0, 'f3BC8': 0, 'f3BCC': 0, 'f3BA2': 0,
          'f3C18': 0, 'f3BB0': 1, 'f4915': 0, 'f4906': -1, 'f3F18': None, 'f3F28': None,
          'f496C': None,
          'f49B0': (0,) * N_PETTING_MODES,      # inside the pet (OperatorNew 0x00439A60 callocs): 0 before InitPettingModes
          'f4A68': -1, 'f4A6C': -1, 'f4A70': 0,
          'f4AB0': None, 'f4974': (0, 0), 'f497C': (0, 0), 'f4984': 0, 'f4988': 0, 'f3CBC': -1,
          'f4B98': 0}
# the g_ShlGlobals input fields (sceneanim.SceneRun.prepare_draw_frame writes them every frame):
# the left button +0x2DA..+0x2DD (this frame and the 3 before), the right +0x2D0 / +0x2D1, the
# cursor +0x2F8 / +0x2FC and the last frame's +0x300 / +0x304; +0x2C8 the pet last held / petted
SHL_FIELDS = {'b2DA': 0, 'b2DB': 0, 'b2DC': 0, 'b2DD': 0, 'b2D0': 0, 'b2D1': 0, 'f2F8': 0, 'f2FC': 0,
              'f300': 0, 'f304': 0, 'f2C8': None}


def merge_into(PB):
    """Fold the mixin into PB.Brain (OVERRIDES replace; the rest only where Brain lacks it), the
    field defaults, AlpoSprite::RunUpdate at the head of Brain.run_update, and the states."""
    for k, v in vars(HandMixin).items():
        if k.startswith('__'):
            continue
        if k in OVERRIDES or not hasattr(PB.Brain, k):
            setattr(PB.Brain, k, v)
    for k, v in FIELDS.items():
        if not hasattr(PB.Brain, k):
            setattr(PB.Brain, k, v)
    for cls in (PB._Shl, PC.ShlGlobals):
        for k, v in SHL_FIELDS.items():
            if not hasattr(cls, k):
                setattr(cls, k, v)
    run_update = PB.Brain.run_update
    if not getattr(run_update, '_hand', False):
        def wrapped(self):
            """PetSprite::RunUpdate 0x0054E9A0: AlpoSprite::RunUpdate first, then the rest."""
            self.alpo_run_update()
            run_update(self)
        wrapped._hand = True
        PB.Brain.run_update = wrapped
    PB.STATES.update(STATES)


# ================================================================================================
# self-test (and the scripted hands of tools/gen_petsprite_fixtures.py)

def hand_script(kind, x, y, t0, to=None):
    """Scripted input from tick t0 at (x, y) (hand_point):
    'grab': right press, drag up and to the right 4 / -5 px a tick for 29 ticks, release (a
    throw: the last frames still move); 'door': right press, carried to `to` in 20 ticks, held still
    there, released at t0 + 30 (no throw); 'ledge': the same carry (to `to`, over a ledge: the drop
    onto it, state 0x31); 'tug': left press on the held toy, held still for 80 ticks,
    release; 'pet': left press, rub +-12 px every 4 ticks for 120 ticks, release.
    -> {tick: [verb, x, y(, button)]} for SceneRun.press / move / release."""
    if kind == 'grab':
        s = {t0: ['press', x, y, 'right']}
        for k in range(1, 30):
            s[t0 + k] = ['move', x + 4 * k, y - 5 * k]
        s[t0 + 30] = ['release', x + 4 * 29, y - 5 * 29, 'right']
        return s
    if kind in ('door', 'ledge'):
        tx, ty = to
        s = {t0: ['press', x, y, 'right']}
        for k in range(1, 30):
            k2 = min(k, 20)
            s[t0 + k] = ['move', x + (tx - x) * k2 // 20, y + (ty - y) * k2 // 20]
        s[t0 + 30] = ['release', tx, ty, 'right']
        return s
    if kind == 'tug':
        return {t0: ['press', x, y], t0 + 80: ['release', x, y]}
    s = {t0: ['press', x, y]}
    for k in range(1, 120):
        s[t0 + k] = ['move', x + (12 if (k // 4) % 2 else -12), y]
    s[t0 + 120] = ['release', x, y]
    return s


def hand_point(pet, kind='grab'):
    """Where the scripted hand goes: the ball point of MapFromUBall(2) (the scruff / neck); 'tug':
    the centre of what the pet holds (its control sprite's draw rect)."""
    b = pet.brain
    if kind == 'tug':
        r = b.get_sprite_draw_rect1(b.get_control_sprite())
        return cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)
    return b.get_ball_point(b.sprite, b.map_from_uball(2))


def run_hand(lnz, kind, t0, ticks, seed=1, scene='Family_Room', at=(512, 600), log=None):
    """A brain pet in a playscene; at tick t0 the scripted hand (hand_script) starts at the pet.
    Returns (run, pet, script, per-tick log)."""
    import scene as S
    import sceneanim as SA
    run = SA.SceneRun(scene, None, seed)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], at, brain=True)
    script = {}
    out = []
    for _ in range(ticks):
        t = run.tick + 1
        if t == t0:
            x, y = hand_point(pet)
            script = hand_script(kind, x, y, t0)
        ev = script.get(t)
        if ev is not None:
            getattr(run, ev[0])(*ev[1:])
        n = len(run.events)
        run.step()
        out.append((run.tick, pet.brain.sm.cur, list(pet.s['rect']), pet.s['z'],
                    [e[3] for e in run.events[n:] if e[2] == 'pet' and e[3][0] == 'brain']))
    return run, pet, script, out


def main(argv):
    ok = True
    for lnz in ('Catz/Calico/LNZ/CA.lnz', 'Dogz/Bulldog/LNZ/BD.lnz'):
        name = lnz.split('/')[1]
        run, pet, script, log = run_hand(lnz, 'grab', 30, 160)
        states = [e[1] for e in log]
        held = [e for e in log if e[1] == ST_HELD]
        print('%s grab: states %s' % (name, ' '.join('%X' % s for s in sorted(set(states)))))
        if not held:
            print('  FAIL: never held')
            ok = False
        else:
            print('  held ticks %d..%d, z %s, rect at release %s' % (held[0][0], held[-1][0], held[0][3],
                                                                    held[-1][2]))
            good = ST_DROPPED in states and ST_GIMME_SPACE in [ev[2] for e in log for ev in e[4]
                                                               if ev[1] == 'newState']
            good &= held[0][3] == Z_GRABBED and log[-1][3] == 0x32 and run.vars.get('sUserGrab') is None
            print('  dropped, gimme space, z restored, s_UserGrab cleared: %s' % good)
            ok &= good
        run, pet, script, log = run_hand(lnz, 'pet', 30, 200)
        states = [e[1] for e in log]
        print('%s pet: states %s' % (name, ' '.join('%X' % s for s in sorted(set(states)))))
        ok &= any(s in states for s in (ST_PETTING, ST_UPSET_PETTING))
    print('ok' if ok else 'FAILED')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
