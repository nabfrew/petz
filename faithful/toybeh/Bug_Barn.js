// Bug Barn (Toyz/Bug Barn.toy).
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 1], [6, 4], [7, 23], [8, 20, 11], [9, 20, 11], [10, 35, 11], [11, 10, 11], [19, 10, 11],
  [23, 10, 11], [26, 30, 11], [27, 25, 11]];

export class T extends Toy {
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s3C70: 0 });
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x100012D0
  // Host RunUpdate 0x10001400: every 15th, each cockroach's biorhythm 1 = 100, 0 = 0 (mice.js)
  update(run, t) {
    super.update(run, t);
    const v = t.vars;
    v.s3C70 += 1;
    if (v.s3C70 > 14) {
      v.s3C70 = 0;
      for (const m of (run.session ?? null)?.mice ?? []) {
        if (m.roach) { m.bio[1].setVal(100); m.bio[0].setVal(0); }
      }
    }
  }
}
