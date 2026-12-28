// Medicine Bottle (Toyz/Medicine Bottle.toy).
import * as SS from '../spritesearch.js';
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';
import { SpriteBowl } from './_sprite_bowl.js';
import { holdPoint } from './Flowers.js';

const ADJ = [[2, 0x46], [6, 0], [6, 0x19], [8, 30, 11], [9, 55, 11], [10, 28, 5], [19, 15, 11], [26, 5, 11]];

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C (0x100011F4)
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { b3C70: false, b3C71: false, f366A: true, f365D: true, f365C: true, f3660: true, f365E: true });
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x100012E0

  // 0x100013C0: the bowl under the bottle
  findBowl(run, t) {
    const r = t.rect, lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    let found = null;
    for (const q of lst) {
      if (q === t || !SS.isToy(q)) continue;
      const adj = q.vars.adj;
      if (adj[2] !== 5 || !(adj[7] < 8 || adj[7] === 0xE)) continue;
      const a = q.rect;
      if (!(a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1])) continue;
      if (holdPoint(run, t)[1] < a[1] + 10) found = q;
    }
    return found;
  }

  // Host RunUpdate 0x100015F0
  update(run, t) {
    super.update(run, t);
    const v = t.vars, p = t.player;
    if (p.empty()) {
      if (v.s3C40 === 'cursor') {
        const q = this.findBowl(run, t);
        if (q !== null) {
          if (v.b3C70) {
            if (!v.b3C71) {
              p.pushGroup('SquirtA');
              const b = run.beh[q.id] ?? null;
              if (b instanceof SpriteBowl) { b.setMedicated(run, q, true); b.setUsed(run, q, null); }
              run.sound(t, (run.rand() >> 2) % 2, 0, 100, 0, 0);
              v.b3C71 = true;
            } else p.pushGroup('OverA');
          } else { p.pushGroup('TurnOverA'); v.b3C70 = true; }
        } else if (v.b3C70) {
          p.pushGroup('TurnBackA');
          p.pushGroup('GrabbedA');
          v.b3C70 = false;
          v.b3C71 = false;
        }
      } else v.b3C70 = false;
    }
    run.updateFilmstripAndRect(t);
  }

  // RunClicksDropped 0x100015A0
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars, p = t.player;
    if (v.b3C70) { p.pushGroup('TurnBackA'); v.b3C70 = false; v.b3C71 = false; }
    p.pushGroup('DroppedA');
    p.pushGroup('RestingA');
  }
}
