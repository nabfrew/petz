// Pet-side leftovers: The tug of war:  GoalTugOnSprite 0x004EE140, PlanTugOnSprite 0x0050A2E0,
// StateUserTugToyTugging 0x00519960, UserTugSprite1 0x0048FF90, EndUserTugToyTugging 0x0051A250,
// PushDogLayeredAction 0x0051A670, FindTugToy 0x00511930; the wall / ceiling climb StateJumpToEdge
// 0x004BEB60, StateCrawlUpEdge 0x004BEE30, StateCrawlAlongCeiling 0x004BF420; InfectOthers 0x00514670.
import { cRem } from './goalmanager.js';
import { crand, rewardAndSucceed, END, V_TARGET_SPRITE } from './goalexec.js';
import { roundDist, cdiv, pickFrom3 } from './locomote.js';
import { DataValue } from './goalfilters.js';
import * as SS from './spritesearch.js';
import { brainOf, roundHalfAway } from './petsensors.js';
import { showOrHideBall as setBallShown } from './pet.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)

export const GOAL_TUG_ON_SPRITE = 0x68;
const PLAN_PICK_UP_SPRITE = 0x41;
const PLAN_SWAT_SPRITE = 0x61;
export const PLAN_TUG_ON_SPRITE = 0x6B;
export const ST_USER_TUG_TOY_TUGGING = 0x3D;
const DETACH_ALL = 0x29A;
const EV_TUG_PUSH = 0x21;
const UA_LAYERED_TUG = 0x209;
const UA_WATCH_TOY = 0xDE;
const UA_WATCH_PET = 0x10A;
const UA_DOG_GROWL_LAYER = 0x2D3;
const TUG_CD = 0xCD, TUG_CE = 0xCE, TUG_CB = 0xCB, TUG_D3 = 0xD3;
const TUG_WON = 0xD5, TUG_LOST = 0xD1;
const FF_TUGGING_LEVEL = 0.30000001192092896;      // float 0x0059C3AC
const ADJ_TUG = 0x23;
const ADJ_TUG2 = 0x1D;

const toyVars = (sp) => (sp !== null && typeof sp === 'object' ? (sp.vars ??= {}) : {});

// XBallz::ShowOrHideBall 0x0042C730 (pet.js), and an event
function showOrHideBall(b, sp, ball, show) {
  setBallShown(sp, ball, show);
  b.ev('ballz.showOrHideBall', sp === b.sprite ? 'self' : (sp !== null && typeof sp === 'object' ? sp.id : sp), ball, show);
}

// The toy's hand ball (GetBallOffset of its +0x3C74: its behaviour's HAND_BALL; a sprite without ballz: its draw point)
function toyHandPoint(b, t) {
  const run = b.pet?.run ?? null;
  const beh = run !== null && t !== null && typeof t === 'object' ? run.beh[t.id] ?? null : null;
  return b.getBallPoint(t, beh?.constructor.HAND_BALL ?? 0x10);
}

// t +0x31C8 (its BallState +0x10, AlignToPoints' stretch): its ballz' next BallState scale_xyz[2]
function toyStretch(t) {
  const body = t !== null && typeof t === 'object' ? t.ballz ?? null : null;
  if (body === null || body.vm === null) return 0;
  return body.vm.nbs.scale_xyz[2];
}

// py _toy_dist_from_pet_mouth: sp vslot 0x308 GetToyDistFromPetMouth 0x005698D0
function toyDistFromPetMouth(b, sp) {
  // a scene ToySprite3D: its own (toybeh/_toy_sprite3d.js toyDistFromPetMouth)
  const run = b.pet?.run ?? null;
  const beh = run !== null && sp !== null && typeof sp === 'object' ? run.beh[sp.id] ?? null : null;
  if (beh !== null && typeof beh.toyDistFromPetMouth === 'function' && sp.ballz
      && b.sprite !== null && typeof b.sprite === 'object' && b.sprite.pet?.xb !== undefined) {
    return beh.toyDistFromPetMouth(run, sp, b.sprite);
  }
  const [x, y] = b.getSpriteLocation1(sp);
  const [mx, my] = b.getBallPoint(b.sprite, b.mapFromUBall(3));
  return Math.trunc(Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my)));
}

function adjMatch(...tests) {
  const m = new SS.AdjMatch(SS.M_ALL);
  for (const [adj, test, value] of tests) m.append(adj, test, value);
  return m;
}

export class Pet2Mixin {
  // PetSprite::UserTugSprite1 0x0048FF90 (vslot 0x708)
  userTugSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_USER_TUG_TOY_TUGGING);
  }

  // PetSprite::EndUserTugToyTugging 0x0051A250 (vslot 0x60C).  PORT: the device level is not kept
  endUserTugToyTugging() {
    if (!this.f4B98) this.detachSprites(-1, DETACH_ALL);
    this.forceFeedback(1.0);
    this.forceFeedback('stop');
    const t = this.f4AA0 ?? null;
    if (t !== null && t !== undefined) {
      const v = toyVars(t);
      v.s3CA8 = 0;
      v.s3CAC = this.f330C === t ? 1 : 0;
      showOrHideBall(this, t, 0xD, true);
    }
    for (const f of [0x578, 0x630, 0x6E8]) this.ev('fudger.reset', f);
  }

  // PetSprite::PushDogLayeredAction 0x0051A670 (vslot 0x8CC): a dog -> PushLayeredAction(a, -1, rep, layer, -1)
  pushDogLayeredAction(a, rep, layer) {
    if (this.getAdjValue(1) === 1) this.vm.pushLayeredAction(a, -1, rep, layer, -1);
  }

  // PetSprite::FindTugToy 0x00511930 (vslot 0x878)
  findTugToy() {
    let sp = this.genericFindToyMatch(adjMatch([2, 0, ADJ_TUG]), false);
    if (sp === null || sp === undefined) sp = this.genericFindToyMatch(adjMatch([2, 0, ADJ_TUG2]), false);
    return sp ?? null;
  }

  // PetSprite::InfectOthers 0x00514670 (vslot 0x5F4):
  infectOthers(flag) {
    const o = this.getOtherSuitablePet();
    if (o === null || o === undefined) return;
    const a = this.getSpriteDrawRect1(this.sprite);
    const r = this.getSpriteDrawRect1(o);
    if (!(a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1])) return;
    const ob = brainOf(o);
    const n = flag ? 5 : 1;
    for (const k of [3, 5]) {
      if ((flag && this.percentChance(0x14)) || this.percentChance(1)) {
        if (ob !== null) ob.bio[k].increment(n);
        else this.ev('sprite.bioIncrement', o, k, n);
      }
    }
  }
}

export const OVERRIDES = ['findTugToy', 'infectOthers'];

// GoalTugOnSprite::Execute 0x004EE140 (goal 0x68)
export function goalTugOnSpriteExecute(b, g) {
  g.f139 = 1;
  const gm = b.gm;
  if (g.status === 0) {
    const h = b.getSpriteHoldingSprite1(g.sp1);
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else if (h === null || h === undefined) { g.f3C = 1; g.a28 = 1; }
    else if (h === b.sprite) { g.f3C = 2; g.a28 = 1; }
    else { g.a28 = 0; g.f3C = 2; }
    if (g.f3C === 0) g.pt.plan = PLAN_SWAT_SPRITE;
    else if (g.f3C === 1) { g.pt.plan = PLAN_PICK_UP_SPRITE; g.pt.a28 = 1; g.pt.a2c = 0; }
    else if (g.f3C === 2) { g.f138 = 1; g.pt.plan = PLAN_TUG_ON_SPRITE; }
  } else if (g.status === 3) {
    if (g.f3C < 2) { gm.activeGoalToken().status = 0; gm.updateGoals(); return; }
    g.status = 5;
  } else if (g.status === 4) {
    if (b.getSpriteHoldingSprite1(g.sp1) === b.cursorSprite) { gm.activeGoalToken().status = 0; gm.updateGoals(); return; }
    g.status = 5;
  }
}

// PlanTugOnSprite::Execute 0x0050A2E0 (plan 0x6B); rand(): 0.0 only
export function planTugOnSprite(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp1 = pt.sp1, sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
    if (b.isThisAPet(sp2)) { gm.setupGoToStep(pt, 0x2C); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D64 = -0x40;
    b.f3D6C = 0x40;
    b.f3D68 = 0x40;
    b.f3D74 = crand(b.rng, 100) < 0x32 ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    b.waitAndWatchSprite3(sp1, UA_WATCH_TOY, 0);
    b.eyesMean();
  } else if (s === 5) {
    if (!b.isSpriteBeingHeldByCursor1(sp1)) { gm.planFailure(); return; }
    if (!b.isLocomotionTargetReached(sp1)) { gm.setupGoToStep(pt, 0); return; }
    if (toyDistFromPetMouth(b, sp1) < 0x14) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 6) { gm.setupGoToStep(pt, 4); return; }
  else if (s === 8) { pt.goto = 0; b.userTugSprite1(sp1); }
  else if (s === 0xC || s === 0x38) { rewardAndSucceed(b); return; }
  else if (s === 0x2C) {
    const [, d] = b.getAffinity(sp2);
    if (d[0] === 0) b.eyesMean();
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = b.f3E08 * 2;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0x30) {
    const r = b.getSpriteDrawRect1(b.sprite);
    const t = b.pet.run.playpen[2] - r[2] >= b.f3E08 ? -0x40 : 0x40;
    if (Math.abs(t - b.getSpriteRotation1(b.sprite)) < 0x19) { gm.setupGoToStep(pt, 0x34); return; }
    b.bounceToRotation1(t);
    if (before !== pt.plan) return;
    b.lookAtSprite1(sp2);
    b.vm.headTrackAcuteness = 4;                               // +0x303C
  } else if (s === 0x33) {
    if (pt.stepTicks14 > 10) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0x30);
    return;
  } else if (s === 0x34) {
    b.pushEventTo(sp2, EV_TUG_PUSH, EMPTY, b.sprite);
    b.waitAndWatchSprite3(sp2, UA_WATCH_PET, 0);
  } else if (s === 0x35) {
    if (pt.f58 > 5) { gm.planFailure(); return; }
  } else if (s === 0x36) {
    pt.f58 += 1;
    gm.setupGoToStep(pt, 0x34);
    return;
  }
  if (before !== pt.plan) return;
  const ph = cRem(pt.step, 4);
  if (ph === 1) { if (b.isSpriteInContainer1(sp1)) gm.planFailure(); }
  else if (ph === 2) { pt.status = 5; gm.updatePlan(pt); } else if (ph === 3) gm.planFailure();
}

function tugWon(b, ua) {
  b.f4B7C = 1;
  b.resetStack(2, 5);
  b.supressNextAutoTransition();
  b.pushUAction(ua);
}

// StateUserTugToyTugging::Execute 0x00519960 (state 0x3D); rand(): A, B, C, D and PopScript's
export function stateUserTugToyTugging(b, enter, exit) {
  const cursor = b.cursorSprite;
  if (enter) {
    b.f4B7C = 0;
    b.f4B98 = 0;
    const t0 = b.f4B20;
    b.f4AA0 = t0;
    const v = toyVars(t0);
    v.s3CA8 = b.sprite;
    v.s3CAC = 3;
    b._hold(t0, b.mapFromUBall(3), -1, 0, 0xD);
    showOrHideBall(b, t0, 0xD, false);
    b.lookAtSprite1(cursor);
    b.f4B78 = 0;
    b.forceFeedback(FF_TUGGING_LEVEL);                       // 0x004CB9F0(&0.3f)
    b.eyesMean();
    b.vm.resetLayeredAction(0);
    b.pushLayeredUAction(UA_LAYERED_TUG, 1, 0);
    b.f4B34 = TUG_CD;
    b.pushUAction(TUG_CD);
  }
  if (exit) { b.endUserTugToyTugging(); return; }
  const t = b.f4AA0;
  const [px, py] = toyHandPoint(b, t);
  const [mx, my] = b.getBallPoint(b.sprite, b.mapFromUBall(3));
  const [cx, cy] = b.drawPoint(cursor);
  const d = roundDist(mx - cx, my - cy) - roundDist(mx - px, my - py);
  const s = toyStretch(t);
  const rng = b.rng;
  if (!b.f4B7C) {
    if (crand(rng, 100) < 5 && b.vm.layeredFramesRemaining(2) === 0) b.pushDogLayeredAction(UA_DOG_GROWL_LAYER, 1, 2);
    if (crand(rng, 100) < 0xA) b.mapAndPlayPetSound(0x26);
    if (!b.isSpriteBeingHeldByCursor1(t)) {
      b.attachSprite(t, b.mapFromUBall(3), 1, -1, b.f4B20, 1, 0);
      b.f4B98 = 1;
      toyVars(t).s3CAC = 1;
      if (b.f4B34 === TUG_CE || (b.f4B34 === TUG_CD && crand(rng, 100) < 0x32)) tugWon(b, TUG_WON);
      else { b.setPlanStepStatus(3); return; }
    }
    if (d > 0x32 || s > 0x1E) {
      if (b.f4B34 === TUG_D3 || (b.f4B34 === TUG_CB && crand(rng, 100) < 0x32)) {
        tugWon(b, TUG_LOST);
        b.endUserTugToyTugging();
      } else {
        b.vm.resetLayeredAction(0);
        b.pushLayeredUAction(UA_LAYERED_TUG, 1, 0);
        b.setPlanStepStatus(3);
        return;
      }
    }
  }
  const [popped, flags] = b.popScript();
  if (popped || !(flags & 1)) return;
  if (b.f4B7C) { b.setPlanStepStatus(3); return; }
  if (d < 0 && s === 0) b.f4B34 = TUG_CD + (b.f4B34 === TUG_CD ? 1 : 0);
  else if (d <= 0x14 && s <= 0) {
    if (b.f4B34 === TUG_CE) b.f4B34 = TUG_CD;
    else if (b.f4B34 === TUG_D3) b.f4B34 = TUG_CB;
  } else if (b.f4B34 === TUG_CB) {
    b.f4B34 = TUG_D3;
    b.ev('fudger.setAimRate', 0x1E0, 100);
    b.vm.pushScriptElements(V_TARGET_SPRITE, b.spriteToken(cursor), b.f3E08, b.f3E0C, 3, END);
  } else b.f4B34 = TUG_CB;
  b.pushUAction(b.f4B34);
  if (b.f4B34 === TUG_D3) b.vm.pushScriptElements(V_TARGET_SPRITE, 0, 0, 0, 0, END);
  b.popScript();
}

// -- jumping onto a wall / the ceiling
export const ST_JUMP_TO_EDGE = 0x2C;
export const ST_CRAWL_UP_EDGE = 0x2D;
export const ST_CRAWL_ALONG_CEILING = 0x2E;
const V_ALIGN_BALL_TO_PT_SETUP = 0x40000004;
const V_ALIGN_FUDGE_BALL_TO_PT_SETUP = 0x40000007;

export function canWeClimbInThisDirection(b, a) {
  const r = b.spriteRect(b.sprite);
  const h = cdiv(b.f3E08, 2);
  const [L, T, R, B] = b.screen();
  if (a === 0x1D0) return r[1] - T > h;
  if (a === 0x34D) return R - r[2] > h;
  if (a === 0x34E) return r[0] - L > h;
  if (a === 0x34F) return B - r[3] > h;
  return false;
}

const bio0 = (b) => b.getPetBiorhythm2(0);           // PetzInfo+0x9B0 [0] vslot 0xC, inlined

function toNeutral(b) {
  b.f4B7C = 1;
  b.vm.pushTransitionToNeutralPos(b.mapFromUNeutral(1));
}

export function stateJumpToEdge(b, enter, exit) {
  if (enter) {
    b.f4B7C = 0;
    const b6 = b.mapFromUBall(6);
    const [, loc] = b.getOrientationInfo(b6, b.f4AF0);
    if (b.getAdjValue(1) === 0) b.pushCatAction(0x12E);
    b.vm.pushScriptElements(V_ALIGN_FUDGE_BALL_TO_PT_SETUP, 0, b.f3CD4, END);
    if (b.f495C !== 5) b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b6, loc[0], loc[1], END);
    if (b.getAdjValue(1) === 0) b.pushCatAction(0x3A8);
    else b.pushDogAction(0xC4);
    b.petGetsTiredAndHungry(2, 1);
    b.f4B88 = [...b.screen()];                           // +0x4B88..+0x4B94
  }
  if (exit) return;
  if (!b.f4B7C) {
    const s = b.screen();
    const changed = s.some((v, i) => v !== b.f4B88[i]);
    if (changed && b.f495C !== 1) {
      b.mapAndPlayPetSound(0x20);
      b.f4B7C = 1;
      b.resetStack(0, 5);
      b.setPlanStepStatus(4);
      return;
    }
  }
  const [popped, flags] = b.popScript();
  if (!popped && (flags & 1)) b.newState(ST_CRAWL_UP_EDGE);
}

export function stateCrawlUpEdge(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f3EA4 = 1;
    b.f4B7C = 0;
    if (b.getAdjValue(1) === 0) {
      const v = bio0(b);
      b.f4958 = crand(rng, 100) >= v ? 0x12F : 0x1D0;
    } else b.f4958 = 0xC3;
    b.petGetsTiredAndHungry(2, 1);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [popped, flags] = b.popScript();
  if (popped || !(flags & 1)) return;
  if (b.f4B7C) { b.setPlanStepStatus(3); return; }
  if (b.getAdjValue(1) !== 0) {
    b.pushDogAction(b.f4958);
    b.f4B7C = crand(rng, 100) < 0x32 ? 1 : 0;
    b.popScript();
    return;
  }
  const [, ly] = b.getSpriteLocation1(b.sprite);
  const d = ly - b.screen()[1];
  if (b.f3E0C < d && d < 3 * b.f3E0C && b.f495C !== 5) { b.newState(ST_CRAWL_ALONG_CEILING); return; }
  const ceil = !!b.matchAttitude(new DataValue(100, 1), 5) && b.f495C === 5;
  if (ceil) {
    b.lookForward();
    if (b.f4B78 === 0 || !canWeClimbInThisDirection(b, b.f4958)) {
      b.pushCatAction(0x1EA);
      b.f4B78 = b.rand2(2, 8);
      b.f4BA0 += 1;
      if (b.f4BA0 > 3 && crand(rng, 100) < 0x19) toNeutral(b);
      else if (canWeClimbInThisDirection(b, 0x1D0) && b.f4958 !== 0x1D0 && crand(rng, 100) < 0x14) b.f4958 = 0x1D0;
      else if (canWeClimbInThisDirection(b, 0x34F) && b.f4958 !== 0x34F && crand(rng, 100) < 0x19) b.f4958 = 0x34F;
      else if (canWeClimbInThisDirection(b, 0x34E) && b.f4958 !== 0x34E && crand(rng, 100) < 0x32) b.f4958 = 0x34E;
      else if (b.f4958 === 0x34D) b.f4958 = pickFrom3(b, 0x1D0, 0x34F, 0x34E);
      else b.f4958 = 0x34D;
    }
    if (!b.f4B7C) { b.pushCatAction(b.f4958); b.f4B78 -= 1; }
  } else {
    if (crand(rng, 100) < 0x14) b.pushCatAction(0x18A);
    else b.lookForward();
    if (crand(rng, 100) < 0x5A && b.getSpriteScreenArea(b.sprite) !== 3) {
      let n = b.rand2(1, 4);
      if (crand(rng, 100) < 0x19) {
        const v = cdiv(100 - bio0(b), 2);
        if (crand(rng, 100) < v) { b.f4958 = 0x1EA; n = 1; }
        else if (crand(rng, 100) < 0x19) b.f4958 = 0x1EB;
        else { const v2 = bio0(b); b.f4958 = crand(rng, 100) >= v2 ? 0x12F : 0x1D0; }
      } else if (crand(rng, 100) < 0x19) b.f4958 = pickFrom3(b, 0x34D, 0x34E, 0x34F);
      for (let i = 0; i < n; i++) b.pushCatAction(b.f4958);
    } else toNeutral(b);
  }
  b.popScript();
}

export function stateCrawlAlongCeiling(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4B78 = 0;
    b.f3EA4 = 1;
    b.f4B7C = 0;
    const [L, T, R] = b.screen();
    const [lx] = b.getSpriteLocation1(b.sprite);
    const x = lx > L + cdiv(R - L, 2) ? R - b.f3E08 * 1.5 : b.f3E08 * 1.5 + L;
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(6), roundHalfAway(x), T, END);
    b.petGetsTiredAndHungry(2, 1);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [popped, flags] = b.popScript();
  if (popped || !(flags & 1)) return;
  if (b.f4B7C) { b.setPlanStepStatus(3); return; }
  if (crand(rng, 100) < 0x19) b.pushCatAction(0x18A);
  else b.lookForward();
  let go = crand(rng, 100) < 0x50 || b.f4B78 === 0;
  if (go) {
    const [L, , R] = b.screen();
    const [lx] = b.getSpriteLocation1(b.sprite);
    go = L < lx && lx < R;
  }
  if (go) {
    const old = b.f4B78;
    b.f4B78 = old + 1;
    if (old > 3 && crand(rng, 100) < bio0(b)) b.pushCatAction(0x1BD);
    else if (crand(rng, 100) < 0x14 && b.f495C === 1) b.pushCatAction(0x28D);
    else b.pushCatAction(0x1D3);
  } else {
    toNeutral(b);
    if (crand(rng, 100) < 0x32) b.pushCatAction(0xD2);
  }
  b.popScript();
}

export const STATES = {
  [ST_USER_TUG_TOY_TUGGING]: stateUserTugToyTugging, [ST_JUMP_TO_EDGE]: stateJumpToEdge,
  [ST_CRAWL_UP_EDGE]: stateCrawlUpEdge, [ST_CRAWL_ALONG_CEILING]: stateCrawlAlongCeiling,
};
export const PLANS = { [PLAN_TUG_ON_SPRITE]: planTugOnSprite };
export const GOAL_EXECUTES = { [GOAL_TUG_ON_SPRITE]: goalTugOnSpriteExecute };

// installGoalPet2(Brain, { STATES, PLANS, GOAL_EXECUTES }): the mixin fills what Brain lacks,
// OVERRIDES replace
export function installGoalPet2(cls, registries = {}) {
  const proto = cls.prototype;
  const src = Pet2Mixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
