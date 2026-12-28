// Two pets face to face: function for function.
//
//   goals   0x2D GoalIdleWithPet::Execute 0x004DEC00, 0x14 GoalDealWithEnemy::Execute 0x004D93D0,
//           0x22 GoalGreetPet::Execute 0x004DCDD0, 6 GoalBondWithBuddy::Execute 0x004D5510
//   pet     StandardFaceToFaceGoalLogic 0x004EF3A0, SetupFaceToFaceMaltoscript 0x004EF450,
//           StartFaceToFaceMaltoscript 0x004EF4C0, PlayMaltoUAction4 0x0048F780,
//           BeContactedBySprite4 0x0048E020, GetOnscreenIfNeeded 0x004C5E20,
//           GetNosePointIfFacingForward 0x0051B060, AmIAChildToYou 0x0051C970
//   plans   0x1F PlanGetFaceToFace::Execute 0x004F8040, 0x33 PlanMaltoscript::Execute 0x004FCBA0
//   states  2 StateMaltoscript::Execute 0x004A1020, 0x47 StateContactee::Execute 0x00496740
//   nipping 0x41 GoalNipAtPet::Execute 0x004E29E0, 0x3D PlanNipAtPet::Execute 0x004FEF20, states
//           0x4C StateNipper 0x004CBE80, 0x4D StateNippee 0x004CC320, 0x4E StateNipToWrestle
//           0x004CC7B0; NipAtPet2 0x0048F2B0, CleanUpAfterNipping 0x004CCA60, GetNipperAction
//           0x004CCAC0, MapNipperMasterToSlave 0x004CCC50

import { cDiv } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed, END, V_ALIGN_BALL_TO_PT_SETUP, V_SET_FUDGER_RATE,
  V_SET_FUDGER_TARGET } from './goalexec.js';
import { brainOf } from './petsensors.js';
import { normAngle, roundDist } from './locomote.js';
import { petPlanTail } from './goalsocial.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)

export const ST_MALTOSCRIPT = 2;
export const ST_CONTACTEE = 0x47;
export const PLAN_GET_FACE_TO_FACE = 0x1F;
export const PLAN_MALTOSCRIPT = 0x33;
export const PLAN_NIP_AT_PET = 0x3D;
export const ST_NIPPER = 0x4C;
export const ST_NIPPEE = 0x4D;
export const ST_NIP_TO_WRESTLE = 0x4E;
const ST_WRESTLER = 0x49;
const ST_WRESTLEE = 0x4A;
export const GOAL_BOND_WITH_BUDDY = 6;
export const GOAL_DEAL_WITH_ENEMY = 0x14;
export const GOAL_GREET_PET = 0x22;
export const GOAL_IDLE_WITH_PET = 0x2D;
export const GOAL_NIP_AT_PET = 0x41;

const EV_FACE_TO_FACE = 0x1A;
const EV_NIP_AT_PET = 0x1B;
const UA_HISS = 0x61;
const UA_PLAY_BOW = 0x5D;
const UA_NIP_WALK = 0x47;
const NIP_MASTER_TO_SLAVE = { 0xFE: 0xFF, 0x100: 0x101, 0x102: 0x103, 0x104: 0x105, 0x106: 0x107, 0x108: 0x109 };
const DETACH_ALL = 0x29A;
const FUDGER_ROTATION = 0x1E0;

class FaceMixin {
  // -- the goal side -------------------------------------------------------------------------
  // PetSprite::StandardFaceToFaceGoalLogic 0x004EF3A0 (vslot 0x800)(goal, ua1, ua2, n)
  standardFaceToFaceGoalLogic(g, ua1, ua2, n) {
    const st = g.status;
    if (st === 0) {
      if (g.f3C === 0) {
        this.detachSprites(-1, DETACH_ALL);
        this.setupFaceToFaceMaltoscript(g, n, EV_FACE_TO_FACE, PLAN_MALTOSCRIPT);
      } else if (g.f3C === 1) this.startFaceToFaceMaltoscript(g, ua1, ua2);
    } else if (st === 3) {
      if (g.f3C !== 0) { g.status = 5; return; }
      this.gm.activeGoalToken().status = 0;
      g.f3C = 1;
      this.gm.updateGoals();
    } else if (st === 4) g.status = 5;
  }

  // PetSprite::SetupFaceToFaceMaltoscript 0x004EF450 (vslot 0x804)(goal, n, ev, plan)
  setupFaceToFaceMaltoscript(g, n, ev, plan) {
    g.pt.plan = PLAN_GET_FACE_TO_FACE;
    const o = this.getActiveGoalOf(g.sp2);
    if (o !== null && o !== undefined && o.goal === g.goal && o.a28 !== 0) {
      g.a28 = 0;
      g.a30 = -1;
    }
    g.pt.a28 = g.a28;
    g.pt.a2c = plan;
    if (g.a28 !== 0) {
      g.pt.a30 = n;
      this.pushEventTo(g.sp2, ev, EMPTY, this.sprite);
    }
  }

  // PetSprite::StartFaceToFaceMaltoscript 0x004EF4C0 (vslot 0x808)(goal, ua1, ua2): one rand2(1, 16)
  // per SetFreshPetAffinity
  startFaceToFaceMaltoscript(g, ua1, ua2) {
    const sp2 = g.sp2;
    if (!this.doIKnowOfSprite(sp2)) this.setFreshPetAffinity(sp2);
    const [found] = this.getAffinity(sp2);
    if (!found) this.setFreshPetAffinity(sp2);
    g.pt.plan = PLAN_MALTOSCRIPT;
    if (g.a28 !== 0) {
      g.pt.a28 = ua1;
      g.pt.a2c = ua2;
    } else {
      const o = this.getActiveGoalOf(sp2);
      g.pt.a28 = o.pt.a28;
      g.pt.a2c = o.pt.a2c;
    }
    g.pt.a30 = 0;
    g.f138 = 1;
  }

  // -- the pet side --------------------------------------------------------------------------
  // PetSprite::PlayMaltoUAction4 0x0048F780 (vslot 0x6D0)
  playMaltoUAction4(ua1, ua2, flag, sp) {
    this.f3E7C = ua1;
    this.f3E80 = ua2;
    this.f4B30 = sp;
    this.f4B98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.newState(ST_MALTOSCRIPT);
  }

  // PetSprite::BeContactedBySprite4 0x0048E020 (vslot 0x628)
  beContactedBySprite4(sp, a, ua, flag) {
    this.f4B20 = sp;
    this.f3C94 = a;
    this.f4B34 = ua;
    this.f3C98 = flag ? 1 : 0;
    this.resetStack(0, 5);
    this.newState(ST_CONTACTEE);
  }

  // PetSprite::GetOnscreenIfNeeded 0x004C5E20 (vslot 0x528) -> [ok, point]
  getOnscreenIfNeeded() {
    const [L, T, R, B] = this.getSpriteDrawRect1(this.sprite);
    const [p0, p1, p2, p3] = this.pet.run.playpen;
    const l0 = p0 + 0x32, t0 = p1 + 0x32, r0 = p2 - 0x32, b0 = p3 - 0x32;
    const a = L > r0, bb = R < l0, c = T > b0, d = B < t0;
    if (!(a || bb || c || d)) return [false, null];
    if (this.getIsNewborn()) return [false, null];
    this.ev('log', '### NOT ONSCREEN ENOUGH; LOCOMOTING ONSCREEN');
    let [x, y] = this.getSpriteLocation1(this.sprite);
    if (a) x = r0 - this.f3E08;
    if (bb) x = l0 + this.f3E08;
    if (c) y = b0 - this.f3E0C;
    if (d) y = t0 + this.f3E0C;
    return [true, [x, y]];
  }

  // PetSprite::GetNosePointIfFacingForward 0x0051B060 (vslot 0x8F0). PORT: goalexec's environment copy
  getNosePointIfFacingForward() {
    const saved = this.saveEnvironment();
    const vm = this.vm;
    this.setHeadTracking(0, EMPTY, 0, 0x9C4, 0);
    vm.nbs.head = [0, 0, 0];
    this.resetStack(2, 5);
    vm.suppress = 1;
    this.pushUAction(1);
    vm.popScript();
    vm.popScript();
    const [x, y] = this.getBallPoint(this.sprite, this.mapFromUBall(10));
    this.restoreEnvironment(saved);
    return [x, y];
  }

  // PetSprite::AmIAChildToYou 0x0051C970 (vslot 0x920)
  amIAChildToYou(sp) { return !!(this.isThisAPet(sp) && this.amIAnAdultToYouOf(sp, this.sprite)); }

  // ScriptSprite::GetScriptDialogState (vslot 0x38C): [0x1d8]
  getScriptDialogState() { return this.vm.dialog; }

  // -- nipping -------------------------------------------------------------------------------
  // PetSprite::NipAtPet2 0x0048F2B0 (vslot 0x6B8)(sp, bool)
  nipAtPet2(sp, flag) {
    this.f4B20 = sp;
    this.f4B7C = 0;
    this.resetStack(0, 5);
    this.newState(flag ? ST_NIPPER : ST_NIPPEE);
  }

  // PetSprite::CleanUpAfterNipping 0x004CCA60 (vslot 0x598)(bool)
  cleanUpAfterNipping(flag) {
    if (!this.f4990) return;
    this.f4990 = 0;
    const c = this.vmSprite330C();
    if (c !== null && c !== undefined && this.getIsPetzOf(c)) this.detachSprites(-1, DETACH_ALL);
    if (flag) { this.resetStack(0, 5); this.setPlanStepStatus(3); }
  }

  // PetSprite::GetNipperAction 0x004CCAC0 (vslot 0x594): one crand(101) always; else rand2(0x78, 0x88)
  getNipperAction() {
    const sp = this.f4B20;
    const d = normAngle(-0x80 - this.getSpriteRotation1(sp) + this.getSpriteRotation1(this.sprite));
    const r = crand(this.rng, 0x65);
    if (Math.abs(d) <= 0x1E && ![0x106, 0x102, 0x104].includes(this.f4B34)) {
      if (r < 0xA) return 0x106;
      if (r < 0x14) return 0x102;
      if (r < 0x1E) return 0x104;
      return r >= 0x41 ? 0x100 : 0xFE;
    }
    const p = brainOf(sp);
    const nose = p !== null && p !== undefined ? p.getNosePointIfFacingForward() : this.getSpriteLocation1(sp);
    const q = this.projectPointGivenRotation(nose, this.getSpriteRotation1(sp), 0, 0x19, 0);
    this.f3CCC = [q[0], q[1]];
    const a = normAngle(this.getSpriteRotation1(sp) + this.rand2(0x78, 0x88));
    this.vm.pushScriptElements(V_SET_FUDGER_RATE, 0, 0x7D0, V_SET_FUDGER_TARGET, 0, a,
      V_ALIGN_BALL_TO_PT_SETUP, this.mapFromUBall(0xA), q[0], q[1], END);
    return UA_NIP_WALK;
  }

  // PetSprite::MapNipperMasterToSlave 0x004CCC50 (vslot 0x59C)(master)
  mapNipperMasterToSlave(master) {
    const m = brainOf(master);
    if (m === null || m === undefined || !m.f4B9A) return 1;
    const ua = m.f4B34 ?? 0;
    if (ua === UA_NIP_WALK) return this.pickFrom2(1, 0xFF);
    const v = NIP_MASTER_TO_SLAVE[ua];
    if (v === undefined) {
      this.ev('log', '## WARNING: Unknown nip master animation: MapWrestlerMasterToSlave');
      return 0;
    }
    return v;
  }
}

// sp's GetBallPoint(sp's MapFromUBall(ball))
function ballPointOf(b, sp, ball) {
  const p = brainOf(sp);
  if (p === null || p === undefined) return b.getBallPoint(sp, ball);
  return p.getBallPoint(p.sprite, p.mapFromUBall(ball));
}

// ---------------------------------------------------------------------------------------- states
// StateMaltoscript::Execute 0x004A1020 (state 2)
function stateMaltoscript(b, enter, exit) {
  if (enter) {
    b.f3EA4 = b.f4B98;
    b.f4B7C = 0;
    b.f4911 = 0;
    b.f4B78 = 0;
    b.f3CE4 = b.f4B30;
    const p = brainOf(b.f4B30);
    b.f4B34 = (p !== null && p !== undefined && (p.f4B34 ?? 0) === b.f3E7C) ? b.f3E80 : b.f3E7C;
    // The partner copied its half from a goal that has none (startFaceToFaceMaltoscript): a dog plays the empty action 0, a
    // cat faults in PushStoredAction (0x0045B443). PORT: the cat's plan fails. [ORIG-BUG OB-610]
    if (b.f4B34 === -1 && b.adjSpecies === 0) { b.setPlanStepStatus(4); return; }
    if (b.f4B34 !== 0) b.pushUAction(b.f4B34);
  }
  if (exit) {
    b.stopAnySocialDiversion();
    b.f3CE4 = null;
    b.ev('fudger.setDriftTarget', FUDGER_ROTATION, 0);
    return;
  }
  b.ifOffscreenThenAnimateOnscreen();
  const p = brainOf(b.f4B30);
  const so = p !== null && p !== undefined ? p.getScriptDialogState() : 0;
  if (!b.f4B7C) {
    const me = b.getScriptDialogState();
    b.f4B7C = (me === 1 && so === 2) || (me === 2 && so === 1) ? 1 : 0;
    if (!b.f4B7C) {
      b.f4B78 += 1;
      if (b.f4B78 > 0x62) { b.setPlanStepStatus(4); return; }
    }
  }
  if (b.f4B7C && !(b.f4911 ?? 0) && so !== 1 && so !== 2) { b.setPlanStepStatus(4); return; }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(5)) {
    if (b.f4B30 === b.cursorSprite) b.lookAtUser();
    else b.setHeadTracking(1, b.f4B30, Math.abs(b.getSpriteRotation1(b.sprite)) > 0x60 ? 1 : 0, 0x9C4, 0);
  }
  if (b.cued(0x11)) {
    b.bio[1].increment(b.mapTraitToRange(0xF, 3, 6));
    b.bio[2].increment(b.mapTraitToRange(0xF, 1, 4));
    b.petzinfo.f38 = b.timeNow();
  }
  if (r & 1) {
    if (p !== null && p !== undefined && p.sm.cur === ST_MALTOSCRIPT) p.f4911 = 1;
    b.setPlanStepStatus(3);
  }
}

// StateContactee::Execute 0x00496740 (state 0x47)
function stateContactee(b, enter, exit) {
  if (enter) {
    b.f3EA4 = 0;
    b.f4B7C = 0;
    b.f4B78 = 0;
    b.f3C9C = b.f31F8;
    b.setHeadTracking(1, b.f4B20, 1, 0x9C4, 0);
    b.pushUAction(b.f4B34);
  }
  if (exit) { b.stopAnySocialDiversion(); return; }
  const [L, T, R, B] = b.getSpriteDrawRect1(b.sprite);
  const [p0, p1, p2, p3] = b.pet.run.playpen;
  if (L >= p2 || T >= p3 || R <= p0 || B <= p1 || b.f3C9C !== b.f31F8) { b.setPlanStepStatus(4); return; }
  const sp = b.f4B20;
  const o = brainOf(sp);
  const s = o !== null && o !== undefined ? o.sm.cur : -1;
  if (b.f3C98) {
    const g = b.getActiveGoalOf(sp);
    const p = g !== null && g !== undefined ? g.pt.plan : -1;
    if (!b.f4B7C && p === b.f3C94) b.f4B7C = 1;
    if ((b.f4B7C && p !== b.f3C94) || s === ST_CONTACTEE) { b.setPlanStepStatus(4); return; }
    if (b.f4B7C && p !== 0x38) { b.setPlanStepStatus(3); return; }
  } else {
    if (!b.f4B7C && s === b.f3C94) b.f4B7C = 1;
    if ((b.f4B7C && s !== b.f3C94) || s === ST_CONTACTEE) { b.setPlanStepStatus(4); return; }
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (!b.f3C98) {
    if (b.f3C94 === 0x46) {
      const [qx, qy] = ballPointOf(b, sp, 0x12);
      const [mx, my] = b.getBallPoint(b.sprite, b.mapFromUBall(10));
      if (roundDist(mx - qx, my - qy) < 0x1E) {
        b.f4AE0.place(qx, qy);
        b.setHeadTracking(1, b.f4AE0, 1, 0x9C4, 0);
        b.vm.headTrackAcuteness = 4;                             // +0x303C
        if (b.vm.layeredFramesRemaining(2) === 0) b.pushLayeredUAction(0x20A, 2, 2);
      } else {
        b.setHeadTracking(1, b.f4B20, 1, 0x9C4, 0);
        b.vm.headTrackAcuteness = 4;
      }
    }
    if (b.f3C94 === 0x4C) b.vm.headTrackAcuteness = 4;
  }
  if (r & 1) {
    b.f4B78 += 1;
    if (b.f4B78 > 10) { b.setPlanStepStatus(4); return; }
    b.pushUAction(b.f4B34);
    b.popScript();
  }
}

// ---------------------------------------------------------------------------------------- plans
// PlanGetFaceToFace::Execute 0x004F8040 (plan 0x1F)
function planGetFaceToFace(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    b.resetStack(0, 5);
    pt.f58 = 0;
    pt.f6C = pt.a30 >= 100 ? 1 : 0;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
  }
  const s = pt.step;
  if (s === 0 || s === 0x2C) {
    const [, d] = b.getAffinity(sp2);
    if (d[0] === 0) b.eyesMean();
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    if (s === 0) {
      b.f3D60 = b.f3E08;
      b.f3D6C = 0x20;
    } else {
      b.f3D60 = b.f3E08 * 2;
      b.f3DE8 = sp2;                                             // XTSmartPtr +0x3DDC
    }
    b.locomoteToSprite1(pt.p2);
  } else if (s === 4) {
    b.waitAndWatchSprite3(sp2, 1, 0);
    b.vm.headTrackAcuteness = 4;                                 // +0x303C
  } else if (s === 5) {
    if (b.getPetCurrentState1(sp2) === ST_CONTACTEE) {
      b.resetStack(1, 5);
      if (pt.f6C) rewardAndSucceed(b);
      else gm.setupGoToStep(pt, 0x14);
      return;
    }
    if (pt.f58 > 3) { gm.planFailure(); return; }
  } else if (s === 6) {
    pt.f58 += 1;
    gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 0x14) {
    const p = brainOf(sp2);
    const nose = p !== null && p !== undefined ? p.getNosePointIfFacingForward() : b.getSpriteLocation1(sp2);
    const d = pt.a30 === -2 ? 10 : pt.a30;
    const [x, y] = b.projectPointGivenRotation(nose, b.getSpriteRotation1(sp2), 0, d, 0);
    b.f4AF0.place(x, y);
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.f3DE8 = sp2;                                               // XTSmartPtr +0x3DDC
    if (b.isShelfHere()) {
      if (b.isSpriteJuxtaposedWithShelf1(sp2, 1) !== b.isSpriteJuxtaposedWithShelf1(b.sprite, 1)) b.f3D78 = 1;
    }
    b.locomoteToSprite1(b.f4AF0);
    b.f3D70 = 2;
    b.vm.headTrackAcuteness = 4;
  } else if (s === 0x18) {
    pt.goto = 0;
    b.lookForward();
    b.eyeTrackSprite1(sp2);
    b.resetDockingVariables0();
    const v = b.mapFromUBall(10);
    b.f3CB8 = v;
    b.f3C80 = v;
    if (pt.a30 === -2) {
      let [bx, by] = ballPointOf(b, sp2, 0x10);
      if (b.getSpriteRotation1(sp2) > 0) { b.f3C88 = 0x28; bx += 15; } else { b.f3C88 = -0x28; bx -= 15; }
      b.f4AF0.place(bx, by);
      b.f3B8C = sp2;                                             // XTSmartPtr +0x3B80
      b.f3B80 = sp2;
      b.f3B90 = sp2 !== null && sp2 !== undefined ? 3 : -1;
    } else b.f3C88 = b.rand2(0x78, 0x88);
    b.f3C78 = 0x14;
    b.bounceDockToSprite2(sp2, b.mapFromUBall(0x1D));
  } else if (s === 0x1B) {
    gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0x1C || s === 0x38) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    const [ok, q] = b.getOnscreenIfNeeded();
    if (!ok) { gm.setupGoToStep(pt, 0x2C); return; }
    b.resetLocomoteVariables0();
    b.f3DE8 = sp2;
    b.locomoteToPoint2(q[0], q[1]);
  } else if (s === 0x30) {
    const [L, , R] = b.getSpriteDrawRect1(b.sprite);
    const [p0, , p2] = b.pet.run.playpen;
    let bl = pt.a2c === 2;
    let t;
    if (pt.a30 === -2) {
      const mid = cDiv(p2 - p0, 2) + p0;
      bl = L > mid ? 1 : 0;
      t = crand(b.rng, 100) < bl ? 0x20 : -0x20;
    } else if (p2 - R < b.f3E08 && !bl) t = 0x40;
    else if (L - p0 < b.f3E08 && !bl) t = -0x40;
    else t = normAngle(b.getAngleBetweenSprites2(b.sprite, sp2) + 0x80);
    if (Math.abs(t - b.getSpriteRotation1(b.sprite)) < 0x19) { gm.setupGoToStep(pt, 0x34); return; }
    b.bounceToRotation1(t);
    if (before !== pt.plan) return;
    b.lookAtSprite1(sp2);
    b.vm.headTrackAcuteness = 4;
  } else if (s === 0x33) {
    if (pt.stepTicks14 <= 10) { gm.setupGoToStep(pt, 0x30); return; }
    gm.planFailure();
    return;
  } else if (s === 0x34) {
    const rel = b.getSpriteRelationship(sp2);
    let ua;
    if (!rel.f4) { ua = 1; b.eyesSad(); } else ua = rel.f0 <= 0x19 ? 0x1D4 : 0x10A;
    pt.f58 = 0;
    b.beContactedBySprite4(sp2, pt.a2c, ua, 1);
  } else if (s === 0x35) {
    if (b.isThisAPet(sp2)) {
      const o = b.getActiveGoalOf(sp2);
      if (o !== null && o !== undefined && o.pt.plan !== pt.plan) pt.f58 += 1;
    }
    if (pt.f58 > 5) { gm.planFailure(); return; }
  }
  petPlanTail(b, pt, before);
}

// PlanMaltoscript::Execute 0x004FCBA0 (plan 0x33)
function planMaltoscript(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) b.playMaltoUAction4(pt.a28, pt.a2c, pt.a30 !== 0, pt.sp2);
  else if (s === 4) { rewardAndSucceed(b); return; }
  planTail(b, pt, before);
}

// ---------------------------------------------------------------------------------------- goals
const IDLE_PAIRS = { 1: [0x137, 0x138], 2: [0x139, 0x13A], 3: [0x141, 0x142], 4: [0x143, 0x144], 5: [0x153, 0x154] };

// GoalIdleWithPet::Execute 0x004DEC00 (goal 0x2D): rand2(1, 5) every call
function goalIdleWithPetExecute(b, g) {
  g.f139 = 1;
  const ua = IDLE_PAIRS[b.rand2(1, 5)] ?? IDLE_PAIRS[1];
  b.standardFaceToFaceGoalLogic(g, ua[0], ua[1], 0x14);
}

// GoalDealWithEnemy::Execute 0x004D93D0 (goal 0x14): rand2(1, 3) every call
function goalDealWithEnemyExecute(b, g) {
  g.f139 = 1;
  const k = b.rand2(1, 3);
  const ua = k === 2 ? [0x13B, 0x13C] : (k === 3 ? [0x13D, 0x13E] : [0x13F, 0x140]);
  b.standardFaceToFaceGoalLogic(g, ua[0], ua[1], 0x32);
}

// GoalGreetPet::Execute 0x004DCDD0 (goal 0x22): crand(100) only for an enemy that is neither
function goalGreetPetExecute(b, g) {
  g.f139 = 1;
  const sp2 = g.sp2;
  const enemy = b.getSpriteRelationship(sp2).f8 === 0;
  let ua;
  if (b.amIAnAdultToYou(sp2)) ua = [0x15D, 0x15E];
  else if (b.amIAChildToYou(sp2)) ua = [0x15E, 0x15D];
  else if (enemy) ua = crand(b.rng, 100) < 0x32 ? [0x13B, 0x13C] : [0x13D, 0x13E];
  else ua = [0x133, 0x134];
  b.standardFaceToFaceGoalLogic(g, ua[0], ua[1], 0x32);
}

// GoalBondWithBuddy::Execute 0x004D5510 (goal 6)
function goalBondWithBuddyExecute(b, g) {
  g.f139 = 1;
  b.standardFaceToFaceGoalLogic(g, 0x16A, 0x16B, 0x14);
}

// ---------------------------------------------------------------------------------------- nipping
const partnerState = (b) => { const p = brainOf(b.f4B20); return p !== null && p !== undefined ? p.sm.cur : -1; };

// GetSpriteRelationship(+0x4B20).+8 == 0 -> 0x61; else crand(100) < 50 ? 0x61 : 0x5D
function nipRelUa(b) {
  if (b.getSpriteRelationship(b.f4B20).f8 === 0) return UA_HISS;
  return crand(b.rng, 100) < 0x32 ? UA_HISS : UA_PLAY_BOW;
}

function nipZfix(b) {
  const sp = b.f4B20;
  const p = brainOf(sp);
  if (p !== null && p !== undefined) { p.f3B80 = p.f3B8C = null; p.f3B90 = -1; }
  b.f3B80 = b.f3B8C = sp;
  b.f3B90 = sp !== null && sp !== undefined ? 2 : -1;
  b.f3B7C = 1;
}

function nipGiveUp(b) {
  const n = b.f4B78;
  return (crand(b.rng, 100) < 5 && n >= 2 && n <= 4) || (crand(b.rng, 100) < 0xA && n > 4);
}

// StateNipper::Execute 0x004CBE80 (state 0x4C)
function stateNipper(b, enter, exit) {
  const rng = b.rng;
  const sp = b.f4B20;
  if (enter) {
    b.f3EA4 = 0;
    b.lookForward();
    b.eyeTrackSprite1(sp);
    if (Math.abs(b.getSpriteRotation1(b.sprite)) > 0x40) nipZfix(b);
    b.f4B7C = 1;
    b.f4B34 = b.getNipperAction();
    b.pushUAction(nipRelUa(b));
    b.pushUAction(b.f4B34);
    b.f4B9A = 0;
    b.f4B9C = 0;
    b.f4B78 = 0;
  }
  if (exit) {
    if (b.f3B8C !== null && b.f3B8C !== undefined) b.f3B80 = b.f3B8C = null;
    b.f3B90 = -1;
    if (b.sm.next === ST_NIPPEE || b.sm.next === ST_NIP_TO_WRESTLE) return;
    b.cleanUpAfterNipping(0);
    return;
  }
  const ps = partnerState(b);
  if (!enter) {
    if (ps === ST_NIPPER) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.newState(ST_NIPPEE);
      return;
    }
    if (ps !== ST_NIPPEE) { b.cleanUpAfterNipping(1); return; }
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  b.f4B9C += 1;
  if (b.f4B9C === 2) {
    if (b.f4B34 === 0xFE || b.f4B34 === 0x100) b.f4B9A = 1;
  } else if (b.f4B9C === 3) {
    if ([0x102, 0x104, 0x106, UA_NIP_WALK].includes(b.f4B34)) b.f4B9A = 1;
  }
  if (!(r & 1)) return;
  if (nipGiveUp(b)) { b.cleanUpAfterNipping(1); return; }
  b.f4B34 = b.getNipperAction();
  if (crand(rng, 100) < 0x19 && !b.amIAnAdultToYou(sp) && !b.amIAChildToYou(sp)
      && b.f4B78 > 1 && ps !== ST_NIP_TO_WRESTLE) {
    b.f4B99 = 1;
    b.newState(ST_NIP_TO_WRESTLE);
    return;
  }
  b.pushUAction(b.f4B34);
  const [popped2] = b.popScript();
  if (!popped2) { b.f4B9C = 0; b.f4B78 += 1; }
}

// StateNippee::Execute 0x004CC320 (state 0x4D)
function stateNippee(b, enter, exit) {
  const rng = b.rng;
  const sp = b.f4B20;
  if (enter) {
    b.f3EA4 = 0;
    b.lookForward();
    b.eyeTrackSprite1(sp);
    if (Math.abs(b.getSpriteRotation1(b.sprite)) > 0x40) nipZfix(b);
    b.f4B7C = 1;
    b.f4B34 = b.mapNipperMasterToSlave(sp);
    if (b.f4B34 !== 0) {
      b.pushUAction(b.f4B34);
      b.pushUAction(nipRelUa(b));
    }
    b.f4B78 = 0;
  }
  if (exit) {
    b.f3B80 = b.f3B8C = null;
    b.f3B90 = -1;
    if (b.sm.next === ST_NIPPER || b.sm.next === ST_NIP_TO_WRESTLE) return;
    b.cleanUpAfterNipping(0);
    return;
  }
  const ps = partnerState(b);
  const p = brainOf(sp);
  const hasP = p !== null && p !== undefined;
  if (b.f4B34 === 1 && hasP && p.f4B9A) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    if (ps === ST_NIP_TO_WRESTLE) {
      b.f4B99 = 0;
      b.newState(ST_NIP_TO_WRESTLE);
      return;
    }
    b.f4B34 = b.mapNipperMasterToSlave(sp);
    b.pushUAction(b.f4B34);
    b.pushUAction(nipRelUa(b));
    p.f4B9A = 0;
  }
  if (ps !== ST_NIPPER && ps !== ST_NIP_TO_WRESTLE) { b.cleanUpAfterNipping(1); return; }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  if (nipGiveUp(b)) { b.cleanUpAfterNipping(1); return; }
  b.f4B34 = b.mapNipperMasterToSlave(sp);
  if (crand(rng, 100) < 0x19 && !b.amIAnAdultToYou(sp) && !b.amIAChildToYou(sp)
      && b.f4B34 !== 0 && ps !== ST_NIP_TO_WRESTLE) {
    if (hasP) p.detachSprites(-1, DETACH_ALL);
    b.newState(ST_NIPPER);
    return;
  }
  if (b.f4B34 !== 0) {
    b.pushUAction(b.f4B34);
    const [popped2] = b.popScript();
    if (popped2) return;
  }
  b.f4B78 += 1;
}

// StateNipToWrestle::Execute 0x004CC7B0 (state 0x4E)
function stateNipToWrestle(b, enter, exit) {
  const sp = b.f4B20;
  const ps = b.isThisAPet(sp) ? partnerState(b) : 0;
  if (enter) {
    b.f4989 = 1;
    b.f4990 = 0;
    b.f498C = 0;
    if (b.f4B99) {
      b.f4B9A = 0;
      const loc = b.getSpriteLocation1(sp);
      b.f3CA0 = [loc[0], loc[1]];
      const [x, y] = ballPointOf(b, sp, 0x10);
      b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(0x14), x, y, END);
      b.pushUAction(0x108);
    } else b.pushUAction(0x109);
  }
  if (exit) {
    b.ev('fudger.reset', FUDGER_ROTATION);
    if (b.sm.next === ST_WRESTLER || b.sm.next === ST_WRESTLEE) return;
    b.cleanUpAfterWrestling(0);
    return;
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (!b.f4B99) {
    if (ps === ST_WRESTLER) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.newState(ST_WRESTLEE);
      return;
    }
  } else {
    if (!b.f4B9A) {
      const [lx, ly] = b.getSpriteLocation1(sp);
      if (Math.abs(lx - b.f3CA0[0]) > 0x1E || Math.abs(ly - b.f3CA0[1]) > 0x1E) {
        b.cleanUpAfterWrestling(1);
        return;
      }
    }
    if (b.cued(2)) {
      b.f4B9A = 1;
      const p = brainOf(sp);
      const hasP = p !== null && p !== undefined;
      if (hasP) p.setFudgerNow(FUDGER_ROTATION, normAngle(b.getSpriteRotation1(b.sprite) - 0x80));
      const fb = hasP ? p.mapFromUBall(0x10) : -1;
      b.attachSprite(sp, b.mapFromUBall(0x14), 0, fb, null, 1, 0);
    }
  }
  if (r & 1) {
    b.f4B7C = 1;
    b.newState(b.f4B99 ? ST_WRESTLER : ST_WRESTLEE);
  }
}

// PlanNipAtPet::Execute 0x004FEF20 (plan 0x3D; byte table 0x004FF0E8)
function planNipAtPet(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    b.f4990 = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
  }
  const s = pt.step;
  if (s === 0) {
    if (!b.f4990) { gm.setupGoToStep(pt, 4); return; }
    pt.goto = 0;
    b.nipAtPet2(pt.sp2, 1);
  } else if (s === 4 || s === 0x2C) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    if (!b.f4990) { gm.setupGoToStep(pt, 0x2C); return; }
    pt.goto = 0x28;
    b.nipAtPet2(pt.sp2, 0);
  }
  petPlanTail(b, pt, before);
}

// GoalNipAtPet::Execute 0x004E29E0 (goal 0x41)
function goalNipAtPetExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 0) {
    if (g.f3C === 0) {
      b.detachSprites(-1, DETACH_ALL);
      b.setupFaceToFaceMaltoscript(g, 0x14, EV_NIP_AT_PET, PLAN_NIP_AT_PET);
    } else if (g.f3C === 1) {
      g.pt.plan = PLAN_NIP_AT_PET;
      g.pt.a28 = g.a28;
    }
  } else if (st === 3) {
    if (g.f3C !== 0) { g.status = 5; return; }
    b.gm.activeGoalToken().status = 0;
    g.f3C = 1;
    b.gm.updateGoals();
  } else if (st === 4) g.status = 5;
}

export const STATES = {
  [ST_MALTOSCRIPT]: stateMaltoscript, [ST_CONTACTEE]: stateContactee,
  [ST_NIPPER]: stateNipper, [ST_NIPPEE]: stateNippee, [ST_NIP_TO_WRESTLE]: stateNipToWrestle,
};
export const PLANS = {
  [PLAN_GET_FACE_TO_FACE]: planGetFaceToFace, [PLAN_MALTOSCRIPT]: planMaltoscript, [PLAN_NIP_AT_PET]: planNipAtPet,
};
export const GOAL_EXECUTES = {
  [GOAL_IDLE_WITH_PET]: goalIdleWithPetExecute,
  [GOAL_DEAL_WITH_ENEMY]: goalDealWithEnemyExecute,
  [GOAL_GREET_PET]: goalGreetPetExecute,
  [GOAL_BOND_WITH_BUDDY]: goalBondWithBuddyExecute,
  [GOAL_NIP_AT_PET]: goalNipAtPetExecute,
};
const OVERRIDES = ['amIAChildToYou'];

// After installGoalSocial
export function installGoalFace(cls, registries = {}) {
  const proto = cls.prototype;
  const src = FaceMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
