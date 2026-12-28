// Pig.dog (class PigSprite): the only breed whose DLL changes behaviour: its goals, plans, state and overridden
// methods.  addresses are Pig.dog's.
import { timeGetTime } from './petmath.js';
import { Brain } from './petbrain.js';
import { registerGoal, registerPlan, registerState, percentChance, rand2, NULL } from './goalmanager.js';
import { DataValue, attDv100, cDiv, isEmpty, EMPTY } from './goalfilters.js';
import { crand, mouseState, planTail, ptIn, rewardAndSucceed } from './goalexec.js';
import { cdiv, normAngle, projectPoint, roundDist } from './locomote.js';
import { EmotionToken } from './petsensors.js';
import { spurtFromShelf } from './caseshelf.js';

const BREED = 'Dogz/Pig';
const STATE_SWATTING_CLS = 0x6200;       // the word at 0x1000B14E
const PLAN_PICK_UP_SPRITE = 0x41, PLAN_PUSH_WITH_NOSE = 0x46, PLAN_NAUGHTY_MAKE_A_MESS = 0x3B;
const REGION_ROOT = 8;                   // Area::GetAdjRegion's number of the ground a pig rolls on

// Neither GetIsDogz (0x18) nor GetIsCatz (0x14), and a PigSprite (dynamic_cast)
const isPig = (b) => !!b.isPig;

function gate(b, b19, b1a, b1b) {
  if (b.f4904 !== -1 && !b19) return false;
  if (b.getIsNewborn() && !b1a) return false;
  return !(b.getIsInfant() && !b1b);
}

const toy45 = (b, sp1) => { const a = b.getAdjValueOf(sp1, 0); return a === 4 || a === 5; };

// -- goals
// GoalRooting::Filter 0x10003830
export function rootingFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 0, 0, 0) || ![0, 1, 3].includes(context) || !b.shl30()) return null;
  if (toy45(b, sp1) || !isPig(b) || !isEmpty(sp1) || !isEmpty(sp2)) return null;
  const hunger = b.getPetBiorhythm2(1), energy = b.getPetBiorhythm2(0);
  if (hunger < 10 && energy > 0x14) return [Math.trunc(75.0 * 1.2), 0x62, EMPTY, EMPTY, -1, -1, -1];
  return [75, 0x4B, EMPTY, EMPTY, -1, -1, -1];
}

// GoalRooting::Execute 0x10003B70: mode +0x3C 0 root about, 1 pick up what was found
export function rootingExecute(b, g, plan) {
  if (g.status === 0) {
    g.f138 = 1;
    if (g.f3C === 0) {
      b.detachSprites(5, 0x29A);
      g.pt.plan = plan;
      g.sp1 = NULL;                                 // not g_EmptySprite (0x10003CE7)
      if (crand(b.rng, 100) < 0x46) g.pt.a28 = 1;
    } else if (g.f3C === 1) {
      g.pt.plan = PLAN_PICK_UP_SPRITE;
      g.pt.sp1 = g.p1;
      g.pt.a28 = 0;
      g.pt.a2c = 1;
    }
  } else if (g.status === 3) {
    if (g.f3C === 0) {
      if (g.pt.a28 === 1) { g.status = 5; return; }
      if (g.sp1 === null) return;
      g.f3C = 1;
    } else if (crand(b.rng, 100) < 0x5A) g.f3C = 0;
    else { g.status = 5; return; }
    g.status = 0;
    b.gm.updateGoals();
  } else if (g.status === 4) g.status = 5;
}

// GoalNaughtyMakeAMess::Filter 0x10002780 / Execute 0x10002A10
export function messFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 0, 0, 0) || (context !== 2 && context !== 3) || !b.shl30() || !b.amIOkToDoStuff()) return null;
  if (!isPig(b) || !isEmpty(sp1) || !isEmpty(sp2)) return null;
  return [100, 0x62, EMPTY, EMPTY, -1, -1, -1];
}
export function messExecute(b, g) {
  if (g.status === 0) { g.f138 = 1; g.pt.plan = PLAN_NAUGHTY_MAKE_A_MESS; } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalPigRollOnGround::Filter 0x10002AE0 / Execute 0x10002D70
export function rollFilter(b, context, event, sp1, sp2) {
  if ((context !== 2 && context !== 3) || !b.amIOkToDoStuff()) return null;
  if (toy45(b, sp1) || !isPig(b) || !isEmpty(sp1)) return null;
  if (!b.getAdjRegion(REGION_ROOT).length || !isEmpty(sp2)) return null;
  return [100, 0x62, EMPTY, EMPTY, -1, -1, -1];
}
export function rollExecute(b, g, plan) {
  if (g.status === 0) {
    b.detachSprites(5, 0x29A);
    g.f138 = 1;
    g.pt.plan = plan;
  } else if (g.status > 2 && g.status <= 4) g.status = 5;
}

// GoalPigPushWithNose::Filter 0x100030C0 / Execute 0x10003570
export function pushFilter(b, context, event, sp1, sp2) {
  if (!gate(b, 0, 0, 1) || (context !== 2 && context !== 3) || b.shl2b() || !b.shl30()) return null;
  if (!b.amIOkToDoStuff() || toy45(b, sp1) || !isPig(b)) return null;
  if (!isEmpty(sp1)) {
    if (b.isSpriteInContainer1(sp1) || b.getAdjValueOf(sp1, 8) > 0x50 || sp1 === b.cursorSprite) return null;
  } else {
    sp1 = b.findSmallDesktopToy();
    if (sp1 === null) return null;
  }
  if (!b.iFeelOkAbout(sp1) || b.iFeelFinickyAbout(sp1)) return null;
  const att = attDv100(b, sp1);
  if (!isEmpty(sp2)) return null;
  const m10 = b.matchAttitude(new DataValue(100, 0x32), 10);
  const m1 = b.matchAttitude(new DataValue(100, 0x4B), 1);
  return [cDiv(att, 3) + cDiv(m10, 3) + m1, 0x62, sp1, EMPTY, -1, -1, -1];
}
export function pushExecute(b, g) {
  if (g.status === 0) {
    if (b.isSpriteInStrongContainer1(g.sp1)) { g.status = 5; return; }
    g.pt.plan = PLAN_PUSH_WITH_NOSE;
    g.pt.sp1 = g.sp2 !== null && g.sp2 !== EMPTY ? g.sp2 : g.sp1;
    g.pt.sp2 = g.p2;
    g.pt.f58 = 0;
  } else if (g.status === 3) { b.eyesNormal(); g.status = 5; } else if (g.status === 4) g.status = 5;
}

// -- plans
// 0x10004280(pet, &pt): +0x3E08 ahead of the pet, off the playpen behind it -> [in the playpen, point]
function rootingPoint(b) {
  const loc = b.getSpriteLocation1(b.sprite), rot = b.getSpriteRotation1(b.sprite);
  const [L, T, R, B] = b.pet.run.playpen;
  let p = loc;
  for (const turn of [0, 0x80]) {
    p = projectPoint(loc, normAngle(rand2(b, -0xF, 0xF) + rot + turn), b.f3E08);
    if (L <= p[0] && p[0] < R && T <= p[1] && p[1] < B) return [true, p];
  }
  return [false, p];
}

// PlanRooting::Execute 0x10003D50
export function planRooting(b, pt) {
  const before = pt.plan, gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    if (pt.a28 === 1) pt.step = 8;
  }
  const s = pt.step;
  if (s === 0) {
    const [ok, p] = rootingPoint(b);
    [pt.f70, pt.f74] = p;
    if (!ok) { gm.planFailure(); return; }
    b.resetLocomoteVariables0();
    b.f3D88 = 4;
    b.f3D75 = 0;
    b.lookForward();
    b.f3D78 = 1;
    b.f3D6C = 0x40;
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (s === 1) {
    if (b.shl.f360 % 10 === 0 && pt.stepTicks14 > 0) {
      const toys = b.getAllToys(null, false, true);
      if (!toys.length) { rewardAndSucceed(b); return; }
      for (const t of toys) {
        if (b.getDistanceToSprite1(t) >= b.f3E08) continue;
        const a = b.getAngleBetweenSprites2(t, b.sprite);
        if (Math.abs(normAngle(b.getSpriteRotation1(b.sprite) - a)) < 0x20) {
          gm.activeGoalToken().sp1 = t;
          pt.sp1 = t;
          gm.setupGoToStep(pt, 4);
          return;
        }
      }
    }
  } else if (s === 2) {
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 4) {
    pt.f6C = b.getAdjValueOf(pt.sp1, 8) <= 0x1E && b.getAdjValueOf(pt.sp1, 4) === -1 ? 1 : 0;
    if (crand(b.rng, 100) < 0x50 && pt.f6C) { rewardAndSucceed(b); return; }
    b.playUAction4(0x183, 0, pt.sp1, b.sprite, true);
    b.lookAtSprite1(pt.sp1);
  } else if (s === 6) {
    if (pt.f6C) { rewardAndSucceed(b); return; }
    b.mapAndPlayPetSound(7);
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 7) {
    gm.planFailure();
    return;
  } else if (s === 8) {
    const [ok, p] = b.getOnscreenIfNeeded();
    if (!ok) { gm.setupGoToStep(pt, 0xC); return; }
    b.resetLocomoteVariables0();
    b.locomoteToPoint2(p[0], p[1]);
  } else if (s === 0xC) b.playDogAction4Full(0x668, 0, pt.sp1, pt.sp2);
  else if (s === 0x10) { rewardAndSucceed(b); return; }
  planTail(b, pt, before);
}

// PlanPigRollOnGround::Execute 0x10002E30
export function planRoll(b, pt) {
  const before = pt.plan;
  if (pt.status === 0) pt.status = 1;
  if (pt.step === 0) {
    if (!b.getAdjRegion(0).length) b.copyAdjRegion(REGION_ROOT, 0);
    const r = b.pickAreaRegionRect(0);
    if (r === null) { b.gm.planFailure(); return; }
    pt.f70 = rand2(b, r[0], r[2]);
    pt.f74 = rand2(b, r[1], r[3]);
    b.resetLocomoteVariables0();
    b.locomoteToPoint2(pt.f70, pt.f74);
  } else if (pt.step === 4) {
    pt.goto = 0;
    b.playUAction4(0x1AA, 0, pt.sp1, pt.sp2, true);
  } else if (pt.step === 8) { rewardAndSucceed(b); return; }
  planTail(b, pt, before);
}

// -- the state: StatePigSwatting::Execute 0x100044B0
export function statePigSwatting(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4948 = 0;
    b.f4B7C = 0;
    const held = b.isSpriteBeingHeldByCursor1(b.f4B20);
    if (crand(rng, 100) < 0x32 && (b.f4B20 === b.cursorSprite || held)) b.lookAtUser();
    else b.setHeadTracking(1, b.f4B20, 0, 0x9C4, 0);
    const d = crand(rng, 100);
    b.f494C = 0;
    b.f4950 = 1;
    b.f4B78 = 0;
    b.f4944 = d >= 0x32 ? 1 : 0;
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  const tgt = b.f4B20;
  if (b.cued(7)) {
    const facing = b.getOrientationInfo(b.mapFromUBall(4), tgt)[2];
    b.setHeadTracking(1, tgt, 0, 0x9C4, 0);
    if (facing >= 0 && facing <= 3) {                          // always
      const miss = b.getSwatMissDistance();
      if (miss > 0x3C && !(b.isSpriteInContainer1(tgt) && miss < 0x64)) { b.setPlanStepStatus(4); return; }
      pigHit(b, tgt);
      return;
    }
  }
  if (!(r & 1)) return;
  let typ = b.getTargetHeight(tgt, b.mapFromUBall(4));
  if (!b.vm.env.shl30) typ = 2;
  const a = typ >= 1 && typ <= 8 ? 0x4F : -1;
  if (crand(rng, 100) < 0x4B) b.mapAndPlayPetSound(0x1F);
  b.pushDogAction(a);
  b.petGetsTiredAndHungry(1, 1);
  if (typ !== b.f494C) { b.f494C = typ; b.f4948 = 0; }
  b.f4B78 += b.f494C === 8 ? 2 : 1;
  if (crand(rng, 100) < 0x14 && b.vm.env.shl30) b.f4950 = (crand(rng, 100) >= 0x32 ? 1 : 0) + 1;
  if ((b.f4B78 > cdiv(b.biorhythm(0), 0x14) && crand(rng, 100) < 0x32)
      || (b.isThisAMouse(tgt) && mouseState(tgt) === 1)) { b.setPlanStepStatus(4); return; }
  b.popScript();
}

// 0x1000466B .. 0x10004A96
function pigHit(b, tgt) {
  const rng = b.rng;
  b.f4B7C = 1;
  const inShelf = b.isSpriteInShelf1(tgt);
  const minimized = inShelf && b.isShelfMinimized();
  if (!inShelf || !b.isShelfHere()) { b.setPlanStepStatus(4); return; }
  const cs = b.gCasePtr();
  const [L, T, R, B] = b.spriteRect(b.sprite), [cL, cT, cR, cB] = b.spriteRect(cs);
  const overCase = L < cR && T < cB && R > cL && B > cT && cB - B > 10;
  const d = crand(rng, 0x32);
  const rot = b.getSpriteRotation1(b.sprite);
  let ang = normAngle(b.f4944 === 0 ? rot + d : rot - d);
  if (tgt === b.cursorSprite && b.cursorF3cc4() < 0x16F8) {
    const p = projectPoint(b.getSpriteLocation1(tgt), ang, 0x32);
    b.setCursorPosition(p[0], p[1]);
  } else {
    ang = -ang;
    if (minimized || overCase) {
      const v = projectPoint([0, 0], ang, 0x19);
      b.caseSetVelocity(v[0], v[1]);
      b.casePlaySound(crand(rng, 7) + 5);
    } else {
      let out = true;
      if (tgt !== cs) {
        const v = projectPoint([0, 0], ang, 10);
        b.caseSetVelocity(v[0], v[1]);
        b.casePlaySound(crand(rng, 7) + 5);
        if (![0x67, 0x2A, 0x3E].includes(b.gm.activeGoalToken().goal)) out = crand(rng, 100) < 0x46;
      }
      if (out && b.getAdjValueOf(tgt, 0) === 6) {
        b.moveSpriteToHere(tgt);
        const a = ((rng.rand() >> 2) & 0xFF) - 0x80;
        spurtFromShelf(b.pet.run, tgt, 10, a);
        b.setUsed(tgt);
        if (b.getAdjValueOf(tgt, 2) === 0x20) b.spritePlayFoleySound(tgt, 1, -1);
        b.setPlanStepStatus(3);
        return;
      }
    }
  }
  if (b.f4B7C && crand(rng, 100) < 0x4B) { b.setPlanStepStatus(3); return; }
  b.newState(b.f4BE8);
}

// -- PigSprite
// made at the first Pig: petbrain.js and this module import each other, so Brain may not exist yet here
const makePigBrain = () => class PigBrain extends Brain {
  constructor(...a) {
    super(...a);
    this.isPig = true;
    this.f4BE8 = register(this.pet.run);
    this.f4C0C = Math.floor(timeGetTime(this.pet.run) / 17);                              // timeGetTime() / 17, InitPet 0x100011A9
  }
  canIPounce() { return false; }                               // 0x10002550
  canISnagHang() { return false; }                             // 0x10002560
  meetFoodFinickinessRequirement(sp) { return sp !== null; }   // 0x10002720
  petJustAteSomething(sp) {                                    // 0x10002450
    super.petJustAteSomething(sp);
    if (this.getAdjValueOf(sp, 0xD) === 0) this.bio[2].increment(1);
  }
  handleMiscEnvironment() {                                    // 0x10001E10
    super.handleMiscEnvironment();
    const t = this.sm.clock();
    if (this.f4C0C < t) {
      const v = this.getPetBiorhythm2(1) - 1;
      if (v > 0x3C) this.setPetBiorhythm3(1, v);
      this.f4C0C = t + 60 * rand2(this, 5, 10);
    }
    if (this.sm.cur !== 9) return;
    let e;
    if (this.getTraitValue2(this.sprite, 2) > 0x3C && this.getOverallEmotionValue(4) < 0x32 && percentChance(this, 0x1E)) e = 4;
    else if (this.getTraitValue2(this.sprite, 3) < 0x1E && this.getOverallEmotionValue(6) < 0x32 && percentChance(this, 0x1E)) e = 6;
    else return;
    const sp = this.f3EE8 || this.cursorSprite;
    this.emotions.addEmotion(new EmotionToken(e, sp, sp, 0, 0x37));
  }
  getSwatMissDistance() {                                      // 0x10004C60: from the nose
    const [x, y] = this.getBallPoint(this.sprite, this.mapFromUBall(0xA));
    const [tx, ty] = this.getSpriteLocation1(this.f4B20);
    let d = roundDist(tx - x, ty - y);
    if (ptIn(this.getSpriteDrawRect1(this.f4B20), x, y)) d = 0;
    if (this.gCasePtr() !== null && this.getIsBehindCase() && ptIn(this.spriteRect(this.gCasePtr()), x, y)) return 1000;
    return d;
  }
  swatSprite1(sp) {                                            // 0x100043F0
    this.resetStack(0, 5);
    this.f4B20 = sp;
    this.newState(this.f4BE8);
  }
};
let pigBrain = null;

// InitPet 0x100011C6 .. 0x1000141E's registrations -> the state's index (+0x4BE8)
export function register(run) {
  const plan = {}, d = 'DEF ';
  registerGoal(run, d, 0x4E90, 'rooting', [0, 0, 0x20, 0, 0, 0, 0, 0], (b, g) => rootingExecute(b, g, plan.rooting), rootingFilter);
  registerGoal(run, d, 0x4E9A, 'make a mess', [0, 0, 0x20, 0, 0, 0, 0, 0], messExecute, messFilter);
  registerGoal(run, d, 0x4E99, 'pigRollOnGround', [0, 0, 0x20, 0, 0, 0, 0, 0], (b, g) => rollExecute(b, g, plan.roll), rollFilter);
  registerGoal(run, d, 0x4E9B, 'pigPushWithNose', [0, 0, 1, 0, 0, 0, 0, 1], pushExecute, pushFilter);
  plan.rooting = registerPlan(run, 'PIG ', 'rooting', planRooting);
  plan.roll = registerPlan(run, 'PIG ', 'pigRollOnGround', planRoll);
  return registerState(run, STATE_SWATTING_CLS, d, 'StatePigSwatting', statePigSwatting);
}

export const brainClass = (breed) => (breed === BREED ? (pigBrain ??= makePigBrain()) : Brain);
