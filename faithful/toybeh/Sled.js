// Sled (Toyz/Sled.toy, Sprite_Sled_X1) and the pets' "ride the sled" goal, plan and state.
import { registerGoal, registerPlan, registerState, EMPTY_SPRITE as EMPTY, cDiv, cRem } from '../goalmanager.js';
import { crand, planTail, rewardAndSucceed, END, V_ALIGN_BALL_TO_PT_SETUP } from '../goalexec.js';
import { adj04or05, isEmpty, DataValue } from '../goalfilters.js';
import { getHostList, areaHost, AdjMatch, M_ALL, T_EQ, isToy } from '../spritesearch.js';
import { Toy } from './_toy.js';
import { toyRunClicksGrabbed } from './_grab.js';
import { horizonAt } from './_foley.js';
import * as PP from './_plush_pet.js';
import { cmod, getDrawPoint, setDrawPoint, smoothPolarOffset } from '../scenebeh/_engine.js';

const K_SLOWEST = 10.0;                       // 0x100054C0
const K_DECREASE = 2.0;                       // 0x100054B8
const K_LOOP = 33.0;                          // 0x10005878
const ANGLE_L = 0.95, ANGLE_R = 0.05;         // 0x10005888 / 0x10005880
const GOAL_BYTES = [0, 0, 1, 0, 1, 0, 0, 0];
const PLAN_SWAT_SPRITE = 0x61;
const DL_CFG = { own: 'Toyz/Sled' };          // no .scp in the DLL

const r = (b, n) => cmod(b.rng.rand() >> 2, n);
const alpoSpeed = (sp) => (sp != null && typeof sp === 'object' ? Number((sp.vars ?? {}).s3BD8 ?? 0.0) : 0.0);

// -- the goal sled_rideOnSled --------------------------------------------------------------------
// the Filter's search 0x10001ECC..0x10002036: the draw point on a "Snow" sprite of adj 0 == 4
function onSnow(b, sp) {
  const run = b.pet.run, lst = [];
  getHostList(areaHost(run), lst, new AdjMatch(M_ALL, [[0, T_EQ, 4]]), 0, run);
  let hit = false;
  for (const q of lst) {
    if (b.getNameOf(q) !== 'Snow') continue;
    const [x, y] = getDrawPoint(sp), d = q.rect;
    if (d[0] <= x && x < d[2] && d[1] <= y && y < d[3]) hit = true;
  }
  return hit;
}

// GoalRideOnSled::Filter 0x10001D60
export function goalFilter(b, context, event, sp1, sp2) {
  if (b.f4904 !== -1 && !GOAL_BYTES[5]) return null;
  if (b.getIsNewborn() && !GOAL_BYTES[6]) return null;
  if (b.getIsInfant() && !GOAL_BYTES[7]) return null;
  if (context !== 0 || b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (adj04or05(b, sp1)) return null;
  if (sp1 == null || sp1 === EMPTY) return null;
  if (!isToy(sp1)) return null;
  if (b.getAdjValueOf(sp1, 2) !== 0x30) return null;
  if (b.isSpriteInContainer1(sp1)) return null;
  if (!onSnow(b, sp1) || alpoSpeed(sp1) > 0.0) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  let factor = 1.0;
  if (!isEmpty(sp2)) {
    if (sp2 !== b.cursorSprite) return null;
    factor = 0.5;
  }
  let m = b.matchAttitude(new DataValue(100, 100), 5);
  m += b.matchAttitude(new DataValue(100, 100), 0);
  return [Math.trunc((cDiv(att, 3) + cDiv(m, 2)) * factor), 0x62, sp1, EMPTY, -1, -1, -1];
}

// GoalRideOnSled::Execute 0x10002620
export function goalExecute(b, g) {
  const st = g.status;
  if (st === 0) {
    if (b.getAdjValueOf(g.sp1, 2) !== 0x30) { g.status = 5; return; }
    g.pt.plan = g.f134 <= 1 ? g.sp1.vars.s3C70 : PLAN_SWAT_SPRITE;
  } else if (st === 3) g.status = 5;
  else if (st === 4) {
    if (g.f134 === 0 && b.getSpriteHoldingSprite1(g.sp1) == null) {
      if (r(b, 100) < 0x32) g.f134 += 1;
      b.gm.activeGoalToken().status = 0;
      b.gm.updateGoals();
      return;
    }
    g.status = 5;
  }
}

// -- the plan sled_runAndSlidePlan: PlanRideOnSled::Execute 0x10002740 ---------------------------
export function planExecute(b, pt) {
  const before = pt.plan, gm = b.gm;
  if (pt.status === 0) { pt.status = 1; pt.f58 = 0; }
  const s = pt.step;
  if (s === 0) {
    b.resetLocomoteVariables0();
    b.f3D6C = 0x40;
    b.f3D60 = cDiv(b.f3E08, 2);
    b.locomoteToSprite1(pt.p1);
  } else if (s === 4) {
    pt.goto = 0;
    b.f3CCC = [...getDrawPoint(pt.sp1)];
    b.f4BBC = pt.sp1;
    rideOnSled2(b, pt.sp1);
  } else if (s === 7) {
    pt.f58 += 1;
    if (pt.f58 >= 2 && r(b, 100) < 0x32) { gm.planFailure(); return; }
    gm.setupGoToStep(pt, 0);
    return;
  } else if (s === 8) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1 && (b.isSpriteInContainer1(pt.sp1) || b.getSpriteHoldingSprite1(pt.sp1) != null)) {
    b.resetStack(2, 5);
    gm.planFailure();
    return;
  }
  planTail(b, pt, before);
}

// RideOnSled2 0x100029A0
function rideOnSled2(b, sp) {
  b.resetStack(1, 5);
  b.f4B20 = sp;
  b.newState(sp.vars.s3C74);
}

// -- the state StateJumpOnAndRideSled ------------------------------------------------------------
const pickAngle = (v) => Math.PI * (v.flip ? ANGLE_L : ANGLE_R);

function playSledSound(run, t) {
  const idx = t.vars.s3BD8 > K_LOOP ? cmod(run.rand() >> 2, 2) + 3 : cmod(run.rand() >> 2, 3);
  run.sound(t, idx, 0, 100, 0, 0);
}

function startRiding(b, sp, fast) {
  const v = sp.vars;
  v.physical = false; v.f3667 = false; v.clipable = false;
  v.s3BD8 = r(b, 10) + (fast ? 20 : 10);
  v.s3BE0 = pickAngle(v);
  playSledSound(b.pet.run, sp);
}

// StateJumpOnAndRideSled::Execute 0x10002A60
export function stateExecute(b, enter, exit) {
  const rng = b.rng;
  if (enter) {
    b.f4B7C = 0; b.f4B98 = 0; b.f4B78 = 0; b.f4B9C = 0;
    b.vm.f214 = 0;
    b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C);
    b.f3B8C = b.f4B20;
    b.f3B90 = b.f4B20 != null ? 3 : -1;
    const [x, y] = b.f3CCC;
    b.vm.pushScriptElements(V_ALIGN_BALL_TO_PT_SETUP, b.mapFromUBall(0x14), x, y, END);
    b.pushUAction(0x53);
  }
  if (exit) {
    b.f3B8C = null;
    b.ev('fudger.setDriftTarget', 0x1E0, 0);
    b.f3B90 = -1;
    b.vm.f214 = 1;
    return;
  }
  if (crand(rng, 100) < 10) b.makeVocalSound(null, true);
  const [popped, res] = b.popScript();
  if (popped) return;
  const sled = b.f4B20;
  if (b.cued(0)) {
    const [px, py] = b.getSpriteLocation1(sled);
    const dx = b.f3CCC[0] - px, dy = b.f3CCC[1] - py;
    const d = Math.sqrt(dx * dx + dy * dy), n = Math.trunc(d);
    if ((d - n >= 0.5 ? n + 1 : n) > 0x19) { b.setPlanStepStatus(4); return; }
    const rot = b.getSpriteRotation1(b.sprite);
    startRiding(b, sled, sled.vars.flip ? rot > 0 && rot < 0x40 : rot > -0x40 && rot < 0);
    b.f4B7C = 1;
    b.lookAtUser();
  }
  if (b.cued(3)) b.f4B7C = 0;
  if (b.f4B7C) {
    const [lx, ly] = b.getSpriteLocation1(sled);
    const [bx, by] = b.getBallPoint(b.sprite, b.mapFromUBall(0x14));
    const rr = b.getSpriteDrawRect1(b.sprite);
    const dx = lx - bx, dy = ly - by - 10;
    b.setDrawRect([rr[0] + dx, rr[1] + dy, rr[2] + dx, rr[3] + dy]);
  }
  if (!(res & 1)) return;
  if (b.f4B98) { b.setPlanStepStatus(3); return; }
  b.f4B78 += 1;
  if (b.f4B78 > 3 && alpoSpeed(sled) < 5.0) {
    if (b.getTraitValue2(b.sprite, 5) > 0x32 && crand(rng, 100) < 0x4B) {
      b.f4B98 = 1;
      b.pushUAction(0x55);
    } else {
      b.setPlanStepStatus(3);
      return;
    }
  }
  if (crand(rng, 100) < 10) b.lookAtRandomPoint();
  else if (crand(rng, 100) < 10) b.lookAtUser();
  if (!b.f4B98) b.pushUAction(0x54);
  if (crand(rng, 100) < 10) b.f4B9C = Math.min(b.f4B9C + 1, 5);
  else if (crand(rng, 100) < 10) b.f4B9C = Math.max(b.f4B9C - 1, -5);
  b.ev('fudger.setDriftTarget', 0x1E0, b.f4B9C);
  b.popScript();
}

// -- the toy ---------------------------------------------------------------------------------------
export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { wait: -1, flip: true, ride_sound: false });   // +0x3C90, +0x3C94, +0x3C95
  }

  // InitToyExtraCode 0x100012E0
  initExtra(run, t, first) {
    if (first) {
      this.setAdj(t, 2, 0x30);
      this.setAdj(t, 6, 9);
      this.setAdj(t, 7, 12);
      this.setAdj(t, 8, 100);
      this.setAdj(t, 9, 100);
      this.setAdj(t, 10, ((run.rand() >> 2) % 5) + 20);
      this.setAdj(t, 26, ((run.rand() >> 2) % 11) + 15);
      this.setAdj(t, 35, 100);
    }
    PP.initDl(null, t);
    registerGoal(run, 'DEF ', 0x4E9F, 'sled_rideOnSled', GOAL_BYTES, goalExecute, goalFilter);
    t.vars.s3C70 = registerPlan(run, 'DEF ', 'sled_runAndSlidePlan', planExecute);
    t.vars.s3C74 = registerState(run, 0x6202, 'DEF ', 'StateJumpOnAndRideSled', stateExecute);
  }

  // PatchDownloadedScripts 0x10001B40 (vslot 0x1F0; never reached)
  patchDownloadedScripts(run, t, b, name, loadFrames) {
    return PP.patchDownloadedScripts(DL_CFG, run, t, b, name, loadFrames);
  }

  // Host RunUpdate 0x10001A10
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (!this.getPhysical(run, t)) {
      if (v.wait >= 0) v.wait -= 1;
      else {
        if (v.ride_sound) playSledSound(run, t);
        v.ride_sound = false;
        smoothPolarOffset(t, v.s3BD8, v.s3BE0);                    // vslot 0x2CC
        if (t.player.empty()) this.pickNextState(run, t);
      }
    }
    run.updateFilmstripAndRect(t);
  }

  // PickNextState 0x10001840
  pickNextState(run, t) {
    const v = t.vars;
    v.s3BD8 -= K_DECREASE;
    if (v.s3BD8 < K_SLOWEST) {                                     // StopRiding
      v.physical = true; v.f3667 = true; v.clipable = true;
      return;
    }
    const [l, , rt] = t.rect;
    const [pl, , pr] = run.playpen;
    if (rt < pl || l > pr) {
      v.flip = !v.flip;
      v.s3BE0 = pickAngle(v);
      const [px, py] = getDrawPoint(t);
      const h = horizonAt(run, px, py), n = py - h - 0x32;
      let y = h;
      if (n > 0) y += cmod(run.rand() >> 2, n);
      const half = cDiv(rt - l, 2);
      setDrawPoint(t, v.flip ? pr + half + 5 : pl - half - 5, y);
      v.ride_sound = true;
      v.wait = cmod(run.rand() >> 2, 10) + 6;
    }
    t.player.pushGroup(v.flip ? 'MoveL' : 'MoveR');
  }

  // RunClicksGrabbed 0x100019F0 (vslot 0x19C): ToySprite's, +0x3C94 = 1
  runClicksGrabbed(run, t, group) {
    toyRunClicksGrabbed(run, this, t, group);
    t.vars.flip = true;
  }

  // PlayFoleySound 0x10001B20: kinds 0 and 5 silent
  foley(run, t, kind, flavor) {
    if (kind === 0 || kind === 5) return;
    super.foley(run, t, kind, flavor);
  }
}
