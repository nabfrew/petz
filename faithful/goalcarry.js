// The tug's other side and the robbed dog's answer: GoalDefendToy 0x004D9750, PlanDefendToy 0x004F5920,
// TugOfWarWithSprite1 0x0048FED0 (vslot 0x704), GoalSwitchSprite 0x004EC5B0, PlanSwitchSprite
// 0x005094F0 (GetNewToy 0x00509960, GetEdgePoint 0x00509A60), GetOffEdgePoint 0x0051E5A0.
import { planTail, rewardAndSucceed, crand, petGetFreeBall } from './goalexec.js';
import { brainOf } from './petsensors.js';
import { cDiv, cRem } from './goalmanager.js';
import { minDiffAngle } from './fudger.js';
import * as hold from './hold.js';

export const GOAL_DEFEND_TOY = 0x16;
export const GOAL_SWITCH_SPRITE = 0x65;
export const PLAN_DEFEND_TOY = 0x15;
const PLAN_PICK_UP_SPRITE = 0x41;
const PLAN_SNAG_HANG_FROM_SPRITE = 0x54;
const PLAN_SWAT_SPRITE = 0x61;
const PLAN_SWITCH_SPRITE = 0x62;                // PlanSwitchSprite::Execute 0x005094F0
// PlanSwitchSprite +0x18 (the ctor's start-up draw: 0x1D Stick, else 4 Bone; oberon.js processStart),
// when the run has none
export const SWITCH_SPRITE_KIND = 4;
const ST_TUGGEE = 0x3B;                         // StateTuggee 0x00518AC0 (pethand.js)

export class CarryMixin {
  // PetSprite::TugOfWarWithSprite1 0x0048FED0 (vslot 0x704)(sp, the tugger)
  tugOfWarWithSprite1(sp) {
    this.resetStack(0, 5);
    this.f4B20 = sp;
    if (this.f4B20 !== this.cursorSprite) {
      const p = brainOf(sp);
      const held = p != null ? p.vmSprite330C() : null;
      if (held != null && this.getAdjValueOf(held, 5) === 0x64 && !petGetFreeBall(this, held, 1, p.f3CBC ?? -1)) {
        this.ev('unported', 'GetFreeBallToAttachTo', held);
      }
    }
    this.newState(ST_TUGGEE);
  }
}

// GoalDefendToy::Execute 0x004D9750 (goal 0x16)
export function goalDefendToyExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_DEFEND_TOY;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// PlanDefendToy::Execute 0x004F5920 (plan 0x15; sp2 the thief)
export function planDefendToy(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    const p = brainOf(pt.sp2);
    if ((p != null ? p.vmSprite330C() : null) == null) { b.gm.setupGoToStep(pt, 4); return; }
    b.tugOfWarWithSprite1(pt.sp2);
  } else if (s === 4) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// GoalSwitchSprite::Execute 0x004EC5B0 (goal 0x65)
export function goalSwitchSpriteExecute(b, g) {
  g.f139 = 1;
  const gm = b.gm;
  const st = g.status;
  if (st === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { gm.activeGoalToken().status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 1;
    else if (b.vmSprite330C() === g.sp1) g.f3C = 3;
    else g.f3C = 2;
    if (g.f3C === 1) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 2) {
      g.pt.plan = b.isSpriteBeingHeldByCursor1(g.sp1) && b.shl30() ? PLAN_SNAG_HANG_FROM_SPRITE : PLAN_PICK_UP_SPRITE;
      g.pt.a28 = 0;
      g.pt.a2c = 0;
    } else if (g.f3C === 3) g.pt.plan = PLAN_SWITCH_SPRITE;
  } else if (st === 3) {
    const a = gm.activeGoalToken();
    if (g.f3C < 3) { a.status = 0; gm.updateGoals(); return; }
    a.status = 5;
  } else if (st === 4) gm.activeGoalToken().status = 5;
}

// PetSprite::GetOffEdgePoint 0x0051E5A0 (vslot 0x97C). No draws
export function getOffEdgePoint(b) {
  const [lx, ly] = b.getSpriteLocation1(b.sprite);
  const [px0, , px1] = b.pet.run.playpen;
  if (lx < px0 + cDiv(px1 - px0, 2)) return [px0 - 2 * b.f3E08, ly];
  return [px1 + 2 * b.f3E08, ly];
}

// PlanSwitchSprite::GetEdgePoint 0x00509A60 -> point or null
export function switchGetEdgePoint(b) {
  const [px0, py0, px1, py1] = b.pet.run.playpen;
  const q = cDiv(b.f3E08, 4);
  if (px1 - px0 < 3 * b.f3E08) return null;
  const [lx, ly] = b.getSpriteLocation1(b.sprite);
  const leftX = px0 + q, rightX = px1 - q;
  const rot = b.getSpriteRotation1(b.sprite);
  let y = ly;
  if (ly < py0 + b.f3E0C) y = py0 + b.f3E0C;
  if (ly > py1 - b.f3E0C) y = py1 - b.f3E0C;
  if (Math.abs(minDiffAngle(rot, 0x40)) < 5) return [leftX, y];
  if (Math.abs(minDiffAngle(rot, -0x40)) < 5) return [rightX, y];
  let fl = 1000.0, fr = 1000.0;
  const dl = lx - leftX;
  if (dl > 0) fl = Math.fround(Math.abs(minDiffAngle(rot, 0x40)) / dl);
  const dr = rightX - lx;
  if (dr > 0) fr = Math.abs(minDiffAngle(rot, -0x40)) / dr;
  if (fl < fr) return fl < 0.4 ? [leftX, y] : null;
  return fr < 0.4 ? [rightX, y] : null;
}

// PlanSwitchSprite::GetNewToy 0x00509960 (the kits:
// sceneanim.js PET_TOYS)
export function switchGetNewToy(b) {
  const run = b.pet.run;
  const name = (run.statics['PlanSwitchSprite+18'] ?? SWITCH_SPRITE_KIND) === 0x1D ? 'Stick' : 'Bone';
  const t = run.dllNew(name);
  run.initToy(t, true);
  if (b.getAdjValueOf(t, 8) === 100) { b.ev('unported', 'GetNewToy: delete', t); return null; }
  hold.moveAlpoToHere(run, t, -1);
  b.attachSprite(t, b.mapFromUBall(3), 0, -1, 0, 1, 0);
  b.setUsed(t);
  return t;
}

// PlanSwitchSprite::Execute 0x005094F0 (plan 0x62) (two draws: 11.0, 13.2)
export function planSwitchSprite(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    [pt.f90, pt.f94, pt.f98, pt.f9C] = b.pet.run.playpen;
    gm.setupGoToStep(pt, 0x24);
    return;
  }
  const s = pt.step;
  const walk = (p) => { b.resetLocomoteVariables0(); b.f3D75 = 0; b.locomoteToPoint2(p[0], p[1]); };
  const heldByMe = () => b.getSpriteHoldingSprite1(pt.sp1) === b.sprite;
  if (s === 0x24) {
    const p = switchGetEdgePoint(b);
    if (p === null) { gm.planFailure(); return; }
    [pt.f70, pt.f74] = p;
    walk([pt.f70, pt.f74]);
  } else if (s === 0x25 || s === 0x29 || s === 0x35) {
    if (!heldByMe()) { gm.planFailure(); return; }
  } else if (s === 0x28) b.playDogAction4Full(0x5C2, 0, pt.sp1, pt.sp2);
  else if (s === 0x2C) {
    pt.f58 = 0;
    [pt.f78, pt.f7C] = getOffEdgePoint(b);
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    if (crand(b.rng, 100) < 0x32) b.f3D88 = 7;
    b.locomoteToPoint2(pt.f78, pt.f7C);
  } else if (s === 0x2D) {
    const r = b.pet.s.rect;
    const [px0, py0, px1, py1] = b.pet.run.playpen;
    if (!(px0 < r[2] && py0 < r[3] && px1 > r[0] && py1 > r[1])) {
      const n = pt.f58;
      pt.f58 = n + 1;
      if (n > 0x1C) { gm.setupGoToStep(pt, 0x30); return; }
    }
    if (!heldByMe()) { gm.planFailure(); return; }
  } else if (s === 0x30) {
    const held = b.vmSprite330C();
    b.detachSprites(-1, 0x29A);
    const t = switchGetNewToy(b);
    if (t === null) { gm.setupGoToStep(pt, 0x40); return; }
    pt.sp1 = t;
    gm.activeGoalToken().sp1 = t;
    if (held !== null && held !== undefined && b.getAdjValueOf(held, 4) !== 100) {
      const beh = held !== null && typeof held === 'object' ? b.pet.run.beh[held.id] ?? null : null;
      if (beh !== null) beh.setShouldIBeDeleted(b.pet.run, held);
      else b.ev('sprite.setShouldIBeDeleted', held, 1);
    }
    walk([pt.f70, pt.f74]);
  } else if (s === 0x34) {
    b.playDogAction4Full(0x5C2, 0, pt.sp1, pt.sp2);
    b.lookAtUser();
  } else if (s === 0x36) {
    if (crand(b.rng, 100) < 0x32) { gm.setupGoToStep(pt, 0x3C); return; }
  } else if (s === 0x38) b.dropSprite2(0x4E, null);
  else if (s === 0x3C) { rewardAndSucceed(b); return; }
  else if (s === 0x40) { gm.planFailure(); return; }
  if (before !== pt.plan) return;
  const ph = cRem(pt.step, 4);
  const pp = b.pet.run.playpen;
  if (ph === 1 && !(pp[0] === pt.f90 && pp[1] === pt.f94 && pp[2] === pt.f98 && pp[3] === pt.f9C)) {
    gm.planFailure();
    return;
  }
  if (ph === 2) { pt.status = 5; gm.updatePlan(pt); }
  else if (ph === 3) gm.planFailure();
}

export const STATES = {};
export const PLANS = { [PLAN_DEFEND_TOY]: planDefendToy, [PLAN_SWITCH_SPRITE]: planSwitchSprite };
export const GOAL_EXECUTES = { [GOAL_DEFEND_TOY]: goalDefendToyExecute, [GOAL_SWITCH_SPRITE]: goalSwitchSpriteExecute };
export const OVERRIDES = [];

export function installGoalCarry(cls, registries = {}) {
  const proto = cls.prototype;
  const src = CarryMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
