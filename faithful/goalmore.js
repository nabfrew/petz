// More lovers' goals: ShowOff (0x55), GroomOther (0x28), SniffPet (0x5A) through
// StandardFaceToFaceGoalLogic, SleepTogether (0x58, plan 0x52) and GivingGiftsTogether (0x1F, plan
// 0x20 GivingGifts).
import { cRem, cDiv, GoalToken, rand2 } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed } from './goalexec.js';
import { brainOf } from './petsensors.js';

export const GOAL_GIVING_GIFTS_TOGETHER = 0x1F;
export const GOAL_GROOM_OTHER = 0x28;
export const GOAL_SHOW_OFF = 0x55;
export const GOAL_SLEEP_TOGETHER = 0x58;
export const GOAL_SNIFF_PET = 0x5A;
export const PLAN_GIVING_GIFTS = 0x20;
export const PLAN_SLEEP_TOGETHER = 0x52;
const EV_GIFTS = 0x1C;
const EV_SLEEP = 0x24;
const EV_GIFT_RECEIVED = 0x15;
const UA_SLEEP = 0x1BE;
const UA_SLEEP_HELD = 0x1FE;
const UA_GIFT_PICK_UP = 0x5A;
const UA_GIFT_DROP = 0x4E;
const UA_GIFT_PICK_UP_AGAIN = 0x4C;
const UA_GIFT_GIVEN = 0x1FB;
const UA_GIFT_THANKS = 0x1F9;
const UA_GIFT_LOOK = 0x1F8;
const UA_GIFT_WATCH = 0x1B;
const DETACH_ALL = 0x29A;
const EMPTY = null;                 // g_EmptySprite (as in petbrain)

const mapFromUBallOf = (b, sp, n) => {
  const o = sp === b.sprite ? b : brainOf(sp);
  return o ? o.mapFromUBall(n) : -1;
};
// pfvector<XTSmartPtr<AlpoSprite>> as PlanGivingGifts uses it: calloc'd
// blocks that double, and an emptied list keeps its old pointers in the slots past the count
export class GiftList {
  constructor() { this.slots = []; this.length = 0; }
  has(sp) { for (let i = 0; i < this.length; i++) if (this.slots[i] === sp) return true; return false; }
  clear() { this.length = 0; }
  push(sp) {
    if (this.length + 1 > this.slots.length) {
      const cap = Math.max(2 * this.slots.length, 1, this.length + 1);
      this.slots = this.slots.slice(0, this.length);
      while (this.slots.length < cap) this.slots.push(null);
    }
    this.slots[this.length++] = sp;
  }
  at(i) { return i < this.slots.length ? this.slots[i] : null; }     // (13.2 never reads past the end)
}
const gifts = (b) => (b.f48F0 ??= new GiftList());      // +0x48F0 the gift list

class MoreMixin {}

const faceGoal = (ua1, ua2, n, f139 = true) => (b, g) => {
  if (f139) g.f139 = 1;
  b.standardFaceToFaceGoalLogic(g, ua1, ua2, n);
};
export const goalShowOffExecute = faceGoal(0x14D, 0x14E, 0x14, false);     // 0x004E81C0
export const goalGroomOtherExecute = faceGoal(0x155, 0x156, -2);            // 0x004DDB10
export const goalSniffPetExecute = faceGoal(0x14B, 0x14C, 0);               // 0x004E9C00

// GoalSleepTogether::Execute 0x004E9610
export function goalSleepTogetherExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_SLEEP_TOGETHER;
    g.pt.a28 = g.a28;
    g.pt.a2c = g.a2c;
  } else if (g.status > 2 && g.status < 5) g.status = 5;
}

// GoalGivingGiftsTogether::Execute 0x004DC1E0
export function goalGivingGiftsTogetherExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 0) {
    if (g.f3C === 0) {
      b.detachSprites(-1, DETACH_ALL);
      b.setupFaceToFaceMaltoscript(g, 0x14, EV_GIFTS, PLAN_GIVING_GIFTS);
    } else if (g.f3C === 1) {
      g.pt.plan = PLAN_GIVING_GIFTS;
      g.pt.a28 = g.a28;
    }
  } else if (st === 3) {
    if (g.f3C === 0) {
      b.gm.activeGoalToken().status = 0;
      g.f3C = 1;
      b.gm.updateGoals();
      return;
    }
    g.status = 5;
  } else if (st === 4) g.status = 5;
}

function partnerGone(b, sp2) {
  const o = brainOf(sp2);
  return b.isSpriteInContainer1(sp2) || b.isSpriteBeingHeldByCursor1(sp2) || !!(o && o.f3E10);
}
function track(holder, sp) {
  holder.f3B8C = sp;
  holder.f3B90 = sp !== null && sp !== undefined ? 3 : -1;
}

// PlanSleepTogether::Execute 0x00505630 (plan 0x52)
export function planSleepTogether(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
    if (pt.a30 === 1) { gm.setupGoToStep(pt, 8); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D74 = crand(b.rng, 100) < 0x19 ? 1 : 0;
    const e = b.f3E08 * 2;
    const [L, , R, B] = b.screen();
    const x = rand2(b, L + e, R - e);
    const y = rand2(b, b.areaHorizonAt(x, 0) + e, B - e);
    b.locomoteToPoint2(x, y);
  } else if (s === 2) {
    if (Math.abs(b.getSpriteRotation1(b.sprite)) < 0x20) { gm.setupGoToStep(pt, 8); return; }
    pt.f50 = rand2(b, -0x20, 0x20);
  } else if (s === 4) {
    b.lookForward();
    b.bounceToRotation1(pt.f50);
  } else if (s === 7) {
    if (pt.stepTicks14 <= 10) { gm.setupGoToStep(pt, 4); return; }
    gm.planFailure();
    return;
  } else if (s === 8 || s === 0x34) {
    if (s === 8) {
      if (pt.a30 === 1) {
        const prio = gm.activeGoalToken().priority;
        b.addGoalTo(sp2, new GoalToken(GOAL_SLEEP_TOGETHER, prio, b.sprite, b.sprite, 0, pt.a2c, pt.a30));
      } else {
        b.pushEventTo(sp2, EV_SLEEP + (pt.a2c !== 0 ? 1 : 0), EMPTY, b.sprite);
      }
    }
    b.playUAction4(UA_SLEEP + (pt.a2c !== 0 ? 3 : 0), 0, sp2, sp2, 1);
  } else if (s === 9 || s === 0x35) {
    if (pt.a30 === 1 && (b.getSpriteHoldingSprite1(pt.sp1) ?? null) !== null) { gm.setupGoToStep(pt, 0x18); return; }
  } else if (s === 0xC || s === 0x1C || s === 0x38) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x18) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.playUAction4(UA_SLEEP_HELD, 0, pt.sp1, sp2, 1);
  } else if (s === 0x28) {
    b.playUAction4(1, 0, sp2, sp2, 1);
    b.eyesTired();
  } else if (s === 0x2C) {
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = b.f3E08;
    b.f3D74 = 1;
    b.f3D6C = 0x20;
    b.f3DB0 = -2 * b.f3E08;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0x2D) {
    if (pt.stepTicks14 > 5) { gm.planFailure(); return; }
  } else if (s === 0x30) {
    pt.goto = 0x28;
    const side = crand(b.rng, 100) >= 0x32 ? 7 : 6;
    const o = side === 6 ? 7 : 6;
    const r = b.getSpriteRotation1(sp2);
    if ((o === 7 && r < 0) || (o === 6 && r > 0)) track(b, sp2);
    else track(brainOf(sp2), b.sprite);
    const p = b.getBallPoint(sp2, mapFromUBallOf(b, sp2, o));
    const q = b.projectPointGivenRotation([p[0], p[1]], b.getSpriteRotation1(sp2), o === 7 ? 10 : -10, 0, 0);
    b.f4AF0.place(q[0], q[1]);
    b.resetDockingVariables0();
    const m = b.mapFromUBall(side);
    b.f3CB8 = m;
    b.f3C80 = m;
    b.f3C78 = 0x14;
    b.f3C88 = rand2(b, -0xF, 0xF);
    b.bounceDockToSprite2(sp2, b.mapFromUBall(0x1D));
  } else if (s === 0x33) {
    gm.setupGoToStep(pt, 0x2C);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && partnerGone(b, sp2)) { gm.planFailure(); return; }
  planTail(b, pt, before);
}

const partnerStep = (b, sp2) => brainOf(sp2).gm.activeGoalToken().pt.step;

// PlanGivingGifts::Execute 0x004F8950 (plan 0x20)
export function planGivingGifts(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    gifts(b).clear();
    pt.f58 = 0;
    pt.f54 = b.getSpriteRotation1(b.sprite);
    b.detachSprites(-1, DETACH_ALL);
    if (pt.a28 === 0) {
      let [x, y] = b.getBallPoint(sp2, mapFromUBallOf(b, sp2, 10));
      b.f4AF0.place(x, y);
      [x, y] = b.getBallPoint(b.sprite, b.mapFromUBall(10));
      brainOf(sp2).f4AF0.place(x, y);
      gm.setupGoToStep(pt, 0x28);
      return;
    }
  }
  const s = pt.step;
  if (s === 0 || s === 0x28) {
    b.waitAndWatchSprite3(sp2, 1, 0);
  } else if (s === 4) {
    const toys = b.getAllToys(null, false, true);
    b.toys = toys;
    const given = gifts(b);
    const pick = toys.find((t) => !given.has(t)) ?? null;
    if (pick === null) { gm.setupGoToStep(pt, 0x48); return; }
    pt.sp1 = pick;
    [pt.f70, pt.f74] = b.getSpriteLocation1(b.sprite);
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0xF || s === 0x3B) {
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 8) {
    b.resetLocomoteVariables0();
    b.f3D74 = 1;
    b.f3D60 = cDiv(b.f3E08, 2);
    b.locomoteToSprite1(pt.p1);
  } else if (s === 0xA) {
    if (!b.canIPounce()) { gm.setupGoToStep(pt, 0x38); return; }
  } else if (s === 0xC) {
    b.resetDockingVariables0();
    b.pounceOnSprite1(pt.sp1);
  } else if (s === 0x10) {
    b.resetPickUpVariables0();
    b.pickUpSprite4(pt.sp1, UA_GIFT_PICK_UP, null, 0);
  } else if (s === 0x14) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 0x18) {
    b.resetDockingVariables0();
    const m = b.mapFromUBall(10);
    b.f3CB8 = m;
    b.f3C80 = m;
    b.f3C88 = pt.f54;
    b.f3C78 = 0x14;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 0x1B || s === 0x3E) {
    gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0x1C) {
    b.dropSprite2(UA_GIFT_DROP, null);
  } else if (s === 0x20) {
    gifts(b).push(pt.sp1);
    gifts(brainOf(sp2)).push(pt.sp1);
    pt.f58 += 1;
    b.playUAction4(UA_GIFT_GIVEN, 0, pt.sp1, sp2, 1);
  } else if (s === 0x29) {
    const st = partnerStep(b, sp2);
    if (st >= 0x14 && st < 0x28) { b.resetStack(0, 5); gm.setupGoToStep(pt, 0x2C); return; }
  } else if (s === 0x22 || s === 0x2A) {
    gm.setupGoToStep(pt, 0x28);
    return;
  } else if (s === 0x2C) {
    b.playUAction4(UA_GIFT_THANKS, 0, pt.sp1, sp2, 1);
  } else if (s === 0x30) {
    b.waitAndWatchSprite3(sp2, UA_GIFT_WATCH, 0);
  } else if (s === 0x31) {
    if (partnerStep(b, sp2) >= 0x20) { b.resetStack(0, 5); gm.setupGoToStep(pt, 0x34); return; }
  } else if (s === 0x32) {
    gm.setupGoToStep(pt, 0x30);
    return;
  } else if (s === 0x34) {
    b.playUAction4(UA_GIFT_LOOK, 0, pt.sp1, sp2, 1);
  } else if (s === 0x36) {
    if (crand(b.rng, 100) < 0x32) {
      gm.deleteAllGoalsBeyondIndex(0, 0);
      // the receiver's own +0x58 does not count this gift yet (8.0 counts the giver's): the gift just given
      const gift = gifts(b).at(pt.f58);
      b.pushEvent(EV_GIFT_RECEIVED, gift, EMPTY);
      gm.setupGoToStep(pt, 0x48);
      return;
    }
    pt.f58 += 1;
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 0x38) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.f3C74 = 0x4A;
    b.bounceDockToSprite2(pt.sp1, -1);
  } else if (s === 0x3C) {
    b.resetPickUpVariables0();
    b.f3CC4 = pt.a28;
    b.pickUpSprite4(pt.sp1, UA_GIFT_PICK_UP_AGAIN, null, 0);
  } else if (s === 0x48) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    if (partnerGone(b, sp2)) { gm.planFailure(); return; }
    if (pt.step >= 4 && brainOf(sp2).gm.activeGoalToken().pt.plan !== pt.plan) { gm.planFailure(); return; }
    if (pt.step >= 8 && pt.step < 0x28 && (b.isSpriteInContainer1(pt.sp1) || b.isSpriteBeingHeldByCursor1(pt.sp1))) {
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

export const STATES = {};
export const PLANS = {
  [PLAN_SLEEP_TOGETHER]: planSleepTogether,
  [PLAN_GIVING_GIFTS]: planGivingGifts,
};
export const GOAL_EXECUTES = {
  [GOAL_SHOW_OFF]: goalShowOffExecute,
  [GOAL_GROOM_OTHER]: goalGroomOtherExecute,
  [GOAL_SNIFF_PET]: goalSniffPetExecute,
  [GOAL_SLEEP_TOGETHER]: goalSleepTogetherExecute,
  [GOAL_GIVING_GIFTS_TOGETHER]: goalGivingGiftsTogetherExecute,
};
const OVERRIDES = [];

export function installGoalMore(cls, registries = {}) {
  const proto = cls.prototype;
  const src = MoreMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
