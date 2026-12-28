// Carrying a pet and the newborn's goals: GoalCarryPet 0x004D60C0, PlanCarryPet 0x004F2B20, StateCarryPetDock 0x00498010,
// GoalGroomCapturedSprite 0x004DD7B0, PlanGroomCapturedSprite 0x004F9AD0, GoalPutToBed 0x004E56B0,
// PlanPutToBed 0x005025E0, GoalFierceInfant 0x004DAC60, PlanFierceInfant 0x004F7670,
// GoalSuckleSprite 0x004ECDD0, PlanSuckleSprite 0x005089F0, StateSucklingStand 0x00515320,
// StateSucklingOnBack 0x005158B0, CarryPetDockToPet1 0x0048E580, SuckleSprite1 0x0048FC90,
// ILoveYouMom 0x0051E6D0 (SetPetIAmCarrying and a held pet's UpdateShiftSprite: goalexec.js).
import { cDiv, cRem, GoalToken } from './goalmanager.js';
import { setZfix } from './hold.js';
import { crand, planTail, rewardAndSucceed, END, V_ALIGN_BALL_TO_PT_SETUP, V_TARGET_SPRITE } from './goalexec.js';
import { normAngle, ptToPtAngle } from './locomote.js';
import { brainOf } from './petsensors.js';
import { showOrHideBall as setBallShown } from './pet.js';

const cdiv = cDiv;
const EMPTY = null;

export const GOAL_CARRY_PET = 0x0A;
const GOAL_ENTER_PET_DOOR = 0x1A;
export const GOAL_FIERCE_INFANT = 0x1C;
const GOAL_FOLLOW_SPRITE = 0x1D;
const GOAL_GO_TO_SPRITE = 0x23;
export const GOAL_GROOM_CAPTURED_SPRITE = 0x27;
const GOAL_PAUSE = 0x45;
export const GOAL_PUT_TO_BED = 0x4B;
export const GOAL_SUCKLE_SPRITE = 0x63;
export const PLAN_CARRY_PET = 0x0A;
export const PLAN_FIERCE_INFANT = 0x1D;
export const PLAN_GROOM_CAPTURED_SPRITE = 0x24;
export const PLAN_PUT_TO_BED = 0x47;
export const PLAN_SUCKLE_SPRITE = 0x5F;
const PLAN_SWAT_SPRITE = 0x61;
export const ST_CARRY_PET_DOCK = 0x16;
export const ST_SUCKLING_STAND = 0x43;
export const ST_SUCKLING_ON_BACK = 0x44;
export const ST_NEWBORN_CRAWL = 5;
const DETACH_ALL = 0x29A;

const has = (p) => p !== null && p !== undefined;
const phase = (pt) => cRem(pt.step, 4);

// XTRect intersection as inlined (0x004F2C7C)
const rectIntersects = (r, s) => s[0] < r[2] && s[1] < r[3] && s[2] > r[0] && s[3] > r[1];

export class InfantMixin {
  // PetSprite::CarryPetDockToPet1 0x0048E580 (vslot 0x64C)
  carryPetDockToPet1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_CARRY_PET_DOCK);
  }

  // PetSprite::SuckleSprite1 0x0048FC90 (vslot 0x6F4)
  suckleSprite1(sp) {
    this.f4B20 = sp;
    this.resetStack(0, 5);
    this.newState(ST_SUCKLING_STAND);
  }

  // PetSprite::ILoveYouMom 0x0051E6D0 (vslot 0x984); PORT: no mother -> nothing (the original crashes)
  iLoveYouMom(goal) {
    const m = this.findPetById(this.f4906);
    // PORT: no mother -> nothing (the original reads NULL+0x3D54 at 0x0051E725 and crashes)  [ORIG-BUG OB-400]
    if (m === null) { this.ev('unported', 'ILoveYouMom without a mother', goal); return; }
    const me = this.sprite;
    m.gm.deleteAllGoalsBeyondIndex(-1, false);
    m.detachSprites(-1, DETACH_ALL);
    if (goal === GOAL_FOLLOW_SPRITE) m.gm.addGoal(new GoalToken(GOAL_FOLLOW_SPRITE, 0x63, EMPTY, me, 0, 0x1CF, -1));
    else if (goal === GOAL_PAUSE) m.gm.addGoal(new GoalToken(GOAL_PAUSE, 0x63, EMPTY, EMPTY, 3, -1, -1));
    else if (goal === GOAL_CARRY_PET || goal === GOAL_ENTER_PET_DOOR) {
      if (goal === GOAL_CARRY_PET) m.gm.addGoal(new GoalToken(GOAL_CARRY_PET, 0x63, EMPTY, me, 0, 0, 0));
      m.gm.addGoal(new GoalToken(GOAL_CARRY_PET, 0x64, EMPTY, me, 0, 1, -1));
      m.gm.addGoal(new GoalToken(GOAL_ENTER_PET_DOOR, 0x63, EMPTY, me, -1, -1, -1));
    } else m.gm.addGoal(new GoalToken(GOAL_GO_TO_SPRITE, 0x63, EMPTY, me, -1, -1, -1));
    m.lookAtSprite1(me);
  }
}


// ---------------------------------------------------------------------------------------------
// StateCarryPetDock::Execute 0x00498010 (0x16)
function stateCarryPetDock(b, enter, exit) {
  const sp = b.f4B20;
  if (enter) {
    const o = brainOf(sp);
    const idx = has(o) ? o.mapFromUBall(2) : -1;
    [b.f3CB0, b.f3CB4] = b.getBallPoint(sp, idx);
    let across = false;
    if (b.isShelfHere()) {
      const j = b.isSpriteJuxtaposedWithShelf1(sp, 1);
      across = j !== b.isSpriteJuxtaposedWithShelf1(b.sprite, 1);
    }
    if (across) b.f4B34 = 1;
    else {
      b.f4B80 = [b.f3CB0, b.f3CB4 - 0x14];
      b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(3), b.f4B80[0], b.f4B80[1], END);
      b.f4B34 = 0x45;
    }
    b.pushUAction(b.f4B34);
  }
  if (exit) return;
  const o = brainOf(sp);
  const idx = has(o) ? o.mapFromUBall(2) : -1;
  const [px, py] = b.getBallPoint(sp, idx);
  if (Math.abs(px - b.f3CB0) > 0xF || Math.abs(py - b.f3CB4) > 0xF) { b.setPlanStepStatus(4); return; }
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(0)) {
    const [qx, qy] = b.getBallPoint(b.sprite, b.mapFromUBall(3));
    const rc = b.getSpriteDrawRect1(b.sprite);
    const dx = b.f4B80[0] - qx, dy = b.f4B80[1] - qy;
    b.setDrawRect([rc[0] + dx, rc[1] + dy, rc[2] + dx, rc[3] + dy]);
  }
  if (r & 1) b.setPlanStepStatus(b.f4B34 === 1 ? 4 : 3);
}

// ---------------------------------------------------------------------------------------------
// GoalCarryPet::Execute 0x004D60C0 (0xA)
export function goalCarryPetExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.pt.plan = PLAN_CARRY_PET;
    g.pt.a28 = g.a28;
    g.pt.a2c = g.a2c;
    g.pt.a30 = 0;
  } else if (g.status === 3 || g.status === 4) g.status = 5;
}

function carryOffscreenTest(b, pt) {
  if (!rectIntersects(b.getSpriteDrawRect1(b.sprite), b.screen())) {
    pt.f6C = b.ifOffscreenThenAnimateOnscreen() ? 1 : 0;
    if (pt.f6C) { b.gm.setupGoToStep(pt, 0x10); return true; }
  }
  return false;
}

// IsSpriteInContainer1(sp) or GetSpriteHoldingSprite1(sp) != g_EmptySprite (0x004F2F2E, 0x004F317A): what
// holds nothing answers NULL (0x005268CF), never g_EmptySprite, so every sprite counts as held and the
// pet never carries the other to sp1.  [ORIG-BUG OB-340]
const heldOrContained = (b, sp) => sp !== EMPTY;

// PlanCarryPet::Execute 0x004F2B20 (0xA); step 0.0 resets the dock tries +0x58 [ORIG-BUG OB-62]
export function planCarryPet(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    b.f4B9A = 0;
    pt.f6C = 0;
    if (pt.a28 === 1) { gm.setupGoToStep(pt, 0x10); return; }
  }
  const s = pt.step;
  let sp1 = pt.sp1;
  const sp2 = pt.sp2;
  const o2 = brainOf(sp2);
  if (s === 0) {
    pt.f58 = 0;
    b.resetLocomoteVariables0();
    b.f3DA8 = 1;
    b.f3D70 = 2;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 1) {
    if (carryOffscreenTest(b, pt)) return;
  } else if (s === 2) {
    if (pt.a2c === 1) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 4) b.waitAndWatchSprite3(sp2, 1, 1);
  else if (s === 5) {
    let poseOk = false;
    if (has(o2)) {
      const p = o2.vm.startPose;                                  // sp2 +0x302C
      poseOk = p === o2.mapFromUNeutral(1) || p === o2.mapFromUNeutral(2) || p === o2.mapFromUNeutral(0x17);
    }
    if (poseOk || b.getIsNewbornOf(sp2)) { b.resetStack(0, 5); gm.setupGoToStep(pt, 8); return; }
    if (carryOffscreenTest(b, pt)) return;
  } else if (s === 6) {
    if (pt.stepTicks14 > 0xF) gm.planFailure(); else gm.setupGoToStep(pt, 4);
    return;
  } else if (s === 8) {
    b.resetDockingVariables0();
    b.carryPetDockToPet1(sp2);
  } else if (s === 11) {
    pt.f58 += 1;
    if (pt.f58 > 3) gm.planFailure(); else gm.setupGoToStep(pt, 0);  // [ORIG-BUG OB-24]
    return;
  } else if (s === 12) {
    pt.goto = 0;
    b.resetPickUpVariables0();
    b.pickUpSprite4(sp2, 0x4C, 0, 0);
  } else if (s === 14) {
    if (pt.a2c === 1) { gm.setupGoToStep(pt, pt.a30 === 1 ? 0x1C : 0x24); return; }
  } else if (s === 15) {
    if (pt.ticks14 < 0x14) gm.setupGoToStep(pt, 0); else gm.planFailure();
    return;
  } else if (s === 16) {
    pt.goto = 0;
    if (heldOrContained(b, sp1)) pt.sp1 = sp1 = EMPTY;
    b.resetLocomoteVariables0();
    b.f3DA8 = 1;
    b.f3D78 = 1;
    if (has(sp1)) {
      b.f3D60 = cdiv(b.f3E08, 2);
      b.locomoteToSprite1(pt.p1);
    } else if (pt.a28 === 1) {
      const [L, T, R, B] = b.screen();
      const door = b.pickDoor();                                  // GetPetDoor 0x004F33E0
      let x, y;
      if (door === null) { x = cdiv(L + R, 2); y = cdiv(T + B, 2); } else {
        const dr = door.rect;                                     // the door's +0x3C70
        x = cdiv(dr[0] + dr[2], 2); y = cdiv(dr[1] + dr[3], 2);
      }
      let hi = b.rand2(50, 100);
      let lo = b.rand2(-100, -50);
      x += b.pickFrom2(lo, hi);
      hi = b.rand2(50, 100);
      lo = b.rand2(-100, -50);
      y += b.pickFrom2(lo, hi);
      if (x - L <= 0x12C) x += 0x12C;
      if (R - x <= 0x12C) x -= 0x12C;
      if (y - T <= 0x12C) y += 0x12C;
      if (B - y <= 0x12C) y -= 0x12C;
      b.f3D88 = 9;
      b.f3D60 = b.f3E08;
      if (pt.f6C) b.f3D74 = 1;
      b.locomoteToPoint2(x, y);
    } else {
      const [L, T, R, B] = b.screen();
      const y = b.rand2(T, B);
      const x = b.rand2(L, R);
      b.locomoteToPoint2(x, y);
    }
  } else if (s === 17) {
    if (heldOrContained(b, sp1)) { pt.sp1 = EMPTY; gm.setupGoToStep(pt, 0x10); return; }
    if (pt.stepTicks14 > 8 && pt.a28 === 1) { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 20) {
    pt.goto = 0;
    b.dropSprite2(0x4E, EMPTY);
  } else if (s === 24) {
    if (has(sp1) && has(o2)) o2.pushEvent(0x15, sp1, EMPTY);
    rewardAndSucceed(b);
    return;
  } else if (s === 28) {
    if (crand(b.rng, 100) < 0x32) b.lookAtUser();
    b.playUAction4(2, 0, sp1, sp2, true);
  } else if (s === 32) {
    b.resetPickUpVariables0();
    b.lookForward();
    b.f3CC8 = b.mapFromUBall(0x14);
    if (has(o2)) o2.f4B99 = 1;
    b.pickUpSprite4(sp2, 0x5C, 0, 0);
  } else if (s === 36) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  const ph = phase(pt);
  if (ph === 1) {
    if (b.isSpriteInContainer1(sp2) || b.isSpriteBeingHeldByCursor1(sp2) || (has(o2) && o2.f3E10)) gm.planFailure();
  } else if (ph === 2) { pt.status = 5; gm.updatePlan(pt); } else if (ph === 3) gm.planFailure();
}

// ---------------------------------------------------------------------------------------------
function setPlan(g, plan, sp1, sp2, a) {
  g.pt.plan = plan;
  if (sp1 !== false) g.pt.sp1 = sp1;
  if (sp2 !== false) g.pt.sp2 = sp2;
  if (a !== null) [g.pt.a28, g.pt.a2c, g.pt.a30] = a;
}

// GoalGroomCapturedSprite::Execute 0x004DD7B0 (0x27)
export function goalGroomCapturedSpriteExecute(b, g) {
  g.f139 = 1;
  const gm = b.gm;
  if (g.status === 0) {
    g.f138 = 1;
    if (g.f3C === 0) { b.detachSprites(-1, DETACH_ALL); setPlan(g, PLAN_CARRY_PET, false, g.sp2, [0, 1, 1]); }
    else if (g.f3C === 1) { b.lookAtSprite1(g.sp2); setPlan(g, PLAN_GROOM_CAPTURED_SPRITE, false, g.sp2, [0x195, 1, 0]); }
    else if (g.f3C === 2) setPlan(g, PLAN_CARRY_PET, false, g.sp2, [1, 0, 0]);
  } else if (g.status === 3) {
    if (g.f3C < 2) {
      g.f3C += 1;
      gm.activeGoalToken().status = 0;
      gm.updateGoals();
      return;
    }
    b.detachSprites(-1, DETACH_ALL);
    g.status = 5;
  } else if (g.status === 4) { b.detachSprites(-1, DETACH_ALL); g.status = 5; }
}

// PlanGroomCapturedSprite::Execute 0x004F9AD0 (0x24)
export function planGroomCapturedSprite(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  const s = pt.step;
  if (s === 0) b.playUAction4(0x5C, 0, pt.sp1, pt.sp2, true);
  else if (s === 4) { b.lookAtSprite1(pt.sp2); b.playUAction4(0x195, 0, pt.sp1, pt.sp2, true); }
  else if (s === 8) { b.resetPickUpVariables0(); b.pickUpSprite4(pt.sp2, 0x5A, 0, 0); }
  else if (s === 12) { rewardAndSucceed(b); return; }
  planTail(b, pt, before);
}

// GoalPutToBed::Execute 0x004E56B0 (0x4B)
export function goalPutToBedExecute(b, g) {
  g.f139 = 1;
  const gm = b.gm;
  if (g.status === 0) {
    g.f138 = 1;
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    if (g.a28 === 0) g.f3C = 2;
    else if (b.isSpriteInContainer1(g.sp1)) g.f3C = 0;
    else g.f3C = b.getPetIAmCarrying() === g.sp2 ? 2 : 1;
    if (g.f3C === 0) { b.detachSprites(-1, DETACH_ALL); setPlan(g, PLAN_SWAT_SPRITE, g.sp1, false, null); }
    else if (g.f3C === 1) { b.detachSprites(-1, DETACH_ALL); setPlan(g, PLAN_CARRY_PET, false, g.sp2, [0, 1, 0]); }
    else if (g.f3C === 2) setPlan(g, PLAN_PUT_TO_BED, g.sp1, g.sp2, [g.a28, g.a2c, g.a30]);
  } else if (g.status === 3) {
    if (g.f3C < 2) { gm.activeGoalToken().status = 0; gm.updateGoals(); return; }
    b.eyesNormal();
    g.status = 5;
  } else if (g.status === 4) { b.detachSprites(-1, DETACH_ALL); b.eyesNormal(); g.status = 5; }
}

// PlanPutToBed::Execute 0x005025E0 (0x47)
export function planPutToBed(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 !== 1) { gm.setupGoToStep(pt, 0x18); return; }
    const a = gm.activeGoalToken();
    b.addGoalTo(pt.sp2, new GoalToken(GOAL_PUT_TO_BED, a.priority, b.sprite, b.sprite, 0, 0, 0));
  }
  const s = pt.step;
  const sp1 = pt.sp1, sp2 = pt.sp2;
  const o2 = brainOf(sp2);
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x20;
    b.f3D60 = cdiv(b.f3E08, 2);
    b.locomoteToSprite1(pt.p1);
  } else if (s === 1) {
    if (pt.stepTicks14 >= 0x14) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 4) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);                          // Fudger::SetFudgerNow 0x00443F50
    b.f3CB8 = b.mapFromUBall(0x1C);
    b.f3C88 = b.rand2(0x20, 0x40);
    b.f3C78 = 0x14;
    b.bounceDockToSprite2(sp1, -1);
  } else if (s === 5) {
    if (pt.stepTicks14 >= 0xF) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 7) { gm.setupGoToStep(pt, 0); return; }
  else if (s === 8) {
    if (has(o2)) { o2.f3B80 = o2.f3B8C = sp1; o2.f3B90 = has(sp1) ? 3 : -1; }
    b.dropSprite2(0x4E, EMPTY);
  } else if (s === 12) {
    const r = crand(b.rng, 100);
    if (r >= 1 || b.getIsNewbornOf(sp2) || b.getIsNewborn()) b.playMaltoUAction4(0x163, 0x164, 0, sp2);
    else b.playMaltoUAction4(0x161, 0x162, 0, sp2);
  } else if (s === 16) {
    if (pt.a28 === 0) b.playUAction4(0x1C7, 0, sp1, sp2, true);
    else { gm.setupGoToStep(pt, 0x14); return; }
  } else if (s === 20) { rewardAndSucceed(b); return; }
  else if (s === 24) {
    pt.goto = 0;
    b.waitAndWatchSprite3(sp2, 0x1B, 1);
  } else if (s === 25) {
    const og = b.getActiveGoalOf(sp2);
    if (has(og) && og.pt.step >= 0xC) gm.setupGoToStep(pt, 0xC);
    else if (pt.stepTicks14 > 0xA) gm.planFailure();
    else gm.setupGoToStep(pt, 0x18);
    return;
  } else if (s === 26) { gm.setupGoToStep(pt, 0x18); return; }
  if (before !== pt.plan) return;
  const ph = phase(pt);
  if (ph === 1) {
    const og = b.getActiveGoalOf(sp2);
    if (!has(og) || og.goal !== GOAL_PUT_TO_BED) { gm.planFailure(); return; }
    if (pt.a28 === 1) {
      if (pt.step < 8 && b.getPetIAmCarrying() !== sp2) { gm.planFailure(); return; }
      if (b.isSpriteInContainer1(sp1) || b.getSpriteHoldingSprite1(sp1) !== EMPTY) { gm.planFailure(); return; }
    }
  } else if (ph === 2) { pt.status = 5; gm.updatePlan(pt); } else if (ph === 3) { b.resetStackOf(sp2, 0, 5); gm.planFailure(); }
}

// ---------------------------------------------------------------------------------------------
// GoalFierceInfant::Execute 0x004DAC60 (0x1C)
export function goalFierceInfantExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) {
    g.f138 = 1;
    g.pt.plan = PLAN_FIERCE_INFANT;
    g.pt.a28 = g.pt.a2c = g.pt.a30 = g.a28;
  } else if (g.status === 3 || g.status === 4) g.status = 5;
}

// GoalSuckleSprite::Execute 0x004ECDD0 (0x63)
export function goalSuckleSpriteExecute(b, g) {
  g.f139 = 0;
  if (g.status === 0) g.pt.plan = PLAN_SUCKLE_SPRITE;
  else if (g.status === 3 || g.status === 4) g.status = 5;
}

function samePlan(b, sp, plan) {
  const og = b.getActiveGoalOf(sp);
  return has(og) && og.pt.plan === plan;
}

// PlanFierceInfant::Execute 0x004F7670 (0x1D)
export function planFierceInfant(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 !== 1) { gm.setupGoToStep(pt, 0x34); return; }
    const a = gm.activeGoalToken();
    b.addGoalTo(pt.sp2, new GoalToken(GOAL_FIERCE_INFANT, a.priority, b.sprite, b.sprite, 0, 0, 0));
  }
  const s = pt.step;
  const sp1 = pt.sp1, sp2 = pt.sp2;
  const o2 = brainOf(sp2);
  if (s === 0) {
    pt.f58 = 0;
    b.waitAndWatchSprite3(sp2, 0x1E9, 0);
  } else if (s === 1) {
    if (samePlan(b, sp2, pt.plan)) { gm.setupGoToStep(pt, 4); return; }
    if (pt.stepTicks14 > 0xF) { gm.planFailure(); return; }
  } else if (s === 2) { gm.setupGoToStep(pt, 0); return; }
  else if (s === 11) { gm.setupGoToStep(pt, 4); return; }
  else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D75 = 0;
    b.f3D60 = b.f3E08;
    b.f3D6C = 0x20;
    b.vm.headTrackAcuteness = 4;                                  // +0x303C
    b.locomoteToSprite1(pt.p1);
  } else if (s === 8) {
    pt.goto = 0;
    b.resetDockingVariables0();
    b.ev('fudger.setNow', 0x20C8, 100);                          // Fudger::SetFudgerNow 0x00443F50
    const [x, y] = b.getSpriteLocation1(sp1);
    b.f4AF0.place(x, y);
    b.f3CB8 = b.mapFromUBall(0x18);
    const a = normAngle(b.getAngleBetweenSprites2(b.sprite, sp1) + 0x80);
    if (Math.abs(a - b.getSpriteRotation1(b.sprite)) > 0x19) b.f3C88 = a;
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 12) { b.eyesWideOpen(); b.playUAction4(0x1D1, 0, sp1, sp2, true); }
  else if (s === 16) { b.eyesMean(); b.playUAction4(0x1D1, 0, sp1, sp2, true); }
  else if (s === 24) { b.f4B9A = 1; b.lookForward(); b.playUAction4(0x56, 0, sp1, EMPTY, true); }
  else if (s === 28) b.playUAction4(0x1FE, 0, sp1, sp2, true);
  else if (s === 32) {
    b.resetDockingVariables0();
    const idx = has(o2) ? o2.mapFromUBall(0x10) : -1;
    let [x, y] = b.getBallPoint(sp2, idx);
    if (b.getSpriteRotation1(sp2) > 0) { b.f3C88 = 0x28; x += 0xF; } else { b.f3C88 = -0x28; x -= 0xF; }
    b.f4AF0.place(x, y);
    b.bounceDockToSprite2(b.f4AF0, -1);
  } else if (s === 36) b.playMaltoUAction4(0x15F, 0x160, 0, sp2);
  else if (s === 48) { rewardAndSucceed(b); return; }
  else if (s === 52) {
    b.eyesNormal();
    b.resetLocomoteVariables0();
    b.f3D75 = 1;
    b.f3D60 = cdiv(b.f3E08, 2);
    b.f3DB4 = has(o2) ? o2.mapFromUBall(0x11) : -1;
    b.f3D6C = 0x20;
    b.locomoteToSprite1(pt.p2);
  } else if (s === 56) b.playUAction4(0x1B0, 0, sp1, sp2, true);
  else if (s === 57) {
    const og = b.getActiveGoalOf(sp2);
    if (has(og) && og.pt.plan === pt.plan && og.pt.step >= 0x24) { b.resetStack(0, 5); gm.setupGoToStep(pt, 0x24); return; }
  } else if (s === 58) { gm.setupGoToStep(pt, 0x34); return; }
  if (before !== pt.plan) return;
  const ph = phase(pt);
  if (ph === 1) {
    if (b.isSpriteInContainer1(sp1) || b.isSpriteBeingHeldByCursor1(sp2) || (has(o2) && o2.f3E10)
        || !samePlan(b, sp2, pt.plan)) gm.planFailure();
  } else if (ph === 2) { pt.status = 5; gm.updatePlan(pt); } else if (ph === 3) gm.planFailure();
}

// ---------------------------------------------------------------------------------------------
// SuckleSprite.  GetToyDistFromPetMouth / GetHandDistFromPetMouth (0x005698D0 / 0x00569980): a scene
// ToySprite3D's own.  PORT: any other sprite measures its location to this pet's mouth ball, truncated
function toyDistFromPetMouth(b, sp, hand = false) {
  // a scene ToySprite3D: its own (toybeh/_toy_sprite3d.js toyDistFromPetMouth)
  const run = b.pet?.run ?? null;
  const beh = run !== null && sp !== null && typeof sp === 'object' ? run.beh[sp.id] ?? null : null;
  if (beh !== null && typeof beh.toyDistFromPetMouth === 'function' && sp.ballz
      && b.sprite !== null && typeof b.sprite === 'object' && b.sprite.pet?.xb !== undefined) {
    return hand ? beh.handDistFromPetMouth(run, sp, b.sprite) : beh.toyDistFromPetMouth(run, sp, b.sprite);
  }
  const [x, y] = b.getSpriteLocation1(sp);
  const [mx, my] = b.getBallPoint(b.sprite, b.mapFromUBall(3));
  return Math.trunc(Math.sqrt((x - mx) * (x - mx) + (y - my) * (y - my)));
}

function otherPetSuckling(b) {
  const p = b.getOtherSuitablePet();
  if (!has(p)) return false;
  const o = brainOf(p);
  return has(o) && (o.sm.cur === ST_SUCKLING_STAND || o.sm.cur === ST_SUCKLING_ON_BACK);
}

// PlanSuckleSprite::Execute 0x005089F0 (0x5F)
export function planSuckleSprite(b, pt) {
  const before = pt.plan;
  const gm = b.gm;
  if (pt.status === 0) {
    if (b.getIsNewborn()) { gm.setupGoToStep(pt, 0x14); return; }
    pt.status = 1;
  }
  const s = pt.step;
  const sp1 = pt.sp1;
  if (s === 0) {
    b.detachSprites(-1, DETACH_ALL);
    b.resetLocomoteVariables0();
    b.f3D64 = -0x40;
    b.f3D6C = 0x40;
    b.f3D68 = 0x40;
    b.f3D74 = crand(b.rng, 100) < 0x32 ? 1 : 0;
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) b.waitAndWatchSprite3(sp1, 1, 0);
  else if (s === 5) {
    if (!b.isSpriteBeingHeldByCursor1(sp1)) { gm.planFailure(); return; }
    if (!b.isLocomotionTargetReached(sp1)) { gm.setupGoToStep(pt, 0); return; }
    if (toyDistFromPetMouth(b, sp1) < 0x14 && !otherPetSuckling(b)) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 6) { gm.setupGoToStep(pt, 4); return; }
  else if (s === 8) { pt.goto = 0; b.suckleSprite1(sp1); }
  else if (s === 10) {
    if (b.getPetBiorhythm2(1) < 0x5F || b.getIsNewborn()) { gm.setupGoToStep(pt, 0x10); return; }
  } else if (s === 12) b.playUAction4(0x194, 0, sp1, pt.sp2, true);
  else if (s === 16) { rewardAndSucceed(b); return; }
  else if (s === 20) b.waitAndWatchSprite3(sp1, 0x1AD, 0);
  else if (s === 21) {
    if (!b.isSpriteBeingHeldByCursor1(sp1)) { gm.planFailure(); return; }
    if (toyDistFromPetMouth(b, sp1) < 0x14 && !otherPetSuckling(b)) { gm.setupGoToStep(pt, 8); return; }
  } else if (s === 22) { gm.setupGoToStep(pt, 0x14); return; }
  if (before !== pt.plan) return;
  const ph = phase(pt);
  if (ph === 1) { if (b.isSpriteInContainer1(sp1)) gm.planFailure(); }
  else if (ph === 2) { pt.status = 5; gm.updatePlan(pt); } else if (ph === 3) gm.planFailure();
}

const toyVars = (sp) => (sp !== null && typeof sp === 'object' ? (sp.vars ??= {}) : {});

// XBallz::ShowOrHideBall 0x0042C730 (pet.js), and an event
function showOrHideBall(b, sp, ball, show) {
  setBallShown(sp, ball, show);
  b.ev('ballz.showOrHideBall', sp === b.sprite ? 'self' : (sp !== null && typeof sp === 'object' ? sp.id : sp), ball, show);
}

function suckleScriptEnd(b, ua) {
  if (b.f4B78 % 10 === 0) b.petJustAteSomething(b.f4A90);
  let full = false;
  if (b.getPetBiorhythm2(1) > 0x5F) {
    const lim = b.getTraitValue2(b.sprite, 0) >= 0x1E ? 0x14 : 5;
    full = crand(b.rng, 100) < lim;
  }
  b.f4B78 += 1;
  if (full && b.f4B78 > 10) { b.setPlanStepStatus(3); return true; }
  ua(crand(b.rng, 100));
  b.popScript();
  return false;
}

// StateSucklingStand::Execute 0x00515320 (0x43)
function stateSucklingStand(b, enter, exit) {
  let toy = enter ? null : b.f4A90;
  if (enter) {
    b.f4A90 = toy = b.f4B20;
    const v = toyVars(toy);
    v.s3CA8 = b.sprite;
    v.s3CAC = 3;
    showOrHideBall(b, b.sprite, b.mapFromUBall(0x13), 0);
    showOrHideBall(b, toy, 3, 0);
    setZfix(toy, b.sprite, 2);
    b.lookAtSprite1(b.cursorSprite);
    b.f4B78 = 0;
    b.f4B34 = b.getIsNewborn() ? 0x1AF : 0x118;
    b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (has(toy)) {
      const v = toyVars(toy);
      v.s3CA8 = 0; v.s3CAC = 0; setZfix(toy, null, -1);
    }
    if (b.sm.next !== ST_SUCKLING_ON_BACK) {
      if (has(toy)) { b.spritePlayFoleySound(toy, 5, -1); showOrHideBall(b, toy, 3, 1); }
      showOrHideBall(b, b.sprite, b.mapFromUBall(0x13), 1);
    }
    b.ev('fudger.reset', 0x578);
    b.ev('fudger.reset', 0x630);
    b.ev('fudger.reset', 0x6E8);
    if (b.getIsNewborn()) b.eyesClosed();
    return;
  }
  const d = toyDistFromPetMouth(b, toy, true);         // vslot 0x30C, 0x00515504
  if (!b.getIsNewborn() && b.f4B34 !== 0x119) {
    if (d > 0x4B || b.rand2(0, 0xC8) === 1) {
      b.resetStack(1, 5);
      b.ev('fudger.setAimRate', 0x1E0, 100);
      b.vm.pushScriptElements(V_TARGET_SPRITE, b.spriteToken(b.cursorSprite), b.f3E08, b.f3E0C, 3, END);
      b.f4B34 = 0x119;
      b.pushUAction(0x119);
      b.vm.pushScriptElements(V_TARGET_SPRITE, 0, 0, 0, 0, END);
      b.spritePlayFoleySound(toy, 0, -1);
    }
  }
  if (d > 0x64) { b.setPlanStepStatus(4); return; }
  const catOk = b.getAdjValue(1) !== 1 && b.shl30() && !b.getIsNewborn();
  const held = b.isSpriteBeingHeldByCursor1(toy);
  if (!catOk && !held) { b.setPlanStepStatus(4); return; }
  if (!held) {
    b.attachSprite(toy, b.mapFromUBall(0x13), 0, -1, 0, 1, 0);
    b.resetStack(1, 5);
    b.newState(ST_SUCKLING_ON_BACK);
    return;
  }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  suckleScriptEnd(b, (roll) => {
    if (roll >= 0x14 && !b.getIsNewborn()) b.eyesNormal(); else b.eyesClosed();
    b.f4B34 = b.getIsNewborn() ? 0x1AF : 0x118;
    b.pushUAction(b.f4B34);
  });
}

// StateSucklingOnBack::Execute 0x005158B0 (0x44)
function stateSucklingOnBack(b, enter, exit) {
  const toy = b.f4A90;
  if (enter) {
    b.f4B78 = 0;
    const v = toyVars(toy);
    v.s3CA8 = b.sprite;
    v.s3CAC = 3;
    b.lookForward();
    showOrHideBall(b, b.sprite, b.mapFromUBall(0x13), 0);
    showOrHideBall(b, toy, 3, 0);
    b.spritePlayFoleySound(toy, 0, -1);
    b.pushUAction(0x11A);
  }
  if (exit) {
    b.detachSprites(-1, DETACH_ALL);
    showOrHideBall(b, b.sprite, b.mapFromUBall(0x13), 1);
    if (has(toy)) {
      const v = toyVars(toy);
      v.s3CA8 = 0; v.s3CAC = 0;
      b.spritePlayFoleySound(toy, 5, -1);
      showOrHideBall(b, toy, 3, 1);
    }
    return;
  }
  if (b.isSpriteBeingHeldByCursor1(toy)) { b.resetStack(1, 5); b.setPlanStepStatus(4); return; }
  const [popped, r] = b.popScript();
  if (popped || !(r & 1)) return;
  suckleScriptEnd(b, (roll) => {
    if (roll < 0x14) b.eyesClosed(); else b.eyesNormal();
    b.pushUAction(0x11A);
  });
}

// ---------------------------------------------------------------------------------------------
// StateNewbornCrawl::Execute 0x004C4720 (5): the newborn crawls to its mother (+0x3DD8 = +0x4B30)
const crawlSign = (v) => (v === 0 ? 0 : (v > 0 ? 1 : -1));

// ArePointsTooFarApart((x, y), (tx, ty), 5) 0x00530990 -> SetDrawPoint 3 px toward it on each axis
function crawlToward(b, x, y, tx, ty) {
  if (Math.abs(x - tx) > 5 || Math.abs(y - ty) > 5) {
    b.alpoSetDrawPoint(x - 3 * crawlSign(x - tx), y - 3 * crawlSign(y - ty));
    return true;
  }
  return false;
}

function crawlMotherFlag(b) {
  const o = brainOf(b.f4B30);
  return has(o) && (o.f4B9C ?? 0) === -5;
}

function crawlWindow(b) {
  return crawlMotherFlag(b) ? [b.f4B9C, b.f4BA0] : [b.f4BA0, b.f4B9C];
}

function crawlTurnUa(b, rot) {
  const [hi, lo] = crawlWindow(b);
  if (rot > hi) { b.f3DC4 = 0x22; b.f4BA4 = -2; } else if (rot < lo) { b.f3DC4 = 0x21; b.f4BA4 = 2; }
}

function stateNewbornCrawl(b, enter, exit) {
  const m = b.f3DD8;
  if (enter) {
    b.f3DC4 = 0;
    b.f4B9A = 0;
    b.f4BA4 = 0;
    b.f3E24 = 0;
    let [ax, ay] = b.getBallPoint(m, b.mapFromUBall(0x10));
    ay += 0xA;
    const bp = b.getBallPoint(m, b.mapFromUBall(6));
    const cp = b.getBallPoint(m, b.mapFromUBall(8));
    b.f4B9C = normAngle(ptToPtAngle(bp, [ax, ay]) + 0x80);
    b.f4BA0 = normAngle(ptToPtAngle(cp, [ax, ay]) + 0x80);
    const rot = b.getSpriteRotation1(b.sprite);
    if (crawlMotherFlag(b)) { b.f4B9C -= 0x14; b.f4BA0 += 0x14; } else { b.f4BA0 -= 0x14; b.f4B9C += 0x14; }
    crawlTurnUa(b, rot);
    const [x, y] = b.getSpriteLocation1(b.sprite);
    crawlToward(b, x, y, ax, ay);
    if (b.f3DC4 === 0) b.f3DC4 = 0x21 + (crand(b.rng, 100) >= 0x32 ? 1 : 0);
    b.pushUAction(b.f3DC4);
  }
  if (exit) {
    b.ev('setTargetSprite', null);                             // vslot 0xD8
    return;
  }
  const [popped, flags] = b.popScript();
  if (popped) return;
  if (flags & 1) {
    if (b.f4B9A) { b.setPlanStepStatus(3); return; }
    crawlTurnUa(b, b.getSpriteRotation1(b.sprite));
    const [tx, ty] = b.getBallPoint(m, 0x10);                  // the raw ball 0x10 (sic) [ORIG-BUG OB-32]
    const [x, y] = b.getSpriteLocation1(b.sprite);
    crawlToward(b, x, y, tx, ty + 0xA);
    if (b.f3DC4 === 0) b.f3DC4 = 0x21 + (crand(b.rng, 100) >= 0x32 ? 1 : 0);
    b.pushUAction(b.f3DC4);
    b.bumpAnyToys();
  }
  if (b.f4BA4 !== 0) {
    b.f4B9A = 0;
    if (cRem(b.f3E24, 4) === 0 && crand(b.rng, 100) < 0x46) {
      const a = normAngle(b.getSpriteRotation1(b.sprite) + b.f4BA4);
      b.ev('fudger.setNow', 0x1E0, a);                         // Fudger::SetFudgerNow 0x00443F50
      b.f4B9A = 0;
      const [hi, lo] = crawlWindow(b);
      if (lo < a && a < hi) { b.f4BA4 = 0; b.f4B9A = 1; }
    }
  } else b.f4B9A = 1;
  let [ax, ay] = b.getBallPoint(m, b.mapFromUBall(0x10));
  ay += 0xA;
  const [x, y] = b.getSpriteLocation1(b.sprite);
  if (Math.abs(x - ax) > 5 || Math.abs(y - ay) > 5) {
    b.f4B9A = 0;
    if (cRem(b.f3E24, 4) === 0 && crand(b.rng, 100) < 0x3C) { crawlToward(b, x, y, ax, ay); b.f4B9A = 0; }
  } else b.f4B9A = 1;
  b.f3E24 += 1;
}

export const STATES = {
  [ST_CARRY_PET_DOCK]: stateCarryPetDock,
  [ST_SUCKLING_STAND]: stateSucklingStand,
  [ST_SUCKLING_ON_BACK]: stateSucklingOnBack,
  [ST_NEWBORN_CRAWL]: stateNewbornCrawl,
};
export const PLANS = {
  [PLAN_CARRY_PET]: planCarryPet,
  [PLAN_SUCKLE_SPRITE]: planSuckleSprite,
  [PLAN_GROOM_CAPTURED_SPRITE]: planGroomCapturedSprite,
  [PLAN_PUT_TO_BED]: planPutToBed,
  [PLAN_FIERCE_INFANT]: planFierceInfant,
};
export const GOAL_EXECUTES = {
  [GOAL_CARRY_PET]: goalCarryPetExecute,
  [GOAL_GROOM_CAPTURED_SPRITE]: goalGroomCapturedSpriteExecute,
  [GOAL_PUT_TO_BED]: goalPutToBedExecute,
  [GOAL_FIERCE_INFANT]: goalFierceInfantExecute,
  [GOAL_SUCKLE_SPRITE]: goalSuckleSpriteExecute,
};

// installGoalInfant(Brain, { STATES, PLANS, GOAL_EXECUTES }): the mixin fills what Brain lacks
export function installGoalInfant(cls, registries = {}) {
  const proto = cls.prototype;
  const src = InfantMixin.prototype;
  for (const k of Object.getOwnPropertyNames(src)) {
    if (k === 'constructor') continue;
    if (!(k in proto)) Object.defineProperty(proto, k, Object.getOwnPropertyDescriptor(src, k));
  }
  const { STATES: st, PLANS: pl, GOAL_EXECUTES: ge } = registries;
  if (st) Object.assign(st, STATES);
  if (pl) Object.assign(pl, PLANS);
  if (ge) Object.assign(ge, GOAL_EXECUTES);
}
