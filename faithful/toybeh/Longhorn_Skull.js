// Longhorn Skull (Toyz/Longhorn Skull.toy): a plain ToySprite DLL.
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 57], [6, 0], [7, 15], [8, 100], [9, 100], [10, 28, 5], [26, 15, 11]];

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f3667: true, f365D: true });   // ctor 0x100011C6
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // InitToyExtraCode 0x100012C0
}
