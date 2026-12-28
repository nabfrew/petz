// Goal Executes, the Plans they push and the States those plans use, for the goals a lone pet
// picks. From the
// disassembly of `Petz 4.exe`:
//
//   goals   3 GoalAffectionToCursor::Execute 0x004D4910, 29 GoalFollowSprite::Execute 0x004DB5E0,
//           30 GoalGiveGiftSolo::Execute 0x004DBE30, 38 GoalGroom::Execute 0x004DD470,
//           56 GoalMarkTerritory::Execute 0x004E0E10, 70 GoalPlayFetch::Execute 0x004E37E0,
//           97 GoalStalkAttackSprite::Execute 0x004EB850, 14 GoalChaseSprite::Execute 0x004D7EB0,
//           15 GoalChewOnSprite::Execute 0x004D85A0, 71 GoalPlayWithSprite::Execute 0x004E4010,
//           84 GoalSharpenClawsOnSprite::Execute 0x004E8020, 91 GoalSniffSprite::Execute 0x004EA1A0
//   plans   2 PlanAffectionToCursor::Execute 0x004F07C0, 6 PlanBringSpriteToSprite::Execute
//           0x004F1C70, 30 PlanFollowSprite::Execute 0x004F7D10, 65 PlanPickUpSprite::Execute
//           0x004FFEC0, 70 PlanPushWithNose::Execute 0x00502120,
//           52 PlanMarkTerritory::Execute 0x004FCCC0,
//           66 PlanPlayFetch::Execute 0x00500A40, 84 PlanSnagHangFromSprite::Execute 0x00505F50,
//           93 PlanStalkAttackSprite::Execute 0x00507F20, 97 PlanSwatSprite::Execute 0x00509160,
//           108 PlanWantAttention::Execute 0x0050A780 (Groom uses petbrain's PlanMetascript 54),
//           9 PlanCaptureSprite::Execute 0x004F2660, 15 PlanChaseSprite::Execute 0x004F41D0,
//           16 PlanChewOnSprite::Execute 0x004F44C0, 67 PlanPlayWithCapturedSprite::Execute
//           0x00501CD0, 79 PlanSharpenClawsOnSprite::Execute 0x00504990, 86 PlanSniffSprite::Execute
//           0x00506720
//   states  18 StateBlendDock::Execute 0x00497300, 19 StateBounceDock::Execute 0x004975E0,
//           20 StateSkidorJumpDock 0x00498360, 24 StatePickUpSprite 0x00498840, 25 StateDropSprite
//           0x00498BF0, 26 StateThrowSprite 0x00498E60, 29 StateLeanOnLedge 0x00499830,
//           30 StatePreStalking 0x004917A0, 31 StateCatStalking::Execute 0x00491A00,
//           32 StatePouncing 0x00492020, 33 StateSnagPouncing::Execute 0x004925F0,
//           34 StateSnagHanging::Execute 0x00492840, 62 StateSwatting 0x00515CE0,
//           63 StateMayEndSwatting 0x005169A0, 23 StateBounceToRotation::Execute 0x00498650
//   plan primitives  BounceDockToSprite2 0x0048E3D0 (vslot 0x640), CatStalkSprite1 0x0048E690
//           (0x658), SnagPounceOnSprite1 0x0048FBB0 (0x6EC), EyeTrackSprite1 0x0048E990 (0x678),
//           ResetDockingVariables0 0x004902C0 (0x730), PreStalkSprite1, PounceOnSprite1,
//           PickUpSprite4, ThrowSprite1, SkidorJumpDockToSprite2, DropSprite2, SwatSprite1,
//           PlayDogAction4, WaitAndWatchSprite3, ResetPickUpVariables0, TargetACornerToAvoidSprite,
//           BlendDockToSprite1 0x0048E2E0 (0x638), LeanOnLedge2 0x0048EFD0 (0x69C),
//           IsThisADogLieDownNeutral 0x0051A710 (0x8D4), BounceToRotation1 0x0048E550 (0x648),
//           TryToTargetAnEdge6 0x004905A0 (0x738, EdgeName 8 only)
//   holding  CharacterSprite::AttachSprite 0x0052FE90, DetachSprites 0x005300E0, Set / End
//           ControlSprite (+0x32FC, +0x330C, +0x3310)
//   pet helpers  GetBounceDockPoint 0x00499130, GetBallPointAfterSimulation 0x0051B100,
//           SetupPounce 0x00492CA0, SnagHangDraw 0x00492BB0, CharacterSprite::
//           GetStrongestTerritoryMarking 0x00530C00 / SetTerritoryMarking 0x00530D90
//           (s_TerritoryMarkings 0x00643430), PickFrom4 0x0046BF80, GetOrientationInfo
//           0x00530860, GetSwatMissDistance 0x00516CB0, GetTargetHeight 0x00516E20, MapValue
//           0x0046C080, Oberon::MoveAlpoToHere 0x0054A5D0
//
// Conventions as in petbrain.js / locomote.js: states `stateX(b, enter, exit)`, plans
// `planX(b, pt)`, goals `goalXExecute(b, g)`; registries STATES, PLANS, GOAL_EXECUTES (no Filters
// here: goalfilters.js has them all). `b` is a petbrain.js Brain; GoalExecMixin holds the
// PetSprite members Brain lacks (call `b.initGoalExec()` once, after the Brain is built).
// OVERRIDES names the mixin members that replace a PORT stand-in Brain already has.
// `installGoalExec(Brain, {STATES, PLANS, GOAL_FILTERS, GOAL_EXECUTES})` does what
// goalexec.merge_into(petbrain) does; it must run before any Brain.start() (makeRegistry reads the
// registries there). Every rand() draw is made in the original's order. Field names carry the PetSprite offset they stand for. What the port cannot know is a
// `PORT:` stand-in that logs `b.ev(...)`.
//
// Sprite arguments follow petbrain: null is g_EmptySprite, 'cursor' the cursor, `b.sprite` this pet,
// other sprites are scene objects (plain objects) or locomote's PointSprite.
import { cRem, percentChance, rand2 } from './goalmanager.js';
import { PointSprite, cdiv, normAngle, roundDist, ptToPtAngle, NO_ANGLE, projectPoint, andrewFuturePoint,
  pickFrom2, pickFrom3, JUVENILE_AGE } from './locomote.js';
import { getSpeed as ssGetSpeed, hostSpriteOf, getIsBehind, isPet as ssIsPet, isToy as ssIsToy, getHostList, areaHost, ChrzMatch, M_ALL,
  controlSprite, theCase } from './spritesearch.js';
import * as hold from './hold.js';
import { spurtFromShelf, caseSetUsed } from './caseshelf.js';
import { setGrabbing, setHoldPoint } from './toybeh/_grab.js';
import { setDrawPoint } from './scenebeh/_engine.js';
import { SensorsMixin, brainOf } from './petsensors.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)
export const CURSOR = 'cursor';     // g_CursorSprite (petbrain CURSOR)
export const END = 0x40000063;                    // script endPos
export const V_ALIGN_BALL_TO_PT_SETUP = 0x40000004;
export const V_ENABLE_SWING = 0x40000010;
export const V_SET_FUDGER_RATE = 0x40000039;
export const V_SET_FUDGER_TARGET = 0x4000003A;
export const V_TARGET_SPRITE = 0x40000061;
export const V_THROW_ME = 0x40000062;
export const NO_ROT = -999;                       // 0xFFFFFC19: +0x3C88 "no docking rotation"

// PetState
export const ST_METASCRIPT = 1;
export const ST_BLEND_DOCK = 0x12;
export const ST_BOUNCE_DOCK = 0x13;
export const ST_SKIDOR_JUMP_DOCK = 0x14;
export const ST_BOUNCE_TO_ROTATION = 0x17;
export const ST_PICK_UP_SPRITE = 0x18;
export const ST_DROP_SPRITE = 0x19;
export const ST_THROW_SPRITE = 0x1A;
export const ST_LEAN_ON_LEDGE = 0x1D;
export const ST_PRE_STALKING = 0x1E;
export const ST_CAT_STALKING = 0x1F;
export const ST_POUNCING = 0x20;
export const ST_SNAG_POUNCING = 0x21;
export const ST_SNAG_HANGING = 0x22;
export const ST_SWATTING = 0x3E;
export const ST_MAY_END_SWATTING = 0x3F;
// PetPlanName
export const PLAN_AFFECTION_TO_CURSOR = 2;
export const PLAN_MARK_TERRITORY = 0x34;
export const PLAN_METASCRIPT = 0x36;
export const PLAN_PLAY_FETCH = 0x42;
export const PLAN_SNAG_HANG_FROM_SPRITE = 0x54;
export const PLAN_STALK_ATTACK_SPRITE = 0x5D;
export const PLAN_SWAT_SPRITE = 0x61;
export const PLAN_WANT_ATTENTION = 0x6C;
export const PLAN_FOLLOW_SPRITE = 0x1E;
export const PLAN_BRING_SPRITE_TO_SPRITE = 6;
export const PLAN_PICK_UP_SPRITE = 0x41;
export const PLAN_PUSH_WITH_NOSE = 0x46;
export const PLAN_CAPTURE_SPRITE = 9;
export const PLAN_CHASE_SPRITE = 0xF;
export const PLAN_CHEW_ON_SPRITE = 0x10;
export const PLAN_PLAY_WITH_CAPTURED_SPRITE = 0x43;
export const PLAN_SHARPEN_CLAWS_ON_SPRITE = 0x4F;
export const PLAN_SNIFF_SPRITE = 0x56;
export const PLAN_BE_ON_LEDGE = 5;
// PetGoalName
export const GOAL_AFFECTION_TO_CURSOR = 3;
export const GOAL_EAT = 0x18;
export const GOAL_GROOM = 0x26;
export const GOAL_MARK_TERRITORY = 0x38;
export const GOAL_PLAY_FETCH = 0x46;
export const GOAL_STALK_ATTACK_SPRITE = 0x61;
export const GOAL_FOLLOW_SPRITE = 0x1D;
export const GOAL_GIVE_GIFT_SOLO = 0x1E;
export const GOAL_CHASE_SPRITE = 0xE;
export const GOAL_CHEW_ON_SPRITE = 0xF;
export const GOAL_GRAVITY_GAME = 0x21;
export const GOAL_PLAY_WITH_SPRITE = 0x47;
export const GOAL_RUN_AWAY_FROM_SPRITE = 0x52;
export const GOAL_SHARPEN_CLAWS_ON_SPRITE = 0x54;
export const GOAL_SNIFF_SPRITE = 0x5B;

// (rand() >> 2) % n
export const crand = (rng, n) => (rng.rand() >> 2) % n;

// a plain object among the sprite arguments: a scene object or this pet (not a PointSprite, not 'cursor')
const isDict = (sp) => sp !== null && typeof sp === 'object' && !(sp instanceof PointSprite);

// vslot 0x380 PtToPtAngle(p1, p2), 0x7FFF -> 0
function ptAngle(b, p1, p2) {
  const a = ptToPtAngle(p1, p2);
  return a === NO_ANGLE ? 0 : a;
}

// PickFrom4 0x0046BF80 (cdecl): one draw, ((rand() >> 2) % 4): 0 -> a1 .. 3 -> a4
export function pickFrom4(b, a1, a2, a3, a4) { return [a1, a2, a3, a4][crand(b.rng, 4)]; }

// The common end of the Plan::Execute bodies: plan unchanged -> phase 2: status 5 + UpdatePlan
// (vslot 0x50); phase 3: PlanFailure (vslot 0x58)
export function planTail(b, pt, before) {
  if (before !== pt.plan) return;
  const ph = cRem(pt.step, 4);
  if (ph === 2) { pt.status = 5; b.gm.updatePlan(pt); } else if (ph === 3) b.gm.planFailure();
}

// `HandleRewarded(GetActiveGoal()->sp1, g_EmptySprite, 1, 0)` (vslot 0x8A4) + PlanSuccess
export function rewardAndSucceed(b) {
  const g = b.gm.activeGoalToken();
  b.handleRewarded(g.sp1);
  b.gm.planSuccess();
}

// A deep copy: arrays, typed arrays, Maps, Sets, plain and class objects (prototype kept),
// shared references and cycles kept as shared within one copy; functions and primitives as they are
function deepCopy(v, memo = new Map()) {
  if (v === null || typeof v !== 'object') return v;
  if (memo.has(v)) return memo.get(v);
  let out;
  if (Array.isArray(v)) {
    out = [];
    memo.set(v, out);
    for (const x of v) out.push(deepCopy(x, memo));
    return out;
  }
  if (ArrayBuffer.isView(v)) { out = v.slice(); memo.set(v, out); return out; }
  if (v instanceof Map) {
    out = new Map();
    memo.set(v, out);
    for (const [k, x] of v) out.set(deepCopy(k, memo), deepCopy(x, memo));
    return out;
  }
  if (v instanceof Set) {
    out = new Set();
    memo.set(v, out);
    for (const x of v) out.add(deepCopy(x, memo));
    return out;
  }
  out = Object.create(Object.getPrototypeOf(v));
  memo.set(v, out);
  for (const k of Object.keys(v)) out[k] = deepCopy(v[k], memo);
  return out;
}

// PORT: ScriptSprite::SaveEnvironment(0) 0x00457510 / RestoreEnvironment 0x00457540 clone the
// whole ScriptSprite (Clone 0x004570F0 -> CloneCopy 0x00457180, contents TBD); here: a deep copy
// of the VM's own state (sprite references kept as they are), the pet's draw rect and +0x31F8.
// The VM's +0x32EC flag is env.envSaved.
// alignDryEvents (alignreq.js: the events of the last align dry run, which hold scene sprites) is
// kept as it is too; nothing reads it back.
const VM_SHARED = ['fd', 'env', 'rng', 'events', 'sprite', 'actions', 'pool', 'matrix',
  'scriptRand', 'tracked', 'target', 'swing', 'alignDryEvents'];

// A stored token as the (short) number the original compares a time with. PORT: the port's
// tokens are sprite ids; a non-number counts as 1.
const tokNum = (tok) => (Number.isInteger(tok) ? tok : 1);

// The inline point-in-rect test: L <= x < R and T <= y < B
export const ptIn = (r, x, y) => r[0] <= x && x < r[2] && r[1] <= y && y < r[3];

// MapValue 0x0046C080 (cdecl): a + (b - a) * v / 100 (C division)
export const mapValue = (a, b, v) => a + cdiv((b - a) * v, 100);

// A mouse's StateMachine state (+0x3D08 vslot 8): vars.mouse_state (mice.js)
export const mouseState = (sp) => (isDict(sp) ? ((sp.vars ?? {}).mouse_state ?? null) : null);

// sp->GetRooted() (vslot 0x264; AlpoSprite 0x00520C50 false). A toy's: vars.rooted, set by its
// behaviour
export const rooted = (sp) => (isDict(sp) ? !!((sp.vars ?? {}).rooted ?? false) : false);

// ------------------------------------------------------------------------------------------------
// PetSprite / CharacterSprite members the goals here need that petbrain.js Brain lacks.
// The pet's sp->GetFreeBallToAttachTo(attach3d, other, &+0x3CBC, &+0x3CC0) (vslot 0x2B4): the toy
// behaviour's writes brain.f3CBC / f3CC0 -> true when
// the sprite has a behaviour
export function petGetFreeBall(brain, sp, attach3d, other) {
  const run = brain.pet.run;
  const b = sp !== null && typeof sp === 'object' && !Array.isArray(sp) ? run.beh[sp.id] ?? null : null;
  if (b === null) return false;
  const r = typeof b.getFreeBallToAttachTo === 'function' ? b.getFreeBallToAttachTo(run, sp, attach3d, other) : null;
  if (r !== null && r !== undefined) [brain.f3CBC, brain.f3CC0] = r;
  return true;
}

export class GoalExecMixin {
  // Fields read before anything here writes them (PetSprite ctor zero-fill)
  initGoalExec() {
    this.f4924 = 1;            // byte: HandleCaseZSort on (the PetSprite ctor 0x0054CF90 sets 1; StateBounceDock 0 on enter, 1 on exit)
    this.f4954 = 0;            // StateCatStalking: the stalk cat action (-1 = pick again)
    this.f4970 = 0;            // byte: tugging (CleanUpAfterTugging on SnagHanging's way out)
    this.f3CD4 = 0;            // BounceToRotation1: the rotation StateBounceToRotation turns to
    this.f32FC = null;         // GetControlSprite: the sprite held (XTSmartPtr +0x32F0)
    this.f330C = null;         // the sprite held at ball +0x3310 (XTSmartPtr +0x3300)
    this.f4940 = null;         // the sprite last let go (XTSmartPtr +0x4934)
    this.f3CC4 = 0;            // ResetPickUpVariables0: the E3DToyAttach of a pick-up
    this.f3CC8 = this.mapFromUBall(3);   // ... and the ball it is held at
    this.f4944 = 0;            // StateSwatting: which paw (0: MapFromUBall(6), else (7))
    this.f4948 = 0;            // byte: StateSwatting missed once at this height
    this.f494C = 0;            // StateSwatting: the last GetTargetHeight
    this.f4950 = 0;            // StateSwatting: swat style (1 / 2; enter sets 1)
    this.resetDockingVariables0();
  }

  // -- docking
  // PetSprite::ResetDockingVariables0 0x004902C0 (vslot 0x730)
  resetDockingVariables0() {
    this.f3C74 = 1;                          // the docking UAction (bounce step)
    this.f3C7C = 0;                          // byte
    this.f3C80 = this.mapFromUBall(0x16);
    this.f3C84 = this.mapFromUBall(0x11);    // ball of the target to dock at (-1: its location)
    this.f3C88 = NO_ROT;                     // docking rotation (-999 none)
    this.f3C8C = 0;                          // dock point offset x / y
    this.f3C90 = 0;
    this.f3CB8 = this.mapFromUBall(3);       // own ball to put on the dock point
    this.f3C78 = 2;                          // arrival tolerance
    this.f4B30 = EMPTY;                      // XTSmartPtr +0x4B24 cleared
  }

  // PetSprite::BounceDockToSprite2 0x0048E3D0 (vslot 0x640): +0x4B20 = +0x4B30 = sp,
  // ResetStack(0, 5), +0x3C84 = ball, NewState(0x13)
  bounceDockToSprite2(sp, ball) {
    this.f4B20 = sp;
    this.f4B30 = sp;
    this.resetStack(0, 5);
    this.f3C84 = ball;
    this.newState(ST_BOUNCE_DOCK);
  }

  // PetSprite::EyeTrackSprite1 0x0048E990 (vslot 0x678) = SetHeadTracking(1, sp, 0, 0x9C4, 1)
  // null_: null is NULL here, not g_EmptySprite (SetHeadTracking(1, NULL) is the same as off)
  eyeTrackSprite1(sp, null_ = false) { this.setHeadTracking(null_ && sp === null ? 0 : 1, sp, 0, 0x9C4, 1); }

  // PetSprite::GetBounceDockPoint 0x00499130 (vslot 0x4B0): ball -1 -> sp's location, moved to
  // horizon + 1 when the location is above the horizon and sp's rect reaches it; ball ==
  // MapFromUBall(0x1D) -> the location of +0x4AF0; else sp->GetBallPoint(ball)
  getBounceDockPoint(sp, ball) {
    if (ball === -1) {
      let [x, y] = this.getSpriteLocation1(sp);
      const h = this.areaHorizonAt(x, y);
      if (h > y) {
        const r = this.getSpriteDrawRect1(sp);
        if (r[3] >= h) y = h + 1;
      }
      return [x, y];
    }
    if (ball === this.mapFromUBall(0x1D)) return this.getSpriteLocation1(this.f4AF0);
    return this.getBallPoint(sp, ball);
  }

  // ScriptSprite::SaveEnvironment(0) 0x00457510 (see the PORT note at VM_SHARED)
  // The fudgers (petfudge.js PetFudge at vm.fudge, +0x1E0) are part of the clone: their own
  // fields are copied (each on its own), the back-references to the pet / VM /
  // shared rand() kept; RestoreEnvironment puts the fields back into the same PetFudge.
  saveEnvironment() {
    const vm = this.vm;
    const own = {};
    for (const k of Object.keys(vm)) if (!VM_SHARED.includes(k) && k !== 'fudge') own[k] = vm[k];
    const keep = {};
    for (const k of VM_SHARED) if (k in vm) keep[k] = vm[k];
    const f = vm.fudge ?? null;
    let fs = null;
    if (f !== null) {
      fs = {};
      for (const k of Object.keys(f)) fs[k] = (k === 'pet' || k === 'vm' || k === 'rng') ? f[k] : deepCopy(f[k]);
    }
    const saved = { vm: deepCopy(own), fudge: [f, fs], keep, rect: [...this.pet.s.rect], f31F8: this.f31F8,
      nev: vm.events.length };
    vm.env.envSaved = 1;
    return saved;
  }

  // ScriptSprite::RestoreEnvironment 0x00457540: back to the saved copy; the VM events the
  // simulation logged are dropped
  restoreEnvironment(saved) {
    const vm = this.vm;
    Object.assign(vm, saved.vm);
    Object.assign(vm, saved.keep);
    const [f, fs] = saved.fudge ?? [null, null];
    if (f !== null) {
      Object.assign(f, fs);
      vm.fudge = f;
    }
    this.pet.s.rect = saved.rect;
    this.f31F8 = saved.f31F8;
    vm.events.length = Math.min(vm.events.length, saved.nev);
    vm.env.envSaved = 0;
  }

  // PetSprite::GetBallPointAfterSimulation 0x0051B100 (vslot 0x8F4): in a saved environment, head
  // tracking off, rotation +0x31F8 = rot, head angles +0x320C/+0x3210/+0x3214 = 0; ball2 != -1:
  // ResetStack(2, 5), SupressNextAutoTransition, push action / action2 (when != -1), two
  // ScriptSprite::PopScript; else ResetStack(0, 5), push them and PopScript until bit 0 (at most
  // 100). -> GetBallPoint(ball), shifted by pt - GetBallPoint(ball2) when ball2 != -1
  getBallPointAfterSimulation(ball, action, action2, rot, pt, ball2) {
    const saved = this.saveEnvironment();
    const vm = this.vm;
    this.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
    vm.nbs.rot = rot;
    this.f31F8 = rot;
    vm.nbs.head = [0, 0, 0];
    if (ball2 !== -1) {
      this.resetStack(2, 5);
      vm.suppress = 1;
      for (const a of [action, action2]) if (a !== -1) vm.pushStoredAction(a, -1);
      vm.popScript();
      vm.popScript();
    } else {
      this.resetStack(0, 5);
      for (const a of [action, action2]) if (a !== -1) vm.pushStoredAction(a, -1);
      for (let i = 0; i < 100; i++) if (vm.popScript() & 1) break;
    }
    let [x, y] = this.getBallPoint(this.sprite, ball);
    if (ball2 !== -1) {
      const [qx, qy] = this.getBallPoint(this.sprite, ball2);
      x += pt[0] - qx;
      y += pt[1] - qy;
    }
    this.restoreEnvironment(saved);
    return [x, y];
  }

  // AlpoSprite::SetDrawRect 0x005221C0 (vslot 0x2C) on this pet (petsprite.js PetSprite)
  setDrawRect(r) {
    if (typeof this.pet.setDrawRect === 'function') this.pet.setDrawRect(r);
    else this.pet.s.rect = [...r];
  }

  // -- stalking / snagging
  // PetSprite::CatStalkSprite1 0x0048E690 (vslot 0x658): +0x4B20 = sp, ResetStack(0, 5), NewState(0x1F)
  catStalkSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_CAT_STALKING);
  }

  // PetSprite::SnagPounceOnSprite1 0x0048FBB0 (vslot 0x6EC): +0x4B20 = sp, ResetStack(0, 5), NewState(0x21)
  snagPounceOnSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_SNAG_POUNCING);
  }

  // PetSprite::GetIsDependent 0x0054C350 (vslot 0x138) = PetzInfo::GetIsDependent 0x00556D40.
  // born.js replaces it
  getIsDependent() { return false; }

  // PetSprite::PreStalkSprite1 0x0048F880 (vslot 0x6D8): +0x4B20 = sp, ResetStack(0, 5), NewState(0x1E)
  preStalkSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_PRE_STALKING);
  }

  // PetSprite::PounceOnSprite1 0x0048F810 (vslot 0x6D4): +0x4B20 = sp, ResetStack(0, 5), NewState(0x20)
  pounceOnSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_POUNCING);
  }

  // PetSprite::BlendDockToSprite1 0x0048E2E0 (vslot 0x638): +0x4B20 = sp, ResetStack(1, 5),
  // NewState(0x12)
  blendDockToSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(1, 5);
    this.newState(ST_BLEND_DOCK);
  }

  // PetSprite::LeanOnLedge2 0x0048EFD0 (vslot 0x69C)(XTSmartPtr<Ledge> const &, sp): +0x4B20 = sp
  // (the ledge argument is not read), ResetStack(0, 5), NewState(0x1D)
  leanOnLedge2(ledge, sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_LEAN_ON_LEDGE);
  }

  // PetSprite::IsThisADogLieDownNeutral 0x0051A710 (vslot 0x8D4): n in (8, 0x59, 0x5A, 0x19)
  isThisADogLieDownNeutral(n) { return n === 8 || n === 0x59 || n === 0x5A || n === 0x19; }

  // PetSprite::ResetPickUpVariables0 0x00490360 (vslot 0x734): +0x3CC4 = 0, +0x3CC8 = MapFromUBall(3)
  resetPickUpVariables0() {
    this.f3CC4 = 0;
    this.f3CC8 = this.mapFromUBall(3);
  }

  // PetSprite::PickUpSprite4 0x0048F330 (vslot 0x6BC)(sp, UAction, sp2, bool): +0x4B20 = sp,
  // +0x4B30 = sp2, +0x4B34 = ua, +0x4B98 = flag, ResetStack(0, 5), NewState(0x18)
  pickUpSprite4(sp, ua, sp2, flag) {
    this.f4B20 = sp;
    this.f4B30 = sp2;
    this.f4B34 = ua;
    this.f4B98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.newState(ST_PICK_UP_SPRITE);
  }

  // PetSprite::ThrowSprite1 0x0048FD70 (vslot 0x6FC): +0x4B34 = ua, ResetStack(0, 5), NewState(0x1A)
  throwSprite1(ua) {
    this.f4B34 = ua;
    this.resetStack(0, 5);
    this.newState(ST_THROW_SPRITE);
  }

  // PetSprite::WaitAndWatchSprite3 0x00490000 (vslot 0x70C)(sp, UAction, bool): sp the cursor and
  // percentChance(90) (the draw only then) -> LookAtUser; else SetHeadTracking(1, sp, 0, 0x9C4, 0).
  // +0x4B34 = ua, +0x4B20 = +0x4B30 = sp, +0x4B98 = flag, ResetStack(0, 5), NewState(1) (StateMetascript)
  waitAndWatchSprite3(sp, ua, flag) {
    if (sp === this.cursorSprite && percentChance(this, 0x5A)) this.lookAtUser();
    else this.setHeadTracking(1, sp, 0, 0x9C4, 0);
    this.f4B34 = ua;
    this.f4B20 = sp;
    this.f4B30 = sp;
    this.f4B98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.newState(ST_METASCRIPT);
  }

  // PetSprite::TargetACornerToAvoidSprite 0x004C5F60 (vslot 0x52C)(sp, &pt) -> pt: the screen
  // corner away from sp (screen centre (L + (R-L)/2, T + (B-T)/2)): sp left of the centre -> x =
  // R - w/2, else L + w/2 (w = +0x3E08); sp above it -> y = B - 2(h/2), else T + 2(h/2) (h =
  // +0x3E0C). sp NULL: two percentChance(50) draws (left, then above) instead.
  targetACornerToAvoidSprite(sp) {
    const [L, T, R, B] = this.screen();
    const cx = cdiv(R - L, 2) + L;
    const cy = cdiv(B - T, 2) + T;
    const left = this.getSpriteLocation1(sp)[0] < cx;     // null is g_EmptySprite, at (0, 0)
    const above = this.getSpriteLocation1(sp)[1] < cy;
    const hw = cdiv(this.f3E08, 2);
    const x = left ? R - hw : L + hw;
    const hh2 = cdiv(this.f3E0C, 2) * 2;
    const y = above ? B - hh2 : T + hh2;
    return [x, y];
  }

  // PetSprite::SetupPounce 0x00492CA0 (vslot 0x48C): a cat not in the crouch pose
  // MapFromUNeutral(0xC): from MapFromUNeutral(0xD) push cat action 0x353, else log
  setupPounce() {
    if (this.getAdjValue(1) !== 0) return;
    const sp = this.vm.startPose;
    if (sp === this.mapFromUNeutral(0xC)) return;
    if (sp === this.mapFromUNeutral(0xD)) { this.pushCatAction(0x353); return; }
    this.ev('log', '### WARNING: JUST ENTERED A POUNCE WITHOUT BEING AT CROUCH NEUTRAL!');
  }

  // The paw ball SnagPouncing / SnagHanging use: cat MapFromUBall(0x14), dog (3)
  snagBall() { return this.mapFromUBall(this.getAdjValue(1) === 0 ? 0x14 : 3); }

  // CharacterSprite::IsSafeToAttachSprite 0x0052FD20 (vslot 0x390)(sp, ball, d): false when sp is
  // held by a pet or mouse (vslot 0x330), has adj 8 == 100, is a mouse in states 1 / 2, is in a
  // container, or (this pet not in state 0x21) is grabbed by the cursor (sp vslot 0x220); else
  // IsPositionSafeToAttachSprite. A mouse in another state skips the last two tests. No draws.
  isSafeToAttachSprite(sp, ball, d) {
    if (this.isSpriteBeingHeldByAPetOrMouse1(sp)) return false;
    if (this.getAdjValueOf(sp, 8) === 0x64) return false;
    if (this.isThisAMouse(sp)) {                       // its state (+0x3D08 vslot 8, mice.js)
      if (mouseState(sp) === 1 || mouseState(sp) === 2) return false;
    } else {
      let grabbed = false;
      if (this.sm.cur !== ST_SNAG_POUNCING) grabbed = this.getGrabbingOf(sp) === this.cursorSprite;   // GetIsPetz (vslot 0x10) true
      if (this.isSpriteInContainer1(sp) || grabbed) return false;
    }
    return this.isPositionSafeToAttachSprite(sp, ball, d);
  }

  // CharacterSprite::IsPositionSafeToAttachSprite 0x0052FDD0 (vslot 0x394): the box of half-size
  // d around own ball `ball` (a pet's; (0, 0) otherwise) overlaps sp's draw rect
  // (GetSpriteDrawRect1; an empty one grown by 1 on each side)
  isPositionSafeToAttachSprite(sp, ball, d) {
    const [x, y] = this.getBallPoint(this.sprite, ball);
    const L = x - d, T = y - d, R = x + d, B = y + d;
    let r = this.getSpriteDrawRect1(sp);
    if (r[0] === r[2] && r[1] === r[3]) r = [r[0] - 1, r[1] - 1, r[2] + 1, r[3] + 1];
    return L < r[2] && T < r[3] && R > r[0] && B > r[1];
  }

  // CharacterSprite::IsSpriteBeingHeldByCursor1 0x0052EBF0 (vslot 0x334): NULL false;
  // sp->GetGrabbing() == g_CursorSprite or sp == g_CursorSprite (= goalfilters.js FilterMixin's;
  // Brain has petsensors.js SensorsWorld's `false` stand-in, which wins the merge there)
  isSpriteBeingHeldByCursor1(sp) {
    if (sp === null) return false;
    return this.getGrabbingOf(sp) === this.cursorSprite || sp === this.cursorSprite;
  }

  // PetSprite::SnagHangDraw 0x00492BB0 (vslot 0x488): the pet's rect moved so that its paw ball
  // (cat MapFromUBall(6), dog (3)) is at the mouse (g_ShlGlobals+0x2F8/+0x2FC) plus half the
  // ball's size down. PORT: the mouse is the cursor sprite's location.
  snagHangDraw() {
    const ball = this.mapFromUBall(this.getAdjValue(1) === 0 ? 6 : 3);
    const r = [...this.pet.s.rect];
    const xb = this.pet.xb ?? null;
    // GetBallSize(+0x31B8): XBallz::GetBallSize 0x0042A050
    const size = xb !== null ? ((xb.base[ball] + xb.fat[ball]) * this.vm.nbs.ball_scale) >> 8 : 0;
    const [ox, oy] = this.getBallPoint(this.sprite, ball);                       // GetBallOffset
    const [mx, my] = this.getSpriteLocation1(this.cursorSprite);
    const dx = mx - ox;
    const dy = my + cdiv(size, 2) - oy;
    this.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
  }

  // g_ShlGlobals+0x2CC (a force-feedback device: 0x004CB9F0 DeviceIoControl, 0x004CBB10). PORT: event
  forceFeedback(...a) { this.ev('forceFeedback', ...a); }

  // CharacterSprite::IsSpriteBeingHeldByAPetOrMouse1 0x0052E9F0 (vslot 0x330): Area_CollectHosts(
  // g_CurrentArea, list, ChrzMatch, 0, 0) (the area's own pets and mice), true when one other than
  // this has GetControlSprite (vslot 0x100) == sp. No draws.
  isSpriteBeingHeldByAPetOrMouse1(sp) {
    const lst = [];
    getHostList(areaHost(this.pet.run), lst, new ChrzMatch(M_ALL), 0, this.pet.run);
    for (const c of lst) if (c !== this.sprite && controlSprite(c) === sp) return true;
    return false;
  }

  // -- holding (the control sprite)
  // ScriptSprite::GetControlSprite 0x0045D510 (vslot 0x100): +0x32FC
  getControlSprite() { return this.f32FC; }

  // ScriptSprite +0x330C (XTSmartPtr +0x3300): the sprite this pet holds at ball +0x3310
  // (SetControlSprite mode 0)
  vmSprite330C() { return this.f330C; }

  // CharacterSprite::AmIAttachedToSprite1 0x0052F160 (vslot 0x370): GetControlSprite() == sp
  amIAttachedToSprite1(sp) { return this.getControlSprite() === sp; }

  // ScriptSprite::SetControlSprite(sp, EShiftMode, EStackMode, ball, free) 0x00459DB0 (vslot 0xFC):
  // +0x32FC set -> own EndControlSprite first; +0x32FC = sp. Shift 0: sp's +0x3320 = this, sp's
  // +0x3310 = free, own +0x330C = sp, own +0x3310 = ball, own SetDirty(sp's rect, false). Then
  // XBallz::SetStackedSprite 0x0042A080: stack 0 -> the array resized to ball + 1, entry ball = sp;
  // stack 1 -> the head sprite = sp. Returns sp. No draws.
  _hold(sp, ball, shift, stack, free) {
    if (this.f32FC !== null && this.f32FC !== undefined) this._endControlSprite();
    this.f32FC = sp;
    this.controlSprite = sp;
    const pv = (this.pet.s.vars ??= {});
    pv.held = sp;
    if (shift === 0) {
      if (isDict(sp) && ssIsPet(sp)) {
        const br = sp.pet?.brain ?? null;
        if (br !== null) { br.f3320 = this.sprite; br.f3310 = free; }
      } else if (isDict(sp)) {
        const v = (sp.vars ??= {});
        v.s3320 = this.sprite;
        v.s3310 = free;
      }
      this.f330C = sp;
      this.f3310 = ball;
      if (isDict(sp) && 'rect' in sp) hold.setDirtyRect(this.pet.run, this.pet.s, sp.rect, false);
    }
    if (stack === 0) {
      const arr = (pv.ballzStacked ??= []);
      arr.length = Math.min(arr.length, ball + 1);
      while (arr.length < ball + 1) arr.push(null);
      arr[ball] = sp;
    } else if (stack === 1) pv.ballzStacked1 = sp;
    return sp;
  }

  // ScriptSprite::EndControlSprite 0x00459F50 (vslot 0x104): XBallz::EndStackedSprite 0x0042A1B0;
  // +0x330C = NULL, +0x3310 = -1, +0x3320 = NULL; the held sprite's too; +0x32FC = NULL. -> the old held
  _endControlSprite() {
    const held = this.f32FC ?? null;
    const pv = (this.pet.s.vars ??= {});
    pv.ballzStacked = [];
    pv.ballzStacked1 = null;
    this.f330C = null;
    this.f3310 = -1;
    this.f3320 = null;
    if (isDict(held)) {
      if (ssIsPet(held)) {
        const br = held.pet?.brain ?? null;
        if (br !== null) { br.f330C = null; br.f3310 = -1; br.f3320 = null; }
      } else hold.endControlSpriteOf(held);
    }
    this.f32FC = null;
    this.controlSprite = null;
    pv.held = null;
    return held;
  }

  // CharacterSprite::AttachSprite 0x0052FE90 (vslot 0x398)(sp, ball, E3DToyAttach, int, sp5, bool,
  // EStackMode): the gates, DetachSprites(-1, 0x29A), the free
  // ball, sp's own release, SetControlSprite, Oberon::MoveAlpoToHost into this pet's Host: hold.js).
  // No draws. GetFreeBallToAttachTo: the toy behaviour's (petGetFreeBall); a sprite that is not a
  // scene dict gets the effects as events.
  attachSprite(sp, ball, attach3d = 0, freeBall = -1, sp5 = null, flag = 1, stack = 0) {
    if (sp === null || this.isSpriteInContainer1(sp) || sp === this.cursorSprite) return;
    if (this.getAdjValueOf(sp, 8) === 0x64 || this.getAdjValueOf(sp, 2) === 0x10) return;
    if (isDict(sp) && !ssIsPet(sp) && (sp.vars?.f3667 ?? true) === false) return;   // GetGrabable 0x00520A30
    if (this.isShelfHere()) {
      if (this.isSpriteJuxtaposedWithShelf1(sp, 1) !== this.isSpriteJuxtaposedWithShelf1(this.sprite, 1)) return;
    }
    if (this.isThisAMouse(sp) && (mouseState(sp) === 1 || mouseState(sp) === 2)) return;   // 0x0052FF3B
    this.detachSprites(-1, 0x29A);
    let fb = freeBall;
    if (this.getAdjValueOf(sp, 5) === 0x64 && freeBall === -1) {
      const o = this.isThisAPet(sp5) ? brainOf(sp5) : null;
      const other = o !== null && o !== undefined ? o.f3CBC ?? -1 : -1;
      if (!petGetFreeBall(this, sp, attach3d, other)) this.ev('unported', 'GetFreeBallToAttachTo', sp);   // PORT: not a scene toy
      fb = this.f3CBC ?? -1;
      if (this.getAdjValueOf(sp, 0) === 6 && isDict(sp)) (sp.vars ??= {}).s3CAC = ball === this.mapFromUBall(0x14) ? 1 : 0;
    }
    const run = this.pet.run;
    if (this.isThisAPet(sp)) {
      const br = isDict(sp) ? sp.pet?.brain ?? null : null;
      if (br !== null) br.detachSprites(-1, 0x29A);
      else this.ev('sprite.detachSprites', sp, -1, 0x29A);
    } else if (this.isThisAMouse(sp)) {               // vslot 0x1C (mice.js)
      sp.mouseObj.bio[1].setVal(100);                 // its biorhythm 1 (fear), vslot 0x10
      sp.mouseObj.detachSprites();                    // vslot 0x3A4 (-1, 0x29A)
    } else if (isDict(sp)) {
      hold.endControlSpriteOf(sp);                    // vslot 0x104
      setGrabbing(run, sp, this.sprite, null);        // vslot 0x224
      hold.setSpeed(sp, 0.0);                         // vslot 0x284
    } else {
      this.ev('sprite.vslot104', sp);
      this.ev('sprite.setGrabbing', sp, this.sprite, 0);
      this.ev('sprite.setSpeed', sp, 0);
    }
    this._hold(sp, ball, flag ? 0 : -1, stack, fb);
    this.ev('attachSprite', sp, ball, attach3d, fb, flag ? 1 : 0, stack);
    if (isDict(sp)) hold.moveAlpoToHost(run, sp, this.sprite, 0);
    else this.ev('moveAlpoToHost', sp, 'pet');
  }

  // CharacterSprite::DetachSprites 0x005300E0 (vslot 0x3A4)(a, b): detach_sprites (one draw for b == 0x29A; Oberon::MoveAlpoToHere(held, -1): hold.js)
  detachSprites(a, b) {
    this.ev('detachSprites', a, b);
    const held = this.getControlSprite();
    if (held === null || held === undefined) return;
    this._endControlSprite();
    const run = this.pet.run;
    const real = isDict(held);
    if (this.isThisAMouse(held)) {
      this.ev('sprite.field', held, 0x3D98, null);
      if (held.mouseObj) held.mouseObj.grabber = null;   // the mouse's +0x3D98 XTSmartPtr (mice.js)
    }
    if (real && ssIsToy(held)) {
      setGrabbing(run, held, null, this.sprite);
      hold.setSpeed(held, 0.0);
    } else if (!real && !this.isThisAPet(held)) {
      this.ev('sprite.setGrabbing', held, null, this.sprite);
      this.ev('sprite.setSpeed', held, 0);
    }
    if (a !== -1 && !this.isThisAPet(held) && !this.isThisAMouse(held)) {
      if (real) hold.setSpeed(held, a);
      else this.ev('sprite.setSpeed', held, a);
      let ang = b;
      if (b === 0x29A) ang = ((this.rng.rand() >> 2) & 0xFF) - 0x80;
      if (real) hold.setAngle(held, ang);
      else this.ev('sprite.setAngle', held, ang);
    }
    if (real) hold.moveAlpoToHere(run, held, -1);
    else this.ev('moveAlpoToHere', held, -1);
    if (this.f3EF8) this.setPetIAmCarrying(null);
    const r = this.getSpriteRotation1(this.sprite);
    if (real) {                                       // the scene sprite's fields: in vars
      hold.setZfix(held, this.sprite, Math.abs(r) < 0x40 ? 3 : 0);       // XTSmartPtr +0x3B80
    }
    this.ev('sprite.field', held, 0x3B90, Math.abs(r) < 0x40 ? 3 : 0);
    this.f4940 = held;                                // XTSmartPtr +0x4934 (RunUpdate clears it)
  }

  // sp->SetUsed(this pet) (vslot 0x278; hold.js setUsed). A sprite that is not a scene toy: an event.
  // A pet or a mouse has no filmstrip (+0x3C2C) and an empty foley sound: SetGrabbing(NULL, this pet) is all.
  // The cursor needs no more than the event: no filmstrip; SetGrabbing 0x00522860 leaves its z at 0 and stores this pet in
  // +0x3C60, which only SetGrabbing reads; the foley sound wants +0x3BD8 >= 30.0 (0x00522AEA), it is 20 at most
  setUsed(sp) {
    if (isDict(sp) && ssIsPet(sp) && sp.pet?.brain) { sp.pet.brain.setGrabbing(null, this.sprite); return; }
    if (isDict(sp) && sp.mouseObj) { setGrabbing(this.pet.run, sp, null, this.sprite); return; }
    const c = theCase(this.pet.run);
    if (c !== null && sp === c.s) { caseSetUsed(c, this.pet.run); return; }
    if (!(isDict(sp) && ssIsToy(sp)) || !hold.setUsed(this.pet.run, sp, this.sprite)) this.ev('setUsed', sp);
  }

  // sp->SetVelocity(XTPoint<int>) (vslot 0x29C, AlpoSprite 0x00522B70). A pet or a mouse: the fields alone
  setSpriteVelocity(sp, x, y) {
    const b = isDict(sp) && ssIsToy(sp) ? this.pet.run.beh[sp.id] ?? null : null;
    if (b === null) {
      if (isDict(sp) && sp.vars) hold.setVelocity(sp, x, y);
      else this.ev('sprite.setVelocity', sp, x, y);
      return;
    }
    b.setVelocity(sp, x, y);
  }

  // PetSprite::GetPetIAmCarrying 0x0054C400 (vslot 0x728): +0x3EF8
  getPetIAmCarrying() { return this.f3EF8 || null; }

  // PetSprite::SetPetIAmCarrying 0x00490440 (vslot 0x724)
  // (no old == new test). No draws
  setPetIAmCarrying(sp) {
    const old = this.f3EF8 ? brainOf(this.f3EF8) : null;
    if (old !== null && old !== undefined) {
      old.f3EE8 = 0;
      old.f4910 = 1;
      old.setGrabbing(null, 0);
    }
    if (sp !== null && sp !== undefined) {
      this.f3EF8 = sp;
      const o = brainOf(sp);
      if (o !== null && o !== undefined) {
        o.f3EE8 = this.sprite;
        o.setGrabbing(this.sprite, 0);
      }
      this.ev('fudger.setLowerLim', 0x4C0, 0x1E);
    } else {
      this.f3EF8 = 0;
      this.ev('fudger.setLowerLim', 0x4C0, 'PetzInfo+0x49CC');
    }
  }

  // ScriptSprite::UpdateShiftSprite 0x0045A050 (vslot 0x108), from PetSprite::RunUpdate at 0x0054ECE5:
  // the held sprite's hold point onto ball +0x3310 (Shift = SetHoldPoint): a toy's (toybeh/_grab.js),
  // a held pet's (any pet: its rect moved so its hold point, ball +0x3310 or the rect centre, is
  // there; +0x3BD0, +0x3BB4 cleared, SetDirty to the host pet); then own SetDirty(its rect / region,
  // false). No draws
  updateShiftSprite() {
    const sp = this.f330C ?? null;
    if (sp !== null && this.f3310 > -1 && isDict(sp)) this.shiftSprite(sp, ...this.getHoldPoint());
    const held = this.f32FC ?? null;
    if (isDict(held) && 'rect' in held) {
      const run = this.pet.run;
      hold.setDirtyRect(run, this.pet.s, held.rect, false);
      hold.setDirtyRegion(run, this.pet.s, held, false);
    }
  }

  // the pet's own GetHoldPoint (vslot 0x3C) while its ball +0x3310 is one
  getHoldPoint() { return this.getBallPoint(this.sprite, this.f3310); }

  // sp's ScriptSprite::Shift 0x0045A0C0 (vslot 0x10C): see updateShiftSprite
  shiftSprite(sp, x, y) {
    const run = this.pet.run;
    if (sp.mouseObj) { sp.mouseObj.setHoldPoint(x, y); return; }
    if (ssIsToy(sp)) { setHoldPoint(run, run.beh[sp.id] ?? null, sp, x, y); return; }
    const o = brainOf(sp) ?? null;
    if (o === null || o === this) return;
    const r = sp.rect;
    const cx = cdiv(r[0] + r[2], 2), cy = cdiv(r[1] + r[3], 2);
    const [hx, hy] = o.f3310 > -1 ? o.getBallPoint(o.sprite, o.f3310) : [cx, cy];
    const mx = x - hx, my = y - hy;
    sp.rect = [r[0] + mx, r[1] + my, r[2] + mx, r[3] + my];
    const v = (sp.vars ??= {});
    v.moved = true;
    v.s3BB4 = [0, 0, 0, 0];
    if (v.hostPet !== null && v.hostPet !== undefined) hold.hostedSetDirty(run, sp, true);
  }

  // CharacterSprite::IsSpriteBeingHeldBySprite2 0x0052EC20 (vslot 0x338)(sp, holder): holder the
  // cursor -> IsSpriteBeingHeldByCursor1(sp); else IsSpriteBeingHeldByThisPetOrMouse2
  isSpriteBeingHeldBySprite2(sp, holder) {
    if (holder === this.cursorSprite) return this.isSpriteBeingHeldByCursor1(sp);
    return this.isSpriteBeingHeldByThisPetOrMouse2(sp, holder);
  }

  // CharacterSprite::IsSpriteBeingHeldByThisPetOrMouse2 0x0052EC50 (vslot 0x33C): holder a pet or a
  // mouse and holder->GetControlSprite() (vslot 0x100) == sp.
  isSpriteBeingHeldByThisPetOrMouse2(sp, holder) {
    if (!(this.isThisAPet(holder) || this.isThisAMouse(holder))) return false;
    if (holder === this.sprite) return this.getControlSprite() === sp;
    return controlSprite(holder) === sp;
  }

  // CharacterSprite::GetSpriteSpeed1 0x0052E830 (vslot 0x328): NULL -> 0; held by the cursor
  // (vslot 0x334) -> the rounded length of the mouse motion (g_ShlGlobals +0x2F8..+0x304); else
  // ftol(sp->GetSpeed()) (AlpoSprite::GetSpeed 0x00520CC0: the double +0x3BD8). No draws.
  // A scene toy's speed is toyphys' s3BD8; anything else 0.
  getSpriteSpeed1(sp) {
    if (sp === null) return 0;
    if (this.isSpriteBeingHeldByCursor1(sp)) {               // the mouse's motion since the last frame
      const g = this.shl;
      return roundDist((g.f2F8 ?? 0) - (g.f300 ?? 0), (g.f2FC ?? 0) - (g.f304 ?? 0));
    }
    return Math.trunc(ssGetSpeed(this.pet.run, sp)) + 0;    // ftol: truncation
  }

  // CharacterSprite::CanIPounce 0x0052F230 (vslot 0x39C): true (no breed DLL overrides it)
  canIPounce() { return true; }

  // sp->PushEvent(ev, a, b) (vslot 0x77C on another pet): petsensors.js SensorsMixin's (installed
  // first, so this one is only a fallback)
  pushEventTo(sp, ev, a, b) { SensorsMixin.prototype.pushEventTo.call(this, sp, ev, a, b); }

  // PetSprite::PlayDogAction4 0x0048F4E0 (vslot 0x6C4)(a, flag, sp1, sp2): +0x4B98 = flag,
  // ResetStack(0, 5), +0x4B34 = 0, +0x4B20 = sp1, +0x4B30 = sp2, PushDogAction(a), NewState(1).
  // (petbrain.js Brain.playDogAction4 leaves the sprites out)
  playDogAction4Full(a, flag, sp1, sp2) {
    this.f4B98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.f4B34 = 0;
    this.f4B20 = sp1;
    this.f4B30 = sp2;
    this.pushDogAction(a);
    this.newState(ST_METASCRIPT);
  }

  // PetSprite::SkidorJumpDockToSprite2 0x0048FB30 (vslot 0x6E8): +0x4B20 = sp, +0x4B34 = ua,
  // ResetStack(1, 5), NewState(0x14)
  skidorJumpDockToSprite2(sp, ua) {
    this.f4B20 = sp;
    this.f4B34 = ua;
    this.resetStack(1, 5);
    this.newState(ST_SKIDOR_JUMP_DOCK);
  }

  // PetSprite::GetSwatCone 0x0054C3A0 (vslot 0x470)(bool): 0x1E (no breed override)
  getSwatCone(flag) { return flag && this.pet?.drawer?.breed === 'Dogz/Labrador' ? 0x3C : 0x1E; }   // Labrador.dog 0x100013E0

  // PetSprite::SwatSprite1 0x0048FD00 (vslot 0x6F8): ResetStack(0, 5), +0x4B20 = sp, NewState(0x3E)
  // (StateSwatting 0x00515CE0)
  swatSprite1(sp) {
    this.resetStack(0, 5);
    this.f4B20 = sp;
    this.newState(0x3E);
  }

  // -- swatting
  // CharacterSprite::GetOrientationInfo 0x00530860 (vslot 0x3D8)(ball, &ballPt, sp, &loc,
  // &FacingDirection, &delta) -> [ballPt, loc, dir, delta]. dir from the own rotation r
  // (GetSpriteRotation1): sp not in the shelf (IsSpriteInShelf1): r in [-0x60, -0x20] -> 2,
  // (-0x20, 0x20] -> 1, (0x20, 0x60] -> 0, else 3; in the shelf: r > 0x60 or r <= -0x60 -> 1,
  // [0x40, 0x60] -> 2, (-0x40, 0x40) -> 3, (-0x60, -0x40] -> 0. ballPt = own GetBallPoint(ball),
  // loc = GetSpriteLocation1(sp), delta = loc - ballPt. No draws.
  getOrientationInfo(ball, sp) {
    const shelf = this.isSpriteInShelf1(sp);
    const r = this.getSpriteRotation1(this.sprite);
    let d;
    if (!shelf) {
      if (r >= -0x60 && r <= -0x20) d = 2;
      else if (r > -0x20 && r <= 0x20) d = 1;
      else if (r > 0x20 && r <= 0x60) d = 0;
      else d = 3;
    } else if (r >= 0x40) d = r > 0x60 ? 1 : 2;
    else if (r <= -0x60) d = 1;
    else d = r > -0x40 ? 3 : 0;
    const bp = this.getBallPoint(this.sprite, ball);
    const loc = this.getSpriteLocation1(sp);
    return [bp, loc, d, [loc[0] - bp[0], loc[1] - bp[1]]];
  }

  // The swatting paw: MapFromUBall(6) when +0x4944 == 0, else (7)
  swatPaw() { return this.mapFromUBall(this.f4944 === 0 ? 6 : 7); }

  // PetSprite::GetSwatMissDistance 0x00516CB0 (vslot 0x5F8): p = the paw's ball point
  // (MapFromUBall(6) and (7) both mapped, +0x4944 picks); d = RoundHalfAway(|location of +0x4B20 -
  // p|); 0 when p is inside GetSpriteDrawRect1(+0x4B20) (L <= x < R, T <= y < B); 1000 when
  // IsShelfHere0, GetIsBehind(g_Case, 1) (vslot 0x1BC) and p inside the case's GetDrawRect. No draws.
  getSwatMissDistance() {
    this.mapFromUBall(6);
    this.mapFromUBall(7);
    const [x, y] = this.getBallPoint(this.sprite, this.swatPaw());
    const [tx, ty] = this.getSpriteLocation1(this.f4B20);
    let d = roundDist(tx - x, ty - y);
    if (ptIn(this.getSpriteDrawRect1(this.f4B20), x, y)) d = 0;
    if (this.isShelfHere() && this.getIsBehindCase()) {
      if (ptIn(this.spriteRect(this.gCasePtr()), x, y)) return 1000;
    }
    return d;
  }

  // g_Case_ptr->SetVelocity (vslot 0x29C), PlaySoundIndex(idx, 0, 100, 0, 0) (vslot 0x2A8): petcase.js
  caseSetVelocity(x, y) { theCase(this.pet.run).setVelocity(x, y); }
  casePlaySound(idx) { this.pet.run.sound(this.gCasePtr(), idx, 0, 100, 0, 0); }

  // AlpoSprite::GetIsBehind(g_Case, true) 0x00521C00 (vslot 0x1BC) on this pet (a Match over the area)
  getIsBehindCase() {
    return getIsBehind(this.pet.run, this.sprite, this.gCasePtr());
  }

  // PetSprite::GetTargetHeight 0x00516E20 (vslot 0x5FC)(sp, ball) -> 1..8: GetOrientationInfo(ball,
  // sp); h = -delta.y (the own ball below sp's location), m = +0x3E08: h > ftol(m * 0.8) -> 8; >
  // ftol(m * 0.45) -> 7; > ftol(m * 0.3) -> 6; > ftol(m * 0.2) -> facing 1 and delta.x > 0 -> 4,
  // facing 1 and delta.x < -0x28 -> 5, else 3; else h > ftol(m * -0.2) -> 2, else 1 (doubles
  // 0x0059C360 / 0x0059C358 / 0x0059A7C8 / 0x0059C350 / 0x0059C348). No draws.
  getTargetHeight(sp, ball) {
    const [, , d, delta] = this.getOrientationInfo(ball, sp);
    const h = -delta[1];
    const m = this.f3E08;
    if (h > Math.trunc(m * 0.8)) return 8;
    if (h > Math.trunc(m * 0.45)) return 7;
    if (h > Math.trunc(m * 0.3)) return 6;
    if (h > Math.trunc(m * 0.2)) {
      if (delta[0] > 0 && d === 1) return 4;
      if (delta[0] < -0x28 && d === 1) return 5;
      return 3;
    }
    return h > Math.trunc(m * -0.2) ? 2 : 1;
  }

  // dynamic_cast<AlpoSprite *>(sp->+0x3B68): the sprite whose Host list holds sp (null in an Area
  // or for NULL). The port keeps no back pointer: searched (spritesearch's hostSpriteOf).
  hostAlpoOf(sp) {
    return sp === null ? null : hostSpriteOf(this, sp);
  }

  // Oberon::MoveAlpoToHere(sp, -1) 0x0054A5D0 on another sprite: Host::RemAlpo from its host,
  // Host::AddAlpo into the current area, Oberon_NumberSprites (hold.js; a pet's Host too). PORT:
  // out of a toy's Host (vars.hosted) the toys' RemAlpoExtraCode / RemInHostExtraCode /
  // AddInHostExtraCode are events.
  moveSpriteToHere(sp) {
    if (isDict(sp)) hold.moveAlpoToHere(this.pet.run, sp, -1);
    this.ev('moveAlpoToHere', sp, -1);
  }

  // sp->SetDrawPoint (vslot 0x38, AlpoSprite::SetDrawPoint 0x00522220: scenebeh/_engine.js setDrawPoint,
  // ClipToPlaypen included). A sprite that is not a scene dict: an event.
  setSpriteDrawPoint(sp, x, y) {
    if (!isDict(sp) || !('rect' in sp)) { this.ev('sprite.setDrawPoint', sp, [x, y]); return; }
    setDrawPoint(sp, x, y);
  }

  // PetSprite::DropSprite2 0x0048E840 (vslot 0x664)(ua, sp): ResetStack(0, 5), +0x4B34 = ua,
  // +0x4B30 = sp, NewState(0x19)
  dropSprite2(ua, sp) {
    this.resetStack(0, 5);
    this.f4B34 = ua;
    this.f4B30 = sp;
    this.newState(ST_DROP_SPRITE);
  }

  // -- turning / edges
  // PetSprite::BounceToRotation1 0x0048E550 (vslot 0x648)(int): +0x3CD4 = rot, ResetStack(0, 5),
  // NewState(0x17) (StateBounceToRotation 0x00498650). (Replaces locomote's stand-in, which left
  // +0x3CD4 out.)
  bounceToRotation1(rot) {
    this.f3CD4 = rot;
    this.resetStack(0, 5);
    this.newState(ST_BOUNCE_TO_ROTATION);
  }

  // PetSprite::TryToTargetAnEdge6 0x004905A0 (vslot 0x738)(EdgeName, bool, XTPoint *, int *a, int *b,
  // XTSmartPtr<Ledge> const &) -> [edge, pt, a, b]. Only EdgeName 8 (the case
  // PlanSharpenClawsOnSprite uses, 0x004906DF) is transcribed: no ledge -> 0; the ledge rect (+0xC
  // L, +0x10 T, +0x14 R), h = +0x3E08 / 2: the left side is usable when L - h > screen L + h and (T >
  // screen T + 0x14 or not flag), the right side when R + h < screen R - h and the same T test;
  // both -> percentChance(50) (vslot 0x2BC, one draw) ? 6 : 7; only left -> 6, only right -> 7;
  // neither -> 0. 6: pt = (L - +0x3E08, T + (dog 0x32 / else 0x96)), a = -0x80, b = 0; 7: pt = (R +
  // +0x3E08, same y), a = 0, b = 0x80. No other draws.
  tryToTargetAnEdge6(edge, flag, ledge) {
    if (edge === 1 || edge === 2 || edge === 5) {            // the walls and the ceiling: PlanClimbWall's (goalssv.js)
      const [wL, wT, wR, wB] = this.screen();
      let [x, y] = this.getSpriteLocation1(this.sprite);
      if (edge === 1) return [1, [wL + this.f3E08, y], 0, 0x80];
      if (edge === 2) return [2, [wR - this.f3E08, y], -0x80, 0];
      y += this.getAdjValue(1) === 1 ? 0x32 : 0x96;
      const hh = cdiv(this.f3E0C, 2) * 2;
      if (y > wB - hh) y = wT + hh;
      return [5, [x, y], -0x20, 0x20];
    }
    if (edge !== 8) return [edge, null, 0, 0];
    if (ledge === null || ledge === undefined) return [0, null, 0, 0];
    const r = (ledge !== null && typeof ledge === 'object' && !Array.isArray(ledge) && 'rect' in ledge) ? ledge.rect : ledge;
    const [L, T, R] = r;
    const [sL, sT, sR] = this.screen();
    const h = cdiv(this.f3E08, 2);
    const left = L - h > sL + h && (T > sT + 0x14 || !flag);
    const right = h + R < sR - h && (T > sT + 0x14 || !flag);
    let e;
    if (left) e = right ? (percentChance(this, 0x32) ? 6 : 7) : 6;
    else if (right) e = 7;
    else return [0, null, 0, 0];
    const y = (this.getAdjValue(1) === 1 ? 0x32 : 0x96) + T;
    if (e === 6) return [6, [L - this.f3E08, y], -0x80, 0];
    return [7, [this.f3E08 + R, y], 0, 0x80];
  }

  // -- territory
  // CharacterSprite::s_TerritoryMarkings 0x00643430: a static pfarray<TerritoryMarking, 2> (0x18
  // each: +0 word pet token (0 = free), +4 x, +8 y, +0xC strength, +0x10 byte valid, +0x14
  // g_ShlGlobals+0x360 when set). Static: kept on the run (shared by its pets).
  _territory() {
    const run = this.pet.run.session ?? this.pet.run;
    // Static, never cleared: the session's (a mark left in one area still counts in the next), or a lone run's
    if ((run.territoryMarkings ?? null) === null) run.territoryMarkings = [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
    return run.territoryMarkings;
  }

  // The word +0x3698 a marking stores. PORT: locomote's spriteToken is 2 for every pet, so the
  // pet's sprite id stands in (only
  // compared for equality, and with 0 = free slot).
  _territoryToken() {
    const id = isDict(this.sprite) ? (this.sprite.sid ?? null) : null;
    return id || this.spriteToken(this.sprite);
  }

  // CharacterSprite::GetStrongestTerritoryMarking 0x00530C00 (vslot 0x3EC) -> [x, y] or null: over
  // the markings of other pets (token != 0 and != own +0x3698): score = strength /
  // max(round(distance) / 10, 1), at least 1; the first strictly best wins
  getStrongestTerritoryMarking() {
    const me = this.getSpriteLocation1(this.sprite);
    const tok = this._territoryToken();
    let best = -1, bestScore = 0;
    const t = this._territory();
    for (let i = 0; i < t.length; i++) {
      const m = t[i];
      if (m[0] === 0 || m[0] === tok) continue;
      const d = cdiv(roundDist(me[0] - m[1], me[1] - m[2]), 10);
      let s = cdiv(m[3], d > 1 ? d : 1);
      s = s > 1 ? s : 1;
      if (best === -1 || s > bestScore) { best = i; bestScore = s; }
    }
    if (best === -1) return null;
    const m = this._territory()[best];
    return [m[1], m[2]];
  }

  // CharacterSprite::SetTerritoryMarking 0x00530D90 (vslot 0x3F0): the first free slot; else the
  // one its buggy "oldest" scan picks (it compares the kept time with the next slot's *token*: a
  // slot is taken when the time so far is 0 or greater than that token)
  setTerritoryMarking(pt, strength) {
    const t = this._territory();
    let free = -1, old = -1, oldT = 0;
    for (let i = 0; i < t.length; i++) {
      const m = t[i];
      if (free !== -1) break;
      if (m[0] === 0) free = i;
      if (oldT === 0 || oldT > tokNum(m[0])) { oldT = m[5]; old = i; }
    }
    const k = free !== -1 ? free : old;
    const shl = this.shl ?? null;
    let now = shl !== null && 'f360' in shl ? shl.f360 : null;
    if (now === null) now = this.pet.run.tick;        // PORT: g_ShlGlobals+0x360 = the frame counter
    t[k] = [this._territoryToken(), pt[0], pt[1], strength, 1, now];
    this.ev('setTerritoryMarking', k, pt[0], pt[1], strength);
  }

  // -- what petsensors.js does not have

  // CharacterSprite::IsSpriteJuxtaposedWithShelf1 0x0052EDA0 (vslot 0x358) (sp, flag): false for
  // NULL or without the case (vslot 0x354). r = sp's draw rect, c = the case's: x = r.l or r.r
  // within [c.l, c.r]; y = c.t - (r.b - r.t) / 2 < r.b < c.b; j = x and y. flag -> j; else j or
  // GetDrawPoint(sp).y > (c.t + c.b) / 2 (C divisions).
  isSpriteJuxtaposedWithShelf1(sp, flag) {
    if (sp === null || !this.isShelfHere()) return false;
    const r = sp.rect;
    const run = this.pet.run;
    const c = (run.case.s ?? run.case).rect;           // g_Case_ptr's draw rect
    const h = r[3] - r[1];
    const jx = (c[0] <= r[0] && r[0] <= c[2]) || (c[0] <= r[2] && r[2] <= c[2]);
    const jy = c[1] - cdiv(h, 2) < r[3] && r[3] < c[3];
    const j = jx && jy;
    if (flag || j) return j;
    return cdiv(r[1] + r[3], 2) > cdiv(c[1] + c[3], 2);
  }

  // AlpoSprite::PlaySoundIndex 0x00522E60 (vslot 0x2A8) on this pet: no rand(); the run's sound log,
  // else an event
  playSoundIndex(idx, loop, vol, pan, pitch) {
    const run = this.pet?.run ?? null;
    if (run !== null && typeof run.sound === 'function') run.sound(this.sprite, idx, loop, vol, pan, pitch);
    else this.ev('playSoundIndex', idx, loop, vol, pan, pitch);
  }
}

// The mixin members that must REPLACE what Brain already has (locomote's docking PORT stubs; the
// cursor test; the holding members, whose Brain versions are null / event stand-ins;
// GetSpriteSpeed1, a 0 stand-in in goalfilters). Everything else only fills what is missing.
export const OVERRIDES = ['bounceToRotation1', 'getSpriteSpeed1', 'resetDockingVariables0', 'bounceDockToSprite2',
  'isSpriteBeingHeldByCursor1', 'detachSprites', 'vmSprite330C', 'getControlSprite'];

// ------------------------------------------------------------------------------------------------
// States

// StateBounceDock::Execute 0x004975E0 (state 0x13): one hop that puts the pet's ball +0x3CB8 on
// the dock point of +0x4B20 (GetBounceDockPoint(+0x4B20, +0x3C84) + (+0x3C8C, +0x3C90)). Enter: a
// dead percent draw (`% 100 < 0`), the hop UAction +0x4B34 (0x45 GetIsAdult (its draw) or 50 %, else 0x46; 0x46
// without g_ShlGlobals+0x30), the rotation (+0x3C88 relative to a pet target; else near the
// horizon a random sideways one, else facing the target), then where ball 6 will be after the hop
// (GetBallPointAfterSimulation) -> setFudgerRate(0, 2000) setFudgerTarget(0, rot)
// alignBallToPtSetup(ball 6, x, y), +0x4B80. A dock point above the horizon or across the shelf
// edge: UAction 1 only. Cue 0: the rect jumps so ball 6 is on +0x4B80. Script end: within +0x3C78
// of the dock point and ball 6 within 15 of +0x4B80 (and not UAction 1) -> step status 3, else 4.
export function stateBounceDock(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4924 = 0;
    crand(rng, 100);                         // `< 0`: never true (MapFromUNeutral(5) -> 0x48 dead)
    if (b.vm.env.shl30) {
      if (b.getIsAdult() || crand(rng, 100) >= 50) b.f4B34 = 0x45;   // vslot 0x468 (0x00497660)
      else b.f4B34 = 0x46;
    } else {
      b.f4B34 = 0x46;
    }
    const [x, y] = b.getBounceDockPoint(b.f4B20, b.f3C84);
    b.f3CCC = [x + b.f3C8C, y + b.f3C90];
    let across = false;
    if (b.isShelfHere()) {
      across = b.isSpriteJuxtaposedWithShelf1(b.sprite, 1) !== b.isSpriteJuxtaposedWithShelf1(b.f4B20, 1);
    }
    if (b.isPointAboveHorizon1(b.f3CCC[0], b.f3CCC[1]) || across) {
      b.f4B34 = 1;
    } else {
      let rot;
      if (b.f3C88 !== NO_ROT) {
        if (b.isThisAPet(b.f4B30)) rot = normAngle(b.getSpriteRotation1(b.f4B30) + b.f3C88);
        else rot = b.f3C88;
      } else if (b.f3CCC[1] - b.areaHorizonAt(b.f3CCC[0], b.f3CCC[1]) < 0x32) {
        const r = b.getSpriteRotation1(b.sprite);
        if (r >= 0) rot = r < 0x60 ? rand2(b, 0x60, 0x7F) : r;
        else rot = r > -0x60 ? rand2(b, -0x7F, -0x60) : r;
      } else {
        rot = b.getAngleBetweenSprites2(b.f4B20, b.sprite);
      }
      rot = normAngle(rot);
      const ball6 = b.mapFromUBall(6);
      const [bx, by] = b.getBallPointAfterSimulation(ball6, b.mapFromUAction(b.f3C74), -1, rot,
        [b.f3CCC[0], b.f3CCC[1]], b.f3CB8);
      b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, rot,
        V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(6), bx, by, END);
      b.f4B80 = [bx, by];
    }
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    b.f4924 = 1;
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    const [px, py] = b.getBallPoint(b.sprite, b.mapFromUBall(6));
    const rc = b.getSpriteDrawRect1(b.sprite);
    const dx = b.f4B80[0] - px;
    const dy = b.f4B80[1] - py;
    b.setDrawRect([rc[0] + dx, rc[1] + dy, rc[2] + dx, rc[3] + dy]);
    if (b.getAdjValueOf(b.f4B20, 2) === 0x16) b.setUsed(b.f4B20);   // +0x4B20 vslot 0x278 SetUsed(pet)
  }
  if (r & 1) {
    let [x, y] = b.getBounceDockPoint(b.f4B20, b.f3C84);
    x += b.f3C8C;
    y += b.f3C90;
    const near = roundDist(b.f3CCC[0] - x, b.f3CCC[1] - y) <= b.f3C78;
    const [px, py] = b.getBallPoint(b.sprite, b.mapFromUBall(6));
    const d = roundDist(b.f4B80[0] - px, b.f4B80[1] - py);
    if (near && d <= 0xF && b.f4B34 !== 1) {
      b.setPlanStepStatus(3);
      return;
    }
    b.setPlanStepStatus(4);
  }
}

// StateCatStalking::Execute 0x00491A00 (state 0x1F): creep toward +0x4B20. Enter: head tracking,
// transition to the crouch MapFromUNeutral(0xC), +0x4954 = -1, Fudger +0x4C0 lower limit 0. Exit:
// SetTargetSprite(0), Fudger +0x1E0 Reset, +0x4C0 lower limit PetzInfo+0x49CC. Each time the
// script ends: facing away (|angle| > 100) -> cat actions 0x103, 0x350 (turn); close, in front and
// on screen: trait 3 <= 20 and 50 % -> 0x102, else a target above the horizon keeps stalking
// (`stuck`), else step status 3 (pounce). Then: off screen -> rotation set at the target; 25 %
// with adj 0xC == 100 -> ear UAction 0x20B layered; 90 %: not stuck -> 20 %: 0xAE / 0xAF (sniff) +
// PetGetsTiredAndHungry(1, 1), else the creep action +0x4954 (PickFrom4(0x69, 0x14B, 0x14B,
// 0x14B), kept) with targetSprite(token, 5, 5, 3); stuck / 10 %: a third stuck stop 50 % -> status
// 4, else 0x16 (pause). PopScript again in the same tick.
export function stateCatStalking(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
    b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(0xC));
    b.f4954 = -1;
    b.ev('fudger.setLowerLim', 0x4C0, 0);
  }
  if (exit) {
    b.vm.target = null;
    b.ev('setTargetSprite', null);                             // vslot 0xD8
    b.ev('fudger.reset', 0x1E0);
    b.ev('fudger.setLowerLim', 0x4C0, 'PetzInfo+0x49CC');
    return;
  }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  const me = b.getSpriteLocation1(b.sprite);
  const t = b.getSpriteLocation1(b.f4B20);
  const a = ptAngle(b, me, t);
  const diff = a - b.getSpriteRotation1(b.sprite);            // kept unnormalised (the 0xAE / 0xAF test)
  const dang = normAngle(diff);
  const dist = roundDist(me[0] - t[0], me[1] - t[1]);
  if (dang > 100 || dang < -100) {
    b.pushCatAction(0x103);
    b.pushCatAction(0x350);
    b.popScript();
    return;
  }
  let stuck = false;
  if (b.getSpriteScreenArea(b.f4B20) !== 3 && -0x28 < dang && dang < 0x28 && dist <= 3 * b.f3E08) {
    if (b.getTraitValue2(b.sprite, 3) <= 0x14 && crand(rng, 100) < 0x32) {
      b.pushCatAction(0x102);
    } else if (b.isSpriteAboveHorizon1(b.f4B20)) {
      stuck = true;
    } else {
      b.setPlanStepStatus(3);
      return;
    }
  }
  const [L, T, R, B] = b.screen();
  const rc = b.spriteRect(b.sprite);                          // vslot 0x28 GetDrawRect
  if (!(rc[0] < R && rc[1] < B && rc[2] > L && rc[3] > T)) {
    const t2 = b.getSpriteLocation1(b.f4B20);
    const me2 = b.getSpriteLocation1(b.sprite);
    const ang = ptAngle(b, me2, t2);
    b.vm.nbs.rot = ang;                                       // +0x31F8
    b.f31F8 = ang;
    b.ev('log', `PET IS OFFSCREEN; ARTIFICIALLY ROTATING IT to angle ${ang}`);
  }
  if (crand(rng, 100) < 0x19 && b.getAdjValueOf(b.f4B20, 0xC) === 0x64 && b.vm.env.shl30) {
    b.pushLayeredUAction(0x20B, 1, 0);
  }
  if (crand(rng, 100) < 0x5A && !stuck) {
    b.f4B78 = 0;
    if (crand(rng, 100) >= 0x50 && b.vm.env.shl30) {
      b.f4954 = -1;
      b.pushCatAction(diff < 0 ? 0xAF : 0xAE);
      b.petGetsTiredAndHungry(1, 1);
    } else {
      if (b.f4954 === -1) b.f4954 = pickFrom4(b, 0x69, 0x14B, 0x14B, 0x14B);
      b.ev('fudger.setAimRate', 0x1E0, 100);
      let tgt;
      if (b.isSpriteAboveHorizon1(b.f4B20)) {
        const [x, y] = b.getSpriteLocation1(b.f4B20);
        const h = b.areaHorizonAt(x, y);
        b.f4AE0.place(x, h);
        tgt = b.f4AE0;
      } else {
        tgt = b.f4B20;
      }
      b.vm.pushScriptElements(V_TARGET_SPRITE, b.spriteToken(tgt), 5, 5, 3, END);
      b.pushCatAction(b.f4954);
      b.petGetsTiredAndHungry(1, 1);
    }
  } else {
    if (stuck) {
      const old = b.f4B78;
      b.f4B78 = old + 1;
      if (old > 2 && crand(rng, 100) < 0x32) {
        b.setPlanStepStatus(4);
        return;
      }
    }
    b.pushCatAction(0x16);
    b.f4954 = -1;
  }
  b.popScript();
}

// StateSnagPouncing::Execute 0x004925F0 (state 0x21): enter: SetupPounce; from the pose
// MapFromUNeutral(0xE) first back to (1); alignBallToPtSetup(paw ball, location of +0x4B20);
// transition to MapFromUNeutral(0xE) (the leap); PetGetsTiredAndHungry(5, 1). Script end:
// IsSafeToAttachSprite(+0x4B20, paw, 0x1E) (the paw landed on its rect) -> NewState(0x22)
// SnagHanging, else step status 4.
export function stateSnagPouncing(b, enter, exit) {
  if (enter) {
    b.setupPounce();
    const [x, y] = b.getSpriteLocation1(b.f4B20);
    if (b.vm.startPose === b.mapFromUNeutral(0xE)) b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(1));
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.snagBall(), x, y, END);
    b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(0xE));
    b.petGetsTiredAndHungry(5, 1);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (b.isSafeToAttachSprite(b.f4B20, b.snagBall(), 0x1E)) {
    b.newState(ST_SNAG_HANGING);
    return;
  }
  b.setPlanStepStatus(4);
}

// StateSnagHanging::Execute 0x00492840 (state 0x22): hanging from +0x4B20 (the cursor). Enter:
// enableSwing(token), +0x214 = 0, force feedback. Exit: throwMe, +0x358 = +0x2A0 = 0, Fudger
// +0x1E0 drift 0, +0x214 = 1, force feedback; +0x4970 -> CleanUpAfterTugging(0). Tick: while
// +0x4B20 cannot be taken yet (IsSafeToAttachSprite(+0x4B20, paw, 0x1E) false: the paw is not on
// its rect), is not in a container, the button is down (g_ShlGlobals+0x2DA) and the cursor is on
// screen: at each script end 10 % -> step status 3 (hanging from the cursor) / 4, else drift
// rand2(-5, 5) and UAction 0x91; SnagHangDraw (hang at the mouse). Otherwise: snag it
// (AttachSprite(+0x4B20, paw, 0, -1, 0, 1, 0) + SetUsed, when in no container, the cursor on
// screen and nothing else holds it), ResetStack(2, 5), status 4 (container / cursor off screen) or 3.
export function stateSnagHanging(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.vm.pushScriptElements(V_ENABLE_SWING, b.spriteToken(b.f4B20), END);
    b.vm.f214 = 0;
    b.forceFeedback(0.8);                         // float 0x0059A8B8
  }
  if (exit) {
    b.vm.pushScriptElements(V_THROW_ME, END);
    b.ev('fudger.setState', 0x350, 0);              // +0x358, +0x2A0: tilt and roll go idle
    b.ev('fudger.setState', 0x298, 0);
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    b.vm.f214 = 1;
    b.forceFeedback(1.0);                         // 0x004CB9F0(&1.0f)
    b.forceFeedback('stop');                      // 0x004CBB10 (DeviceIoControl code 7)
    if (b.f4970) b.cleanUpAfterTugging(0);
    return;
  }
  let [popped, r] = b.popScript();
  if (popped) return;
  const inCont = b.isSpriteInContainer1(b.f4B20);
  const up = !(b.shl.b2DA ?? 0);                  // g_ShlGlobals+0x2DA == 0
  const [L, T, R, B] = b.screen();
  const [cx, cy] = b.drawPoint(b.cursorSprite);   // g_CursorSprite vslot 0x34
  const off = !(L <= cx && cx < R && T <= cy && cy < B);
  const paw = b.snagBall();
  if (!b.isSafeToAttachSprite(b.f4B20, paw, 0x1E) && !inCont && !up && !off) {
    if (r & 1) {
      if (crand(rng, 100) < 10) {
        b.setPlanStepStatus(b.f4B20 === b.cursorSprite ? 3 : 4);
        return;
      }
      b.ev('fudger.setDriftTarget', 0x1E0, rand2(b, -5, 5));
      b.pushUAction(0x91);
      [popped, r] = b.popScript();
      if (popped) return;
    }
    b.snagHangDraw();
    return;
  }
  let hold = true;
  const sp = b.f4B20;
  if (sp === null || b.isSpriteBeingHeldByAPetOrMouse1(sp) || b.getAdjValueOf(sp, 8) === 0x64) hold = false;
  if (!inCont && !off && hold) {
    b.attachSprite(sp, paw, 0, -1, 0, 1, 0);
    b.setUsed(sp);
  }
  b.resetStack(2, 5);
  if (b.f4970) {
    b.cleanUpAfterTugging(1);
    return;
  }
  b.setPlanStepStatus(inCont || off ? 4 : 3);
}

// StatePreStalking::Execute 0x004917A0 (state 0x1E): enter: SetHeadTracking(1, +0x4B20, 0, 0x9C4,
// 0), PushUAction(0x61), cat action 0x13A. Tick: PopScript; target closer than 3 x +0x3E08
// (RoundHalfAway of the location distance) -> ResetStack(1, 5); script end -> step status 3. No
// draws of its own.
export function statePreStalking(b, enter, exit) {
  if (enter) {
    b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
    b.pushUAction(0x61);
    b.pushCatAction(0x13A);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const me = b.getSpriteLocation1(b.sprite);
  const t = b.getSpriteLocation1(b.f4B20);
  if (roundDist(me[0] - t[0], me[1] - t[1]) < 3 * b.f3E08) b.resetStack(1, 5);
  if (r & 1) b.setPlanStepStatus(3);
}

// StatePouncing::Execute 0x00492020 (state 0x20): the leap at +0x4B20. Enter: the landing point p:
// +0x4B20 held by the cursor -> its location (`off` when it is off the screen g_ShlGlobals+0x2AC..);
// a mouse -> ProjectPoint(its location, its +0x31F8, 0x32); else GetAndrewFuturePoint(n,
// GetSpriteDrawPointLog(+0x4B20, 0), (.., 1)) with n = 0xB for a cat, for a dog 0xE (0x11 from
// MapFromUNeutral(5)), + 0xC from (9), + 0xF from (10), and the ball MapFromUBall(0x14) instead of
// (6). Farther than 3 x +0x3E08 -> `off`. p above the horizon or off: UAction 1 only. Else
// SetupPounce, setFudgerRate(0, 2000) setFudgerTarget(0, angle to p) alignBallToPtSetup(ball, p);
// UAction: g_ShlGlobals+0x30 and a cat: within 200 -> 0x8E / 0x8F (50 %), else 0x90 when both the
// own rotation and the angle to p are sideways (0x20 < |a| < 0x60), else 0x8D; a dog or no
// shl+0x30 -> 0x8D; then PetGetsTiredAndHungry(5, 1). Tick: cue 2 and
// IsSafeToAttachSprite(+0x4B20, MapFromUBall(0x14), 0x1E) -> AttachSprite(.., 0, -1, 0, 1, 0) +
// SetUsed; script end -> step status 3 when +0x330C is +0x4B20 (caught), else 4.
export function statePouncing(b, enter, exit) {
  if (enter) {
    let off = false;
    const me = b.getSpriteLocation1(b.sprite);
    const t = b.getSpriteLocation1(b.f4B20);
    let ball = b.mapFromUBall(6);
    let p;
    if (b.isSpriteBeingHeldByCursor1(b.f4B20)) {
      p = t;
      const [L, T, R, B] = b.screen();
      if (!(L <= p[0] && p[0] < R && T <= p[1] && p[1] < B)) off = true;
    } else if (b.isThisAMouse(b.f4B20)) {
      const mo = isDict(b.f4B20) ? (b.f4B20.mouseObj ?? null) : null;
      const rot = mo !== null ? (mo.vm.nbs.rot ?? 0) : 0;    // the mouse's +0x31F8 (mice.js)
      p = projectPoint(b.getSpriteLocation1(b.f4B20), rot, 0x32);
    } else {
      let n;
      if (b.getAdjValue(1) === 1) {
        ball = b.mapFromUBall(0x14);
        n = 0xE;
        if (b.vm.startPose === b.mapFromUNeutral(5)) n = 0x11;  // +0x302C
        if (b.vm.startPose === b.mapFromUNeutral(9)) n += 0xC;
        if (b.vm.startPose === b.mapFromUNeutral(10)) n += 0xF;
      } else {
        n = 0xB;
      }
      const q1 = b.getSpriteDrawPointLog(b.f4B20, 1);
      const q0 = b.getSpriteDrawPointLog(b.f4B20, 0);
      p = andrewFuturePoint(n, q0, q1);
    }
    const dist = roundDist(me[0] - p[0], me[1] - p[1]);
    if (dist > 3 * b.f3E08) off = true;
    if (b.isPointAboveHorizon1(p[0], p[1]) || off) {
      b.pushUAction(1);
    } else {
      const a = ptAngle(b, me, p);
      const r = Math.abs(b.getSpriteRotation1(b.sprite));
      const side = 0x20 < r && r < 0x60 && 0x20 < Math.abs(a) && Math.abs(a) < 0x60;
      b.setupPounce();
      b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, a,
        V_ALIGN_BALL_TO_PT_SETUP, ball, p[0], p[1], END);
      if (b.vm.env.shl30 && b.getAdjValue(1) !== 1) {
        if (b.getAdjValue(1) === 0) {
          if (dist <= 0xC8) b.pushUAction(0x8E + (crand(b.rng, 100) >= 0x32 ? 1 : 0));
          else b.pushUAction(side ? 0x90 : 0x8D);
        }
      } else {
        b.pushUAction(0x8D);
      }
      b.petGetsTiredAndHungry(5, 1);
    }
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(2) && b.isSafeToAttachSprite(b.f4B20, b.mapFromUBall(0x14), 0x1E)) {
    b.attachSprite(b.f4B20, b.mapFromUBall(0x14), 0, -1, 0, 1, 0);
    b.setUsed(b.f4B20);                                    // +0x4B20 vslot 0x278 SetUsed(pet)
  }
  if (r & 1) b.setPlanStepStatus(b.vmSprite330C() === b.f4B20 ? 3 : 4);
}

// StatePickUpSprite::Execute 0x00498840 (state 0x18): enter: LookForward; carrying a dependent pet
// (word +0x4904 != -1) that is +0x4B20, unless the plan is 0x24 GroomCapturedSprite -> +0x4B34 =
// 0x4D; PushUAction(+0x4B34). Tick: cue 2: a dependent pet (vslot 0x138) and +0x4B20 adj 8 >= 0x1E
// -> SetUsed + step status 4; else (+0x4B30 set: MoveAlpoToHere(+0x4B20, -1) and its
// SetDrawPoint(own ball +0x3CC8)) when IsSafeToAttachSprite(+0x4B20, +0x3CC8, 0x1E): a pet ->
// AttachSprite(.., +0x3CC8, 0, 0x24 cat / 0x36 dog, 0, 1, 0) + SetPetIAmCarrying; +0x4B98 (and
// +0x4B20 not a CharacterSprite) -> +0x4914 = 1, IngestSprite; else AttachSprite(+0x4B20, +0x3CC8,
// +0x3CC4, -1, 0, 1, 0) + SetUsed. Script end: +0x330C or +0x3EF8 is +0x4B20, or +0x4B98 -> step
// status 3, else 4. No draws.
export function statePickUpSprite(b, enter, exit) {
  if (enter) {
    b.lookForward();
    if (b.f4904 !== -1) {
      const p = b.findPetByDependentId(b.f4904);              // the g_PetSpriteList scan, inline
      if (b.f4B20 === p && b.gm.activeGoalToken().pt.plan !== 0x24) b.f4B34 = 0x4D;
    }
    b.pushUAction(b.f4B34);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const sp = b.f4B20;
  if (b.cued(2)) {
    if (b.getIsDependent() && b.getAdjValueOf(sp, 8) >= 0x1E) {
      b.setUsed(sp);
      b.setPlanStepStatus(4);
      return;
    }
    if (b.f4B30 !== null) {
      b.moveSpriteToHere(sp);                                 // Oberon::MoveAlpoToHere(sp, -1)
      const [x, y] = b.getBallPoint(b.sprite, b.f3CC8);
      b.setSpriteDrawPoint(sp, x, y);
    }
    if (b.isSafeToAttachSprite(sp, b.f3CC8, 0x1E)) {
      if (b.isThisAPet(sp)) {
        b.attachSprite(sp, b.f3CC8, 0, b.getAdjValueOf(sp, 1) === 0 ? 0x24 : 0x36, 0, 1, 0);
        b.setPetIAmCarrying(sp);
      } else {
        if (b.f4B98 && (b.isThisAPet(sp) || b.isThisAMouse(sp))) b.f4B98 = 0;   // sp vslot 0xC GetIsChrz
        if (b.f4B98) {
          b.f4914 = 1;
          b.ingestSprite(sp);                                 // vslot 0x4B8 (goalsolo.js)
        } else {
          b.attachSprite(sp, b.f3CC8, b.f3CC4, -1, 0, 1, 0);
          b.setUsed(sp);
        }
      }
    }
  }
  if (r & 1) {
    if (b.vmSprite330C() === sp || (b.f3EF8 || null) === sp || b.f4B98) b.setPlanStepStatus(3);
    else b.setPlanStepStatus(4);
  }
}

// StateThrowSprite::Execute 0x00498E60 (state 0x1A): enter: PushUAction(+0x4B34). Tick: cue 3:
// held = +0x330C, DetachSprites(-1, 0x29A); held: v = ProjectPoint((0, 0), rand2(0x60, 0x80) *
// PickFrom2(1, -1), 0x50 for a mouse else 0x32) -> held->SetVelocity(v) (vslot 0x29C). Script end:
// step status 3.
export function stateThrowSprite(b, enter, exit) {
  if (enter) b.pushUAction(b.f4B34);
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(3)) {
    const held = b.vmSprite330C();
    b.detachSprites(-1, 0x29A);
    if (held !== null) {
      const d = b.isThisAMouse(held) ? 0x50 : 0x32;
      let a = rand2(b, 0x60, 0x80);
      a *= pickFrom2(b, 1, -1);
      const v = projectPoint([0, 0], a, d);
      b.setSpriteVelocity(held, v[0], v[1]);           // vslot 0x29C
    }
  }
  if (r & 1) b.setPlanStepStatus(3);
}

// StateSkidorJumpDock::Execute 0x00498360 (state 0x14): the dog's catch. Enter:
// alignBallToPtSetup(+0x3CB8, +0x3CCC, +0x3CD0) endPos; PushUAction(+0x4B34); t5 = trait 5
// (GetTraitValue2), young = age (GetPetBiorhythm2(self, 8)) < PetzInfo::GetAdultAge and t5 < 75;
// +0x4B98 = UAction 0x39 and (10 % [draw 1] or (t5 < 20 and 90 % [draw 2]) or young); then
// +0x4B98 and t5 > 25 -> +0x4B98 = percent MapTraitToRange(5, 100, 0) [draw 3]; +0x4B98 ->
// PushUAction(0x3A) and young -> IncrementTraitValue3(self, 5, rand2(1, 3)) [draw 4]. Tick: cue 2,
// IsSafeToAttachSprite(+0x4B20, +0x3CB8, 0x32) and not +0x4B98 -> AttachSprite(+0x4B20, +0x3CB8,
// 0, -1, 0, 1, 0), SetUsed, step status 3 (and return); script end -> step status 4.
export function stateSkidorJumpDock(b, enter, exit) {
  if (enter) {
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.f3CB8, b.f3CCC[0], b.f3CCC[1], END);
    b.pushUAction(b.f4B34);
    const t5 = b.getTraitValue2(b.sprite, 5);
    const age = b.getPetBiorhythm2Of(b.sprite, 8);
    const young = age < b.getAdultAge() && t5 < 0x4B;
    let r = false;
    if (b.f4B34 === 0x39) {
      if (crand(b.rng, 100) < 10) r = true;
      else if (t5 < 0x14 && crand(b.rng, 100) < 0x5A) r = true;
      else if (young) r = true;
    }
    b.f4B98 = r ? 1 : 0;
    if (r && t5 > 0x19) {
      const t = b.mapTraitToRange(5, 0x64, 0);
      b.f4B98 = crand(b.rng, 100) < t ? 1 : 0;
    }
    if (b.f4B98) {
      b.pushUAction(0x3A);
      if (young) b.incrementTraitValue3(b.sprite, 5, rand2(b, 1, 3));
    }
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(2) && b.isSafeToAttachSprite(b.f4B20, b.f3CB8, 0x32) && !b.f4B98) {
    b.attachSprite(b.f4B20, b.f3CB8, 0, -1, 0, 1, 0);
    b.setUsed(b.f4B20);
    b.setPlanStepStatus(3);
    return;
  }
  if (r & 1) b.setPlanStepStatus(4);
}

// StateDropSprite::Execute 0x00498BF0 (state 0x19). Enter: carrying a dependent (word +0x4904 !=
// -1): the g_PetSpriteList pet with that id (NULL if none) == GetPetIAmCarrying (+0x3EF8) ->
// +0x4B34 = 0x4F; PushUAction(+0x4B34). Tick: cue 3: held = GetControlSprite; +0x3EF8 ->
// SetPetIAmCarrying(0) and PlaySoundIndex(0x132 cat / 0x165 dog + (rand() >> 2) % 7, 0, 0x5A, 0, 0)
// [one draw, after GetAdjValue(1)]; DetachSprites(-1, 0x29A); +0x4B30 and held -> (+0x4B30
// +0x3430)->vslot 0x14(held, 0); script end -> step status 3.
export function stateDropSprite(b, enter, exit) {
  if (enter) {
    if (b.f4904 !== -1) {
      const p = b.findPetByDependentId(b.f4904);
      if ((b.f3EF8 || null) === (p ?? null)) b.f4B34 = 0x4F;     // nobody carried and no such pet: NULL == NULL
    }
    b.pushUAction(b.f4B34);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(3)) {
    const held = b.getControlSprite();
    if (b.f3EF8) {
      b.setPetIAmCarrying(null);
      const base = b.getAdjValue(1) === 0 ? 0x132 : 0x165;
      b.playSoundIndex(base + crand(b.rng, 7), 0, 0x5A, 0, 0);
    }
    b.detachSprites(-1, 0x29A);
    if (b.f4B30 !== null && held !== null) {                     // (+0x4B30 +0x3430) vslot 0x14
      const tgt = b.f4B30, run = b.pet.run;
      const beh = tgt !== null && typeof tgt === 'object' ? run.beh[tgt.id] : undefined;
      if (beh && beh.moveAlpoInside) beh.moveAlpoInside(run, tgt, held, null);   // Sprite_Hole 0x005791C0
      else b.ev('unported', 'Host vslot 0x14', tgt, held, 0);   // not reached: only PlanDig gives one, a hole
    }
  }
  if (r & 1) b.setPlanStepStatus(3);
}

// StateSwatting's cue 7 hit test (0x00515E55): sp in a container (IsSpriteInContainer1) -> its host
// (+0x3B68 as AlpoSprite; none -> miss) and the paw point inside the host's GetDrawRect; else
// GetSwatMissDistance() <= 50
function swatHit(b, sp) {
  if (b.isSpriteInContainer1(sp)) {
    const host = b.hostAlpoOf(sp);
    if (host === null) return false;
    const [x, y] = b.getBallPoint(b.sprite, b.swatPaw());
    return ptIn(b.spriteRect(host), x, y);
  }
  return !(b.getSwatMissDistance() > 0x32);
}

// StateSwatting's script-end swat actions by GetTargetHeight (cat jump table 0x005168A8): [paw 6,
// paw 7] for types 1, 4, 5, 6; 2 and 3 depend on +0x4950, 7 and 8 are computed
const SWAT_CAT_ACTIONS = { 1: [0x5B, 0x5C], 4: [0x62, 0x62], 5: [0x65, 0x65], 6: [0x53, 0x58] };

// StateBlendDock::Execute 0x00497300 (state 0x12). Enter: +0x3CCC / +0x3CD0 =
// GetSpriteLocation1(+0x4B20); +0x3C7C -> PushLayeredUAction(0x209, 1, 0);
// PushTransitionToNeutralPos(MapFromUNeutral(1)). Tick: PopScript; +0x3C7C and (script end or cue
// 2 or layer cue 2) and IsSafeToAttachSprite(+0x4B20, +0x3CB8, 0x1E): a pet -> AttachSprite(..,
// +0x3CB8, 0, 0x24 cat / 0x36 dog, 0, 1, 0) + SetPetIAmCarrying, else AttachSprite(.., +0x3CB8, 0,
// -1, 0, 1, 0) + SetUsed. Script end: holding nothing (+0x330C) and not carrying +0x4B20 (+0x3EF8):
// +0x3C7C -> step status 4, else IsPositionSafeToAttachSprite(+0x4B20, +0x3CB8, 0x1E) -> 3, else
// 4; otherwise step status 3. No draws.
export function stateBlendDock(b, enter, exit) {
  if (enter) {
    b.f3CCC = [...b.getSpriteLocation1(b.f4B20)];
    if (b.f3C7C) b.pushLayeredUAction(0x209, 1, 0);
    b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(1));
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const sp = b.f4B20;
  if (b.f3C7C && ((r & 1) || b.cued(2) || ((b.vm.cueLayer >> 2) & 1))) {    // IsLayerCued 0x004591D0
    if (b.isSafeToAttachSprite(sp, b.f3CB8, 0x1E)) {
      if (b.isThisAPet(sp)) {
        b.attachSprite(sp, b.f3CB8, 0, b.getAdjValueOf(sp, 1) === 0 ? 0x24 : 0x36, 0, 1, 0);
        b.setPetIAmCarrying(sp);
      } else {
        b.attachSprite(sp, b.f3CB8, 0, -1, 0, 1, 0);
        b.setUsed(sp);
      }
    }
  }
  if (r & 1) {
    if (b.vmSprite330C() === null && (b.f3EF8 || null) !== sp) {
      if (b.f3C7C || !b.isPositionSafeToAttachSprite(sp, b.f3CB8, 0x1E)) {
        b.setPlanStepStatus(4);
        return;
      }
    }
    b.setPlanStepStatus(3);
  }
}

// StateLeanOnLedge::Execute 0x00499830 (state 0x1D; dogs). Enter: +0x4B7C = 0, LookForward,
// PushDogAction(0x355). Tick: PopScript; cue 2 and IsSafeToAttachSprite(+0x4B20, MapFromUBall(3),
// 0x46) -> AttachSprite(.., MapFromUBall(3), 0, -1, 0, 1, 0) + SetUsed. Script end: first time
// (+0x4B7C = 1): p = own GetBallPoint(MapFromUBall(3)); the box (p.x - 10, p.y - 0x1E, p.x + 10,
// p.y + 0x46) overlaps GetSpriteDrawRect1(+0x4B20) -> LookForward, +0x4B98 = 1, PushDogAction(0x63F);
// else +0x4B98 = 0, PushDogAction(0x63E); PopScript. Later: +0x4B98 -> step status 3 when holding
// +0x4B20 (+0x330C), else 4; else 80 % [draw] -> (80 % [draw] -> 0x63E, else 0x63D) + PopScript,
// else step status 4.
export function stateLeanOnLedge(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.lookForward();
    b.pushDogAction(0x355);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(2)) {
    const ball = b.mapFromUBall(3);
    if (b.isSafeToAttachSprite(b.f4B20, ball, 0x46)) {
      b.attachSprite(b.f4B20, b.mapFromUBall(3), 0, -1, 0, 1, 0);
      b.setUsed(b.f4B20);
    }
  }
  if (!(r & 1)) return;
  if (!b.f4B7C) {
    b.f4B7C = 1;
    const [px, py] = b.getBallPoint(b.sprite, b.mapFromUBall(3));
    const L = px - 10, T = py - 0x1E, R = px + 10, B = py + 0x46;
    const [rl, rt, rr, rb] = b.getSpriteDrawRect1(b.f4B20);
    if (L < rr && T < rb && R > rl && B > rt) {
      b.lookForward();
      b.f4B98 = 1;
      b.pushDogAction(0x63F);
    } else {
      b.f4B98 = 0;
      b.pushDogAction(0x63E);
    }
    b.popScript();
    return;
  }
  if (b.f4B98) {
    b.setPlanStepStatus(b.vmSprite330C() === b.f4B20 ? 3 : 4);
    return;
  }
  if (crand(b.rng, 100) < 0x50) {
    b.pushDogAction(crand(b.rng, 100) < 0x50 ? 0x63E : 0x63D);
    b.popScript();
    return;
  }
  b.setPlanStepStatus(4);
}

// StateSwatting::Execute 0x00515CE0 (state 0x3E): swat at +0x4B20. Enter: +0x4948 = 0, +0x4B7C = 0; 50 % [draw] and (+0x4B20
// the cursor or held by it) -> LookAtUser, else head tracking on it; +0x494C = 0, +0x4950 = 1,
// +0x4B78 = 0, +0x4944 (paw 7) = 50 % [draw]. Tick: PopScript; cue 7 (the paw lands): the hit test;
// a miss switches paws (the second at this height -> NewState(0x3F)), a hit is swatHitTail. Script
// end: the next swat action by GetTargetHeight, its sound, tiredness, paw / style changes, and
// NewState(0x3F) when enough swats were made (or the mouse is caught); else PopScript.
export function stateSwatting(b, enter, exit) {
  const rng = b.rng;
  const shl30 = b.vm.env.shl30;
  if (enter) {
    b.f4948 = 0;
    b.f4B7C = 0;
    const held = b.isSpriteBeingHeldByCursor1(b.f4B20);
    if (crand(rng, 100) < 0x32 && (b.f4B20 === b.cursorSprite || held)) b.lookAtUser();
    else b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
    const d = crand(rng, 100);
    b.f494C = 0;
    b.f4950 = 1;
    b.f4B78 = 0;
    b.f4944 = d >= 0x32 ? 1 : 0;
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(7)) {
    const facing = b.getOrientationInfo(b.mapFromUBall(4), b.f4B20)[2];
    b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
    if (facing >= 0 && facing <= 3) {                       // always
      if (!swatHit(b, b.f4B20)) {
        if (b.f4948) {
          b.newState(ST_MAY_END_SWATTING);
          return;
        }
        b.f4944 = b.f4944 !== 1 ? 1 : 0;
        b.f4948 = 1;
        if (crand(rng, 100) < 0x19) b.pushUAction(0x61);
        else if (crand(rng, 100) < 0x19) b.pushUAction(0x62);
      } else {
        swatHitTail(b);
        return;
      }
    }
  }
  if (!(r & 1)) return;
  const tgt = b.f4B20;
  let typ = b.getTargetHeight(tgt, b.mapFromUBall(4));
  let a6 = -1, a7 = -1;
  if (b.getAdjValue(1) === 0) {
    if (!shl30 && (typ === 8 || typ === 6)) typ = 7;
    if (typ in SWAT_CAT_ACTIONS) {
      [a6, a7] = SWAT_CAT_ACTIONS[typ];
      if (typ === 6) b.f4950 = 2;
    } else if (typ === 2) {
      [a6, a7] = b.f4950 !== 1 ? [0x54, 0x59] : [0x4B, 0x4F];
    } else if (typ === 3) {
      [a6, a7] = b.f4950 !== 1 ? [0x52, 0x57] : [0x4A, 0x4E];
    } else if (typ === 7) {
      const t = cdiv(b.biorhythm(8), 4);
      if (crand(rng, 100) < t) { a6 = 0x225; a7 = 0x225; } else { a6 = 0xF3; a7 = 0xF4; }
    } else if (typ === 8) {
      a6 = 0x5E; a7 = 0x5F;
      if (b.f494C === 8) {
        const t = mapValue(10, 0x3C, 100 - b.biorhythm(8));
        if (crand(rng, 100) < t) {
          b.pushCatAction(0x135);
          if (crand(rng, 100) < 0x4B) {
            b.setPlanStepStatus(4);
            return;
          }
          b.newState(ST_SWATTING);
          return;
        }
      }
    }
  } else {
    if (!shl30) typ = 3;
    if (typ === 1 || typ === 2) { a6 = 0x137; a7 = 0x138; } else if (typ >= 3 && typ <= 8) { a6 = 0x239; a7 = 0x23C; }
  }
  const a = b.f4944 ? a7 : a6;
  if (crand(rng, 100) < 0x4B) b.mapAndPlayPetSound(0x1F);
  if (b.getAdjValue(1) === 0) b.pushCatAction(a);
  else b.pushDogAction(a);
  b.petGetsTiredAndHungry(1, 1);
  if (typ !== b.f494C) {
    b.f494C = typ;
    b.f4948 = 0;
  }
  b.f4B78 += b.f494C === 8 ? 2 : 1;
  if (crand(rng, 100) < 0x1E && shl30) b.f4944 = crand(rng, 100) >= 0x32 ? 1 : 0;
  else if (crand(rng, 100) < 0x14 && shl30) b.f4950 = (crand(rng, 100) >= 0x32 ? 1 : 0) + 1;
  if (b.f4B78 > cdiv(b.biorhythm(0), 0x14) && crand(rng, 100) < 0x32) {
    b.newState(ST_MAY_END_SWATTING);
    return;
  }
  if (b.isThisAMouse(tgt) && mouseState(tgt) === 1) {
    b.newState(ST_MAY_END_SWATTING);
    return;
  }
  b.popScript();
}

// StateSwatting's hit (0x005160B3 .. 0x005165DA); returns with the state changed or a step status
// set. +0x4B7C = 1; in the shelf / shelf minimized / the pet over the case; in a container (not
// rooted) -> its host; angle = own rotation +- (rand() >> 2) % 50 (by paw). The cursor -> the mouse
// pointer is moved 50 along the angle; else the case / host / toy is knocked about (velocities,
// sounds, SetUsed, the debug log). Then 75 % [draw] -> step status 3, else NewState(0x3E) again.
function swatHitTail(b) {
  const rng = b.rng;
  const tgt = b.f4B20;
  b.f4B7C = 1;
  const inShelf = b.isSpriteInShelf1(tgt);
  const minimized = inShelf && b.isShelfMinimized();
  let overCase = false;
  if (inShelf && b.isShelfHere()) {
    const [L, T, R, B] = b.spriteRect(b.sprite);            // own vslot 0x28 GetDrawRect
    const [cL, cT, cR, cB] = b.spriteRect(b.gCasePtr());    // g_Case_ptr
    if (L < cR && T < cB && R > cL && B > cT) overCase = cB - B > 10;
  }
  let inCont = false;
  let host = null;
  if (!inShelf && b.isSpriteInContainer1(tgt) && !rooted(tgt)) {
    inCont = true;
    host = b.hostAlpoOf(tgt);
  }
  const d = crand(rng, 0x32);
  const rot = b.getSpriteRotation1(b.sprite);
  let ang = normAngle(b.f4944 === 0 ? rot + d : rot - d);
  let done = false;                                          // -> 0x00516591
  if (tgt === b.cursorSprite && b.cursorF3cc4() < 0x16F8) {
    const p = projectPoint(b.getSpriteLocation1(tgt), ang, 0x32);
    b.setCursorPosition(p[0], p[1]);                         // XCursor::SetCursorPosition 0x00434C70
    done = true;
  }
  if (!done) {
    if (inShelf) ang = -ang;
    if (minimized || overCase) {
      const v = projectPoint([0, 0], ang, 0x19);
      b.caseSetVelocity(v[0], v[1]);                         // g_Case vslot 0x29C
      b.casePlaySound(crand(rng, 7) + 5);                    // g_Case vslot 0x2A8
      done = true;
    }
  }
  if (!done) {
    let goOn = true;
    if ((inShelf && tgt !== b.gCasePtr()) || (!inShelf && inCont)) {
      const v2 = projectPoint([0, 0], ang, 10);
      if (inShelf) {
        b.caseSetVelocity(v2[0], v2[1]);
        b.casePlaySound(crand(rng, 7) + 5);
      } else if (inCont) {
        b.setSpriteVelocity(host, v2[0], v2[1]);     // vslot 0x29C
        b.setUsed(host);                               // host vslot 0x278 SetUsed(pet)
      }
      const goal = b.gm.activeGoalToken().goal;
      if (goal !== 0x67 && goal !== 0x2A && goal !== 0x3E && !(crand(rng, 100) < 0x32)) goOn = false;
    }
    if (goOn && b.getAdjValueOf(tgt, 0) === 6) {
      let v;
      if (!inShelf && !inCont) {
        v = projectPoint([0, 0], ang, 100 - cdiv(b.getAdjValueOf(tgt, 8), 2));
      } else {
        b.moveSpriteToHere(tgt);
        v = projectPoint([0, 0], ang, 10);
      }
      if (!rooted(tgt) && !inShelf) {
        b.setSpriteVelocity(tgt, v[0], v[1]);         // vslot 0x29C
      } else if (inShelf) {
        const a = ((rng.rand() >> 2) & 0xFF) - 0x80;
        spurtFromShelf(b.pet.run, tgt, 0x1E, a);             // vslot 0x1F4
      }
      b.setUsed(tgt);
      if (b.getAdjValueOf(tgt, 2) === 0x20) b.spritePlayFoleySound(tgt, 1, -1);   // vslot 0x2AC (goalmisc)
      b.ev('log', `### SWATTED TARGET ${b.spriteToken(tgt)} to angle ${ang} vector ${v[0]},${v[1]} pet ${b.getSpriteRotation1(b.sprite)} ###`);
      if (inShelf) {
        b.setPlanStepStatus(3);
        return;
      }
    }
  }
  if (b.f4B7C && crand(rng, 100) < 0x4B) {
    b.setPlanStepStatus(3);
    return;
  }
  b.newState(ST_SWATTING);
}

// StateMayEndSwatting::Execute 0x005169A0 (state 0x3F): after the swats. Enter: +0x4B78 = 0,
// +0x4B7C = GetSwatMissDistance() < 50. Tick: PopScript; caught = +0x4B20 a mouse in state 1; within
// 50 (and, when it was already within 50 on entering, 20 % [draw]) and not caught -> ResetStack(1,
// 5), head tracking, NewState(0x3E) (swat again). Script end: ++(+0x4B78) > biorhythm 0 / 20 ->
// (miss <= 50 and not caught: head tracking, NewState(0x3E); else step status 4); else from the
// second end 25 % [draw] LookAtRandomPoint; cat by +0x494C: 1 -> cat action 0x16, 2..6 -> +0x4950
// == 1 ? (0x125 / 0x128, 0xD2 without g_ShlGlobals+0x30) : (50 % [draw] 0x124 / 0x255, 50 % [draw]
// 0x127 / 0x256), paw-6 / paw-7 by +0x4944; 7, 8 -> 0x3F; dog: +0x494C in 1..8 -> dog action 0x368 /
// 0x369 (+0x4944); PopScript.
export function stateMayEndSwatting(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4B78 = 0;
    b.f4B7C = b.getSwatMissDistance() < 0x32 ? 1 : 0;
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const tgt = b.f4B20;
  const caught = b.isThisAMouse(tgt) && mouseState(tgt) === 1;
  if (b.getSwatMissDistance() < 0x32) {
    if (!b.f4B7C || crand(rng, 100) < 0x14) {
      if (!caught) {
        b.resetStack(1, 5);
        b.setHeadTracking(1, tgt, 0, 0x9C4, 0);
        b.newState(ST_SWATTING);
        return;
      }
    }
  }
  if (!(r & 1)) return;
  b.f4B78 += 1;
  if (b.f4B78 > cdiv(b.biorhythm(0), 0x14)) {
    if (b.getSwatMissDistance() <= 0x32 && !caught) {
      b.setHeadTracking(1, tgt, 0, 0x9C4, 0);
      b.newState(ST_SWATTING);
      return;
    }
    b.setPlanStepStatus(4);
    return;
  }
  if (b.f4B78 > 1 && crand(rng, 100) < 0x19) b.lookAtRandomPoint();
  const t = b.f494C;
  if (b.getAdjValue(1) === 0) {
    if (t === 1) b.pushCatAction(0x16);
    else if (t >= 2 && t <= 6) {
      const shl30 = b.vm.env.shl30;
      let a6, a7;
      if (b.f4950 === 1) a6 = shl30 ? 0x125 : 0xD2;
      else a6 = crand(rng, 100) >= 0x32 ? 0x124 : 0x255;
      if (b.f4950 === 1) a7 = shl30 ? 0x128 : 0xD2;
      else a7 = crand(rng, 100) >= 0x32 ? 0x127 : 0x256;
      b.pushCatAction(b.f4944 ? a7 : a6);
    } else if (t === 7 || t === 8) b.pushCatAction(0x3F);
  } else if (t > 0 && t <= 8) b.pushDogAction(0x368 + (b.f4944 !== 0 ? 1 : 0));
  b.popScript();
}

// StateBounceToRotation::Execute 0x00498650 (state 0x17): a hop that turns the pet to +0x3CD4.
// Enter: setFudgerRate(0, 2000) setFudgerTarget(0, +0x3CD4); hop UAction +0x4B34:
// g_ShlGlobals+0x30 and (GetIsAdult (vslot 0x468) or crand(100) >= 50) -> 0x45, else 0x46 (no draw
// without shl+0x30 or when adult); PushUAction(+0x4B34). Exit: Fudger +0x1E0 Reset. Tick (also on
// enter): PopScript; not popped and script end: +0x31F8 == +0x3CD4 -> step status 3, else 4: a hop
// aims for 7, 10 or 15 frames, too few for some turns [ORIG-BUG OB-321]
export function stateBounceToRotation(b, enter, exit) {
  if (enter) {
    b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, b.f3CD4, END);
    if (b.vm.env.shl30 && (b.getIsAdult() || crand(b.rng, 100) >= 0x32)) b.f4B34 = 0x45;   // vslot 0x468 (0x004986B5)
    else b.f4B34 = 0x46;
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    b.ev('fudger.reset', 0x1E0);
    return;
  }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  b.setPlanStepStatus(b.vm.nbs.rot === b.f3CD4 ? 3 : 4);    // +0x31F8
}

export const STATES = { [ST_BOUNCE_DOCK]: stateBounceDock, [ST_CAT_STALKING]: stateCatStalking,
  [ST_SNAG_POUNCING]: stateSnagPouncing, [ST_SNAG_HANGING]: stateSnagHanging,
  [ST_PRE_STALKING]: statePreStalking, [ST_POUNCING]: statePouncing,
  [ST_PICK_UP_SPRITE]: statePickUpSprite, [ST_THROW_SPRITE]: stateThrowSprite,
  [ST_SKIDOR_JUMP_DOCK]: stateSkidorJumpDock, [ST_DROP_SPRITE]: stateDropSprite,
  [ST_SWATTING]: stateSwatting, [ST_MAY_END_SWATTING]: stateMayEndSwatting,
  [ST_BLEND_DOCK]: stateBlendDock, [ST_LEAN_ON_LEDGE]: stateLeanOnLedge,
  [ST_BOUNCE_TO_ROTATION]: stateBounceToRotation };

// ------------------------------------------------------------------------------------------------
// Plans

const samePoint = (p, x, y) => p[0] === x && p[1] === y;

// PlanAffectionToCursor::Execute 0x004F07C0 (plan 2; sp2 = the cursor, +0x58 rub count, +0x70/+0x74
// the cursor location saved). Steps: 0 walk to the cursor (+0x3D6C = 0x40), 0.2 save its location;
// 1 bounce-dock ball MapFromUBall(10) to it (rotation clamped to +-0x40), 1.1 cursor moved -> step 5,
// 1.3 retry until 10 step-ticks/14 then fail; 2 rub UAction 0x180 (third time -> step 3), 2.1 cursor
// moved -> ResetStack + step 5, 2.2 again (always before 10, then 50 %); 3 UAction 0x1DF (purr) or
// step 4 without g_ShlGlobals+0x30; 4 reward + success; 5 UAction 0x181 (or step 4), 5.2 -> step 4.
// Phase 1 for over 30 ticks/14 fails. (byte table 0x004F0B90, dword table 0x004F0BC4)
export function planAffectionToCursor(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
  }
  const s = pt.step;
  if (s === 0) {
    pt.sp2 = b.cursorSprite;
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 2) {
    [pt.f70, pt.f74] = b.getSpriteLocation1(pt.sp2);
  } else if (s === 4) {
    pt.goto = 0;
    b.lookForward();
    b.eyeTrackSprite1(pt.sp2);
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(10);
    const r = b.getSpriteRotation1(b.sprite);
    b.f3C88 = Math.max(-0x40, Math.min(0x40, r));
    b.bounceDockToSprite2(pt.sp2, -1);
  } else if (s === 5) {
    if (!samePoint(b.getSpriteLocation1(pt.sp2), pt.f70, pt.f74)) {
      b.gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 7) {
    if (pt.stepTicks14 > 10) {
      b.gm.planFailure();
      return;
    }
    b.gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    pt.f58 += 1;
    if (pt.f58 > 2) {
      b.gm.setupGoToStep(pt, 0xC);
      return;
    }
    b.lookForward();
    b.eyeTrackSprite1(pt.sp2);
    b.playUAction4(0x180, 0, pt.sp2, pt.sp2, true);
  } else if (s === 9) {
    if (!samePoint(b.getSpriteLocation1(pt.sp2), pt.f70, pt.f74)) {
      b.resetStack(0, 5);
      b.gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 10) {
    if (pt.stepTicks14 < 10 || crand(b.rng, 100) < 0x32) {
      b.gm.setupGoToStep(pt, 8);
      return;
    }
  } else if (s === 12) {
    if (b.vm.env.shl30 === 0) {
      b.gm.setupGoToStep(pt, 0x10);
      return;
    }
    b.playUAction4(0x1DF, 0, pt.sp2, pt.sp2, true);
  } else if (s === 16) {
    rewardAndSucceed(b);
    return;
  } else if (s === 20) {
    if (b.vm.env.shl30 === 0) {
      b.gm.setupGoToStep(pt, 0x10);
      return;
    }
    b.playUAction4(0x181, 0, pt.sp2, pt.sp2, true);
  } else if (s === 22) {
    b.gm.setupGoToStep(pt, 0x10);
    return;
  }
  if (before !== pt.plan) return;
  const ph = cRem(pt.step, 4);
  if (ph === 1 && pt.ticks14 > 0x1E) {
    b.gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanMarkTerritory::Execute 0x004FCCC0 (plan 0x34; +0x78/+0x7C the spot, +0x64 the sniff time).
// Start: the strongest other pet's marking (GetStrongestTerritoryMarking), else a random spot 100
// from the screen edges (rand2 x, then y; the screen centre when it is under 200 wide / high; the
// spot is not offset by the screen's left / top). Step 0: walk there (walk mode 4, not social,
// 25 %: a gait-start UAction), LookForward. Step 1: total ticks reset, +0x64 = rand2(1, 10), walk
// to the spot again with +0x3D7C = -1 (never "arrives": circles / sniffs) until ticks/14 >= +0x64
// -> step 2. Step 2: SetTerritoryMarking(own location, 100), UAction 0x1A1 (social, sprites
// passed). Step 3: reward + success. (tables 0x004FCF7C / 0x004FCF94)
export function planMarkTerritory(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    const spot = b.getStrongestTerritoryMarking();
    if (spot !== null) {
      [pt.f78, pt.f7C] = spot;
    } else {
      const [L, T, R, B] = b.screen();
      if (R - L >= 0xC8 && B - T >= 0xC8) {
        pt.f78 = rand2(b, 0x64, (R - L) - 0x64);
        pt.f7C = rand2(b, 0x64, (B - T) - 0x64);
      } else {
        pt.f78 = cdiv(R - L, 2) + L;
        pt.f7C = cdiv(B - T, 2) + T;
      }
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    const r = crand(b.rng, 100);
    b.f3D88 = 4;
    b.f3D75 = 0;
    b.f3D74 = r < 0x19 ? 1 : 0;
    b.lookForward();
    b.locomoteToPoint2(pt.f78, pt.f7C);
  } else if (s === 4) {
    pt.ticks = 0;
    pt.f64 = rand2(b, 1, 10);
    b.resetLocomoteVariables0();
    b.f3D88 = 4;
    b.f3D75 = 0;
    b.f3D7C = -1;
    b.locomoteToPoint2(pt.f78, pt.f7C);
  } else if (s === 5) {
    if (pt.ticks14 >= pt.f64) {
      b.gm.setupGoToStep(pt, 8);
      return;
    }
  } else if (s === 8) {
    b.setTerritoryMarking(b.getSpriteLocation1(b.sprite), 0x64);
    b.playUAction4(0x1A1, 1, pt.sp1, pt.sp2, true);
  } else if (s === 12) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanSnagHangFromSprite::Execute 0x00505F50 (plan 0x54, sp1 the sprite to hang from). Step 0:
// walk (arrival 2 x +0x3E08; dog: angle 0x20; 50 %: gait-start UAction); 0.1 / 1.1: not held by
// the cursor -> fail. Step 1: dog -> step 2; cat: CatStalkSprite1. Step 2: (+0x4C = 0)
// SnagPounceOnSprite1. Step 3: reward + success. Phase 1 with sp1 in a container fails.
// (tables 0x00506128 / 0x00506140)
export function planSnagHangFromSprite(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08 * 2;
    if (b.getAdjValue(1) === 1) b.f3D6C = 0x20;
    b.f3D74 = crand(b.rng, 100) < 0x32 ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1 || s === 5) {
    if (!b.isSpriteBeingHeldByCursor1(pt.sp1)) {
      b.gm.planFailure();
      return;
    }
  } else if (s === 4) {
    if (b.getAdjValue(1) === 1) {
      b.gm.setupGoToStep(pt, 8);
      return;
    }
    b.catStalkSprite1(pt.sp1);
  } else if (s === 8) {
    pt.goto = 0;
    b.snagPounceOnSprite1(pt.sp1);
  } else if (s === 12) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && b.isSpriteInContainer1(pt.sp1)) {
    b.gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanWantAttention::Execute 0x0050A780 (plan 0x6C, dogs; sp1 = the cursor, +0x58 count; dword
// table 0x0050A9EC). Step 0: walk to the cursor (+0x3D6C = 0x40). Step 1: (+0x4C = 0) LookAtUser,
// ResetDockingVariables0, own ball MapFromUBall(0x11), +0x3C88 = -0x40 when the heading is in
// [-0x80, 0] else 0x40, BounceDockToSprite2(sp1, -1); 1.3 -> step 2. Step 2: third time -> step 3,
// else LookForward + UAction 0x0C9 (sprites sp1), 2.1: the cursor farther than +0x3E08 ->
// ResetStack + step 0; 2.2: again (before 10 step-ticks/14 always, then 50 %). Step 3: reward + success.
export function planWantAttention(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
  }
  const s = pt.step;
  if (s === 0) {
    pt.sp1 = b.cursorSprite;
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    pt.goto = 0;
    b.lookAtUser();
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(0x11);
    const r = b.getSpriteRotation1(b.sprite);
    b.f3C88 = -0x80 <= r && r <= 0 ? -0x40 : 0x40;
    b.bounceDockToSprite2(pt.sp1, -1);
  } else if (s === 7) {
    b.gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 8) {
    pt.f58 += 1;
    if (pt.f58 > 2) {
      b.gm.setupGoToStep(pt, 0xC);
      return;
    }
    b.lookForward();
    b.playUAction4(0xC9, 0, pt.sp1, pt.sp1, true);
  } else if (s === 9) {
    if (b.getDistanceToSprite1(pt.sp1) > b.f3E08) {
      b.resetStack(0, 5);
      b.gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 10) {
    if (pt.stepTicks14 < 10 || crand(b.rng, 100) < 0x32) {
      b.gm.setupGoToStep(pt, 8);
      return;
    }
  } else if (s === 12) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// PlanStalkAttackSprite::Execute 0x00507F20 (plan 0x5D, cats; sp1 the prey; byte table 0x00508690,
// dword table 0x00508638). Status 0: ResetStack(0, 5), status 1; already holding sp1
// (AmIAttachedToSprite1) in the mouth (+0x3310 == MapFromUBall(3)) -> step 11.
// 0.0 ResetLocomoteVariables0; 50 % -> step 2; else run to the corner away from sp1
// (TargetACornerToAvoidSprite, +0x3DDC = sp1, facing window -0x60..0x60, 50 % gait start),
// PushUAction(0x61) and on into 0.1: 0.1 within 3 x +0x3E08 of sp1 -> step 2; sp1 in a container ->
// fail. 1.0 PreStalkSprite1. 2.0 CatStalkSprite1 + PushUAction(0x61). 3.0 goto 8 (+0x4C),
// ResetDockingVariables0, PounceOnSprite1. 3.3 (missed) biorhythm 0 > 50 and 75 % -> step 2, else
// fail. 4.0 (caught) the goal is Eat and 80 % -> step 6; 80 % and g_ShlGlobals+0x30 -> UAction 0x99
// (sprites sp1, sp2); else a mouse -> step 9, else step 5. 4.2 a mouse -> step 9. 5.0 UAction
// PickFrom3(0x9A, 0x9E, 0x9D) (0x260 without shl+0x30). 6.0 reward + success. 9.0 (mouse)
// MapTraitToRange(1, 90, 60) percent: 50 % step 14 / step 10; else UAction 0x9E. 9.2 75 % -> step 6.
// 10.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(3), PickUpSprite4(sp1, 0x5A, NULL, 0). 10.2
// sp1's +0x3D98 = this pet. 11.0 ResetLocomoteVariables0, +0x3D78 = 1, +0x3D74 = 25 %, walk to a
// random screen point (rand2 y, then x). 11.2 25 % -> step 13. 12.0 WaitAndWatchSprite3(cursor, 1,
// 0). 12.2 50 %: 50 % step 6 / step 11. 13.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(0x14),
// PickUpSprite4(sp1, 0x5C, NULL, 0). 14.0 ThrowSprite1(0x51). 14.2 -> step 6. Tail: phase 1: sp1
// in a container -> fail; steps 4.x / 5.x not holding sp1 -> fail; phase 2 -> status 5 +
// UpdatePlan; phase 3 -> fail.
export function planStalkAttackSprite(b, pt) {
  const rng = b.rng;
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    b.resetStack(0, 5);
    pt.status = 1;
    if (b.amIAttachedToSprite1(pt.sp1) && b.f3310 === b.mapFromUBall(3)) {
      gm.setupGoToStep(pt, 0x2C);
      return;
    }
  }
  let s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    if (crand(rng, 100) < 0x32) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    const [x, y] = b.targetACornerToAvoidSprite(pt.sp1);
    b.f3DE8 = pt.sp1;                                  // XTSmartPtr +0x3DDC
    b.f3D64 = -0x60;
    b.f3D68 = 0x60;
    b.f3D74 = crand(rng, 100) < 0x32 ? 1 : 0;
    b.locomoteToPoint2(x, y);
    b.pushUAction(0x61);
    s = 1;                                             // falls into 0.1
  }
  if (s === 1) {
    if (b.getDistanceToSprite1(pt.sp1) < 3 * b.f3E08) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    if (b.isSpriteInContainer1(pt.sp1)) {
      gm.planFailure();
      return;
    }
  } else if (s === 4) {
    b.preStalkSprite1(pt.sp1);
  } else if (s === 8) {
    b.catStalkSprite1(pt.sp1);
    b.pushUAction(0x61);
  } else if (s === 0xC) {
    pt.goto = 8;
    b.resetDockingVariables0();
    b.pounceOnSprite1(pt.sp1);
  } else if (s === 0xF) {
    if (b.getPetBiorhythm2(0) > 0x32 && crand(rng, 100) < 0x4B) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    gm.planFailure();
    return;
  } else if (s === 0x10) {
    if (gm.activeGoalToken().goal === GOAL_EAT && crand(rng, 100) < 0x50) {
      gm.setupGoToStep(pt, 0x18);
      return;
    }
    if (crand(rng, 100) >= 0x14 && b.vm.env.shl30) {
      b.playUAction4(0x99, 0, pt.sp1, pt.sp2, true);
    } else if (b.isThisAMouse(pt.sp1)) {
      gm.setupGoToStep(pt, 0x24);
      return;
    } else {
      gm.setupGoToStep(pt, 0x14);
      return;
    }
  } else if (s === 0x12) {
    if (b.isThisAMouse(pt.sp1)) {
      gm.setupGoToStep(pt, 0x24);
      return;
    }
  } else if (s === 0x14) {
    if (b.vm.env.shl30 === 0) b.playUAction4(0x260, 0, pt.sp1, pt.sp2, true);
    else b.playUAction4(pickFrom3(b, 0x9A, 0x9E, 0x9D), 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x18) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x24) {
    const t = b.mapTraitToRange(1, 0x5A, 0x3C);
    if (crand(rng, 100) < t) {
      gm.setupGoToStep(pt, crand(rng, 100) < 0x32 ? 0x38 : 0x28);
      return;
    }
    b.playUAction4(0x9E, 0, pt.sp1, pt.sp2, true);
  } else if (s === 0x26) {
    if (crand(rng, 100) < 0x4B) {
      gm.setupGoToStep(pt, 0x18);
      return;
    }
  } else if (s === 0x28) {
    b.resetPickUpVariables0();
    b.f3CC8 = b.mapFromUBall(3);
    b.pickUpSprite4(pt.sp1, 0x5A, null, 0);
  } else if (s === 0x2A) {
    b.ev('sprite.field', pt.sp1, 0x3D98, 'pet');      // a mouse's captor (mice.js +0x3DA4)
    if (isDict(pt.sp1) && pt.sp1.mouseObj) pt.sp1.mouseObj.grabber = b.sprite;
  } else if (s === 0x2C) {
    b.resetLocomoteVariables0();
    b.f3D78 = 1;
    b.f3D74 = crand(rng, 100) < 0x19 ? 1 : 0;
    const [L, T, R, B] = b.screen();
    const y = rand2(b, T, B);
    const x = rand2(b, L, R);
    b.locomoteToPoint2(x, y);
  } else if (s === 0x2E) {
    if (crand(rng, 100) < 0x19) {
      gm.setupGoToStep(pt, 0x34);
      return;
    }
  } else if (s === 0x30) {
    b.waitAndWatchSprite3(b.cursorSprite, 1, 0);
  } else if (s === 0x32) {
    if (crand(rng, 100) < 0x32) {
      gm.setupGoToStep(pt, crand(rng, 100) < 0x32 ? 0x18 : 0x2C);
      return;
    }
  } else if (s === 0x34) {
    b.resetPickUpVariables0();
    b.f3CC8 = b.mapFromUBall(0x14);
    b.pickUpSprite4(pt.sp1, 0x5C, null, 0);
  } else if (s === 0x38) {
    b.throwSprite1(0x51);
  } else if (s === 0x3A) {
    gm.setupGoToStep(pt, 0x18);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1)) {
      gm.planFailure();
      return;
    }
    if (pt.step >= 0x10 && pt.step < 0x18 && !b.amIAttachedToSprite1(pt.sp1)) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanPlayFetch's `+0x3C > 15 and percent MapTraitToRange(2, 3, 8)` (one draw past the tick test)
function fetchRewardChance(b, pt) {
  if (pt.ticks14 > 0xF) {
    const t = b.mapTraitToRange(2, 3, 8);
    return crand(b.rng, 100) < t;
  }
  return false;
}

// 0x1D2 adult / 0x1D3 young (GetIsAdult, neg/sbb), 0x25A without g_ShlGlobals+0x30
function fetchBegUa(b) {
  if (b.vm.env.shl30 === 0) return 0x25A;
  return b.getIsAdult() ? 0x1D2 : 0x1D3;
}

// PlanPlayFetch::Execute 0x00500A40 (plan 0x42; sp1 the toy, sp2 the thrower: the cursor or a pet;
// byte table 0x00501C3C, dword table 0x00501B84, steps 0..20). Status 0: status 1; sp1 NULL or adj
// 8 == 100 -> fail; +0x6D = 20 % [draw] and a dog (adj 1 read only after a pass); LookAtSprite1(sp1);
// sp1 not held by sp2 (IsSpriteBeingHeldBySprite2) -> step 3.
//  0.0 holding sp1 -> step 5; else walk to sp1 (ResetLocomoteVariables0, +0x3D60 = 2 x +0x3E08)
//      + PushUAction(0x5D). 0.1 / 2.1 sp1 not held by sp2 -> ResetStack(1, 5), step 3.
//  1.0 goto 0, LookAtSprite1, PlayUAction4(beg 0x1D2 / 0x1D3 / 0x25A, 1). 1.1 locomotion target
//      sp1 not reached -> step 0; not held -> ResetStack, step 3; a dog and sp1's speed > 100 ->
//      ResetStack, step 2. 1.2 sp2 a pet -> its PushEvent(0x18); held -> ResetStack, step 1.
//  2.0 PushDogAction(0x144). 2.2 / 4.3 ResetStack, step 0.
//  3.0 holding sp1 -> step 5; sp1 adj 0x22 >= 50 and moving -> step 14; else walk to sp1
//      (+0x3D77 = 1, +0x3D7C = -1, CanIPounce -> +0x3D88 = 2: the catch walk). 3.1 +0x3D90 set (a
//      catch UAction) -> step 4; held by sp2 -> ResetStack, step 0; held by a pet / mouse or the
//      cursor -> ResetStack, step 5; speed < 5 -> +0x3D88 = 0, +0x3D7C = 5. 3.2 step 12 (step 19
//      if not CanIPounce).
//  4.0 goto 0, ResetDockingVariables0, SkidorJumpDockToSprite2(sp1, +0x3D90). 4.1 / 16.1 held by
//      sp2 -> step 0. 4.2 reward chance -> reward + success.
//  5.0 walk to sp2 (+0x3D60 = +0x3E08, +0x3D78 = 1, +0x3D6C = 0x40) + PushUAction(0x5D). 5.2 not
//      holding sp1 -> +0x58 = 0, ResetStack, step 7; +0x6D and 50 % -> step 8.
//  6.0 not holding -> step 7; sp2 the cursor -> DropSprite2(0x4E, NULL), else ThrowSprite1(0x50).
//      6.2 reward chance -> reward + success; +0x6D -> remember both locations (+0x80, +0x88),
//      step 8; else +0x58 = 0.
//  7.0 remember sp1's location (+0x70); g_ShlGlobals+0x30 and 20 % -> PlayUAction4(0x1DF, 0); else
//      PlayUAction4(PickFrom2(beg, 3), 1). 7.1 held by sp2 -> ResetStack, step 0; sp1 moved more
//      than +0x3E08: no holder -> step 3; a pet holder whose plan is not 0x42 (or a holder not a
//      pet) -> fail. 7.2 sp2 a pet -> PushEvent(0x18); ++(+0x58) < 2 -> step 7; percent
//      MapTraitToRange(2, 25, 75) -> step 18, else step 7.
//  8.0 PlayDogAction4(0x149, 1, sp1, sp2). 8.1 held by sp2, or (not holding and sp1 moved) ->
//      ResetStack, step 0; sp2 moved and nearer than 200 -> (not holding: ResetStack, step 9;
//      holding: step 10); else 5 % -> step 18.
//  9.0 / 20.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x4C, NULL, 0). 9.3 / 12.3 / 19.3 / 13.3
//      step 0. 13.2 / 20.2 step 5.
// 10.0 run to the corner away from sp2 (TargetACornerToAvoidSprite, +0x3D76 = 1, +0x3DDC = sp2).
// 11.0 WaitAndWatchSprite3(sp2, 1, 1). 11.1 sp2 nearer than 2 x +0x3E08 -> 50 %: step 10 /
//      straight to 11.2. 11.2 +0x6D = 0, step 5.
// 12.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1). 13.0 ResetPickUpVariables0,
//      PickUpSprite4(sp1, 0x5A, NULL, 0). 13.1 not holding -> step 0.
// 14.0 walk under the flying toy: x = rand2 over the screen less 2 x +0x3E08 each side (the middle
//      when too narrow), y = sp1's y + +0x3E08, +0x3D76 = 1, +0x3D75 = 0; plan unchanged ->
//      LookAtSprite1(sp1). 14.1 sp1 stopped -> step 3.
// 15.0 WaitAndWatchSprite3(sp1, 0x1E, 0). 15.1 sp1 stopped -> ResetStack, step 3; a dog right below
//      it (dy < 2 x +0x3E08, |dx| < +0x3E08) in pose MapFromUNeutral(0xB) -> ResetStack, step 16;
//      dy in 25..2 x +0x3E08 -> held by sp2: ResetStack, step 0; else step 14. 15.2 step 15.
// 16.0 goto 0, ResetDockingVariables0, +0x3CCC = GetAndrewFuturePoint(7, log 0, log 1),
//      SkidorJumpDockToSprite2(sp1, 0x39). 16.2 reward chance -> reward + success, else step 5.
//      16.3 step 17.
// 17.0 WaitAndWatchSprite3(sp1, 1, 0). 17.2 step 14. 18.0 reward + success.
// 19.0 ResetDockingVariables0, +0x3C74 = 0x4A, BounceDockToSprite2(sp1, -1).
// Tail: phase 1: sp1 in a container -> fail; phase 2 -> status 5 + UpdatePlan; 3 -> fail.
export function planPlayFetch(b, pt) {
  const rng = b.rng;
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1, sp2 = pt.sp2;
  const held = () => b.isSpriteBeingHeldBySprite2(sp1, sp2);
  const go = (step, reset = false) => {
    if (reset) b.resetStack(1, 5);
    gm.setupGoToStep(pt, step);
  };

  if (pt.status === 0) {
    pt.status = 1;
    if (sp1 === null) { gm.planFailure(); return; }
    if (b.getAdjValueOf(sp1, 8) === 0x64) { gm.planFailure(); return; }
    pt.f6D = crand(rng, 100) < 0x14 && b.getAdjValue(1) === 1 ? 1 : 0;
    b.lookAtSprite1(sp1);
    if (!held()) { go(0xC); return; }
  }
  const s = pt.step;
  if (s === 0) {
    if (b.amIAttachedToSprite1(sp1)) { go(0x14); return; }
    b.resetLocomoteVariables0();
    b.f3D60 = 2 * b.f3E08;
    b.locomoteToSprite1(pt.p1);
    b.pushUAction(0x5D);
  } else if (s === 1 || s === 9) {
    if (!held()) { go(0xC, true); return; }
  } else if (s === 4) {
    pt.goto = 0;
    b.lookAtSprite1(sp1);
    b.playUAction4(fetchBegUa(b), 1, sp1, sp2, true);
  } else if (s === 5) {
    if (+b.isLocomotionTargetReached(sp1) !== 1) { go(0); return; }      // a bool compared with 1
    if (!held()) { go(0xC, true); return; }
    if (held() && b.getAdjValue(1) === 1 && b.getSpriteSpeed1(sp1) > 0x64) { go(8, true); return; }
  } else if (s === 6) {
    if (b.isThisAPet(sp2)) b.pushEventTo(sp2, 0x18, EMPTY, b.sprite);
    if (held()) { go(4, true); return; }
  } else if (s === 8) {
    b.pushDogAction(0x144);
  } else if (s === 0xA || s === 0x13) {
    go(0, true);
    return;
  } else if (s === 0xC) {
    if (b.amIAttachedToSprite1(sp1)) { go(0x14); return; }
    if (b.getAdjValueOf(sp1, 0x22) >= 0x32 && b.getSpriteSpeed1(sp1) > 0) { go(0x38); return; }
    b.resetLocomoteVariables0();
    b.f3D77 = 1;
    b.f3D7C = -1;
    if (b.canIPounce()) b.f3D88 = 2;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 0xD) {
    if (b.f3D90 !== -1) { go(0x10); return; }
    if (held()) { go(0, true); return; }
    if (b.isSpriteBeingHeldByAPetOrMouse1(sp1) || b.isSpriteBeingHeldByCursor1(sp1)) { go(0x14, true); return; }
    if (b.getSpriteSpeed1(sp1) < 5) {
      b.f3D88 = 0;
      b.f3D7C = 5;
    }
  } else if (s === 0xE) {
    go(b.canIPounce() ? 0x30 : 0x4C);
    return;
  } else if (s === 0x10) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.skidorJumpDockToSprite2(sp1, b.f3D90);
  } else if (s === 0x11 || s === 0x41) {
    if (held()) { go(0); return; }
  } else if (s === 0x12) {
    if (fetchRewardChance(b, pt)) { rewardAndSucceed(b); return; }
  } else if (s === 0x14) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08;
    b.f3D78 = 1;
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p2);
    b.pushUAction(0x5D);
  } else if (s === 0x16) {
    if (!b.amIAttachedToSprite1(sp1)) {
      pt.f58 = 0;
      go(0x1C, true);
      return;
    }
    if (pt.f6D && crand(rng, 100) < 0x32) { go(0x20); return; }
  } else if (s === 0x18) {
    if (!b.amIAttachedToSprite1(sp1)) { go(0x1C); return; }
    if (sp2 === b.cursorSprite) b.dropSprite2(0x4E, EMPTY);
    else b.throwSprite1(0x50);
  } else if (s === 0x1A) {
    if (fetchRewardChance(b, pt)) { rewardAndSucceed(b); return; }
    if (pt.f6D) {
      [pt.f80, pt.f84] = b.getSpriteLocation1(sp1);
      [pt.f88, pt.f8C] = b.getSpriteLocation1(sp2);
      go(0x20);
      return;
    }
    pt.f58 = 0;
  } else if (s === 0x1C) {
    [pt.f70, pt.f74] = b.getSpriteLocation1(sp1);
    if (b.vm.env.shl30 && crand(rng, 100) < 0x14) {
      b.playUAction4(0x1DF, 0, sp1, sp2, true);
    } else {
      const ua = fetchBegUa(b);
      b.playUAction4(pickFrom2(b, ua, 3), 1, sp1, sp2, true);
    }
  } else if (s === 0x1D) {
    if (held()) { go(0, true); return; }
    const [x, y] = b.getSpriteLocation1(sp1);
    if (roundDist(pt.f70 - x, pt.f74 - y) > b.f3E08) {
      const h = b.getSpriteHoldingSprite1(sp1);
      if (h === null) { go(0xC); return; }
      if (!b.isThisAPet(h)) { gm.planFailure(); return; }
      // GetGoalInfo5(h, ...) 0x0052F310: h's active goal's plan (its GoalManager's vslot 0xC, +0x44)
      const plan = b.getActiveGoalOf(h)?.pt.plan ?? null;
      if (plan !== PLAN_PLAY_FETCH) { gm.planFailure(); return; }
    }
  } else if (s === 0x1E) {
    if (b.isThisAPet(sp2)) b.pushEventTo(sp2, 0x18, EMPTY, b.sprite);
    pt.f58 += 1;
    if (pt.f58 < 2) { go(0x1C); return; }
    const t = b.mapTraitToRange(2, 0x19, 0x4B);
    go(crand(rng, 100) < t ? 0x48 : 0x1C);
    return;
  } else if (s === 0x20) {
    b.playDogAction4Full(0x149, 1, sp1, sp2);
  } else if (s === 0x21) {
    if (held()) { go(0, true); return; }
    if (!b.amIAttachedToSprite1(sp1)) {
      if (!samePoint(b.getSpriteLocation1(sp1), pt.f80, pt.f84)) { go(0, true); return; }
    }
    if (!samePoint(b.getSpriteLocation1(sp2), pt.f88, pt.f8C) && b.getDistanceToSprite1(sp2) < 0xC8) {
      if (!b.amIAttachedToSprite1(sp1)) go(0x24, true);
      else go(0x28);
      return;
    }
    if (crand(rng, 100) < 5) { go(0x48); return; }
  } else if (s === 0x24 || s === 0x50) {
    b.resetPickUpVariables0();
    b.pickUpSprite4(sp1, 0x4C, null, 0);
  } else if (s === 0x27 || s === 0x33 || s === 0x37 || s === 0x4F) {
    go(0);
    return;
  } else if (s === 0x28) {
    b.resetLocomoteVariables0();
    const [x, y] = b.targetACornerToAvoidSprite(sp2);
    b.f3D76 = 1;
    b.f3DE8 = sp2;                                     // XTSmartPtr +0x3DDC
    b.locomoteToPoint2(x, y);
  } else if (s === 0x2C) {
    b.waitAndWatchSprite3(sp2, 1, 1);
  } else if (s === 0x2D) {
    if (b.getDistanceToSprite1(sp2) < 2 * b.f3E08) {
      go(crand(rng, 100) < 0x32 ? 0x28 : 0x2E);
      return;
    }
  } else if (s === 0x2E) {
    pt.f6D = 0;
    go(0x14);
    return;
  } else if (s === 0x30) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.pounceOnSprite1(sp1);
  } else if (s === 0x34) {
    b.resetPickUpVariables0();
    b.pickUpSprite4(sp1, 0x5A, null, 0);
  } else if (s === 0x35) {
    if (!b.amIAttachedToSprite1(sp1)) { go(0); return; }
  } else if (s === 0x36 || s === 0x52) {
    go(0x14);
    return;
  } else if (s === 0x38) {
    b.resetLocomoteVariables0();
    const [L, T, R, B] = b.screen();
    const m = 2 * b.f3E08;
    let lo = L + m, hi = R - m;
    if (lo > hi) {
      hi = L + cdiv(R - L, 2);                         // cdq / sub / sar: toward zero
      lo = hi;
    }
    const x = rand2(b, lo, hi);
    const y = b.getSpriteLocation1(sp1)[1] + b.f3E08;
    b.f3D76 = 1;
    b.f3D75 = 0;
    b.locomoteToPoint2(x, y);
    if (before !== pt.plan) return;
    b.lookAtSprite1(sp1);
  } else if (s === 0x39) {
    if (b.getSpriteSpeed1(sp1) <= 0) { go(0xC); return; }
  } else if (s === 0x3C) {
    b.waitAndWatchSprite3(sp1, 0x1E, 0);
  } else if (s === 0x3D) {
    if (b.getSpriteSpeed1(sp1) <= 0) { go(0xC, true); return; }
    const [mx, my] = b.getSpriteLocation1(b.sprite);
    const [tx, ty] = b.getSpriteLocation1(sp1);
    if (b.getAdjValue(1) === 1 && my - ty < 2 * b.f3E08 && Math.abs(mx - tx) < b.f3E08
        && b.vm.startPose === b.mapFromUNeutral(0xB)) {    // +0x302C
      go(0x40, true);
      return;
    }
    const d = my - ty;
    if (d > 2 * b.f3E08 || d < 0x19) { go(0x38); return; }
    if (held()) { go(0, true); return; }
  } else if (s === 0x3E) {
    go(0x3C);
    return;
  } else if (s === 0x40) {
    pt.goto = 0;
    b.resetDockingVariables0();
    const q1 = b.getSpriteDrawPointLog(sp1, 1);
    const q0 = b.getSpriteDrawPointLog(sp1, 0);
    const p = andrewFuturePoint(7, q0, q1);
    b.f3CCC = [p[0], p[1]];
    b.skidorJumpDockToSprite2(sp1, 0x39);
  } else if (s === 0x42) {
    if (fetchRewardChance(b, pt)) { rewardAndSucceed(b); return; }
    go(0x14);
    return;
  } else if (s === 0x43) {
    go(0x44);
    return;
  } else if (s === 0x44) {
    b.waitAndWatchSprite3(sp1, 1, 0);
  } else if (s === 0x46) {
    go(0x38);
    return;
  } else if (s === 0x48) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x4C) {
    b.resetDockingVariables0();
    b.f3C74 = 0x4A;
    b.bounceDockToSprite2(sp1, -1);
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && b.isSpriteInContainer1(sp1)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanSwatSprite::Execute 0x00509160 (plan 0x61; sp1 the sprite to knock about; jump table
// 0x00509448, step fields 0..8). cone = GetSwatCone(0) (0x1E: PetSprite 0x0054C3A0, no breed
// override). Status 0: status 1, +0x6C = 0; sp1 in a container -> +0x50 = rand2(20, 30), cone =
// GetSwatCone(1); else +0x50 = rand2(10, 50 % [draw] ? 15 : 30).
//  0.0 ResetLocomoteVariables0, +0x3D6C = cone, +0x3D60 = +0x3E08 / 2; the shelf is here and sp1 in
//      it -> sp1 less than 100 below the case's top: +0x3D60 = +0x3E08; +0x3D78 = +0x6C, +0x6C = 0,
//      +0x3D70 = 2, LocomoteToSprite1(sp1).
//  1.0 goto 0, SwatSprite1(sp1). 1.1 sp1 out of its container and farther than +0x3E08 -> +0x6C =
//      1, step 0. 2.0 reward + success.
// Tail: phase 1: the plan's +0x3C > +0x50 -> reward + success; a mouse in a container -> fail;
// phase 2 -> status 5 + UpdatePlan; phase 3 -> fail.
export function planSwatSprite(b, pt) {
  const rng = b.rng;
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  let cone = b.getSwatCone(0);
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6C = 0;
    if (b.isSpriteInContainer1(sp1)) {
      pt.f50 = rand2(b, 0x14, 0x1E);
      cone = b.getSwatCone(1);
    } else {
      const hi = crand(rng, 100) < 0x32 ? 0xF : 0x1E;
      pt.f50 = rand2(b, 0xA, hi);
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = cone;
    b.f3D60 = cdiv(b.f3E08, 2);                        // cdq / sub / sar: toward zero
    if (b.isShelfHere() && b.isSpriteInShelf1(sp1)) {
      const top = b.getSpriteDrawRect1(b.gCasePtr())[1];   // g_Case's rect top
      if (b.getSpriteLocation1(sp1)[1] - top < 0x64) b.f3D60 = b.f3E08;
    }
    b.f3D78 = pt.f6C;
    pt.f6C = 0;
    b.f3D70 = 2;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    pt.goto = 0;
    b.swatSprite1(sp1);
  } else if (s === 5) {
    if (!b.isSpriteInContainer1(sp1) && b.getDistanceToSprite1(sp1) > b.f3E08) {
      pt.f6C = 1;
      gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (pt.ticks14 > pt.f50) {
      rewardAndSucceed(b);
      return;
    }
    if (b.isThisAMouse(sp1) && b.isSpriteInContainer1(sp1)) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// sp's GoalManager (+0x3D54) vslot 0xC GetActiveGoalToken, sp a pet. This pet's own; another pet's
// when it runs a brain (its PetSprite's .brain), else null (PORT)
function activeTokenOf(b, sp) {
  if (sp === b.sprite) return b.gm.activeGoalToken();
  const pet = isDict(sp) ? (sp.pet ?? null) : null;
  const gm = pet?.brain?.gm ?? null;
  return gm !== null ? gm.activeGoalToken() : null;
}

// PlanFollowSprite::Execute 0x004F7D10 (plan 0x1E; sp1 the sprite followed; a28 the arrival distance
// (-1 keeps the default), a2c the UAction to watch with, a30 == 1: tell sp1; dword table 0x004F7FE0,
// steps 0..6). Status 0: status 1; a30 == 1 -> sp1->PushEvent(0x20, g_EmptySprite, this); +0x50 =
// rand2(10, 20).
//  0.0 ResetLocomoteVariables0, +0x3D6C = 0x20, a28 != -1 -> +0x3D60 = a28; a2c == 0x1CF -> +0x3D84 =
//      0x19 (pet sound), +0x3D74 = 0; else +0x3D74 = (plan ticks/14 == 0 and 50 % [draw]);
//      LocomoteToSprite1(sp1).
//  1.0 goto 0, WaitAndWatchSprite3(sp1, a2c, 1). 1.1 IsLocomotionTargetReached(sp1) != 1 -> step 0.
//      1.2 sp1 a pet whose active plan is this one at the same step -> reward + success; else step
//      ticks/14 > 5 -> reward + success, else step 1.
// Tail: phase 1: sp1 in a container and not rooted -> fail; ticks/14 >= +0x50 -> reward + success;
// phase 2 -> status 5 + UpdatePlan; phase 3 -> fail.
export function planFollowSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 1) b.pushEventTo(pt.sp1, 0x20, EMPTY, b.sprite);
    pt.f50 = rand2(b, 0xA, 0x14);
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    if (pt.a28 !== -1) b.f3D60 = pt.a28;
    if (pt.a2c === 0x1CF) {
      b.f3D84 = 0x19;
      b.f3D74 = 0;
    } else {
      b.f3D74 = (pt.ticks14 === 0 && crand(b.rng, 100) < 0x32) ? 1 : 0;
    }
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    pt.goto = 0;
    b.waitAndWatchSprite3(pt.sp1, pt.a2c, 1);
  } else if (s === 5) {
    if (+b.isLocomotionTargetReached(pt.sp1) !== 1) {      // a bool compared with 1
      gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 6) {
    if (b.isThisAPet(pt.sp1)) {
      const tok = activeTokenOf(b, pt.sp1);
      if (tok !== null && tok.pt.plan === pt.plan && cdiv(tok.pt.step, 4) + 1 === cdiv(pt.step, 4) + 1) {
        rewardAndSucceed(b);
        return;
      }
    }
    if (pt.stepTicks14 > 5) {
      rewardAndSucceed(b);
      return;
    }
    gm.setupGoToStep(pt, 4);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1) && !rooted(pt.sp1)) {
      gm.planFailure();
      return;
    }
    if (pt.ticks14 >= pt.f50) {
      rewardAndSucceed(b);
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanPickUpSprite 3.0 / 5.0 (0x0050037C / 0x0050053D): a2c == 1 and sp1 a CharacterSprite (vslot
// 0xC GetIsChrz) -> a2c = 0. Still 1: the active goal's sp1, if it is the plan's sp1, and then the
// plan's sp1 become g_EmptySprite (the pet takes the sprite and forgets it); else +0x4C = 0.
function forgetGift(b, pt) {
  if (pt.a2c === 1) {
    if (b.isThisAPet(pt.sp1) || b.isThisAMouse(pt.sp1)) pt.a2c = 0;
  }
  if (pt.a2c !== 1) {
    pt.goto = 0;
    return;
  }
  const g = b.gm.activeGoalToken();
  if (pt.sp1 === g.sp1 && g.sp1 !== EMPTY) g.sp1 = EMPTY;
  if (pt.sp1 !== EMPTY) pt.sp1 = EMPTY;
}

// PlanPickUpSprite::Execute 0x004FFEC0 (plan 0x41; sp1 the sprite, a28 the hold stack (+0x3CC4), a2c
// == 1: forget it once held; byte table 0x005009C8, dword table 0x0050096C, step fields 0..0x30; see
// plan_pick_up_sprite for the steps). Status 0: status 1, +0x6C = 0.
//  0.0 go to it (a ledge: cats and young dogs fail; its +0x28 set -> 9.0); already held at ball 3 ->
//      7.0, at ball 0x14 -> 5.0. 0.1 blend align found and sp1 still -> 1.0. 0.2 sp1 fast -> 4.0
//      (CanIPounce) / 2.0. 1.0 BlendDockToSprite1. 2.0 BounceDockToSprite2. 3.0 / 5.0 PickUpSprite4
//      (0x4C / 0x5A, a lying dog 0x5B). 4.0 PounceOnSprite1. 6.0 PlayUAction4(0x262) while another
//      holds it. 7.0 / 12.0 reward + success. 9.0 .. 11.0 to the ledge, BounceDock, LeanOnLedge2.
// Tail: phase 1 and sp1 non-NULL: held by this pet -> (step < 0x10 and step >= 0x18: never) reward +
// success; held elsewhere: sp1 in a container -> fail, held by someone and CanISnagHang (always) ->
// fail; phases 2 / 3 standard.
export function planPickUpSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const rng = b.rng;
  const snag = b.canISnagHang();     // vslot 0x3A0 (0x005304C0: true; a Pig's false)
  if (pt.status === 0) {
    pt.status = 1;
    pt.f6C = 0;
  }
  const s = pt.step;
  let sp1 = pt.sp1;
  if (s === 0) {
    if (sp1 === EMPTY) {
      gm.planFailure();
      return;
    }
    const ledge = b.ledgeOf(sp1);               // +0x367C (goalledge)
    if (ledge !== null) {
      if (b.getAdjValue(1) !== 1) {
        gm.planFailure();
        return;
      }
      if (b.getPetBiorhythm2Of(b.sprite, 8) < JUVENILE_AGE) {
        gm.planFailure();
        return;
      }
      pt.ledge1 = ledge;
      if (ledge.f28 ?? 0) {
        gm.setupGoToStep(pt, 0x24);
        return;
      }
    }
    if (b.amIAttachedToSprite1(sp1) && b.f3310 === b.mapFromUBall(3)) {
      gm.setupGoToStep(pt, 0x1C);
      return;
    }
    if (b.amIAttachedToSprite1(sp1) && b.f3310 === b.mapFromUBall(0x14)) {
      gm.setupGoToStep(pt, 0x14);
      return;
    }
    b.detachSprites(-1, 0x29A);
    b.resetLocomoteVariables0();
    b.f3D74 = crand(rng, 100) < 10 ? 1 : 0;
    if (b._asleep()) b.f3D84 = 0;
    if (pt.a2c === 0) b.f3D88 = 1;
    b.f3DA8 = 1;
    if (!snag && b.getSpriteHoldingSprite1(sp1) != null) b.f3D6C = 0x20;
    if (pt.f6C && b.isShelfHere()) {
      if (b.isSpriteJuxtaposedWithShelf1(sp1, 1) !== b.isSpriteJuxtaposedWithShelf1(b.sprite, 1)) b.f3D78 = 1;
    }
    b.f3D70 = 2;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1) {
    if (b.f3D8C === 1 && b.getSpriteSpeed1(sp1) === 0) {
      gm.setupGoToStep(pt, 4);
      return;
    }
  } else if (s === 2) {
    if (!snag) {
      const h = b.getSpriteHoldingSprite1(sp1);
      if (h != null && h !== b.sprite) {
        pt.f58 = 0;
        gm.setupGoToStep(pt, 0x18);
        return;
      }
    }
    if (b.getSpriteSpeed1(sp1) > 5) gm.setupGoToStep(pt, b.canIPounce() ? 0x10 : 8);
    else gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 4) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.f3C7C = 1;
    b.blendDockToSprite1(sp1);
  } else if (s === 6 || s === 0xE || s === 0x16) {        // 1.2, 3.2, 5.2
    gm.setupGoToStep(pt, 0x1C);
    return;
  } else if (s === 7 || s === 0xB || s === 0x13) {        // 1.3; 2.3 / 4.3 first set +0x6C
    if (s !== 7) pt.f6C = 1;
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 8) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.f3C74 = 0x4A;
    b.bounceDockToSprite2(sp1, -1);
  } else if (s === 0xC || s === 0x14) {
    if (s === 0xC && sp1 === EMPTY) {
      gm.planFailure();
      return;
    }
    b.resetPickUpVariables0();
    b.f3CC4 = pt.a28;
    const sp = sp1;
    forgetGift(b, pt);
    let ua;
    if (s === 0x14 && b.getAdjValue(1) === 1) ua = b.isThisADogLieDownNeutral(b.vm.startPose) ? 0x5B : 0x5A;   // +0x302C
    else ua = s === 0xC ? 0x4C : 0x5A;
    b.pickUpSprite4(sp, ua, null, pt.a2c !== 0);
  } else if (s === 0x10) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.pounceOnSprite1(sp1);
  } else if (s === 0x18) {
    b.playUAction4(0x262, 0, sp1, pt.sp2, true);
  } else if (s === 0x19) {
    if (b.getSpriteHoldingSprite1(sp1) != null && b.getDistanceToSprite1(sp1) <= b.f3E08 * 2) {
      pt.f58 += 1;
      if (pt.f58 > 14 * b.mapTraitToRange(2, 8, 2)) {
        b.resetStack(0, 5);
        gm.planFailure();
        return;
      }
    } else {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0);
      return;
    }
  } else if (s === 0x1A) {
    gm.setupGoToStep(pt, 0x18);
    return;
  } else if (s === 0x1C || s === 0x30) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x24) {
    pt.goto = 0;
    let [x, y] = b.getSpriteLocation1(sp1);
    x -= 0x19;
    y = b.areaHorizonAt(x, y) + 5;
    b.f4AF0.place(x, y);
    b.resetLocomoteVariables0();
    b.f3D64 = 100;
    b.f3D68 = -100;
    b.f3DE8 = sp1;                                         // XTSmartPtr +0x3DDC
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 0x28) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(6);
    b.f3C88 = 0x80;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 0x2B) {
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 0x28);
    return;
  } else if (s === 0x2C) {
    pt.goto = 0;
    b.leanOnLedge2(pt.ledge1, sp1);
  }
  if (before !== pt.plan) return;
  sp1 = pt.sp1;
  if (cRem(pt.step, 4) === 1 && sp1 !== null) {
    const h = b.getSpriteHoldingSprite1(sp1) ?? null;
    if (h === b.sprite) {
      if (0x10 > pt.step && pt.step >= 0x18) {             // 0x0050018E: never true (kept)
        rewardAndSucceed(b);
        return;
      }
    } else {
      if (b.isSpriteInContainer1(sp1)) {
        gm.planFailure();
        return;
      }
      if (h !== null && snag) {
        gm.planFailure();
        return;
      }
    }
  }
  planTail(b, pt, before);
}

// PlanBringSpriteToSprite::Execute 0x004F1C70 (plan 6; sp1 the sprite carried, sp2 the one it is
// brought to, a28 == 0: may wait again; byte table 0x004F1EA4, dword table 0x004F1E88, step fields
// 0..0x10). Status 0: status 1; already holding at MapFromUBall(3) (+0x3310) -> step 1.
//  0.0 ResetPickUpVariables0, PickUpSprite4(sp1, 0x5A, NULL, 0).
//  1.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D60 = +0x3E08 / 2, LocomoteToSprite1(sp2).
//  2.0 goto 4; not holding sp1 -> step 3, else DropSprite2(0x4E, NULL).
//  3.0 WaitAndWatchSprite3(sp2, 1, 0). 3.2 75 % [draw] and a28 == 0 -> step 3.
//  4.0 reward + success.
// Tail: phase 1 before step 2 and not holding sp1 -> fail; phases 2 / 3 standard.
export function planBringSpriteToSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.f3310 === b.mapFromUBall(3)) {
      gm.setupGoToStep(pt, 4);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetPickUpVariables0();
    b.pickUpSprite4(pt.sp1, 0x5A, null, 0);
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D60 = cdiv(b.f3E08, 2);
    b.locomoteToSprite1(pt.p2);
  } else if (s === 8) {
    pt.goto = 4;
    if (!b.amIAttachedToSprite1(pt.sp1)) {
      gm.setupGoToStep(pt, 0xC);
      return;
    }
    b.dropSprite2(0x4E, null);
  } else if (s === 0xC) {
    b.waitAndWatchSprite3(pt.sp2, 1, 0);
  } else if (s === 0xE) {
    if (crand(b.rng, 100) < 0x4B && pt.a28 === 0) {
      gm.setupGoToStep(pt, 0xC);
      return;
    }
  } else if (s === 0x10) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && pt.step < 8 && !b.amIAttachedToSprite1(pt.sp1)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}


// PlanPushWithNose::Execute 0x00502120 (plan 0x46; sp1 the sprite pushed, sp2 the one it goes to;
// +0x58 pushes made; byte table 0x00502580, dword table 0x00502550, step fields 0..0x18). Status 0:
// status 1, +0x4BA4 = 0 (tries; the spin state's field); sp1 adj 8 == 100 -> fail.
//  0.0 DetachSprites(-1, 0x29A), ResetLocomoteVariables0, +0x3DA8 = 1, +0x3D6C = 0x20,
//      LocomoteToSprite1(sp1).
//  1.0 goto 0, ResetDockingVariables0, SetFudgerNow(+0x20C8, 100), +0x4AF0 at sp1's location,
//      +0x3CB8 = MapFromUBall(0x18), SetHeadTracking(1, sp1, 1, 0x9C4, 0), BounceDockToSprite2(
//      +0x4AF0, -1). 1.2 +0x4BA4 = 0. 1.3 +0x4BA4 < 3 -> +0x4BA4++, step 0; else step 6.
//  2.0 +0x4B9A = 1, LookForward; farther than +0x3E08 -> step 6; else PlayUAction4(0x56, 0, sp1,
//      sp2, 1), +0x58++.
//  3.0 LookAtSprite1(sp1), WaitAndWatchSprite3(sp1, PickFrom2(0x1B, 2), 1). 3.1 sp1's speed (vslot
//      0x280) == 0.0 -> step 4; step ticks/14 >= 10 -> step 6. 3.2 -> step 3.
//  4.0 +0x4B9A = 0; sp2 NULL or g_EmptySprite and +0x58 < 4: crand(100) < (16 - +0x58) * 5 -> step 0.
//  5.0 reward + success. 6.0 fail.
// Tail: phase 1 and sp1 non-NULL: sp1 held by someone or in a container -> fail; phases 2 / 3
// standard.
export function planPushWithNose(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    b.f4BA4 = 0;
    if (b.getAdjValueOf(pt.sp1, 8) === 0x64) {
      gm.planFailure();
      return;
    }
  }
  const s = pt.step;
  const sp1 = pt.sp1;
  if (s === 0) {
    b.detachSprites(-1, 0x29A);
    b.resetLocomoteVariables0();
    b.f3DA8 = 1;
    b.f3D6C = 0x20;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);                    // Fudger::SetFudgerNow 0x00443F50
    const [x, y] = b.getSpriteLocation1(sp1);
    b.f4AF0.place(x, y);
    b.f3CB8 = b.mapFromUBall(0x18);
    b.setHeadTracking(1, sp1, 1, 0x9C4, 0);
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 6) {
    b.f4BA4 = 0;
  } else if (s === 7) {
    if (b.f4BA4 < 3) {
      b.f4BA4 += 1;
      gm.setupGoToStep(pt, 0);
    } else {
      gm.setupGoToStep(pt, 0x18);
    }
    return;
  } else if (s === 8) {
    b.f4B9A = 1;
    b.lookForward();
    if (b.getDistanceToSprite1(sp1) > b.f3E08) {
      gm.setupGoToStep(pt, 0x18);
      return;
    }
    b.playUAction4(0x56, 0, sp1, pt.sp2, true);
    pt.f58 += 1;
  } else if (s === 0xC) {
    b.lookAtSprite1(sp1);
    b.waitAndWatchSprite3(sp1, pickFrom2(b, 0x1B, 2), 1);
  } else if (s === 0xD) {
    if (ssGetSpeed(b.pet.run, sp1) === 0.0) {
      gm.setupGoToStep(pt, 0x10);
      return;
    }
    if (pt.stepTicks14 >= 10) {
      gm.setupGoToStep(pt, 0x18);
      return;
    }
  } else if (s === 0xE) {
    gm.setupGoToStep(pt, 0xC);
    return;
  } else if (s === 0x10) {
    b.f4B9A = 0;
    if (pt.sp2 === null || pt.sp2 === EMPTY) {
      if (pt.f58 < 4 && crand(b.rng, 100) < (0x10 - pt.f58) * 5) {
        gm.setupGoToStep(pt, 0);
        return;
      }
    }
  } else if (s === 0x14) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x18) {
    gm.planFailure();
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && pt.sp1 !== null) {
    if (b.getSpriteHoldingSprite1(pt.sp1) != null || b.isSpriteInContainer1(pt.sp1)) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanChewOnSprite::Execute 0x004F44C0 (plan 0x10; sp1 the toy, held in the mouth; byte table
// 0x004F4A4C, dword table 0x004F4A20, step fields 0..0x16; +0x50 the turn angle, +0x5C the ball to
// hold it at, +0xB0 the pick-up UAction, +0xB4 the chew UAction (0 none yet)). Status 0: status 1,
// +0xB4 = 0, +0x58 = 0.
//  0.0 ResetLocomoteVariables0, +0x3D74 = crand(100) < 25, walk to a random screen point (rand2(T,
//      B) for y first, then rand2(L, R) for x; LocomoteToPoint2).
//  0.2 plan ticks/14 (+0x3C) = 0; own location vs the screen centre: left & above -> +0x50 = -0x20;
//      else right & above -> 0x20; else left & below -> -0x40; else 0x40; |own rotation - +0x50| <
//      0x20 -> step 2; else +0x50 = rand2(+0x50 - 0x20, +0x50 + 0x20).
//  1.0 LookForward, BounceToRotation1(+0x50). 1.3 step ticks/14 > 10 -> fail, else step 1.
//  2.0 +0xB4 != 0 and crand(100) >= 10 -> step 4. g_ShlGlobals+0x30 and a dog: crand(100) <
//      MapTraitToRange(0, 10, 50) -> +0xB4 = 0xA0, +0x5C = MapFromUBall(3); held there (+0x3310) ->
//      step 4, else +0xB0 = 0x5A. Otherwise: no shl+0x30 -> +0xB4 = 0x25C; else +0xB4 = 0xA1 +
//      (crand(100) < (sp1 adj 7 == 0xC ? 90 : 50)) (adj read first); +0x5C = MapFromUBall(0x14); held
//      there -> step 4, else +0xB0 = 0x5C.
//  3.0 goto 0, ResetPickUpVariables0, +0x3CC8 = +0x5C, PickUpSprite4(sp1, +0xB0, NULL, 0).
//  4.0 goto 0, PlayUAction4(+0xB4, 0, sp1, sp2, 0). 4.2 plan ticks/14 < 45 -> step 2; crand(100) <
//      MapTraitToRange(0, 75, 25) -> step 2; held at MapFromUBall(3) -> reward + success; else on.
//  5.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(3), PickUpSprite4(sp1, 0x5A, NULL, 0).
//  5.2 reward + success.
// Tail: phase 1: sp1 in a container, or not held (AmIAttachedToSprite1) -> fail; phases 2 / 3
// standard.
export function planChewOnSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const rng = b.rng;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    pt.fB4 = 0;
    pt.f58 = 0;
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D74 = crand(rng, 100) < 0x19 ? 1 : 0;
    const [L, T, R, B] = b.screen();
    const y = rand2(b, T, B);
    const x = rand2(b, L, R);
    b.locomoteToPoint2(x, y);
  } else if (s === 2) {
    pt.ticks14 = 0;
    const [x, y] = b.getSpriteLocation1(b.sprite);
    const [L, T, R, B] = b.screen();
    const cx = cdiv(R - L, 2) + L;
    const cy = cdiv(B - T, 2) + T;
    if (x <= cx && y <= cy) pt.f50 = -0x20;
    else if (x >= cx && y <= cy) pt.f50 = 0x20;
    else if (x <= cx && y >= cy) pt.f50 = -0x40;
    else pt.f50 = 0x40;
    const a = pt.f50;
    if (Math.abs(b.getSpriteRotation1(b.sprite) - a) < 0x20) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    pt.f50 = rand2(b, a - 0x20, a + 0x20);
  } else if (s === 4) {
    b.lookForward();
    b.bounceToRotation1(pt.f50);
  } else if (s === 7) {
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    if (pt.fB4 !== 0 && crand(rng, 100) >= 10) {
      gm.setupGoToStep(pt, 0x10);
      return;
    }
    let dogDone = false;
    if (b.vm.env.shl30 && b.getAdjValue(1) === 1) {
      const t = b.mapTraitToRange(0, 10, 0x32);
      if (crand(rng, 100) < t) {
        pt.fB4 = 0xA0;
        pt.f5C = b.mapFromUBall(3);
        if (b.f3310 === pt.f5C) {
          gm.setupGoToStep(pt, 0x10);
          return;
        }
        pt.fB0 = 0x5A;
        dogDone = true;
      }
    }
    if (!dogDone) {
      if (!b.vm.env.shl30) {
        pt.fB4 = 0x25C;
      } else {
        const a7 = b.getAdjValueOf(sp1, 7);
        const thr = a7 === 0xC ? 0x5A : 0x32;
        pt.fB4 = 0xA1 + (crand(rng, 100) < thr ? 1 : 0);
      }
      pt.f5C = b.mapFromUBall(0x14);
      if (b.f3310 === pt.f5C) {
        gm.setupGoToStep(pt, 0x10);
        return;
      }
      pt.fB0 = 0x5C;
    }
  } else if (s === 0xC) {
    pt.goto = 0;
    b.resetPickUpVariables0();
    b.f3CC8 = pt.f5C;
    b.pickUpSprite4(sp1, pt.fB0, null, 0);
  } else if (s === 0x10) {
    pt.goto = 0;
    b.playUAction4(pt.fB4, 0, sp1, pt.sp2, false);
  } else if (s === 0x12) {
    if (pt.ticks14 < 0x2D) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    const t = b.mapTraitToRange(0, 0x4B, 0x19);
    if (crand(rng, 100) < t) {
      gm.setupGoToStep(pt, 8);
      return;
    }
    if (b.f3310 === b.mapFromUBall(3)) {
      rewardAndSucceed(b);
      return;
    }
  } else if (s === 0x14) {
    b.resetPickUpVariables0();
    b.f3CC8 = b.mapFromUBall(3);
    b.pickUpSprite4(sp1, 0x5A, null, 0);
  } else if (s === 0x16) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (b.isSpriteInContainer1(pt.sp1) || !b.amIAttachedToSprite1(pt.sp1)) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanCaptureSprite::Execute 0x004F2660 (plan 9; sp1 the sprite; byte table 0x004F2AA8, dword table
// 0x004F2A80, step fields 0..0x30). Status 0: status 1; AmIAttachedToSprite1(sp1) (the result is not
// used); sp1 adj 8 == 100 -> fail.
//  0.0 sp1 on a ledge (+0x367C): not a dog, or younger than GetJuvenileAge -> fail; plan ledge
//      (+0xC0) = it; its +0x28 (the Ledge ctor's first bool) set -> step 9.
//      ResetLocomoteVariables0, crand(100) [draw], +0x3DA8 = 1, +0x3D6C = 0x40, +0x3D70 = 2, +0x3D74
//      = draw < 10, LocomoteToSprite1(sp1).
//  1.0 goto 0, ResetDockingVariables0, PounceOnSprite1(sp1). 1.3 step 0.
//  2.0 reward + success.
//  9.0 .. 12.0 as PlanPickUpSprite's (to the ledge, BounceDock, LeanOnLedge2, reward + success).
// Tail: phase 1: sp1 in a container, or held (GetSpriteHoldingSprite1) by someone else -> fail;
// phases 2 / 3 standard.
export function planCaptureSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    b.amIAttachedToSprite1(sp1);
    if (b.getAdjValueOf(sp1, 8) === 0x64) {
      gm.planFailure();
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    const ledge = b.ledgeOf(sp1);               // +0x367C (goalledge)
    if (ledge !== null) {
      if (b.getAdjValue(1) !== 1) {
        gm.planFailure();
        return;
      }
      if (b.getPetBiorhythm2Of(b.sprite, 8) < JUVENILE_AGE) {
        gm.planFailure();
        return;
      }
      pt.ledge1 = ledge;
      if (ledge.f28 ?? 0) {
        gm.setupGoToStep(pt, 0x24);
        return;
      }
    }
    b.resetLocomoteVariables0();
    const r = crand(b.rng, 100);
    b.f3DA8 = 1;
    b.f3D6C = 0x40;
    b.f3D70 = 2;
    b.f3D74 = r < 10 ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.pounceOnSprite1(sp1);
  } else if (s === 7) {
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 8 || s === 0x30) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x24) {
    let [x, y] = b.getSpriteLocation1(sp1);
    x -= 0x19;
    y = b.areaHorizonAt(x, y) + 5;
    b.f4AF0.place(x, y);
    b.resetLocomoteVariables0();
    b.f3D64 = 100;
    b.f3D68 = -100;
    b.f3DE8 = sp1;                                         // XTSmartPtr +0x3DDC
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 0x28) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(6);
    b.f3C88 = 0x80;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 0x2B) {
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 0x28);
    return;
  } else if (s === 0x2C) {
    pt.goto = 0;
    b.leanOnLedge2(pt.ledge1, sp1);
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    const h = b.getSpriteHoldingSprite1(pt.sp1) ?? null;
    if (b.isSpriteInContainer1(pt.sp1)) {
      gm.planFailure();
      return;
    }
    if (h !== null && h !== b.sprite) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanPlayWithCapturedSprite::Execute 0x00501CD0 (plan 0x43; sp1 the toy, a28 the UAction to play).
// Status 0: status 1; already held at MapFromUBall(0x14) (+0x3310) -> step 1 (return).
//  0.0 ResetPickUpVariables0, +0x3CC8 = MapFromUBall(0x14), PickUpSprite4(sp1, 0x5C, NULL, 0).
//  1.0 PlayUAction4(a28, 0, sp1, sp2, 1). 2.0 reward + success.
// Tail: phase 1 and not holding sp1 (AmIAttachedToSprite1) -> fail; phases 2 / 3 standard. No draws.
export function planPlayWithCapturedSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.f3310 === b.mapFromUBall(0x14)) {
      gm.setupGoToStep(pt, 4);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetPickUpVariables0();
    b.f3CC8 = b.mapFromUBall(0x14);
    b.pickUpSprite4(pt.sp1, 0x5C, null, 0);
  } else if (s === 4) {
    b.playUAction4(pt.a28, 0, pt.sp1, pt.sp2, true);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && !b.amIAttachedToSprite1(pt.sp1)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanSharpenClawsOnSprite::Execute 0x00504990 (plan 0x4F, cats; sp1 the scratching sprite or the
// point sprite +0x4AF0 (a spot of area region 9); byte table 0x00504F88, dword table 0x00504F70, step
// fields 0..0xC; +0xA0..+0xAC sp1's rect, +0xBC the edge, +0x58 tries). Status 0: status 1, +0x58 = 0.
//  0.0 ResetLocomoteVariables0. sp1 the point sprite: (x, y) = its GetDrawPoint + (0, 0x32), a = 100,
//      b = -100. Else: +0xA0 = GetSpriteDrawRect1(sp1); sp1's Ledge (+0x3678) NULL -> fail; +0xBC =
//      TryToTargetAnEdge6(8, 0, .., ledge), 0 -> fail; r = GetSpriteDrawRect1(sp1); x = edge 6 ? r.L -
//      +0x3E08 : r.R + +0x3E08, y = r.B. +0x3D64 = a, +0x3D68 = b, +0x3D74 = crand(100) < 50, +0x3DDC
//      = sp1, LocomoteToPoint2(x, y).
//  1.0 sp1 the point sprite: rot = 0x80. Else: own +0x3B8C = sp1, +0x3B90 = 3 (-1 for NULL); the
//      climb point by GetBallPointAfterSimulation(MapFromUBall(4), MapFromUAction(0x4B), -1, rot,
//      (x, y), MapFromUBall(6)), y at least r.B - 0x14; +0x4AF0 there. Then ResetDockingVariables0,
//      +0x3CB8 = MapFromUBall(4), +0x3C88 = rot, BounceDockToSprite2(+0x4AF0, -1).
//  1.3 ++(+0x58) > 2 -> step 3, else step 1.
//  2.0 PlayUAction4(0x1A3, 1, sp1, sp2, 1).
//  3.0 sp1 not the point sprite -> own PushEvent(0x15, sp1, g_EmptySprite); reward + success.
// Tail: phase 1 and sp1 not the point sprite: sp1 not the case and in a container -> fail; sp1's rect
// left / right / top changed since 0.0 -> ResetStack(0, 5), step 0; phases 2 / 3 standard.
export function planSharpenClawsOnSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    let a, bb, x, y;
    if (sp1 === b.f4AF0) {
      a = 100;
      bb = -100;
      [x, y] = b.drawPoint(b.f4AF0);                       // vslot 0x34 GetDrawPoint
      y += 0x32;
    } else {
      let r = b.getSpriteDrawRect1(sp1);
      [pt.fA0, pt.fA4, pt.fA8, pt.fAC] = r;
      const ledge = b.ownLedgeOf(sp1);          // +0x3678 (goalledge)
      if (ledge === null) {
        gm.planFailure();
        return;
      }
      let e;
      [e, , a, bb] = b.tryToTargetAnEdge6(8, 0, ledge);
      pt.fBC = e;
      if (e === 0) {
        gm.planFailure();
        return;
      }
      r = b.getSpriteDrawRect1(sp1);
      x = e === 6 ? r[0] - b.f3E08 : b.f3E08 + r[2];
      y = r[3];
    }
    b.f3D64 = a;
    b.f3D68 = bb;
    b.f3D74 = crand(b.rng, 100) < 0x32 ? 1 : 0;
    b.f3DE8 = sp1;                                         // XTSmartPtr +0x3DDC
    b.locomoteToPoint2(x, y);
  } else if (s === 4) {
    let rot;
    if (sp1 === b.f4AF0) {
      rot = 0x80;
    } else {
      b.f3B8C = sp1;                                       // XTSmartPtr +0x3B80
      b.f3B90 = sp1 !== null ? 3 : -1;
      const lx = b.getSpriteLocation1(sp1)[0];
      const r = b.getSpriteDrawRect1(sp1);
      const e = pt.fBC;
      let x;
      if (b.getAdjValueOf(sp1, 2) === 0x17) x = lx + (e === 6 ? -10 : 10);
      else x = e === 6 ? r[0] : r[2];
      const y = r[1] + 0x14;
      rot = e === 6 ? -0x40 : 0x40;
      const ball6 = b.mapFromUBall(6);
      const ua = b.mapFromUAction(0x4B);
      let [px, py] = b.getBallPointAfterSimulation(b.mapFromUBall(4), ua, -1, rot, [x, y], ball6);
      const d = r[3] - py - 0x14;
      if (d > 0) py += d;
      b.f4AF0.place(px, py);
    }
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(4);
    b.f3C88 = rot;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 7) {
    pt.f58 += 1;
    gm.setupGoToStep(pt, pt.f58 > 2 ? 0xC : 4);
    return;
  } else if (s === 8) {
    b.playUAction4(0x1A3, 1, sp1, pt.sp2, true);
  } else if (s === 0xC) {
    if (sp1 !== b.f4AF0) b.pushEvent(0x15, sp1, EMPTY);
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && pt.sp1 !== b.f4AF0) {
    const sp = pt.sp1;
    if (sp !== b.gCasePtr() && b.isSpriteInContainer1(sp)) {
      gm.planFailure();
      return;
    }
    const r = b.getSpriteDrawRect1(sp);
    if (!(r[0] === pt.fA0 && r[2] === pt.fA8 && r[1] === pt.fA4)) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0);
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanChaseSprite::Execute 0x004F41D0 (plan 0xF; sp1 the pet chased, a28 = IsThisAPet(goal sp1); dword
// table 0x004F4444, steps 0..0xC). Status 0: status 1; sp1 a pet and a28 == 1 -> step 0, else step 1
// (both return).
//  0.0 sp1->PushEvent(0x22, g_EmptySprite, this pet), LookAtSprite1(sp1), PlayUAction4(0x1CF, 0, sp1,
//      sp2, 1). 0.1 sp1's active goal is 0x52 RunAwayFromSprite -> ResetStack(1, 5), step 1
//      (return). 0.2 step ticks/14 > 5 -> fail, else step 0 (return).
//  1.0 ResetLocomoteVariables0, +0x3D6C = 0x20, +0x3D76 = 1, +0x3D78 = 1, +0x3D84 = 0x19,
//      LocomoteToSprite1(sp1), PushUAction(0x61).
//  2.0 PlayUAction4(0x1CF, 0, sp1, sp2, 1); plan unchanged -> LookAtSprite1(sp1). 2.1
//      GetDistanceToSprite1(sp1) < a28 (0 / 1: never) -> fail.
//  3.0 reward + success.
// Tail: phase 1: sp1 in a container -> fail; phases 2 / 3 standard. No draws.
export function planChaseSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.isThisAPet(sp1) && pt.a28 === 1) gm.setupGoToStep(pt, 0);
    else gm.setupGoToStep(pt, 4);
    return;
  }
  const s = pt.step;
  if (s === 0) {
    b.pushEventTo(sp1, 0x22, EMPTY, b.sprite);
    b.lookAtSprite1(sp1);
    b.playUAction4(0x1CF, 0, sp1, pt.sp2, true);
  } else if (s === 1) {
    const tok = activeTokenOf(b, sp1);
    if (tok !== null && tok.goal === GOAL_RUN_AWAY_FROM_SPRITE) {
      b.resetStack(1, 5);
      gm.setupGoToStep(pt, 4);
      return;
    }
  } else if (s === 2) {
    if (pt.stepTicks14 > 5) gm.planFailure();
    else gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D76 = 1;
    b.f3D78 = 1;
    b.f3D84 = 0x19;
    b.locomoteToSprite1(pt.p1);
    b.pushUAction(0x61);
  } else if (s === 8) {
    b.playUAction4(0x1CF, 0, sp1, pt.sp2, true);
    if (before !== pt.plan) return;
    b.lookAtSprite1(sp1);
  } else if (s === 9) {
    if (b.getDistanceToSprite1(sp1) < pt.a28) {
      gm.planFailure();
      return;
    }
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && b.isSpriteInContainer1(pt.sp1)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// PlanSniffSprite::Execute 0x00506720 (plan 0x56, dogs; sp1 the toy or g_EmptySprite (then the point
// sprite +0x4AF0 is walked to in step 2); byte table 0x005069A0, dword table 0x00506984, steps
// 0..0xC). Status 0: status 1.
//  0.0 sp1 g_EmptySprite -> fail; ResetLocomoteVariables0, +0x3D60 = 0x32, +0x3D6C = 0x20, +0x3D88 =
//      5, +0x3D75 = 0, +0x3D70 = 2, LocomoteToSprite1(sp1).
//  1.0 PlayUAction4(0x1A2, 0, sp1, sp2, 1). 1.2 crand(100) < 80 -> step 3.
//  2.0 goto 0, ResetLocomoteVariables0, +0x3D88 = 4, +0x3D75 = 0, +0x3D7C = -1 (the walk never
//      arrives: speed <= -1 is asked for at 0x004C31AB), +0x3D78 = 1, LookForward, LocomoteToSprite1(sp1,
//      or +0x4AF0 for g_EmptySprite). 2.2 plan ticks/14 < 15 -> step 2; crand(100) < 20 -> step 2; else
//      on: the timer is asked only after an arrival, so the dog walks round the toy until another goal
//      takes slot 0 [ORIG-BUG OB-320]
//  3.0 reward + success.
// Tail: phase 1 and sp1 not g_EmptySprite: sp1 in a container, or held by someone else
// (GetSpriteHoldingSprite1) -> fail; phases 2 / 3 standard.
export function planSniffSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  const sp1 = pt.sp1;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    if (sp1 === EMPTY) {
      gm.planFailure();
      return;
    }
    b.resetLocomoteVariables0();
    b.f3D60 = 0x32;
    b.f3D6C = 0x20;
    b.f3D88 = 5;
    b.f3D75 = 0;
    b.f3D70 = 2;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    b.playUAction4(0x1A2, 0, sp1, pt.sp2, true);
  } else if (s === 6) {
    if (crand(b.rng, 100) < 0x50) {
      gm.setupGoToStep(pt, 0xC);
      return;
    }
  } else if (s === 8) {
    pt.goto = 0;
    b.resetLocomoteVariables0();
    b.f3D88 = 4;
    b.f3D75 = 0;
    b.f3D7C = -1;
    b.f3D78 = 1;
    b.lookForward();
    b.locomoteToSprite1(pt.p1 === EMPTY ? b.f4AF0 : pt.p1);
  } else if (s === 0xA) {
    if (pt.ticks14 < 0xF || crand(b.rng, 100) < 0x14) {
      gm.setupGoToStep(pt, 8);
      return;
    }
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && pt.sp1 !== EMPTY) {
    const h = b.getSpriteHoldingSprite1(pt.sp1) ?? null;
    if (b.isSpriteInContainer1(pt.sp1)) {
      gm.planFailure();
      return;
    }
    if (h !== null && h !== b.sprite) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

export const PLANS = { [PLAN_AFFECTION_TO_CURSOR]: planAffectionToCursor, [PLAN_MARK_TERRITORY]: planMarkTerritory,
  [PLAN_SNAG_HANG_FROM_SPRITE]: planSnagHangFromSprite, [PLAN_WANT_ATTENTION]: planWantAttention,
  [PLAN_STALK_ATTACK_SPRITE]: planStalkAttackSprite, [PLAN_PLAY_FETCH]: planPlayFetch,
  [PLAN_SWAT_SPRITE]: planSwatSprite, [PLAN_FOLLOW_SPRITE]: planFollowSprite,
  [PLAN_PICK_UP_SPRITE]: planPickUpSprite, [PLAN_BRING_SPRITE_TO_SPRITE]: planBringSpriteToSprite,
  [PLAN_PUSH_WITH_NOSE]: planPushWithNose, [PLAN_CHEW_ON_SPRITE]: planChewOnSprite,
  [PLAN_CAPTURE_SPRITE]: planCaptureSprite, [PLAN_PLAY_WITH_CAPTURED_SPRITE]: planPlayWithCapturedSprite,
  [PLAN_SHARPEN_CLAWS_ON_SPRITE]: planSharpenClawsOnSprite, [PLAN_CHASE_SPRITE]: planChaseSprite,
  [PLAN_SNIFF_SPRITE]: planSniffSprite };

// ------------------------------------------------------------------------------------------------
// Goals

// The usual tail: status 3 or 4 -> 5
export function status34Done(g) {
  if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalAffectionToCursor::Execute 0x004D4910: status 0: +0x138 = 1; a draw against
// MapTraitToRange(0, 0, 25), then (if under) one against MapTraitToRange(1, 0, 25): both under ->
// plan 0x54 SnagHangFromSprite with plan and goal sp1 = the cursor, a28 = a2c = 0. Otherwise a dog
// draws against MapTraitToRange(9, 0, 50) -> plan 0x6C WantAttention; else plan 2
// AffectionToCursor. Status 3 / 4 -> 5.
export function goalAffectionToCursorExecute(b, g) {
  g.f139 = 1;
  if (g.status !== 0) { status34Done(g); return; }
  g.f138 = 1;
  let t = b.mapTraitToRange(0, 0, 0x19);
  if (crand(b.rng, 100) < t) {
    t = b.mapTraitToRange(1, 0, 0x19);
    if (crand(b.rng, 100) < t) {
      const pt = g.pt;
      pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      pt.a28 = 0;
      pt.a2c = 0;
      pt.sp1 = b.cursorSprite;
      g.sp1 = b.cursorSprite;
      return;
    }
  }
  if (b.getAdjValue(1) === 1) {
    t = b.mapTraitToRange(9, 0, 0x32);
    if (crand(b.rng, 100) < t) {
      g.pt.plan = PLAN_WANT_ATTENTION;
      return;
    }
  }
  g.pt.plan = PLAN_AFFECTION_TO_CURSOR;
}

// GoalGroom::Execute 0x004DD470: status 0: DetachSprites(-1, 0x29A), +0x138 = 1, plan 0x36
// Metascript with UAction 0x194, a2c = 0 (not social), a30 = 0. Status 3 / 4 -> 5.
export function goalGroomExecute(b, g) {
  g.f139 = 1;
  if (g.status !== 0) { status34Done(g); return; }
  b.detachSprites(-1, 0x29A);
  g.f138 = 1;
  g.pt.plan = PLAN_METASCRIPT;
  g.pt.a28 = 0x194;
  g.pt.a2c = 0;
  g.pt.a30 = 0;
}

// GoalMarkTerritory::Execute 0x004E0E10: status 0: plan 0x34 (+0x138 is not set). Status 3 / 4 -> 5.
export function goalMarkTerritoryExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) { g.pt.plan = PLAN_MARK_TERRITORY; return; }
  status34Done(g);
}

// GoalStalkAttackSprite::Execute 0x004EB850: status 0: plan 0x5D (no +0x138). Status 3 / 4 -> 5.
// No draws.
export function goalStalkAttackSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) { g.pt.plan = PLAN_STALK_ATTACK_SPRITE; return; }
  status34Done(g);
}

// GoalPlayFetch::Execute 0x004E37E0: +0x139 = 1. Status 0: sp1 in a strong container (vslot 0x360)
// -> status 5; +0x3C = 0 when sp1 is in a container (vslot 0x35C), else 1; 0 -> plan 0x61
// SwatSprite (knock it out first), 1 -> plan 0x42 PlayFetch. Status 3: +0x3C >= 1 -> 5; else (the
// swat is done) the active goal's status = 0 and UpdateGoals (vslot 0x14): the goal starts again.
// Status 4 -> 5. No draws.
export function goalPlayFetchExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    g.f3C = b.isSpriteInContainer1(g.sp1) ? 0 : 1;
    if (g.f3C === 0) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 1) g.pt.plan = PLAN_PLAY_FETCH;
    return;
  }
  if (g.status === 3) {
    if (g.f3C >= 1) { g.status = 5; return; }
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
    return;
  }
  if (g.status === 4) g.status = 5;
}

// GoalFollowSprite::Execute 0x004DB5E0: +0x139 = 1. Status 0: plan 0x1E; goal sp2 not
// g_EmptySprite -> plan sp1 = goal sp1 = goal sp2; plan a28 / a2c / a30 = the goal's (no +0x138).
// Status 3 / 4 -> 5. No draws.
export function goalFollowSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.plan = PLAN_FOLLOW_SPRITE;
    if (g.sp2 !== EMPTY) {
      g.pt.sp1 = g.p2;
      g.sp1 = g.sp2;
    }
    g.pt.a28 = g.a28;
    g.pt.a2c = g.a2c;
    g.pt.a30 = g.a30;
    return;
  }
  status34Done(g);
}

// GoalGiveGiftSolo::Execute 0x004DBE30 (sp1 the gift, sp2 who gets it; mode +0x3C, dword table
// 0x004DC068): +0x139 = 1. Status 0: sp1 in a strong container -> 5; mode 3 is kept, else 0 (sp1 in a
// container) / 2 (already held: +0x330C == sp1) / 1. 0 -> plan 0x61 SwatSprite; 1 -> plan 0x54
// SnagHangFromSprite when CanISnagHang and sp1 held by the cursor and g_ShlGlobals+0x30, else plan
// 0x41 PickUpSprite, a28 = a2c = 0; 2 -> plan 6 BringSpriteToSprite, a28 = goal a28; 3 -> sp1 in a
// strong container -> 5, else plan 0x46 PushWithNose, plan sp1 / sp2 = the goal's, plan +0x58 = 0.
// Status 3: mode < 2 -> the active goal's status = 0 + UpdateGoals (vslot 0x14); mode 2 ->
// crand(100) < 50 -> mode 3 and restart, else 5; mode 3 -> 5. 4 -> 5.
export function goalGiveGiftSoloExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (g.f3C !== 3) {
      if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
      else g.f3C = b.vmSprite330C() === g.sp1 ? 2 : 1;
    }
    const m = g.f3C;
    if (m === 0) {
      g.pt.plan = PLAN_SWAT_SPRITE;
    } else if (m === 1) {
      if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(g.sp1) && b.vm.env.shl30) g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      else g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else if (m === 2) {
      g.pt.plan = PLAN_BRING_SPRITE_TO_SPRITE;
      g.pt.a28 = g.a28;
    } else if (m === 3) {
      if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
      g.pt.plan = PLAN_PUSH_WITH_NOSE;
      g.pt.sp1 = g.p1;
      g.pt.sp2 = g.p2;
      g.pt.f58 = 0;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C < 2) {
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
      return;
    }
    if (g.f3C === 2 && crand(b.rng, 100) < 0x32) {
      g.f3C = 3;
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
      return;
    }
    g.status = 5;
    return;
  }
  if (g.status === 4) g.status = 5;
}

// The active goal's status = 0 (GoalManager vslot 0xC) + UpdateGoals (vslot 0x14)
function goalRestart(b) {
  b.gm.activeGoalToken().status = 0;
  b.gm.updateGoals();
}

// The status-4 tail of ChewOnSprite / PlayWithSprite / ChaseSprite: sp1 in a container (vslot 0x35C)
// or above the horizon (vslot 0x368) -> 5; ++(+0x134) > 3 -> 5; else true (the caller restarts the
// goal)
function goalStatus4Retry(b, g) {
  if (b.isSpriteInContainer1(g.sp1) || b.isSpriteAboveHorizon1(g.sp1)) {
    g.status = 5;
    return false;
  }
  g.f134 += 1;
  if (g.f134 > 3) {
    g.status = 5;
    return false;
  }
  return true;
}

// GoalChewOnSprite::Execute 0x004D85A0 (sp1 the toy; mode +0x3C): +0x139 = 1. Status 0: sp1 in a
// strong container -> 5; mode = 0 (sp1 in a container) / 2 (held: +0x330C == sp1) / 1; 0 -> plan 0x61
// SwatSprite; 1 -> plan 0x54 SnagHangFromSprite when CanISnagHang (true) and sp1 held by the cursor
// and g_ShlGlobals+0x30, else plan 0x41 PickUpSprite, a28 = a2c = 0; 2 -> plan 0x10 ChewOnSprite.
// Status 3: mode < 2 -> restart (status 0 + UpdateGoals: picked up -> chew); else DetachSprites(10,
// 0x29A) (drops it: one angle draw) and 5. Status 4: sp1 in a container or above the horizon -> 5;
// ++(+0x134) > 3 -> 5; else restart.
export function goalChewOnSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else g.f3C = b.vmSprite330C() === g.sp1 ? 2 : 1;
    const m = g.f3C;
    if (m === 0) {
      g.pt.plan = PLAN_SWAT_SPRITE;
    } else if (m === 1) {
      if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(g.sp1) && b.vm.env.shl30) g.pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      else g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else if (m === 2) {
      g.pt.plan = PLAN_CHEW_ON_SPRITE;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C < 2) { goalRestart(b); return; }
    b.detachSprites(10, 0x29A);
    g.status = 5;
    return;
  }
  if (g.status === 4) {
    if (goalStatus4Retry(b, g)) goalRestart(b);
  }
}

// GoalPlayWithSprite::Execute 0x004E4010 (sp1 the toy; mode +0x3C, dword table 0x004E445C): +0x139 =
// 1. Status 0: sp1 in a strong container and not rooted (vslot 0x264) -> 5; mode = 0 (in a container
// or rooted) / held (+0x330C == sp1): 2 + (crand(100) >= 50) / 1.
//  0 -> plan 0x61 SwatSprite.
//  1 -> (sp1 adj 8 read, adj 2 read, its ledge +0x367C) adj 8 == 100 or no g_ShlGlobals+0x30 -> 0x61;
//       adj 2 == 0xC and crand(100) < 90 -> 0x61; CanISnagHang (true) and sp1 held by the cursor: a
//       cat: crand(100) >= 75 ? 0x54 SnagHang : 0x61; a dog 0x54. Else a cat: crand(100) >= 75 ? 0x5D
//       StalkAttackSprite : 0x61; a dog: crand(100) >= 25 and CanIPounce (true) -> 9 CaptureSprite,
//       else 9 when sp1 is on a ledge, else 0x61.
//  2 -> plan 0x43 PlayWithCapturedSprite, a28: a cat: plan sp1 not a mouse (vslot 0x274) and its adj
//       0x24 < 50 -> PickFrom4(0x9A, 0x9C, 0x9D, 0x9E); else crand(100) >= 75 ? 0x9E : 0x99; a dog:
//       crand(100) >= 50 ? 0x9B : 0x9A (another species: >= 20 ? 0x9F : 0x9A).
//  3 -> plan 6 BringSpriteToSprite, plan sp2 = goal sp2 = the cursor.
// Status 3: mode 0, plan 0x61 or mode 1 -> restart; else DetachSprites(10, 0x29A) and 5 (the `mode ==
// 1: crand(100) < 25` test after it is dead code). Status 4: as ChewOnSprite's.
export function goalPlayWithSpriteExecute(b, g) {
  const rng = b.rng;
  g.f139 = 1;
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1) && !rooted(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1) || rooted(g.sp1)) g.f3C = 0;
    else if (b.vmSprite330C() === g.sp1) g.f3C = 2 + (crand(rng, 100) >= 0x32 ? 1 : 0);
    else g.f3C = 1;
    const m = g.f3C;
    const pt = g.pt;
    if (m === 0) {
      pt.plan = PLAN_SWAT_SPRITE;
    } else if (m === 1) {
      const heavy = b.getAdjValueOf(g.sp1, 8) === 0x64;
      const adj2 = b.getAdjValueOf(g.sp1, 2) === 0xC;
      const onLedge = b.ledgeOf(g.sp1) !== null;                // +0x367C (goalledge)
      if (heavy || !b.vm.env.shl30) {
        pt.plan = PLAN_SWAT_SPRITE;
      } else if (adj2 && crand(rng, 100) < 0x5A) {
        pt.plan = PLAN_SWAT_SPRITE;
      } else if (b.canISnagHang() && b.isSpriteBeingHeldByCursor1(g.sp1)) {
        if (b.getAdjValue(1) === 0) pt.plan = crand(rng, 100) >= 0x4B ? PLAN_SNAG_HANG_FROM_SPRITE : PLAN_SWAT_SPRITE;
        else pt.plan = PLAN_SNAG_HANG_FROM_SPRITE;
      } else if (b.getAdjValue(1) === 0) {
        pt.plan = crand(rng, 100) >= 0x4B ? PLAN_STALK_ATTACK_SPRITE : PLAN_SWAT_SPRITE;
      } else if (crand(rng, 100) >= 0x19 && b.canIPounce()) {
        pt.plan = PLAN_CAPTURE_SPRITE;
      } else {
        pt.plan = onLedge ? PLAN_CAPTURE_SPRITE : PLAN_SWAT_SPRITE;
      }
    } else if (m === 2) {
      pt.plan = PLAN_PLAY_WITH_CAPTURED_SPRITE;
      const sp = pt.sp1;                                       // +0x54: the plan's sp1
      if (b.getAdjValue(1) === 0) {
        if (!b.isThisAMouse(sp) && b.getAdjValueOf(sp, 0x24) < 0x32) pt.a28 = pickFrom4(b, 0x9A, 0x9C, 0x9D, 0x9E);
        else pt.a28 = crand(rng, 100) >= 0x4B ? 0x9E : 0x99;
      } else if (b.getAdjValue(1) === 1) {
        pt.a28 = crand(rng, 100) >= 0x32 ? 0x9B : 0x9A;
      } else {
        pt.a28 = crand(rng, 100) >= 0x14 ? 0x9F : 0x9A;
      }
    } else if (m === 3) {
      pt.plan = PLAN_BRING_SPRITE_TO_SPRITE;
      pt.sp2 = b.cursorSprite;
      g.sp2 = b.cursorSprite;
    }
    return;
  }
  if (g.status === 3) {
    if (g.f3C === 0 || g.pt.plan === PLAN_SWAT_SPRITE || g.f3C < 2) { goalRestart(b); return; }
    b.detachSprites(10, 0x29A);
    g.status = 5;
    return;
  }
  if (g.status === 4) {
    if (goalStatus4Retry(b, g)) goalRestart(b);
  }
}

// GoalSharpenClawsOnSprite::Execute 0x004E8020: +0x139 = 1; status 0: +0x138 = 1, plan 0x4F; status 3
// / 4 -> 5. No draws.
export function goalSharpenClawsOnSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_SHARPEN_CLAWS_ON_SPRITE;
    return;
  }
  status34Done(g);
}

// GoalChaseSprite::Execute 0x004D7EB0: +0x139 = 1. Status 0: plan 0xF; goal sp2 not g_EmptySprite ->
// plan sp1 = goal sp1 = goal sp2; plan a28 = IsThisAPet(goal sp1) (0 / 1). Status 3 -> 5. Status 4:
// sp1 in a container or above the horizon -> 5; ++(+0x134) > 3 -> 5; else the active goal's status =
// 0, +0x3C = 0, UpdateGoals. No draws.
export function goalChaseSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.plan = PLAN_CHASE_SPRITE;
    if (g.sp2 !== EMPTY) {
      g.pt.sp1 = g.p2;
      g.sp1 = g.sp2;
    }
    g.pt.a28 = b.isThisAPet(g.sp1) ? 1 : 0;
    return;
  }
  if (g.status === 3) { g.status = 5; return; }
  if (g.status === 4) {
    if (goalStatus4Retry(b, g)) {
      b.gm.activeGoalToken().status = 0;
      g.f3C = 0;
      b.gm.updateGoals();
    }
  }
}

// GoalSniffSprite::Execute 0x004EA1A0: +0x139 = 1; status 0: plan 0x56 (no +0x138); status 3 / 4 ->
// 5. No draws.
export function goalSniffSpriteExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.plan = PLAN_SNIFF_SPRITE;
    return;
  }
  status34Done(g);
}

export const GOAL_EXECUTES = { [GOAL_AFFECTION_TO_CURSOR]: goalAffectionToCursorExecute,
  [GOAL_GROOM]: goalGroomExecute, [GOAL_MARK_TERRITORY]: goalMarkTerritoryExecute,
  [GOAL_STALK_ATTACK_SPRITE]: goalStalkAttackSpriteExecute, [GOAL_PLAY_FETCH]: goalPlayFetchExecute,
  [GOAL_FOLLOW_SPRITE]: goalFollowSpriteExecute, [GOAL_GIVE_GIFT_SOLO]: goalGiveGiftSoloExecute,
  [GOAL_CHEW_ON_SPRITE]: goalChewOnSpriteExecute, [GOAL_PLAY_WITH_SPRITE]: goalPlayWithSpriteExecute,
  [GOAL_SHARPEN_CLAWS_ON_SPRITE]: goalSharpenClawsOnSpriteExecute, [GOAL_CHASE_SPRITE]: goalChaseSpriteExecute,
  [GOAL_SNIFF_SPRITE]: goalSniffSpriteExecute };

// ------------------------------------------------------------------------------------------------
// merge_into(petbrain): the mixin fills what Brain lacks, the OVERRIDES replace
// Brain's stand-ins; the registries are merged. Call before any Brain is started (Brain.start
// builds the registry from them); then b.initGoalExec().
export function installGoalExec(cls, registries = {}) {
  const proto = cls.prototype;
  const src = GoalExecMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}

// ------------------------------------------------------------------------------------------------
// The self-test's goal setups,
// for test harnesses: name -> [goal, sp1, sp2, lnz, traits whose MapTraitToRange is forced to 100]
export const CALICO = 'Catz/Calico/LNZ/CA.lnz';
export const BULLDOG = 'Dogz/Bulldog/LNZ/BD.lnz';
export const SELFTEST_GOALS = {
  'groom': [GOAL_GROOM, null, null, CALICO, []],
  'markterritory': [GOAL_MARK_TERRITORY, null, null, CALICO, []],
  'affection': [GOAL_AFFECTION_TO_CURSOR, null, CURSOR, CALICO, []],
  'affection-snag': [GOAL_AFFECTION_TO_CURSOR, null, CURSOR, CALICO, [0, 1]],
  'affection-dog': [GOAL_AFFECTION_TO_CURSOR, null, CURSOR, BULLDOG, [9]],
  'stalk': [GOAL_STALK_ATTACK_SPRITE, 'toy:Blue Dog Brush@600,560', null, CALICO, []],
  'stalk-far': [GOAL_STALK_ATTACK_SPRITE, 'toy:Blue Dog Brush@1000,375', null, CALICO, []],
  'stalk-held': [GOAL_STALK_ATTACK_SPRITE, 'toy:Blue Dog Brush@600,560', null, CALICO, []],
  'stalk-clock': [GOAL_STALK_ATTACK_SPRITE, 'toy:Cuckoo Clock', null, CALICO, []],
  'fetch': [GOAL_PLAY_FETCH, 'toy:Blue Dog Brush@600,560', CURSOR, CALICO, []],
  'fetch-dog': [GOAL_PLAY_FETCH, 'toy:Blue Dog Brush@600,560', CURSOR, BULLDOG, []],
  'fetch-swat': [GOAL_PLAY_FETCH, 'hosted:Coal Bag', CURSOR, CALICO, []],
  'fetch-swat-dog': [GOAL_PLAY_FETCH, 'hosted:Coal Bag', CURSOR, BULLDOG, []],
  // FollowSprite as its Filter makes it for a lone pet: sp2 empty, a = +0x3E08, b = 0x1B / 1
  'follow': [GOAL_FOLLOW_SPRITE, 'toy:Blue Dog Brush@700,560', null, CALICO, [], (b) => [b.f3E08, 0x1B, 0]],
  'follow-cursor': [GOAL_FOLLOW_SPRITE, CURSOR, null, BULLDOG, [], (b) => [b.f3E08, 1, 0]],
  // GiveGiftSolo as its Filter makes it for a lone pet: the gift, the cursor (a = b = c = -1)
  'gift': [GOAL_GIVE_GIFT_SOLO, 'toy:Blue Dog Brush@600,560', CURSOR, CALICO, []],
  'gift-dog': [GOAL_GIVE_GIFT_SOLO, 'toy:Blue Dog Brush@600,560', CURSOR, BULLDOG, []],
  'gift-held': [GOAL_GIVE_GIFT_SOLO, 'toy:Blue Dog Brush@600,560', CURSOR, CALICO, []],
  'gift-swat': [GOAL_GIVE_GIFT_SOLO, 'hosted:Coal Bag', CURSOR, CALICO, []],
  // ChewOnSprite as its Filter makes it: the toy, sp2 empty
  'chew': [GOAL_CHEW_ON_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, []],
  'chew-held': [GOAL_CHEW_ON_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, []],
  'chew-dog': [GOAL_CHEW_ON_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, BULLDOG, []],
  // PlayWithSprite: the toy, sp2 empty
  'play': [GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, []],
  'play-held': [GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, CALICO, []],
  'play-dog': [GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, BULLDOG, []],
  'play-dog-held': [GOAL_PLAY_WITH_SPRITE, 'toy:Blue Dog Brush@600,560', EMPTY, BULLDOG, []],
  // SharpenClawsOnSprite: the point sprite +0x4AF0 on a spot (as on area region 9; no toy has a Ledge
  // in the port), right above the pet (see SELFTEST_SETUP)
  'sharpen-here': [GOAL_SHARPEN_CLAWS_ON_SPRITE, 'point:515,548', EMPTY, CALICO, []],
  // ChaseSprite: a toy (not a pet: plan step 1, the run after it)
  'chase': [GOAL_CHASE_SPRITE, 'toy:Blue Dog Brush@700,560', EMPTY, BULLDOG, []],
  // ChaseSprite as its Filter makes it: sp1 empty, sp2 another pet (a calico without a brain)
  'chase-pet': [GOAL_CHASE_SPRITE, EMPTY, 'pet:1', BULLDOG, []],
  // SniffSprite (dogs): the toy
  'sniff': [GOAL_SNIFF_SPRITE, 'toy:Blue Dog Brush@650,560', EMPTY, BULLDOG, []],
};
// test-only scene additions made before the warm-up ticks: (run). The toys they make must be loaded
// first (SceneRun.loadToy; SELFTEST_PREP_TOYS lists them).
export const SELFTEST_PREP = {
  // a Coal Bag (Snow_Scene's container toy) in front of the pet: its coal is in a container
  'fetch-swat': (run) => run.makeToy('Coal Bag', [440, 610]),
  'fetch-swat-dog': (run) => run.makeToy('Coal Bag', [440, 610]),
  'gift-swat': (run) => run.makeToy('Coal Bag', [440, 610]),
};
// test-only scene additions made after the pet: here as data,
// since a JS pet needs its PetDrawer / BDT / script loaded first: { lnz, at } of a second pet added
// with no brain (run.addPet(pd, getBdt, scp, [], at, null))
export const SELFTEST_PREP_AFTER = {
  // a second pet (no brain: it plays nothing) for the chase
  'chase-pet': { lnz: CALICO, at: [760, 600] },
};
export const SELFTEST_PREP_TOYS = { 'fetch-swat': ['Coal Bag'], 'fetch-swat-dog': ['Coal Bag'], 'gift-swat': ['Coal Bag'] };
// variants that end before the goal leaves slot 0: (brain, goal token) -> done
export const SELFTEST_STOP = {
  // the container branch is over once GoalPlayFetch restarts as a fetch (plan 0x42); the fetch
  // itself is the 'fetch' variants' (a pounce from the floor loops in the port: see the notes)
  'fetch-swat': (b, g) => g.pt.plan === PLAN_PLAY_FETCH,
  'fetch-swat-dog': (b, g) => g.pt.plan === PLAN_PLAY_FETCH,
};
// test-only setups run (untraced) before the goal is added: (brain, sp1, sp2)
const setupFetch = (b, toy) => b.attachSprite(toy, b.mapFromUBall(3), 0, -1, 0, 1, 0);
const holdInMouth = (b, sp1) => b.attachSprite(sp1, b.mapFromUBall(3), 0, -1, 0, 1, 0);
// PORT (test only): turn the pet (+0x31F8) so that its heading +0x32DC is `heading`
function setupFace(b, heading) {
  b.vm.nbs.rot = normAngle(b.vm.nbs.rot + heading - b.getSpriteRotation1(b.sprite));
  b.vm.nbs.heading = heading;
  b.f31F8 = b.vm.nbs.rot;
}
export const SELFTEST_SETUP = {
  'stalk-held': (b, sp1, sp2) => b.attachSprite(sp1, b.mapFromUBall(3), 0, -1, 0, 1, 0),
  'fetch': (b, sp1, sp2) => setupFetch(b, sp1),
  'fetch-dog': (b, sp1, sp2) => setupFetch(b, sp1),
  // the gift is already in the mouth: mode 2, plan 6 BringSpriteToSprite
  'gift-held': (b, sp1, sp2) => b.attachSprite(sp1, b.mapFromUBall(3), 0, -1, 0, 1, 0),
  // the toy is in the mouth (+0x330C): mode 2, plan 0x10 / 0x43 / 6 straight away
  'chew-held': (b, sp1, sp2) => holdInMouth(b, sp1),
  'play-held': (b, sp1, sp2) => holdInMouth(b, sp1),
  'play-dog-held': (b, sp1, sp2) => holdInMouth(b, sp1),
  // PORT (test only): the cat already faces away from the viewer, under the spot, so that the walk
  // of PlanSharpenClawsOnSprite 0.0 (arrival heading window 100..-100) is over at once
  'sharpen-here': (b, sp1, sp2) => setupFace(b, 0x70),
};
export const DEFAULT_SEEDS = { 'stalk': [1, 6], 'stalk-far': [22], 'fetch-dog': [1, 13], 'fetch-swat': [2, 8],
  'fetch-swat-dog': [9], 'gift-dog': [4], 'gift-held': [2, 3], 'gift-swat': [2],
  'play': [4, 8], 'play-held': [1, 3], 'play-dog': [1, 2], 'play-dog-held': [3, 4] };

// 'toy:<name>' -> that toy of the scene (GetAllToys order); 'toy:<name>@x,y' also moves it there
// (PORT, test only: the toy is put in front of the cat, on the floor, its toyphys vars reset);
// anything else as it is
export function selftestSprite(b, sp) {
  if (typeof sp === 'string' && sp.startsWith('pet:')) return b.pet.run.props[sp];   // another pet of the run
  if (typeof sp === 'string' && sp.startsWith('point:')) {                          // the point sprite +0x4AF0 at x,y
    const [x, y] = sp.slice(6).split(',').map((v) => parseInt(v, 10));
    b.f4AF0.place(x, y);
    return b.f4AF0;
  }
  if (typeof sp === 'string' && sp.startsWith('hosted:')) {
    for (const t of b.getAllToys(null)) {
      if (isDict(t) && t.toy === sp.slice(7) && (t.vars ?? {}).hosted?.length) return t.vars.hosted[0];
    }
    throw new Error(`no ${sp}`);
  }
  if (typeof sp === 'string' && sp.startsWith('toy:')) {
    const rest = sp.slice(4);
    const at = rest.indexOf('@');
    const name = at < 0 ? rest : rest.slice(0, at);
    for (const t of b.getAllToys(null)) {
      if (isDict(t) && t.toy === name) {
        if (at >= 0) {
          const [x, y] = rest.slice(at + 1).split(',').map((v) => parseInt(v, 10));
          const r = t.rect;
          const dx = x - cdiv(r[0] + r[2], 2);
          const dy = y - cdiv(r[1] + r[3], 2);
          t.rect = [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
          const v = t.vars ?? {};
          if ('s3C08' in v) {                          // toyphys: on the floor, off its ledge
            v.s3C08 = [...t.rect];
            v.s367C = null;
            v.s3680 = [0, 0, 0, 0];
            v.s3C18 = 1;                               // resting on the floor
            v.s3BD8 = 0.0;
            v.s3BF8 = 0.0;
            v.s3C00 = 0.0;
          }
        }
        return t;
      }
    }
    throw new Error(`no ${sp}`);
  }
  return sp;
}
