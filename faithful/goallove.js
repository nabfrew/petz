// Love: function for function.
//
//   goals   4 GoalBattEyes::Execute 0x004D4C20, 0xD GoalChaseFlirt::Execute 0x004D78C0,
//           0x10 GoalCircleTogether::Execute 0x004D88A0, 0x32 GoalLickNoses::Execute 0x004DFEB0,
//           0x35 GoalLookAtLover::Execute 0x004E0200, 0x36 GoalLoveEyes::Execute 0x004E03F0,
//           0x51 GoalRunAwayFlirt::Execute 0x004E6DF0, 0x39 GoalMate::Execute 0x004E1030,
//           0x48 GoalPostMating::Execute 0x004E44D0
//   plans   4 PlanBattEyes::Execute 0x004F10B0, 0xE PlanChaseFlirt::Execute 0x004F3E50,
//           0x11 PlanCircleTogether::Execute 0x004F4AB0, 0x31 PlanLookAtLover::Execute 0x004FC2B0,
//           0x4C PlanRunAwayFlirt::Execute 0x005036D0, 0x35 PlanMate::Execute 0x004FCFF0,
//           0x44 PlanPostMating::Execute 0x00501E80
//   states  0x48 StateConceive::Execute 0x004C71E0
//   pet     GimmeSpace0 0x0048E9B0, EyesPleased 0x005307E0, Conceive2 0x0048E700,
//           PetSprite::Mate 0x0051C1D0 (breeding.js)

import { cRem, GoalToken, rand2 } from './goalmanager.js';
import { crand, planTail, rewardAndSucceed } from './goalexec.js';
import { brainOf } from './petsensors.js';
import { pickFrom2, pickFrom3, normAngle, cdiv } from './locomote.js';
import { mate as breedMate, ancestryOf } from './breeding.js';
import { hartOf } from './hart.js';

const EMPTY = null;                 // g_EmptySprite (as in petbrain)

export const ST_GIMME_SPACE = 0x0B; // StateGimmeSpace 0x004A6A00 (pethand.js)
export const ST_CONCEIVE = 0x48;    // StateConceive 0x004C71E0
export const PLAN_BATT_EYES = 4;
export const PLAN_CHASE_FLIRT = 0xE;
export const PLAN_CIRCLE_TOGETHER = 0x11;
export const PLAN_LOOK_AT_LOVER = 0x31;
export const PLAN_MATE = 0x35;
export const PLAN_POST_MATING = 0x44;
export const PLAN_RUN_AWAY_FLIRT = 0x4C;
export const GOAL_BATT_EYES = 4;
export const GOAL_CHASE_FLIRT = 0xD;
export const GOAL_CIRCLE_TOGETHER = 0x10;
export const GOAL_LICK_NOSES = 0x32;
export const GOAL_LOOK_AT_LOVER = 0x35;
export const GOAL_LOVE_EYES = 0x36;
export const GOAL_MATE = 0x39;
export const GOAL_POST_MATING = 0x48;
export const GOAL_RUN_AWAY_FLIRT = 0x51;

const UA_FLIRT_LOOK = 0x1D6;
const UA_FLIRT_BATT = 0x1D7;
const UA_FLIRT_CHASE = 0x1FA;
const UA_FLIRT_COY = 0x1DC;
const UA_FLIRT_WALK = 0x5E;
const UA_LOVE_EYES = [0x149, 0x14A];
const UA_LICK_NOSES = [0x135, 0x136];
const UA_MATE_WAIT = 0x1D8;
const UA_MATE_MALTO = [0x14F, 0x150];
const UA_MATE_SNIFF = 0x185;
const UA_CONCEIVE_EXIT = 4;
const DETACH_ALL = 0x29A;

const has = (p) => p !== null && p !== undefined;
const phase = (pt) => cRem(pt.step, 4);
const other = (b, sp) => (sp === b.sprite ? b : brainOf(sp));

class LoveMixin {
  // PetSprite::GimmeSpace0 0x0048E9B0 (vslot 0x67C): ResetStack(0, 5), NewState(0xB)
  gimmeSpace0() {
    this.resetStack(0, 5);
    this.newState(ST_GIMME_SPACE);
  }

  // CharacterSprite::EyesPleased 0x005307E0 (vslot 0x3D0)
  eyesPleased() { this.ev('eyes', 'pleased'); }

  // vslot 0x84 ResetStack(kind, keep) on another pet
  resetStackOf(sp, kind, keep) {
    const o = other(this, sp);
    if (has(o)) o.resetStack(kind, keep);
  }

  // sp's GoalManager vslot 0x10 AddGoal(tok)
  addGoalTo(sp, tok) {
    const o = other(this, sp);
    if (has(o) && has(o.gm)) o.gm.addGoal(tok);
  }

  // PetSprite::Conceive2 0x0048E700 (vslot 0x65C)(ua, sp): +0x4B30 = sp, +0x4B34 = ua,
  // ResetStack(0, 5), NewState(0x48)
  conceive2(ua, sp) {
    this.f4B30 = sp;
    this.f4B34 = ua;
    this.resetStack(0, 5);
    this.newState(ST_CONCEIVE);
  }
}
const OVERRIDES = ['gimmeSpace0'];

// ---------------------------------------------------------------------------------------------
// courtship: the goals

function flipIfPartner(b, g, goal, field) {
  const o = b.getActiveGoalOf(g.sp2);
  if (has(o) && o.goal === goal && o[field] === g[field]) g[field] = o[field] === 0 ? 1 : 0;
}

// GoalBattEyes::Execute 0x004D4C20
function goalBattEyesExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.pt.plan = PLAN_BATT_EYES;
    flipIfPartner(b, g, GOAL_BATT_EYES, 'a2c');
    g.pt.a28 = g.a28; g.pt.a2c = g.a2c; g.pt.a30 = g.a30;
  } else if (g.status > 2 && g.status < 5) g.status = 5;
}

// GoalChaseFlirt::Execute 0x004D78C0
function goalChaseFlirtExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 0;
    g.pt.plan = PLAN_CHASE_FLIRT;
    flipIfPartner(b, g, GOAL_CHASE_FLIRT, 'a28');
    g.pt.a28 = g.a28;
  } else if (g.status === 3 || g.status === 4) g.status = 5;
}

// GoalRunAwayFlirt::Execute 0x004E6DF0
function goalRunAwayFlirtExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_RUN_AWAY_FLIRT;
    flipIfPartner(b, g, GOAL_RUN_AWAY_FLIRT, 'a28');
    g.pt.a28 = g.a28;
  } else if (g.status === 3 || g.status === 4) g.status = 5;
}

// GoalLookAtLover::Execute 0x004E0200
function goalLookAtLoverExecute(b, g) {
  g.f139 = 1;
  flipIfPartner(b, g, GOAL_LOOK_AT_LOVER, 'a28');
  g.pt.a28 = g.a28;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_LOOK_AT_LOVER;
  } else if (g.status > 2 && g.status < 5) g.status = 5;
}

// GoalCircleTogether::Execute 0x004D88A0: rand2(8, 12) [draw] when a2c is -1
function goalCircleTogetherExecute(b, g) {
  g.f139 = 1;
  if (g.status === 0) {
    b.eyesPleased();
    g.f138 = 0;
    g.pt.a28 = g.a28;
    g.pt.plan = PLAN_CIRCLE_TOGETHER;
    g.pt.a2c = g.a2c === -1 ? rand2(b, 8, 0xC) : g.a2c;
    g.pt.a30 = g.a30;
    g.pt.f58 = 0;
  } else if (g.status > 2 && g.status < 5) g.status = 5;
}

// GoalLoveEyes::Execute 0x004E03F0
function goalLoveEyesExecute(b, g) {
  g.f139 = 1;
  b.standardFaceToFaceGoalLogic(g, UA_LOVE_EYES[0], UA_LOVE_EYES[1], 0x14);
}

// GoalLickNoses::Execute 0x004DFEB0
function goalLickNosesExecute(b, g) {
  g.f139 = 1;
  b.standardFaceToFaceGoalLogic(g, UA_LICK_NOSES[0], UA_LICK_NOSES[1], 0);
}

// ---------------------------------------------------------------------------------------------
// courtship: the plans

function givePartner(b, pt, goal, sameSp, a28, a2c, a30) {
  const pr = b.gm.activeGoalToken().priority;
  b.addGoalTo(pt.sp2, new GoalToken(goal, pr, sameSp ? b.sprite : EMPTY, b.sprite, a28, a2c, a30));
}
const partnerGoal = (b, pt) => b.getActiveGoalOf(pt.sp2);

// PlanBattEyes::Execute 0x004F10B0 (no draws)
function planBattEyes(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) {
      if (pt.a2c === 1) {
        givePartner(b, pt, GOAL_BATT_EYES, false, 1, 0, 0);
        pt.step = 0;
      } else pt.step = 0x18;
    } else pt.step = 0;
  }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.f3D74 = 0;
    b.f3D60 = b.f3E08 * 2;
    b.f3D84 = 5;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 4) b.gimmeSpace0();
  else if (s === 6) {
    gm.setupGoToStep(pt, pt.a28 === 1 && pt.a2c === 1 ? 0x14 : 8);
    return;
  } else if (s === 8 || s === 0xC) {
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_BATT, 0, pt.sp1, sp2, true);
  } else if (s === 0x10) {
    if (pt.a28 === 1 && pt.a2c === 1) b.resetStackOf(sp2, 0, 5);
    rewardAndSucceed(b);
    return;
  } else if (s === 0x14) {
    pt.goto = 0;
    b.waitAndWatchSprite3(sp2, 0x1B, 1);
  } else if (s === 0x15) {
    const o = partnerGoal(b, pt);
    if (has(o) && o.pt.plan === pt.plan) { gm.setupGoToStep(pt, 8); return; }
    if (pt.stepTicks14 > 8) { gm.setupGoToStep(pt, 0x10); return; }
  } else if (s === 0x18) {
    pt.goto = 0x18;
    b.waitAndWatchSprite3(sp2, 0x1B, 1);
  } else if (s === 0x19) {
    const o = partnerGoal(b, pt);
    if (has(o) && o.pt.plan === pt.plan && o.pt.step >= 8) { gm.setupGoToStep(pt, 8); return; }
    if (pt.stepTicks14 > 10) { gm.setupGoToStep(pt, 0x10); return; }
  } else if (s === 0x1A) {
    gm.setupGoToStep(pt, 0x18);
    return;
  }
  if (before !== pt.plan) return;
  if (phase(pt) === 1 && pt.a28 === 1) {
    const o = partnerGoal(b, pt);
    if (!has(o) || o.pt.plan !== pt.plan) {
      b.resetStackOf(sp2, 0, 5);
      gm.planFailure();
      return;
    }
  }
  planTail(b, pt, before);
}

// PlanChaseFlirt::Execute 0x004F3E50: 3.0 PickFrom3(0x1B, 8, 0x1F) [draw]
function planChaseFlirt(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) b.gimmeSpace0();
  else if (s === 4) {
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_LOOK, 0, pt.sp1, sp2, true);
  } else if (s === 8) b.playUAction4(UA_FLIRT_BATT, 0, pt.sp1, sp2, true);
  else if (s === 9 || s === 0x11) {
    const o = partnerGoal(b, pt);
    if (has(o) && o.goal === GOAL_RUN_AWAY_FLIRT && o.pt.step >= (s === 9 ? 0x10 : 0x20)) {
      b.resetStack(1, 5);
      gm.setupGoToStep(pt, 0xC);
      return;
    }
  } else if (s === 0xA) {
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0xC) {
    b.resetLocomoteVariables0();
    b.f3DE8 = sp2;
    b.f3D6C = 0x20;
    b.f3D78 = 1;
    b.f3D84 = pickFrom3(b, 0x1B, 8, 0x1F);
    b.locomoteToSprite1(pt.p2);
    b.pushUAction(UA_FLIRT_WALK);
  } else if (s === 0x10) {
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_CHASE, 0, pt.sp1, sp2, true);
    if (before !== pt.plan) return;
  } else if (s === 0x12) {
    const o = partnerGoal(b, pt);
    gm.setupGoToStep(pt, has(o) && o.goal === GOAL_RUN_AWAY_FLIRT ? 0x10 : 0x14);
    return;
  } else if (s === 0x14) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (phase(pt) === 1) {
    const o = partnerGoal(b, pt);
    if (!has(o) || o.pt.plan !== PLAN_RUN_AWAY_FLIRT) { gm.planFailure(); return; }
  }
  planTail(b, pt, before);
}

// PlanRunAwayFlirt::Execute 0x005036D0: 5.2 crand(100) < 0x28 and 9.2 crand(100) < 0x19 [draws,
// only while +0x58 <= 2]
function planRunAwayFlirt(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  const rng = b.rng;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f58 = 0;
    if (pt.a28 === 1) givePartner(b, pt, GOAL_CHASE_FLIRT, true, 0, 0, 0);
  }
  const s = pt.step;
  if (s === 0 || s === 0x28) {
    if (s === 0) b.eyesPleased();
    b.playUAction4(UA_FLIRT_LOOK, 0, pt.sp1, sp2, true);
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08 * 3;
    b.f3DE8 = sp2;
    b.f3D6C = 0x20;
    b.f3D84 = 5;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 5) {
    if (pt.stepTicks14 > 5) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 8) b.gimmeSpace0();
  else if (s === 0xC) {
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_COY, 0, pt.sp1, sp2, true);
  } else if (s === 0xE) {
    const o = partnerGoal(b, pt);
    gm.setupGoToStep(pt, has(o) && o.goal === GOAL_CHASE_FLIRT ? 0x10 : 0xC);
    return;
  } else if (s === 0x10 || s === 0x14) {
    b.resetLocomoteVariables0();
    const p = b.targetACornerToAvoidSprite(sp2);
    b.f3DE8 = sp2;
    b.f3D78 = 1;
    b.f3D84 = 0x1F;
    if (s === 0x10) pt.f58 = 0;
    b.locomoteToPoint2(p[0], p[1]);
  } else if (s === 0x16) {
    if (pt.f58 <= 2 && crand(rng, 100) < 0x28) { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 0x18) {
    const [ok, p] = b.getOnscreenIfNeeded();
    if (!ok) { gm.setupGoToStep(pt, 0x1C); return; }
    b.resetLocomoteVariables0();
    b.locomoteToPoint2(p[0], p[1]);
  } else if (s === 0x1C) {
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_LOOK, 0, pt.sp1, sp2, true);
  } else if (s === 0x20 || s === 0x24) {
    b.resetLocomoteVariables0();
    const p = b.targetACornerToAvoidSprite(sp2);
    b.f3DE8 = sp2;
    b.f3D78 = 1;
    b.f3D84 = 0x1F;
    b.resetStack(0, 5);
    if (s === 0x24) pt.f58 += 1;
    b.locomoteToPoint2(p[0], p[1]);
  } else if (s === 0x26) {
    if (pt.f58 <= 2 && crand(rng, 100) < 0x19) { gm.setupGoToStep(pt, 0x20); return; }
  } else if (s === 0x2C) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (phase(pt) === 1 && pt.ticks14 > 10) {
    const o = partnerGoal(b, pt);
    if (!has(o) || o.goal !== GOAL_CHASE_FLIRT) { rewardAndSucceed(b); return; }
  }
  planTail(b, pt, before);
}

// PlanLookAtLover::Execute 0x004FC2B0: 2.0 PickFrom2(0x1B, 1) [draw]
function planLookAtLover(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) {
      givePartner(b, pt, GOAL_LOOK_AT_LOVER, true, 0, 0, 0);
      gm.setupGoToStep(pt, 8);
      return;
    }
  }
  const s = pt.step;
  if (s === 0) {
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_LOOK, 0, sp2, sp2, true);  // [ORIG-BUG OB-28]
  } else if (s === 4 || s === 0xC) {
    rewardAndSucceed(b);
    return;
  } else if (s === 8) {
    pt.goto = 0;
    const ua = pickFrom2(b, 0x1B, 1);
    b.waitAndWatchSprite3(sp2, ua, 1);
  } else if (s === 9) {
    const o = partnerGoal(b, pt);
    if (has(o) && o.pt.plan === pt.plan) { gm.setupGoToStep(pt, 0); return; }
    if (pt.stepTicks14 > 4) { gm.setupGoToStep(pt, 0xC); return; }
  }
  planTail(b, pt, before);
}

// PlanCircleTogether::Execute 0x004F4AB0: 0.0 crand(100) < 0x28 [draw] -> PickFrom2(0x1B, 8) [ORIG-BUG OB-27]
// [draw]; 1.2 crand(100) [draw while +0x58 < 3]
function planCircleTogether(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  const rng = b.rng;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) givePartner(b, pt, GOAL_CIRCLE_TOGETHER, true, 0, pt.a2c, 0);
  }
  const s = pt.step;
  if (s === 0) {
    pt.goto = 0;
    b.resetLocomoteVariables0();
    if (crand(rng, 100) < 0x28) b.f3D84 = pickFrom2(b, 0x1B, 8);
    b.f3D6C = 0x20;
    b.f3DE8 = sp2;
    b.f3D7C = -1;
    b.f3D60 = cdiv(b.f3E08, 2);
    pt.f58 += 1;
    b.f3D84 = 5;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 1) {
    if (pt.stepTicks14 >= pt.a2c) { gm.setupGoToStep(pt, 4); return; }
  } else if (s === 4) {
    pt.goto = 4;
    b.lookAtSprite1(sp2);
    b.playUAction4(UA_FLIRT_BATT, 0, pt.sp1, sp2, true);
  } else if (s === 6) {
    partnerGoal(b, pt);
    const n = pt.f58;
    if (n < 3 && crand(rng, 100) < (4 - n) * 0x14) { gm.setupGoToStep(pt, 0); return; }
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (phase(pt) === 1) {
    const o = partnerGoal(b, pt);
    if (!has(o) || o.pt.plan !== pt.plan) { rewardAndSucceed(b); return; }
  }
  planTail(b, pt, before);
}

// ---------------------------------------------------------------------------------------------
// mating

// GoalMate::Execute 0x004E1030
function goalMateExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 0;
    g.pt.plan = PLAN_MATE;
    flipIfPartner(b, g, GOAL_MATE, 'a28');
    g.pt.a28 = g.a28;
  } else if (g.status === 3 || g.status === 4) g.status = 5;
}

// GoalPostMating::Execute 0x004E44D0 / PlanPostMating::Execute 0x00501E80: empty
function goalPostMatingExecute() {}
function planPostMating() {}

// PlanMate 0.0 / 6.0: the mate spot
function mateSpot(b) {
  const [L, T, R, B] = b.screen();
  const x = L + cdiv(R - L, 2);
  const h = b.areaHorizonAt(x, 0);
  return [x, h + cdiv(T + cdiv(B - T, 2) - h, 2)];
}

// 0x004FD553 / 0x004FD983: sp2 ResetStack(0, 5), PlanFailure
function mateFail(b, pt) {
  b.resetStackOf(pt.sp2, 0, 5);
  b.gm.planFailure();
}

// PlanMate::Execute 0x004FCFF0: draws 0.0 / 4.0 PickFrom2(0x40, -0x40), 6.0 / 15.0 crand(100),
// 18.0 rand2(0x78, 0x88)
function planMate(b, pt) {
  const gm = b.gm;
  const before = pt.plan;
  const sp2 = pt.sp2;
  const rng = b.rng;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) {
      const pr = gm.activeGoalToken().priority;
      b.addGoalTo(sp2, new GoalToken(GOAL_MATE, pr, b.sprite, b.sprite, 0, 0, 0));
    } else {
      gm.setupGoToStep(pt, 0x34);
      return;
    }
  }
  const o = partnerGoal(b, pt);
  const ostep = has(o) && o.pt.plan === pt.plan ? o.pt.step : null;
  const s = pt.step;
  if (s === 0) {
    const p2 = brainOf(sp2);
    if (b.amIHostChar() || (has(p2) && p2.amIHostChar()) || (b.getAdjValue(1) !== 0 && b.getAdjValue(1) !== 1)) {
      mateFail(b, pt);
      return;
    }
    b.detachSprites(-1, DETACH_ALL);
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = cdiv(b.f3E08, 2);
    const [x, y] = mateSpot(b);
    b.f4BA4 = pickFrom2(b, 0x40, -0x40);
    b.f3D64 = 0x40;
    b.f3D68 = -0x40;
    b.f4AF0.place(x, y);
    b.locomoteToPoint2(x, y);
  } else if (s === 1) {
    if (pt.stepTicks14 > 10) { gm.planFailure(); return; }
  } else if (s === 4) {
    const d = normAngle(b.getSpriteRotation1(b.sprite) - b.f4BA4);
    if (Math.abs(d) > 0x14) b.bounceToRotation1(d);
    else { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 8) b.waitAndWatchSprite3(sp2, UA_FLIRT_BATT, 1);
  else if (s === 9) {
    if (ostep !== null && ostep >= 8 && ostep < 0x14) { gm.setupGoToStep(pt, 0xC); return; }
    if (pt.stepTicks14 > 0x14) { gm.setupGoToStep(pt, 0xF); return; }
  } else if (s === 0xA) {
    gm.setupGoToStep(pt, 8);
    return;
  } else if (s === 0xC) b.playMaltoUAction4(UA_MATE_MALTO[0], UA_MATE_MALTO[1], 0, sp2);
  else if (s === 0xF) {
    mateFail(b, pt);
    return;
  } else if (s === 0x10) {
    if (pt.a28 === 1) {
      pt.f6C = 1;
      b.f4BA4 = pickFrom2(b, 0x40, -0x40);
      const p2 = brainOf(sp2);
      if (has(p2)) p2.f4BA4 = -b.f4BA4;
      gm.setupGoToStep(pt, 0x18);
      return;
    }
  } else if (s === 0x14 || s === 0x28) {
    if (s === 0x28 && pt.a28 !== 1) { gm.setupGoToStep(pt, 0x2C); return; }
    b.waitAndWatchSprite3(sp2, UA_MATE_WAIT, 1);
  } else if (s === 0x15 || s === 0x29) {
    if (ostep !== null && ostep >= (s === 0x15 ? 0x24 : 0x2C)) {
      pt.f6C = 1;
      gm.setupGoToStep(pt, s === 0x15 ? 0x18 : 0x2C);
      return;
    }
  } else if (s === 0x16) {
    gm.setupGoToStep(pt, 0x14);
    return;
  } else if (s === 0x2A) {
    gm.setupGoToStep(pt, 0x28);
    return;
  } else if (s === 0x18) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D60 = cdiv(b.f3E08, 2);
    if (crand(rng, 100) < 0x32) b.f3D84 = 5;
    b.f3DE8 = sp2;
    const [x, y] = mateSpot(b);
    b.f3D60 = cdiv(b.f3E08, 2);
    b.locomoteToPoint2(x, y);
  } else if (s === 0x1C) {
    if (Math.abs(b.getSpriteRotation1(b.sprite) - b.f4BA4) > 0x14) b.bounceToRotation1(b.f4BA4);
  } else if (s === 0x1E) {
    gm.setupGoToStep(pt, 0x28);
    return;
  } else if (s === 0x2C) {
    b.f4BA0 = pt.a28;
    b.conceive2(UA_MATE_WAIT, sp2);
  } else if (s === 0x30) {
    rewardAndSucceed(b);
    return;
  } else if (s === 0x34) {
    const p2 = brainOf(sp2);
    if (b.amIHostChar() || (has(p2) && p2.amIHostChar())) { mateFail(b, pt); return; }
    b.detachSprites(-1, DETACH_ALL);
    b.gimmeSpace0();
  } else if (s === 0x38) b.waitAndWatchSprite3(sp2, UA_MATE_SNIFF, 1);
  else if (s === 0x39) {
    if (ostep !== null && ostep >= 8 && ostep <= 10) { gm.setupGoToStep(pt, 0x3C); return; }
    if (pt.stepTicks14 > 0x19) { gm.setupGoToStep(pt, 0xF); return; }
  } else if (s === 0x3A) {
    gm.setupGoToStep(pt, 0x38);
    return;
  } else if (s === 0x3C) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D60 = b.f3E08;
    if (crand(rng, 100) < 0x32) b.f3D84 = 5;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0x3D) {
    if (pt.stepTicks14 > 0x14) { mateFail(b, pt); return; }
  } else if (s === 0x40) {
    b.resetLocomoteVariables0();
    b.f3D88 = 1;
    const p2 = brainOf(sp2);
    b.f3DB4 = has(p2) ? p2.mapFromUBall(10) : b.mapFromUBall(10);
    b.f3D6C = 0x20;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 0x44) {
    const p2 = brainOf(sp2);
    const nose = has(p2) ? p2.getNosePointIfFacingForward() : b.getSpriteLocation1(sp2);
    let [x, y] = b.projectPointGivenRotation(nose, b.getSpriteRotation1(sp2), 0, 0xF, 0);
    if (b.isPointAboveHorizon1(x, y)) y = b.areaHorizonAt(x, y) + 10;
    b.f4AF0.place(x, y);
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D75 = 0;
    b.vm.headTrackAcuteness = 4;                                // +0x303C
    b.f3D81 = 1;
    b.locomoteToSprite1(b.f4AF0);
  } else if (s === 0x48) {
    b.lookForward();
    b.eyeTrackSprite1(sp2);
    b.resetDockingVariables0();
    const v = b.mapFromUBall(10);
    b.f3CB8 = v;
    b.f3C80 = v;
    b.f3C88 = rand2(b, 0x78, 0x88);
    b.f3C78 = 0x14;
    b.bounceDockToSprite2(sp2, b.mapFromUBall(0x1D));
  } else if (s === 0x4A) {
    gm.setupGoToStep(pt, 0xC);
    return;
  } else if (s === 0x4B) {
    gm.setupGoToStep(pt, 0x3C);
    return;
  }
  if (before !== pt.plan) return;
  const ph = phase(pt);
  if (ph === 1) {
    const o2 = partnerGoal(b, pt);
    if (!has(o2) || o2.pt.plan !== pt.plan) { mateFail(b, pt); return; }
  } else if (ph === 3) {
    mateFail(b, pt);
    return;
  }
  planTail(b, pt, before);
}

// StateConceive::Execute 0x004C71E0 (state 0x48); PORT: no g_Hart (taken as elsewhere)
function stateConceive(b, enter, exit) {
  if (enter) {
    b.f3E24 = 0;
    b.f4B7C = 0;
    b.f4B78 = 0;
    if (b.f4B34) b.pushUAction(b.f4B34);
    if (b.f4BA0) {
      const p2 = brainOf(b.f4B30);
      if (has(p2) && breedMate(b, p2)) {
        b.ev('log', 'CONCEPTION HAPPENS HERE');
        for (const p of [b, p2]) if (has(p.bio)) p.bio[0].decrement(0x14);
        b.ev('port', 'g_CursorSprite PlaySoundIndex', 3);
        b.pet.run.event(null, 'cursor.playSoundIndex', 3, 0, 100, 0, 0);     // the player's
        const [x1, y1] = b.getSpriteLocation1(b.sprite);
        const [x2, y2] = b.getSpriteLocation1(b.f4B30);
        const mx = cdiv(x2 + x1, 2);
        let my = cdiv(y2 + y1, 2);
        const px = rand2(b, -10, 10) + mx;
        const py = rand2(b, -10, 10) + my;
        p2.f4B80 = [px, py];                       // +0x4B80 / +0x4B84 (an XTPoint)
        const [, T, , B] = b.screen();
        if (my + 0x96 > B) my = cdiv(B + T, 2);
        b.f4B80 = [mx, my];
        // the names (AncestryInfo +8); this pet's PetzInfo+0x5BBA0 (female) puts its own first
        const nMe = ancestryOf(b).name, nP2 = ancestryOf(p2).name;
        const word = new TextEncoder().encode(b.getIsDogz() ? 'puppy' : 'kitten');
        const [n1, n2] = b.petzinfo.f5BBA0 ? [nMe, nP2] : [nP2, nMe];
        hartOf(b.pet.run).start(b.pet.run, b.f4B80, n1, n2, word);
      }
    }
  }
  if (exit) {
    b.f491C = 1;
    b.resetStack(2, 5);
    b.pushUAction(UA_CONCEIVE_EXIT);
    return;
  }
  if ((b.f3E24 ?? 0) === 7) {
    b.f491C = 0;
    const p2 = brainOf(b.f4B30);
    if (has(p2)) p2.f491C = 0;
    const pt = b.f4B80 ?? [0, 0];
    b.setDrawPoint(pt[0], pt[1]);
  }
  if (b.f4BA0 && !hartOf(b.pet.run).inArea(b.pet.run)) b.setPlanStepStatus(3);   // g_Hart's host not g_CurrentArea
  b.f3E24 = (b.f3E24 ?? 0) + 1;
}

export const STATES = { [ST_CONCEIVE]: stateConceive };
export const PLANS = {
  [PLAN_BATT_EYES]: planBattEyes, [PLAN_CHASE_FLIRT]: planChaseFlirt,
  [PLAN_RUN_AWAY_FLIRT]: planRunAwayFlirt, [PLAN_LOOK_AT_LOVER]: planLookAtLover,
  [PLAN_CIRCLE_TOGETHER]: planCircleTogether, [PLAN_MATE]: planMate, [PLAN_POST_MATING]: planPostMating,
};
export const GOAL_EXECUTES = {
  [GOAL_BATT_EYES]: goalBattEyesExecute, [GOAL_CHASE_FLIRT]: goalChaseFlirtExecute,
  [GOAL_RUN_AWAY_FLIRT]: goalRunAwayFlirtExecute, [GOAL_LOOK_AT_LOVER]: goalLookAtLoverExecute,
  [GOAL_CIRCLE_TOGETHER]: goalCircleTogetherExecute, [GOAL_LOVE_EYES]: goalLoveEyesExecute,
  [GOAL_LICK_NOSES]: goalLickNosesExecute, [GOAL_MATE]: goalMateExecute,
  [GOAL_POST_MATING]: goalPostMatingExecute,
};

// Self-test / harness set-up: b1 male, b2 female, both unneutered,
// each other's lover at courtship stage `stage`.
export function makeLovers(b1, b2, stage = 2) {
  for (const [b, fem] of [[b1, 0], [b2, 1]]) {
    b.petzinfo.f5BBA0 = fem;
    b.petzinfo.f5BBA1 = 0;
  }
  if (!b1.getAffinity(b2.sprite)[0]) b1.setFreshPetAffinity(b2.sprite);
  if (!b2.getAffinity(b1.sprite)[0]) b2.setFreshPetAffinity(b1.sprite);
  b1.setTemporaryAffinity(b2.sprite, [2, stage]);
  b2.setTemporaryAffinity(b1.sprite, [2, stage]);
}

// After installGoalRival
export function installGoalLove(cls, registries = {}) {
  const proto = cls.prototype;
  const src = LoveMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (OVERRIDES.includes(k) || !(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
