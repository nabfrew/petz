// Brown Message Bottle (Toyz/Brown Message Bottle.toy): a Sprite_Bttl DLL.
import { SpriteBttl } from './_sprite_bttl.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

export class T extends SpriteBttl {
  static ADJ = [[2, 0x42], [6, 9], [8, 30, 11], [9, 30, 11], [10, 70, 5], [7, 24]];
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001120
  setUsed(run, t, who = null) { playSoundIndex(run, t, ((run.rand() >> 2) % 3) + 2, false, 100, 0, 0); }   // 0x10001250
  // PlayFoleySound 0x100011C0
  foley(run, t, kind, flavor) {
    if (kind >= 0 && kind <= 1) {
      playSoundIndex(run, t, (run.rand() >> 2) % 2, false, 100, 0, 0);
      playSoundIndex(run, t, ((run.rand() >> 2) % 3) + 2, false, 100, 0, 0);
    } else playFoleySound(run, t, kind, flavor);
  }
}
