// Tug Toy.toy (Tugs): a ToySprite3D (Sprite_Tugs).  The body: toybeh/_toy_sprite3d.js SpriteTugs.
import { Toy } from './_toy.js';
import { SpriteTugs } from './_toy_sprite3d.js';
import { playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

export const ADJ = [[2, 0x23], [6, 2], [7, 9], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11],
  [19, 75, 11], [20, 90, 11], [26, 55, 11]];


export class T extends SpriteTugs {
  static LNZ = 'Tugs';
  // InitToyExtraCode 0x10001120: InitToyLnzAndScp("Tugs") (the LNZ seed, the clock reseed, 151 + 1 rand()), ADJ when first
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);
    if (first) initAdj(this, run, t, ADJ);
  }

  // PlayFoleySound 0x10001250.
  foley(run, t, kind, flavor) {
    if (kind === 1) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, 0, false, 100, 0, 0);
    } else Toy.prototype.foley.call(this, run, t, kind, flavor);
  }
}
