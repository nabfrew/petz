#!/usr/bin/env python3
"""Ledges and the goals that put a pet on one: 5 BeOnLedge, 33 GravityGame and 86 SinkDrink, and the
pet the user drops onto a ledge (state 0x31) (docs/reverse-engineering/notes/goalledge.md).
Transcribed from the disassembly of `Petz 4.exe`:

  ledges  Ledge::Ledge 0x00542FC0 (0x30 bytes), Ledge::SetBounds 0x00543130,
          Ledge::NotifyInterestedSprites 0x005431B0, Area::AddLedge 0x00527530,
          Area::GetLedgeList 0x00527670 (area vslot 0x50), AlpoSprite::SetLedge 0x00521E60
  goals   5 GoalBeOnLedge::Execute 0x004D52B0, 33 GoalGravityGame::Execute 0x004DCA80,
          86 GoalSinkDrink::Execute 0x004E8720 (plan 5; its Filter 0x004E8250 is goalfilters')
  plans   5 PlanBeOnLedge::Execute 0x004F1570 (GravityGame's other plans are goalexec's:
          0x61 SwatSprite, 0x54 SnagHangFromSprite, 0x41 PickUpSprite); 0x50
          PlanSinkDrink::Execute 0x00504FE0 (dead: registered, no goal sets plan 0x50)
  states  43 StatePrepareForJump::Execute 0x004BE8E0, 47 StateJumpToLedge::Execute 0x004BF810,
          48 StateBeOnLedge::Execute 0x004BFBF0 (with SinkDrink's Sink search 0x004BFFD9 and its
          sequence 0x004C0516; the walk to the ledge is locomote's), 49 = 0x31
          StateDroppedOntoLedge::Execute 0x004C1580 (tools/pethand.py's StateDropped enters it)
  pet     BeOnLedge1 0x0048E0B0, JumpToLedge2 0x0048EC80, JumpToSpriteLedge2 0x0048EDE0,
          SitOnSpriteLedge1 0x0048F9D0, SetupForJump 0x004C1930, PutUtilityAtJumpOnEdge
          0x004C1B30, ComputeJumpDownPoint 0x004C12C0, HandleLedgeMoveDuringJump 0x004BFAF0,
          HandleLedgeMoveWhenOnLedge 0x004C1360, HandleLedgeHasMoved 0x0051DD50 (the last three
          are dead code: nothing calls vslot 0x95C and the pets' FixLedgeMove is AlpoSprite's
          `ret 4`)

The Ledge objects (class Ledge): an Area's (+0x650, AddLedge order) come from its DLL's
RealInitArea = extract/scenes/*.json `ledges` ({rect, args: [+0x28, +0x29]}), the run's
`run.ledges` (filtered by `when`).  They are built once per run into run.vars['ledgeObjs'] (the
list tools/pethand.py also builds and reads; either side upgrades the other's objects).  A toy's
+0x367C (toyphys vars['s367C']) is the index into that list.  The carrying case's own Ledge
(+0x3678, Ledge(rect, false, true)) is tools/petcase.py's `case.ledge` rect, wrapped live
(CaseLedge).  Sprite_Stol (Short / Tall Stool, AddInHostExtraCode 0x00581310) adds two more
area ledges at run time (tools/toybeh/_sprite_stol.py; the list and its ids: tools/ledges.py).

Same conventions as tools/goalexec.py and tools/goalsolo.py (whose helpers are reused, never
redefined): states `state_x(b, enter, exit_)`, plans `plan_x(b, pt)`, goals
`goal_x_execute(b, g)`; registries STATES, PLANS, GOAL_EXECUTES; GoalLedgeMixin holds the
PetSprite members Brain lacks (OVERRIDES: get_active_of / get_name_of replace goalfilters'
stand-ins).  merge_into(petbrain) first runs goalsolo.merge_into.  Every rand() draw is made in
the original's order.

Self-test: `python tools/goalledge.py [variant ...] [seed ...]`: the goals of LEDGE_GOALS
(selftest_ledge: forced, run until slot 0 changes) and the drops of DROP_CASES (selftest_drop:
the scripted hand lets go of the pet over a ledge -> 0x31 -> BeOnLedge).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import goalmanager as GM  # noqa: E402
import goalexec as GE  # noqa: E402
import goalsolo as GS  # noqa: E402
from goalexec import crand, cdiv, EMPTY, _plan_tail, _reward_and_succeed  # noqa: E402
from locomote import pick_from2, pick_from3, project_point  # noqa: E402
import spritesearch as SS  # noqa: E402
from ledges import Ledge, run_ledges, ledge_by_id  # noqa: E402,F401

# PetState
ST_PREPARE_FOR_JUMP = 0x2B      # 43
ST_JUMP_TO_EDGE = 0x2C          # 44 (edges 1, 2, 5: not reached from here)
ST_JUMP_TO_LEDGE = 0x2F         # 47
ST_BE_ON_LEDGE = 0x30           # 48
ST_DROPPED_ONTO_LEDGE = 0x31    # 49
# PetPlanName
PLAN_BE_ON_LEDGE = 5
PLAN_PICK_UP_SPRITE = 0x41
PLAN_SINK_DRINK = 0x50          # dead (no goal sets it)
PLAN_SNAG_HANG_FROM_SPRITE = 0x54
PLAN_SWAT_SPRITE = 0x61
# PetGoalName
GOAL_BE_ON_LEDGE = 5
GOAL_GRAVITY_GAME = 0x21
GOAL_SINK_DRINK = 0x56
# EdgeName (TryToTargetAnEdge6 / SetupForJump / PutUtilityAtJumpOnEdge)
EDGE_LEDGE_LEFT = 6
EDGE_LEDGE_RIGHT = 7
# script elements (PushScriptElements, vslot 0x90)
END = GE.END
V_ALIGN_BALL_TO_PT_SETUP = 0x40000004
V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007
V_SET_FUDGER_RATE = GE.V_SET_FUDGER_RATE        # 0x40000039 setFudgerRate(f, #)
V_SET_FUDGER_TARGET = GE.V_SET_FUDGER_TARGET    # 0x4000003A setFudgerTarget(f, #)
# AdjMatch(adj 0 == 5): StateBeOnLedge's "active sprite" search (the Kitchen sink and windows:
# LoadInfo(id, "Sink" / "Window", 5) in their Init, 0x10001A65 / 0x10001345)
ADJ_TYPE = 0
TYPE_ACTIVE_PROP = 5
SINK_NAME = 'Sink'              # str_Sink 0x006280D0 (strcmp with a sprite's +0x369A)


# --------------------------------------------------------------------------------------------
# Ledges

# Ledge, the Area's list, its ids: tools/ledges.py (shared with tools/pethand.py and the stools,
# tools/toybeh/_sprite_stol.py)
class CaseLedge(Ledge):
    """The carrying case's own Ledge (+0x3678): Sprite_Case::InitCase 0x0055C947 / 0x0055CBBE,
    `new Ledge(rect, false, true)` + AlpoSprite::SetLedge 0x00521E60.  Its rect is
    tools/petcase.py's `case.ledge` (read live: petcase rewrites it when the case moves)."""

    def __init__(self, case):
        super().__init__(case.ledge or [0, 0, 0, 0], 0, 1)
        self.case = case

    @property
    def rect(self):
        r = self.case.ledge
        return list(r) if r is not None else [1, 1, 0, 0]          # NULL-ish: empty rect

    @rect.setter
    def rect(self, v):
        pass


def get_ledge_list(run, _unused, all_ledges=False):
    """Area::GetLedgeList 0x00527670 (area vslot 0x50)(pfvector<XTSmartPtr<Ledge>> &, bool, bool all):
    appends every ledge when `all` (0x005276C5: the third argument), else those with +0x29 set; the
    second argument is not read.  No draws."""
    return [L for L in run_ledges(run) if all_ledges or L.f29]


def _empty_rect(r):
    """The `L > R or T > B` test of JumpToSpriteLedge2 / SitOnSpriteLedge1."""
    return r[0] > r[2] or r[1] > r[3]


# --------------------------------------------------------------------------------------------
class GoalLedgeMixin:
    """PetSprite members the ledge goals need that petbrain.Brain (with goalexec's and goalsolo's
    mixins) lacks.  The fields default here (the PetSprite ctor zero-fills them)."""

    f496C = None        # XTSmartPtr<Ledge> +0x4960: the ledge this pet is going to / is on
    f495C = 0           # EdgeName of the jump (JumpToLedge2 / JumpToSpriteLedge2)
    f4BCC = None        # XTSmartPtr<Ledge> +0x4BC0: the ledge StateBeOnLedge entered with
    f367C = None        # AlpoSprite +0x367C: the ledge it stands on (others read it)
    f4B9A = 0           # byte: a narrow ledge (R - L < 0x32)
    f4B9C = 0           # StateBeOnLedge: the facing (+-0x40) the rotation fudger is held at
    f4BA0 = 0           # GravityGame on a ledge: the drop sequence 0..3
    f4BA4 = 0           # SinkDrink on a ledge: its sequence
    f4BBC = None        # XTSmartPtr<AlpoSprite> +0x4BB0: the active sprite looked at
    f3EAC = -1          # EventToken +0x3EA8 type (HandleOnLedge stores one; PORT: never)
    f3EBC = None        # ... its sprite

    # -- ledges --------------------------------------------------------------------------
    def get_ledge_list(self, unused, all_ledges=False):
        """g_CurrentArea vslot 0x50 GetLedgeList (module get_ledge_list)."""
        return get_ledge_list(self.pet.run, unused, all_ledges)

    def own_ledge_of(self, sp):
        """sp+0x3678 (AlpoSprite::SetLedge 0x00521E60): only Sprite_Case sets it, the case's
        Ledge(rect, false, true).  PORT: the run's case -> CaseLedge (one per case); a toy's
        vars['own_ledge'] (as goalexec._own_ledge_of); else None."""
        run = self.pet.run
        case = getattr(run, 'case', None)
        if case is not None and (sp == 'case' or sp is case.s):
            cl = run.vars.get('caseLedge')
            if cl is None or cl.case is not case:
                cl = run.vars['caseLedge'] = CaseLedge(case)
            return cl
        if isinstance(sp, dict):
            return sp.get('vars', {}).get('own_ledge')
        return None

    def ledge_of(self, sp):
        """sp+0x367C: the ledge sp stands on: a pet's f367C (StateBeOnLedge), a toy's toyphys
        vars['s367C'] (the area list index)."""
        if sp is self.sprite:
            return self.f367C
        if isinstance(sp, dict):
            if sp.get('pet') is not None:
                return getattr(getattr(sp['pet'], 'brain', None), 'f367C', None)
            return ledge_by_id(self.pet.run, sp.get('vars', {}).get('s367C'))
        return None

    # -- pet primitives ------------------------------------------------------------------
    def be_on_ledge1(self, ledge):
        """PetSprite::BeOnLedge1 0x0048E0B0 (vslot 0x62C)(XTSmartPtr<Ledge> const &): +0x4B20 =
        NULL, +0x496C = ledge, ResetStack(0, 5), NewState(0x30)."""
        self.f4B20 = None
        self.f496C = ledge
        self.reset_stack(0, 5)
        self.new_state(ST_BE_ON_LEDGE)

    def jump_to_ledge2(self, ledge, edge):
        """PetSprite::JumpToLedge2 0x0048EC80 (vslot 0x694)(ledge, EdgeName): +0x4B20 = NULL,
        +0x496C = ledge, PutUtilityAtJumpOnEdge(+0x496C, edge), +0x495C = edge, +0x4B98 = 0,
        ResetStack(0, 5), NewState(0x2B)."""
        self.f4B20 = None
        self.f496C = ledge
        self.put_utility_at_jump_on_edge(self.f496C, edge)
        self.f495C = edge
        self.f4B98 = 0
        self.reset_stack(0, 5)
        self.new_state(ST_PREPARE_FOR_JUMP)

    def jump_to_sprite_ledge2(self, sp, edge):
        """PetSprite::JumpToSpriteLedge2 0x0048EDE0 (vslot 0x698)(sp, EdgeName): +0x4B20 = sp,
        +0x496C = sp+0x3678; an empty rect (L > R or T > B) -> nothing more; else this pet joins
        the ledge's interested sprites (if absent), PutUtilityAtJumpOnEdge, +0x495C = edge,
        +0x4B98 = 0, ResetStack(0, 5), NewState(0x2B)."""
        self.f4B20 = sp
        self.f496C = self.own_ledge_of(sp)
        if self.f496C is None or _empty_rect(self.f496C.rect):
            return
        self.f496C.add_interested(self.sprite)
        self.put_utility_at_jump_on_edge(self.f496C, edge)
        self.f495C = edge
        self.f4B98 = 0
        self.reset_stack(0, 5)
        self.new_state(ST_PREPARE_FOR_JUMP)

    def sit_on_sprite_ledge1(self, sp):
        """PetSprite::SitOnSpriteLedge1 0x0048F9D0 (vslot 0x6E4)(sp): +0x4B20 = sp, +0x496C =
        sp+0x3678; a non-empty rect -> ResetStack(0, 5), NewState(0x30)."""
        self.f4B20 = sp
        self.f496C = self.own_ledge_of(sp)
        if self.f496C is not None and not _empty_rect(self.f496C.rect):
            self.reset_stack(0, 5)
            self.new_state(ST_BE_ON_LEDGE)

    def put_utility_at_jump_on_edge(self, ledge, edge):
        """PetSprite::PutUtilityAtJumpOnEdge 0x004C1B30 (vslot 0x510)(XTSmartPtr<Ledge> const &,
        EdgeName; table 0x004C1BF4): (x, y) = GetSpriteLocation1(self); 1: x = screen L
        (g_ShlGlobals+0x2AC), 2: x = screen R (+0x2B4), then (1, 2, 5) y += -0x96 - crand(100)
        (one draw); 6: (ledge L + 0x32, ledge T); 7: (ledge R - 0x32, ledge T); 3 / 4 / other:
        unchanged.  +0x4AF0 vslot 0x38 at (x, y)."""
        x, y = self.get_sprite_location1(self.sprite)
        sL, _sT, sR, _sB = self.screen()
        if edge in (1, 2, 5):
            if edge == 1:
                x = sL
            elif edge == 2:
                x = sR
            y += -0x96 - crand(self.rng, 100)
        elif edge == 6:
            r = ledge.rect
            x, y = r[0] + 0x32, r[1]
        elif edge == 7:
            r = ledge.rect
            x, y = r[2] - 0x32, r[1]
        self.f4AF0.place(x, y)

    def setup_for_jump(self, lo, hi, st):
        """PetSprite::SetupForJump 0x004C1930 (vslot 0x50C)(int &lo, int &hi, PetState &st; table
        0x004C1A20) by +0x495C: 1 (0xE, 0x72), +0x3CD4 = 0x40, 0x2C; 2 (-0x72, -0xE), -0x40, 0x2C;
        5 (-0x32, 0x32), 0, 0x2C; 6 (-0x72, -0xE), -0x40, 0x2F; 7 (0xE, 0x72), 0x40, 0x2F; 3 / 4 /
        other: nothing written (the caller's values come back).  -> (lo, hi, st)."""
        e = self.f495C
        t = {1: (0xE, 0x72, 0x40, ST_JUMP_TO_EDGE), 2: (-0x72, -0xE, -0x40, ST_JUMP_TO_EDGE),
             5: (-0x32, 0x32, 0, ST_JUMP_TO_EDGE), 6: (-0x72, -0xE, -0x40, ST_JUMP_TO_LEDGE),
             7: (0xE, 0x72, 0x40, ST_JUMP_TO_LEDGE)}.get(e)
        if t is None:
            return lo, hi, st
        self.f3CD4 = t[2]
        return t[0], t[1], t[3]

    def compute_jump_down_point(self):
        """PetSprite::ComputeJumpDownPoint 0x004C12C0 (vslot 0x500)(XTPoint &) -> (x, y) or None:
        p = own GetBallPoint(MapFromUBall(6)); x = p.x + (GetSpriteRotation1(self) > 0 ? -0x96 :
        0x96); y = p.y + 0x32; h = g_CurrentArea vslot 0x6C GetHorizonAt(&(x, y)); y < h ->
        (x, h + 0x32), else false (the point is left unwritten).  No draws."""
        px, py = self.get_ball_point(self.sprite, self.map_from_uball(6))
        rot = self.get_sprite_rotation1(self.sprite)
        x = px + (-0x96 if rot > 0 else 0x96)
        y = py + 0x32
        h = self.area_horizon_at(x, y)
        if y < h:
            return (x, h + 0x32)
        return None

    def _push_jump_down(self):
        """The inlined jump-down push of StateBeOnLedge (0x004C0984 and four copies):
        ComputeJumpDownPoint(&pt) -> PushScriptElements(alignFudgeBallToPtSetup(0,
        GetSpriteRotation1(self)), alignBallToPtSetup(MapFromUBall(6), pt), END)."""
        pt = self.compute_jump_down_point()
        if pt is not None:
            ball = self.map_from_uball(6)
            rot = self.get_sprite_rotation1(self.sprite)
            self.vm.push_script_elements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, rot,
                                         V_ALIGN_BALL_TO_PT_SETUP, ball, pt[0], pt[1], END)

    def handle_ledge_has_moved(self, ledge):
        """PetSprite::HandleLedgeHasMoved 0x0051DD50 (vslot 0x95C)(Ledge const &): state 0x2F and
        +0x496C's rect == ledge's -> HandleLedgeMoveDuringJump; state 0x30 and the same ->
        HandleLedgeMoveWhenOnLedge.  DEAD: no module calls vslot 0x95C (exe and every DLL
        scanned) and pets keep AlpoSprite::FixLedgeMove."""
        if self.f496C is None:
            return
        same = list(self.f496C.rect) == list(ledge.rect)
        if self.sm.cur == ST_JUMP_TO_LEDGE and same:
            self.handle_ledge_move_during_jump()
        elif self.sm.cur == ST_BE_ON_LEDGE and same:
            self.handle_ledge_move_when_on_ledge()

    def handle_ledge_move_during_jump(self):
        """PetSprite::HandleLedgeMoveDuringJump 0x004BFAF0 (vslot 0x504): not +0x4B7C ->
        MapAndPlayPetSound(0x20), +0x4B7C = 1, ResetStack(0, 5), SetPlanStepStatus(4).  (Dead.)"""
        if not self.f4B7C:
            self.map_and_play_pet_sound(0x20)
            self.f4B7C = 1
            self.reset_stack(0, 5)
            self.set_plan_step_status(4)

    def handle_ledge_move_when_on_ledge(self):
        """PetSprite::HandleLedgeMoveWhenOnLedge 0x004C1360 (vslot 0x508) (dead): not +0x4B7C and
        +0x496C and +0x4BCC: SetDrawPoint (vslot 0x38) at GetSpriteLocation1(self) + (+0x496C L, T)
        - (+0x4BCC L, T), +0x4BCC = +0x496C; not +0x4B99: +0x4B99 = 1, EyesSad (0x3C8),
        MapAndPlayPetSound(0x15), ResetStack(2, 5), SupressNextAutoTransition (0xBC); a dog ->
        PushDogAction(0x5AE); a cat: percentChance(50) -> PushCatAction(0x585), else
        PushCatAction(0x3A7), +0x4B98 = 1, +0x4B7C = 1."""
        if self.f4B7C or self.f496C is None or self.f4BCC is None:
            return
        x, y = self.get_sprite_location1(self.sprite)
        x += self.f496C.rect[0] - self.f4BCC.rect[0]
        y += self.f496C.rect[1] - self.f4BCC.rect[1]
        self.f4BCC = self.f496C
        self.ev('setDrawPoint', x, y)                           # PORT: vslot 0x38 on the pet
        if self.f4B99:
            return
        self.f4B99 = 1
        self.ev('eyes', 'sad')
        self.map_and_play_pet_sound(0x15)
        self.reset_stack(2, 5)
        self.ev('supressNextAutoTransition')
        if self.get_adj_value(1) != 0:
            self.push_dog_action(0x5AE)
            return
        if GM.percent_chance(self, 0x32):
            self.push_cat_action(0x585)
            return
        self.push_cat_action(0x3A7)
        self.f4B98 = 1
        self.f4B7C = 1

    # -- sprites -----------------------------------------------------------------------------
    def get_active_of(self, sp):
        """sp vslot 0x1E8 GetActive: AlpoSprite::GetActive 0x00520860 is `return false`; the
        Kitchen's Sprite_Sink 0x10001900 returns its running byte +0x3C8A (h85A) and Sprite_WinK
        0x10001210 its open byte +0x3C68 (h838): the scene behaviour's get_active
        (tools/scenebeh/Kitchen.py).  PORT: other props' and toys' overrides not modelled (false).
        Replaces goalfilters' stand-in (false)."""
        if isinstance(sp, dict) and sp.get('pet') is None:
            beh = getattr(self.pet.run, 'beh', {}).get(sp.get('id'))
            f = getattr(beh, 'get_active', None)
            if f is not None:
                return bool(f(self.pet.run, sp))
        return False

    def get_name_of(self, sp):
        """The sprite's name string +0x369A (InitAlpoSprite copies LoadInfo's name; strcmp'ed with
        "Sink" 0x006280D0): a prop's vars['name'] (the Kitchen's sink and windows set it,
        tools/scenebeh/Kitchen.py).  PORT: '' for the rest (no reader compares them with anything
        but "Sink"), and for g_EmptySprite / NULL (the original reads the NULL sprite's field).
        Replaces goalfilters' stand-in ('')."""
        if isinstance(sp, dict):
            return sp.get('vars', {}).get('name', '')
        return ''

    # -- misc ------------------------------------------------------------------------------
    def push_event_to_all_petz(self, e, sp1, sp2, sp3):
        """PushEventToAllPetz 0x0054B3B0 (cdecl)(EventName, sp1, sp2, exclude): tools/petsensors.py
        SensorsMixin's (merged into Brain first, so this one is only a fallback)."""
        import petsensors
        petsensors.SensorsMixin.push_event_to_all_petz(self, e, sp1, sp2, sp3)

    def eyes_normal(self):
        """CharacterSprite::EyesNormal 0x005306E0 (vslot 0x3BC) (petfudge 'normal')."""
        self.ev('eyes', 'normal')

    def _now(self):
        """MSVCRT time(NULL).  PORT: the GoalManager's clock (petsensors' time_now)."""
        f = getattr(self, 'time_now', None)
        return f() if f is not None else self.gm.clock()


OVERRIDES = ('get_active_of', 'get_name_of')


# --------------------------------------------------------------------------------------------
# States

def state_prepare_for_jump(b, enter, exit_):
    """StatePrepareForJump::Execute 0x004BE8E0 (state 43): turn to the jump.  Locals lo / hi
    (garbage until SetupForJump writes them; PORT: 0) and st = 0.
    Enter: SetHeadTracking(1, +0x4AF0, 0, 0x9C4, 0); unless +0x4B98: (lo, hi, st) =
    SetupForJump; rot = GetSpriteRotation1(self) outside [lo, hi] and a cat: edge 1 / 7 ->
    PushCatAction(0x142 + (|rot| < 0x40)), edge 2 / 6 -> PushCatAction(0x142 + (|rot| >= 0x40));
    then crand(100) < 50 -> PushUAction(1) (one draw, also when in range and for dogs).
    Tick (also on enter): PopScript; not popped and script end: SetupForJump again; lo <= rot <=
    hi -> NewState(st), else SetPlanStepStatus(4)."""
    lo = hi = 0                     # PORT: uninitialised in the original (never read unset here)
    st = 0
    if enter:
        b.set_head_tracking(1, b.f4AF0, 0, 0x9C4, 0)
        if not b.f4B98:
            lo, hi, st = b.setup_for_jump(lo, hi, st)
            rot = b.get_sprite_rotation1(b.sprite)
            if (rot < lo or rot > hi) and b.get_adj_value(1) == 0:
                e = b.f495C
                if e in (1, 7):
                    b.push_cat_action(0x142 + int(abs(rot) < 0x40))
                elif e in (2, 6):
                    b.push_cat_action(0x142 + int(abs(rot) >= 0x40))
            if crand(b.rng, 100) < 0x32:
                b.push_uaction(1)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped or not r & 1:
        return
    lo, hi, st = b.setup_for_jump(lo, hi, st)
    rot = b.get_sprite_rotation1(b.sprite)
    if lo <= rot <= hi:
        b.new_state(st)
        return
    b.set_plan_step_status(4)


def state_jump_to_ledge(b, enter, exit_):
    """StateJumpToLedge::Execute 0x004BF810 (state 47).  Enter: b7 = MapFromUBall(7); (bp, loc,
    dir, delta) = GetOrientationInfo(b7, +0x4AF0); narrow = ledge R - L < 0x32; a cat:
    PushCatAction(0x3A6), PushScriptElements(alignFudgeBallToPtSetup(0, +0x3CD4),
    alignBallToPtSetup(b7, loc), END), PushCatAction(narrow ? 0x589 : 0x11E); a dog: the same
    elements, PushDogAction(0x63B).  PetGetsTiredAndHungry(2, 1) (draws); +0x4BCC = +0x496C;
    +0x4B80/+0x4B84 = loc; +0x4B7C = 0.  Tick (also on enter): PopScript; not popped: cue 0 ->
    IsShelfHere0 (vslot 0x354) -> +0x3B8C = g_Case_ptr, +0x3B90 = 0 (-1 for NULL), +0x3B7C = 1;
    then bp = GetBallPoint(MapFromUBall(7)), the draw rect (GetSpriteDrawRect1) moved by
    (+0x4B80, +0x4B84) - bp (SetDrawRect).  Script end -> SetPlanStepStatus(3)."""
    if enter:
        b7 = b.map_from_uball(7)
        _bp, loc, _dir, _delta = b.get_orientation_info(b7, b.f4AF0)
        L = b.f496C.rect
        narrow = L[2] - L[0] < 0x32
        if b.get_adj_value(1) == 0:
            b.push_cat_action(0x3A6)
            b.vm.push_script_elements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4,
                                      V_ALIGN_BALL_TO_PT_SETUP, b7, loc[0], loc[1], END)
            b.push_cat_action(0x589 if narrow else 0x11E)
        else:
            b.vm.push_script_elements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4,
                                      V_ALIGN_BALL_TO_PT_SETUP, b7, loc[0], loc[1], END)
            b.push_dog_action(0x63B)
        b.pet_gets_tired_and_hungry(2, 1)
        b.f4BCC = b.f496C
        b.f4B80 = (loc[0], loc[1])                              # +0x4B80 / +0x4B84
        b.f4B7C = 0
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(0):
        if b.is_shelf_here():
            case = b.g_case_ptr()
            b.f3B8C = case                                      # XTSmartPtr +0x3B80
            b.f3B90 = 0 if case is not None else -1
            b.f3B7C = 1
        bx, by = b.get_ball_point(b.sprite, b.map_from_uball(7))
        rr = b.get_sprite_draw_rect1(b.sprite)
        dx = b.f4B80[0] - bx
        dy = b.f4B80[1] - by
        b.set_draw_rect([rr[0] + dx, rr[1] + dy, rr[2] + dx, rr[3] + dy])
    if r & 1:
        b.set_plan_step_status(3)


def state_be_on_ledge(b, enter, exit_):
    """StateBeOnLedge::Execute 0x004BFBF0 (state 48; 5521 bytes).  Locals: sink = active goal ==
    0x56 SinkDrink, gravity = == 0x21 GravityGame, fits / turn / neutral8 = 0.
    Enter: active goal priority < 100 -> 100; +0x4B98 = +0x4B99 = 0; +0x4B9A = ledge R - L <
    0x32; +0x4B7C = 0; +0x3EA4 = 1; +0x4BA0 = +0x4BA4 = 0; +0x4B9C = GetSpriteRotation1(self) > 0
    ? 0x40 : -0x40; +0x4BBC = NULL; +0x4BCC = +0x496C; +0x367C = +0x4BCC; its +0x2C++.
    Exit: +0x4BBC = NULL; +0x367C's +0x2C--; +0x367C = NULL; StopAnySocialDiversion.
    Tick (also on enter): not sink -> Fudger +0x1E0 SetFudgerNow(+0x4B9C); PopScript (popped ->
    return); d = GetDrawRect().B - ledge T - 0x14; not +0x4B98 and |d| > 5: the draw rect
    (GetSpriteDrawRect1) moves by +1 (d <= 0) / -1 (d < 0x14) / -d, SetDrawRect.  +0x4B98 and cue
    0 -> +0x4B7C = 1.  Cue 3: held = +0x330C, DetachSprites(-1, 0x29A); held and +0x4B34 == 0x50:
    v = 0x32 (+0x1E for a mouse), a = rand2(0x60, 0x80) * PickFrom2(1, -1), held SetVelocity
    (vslot 0x29C)(ProjectPoint((0, 0), a, v)).  Script end: _be_on_ledge_script_end (its Sink
    search may clear the local sink, [esp+0x11], which the common part reads too); then (and when
    the script runs) _be_on_ledge_mid."""
    if enter:
        g = b.gm.active_goal_token()
        if g.priority < 100:
            g.priority = 100
        b.f4B98 = 0
        b.f4B99 = 0
        L = b.f496C.rect
        b.f4B9A = int(L[2] - L[0] < 0x32)
        b.f4B7C = 0
        b.f3EA4 = 1
        rot = b.get_sprite_rotation1(b.sprite)
        b.f4BA0 = 0
        b.f4BA4 = 0
        b.f4B9C = 0x40 if rot > 0 else -0x40
        b.f4BBC = None
        b.f4BCC = b.f496C
        b.f367C = b.f4BCC
        b.f4BCC.f2C += 1
    if exit_:
        b.f4BBC = None
        if b.f367C is not None:
            b.f367C.f2C -= 1
        b.f367C = None
        b.stop_any_social_diversion()
        return
    sink = b.gm.active_goal_token().goal == GOAL_SINK_DRINK
    if not sink:
        b.ev('fudger.setNow', 0x1E0, b.f4B9C)                 # Fudger::SetFudgerNow 0x00443F50
    popped, r = b.pop_script()
    if popped:
        return
    # GetDrawPoint (vslot 0x34) is called here and its result not read
    L = b.f496C.rect
    d = b.pet.s['rect'][3] - L[1] - 0x14                       # vslot 0x28 GetDrawRect().B
    if not b.f4B98 and abs(d) > 5:
        rr = list(b.get_sprite_draw_rect1(b.sprite))
        if d < 0x14:
            s = 1 if d <= 0 else -1
            rr[1] += s
            rr[3] += s
        else:
            rr[1] -= d
            rr[3] -= d
        b.set_draw_rect(rr)
    if b.f4B98 and b.cued(0):
        b.f4B7C = 1
    if b.cued(3):
        held = b.vm_sprite_330C()
        b.detach_sprites(-1, 0x29A)
        if held is not None and b.f4B34 == 0x50:
            v = 0x32 + (0x1E if b.is_this_a_mouse(held) else 0)
            a = GM.rand2(b, 0x60, 0x80)
            a *= pick_from2(b, 1, -1)
            vx, vy = project_point((0, 0), a, v)                # ProjectPoint 0x0046BDA0
            b.set_sprite_velocity(held, vx, vy)                 # held vslot 0x29C
    if r & 1:
        ret, sink = _be_on_ledge_script_end(b, sink)
        if ret:
            return
    _be_on_ledge_mid(b, sink)


def _be_on_ledge_script_end(b, sink):
    """StateBeOnLedge's script end (0x004BFEE3) -> (True when the state returns, False to go on
    to the common part _be_on_ledge_mid 0x004C0A75; sink as the Sink search left it).
    PushEventToAllPetz(0x23, g_EmptySprite, self, self).  Not gravity: neutral8 = +0x302C ==
    MapFromUNeutral(8); p = GetBallPointAfterSimulation(MapFromUBall(4), neutral8 ? -1 :
    MapFromUAction(0x44), MapFromUAction(4), GetSpriteRotation1(self), (+0x4B80, +0x4B84), -1);
    fits = +0x4B9C > 0 ? p.x > ledge L + 0x32 : p.x < ledge R - 0x32.  Sink: _sink_search
    (0x004BFFD9..0x004C02FE: sink, turn, fits, +0x4BBC, +0x4AF0).
    +0x4B98 -> SetPlanStepStatus(3), return.  +0x4B99 and a cat -> +0x4B98 = 1,
    PushCatAction(0x58A), tail.  Gravity -> _gravity_on_ledge (returns).  Sink ->
    _sink_on_ledge (0x004C0516; returns unless turn or fits).  Else the general choice:
     +0x4904 == -1 (not carrying): a cat: crand(100) < (narrow ? 5 : 0x14) -> jump down; a dog:
       crand(100) < 50 -> jump down.  Narrow and a cat: crand(100) < 50 ? LookAtUser :
       LookAtRandomPoint, PushCatAction(0x585) x 5.  (Sink: turn -> PushCatAction(0x67A), fits ->
       PushUAction(4).)  A cat: crand(100) < 0x19 and fits -> (not neutral8 -> PushUAction(0x44)),
       PushUAction(4); else PushUAction(0x1A5), +0x4B99 = 0.  A dog: m = MapTraitToRange(3, 0,
       100), PushDogAction(0x5AD + (crand(100) >= m)), +0x4B99 = 0.
     carrying -> jump down.
    Jump down (0x004C0984): the jump-down elements; a cat: PushCatAction(narrow ? 0x58A : 0x149),
    +0x4B98 = 1; a dog: not carrying and crand(100) >= MapTraitToRange(3, 0x32, 100) ->
    PushDogAction(0x631) (no +0x4B98); else PushDogAction(0x63C), +0x4B98 = 1.
    Tail (0x004C0A5E): PopScript; popped -> return."""
    rng = b.rng
    b.push_event_to_all_petz(0x23, EMPTY, b.sprite, b.sprite)
    gravity = b.gm.active_goal_token().goal == GOAL_GRAVITY_GAME
    turn = False
    neutral8 = False
    fits = False
    L = b.f496C.rect
    if not gravity:
        neutral8 = b.vm.start_pose == b.map_from_uneutral(8)    # +0x302C
        ua0 = -1 if neutral8 else b.map_from_uaction(0x44)
        rot = b.get_sprite_rotation1(b.sprite)
        ua4 = b.map_from_uaction(4)
        ball4 = b.map_from_uball(4)
        px, _py = b.get_ball_point_after_simulation(ball4, ua0, ua4, rot, (b.f4B80[0], b.f4B80[1]), -1)
        if b.f4B9C > 0:
            fits = px > L[0] + 0x32
        else:
            fits = px < L[2] - 0x32
    if sink:
        sink, turn, fits = _sink_search(b, fits)
    if b.f4B98:
        b.set_plan_step_status(3)
        return True, sink
    cat = b.get_adj_value(1) == 0
    if b.f4B99 and cat:
        b.f4B98 = 1
        b.push_cat_action(0x58A)
        return _tail(b), sink
    if gravity:
        _gravity_on_ledge(b)
        return True, sink
    if sink and _sink_on_ledge(b, turn, fits):
        return True, sink
    return _be_on_ledge_general(b, sink, turn, fits, neutral8, cat), sink


def _sink_search(b, fits):
    """StateBeOnLedge's Sink search (0x004BFFD9..0x004C02FE; SinkDrink only) -> (sink, turn,
    fits).  loc = GetSpriteLocation1(self); Area_CollectHosts 0x0048B340(g_CurrentArea, list,
    AdjMatch(adj 0 == 5), 0, 0); the first entry whose name +0x369A is "Sink" (strcmp with
    0x006280D0; the loop stops once one is found) -> found, none -> sink = 0.  +0x4BBC = found
    (NULL when none).  p = GetSpriteLocation1(found) (NULL: the pet's own); +0x4AF0 vslot 0x38 at
    p.  rot = GetSpriteRotation1(self).  The sink to the right (loc.x < p.x): rot > 0 -> turn = 1,
    else fits = fits and (p.x - loc.x) > +0x3E08 * 1.5 (k_d1_5 0x0059BF40, fcompp); else (loc.x
    >= p.x): rot < 0 -> turn = 1, else fits = fits and (loc.x - p.x) > +0x3E08 * 1.5.  No
    draws."""
    sink = True
    turn = False
    lx, _ly = b.get_sprite_location1(b.sprite)
    run = b.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst,
                     SS.AdjMatch(SS.M_ALL, [(ADJ_TYPE, SS.T_EQ, TYPE_ACTIVE_PROP)]), 0, run)
    found = None
    for sp in lst:
        if found is not None:
            break
        if b.get_name_of(sp) == SINK_NAME:
            found = sp
    if found is None:
        sink = False
    b.f4BBC = found                                             # XTSmartPtr +0x4BB0
    px, py = b.get_sprite_location1(found)
    b.f4AF0.place(px, py)                                       # +0x4AF0 vslot 0x38
    rot = b.get_sprite_rotation1(b.sprite)
    if lx < px:
        if rot > 0:
            turn = True
        else:
            fits = fits and float(px - lx) > float(b.f3E08) * 1.5
    elif rot < 0:
        turn = True
    else:
        fits = fits and float(lx - px) > float(b.f3E08) * 1.5
    return sink, turn, fits


def _sink_on_ledge(b, turn, fits):
    """StateBeOnLedge's SinkDrink part (0x004C0516) -> False to go on to the general choice
    (turn or fits: it turns with PushCatAction(0x67A) / walks with PushUAction(4) towards the
    sink), else True (the state returns).
    +0x4BBC (the sink) not GetActive (vslot 0x1E8: the water is off) -> ResetStack(0, 5), the
    jump-down elements, PushCatAction(0x149), +0x4B98 = 1, PopScript, return.  Turn or fits ->
    False.  Else +0x3EA4 = 0 and by +0x4BA4:
     0: +0x4924 = 0 (no HandleCaseZSort); +0x4B34 = 0x45 when g_ShlGlobals+0x30 and (GetIsAdult
        (vslot 0x468) or crand(100) >= 50: a draw only for a kitten), else 0x46;
        +0x3CCC / +0x3CD0 = GetSpriteLocation1(+0x4AF0) (the sink's location, put there by the
        search); PushScriptElements(setFudgerRate(0, 0x7D0), setFudgerTarget(0,
        GetSpriteRotation1(self)), alignBallToPtSetup(MapFromUBall(6), ledge L, ledge T), END)
        (the hop to the ledge's left end); PushUAction(+0x4B34); +0x4BA4++.
     1: +0x4924 = 1; PushCatAction(0x665) (the drink); +0x4BA4++.
     2: the jump-down elements; PushCatAction(0x149); +0x4B98 = 1 (no ++).
     other: nothing.
    Then PopScript (0x004C074C)."""
    if not b.get_active_of(b.f4BBC):
        b.reset_stack(0, 5)
        b._push_jump_down()
        b.push_cat_action(0x149)
        b.f4B98 = 1
        b.pop_script()
        return True
    if turn or fits:
        return False
    b.f3EA4 = 0
    s = b.f4BA4
    if s == 0:
        b.f4924 = 0
        if b.shl_30() and (b.get_is_adult() or crand(b.rng, 100) >= 0x32):
            b.f4B34 = 0x45
        else:
            b.f4B34 = 0x46
        x, y = b.get_sprite_location1(b.f4AF0)
        b.f3CCC = [x, y]
        rot = b.get_sprite_rotation1(b.sprite)
        ball6 = b.map_from_uball(6)
        L = b.f496C.rect
        b.vm.push_script_elements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, rot,
                                  V_ALIGN_BALL_TO_PT_SETUP, ball6, L[0], L[1], END)
        b.push_uaction(b.f4B34)
        b.f4BA4 += 1
    elif s == 1:
        b.f4924 = 1
        b.push_cat_action(0x665)
        b.f4BA4 += 1
    elif s == 2:
        b._push_jump_down()
        b.push_cat_action(0x149)
        b.f4B98 = 1
    b.pop_script()
    return True


def _be_on_ledge_general(b, sink, turn, fits, neutral8, cat):
    """StateBeOnLedge's general choice (0x004C0760; see _be_on_ledge_script_end) -> True when the
    state returns (the tail's PopScript popped)."""
    rng = b.rng
    jump = b.f4904 != -1
    if not jump:
        if cat and crand(rng, 100) < (5 if b.f4B9A else 0x14):
            jump = True
        elif b.get_adj_value(1) == 1 and crand(rng, 100) < 0x32:
            jump = True
    if not jump:
        if b.f4B9A and cat:
            if crand(rng, 100) < 0x32:
                b.look_at_user()
            else:
                b.look_at_random_point()
            for _ in range(5):
                b.push_cat_action(0x585)
        elif sink:
            if turn:
                b.push_cat_action(0x67A)
            elif fits:
                b.push_uaction(4)
        elif cat and crand(rng, 100) < 0x19 and fits:
            if not neutral8:
                b.push_uaction(0x44)
            b.push_uaction(4)
        elif cat:
            b.push_uaction(0x1A5)
            b.f4B99 = 0
        else:
            m = b.map_trait_to_range(3, 0, 100)
            b.push_dog_action(0x5AD + int(crand(rng, 100) >= m))
            b.f4B99 = 0
        return _tail(b)
    b._push_jump_down()
    if cat:
        b.push_cat_action(0x58A if b.f4B9A else 0x149)
        b.f4B98 = 1
        return _tail(b)
    if b.f4904 == -1:
        m = b.map_trait_to_range(3, 0x32, 100)
        if crand(rng, 100) >= m:
            b.push_dog_action(0x631)
            return _tail(b)
    b.push_dog_action(0x63C)
    b.f4B98 = 1
    return _tail(b)


def _tail(b):
    """0x004C0A5E: PopScript; popped -> the state returns (True)."""
    popped, _r = b.pop_script()
    return popped


def _gravity_on_ledge(b):
    """StateBeOnLedge's GravityGame part (0x004C0352; table 0x004C1184): +0x3EA4 = 0; +0x4BA0 ==
    0: +0x4B20 = GetWhatThisSpriteIsHolding1(self), NULL -> g_EmptySprite and +0x4BA0 = 3.  By
    +0x4BA0: 0 LookForward, Fudger +0x4C0 SetAimTarget(-0x32), Fudger +0x578
    SetAimTarget(rand2(-0x14, 0x14)), PushUAction(1), crand(100) < 50 -> +0x4BA0++; 1 +0x4B34 =
    PickFrom3(0x4E, 0x4F, 0x50), PushUAction(+0x4B34), +0x4BA0++; 2 LookAtSprite1(+0x4B20),
    PushUAction(1), crand(100) < 50 -> +0x4BA0++; 3 the jump-down elements, PushCatAction(0x149),
    +0x4B98 = 1; other: nothing.  Then PopScript."""
    rng = b.rng
    b.f3EA4 = 0
    if b.f4BA0 == 0:
        b.f4B20 = b.get_what_this_sprite_is_holding1(b.sprite)
        if b.f4B20 is None:
            b.f4B20 = EMPTY
            b.f4BA0 = 3
    s = b.f4BA0
    if s == 0:
        b.look_forward()
        b.ev('fudger.setAimTarget', 0x4C0, -0x32)             # Fudger::SetAimTarget 0x00444020
        b.ev('fudger.setAimTarget', 0x578, GM.rand2(b, -0x14, 0x14))
        b.push_uaction(1)
        if crand(rng, 100) < 0x32:
            b.f4BA0 += 1
    elif s == 1:
        b.f4B34 = pick_from3(b, 0x4E, 0x4F, 0x50)
        b.push_uaction(b.f4B34)
        b.f4BA0 += 1
    elif s == 2:
        b.look_at_sprite1(b.f4B20)
        b.push_uaction(1)
        if crand(rng, 100) < 0x32:
            b.f4BA0 += 1
    elif s == 3:
        b._push_jump_down()
        b.push_cat_action(0x149)
        b.f4B98 = 1
    b.pop_script()


def _be_on_ledge_mid(b, sink):
    """StateBeOnLedge 0x004C0A75 (after the script ran, or after the script-end choice).
    Sink and +0x4BBC and not its GetActive (vslot 0x1E8): not +0x4B98 -> ResetStack(0, 5), the
    jump-down elements, PushCatAction(0x149); +0x4B98 = 1; return.
    +0x3EAC != -1 (the event HandleOnLedge 0x0049CB60 stored at +0x3EA8) and ftol(difftime(now,
    +0x3ED0)) < 5 and its type == 0xE and its sprite +0x3EBC with adj 0x12 == 100 or adj 2 ==
    0x25: ResetStack(2, 5), PushUAction(0x1DA), the jump-down elements, a cat
    PushCatAction(narrow ? 0x58A : 0x149) / a dog PushDogAction(0x63C), +0x4B98 = 1, +0x3EA8 =
    EventToken(-1) (g_EmptySprite).
    Sink -> return.  +0x4BBC: crand(100) < 1 -> +0x4BBC = NULL; still set -> return.  Else
    Host::GetHostList(area, AdjMatch(adj 0 == 5), 0): the first with GetActive (vslot 0x1E8) == 1
    (and != +0x4BBC) -> +0x4BBC; found: EyesNormal (vslot 0x3BC), LookAtSprite1(+0x4BBC)."""
    if sink and b.f4BBC is not None and not b.get_active_of(b.f4BBC):
        if not b.f4B98:
            b.reset_stack(0, 5)
            b._push_jump_down()
            b.push_cat_action(0x149)
        b.f4B98 = 1
        return
    if b.f3EAC != -1 and int(float(b._now() - b.f3ED0)) < 5 and b.f3EAC == 0xE \
            and b.f3EBC is not None and (b.get_adj_value_of(b.f3EBC, 0x12) == 0x64
                                         or b.get_adj_value_of(b.f3EBC, 2) == 0x25):
        b.reset_stack(2, 5)
        b.push_uaction(0x1DA)
        b._push_jump_down()
        if b.get_adj_value(1) == 0:
            b.push_cat_action(0x58A if b.f4B9A else 0x149)
        else:
            b.push_dog_action(0x63C)
        b.f4B98 = 1
        b.f3EAC = -1                                            # EventToken(-1), g_EmptySprite
        b.f3EBC = EMPTY
    if sink:
        return
    if b.f4BBC is not None:
        if crand(b.rng, 100) < 1:
            b.f4BBC = None
        if b.f4BBC is not None:
            return
    run = b.pet.run
    lst = []
    SS.get_host_list(SS.area_host(run), lst,
                     SS.AdjMatch(SS.M_ALL, [(ADJ_TYPE, SS.T_EQ, TYPE_ACTIVE_PROP)]), 0, run)
    for sp in lst:
        if b.f4BBC is not None:
            break
        if b.get_active_of(sp) and sp is not b.f4BBC:
            b.f4BBC = sp
    if b.f4BBC is not None:
        sp = b.f4BBC
        b.ev('log', '>>>>>>> looking at active sprite %s ' % (sp.get('id', sp) if isinstance(sp, dict) else sp,))
        b.eyes_normal()
        b.look_at_sprite1(b.f4BBC)


def state_dropped_onto_ledge(b, enter, exit_):
    """StateDroppedOntoLedge::Execute 0x004C1580 (state 0x31 = 49).  StateDropped 0x004A5170
    enters it (0x004A5B00, tools/pethand.py) when the user lets go of the pet over a ledge:
    GetLedgeNearby (vslot 0x958) gave +0x496C, a non-empty pets-allowed (+0x29) ledge, the pet is
    no newborn and carries nothing (+0x4904 == -1); the pet joined the ledge's +0x1C list.  Goal
    processing is still off (StateHeld turned it off).
    Enter: Fudger +0x1E0 SetFudgerNow(GetSpriteRotation1(self) >= 0 ? 0x40 : -0x40) (>= here,
    StateBeOnLedge uses >); +0x3CCC = GetBallPoint(MapFromUBall(8)).x, +0x3CD0 = ledge T;
    PushScriptElements(alignBallToPtSetup(MapFromUBall(4), +0x3CCC, +0x3CD0), END);
    PushUAction(0x7D).
    Exit: nothing.
    Tick (also on enter): PopScript (vslot 0x484); popped -> return.  Cue 1: p =
    GetBallPoint(MapFromUBall(4)); the draw rect (GetSpriteDrawRect1) moved by (+0x3CCC,
    +0x3CD0) - p, SetDrawRect (vslot 0x2C).  Then SetHeadTracking(0, NULL, 0, 0x9C4, 0) and
    SetHeadTarget (vslot 0xC4)(GetSpriteLocation1(self) + (0, 0x3E8), 0) (looks down) every tick.
    Script end: GoalManager +0x20 = 1 (goal processing on, a plain byte write: not
    SetGoalProcessing); active goal 5 BeOnLedge at priority 100 -> DeleteGoal(0, true) (vslot
    0x24); AddGoal (vslot 0x10)(GoalToken(5, 100, g_EmptySprite, g_EmptySprite, 1, -1, -1)):
    PlanBeOnLedge with a28 == 1 goes straight to 2.0 BeOnLedge1(+0x496C) (state 0x30).
    No draws of its own (the VM's and AddGoal's)."""
    if enter:
        rot = b.get_sprite_rotation1(b.sprite)
        b.ev('fudger.setNow', 0x1E0, 0x40 if rot >= 0 else -0x40)  # Fudger::SetFudgerNow 0x00443F50
        x, _y = b.get_ball_point(b.sprite, b.map_from_uball(8))
        b.f3CCC = [x, b.f496C.rect[1]]                          # +0x3CCC / +0x3CD0
        ball4 = b.map_from_uball(4)
        b.vm.push_script_elements(V_ALIGN_BALL_TO_PT_SETUP, ball4, b.f3CCC[0], b.f3CCC[1], END)
        b.push_uaction(0x7D)
    if exit_:
        return
    popped, r = b.pop_script()
    if popped:
        return
    if b.cued(1):
        bx, by = b.get_ball_point(b.sprite, b.map_from_uball(4))
        rr = b.get_sprite_draw_rect1(b.sprite)
        dx = b.f3CCC[0] - bx
        dy = b.f3CCC[1] - by
        b.set_draw_rect([rr[0] + dx, rr[1] + dy, rr[2] + dx, rr[3] + dy])
    b.set_head_tracking(0, EMPTY, 0, 0x9C4, 0)
    x, y = b.get_sprite_location1(b.sprite)
    b.ev('setHeadTarget', x, y + 0x3E8, 0)                     # vslot 0xC4
    if r & 1:
        gm = b.gm
        gm.processing = True                                    # GoalManager +0x20 = 1
        g = gm.active_goal_token()
        if g.goal == GOAL_BE_ON_LEDGE and g.priority == 100:
            gm.delete_goal(0, True)
        gm.add_goal(GM.GoalToken(GOAL_BE_ON_LEDGE, 100, EMPTY, EMPTY, 1, -1, -1))


STATES = {ST_PREPARE_FOR_JUMP: state_prepare_for_jump, ST_JUMP_TO_LEDGE: state_jump_to_ledge,
          ST_BE_ON_LEDGE: state_be_on_ledge, ST_DROPPED_ONTO_LEDGE: state_dropped_onto_ledge}


# --------------------------------------------------------------------------------------------
# Plans

def plan_be_on_ledge(b, pt):
    """PlanBeOnLedge::Execute 0x004F1570 (plan 5; sp1 g_EmptySprite (an area ledge) or a sprite
    with its own Ledge +0x3678; a28 == 1: already on +0x496C; a2c == 0: done once up; +0x6E byte
    "jumped", +0xBC the edge, +0xCC ledge1; table 0x004F1BF0, step fields 0..0xC).
    Status 0: status 1, +0x6E = 0; a28 == 1 -> ledge1 = +0x496C, +0x6E = 1, SetupGoToStep(8),
    return.
     0.0 sink = active goal == 0x56.  sp1 empty: all = !(active goal == 0x21 or sink or a dog);
         list = GetLedgeList(all, false); empty -> fail; sink: count - 1 < 1 -> fail, else list[1]; else
         list[crand(count)] (one draw) -> ledge1.  sp1 given: its +0x3678 +0x29 == 0 -> fail;
         ledge1 = sp1+0x3678 (NULL -> fail).  ResetLocomoteVariables0; (e, pt, a, b) =
         TryToTargetAnEdge6(8, 1, ledge1); +0xBC = e, 0 -> fail; +0x3D64 = a, +0x3D68 = b; sink ->
         +0x3D78 = 1, else +0x3D74 = crand(100) < 50; +0x4AF0 at ((R - L) / 2, T + 0x28) (half
         the width, not the centre: kept); +0x3DE8 = +0x4AF0; LocomoteToPoint2(pt).
     0.1 / 1.1 sp1 given with a Ledge whose rect differs from ledge1's -> SetupGoToStep(0).
     1.0 sp1 empty -> JumpToLedge2(ledge1, +0xBC); else +0x3B8C = sp1, +0x3B90 = 3 (-1 NULL),
         JumpToSpriteLedge2(sp1, +0xBC); +0x6E = 1.
     1.2 a2c == 0 -> HandleRewarded(active goal sp1, g_EmptySprite, 1, 0) + PlanSuccess.
     2.0 +0x6E == 0 -> fail; +0x6E = 0; sp1 empty -> BeOnLedge1(ledge1), else
         SitOnSpriteLedge1(sp1).
     3.0 reward + success.
    Tail (plan unchanged): phase 1, sp1 not g_Case_ptr and IsSpriteInContainer1(sp1) -> fail;
    phase 2 -> status 5 + UpdatePlan; phase 3 -> fail."""
    before = pt.plan
    gm = b.gm
    sp1 = pt.sp1
    if pt.status == 0:
        pt.status = 1
        pt.f6E = 0
        if pt.a28 == 1:
            pt.ledge1 = b.f496C
            pt.f6E = 1
            gm.setup_go_to_step(pt, 8)
            return
    s = pt.step
    if s == 0:
        g = gm.active_goal_token()
        sink = g.goal == GOAL_SINK_DRINK
        if sp1 is EMPTY:
            gravity = gm.active_goal_token().goal == GOAL_GRAVITY_GAME
            all_ = not (gravity or sink or b.get_adj_value(1) == 1)
            lst = b.get_ledge_list(all_, False)                 # 0x004F169B: the argument it does not read [ORIG-BUG OB-480]
            n = len(lst)
            if n == 0:
                gm.plan_failure()
                return
            if sink:
                if n - 1 < 1:
                    gm.plan_failure()
                    return
                pt.ledge1 = lst[1]
            else:
                pt.ledge1 = lst[crand(b.rng, n)]
        else:
            own = b.own_ledge_of(sp1)
            if own is None or not own.f29:             # NULL: the original reads +0x29 of NULL
                gm.plan_failure()
                return
            pt.ledge1 = own
            if pt.ledge1 is None:
                gm.plan_failure()
                return
        b.reset_locomote_variables0()
        e, p, a, bb = b.try_to_target_an_edge6(8, 1, pt.ledge1)
        pt.fBC = e
        if e == 0:
            gm.plan_failure()
            return
        b.f3D64 = a
        b.f3D68 = bb
        if sink:
            b.f3D78 = 1
        else:
            b.f3D74 = int(crand(b.rng, 100) < 0x32)
        r = pt.ledge1.rect
        b.f4AF0.place(cdiv(r[2] - r[0], 2), r[1] + 0x28)
        b.f3DE8 = b.f4AF0                                       # XTSmartPtr +0x3DDC
        b.locomote_to_point2(p[0], p[1])
    elif s in (1, 5):
        if sp1 is not EMPTY:
            own = b.own_ledge_of(sp1)
            if own is not None and list(pt.ledge1.rect) != list(own.rect):
                gm.setup_go_to_step(pt, 0)
                return
    elif s == 4:
        if sp1 is EMPTY:
            b.jump_to_ledge2(pt.ledge1, pt.fBC)
        else:
            b.f3B8C = sp1                                       # XTSmartPtr +0x3B80
            b.f3B90 = 3 if sp1 is not None else -1
            b.jump_to_sprite_ledge2(sp1, pt.fBC)
        pt.f6E = 1
    elif s == 6:
        if pt.a2c == 0:
            _reward_and_succeed(b)
            return
    elif s == 8:
        if not pt.f6E:
            gm.plan_failure()
            return
        pt.f6E = 0
        if sp1 is EMPTY:
            b.be_on_ledge1(pt.ledge1)
        else:
            b.sit_on_sprite_ledge1(sp1)
    elif s == 12:
        _reward_and_succeed(b)
        return
    if before != pt.plan:
        return
    if GM.c_rem(pt.step, 4) == 1 and sp1 is not b.g_case_ptr() and b.is_sprite_in_container1(sp1):
        gm.plan_failure()
        return
    _plan_tail(b, pt, before)


def plan_sink_drink(b, pt):
    """PlanSinkDrink::Execute 0x00504FE0 (plan 0x50; byte table 0x00505144, dword table
    0x00505130).  DEAD: registered (SBehaviorRegistry::RegisterDefaultPlans 0x004B0029) but no
    goal sets plan 0x50 (GoalSinkDrink uses plan 5 BeOnLedge); transcribed for completeness.
    Status 0 -> 1.  0.0 ResetDockingVariables0, Fudger +0x20C8 SetFudgerNow(100), +0x3CB8 =
    MapFromUBall(0x19), +0x3C88 = GetSpriteRotation1(self), +0x3D81 = 1,
    BounceDockToSprite2(sp1, -1).  1.0 PlayCatAction4(0x660, 0, sp1, sp2).  2.0
    PlayCatAction4(0x149, 0, sp1, sp2).  3.0 HandleRewarded(active goal sp1, g_EmptySprite, 1, 0)
    + PlanSuccess.  Tail (plan unchanged): phase 2 status 5 + UpdatePlan, phase 3 PlanFailure.
    No draws of its own."""
    before = pt.plan
    if pt.status == 0:
        pt.status = 1
    s = pt.step
    if s == 0:
        b.reset_docking_variables0()
        b.ev('fudger.setNow', 0x20C8, 100)                      # Fudger::SetFudgerNow 0x00443F50
        b.f3CB8 = b.map_from_uball(0x19)
        b.f3C88 = b.get_sprite_rotation1(b.sprite)
        b.f3D81 = 1
        b.bounce_dock_to_sprite2(pt.sp1, -1)
    elif s == 4:
        b.play_cat_action4(0x660, 0, pt.sp1, pt.sp2)
    elif s == 8:
        b.play_cat_action4(0x149, 0, pt.sp1, pt.sp2)
    elif s == 12:
        _reward_and_succeed(b)
        return
    _plan_tail(b, pt, before)


PLANS = {PLAN_BE_ON_LEDGE: plan_be_on_ledge, PLAN_SINK_DRINK: plan_sink_drink}


# --------------------------------------------------------------------------------------------
# Goals

def goal_be_on_ledge_execute(b, g):
    """GoalBeOnLedge::Execute 0x004D52B0: **+0x139 = 0**.  Status 0: +0x138 = 1, plan 5, plan sp2
    = goal sp1, plan a2c = 1, plan a28 = goal a28.  3 -> 5.  4: the active goal's plan step
    (+0x78) == 3 (the walk failed) -> 5; else ++(+0x134) > 3 -> 5, else restart (active status 0
    + UpdateGoals).  No draws."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        g.pt.plan = PLAN_BE_ON_LEDGE
        g.pt.sp2 = g.p1
        g.pt.a2c = 1
        g.pt.a28 = g.a28
    elif g.status == 3:
        g.status = 5
    elif g.status == 4:
        if b.gm.active_goal_token().pt.step == 3:
            g.status = 5
            return
        g.f134 += 1
        if g.f134 > 3:
            g.status = 5
            return
        GS._restart_goal(b)


def goal_gravity_game_execute(b, g):
    """GoalGravityGame::Execute 0x004DCA80 (cats; sp1 a toy): +0x139 = 1.  Status 0: sp1 in a
    strong container (vslot 0x360) -> 5; mode +0x3C = 0 when sp1 is in a container (0x35C), 2
    when this pet holds it (+0x330C == sp1), else 1.  Mode 0: +0x138 = 0, plan 0x61 SwatSprite.
    1: plan 0x54 SnagHangFromSprite when CanISnagHang (vslot 0x3A0) and sp1 is held by the
    cursor (0x334) and g_ShlGlobals+0x30, else 0x41 PickUpSprite; plan a28 = a2c = 0.  2: +0x138
    = 1, plan 5 BeOnLedge, plan a28 = 0, plan sp1 = g_EmptySprite (the toy is carried up).
    Status 3: mode >= 2: crand(100) >= 80 -> 5 (one draw), else restart; mode < 2 -> restart
    (active status 0 + UpdateGoals).  4 -> 5."""
    g.f139 = 1
    if g.status == 0:
        sp1 = g.sp1
        if b.is_sprite_in_strong_container1(sp1):
            g.status = 5
            return
        if b.is_sprite_in_container1(sp1):
            g.f3C = 0
        elif b.vm_sprite_330C() is sp1:
            g.f3C = 2
        else:
            g.f3C = 1
        m = g.f3C
        if m == 0:
            g.f138 = 0
            g.pt.plan = PLAN_SWAT_SPRITE
        elif m == 1:
            if b.can_i_snag_hang() and b.is_sprite_being_held_by_cursor1(sp1) and b.vm.env.shl_30:
                g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE
            else:
                g.pt.plan = PLAN_PICK_UP_SPRITE
            g.pt.a28 = 0
            g.pt.a2c = 0
        elif m == 2:
            g.f138 = 1
            g.pt.plan = PLAN_BE_ON_LEDGE
            g.pt.a28 = 0
            g.pt.sp1 = EMPTY
    elif g.status == 3:
        if g.f3C >= 2 and crand(b.rng, 100) >= 0x50:
            g.status = 5
            return
        GS._restart_goal(b)
    elif g.status == 4:
        g.status = 5


def goal_sink_drink_execute(b, g):
    """GoalSinkDrink::Execute 0x004E8720 (cats; sp1 the Kitchen sink, Filter 0x004E8250 on its
    event 0x11 when the water runs): +0x139 = 0.  Status 0: +0x138 = 1, DetachSprites(-1, 0x29A)
    (vslot 0x3A4), plan 5 BeOnLedge, plan sp1 = g_EmptySprite (an area ledge: PlanBeOnLedge
    0.0 takes the second pets-allowed one), plan a28 = 0.  3 / 4 -> 5.  1, 2, 5: nothing.  No
    draws of its own."""
    g.f139 = 0
    if g.status == 0:
        g.f138 = 1
        b.detach_sprites(-1, 0x29A)
        g.pt.plan = PLAN_BE_ON_LEDGE
        g.pt.sp1 = EMPTY
        g.pt.a28 = 0
    elif 2 < g.status <= 4:
        g.status = 5


GOAL_EXECUTES = {GOAL_BE_ON_LEDGE: goal_be_on_ledge_execute,
                 GOAL_GRAVITY_GAME: goal_gravity_game_execute,
                 GOAL_SINK_DRINK: goal_sink_drink_execute}


def merge_into(PB):
    """goalsolo.merge_into(PB) (which runs goalexec's), then this module's mixin (only what Brain
    lacks; OVERRIDES is empty) and dicts.  Call before any Brain is started."""
    GS.merge_into(PB)
    for k, v in vars(GoalLedgeMixin).items():
        if not k.startswith('__') and (k in OVERRIDES or not hasattr(PB.Brain, k)):
            setattr(PB.Brain, k, v)
    PB.STATES.update(STATES)
    PB.PLANS.update(PLANS)
    PB.GOAL_EXECUTES.update(GOAL_EXECUTES)


# --------------------------------------------------------------------------------------------
# self-test

# name: (goal, sp1, lnz, scene, (a28, a2c, a30) as the Filter gives them, hold sp1 first)
LEDGE_GOALS = {
    'ledge': (GOAL_BE_ON_LEDGE, None, GE.CALICO, 'Family_Room', (0, -1, -1), False),
    'ledge-kitchen': (GOAL_BE_ON_LEDGE, None, GE.CALICO, 'Kitchen', (0, -1, -1), False),
    'ledge-yard': (GOAL_BE_ON_LEDGE, None, GE.CALICO, 'Back_Yard', (0, -1, -1), False),
    'ledge-dog': (GOAL_BE_ON_LEDGE, None, GE.BULLDOG, 'Family_Room', (0, -1, -1), False),
    'ledge-none': (GOAL_BE_ON_LEDGE, None, GE.CALICO, 'Beach', (0, -1, -1), False),
    # GravityGame mode 2: the cat already holds the toy (goalexec's '-held' preparation)
    'gravity': (GOAL_GRAVITY_GAME, 'toy:Blue Dog Brush@600,560', GE.CALICO, 'Family_Room',
                (0, -1, -1), True),
    'gravity-kitchen': (GOAL_GRAVITY_GAME, 'toy:Blue Dog Brush@600,560', GE.CALICO, 'Kitchen',
                        (0, -1, -1), True),
    # SinkDrink: the warm tap is on (sink_tap_on), the goal as its Filter adds it on the sink's
    # event 0x11 (a28 0, a2c / a30 -1)
    'sink': (GOAL_SINK_DRINK, 'prop:sink', GE.CALICO, 'Kitchen', (0, -1, -1), False),
}


def sink_tap_on(run):
    """Test setup: the Kitchen's warm tap turned on, as Sprite_Sink::RunClicks 0x10001C60 does on
    a click in KnobA (h858 = 1, the "%s %d's WarmPour" inst data; its sound left out).  The sink's
    next RunUpdate 0x10001ED0 sets h85A (GetActive) and pushes PourA."""
    run.props['sink']['vars']['h858'] = True
    run.st['flags']['sinkWarmPour'] = True


LEDGE_PREP = {
    'gravity-kitchen': lambda run: run.make_toy('Blue Dog Brush', (600, 560)),
    'sink': sink_tap_on,
}


def _ledge_sprite(b, sp):
    """goalexec._selftest_sprite, plus 'prop:<id>' -> the scene's prop dict (run.props)."""
    if isinstance(sp, str) and sp.startswith('prop:'):
        return b.pet.run.props[sp[5:]]
    return GE._selftest_sprite(b, sp)
# gravity-kitchen seed 1 (and 3, 4, 5) knocks the brush off the high shelf in front of cabinetA.
# Until the cabinets got their EType 5 (Sprite_Cabn::InitCabn 0x0055ACBE, scenebeh/Kitchen.py)
# cabinetA counted in the toy's "over" union (toyphys U skips adj 0 4 / 5 sprites): the brush
# stayed at the floor line falling at terminal speed and PlanPickUpSprite 0.2 pounced for ever.
# Seed 2 lands it in the open.
LEDGE_DEFAULT_SEEDS = {'gravity-kitchen': (1, 2)}
# variant -> the seeds that must reach the SinkDrink sequence's last step (+0x4BA4 == 2: hop, drink,
# jump down); with others the cat may jump down at its first idle choice (20 %), as the code allows
LEDGE_SINK = {'sink': (1, 2, 4)}
# variants whose goal is expected to be gone at once (no ledge: PlanBeOnLedge fails in 0.0, the
# goal restarts 3 times inside AddGoal and finishes)
LEDGE_NOT_ADDED = ('ledge-none',)


def _trace_draws(rng, log):
    """goalsolo._trace_draws with this module's functions counted as own draws."""
    orig = rng.rand
    gl = sys.modules.get('goalledge')
    gs = sys.modules.get('goalsolo')
    mods = (globals(), vars(GE), vars(GS)) + tuple(vars(m) for m in (gl,) if m is not None) \
        + ((vars(gs),) if gs is not None and gs is not GS else ())

    def rand():
        v = orig()
        f = sys._getframe(1)
        while f is not None and f.f_code.co_name in ('crand', 'pick_from4', 'pick_from3', 'pick_from2',
                                                       'rand', 'percent_chance', 'rand2'):
            f = f.f_back
        who = f.f_code.co_name if f is not None and any(f.f_globals is m for m in mods) else None
        log.append((who, v))
        return v
    rng.rand = rand


def selftest_ledge(name, seed=1, ticks=9000, warm=3, verbose=True):
    """Force goal `name` (LEDGE_GOALS) on a pet in its scene and run until it leaves slot 0."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    merge_into(PB)
    goal, sp1, lnz, scene, args, hold = LEDGE_GOALS[name]
    run = SA.SceneRun(scene, None, seed)
    if name in LEDGE_PREP:
        LEDGE_PREP[name](run)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = pet.brain
    b.init_goalexec()
    b.know_run_toys()
    for _ in range(warm):
        run.step()
    draws = []
    _trace_draws(b.rng, draws)
    nev = len(b.vm.events)
    nrun = len(run.events)
    sp1 = _ledge_sprite(b, sp1)
    if hold and sp1 is not None:
        b.attach_sprite(sp1, b.map_from_uball(3), 0, -1, None, 1, 0)
    b.gm.add_goal(GM.GoalToken(goal, 100, sp1, EMPTY, *args))
    g = b.gm.goals[0]
    d_add = len(draws)
    out = {'goal': name, 'seed': seed, 'added': g.goal == goal, 'plans': [], 'states': [],
           'end': None, 'draws': 0, 'ledge': None, 'on_ledge': 0, 'max_on': 0, 'sink_seq': 0}
    if verbose:
        print('== %s (goal %d, %s, %s) seed %d: ledges %s | slot 0 = goal %d prio %d status %d '
              'plan %d | AddGoal draws %s' % (
                  name, goal, lnz.split('/')[1], scene, seed, run_ledges(run), g.goal, g.priority,
                  g.status, g.pt.plan, GE._fmt_draws(draws)))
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
        if b.f367C is not None:
            out['on_ledge'] += 1
            out['ledge'] = list(b.f367C.rect)
            out['max_on'] = max(out['max_on'], b.f367C.f2C)
        out['sink_seq'] = max(out['sink_seq'], b.f4BA4)
        own = any(w is not None for w, v in draws[d0:])
        if verbose and (key != last or own):
            r = pet.s['rect']
            print('  t%-4d goal %3d st %d mode %d plan %3d step %2d.%d state %2d rect %s | %s | '
                  'draws %s' % (
                      t, g.goal, g.status, g.f3C, g.pt.plan, GM.c_div(g.pt.step, 4),
                      GM.c_rem(g.pt.step, 4), b.sm.cur, r,
                      ' '.join(GE._fmt_ev(e) for e in evs if e[1] != 'newState'),
                      GE._fmt_draws(draws[d0:])))
        last = key
        if t and g.goal != goal:
            out['end'] = t
            break
    out['draws'] = len(draws)
    out['own_draws'] = [(w, v) for w, v in draws if w is not None]
    out['f2C_after'] = [L.f2C for L in run_ledges(run)]
    return out


# The user drops the pet onto a ledge (state 0x31): name -> (scene, lnz, seed, hand target).  The
# hand (tools/pethand.py hand_script 'ledge') picks the pet up at tick 30 (its ball MapFromUBall(2)),
# carries it to the target in 20 ticks and lets go at tick 60 over the ledge.
DROP_CASES = {
    'drop': ('Family_Room', GE.CALICO, 1, (527, 0)),             # the long shelf [320,115,735,125] (seed 2 stays up past the run)
    'drop-dog': ('Family_Room', GE.BULLDOG, 1, (527, 0)),
    'drop-kitchen': ('Kitchen', GE.CALICO, 2, (760, 40)),        # the counter [620,150,930,165]
}
DROP_T0 = 30


# the cat stays up a random time (seeds 1..6 came down after 104..3618 ticks): room for the longest
def selftest_drop(name, seed=None, ticks=5000, verbose=True):
    """A brain pet picked up and dropped over a ledge (DROP_CASES): StateDropped -> 0x31
    StateDroppedOntoLedge -> at its script end AddGoal(BeOnLedge, 100, a28 = 1) -> plan 5 2.0
    BeOnLedge1 -> state 0x30; runs until that goal leaves slot 0."""
    import scene as S
    import sceneanim as SA
    import petbrain as PB
    import pethand as PH
    merge_into(PB)
    scene, lnz, seed0, to = DROP_CASES[name]
    seed = seed0 if seed is None else seed
    run = SA.SceneRun(scene, None, seed)
    pet = run.add_pet(os.path.join(S.ROOT, 'res', lnz), [], (512, 600), brain=True)
    b = pet.brain
    script = {}
    out = {'name': name, 'seed': seed, 'states': [], 'dropped_on': None, 'goal5_at': None, 'end': None,
           'on_ledge': 0, 'interested': False}
    if verbose:
        print('== %s (%s, %s) seed %d: ledges %s, hand to %s' % (
            name, lnz.split('/')[1], scene, seed, [L.rect for L in get_ledge_list(run, False)], to))
    last = None
    nrun = 0
    for _ in range(ticks):
        t = run.tick + 1
        if t == DROP_T0:
            script = PH.hand_script('ledge', *PH.hand_point(pet), DROP_T0, to)
        ev = script.get(t)
        if ev is not None:
            getattr(run, ev[0])(*ev[1:])
        nrun = len(run.events)
        run.step()
        evs = [a for (_tk, _id, what, a) in run.events[nrun:] if what == 'pet' and a and a[0] == 'brain']
        for e in evs:
            if e[1] == 'newState':
                out['states'].append(e[2])
        g = b.gm.goals[0]
        if b.sm.cur == ST_DROPPED_ONTO_LEDGE and out['dropped_on'] is None:
            out['dropped_on'] = list(b.f496C.rect)
            out['interested'] = any(s is b.sprite for s in b.f496C.interested)
        if out['dropped_on'] is not None and out['goal5_at'] is None and g.goal == GOAL_BE_ON_LEDGE \
                and g.pt.a28 == 1:
            out['goal5_at'] = run.tick
        if b.f367C is not None:
            out['on_ledge'] += 1
        key = (b.sm.cur, g.goal, g.status, g.pt.plan, g.pt.step)
        if verbose and key != last:
            print('  t%-4d state %2X goal %3d st %d plan %3d step %2d.%d rect %s | %s' % (
                run.tick, b.sm.cur, g.goal, g.status, g.pt.plan, GM.c_div(g.pt.step, 4),
                GM.c_rem(g.pt.step, 4), pet.s['rect'],
                ' '.join(GE._fmt_ev(e) for e in evs if e[1] not in GE.QUIET_EVENTS and e[1] != 'newState')))
        last = key
        if out['goal5_at'] is not None and g.goal != GOAL_BE_ON_LEDGE:
            out['end'] = run.tick
            break
    out['f2C_after'] = [L.f2C for L in run_ledges(run)]
    return out


def main(argv):
    seeds = [int(a) for a in argv if a.isdigit()]
    names = [a for a in argv if not a.isdigit()]
    runs = [(n, sd) for n in (names or list(LEDGE_GOALS) + list(DROP_CASES))
            for sd in (seeds or LEDGE_DEFAULT_SEEDS.get(n, (None if n in DROP_CASES else 1,)))]
    ok = True
    for name, seed in runs:
        if name in DROP_CASES:
            r = selftest_drop(name, seed)
            print('  -> states %s, dropped onto %s (in its +0x1C list: %s), BeOnLedge(a28 1) at tick %s, '
                  'on the ledge %d ticks, ended at tick %s, ledge counts after %s' % (
                      ' '.join('%X' % v for v in r['states']), r['dropped_on'], r['interested'],
                      r['goal5_at'], r['on_ledge'], r['end'], r['f2C_after']))
            if r['dropped_on'] is None or not r['interested'] or ST_BE_ON_LEDGE not in r['states'] \
                    or r['end'] is None or any(r['f2C_after']):
                ok = False
            continue
        r = selftest_ledge(name, seed)
        print('  -> added %s, plans %s, states %s, on a ledge %d ticks (%s, max %d pets), ended at '
              'tick %s, %d draws, ledge counts after %s%s' % (
                  r['added'], r['plans'], r['states'], r['on_ledge'], r['ledge'], r['max_on'],
                  r['end'], r['draws'], r['f2C_after'],
                  ', sink sequence %d' % r['sink_seq'] if name in LEDGE_SINK else ''))
        if name in LEDGE_NOT_ADDED:
            if r['added']:
                ok = False
        elif not r['added'] or r['end'] is None or any(r['f2C_after']):
            ok = False
        if seed in LEDGE_SINK.get(name, ()) and r['sink_seq'] != 2:
            ok = False
    print('OK' if ok else 'SOME GOAL DID NOT RUN TO ITS END')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
