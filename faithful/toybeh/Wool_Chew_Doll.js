// Wool Chew Doll (Toyz/Wool Chew Doll.toy): a Sprite_Chew DLL.
import { Toy } from './_toy.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 7], [6, 0], [7, 10], [8, 35, 11], [9, 35, 11], [10, 28, 5], [11, 65, 11], [19, 90, 11],
  [23, 15, 11], [24, 35, 11], [26, 15, 11]];

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Chew ctor 0x005728A5
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true });   // 0x0057288D..
  }
  static ADJ = ADJ;                       // Leprechaun: its own adj values
  static N_SOUNDS = 2;                    // `and eax, 0x80000001` at 0x1000128C (Leprechaun: 8)
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001120

  // PlayFoleySound 0x10001250
  foley(run, t, kind, flavor) {
    if (kind === 0 || kind === 5) playSoundIndex(run, t, (run.rand() >> 2) % this.constructor.N_SOUNDS, false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }

  // Sprite_Chew::SetUsed 0x00572980
  setUsed(run, t, who = null) {
    if (t.player && t.player.empty()) {
      t.player.pushGroup('UsedA');
      this.foley(run, t, 5, -1);
    }
  }
}
