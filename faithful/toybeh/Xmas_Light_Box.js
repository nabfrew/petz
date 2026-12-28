// Xmas Light Box (Toyz/Xmas Light Box.toy): the box and the four lights.
// the model: _sprite_xmas.js.
import { cdiv } from '../scenebeh/_engine.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { LIGHT, XmasBox, XmasItem, hangOnWall, pickFrom2, rand2 } from './_sprite_xmas.js';

export class T extends XmasBox {
  // FixRects' tail 0x1000270B
  compartments(r) {
    const w = cdiv(r[2] - r[0], 4) - 4, top = r[1] + 10, bot = r[3] - 10;
    const a = r[0] + 3, b = a + w + 2, c = b + w, d = c + w;
    return [[a, top, a + w, bot], [b, top, b + w, bot], [c, top - 3, c + w, bot - 3], [d, top - 3, d + w, bot - 3]];
  }
}
T.ITEM_CODE = LIGHT;
T.ADJ = [[2, 0x32], [6, 3], [7, 0xC], [8, 65, 11], [9, 65, 11], [10, 28, 5], [0xB, 0], [0xC, 0], [0x13, 15, 11],
  [0x1A, 5, 11]];

export class Light extends XmasItem {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { s3C78: 0, s3C7C: rand2(run, 1, 5) });
  }

  // RunUpdate 0x10002060: the blinking.  [ORIG-BUG OB-174]
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars, p = t.player;
    if ((v.s3C74 || !this.getPhysical(run, t)) && p.empty()) {
      const n = v.s3C78, lim = 14 * v.s3C7C;
      if (n >= 0) {
        if (n === 0) p.pushGroup('BlinkOnA');
        v.s3C78 = n + (n === 0 ? 1 : 2);
        if (v.s3C78 < lim) v.s3C78 = -1;
      } else {
        if (n === -1) p.pushGroup('BlickOffA');  // no such group
        v.s3C78 = n - (n === -1 ? 1 : 2);
        if (v.s3C78 > -lim) v.s3C78 = 0;
      }
    }
    run.updateFilmstripAndRect(t);
  }

  // PlayFoleySound 0x100021B0
  foley(run, t, kind, flavor) {
    if (kind === 5) {
      const pan = pickFrom2(run, -90, 90);
      playSoundIndex(run, t, run.percentChance(50) ? 0 : 1, false, 100, pan, 0);
    }
    playFoleySound(run, t, kind, flavor);
  }

  // RunClicksDropped 0x10001870
  runClicksDropped(run, t, dropped, resting) {
    if (!this.hangOnTree(run, t)) hangOnWall(run, this, t, dropped, resting);
  }
}
Object.assign(Light, {
  KEY: 'Light', NAME: 'Xmas Light', LIGHTS: true, BASES: ['XMAS_L1', 'XMAS_L2', 'XMAS_L3', 'XMAS_L4'],
  KIND_ADJ: [2, 5, 4, 3],
  ADJ: [[2, LIGHT], [7, 8], [8, 0xF], [9, 10, 11], [0xC, 0], [10, 30, 5], [0x1C, 80, 11], [0x17, 10, 11], [0x1A, 10, 11]],
});

export const CLASSES = { 1: Light };
