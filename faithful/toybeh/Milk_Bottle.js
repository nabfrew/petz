// Milk Bottle (Toyz/Milk Bottle.toy): an exe Sprite_Milk (ToySprite3D).
import { SpriteMilk } from './_toy_sprite3d.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound } from './_foley.js';

const ADJ = [[2, 18, null], [6, 0, null], [7, 4, null], [8, 55, 11], [9, 55, 11], [10, 40, null],
  [11, 90, 11], [19, 90, 11], [20, 75, 11], [26, 75, 11], [14, 90, 11]];

export class T extends SpriteMilk {
  static LNZ = 'Milk';
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);            // "Milk"
    if (!first) return;
    for (const [i, base, mod] of ADJ) this.setAdj(t, i, mod == null ? base : ((run.rand() >> 2) % mod) + base);
  }

  // PlayFoleySound 0x10001260 (jump table 0x10001320)
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, (run.rand() >> 2) % 3, false, 100, 0, 0);
    else if (kind === 1 || kind === 4) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, ((run.rand() >> 2) % 3) + 3, false, 100, 0, 0);
    } else if (kind === 5) playSoundIndex(run, t, 6, false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }
}
