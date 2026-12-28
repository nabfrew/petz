// Stars Mug (Toyz/Stars Mug.toy): a Sprite_HotC DLL.
import { SpriteHotC } from './_sprite_hotc.js';
import { surfaceAdjAt, playFoleySound } from './_foley.js';
import { initAdj } from './White_Pillow.js';
import { getDrawPoint } from '../scenebeh/_engine.js';

export class T extends SpriteHotC {
  static ADJ = [[2, 5], [6, 5], [7, 4], [8, 55, 11], [9, 70, 11], [10, 26, 5], [11, 90, 11], [12, 75, 11],
    [13, 5, 11], [26, 15, 11]];
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001120
  soundIndex(run, t) { return 0; }
  // PlayFoleySound 0x10001230
  foley(run, t, kind, flavor) {
    if (kind === 1 || kind === 4) {
      this.surfaceContactSound(run, t);
      const [x, y] = getDrawPoint(t);
      if (surfaceAdjAt(run, x, y) === 3 || t.vars.s3BD8 > 10.0) run.sound(t, this.soundIndex(run, t), false, 100, 0, 0);
      return;
    }
    playFoleySound(run, t, kind, flavor);
  }
}
