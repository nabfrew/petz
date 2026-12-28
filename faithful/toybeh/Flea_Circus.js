// Flea Circus (Toyz/Flea Circus.toy).
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x3B], [6, 4], [7, 8], [8, 100], [9, 40, 11], [10, 28, 5]];

// g_ShlGlobals+0x360.  PORT: the run's tick without shell globals.
export function frameCounter(run) { return run.shl?.f360 ?? run.tick; }

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C (0x100011EE)
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: false, f365D: true, f365E: false, f3660: false, f366A: true, f3667: true });
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x100012E0
  // Host RunUpdate 0x10001370
  update(run, t) {
    super.update(run, t);
    const p = t.player, c = p.comment;
    t.vars.f3667 = c === 'RestingA' || c === 'GrabbedA';
    if (c !== 'RestingA' || frameCounter(run) % 14) return;
    if ((run.rand() >> 2) % 100 >= 1) return;
    run.sound(t, (run.rand() >> 2) % 3, 0, 100, 0, 0);
    p.pushGroup('AnimatingA');
    p.pushGroup('AnimatingA');
    p.pushGroup('RestingA');
  }
}
