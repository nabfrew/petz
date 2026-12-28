#!/usr/bin/env python3
"""The tug's other side and the robbed dog's answer (docs/reverse-engineering/notes/carry.md; mirror: faithful/goalcarry.js).
Transcribed from the disassembly of `Petz 4.exe`:

  goals   0x16 GoalDefendToy::Execute 0x004D9750, 0x65 GoalSwitchSprite::Execute 0x004EC5B0
  plans   0x15 PlanDefendToy::Execute 0x004F5920, 0x62 PlanSwitchSprite::Execute 0x005094F0
          (GetNewToy 0x00509960, GetEdgePoint 0x00509A60, the ctor 0x00509470)
  pet     GetOffEdgePoint 0x0051E5A0 (vslot 0x97C)
  pet     TugOfWarWithSprite1 0x0048FED0 (vslot 0x704); TuggeeBecomesTugger 0x00519FC0 (vslot
          0x600), TuggeeDraw 0x0051A030 (0x608) and StateTuggee 0x00518AC0's pet-tugger branches
          are in tools/pethand.py

DefendToy: StateStealToyAttempt (tools/goalrival.py) pushes event 0x2A (sp1 the toy, sp2 the
thief) to the robbed dog; GoalDefendToy::Filter 0x004D9580 (tools/goalfilters.py) gives it
DefendToy (priority 0x63); PlanDefendToy calls TugOfWarWithSprite1(the thief): the robbed dog
becomes the tuggee (state 0x3B) of the thief's StateTugger, and either may end the tug
(StateTuggee's TuggeeBecomesTugger swaps the roles).

SwitchSprite (GoalSwitchSprite::Filter 0x004EC240: a dog that likes a toy less than 40 goes for
it): the goal picks the plan by what sp1 is: in a container -> 0x61 SwatSprite, held by this pet
-> 0x62 SwitchSprite, else 0x54 SnagHangFromSprite when the cursor holds it (and g_ShlGlobals+0x30)
or 0x41 PickUpSprite.  PlanSwitchSprite: the dog carries the toy to the playpen edge it faces, on
off screen, drops it there (deleted unless adj 4 is 100) and comes back with a new Bone or Stick
(XDownload::DLLNew of the .toy), which it drops or not (50 %).

Every rand() draw is made in the original's order and documented where it is made.

Self-test: `python tools/goalcarry.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import petsensors as PS  # noqa: E402
from goalexec import EMPTY, _plan_tail  # noqa: E402

# PetGoalName / PetPlanName / PetState
GOAL_DEFEND_TOY = 0x16
GOAL_SWITCH_SPRITE = 0x65
PLAN_DEFEND_TOY = 0x15
PLAN_PICK_UP_SPRITE = 0x41
PLAN_SNAG_HANG_FROM_SPRITE = 0x54
PLAN_SWAT_SPRITE = 0x61
PLAN_SWITCH_SPRITE = 0x62           # PlanSwitchSprite::Execute 0x005094F0
# PlanSwitchSprite +0x18: the ctor's (rand() >> 2) % 100 >= 50 ? 4 : 0x1D (one draw when
# SBehaviorRegistry::RegisterDefaultPlans 0x004B030B builds the prototype at start-up; Clone copies
# it): 0x1D -> GetNewToy makes a Stick, else a Bone.  tools/oberon.py process_start draws it into the
# session's statics (a run that starts at InitOberon has none: this one).
SWITCH_SPRITE_KIND = 4
ST_TUGGEE = 0x3B                    # StateTuggee 0x00518AC0 (tools/pethand.py)
DETACH_ALL = 0x29A


def _brain(sp):
    return PS.brain_of(sp)


class CarryMixin:
    """PetSprite members of the robbed dog's answer."""

    def tug_of_war_with_sprite1(self, sp):
        """PetSprite::TugOfWarWithSprite1 0x0048FED0 (vslot 0x704)(sp, the tugger): ResetStack(0,
        5) (vslot 0x84); XTSmartPtr +0x4B14 (+0x4B20) = sp; sp not the cursor and sp's +0x330C
        (what it holds) with adj 5 == 100 -> that sprite's vslot 0x2B4 GetFreeBallToAttachTo(1,
        +0x4B20's +0x3CBC, &+0x3CBC, &+0x3CC0) (own ball index and offset); NewState(0x3B
        Tuggee).  No draws.  GetFreeBallToAttachTo: tools/toybeh/_toy_sprite3d.py pet_get_free_ball
        (an event for a sprite without a behaviour)."""
        self.reset_stack(0, 5)
        self.f4B20 = sp
        if self.f4B20 is not self.cursor_sprite:
            p = _brain(sp)
            held = p.vm_sprite_330C() if p is not None else None
            if held is not None and self.get_adj_value_of(held, 5) == 0x64:
                from toybeh._toy_sprite3d import pet_get_free_ball
                if not pet_get_free_ball(self, held, 1, getattr(p, 'f3CBC', -1)):
                    self.ev('unported', 'GetFreeBallToAttachTo', held)
        self.new_state(ST_TUGGEE)


# --------------------------------------------------------------------------------------------
# DefendToy

def goal_defend_toy_execute(b, g):
    """GoalDefendToy::Execute 0x004D9750 (goal 0x16): +0x139 = 1.  Status 0: +0x138 = 1, plan
    0x15.  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_DEFEND_TOY
    elif 2 < g.status <= 4:
        g.status = 5


def plan_defend_toy(b, pt):
    """PlanDefendToy::Execute 0x004F5920 (plan 0x15; sp2 the thief).  Status 0 -> 1.
      0.0  sp2's +0x330C (what it holds) NULL -> SetupGoToStep(4) and return; else
           TugOfWarWithSprite1(sp2) (vslot 0x704).
      1.0  HandleRewarded(GetActiveGoal()->sp1, g_EmptySprite, 1, 0) (vslot 0x8A4), PlanSuccess
           (vslot 0x54), return.
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure.  No draws of
    its own."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        p = _brain(pt.sp2)
        if (p.vm_sprite_330C() if p is not None else None) is None:
            b.gm.setup_go_to_step(pt, 4)
            return
        b.tug_of_war_with_sprite1(pt.sp2)
    elif s == 4:
        GE._reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


# --------------------------------------------------------------------------------------------
# SwitchSprite

def goal_switch_sprite_execute(b, g):
    """GoalSwitchSprite::Execute 0x004EC5B0 (goal 0x65): +0x139 = 1.  Status 0: sp1 in a strong
    container (vslot 0x360) -> the active goal's (GoalManager +0x14) status = 5; else +0x3C = 1 when
    sp1 is in a container (vslot 0x35C), else 3 when sp1 is this pet's +0x330C (what it holds),
    else 2; mode 1 -> plan 0x61 SwatSprite; mode 2 -> plan = IsSpriteBeingHeldByCursor1(sp1)
    (vslot 0x334) and g_ShlGlobals+0x30 ? 0x54 SnagHangFromSprite : 0x41 PickUpSprite, plan a28 =
    a2c = 0; mode 3 -> plan 0x62 SwitchSprite.  Status 3: mode < 3 -> the active goal's status = 0
    and UpdateGoals (GoalManager vslot 0x14: the mode is picked again), else its status = 5.
    Status 4: the active goal's status = 5.  No draws."""
    g.f139 = 1
    gm = b.gm
    st = g.status
    if st == 0:
        if b.is_sprite_in_strong_container1(g.sp1):
            gm.active_goal_token().status = 5
            return
        if b.is_sprite_in_container1(g.sp1):
            g.f3C = 1
        elif b.vm_sprite_330C() is g.sp1:
            g.f3C = 3
        else:
            g.f3C = 2
        if g.f3C == 1:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif g.f3C == 2:
            g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE if (b.is_sprite_being_held_by_cursor1(g.sp1)
                                                       and b.shl_30()) else PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        elif g.f3C == 3:
            g.pt.plan = PLAN_SWITCH_SPRITE
    elif st == 3:
        a = gm.active_goal_token()
        if g.f3C < 3:
            a.status = 0
            gm.update_goals()
            return
        a.status = 5
    elif st == 4:
        gm.active_goal_token().status = 5


def get_off_edge_point(b):
    """PetSprite::GetOffEdgePoint 0x0051E5A0 (vslot 0x97C)(pet, &pt): loc = GetSpriteLocation1;
    pt.y = loc.y; loc.x < L + (R - L) / 2 (C division) -> pt.x = L - 2 * +0x3E08, else R + 2 *
    +0x3E08 (the playpen, g_ShlGlobals+0x2AC..).  No draws."""
    lx, ly = b.get_sprite_location1(b.sprite)
    px0, py0, px1, py1 = b.pet.run.playpen
    if lx < px0 + GM.c_div(px1 - px0, 2):
        return [px0 - 2 * b.f3E08, ly]
    return [px1 + 2 * b.f3E08, ly]


def switch_get_edge_point(b):
    """PlanSwitchSprite::GetEdgePoint 0x00509A60 (plan vslot 0xC) -> the point or None (false).
    q = +0x3E08 / 4 (C); R - L < 3 * +0x3E08 -> false.  loc = GetSpriteLocation1; y = loc.y
    clamped to [T + +0x3E0C, B - +0x3E0C] (the second test reads loc.y, not the clamped value);
    rot = GetSpriteRotation1 (vslot 0x378); left = (L + q, y), right = (R - q, y).
    |MinDiffAngle(rot, 0x40)| < 5 -> left; |MinDiffAngle(rot, -0x40)| < 5 -> right; else fL = fR =
    1000.0; loc.x - (L + q) > 0 -> fL = |MinDiffAngle(rot, 0x40)| / that (float32, fstp);
    (R - q) - loc.x > 0 -> fR = |MinDiffAngle(rot, -0x40)| / that (on the x87 stack, not rounded to
    float); fL < fR -> fL < 0.4 ? left : false; else fR < 0.4 ? right : false.  No draws."""
    import fudger
    import numpy as np
    px0, py0, px1, py1 = b.pet.run.playpen
    q = GM.c_div(b.f3E08, 4)
    if px1 - px0 < 3 * b.f3E08:
        return None
    lx, ly = b.get_sprite_location1(b.sprite)
    left_x, right_x = px0 + q, px1 - q
    rot = b.get_sprite_rotation1(b.sprite)
    y = ly
    if ly < py0 + b.f3E0C:
        y = py0 + b.f3E0C
    if ly > py1 - b.f3E0C:
        y = py1 - b.f3E0C
    if abs(fudger.min_diff_angle(rot, 0x40)) < 5:
        return [left_x, y]
    if abs(fudger.min_diff_angle(rot, -0x40)) < 5:
        return [right_x, y]
    fl = 1000.0
    fr = 1000.0
    dl = lx - left_x
    if dl > 0:
        fl = float(np.float32(abs(fudger.min_diff_angle(rot, 0x40)) / dl))
    dr = right_x - lx
    if dr > 0:
        fr = abs(fudger.min_diff_angle(rot, -0x40)) / dr
    if fl < fr:
        return [left_x, y] if fl < 0.4 else None
    return [right_x, y] if fr < 0.4 else None


def switch_get_new_toy(b):
    """PlanSwitchSprite::GetNewToy 0x00509960 (plan vslot 0x10): DLLNew(2, "\\Resource\\Toyz\\
    <Stick if +0x18 == 0x1D else Bone>.toy", 0) + dynamic_cast<ToySprite>; NULL -> NULL; InitToy(1,
    NULL) (vslot 0x2DC; the toy's own ctor / InitToyExtraCode draws); its adj 8 == 100 -> deleted
    (vslot 0), NULL; else Oberon::MoveAlpoToHere(toy, -1), AttachSprite(toy, MapFromUBall(3), 0,
    -1, 0, 1, 0) (vslot 0x398), toy SetUsed(pet) (vslot 0x278).  -> the toy.  PORT: an adj-8 toy is
    logged and left in the Crib (not freed); neither of the two has it."""
    import hold
    run = b.pet.run
    name = 'Stick' if run.statics.get('PlanSwitchSprite+18', SWITCH_SPRITE_KIND) == 0x1D else 'Bone'
    t = run.dll_new(name)
    run.init_toy(t, True)
    if b.get_adj_value_of(t, 8) == 100:
        b.ev('unported', 'GetNewToy: delete', t)
        return None
    hold.move_alpo_to_here(run, t, -1)
    b.attach_sprite(t, b.map_from_uball(3), 0, -1, 0, 1, 0)
    b.set_used(t)
    return t


def plan_switch_sprite(b, pt):
    """PlanSwitchSprite::Execute 0x005094F0 (plan 0x62; sp1 the toy the dog holds).  Status 0:
    status 1, the playpen (g_ShlGlobals+0x2AC..+0x2B8) kept in +0x90..+0x9C, SetupGoToStep(0x24),
    return.
      9.0  GetEdgePoint(&+0x70) false -> PlanFailure; else ResetLocomoteVariables0, byte +0x3D75 =
           0, LocomoteToPoint2(+0x70).
      9.1 / 10.1 / 13.1  GetSpriteHoldingSprite1(sp1) (vslot 0x340) not this pet -> PlanFailure.
      10.0 PlayDogAction4(0x5C2, 0, sp1, sp2).
      11.0 +0x58 = 0; +0x78 = GetOffEdgePoint; ResetLocomoteVariables0, byte +0x3D75 = 0; (rand()
           >> 2) % 100 < 50 -> +0x3D88 = 7 [one draw]; LocomoteToPoint2(+0x78).
      11.1 its draw rect (vslot 0x28) off the playpen -> +0x58 += 1, and when it was > 0x1C:
           SetupGoToStep(0x30), return; then the 9.1 test.
      12.0 held = +0x330C; DetachSprites(-1, 0x29A) (no draw: a == -1); GetNewToy NULL ->
           SetupGoToStep(0x40), return; else the plan's and the active goal's sp1 = the new toy;
           held and its adj 4 != 100 -> held SetShouldIBeDeleted(1) (vslot 0x6C); then the 9.0
           walk back to +0x70 (no new GetEdgePoint).
      13.0 PlayDogAction4(0x5C2, 0, sp1, sp2), LookAtUser (vslot 0x3B4).
      13.2 (rand() >> 2) % 100 < 50 -> SetupGoToStep(0x3C), return [one draw]; else the tail.
      14.0 DropSprite2(0x4E, 0) (vslot 0x664).
      15.0 HandleRewarded(the active goal's sp1, Empty, 1, 0), PlanSuccess, return.
      16.0 PlanFailure.
    Tail (plan unchanged): phase 1 and the playpen not the one kept -> PlanFailure; phase 2 ->
    status 5 + UpdatePlan; phase 3 -> PlanFailure."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f90, pt.f94, pt.f98, pt.f9C = b.pet.run.playpen
        gm.setup_go_to_step(pt, 0x24)
        return
    s = pt.step

    def walk(p):
        b.reset_locomote_variables0()
        b.f3D75 = 0
        b.locomote_to_point2(p[0], p[1])

    def held_by_me():
        return b.get_sprite_holding_sprite1(pt.sp1) is b.sprite

    if s == 0x24:
        p = switch_get_edge_point(b)
        if p is None:
            gm.plan_failure()
            return
        pt.f70, pt.f74 = p
        walk((pt.f70, pt.f74))
    elif s in (0x25, 0x29, 0x35):
        if not held_by_me():
            gm.plan_failure()
            return
    elif s == 0x28:
        b.play_dog_action4_full(0x5C2, 0, pt.sp1, pt.sp2)
    elif s == 0x2C:
        pt.f58 = 0
        pt.f78, pt.f7C = get_off_edge_point(b)
        b.reset_locomote_variables0()
        b.f3D75 = 0
        if GE.crand(b.rng, 100) < 0x32:
            b.f3D88 = 7
        b.locomote_to_point2(pt.f78, pt.f7C)
    elif s == 0x2D:
        r = b.pet.s['rect']                                 # vslot 0x28 GetDrawRect
        px0, py0, px1, py1 = b.pet.run.playpen
        if not (px0 < r[2] and py0 < r[3] and px1 > r[0] and py1 > r[1]):
            n = pt.f58
            pt.f58 = n + 1
            if n > 0x1C:
                gm.setup_go_to_step(pt, 0x30)
                return
        if not held_by_me():
            gm.plan_failure()
            return
    elif s == 0x30:
        held = b.vm_sprite_330C()
        b.detach_sprites(-1, 0x29A)
        t = switch_get_new_toy(b)
        if t is None:
            gm.setup_go_to_step(pt, 0x40)
            return
        pt.sp1 = t
        gm.active_goal_token().sp1 = t
        if held is not None and b.get_adj_value_of(held, 4) != 100:
            beh = b.pet.run.beh.get(held.get('id')) if isinstance(held, dict) else None
            if beh is not None:
                beh.set_should_i_be_deleted(b.pet.run, held)
            else:
                b.ev('sprite.setShouldIBeDeleted', held, 1)
        walk((pt.f70, pt.f74))
    elif s == 0x34:
        b.play_dog_action4_full(0x5C2, 0, pt.sp1, pt.sp2)
        b.look_at_user()
    elif s == 0x36:
        if GE.crand(b.rng, 100) < 0x32:
            gm.setup_go_to_step(pt, 0x3C)
            return
    elif s == 0x38:
        b.drop_sprite2(0x4E, EMPTY)
    elif s == 0x3C:
        GE._reward_and_succeed(b)
        return
    elif s == 0x40:
        gm.plan_failure()
        return
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 1 and list(b.pet.run.playpen) != [pt.f90, pt.f94, pt.f98, pt.f9C]:
        gm.plan_failure()
        return
    if ph == 2:
        pt.status = 5
        gm.update_plan(pt)
    elif ph == 3:
        gm.plan_failure()


STATES = {}
PLANS = {PLAN_DEFEND_TOY: plan_defend_toy, PLAN_SWITCH_SPRITE: plan_switch_sprite}
GOAL_EXECUTES = {GOAL_DEFEND_TOY: goal_defend_toy_execute, GOAL_SWITCH_SPRITE: goal_switch_sprite_execute}
OVERRIDES = ()


def merge_into(PB):
    """This module's mixin and dicts into petbrain (PB)."""
    for k, v in vars(CarryMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

CARRY_CASES = {
    # tools/goalrival.py 'steal-dogs': the Bulldog steals the Blue Dog Brush the Poodle chews; the
    # Poodle's DefendToy (event 0x2A) -> TugOfWarWithSprite1 -> StateTuggee against StateTugger
    'defend-toy': ('rival', 'steal-dogs'),
    # SwitchSprite forced on a Bulldog for the Blue Dog Brush: mode 2 -> PickUpSprite, then (held)
    # mode 3 -> plan 0x62: to the playpen edge it faces (GetEdgePoint false -> the plan fails at
    # once), off screen, a new Bone in its mouth and back
    'switch-sprite': ('goal', GOAL_SWITCH_SPRITE, 'Dogz/Bulldog/LNZ/BD.lnz', 'Family_Room', 'Blue Dog Brush'),
}
CARRY_SEEDS = {'defend-toy': (2, 3)}   # (seed 1: the steal fails before the tug)


def _goal_selftest(goal, lnz, scene, toyname, seed, verbose, ticks=1500):
    import scene as S
    import sceneanim as SA
    import spritesearch as SS
    run = SA.SceneRun(scene, None, seed)
    p1 = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (430, 600), brain=True)
    b = p1.brain
    b.init_goalexec()
    b.know_run_toys()
    for _ in range(3):
        run.step()
    toy = next(t for t in SS.get_all_toys(b, False, None, [], False, False)
               if isinstance(t, dict) and t.get('toy') == toyname)
    b.gm.add_goal(GM.GoalToken(goal, 100, toy, EMPTY, -1, -1, -1))
    out = {'name': goal, 'seed': seed, 'plans': [], 'modes': [], 'states': [], 'end': None, 'unported': set()}
    nrun = len(run.events)
    seen = False
    last = None
    for _t in range(ticks):
        run.step()
        for (_tk, _i, what, a) in run.events[nrun:]:
            if what == 'pet' and a and a[0] == 'brain':
                if a[1] == 'newState':
                    out['states'].append(a[2])
                elif a[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                    out['unported'].add(tuple(a[1:3]))
        nrun = len(run.events)
        g = b.gm.goals[0]
        if g.goal == goal:
            seen = True
            if not out['plans'] or out['plans'][-1] != g.pt.plan:
                out['plans'].append(g.pt.plan)
                out['modes'].append(g.f3C)
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b.sm.cur)
        if verbose and key != last:
            print('  t%-4d g%3d st%d m%d p%3d %2d.%d | state %02X' % (
                run.tick, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4), GM.c_rem(g.pt.step, 4), b.sm.cur))
        last = key
        if seen and g.goal != goal:
            out['end'] = run.tick
            break
    return out


def selftest(name, seed=1, verbose=True):
    import petbrain as PB
    merge_into(PB)
    spec = CARRY_CASES[name]
    if spec[0] == 'rival':
        import goalrival as GR
        return GR.selftest(spec[1], seed, verbose=verbose)
    if verbose:
        print('== %s seed %d' % (name, seed))
    return _goal_selftest(*spec[1:], seed, verbose)


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(CARRY_CASES):
        for seed in seeds or CARRY_SEEDS.get(name, (1, 2)):
            r = selftest(name, seed)
            bad = sorted(u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
                         or (u[0] == 'plan.unported' and u[1] in PLANS)
                         or u[1] in ('StateTuggee pet tugger', 'TuggeeBecomesTugger', 'TuggeeDraw pet tugger'))
            print('  -> states %s, ended %s, unported %s' % (' '.join('%X' % v for v in r['states']), r['end'],
                                                           sorted(r['unported'])))
            if name == 'defend-toy' and ST_TUGGEE not in r['states']:
                bad.append('no tuggee')
            if name == 'switch-sprite':
                print('     plans %s modes %s' % ([hex(p) for p in r['plans']], r['modes']))
                if r['end'] is None or PLAN_PICK_UP_SPRITE not in r['plans']:
                    bad.append('no PickUpSprite / not ended')
            if bad:
                print('  !! %s seed %d: %s' % (name, seed, bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
