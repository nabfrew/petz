// Wicker Basket (Toyz/Wicker Basket.toy): an exe Sprite_Bask.
import { SpriteBask } from './_sprite_bask.js';
import { playFoleySound, playSoundIndex } from './_foley.js';

const ADJ = [[2, 2], [6, 9], [7, 12], [8, 100], [9, 40], [10, 30], [19, 20], [26, 20]];

export class T extends SpriteBask {
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) { if (first) for (const [i, a] of ADJ) this.setAdj(t, i, a); }

  // PlayFoleySound 0x100011A0
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, ((run.rand() >> 2) % 2) + 3, false, 100, 0, 0);
    else if (kind === 1 || kind === 4) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, (run.rand() >> 2) % 3, false, 100, 0, 0);
    } else playFoleySound(run, t, kind, flavor);
  }
}
