// The Beach shells (Green / Purple / Red / White Shell.toy).
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x1A], [6, 0], [7, 0xF], [8, 15, 11], [9, 15, 11], [10, 28, 5], [26, 15, 11]];

export class Shell extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Shel ctor 0x0057FEF5
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true });   // 0x0057FEDD..
  }
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }
}
