// Driftwood (Toyz/Driftwood.toy): the Stick DLL with "Stic_D1", on the ToySprite3D model.
import { SpriteStic } from './_toy_sprite3d.js';
import { T as Stick, ADJ } from './Stick.js';
import { initAdj } from './White_Pillow.js';

export class T extends SpriteStic {
  static LNZ = 'Stic_D1';
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) {
    this.initLnzAndScp(run, t);            // "Stic_D1"
    if (first) initAdj(this, run, t, ADJ);
  }
}
T.prototype.foley = Stick.prototype.foley;  // PlayFoleySound 0x10001270 (Stick's)
