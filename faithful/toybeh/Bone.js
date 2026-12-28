// Bone (Toyz/Bone.toy): an exe Sprite_Bone (ToySprite3D).
import { SpriteBone } from './_toy_sprite3d.js';
import { playFoleySound, playSoundIndex } from './_foley.js';

export const ADJ = [[2, 4, null], [6, 0, null], [7, 11, null], [8, 40, 11], [9, 55, 11], [10, 40, null],
  [11, 70, 11], [12, 15, 11], [19, 90, 11], [20, 75, 11], [26, 45, 11]];

export class T extends SpriteBone {
  static LNZ = 'Bone';
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);            // "Bone"
    if (!first) return;
    for (const [i, base, mod] of ADJ) this.setAdj(t, i, mod == null ? base : ((run.rand() >> 2) % mod) + base);
  }

  // PlayFoleySound 0x10001260
  foley(run, t, kind, flavor) {
    if (kind !== 2) { playFoleySound(run, t, kind, flavor); return; }
    playSoundIndex(run, t, (run.rand() >> 2) % 13, false, 100, 0, 0);
  }
}
