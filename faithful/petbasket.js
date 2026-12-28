// A pet in the Wicker Basket (Sprite_Bask, toybeh/_sprite_bask.js): the five basket states and
// their PetSprite helpers.  0x27 StateJumpIntoBasket 0x00492FC0, 0x28 StatePeekFromBasket 0x00493E70,
//   0x29 StateEndPeekFromBasket 0x004942B0, 0x2A StateJumpOutOfBasket 0x00494570,
//   0x11 StateDroppedInBasket 0x004934E0; GetInitialBasketPeekType 0x00494730,
//   DoBasketAnimation 0x00494900, DoBasketClipping 0x00494AC0.
import { GoalToken } from './goalmanager.js';
import { crand, CURSOR, END, V_ALIGN_BALL_TO_PT_SETUP, V_SET_FUDGER_RATE, V_SET_FUDGER_TARGET } from './goalexec.js';
import { pickFrom2, ptToPtAngle, NO_ANGLE, ADULT_AGE } from './locomote.js';
import { brainOf } from './petsensors.js';
import * as SS from './spritesearch.js';
import { behOf } from './caseshelf.js';
import { setGrabbing } from './toybeh/_grab.js';

export const ST_DROPPED_IN_BASKET = 0x11;
export const ST_JUMP_INTO_BASKET = 0x27;
export const ST_PEEK_FROM_BASKET = 0x28;
export const ST_END_PEEK_FROM_BASKET = 0x29;
export const ST_JUMP_OUT_OF_BASKET = 0x2A;
const GOAL_IN_BASKET = 0x2E;
const GOAL_0C = 0xC;              // DoBasketAnimation's GetCurrentGoalOf(0xC, NULL, NULL, 0)
const DETACH_ALL = 0x29A;
const CLIP_TOP = -32000;          // DoBasketClipping +0x32A4 = 0xFFFF8300
const EMPTY = null;

const beh = (b, sp) => behOf(b.pet.run, sp);       // (the basket may be in the area the pet has left)
// +0x4B20 vslot 0x24C GetInBasketPoint ('in') / 0x250 GetCenterLipPoint ('lip')
function bkPoint(b, which) {
  const bk = b.f4B20, h = beh(b, bk);
  return [...(which === 'in' ? h.getInBasketPoint(bk) : h.getCenterLipPoint(bk))];
}
// +0x4B20's Host (+0x3430) vslot 0x14 MoveAlpoInside(this pet, by)
function moveInside(b, by) { const bk = b.f4B20; beh(b, bk).moveAlpoInside(b.pet.run, bk, b.sprite, by); }
// SetDrawRect(GetSpriteDrawRect1(this) + (p - GetBallPoint(ball)))
function setRectTo(b, p, ball) {
  const [bx, by] = b.getBallPoint(b.sprite, ball);
  const r = b.getSpriteDrawRect1(b.sprite);
  const dx = p[0] - bx, dy = p[1] - by;
  b.setDrawRect([r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy]);
}
function ptAngle(p1, p2) { const a = ptToPtAngle(p1, p2); return a === NO_ANGLE ? 0 : a; }   // vslot 0x380

class BasketMixin {
  // PetSprite::GetInitialBasketPeekType 0x00494730 (vslot 0x490)
  getInitialBasketPeekType(bk) {
    if (!this.shl30()) return 1;
    const age = this.getPetBiorhythm2(8);
    const o = this.getOtherPetInBasket(bk);
    if (o !== null) {
      const ob = brainOf(o);
      const oage = ob ? ob.getPetBiorhythm2(8) : 0;
      return age <= ADULT_AGE && oage <= ADULT_AGE ? 2 : 0;
    }
    if (this.getSpriteLocation1(this.sprite)[1] > this.getSpriteLocation1(bk)[1]) return 2;
    if (age > ADULT_AGE) return 1;
    return this.percentChance(50) ? 1 : 2;
  }

  // PetSprite::DoBasketClipping 0x00494AC0 (vslot 0x4A0)
  doBasketClipping(on) {
    if (!on) { this.clipOn = 0; return; }
    const r = this.getSpriteDrawRect1(this.f4B20);
    this.setClip([r[0] - 300, r[1] - 300, r[2] + 300, r[3] - 50], CLIP_TOP, 0);
  }

  // PetSprite::DoBasketAnimation 0x00494900 (vslot 0x49C)
  doBasketAnimation(flag) {
    const t = this.f3E88;
    if (t === 1) this.pushUAction(this.shl30() ? 0x127 : 0x25F);
    else if (t === 3) {
      if (flag) this.pushUAction(0x121);
      this.pushUAction(0x128);
    } else if (t === 2) {
      this.lookForward();
      if (flag) this.pushUAction(0x120);
      if (this.shl30() && this.gm.getCurrentGoalOf(GOAL_0C, null, null, 0) != null) {
        this.lookForward();
        this.pushCatAction(0x5B6);
        return;
      }
      if (this.getPetBiorhythm2(0) < 50 && this.percentChance(10)) {
        this.lookForward();
        this.pushUAction(0x12B);
      } else if (this.getOtherPetInBasket(this.f4B20) !== null && this.percentChance(25)) {
        this.lookForward();
        this.pushUAction(0x12C + (this.f3E8C !== 2 ? 1 : 0));
      } else if (this.percentChance(20)) {
        this.lookAtSprite1(CURSOR);
        this.pushUAction(0x129);
        this.pushUAction(0x129);
      } else this.pushUAction(0x12A);
    }
  }

  // dynamic_cast<AlpoSprite*>(+0x3B68): the toy hosting the pet (the Wicker Basket) or the pet that holds it
  // (a wrestler, a mother), else null
  hostAlpo() { return this.pet.s.vars?.host_toy ?? SS.hostSpriteOf(this, this.sprite); }
  // dynamic_cast<Area*>(+0x3B68): not while a toy or a pet hosts the pet (EventList::PushEvent queues nothing)
  hostIsArea() { return this.hostAlpo() === null; }
}

// StateJumpIntoBasket::Execute 0x00492FC0 (state 0x27)
export function stateJumpIntoBasket(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.f4B78 = 0;
    const t = b.getInitialBasketPeekType(b.f4B20);
    b.f3E88 = t;
    if (t > 3) return;
    if (t === 0) { b.setPlanStepStatus(4); return; }
    let ball, ua, ang;
    if (t === 1) {
      b.f3E8C = 1;
      b.f3CCC = bkPoint(b, 'lip');
      b.ev('fudger.setNow', 0x20C8, 100);
      ball = b.mapFromUBall(0x1B);
      ua = 0x124;
      ang = 0;
    } else {
      const o = b.getOtherPetInBasket(b.f4B20);
      b.f3E8C = o !== null ? pickFrom2(b, 2, 3) : 1;
      b.f3CCC = bkPoint(b, 'in');
      ball = b.mapFromUBall(0xF);
      ua = 0x11F;
      ang = ptAngle(b.getSpriteLocation1(b.sprite), b.f3CCC);
    }
    b.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 2000, V_SET_FUDGER_TARGET, 0, ang,
      V_ALIGN_BALL_TO_PT_SETUP, ball, b.f3CCC[0], b.f3CCC[1], END);
    b.pushUAction(ua);
  }
  if (exit) { b.doBasketClipping(false); return; }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    const p = bkPoint(b, b.f3E88 === 1 ? 'lip' : 'in');
    if (p[0] !== b.f3CCC[0] || p[1] !== b.f3CCC[1]) { b.setPlanStepStatus(3); return; }
    if (b.getAdjValue(1) === 1) b.f4B78 = b.f3E88 === 1 ? 6 : 3;
    else b.f4B78 = b.f3E88 === 1 ? 3 : 1;
  }
  if (b.f4B78 > 0) {
    b.f4B78 -= 1;
    if (b.f4B78 <= 0) {
      b.detachSprites(10, DETACH_ALL);
      moveInside(b, b.sprite);
      b.f4B7C = 1;
    }
  }
  if (b.f4B7C) {
    b.doBasketClipping(true);
    const t = b.f3E88;
    if (t === 1) setRectTo(b, bkPoint(b, 'lip'), b.mapFromUBall(0x1B));
    else if (t > 1 && t <= 3) setRectTo(b, bkPoint(b, 'in'), b.mapFromUBall(0xF));
    else return;
  }
  if (b.cued(7)) setGrabbing(b.pet.run, b.f4B20, null, b.sprite);
  if (r & 1) {
    b.ev('fudger.setNow', 0x1E0, 0);
    b.lookForward();
    b.newState(ST_PEEK_FROM_BASKET);
  }
}

// StatePeekFromBasket::Execute 0x00493E70 (state 0x28)
export function statePeekFromBasket(b, enter, exit) {
  let goEnd = false;
  if (enter) {
    b.f4B78 = 0;
    if (b.f3E88 !== 1) b.f3E88 = 2;
    let anim = false;
    const sp = b.vm.startPose;
    if (sp === b.mapFromUNeutral(0x18) || sp === b.mapFromUNeutral(0x19)) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      anim = true;
      const [x, y] = bkPoint(b, 'in');
      const k = b.f3E8C;
      if (k === 1) b.setDrawPoint(x, y - 20);
      else if (k === 2) b.setDrawPoint(x - 20, y - 20);
      else if (k === 3) b.setDrawPoint(x + 20, y - 20);
    }
    b.doBasketAnimation(anim);
  }
  if (exit) { b.f4A80 = 0; b.doBasketClipping(false); return; }
  b.doBasketClipping(true);
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.f3E8C === 1 && b.getOtherPetInBasket(b.f4B20) !== null) { b.resetStack(0, 5); goEnd = true; }
  if (b.f4A80) { b.eyesNormal(); b.lookAtUser(); }
  if (!(r & 1)) return;
  b.f4B78 += 1;
  if (b.f4904 !== -1) { b.newState(ST_JUMP_OUT_OF_BASKET); return; }
  const shl = b.shl;
  if (b.f4B78 > 2 && crand(b.rng, 100) < 25 && b.f3E88 !== 3 && !((shl.f274 ?? 0) === 0 && (shl.f4D8 ?? 0))) {
    b.newState(ST_JUMP_OUT_OF_BASKET);
    return;
  }
  if (goEnd || b.f3E88 === 3 || (b.f3E88 !== 1 && crand(b.rng, 100) < 5)) {
    b.newState(ST_END_PEEK_FROM_BASKET);
    return;
  }
  b.doBasketAnimation(false);
  b.popScript();
}

// StateEndPeekFromBasket::Execute 0x004942B0 (state 0x29)
export function stateEndPeekFromBasket(b, enter, exit) {
  if (enter) {
    const d = crand(b.rng, 100);
    b.f4B78 = 0;
    b.f4B7C = d < 25 ? 1 : 0;
    const t = b.f3E88;
    if (t === 1) b.pushUAction(0x120);
    else if (t === 2) { b.pushUAction(0x120); b.pushUAction(0x120); }
    else if (t === 3) { b.pushUAction(0x121); b.pushUAction(0x120); }
  }
  if (exit) { b.lookForward(); b.doBasketClipping(false); return; }
  const o = b.getOtherPetInBasket(b.f4B20);
  const ob = o !== null ? brainOf(o) : null;
  if (ob && (ob.f3E8C ?? 0) === 1) {
    if (b.f3E8C === 1) b.f3E8C = pickFrom2(b, 2, 3);
    else { b.f4B7C = 1; return; }
  }
  b.doBasketClipping(true);
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (o !== null && b.f3E8C === 1) {
    b.f3E88 = 2;
    b.f3E8C = ((ob?.f3E8C ?? 0) !== 3 ? 1 : 0) + 2;
  }
  if (b.f4B7C) { b.newState(ST_PEEK_FROM_BASKET); return; }
  if (b.f4B78 === 0) b.setUsed(b.f4B20);
  b.f4B78 += 1;
  if (b.f4B78 > 9) {
    if (crand(b.rng, 100) < 50) b.f4B7C = 1;
    else b.f4B78 = 0;
  }
  if (b.f4B7C) b.newState(ST_PEEK_FROM_BASKET);
}

// StateJumpOutOfBasket::Execute 0x00494570 (state 0x2A)
export function stateJumpOutOfBasket(b, enter, exit) {
  if (enter) {
    b.doBasketClipping(true);
    b.f4B7C = 0;
    b.resetStack(1, 5);
    const t = b.f3E88;
    if (t === 1) b.pushUAction(0x124);
    else if (t > 1 && t <= 3) b.pushUAction(0x126);
    return;
  }
  if (exit) {
    b.f4A80 = 0;
    b.doBasketClipping(false);
    b.f3B8C = null;
    b.f3B90 = -1;
    return;
  }
  if (!b.f4B7C) b.doBasketClipping(true);
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    b.moveAlpoToHere();
    b.pet.run.numberSprites();
    b.f4B7C = 1;
    b.doBasketClipping(false);
    b.f3B8C = b.f4B20;
    b.f3B90 = b.f4B20 != null ? 3 : -1;
  }
  if (r & 1) b.setPlanStepStatus(3);
}

// StateDroppedInBasket::Execute 0x004934E0 (state 0x11)
export function stateDroppedInBasket(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    b.f4B78 = 0;
    b.detachSprites(10, DETACH_ALL);
    b.ev('fudger.setNow', 0x1E0, 0);
    b.lookForward();
    b.f3E88 = b.getInitialBasketPeekType(b.f4B20);
    moveInside(b, CURSOR);
    const t = b.f3E88;
    let ball, ua;
    if (t === 1) {
      b.f3E8C = 1;
      b.f3CCC = bkPoint(b, 'lip');
      b.ev('fudger.setNow', 0x20C8, 100);
      ball = b.mapFromUBall(0x1B);
      ua = 0x123;
    } else if (t > 1 && t <= 3) {
      const o = b.getOtherPetInBasket(b.f4B20);
      const ob = o !== null ? brainOf(o) : null;
      b.f3E8C = o !== null ? ((ob?.f3E8C ?? 0) === 2 ? 1 : 0) + 2 : 1;
      const [lx, ly] = b.getSpriteLocation1(b.f4B20);
      b.setDrawPoint(lx, ly - 20);
      b.f3CCC = bkPoint(b, 'in');
      ball = b.mapFromUBall(0xF);
      ua = 0x122;
    } else return;
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, ball, b.f3CCC[0], b.f3CCC[1], END);
    b.pushUAction(ua);
    if (b.f3E88 !== 1) b.pushUAction(0x120);
  }
  if (exit) { b.doBasketClipping(false); return; }
  if (b.f3E88 !== 1 && b.f4B78 <= 1) {
    const bx = b.getSpriteLocation1(b.f4B20)[0];
    b.setDrawPoint(bx, b.getSpriteLocation1(b.sprite)[1]);
  }
  b.f4B78 += 1;
  b.doBasketClipping(true);
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(7)) { setGrabbing(b.pet.run, b.f4B20, null, b.sprite); b.f4B7C = 1; }
  if (b.f4B7C && b.f3E88 !== 1) setRectTo(b, bkPoint(b, 'in'), b.mapFromUBall(0xF));
  if (r & 1) {
    const gm = b.gm;
    gm.processing = true;
    const g = gm.activeGoalToken();
    if (g.goal === GOAL_IN_BASKET && g.priority === 100) gm.deleteGoal(0, true);
    gm.addGoal(new GoalToken(GOAL_IN_BASKET, 100, b.f4B20, EMPTY, 0, -1, -1));
  }
}

const STATES = {
  [ST_DROPPED_IN_BASKET]: stateDroppedInBasket,
  [ST_JUMP_INTO_BASKET]: stateJumpIntoBasket,
  [ST_PEEK_FROM_BASKET]: statePeekFromBasket,
  [ST_END_PEEK_FROM_BASKET]: stateEndPeekFromBasket,
  [ST_JUMP_OUT_OF_BASKET]: stateJumpOutOfBasket,
};
const OVERRIDES = ['getInitialBasketPeekType', 'hostAlpo', 'hostIsArea'];

// installPetBasket(Brain, { STATES })
export function installPetBasket(cls, registries = {}) {
  const proto = cls.prototype;
  const src = BasketMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  if (registries.STATES) Object.assign(registries.STATES, STATES);
}
