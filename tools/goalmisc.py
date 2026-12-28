#!/usr/bin/env python3
"""The next goals a lone pet in the playscenes reaches (docs/reverse-engineering/notes/goalmisc.md): 92 SnubSprite, 73
PropUsed, 62 Naughty and 8 BringToyInShame (the follow-up goal PlanEmotional 1.0 writes for UAction
0x1F4), 9 BurySprite and 23 DigUpSprite (dogs), with the plans they push.  Transcribed from the
disassembly of `Petz 4.exe`:

  goals   0x5C GoalSnubSprite::Execute 0x004EA660, 0x49 GoalPropUsed::Execute 0x004E4910,
          0x3E GoalNaughty::Execute 0x004E1CC0, 8 GoalBringToyInShame::Execute 0x004D5740,
          9 GoalBurySprite::Execute 0x004D5ED0, 0x17 GoalDigUpSprite::Execute 0x004D9C90
  plans   0x3A PlanNaughtyMetascript::Execute 0x0050E2A0, 0x3B PlanNaughtyMakeAMess::Execute
          0x0050DD10 (byte table 0x0050E214, dword table 0x0050E1D4), 7
          PlanBringToyInShame::Execute 0x004F1F00 (byte table 0x004F2094, dword table 0x004F2080),
          0x16 PlanDig::Execute 0x004F5A50 (byte table 0x004F6308, dword table 0x004F62B8)
          (SnubSprite pushes goalsolo's 0x57 PlanSnubSprite, PropUsed locomote's 0x23
          PlanGoToSprite, BringToyInShame and BurySprite also goalexec's 0x41 PlanPickUpSprite,
          BurySprite goalexec's 0x54 SnagHangFromSprite and 0x61 SwatSprite)
  states  none of their own: StateMetascript (petbrain; its cues 8 / 9 / 10 / 11 are real now,
          see `sprite_play_foley_sound` and tools/digsprites.py), the walk (locomote),
          StateBounceDock / StateSwatting / StatePickUpSprite / StateDropSprite /
          StateBounceToRotation (goalexec)
  pet     a sprite's PlayFoleySound (vslot 0x2AC) as StateMetascript's cues 8 / 9 call it;
          CharacterSprite::GetHoleToBuryInto 0x00530E30 (vslot 0x3F4) and GetHoleToDigUp
          0x00531040 (vslot 0x3F8, replacing goalfilters' stand-in)
  sprites Sprite_Hole / Sprite_Dirt and the area's MakeHoleHere / MakeDirtHere: tools/digsprites.py

Not here: 0x6C WrestlePet (two pets).

Same conventions as tools/goalexec.py / goalsolo.py / goalledge.py / goalevent.py (their helpers
reused, never redefined): plans `plan_x(b, pt)`, goals `goal_x_execute(b, g)`; registries STATES,
PLANS, GOAL_EXECUTES; GoalMiscMixin holds the PetSprite members Brain lacks.  merge_into(petbrain)
first runs goalevent.merge_into (unless done).  Every rand() draw is made in the original's order.

Self-test: `python tools/goalmisc.py [variant ...] [seed ...]`.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalevent as GV  # noqa: E402
import spritesearch as SS  # noqa: E402
import digsprites as DS  # noqa: E402
from toybeh import _foley as FOL  # noqa: E402
from goalexec import crand, cdiv, EMPTY, _plan_tail, _reward_and_succeed, _status_3_4_done, _goal_restart, pick_from4  # noqa: E402
from goalexec import norm_angle, _pt_in  # noqa: E402

# PetPlanName
PLAN_BRING_TOY_IN_SHAME = 7
PLAN_DIG = 0x16
PLAN_GO_TO_SPRITE = 0x23            # locomote.plan_go_to_sprite
PLAN_NAUGHTY_METASCRIPT = 0x3A
PLAN_NAUGHTY_MAKE_A_MESS = 0x3B
PLAN_PICK_UP_SPRITE = 0x41          # goalexec.plan_pick_up_sprite
PLAN_SNAG_HANG_FROM_SPRITE = 0x54   # goalexec
PLAN_SWAT_SPRITE = 0x61             # goalexec
PLAN_SNUB_SPRITE = 0x57             # goalsolo.plan_snub_sprite
# PetGoalName
GOAL_BRING_TOY_IN_SHAME = 8
GOAL_BURY_SPRITE = 9
GOAL_DIG_UP_SPRITE = 0x17
GOAL_NAUGHTY = 0x3E
GOAL_PROP_USED = 0x49
GOAL_SNUB_SPRITE = 0x5C
# UActions
UA_NAUGHTY = (0x23F, 0x240, 0x241, 0x242)   # GoalNaughty's PickFrom4
UA_SHAME = 0x1F4                    # PlanBringToyInShame 2.0
UA_SHAME_DROP = 0x4E                # PlanBringToyInShame 1.0: DropSprite2(0x4E, NULL)
UA_DIG = 0x112                      # PlanDig 3.0
UA_FILL = 0x113                     # PlanDig 8.0
UA_DROP_IN_HOLE = 0x114             # PlanDig 4.0, a28 1
UA_DIG_OUT = 0x115                  # PlanDig 4.0, a28 0: PickUpSprite4

DETACH_ALL = 0x29A


class GoalMiscMixin:
    """PetSprite / AlpoSprite members the goals here need that petbrain.Brain lacks."""

    def sprite_play_foley_sound(self, sp, kind, flavor):
        """sp->PlayFoleySound(kind, flavor) (vslot 0x2AC), which may draw rand(): a pet's
        (0x0054C2B0) and a mouse's (0x00547540) are empty (`ret 8`); a toy's or a prop's own override is
        its behaviour's `foley` (a toy on the case's shelf: its behaviour is in another run); every
        other sprite's (the cursor, g_EmptySprite, the pet's point sprites, the other props) is AlpoSprite's
        0x00522EC0, with the adj values the ctor leaves (-1: the last flavor group)."""
        run = self.pet.run
        if SS.is_pet(sp) or SS.is_mouse(sp):
            return
        if isinstance(sp, dict):
            beh = run.beh.get(sp.get('id'))
            if beh is None and run.session is not None:
                import caseshelf as CS
                r = CS.owner_run(run.session, sp)
                beh = r.beh.get(sp.get('id')) if r is not None else None
            if hasattr(beh, 'foley'):
                beh.foley(run, sp, kind, flavor)
                return
            s = {'id': sp.get('id'), 'rect': sp.get('rect') or [0, 0, 0, 0], 'vars': {'adj': [SS.get_adj(sp, i) for i in range(8)]}}
        else:
            x, y = (run.cursor or (0, 0)) if sp == SS.CURSOR else (0, 0)
            s = {'id': 'pt:' + sp.name if hasattr(sp, 'place') else 'cursor' if sp == SS.CURSOR else 'empty',
                 'rect': list(sp.rect) if hasattr(sp, 'place') else [x, y, x, y], 'vars': {'adj': [-1] * 8}}
        FOL.play_foley_sound(run, s, kind, flavor)

    def get_hole_to_bury_into(self):
        """CharacterSprite::GetHoleToBuryInto 0x00530E30 (vslot 0x3F4): Area_CollectHosts(g_Area,
        AdjMatch(adj 2 == 0x10), 0, 0) (the area's own sprites: the holes); the first with adj 8
        > 0 (dug, not filled up); none and at least 2 holes -> one picked with (rand() >> 2) %
        count (the only draw); else NULL."""
        lst = self.area_collect_hosts(_hole_match(), 0, 0)
        for h in lst:
            if h is not None and self.get_adj_value_of(h, 8) > 0:
                return h
        if len(lst) >= 2:
            return lst[crand(self.rng, len(lst))]
        return None

    def get_hole_to_dig_up(self):
        """CharacterSprite::GetHoleToDigUp 0x00531040 (vslot 0x3F8): the same Area_CollectHosts;
        the first hole whose Host::GetHostSize(Match()) 0x0053D960 is not 0 (something is buried
        in it), else NULL.  No draws."""
        run = self.pet.run
        for h in self.area_collect_hosts(_hole_match(), 0, 0):
            host = SS.host_of(h, run)
            if host is not None and SS.Match(SS.M_ALL).count_match([c for c in host.children if c is not None]):
                return h
        return None


def _hole_match():
    """AdjMatch(adj 2 == 0x10) (0x00530EC5..0x00530EF3: EAdj 2, ETest 0, 0x10)."""
    m = SS.AdjMatch(SS.M_ALL)
    m.append(2, SS.T_EQ, 0x10)
    return m


# --------------------------------------------------------------------------------------------
# Plans

def plan_naughty_metascript(b, pt):
    """PlanNaughtyMetascript::Execute 0x0050E2A0 (plan 0x3A; a28 the UAction).  Status 0: status
    1; a28 0x23F / 0x240 -> SetupGoToStep(4) (vslot 0x68) and return; 0x241 / 0x242 ->
    DetachSprites(-1, 0x29A) (vslot 0x3A4), then the turn window (0x241: 0x1E..0x32, 0x242:
    -0x20..0x20): +0x50 = GetSpriteRotation1(self) (vslot 0x378); below -> +0x50 = low; inside ->
    SetupGoToStep(4) and return; above -> +0x50 = high; any other a28 -> PlanFailure (vslot 0x58)
    and return.  Steps (+0x38): 0 (0.0) LookAtUser (vslot 0x3B4), BounceToRotation1(+0x50)
    (vslot 0x648); 4 (1.0) PlayUAction4(a28, 0, sp1, sp2, 1) (vslot 0x6CC); 8 (2.0)
    HandleRewarded(the active goal's sp1, Empty, 1, 0) (vslot 0x8A4) + PlanSuccess (vslot 0x54).
    Tail (plan unchanged): phase 2 -> status 5 + UpdatePlan, phase 3 -> PlanFailure.  No draws."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        a = pt.a28
        if a == 0x23F or a == 0x240:
            gm.setup_go_to_step(pt, 4)
            return
        if a == 0x241 or a == 0x242:
            b.detach_sprites(-1, DETACH_ALL)
            lo, hi = (0x1E, 0x32) if pt.a28 == 0x241 else (-0x20, 0x20)
            r = b.get_sprite_rotation1(b.sprite)
            pt.f50 = r
            if r < lo:
                pt.f50 = lo
            elif r <= hi:
                gm.setup_go_to_step(pt, 4)
                return
            else:
                pt.f50 = hi
        else:
            gm.plan_failure()
            return
    s = pt.step
    if s == 0:
        b.look_at_user()
        b.bounce_to_rotation1(pt.f50)
    elif s == 4:
        b.play_uaction4(pt.a28, 0, pt.sp1, pt.sp2, True)
    elif s == 8:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


def _case_or_null(b):
    """g_Case_ptr 0x00643E2C as a GetAllToys host: the case when the run has one, else NULL (the
    area).  (spritesearch's CASE resolves to the case's own Host.)"""
    return SS.CASE if SS.the_case(b.pet.run) is not None else None


def _mess_target(b, pt):
    """PlanNaughtyMakeAMess's list entry +0x58 of the pet's toy list +0x48E4 (16-byte smart
    pointers, the sprite at +0xC).  PORT: an index past the port's list, or a toy that left the
    run, reads as NULL (the original's smart pointer is NULLed when its sprite is destroyed)."""
    lst = b.toys
    i = pt.f58
    if not 0 <= i < len(lst):
        return None
    sp = lst[i]
    if isinstance(sp, dict) and sp.get('vars', {}).get('delete'):
        return None
    return sp


def plan_naughty_make_a_mess(b, pt):
    """PlanNaughtyMakeAMess::Execute 0x0050DD10 (plan 0x3B; byte table 0x0050E214, dword table
    0x0050E1D4; a28 1 = every toy in the area, 0 = the case's toys).  Status 0: status 1;
    g_ShlGlobals+0x2B (screen saver) -> PlanFailure and return; n_case = GetAllToys(0, g_Case,
    &+0x48E4, 1, 0), n = GetAllToys(0, 0, &+0x48E4, 0, 0) (vslot 0x388: the list is left holding
    every toy); a28 = (n_case < 5 and n - n_case > 10) or g_ShlGlobals+0x274 == 0; a28 == 1 ->
    +0x50 = n, +0x58 = 0.
      0.0  not IsShelfHere0 (vslot 0x354) -> PlanFailure.  a28 == 1: plan sp1 = list[+0x58];
           NULL -> "## WARNING: DESTROYED TOY IN PlanNaughtyMakeAMess" + PlanFailure; else
           SetupGoToStep(0x10).  a28 != 1: +0x50 = GetAllToys(0, g_Case, &+0x48E4, 1, 0);
           <= 0 -> SetupGoToStep(0x48); else +0x58 = 0, plan sp1 = list[0], SetupGoToStep(4).
      1.0  ResetLocomoteVariables0, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp1).
      2.0  goto (+0x4C) = 4; ResetDockingVariables0, BounceDockToSprite2(sp1, -1).  2.3 ->
           SetupGoToStep(4).
      3.0  SwatSprite1(sp1).  3.1 GetDistanceToSprite1(sp1) > +0x3E08 -> SetupGoToStep(4).  3.2
           IsSpriteInShelf1(sp1) -> SetupGoToStep(4).
      4.0  ResetLocomoteVariables0, +0x3D78 = 1, +0x3D60 = +0x3E08 / 2, +0x3D74 = crand(100) <
           20, LocomoteToSprite1(sp1).  4.2 GetSpriteSpeed1(sp1) > 0 -> SetupGoToStep(0x44).
      5.0  goto = 0x10; ResetDockingVariables0, BounceDockToSprite2(sp1, -1).  5.3 ->
           SetupGoToStep(0x10).
      6.0  SwatSprite1(sp1).  6.1 distance > +0x3E08 -> SetupGoToStep(0x10).  6.2 ->
           SetupGoToStep(0x44).  6.3 -> SetupGoToStep(0x10).
      17.0 ++(+0x58) >= +0x50 -> SetupGoToStep(0x48), else SetupGoToStep(0).
      18.0 HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess.
    Tail (plan unchanged): phase 1: h = GetSpriteHoldingSprite1(sp1) (vslot 0x340, called first);
    4 <= step < 0x44 and (h not NULL and not self, or IsSpriteInStrongContainer1(sp1)) ->
    SetupGoToStep(0x44).  Phase 2 -> status 5 + UpdatePlan; phase 3 -> PlanFailure.
    Draws: 4.0's crand(100) (+0x3D74); the walks', StateBounceDock's and StateSwatting's."""
    gm = b.gm
    rng = b.rng
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        shl = getattr(b, 'shl', None)
        if shl is not None and shl.b2B:
            gm.plan_failure()
            return
        n_case = len(b.get_all_toys(_case_or_null(b), False, True, b.toys))
        n = len(b.get_all_toys(None, False, False, b.toys))
        if (n_case < 5 and n - n_case > 10) or b.shl.f274 == 0:
            pt.a28 = 1
        else:
            pt.a28 = 0
        if pt.a28 == 1:
            pt.f50 = n
            pt.f58 = 0
    s = pt.step
    if s == 0:                                                    # 0.0
        if not b.is_shelf_here():
            gm.plan_failure()
            return
        if pt.a28 == 1:
            sp = _mess_target(b, pt)
            if sp is not pt.sp1:
                pt.sp1 = sp
            if pt.sp1 is None:
                b.ev('debugLog', 'WARNING: DESTROYED TOY IN PlanNaughtyMakeAMess')
                gm.plan_failure()
                return
            gm.setup_go_to_step(pt, 0x10)
            return
        pt.f50 = len(b.get_all_toys(_case_or_null(b), False, True, b.toys))
        if pt.f50 <= 0:
            gm.setup_go_to_step(pt, 0x48)
            return
        pt.f58 = 0
        pt.sp1 = b.toys[0]
        gm.setup_go_to_step(pt, 4)
        return
    if s == 4:                                                    # 1.0
        b.reset_locomote_variables0()
        b.f3D60 = cdiv(b.f3E08, 2)
        b.locomote_to_sprite1(pt.p1)
    elif s == 8 or s == 0x14:                                     # 2.0 / 5.0
        pt.goto = 4 if s == 8 else 0x10
        b.reset_docking_variables0()
        b.bounce_dock_to_sprite2(pt.sp1, -1)
    elif s == 0xB:                                                # 2.3
        # a pet that stopped with its rect across the case's edge from the toy's is refused the dock
        # (StateBounceDock 0x00497716) and is there already: it walks to where it stands, docks, is refused
        # .. for ever, unless something else interrupts it [ORIG-BUG OB-270]
        gm.setup_go_to_step(pt, 4)
        return
    elif s == 0xC or s == 0x18:                                   # 3.0 / 6.0
        b.swat_sprite1(pt.sp1)
    elif s == 0xD:                                                # 3.1
        if b.get_distance_to_sprite1(pt.sp1) > b.f3E08:
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 0xE:                                                # 3.2
        if b.is_sprite_in_shelf1(pt.sp1):
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 0x10:                                               # 4.0
        b.reset_locomote_variables0()
        b.f3D78 = 1
        b.f3D60 = cdiv(b.f3E08, 2)
        b.f3D74 = int(crand(rng, 100) < 0x14)
        b.locomote_to_sprite1(pt.p1)
    elif s == 0x12:                                               # 4.2
        if b.get_sprite_speed1(pt.sp1) > 0:
            gm.setup_go_to_step(pt, 0x44)
            return
    elif s == 0x17 or s == 0x1B:                                  # 5.3 / 6.3
        gm.setup_go_to_step(pt, 0x10)
        return
    elif s == 0x19:                                               # 6.1
        if b.get_distance_to_sprite1(pt.sp1) > b.f3E08:
            gm.setup_go_to_step(pt, 0x10)
            return
    elif s == 0x1A:                                               # 6.2
        gm.setup_go_to_step(pt, 0x44)
        return
    elif s == 0x44:                                               # 17.0
        pt.f58 += 1
        if pt.f58 >= pt.f50:
            gm.setup_go_to_step(pt, 0x48)
        else:
            gm.setup_go_to_step(pt, 0)
        return
    elif s == 0x48:                                               # 18.0
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    ph = GM.c_rem(pt.step, 4)
    if ph == 1:
        h = b.get_sprite_holding_sprite1(pt.sp1)
        if 4 <= pt.step < 0x44:
            if (h is not None and h is not b.sprite) or b.is_sprite_in_strong_container1(pt.sp1):
                gm.setup_go_to_step(pt, 0x44)
                return
    _plan_tail(b, pt, before)


def plan_bring_toy_in_shame(b, pt):
    """PlanBringToyInShame::Execute 0x004F1F00 (plan 7; byte table 0x004F2094, dword table
    0x004F2080).  Status 0: status 1.  0.0 ResetLocomoteVariables0, +0x3D60 = +0x3E08, +0x3D74 =
    1, +0x3D84 = 0x16, +0x3DBC = 0x70, LocomoteToSprite1(g_CursorSprite), EyesSad (vslot 0x3C8).
    1.0 goto (+0x4C) = 8, DropSprite2(0x4E, NULL) (vslot 0x664).  2.0 PlayUAction4(0x1F4, 0, sp1,
    sp1, 1).  3.0 HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess.  Tail (plan
    unchanged): phase 1 and IsSpriteInContainer1(sp1) (vslot 0x35C) -> PlanFailure; phase 2 ->
    status 5 + UpdatePlan; phase 3 -> PlanFailure.  No draws of its own."""
    gm = b.gm
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_locomote_variables0()
        b.f3D60 = b.f3E08
        b.f3D74 = 1
        b.f3D84 = 0x16
        b.f3DBC = 0x70
        b.locomote_to_sprite1(b.cursor_sprite)
        b.eyes_sad()
    elif s == 4:
        pt.goto = 8
        b.drop_sprite2(UA_SHAME_DROP, None)
    elif s == 8:
        b.play_uaction4(UA_SHAME, 0, pt.sp1, pt.sp1, True)
    elif s == 0xC:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and b.is_sprite_in_container1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def _case_sprite(b):
    """g_Case_ptr as PlanDig hands it to TargetACornerToAvoidSprite / AmIOverlappingWithSprite1:
    the case when the run has one (the steps reading it run only when IsShelfHere0 holds)."""
    return b.case_sprite() if getattr(b.pet.run, 'case', None) is not None else None


def _dig_case_corner(b):
    """PlanDig 0.0 / 5.0 with the shelf here: ResetLocomoteVariables0 (vslot 0x72C),
    TargetACornerToAvoidSprite(g_Case, &pt) (vslot 0x52C), LocomoteToPoint2(pt) (vslot 0x6A0)."""
    b.reset_locomote_variables0()
    x, y = b.target_a_corner_to_avoid_sprite(_case_sprite(b))
    b.locomote_to_point2(x, y)


def _dig_case_clear(b):
    """PlanDig 0.1 / 5.1: not AmIOverlappingWithSprite1(g_Case) (vslot 0x374) and
    GetSpriteLocation1(self) (vslot 0x31C) inside the screen g_ShlGlobals+0x2AC -> +0x3B80 (smart
    pointer, object +0x3B8C) = g_Case, +0x3B90 = g_Case ? 0 : -1, ResetStack(0, 5) (vslot 0x84);
    -> whether it did (the caller then SetupGoToStep's)."""
    if b.am_i_overlapping_with_sprite1(_case_sprite(b)):
        return False
    x, y = b.get_sprite_location1(b.sprite)
    if not _pt_in(b.screen(), x, y):
        return False
    case = b.g_case_ptr()
    b.f3B8C = case
    b.f3B90 = 0 if case is not None else -1
    b.reset_stack(0, 5)
    return True


def plan_dig(b, pt):
    """PlanDig::Execute 0x004F5A50 (plan 0x16; byte table 0x004F6308, dword table 0x004F62B8;
    sp1 the toy, sp2 (+0x24) the hole; a28 1 = bury sp1 (BurySprite), 0 = dig up (DigUpSprite)).
    Status 0: status 1; no hole: +0x24 = GetHoleToBuryInto (vslot 0x3F4); still none: the area's
    GetAdjRegion(0) (vslot 0x48) empty -> PlanFailure (vslot 0x58); else a rect picked with
    (rand() >> 2) % count, +0x70 = rand2(l, r), +0x74 = rand2(t, b), +0x24 = MakeHoleHere(&+0x70)
    (area vslot 0x84, tools/digsprites.py); NULL (no dirt / grass / sand there) ->
    DetachSprites(5, 0x29A) (vslot 0x3A4) + PlanFailure.
      0.0  not IsShelfHere0 (vslot 0x354) -> SetupGoToStep(4) (vslot 0x68); else walk to the
           corner away from the case (_dig_case_corner).  0.1 _dig_case_clear -> SetupGoToStep(4).
           0.2 PlanFailure.
      1.0  goto (+0x4C) 0; ResetLocomoteVariables0; a28 == 0 -> +0x3D88 = 4, +0x3D75 = 0,
           LookForward (vslot 0x3B0); crand(100); +0x3D6C = 0x20, +0x3D64 = -0x60, +0x3D68 = 0x60,
           +0x3D74 = draw < 25; LocomoteToSprite1(hole) (vslot 0x6A4).  1.2 +0x54 = rand2(-0x40,
           0x40).
      2.0  goto 0; ResetDockingVariables0 (vslot 0x730); fudger +0x20C8 SetFudgerNow(100); +0x3CB8
           = MapFromUBall(0x19) (vslot 0xE8); +0x3C88 = +0x54; BounceDockToSprite2(hole, -1)
           (vslot 0x640); the plan unchanged -> LookAtSprite1(hole) (vslot 0x6AC).  2.3 +0x40
           (ticks / 14 in the step) > 10 -> PlanFailure, else SetupGoToStep(8).
      3.0  goto 0; PlayUAction4(0x112, 0, sp1, hole, 1) (vslot 0x6CC: the dig, cue 10).  3.2 hole
           adj 8 < 100: crand(100) < 10 -> +0x54 = rand2(-0x40, 0x40), SetupGoToStep(8); else
           SetupGoToStep(0xC).
      4.0  goto 0; a28 == 1 -> DropSprite2(0x114, hole) (vslot 0x664: StateDropSprite's cue 3
           puts sp1 into the hole); else sp = MyGet1AlpoByAdj(self, 0, hole, -1) (vslot 0x384:
           whatever the hole holds, one draw when it holds something); NULL -> SetupGoToStep(0x1C);
           else plan sp1 = sp, PickUpSprite4(sp, 0x115, hole, 0) (vslot 0x6BC).  4.2 ->
           SetupGoToStep(0x1C).
      5.0  as 0.0, SetupGoToStep(0x18) without the shelf.  5.1 as 0.1, then SetupGoToStep(0x18)
           (whether or not it did).  5.2 PlanFailure.
      6.0  goto 0x14; ResetLocomoteVariables0; +0x3D6C = 0x20; LocomoteToSprite1(hole).
      7.0  goto 0x14; ResetDockingVariables0; SetFudgerNow(+0x20C8, 100); +0x3CB8 =
           MapFromUBall(0x1A); +0x3C88 = NormalizeAngle(GetSpriteRotation1(self) (vslot 0x378) +
           rand2(-0x40, 0x40)); +0x3C78 = 5; BounceDockToSprite2(hole, -1); unchanged ->
           LookAtSprite1(hole).
      8.0  goto 0x14; PlayUAction4(0x113, 0, sp1, hole, 1) (the fill, cue 11).  8.2 hole adj 8 > 0
           -> SetupGoToStep(0x20).
      9.0  HandleRewarded(the active goal's sp1, Empty, 1, 0) + PlanSuccess.
    Tail (plan unchanged): phase 1, a28 != 0, step < 0x10 and not AmIAttachedToSprite1(sp1)
    (vslot 0x370: dropped the toy on the way) -> PlanFailure; phase 2 -> status 5 + UpdatePlan
    (vslot 0x50); phase 3 -> PlanFailure.
    Beside the case the dock 2.0 can fail: StateBounceDock 0x00497716 refuses while only one of the dog and the hole is
    over the shelf (IsSpriteJuxtaposedWithShelf1), 2.3 tries again until step ticks / 14 > 10, so the dog fidgets
    ~150 frames and gives up [ORIG-BUG OB-351].
    Draws: the hole's rect pick + 2 rand2; 1.0 crand(100); 1.2 rand2; 3.2 crand(100) [+ rand2];
    7.0 rand2; GetHoleToBuryInto's and MyGet1AlpoByAdj's; the states'."""
    gm = b.gm
    rng = b.rng
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
        if pt.sp2 is None:
            pt.sp2 = b.get_hole_to_bury_into()
            if pt.sp2 is None:
                rects = b.get_adj_region(0)
                if not rects:
                    gm.plan_failure()
                    return
                r = rects[crand(rng, len(rects))]
                pt.f70 = GM.rand2(b, r[0], r[2])
                pt.f74 = GM.rand2(b, r[1], r[3])
                hole = DS.make_hole_here(b.pet.run, pt.f70, pt.f74)
                if hole is None:
                    b.detach_sprites(5, DETACH_ALL)
                    gm.plan_failure()
                    return
                pt.sp2 = hole
    s = pt.step
    hole = pt.sp2
    if s == 0 or s == 0x14:                                       # 0.0 / 5.0
        if not b.is_shelf_here():
            gm.setup_go_to_step(pt, 4 if s == 0 else 0x18)
            return
        _dig_case_corner(b)
    elif s == 1:                                                  # 0.1
        if _dig_case_clear(b):
            gm.setup_go_to_step(pt, 4)
            return
    elif s == 0x15:                                               # 5.1
        if _dig_case_clear(b):
            gm.setup_go_to_step(pt, 0x18)
            return
    elif s == 2 or s == 0x16:                                     # 0.2 / 5.2
        gm.plan_failure()
        return
    elif s == 4:                                                  # 1.0
        pt.goto = 0
        b.reset_locomote_variables0()
        if pt.a28 == 0:
            b.f3D88 = 4
            b.f3D75 = 0
            b.look_forward()
        d = crand(rng, 100)
        b.f3D6C = 0x20
        b.f3D64 = -0x60
        b.f3D68 = 0x60
        b.f3D74 = int(d < 0x19)
        b.locomote_to_sprite1(pt.p2)
    elif s == 6:                                                  # 1.2
        pt.f54 = GM.rand2(b, -0x40, 0x40)
    elif s == 8:                                                  # 2.0
        pt.goto = 0
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                      # Fudger::SetFudgerNow 0x00443F50
        b.f3CB8 = b.map_from_uball(0x19)
        b.f3C88 = pt.f54
        b.bounce_dock_to_sprite2(hole, -1)
        if before != pt.plan:
            return
        b.look_at_sprite1(hole)
    elif s == 0xB:                                                # 2.3
        if pt.step_ticks14 > 10:
            gm.plan_failure()
        else:
            gm.setup_go_to_step(pt, 8)
        return
    elif s == 0xC:                                                # 3.0
        pt.goto = 0
        b.play_uaction4(UA_DIG, 0, pt.sp1, hole, True)
    elif s == 0xE:                                                # 3.2
        if b.get_adj_value_of(hole, 8) < 100:
            if crand(rng, 100) < 0xA:
                pt.f54 = GM.rand2(b, -0x40, 0x40)
                gm.setup_go_to_step(pt, 8)
            else:
                gm.setup_go_to_step(pt, 0xC)
            return
    elif s == 0x10:                                               # 4.0
        pt.goto = 0
        if pt.a28 == 1:
            b.drop_sprite2(UA_DROP_IN_HOLE, hole)
        else:
            sp = b.my_get1_alpo_by_adj(False, hole, -1)
            if sp is None:
                gm.setup_go_to_step(pt, 0x1C)
                return
            pt.sp1 = sp
            b.pick_up_sprite4(pt.sp1, UA_DIG_OUT, hole, 0)
    elif s == 0x12:                                               # 4.2
        gm.setup_go_to_step(pt, 0x1C)
        return
    elif s == 0x18:                                               # 6.0
        pt.goto = 0x14
        b.reset_locomote_variables0()
        b.f3D6C = 0x20
        b.locomote_to_sprite1(pt.p2)
    elif s == 0x1C:                                               # 7.0
        pt.goto = 0x14
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)
        b.f3CB8 = b.map_from_uball(0x1A)
        rot = b.get_sprite_rotation1(b.sprite)
        b.f3C88 = norm_angle(rot + GM.rand2(b, -0x40, 0x40))
        b.f3C78 = 5
        b.bounce_dock_to_sprite2(hole, -1)
        if before != pt.plan:
            return
        b.look_at_sprite1(hole)
    elif s == 0x20:                                               # 8.0
        pt.goto = 0x14
        b.play_uaction4(UA_FILL, 0, pt.sp1, hole, True)
    elif s == 0x22:                                               # 8.2
        if b.get_adj_value_of(hole, 8) > 0:
            gm.setup_go_to_step(pt, 0x20)
            return
    elif s == 0x24:                                               # 9.0
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and pt.a28 != 0 and pt.step < 0x10 \
            and not b.am_i_attached_to_sprite1(pt.sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


STATES = {}
PLANS = {PLAN_NAUGHTY_METASCRIPT: plan_naughty_metascript,
         PLAN_NAUGHTY_MAKE_A_MESS: plan_naughty_make_a_mess,
         PLAN_BRING_TOY_IN_SHAME: plan_bring_toy_in_shame,
         PLAN_DIG: plan_dig}


# --------------------------------------------------------------------------------------------
# Goals

def goal_snub_sprite_execute(b, g):
    """GoalSnubSprite::Execute 0x004EA660: +0x139 = 1.  Status 0: +0x138 = 1, plan 0x57
    SnubSprite; goal sp2 not g_EmptySprite -> plan sp1 = goal sp1 = sp2 (the Filter always gives
    sp2 = g_EmptySprite).  Status 3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_SNUB_SPRITE
        if g.sp2 is not EMPTY:
            g.pt.sp1 = g.p2
            g.sp1 = g.sp2
        return
    _status_3_4_done(g)


def goal_prop_used_execute(b, g):
    """GoalPropUsed::Execute 0x004E4910: +0x139 = 1.  Status 0 (no +0x138): plan 0x23 GoToSprite,
    plan sp1 / sp2 = the goal's, a28 = 1, a2c = +0x3E08 / 2.  Status 3 / 4: the ACTIVE goal's
    (GoalManager vslot 0xC) status = 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_GO_TO_SPRITE
        g.pt.sp1 = g.p1
        g.pt.sp2 = g.p2
        g.pt.a28 = 1
        g.pt.a2c = cdiv(b.f3E08, 2)
        return
    if 2 < g.status <= 4:
        b.gm.active_goal_token().status = 5


def goal_naughty_execute(b, g):
    """GoalNaughty::Execute 0x004E1CC0: +0x139 = 1.  Status 0: +0x138 = 1; crand(100) < 80 ->
    plan 0x3A NaughtyMetascript with a28 = PickFrom4(0x23F, 0x240, 0x241, 0x242); else plan 0x3B
    NaughtyMakeAMess.  Status 3 / 4 -> 5.  Draws: crand(100) [+ PickFrom4]."""
    g.f139 = 1
    if g.status == 0:
        g.f138 = 1
        if crand(b.rng, 100) < 0x50:
            g.pt.plan = PLAN_NAUGHTY_METASCRIPT
            g.pt.a28 = pick_from4(b, *UA_NAUGHTY)
        else:
            g.pt.plan = PLAN_NAUGHTY_MAKE_A_MESS
        return
    _status_3_4_done(g)


def goal_bring_toy_in_shame_execute(b, g):
    """GoalBringToyInShame::Execute 0x004D5740: **+0x139 = 0**.  Status 0: +0x138 = 1; sp1 in a
    container (vslot 0x35C) or held by the cursor (vslot 0x334) -> 5; mode +0x3C = 1 when +0x330C
    == sp1 (in the mouth), else 0; mode 0 -> plan 0x41 PickUpSprite, a28 = a2c = 0; mode 1 ->
    plan 7 BringToyInShame.  Status 3: mode 0 -> the active goal's status = 0 + UpdateGoals (picked
    up: carry it), else 5.  Status 4 -> 5.  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        if b.is_sprite_in_container1(g.sp1) or b.is_sprite_being_held_by_cursor1(g.sp1):
            g.status = 5
            return
        g.f3C = 1 if b.vm_sprite_330C() is g.sp1 else 0
        if g.f3C == 0:
            g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        elif g.f3C == 1:
            g.pt.plan = PLAN_BRING_TOY_IN_SHAME
        return
    if g.status == 3:
        if g.f3C != 0:
            g.status = 5
            return
        _goal_restart(b)
        return
    if g.status == 4:
        g.status = 5


def goal_bury_sprite_execute(b, g):
    """GoalBurySprite::Execute 0x004D5ED0: +0x139 = 1 (no +0x138).  Status 0: inC =
    IsSpriteInContainer1(sp1) (vslot 0x35C); dig = sp1's host (+0x3B68 dynamic_cast to AlpoSprite)
    has adj 2 == 0x10 (already in a hole); mode +0x3C = 0 when inC and not dig, else 1 when not in
    the mouth (+0x330C != sp1) and not dig, else 2.  Mode 0 -> plan 0x61 SwatSprite (knock it out
    of its container); 1 -> plan 0x54 SnagHangFromSprite when CanISnagHang (vslot 0x3A0) and
    IsSpriteBeingHeldByCursor1(sp1) (vslot 0x334) and g_ShlGlobals+0x30, else 0x41 PickUpSprite,
    a28 = a2c = 0; 2 -> plan 0x16 Dig, plan sp2 (+0x58) = NULL, a28 = 1.  Status 3: mode >= 2 ->
    5, else the active goal's status = 0 + UpdateGoals (fetched: dig now).  4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        sp1 = g.sp1
        in_c = b.is_sprite_in_container1(sp1)
        host = b.host_alpo_of(sp1) if isinstance(sp1, dict) else None
        dig = host is not None and b.get_adj_value_of(host, 2) == 0x10
        if in_c and not dig:
            g.f3C = 0
        elif b.vm_sprite_330C() is not sp1 and not dig:
            g.f3C = 1
        else:
            g.f3C = 2
        if g.f3C == 0:
            g.pt.plan = PLAN_SWAT_SPRITE
        elif g.f3C == 1:
            if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(sp1) and b.shl_30() != 0:
                g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            else:
                g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        elif g.f3C == 2:
            g.pt.plan = PLAN_DIG
            g.pt.sp2 = GM.NULL                                      # 0x004D5ED0
            g.pt.a28 = 1
        return
    if g.status == 3:
        if g.f3C >= 2:
            g.status = 5
            return
        _goal_restart(b)
        return
    if g.status == 4:
        g.status = 5


def goal_dig_up_sprite_execute(b, g):
    """GoalDigUpSprite::Execute 0x004D9C90: +0x139 = 1.  Status 0: plan 0x16 Dig, a28 = 0 (plan
    sp2 = the goal's sp2, the hole GetHoleToDigUp found).  3 / 4 -> 5.  No draws."""
    g.f139 = 1
    if g.status == 0:
        g.pt.plan = PLAN_DIG
        g.pt.a28 = 0
        return
    _status_3_4_done(g)


GOAL_EXECUTES = {GOAL_SNUB_SPRITE: goal_snub_sprite_execute,
                 GOAL_PROP_USED: goal_prop_used_execute,
                 GOAL_NAUGHTY: goal_naughty_execute,
                 GOAL_BRING_TOY_IN_SHAME: goal_bring_toy_in_shame_execute,
                 GOAL_BURY_SPRITE: goal_bury_sprite_execute,
                 GOAL_DIG_UP_SPRITE: goal_dig_up_sprite_execute}
OVERRIDES = ('get_hole_to_dig_up',)


def merge_into(PB):
    """goalevent.merge_into(PB) unless already done (petbrain merges pethand after goalledge and
    goalevent after pethand: running theirs again would undo pethand's OVERRIDES), then this
    module's mixin (what Brain lacks) and dicts.  Call before any Brain is started."""
    if not all(k in PB.GOAL_EXECUTES for k in GV.GOAL_EXECUTES):
        GV.merge_into(PB)
    for k, v in vars(GoalMiscMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

TOY = 'toy:Blue Dog Brush@600,560'
# name: (goal, sp1, lnz, scene, (a28, a2c, a30), hold sp1 in the mouth first, forced plan, case)
MISC_GOALS = {
    'snub': (GOAL_SNUB_SPRITE, TOY, GE.CALICO, 'Family_Room', (-1, -1, -1), False, None, False),
    'snub-cursor': (GOAL_SNUB_SPRITE, 'cursor', GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, None, False),
    'prop': (GOAL_PROP_USED, TOY, GE.CALICO, 'Family_Room', (-1, -1, -1), False, None, False),
    'prop-dog': (GOAL_PROP_USED, TOY, GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, None, False),
    'naughty': (GOAL_NAUGHTY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), False, None, False),
    'naughty-dog': (GOAL_NAUGHTY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, None, False),
    # every UAction of the metascript (the PickFrom4 forced after the goal's own draws)
    'naughty-241': (GOAL_NAUGHTY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_METASCRIPT, 0x241), False),
    'naughty-242': (GOAL_NAUGHTY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_METASCRIPT, 0x242), False),
    # MakeAMess: without the case it fails at 0.0 (IsShelfHere0); with it the pet swats the case's toys out
    'mess': (GOAL_NAUGHTY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_MAKE_A_MESS, None), False),
    'mess-case': (GOAL_NAUGHTY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_MAKE_A_MESS, None), True),
    'mess-case-dog': (GOAL_NAUGHTY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_MAKE_A_MESS, None), True),
    'mess-case-toys': (GOAL_NAUGHTY, None, GE.CALICO, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_MAKE_A_MESS, None), True),
    'mess-case-toys-dog': (GOAL_NAUGHTY, None, GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, (PLAN_NAUGHTY_MAKE_A_MESS, None), True),
    'shame': (GOAL_BRING_TOY_IN_SHAME, TOY, GE.BULLDOG, 'Family_Room', (-1, -1, -1), False, None, False),
    'shame-held': (GOAL_BRING_TOY_IN_SHAME, TOY, GE.CALICO, 'Family_Room', (-1, -1, -1), True, None, False),
    'shame-held-dog': (GOAL_BRING_TOY_IN_SHAME, TOY, GE.BULLDOG, 'Family_Room', (-1, -1, -1), True, None, False),
    # BurySprite: fetch the toy (PickUpSprite), then PlanDig makes a hole in the bury region (Back
    # Yard: dirt; Beach: sand), digs, drops the toy in and fills it; Family Room: no region 0 ->
    # PlanDig fails at once
    'bury': (GOAL_BURY_SPRITE, 'toy:Stick@560,430', GE.BULLDOG, 'Back_Yard', (-1, -1, -1), False, None, False),
    'bury-held': (GOAL_BURY_SPRITE, 'toy:Stick@560,430', GE.BULLDOG, 'Back_Yard', (-1, -1, -1), True, None, False),
    'bury-beach': (GOAL_BURY_SPRITE, 'toy:Green Flying Disk@560,480', GE.BULLDOG, 'Beach', (-1, -1, -1), False, None, False),
    'bury-room': (GOAL_BURY_SPRITE, TOY, GE.BULLDOG, 'Family_Room', (-1, -1, -1), True, None, False),
    # DigUpSprite on a hole made and filled by a BurySprite run first (MISC_PREP)
    'digup': (GOAL_DIG_UP_SPRITE, None, GE.BULLDOG, 'Back_Yard', (-1, -1, -1), False, None, False),
}
MISC_WITH_CASE_WARM = 300           # the case variants: the pet comes out of the case first


def _prep_shelf_toys(b):
    """Test only (PORT: the port's case shelf is always empty, petcase's LoadToyz): the Blue Dog
    Brush and the White Pillow taken out of the area into the case host's slots 0 and 1, as if the
    user had put them on the shelf: bottom-centred in the slot rects."""
    import hold
    run = b.pet.run
    k = 0
    for t in list(run.area):
        if isinstance(t, dict) and t.get('toy') in ('Blue Dog Brush', 'White Pillow'):
            hold.rem_alpo(run, t)
            run.case.s['vars']['hosted'][k] = t
            t['vars']['s3B78'] = k
            r, s = t['rect'], run.case.slot_rects[k]
            w, h = r[2] - r[0], r[3] - r[1]
            x = GE.cdiv(s[0] + s[2] - w, 2)
            t['rect'] = [x, s[3] - h, x + w, s[3]]
            t['vars'].update({'s3C08': list(t['rect']), 's367C': None, 's3680': [0, 0, 0, 0], 's3C18': 1})
            k += 1
    run.number_sprites()


def _prep_buried(b):
    """Test only: the Stick buried by a BurySprite run (the 'bury' variant: goal added, ticked
    until it ends) -> the goal's sp2 = GetHoleToDigUp."""
    run = b.pet.run
    stick = GE._selftest_sprite(b, 'toy:Stick@560,430')
    b.gm.add_goal(GM.GoalToken(GOAL_BURY_SPRITE, 100, stick, EMPTY))
    for _ in range(3000):
        run.step()
        if b.gm.goals[0].goal != GOAL_BURY_SPRITE:
            break
    return b.get_hole_to_dig_up()


MISC_PREP = {'mess-case-toys': _prep_shelf_toys, 'mess-case-toys-dog': _prep_shelf_toys}
MISC_PREP_SP2 = {'digup': _prep_buried}
# variants that may run out the 2000 ticks (the cat's seeds 6 / 25, the dog's 6 / 7): the dog's dock
# to a shelf toy is refused and 2.3 / 5.3 dock again for ever: the original's own (OB-270,
# emu_tests.py shelfdock); they must reach plan 0x3B
MISC_NO_END = ('mess-case-toys', 'mess-case-toys-dog')
DEFAULT_SEEDS = {'mess-case': (6, 7, 25), 'mess-case-dog': (6, 7, 25), 'mess-case-toys': (6, 7, 25),
                 'mess-case-toys-dog': (6, 7, 25)}
MINE = tuple(GOAL_EXECUTES)


def _trace_draws(rng, log):
    """goalevent._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'pick_from', 'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and os.path.basename(f.f_code.co_filename) == 'goalmisc.py' \
            else None
        log.append((who, v))
        return v
    rng.rand = rand


def force_plan(PB, goal, plan, a28=None):
    """Self-test only: the next Brain's registry gets `goal`'s Execute with its first status-0
    plan choice replaced by `plan` (and a28, when given); the goal's own draws are still made.
    PB.GOAL_EXECUTES is put back by the caller after the Brain is made (make_registry copies it)."""
    orig = PB.GOAL_EXECUTES[goal]
    once = [True]

    def forced(b_, g_):
        st = g_.status
        orig(b_, g_)
        if once[0] and st == 0:
            once[0] = False
            g_.pt.plan = plan
            if a28 is not None:
                g_.pt.a28 = a28
    PB.GOAL_EXECUTES[goal] = forced


def selftest(name, seed=1, ticks=2000, verbose=True):
    """Force the goal and run until it leaves slot 0."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, sp1n, lnz, scene, args, hold, force, case = MISC_GOALS[name]
    if force is not None:
        force_plan(PB, goal, *force)
    run = SA.SceneRun(scene, None, seed, case=case)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = pet.brain
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)
    b.init_goalexec()
    b.know_run_toys()
    for _ in range(MISC_WITH_CASE_WARM if case else 3):
        run.step()
    if sp1n == 'cursor':
        sp1 = b.cursor_sprite
    else:
        sp1 = GE._selftest_sprite(b, sp1n) if sp1n is not None else EMPTY
    if hold and sp1 is not None:
        b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, None, 1, 0)
    if name in MISC_PREP:
        MISC_PREP[name](b)
    sp2 = EMPTY
    if name in MISC_PREP_SP2:
        sp2 = MISC_PREP_SP2[name](b)
        if verbose:
            print('   (prep) hole to dig up: %s %s' % (sp2 and sp2['id'], sp2 and sp2['vars']['hosted']
                                                       and [c['id'] for c in sp2['vars']['hosted']]))
    draws = []
    _trace_draws(b.rng, draws)
    out = {'name': name, 'seed': seed, 'goal': goal, 'plans': [], 'states': [], 'end': None,
           'unported': set()}
    b.gm.add_goal(GM.GoalToken(goal, 100, sp1, sp2, *args))
    g0 = b.gm.goals[0]
    if verbose:
        print('== %s (%s, %s) seed %d: goal %d | slot 0 = goal %d prio %d plan %d' % (
            name, lnz.split('/')[1], scene, seed, goal, g0.goal, g0.priority, g0.pt.plan))
    if g0.goal == goal and g0.pt.plan not in out['plans']:
        out['plans'].append(g0.pt.plan)
    last = None
    nrun = len(run.events)
    for t in range(ticks):
        d0 = len(draws)
        run.step()
        g = b.gm.goals[0]
        raw = [a for (_tk, _id, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        nrun = len(run.events)
        for e in raw:
            if e[1] == 'newState':
                out['states'].append(e[2])
            elif e[1] in ('unported', 'goal.unported', 'plan.unported', 'state.unported'):
                out['unported'].add(tuple(e[1:3]))
        if g.goal == goal and g.pt.plan not in out['plans']:
            out['plans'].append(g.pt.plan)
        key = (g.goal, g.status, g.f3C, g.pt.plan, g.pt.step, b.sm.cur)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            print('  t%-4d goal %3d st %d mode %d plan %3d step %2d.%d state %2d | %s | draws %s' % (
                run.tick, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4),
                GM.c_rem(g.pt.step, 4), b.sm.cur,
                ' '.join(GE._fmt_ev(e) for e in raw if e[1] not in GE.QUIET_EVENTS and e[1] != 'newState'),
                GE._fmt_draws(draws[d0:])))
        last = key
        if g.goal != goal:
            out['end'] = run.tick
            break
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    ok = True
    for name in names or list(MISC_GOALS):
        for seed in seeds or DEFAULT_SEEDS.get(name, (1, 2, 3)):
            r = selftest(name, seed)
            bad = [u for u in r['unported'] if u[0] in ('goal.unported', 'plan.unported', 'state.unported')]
            print('  -> goal %s plans %s states %s, ended %s, own draws %d, unported %s' % (
                r['goal'], r['plans'], ' '.join('%X' % v for v in r['states']), r['end'],
                len(r['own_draws']), sorted(r['unported'])))
            no_end = name in MISC_NO_END and PLAN_NAUGHTY_MAKE_A_MESS in r['plans']
            if (r['end'] is None and not no_end) or bad:
                print('  !! %s seed %d: %s' % (name, seed, 'not ended' if r['end'] is None else bad))
                ok = False
    print('OK' if ok else 'FAIL')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
