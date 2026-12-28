// Fish Bone (Toyz/Fish Bone.toy): the Bone DLL with "Bone_F1" and no PlayFoleySound override.
import { SpriteBone } from './_toy_sprite3d.js';
import { ADJ } from './Bone.js';

export class T extends SpriteBone {
  static LNZ = 'Bone_F1';
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);            // "Bone_F1"
    if (!first) return;
    for (const [i, base, mod] of ADJ) this.setAdj(t, i, mod == null ? base : ((run.rand() >> 2) % mod) + base);
  }
}
