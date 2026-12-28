// Coconut (Toyz/Coconut.toy).
import { Toy } from './_toy.js';
import { playFoleySound } from './_foley.js';

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Shel ctor 0x0057FEF5
  // InitToyExtraCode 0x10001120: 4 rand() draws when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    const r = (n) => (run.rand() >> 2) % n;
    this.setAdj(t, 2, 1);
    this.setAdj(t, 6, 9);
    this.setAdj(t, 7, 15);
    this.setAdj(t, 8, r(11) + 15);
    this.setAdj(t, 9, r(11) + 15);
    this.setAdj(t, 10, r(5) + 28);
    this.setAdj(t, 0x1A, r(11) + 15);
  }

  foley(run, t, kind, flavor) { playFoleySound(run, t, kind, flavor); }   // 0x100011E0
}
