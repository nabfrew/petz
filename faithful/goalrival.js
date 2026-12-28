// Two pets at odds: function for
// function.
//
//   goals   0x53 GoalScarePet::Execute 0x004E7980, 0xB GoalCatFight::Execute 0x004D62A0,
//           0x62 GoalStealToy::Execute 0x004EBC80
//   plans   0x4E PlanScarePet::Execute 0x00504250, 0xB PlanCatFight::Execute 0x004F3540,
//           0x5E PlanStealToy::Execute 0x00508710
//   states  0x52 StateCatFighter 0x00495040, 0x53 StateCatFightee 0x004954C0, 0x54 StateCatFightEnd
//           0x00495B80, 0x39 StateStealToyAttempt 0x005196E0, 0x3A StateTugger 0x00518660
//   also    0x25 GoalGreetUser 0x004DD040, 1 GoalAdoptionKitFaceoff 0x004D40E0 / PlanAdoptionKitFaceoff
//           0x004F0540
//   pet     CatFight2 0x0048E5F0, CleanUpAfterCatFighting 0x00495C50, GetCatFighterAction
//           0x00495CC0, MapCatFighterMasterToSlave 0x00495D00, StealToyFromSprite1 0x0048FC20,
//           BounceDockToSpriteHeldBySprite2 0x0048E490

import { cRem, GoalToken } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed, PLAN_METASCRIPT, ST_BOUNCE_DOCK } from './goalexec.js';
import { brainOf } from './petsensors.js';
import { normAngle, pickFrom3, cdiv } from './locomote.js';
import { petPlanTail, PLAN_AMBUSH_PET } from './goalsocial.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)

export const ST_STEAL_TOY_ATTEMPT = 0x39;
export const ST_TUGGER = 0x3A;      // StateTugger 0x00518660
const ST_TUGGEE = 0x3B;             // StateTuggee 0x00518AC0 (pethand.js)
const ST_TUG_END = 0x3C;            // StateTugEnd 0x005193F0 (pethand.js)
export const ST_CAT_FIGHTER = 0x52;
export const ST_CAT_FIGHTEE = 0x53;
export const ST_CAT_FIGHT_END = 0x54;
export const PLAN_ADOPTION_KIT_FACEOFF = 1;
export const PLAN_CAT_FIGHT = 0xB;
const PLAN_GO_TO_SPRITE = 0x23;     // locomote planGoToSprite
export const PLAN_SCARE_PET = 0x4E;
export const PLAN_STEAL_TOY = 0x5E;
export const GOAL_ADOPTION_KIT_FACEOFF = 1;
export const GOAL_CAT_FIGHT = 0xB;
export const GOAL_GREET_USER = 0x25;
const GOAL_CHEW_ON_SPRITE = 0xF;
export const GOAL_SCARE_PET = 0x53;
export const GOAL_STEAL_TOY = 0x62;

const EV_SCARE_PET = 0x1E;
const EV_CAT_FIGHT = 0x29;
const EV_TOY_STOLEN = 0x2A;
const UA_HISS = 0x61;
const UA_SCARE = 0x1D5;
const UA_SCARED_WAIT = 0x1BE;
const UA_CAT_FIGHT_END = 0x111;
const UA_CAT_FIGHT_AFTER = 0x194;
const UA_STEAL_ATTEMPT = 0xD6;
const CAT_FIGHT_MASTER_TO_SLAVE = { 0x10B: 0x10E, 0x10C: 0x10F, 0x10D: 0x110 };
const DETACH_ALL = 0x29A;
const FUDGER_ROTATION = 0x1E0;
const FUDGER_20C8 = 0x20C8;

const has = (p) => p !== null && p !== undefined;
const partnerState = (b) => { const p = brainOf(b.f4B20); return has(p) ? p.sm.cur : -1; };

class RivalMixin {
  // PetSprite::CatFight2 0x0048E5F0 (vslot 0x650)(sp, bool)
  catFight2(sp, flag) {
    this.f4B20 = sp;
    this.f4B7C = 0;
    this.resetStack(0, 5);
    this.newState(flag ? ST_CAT_FIGHTER : ST_CAT_FIGHTEE);
  }

  // PetSprite::CleanUpAfterCatFighting 0x00495C50 (vslot 0x4A4)(bool)
  cleanUpAfterCatFighting(flag) {
    if (!this.f499C) return;
    this.f499C = 0;
    if (this.isThisAPet(this.getControlSprite())) this.detachSprites(-1, DETACH_ALL);
    if (flag) {
      this.resetStack(0, 5);
      this.setPlanStepStatus(3);
    }
  }

  // PetSprite::GetCatFighterAction 0x00495CC0 (vslot 0x4AC): +0x4B98 = 1; one crand(101)
  getCatFighterAction() {
    this.f4B98 = 1;
    const r = crand(this.rng, 0x65);
    if (r < 0x1E) return 0x10B;
    return r >= 0x3C ? 0x10D : 0x10C;
  }

  // PetSprite::MapCatFighterMasterToSlave 0x00495D00 (vslot 0x4A8)(master)
  mapCatFighterMasterToSlave(master) {
    const m = brainOf(master);
    if (!has(m) || !m.f4B98) return 0;
    m.f4B98 = 0;
    return CAT_FIGHT_MASTER_TO_SLAVE[m.f4B34 ?? 0] ?? 0;
  }

  // PetSprite::StealToyFromSprite1 0x0048FC20 (vslot 0x6F0)(sp)
  stealToyFromSprite1(sp) {
    this.resetStack(0, 5);
    this.f4B20 = sp;
    this.newState(ST_STEAL_TOY_ATTEMPT);
  }

  // PetSprite::BounceDockToSpriteHeldBySprite2 0x0048E490 (vslot 0x644)(sp, holder)
  bounceDockToSpriteHeldBySprite2(sp, holder) {
    this.f4B20 = sp;
    this.f4B30 = holder;
    this.resetStack(0, 5);
    this.newState(ST_BOUNCE_DOCK);
  }
}

// ---------------------------------------------------------------------------------------------
// ScarePet

// PlanScarePet's tail (0x005045DF)
function scareTail(b, pt, before) {
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    const sp2 = pt.sp2;
    const p = brainOf(sp2);
    if (b.isSpriteInContainer1(sp2) || b.isSpriteBeingHeldByCursor1(sp2) || (has(p) && p.f3E10)) {
      b.gm.planFailure();
      return;
    }
    if (pt.step > 0) {
      const o = b.getActiveGoalOf(sp2);
      if (!has(o) || o.pt.plan !== pt.plan) { b.gm.planFailure(); return; }
    }
  }
  planTail(b, pt, before);
}

// PlanScarePet 0.0 / 5.0's corner: one crand(100)
function scareCorner(b) {
  const [p0, p1, p2] = b.pet.run.playpen;
  const x = crand(b.rng, 100) < 0x32 ? p0 + 0x32 : p2 - 0x32;
  b.locomoteToPoint2(x, p1 + 0x14);
  b.eyesMean();
}

// PlanScarePet::Execute 0x00504250 (plan 0x4E; byte table 0x0050490C)
function planScarePet(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  const rng = b.rng;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
    b.pushEventTo(sp2, EV_SCARE_PET, EMPTY, b.sprite);
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3DE8 = sp2;                                              // XTSmartPtr +0x3DDC
    scareCorner(b);
  } else if (s === 4) {
    b.waitAndWatchSprite3(sp2, 1, 0);
  } else if (s === 6) {
    const o = b.getActiveGoalOf(sp2);
    if (has(o) && o.pt.step >= 0x30 && crand(rng, 100) < 0x32) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 8);
    } else gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    if (Math.abs(b.getSpriteRotation1(sp2)) > 0x32) { gm.planFailure(); return; }
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = b.f3E08;
    b.f3D6C = 0x20;
    b.f3D88 = 6;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 9) {
    if (b.getSpriteLocation1(b.sprite)[1] > b.getSpriteLocation1(sp2)[1]) { gm.planFailure(); return; }
  } else if (s === 0xC) {
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = 0;
    b.f3D6C = 0x20;
    b.f3D88 = 7;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0xD) {
    const r1 = b.getSpriteDrawRect1(sp2);
    const r2 = b.getSpriteDrawRect1(b.sprite);
    if (r2[0] < r1[2] && r2[1] < r1[3] && r2[2] > r1[0] && r2[3] > r1[1]) {
      b.resetStack(0, 5);
      gm.setupGoToStep(pt, 0x10);
      return;
    }
    if (b.getSpriteLocation1(b.sprite)[1] > b.getSpriteLocation1(sp2)[1]) { gm.planFailure(); return; }
  } else if (s === 0x10) {
    b.playUAction4(UA_SCARE, 0, sp2, sp2, true);
  } else if (s === 0x14) {
    b.resetLocomoteVariables0();
    b.f3DE8 = sp2;                                              // XTSmartPtr +0x3DDC (inlined =)
    b.f3D76 = 1;
    scareCorner(b);
  } else if (s === 0x18 || s === 0x38) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    b.resetLocomoteVariables0();
    b.f3D74 = crand(rng, 100) < 0x19 ? 1 : 0;
    const e = b.f3E08;
    const [p0, p1, p2, p3] = b.pet.run.playpen;
    const y = b.rand2(cdiv(p3 - p1, 2) + p1, p3 - e);
    const x = b.rand2(p0 + e, p2 - e);
    b.locomoteToPoint2(x, y);
  } else if (s === 0x2A) {
    if (Math.abs(b.getSpriteRotation1(b.sprite)) < 0x20) { gm.setupGoToStep(pt, 0x30); return; }
    pt.f50 = b.rand2(-0x20, 0x20);
  } else if (s === 0x2C) {
    b.lookForward();
    b.bounceToRotation1(pt.f50);
  } else if (s === 0x2F) {
    if (pt.stepTicks14 > 10) gm.planFailure();
    else gm.setupGoToStep(pt, 0x2C);
    return;
  } else if (s === 0x30) {
    b.playUAction4(UA_SCARED_WAIT, 0, sp2, sp2, true);
  } else if (s === 0x32) {
    const o = b.getActiveGoalOf(sp2);
    gm.setupGoToStep(pt, has(o) && o.pt.step > 0x13 ? 0x34 : 0x30);
    return;
  } else if (s === 0x34) {
    b.f3E39 = 0;
    b.waitAndWatchSprite3(sp2, 1, 0);
    b.eyesMean();
  } else if (s === 0x36) {
    if (crand(rng, 100) < 0x32) { gm.setupGoToStep(pt, 0x34); return; }
  }
  scareTail(b, pt, before);
}

// GoalScarePet::Execute 0x004E7980 (goal 0x53)
function goalScarePetExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_SCARE_PET;
    g.pt.a28 = g.a28;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// ---------------------------------------------------------------------------------------------
// CatFight

// GoalCatFight::Execute 0x004D62A0 (goal 0xB)
function goalCatFightExecute(b, g) {
  g.f139 = 0;
  const st = g.status;
  if (st === 0) {
    g.f138 = 1;
    if (g.a28 === 0 && g.a2c !== 0 && g.f3C === 0) g.f3C = 1;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_AMBUSH_PET;
      if (!b.isThisAPet(g.sp2) || g.sp2 === EMPTY) { g.status = 5; return; }
      const o = b.getActiveGoalOf(g.sp2);
      if (has(o) && o.goal === GOAL_CAT_FIGHT && o.a28 === g.a28) { g.status = 5; return; }
      g.pt.a28 = g.a28;
      g.pt.a2c = g.a2c;
    } else if (g.f3C === 1) {
      g.priority = 100;
      g.pt.plan = PLAN_CAT_FIGHT;
      g.pt.a28 = g.a28;
    } else if (g.f3C === 2) {
      b.gm.deleteAllGoalsBeyondIndex(0, false);
      g.priority = 0x62;
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = UA_CAT_FIGHT_AFTER;
      g.pt.a2c = 0;
      g.pt.a30 = 0;
    }
    return;
  }
  if (st === 3) {
    if (g.f3C === 1 || (g.f3C === 0 && g.pt.a2c !== 0)) {
      g.f3C += 1;
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
      return;
    }
    g.status = 5;
    return;
  }
  if (st === 4) g.status = 5;
}

// PlanCatFight::Execute 0x004F3540 (plan 0xB; byte table 0x004F3744)
function planCatFight(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    b.f499C = 1;
    if (pt.a28 === 0) { gm.setupGoToStep(pt, 0x28); return; }
  }
  const s = pt.step;
  if (s === 0) {
    if (b.vm.startPose !== b.mapFromUNeutral(0x10)) { gm.planFailure(); return; }
    if (!b.f499C) { gm.setupGoToStep(pt, 4); return; }
    pt.goto = 0;
    b.pushEventTo(pt.sp2, EV_CAT_FIGHT, EMPTY, b.sprite);
    b.catFight2(pt.sp2, 1);
  } else if (s === 4 || s === 0x2C) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x28) {
    if (!b.f499C) { gm.setupGoToStep(pt, 0x2C); return; }
    b.catFight2(pt.sp2, 0);
  }
  petPlanTail(b, pt, before);
}

// ResetLayeredAction(0) (vslot 0xB4) before the fight states' MapAndPlayPetSound
const fightHiss = (b) => b.vm.resetLayeredAction(0);

// StateCatFighter::Execute 0x00495040 (state 0x52)
function stateCatFighter(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f3EA4 = 0;
    b.f4B98 = 0;
    b.lookForward();
    if (!b.f4B7C) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      const sp = b.f4B20;
      const p = brainOf(sp);
      const fb = has(p) ? p.mapFromUBall(0x10) : -1;
      b.attachSprite(sp, b.mapFromUBall(0x14), 0, fb, null, 1, 0);
      fightHiss(b);
      b.mapAndPlayPetSound(b.pickFrom2(0x20, 0x18));
    }
    b.f4B7C = 1;
    b.f4B34 = b.getCatFighterAction();
    b.f4BA0 = 0;
    b.f4B78 = 0;
    b.f49A0 = 0;
    b.f4B9C = b.rand2(-1, 1);
    b.pushUAction(UA_HISS);
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (b.sm.next === ST_CAT_FIGHTEE || b.sm.next === ST_CAT_FIGHT_END) return;
    b.cleanUpAfterCatFighting(0);
    return;
  }
  if (!enter) {
    const ps = partnerState(b);
    if (ps === ST_CAT_FIGHTER) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.newState(ST_CAT_FIGHTEE);
      return;
    }
    if (ps !== ST_CAT_FIGHTEE) { b.newState(ST_CAT_FIGHT_END); return; }
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  b.f49A0 = 5;
  if (crand(rng, 100) < 0xA) {
    fightHiss(b);
    b.mapAndPlayPetSound(pickFrom3(b, 0x37, 0x38, 0x18));
  }
  if (!(r & 1)) return;
  const rc = b.getSpriteDrawRect1(b.sprite);
  const [px0, py0, px1, py1] = b.pet.run.playpen;
  if (rc[0] < px0 || rc[2] > px1 || rc[1] < py0 || rc[3] > py1) b.f4BA0 += 1;
  if ((crand(rng, 100) < 0x32 || b.f4BA0 > 2) && b.f4B78 > 3) { b.newState(ST_CAT_FIGHT_END); return; }
  const [x0] = b.getSpriteLocation1(b.sprite);
  const b0 = rc[3];
  const sp = b.f4B20;
  const [x1] = b.getSpriteLocation1(sp);
  const b1 = b.getSpriteDrawRect1(sp)[3];
  if (b.isPointAboveHorizon1(x0, b0) && b.isPointAboveHorizon1(x1, b1)) { b.newState(ST_CAT_FIGHT_END); return; }
  b.f4B34 = b.getCatFighterAction();
  if (b.f4B9C !== 0) b.f4B9C = b.pickFrom2(-1, 1);
  b.pushUAction(b.f4B34);
  const [popped2] = b.popScript();
  if (!popped2) b.f4B78 += 1;
}

// StateCatFightee's script end with nothing held (0x004956F2..0x004959AD)
function fighteeGrabToy(b) {
  const run = b.pet.run;
  const r1 = b.getSpriteDrawRect1(b.f4B20);
  const r2 = b.spriteRect(b.sprite);
  const L = Math.min(r2[0], r1[0]), T = Math.min(r2[1], r1[1]);
  const R = Math.max(r2[2], r1[2]), B = Math.max(r2[3], r1[3]);
  for (const t of b.getAllToys(null, true, true)) {
    if (t === null || t === undefined) continue;
    const [x, y] = b.getSpriteLocation1(t);
    if (!(L <= x && x < R && T <= y && y < B)) continue;
    const kase = b.caseSprite();
    if (b.isShelfHere() && kase !== null && b.hostAlpoOf(t) === kase && !b.isShelfMinimized()) {
      b.moveSpriteToHere(t);
      const vx = b.rand2(-0x14, 0x14);
      const vy = b.rand2(-0x14, 0x14);
      run.case.setVelocity(vx, vy);                          // g_Case vslot 0x29C
      run.case.playCaseSound(run, crand(b.rng, 7) + 5);      // g_Case vslot 0x2A8
    }
    if (b.isSpriteDirectlyInArea(t)) {
      b.attachSprite(t, b.mapFromUBall(3), 0, -1, null, 1, 0);
      b.setUsed(t);
      return;
    }
  }
}

// StateCatFightee::Execute 0x004954C0 (state 0x53)
function stateCatFightee(b, enter, exit) {
  const rng = b.rng;
  const sp = b.f4B20;
  const p = brainOf(sp);
  if (enter) {
    b.f3EA4 = 0;
    b.f4B78 = 0;
    b.lookForward();
    if (!b.f4B7C) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.setFudgerNow(FUDGER_ROTATION, normAngle((has(p) ? p.f31F8 : 0) + 0x40));
      fightHiss(b);
      b.mapAndPlayPetSound(b.pickFrom2(0x20, 0x18));
    }
    b.f4B7C = 1;
    b.f4B34 = b.mapCatFighterMasterToSlave(sp);
    if (b.f4B34 !== 0) {
      b.pushUAction(b.f4B34);
      b.pushUAction(UA_HISS);
    }
  }
  if (exit) {
    if (b.sm.next === ST_CAT_FIGHTER || b.sm.next === ST_CAT_FIGHT_END) return;
    b.cleanUpAfterCatFighting(0);
    return;
  }
  if (has(b.getControlSprite()) && crand(rng, 100) < 0x19) b.detachSprites(0x12C, DETACH_ALL);
  if (partnerState(b) !== ST_CAT_FIGHTER) { b.newState(ST_CAT_FIGHT_END); return; }
  const a = has(p) ? (p.f49A0 ?? 0) : 0;
  if (a !== 0) b.setFudgerNow(FUDGER_ROTATION, normAngle(b.f31F8 + a));
  const [popped, r] = b.popScript();
  if (popped) return;
  if (crand(rng, 100) < 0xA) {
    fightHiss(b);
    b.mapAndPlayPetSound(pickFrom3(b, 0x37, 0x38, 0x18));
  }
  if (!(r & 1)) return;
  if (!has(b.getControlSprite())) fighteeGrabToy(b);
  b.f4B34 = b.mapCatFighterMasterToSlave(sp);
  if (crand(rng, 100) < 0x19 && b.f4B34 !== 0) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    if (has(p)) p.detachSprites(-1, DETACH_ALL);
    const fb = has(p) ? p.mapFromUBall(0x10) : -1;
    b.attachSprite(sp, b.mapFromUBall(0x14), 0, fb, null, 1, 0);
    b.newState(ST_CAT_FIGHTER);
    return;
  }
  if (b.f4B34 !== 0) {
    b.pushUAction(b.f4B34);
    const [popped2] = b.popScript();
    if (popped2) return;
  }
  b.f4B78 += 1;
}

// StateCatFightEnd::Execute 0x00495B80 (state 0x54)
function stateCatFightEnd(b, enter, exit) {
  if (enter) {
    b.detachSprites(-1, DETACH_ALL);
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
    b.pushUAction(UA_CAT_FIGHT_END);
    fightHiss(b);
    b.mapAndPlayPetSound(b.pickFrom2(0x20, 0x18));
  }
  if (exit) { b.cleanUpAfterCatFighting(1); return; }
  const [popped, r] = b.popScript();
  if (!popped && (r & 1)) b.cleanUpAfterCatFighting(1);
}

// ---------------------------------------------------------------------------------------------
// StealToy

// GoalStealToy::Execute 0x004EBC80 (goal 0x62)
function goalStealToyExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 0) g.pt.plan = PLAN_STEAL_TOY;
  else if (st === 3) g.status = 5;
  else if (st === 4) {
    g.status = 5;
    if (b.isSpriteBeingHeldByCursor1(g.sp1)) return;
    b.gm.addGoal(new GoalToken(GOAL_CHEW_ON_SPRITE, g.priority, g.sp1, EMPTY, -1, -1, -1));
  }
}

// PlanStealToy::Execute 0x00508710 (plan 0x5E; byte table 0x00508998 from step 8)
function planStealToy(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  if (pt.status === 0) {
    pt.status = 1;
    gm.setupGoToStep(pt, 8);
    return;
  }
  const s = pt.step;
  if (s === 8) {
    b.resetLocomoteVariables0();
    b.setFudgerNow(FUDGER_20C8, 100);
    b.f3CB8 = b.mapFromUBall(0x17);
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 9) {
    if (b.f3D8C === 1) { gm.setupGoToStep(pt, 0xC); return; }
  } else if (s === 0xA) {
    gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0xC) {
    pt.goto = 8;
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(0x17);
    b.blendDockToSprite1(b.f4AE0);
  } else if (s === 0xE) {
    gm.setupGoToStep(pt, 0x18);
    return;
  } else if (s === 0xF) {
    gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0x14) {
    pt.goto = 8;
    b.resetDockingVariables0();
    b.f3CB8 = b.mapFromUBall(0x17);
    b.f3C78 = 0x19;
    b.f3C88 = 0x80;
    b.f3C84 = -1;
    b.bounceDockToSpriteHeldBySprite2(pt.sp1, pt.sp2);
  } else if (s === 0x17) {
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0x18) {
    pt.goto = 0x1C;
    b.stealToyFromSprite1(pt.sp2);
  } else if (s === 0x1C) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && b.isSpriteInContainer1(pt.sp1)) { gm.planFailure(); return; }
  planTail(b, pt, before);
}

// StateStealToyAttempt::Execute 0x005196E0 (state 0x39)
function stateStealToyAttempt(b, enter, exit) {
  const sp = b.f4B20;
  const p = brainOf(sp);
  if (enter) {
    b.f4AC0 = has(p) ? (p.vmSprite330C() ?? null) : null;
    if (b.f4AC0 === null) { b.setPlanStepStatus(4); return; }
    b.setHeadTracking(1, b.f4AC0, 1, 0x9C4, 0);
    b.vm.headTrackAcuteness = 4;                                  // +0x303C
    b.pushUAction(UA_STEAL_ATTEMPT);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const toy = b.f4AC0;
  if ((has(p) ? (p.vmSprite330C() ?? null) : null) !== toy) { b.setPlanStepStatus(4); return; }
  if (!(r & 1)) return;
  if (b.isPositionSafeToAttachSprite(toy, b.mapFromUBall(3), 0x1E)) {
    if (has(p)) p.detachSprites(-1, DETACH_ALL);
    b.attachSprite(toy, b.mapFromUBall(3), 1, -1, sp, 1, 0);
    b.setUsed(toy);
    b.pushEventTo(sp, EV_TOY_STOLEN, toy, b.sprite);
    b.newState(ST_TUGGER);
    return;
  }
  b.setPlanStepStatus(4);
}

// goalface's nipZfix: the partner's XTSmartPtr +0x3B80 emptied, +0x3B90 = -1; this pet's = +0x4B20
function tugZfix(b) {
  const sp = b.f4B20;
  const p = brainOf(sp);
  if (has(p)) { p.f3B80 = p.f3B8C = null; p.f3B90 = -1; }
  b.f3B80 = b.f3B8C = sp;
  b.f3B90 = has(sp) ? 2 : -1;
  b.f3B7C = 1;
}

// StateTugger::Execute 0x00518660 (state 0x3A). The held toy turns with the head: +0x3CC0
// (GetFreeBallToAttachTo's angle) + +0x320C (the next BallState's head rotation).
function stateTugger(b, enter, exit) {
  const sp = b.f4B20;
  const p = brainOf(sp);
  if (enter) {
    b.gm.setGoalProcessing(false);
    b.f3EA4 = 0;
    b.f4970 = 1;
    b.lookForward();
    b.eyeTrackSprite1(sp);
    if (Math.abs(b.getSpriteRotation1(b.sprite)) > 0x40) tugZfix(b);
    b.pushUAction(UA_HISS);
    b.f4B34 = 0xCD;
    b.pushUAction(0xCD);
    b.mapAndPlayPetSound(0x26);
  }
  if (exit) {
    if (has(b.f3B8C)) b.f3B80 = b.f3B8C = null;
    b.f3B90 = -1;
    if (b.sm.next === ST_TUGGEE || b.sm.next === ST_TUG_END) return;
    b.cleanUpAfterTugging(0);
    return;
  }
  if (crand(b.rng, 100) < 0x19) b.mapAndPlayPetSound(0x26);
  const held = b.vmSprite330C() ?? null;
  if (held !== null && b.getAdjValueOf(held, 5) === 100) {
    const a = normAngle(b.getSpriteRotation1(b.sprite) + (b.f3CC0 ?? 0) + b.vm.nbs.head[0]);
    b.ev('sprite.setXYZRotation', held, 0x29A, a, 0x29A, 1);
    const t = held !== null && typeof held === 'object' ? b.pet.run.beh[held.id] : null;
    if (t && t.body) t.body(held).setXyzRotation(0x29A, a, 0x29A, true);
  }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (!enter) {
    const ps = partnerState(b);
    if (ps === ST_TUGGER) {
      b.resetStack(2, 5);
      b.supressNextAutoTransition();
      b.f4B34 = 0xCF;
      b.pushUAction(0xCF);
      b.newState(ST_TUGGEE);
      return;
    }
    if (ps !== ST_TUGGEE) {
      b.f4B34 = crand(b.rng, 100) < 0x32 ? 0xD5 : 1;
      b.newState(ST_TUG_END);
      return;
    }
  }
  const pa = has(p) ? (p.f4B34 ?? 0) : 0;
  if ((pa === 0xDB && b.f4B34 !== 0xD9) || (pa === 0xDC && b.f4B34 !== 0xDA)) {
    b.resetStack(2, 5);
    b.supressNextAutoTransition();
  }
  if (r & 1) {
    if (pa === 0xDB) b.f4B34 = 0xD9;
    else if (pa === 0xDC) b.f4B34 = 0xDA;
    else b.f4B34 = crand(b.rng, 100) < 0x32 ? 0xCE : 0xCD;
    b.pushUAction(b.f4B34);
    b.popScript();
  }
}

// ---------------------------------------------------------------------------------------------
// Leftovers of EventPet / the event goals: GreetUser, AdoptionKitFaceoff

// GoalGreetUser::Execute 0x004DD040 (goal 0x25); mode 1's a28 = shl30 ? 0x18E : 0x258 (sic: a byte-only
// `and dl, 0x36` on -1)
function goalGreetUserExecute(b, g) {
  g.f139 = 1;
  const st = g.status;
  if (st === 0) {
    g.f138 = 1;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_GO_TO_SPRITE;
      g.pt.sp1 = b.cursorSprite;
      g.pt.a28 = 0;
      g.pt.a2c = b.f3E08;
      g.pt.a30 = 1;
    } else if (g.f3C === 1) {
      g.pt.plan = PLAN_METASCRIPT;
      g.pt.a28 = b.shl30() ? 0x18E : 0x258;
      g.pt.a2c = 1;
      g.pt.a30 = 1;
    }
    return;
  }
  if (st > 2 && st <= 4) {
    if (g.f3C < 1) {
      g.f3C += 1;
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
      return;
    }
    g.status = 5;
  }
}

// GoalAdoptionKitFaceoff::Execute 0x004D40E0 (goal 1)
function goalAdoptionKitFaceoffExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) g.pt.plan = PLAN_ADOPTION_KIT_FACEOFF;
  else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// PlanAdoptionKitFaceoff::Execute 0x004F0540 (plan 1; byte table 0x004F0768)
function planAdoptionKitFaceoff(b, pt) {
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    const [x, y] = b.getSpriteLocation1(sp2);
    b.f3D6C = 0x80;
    b.f3DE8 = sp2;
    b.locomoteToPoint2(x + 0xC8, y + 0x64);
    if (before !== pt.plan) return;
    b.lookAtSprite1(sp2);
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 8) {
    b.playUAction4(0x261, 0, sp2, sp2, true);
  } else if (s === 0xA) {
    if (crand(b.rng, 100) < 0x4B) { b.gm.setupGoToStep(pt, 8); return; }
  } else if (s === 0xC) {
    rewardAndSucceed(b);
    return;
  }
  planTail(b, pt, before);
}

export const STATES = {
  [ST_CAT_FIGHTER]: stateCatFighter, [ST_CAT_FIGHTEE]: stateCatFightee,
  [ST_CAT_FIGHT_END]: stateCatFightEnd, [ST_STEAL_TOY_ATTEMPT]: stateStealToyAttempt,
  [ST_TUGGER]: stateTugger,
};
export const PLANS = {
  [PLAN_ADOPTION_KIT_FACEOFF]: planAdoptionKitFaceoff,
  [PLAN_SCARE_PET]: planScarePet, [PLAN_CAT_FIGHT]: planCatFight, [PLAN_STEAL_TOY]: planStealToy,
};
export const GOAL_EXECUTES = {
  [GOAL_SCARE_PET]: goalScarePetExecute,
  [GOAL_CAT_FIGHT]: goalCatFightExecute,
  [GOAL_STEAL_TOY]: goalStealToyExecute,
  [GOAL_ADOPTION_KIT_FACEOFF]: goalAdoptionKitFaceoffExecute,
};
// Registered by goaltricks, not here; this module's self-test registers it for its own run.
export const HELD_BACK_GOALS = { [GOAL_GREET_USER]: goalGreetUserExecute };
export const HELD_BACK_PLANS = {};
const OVERRIDES = [];

// After installGoalFace
export function installGoalRival(cls, registries = {}) {
  const proto = cls.prototype;
  const src = RivalMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
