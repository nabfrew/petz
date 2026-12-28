// The pets' side of the Catz / Dogz / Parrot Plush: the goal, plan and (Catz) state each DLL registers
// with SBehaviorRegistry, and PatchDownloadedScripts.
import { GoalToken, EMPTY_SPRITE as EMPTY, N_EXE_GOALS, registerGoal, registerPlan, registerState, regList, cDiv,
  cRem } from '../goalmanager.js';
import { planTail, rewardAndSucceed, ST_DROP_SPRITE } from '../goalexec.js';
import { adj04or05, isEmpty, DataValue, MID_DATA_VALUE } from '../goalfilters.js';
import { parseScp } from '../scriptvm.js';
import { getHostList, areaHost, PetzMatch, M_ALL, CASE } from '../spritesearch.js';
import { timeGetTime } from '../petinit.js';
import { goalSlot10 } from './Music_Box.js';

const GOAL_BYTES = [0, 0, 1, 0, 1, 0, 0, 0];   // +0x14..+0x1B (Goal::Goal(.., 1, ..) then +0x18 = 1)

function cfg(own, adj2, stem, goal, goalName, plan, planName, state, dl, lo) {
  return { own, adj2, stem, dlCat: `\\ptzfiles\\cat\\_cat_${stem}\\_cat_${stem}.scp`,
    dlDog: `\\ptzfiles\\dog\\_dog_${stem}\\_dog_${stem}.scp`, goalKey: ['DEF ', goal], goalName, plan, planName,
    state, dl, lo };
}

export const CATZ = cfg('Toyz/Catz_Plush', 0x26, 'chew_c1', 0x4E91, 'catPlushToy_behavior', 0x6F,
  'catPlushToy_plan', 0x61FE, [0x3C84, 0x3C94, 0x3C98], 100000);
export const DOGZ = cfg('Toyz/Dogz_Plush', 0x27, 'chew_d1', 0x4E92, 'dogPlushToy_behavior', 0x70,
  'DogPlushToy_plan', null, [0x3C80, 0x3C90, 0x3C94], 100000);
export const PARROT = cfg('Toyz/Parrot_Plush', 0x47, 'chew_p1', 0x4E97, 'parrotPlushToy_behavior', 0x73,
  'parrotPlushToy_plan', null, [0x3C80, 0x3C90, 0x3C94], 100002);

// the parsed .scp files, loaded by preload: `${own}|${name}` -> the ScpFile
const DL = new Map();

// the cat's and dog's .scp of the DLL (Toyz/<Plush>/SCP/_CAT_CHEW_X1.scp / _DOG_..)
export async function preload(c, io) {
  for (const [nm, sp] of [[c.dlCat, 'CAT'], [c.dlDog, 'DOG']]) {
    const k = `${c.own}|${nm}`;
    if (DL.has(k)) continue;
    const stem = `_${sp}_${c.stem.toUpperCase()}`;
    const buf = await io.fetchBuf(`${c.own}/SCP/${stem}.scp`).catch(() => null);
    DL.set(k, buf ? parseScp(buf, `${stem}.scp`) : null);
  }
}

const toyBeh = (b, sp) => (sp && typeof sp === 'object' ? b.pet.run.beh[sp.id] ?? null : null);
const trait = (b, i) => b.getTraitValue2(b.sprite, i);         // vslot 0x418
const r100 = (b) => (b.rng.rand() >> 2) % 100;

function goalIndex(b, c) {
  const lst = regList(b.pet.run, 'dllGoals');
  for (let i = 0; i < lst.length; i++) if (lst[i].fourcc === c.goalKey[0] && lst[i].cls === c.goalKey[1]) return N_EXE_GOALS + i;
  return -1;
}

// -- the goal ----------------------------------------------------------------------------------
// Goal Filter (Catz 0x10001CA0)
export function goalFilter(c, b, context, event, sp1, sp2) {
  if (b.f4904 !== -1 && !GOAL_BYTES[5]) return null;
  if (b.getIsNewborn() && !GOAL_BYTES[6]) return null;
  if (b.getIsInfant() && !GOAL_BYTES[7]) return null;
  if (context !== 0 || b.shl30() === 0) return null;
  if (!b.amIOkToDoStuff()) return null;
  if (b.getIsNewborn()) return null;
  if (adj04or05(b, sp1)) return null;
  if (sp1 === null || sp1 === EMPTY) return null;
  if (b.isSpriteInStrongContainer1(sp1)) return null;
  if (b.getAdjValueOf(sp1, 2) !== c.adj2) return null;
  if (!b.iFeelOkAbout(sp1)) return null;
  if (b.iFeelFinickyAbout(sp1)) return null;
  const att = sp1 === EMPTY ? 0 : b.matchAttitudeSprite(new DataValue(100, 100), sp1);
  if (!isEmpty(sp2)) { if (sp2 !== b.cursorSprite) return null; } else sp2 = EMPTY;
  let prio;
  if ([0x14, 5, 6, 0x15, 4, 0xD].includes(event)) prio = sp2 === b.cursorSprite ? 0x62 : 0x4B;
  else prio = 0x19;
  if (sp2 !== b.cursorSprite || event === 0x13) {
    const t = b.gm.getGoalFromHistory(goalIndex(b, c));
    if (t !== null && Math.trunc((b.gm.clock() - t) * (1 / 60)) < 1) {
      if (r100(b) < 0x5F) return null;
    }
  }
  return [cDiv(att, 3) + 1000, prio, sp1, sp2, -1, -1, -1];
}

// Goal Execute (Catz 0x100020D0)
export function goalExecute(c, b, g) {
  const st = g.status;
  if (st !== 0) { if (st > 2 && st <= 4) g.status = 5; return; }
  if (r100(b) < 0x32 && goalSlot10(b) && g.priority === 0x62) {
    g.f138 = 1;
    goalSlot14(b, g.sp1, 0x62);
    g.status = 5;
    return;
  }
  if (b.f338C > 0) { g.status = 5; return; }
  const name = b.getAdjValue(1) === 1 ? c.dlDog : c.dlCat;
  const beh = toyBeh(b, g.sp1);
  // PORT: a toy without the vslot (ToySprite's own) answers false
  if (!beh?.patchDownloadedScripts || !beh.patchDownloadedScripts(b.pet.run, g.sp1, b, name, false)) {
    g.status = 5;
    return;
  }
  b.f3CE8 = b.gm.activeGoalToken().goal;
  g.f138 = 1;
  if (b.getAdjValueOf(g.sp1, 2) !== c.adj2) { g.status = 5; return; }
  g.pt.plan = g.sp1.vars.s3C70;
}

// PetSprite::FindAFoodProp 0x0050E7E0 (vslot 0x830)
export function findAFoodProp(b) {
  const cs = (b.pet.run.case ?? null) !== null ? CASE : null;
  let s = b.myGet1AlpoByAdj(false, null, 0xC, 0, 0x64, -1);
  if (s !== null) return s;
  if (!b.isShelfHere()) return null;
  s = b.myGet1AlpoByAdj(false, cs, 0xC, 0, 0x64, -1);
  if (!b.isSpriteInStrongContainer1(s) && s !== null) return s;
  s = b.myGet1AlpoByAdj(false, null, 0xC, 1, 0x32, -1);
  if (s !== null) return s;
  s = b.myGet1AlpoByAdj(false, cs, 0xC, 1, 0x32, -1);
  if (b.isSpriteInStrongContainer1(s)) return null;
  return s;
}

// Goal vslot 0x14 (Catz 0x100022C0)
export function goalSlot14(b, sp, prio) {
  const f13 = trait(b, 2) >= 0x32 && r100(b) < 0x5A;
  const add = (gid, a = -1, b2 = -1, c = -1, s1 = sp, s2 = EMPTY) => b.gm.addGoal(new GoalToken(gid, prio, s1, s2, a, b2, c));
  if (trait(b, 3) < 0x32 && r100(b) < 0x5A) add(0x52, 0, -1, -1);
  else if (f13) {
    if (b.getAdjValue(1) === 0) add(r100(b) < 0x32 ? 0x5C : 0x61);
    else if (r100(b) < 0x14) add(9);
    else add(0xE);
  } else {
    const food = findAFoodProp(b);
    if (food !== null && r100(b) < 0x32) add(7, 0, -1, -1, food, sp);
    else add(0x47);
  }
}

// -- the plan ----------------------------------------------------------------------------------
// Plan Execute (Catz 0x10002B10)
export function planExecute(c, b, pt) {
  const before = pt.plan, sp1 = pt.sp1;
  if (pt.status === 0) {
    pt.status = 1;
    if (b.getSpriteHoldingSprite1(sp1) !== b.sprite) { b.gm.setupGoToStep(pt, 4); return; }
  }
  const s = pt.step;
  if (s === 0) {
    if (c.state !== null) planSlotC(b, sp1, 0x4E, null);
    else b.dropSprite2(0x4E, null);
  } else if (s === 4) {
    b.resetLocomoteVariables0();
    b.f3D60 = b.f3E08; b.f3D75 = 0; b.f3D6C = 0x28;
    b.locomoteToSprite1(pt.p1);
    if (b.attitudeTowardsSprite(sp1) <= MID_DATA_VALUE) b.eyesMean();
  } else if (s === 6) {
    if (r100(b) < 0x5A) { b.gm.setupGoToStep(pt, 0xC); return; }
  } else if (s === 8) {
    if (b.getAdjValue(1) === 1) b.playDogAction4Full(0x461, 0, sp1, pt.sp2);
    else b.playCatAction4(0x47D, 0, sp1, pt.sp2);
  } else if (s === 0xC) {
    const hi = trait(b, 2) >= 0x32 && r100(b) < 0x5A;
    const a = hi ? 100001 : c.lo;
    if (b.getAdjValue(1) === 1) b.playDogAction4Full(a, 0, sp1, sp1);
    else b.playCatAction4(a, 0, sp1, sp1);
  } else if (s === 0x10) {
    rewardAndSucceed(b);
    return;
  }
  if (before !== pt.plan) return;
  if (cRem(pt.step, 4) === 1) {
    const h = b.getSpriteHoldingSprite1(sp1);
    if (h !== null && h !== undefined && h !== b.sprite) {
      b.resetStack(0, 5);
      rewardAndSucceed(b);
      return;
    }
  }
  planTail(b, pt, before);
}

// Plan vslot 0xC 0x10002DF0 (Catz only)
export function planSlotC(b, toy, ua, sp) {
  b.resetStack(0, 5);
  b.f4B34 = ua;
  b.f4B30 = sp;
  b.newState(toy && typeof toy === 'object' ? toy.vars.s3C74 : ST_DROP_SPRITE);
}

// -- the Catz Plush's state: StateCatPlushToyDropSprite 0x61FE, Execute 0x10002ED0 -------------
export function stateExecute(b, enter, exit) {
  if (enter) {
    if (b.f4904 !== -1) {
      const p = b.findPetByDependentId(b.f4904);
      if ((b.f3EF8 || null) === p) b.f4B34 = 0x4F;                 // both NULL counts (+0x3EF8's 0 is NULL)
    }
    b.pushUAction(b.f4B34);
  }
  if (exit) return;
  const [popped, r] = b.popScript();
  if (popped) return;
  if (b.cued(3)) {
    const held = b.getControlSprite();
    if (b.f3EF8) b.setPetIAmCarrying(null);
    b.detachSprites(-1, 0x29A);
    if (b.f4B30 !== null && held !== null) b.ev('unported', 'Host vslot 0x14', b.f4B30, held, 0);   // PORT: never reached (+0x4B30 NULL)
  }
  if (r & 1) b.setPlanStepStatus(3);
}

// -- the toy's side ----------------------------------------------------------------------------
export function initDl(c, t) {
  t.vars.dl_time = [0, 0, 0, 0];
  t.vars.dl_pet = null; t.vars.dl_idx = 0;
}

// InitToyExtraCode 0x100012C0's SBehaviorRegistry calls (on every init; no rand())
export function register(c, run, t) {
  const v = t.vars;
  v.s3C70 = registerPlan(run, 'DEF ', c.planName, (b, pt) => planExecute(c, b, pt));
  if (c.state !== null) v.s3C74 = registerState(run, c.state, 'DEF ', 'StateCatPlushToyDropSprite', stateExecute);
  registerGoal(run, c.goalKey[0], c.goalKey[1], c.goalName, GOAL_BYTES, (b, g) => goalExecute(c, b, g),
    (b, cx, e, s1, s2) => goalFilter(c, b, cx, e, s1, s2));
}

// PatchDownloadedScripts (Catz 0x10001A80, vslot 0x1F0): the Music Box's with the DLL's fields
export function patchDownloadedScripts(c, run, t, b, name, loadFrames) {
  const v = t.vars, lst = [];
  getHostList(areaHost(run), lst, new PetzMatch(M_ALL), 0, run);
  let i = 0;
  lst.forEach((q, k) => { if (q === b.sprite) i = k; });
  if (!(i >= 0 && i < 4)) i = 0;
  if (b.f338C > 0 || b.f3389 || b.f3E10 || !b.gm.processing) return false;
  const now = Math.trunc(timeGetTime(run) / 17) >>> 0;
  if (!(((v.dl_time[i] + 0xB4) >>> 0) < now)) return false;
  v.dl_time[i] = Math.trunc(timeGetTime(run) / 17);
  if (!b.vm.loadDownloadedScripts(DL.get(`${c.own}|${name}`) ?? null, null)) return false;
  v.dl_pet = b.sprite && typeof b.sprite === 'object' ? b.sprite.id ?? null : null;   // PORT: the pet's id
  v.dl_idx = i;
  return true;
}
