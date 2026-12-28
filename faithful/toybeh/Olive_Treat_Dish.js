// Olive Treat Dish (Toyz/Olive Treat Dish.toy): the dish (Sprite_TBox_O2) and the olive treat it
// hosts (Sprite_Trea_O2).
import { SpriteBox, itemVars } from './_sprite_box.js';
import { GrabToy } from './_grab.js';
import { surfaceAdjAt } from './_foley.js';
import { initAdj } from './White_Pillow.js';
import { getDrawPoint } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';

const BOX_ADJ = [[2, 0x20], [6, 3], [7, 2], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11],
  [19, 15, 11], [26, 5, 11]];
const TREAT_ADJ = [[2, 0x21], [6, 3], [7, 2], [8, 5, 6], [9, 5, 11], [10, 28, 5], [11, 90, 11], [12, 100],
  [13, 90, 11], [23, 15, 11], [26, 15, 11]];

const strips = new Map();      // the treat's strip, loaded by preload

export class T extends SpriteBox {
  static ADJ = BOX_ADJ;

  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001310

  // PlayFoleySound 0x10001410
  foley(run, t, kind, flavor) {
    if (kind === 1 || kind === 4) {
      this.surfaceContactSound(run, t);
      const [x, y] = getDrawPoint(t);
      if (surfaceAdjAt(run, x, y) === 3 || t.vars.s3BD8 > 10.0) run.sound(t, 0, 0, 100, 0, 0);
      return;
    }
    super.foley(run, t, kind, flavor);
  }
}
T.ITEM_CODE = 0x21;
T.CASE = 5;                    // FixRects 0x100014A0: both arms + 5
T.FLOOR = 5;
T.ABLE = 'tboxable';

// Sprite_Trea_O2 (LoadInfo 1)
export class Treat extends GrabToy {
  static nameOf() { return 'Olive Treat'; }

  static async preload(io, run, name) {
    const key = `${name}/${this.BASE}`;
    if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, this.BASE));
  }

  constructor(run, t) {
    super(run, t);
    itemVars(t);
  }

  // InitToyResources 0x10001120: <dish dir>\<BASE>.flm, frame 0; no _Away strip
  initResources(run, t) {
    t.strip = strips.get(`${t.toy}/${this.constructor.BASE}`);
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x100011F0
}
Treat.BASE = 'TREA_O2';
Treat.ADJ = TREAT_ADJ;

export const CLASSES = { 1: Treat };
