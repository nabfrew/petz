// Rattlesnake Tail (Toyz/Rattlesnake Tail.toy): a plain ToySprite DLL with its own foley.
import { Toy } from './_toy.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 58], [6, 0], [7, 15], [8, 15, 11], [9, 15, 11], [10, 28, 5], [26, 15, 11]];

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f3667: true, f365D: true });   // ctor 0x100011C6
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // InitToyExtraCode 0x100012C0

  // PlayFoleySound 0x10001380
  foley(run, t, kind, flavor) {
    if (kind === 1 || kind === 4) this.surfaceContactSound(run, t);    // vslot 0x2B0
    else if (kind !== 0) { playFoleySound(run, t, kind, flavor); return; }
    playSoundIndex(run, t, (run.rand() >> 2) % 7, false, 100, 0, 0);
  }
}
