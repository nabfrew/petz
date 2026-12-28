// Bone Treat Box (Toyz/Bone Treat Box.toy, dogz4): the box (Sprite_TBox_O1) and the bone treat it
// hosts (Sprite_Trea_O1).
import { SpriteBox, boxFoley, itemVars } from './_sprite_box.js';
import { GrabToy } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { loadFilmstrip } from '../filmstrip.js';

const BOX_ADJ = [[2, 32], [6, 0], [7, 1], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11], [19, 15, 11],
  [26, 5, 11]];
const TREAT_ADJ = [[2, 33], [6, 0], [7, 1], [8, 5, 6], [9, 5, 11], [10, 28, 5], [11, 90, 11], [12, 100],
  [13, 90, 11], [23, 15, 11], [26, 15, 11]];

const strips = new Map();      // the treat's strip, loaded by preload

export class T extends SpriteBox {
  static ADJ = BOX_ADJ;

  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001310

  foley(run, t, kind, flavor) { boxFoley(run, t, kind, flavor); }   // PlayFoleySound 0x10001410
}

// Sprite_Trea_O1 (LoadInfo 1)
export class Treat extends GrabToy {
  static nameOf() { return 'Bone Treat'; }

  static async preload(io, run, name) {
    const key = `${name}/${this.BASE}`;
    if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, this.BASE));
  }

  constructor(run, t) {
    super(run, t);
    itemVars(t);
  }

  // InitToyResources 0x10001120: <box dir>\<BASE>.flm, frame 0; no _Away strip
  initResources(run, t) {
    t.strip = strips.get(`${t.toy}/${this.constructor.BASE}`);
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x100011F0
}
Treat.BASE = 'TREA_O1';
Treat.ADJ = TREAT_ADJ;

export const CLASSES = { 1: Treat };
