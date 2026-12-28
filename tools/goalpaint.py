#!/usr/bin/env python3
"""A painted pet (the Paint Can's brush: tools/toybeh/_sprite_pcan.py): the event, the goal, the
plan and the state, transcribed from the disassembly of `Petz 4.exe` (mirror: faithful/goalpaint.js).

  event   PetSprite::EventPaint 0x0049E9E0 (vslot 0x7B8; petsensors' HandleEvents calls it for
          every event whose sp1 has adj 0x1E >= 0x5A: the can and the brush have 100)
  goal    0x44 GoalPainted: Filter 0x004E2F20 returns 0 (never searched), Execute 0x004E2F30
  plan    0x40 PlanPainted::Execute 0x004FFD00 (jump table 0x004FFE5C, steps 0..8)
  state   0x42 StatePainted (ctor 0x00512D00): Execute 0x00512DC0
  pet     BePaintedBySprite1 0x0048E1F0 (vslot 0x630)

EventPaint(t): t.sp2 is this pet -> nothing.  Id 0xE (painted: Sprite_PBru::Paint / Sprite_PCan::
  Paint push (0xE, the brush or can, its grabber or the cursor)) -> byte +0x4916 = 1; ids 0xE and
  0x14 -> AddGoal(GoalToken(0x44 Painted, 0x63, sp1, sp2, -1, -1, -1)) (GoalManager vslot 0x10).
  +0x4916 is cleared every RunUpdate (tools/petsensors.py) and read by StatePainted.
GoalPainted::Execute: +0x139 = 0.  Status 0: GetIsNewborn (vslot 0x45C) -> status 5; else +0x138 =
  1, plan 0x40.  Status 3 / 4 -> 5.
PlanPainted::Execute: status 0 -> 1.
  0.0: r = GetSpriteRotation1(this) (vslot 0x378); target = r < 0 ? rand2(-0x46, -0x32) :
       rand2(0x32, 0x46) [one draw]; |target - r| < 0x19 -> SetupGoToStep(4) and return; else
       BounceToRotation1(target) (vslot 0x648); the plan changed -> return; LookAtSprite1(plan sp1)
       (vslot 0x6AC); the tail.
  0.3: +0x40 (step ticks / 14) > 10 -> PlanFailure; else SetupGoToStep(0).
  1.0: BePaintedBySprite1(plan sp1); the tail.
  2.0: HandleRewarded(the active goal's sp1, g_EmptySprite, 1, 0) (vslot 0x8A4) + PlanSuccess.
  Others: the tail (phase 2: status 5 + UpdatePlan; phase 3: PlanFailure; plan unchanged only).
BePaintedBySprite1(sp): +0x4B20 (XTSmartPtr +0x4B14) = sp, ResetStack(0, 5) (vslot 0x84),
  NewState(0x42).
StatePainted::Execute(enter, exit): enter -> PushUAction(+0x4916 ? 0x179 : 0x17A) (vslot 0x8B4),
  +0x4B78 = 0.  Exit -> nothing.  Not exiting: +0x4916 (painted again this tick) -> ResetStack(0,
  5), PushUAction(0x179); then PopScript (vslot 0x484): not already popped and result & 1 ->
  ++(+0x4B78) > 2 -> SetPlanStepStatus(3) (GoalManager vslot 0x5C) and return; else
  PushUAction(0x17A).

rand() draws: PlanPainted 0.0's rand2 (none when the bounds are equal: never here); the rest are
the shared helpers' (BounceToRotation1, the actions).  The paint itself (tools/paint.py) draws none.

Self-test: `python tools/goalpaint.py [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalevent as GV  # noqa: E402
from goalexec import _plan_tail, _reward_and_succeed  # noqa: E402

GOAL_PAINTED = 0x44
PLAN_PAINTED = 0x40
ST_PAINTED = 0x42
EV_PAINTED = 0xE
EV_PAINT_OTHER = 0x14
UA_PAINTED_AGAIN = 0x179
UA_PAINTED = 0x17A
PRIO_PAINTED = 0x63


class PaintMixin:
    """PetSprite members of the painted chain."""

    def be_painted_by_sprite1(self, sp):
        """PetSprite::BePaintedBySprite1 0x0048E1F0 (vslot 0x630)."""
        self.f4B20 = sp
        self.reset_stack(0, 5)
        self.new_state(ST_PAINTED)


def event_paint(b, t):
    """PetSprite::EventPaint 0x0049E9E0 (vslot 0x7B8)."""
    if t.sp2 is b.sprite:
        return
    if t.id == EV_PAINTED:
        b.f4916 = 1
    if t.id in (EV_PAINTED, EV_PAINT_OTHER):
        b.gm.add_goal(GM.GoalToken(GOAL_PAINTED, PRIO_PAINTED, t.sp1, t.sp2, -1, -1, -1))


def goal_painted_execute(b, g):
    """GoalPainted::Execute 0x004E2F30."""
    g.f139 = 0
    if g.status == 0:
        if b.get_is_newborn():
            g.status = 5
            return
        g.f138 = 1
        g.pt.plan = PLAN_PAINTED
    elif g.status in (3, 4):
        g.status = 5


def plan_painted(b, pt):
    """PlanPainted::Execute 0x004FFD00 (see the module docstring)."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        r = b.get_sprite_rotation1(b.sprite)
        target = GM.rand2(b, -0x46, -0x32) if r < 0 else GM.rand2(b, 0x32, 0x46)
        if abs(target - r) < 0x19:
            gm.setup_go_to_step(pt, 4)
            return
        b.bounce_to_rotation1(target)
        if before != pt.plan:
            return
        b.look_at_sprite1(pt.sp1)
    elif s == 3:
        if pt.step_ticks14 > 10:
            gm.plan_failure()
            return
        gm.setup_go_to_step(pt, 0)
        return
    elif s == 4:
        b.be_painted_by_sprite1(pt.sp1)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def state_painted(b, enter, exit_):
    """StatePainted::Execute 0x00512DC0 (state 0x42)."""
    if enter:
        b.push_uaction(UA_PAINTED_AGAIN if b.f4916 else UA_PAINTED)
        b.f4B78 = 0
    if exit_:
        return
    if b.f4916:
        b.reset_stack(0, 5)
        b.push_uaction(UA_PAINTED_AGAIN)
    popped, r = b.pop_script()
    if not popped and r & 1:
        b.f4B78 += 1
        if b.f4B78 > 2:
            b.set_plan_step_status(3)
            return
        b.push_uaction(UA_PAINTED)


STATES = {ST_PAINTED: state_painted}
PLANS = {PLAN_PAINTED: plan_painted}
GOAL_EXECUTES = {GOAL_PAINTED: goal_painted_execute}
EVENT_HANDLERS = {'EventPaint': event_paint}
OVERRIDES = ()


def merge_into(PB):
    """goalevent.merge_into(PB) unless already done, then this module's mixin (what Brain lacks),
    dicts and event handler (goalevent's EVENT_HANDLERS)."""
    if not all(k in PB.GOAL_EXECUTES for k in GV.GOAL_EXECUTES):
        GV.merge_into(PB)
    for k, v in vars(PaintMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)
    GV.EVENT_HANDLERS.update(EVENT_HANDLERS)


# --------------------------------------------------------------------------------------------
# self-test

def selftest(seed=1, ticks=1500, verbose=True):
    """A brain Calico in the Family Room and a Paint Can left in the Crib (its brush in it, colour
    3); each tick until a paint lands the brush is put over the pet's rect centre and its Paint
    (vslot 0x2F8) called (the grabbed brush's RunUpdate stand-in); then the run goes on until the
    pet has left the Painted goal.  -> dict."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    import goalexec as GE
    from scenebeh._engine import set_draw_point
    merge_into(PB)
    run = SA.SceneRun('Family_Room', None, seed)
    p = run.add_pet(os.path.join(S.ROOT, 'res', GE.CALICO), [], (430, 600), brain=True)
    b = p.brain
    b.init_goalexec()
    b.know_run_toys()
    can = run.make_toy('Paint Can', None)
    cb = run.beh[can['id']]
    cb.set_color(run, can, 3)
    brush = cb.hosted(can)[0]
    bb = run.beh[brush['id']]
    for _ in range(3):
        run.step()
    out = {'seed': seed, 'painted': None, 'states': [], 'plans': [], 'end': None, 'unported': set()}
    nrun = len(run.events)
    seen = False
    for _t in range(ticks):
        if out['painted'] is None:
            r = p.s['rect']
            set_draw_point(brush, (r[0] + r[2]) // 2 + 18, (r[1] + r[3]) // 2 + 10)
            bb.paint(run, brush)
        run.step()
        for (_tk, _i, what, a) in run.events[nrun:]:
            if what == 'painted' and out['painted'] is None:
                out['painted'] = (run.tick, a)
            if what == 'pet' and a and a[0] == 'brain':
                if a[1] == 'newState':
                    out['states'].append(a[2])
                elif a[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                    out['unported'].add(tuple(a[1:3]))
        nrun = len(run.events)
        g = b.gm.goals[0]
        if g.goal == GOAL_PAINTED and g.pt.plan not in out['plans']:
            out['plans'].append(g.pt.plan)
        busy = g.goal == GOAL_PAINTED
        seen = seen or busy
        if seen and not busy:
            out['end'] = run.tick
            break
    out['groups'] = list(p.drawer.xb.group_color)
    if verbose:
        print('== seed %d: painted %s, plans %s, states %s, ended %s, groups %s' % (
            seed, out['painted'], out['plans'], ' '.join('%X' % v for v in out['states']), out['end'],
            out['groups']))
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()] or [1, 2, 3]
    ok = True
    for seed in seeds:
        r = selftest(seed)
        bad = [u for u in r['unported'] if (u[0] == 'goal.unported' and u[1] in GOAL_EXECUTES)
               or (u[0] == 'plan.unported' and u[1] in PLANS)
               or (u[0] == 'state.unported' and u[1] in STATES)]
        if r['painted'] is None or ST_PAINTED not in r['states'] or r['end'] is None or bad:
            print('  !! seed %d: %s' % (seed, bad or 'not painted / no state 0x42 / not ended'))
            ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
