// Ledges and the goals that put a pet on one: 5 BeOnLedge, 33 GravityGame and 86 SinkDrink, and the
// pet the user drops onto a ledge (state 0x31). From the disassembly of `Petz 4.exe`:
//
//   ledges  Ledge::Ledge 0x00542FC0 (0x30 bytes), Ledge::SetBounds 0x00543130,
//           Ledge::NotifyInterestedSprites 0x005431B0, Area::AddLedge 0x00527530,
//           Area::GetLedgeList 0x00527670 (area vslot 0x50), AlpoSprite::SetLedge 0x00521E60
//   goals   5 GoalBeOnLedge::Execute 0x004D52B0, 33 GoalGravityGame::Execute 0x004DCA80,
//           86 GoalSinkDrink::Execute 0x004E8720 (plan 5; its Filter 0x004E8250 is goalfilters')
//   plans   5 PlanBeOnLedge::Execute 0x004F1570 (GravityGame's other plans are goalexec's:
//           0x61 SwatSprite, 0x54 SnagHangFromSprite, 0x41 PickUpSprite); 0x50
//           PlanSinkDrink::Execute 0x00504FE0 (dead: registered, no goal sets plan 0x50)
//   states  43 StatePrepareForJump::Execute 0x004BE8E0, 47 StateJumpToLedge::Execute 0x004BF810,
//           48 StateBeOnLedge::Execute 0x004BFBF0 (with SinkDrink's Sink search 0x004BFFD9 and its
//           sequence 0x004C0516; the walk to the ledge is locomote's), 49 = 0x31
//           StateDroppedOntoLedge::Execute 0x004C1580 (pethand.js's StateDropped enters it)
//   pet     BeOnLedge1 0x0048E0B0, JumpToLedge2 0x0048EC80, JumpToSpriteLedge2 0x0048EDE0,
//           SitOnSpriteLedge1 0x0048F9D0, SetupForJump 0x004C1930, PutUtilityAtJumpOnEdge
//           0x004C1B30, ComputeJumpDownPoint 0x004C12C0, HandleLedgeMoveDuringJump 0x004BFAF0,
//           HandleLedgeMoveWhenOnLedge 0x004C1360, HandleLedgeHasMoved 0x0051DD50 (the last three
//           are dead code: nothing calls vslot 0x95C and the pets' FixLedgeMove is AlpoSprite's
//           `ret 4`)
//
// The Ledge objects (class Ledge): an Area's (+0x650, AddLedge order) come from its DLL's
// RealInitArea = the scene JSON `ledges` ({rect, args: [+0x28, +0x29]}), the run's `run.ledges`
// (filtered by `when`). They are built once per run into run.vars.ledgeObjs (the list
// pethand.js also builds and reads: either side upgrades the other's objects). A toy's +0x367C
// (toyphys vars.s367C) is the index into that list. The carrying case's own Ledge (+0x3678,
// Ledge(rect, false, true)) is petcase.js's `case.ledge` rect, wrapped live (CaseLedge).
// Sprite_Stol (Short / Tall Stool, AddInHostExtraCode 0x00581310) adds two more area ledges at run
// time (toybeh/_sprite_stol.js; the list and its ids: ledges.js).
//
// Same conventions as goalexec.js and goalsolo.js (whose helpers are reused, never
// redefined): states `stateX(b, enter, exit)`, plans `planX(b, pt)`, goals `goalXExecute(b, g)`;
// registries STATES, PLANS, GOAL_EXECUTES; GoalLedgeMixin holds the PetSprite members Brain lacks
// (OVERRIDES: getActiveOf / getNameOf replace goalfilters' stand-ins), FIELDS their defaults. `installGoalLedge(Brain, {STATES, PLANS, GOAL_EXECUTES})` does what
// goalledge.merge_into(petbrain) does after goalsolo's merge (petbrain.js runs installGoalExec
// and installGoalSolo itself). Every rand() draw is made in the original's order.
import { Ledge, runLedges, ledgeById } from './ledges.js';
import { GoalToken, cRem, percentChance, rand2 } from './goalmanager.js';
import { PointSprite, cdiv, pickFrom2, pickFrom3, projectPoint } from './locomote.js';
import { END, V_ALIGN_BALL_TO_PT_SETUP, V_SET_FUDGER_RATE, V_SET_FUDGER_TARGET, PLAN_PICK_UP_SPRITE,
  PLAN_SNAG_HANG_FROM_SPRITE, PLAN_SWAT_SPRITE, CALICO, BULLDOG, crand, planTail, rewardAndSucceed,
  selftestSprite } from './goalexec.js';
import { restartGoal } from './goalsolo.js';
import { AdjMatch, M_ALL, T_EQ, getHostList, areaHost } from './spritesearch.js';
import { SensorsMixin } from './petsensors.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)
// PetState
export const ST_PREPARE_FOR_JUMP = 0x2B;      // 43
export const ST_JUMP_TO_EDGE = 0x2C;          // 44 (edges 1, 2, 5: not reached from here)
export const ST_JUMP_TO_LEDGE = 0x2F;         // 47
export const ST_BE_ON_LEDGE = 0x30;           // 48
export const ST_DROPPED_ONTO_LEDGE = 0x31;    // 49
// PetPlanName
export const PLAN_BE_ON_LEDGE = 5;
export const PLAN_SINK_DRINK = 0x50;          // dead (no goal sets it)
// PetGoalName
export const GOAL_BE_ON_LEDGE = 5;
export const GOAL_GRAVITY_GAME = 0x21;
export const GOAL_SINK_DRINK = 0x56;
// EdgeName (TryToTargetAnEdge6 / SetupForJump / PutUtilityAtJumpOnEdge)
export const EDGE_LEDGE_LEFT = 6;
export const EDGE_LEDGE_RIGHT = 7;
// script elements (PushScriptElements, vslot 0x90)
export const V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007;
// AdjMatch(adj 0 == 5): StateBeOnLedge's "active sprite" search (the Kitchen sink and windows:
// LoadInfo(id, "Sink" / "Window", 5) in their Init, 0x10001A65 / 0x10001345)
const ADJ_TYPE = 0;
const TYPE_ACTIVE_PROP = 5;
const SINK_NAME = 'Sink';           // str_Sink 0x006280D0 (strcmp with a sprite's +0x369A)

// isinstance(sp, dict): a scene object or a pet's sprite (not a PointSprite, not 'cursor', not NULL)
const isDict = (sp) => sp !== null && typeof sp === 'object' && !(sp instanceof PointSprite);
// `x or [0, 0]` on a scene JSON ledge's args (an empty list is false there)
const argsOr00 = (a) => (a == null || (Array.isArray(a) && a.length === 0) ? [0, 0] : a);
const sameRect = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ------------------------------------------------------------------------------------------------
// Ledges

// Ledge, the Area's list, its ids: ledges.js (shared with pethand.js and the stools,
// toybeh/_sprite_stol.js)
export { Ledge, runLedges, ledgeById };

// The carrying case's own Ledge (+0x3678): Sprite_Case::InitCase 0x0055C947 / 0x0055CBBE,
// `new Ledge(rect, false, true)` + AlpoSprite::SetLedge 0x00521E60. Its rect is petcase.js's
// `case.ledge` (read live: petcase rewrites it when the case moves).
export class CaseLedge extends Ledge {
  constructor(c) {
    super(c.ledge ?? [0, 0, 0, 0], 0, 1);
    this.case = c;
  }

  get rect() {
    const r = this.case.ledge ?? null;
    return r !== null ? [...r] : [1, 1, 0, 0];          // NULL-ish: empty rect
  }

  set rect(v) {}
}

// Area::GetLedgeList 0x00527670 (area vslot 0x50)(pfvector<XTSmartPtr<Ledge>> &, bool, bool all):
// appends every ledge when `all` (0x005276C5: the third argument), else those with +0x29 set; the second is not
// read. No draws.
export function getLedgeList(run, _unused, allLedges = false) {
  return runLedges(run).filter((L) => allLedges || L.f29);
}

// The `L > R or T > B` test of JumpToSpriteLedge2 / SitOnSpriteLedge1
const emptyRect = (r) => r[0] > r[2] || r[1] > r[3];

// ------------------------------------------------------------------------------------------------
// PetSprite members the ledge goals need that petbrain.js Brain (with goalexec's and goalsolo's
// mixins) lacks. Their fields default in FIELDS (the PetSprite ctor zero-fills them).
export const FIELDS = {
  f496C: null,        // XTSmartPtr<Ledge> +0x4960: the ledge this pet is going to / is on
  f495C: 0,           // EdgeName of the jump (JumpToLedge2 / JumpToSpriteLedge2)
  f4BCC: null,        // XTSmartPtr<Ledge> +0x4BC0: the ledge StateBeOnLedge entered with
  f367C: null,        // AlpoSprite +0x367C: the ledge it stands on (others read it)
  f4B9A: 0,           // byte: a narrow ledge (R - L < 0x32)
  f4B9C: 0,           // StateBeOnLedge: the facing (+-0x40) the rotation fudger is held at
  f4BA0: 0,           // GravityGame on a ledge: the drop sequence 0..3
  f4BA4: 0,           // SinkDrink on a ledge: its sequence
  f4BBC: null,        // XTSmartPtr<AlpoSprite> +0x4BB0: the active sprite looked at
  f3EAC: -1,          // EventToken +0x3EA8 type (HandleOnLedge stores one; PORT: never)
  f3EBC: null,        // ... its sprite
};

export class GoalLedgeMixin {
  // -- ledges --------------------------------------------------------------------------------------
  // g_CurrentArea vslot 0x50 GetLedgeList (module getLedgeList)
  getLedgeList(unused, allLedges = false) {
    return getLedgeList(this.pet.run, unused, allLedges);
  }

  // sp+0x3678 (AlpoSprite::SetLedge 0x00521E60): only Sprite_Case sets it, the case's Ledge(rect,
  // false, true). PORT: the run's case -> CaseLedge (one per case); a toy's vars.own_ledge; else null.
  ownLedgeOf(sp) {
    const run = this.pet.run;
    const c = run.case ?? null;
    if (c !== null && (sp === 'case' || sp === c.s)) {
      let cl = run.vars.caseLedge ?? null;
      if (cl === null || cl.case !== c) cl = run.vars.caseLedge = new CaseLedge(c);
      return cl;
    }
    if (isDict(sp)) return (sp.vars ?? {}).own_ledge ?? null;
    return null;
  }

  // sp+0x367C: the ledge sp stands on: a pet's f367C (StateBeOnLedge), a toy's toyphys vars.s367C
  // (the area list index)
  ledgeOf(sp) {
    if (sp === this.sprite) return this.f367C;
    if (isDict(sp)) {
      if ((sp.pet ?? null) !== null) return sp.pet.brain?.f367C ?? null;
      return ledgeById(this.pet.run, (sp.vars ?? {}).s367C ?? null);
    }
    return null;
  }

  // -- pet primitives ------------------------------------------------------------------------------
  // PetSprite::BeOnLedge1 0x0048E0B0 (vslot 0x62C)(XTSmartPtr<Ledge> const &): +0x4B20 = NULL,
  // +0x496C = ledge, ResetStack(0, 5), NewState(0x30)
  beOnLedge1(ledge) {
    this.f4B20 = null;
    this.f496C = ledge;
    this.resetStack(0, 5);
    this.newState(ST_BE_ON_LEDGE);
  }

  // PetSprite::JumpToLedge2 0x0048EC80 (vslot 0x694)(ledge, EdgeName): +0x4B20 = NULL, +0x496C =
  // ledge, PutUtilityAtJumpOnEdge(+0x496C, edge), +0x495C = edge, +0x4B98 = 0, ResetStack(0, 5),
  // NewState(0x2B)
  jumpToLedge2(ledge, edge) {
    this.f4B20 = null;
    this.f496C = ledge;
    this.putUtilityAtJumpOnEdge(this.f496C, edge);
    this.f495C = edge;
    this.f4B98 = 0;
    this.resetStack(0, 5);
    this.newState(ST_PREPARE_FOR_JUMP);
  }

  // PetSprite::JumpToSpriteLedge2 0x0048EDE0 (vslot 0x698)(sp, EdgeName): +0x4B20 = sp, +0x496C =
  // sp+0x3678; an empty rect (L > R or T > B) -> nothing more; else this pet joins the ledge's
  // interested sprites (if absent), PutUtilityAtJumpOnEdge, +0x495C = edge, +0x4B98 = 0,
  // ResetStack(0, 5), NewState(0x2B)
  jumpToSpriteLedge2(sp, edge) {
    this.f4B20 = sp;
    this.f496C = this.ownLedgeOf(sp);
    if (this.f496C === null || emptyRect(this.f496C.rect)) return;
    this.f496C.addInterested(this.sprite);
    this.putUtilityAtJumpOnEdge(this.f496C, edge);
    this.f495C = edge;
    this.f4B98 = 0;
    this.resetStack(0, 5);
    this.newState(ST_PREPARE_FOR_JUMP);
  }

  // PetSprite::SitOnSpriteLedge1 0x0048F9D0 (vslot 0x6E4)(sp): +0x4B20 = sp, +0x496C = sp+0x3678; a
  // non-empty rect -> ResetStack(0, 5), NewState(0x30)
  sitOnSpriteLedge1(sp) {
    this.f4B20 = sp;
    this.f496C = this.ownLedgeOf(sp);
    if (this.f496C !== null && !emptyRect(this.f496C.rect)) {
      this.resetStack(0, 5);
      this.newState(ST_BE_ON_LEDGE);
    }
  }

  // PetSprite::PutUtilityAtJumpOnEdge 0x004C1B30 (vslot 0x510)(XTSmartPtr<Ledge> const &, EdgeName;
  // table 0x004C1BF4): (x, y) = GetSpriteLocation1(self); 1: x = screen L (g_ShlGlobals+0x2AC), 2: x
  // = screen R (+0x2B4), then (1, 2, 5) y += -0x96 - crand(100) (one draw); 6: (ledge L + 0x32,
  // ledge T); 7: (ledge R - 0x32, ledge T); 3 / 4 / other: unchanged. +0x4AF0 vslot 0x38 at (x, y).
  putUtilityAtJumpOnEdge(ledge, edge) {
    let [x, y] = this.getSpriteLocation1(this.sprite);
    const [sL, , sR] = this.screen();
    if (edge === 1 || edge === 2 || edge === 5) {
      if (edge === 1) x = sL;
      else if (edge === 2) x = sR;
      y += -0x96 - crand(this.rng, 100);
    } else if (edge === 6) {
      const r = ledge.rect;
      [x, y] = [r[0] + 0x32, r[1]];
    } else if (edge === 7) {
      const r = ledge.rect;
      [x, y] = [r[2] - 0x32, r[1]];
    }
    this.f4AF0.place(x, y);
  }

  // PetSprite::SetupForJump 0x004C1930 (vslot 0x50C)(int &lo, int &hi, PetState &st; table
  // 0x004C1A20) by +0x495C: 1 (0xE, 0x72), +0x3CD4 = 0x40, 0x2C; 2 (-0x72, -0xE), -0x40, 0x2C; 5
  // (-0x32, 0x32), 0, 0x2C; 6 (-0x72, -0xE), -0x40, 0x2F; 7 (0xE, 0x72), 0x40, 0x2F; 3 / 4 / other:
  // nothing written (the caller's values come back). -> [lo, hi, st]
  setupForJump(lo, hi, st) {
    const t = { 1: [0xE, 0x72, 0x40, ST_JUMP_TO_EDGE], 2: [-0x72, -0xE, -0x40, ST_JUMP_TO_EDGE],
      5: [-0x32, 0x32, 0, ST_JUMP_TO_EDGE], 6: [-0x72, -0xE, -0x40, ST_JUMP_TO_LEDGE],
      7: [0xE, 0x72, 0x40, ST_JUMP_TO_LEDGE] }[this.f495C];
    if (t === undefined) return [lo, hi, st];
    this.f3CD4 = t[2];
    return [t[0], t[1], t[3]];
  }

  // PetSprite::ComputeJumpDownPoint 0x004C12C0 (vslot 0x500)(XTPoint &) -> [x, y] or null: p = own
  // GetBallPoint(MapFromUBall(6)); x = p.x + (GetSpriteRotation1(self) > 0 ? -0x96 : 0x96); y = p.y +
  // 0x32; h = g_CurrentArea vslot 0x6C GetHorizonAt(&(x, y)); y < h -> (x, h + 0x32), else false (the
  // point is left unwritten). No draws.
  computeJumpDownPoint() {
    const [px, py] = this.getBallPoint(this.sprite, this.mapFromUBall(6));
    const rot = this.getSpriteRotation1(this.sprite);
    const x = px + (rot > 0 ? -0x96 : 0x96);
    const y = py + 0x32;
    const h = this.areaHorizonAt(x, y);
    if (y < h) return [x, h + 0x32];
    return null;
  }

  // The inlined jump-down push of StateBeOnLedge (0x004C0984 and four copies):
  // ComputeJumpDownPoint(&pt) -> PushScriptElements(alignFudgeBallToPtSetup(0,
  // GetSpriteRotation1(self)), alignBallToPtSetup(MapFromUBall(6), pt), END)
  pushJumpDown() {
    const pt = this.computeJumpDownPoint();
    if (pt !== null) {
      const ball = this.mapFromUBall(6);
      const rot = this.getSpriteRotation1(this.sprite);
      this.vm.pushScriptElements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, rot,
        V_ALIGN_BALL_TO_PT_SETUP, ball, pt[0], pt[1], END);
    }
  }

  // PetSprite::HandleLedgeHasMoved 0x0051DD50 (vslot 0x95C)(Ledge const &): state 0x2F and +0x496C's
  // rect == ledge's -> HandleLedgeMoveDuringJump; state 0x30 and the same ->
  // HandleLedgeMoveWhenOnLedge. DEAD: no module calls vslot 0x95C (exe and every DLL scanned) and
  // pets keep AlpoSprite::FixLedgeMove.
  handleLedgeHasMoved(ledge) {
    if (this.f496C === null) return;
    const same = sameRect([...this.f496C.rect], [...ledge.rect]);
    if (this.sm.cur === ST_JUMP_TO_LEDGE && same) this.handleLedgeMoveDuringJump();
    else if (this.sm.cur === ST_BE_ON_LEDGE && same) this.handleLedgeMoveWhenOnLedge();
  }

  // PetSprite::HandleLedgeMoveDuringJump 0x004BFAF0 (vslot 0x504): not +0x4B7C ->
  // MapAndPlayPetSound(0x20), +0x4B7C = 1, ResetStack(0, 5), SetPlanStepStatus(4). (Dead.)
  handleLedgeMoveDuringJump() {
    if (!this.f4B7C) {
      this.mapAndPlayPetSound(0x20);
      this.f4B7C = 1;
      this.resetStack(0, 5);
      this.setPlanStepStatus(4);
    }
  }

  // PetSprite::HandleLedgeMoveWhenOnLedge 0x004C1360 (vslot 0x508) (dead): not +0x4B7C and +0x496C
  // and +0x4BCC: SetDrawPoint (vslot 0x38) at GetSpriteLocation1(self) + (+0x496C L, T) - (+0x4BCC L,
  // T), +0x4BCC = +0x496C; not +0x4B99: +0x4B99 = 1, EyesSad (0x3C8), MapAndPlayPetSound(0x15),
  // ResetStack(2, 5), SupressNextAutoTransition (0xBC); a dog -> PushDogAction(0x5AE); a cat:
  // percentChance(50) -> PushCatAction(0x585), else PushCatAction(0x3A7), +0x4B98 = 1, +0x4B7C = 1.
  handleLedgeMoveWhenOnLedge() {
    if (this.f4B7C || this.f496C === null || this.f4BCC === null) return;
    let [x, y] = this.getSpriteLocation1(this.sprite);
    x += this.f496C.rect[0] - this.f4BCC.rect[0];
    y += this.f496C.rect[1] - this.f4BCC.rect[1];
    this.f4BCC = this.f496C;
    this.ev('setDrawPoint', x, y);                           // PORT: vslot 0x38 on the pet
    if (this.f4B99) return;
    this.f4B99 = 1;
    this.ev('eyes', 'sad');
    this.mapAndPlayPetSound(0x15);
    this.resetStack(2, 5);
    this.ev('supressNextAutoTransition');
    if (this.getAdjValue(1) !== 0) {
      this.pushDogAction(0x5AE);
      return;
    }
    if (percentChance(this, 0x32)) {
      this.pushCatAction(0x585);
      return;
    }
    this.pushCatAction(0x3A7);
    this.f4B98 = 1;
    this.f4B7C = 1;
  }

  // -- sprites -------------------------------------------------------------------------------------
  // sp vslot 0x1E8 GetActive: AlpoSprite::GetActive 0x00520860 is `return false`; the Kitchen's
  // Sprite_Sink 0x10001900 returns its running byte +0x3C8A (h85A) and Sprite_WinK 0x10001210 its open
  // byte +0x3C68 (h838): the scene behaviour's getActive (scenebeh/Kitchen.js). PORT: other
  // props' and toys' overrides not modelled (false). Replaces goalfilters' stand-in (false).
  getActiveOf(sp) {
    if (isDict(sp) && (sp.pet ?? null) === null) {
      const beh = (this.pet.run.beh ?? {})[sp.id];
      if (beh && typeof beh.getActive === 'function') return !!beh.getActive(this.pet.run, sp);
    }
    return false;
  }

  // The sprite's name string +0x369A (strcmp'ed with "Sink" 0x006280D0): a prop's vars.name (the
  // Kitchen's sink and windows set it). PORT: '' for the rest and for g_EmptySprite / NULL. Replaces
  // goalfilters' stand-in ('').
  getNameOf(sp) {
    if (isDict(sp)) return (sp.vars ?? {}).name ?? '';
    return '';
  }

  // -- misc ----------------------------------------------------------------------------------------
  // PushEventToAllPetz 0x0054B3B0 (cdecl)(EventName, sp1, sp2, exclude): petsensors.js
  // SensorsMixin's (installed first, so this one is only a fallback)
  pushEventToAllPetz(e, sp1, sp2, sp3) {
    SensorsMixin.prototype.pushEventToAllPetz.call(this, e, sp1, sp2, sp3);
  }

  // CharacterSprite::EyesNormal 0x005306E0 (vslot 0x3BC) (petfudge 'normal')
  eyesNormal() {
    this.ev('eyes', 'normal');
  }

  // MSVCRT time(NULL). PORT: the GoalManager's clock (petsensors' timeNow)
  ledgeNow() {
    return typeof this.timeNow === 'function' ? this.timeNow() : this.gm.clock();
  }
}

export const OVERRIDES = ['getActiveOf', 'getNameOf'];

// ------------------------------------------------------------------------------------------------
// States

// StatePrepareForJump::Execute 0x004BE8E0 (state 43): turn to the jump. Locals lo / hi (garbage
// until SetupForJump writes them; PORT: 0) and st = 0.
// Enter: SetHeadTracking(1, +0x4AF0, 0, 0x9C4, 0); unless +0x4B98: (lo, hi, st) = SetupForJump; rot =
// GetSpriteRotation1(self) outside [lo, hi] and a cat: edge 1 / 7 -> PushCatAction(0x142 + (|rot| <
// 0x40)), edge 2 / 6 -> PushCatAction(0x142 + (|rot| >= 0x40)); then crand(100) < 50 ->
// PushUAction(1) (one draw, also when in range and for dogs).
// Tick (also on enter): PopScript; not popped and script end: SetupForJump again; lo <= rot <= hi ->
// NewState(st), else SetPlanStepStatus(4).
export function statePrepareForJump(b, enter, exit) {
  let lo = 0, hi = 0;               // PORT: uninitialised in the original (never read unset here)
  let st = 0;
  if (enter) {
    b.setHeadTracking(1, b.f4AF0, 0, 0x9C4, 0);
    if (!b.f4B98) {
      [lo, hi, st] = b.setupForJump(lo, hi, st);
      const rot = b.getSpriteRotation1(b.sprite);
      if ((rot < lo || rot > hi) && b.getAdjValue(1) === 0) {
        const e = b.f495C;
        if (e === 1 || e === 7) b.pushCatAction(0x142 + (Math.abs(rot) < 0x40 ? 1 : 0));
        else if (e === 2 || e === 6) b.pushCatAction(0x142 + (Math.abs(rot) >= 0x40 ? 1 : 0));
      }
      if (crand(b.rng, 100) < 0x32) b.pushUAction(1);
    }
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  [lo, hi, st] = b.setupForJump(lo, hi, st);
  const rot = b.getSpriteRotation1(b.sprite);
  if (lo <= rot && rot <= hi) {
    b.newState(st);
    return;
  }
  b.setPlanStepStatus(4);
}

// StateJumpToLedge::Execute 0x004BF810 (state 47). Enter: b7 = MapFromUBall(7); (bp, loc, dir,
// delta) = GetOrientationInfo(b7, +0x4AF0); narrow = ledge R - L < 0x32; a cat: PushCatAction(0x3A6),
// PushScriptElements(alignFudgeBallToPtSetup(0, +0x3CD4), alignBallToPtSetup(b7, loc), END),
// PushCatAction(narrow ? 0x589 : 0x11E); a dog: the same elements, PushDogAction(0x63B).
// PetGetsTiredAndHungry(2, 1) (draws); +0x4BCC = +0x496C; +0x4B80/+0x4B84 = loc; +0x4B7C = 0. Tick
// (also on enter): PopScript; not popped: cue 0 -> IsShelfHere0 (vslot 0x354) -> +0x3B8C =
// g_Case_ptr, +0x3B90 = 0 (-1 for NULL), +0x3B7C = 1; then bp = GetBallPoint(MapFromUBall(7)), the
// draw rect (GetSpriteDrawRect1) moved by (+0x4B80, +0x4B84) - bp (SetDrawRect). Script end ->
// SetPlanStepStatus(3).
export function stateJumpToLedge(b, enter, exit) {
  if (enter) {
    const b7 = b.mapFromUBall(7);
    const [, loc] = b.getOrientationInfo(b7, b.f4AF0);
    const L = b.f496C.rect;
    const narrow = L[2] - L[0] < 0x32;
    if (b.getAdjValue(1) === 0) {
      b.pushCatAction(0x3A6);
      b.vm.pushScriptElements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4,
        V_ALIGN_BALL_TO_PT_SETUP, b7, loc[0], loc[1], END);
      b.pushCatAction(narrow ? 0x589 : 0x11E);
    } else {
      b.vm.pushScriptElements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4,
        V_ALIGN_BALL_TO_PT_SETUP, b7, loc[0], loc[1], END);
      b.pushDogAction(0x63B);
    }
    b.petGetsTiredAndHungry(2, 1);
    b.f4BCC = b.f496C;
    b.f4B80 = [loc[0], loc[1]];                              // +0x4B80 / +0x4B84
    b.f4B7C = 0;
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    if (b.isShelfHere()) {
      const c = b.gCasePtr();
      b.f3B8C = c;                                           // XTSmartPtr +0x3B80
      b.f3B90 = c != null ? 0 : -1;
      b.f3B7C = 1;
    }
    const [bx, by] = b.getBallPoint(b.sprite, b.mapFromUBall(7));
    const rr = b.getSpriteDrawRect1(b.sprite);
    const dx = b.f4B80[0] - bx;
    const dy = b.f4B80[1] - by;
    b.setDrawRect([rr[0] + dx, rr[1] + dy, rr[2] + dx, rr[3] + dy]);
  }
  if (r & 1) b.setPlanStepStatus(3);
}

// StateBeOnLedge::Execute 0x004BFBF0 (state 48; 5521 bytes). Locals: sink = active goal == 0x56
// SinkDrink, gravity = == 0x21 GravityGame, fits / turn / neutral8 = 0.
// Enter: active goal priority < 100 -> 100; +0x4B98 = +0x4B99 = 0; +0x4B9A = ledge R - L < 0x32;
// +0x4B7C = 0; +0x3EA4 = 1; +0x4BA0 = +0x4BA4 = 0; +0x4B9C = GetSpriteRotation1(self) > 0 ? 0x40 :
// -0x40; +0x4BBC = NULL; +0x4BCC = +0x496C; +0x367C = +0x4BCC; its +0x2C++.
// Exit: +0x4BBC = NULL; +0x367C's +0x2C--; +0x367C = NULL; StopAnySocialDiversion.
// Tick (also on enter): not sink -> Fudger +0x1E0 SetFudgerNow(+0x4B9C); PopScript (popped ->
// return); d = GetDrawRect().B - ledge T - 0x14; not +0x4B98 and |d| > 5: the draw rect
// (GetSpriteDrawRect1) moves by +1 (d <= 0) / -1 (d < 0x14) / -d, SetDrawRect. +0x4B98 and cue 0 ->
// +0x4B7C = 1. Cue 3: held = +0x330C, DetachSprites(-1, 0x29A); held and +0x4B34 == 0x50: v = 0x32
// (+0x1E for a mouse), a = rand2(0x60, 0x80) * PickFrom2(1, -1), held SetVelocity (vslot
// 0x29C)(ProjectPoint((0, 0), a, v)). Script end: beOnLedgeScriptEnd (its Sink search may clear the
// local sink, [esp+0x11], which the common part reads too); then (and when the script runs)
// beOnLedgeMid.
export function stateBeOnLedge(b, enter, exit) {
  if (enter) {
    const g = b.gm.activeGoalToken();
    if (g.priority < 100) g.priority = 100;
    b.f4B98 = 0;
    b.f4B99 = 0;
    const L = b.f496C.rect;
    b.f4B9A = L[2] - L[0] < 0x32 ? 1 : 0;
    b.f4B7C = 0;
    b.f3EA4 = 1;
    const rot = b.getSpriteRotation1(b.sprite);
    b.f4BA0 = 0;
    b.f4BA4 = 0;
    b.f4B9C = rot > 0 ? 0x40 : -0x40;
    b.f4BBC = null;
    b.f4BCC = b.f496C;
    b.f367C = b.f4BCC;
    b.f4BCC.f2C += 1;
  }
  if (exit) {
    b.f4BBC = null;
    if (b.f367C !== null) b.f367C.f2C -= 1;
    b.f367C = null;
    b.stopAnySocialDiversion();
    return;
  }
  let sink = b.gm.activeGoalToken().goal === GOAL_SINK_DRINK;
  if (!sink) b.ev('fudger.setNow', 0x1E0, b.f4B9C);           // Fudger::SetFudgerNow 0x00443F50
  const [popped, r] = b.popScript();
  if (popped) return;
  // GetDrawPoint (vslot 0x34) is called here and its result not read
  const L = b.f496C.rect;
  const d = b.pet.s.rect[3] - L[1] - 0x14;                   // vslot 0x28 GetDrawRect().B
  if (!b.f4B98 && Math.abs(d) > 5) {
    const rr = [...b.getSpriteDrawRect1(b.sprite)];
    if (d < 0x14) {
      const s = d <= 0 ? 1 : -1;
      rr[1] += s;
      rr[3] += s;
    } else {
      rr[1] -= d;
      rr[3] -= d;
    }
    b.setDrawRect(rr);
  }
  if (b.f4B98 && b.cued(0)) b.f4B7C = 1;
  if (b.cued(3)) {
    const held = b.vmSprite330C();
    b.detachSprites(-1, 0x29A);
    if (held != null && b.f4B34 === 0x50) {
      const v = 0x32 + (b.isThisAMouse(held) ? 0x1E : 0);
      let a = rand2(b, 0x60, 0x80);
      a *= pickFrom2(b, 1, -1);
      const [vx, vy] = projectPoint([0, 0], a, v);           // ProjectPoint 0x0046BDA0
      b.setSpriteVelocity(held, vx, vy);                     // held vslot 0x29C
    }
  }
  if (r & 1) {
    let ret;
    [ret, sink] = beOnLedgeScriptEnd(b, sink);
    if (ret) return;
  }
  beOnLedgeMid(b, sink);
}

// StateBeOnLedge's script end (0x004BFEE3) -> [true when the state returns, false to go on to the
// common part beOnLedgeMid 0x004C0A75; sink as the Sink search left it].
// PushEventToAllPetz(0x23, g_EmptySprite, self, self). Not gravity: neutral8 = +0x302C ==
// MapFromUNeutral(8); p = GetBallPointAfterSimulation(MapFromUBall(4), neutral8 ? -1 :
// MapFromUAction(0x44), MapFromUAction(4), GetSpriteRotation1(self), (+0x4B80, +0x4B84), -1); fits =
// +0x4B9C > 0 ? p.x > ledge L + 0x32 : p.x < ledge R - 0x32. Sink: sinkSearch (0x004BFFD9..0x004C02FE:
// sink, turn, fits, +0x4BBC, +0x4AF0).
// +0x4B98 -> SetPlanStepStatus(3), return. +0x4B99 and a cat -> +0x4B98 = 1, PushCatAction(0x58A),
// tail. Gravity -> gravityOnLedge (returns). Sink -> sinkOnLedge (0x004C0516; returns unless turn or
// fits). Else the general choice:
//  +0x4904 == -1 (not carrying): a cat: crand(100) < (narrow ? 5 : 0x14) -> jump down; a dog:
//    crand(100) < 50 -> jump down. Narrow and a cat: crand(100) < 50 ? LookAtUser :
//    LookAtRandomPoint, PushCatAction(0x585) x 5. (Sink: turn -> PushCatAction(0x67A), fits ->
//    PushUAction(4).) A cat: crand(100) < 0x19 and fits -> (not neutral8 -> PushUAction(0x44)),
//    PushUAction(4); else PushUAction(0x1A5), +0x4B99 = 0. A dog: m = MapTraitToRange(3, 0, 100),
//    PushDogAction(0x5AD + (crand(100) >= m)), +0x4B99 = 0.
//  carrying -> jump down.
// Jump down (0x004C0984): the jump-down elements; a cat: PushCatAction(narrow ? 0x58A : 0x149),
// +0x4B98 = 1; a dog: not carrying and crand(100) >= MapTraitToRange(3, 0x32, 100) ->
// PushDogAction(0x631) (no +0x4B98); else PushDogAction(0x63C), +0x4B98 = 1.
// Tail (0x004C0A5E): PopScript; popped -> return.
function beOnLedgeScriptEnd(b, sink) {
  b.pushEventToAllPetz(0x23, EMPTY, b.sprite, b.sprite);
  const gravity = b.gm.activeGoalToken().goal === GOAL_GRAVITY_GAME;
  let turn = false;
  let neutral8 = false;
  let fits = false;
  const L = b.f496C.rect;
  if (!gravity) {
    neutral8 = b.vm.startPose === b.mapFromUNeutral(8);       // +0x302C
    const ua0 = neutral8 ? -1 : b.mapFromUAction(0x44);
    const rot = b.getSpriteRotation1(b.sprite);
    const ua4 = b.mapFromUAction(4);
    const ball4 = b.mapFromUBall(4);
    const [px] = b.getBallPointAfterSimulation(ball4, ua0, ua4, rot, [b.f4B80[0], b.f4B80[1]], -1);
    if (b.f4B9C > 0) fits = px > L[0] + 0x32;
    else fits = px < L[2] - 0x32;
  }
  if (sink) [sink, turn, fits] = sinkSearch(b, fits);
  if (b.f4B98) {
    b.setPlanStepStatus(3);
    return [true, sink];
  }
  const cat = b.getAdjValue(1) === 0;
  if (b.f4B99 && cat) {
    b.f4B98 = 1;
    b.pushCatAction(0x58A);
    return [tail(b), sink];
  }
  if (gravity) {
    gravityOnLedge(b);
    return [true, sink];
  }
  if (sink && sinkOnLedge(b, turn, fits)) return [true, sink];
  return [beOnLedgeGeneral(b, sink, turn, fits, neutral8, cat), sink];
}

// StateBeOnLedge's Sink search (0x004BFFD9..0x004C02FE; SinkDrink only) -> [sink, turn, fits].
// loc = GetSpriteLocation1(self); Area_CollectHosts 0x0048B340(g_CurrentArea, list, AdjMatch(adj 0 ==
// 5), 0, 0); the first entry whose name +0x369A is "Sink" (strcmp with 0x006280D0; the loop stops once
// one is found) -> found, none -> sink = 0. +0x4BBC = found (NULL when none). p =
// GetSpriteLocation1(found) (NULL: the pet's own); +0x4AF0 vslot 0x38 at p. rot =
// GetSpriteRotation1(self). The sink to the right (loc.x < p.x): rot > 0 -> turn = 1, else fits =
// fits and (p.x - loc.x) > +0x3E08 * 1.5 (k_d1_5 0x0059BF40, fcompp); else (loc.x >= p.x): rot < 0 ->
// turn = 1, else fits = fits and (loc.x - p.x) > +0x3E08 * 1.5. No draws.
function sinkSearch(b, fits) {
  let sink = true;
  let turn = false;
  const [lx] = b.getSpriteLocation1(b.sprite);
  const run = b.pet.run;
  const lst = [];
  getHostList(areaHost(run), lst, new AdjMatch(M_ALL, [[ADJ_TYPE, T_EQ, TYPE_ACTIVE_PROP]]), 0, run);
  let found = null;
  for (const sp of lst) {
    if (found !== null) break;
    if (b.getNameOf(sp) === SINK_NAME) found = sp;
  }
  if (found === null) sink = false;
  b.f4BBC = found;                                           // XTSmartPtr +0x4BB0
  const [px, py] = b.getSpriteLocation1(found);
  b.f4AF0.place(px, py);                                     // +0x4AF0 vslot 0x38
  const rot = b.getSpriteRotation1(b.sprite);
  if (lx < px) {
    if (rot > 0) turn = true;
    else fits = fits && (px - lx) > b.f3E08 * 1.5;
  } else if (rot < 0) turn = true;
  else fits = fits && (lx - px) > b.f3E08 * 1.5;
  return [sink, turn, fits];
}

// StateBeOnLedge's SinkDrink part (0x004C0516) -> false to go on to the general choice (turn or fits:
// it turns with PushCatAction(0x67A) / walks with PushUAction(4) towards the sink), else true (the
// state returns).
// +0x4BBC (the sink) not GetActive (vslot 0x1E8: the water is off) -> ResetStack(0, 5), the jump-down
// elements, PushCatAction(0x149), +0x4B98 = 1, PopScript, return. Turn or fits -> false. Else
// +0x3EA4 = 0 and by +0x4BA4:
//  0: +0x4924 = 0 (no HandleCaseZSort); +0x4B34 = 0x45 when g_ShlGlobals+0x30 and (GetIsAdult (vslot
//     0x468) or crand(100) >= 50: a draw only for a kitten), else 0x46; +0x3CCC / +0x3CD0 =
//     GetSpriteLocation1(+0x4AF0) (the sink's location, put there by the search);
//     PushScriptElements(setFudgerRate(0, 0x7D0), setFudgerTarget(0, GetSpriteRotation1(self)),
//     alignBallToPtSetup(MapFromUBall(6), ledge L, ledge T), END) (the hop to the ledge's left end);
//     PushUAction(+0x4B34); +0x4BA4++.
//  1: +0x4924 = 1; PushCatAction(0x665) (the drink); +0x4BA4++.
//  2: the jump-down elements; PushCatAction(0x149); +0x4B98 = 1 (no ++).
//  other: nothing.
// Then PopScript (0x004C074C).
function sinkOnLedge(b, turn, fits) {
  if (!b.getActiveOf(b.f4BBC)) {
    b.resetStack(0, 5);
    b.pushJumpDown();
    b.pushCatAction(0x149);
    b.f4B98 = 1;
    b.popScript();
    return true;
  }
  if (turn || fits) return false;
  b.f3EA4 = 0;
  const s = b.f4BA4;
  if (s === 0) {
    b.f4924 = 0;
    if (b.shl30() && (b.getIsAdult() || crand(b.rng, 100) >= 0x32)) b.f4B34 = 0x45;
    else b.f4B34 = 0x46;
    const [x, y] = b.getSpriteLocation1(b.f4AF0);
    b.f3CCC = [x, y];
    const rot = b.getSpriteRotation1(b.sprite);
    const ball6 = b.mapFromUBall(6);
    const L = b.f496C.rect;
    b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, rot,
      V_ALIGN_BALL_TO_PT_SETUP, ball6, L[0], L[1], END);
    b.pushUAction(b.f4B34);
    b.f4BA4 += 1;
  } else if (s === 1) {
    b.f4924 = 1;
    b.pushCatAction(0x665);
    b.f4BA4 += 1;
  } else if (s === 2) {
    b.pushJumpDown();
    b.pushCatAction(0x149);
    b.f4B98 = 1;
  }
  b.popScript();
  return true;
}

// StateBeOnLedge's general choice (0x004C0760; see beOnLedgeScriptEnd) -> true when the state returns
// (the tail's PopScript popped)
function beOnLedgeGeneral(b, sink, turn, fits, neutral8, cat) {
  const rng = b.rng;
  let jump = b.f4904 !== -1;
  if (!jump) {
    if (cat && crand(rng, 100) < (b.f4B9A ? 5 : 0x14)) jump = true;
    else if (b.getAdjValue(1) === 1 && crand(rng, 100) < 0x32) jump = true;
  }
  if (!jump) {
    if (b.f4B9A && cat) {
      if (crand(rng, 100) < 0x32) b.lookAtUser();
      else b.lookAtRandomPoint();
      for (let k = 0; k < 5; k++) b.pushCatAction(0x585);
    } else if (sink) {
      if (turn) b.pushCatAction(0x67A);
      else if (fits) b.pushUAction(4);
    } else if (cat && crand(rng, 100) < 0x19 && fits) {
      if (!neutral8) b.pushUAction(0x44);
      b.pushUAction(4);
    } else if (cat) {
      b.pushUAction(0x1A5);
      b.f4B99 = 0;
    } else {
      const m = b.mapTraitToRange(3, 0, 100);
      b.pushDogAction(0x5AD + (crand(rng, 100) >= m ? 1 : 0));
      b.f4B99 = 0;
    }
    return tail(b);
  }
  b.pushJumpDown();
  if (cat) {
    b.pushCatAction(b.f4B9A ? 0x58A : 0x149);
    b.f4B98 = 1;
    return tail(b);
  }
  if (b.f4904 === -1) {
    const m = b.mapTraitToRange(3, 0x32, 100);
    if (crand(rng, 100) >= m) {
      b.pushDogAction(0x631);
      return tail(b);
    }
  }
  b.pushDogAction(0x63C);
  b.f4B98 = 1;
  return tail(b);
}

// 0x004C0A5E: PopScript; popped -> the state returns (true)
function tail(b) {
  const [popped] = b.popScript();
  return popped;
}

// StateBeOnLedge's GravityGame part (0x004C0352; table 0x004C1184): +0x3EA4 = 0; +0x4BA0 == 0:
// +0x4B20 = GetWhatThisSpriteIsHolding1(self), NULL -> g_EmptySprite and +0x4BA0 = 3. By +0x4BA0: 0
// LookForward, Fudger +0x4C0 SetAimTarget(-0x32), Fudger +0x578 SetAimTarget(rand2(-0x14, 0x14)),
// PushUAction(1), crand(100) < 50 -> +0x4BA0++; 1 +0x4B34 = PickFrom3(0x4E, 0x4F, 0x50),
// PushUAction(+0x4B34), +0x4BA0++; 2 LookAtSprite1(+0x4B20), PushUAction(1), crand(100) < 50 ->
// +0x4BA0++; 3 the jump-down elements, PushCatAction(0x149), +0x4B98 = 1; other: nothing. Then
// PopScript.
function gravityOnLedge(b) {
  const rng = b.rng;
  b.f3EA4 = 0;
  if (b.f4BA0 === 0) {
    b.f4B20 = b.getWhatThisSpriteIsHolding1(b.sprite);
    if (b.f4B20 == null) {
      b.f4B20 = EMPTY;
      b.f4BA0 = 3;
    }
  }
  const s = b.f4BA0;
  if (s === 0) {
    b.lookForward();
    b.ev('fudger.setAimTarget', 0x4C0, -0x32);              // Fudger::SetAimTarget 0x00444020
    b.ev('fudger.setAimTarget', 0x578, rand2(b, -0x14, 0x14));
    b.pushUAction(1);
    if (crand(rng, 100) < 0x32) b.f4BA0 += 1;
  } else if (s === 1) {
    b.f4B34 = pickFrom3(b, 0x4E, 0x4F, 0x50);
    b.pushUAction(b.f4B34);
    b.f4BA0 += 1;
  } else if (s === 2) {
    b.lookAtSprite1(b.f4B20);
    b.pushUAction(1);
    if (crand(rng, 100) < 0x32) b.f4BA0 += 1;
  } else if (s === 3) {
    b.pushJumpDown();
    b.pushCatAction(0x149);
    b.f4B98 = 1;
  }
  b.popScript();
}

// StateBeOnLedge 0x004C0A75 (after the script ran, or after the script-end choice).
// Sink and +0x4BBC and not its GetActive (vslot 0x1E8): not +0x4B98 -> ResetStack(0, 5), the
// jump-down elements, PushCatAction(0x149); +0x4B98 = 1; return.
// +0x3EAC != -1 (the event HandleOnLedge 0x0049CB60 stored at +0x3EA8) and ftol(difftime(now,
// +0x3ED0)) < 5 and its type == 0xE and its sprite +0x3EBC with adj 0x12 == 100 or adj 2 == 0x25:
// ResetStack(2, 5), PushUAction(0x1DA), the jump-down elements, a cat PushCatAction(narrow ? 0x58A :
// 0x149) / a dog PushDogAction(0x63C), +0x4B98 = 1, +0x3EA8 = EventToken(-1) (g_EmptySprite).
// Sink -> return. +0x4BBC: crand(100) < 1 -> +0x4BBC = NULL; still set -> return. Else
// Host::GetHostList(area, AdjMatch(adj 0 == 5), 0): the first with GetActive (vslot 0x1E8) == 1 (and
// != +0x4BBC) -> +0x4BBC; found: EyesNormal (vslot 0x3BC), LookAtSprite1(+0x4BBC).
function beOnLedgeMid(b, sink) {
  if (sink && b.f4BBC !== null && !b.getActiveOf(b.f4BBC)) {
    if (!b.f4B98) {
      b.resetStack(0, 5);
      b.pushJumpDown();
      b.pushCatAction(0x149);
    }
    b.f4B98 = 1;
    return;
  }
  if (b.f3EAC !== -1 && Math.trunc(b.ledgeNow() - b.f3ED0) < 5 && b.f3EAC === 0xE
      && b.f3EBC !== null && (b.getAdjValueOf(b.f3EBC, 0x12) === 0x64
                              || b.getAdjValueOf(b.f3EBC, 2) === 0x25)) {
    b.resetStack(2, 5);
    b.pushUAction(0x1DA);
    b.pushJumpDown();
    if (b.getAdjValue(1) === 0) b.pushCatAction(b.f4B9A ? 0x58A : 0x149);
    else b.pushDogAction(0x63C);
    b.f4B98 = 1;
    b.f3EAC = -1;                                            // EventToken(-1), g_EmptySprite
    b.f3EBC = EMPTY;
  }
  if (sink) return;
  if (b.f4BBC !== null) {
    if (crand(b.rng, 100) < 1) b.f4BBC = null;
    if (b.f4BBC !== null) return;
  }
  const run = b.pet.run;
  const lst = [];
  getHostList(areaHost(run), lst, new AdjMatch(M_ALL, [[ADJ_TYPE, T_EQ, TYPE_ACTIVE_PROP]]), 0, run);
  for (const sp of lst) {
    if (b.f4BBC !== null) break;
    if (b.getActiveOf(sp) && sp !== b.f4BBC) b.f4BBC = sp;
  }
  if (b.f4BBC !== null) {
    // (unreachable in the port: GetActive is goalfilters' false)
    b.ev('log', `>>>>>>> looking at active sprite ${b.f4BBC?.id ?? b.f4BBC} `);
    b.eyesNormal();
    b.lookAtSprite1(b.f4BBC);
  }
}

// StateDroppedOntoLedge::Execute 0x004C1580 (state 0x31 = 49). StateDropped 0x004A5170 enters it
// (0x004A5B00, pethand.js) when the user lets go of the pet over a ledge: GetLedgeNearby (vslot
// 0x958) gave +0x496C, a non-empty pets-allowed (+0x29) ledge, the pet is no newborn and carries
// nothing (+0x4904 == -1); the pet joined the ledge's +0x1C list. Goal processing is still off
// (StateHeld turned it off).
// Enter: Fudger +0x1E0 SetFudgerNow(GetSpriteRotation1(self) >= 0 ? 0x40 : -0x40) (>= here,
// StateBeOnLedge uses >); +0x3CCC = GetBallPoint(MapFromUBall(8)).x, +0x3CD0 = ledge T;
// PushScriptElements(alignBallToPtSetup(MapFromUBall(4), +0x3CCC, +0x3CD0), END); PushUAction(0x7D).
// Exit: nothing.
// Tick (also on enter): PopScript (vslot 0x484); popped -> return. Cue 1: p =
// GetBallPoint(MapFromUBall(4)); the draw rect (GetSpriteDrawRect1) moved by (+0x3CCC, +0x3CD0) - p,
// SetDrawRect (vslot 0x2C). Then SetHeadTracking(0, NULL, 0, 0x9C4, 0) and SetHeadTarget (vslot
// 0xC4)(GetSpriteLocation1(self) + (0, 0x3E8), 0) (looks down) every tick.
// Script end: GoalManager +0x20 = 1 (goal processing on, a plain byte write: not SetGoalProcessing);
// active goal 5 BeOnLedge at priority 100 -> DeleteGoal(0, true) (vslot 0x24); AddGoal (vslot
// 0x10)(GoalToken(5, 100, g_EmptySprite, g_EmptySprite, 1, -1, -1)): PlanBeOnLedge with a28 == 1 goes
// straight to 2.0 BeOnLedge1(+0x496C) (state 0x30).
// No draws of its own (the VM's and AddGoal's).
export function stateDroppedOntoLedge(b, enter, exit) {
  if (enter) {
    const rot = b.getSpriteRotation1(b.sprite);
    b.ev('fudger.setNow', 0x1E0, rot >= 0 ? 0x40 : -0x40);   // Fudger::SetFudgerNow 0x00443F50
    const [x] = b.getBallPoint(b.sprite, b.mapFromUBall(8));
    b.f3CCC = [x, b.f496C.rect[1]];                          // +0x3CCC / +0x3CD0
    const ball4 = b.mapFromUBall(4);
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, ball4, b.f3CCC[0], b.f3CCC[1], END);
    b.pushUAction(0x7D);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(1)) {
    const [bx, by] = b.getBallPoint(b.sprite, b.mapFromUBall(4));
    const rr = b.getSpriteDrawRect1(b.sprite);
    const dx = b.f3CCC[0] - bx;
    const dy = b.f3CCC[1] - by;
    b.setDrawRect([rr[0] + dx, rr[1] + dy, rr[2] + dx, rr[3] + dy]);
  }
  b.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
  const [x, y] = b.getSpriteLocation1(b.sprite);
  b.ev('setHeadTarget', x, y + 0x3E8, 0);                    // vslot 0xC4
  if (r & 1) {
    const gm = b.gm;
    gm.processing = true;                                     // GoalManager +0x20 = 1
    const g = gm.activeGoalToken();
    if (g.goal === GOAL_BE_ON_LEDGE && g.priority === 100) gm.deleteGoal(0, true);
    gm.addGoal(new GoalToken(GOAL_BE_ON_LEDGE, 100, EMPTY, EMPTY, 1, -1, -1));
  }
}

export const STATES = { [ST_PREPARE_FOR_JUMP]: statePrepareForJump, [ST_JUMP_TO_LEDGE]: stateJumpToLedge,
  [ST_BE_ON_LEDGE]: stateBeOnLedge, [ST_DROPPED_ONTO_LEDGE]: stateDroppedOntoLedge };

// ------------------------------------------------------------------------------------------------
// Plans

// PlanBeOnLedge::Execute 0x004F1570 (plan 5; sp1 g_EmptySprite (an area ledge) or a sprite with its
// own Ledge +0x3678; a28 == 1: already on +0x496C; a2c == 0: done once up; +0x6E byte "jumped", +0xBC
// the edge, +0xCC ledge1; table 0x004F1BF0, step fields 0..0xC).
// Status 0: status 1, +0x6E = 0; a28 == 1 -> ledge1 = +0x496C, +0x6E = 1, SetupGoToStep(8), return.
//  0.0 sink = active goal == 0x56. sp1 empty: all = !(active goal == 0x21 or sink or a dog); list =
//      GetLedgeList(all, false); empty -> fail; sink: count - 1 < 1 -> fail, else list[1]; else
//      list[crand(count)] (one draw) -> ledge1. sp1 given: its +0x3678 +0x29 == 0 -> fail; ledge1 =
//      sp1+0x3678 (NULL -> fail). ResetLocomoteVariables0; (e, pt, a, b) = TryToTargetAnEdge6(8, 1,
//      ledge1); +0xBC = e, 0 -> fail; +0x3D64 = a, +0x3D68 = b; sink -> +0x3D78 = 1, else +0x3D74 =
//      crand(100) < 50; +0x4AF0 at ((R - L) / 2, T + 0x28) (half the width, not the centre: kept); [ORIG-BUG OB-31]
//      +0x3DE8 = +0x4AF0; LocomoteToPoint2(pt).
//  0.1 / 1.1 sp1 given with a Ledge whose rect differs from ledge1's -> SetupGoToStep(0).
//  1.0 sp1 empty -> JumpToLedge2(ledge1, +0xBC); else +0x3B8C = sp1, +0x3B90 = 3 (-1 NULL),
//      JumpToSpriteLedge2(sp1, +0xBC); +0x6E = 1.
//  1.2 a2c == 0 -> HandleRewarded(active goal sp1, g_EmptySprite, 1, 0) + PlanSuccess.
//  2.0 +0x6E == 0 -> fail; +0x6E = 0; sp1 empty -> BeOnLedge1(ledge1), else SitOnSpriteLedge1(sp1).
//  3.0 reward + success.
// Tail (plan unchanged): phase 1, sp1 not g_Case_ptr and IsSpriteInContainer1(sp1) -> fail; phase 2
// -> status 5 + UpdatePlan; phase 3 -> fail.
export function planBeOnLedge(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6E = 0;
    if (pt.a28 === 1) {
      pt.ledge1 = b.f496C;
      pt.f6E = 1;
      gm.setupGoToStep(pt, 8);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    const g = gm.activeGoalToken();
    const sink = g.goal === GOAL_SINK_DRINK;
    if (sp1 === EMPTY) {
      const gravity = gm.activeGoalToken().goal === GOAL_GRAVITY_GAME;
      const all = !(gravity || sink || b.getAdjValue(1) === 1);
      const lst = b.getLedgeList(all, false);               // 0x004F169B: the argument it does not read [ORIG-BUG OB-480]
      const n = lst.length;
      if (n === 0) {
        gm.planFailure();
        return;
      }
      if (sink) {
        if (n - 1 < 1) {
          gm.planFailure();
          return;
        }
        pt.ledge1 = lst[1];
      } else {
        pt.ledge1 = lst[crand(b.rng, n)];
      }
    } else {
      const own = b.ownLedgeOf(sp1);
      if (own === null || !own.f29) {           // NULL: the original reads +0x29 of NULL
        gm.planFailure();
        return;
      }
      pt.ledge1 = own;
      if (pt.ledge1 === null) {
        gm.planFailure();
        return;
      }
    }
    b.resetLocomoteVariables0();
    const [e, p, a, bb] = b.tryToTargetAnEdge6(8, 1, pt.ledge1);
    pt.fBC = e;
    if (e === 0) {
      gm.planFailure();
      return;
    }
    b.f3D64 = a;
    b.f3D68 = bb;
    if (sink) b.f3D78 = 1;
    else b.f3D74 = crand(b.rng, 100) < 0x32 ? 1 : 0;
    const r = pt.ledge1.rect;
    b.f4AF0.place(cdiv(r[2] - r[0], 2), r[1] + 0x28);
    b.f3DE8 = b.f4AF0;                                       // XTSmartPtr +0x3DDC
    b.locomoteToPoint2(p[0], p[1]);
  } else if (s === 1 || s === 5) {
    if (sp1 !== EMPTY) {
      const own = b.ownLedgeOf(sp1);
      if (own !== null && !sameRect([...pt.ledge1.rect], [...own.rect])) {
        gm.setupGoToStep(pt, 0);
        return;
      }
    }
  } else if (s === 4) {
    if (sp1 === EMPTY) {
      b.jumpToLedge2(pt.ledge1, pt.fBC);
    } else {
      b.f3B8C = sp1;                                         // XTSmartPtr +0x3B80
      b.f3B90 = sp1 !== null ? 3 : -1;
      b.jumpToSpriteLedge2(sp1, pt.fBC);
    }
    pt.f6E = 1;
  } else if (s === 6) {
    if (pt.a2c === 0) {
      rewardAndSucceed(b);
      return;
    }
  } else if (s === 8) {
    if (!pt.f6E) {
      gm.planFailure();
      return;
    }
    pt.f6E = 0;
    if (sp1 === EMPTY) b.beOnLedge1(pt.ledge1);
    else b.sitOnSpriteLedge1(sp1);
  } else if (s === 12) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && sp1 !== b.gCasePtr() && b.isSpriteInContainer1(sp1)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanSinkDrink::Execute 0x00504FE0 (plan 0x50; byte table 0x00505144, dword table 0x00505130). DEAD:
// registered (SBehaviorRegistry::RegisterDefaultPlans 0x004B0029) but no goal sets plan 0x50
// (GoalSinkDrink uses plan 5 BeOnLedge); transcribed for completeness.
// Status 0 -> 1. 0.0 ResetDockingVariables0, Fudger +0x20C8 SetFudgerNow(100), +0x3CB8 =
// MapFromUBall(0x19), +0x3C88 = GetSpriteRotation1(self), +0x3D81 = 1, BounceDockToSprite2(sp1, -1).
// 1.0 PlayCatAction4(0x660, 0, sp1, sp2). 2.0 PlayCatAction4(0x149, 0, sp1, sp2). 3.0
// HandleRewarded(active goal sp1, g_EmptySprite, 1, 0) + PlanSuccess. Tail (plan unchanged): phase 2
// status 5 + UpdatePlan, phase 3 PlanFailure. No draws of its own.
export function planSinkDrink(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);                      // Fudger::SetFudgerNow 0x00443F50
    b.f3CB8 = b.mapFromUBall(0x19);
    b.f3C88 = b.getSpriteRotation1(b.sprite);
    b.f3D81 = 1;
    b.bounceDockToSprite2(pt.sp1, -1);
  } else if (s === 4) {
    b.playCatAction4(0x660, 0, pt.sp1, pt.sp2);
  } else if (s === 8) {
    b.playCatAction4(0x149, 0, pt.sp1, pt.sp2);
  } else if (s === 12) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

export const PLANS = { [PLAN_BE_ON_LEDGE]: planBeOnLedge, [PLAN_SINK_DRINK]: planSinkDrink };

// ------------------------------------------------------------------------------------------------
// Goals

// GoalBeOnLedge::Execute 0x004D52B0: **+0x139 = 0**. Status 0: +0x138 = 1, plan 5, plan sp2 = goal
// sp1, plan a2c = 1, plan a28 = goal a28. 3 -> 5. 4: the active goal's plan step (+0x78) == 3 (the
// walk failed) -> 5; else ++(+0x134) > 3 -> 5, else restart (active status 0 + UpdateGoals). No draws.
export function goalBeOnLedgeExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_BE_ON_LEDGE;
    g.pt.sp2 = g.p1;
    g.pt.a2c = 1;
    g.pt.a28 = g.a28;
  } else if (g.status === 3) {
    g.status = 5;
  } else if (g.status === 4) {
    if (b.gm.activeGoalToken().pt.step === 3) {
      g.status = 5;
      return;
    }
    g.f134 += 1;
    if (g.f134 > 3) {
      g.status = 5;
      return;
    }
    restartGoal(b);
  }
}

// GoalGravityGame::Execute 0x004DCA80 (cats; sp1 a toy): +0x139 = 1. Status 0: sp1 in a strong
// container (vslot 0x360) -> 5; mode +0x3C = 0 when sp1 is in a container (0x35C), 2 when this pet
// holds it (+0x330C == sp1), else 1. Mode 0: +0x138 = 0, plan 0x61 SwatSprite. 1: plan 0x54
// SnagHangFromSprite when CanISnagHang (vslot 0x3A0) and sp1 is held by the cursor (0x334) and
// g_ShlGlobals+0x30, else 0x41 PickUpSprite; plan a28 = a2c = 0. 2: +0x138 = 1, plan 5 BeOnLedge,
// plan a28 = 0, plan sp1 = g_EmptySprite (the toy is carried up). Status 3: mode >= 2: crand(100) >=
// 80 -> 5 (one draw), else restart; mode < 2 -> restart (active status 0 + UpdateGoals). 4 -> 5.
export function goalGravityGameExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    const sp1 = g.sp1;
    if (b.isSpriteInStrongContainer1(sp1)) {
      g.status = 5;
      return;
    }
    if (b.isSpriteInContainer1(sp1)) g.f3C = 0;
    else if (b.vmSprite330C() === sp1) g.f3C = 2;
    else g.f3C = 1;
    const m = g.f3C;
    if (m === 0) {
      g.f138 = 0;
      g.pt.plan = PLAN_SWAT_SPRITE;
    } else if (m === 1) {
      if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(sp1) && b.vm.env.shl30) g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      else g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else if (m === 2) {
      g.f138 = 1;
      g.pt.plan = PLAN_BE_ON_LEDGE;
      g.pt.a28 = 0;
      g.pt.sp1 = EMPTY;
    }
  } else if (g.status === 3) {
    if (g.f3C >= 2 && crand(b.rng, 100) >= 0x50) {
      g.status = 5;
      return;
    }
    restartGoal(b);
  } else if (g.status === 4) {
    g.status = 5;
  }
}

// GoalSinkDrink::Execute 0x004E8720 (cats; sp1 the Kitchen sink, Filter 0x004E8250 on its event 0x11
// when the water runs): +0x139 = 0. Status 0: +0x138 = 1, DetachSprites(-1, 0x29A) (vslot 0x3A4), plan
// 5 BeOnLedge, plan sp1 = g_EmptySprite (an area ledge: PlanBeOnLedge 0.0 takes the second
// pets-allowed one), plan a28 = 0. 3 / 4 -> 5. 1, 2, 5: nothing. No draws of its own.
export function goalSinkDrinkExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    b.detachSprites(-1, 0x29A);
    g.pt.plan = PLAN_BE_ON_LEDGE;
    g.pt.sp1 = EMPTY;
    g.pt.a28 = 0;
  } else if (g.status > 2 && g.status <= 4) {
    g.status = 5;
  }
}

export const GOAL_EXECUTES = { [GOAL_BE_ON_LEDGE]: goalBeOnLedgeExecute,
  [GOAL_GRAVITY_GAME]: goalGravityGameExecute, [GOAL_SINK_DRINK]: goalSinkDrinkExecute };

// ------------------------------------------------------------------------------------------------
// merge_into(petbrain), less its first step (goalsolo.merge_into: petbrain.js
// runs installGoalExec / installGoalSolo itself): the mixin and FIELDS fill what Brain lacks
// (OVERRIDES replace); the registries are merged. Call after installGoalSolo and before any Brain
// is started.
export function installGoalLedge(cls, registries = {}) {
  const proto = cls.prototype;
  const src = GoalLedgeMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  for (const [k, v] of Object.entries(FIELDS)) if (!(k in proto)) proto[k] = v;
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}

// ------------------------------------------------------------------------------------------------
// The self-test's goal setups, for test harnesses. Sprite names go through
// ledgeSelftestSprite (goalexec.js's selftestSprite plus 'prop:<id>').

// name -> [goal, sp1, lnz, scene, [a28, a2c, a30] as the Filter gives them, hold sp1 first]
export const LEDGE_GOALS = {
  'ledge': [GOAL_BE_ON_LEDGE, null, CALICO, 'Family_Room', [0, -1, -1], false],
  'ledge-kitchen': [GOAL_BE_ON_LEDGE, null, CALICO, 'Kitchen', [0, -1, -1], false],
  'ledge-yard': [GOAL_BE_ON_LEDGE, null, CALICO, 'Back_Yard', [0, -1, -1], false],
  'ledge-dog': [GOAL_BE_ON_LEDGE, null, BULLDOG, 'Family_Room', [0, -1, -1], false],
  'ledge-none': [GOAL_BE_ON_LEDGE, null, CALICO, 'Beach', [0, -1, -1], false],
  // GravityGame mode 2: the cat already holds the toy (goalexec's '-held' preparation)
  'gravity': [GOAL_GRAVITY_GAME, 'toy:Blue Dog Brush@600,560', CALICO, 'Family_Room', [0, -1, -1], true],
  'gravity-kitchen': [GOAL_GRAVITY_GAME, 'toy:Blue Dog Brush@600,560', CALICO, 'Kitchen', [0, -1, -1], true],
  // SinkDrink: the warm tap is on (sinkTapOn), the goal as its Filter adds it on the sink's event 0x11
  'sink': [GOAL_SINK_DRINK, 'prop:sink', CALICO, 'Kitchen', [0, -1, -1], false],
};

// Test setup: the Kitchen's warm tap turned on, as Sprite_Sink::RunClicks 0x10001C60 does on a click
// in KnobA (h858 = 1, the "%s %d's WarmPour" inst data; its sound left out). The sink's next RunUpdate
// 0x10001ED0 sets h85A (GetActive) and pushes PourA.
export function sinkTapOn(run) {
  run.props.sink.vars.h858 = true;
  run.st.flags.sinkWarmPour = true;
}

// goalexec.js selftestSprite, plus 'prop:<id>' -> the scene's prop dict (run.props)
export function ledgeSelftestSprite(b, sp) {
  if (typeof sp === 'string' && sp.startsWith('prop:')) return b.pet.run.props[sp.slice(5)];
  return selftestSprite(b, sp);
}
// test-only scene additions made before the pet: (run). The toys they make must be loaded first
// (SceneRun.loadToy; LEDGE_PREP_TOYS lists them).
export const LEDGE_PREP = {
  'gravity-kitchen': (run) => run.makeToy('Blue Dog Brush', [600, 560]),
  'sink': sinkTapOn,
};
export const LEDGE_PREP_TOYS = { 'gravity-kitchen': ['Blue Dog Brush'] };
// gravity-kitchen seed 1 lands the brush in front of cabinetA (an EType 5 sprite, out of the toy's
// "over" union), seed 2 in the open
export const LEDGE_DEFAULT_SEEDS = { 'gravity-kitchen': [1, 2] };
// variant -> the seeds that must reach the SinkDrink sequence's last step (+0x4BA4 == 2)
export const LEDGE_SINK = { 'sink': [1, 2, 4] };
// The user drops the pet onto a ledge (state 0x31): name -> [scene, lnz, seed, hand target]
// (the hand is pethand.js handScript 'ledge' from tick DROP_T0)
export const DROP_CASES = {
  'drop': ['Family_Room', CALICO, 2, [527, 0]],
  'drop-dog': ['Family_Room', BULLDOG, 1, [527, 0]],
  'drop-kitchen': ['Kitchen', CALICO, 2, [760, 40]],
};
export const DROP_T0 = 30;
// variants whose goal is expected to be gone at once (no ledge: PlanBeOnLedge fails in 0.0, the goal
// restarts 3 times inside AddGoal and finishes)
export const LEDGE_NOT_ADDED = ['ledge-none'];
