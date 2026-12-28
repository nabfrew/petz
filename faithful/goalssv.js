// The goals of the areas inside Petz 4.exe: goals 0x11 GoalClimbWall 0x004D8CA0 (Area_Playpen), 0x5F GoalSSBringProp 0x004EAF80, 0x60 GoalSSIdle 0x004EB150
//   plans 0x12 PlanClimbWall 0x004F4EA0, 0x5B PlanSSBringProp 0x005077B0, 0x5C PlanSSIdle 0x00507D20
import { cRem, rand2, EMPTY_SPRITE } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed } from './goalexec.js';
import { cdiv, pickFrom2, pickFrom3 } from './locomote.js';

export const GOAL_CLIMB_WALL = 0x11;
export const GOAL_SS_BRING_PROP = 0x5F;
export const GOAL_SS_IDLE = 0x60;
const PLAN_CLIMB_WALL = 0x12;
const PLAN_PICK_UP_SPRITE = 0x41;
const PLAN_SS_BRING_PROP = 0x5B;
const PLAN_SS_IDLE = 0x5C;
const ST_JUMP_ON_EDGE = 0x2B;                // StatePrepareForJump
const EV_PLAYED = 0x15;
const ADJ_CAN = 0x14, ADJ_BRUSH = 0x13;      // adj 2 of the Paint Can and the brush

// The active goal's status = 0 + UpdateGoals (goalexec.js goalRestart)
function goalRestart(b) {
  b.gm.activeGoalToken().status = 0;
  b.gm.updateGoals();
}

class SsvMixin {
  // PetSprite::PutUtilityAtClosestEdge 0x004C1A40 (vslot 0x514) -> EdgeName
  putUtilityAtClosestEdge() {
    let [x, y] = this.getSpriteLocation1(this.sprite);
    const [L, , R] = this.screen();
    let edge = 5;
    if (L < x && x < L + 2 * this.f3E08 && Math.abs(0x40 - this.getSpriteRotation1(this.sprite)) < 0x32) {
      edge = 1; x = L;
    } else if (R - 2 * this.f3E08 < x && x < R && Math.abs(-0x40 - this.getSpriteRotation1(this.sprite)) < 0x32) {
      edge = 2; x = R;
    }
    y = y - crand(this.rng, 100) - 0x96;
    this.f4AF0.place(x, y);
    return edge;
  }

  // PetSprite::JumpToClosestEdgeAndClimb0 0x0048EB00 (vslot 0x68C)
  jumpToClosestEdgeAndClimb0() {
    this.f495C = this.putUtilityAtClosestEdge();
    this.f4B98 = 1;
    this.resetStack(0, 5);
    this.newState(ST_JUMP_ON_EDGE);
  }

  // CharacterSprite::GetNewSSProp 0x00531490 (vslot 0x400) -> the toy, or null
  getNewSSProp() {
    const run = this.pet.run;
    const toyz = run.session.downloads.toyz;
    if (!toyz.length) return null;
    const e = toyz[crand(this.rng, toyz.length)];
    const t = run.dllNew(toyz.find((q) => q.module === e.module && !q.extra).name);   // (always the DLL's first class)
    // the 35 clothes only hosts wear have no "_Away" strip: the load throws, which ends the game [ORIG-BUG OB-571]
    if (e.module.startsWith('Clothes/') && t.away === null) throw new EngineError(e.name);
    run.initToy(t, true);
    t.vars.f39AC_200 = true;
    const beh = run.beh[t.id];
    const adj = (i) => beh.getAdj(t, i);
    if (adj(0) !== 6 || adj(2) === 9 || adj(8) === 100 || beh.constructor.DONT_BRING_TO_SCREEN_SAVER) {
      run.deleteAlpo(t);
      return null;
    }
    if (adj(2) === ADJ_CAN) beh.setColor(run, t, crand(this.rng, 14));
    if (adj(2) === ADJ_BRUSH) beh.setColor(run, t, crand(this.rng, 14));
    run.moveToArea(t);
    this.attachSprite(t, this.mapFromUBall(3));
    beh.setUsed(run, t, this.sprite);
    return t;
  }

  // CharacterSprite::ReturnSSProp 0x00531640 (vslot 0x404)
  returnSSProp() {
    const sp = this.f330C ?? null;
    if (sp === null || this.getAdjValueOf(sp, 4) === 100) return;
    this.detachSprites(-1, 0x29A);
    deleteSprite(this.pet.run, sp);
  }
}

// GetSpriteDrawRect1(self) and the playpen have nothing in common (0x00507A3A, 0x00507BE9)
function outsidePlaypen(p) {
  const [l, t, r, b] = p.getSpriteDrawRect1(p.sprite);
  const [L, T, R, B] = p.screen();
  return !(l < R && t < B && r > L && b > T);
}

// SetShouldIBeDeleted(1) (vslot 0x6C) on a pet, a mouse or a toy
export class EngineError extends Error {}            // ends the game (oberon.js step)

export function deleteSprite(run, sp) {
  if (sp.pet) {
    if (sp.pet.brain) sp.pet.brain.setShouldIBeDeleted();
    return;
  }
  const b = run.beh[sp.id];
  if (b && typeof b.setShouldIBeDeleted === 'function') b.setShouldIBeDeleted(run, sp);
}

// ------------------------------------------------------------------------------------------ goals
export function goalClimbWallExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.pt.a28 = g.a28;
    g.pt.plan = PLAN_CLIMB_WALL;
  } else if (g.status === 3) g.status = 5;
  else if (g.status === 4) {
    if (g.a28 === 0) {
      g.f134 += 1;
      if (g.f134 < 4) { goalRestart(b); return; }
    }
    g.status = 5;
  }
}

export function goalSSBringPropExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    if (g.a28 === 0) {
      const sp = b.myGet1AlpoByAdj(0, 0, 0, 0, 6, -1);
      g.pt.sp1 = sp;
      g.sp1 = sp;
      if (sp === null) { g.status = 5; return; }
      g.f3C = b.f330C === sp ? 1 : 0;
    } else g.f3C = 1;
    if (g.f3C === 0) {
      g.pt.a28 = 0;
      g.pt.a2c = 0;
      g.pt.plan = PLAN_PICK_UP_SPRITE;
    } else {
      g.pt.a28 = g.a28;
      g.pt.plan = PLAN_SS_BRING_PROP;
    }
  } else if (g.status === 3) {
    if (g.f3C === 0) goalRestart(b);
    else g.status = 5;
  } else if (g.status === 4) g.status = 5;
}

export function goalSSIdleExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) g.pt.plan = PLAN_SS_IDLE;
  else if (g.status === 3 || g.status === 4) g.status = 5;
}

// ------------------------------------------------------------------------------------------ plans
export function planClimbWall(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    [pt.f90, pt.f94, pt.f98, pt.f9C] = b.screen();
    if (pt.a28 === 1) { b.gm.setupGoToStep(pt, 4); return; }
    pt.fBC = pickFrom3(b, 2, 1, 5);
  }
  const s = pt.step;
  if (s === 0) {
    const [edge, p, lo, hi] = b.tryToTargetAnEdge6(pt.fBC, 1, null);
    pt.fBC = edge;
    if (edge === 0) { b.gm.planFailure(); return; }
    b.resetLocomoteVariables0();
    b.f3D64 = lo;
    b.f3D68 = hi;
    b.f3D74 = Number(crand(b.rng, 100) < 0x32);
    b.locomoteToPoint2(p[0], p[1]);
  } else if (s === 4) {
    if (pt.a28 === 1) b.jumpToClosestEdgeAndClimb0();
    else b.jumpToEdgeAndClimb2(pt.fBC, 0);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  if (before === pt.plan && cRem(pt.step, 4) === 1) {
    const q = b.screen();
    if (pt.f90 !== q[0] || pt.f94 !== q[1] || pt.f98 !== q[2] || pt.f9C !== q[3]) b.gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// 0x00507864: to a random point 1000 outside one of the edges
function walkOut(b) {
  b.resetLocomoteVariables0();
  b.f3D74 = Number(crand(b.rng, 100) < 0x19);
  const [L, T, R, B] = b.screen();
  let x, y;
  if (crand(b.rng, 100) < 0x32) {
    y = crand(b.rng, 100) < 0x32 ? T - 1000 : B + 1000;
    x = rand2(b, L, R);
  } else {
    x = crand(b.rng, 100) < 0x32 ? L - 1000 : R + 1000;
    y = rand2(b, T, B);
  }
  b.locomoteToPoint2(x, y);
}

export function planSSBringProp(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x24); return; }
  }
  const s = pt.step;
  if (s === 0 || s === 0x24) {
    const sp1 = pt.sp1 ?? null;
    if (s === 0x24 && (!b.amIAttachedToSprite1(sp1) || (sp1 !== null && b.getAdjValueOf(sp1, 4) === 100))) {
      gm.planFailure();
      return;
    }
    walkOut(b);
  } else if (s === 1) {
    if (outsidePlaypen(b)) {
      if (crand(b.rng, 100) < 0x1E) {
        b.shl.f368 = 0x14;
        b.enterBackyard();
        return;
      }
      pt.sp1 = b.getNewSSProp();
      if (pt.sp1 === null) { gm.planFailure(); return; }
      gm.setupGoToStep(pt, 4);
      return;
    }
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    const [L, T, R, B] = b.screen();
    let m = cdiv(B - T, 2) + T;
    const y = rand2(b, m - 100, m + 100);
    m = cdiv(R - L, 2) + L;
    const x = rand2(b, m - 100, m + 100);
    b.locomoteToPoint2(x, y);
  } else if (s === 8) {
    pt.goto = 0xC;
    b.dropSprite2(0x4E, null);
  } else if (s === 0xC) {
    b.pushEvent(EV_PLAYED, pt.sp1, EMPTY_SPRITE);
    rewardAndSucceed(b);
    return;
  } else if (s === 0x25) {
    if (outsidePlaypen(b)) { gm.setupGoToStep(pt, 0x28); return; }
  } else if (s === 0x26) {
    gm.setupGoToStep(pt, 0x24);
    return;
  } else if (s === 0x28) {
    b.returnSSProp();
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

export function planSSIdle(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D76 = 1;
    const [L, T, R, B] = b.screen();
    const y = rand2(b, -100, 100) + cdiv(B - T, 2) + T;
    const x = rand2(b, -200, 200) + cdiv(R - L, 2) + L;
    b.locomoteToPoint2(x, y);
  } else if (s === 1) b.lookAtUser();
  else if (s === 4) b.playUAction4(pickFrom2(b, 0x1F9, 0x1DF), 0, pt.sp1, pt.sp2, true);
  else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

const PLANS = { [PLAN_CLIMB_WALL]: planClimbWall, [PLAN_SS_BRING_PROP]: planSSBringProp, [PLAN_SS_IDLE]: planSSIdle };
const GOAL_EXECUTES = { [GOAL_CLIMB_WALL]: goalClimbWallExecute, [GOAL_SS_BRING_PROP]: goalSSBringPropExecute,
  [GOAL_SS_IDLE]: goalSSIdleExecute };

export function installGoalSsv(cls, { PLANS: pl, GOAL_EXECUTES: ge } = {}) {
  const src = SsvMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k !== 'constructor') Object.defineProperty(cls.prototype, k, Object.getOwnPropertyDescriptor(src, k));
  }
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
