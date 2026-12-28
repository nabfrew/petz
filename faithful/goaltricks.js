// Trick training: EventTreat, GoalTrainTricks (0x67), PlanTrickPreWait (0x68), the six trick plans
// (0x64..0x67, 0x69, 0x6A), StateEatFromHand (0x26) and the trick memory (GetTrickToDo,
// LearnTrick, GetCurrentGesture, FindABouncyBallishProp, FindAFetchProp, EatFromHand0,
// JumpToEdgeAndClimb2); GoalGreetUser (0x25, goalrival.js) registered here.
import { globalEvent } from './banner.js';
import { cRem, GoalToken, rand2 } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed } from './goalexec.js';
import { normAngle } from './locomote.js';
import { EVENT_HANDLERS as GV_EVENT_HANDLERS } from './goalevent.js';
import { GOAL_GREET_USER, HELD_BACK_GOALS } from './goalrival.js';
import * as SS from './spritesearch.js';
import { getCursor, xcursor } from './cursorsprite.js';

export const GOAL_TRAIN_TRICKS = 0x67;
const GOAL_EAT = 0x18;
const PLAN_METASCRIPT = 0x36;
const PLAN_PICK_UP_SPRITE = 0x41;
const PLAN_SWAT_SPRITE = 0x61;
export const PLAN_BOUNCE_ON_SPRITE = 0x64;
export const PLAN_FETCH_SPRITE = 0x65;
export const PLAN_LEFT_OR_RIGHT = 0x66;
export const PLAN_PERFORM_METASCRIPT = 0x67;
export const PLAN_PRE_WAIT = 0x68;
export const PLAN_SLIDE_ON_WALL = 0x69;
export const PLAN_TOY_BALANCE = 0x6A;
export const ST_EAT_FROM_HAND = 0x26;
const ST_PREPARE_FOR_JUMP = 0x2B;
const DETACH_ALL = 0x29A;
const PRIO_TRAIN = 0x63;
const UA_WAIT = 0x210;
const UA_WAIT_AGAIN = 0x212;
const UA_WATCH = 0x211;
const UA_REFUSE = 0x1FF;
const UA_EAT_FROM_HAND = 0x209;
const TREAT_EVENTS = [0, 2, 4, 0x14];
const N_TRICKS = 120;

// g_CursorSprite +0x3CC8 / +0x3CCC (cursorsprite.js)
const cursorGesture = (b) => getCursor(b.pet.run).f3CC8;
const cursorProp = (b) => getCursor(b.pet.run).f3CCC;

// GetDistanceToSprite1 / GetDistanceFromPointToSprite2's rounding
function roundDist(dx, dy) {
  const q = (dx * dx + dy * dy) | 0;
  if (q <= 0) return 0;
  const d = Math.sqrt(q);
  const i = Math.trunc(d);
  return d - i < 0.5 ? i : i + 1;
}

// g_PetSpriteList 0x00643B0C.  PORT: the area's sprites, recursively
function allAlpos(b) {
  const run = b.pet.run;
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.AdjMatch(SS.M_ALL), SS.F_ALL, run);
  return lst;
}

class TricksMixin {
  // PetSprite::GetCurrentLearningRate 0x00517610 (vslot 0x89C)
  getCurrentLearningRate(flag) { return flag ? 0x1E : 0x14; }

  // PetSprite::GetCurrentGesture 0x00517630 (vslot 0x8A0)
  getCurrentGesture() {
    const a = this.getAngleBetweenSprites2(this.cursorSprite, this.sprite);
    if (a > 0x60 || a < -0x60) return 1;
    if (a < -0x20) return 4;
    return a >= 0x20 ? 3 : 2;
  }

  // PetSprite::GetTrickToDo 0x005170B0 (vslot 0x890) -> [plan, a28, a2c]
  getTrickToDo(treat, gesture, prop) {
    let tier = this.getAdjValueOf(treat, 7);
    if (!(tier >= 0 && tier < 8)) tier = 0;
    const k0 = (tier * 5 + gesture) * 3;
    const rows = this.petzinfo.tricks;
    const w = [0, 1, 2].map((i) => rows[k0 + i][4]);
    let r = rand2(this, 0, w[0] + w[1] + w[2]);
    let pick = -1;
    let wp = w[0];
    for (let i = 0; i < 3 && pick === -1; i++) {
      wp = w[i];
      if (r <= wp) pick = i;
      else r -= wp;
    }
    const row = rows[k0 + pick];
    const plan = row[0];
    const a28 = row[2] !== -1 && wp >= 0x4B && this.percentChance(0x4B) ? row[2] : row[1];
    const a2c = prop !== null && prop !== undefined ? this.spriteToken(prop) : row[3];
    this.f3E28 = tier;
    this.f3E2C = gesture;
    this.f3E30 = pick;
    return [plan, a28, a2c];
  }

  // PetSprite::LearnTrick 0x005173B0 (vslot 0x898)
  learnTrick(flag) {
    const k = (this.f3E28 * 5 + this.f3E2C) * 3 + this.f3E30;
    const rows = this.petzinfo.tricks;
    if (!(k >= 0 && k < N_TRICKS)) { this.ev('unported', 'LearnTrick out of the table', k); return; }  // [ORIG-BUG OB-23]
    let w = rows[k][4];
    const rate = this.getCurrentLearningRate(flag);
    if (flag) {
      w = Math.min(w + rate, 100);
      this.ev('bannerEvent', 0x1F80);
      globalEvent(this.pet.run, 14);
    } else {
      w = Math.max(w - rate, 0);
    }
    if (w < 1) {
      const row = this.getRandomNewTrickForThisGesture(this.f3E2C);
      rows[k] = [row[0], row[1], row[2], row[3], 10];
    } else {
      rows[k][4] = w;
    }
  }

  // CharacterSprite::GetDistanceFromPointToSprite2 0x0052E760 (vslot 0x324)
  getDistanceFromPointToSprite2(p, sp) {
    const [x, y] = this.getSpriteLocation1(sp);
    return roundDist(x - p[0], y - p[1]);
  }

  // PetSprite::FindABouncyBallishProp 0x0050E460 (vslot 0x828)
  findABouncyBallishProp() {
    let r = this.myGet1AlpoByAdj(0, null, 0x19, 0, 100, 0x1A, 0, 100, -1);
    if (r !== null && r !== undefined) return r;
    r = this.myGet1AlpoByAdj(0, null, 0x1A, 0, 100, -1);
    if (r !== null && r !== undefined) return r;
    r = this.myGet1AlpoByAdj(0, null, 0, 0, 6, -1);
    if ((r !== null && r !== undefined) || !this.isShelfHere()) return r ?? null;
    r = this.myGet1AlpoByAdj(0, SS.CASE, 0x19, 0, 100, 0x1A, 0, 100, -1);
    if (r !== null && r !== undefined && !this.isSpriteInStrongContainer1(r)) return r;
    r = this.myGet1AlpoByAdj(0, SS.CASE, 0, 0, 6, -1);
    if (r === null || r === undefined || this.isSpriteInStrongContainer1(r)) return null;
    return r;
  }

  // PetSprite::FindBouncyBallishPropNearSprite 0x0050E620 (vslot 0x834)
  findBouncyBallishPropNearSprite(sp) {
    const r = this.getSpriteDrawRect1(sp);
    const l = r[0] - 0x14, t = r[1] - 0x14, rr = r[2] + 0x14, bt = r[3] + 0x14;
    for (const q of SS.getAllToys(this, false, null, [], true, false)) {
      if (q == null || q === sp) continue;
      if (this.getAdjValueOf(q, 0) !== 6) continue;
      if (this.isSpriteBeingHeldByCursor1(q)) continue;
      const qr = this.getSpriteDrawRect1(q);
      if (l < qr[2] && t < qr[3] && rr > qr[0] && bt > qr[1]) return q;
    }
    return null;
  }

  // PetSprite::FindAFetchProp 0x0050E540 (vslot 0x82C) [ORIG-BUG OB-22]
  findAFetchProp() {
    const fav = this.getFavoriteToy() ?? null;
    if (fav !== null && SS.hostOf(fav, this.pet.run) !== null) return fav;
    let r = this.myGet1AlpoByAdj(0, null, 0x19, 0, 100, 0x1A, 0, 100, -1);
    if (r !== null && r !== undefined) return r;
    r = this.myGet1AlpoByAdj(0, null, 0x13, 1, 1, -1);
    if (r !== null && r !== undefined) return r;
    r = this.myGet1AlpoByAdj(0, null, 0, 0, 6, -1);
    if (r !== null && r !== undefined) return r;
    if (fav !== null || !this.isShelfHere()) return fav;
    r = this.myGet1AlpoByAdj(0, SS.CASE, 0, 0, 6, -1) ?? null;
    if (this.isSpriteInStrongContainer1(r)) return null;
    return r;
  }

  // PetSprite::EatFromHand0 0x0048E950 (vslot 0x670)
  eatFromHand0() {
    this.resetStack(0, 5);
    this.newState(ST_EAT_FROM_HAND);
  }

  // PetSprite::JumpToEdgeAndClimb2 0x0048EB40 (vslot 0x690)
  jumpToEdgeAndClimb2(edge, flag) {
    this.putUtilityAtJumpOnEdge(null, edge);
    this.f4B98 = flag ? 1 : 0;
    this.f495C = edge;
    this.resetStack(0, 5);
    this.newState(ST_PREPARE_FOR_JUMP);
  }
}

// PetSprite::EventTreat 0x0049F740 (vslot 0x7C0)
export function eventTreat(b, t) {
  if (t.sp2 === b.cursorSprite && t.id !== 0x13 && t.id !== 8) b.gotPlayedWith();
  if (b.getTraitValue2(b.sprite, 0x10) !== 100) return;
  if (!TREAT_EVENTS.includes(t.id)) return;
  for (const s of b.gm.goals) {
    if (s.goal === GOAL_EAT && b.isThisATrainableTreat(s.sp1) && !b.isSpriteInStrongContainer1(s.sp1)
        && !b.isSpriteBeingHeldByCursor1(s.sp1)) return;
  }
  if (t.sp2 === b.sprite) return;
  b.gm.addGoal(new GoalToken(GOAL_TRAIN_TRICKS, PRIO_TRAIN, t.sp1, t.sp2, -1, -1, -1));
}

// GoalTrainTricks::Execute 0x004ED5A0
export function goalTrainTricksExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    const pt = g.pt;
    const m = g.f3C;
    if (m === 0) {
      if (g.f134 === 0) { b.f3E28 = 0; b.f3E2C = -1; b.f3E30 = -1; }
      pt.plan = PLAN_PRE_WAIT;
      pt.a28 = g.f134;
      g.f134 += 1;
    } else if (m === 1) {
      pt.plan = g.a30; pt.a28 = g.a28; pt.a2c = g.a2c; pt.a30 = 0;
      b.f4B20 = null;
    } else if (m === 2) {
      pt.plan = PLAN_SWAT_SPRITE; pt.sp1 = b.f4B20;
    } else if (m === 3) {
      pt.plan = PLAN_PICK_UP_SPRITE; pt.sp1 = b.f4B20; pt.a28 = 0; pt.a2c = 0;
    } else if (m === 4) {
      pt.a28 = g.a28; pt.a2c = g.a2c; pt.plan = g.a30; pt.a30 = 3; pt.sp1 = b.f4B20;
      b.ev('bannerEvent', 0x1D40);
      globalEvent(b.pet.run, 13);
    } else if (m === 5) {
      pt.plan = PLAN_METASCRIPT; pt.a28 = UA_REFUSE; pt.a2c = 0; pt.a30 = 0;
      b.f3E30 = -1;
      g.f134 = 0;
      b.ev('bannerEvent', 0x18C0);
      globalEvent(b.pet.run, 11);
    }
    return;
  }
  if (g.status === 4) { g.status = 5; return; }
  if (g.status !== 3) return;
  if (!b.isSpriteBeingHeldBySprite2(g.sp1, g.sp2)) { g.status = 5; return; }
  const m = g.f3C;
  if (m === 0) g.f3C = 1;
  else if (m === 1) {
    const pi = b.petzinfo;
    if (pi.f8 > 0 && crand(b.rng, 100) < 0x5A) { pi.f8 -= 1; g.f3C = 5; }
    else if (g.pt.a30 === 1) g.f3C = 2;
    else if (g.pt.a30 === 2) g.f3C = 3;
    else if (g.pt.a30 === 3) g.f3C = 4;
  } else if (m === 2 || m === 3) g.f3C = 1;
  else if (m === 4 || m === 5) g.f3C = 0;
  b.gm.activeGoalToken().status = 0;
  b.gm.updateGoals();
}

const ph = (pt) => cRem(pt.step, 4);

function containerTail(b, pt, before) {
  if (before !== pt.plan) return;
  if (ph(pt) === 1 && b.isSpriteInContainer1(pt.sp1)) { b.gm.planFailure(); return; }
  planTail(b, pt, before);
}

function propTail(b, pt, before) {
  if (before !== pt.plan) return;
  const p = ph(pt);
  if (p === 1 && (b.isSpriteInContainer1(pt.sp1) || b.isSpriteBeingHeldByCursor1(pt.sp1)
                  || b.isSpriteBeingHeldByAPetOrMouse1(pt.sp1))) {
    b.detachSprites(-1, DETACH_ALL);
    b.gm.planFailure();
    return;
  }
  if (p === 2) { pt.status = 5; b.gm.updatePlan(pt); }
  else if (p === 3) { b.detachSprites(-1, DETACH_ALL); b.gm.planFailure(); }
}

// PlanTrickPreWait::Execute 0x0050C7A0
export function planTrickPreWait(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
    const n = [1, 2, 3, 4, 5][crand(b.rng, 5)];             // PickFrom5(1, 2, 3, 4, 5)
    b.ev('bannerEvent', n * 0x240);
    globalEvent(b.pet.run, n);
  }
  const s = pt.step;
  if (s === 0) {
    pt.fE0 = -1;
    pt.sp3 = null;
    b.detachSprites(-1, DETACH_ALL);
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08;
    b.locomoteToSprite1(pt.p2);
    b.pushUAction(0x5E);
  } else if (s === 2) {
    pt.f50 = rand2(b, -0x14, 0x14);
    if (Math.abs(b.getSpriteRotation1(b.sprite)) < 0x28) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 4) {
    b.bounceToRotation1(pt.f50);
    if (before !== pt.plan) return;
    b.lookAtSprite1(pt.sp1);
  } else if (s === 7) {
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 8) {
    b.lookAtSprite1(pt.sp1);
    b.playUAction4(pt.a28 !== 0 ? UA_WAIT_AGAIN : UA_WAIT, 0, pt.sp1, pt.sp2, 1);
  } else if (s === 9) {
    const p = b.getBallPoint(b.sprite, b.mapFromUBall(10));
    const h = b.getWhatThisSpriteIsHolding1(b.cursorSprite) ?? null;
    if (h === null) { gm.planFailure(); return; }
    if (b.getDistanceFromPointToSprite2(p, h) < 10) { gm.setupGoToStep(pt, 0x28); return; }
    if (b.getDistanceToSprite1(pt.sp1) > b.f3E08 * 3) { gm.setupGoToStep(pt, 0); return; }
    if (cursorGesture(b) !== -1) {
      if (pt.a28 > 0) b.learnTrick(0);
      pt.fE0 = cursorGesture(b);
      pt.sp3 = cursorProp(b);
      b.resetStack(1, 5);
      gm.setupGoToStep(pt, 0xC);
      return;
    }
  } else if (s === 0xA) {
    pt.f58 += 1;
    if (pt.f58 <= 3) { gm.setupGoToStep(pt, 8); return; }
    if (pt.a28 > 0) b.learnTrick(0);
    pt.fE0 = 0;
    pt.sp3 = null;
    gm.setupGoToStep(pt, 0x10);
    return;
  } else if (s === 0xC) {
    b.waitAndWatchSprite3(pt.sp1, UA_WATCH, 0);
  } else if (s === 0x10) {
    const [plan, a28, a2c] = b.getTrickToDo(pt.sp1, pt.fE0, pt.sp3);
    const g = gm.activeGoalToken();
    g.a28 = a28;
    g.a2c = a2c;
    g.a30 = plan;
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    b.eatFromHand0();
  } else if (s === 0x2B) {
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 0x2C) {
    if (b.f3E30 !== -1) b.learnTrick(1);
    rewardAndSucceed(b);
    return;
  }
  containerTail(b, pt, before);
}

function setUpOnce(b, pt) {
  pt.a30 = 3;
  b.f4B20 = pt.sp1;
  rewardAndSucceed(b);
}

// PlanTrickPerformMetascript::Execute 0x0050C5C0
export function planTrickPerformMetascript(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 0) { setUpOnce(b, pt); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.lookAtSprite1(pt.sp1);
    b.playUAction4(pt.a28, 0, pt.sp1, pt.sp2, 1);
  } else if (s === 4) {
    rewardAndSucceed(b);
    return;
  }
  containerTail(b, pt, before);
}

// PlanTrickPerformLeftOrRight::Execute 0x0050C380
export function planTrickPerformLeftOrRight(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 0) { setUpOnce(b, pt); return; }
    if (Math.abs(b.getSpriteRotation1(b.sprite) - pt.a2c) <= 0x10) { b.gm.setupGoToStep(pt, 4); return; }
    pt.f50 = normAngle(rand2(b, -0x10, 0x10) + pt.a2c);
  }
  const s = pt.step;
  if (s === 0) {
    b.lookAtSprite1(pt.sp1);
    b.bounceToRotation1(pt.f50);
  } else if (s === 4) {
    b.lookAtSprite1(pt.sp1);
    b.playUAction4(pt.a28, 0, pt.sp1, pt.sp2, 1);
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  containerTail(b, pt, before);
}

function findTrickProp(b, pt, finder) {
  if (pt.a2c !== -1) {
    for (const sp of allAlpos(b)) if ((b.spriteToken(sp) & 0xFFFF) === (pt.a2c & 0xFFFF)) return sp;
    return null;
  }
  return finder() ?? null;
}

function propStep0(b, pt, finder, bounce) {
  const sp = findTrickProp(b, pt, finder);
  if (sp === null) { b.gm.planFailure(); return; }
  b.f4B20 = sp;
  if (b.isSpriteInContainer1(sp)) pt.a30 = 1;
  else if (bounce) pt.a30 = 3;
  else pt.a30 = b.amIAttachedToSprite1(sp) ? 3 : 2;
  rewardAndSucceed(b);
}

// PlanTrickBounceOnSprite::Execute 0x0050BC70
export function planTrickBounceOnSprite(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 3) { gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) { propStep0(b, pt, () => b.findABouncyBallishProp(), true); return; }
  if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3DA8 = 1;
    b.f3D74 = 1;
    b.f3D75 = 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 8) {
    pt.goto = 0;                                              // plan +0x4C
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(0x14);
    b.f3CCC = [...b.getSpriteLocation1(pt.sp1)];               // +0x3CCC / +0x3CD0
    b.skidorJumpDockToSprite2(pt.sp1, 0x52);
  } else if (s === 0xB) {
    gm.setupGoToStep(pt, b.getAdjValueOf(pt.sp1, 8) === 100 ? 0x10 : 4);
    return;
  } else if (s === 0xC) {
    b.playUAction4(pt.a28, 0, pt.sp1, pt.sp2, 1);
  } else if (s === 0x10) {
    b.detachSprites(-1, DETACH_ALL);
    rewardAndSucceed(b);
    return;
  }
  propTail(b, pt, before);
}

// PlanTrickFetchSprite::Execute 0x0050C040
export function planTrickFetchSprite(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 3) { gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) { propStep0(b, pt, () => b.findAFetchProp(), false); return; }
  if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08;
    b.f3D6C = 0x40;
    b.f3D78 = 1;
    b.locomoteToSprite1(pt.p2);
    b.pushUAction(0x5D);
  } else if (s === 8) {
    if (!b.amIAttachedToSprite1(pt.sp1)) { gm.setupGoToStep(pt, 0xC); return; }
    b.dropSprite2(0x4E, null);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  propTail(b, pt, before);
}

// PlanTrickToyBalance::Execute 0x0050D200
export function planTrickToyBalance(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 3) { gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) { propStep0(b, pt, () => b.findABouncyBallishProp(), false); return; }
  if (s === 4) {
    b.detachSprites(-1, DETACH_ALL);
    b.attachSprite(pt.sp1, b.mapFromUBall(0x14), 0, -1, null, 1, 0);
    b.playUAction4(pt.a28, 0, pt.sp1, pt.sp2, 1);
  } else if (s === 8) {
    b.detachSprites(-1, DETACH_ALL);
    rewardAndSucceed(b);
    return;
  }
  propTail(b, pt, before);
}

// PlanTrickSlideOnWall::Execute 0x0050CD30
export function planTrickSlideOnWall(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a30 === 0) { setUpOnce(b, pt); return; }
    const [L, T, R, B] = b.screen();
    pt.f90 = L; pt.f94 = T; pt.f98 = R; pt.f9C = B;
    const r = b.getSpriteRotation1(b.sprite);
    const [x, y] = b.getSpriteLocation1(b.sprite);
    const near = b.f3E08 * 2;
    if (pt.a28 === 1) {
      pt.fBC = 5;
      gm.setupGoToStep(pt, Math.abs(r) >= 0x32 ? 4 : 8);
      return;
    }
    if (pt.a28 === 3) {
      pt.fBC = 1;
      if (x - L < near) { gm.setupGoToStep(pt, Math.abs(r - 0x40) >= 0x32 ? 4 : 8); return; }
      b.f4AF0.place(L + near, y);
    } else if (pt.a28 === 4) {
      pt.fBC = 2;
      if (R - x < near) { gm.setupGoToStep(pt, Math.abs(r - 0x40) >= 0x32 ? 4 : 8); return; }  // [ORIG-BUG OB-21]
      b.f4AF0.place(R - near, y);
    } else {
      if (Math.abs(r - 0x40) < 0x32 && x - L < near) { pt.fBC = 1; gm.setupGoToStep(pt, 8); return; }
      if (Math.abs(r + 0x40) < 0x32 && R - x < near) { pt.fBC = 2; gm.setupGoToStep(pt, 8); return; }
      pt.fBC = 5;
      gm.setupGoToStep(pt, Math.abs(r) >= 0x32 ? 4 : 8);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 2) {
    const r = b.getSpriteRotation1(b.sprite);
    if (Math.abs(r - (pt.fBC === 1 ? 0x40 : -0x40)) < 0x32) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 4) {
    b.bounceToRotation1(0);
  } else if (s === 8) {
    b.jumpToEdgeAndClimb2(pt.fBC, 1);
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  const sc = b.screen();
  if (ph(pt) === 1 && (sc[0] !== pt.f90 || sc[1] !== pt.f94 || sc[2] !== pt.f98 || sc[3] !== pt.f9C)) {
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// StateEatFromHand::Execute 0x0049A450 (state 0x26)
export function stateEatFromHand(b, enter, exit) {
  if (enter) {
    b.vm.resetLayeredAction(0);
    b.pushLayeredUAction(UA_EAT_FROM_HAND, 1, 0);
    b.pushUAction(1);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [popped, r] = b.popScript();
  if (popped) return;
  if ((b.vm.cueLayer >> 2) & 1) {                              // IsLayerCued(2) 0x004591D0
    const h = b.getWhatThisSpriteIsHolding1(b.cursorSprite) ?? null;
    const p = b.getBallPoint(b.sprite, b.mapFromUBall(10));
    if (h !== null && b.getDistanceFromPointToSprite2(p, h) < 0x14) {
      b.attachSprite(h, b.mapFromUBall(3), 0, -1, null, 1, 0);
      b.ingestSprite(h);
      b.f4914 = 1;
      b.f3EA4 = 1;
      b.f491A = 1;
      b.ev('cursor', 'PushTransitionToNeutral', 0);           // XCursor 0x00434540
      xcursor(b.pet.run).pushTransitionToNeutral(0);
      b.setPlanStepStatus(3);
      return;
    }
  }
  if (r & 1) b.setPlanStepStatus(4);
}

export const STATES = { [ST_EAT_FROM_HAND]: stateEatFromHand };
export const PLANS = {
  [PLAN_PRE_WAIT]: planTrickPreWait,
  [PLAN_BOUNCE_ON_SPRITE]: planTrickBounceOnSprite,
  [PLAN_FETCH_SPRITE]: planTrickFetchSprite,
  [PLAN_LEFT_OR_RIGHT]: planTrickPerformLeftOrRight,
  [PLAN_PERFORM_METASCRIPT]: planTrickPerformMetascript,
  [PLAN_SLIDE_ON_WALL]: planTrickSlideOnWall,
  [PLAN_TOY_BALANCE]: planTrickToyBalance,
};
export const GOAL_EXECUTES = {
  [GOAL_TRAIN_TRICKS]: goalTrainTricksExecute,
  [GOAL_GREET_USER]: HELD_BACK_GOALS[GOAL_GREET_USER],
};
export const EVENT_HANDLERS = { EventTreat: eventTreat };
const OVERRIDES = [];

export function installGoalTricks(cls, registries = {}) {
  const proto = cls.prototype;
  const src = TricksMixin.prototype;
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
