// Stick.toy (Stic_X1): a ToySprite3D (Sprite_Stic).  The body: toybeh/_toy_sprite3d.js.
import { Toy } from './_toy.js';
import { SpriteStic } from './_toy_sprite3d.js';
import { surfaceAdjAt } from './_foley.js';
import { initAdj } from './White_Pillow.js';
import { cdiv } from '../toyphys.js';

export const ADJ = [[2, 0x1d], [6, 9], [7, 12], [8, 55, 11], [9, 55, 11], [10, 40], [11, 90, 11],
  [19, 90, 11], [20, 75, 11], [26, 75, 11], [34, 55, 11], [22, 30]];


export class T extends SpriteStic {
  static LNZ = 'Stic';
  // InitToyExtraCode 0x10001120: InitToyLnzAndScp("Stic") (the LNZ seed, the clock reseed, 151 rand() + 3 GetResting*(1)), ADJ when first
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);
    if (first) initAdj(this, run, t, ADJ);
  }

  // PlayFoleySound 0x10001270.
  foley(run, t, kind, flavor) {
    if (kind === 0) run.sound(t, ((run.rand() >> 2) % 4) + 4, 0, 100, 0, 0);
    else if (kind === 1 || kind === 4) {
      this.surfaceContactSound(run, t);
      const r = t.rect, x = cdiv(r[0] + r[2], 2), y = cdiv(r[1] + r[3], 2);
      if (surfaceAdjAt(run, x, y) === 3 || t.vars.s3BD8 > 10.0) run.sound(t, (run.rand() >> 2) % 4, 0, 100, 0, 0);
    } else Toy.prototype.foley.call(this, run, t, kind, flavor);
  }
}
