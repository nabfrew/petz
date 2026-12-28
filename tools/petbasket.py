#!/usr/bin/env python3
"""A pet in the Wicker Basket (Sprite_Bask, tools/toybeh/_sprite_bask.py): the five basket states
and their PetSprite helpers.  Merged into petbrain.Brain after tools/goalpet2.py (merge_into);
faithful/petbasket.js mirrors it.  Notes: docs/reverse-engineering/notes/basket.md.

  0x27 StateJumpIntoBasket::Execute    0x00492FC0  (GoalInBasket -> PlanInBasket 2.0 -> InBasket3)
  0x28 StatePeekFromBasket::Execute    0x00493E70
  0x29 StateEndPeekFromBasket::Execute 0x004942B0
  0x2A StateJumpOutOfBasket::Execute   0x00494570
  0x11 StateDroppedInBasket::Execute   0x004934E0  (the user drops the pet over a basket: pethand
                                                    StateDropped -> GetBasketNearby)
  PetSprite::GetInitialBasketPeekType  0x00494730  (vslot 0x490)
  PetSprite::DoBasketAnimation         0x00494900  (vslot 0x49C)
  PetSprite::DoBasketClipping          0x00494AC0  (vslot 0x4A0)

The pet's fields: +0x4B20 the basket (XTSmartPtr +0x4B14), +0x3E88 the peek type (1 on the lip,
2 inside, 3 inside beside another pet; 0 refused), +0x3E8C the place inside (1 centre, 2 left, 3
right), +0x3CCC the target point, +0x4B78 a counter, byte +0x4B7C a flag, +0x4A80 the user's
petting (pethand: a pet in a basket-like host is not taken out by the hand).  The clip (PetSprite
+0x32A0..+0x32B8 = BallState +0xE8..+0x100: the brain's clip_on / clip_top / clip_rect /
clip_bottom, drawn by petsprite.ball_clip) hides the pet's balls below the basket's front.

The basket's own vslots: 0x24C GetInBasketPoint, 0x250 GetCenterLipPoint, 0x224 SetGrabbing,
0x278 SetUsed; its Host (+0x3430) vslot 0x14 MoveAlpoInside (Sprite_Bask 0x00570230: the pet
becomes a child of the basket's Host, out of the area).  Oberon::MoveAlpoToHere(pet) 0x0054A5D0
puts it back in the area (tools/petcase.py move_alpo_to_here).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import petsensors as PS  # noqa: E402
import locomote as LM  # noqa: E402
import caseshelf as CS  # noqa: E402
from goalexec import crand, CURSOR, EMPTY, END, V_ALIGN_BALL_TO_PT_SETUP, V_SET_FUDGER_RATE, \
    V_SET_FUDGER_TARGET  # noqa: E402

ST_DROPPED_IN_BASKET = 0x11
ST_JUMP_INTO_BASKET = 0x27
ST_PEEK_FROM_BASKET = 0x28
ST_END_PEEK_FROM_BASKET = 0x29
ST_JUMP_OUT_OF_BASKET = 0x2A
GOAL_IN_BASKET = 0x2E
GOAL_0C = 0xC                   # DoBasketAnimation's GetCurrentGoalOf(0xC, NULL, NULL, 0)
DETACH_ALL = 0x29A              # DetachSprites(a, 0x29A): the random angle
CLIP_TOP = -32000               # DoBasketClipping +0x32A4 = 0xFFFF8300
ADULT_AGE = LM.ADULT_AGE        # 0x1E


def _brain(sp):
    return PS.brain_of(sp)


def _beh(b, sp):
    """The basket sprite's behaviour (toybeh SpriteBask), for its own vslots.  A pet that was going to jump in when the
    area changed goes on doing so: the basket may be in another area's run."""
    return CS.beh_of(b.pet.run, sp)


def _bk_point(b, which):
    """+0x4B20 vslot 0x24C GetInBasketPoint ('in') / 0x250 GetCenterLipPoint ('lip')."""
    bk = b.f4B20
    beh = _beh(b, bk)
    return tuple(beh.get_in_basket_point(bk) if which == 'in' else beh.get_center_lip_point(bk))


def _move_inside(b, by):
    """+0x4B20's Host (+0x3430) vslot 0x14 MoveAlpoInside(this pet, by)."""
    bk = b.f4B20
    _beh(b, bk).move_alpo_inside(b.pet.run, bk, b.sprite, by)


def _set_rect_to(b, p, ball):
    """SetDrawRect(GetSpriteDrawRect1(this) + (p - GetBallPoint(ball))): the ball on p."""
    bx, by = b.get_ball_point(b.sprite, ball)
    r = b.get_sprite_draw_rect1(b.sprite)
    dx, dy = p[0] - bx, p[1] - by
    b.set_draw_rect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy])


def _pt_angle(b, p1, p2):
    """vslot 0x380 PtToPtAngle, 0x7FFF -> 0."""
    a = LM.pt_to_pt_angle(p1, p2)
    return 0 if a == LM.NO_ANGLE else a


class BasketMixin:
    def get_initial_basket_peek_type(self, bk):
        """PetSprite::GetInitialBasketPeekType 0x00494730 (vslot 0x490)(basket): g_ShlGlobals+0x30
        == 0 -> 1.  age = GetPetBiorhythm2(8); another pet in the basket (GetOtherPetInBasket,
        vslot 0x494) -> 2 when both ages <= 30 (ADULT_AGE), else 0.  Else below the basket (its
        location's y < this pet's) -> 2; age > 30 -> 1; percentChance(50) [draw] ? 1 : 2."""
        if not self.shl_30():
            return 1
        age = self.get_pet_biorhythm2(8)
        o = self.get_other_pet_in_basket(bk)
        if o is not None:
            ob = _brain(o)
            oage = ob.get_pet_biorhythm2(8) if ob is not None else 0
            return 2 if age <= ADULT_AGE and oage <= ADULT_AGE else 0
        if self.get_sprite_location1(self.sprite)[1] > self.get_sprite_location1(bk)[1]:
            return 2
        if age > ADULT_AGE:
            return 1
        return 1 if self.percent_chance(50) else 2

    def do_basket_clipping(self, on):
        """PetSprite::DoBasketClipping 0x00494AC0 (vslot 0x4A0)(bool): on -> +0x32A0 = 1, +0x32A4 =
        -32000, +0x32B8 = 0, +0x32A8..+0x32B4 = GetSpriteDrawRect1(+0x4B20) grown to (l - 300,
        t - 300, r + 300, b - 50): the balls are cut at the basket's front 50 pixels above its
        rect's bottom (the depth threshold never reached: Clip after every ball).  Off: +0x32A0 = 0."""
        if not on:
            self.clip_on = 0
            return
        r = self.get_sprite_draw_rect1(self.f4B20)
        self.set_clip([r[0] - 300, r[1] - 300, r[2] + 300, r[3] - 50], CLIP_TOP, 0)

    def do_basket_animation(self, flag):
        """PetSprite::DoBasketAnimation 0x00494900 (vslot 0x49C)(bool) by +0x3E88: 1 ->
        PushUAction(g_ShlGlobals+0x30 ? 0x127 : 0x25F).  3 -> flag: PushUAction(0x121); then
        0x128.  2 -> LookForward, flag: PushUAction(0x120); +0x30 and GetCurrentGoalOf(0xC, NULL,
        NULL, 0) -> LookForward, PushCatAction(0x5B6), done; GetPetBiorhythm2(0) < 50 and
        percentChance(10) -> LookForward, 0x12B; else GetOtherPetInBasket and percentChance(25) ->
        LookForward, 0x12C + (+0x3E8C != 2); else percentChance(20) -> LookAtSprite1(cursor),
        0x129 twice; else 0x12A.  The draws: only the tests reached."""
        t = self.f3E88
        if t == 1:
            self.push_uaction(0x127 if self.shl_30() else 0x25F)
        elif t == 3:
            if flag:
                self.push_uaction(0x121)
            self.push_uaction(0x128)
        elif t == 2:
            self.look_forward()
            if flag:
                self.push_uaction(0x120)
            if self.shl_30() and self.gm.get_current_goal_of(GOAL_0C, None, None, 0) is not None:
                self.look_forward()
                self.push_cat_action(0x5B6)
                return
            if self.get_pet_biorhythm2(0) < 50 and self.percent_chance(10):
                self.look_forward()
                self.push_uaction(0x12B)
            elif self.get_other_pet_in_basket(self.f4B20) is not None and self.percent_chance(25):
                self.look_forward()
                self.push_uaction(0x12C + int(self.f3E8C != 2))
            elif self.percent_chance(20):
                self.look_at_sprite1(CURSOR)
                self.push_uaction(0x129)
                self.push_uaction(0x129)
            else:
                self.push_uaction(0x12A)

    def host_alpo(self):
        """dynamic_cast<AlpoSprite*>(+0x3B68 host): the toy hosting the pet (the Wicker Basket)
        or the pet that holds it (a wrestler, a mother), else None (an Area)."""
        t = self.pet.s.get('vars', {}).get('host_toy')
        if t is not None:
            return t
        import spritesearch as SS
        return SS.host_sprite_of(self, self.sprite)

    def host_is_area(self):
        """dynamic_cast<Area*>(+0x3B68 host): not while a toy or a pet hosts the pet (EventList::PushEvent
        0x0049BC20 then queues nothing: a pet in the basket, in another's paws or behind the pet door hears no events)."""
        return self.host_alpo() is None


# --------------------------------------------------------------------------------------------
# the states: Execute(brain, enter, exit)

def state_jump_into_basket(b, enter, exit_):
    """StateJumpIntoBasket::Execute 0x00492FC0 (state 0x27; +0x4B20 the basket).  Enter: +0x4B7C =
    +0x4B78 = 0; +0x3E88 = GetInitialBasketPeekType(+0x4B20); 0 -> SetPlanStepStatus(4), done; > 3
    done.  1 (the lip): +0x3E8C = 1, +0x3CCC = GetCenterLipPoint, SetFudgerNow(0x20C8, 100), ball =
    MapFromUBall(0x1B), UAction 0x124, angle 0.  2-3: +0x3E8C = GetOtherPetInBasket ?
    PickFrom2(2, 3) [draw] : 1; +0x3CCC = GetInBasketPoint, ball MapFromUBall(0xF), UAction 0x11F,
    angle PtToPtAngle(location, +0x3CCC).  PushScriptElements(SetFudgerRate 0 2000,
    SetFudgerTarget 0 angle, AlignBallToPtSetup ball +0x3CCC, END), PushUAction.  Exit:
    DoBasketClipping(0).  Tick: PopScript; cue 0: the basket point moved off +0x3CCC ->
    SetPlanStepStatus(3), done; else +0x4B78 = (dog ? 6 : 3) on the lip, (dog ? 3 : 1) inside.
    +0x4B78 > 0 counts down; at 0: DetachSprites(10, 0x29A), the basket's MoveAlpoInside(this,
    this), +0x4B7C = 1.  +0x4B7C: DoBasketClipping(1), the ball (lip 0x1B / inside 0xF) held on the
    basket point.  Cue 7: the basket's SetGrabbing(NULL, this).  The action's end: SetFudgerNow
    (0x1E0, 0), LookForward, NewState(0x28)."""
    if enter:
        b.f4B7C = 0
        b.f4B78 = 0
        t = b.get_initial_basket_peek_type(b.f4B20)
        b.f3E88 = t
        if t > 3:
            return
        if t == 0:
            b.set_plan_step_status(4)
            return
        if t == 1:
            b.f3E8C = 1
            b.f3CCC = _bk_point(b, 'lip')
            b.ev('fudger.setNow', 0x20C8, 100)
            ball = b.map_from_uball(0x1B)
            ua = 0x124
            ang = 0
        else:
            o = b.get_other_pet_in_basket(b.f4B20)
            b.f3E8C = LM.pick_from2(b, 2, 3) if o is not None else 1
            b.f3CCC = _bk_point(b, 'in')
            ball = b.map_from_uball(0xF)
            ua = 0x11F
            ang = _pt_angle(b, b.get_sprite_location1(b.sprite), b.f3CCC)
        b.vm.push_script_elements(V_SET_FUDGER_RATE, 0, 2000, V_SET_FUDGER_TARGET, 0, ang,
                                  V_ALIGN_BALL_TO_PT_SETUP, ball, b.f3CCC[0], b.f3CCC[1], END)
        b.push_uaction(ua)
    if exit_:
        b.do_basket_clipping(False)
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        p = _bk_point(b, 'lip' if b.f3E88 == 1 else 'in')
        if tuple(p) != tuple(b.f3CCC):
            b.set_plan_step_status(3)
            return
        if b.get_adj_value(1) == 1:
            b.f4B78 = 6 if b.f3E88 == 1 else 3
        else:
            b.f4B78 = 3 if b.f3E88 == 1 else 1
    if b.f4B78 > 0:
        b.f4B78 -= 1
        if b.f4B78 <= 0:
            b.detach_sprites(10, DETACH_ALL)
            _move_inside(b, b.sprite)
            b.f4B7C = 1
    if b.f4B7C:
        b.do_basket_clipping(True)
        t = b.f3E88
        if t == 1:
            _set_rect_to(b, _bk_point(b, 'lip'), b.map_from_uball(0x1B))
        elif 1 < t <= 3:
            _set_rect_to(b, _bk_point(b, 'in'), b.map_from_uball(0xF))
        else:
            return
    if b.cued(7):
        _set_grabbing(b, b.f4B20, None, b.sprite)
    if r & 1:
        b.ev('fudger.setNow', 0x1E0, 0)
        b.look_forward()
        b.new_state(ST_PEEK_FROM_BASKET)


def _set_grabbing(b, sp, grabber, who):
    """sp vslot 0x224 SetGrabbing(grabber, who) (AlpoSprite 0x00522860: toybeh/_grab.py)."""
    from toybeh import _grab
    _grab.set_grabbing(b.pet.run, sp, grabber, who)


def state_peek_from_basket(b, enter, exit_):
    """StatePeekFromBasket::Execute 0x00493E70 (state 0x28).  Enter: +0x4B78 = 0; +0x3E88 != 1 ->
    2; the start pose MapFromUNeutral(0x18) or (0x19) (in the basket already) -> ResetStack(2, 5),
    SupressNextAutoTransition, the pet put at the basket point + (0, -20) / (-20, -20) / (20, -20)
    by +0x3E8C 1 / 2 / 3 (SetDrawPoint), DoBasketAnimation(1); else DoBasketAnimation(0).  Exit:
    +0x4A80 = 0, DoBasketClipping(0).  Tick: DoBasketClipping(1); PopScript; +0x3E8C 1 and another
    pet in the basket -> ResetStack(0, 5), the end.  +0x4A80 (petted) -> EyesNormal, LookAtUser.
    The action's end: +0x4B78++; a partner (+0x4904) -> NewState(0x2A); +0x4B78 > 2 and crand(100)
    < 25 [draw, only then] and +0x3E88 != 3 and not (g_ShlGlobals+0x274 == 0 and +0x4D8) ->
    0x2A; else the end, +0x3E88 == 3 or (+0x3E88 != 1 and crand(100) < 5 [draw]) -> 0x29; else
    DoBasketAnimation(0), PopScript."""
    go_end = False
    if enter:
        b.f4B78 = 0
        if b.f3E88 != 1:
            b.f3E88 = 2
        anim = False
        sp = b.vm.start_pose
        if sp == b.map_from_uneutral(0x18) or sp == b.map_from_uneutral(0x19):
            b.reset_stack(2, 5)
            b.supress_next_auto_transition()
            anim = True
            x, y = _bk_point(b, 'in')
            k = b.f3E8C
            if k == 1:
                b.set_draw_point(x, y - 20)
            elif k == 2:
                b.set_draw_point(x - 20, y - 20)
            elif k == 3:
                b.set_draw_point(x + 20, y - 20)
        b.do_basket_animation(anim)
    if exit_:
        b.f4A80 = 0
        b.do_basket_clipping(False)
        return
    b.do_basket_clipping(True)
    popped, r = b.pop_script()
    if popped:
        return
    if b.f3E8C == 1 and b.get_other_pet_in_basket(b.f4B20) is not None:
        b.reset_stack(0, 5)
        go_end = True
    if b.f4A80:
        b.eyes_normal()
        b.look_at_user()
    if not (r & 1):
        return
    b.f4B78 += 1
    if b.f4904 != -1:
        b.new_state(ST_JUMP_OUT_OF_BASKET)
        return
    shl = b.shl
    if b.f4B78 > 2 and crand(b.rng, 100) < 25 and b.f3E88 != 3 \
            and not (getattr(shl, 'f274', 0) == 0 and getattr(shl, 'f4D8', 0)):
        b.new_state(ST_JUMP_OUT_OF_BASKET)
        return
    if go_end or b.f3E88 == 3 or (b.f3E88 != 1 and crand(b.rng, 100) < 5):
        b.new_state(ST_END_PEEK_FROM_BASKET)
        return
    b.do_basket_animation(False)
    b.pop_script()


def state_end_peek_from_basket(b, enter, exit_):
    """StateEndPeekFromBasket::Execute 0x004942B0 (state 0x29: ducked into the basket).  Enter:
    crand(100) [draw]; +0x4B78 = 0, +0x4B7C = (the draw < 25); +0x3E88 1 -> PushUAction(0x120); 2
    -> 0x120 twice; 3 -> 0x121, 0x120.  Exit: LookForward, DoBasketClipping(0).  Tick: the other
    pet in the basket at its centre (+0x3E8C 1): this one at the centre too -> +0x3E8C =
    PickFrom2(2, 3) [draw]; else +0x4B7C = 1 and done.  DoBasketClipping(1); PopScript; the
    action's end only: the other pet there and this one at the centre -> +0x3E88 = 2, +0x3E8C =
    (its +0x3E8C != 3) + 2.  +0x4B7C -> NewState(0x28); else +0x4B78 == 0 -> the basket's
    SetUsed(this); +0x4B78++; > 9 -> crand(100) < 50 [draw] ? +0x4B7C = 1 : +0x4B78 = 0;
    +0x4B7C -> NewState(0x28)."""
    if enter:
        d = crand(b.rng, 100)
        b.f4B78 = 0
        b.f4B7C = int(d < 25)
        t = b.f3E88
        if t == 1:
            b.push_uaction(0x120)
        elif t == 2:
            b.push_uaction(0x120)
            b.push_uaction(0x120)
        elif t == 3:
            b.push_uaction(0x121)
            b.push_uaction(0x120)
    if exit_:
        b.look_forward()
        b.do_basket_clipping(False)
        return
    o = b.get_other_pet_in_basket(b.f4B20)
    ob = _brain(o) if o is not None else None
    if ob is not None and getattr(ob, 'f3E8C', 0) == 1:
        if b.f3E8C == 1:
            b.f3E8C = LM.pick_from2(b, 2, 3)
        else:
            b.f4B7C = 1
            return
    b.do_basket_clipping(True)
    popped, r = b.pop_script()
    if popped or not (r & 1):
        return
    if o is not None and b.f3E8C == 1:
        b.f3E88 = 2
        b.f3E8C = int(getattr(ob, 'f3E8C', 0) != 3) + 2
    if b.f4B7C:
        b.new_state(ST_PEEK_FROM_BASKET)
        return
    if b.f4B78 == 0:
        b.set_used(b.f4B20)
    b.f4B78 += 1
    if b.f4B78 > 9:
        if crand(b.rng, 100) < 50:
            b.f4B7C = 1
        else:
            b.f4B78 = 0
    if b.f4B7C:
        b.new_state(ST_PEEK_FROM_BASKET)


def state_jump_out_of_basket(b, enter, exit_):
    """StateJumpOutOfBasket::Execute 0x00494570 (state 0x2A).  Enter: DoBasketClipping(1), +0x4B7C
    = 0, ResetStack(1, 5), PushUAction(+0x3E88 1 ? 0x124 : 0x126 (2-3)); done (no tick).  Exit:
    +0x4A80 = 0, DoBasketClipping(0), +0x3B8C = NULL, +0x3B90 = -1.  Tick: +0x4B7C clear ->
    DoBasketClipping(1); PopScript; cue 0: Oberon::MoveAlpoToHere(this, -1) (back in the area),
    +0x4B7C = 1, DoBasketClipping(0), +0x3B8C = +0x4B20 (the z-fix on the basket), +0x3B90 = 3
    (-1 without one).  The action's end: SetPlanStepStatus(3)."""
    if enter:
        b.do_basket_clipping(True)
        b.f4B7C = 0
        b.reset_stack(1, 5)
        t = b.f3E88
        if t == 1:
            b.push_uaction(0x124)
        elif 1 < t <= 3:
            b.push_uaction(0x126)
        return
    if exit_:
        b.f4A80 = 0
        b.do_basket_clipping(False)
        b.f3B8C = None
        b.f3B90 = -1
        return
    if not b.f4B7C:
        b.do_basket_clipping(True)
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        b.move_alpo_to_here()
        b.pet.run.number_sprites()
        b.f4B7C = 1
        b.do_basket_clipping(False)
        b.f3B8C = b.f4B20
        b.f3B90 = 3 if b.f4B20 is not None else -1
    if r & 1:
        b.set_plan_step_status(3)


def state_dropped_in_basket(b, enter, exit_):
    """StateDroppedInBasket::Execute 0x004934E0 (state 0x11; pethand StateDropped's basket).  Enter:
    +0x4B7C = +0x4B78 = 0, DetachSprites(10, 0x29A), SetFudgerNow(0x1E0, 0), LookForward, +0x3E88 =
    GetInitialBasketPeekType(+0x4B20) [its draws again], the basket's MoveAlpoInside(this, the
    cursor).  1: +0x3E8C = 1, +0x3CCC = GetCenterLipPoint, SetFudgerNow(0x20C8, 100), ball 0x1B,
    UAction 0x123.  2-3: +0x3E8C = the other pet in the basket ? (its +0x3E8C == 2) + 2 : 1;
    SetDrawPoint(the basket's location x, y - 20); +0x3CCC = GetInBasketPoint, ball 0xF, UAction
    0x122.  Else done.  PushScriptElements(AlignBallToPtSetup ball +0x3CCC, END), PushUAction;
    +0x3E88 != 1 -> PushUAction(0x120).  Exit: DoBasketClipping(0).  Tick: +0x3E88 != 1 and
    +0x4B78 <= 1 -> SetDrawPoint(the basket's x, this pet's y); +0x4B78++; DoBasketClipping(1);
    PopScript; cue 7: the basket's SetGrabbing(NULL, this), +0x4B7C = 1.  +0x4B7C and +0x3E88 != 1
    -> ball 0xF held on GetInBasketPoint.  The action's end: GoalManager +0x20 = 1; the active
    goal 0x2E at priority 100 -> DeleteGoal(0, true); AddGoal(InBasket 0x2E, 100, the basket)."""
    if enter:
        b.f4B7C = 0
        b.f4B78 = 0
        b.detach_sprites(10, DETACH_ALL)
        b.ev('fudger.setNow', 0x1E0, 0)
        b.look_forward()
        b.f3E88 = b.get_initial_basket_peek_type(b.f4B20)
        _move_inside(b, CURSOR)
        t = b.f3E88
        if t == 1:
            b.f3E8C = 1
            b.f3CCC = _bk_point(b, 'lip')
            b.ev('fudger.setNow', 0x20C8, 100)
            ball = b.map_from_uball(0x1B)
            ua = 0x123
        elif 1 < t <= 3:
            o = b.get_other_pet_in_basket(b.f4B20)
            ob = _brain(o) if o is not None else None
            b.f3E8C = (int(getattr(ob, 'f3E8C', 0) == 2) + 2) if o is not None else 1
            lx, ly = b.get_sprite_location1(b.f4B20)
            b.set_draw_point(lx, ly - 20)
            b.f3CCC = _bk_point(b, 'in')
            ball = b.map_from_uball(0xF)
            ua = 0x122
        else:
            return
        b.vm.push_script_elements(V_ALIGN_BALL_TO_PT_SETUP, ball, b.f3CCC[0], b.f3CCC[1], END)
        b.push_uaction(ua)
        if b.f3E88 != 1:
            b.push_uaction(0x120)
    if exit_:
        b.do_basket_clipping(False)
        return
    if b.f3E88 != 1 and b.f4B78 <= 1:
        bx = b.get_sprite_location1(b.f4B20)[0]
        b.set_draw_point(bx, b.get_sprite_location1(b.sprite)[1])
    b.f4B78 += 1
    b.do_basket_clipping(True)
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(7):
        _set_grabbing(b, b.f4B20, None, b.sprite)
        b.f4B7C = 1
    if b.f4B7C and b.f3E88 != 1:
        _set_rect_to(b, _bk_point(b, 'in'), b.map_from_uball(0xF))
    if r & 1:
        gm = b.gm
        gm.processing = True
        g = gm.active_goal_token()
        if g.goal == GOAL_IN_BASKET and g.priority == 100:
            gm.delete_goal(0, True)
        gm.add_goal(GM.GoalToken(GOAL_IN_BASKET, 100, b.f4B20, EMPTY, 0, -1, -1))


STATES = {ST_DROPPED_IN_BASKET: state_dropped_in_basket,
          ST_JUMP_INTO_BASKET: state_jump_into_basket,
          ST_PEEK_FROM_BASKET: state_peek_from_basket,
          ST_END_PEEK_FROM_BASKET: state_end_peek_from_basket,
          ST_JUMP_OUT_OF_BASKET: state_jump_out_of_basket}
OVERRIDES = ('get_initial_basket_peek_type', 'host_alpo', 'host_is_area')


def merge_into(PB):
    for k, v in vars(BasketMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
