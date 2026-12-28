// Back Yard.env: blinds + three leaf clusters, exe Sprite_Prop (RunUpdate 0x00563F30), started
// by the area RunUpdate 0x100015F0.  The exe Sprite_Prop code is in ./_engine.js (shared with Beach.js).
import { PLAYPEN, areaSound, propInit, propRunUpdate, propStart } from './_engine.js';
import { AdjMatch, M_ALL, T_EQ } from '../spritesearch.js';
import { registerBackYard } from '../areagoals.js';

export const pc = (run, n) => run.percentChance(n);

const letter = (k) => 'Prop' + String.fromCharCode(65 + k);

class Prop {
  static ARGS = [2, false, 0, 0];
  constructor(run, p) { propInit(p, ...this.constructor.ARGS); }
  update(run, p) { propRunUpdate(run, p); }
}

class Blinds extends Prop { static ARGS = [2, true, 140, 420]; }     // InitTempAlpo 0x10002A97
class Leaf extends Prop { static ARGS = [2, false, 0, 0]; }

export const PROPS = { blinds: Blinds, leafA: Leaf, leafB: Leaf, leafC: Leaf };
const SLOTS = { a90C: 'blinds', a910: 'leafA', a914: 'leafB', a918: 'leafC' };

function start(run, field, n) {
  const sid = SLOTS[field];
  if (sid in run.props) propStart(run, run.props[sid], n);
}

const pan = (run) => (pc(run, 50) ? run.rand2(-90, -50) : run.rand2(50, 90));

// RealInitArea 0x100023C0 (after the lairs)
export function init(run) { initArea(run); }              // a first visit on its own (no session)

// InitTempAlpo 0x100029F0: the four props (the scene JSON's) at each visit, no rand()
export function initTempAlpo() {}

// RealInitArea 0x100023C0, once at start-up: the ambient-sound state
export function initArea(run) {
  const v = run.vars;
  v.a91C = pc(run, 25);
  v.a91D = pc(run, 5);
  v.a920 = 0;
  v.a924 = pan(run);
  v.a92C = 0;
  v.a928 = pc(run, 5);
  v.a930 = pan(run);
  v.a938 = 0;
  v.a934 = pc(run, 5);
  v.a93C = pan(run);
  v.a940 = pc(run, 5);
  v.a948 = run.tick + 0x690;
  v.a941 = pc(run, 5);
  v.a944 = pan(run);
  registerBackYard(run);                                   // 0x100028C9
}

function loopSound(run, on, timer, panf, idx, period) {
  const v = run.vars;
  if (v[on]) {
    if (v[timer] < run.tick) {
      v[timer] = run.tick + period;
      v[on] = pc(run, 90);
      areaSound(run, idx, 0, 100, v[panf], 0);
    }
  } else v[on] = pc(run, 2) && pc(run, 2);
}

// Area RunUpdate 0x100015F0
export function update(run) {
  if (run.tick % 14) return;
  const v = run.vars;
  if (v.a91C) {
    if (pc(run, 30)) {
      const r = run.rand() >> 2;
      areaSound(run, 0xF0 + r % 13, 0, 100, run.rand2(-100, 100), 0);
    } else if (pc(run, 10)) {
      const r = run.rand() >> 2;
      areaSound(run, 0xFD + r % 5, 0, 100, run.rand2(-100, 100), 0);
    }
    v.a91C = pc(run, 90);
  } else v.a91C = pc(run, 3);
  loopSound(run, 'a934', 'a938', 'a93C', 0x113, 0x70);
  loopSound(run, 'a928', 'a92C', 'a930', 0x111, 0x9A);
  loopSound(run, 'a91D', 'a920', 'a924', 0x10D, 0x70);
  if (v.a940) {
    if (pc(run, 20)) {
      v.a940 = pc(run, 95);
      areaSound(run, 0x10E + (run.rand() >> 2) % 3, 0, 100, -90, 0);
    }
  } else v.a940 = pc(run, 2) && pc(run, 2);
  if (v.a941) {
    if (pc(run, 20)) {
      v.a941 = pc(run, 95);
      areaSound(run, 0x102 + (run.rand() >> 2) % 6, 0, 100, v.a944, 0);
      if (pc(run, 50)) run.event(null, 'petEvent', 0xD, 'distantDog');
    }
  } else v.a941 = pc(run, 2) && pc(run, 2);
  if (pc(run, 25)) {
    if (pc(run, 1)) {
      areaSound(run, 0x10B + (run.rand() >> 2) % 2, 0, 100, 0, 0);
      start(run, 'a910', 4 + (run.rand() >> 2) % 3);
      start(run, 'a914', 4 + (run.rand() >> 2) % 3);
      start(run, 'a918', 4 + (run.rand() >> 2) % 3);
    } else if (pc(run, 1)) {
      const r = run.rand() >> 2;
      areaSound(run, 0x109 + r % 2, 0, 100, run.rand2(-100, 100), 0);
    } else if (pc(run, 1)) {
      areaSound(run, 0x108, 0, 100, run.rand2(-100, 100), 0);
    } else if (pc(run, 2) && pc(run, 2)) {
      areaSound(run, 0x112, 0, 100, run.rand2(-100, 100), 0);
    }
    if (pc(run, 1)) start(run, 'a90C', 1);
    else if (pc(run, 1)) start(run, 'a910', 2 + (run.rand() >> 2) % 3);
    else if (pc(run, 1)) start(run, 'a914', 2 + (run.rand() >> 2) % 3);
    else if (pc(run, 1)) start(run, 'a918', 2 + (run.rand() >> 2) % 3);
  }
  if (v.a948 < run.tick) {
    v.a948 = run.tick + run.rand2(30, 200) * 14;
    if (pc(run, 5)) {
      if (butterflies(run) < run.rand2(2, 3)) spawnButterfly(run);   // GetHostSize first
    }
  }
}

// Host::GetHostSize(area, AdjMatch (adj 2 == 3), 0) 0x0053D960: the butterflies in the area
export function butterflies(run) {
  const m = new AdjMatch(M_ALL, [[2, T_EQ, 3]]);
  return run.area.filter((sp) => m.screenAlpo(sp) !== null).length;
}

// 0x10001E6B: DLLNew(2, "\\Resource\\Toyz\\Flowers.toy", 1) (toybeh/Flowers.js), a point just
// outside the playpen, InitToy(1, NULL), SetDrawPoint, Oberon::MoveAlpoToHere
export function spawnButterfly(run) {
  const t = run.dllNew('Flowers', 1);
  const pp = PLAYPEN;
  let x, y;
  if ((run.rand() >> 2) % 2) {
    x = (run.rand() >> 2) % 2 ? pp[2] + 10 : -10;
    y = (run.rand() >> 2) % pp[3];
  } else {
    x = (run.rand() >> 2) % pp[2];
    y = (run.rand() >> 2) % 2 ? pp[3] + 10 : -10;
  }
  run.initToy(t, true);
  run.placeToy(t, x, y);
  return t;
}

export const MAKES_TOYS = ['Flowers'];
