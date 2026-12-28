// Beach.env: clouds (Sprite_Clds, RunUpdate 0x10001DF0), plane (Sprite_Plns, RunUpdate
// 0x100023B0) and wave (Sprite_Wave, RunUpdate 0x10001120), started by the area RunUpdate
// 0x10002800.
import { PLAYPEN, areaSound, choice, getDrawPoint, propInit, propRunUpdate, propStart, setDrawPoint, smoothPolarOffset } from './_engine.js';
import { pc } from './Back_Yard.js';
import { AdjMatch, Match, M_ALL, T_EQ, T_NE, getHostList, areaHost, getAdj, isPet } from '../spritesearch.js';

const CLOUD_GROUPS = ['PropA', 'PropB', 'PropC'];
const CLOUD_Z = [1000, 2000, 3000];
const CLOUD_SPEED = [1.2, 0.8, 0.4];
const PLANE_GROUPS = ['PropA', 'PropB', 'PropC', 'PropD'];
const PLANE_SPEED = [2.0, 1.6];
const SKY = [0, 0, 1024, 75];

function outOfPlaypen(p) {
  const r = p.rect, pp = PLAYPEN;
  return !(r[0] < pp[2] && r[1] < pp[3] && r[2] > pp[0] && r[3] > pp[1]);
}

function skyRect(run) { run.rand(); return SKY; }

class Drifter {
  constructor(run, p) { Object.assign(p.vars, { s3BD8: 0, s3BE0: 0, s3BE8: 0, s3BF0: 0 }); }
}

class Cloud extends Drifter {
  constructor(run, p) { super(run, p); p.vars.h838 = 0; }

  start(run, p, right) {    // Start 0x10001EE0
    const R = skyRect(run);
    if (run.area.includes(p)) return;
    const v = p.vars, fp = p.player, st = p.strip;
    const k = run.percentChance(50) ? (run.rand() >> 2) % 2 : (run.rand() >> 2) % 3;
    v.h838 = k;
    p.z = -50000 - CLOUD_Z[k];
    p.flag = true;
    fp.reset(false);
    const name = CLOUD_GROUPS[k], i = st.commentIndex(name);
    if (i >= 0) fp.jumpCut(i);
    fp.pushGroup(name);
    const b = st.bounds(i), h = Math.trunc(b[3] / 2);
    const m = (run.rand() >> 2) % (R[3] - h);
    const dx = right ? R[0] - b[2] : R[2] - b[0], dy = m - h;
    p.rect = [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
    v.s3BD8 = ((run.rand() >> 2) % 40) * 0.01 + CLOUD_SPEED[k];
    v.s3BE0 = right ? 0.0 : Math.PI;
    p.frame = fp.cur;
    run.moveToArea(p);
  }

  update(run, p) {          // RunUpdate 0x10001DF0
    const v = p.vars, fp = p.player;
    if (fp.empty()) fp.pushGroup(CLOUD_GROUPS[v.h838]);
    smoothPolarOffset(p, v.s3BD8, v.s3BE0);
    if (outOfPlaypen(p)) run.moveToCrib(p);
    if (run.tick % 5 === 0) run.updateFilmstripAndRect(p);
  }
}

class Plane extends Drifter {
  start(run, p, fast, right) {   // Start 0x10002450
    const R = skyRect(run);
    if (run.area.includes(p)) return;
    const v = p.vars, fp = p.player, st = p.strip;
    p.z = -50000;
    p.flag = true;
    fp.reset(false);
    const name = PLANE_GROUPS[(right ? 0 : 2) + (fast ? 0 : 1)], i = st.commentIndex(name);
    if (i >= 0) fp.jumpCut(i);
    fp.pushGroup(name);
    const b = st.bounds(i);
    const m = (run.rand() >> 2) % (R[3] - b[3]);
    const dx = right ? R[0] - b[2] : R[2] - b[0];
    p.rect = [b[0] + dx, b[1] + m, b[2] + dx, b[3] + m];
    v.s3BD8 = ((run.rand() >> 2) % 40) * 0.01 + PLANE_SPEED[fast ? 0 : 1];
    v.s3BE0 = right ? 0.0 : Math.PI;
    p.frame = fp.cur;
    run.moveToArea(p);
  }

  update(run, p) {          // RunUpdate 0x100023B0
    smoothPolarOffset(p, p.vars.s3BD8, p.vars.s3BE0);
    if (outOfPlaypen(p)) run.moveToCrib(p);
  }
}

// every corner of r in q, edges included
const inside = (r, q) => q[0] <= r[0] && r[0] <= q[2] && q[1] <= r[1] && r[1] <= q[3] &&
  q[0] <= r[2] && r[2] <= q[2] && q[1] <= r[3] && r[3] <= q[3];

// Sprite_Wave.  h878 middle frame, h888 the toy dragged out to sea (h88C/h890 its point, h894 its
// sink speed, h898 point y - rect top).
class Wave {
  constructor(run, p) {
    propInit(p, 2, false, 0, 0);
    const v = p.vars;
    v.h878 = 0; v.h888 = null; v.h88C = 0; v.h890 = 0; v.h894 = 0; v.h898 = 0;
  }

  start(run, p) {           // Start 0x10001AA0
    propStart(run, p, 1);
    const v = p.vars, fp = p.player, st = p.strip;
    v.h878 = fp.cur + Math.trunc(st.commentCount(fp.cur) / 2);
    const pp = PLAYPEN;
    const x = (run.rand() >> 2) % (pp[2] - pp[0]);
    const m = run.percentChance(25) ? 50 : 25;
    const y = Math.max(500, pp[3]) + (run.rand() >> 2) % m;
    setDrawPoint(p, x, y);
    p.xsErase = true;                       // 0x10001B91: XSprite +0x13D = 1 (xstage.js)
    run.updateFilmstripAndRect(p);
  }

  update(run, p) {          // RunUpdate 0x10001120:
    propRunUpdate(run, p);
    if (run.tick % 14 === 0) {                                      // g_ShlGlobals+0x360, 0x10001179
      const lst = [];
      getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
      const w = p.rect;
      for (const sp of lst) {
        if (!isPet(sp)) continue;                                   // vslot 0x10 GetIsPetz
        const r = sp.rect;
        if (w[0] < r[2] && w[1] < r[3] && w[2] > r[0] && w[3] > r[1]) run.event(p, 'pushEvent', 0xE, sp.id);   // 0x10001243
      }
    }
    const pt = getDrawPoint(p);
    if (p.player.cur === p.vars.h878) this.wash(run, p, pt);
    this.drag(run, p);
  }

  wash(run, p, pt) {        // 0x1000128D
    const m = new AdjMatch(M_ALL, [[0, T_EQ, 6], [2, T_NE, 0x10], [2, T_NE, 0x1C]]);
    const lst = [];
    getHostList(areaHost(run), lst, m, 0, run);
    const n = lst.length, v = p.vars;
    if ((n <= 5 && pc(run, 4)) || (n <= 10 && pc(run, 2))) {
      let name;
      if (pc(run, 50)) {
        if (pc(run, 95)) name = pc(run, 50) ? 'Driftwood' : 'Fish Bone';
        else if (pc(run, 50)) name = pc(run, 50) ? 'Red Boomerang' : 'Plate of Leftovers';
        else name = pc(run, 50) ? 'Catz Plush' : 'Dogz Plush';
      } else if (pc(run, 50)) name = pc(run, 50) ? 'Red Shell' : 'White Shell';
      else name = pc(run, 50) ? 'Hermit Crab' : 'Purple Shell';
      const t = run.dllNew(name);
      run.initToy(t, true);
      run.placeToy(t, pt[0], pt[1]);
      const b = run.beh[t.id];
      b.setVelocity(t, run.rand2(-5, 5), -30);
      b.setUsed(run, t, p);
      return;
    }
    const r1 = [...p.rect];
    const r2 = [pt[0] - 60, Math.min(r1[1] + 30, r1[3] - 1), pt[0] + 60, r1[3]];
    let dx = run.rand2(-5, 5);
    let dy = run.rand2(-5, 5);
    for (const sp of lst) {
      if (v.h888 === null && inside(sp.rect, r2) && getAdj(sp, 8) <= 50 && getAdj(sp, 4) !== 100) {
        v.h888 = sp;
        [v.h88C, v.h890] = getDrawPoint(sp);
        v.h894 = 0;
        v.h898 = v.h890 - sp.rect[1];
        continue;
      }
      if (inside(sp.rect, r1)) {
        dx += run.rand2(-2, 2);
        dy += run.rand2(-2, 2);
        const b = run.beh[sp.id];
        b.setVelocity(sp, dx, dy);
        if (pc(run, 20)) b.setUsed(run, sp, p);
      }
    }
  }

  drag(run, p) {            // 0x1000199C
    const v = p.vars, t = v.h888;
    if (t === null) return;
    if (v.h890 - v.h898 >= run.playpen[3]) {
      run.beh[t.id].setShouldIBeDeleted(run, t);
      v.h888 = null;
      return;
    }
    if (v.h894 < 4) v.h894 += 1;
    v.h88C += run.rand2(-1, 1);
    v.h890 += v.h894;
    setDrawPoint(t, v.h88C, v.h890);
  }
}

export const PROPS = { cloud0: Cloud, cloud1: Cloud, cloud2: Cloud, plane: Plane, wave: Wave };

// Area ctor 0x1000273E, RealGoToArea 0x10002CB0, InitTempAlpo 0x10002DB0 (crab/shell draws)
// Area ctor 0x1000273E (at DLLNew, before RealInitArea fills the toys).
export function ctor(run) {
  run.vars.a90C = pc(run, 25);
  run.vars.a910 = 0;
}

const SHELLS = ['Green Shell', 'Purple Shell', 'Red Shell', 'White Shell'];   // 0x10008160

export function init(run) {                                // a first visit on its own (no session)
  realGoToArea(run);
  initTempAlpo(run);
}

// RealGoToArea 0x10002CB0, every visit: the wave, direction, cloud and plane timers
export function realGoToArea(run) {
  const v = run.vars;
  v.a914 = run.tick + 14 * ((run.rand() >> 2) % 10 + 5);
  v.a918 = (run.rand() >> 2) % 2 === 1;
  v.a91C = 140 + (run.rand() >> 2) % 140;
  v.a920 = 420 + (run.rand() >> 2) % 420;
}

// InitTempAlpo 0x10002DB0, every visit: the crab and shell rolls
export function initTempAlpo(run) {
  if (choice(run, 'hermitCrab', pc(run, 30))) keepToy(run, 'a938', makeBeachToy(run, 'Hermit Crab'));
  if (choice(run, 'shell', pc(run, 30))) makeBeachToy(run, choice(run, 'shellName', SHELLS[(run.rand() >> 2) % 4]) ?? SHELLS[0]);
}

// the area's plain pointer to a toy it made; PORT: emptied when the toy is freed [ORIG-BUG OB-250]
export function keepToy(run, field, t) {
  run.vars[field] = t;
  (t.dlinks ??= []).push(() => { if (run.vars[field] === t) run.vars[field] = null; });
}

// KillTempAlpo 0x10003440 after the props: the crab's destructor wherever it is [ORIG-BUG OB-250], the shells
// the toys killTempAlpo would delete now (toyguard.js, the page's: a snapshot leaves them out)
export function visitToys(run) {
  const lst = [];
  getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
  return [run.vars.a938, ...lst.filter((sp) => getAdj(sp, 2) === 0x1A)].filter((t) => t != null);
}

export function killTempAlpo(run) {
  if (run.vars.a938 != null) {
    run.deleteAlpo(run.vars.a938);
    run.vars.a938 = null;
  }
  const lst = [];
  getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
  for (const sp of lst) if (getAdj(sp, 2) === 0x1A) run.beh[sp.id].setShouldIBeDeleted(run, sp);
}

export const MAKES_TOYS = ['Hermit Crab', 'Green Shell', 'Purple Shell', 'Red Shell', 'White Shell', 'Driftwood',
  'Fish Bone', 'Red Boomerang', 'Plate of Leftovers', 'Catz Plush', 'Dogz Plush'];

// InitTempAlpo 0x10002DC8..0x10002E4D: the playpen, top = max(bottom - 250, GetHorizonAt(centre)), inset 50.
export function toyRect(run) {
  const [l, t0, r, b] = run.playpen;
  const h = run.surface.horizonAt(Math.trunc((l + r) / 2));
  const t = b - 250 > h ? b - 250 : h;
  return [l + 50, t + 50, r - 50, b - 50];
}

// DLLNew + InitToy(1, NULL), then x then y, SetDrawPoint, Oberon::MoveAlpoToHere(-1).
export function makeBeachToy(run, name) {
  const t = run.makeToy(name);
  const R = toyRect(run);
  const x = R[0] + ((run.rand() >> 2) % (R[2] - R[0]));
  const y = R[1] + ((run.rand() >> 2) % (R[3] - R[1]));
  run.placeToy(t, x, y);
  return t;
}

// Area RunUpdate 0x10002800
export function update(run) {
  const v = run.vars;
  if (v.a91C !== 0) v.a91C = Math.max(v.a91C - 1, 0);
  else {
    v.a91C = 140 + (run.rand() >> 2) % 140;
    const sid = 'cloud' + ((run.rand() >> 2) % 3);
    if (run.beh[sid]) run.beh[sid].start(run, run.props[sid], v.a918);
  }
  if (v.a920 !== 0) v.a920 = Math.max(v.a920 - 1, 0);
  else {
    v.a920 = 1386 + (run.rand() >> 2) % 1386;
    if (pc(run, 25)) {
      const fast = pc(run, 50);
      if (run.beh.plane) run.beh.plane.start(run, run.props.plane, fast, !v.a918);
      if (!fast) {
        run.rand();
        areaSound(run, 0x105, 0, 100, run.rand2(-100, 100), 0);
      }
    }
  }
  if (run.tick % 14) return;
  if (run.tick > v.a914) {
    if (run.beh.wave) run.beh.wave.start(run, run.props.wave);
    areaSound(run, 0x106 + (run.rand() >> 2) % 5, 0, 100, 0, 0);
    const b = pc(run, 25), r = (run.rand() >> 2) % 20;
    v.a914 = run.tick + 14 * ((b ? 10 : 20) + r);
  }
  if (run.tick > v.a910) {
    const r = (run.rand() >> 2) % 6;
    areaSound(run, 0xF0 + r, 0, 100, 0, 0);
    v.a910 = run.tick + (r === 5 ? 0x54 : (r === 2 || r === 4) ? 0xB6 : 0x7E);
  }
  if (v.a90C) {
    if (pc(run, 40)) {
      const r = run.rand() >> 2;
      areaSound(run, 0xF6 + r % 14, 0, 100, run.rand2(-100, 100), 0);
    }
    v.a90C = pc(run, 90);
  } else v.a90C = pc(run, 5);
  if (pc(run, 10) && pc(run, 5)) {
    run.rand();
    areaSound(run, 0x104, 0, 100, run.rand2(-100, 100), 0);
  }
}
