"""The goals of the areas inside Petz 4.exe: climbing the Playpen's walls and the Showcase screen saver
(docs/reverse-engineering/brain.md, docs/reverse-engineering/notes/playpen.md; mirror: faithful/goalssv.js).

  goals   0x11 GoalClimbWall 0x004D8CA0 (Area_Playpen: the only area with climbable walls),
          0x5F GoalSSBringProp 0x004EAF80, 0x60 GoalSSIdle 0x004EB150 (the screen saver)
  plans   0x12 PlanClimbWall 0x004F4EA0, 0x5B PlanSSBringProp 0x005077B0, 0x5C PlanSSIdle 0x00507D20
  members JumpToClosestEdgeAndClimb0 0x0048EB00 (vslot 0x68C), PutUtilityAtClosestEdge 0x004C1A40
          (0x514), GetNewSSProp 0x00531490 (0x400), ReturnSSProp 0x00531640 (0x404)
  (the Filters are tools/goalfilters.py's, the states tools/goalpet2.py's and tools/goalledge.py's)

Every rand() draw, in order:
  PlanClimbWall status 0: PickFrom3(2, 1, 5); 0.0: crand(100) < 50 (a gait start); 1.0 the utility
      point's crand(100) (PutUtilityAtClosestEdge / PutUtilityAtJumpOnEdge).
  PlanSSBringProp 0.0 / 9.0: crand(100) < 25, crand(100) < 50 (which pair of edges), crand(100) < 50
      (which one), rand2 along it; 0.1: crand(100) < 30, else GetNewSSProp's; 1.0: rand2 y, rand2 x.
  GetNewSSProp: which toy, the toy's own ctor and InitToy, the Paint Can's colour (crand(14)).
  PlanSSIdle 0.0: rand2 y, rand2 x; 1.0: PickFrom2(0x1F9, 0x1DF).
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.append(HERE)
import goalmanager as GM  # noqa: E402
from goalexec import crand, cdiv, _plan_tail, _reward_and_succeed, _goal_restart  # noqa: E402
from locomote import pick_from2, pick_from3  # noqa: E402

GOAL_CLIMB_WALL = 0x11
GOAL_SS_BRING_PROP = 0x5F
GOAL_SS_IDLE = 0x60
PLAN_CLIMB_WALL = 0x12
PLAN_PICK_UP_SPRITE = 0x41
PLAN_SS_BRING_PROP = 0x5B
PLAN_SS_IDLE = 0x5C
ST_JUMP_ON_EDGE = 0x2B                  # StatePrepareForJump
EV_PLAYED = 0x15
ADJ_CAN, ADJ_BRUSH = 0x14, 0x13         # adj 2 of the Paint Can and the brush


class EngineError(Exception):
    """An ErrorType thrown (0x00584F90) that nothing below the window procedure stops: Oberon.step."""


class SsvMixin:
    def put_utility_at_closest_edge(self):
        """PetSprite::PutUtilityAtClosestEdge 0x004C1A40 (vslot 0x514) -> EdgeName: (x, y) = own
        location; L < x < L + 2 * +0x3E08 and |0x40 - rotation| < 50 -> edge 1, x = L; R - 2 * +0x3E08
        < x < R and |-0x40 - rotation| < 50 -> 2, x = R; else 5.  +0x4AF0 at (x, y - crand(100) -
        0x96)."""
        x, y = self.get_sprite_location1(self.sprite)
        L, _T, R, _B = self.screen()
        edge = 5
        if L < x < L + 2 * self.f3E08 and abs(0x40 - self.get_sprite_rotation1(self.sprite)) < 0x32:
            edge, x = 1, L
        elif R - 2 * self.f3E08 < x < R and abs(-0x40 - self.get_sprite_rotation1(self.sprite)) < 0x32:
            edge, x = 2, R
        self.f4AF0.place(x, y - crand(self.rng, 100) - 0x96)
        return edge

    def jump_to_closest_edge_and_climb0(self):
        """PetSprite::JumpToClosestEdgeAndClimb0 0x0048EB00 (vslot 0x68C)."""
        self.f495C = self.put_utility_at_closest_edge()
        self.f4B98 = 1
        self.reset_stack(0, 5)
        self.new_state(ST_JUMP_ON_EDGE)

    def get_new_ss_prop(self):
        """CharacterSprite::GetNewSSProp 0x00531490 (vslot 0x400) -> the toy, or None: one draw picks an
        installed toy (Clothes too), DLLNew, InitToy(1, 0), +0x39AC |= 0x200; adj 0 not 6 (clothes), adj 2
        == 9, adj 8 == 100 or GetDontBringToScreenSaver (vslot 0x2E0: only Sprite_Spra) -> deleted, None.
        The Paint Can / a brush gets a colour (one draw).  Then into the area, attached at the mouth
        (ball MapFromUBall(3)), SetUsed(this).
        The list has the 35 clothes only hosts wear, too.  They have no "_Away" strip, which InitToyResources
        0x00567C10 loads all the same: FilmstripHeader_Get 0x0043EC40 throws, DoDrawFrame 0x0056F4F7 and 0x00472933 throw
        on, and the window procedure 0x00471C75 posts WM_QUIT: the game is over [ORIG-BUG OB-571]."""
        run = self.pet.run
        toyz = run.session.downloads.toyz
        if not toyz:
            return None
        e = toyz[crand(self.rng, len(toyz))]
        t = run.dll_new(next(q['name'] for q in toyz if q['module'] == e['module'] and not q.get('extra')))   # (always the DLL's first class)
        if e['module'].startswith('Clothes/') and t['away'] is None:
            raise EngineError(e['name'])
        run.init_toy(t, True)
        t['vars']['f39AC_200'] = True
        beh = run.beh[t['id']]
        adj = lambda i: beh.get_adj(t, i)   # noqa: E731
        if adj(0) != 6 or adj(2) == 9 or adj(8) == 100 or getattr(beh, 'DONT_BRING_TO_SCREEN_SAVER', False):
            run.delete_alpo(t)
            return None
        if adj(2) == ADJ_CAN:
            beh.set_color(run, t, crand(self.rng, 14))
        if adj(2) == ADJ_BRUSH:
            beh.set_color(run, t, crand(self.rng, 14))
        run.move_to_area(t)
        self.attach_sprite(t, self.map_from_uball(3))
        beh.set_used(run, t, self.sprite)
        return t

    def return_ss_prop(self):
        """CharacterSprite::ReturnSSProp 0x00531640 (vslot 0x404): what the mouth holds (+0x330C), unless its
        adj 4 is 100, is let go (DetachSprites(-1, 0x29A)) and deleted."""
        sp = self.f330C
        if sp is None or self.get_adj_value_of(sp, 4) == 100:
            return
        self.detach_sprites(-1, 0x29A)
        delete_sprite(self.pet.run, sp)

def outside_playpen(p):
    """GetSpriteDrawRect1(self) and the playpen have nothing in common (0x00507A3A, 0x00507BE9)."""
    l, t, r, b = p.get_sprite_draw_rect1(p.sprite)
    L, T, R, B = p.screen()
    return not (l < R and t < B and r > L and b > T)


def delete_sprite(run, sp):
    """SetShouldIBeDeleted(1) (vslot 0x6C) on a pet, a mouse or a toy."""
    if sp.get('pet') is not None:
        if sp['pet'].brain is not None:
            sp['pet'].brain.set_should_i_be_deleted()
        return
    b = run.beh.get(sp['id'])
    if b is not None and hasattr(b, 'set_should_i_be_deleted'):
        b.set_should_i_be_deleted(run, sp)


# ------------------------------------------------------------------------------------------ goals
def goal_climb_wall_execute(b, g):
    """GoalClimbWall::Execute 0x004D8CA0: +0x139 = 0; status 0 -> plan 0x12 with the goal's a28; 3 -> 5;
    4 -> with a28 == 0 and ++(+0x134) < 4 again from the start, else 5."""
    g.f139 = 0
    if g.status == 0:
        g.pt.a28 = g.a28
        g.pt.plan = PLAN_CLIMB_WALL
    elif g.status == 3:
        g.status = 5
    elif g.status == 4:
        if g.a28 == 0:
            g.f134 += 1
            if g.f134 < 4:
                _goal_restart(b)
                return
        g.status = 5


def goal_ss_bring_prop_execute(b, g):
    """GoalSSBringProp::Execute 0x004EAF80 (a28: a new prop is wanted): +0x139 = 0.  Status 0: a28 == 0 ->
    sp1 = MyGet1AlpoByAdj(this, 0, adj 0 == 6), none -> 5, mode +0x3C = it is in the mouth; a28 -> mode 1.
    Mode 0: plan 0x41 PickUpSprite(0, 0), then again; mode 1: plan 0x5B, a28.  Status 4 -> 5."""
    g.f139 = 0
    if g.status == 0:
        if g.a28 == 0:
            sp = b.my_get1_alpo_by_adj(0, 0, 0, 0, 6, -1)
            g.pt.sp1 = sp
            g.sp1 = sp
            if sp is None:
                g.status = 5
                return
            g.f3C = int(b.f330C is sp)
        else:
            g.f3C = 1
        if g.f3C == 0:
            g.pt.a28 = 0
            g.pt.a2c = 0
            g.pt.plan = PLAN_PICK_UP_SPRITE
        else:
            g.pt.a28 = g.a28
            g.pt.plan = PLAN_SS_BRING_PROP
    elif g.status == 3:
        if g.f3C == 0:
            _goal_restart(b)
        else:
            g.status = 5
    elif g.status == 4:
        g.status = 5


def goal_ss_idle_execute(b, g):
    """GoalSSIdle::Execute 0x004EB150: +0x139 = 0; status 0 -> plan 0x5C; 3, 4 -> 5."""
    g.f139 = 0
    if g.status == 0:
        g.pt.plan = PLAN_SS_IDLE
    elif g.status in (3, 4):
        g.status = 5


# ------------------------------------------------------------------------------------------ plans
def plan_climb_wall(b, pt):
    """PlanClimbWall::Execute 0x004F4EA0.  Status 0: status 1, +0x90..+0x9C = the playpen rect; a28 == 1 ->
    step 1; else +0xBC = PickFrom3(2, 1, 5).  0.0 TryToTargetAnEdge6(+0xBC, 1, none) -> the point and the
    arrival window (none: PlanFailure), LocomoteToPoint2; 1.0 a28 == 1 ? JumpToClosestEdgeAndClimb0 :
    JumpToEdgeAndClimb2(edge, 0); 2.0 reward + success.  Tail: phase 1 the playpen rect has changed ->
    PlanFailure; 2, 3 as ever."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        pt.f90, pt.f94, pt.f98, pt.f9C = b.screen()
        if pt.a28 == 1:
            b.gm.setup_go_to_step(pt, 4)
            return
        pt.fBC = pick_from3(b, 2, 1, 5)
    s = pt.step
    if s == 0:
        edge, p, lo, hi = b.try_to_target_an_edge6(pt.fBC, 1, None)
        pt.fBC = edge
        if edge == 0:
            b.gm.plan_failure()
            return
        b.reset_locomote_variables0()
        b.f3D64 = lo
        b.f3D68 = hi
        b.f3D74 = int(crand(b.rng, 100) < 0x32)
        b.locomote_to_point2(p[0], p[1])
    elif s == 4:
        if pt.a28 == 1:
            b.jump_to_closest_edge_and_climb0()
        else:
            b.jump_to_edge_and_climb2(pt.fBC, 0)
    elif s == 8:
        _reward_and_succeed(b)
        return
    if before == pt.plan and GM.c_rem(pt.step, 4) == 1:
        if (pt.f90, pt.f94, pt.f98, pt.f9C) != tuple(b.screen()):
            b.gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def _walk_out(b):
    """0x00507864: ResetLocomoteVariables0, then to a random point 1000 outside one of the edges."""
    b.reset_locomote_variables0()
    b.f3D74 = int(crand(b.rng, 100) < 0x19)
    L, T, R, B = b.screen()
    if crand(b.rng, 100) < 0x32:
        y = T - 1000 if crand(b.rng, 100) < 0x32 else B + 1000
        x = GM.rand2(b, L, R)
    else:
        x = L - 1000 if crand(b.rng, 100) < 0x32 else R + 1000
        y = GM.rand2(b, T, B)
    b.locomote_to_point2(x, y)


def plan_ss_bring_prop(b, pt):
    """PlanSSBringProp::Execute 0x005077B0.  Status 0: status 1, a28 == 0 (the toy is in the mouth) -> step
    9.  Out for a toy: 0.0 off the screen; 0.1 out of sight: crand(100) < 30 -> home for good
    (shl+0x368 = 20, EnterBackyard), else GetNewSSProp (none: PlanFailure), step 1; 1.0 to the middle
    (+-100); 2.0 (+0x4C = 0xC) DropSprite2(0x4E); 3.0 event 0x15 about it to itself, reward + success.
    Taking it away: 9.0 sp1 not in the mouth or its adj 4 == 100 -> PlanFailure, else off the screen; 9.1
    out of sight -> step 10; 9.2 step 9 again; 10.0 ReturnSSProp, reward + success."""
    before = pt.plan
    gm = b.gm
    if pt.status == 0:
        pt.status = 1
        if pt.a28 == 0:
            gm.setup_go_to_step(pt, 0x24)
            return
    s = pt.step
    if s in (0, 0x24):
        if s == 0x24 and (not b.am_i_attached_to_sprite1(pt.sp1) or pt.sp1 is not None and b.get_adj_value_of(pt.sp1, 4) == 100):
            gm.plan_failure()
            return
        _walk_out(b)
    elif s == 1:
        if outside_playpen(b):
            if crand(b.rng, 100) < 0x1E:
                b.shl.f368 = 0x14
                b.enter_backyard()
                return
            pt.sp1 = b.get_new_ss_prop()
            if pt.sp1 is None:
                gm.plan_failure()
                return
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 4:
        b.reset_locomote_variables0()
        L, T, R, B = b.screen()
        m = cdiv(B - T, 2) + T
        y = GM.rand2(b, m - 100, m + 100)
        m = cdiv(R - L, 2) + L
        x = GM.rand2(b, m - 100, m + 100)
        b.locomote_to_point2(x, y)
    elif s == 8:
        pt.goto = 0xC
        b.drop_sprite2(0x4E, None)
    elif s == 0xC:
        b.push_event(EV_PLAYED, pt.sp1, GM.EMPTY_SPRITE)
        _reward_and_succeed(b)
        return
    elif s == 0x25:
        if outside_playpen(b):
            gm.setup_go_to_step(pt, 0x28)
            return
    elif s == 0x26:
        gm.setup_go_to_step(pt, 0x24)
        return
    elif s == 0x28:
        b.return_ss_prop()
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def plan_ss_idle(b, pt):
    """PlanSSIdle::Execute 0x00507D20: 0.0 runs (+0x3D76) to within 200 / 100 of the middle; 0.1
    LookAtUser; 1.0 PlayUAction4(PickFrom2(0x1F9, 0x1DF)); 2.0 reward + success."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D76 = 1
        L, T, R, B = b.screen()
        y = GM.rand2(b, -100, 100) + cdiv(B - T, 2) + T
        x = GM.rand2(b, -200, 200) + cdiv(R - L, 2) + L
        b.locomote_to_point2(x, y)
    elif s == 1:
        b.look_at_user()
    elif s == 4:
        b.play_uaction4(pick_from2(b, 0x1F9, 0x1DF), 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


PLANS = {PLAN_CLIMB_WALL: plan_climb_wall, PLAN_SS_BRING_PROP: plan_ss_bring_prop, PLAN_SS_IDLE: plan_ss_idle}
GOAL_EXECUTES = {GOAL_CLIMB_WALL: goal_climb_wall_execute, GOAL_SS_BRING_PROP: goal_ss_bring_prop_execute,
                 GOAL_SS_IDLE: goal_ss_idle_execute}


def merge_into(pb):
    for k, v in vars(SsvMixin).items():
        if not k.startswith('__'):
            setattr(pb.Brain, k, v)
    pb.PLANS.update(PLANS)
    pb.GOAL_EXECUTES.update(GOAL_EXECUTES)
