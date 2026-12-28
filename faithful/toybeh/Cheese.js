// Cheese (Toyz/Cheese.toy): Sprite_Food and its Sprite_Crum.
import { toyRunClicksGrabbed, toyRunClicksDropped } from './_grab.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';
import { getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';

const FOOD_ADJ = [[2, 14], [6, 4], [7, 7], [8, 35, 11], [9, 35, 11], [10, 28, 5], [11, 90, 11], [12, 100],
  [13, 90, 11], [19, 15, 11], [23, 35, 11], [26, 15, 11]];
const CRUM_ADJ = [[2, 15], [6, 4], [7, 7], [8, 5, 11], [9, 5, 11], [10, 28, 5], [11, 85, 11], [12, 100],
  [13, 90, 11], [19, 15, 11], [23, 35, 11], [26, 15, 11]];
const strips = new Map();      // the crumb's strip, loaded by preload

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true });
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, FOOD_ADJ); }   // 0x10001350

  // Sprite_Food::GetNewCrum 0x005786E0 (vslot 0x2F0)
  getNewCrum(run, t) {
    const q = run.dllNew(t.toy, 1);
    run.initToy(q, true);
    const [x, y] = getDrawPoint(t);
    setDrawPoint(q, x, y);
    return q;
  }
}

// Sprite_Crum_C1 (LoadInfo 1)
export class Crum extends Toy {
  static BASE = 'CRUM_C1';
  static nameOf() { return 'Cheese Crumb'; }
  static async preload(io, run, name) {
    const key = `${name}/${this.BASE}`;
    if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, this.BASE));
  }
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365E: true, f3661: true, f3662: true, f366A: false, s3C70: 0 });
  }
  // InitToyResources 0x10001120
  initResources(run, t) {
    t.strip = strips.get(`${t.toy}/${this.constructor.BASE}`);
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }
  // InitToyExtraCode 0x100011F0
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, CRUM_ADJ);
    t.vars.s3C70 = (run.rand() >> 2) % 2;
  }
  // Sprite_Crum::RunClicksGrabbed 0x00578510 / RunClicksDropped 0x00578530
  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, `Grabbed${'AB'[t.vars.s3C70]}`); }
  runClicksDropped(run, t, dropped, resting) {
    const k = 'AB'[t.vars.s3C70];
    toyRunClicksDropped(run, this, t, `Dropped${k}`, `Resting${k}`);
  }
}

export const CLASSES = { 1: Crum };
