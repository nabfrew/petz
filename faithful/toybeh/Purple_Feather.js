// Purple Feather.toy: the exe's Sprite_Fthr.  the three feather DLLs share this code; only adj[6] differs (Purple 1, Red 2, Blue 5).
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x4B], [6, null], [7, 10], [8, 10, 11], [9, 30, 11], [10, 90, 5]];

const blow = (p) => { p.pushGroup('Blown'); p.pushGroup('RestingA'); };

export class Feather extends Toy {
  static ADJ6 = 1;
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { physical: true, f365C: true, f365D: true, f365E: true, f3660: true,
      f366A: true, f3667: true });                    // Sprite_Fthr ctor 0x0057890D..
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ, this.constructor.ADJ6); }   // 0x10001120

  // Sprite_Fthr::RunUpdate 0x00578A40
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const p = t.player;
    const c = p ? p.comment : '';
    t.vars.f3667 = c !== 'Blown';
    if (c === 'RestingA' && ((run.rand() >> 2) % 1000) < 2) blow(p);
    run.updateFilmstripAndRect(t);
  }

  // Sprite_Fthr::SetUsed 0x00578B50
  setUsed(run, t, who = null) {
    if (run.percentChance(20) && t.player) blow(t.player);
  }
}

export class T extends Feather {}
