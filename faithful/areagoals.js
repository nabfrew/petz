// The goals the Area DLLs register in their RealInitArea (Family Room.env, Back Yard.env, Snow Scene.env), once
// at start-up.
import { deleteDigSprite } from './petbrain.js';           // (first: petbrain loads goalfilters / goalexec)
import { registerGoal, registerPlan, registerState, cDiv } from './goalmanager.js';
import { planTail, rewardAndSucceed } from './goalexec.js';
import { isEmpty, DataValue, EMPTY } from './goalfilters.js';
import { normAngle } from './locomote.js';
import { utilSprite } from './petsensors.js';
import * as X87 from './x87.js';
import * as PP from './toybeh/_plush_pet.js';
import { horizonAt } from './toybeh/_foley.js';

const PLAN_GO_TO_SPRITE = 0x23, PLAN_METASCRIPT = 0x36;
const C_1_1 = 1.1, C_005 = 0.005;                          // Snow Scene 0x100092D0, 0x100092C8

const FIRE = 'familyRoom_watchFire';
const FIRE_BYTES = [0, 0, 1, 0, 0, 0, 0, 1];               // +0x14..+0x1B
const DOG_BYTES = [0, 0, 1, 0, 1, 0, 0, 0];
const SNOW_BYTES = [0, 0, 1, 0, 1, 0, 0, 1];

function gate(b, bytes) {
  if (b.f4904 !== -1 && !bytes[5]) return false;
  if (b.getIsNewborn() && !bytes[6]) return false;
  return !(b.getIsInfant() && !bytes[7]);
}

const shlOk = (b) => !(b.shl != null && b.shl.b2B) && b.shl30() !== 0;
const ma = (b, x, y, trait) => b.matchAttitude(new DataValue(x, y), trait);
const activeGoalName = (b) => b.gm.registry.goal(b.gm.activeGoalToken().goal)?.name ?? '';
const r100 = (b) => (b.rng.rand() >> 2) % 100;

function metascript(g, a28, a2c, a30) {
  g.pt.plan = PLAN_METASCRIPT;
  g.pt.a28 = a28; g.pt.a2c = a2c; g.pt.a30 = a30;
}

function done(g) { if (g.status > 2 && g.status <= 4) g.status = 5; }

// -- Family Room: familyRoom_watchFire: Filter 0x10001B50, Execute 0x10002390 ---------------------
export function fireFilter(b, context, event, sp1, sp2) {
  if (!gate(b, FIRE_BYTES) || (context !== 0 && context !== 3) || !shlOk(b)) return null;
  if (!b.amIOkToDoStuff()) return null;
  if ((event !== 0x11 && event !== 0x12) || b.getNameOf(sp1) !== 'Fire') return null;
  if (event === 0x12 && activeGoalName(b) !== FIRE) return null;
  if (context === 3 && !b.getActiveOf(sp1)) return null;
  if (!b.iFeelOkAbout(sp1) || b.iFeelFinickyAbout(sp1)) return null;
  const att = b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!isEmpty(sp2)) return null;
  if (event === 0x12) return [cDiv(att, 3) + 500, 100, sp1, EMPTY, 1, -1, -1];
  const m6 = ma(b, 100, 0x4B, 6);
  const m0 = ma(b, 0, 0x32, 0);
  return [cDiv(att, 3) + m6 + cDiv(m0, 3), 0x63, sp1, EMPTY, 0, -1, -1];
}

export function fireExecute(b, g) {
  const st = g.status;
  if (st === 0) {
    g.f138 = 1;
    if (g.a28 !== 0) g.f3C = 2;
    if (g.f3C === 0) {
      g.pt.plan = PLAN_GO_TO_SPRITE;
      g.pt.sp1 = g.sp1;
      g.pt.a28 = -4; g.pt.a2c = b.f3E08; g.pt.a30 = 1;
      return;
    }
    if (g.f3C === 1) {
      let ua = 0x1C8;
      if (r100(b) < 1 && r100(b) < 0x14) ua = 0x1C9;
      metascript(g, ua, 1, 0);
      return;
    }
    if (g.f3C === 2) {
      b.resetStack(1, 5);
      metascript(g, 0x1E9, 1, 0);
      return;
    }
  }
  if (st === 4) g.status = 5;
  else if (st === 0 || st === 3) {
    if (g.f3C !== 0) { g.status = 5; return; }
    g.f3C = 1;
    b.gm.activeGoalToken().status = 0;
    b.gm.updateGoals();
  }
}

// -- Back Yard: backyard_distantDogBarking: Filter 0x10001200, Execute 0x10001520 -------------------
const BACK_YARD_CFG = { own: 'Area/Back_Yard' };           // no .scp in the DLL's library list

export function dogFilter(b, context, event, sp1) {
  if (!gate(b, DOG_BYTES) || context !== 0 || b.getAdjValue(1) !== 1 || !shlOk(b)) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.getIsNewborn() || event !== 0xD || b.getNameOf(sp1) !== 'DistantDog') return null;
  if (b.getTraitValue2(b.sprite, 3) <= 0x4B) return null;
  const n = b.mapTraitToRange(3, 0, 100);
  if (r100(b) >= n) return null;
  return [ma(b, 100, 0x4B, 3), 0x62, EMPTY, EMPTY, -1, -1, -1];
}

// The .scp it asks for is on no CD: the load always fails, status 5.  [ORIG-BUG OB-491]
export function dogExecute(b, g) {
  if (g.status !== 0) { done(g); return; }
  if (b.f338C <= 0) {
    const run = b.pet.run;
    const name = b.getAdjValue(1) === 1 ? '\\ptzfiles\\dog\\_dog_backyard\\_dog_backyard.scp' : 'none';
    if (PP.patchDownloadedScripts(BACK_YARD_CFG, run, { vars: run.vars }, b, name, 0)) {
      b.f3CE8 = b.gm.activeGoalToken().goal;
      b.detachSprites(-1, 0x29A);
      g.f138 = 1;
      metascript(g, 100000, 0, 0);
      return;
    }
  }
  g.status = 5;
}

// -- Snow Scene: snowscene_actCold: Filter 0x10004470, Execute 0x100047B0 ---------------------------
// Clothing::GetBallzWornOn 0x00404D90
function worn(b) {
  const cl = b.pet.drawer?.L?.clothing ?? null;
  if (cl === null) return null;
  if (cl.flat.length) return cl.flat[0].xb ?? null;
  return cl.add.length ? cl.add[0].xb ?? null : null;
}

export function coldFilter(b, context, event, sp1) {
  if (!gate(b, SNOW_BYTES) || context !== 0 || !shlOk(b)) return null;
  if (event !== 0xD || b.getNameOf(sp1) !== 'ActCold' || worn(b) !== null) return null;
  if (b.getTraitValue2(b.sprite, 0xE) >= 0x4B) return null;
  const att = ma(b, 0, 0x4B, 0xE);
  let w;
  if (b.bio[8].getVal() < b.getAdultAge()) w = Math.trunc(att * C_1_1);
  else {
    const v = b.bio[3].getVal();
    w = v > 0x3C ? Math.trunc(att * (v * C_005 + 1.0)) : att;
  }
  return [w, 0x62, EMPTY, EMPTY, -1, -1, -1];
}

export function coldExecute(b, g) {
  if (g.status !== 0) { done(g); return; }
  g.f138 = 1;
  metascript(g, 0x1CB, 0, 0);
  const d = cDiv(100, b.mapTraitToRange(0xE, 1, 0x32));
  const u = cDiv(100, b.mapTraitToRange(0xE, 1, 0x32));
  b.bio[0].decrement(d);
  b.bio[3].increment(u);
}

// -- Snow Scene: snowscene_runAndSlide: Filter 0x10004CC0, Execute 0x10004F50 -----------------------
export function slideFilter(b, context, event, sp1) {
  if (!gate(b, SNOW_BYTES) || context !== 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (!shlOk(b) || sp1 == null || event !== 0xD || b.getNameOf(sp1) !== 'RunAndSlide') return null;
  let m = ma(b, 100, 0x32, 1);
  m += ma(b, 100, 0x32, 0);
  return [cDiv(m, 2), 0x62, sp1, EMPTY, -1, -1, -1];
}

export function slideExecute(b, g) {
  if (g.status !== 0) { done(g); return; }
  g.f138 = 1;
  g.pt.plan = g.sp1.vars.s3C68;
  g.pt.a28 = 0x1CC;
  g.pt.sp1 = g.sp1;
}

// the plan's Execute 0x10005020
export function slidePlan(b, pt) {
  const before = pt.plan, gm = b.gm;
  if (pt.status === 0) {
    pt.status = 1;
    pt.f50 = 0;
    if (pt.a30 === 1) { gm.setupGoToStep(pt, 0xC); return; }
  }
  const s = pt.step;
  if (s === 0) {
    b.detachSprites(-1, 0x29A);
    const [x, y] = b.getSpriteLocation1(b.sprite);
    if (!(Math.abs(b.getSpriteRotation1(b.sprite)) > 0x60 && y - horizonAt(b.pet.run, x, y) < b.f3E08)) {
      gm.setupGoToStep(pt, 4);
      return;
    }
    b.playUAction4(r100(b) >= 0x32 ? 0x43 : 0x42, 0, pt.sp1, pt.sp1, 1);
  } else if (s === 4) {
    b.f4BA4 = normAngle(b.getSpriteRotation1(b.sprite) - 0x80);
    runAndSlide(b, pt.a28, 0, pt.sp1, pt.sp2);
    pt.f50 += 1;
  } else if (s === 8) {
    const n = pt.f50 > 6 ? 0x62 : pt.f50 * 15;
    if (r100(b) < n) rewardAndSucceed(b);
    else gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 0xC) b.gimmeSpace0();
  else if (s === 0xE) { gm.setupGoToStep(pt, 0); return; }
  planTail(b, pt, before);
}

// 0x100052D0 (a dog) / 0x100053C0 (a cat)
function runAndSlide(b, action, flag, sp1, sp2) {
  b.f4B98 = flag ? 1 : 0;
  b.resetStack(0, 5);
  b.f4B34 = 0;
  b.f4B20 = sp1;
  b.f4B30 = sp2;
  if (b.getAdjValue(1) === 1) b.pushDogAction(action);
  else b.pushCatAction(action);
  b.newState(sp1.vars.s3C6C);
}

// the state's Execute 0x100054F0; the angle +0x4BA4 (256ths of a turn) goes to fcos / fsin as it is.  [ORIG-BUG OB-492]
export function slideState(b, enter, exit) {
  if (enter) {
    b.f3EA4 = b.f4B98;
    b.f4B7C = 0;
    b.f4B99 = 0;
    b.f4BA4 = normAngle(b.getSpriteRotation1(b.sprite) - 0x80);
    b.f4BA0 = 0;
    if (b.f4B34 !== 0) b.pushUAction(b.f4B34);
  }
  if (exit) {
    if (b.f4AD0 !== null) { deleteDigSprite(b); b.f4AD0 = null; }
    b.stopAnySocialDiversion();
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    return;
  }
  b.ifOffscreenThenAnimateOnscreen();
  const [popped, r] = b.popScript();
  if (popped) return;
  const run = b.pet.run;
  if (b.cued(5)) b.lookAt(b.f4B30);
  if (b.cued(4) && b.vmSprite330C() !== b.f4B20) b.lookAt(b.f4B20);
  if (b.cued(0x1B) && !b.f4B99) {
    b.f4B99 = 1;
    b.f4BA0 = b.mapTraitToRange(0, 0x19, 0xF);
  }
  if (b.isShelfHere()) {
    const p = b.sprite.rect, c = run.case.s.rect;
    if (c[0] < p[2] && c[1] < p[3] && c[2] > p[0] && c[3] > p[1]) b.setPlanStepStatus(3);
  }
  const [dx, dy] = b.getDrawPoint();
  if (dy - horizonAt(run, dx, dy) < b.f3E08) b.setPlanStepStatus(3);
  if (b.f4B99) {
    if (b.f4BA0 <= 0) b.f4B99 = 0;
    const [x, y] = b.getSpriteLocation1(b.sprite), a = b.f4BA4, v = b.f4BA0;
    b.setDrawPoint(x + Math.trunc(X87.cosMul(a, v)), y + Math.trunc(X87.sinMul(a, v)));
    b.f4BA0 -= 1;
  }
  if (r & 1 && !b.f4B99) b.setPlanStepStatus(3);
}

// -- Snow Scene: snowscene_watchSnowman: Filter 0x100048F0, GetAdjValue(2) 0x2E and 0x2F at once: never picked.  [ORIG-BUG OB-490]
export function snowmanFilter(b, context) {
  if (gate(b, SNOW_BYTES) && context === 0) b.amIOkToDoStuff();
  return null;
}

// -- the registrations.  PORT: in a session only -------------------------------
export function registerFamilyRoom(run) {
  if (run.session) registerGoal(run, 'DEF ', 0x4E94, FIRE, FIRE_BYTES, fireExecute, fireFilter);
}

export function registerBackYard(run) {
  if (!run.session) return;
  PP.initDl(null, { vars: run.vars });                     // area +0x94C dl_pet, +0x954 dl_idx, +0x958 dl_time[4]
  registerGoal(run, 'DEF ', 0x4E93, 'backyard_distantDogBarking', DOG_BYTES, dogExecute, dogFilter);
}

export function registerSnowScene(run) {
  if (!run.session) return;
  registerGoal(run, 'DEF ', 0x4E9C, 'snowscene_actCold', SNOW_BYTES, coldExecute, coldFilter);
  registerGoal(run, 'DEF ', 0x4E9E, 'snowscene_runAndSlide', SNOW_BYTES, slideExecute, slideFilter);
  const v = utilSprite(run, 'runAndSlide').vars;
  v.s3C68 = registerPlan(run, 'DEF ', 'snowscene_runAndSlide', slidePlan);
  v.s3C6C = registerState(run, 0x6201, 'DEF ', 'StateRunAndSlide', slideState);
  registerGoal(run, 'DEF ', 0x4E9D, 'snowscene_watchSnowman', SNOW_BYTES, null, snowmanFilter);
}
