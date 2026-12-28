// A painted pet: EventPaint, GoalPainted (0x44), PlanPainted (0x40), StatePainted (0x42) and
// BePaintedBySprite1.
import { GoalToken, rand2 } from './goalmanager.js';
import { planTail, rewardAndSucceed } from './goalexec.js';
import { EVENT_HANDLERS as GV_EVENT_HANDLERS } from './goalevent.js';

export const GOAL_PAINTED = 0x44;
export const PLAN_PAINTED = 0x40;
export const ST_PAINTED = 0x42;
const EV_PAINTED = 0xE;
const EV_PAINT_OTHER = 0x14;
const UA_PAINTED_AGAIN = 0x179;
const UA_PAINTED = 0x17A;
const PRIO_PAINTED = 0x63;

class PaintMixin {
  // PetSprite::BePaintedBySprite1 0x0048E1F0 (vslot 0x630)
  bePaintedBySprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_PAINTED);
  }
}

// PetSprite::EventPaint 0x0049E9E0 (vslot 0x7B8)
export function eventPaint(b, t) {
  if (t.sp2 === b.sprite) return;
  if (t.id === EV_PAINTED) b.f4916 = 1;
  if (t.id === EV_PAINTED || t.id === EV_PAINT_OTHER) {
    b.gm.addGoal(new GoalToken(GOAL_PAINTED, PRIO_PAINTED, t.sp1, t.sp2, -1, -1, -1));
  }
}

// GoalPainted::Execute 0x004E2F30
export function goalPaintedExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    if (b.getIsNewborn()) { g.status = 5; return; }
    g.f138 = 1;
    g.pt.plan = PLAN_PAINTED;
  } else if (g.status === 3 || g.status === 4) {
    g.status = 5;
  }
}

// PlanPainted::Execute 0x004FFD00
export function planPainted(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) {
    const r = b.getSpriteRotation1(b.sprite);
    const target = r < 0 ? rand2(b, -0x46, -0x32) : rand2(b, 0x32, 0x46);
    if (Math.abs(target - r) < 0x19) { gm.setupGoToStep(pt, 4); return; }
    b.bounceToRotation1(target);
    if (before !== pt.plan) return;
    b.lookAtSprite1(pt.sp1);
  } else if (s === 3) {
    if (pt.stepTicks14 > 10) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 4) {
    b.bePaintedBySprite1(pt.sp1);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

// StatePainted::Execute 0x00512DC0 (state 0x42)
export function statePainted(b, enter, exit) {
  if (enter) {
    b.pushUAction(b.f4916 ? UA_PAINTED_AGAIN : UA_PAINTED);
    b.f4B78 = 0;
  }
  if (exit) return;
  if (b.f4916) {
    b.resetStack(0, 5);
    b.pushUAction(UA_PAINTED_AGAIN);
  }
  const [popped, r] = b.popScript();
  if (!popped && (r & 1)) {
    b.f4B78 += 1;
    if (b.f4B78 > 2) { b.setPlanStepStatus(3); return; }
    b.pushUAction(UA_PAINTED);
  }
}

export const STATES = { [ST_PAINTED]: statePainted };
export const PLANS = { [PLAN_PAINTED]: planPainted };
export const GOAL_EXECUTES = { [GOAL_PAINTED]: goalPaintedExecute };
export const EVENT_HANDLERS = { EventPaint: eventPaint };
const OVERRIDES = [];

export function installGoalPaint(cls, registries = {}) {
  const proto = cls.prototype;
  const src = PaintMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
  Object.assign(GV_EVENT_HANDLERS, EVENT_HANDLERS);
}
