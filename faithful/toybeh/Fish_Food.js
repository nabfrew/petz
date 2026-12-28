// Fish Food (Toyz/Fish Food.toy).
import * as SS from '../spritesearch.js';
import { Toy } from './_toy.js';
import { playFoleySound } from './_foley.js';
import { initAdj } from './White_Pillow.js';
import { holdPoint } from './Flowers.js';

const ADJ = [[2, 0x36], [6, 3], [8, 55, 11], [9, 55, 11], [10, 28, 5], [0xB, 90, 11], [0x13, 15, 11], [0x1A, 5, 11]];

// __RTDynamicCast(q, 0, AlpoSprite, Sprite_FishInterface, 0): the Goldfish Bowl's, else null
export function fishInterface(run, q) {
  if (q === null) return null;
  const b = run.beh[q.id];
  return b && typeof b.fishFeed === 'function' ? q : null;
}
const fishFeed = (run, q, on) => run.beh[q.id].fishFeed(run, q, on);   // FishInterface vslot 0

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C (0x100011F8)
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { b3C70: false, p3C74: null, f366A: true, f365D: true, f3660: true, f365C: true });
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x100012F0

  // PlayFoleySound 0x100013E0
  foley(run, t, kind, flavor) {
    if (kind === 0) run.sound(t, 1, 0, 100, 0, 0);
    else if (kind === 1) run.sound(t, 0, 0, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }

  // 0x10001440
  findBowl(run, t) {
    const r = t.rect, lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    let found = null;
    for (const q of lst) {
      if (q === t || !SS.isToy(q)) continue;
      if (q.vars.adj[2] !== 0x34) continue;
      const a = q.rect;
      if (!(a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1])) continue;
      if (holdPoint(run, t)[1] < a[1] + 10) found = q;
    }
    return found;
  }

  // Host RunUpdate 0x10001660
  update(run, t) {
    const v = t.vars, p = t.player;
    const old = v.p3C74;
    super.update(run, t);
    if (p.empty()) {
      if (v.s3C40 === 'cursor') {
        v.p3C74 = fishInterface(run, this.findBowl(run, t));
        if (v.p3C74 !== null) {
          if (v.b3C70) {
            p.pushGroup('Feed');
            run.sound(t, (run.rand() >> 2) % 3 + 2, 0, 100, 0, 0);
          } else { p.pushGroup('FeedStart'); v.b3C70 = true; }
        } else if (v.b3C70) {
          p.pushGroup('FeedStop');
          p.pushGroup('GrabbedA');
          v.b3C70 = false;
        }
      } else v.b3C70 = false;
    }
    if (old !== v.p3C74) {
      if (old !== null) fishFeed(run, old, false);
      if (v.p3C74 !== null) fishFeed(run, v.p3C74, true);
    }
    run.updateFilmstripAndRect(t);
  }

  // RunClicksDropped 0x100015F0
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars, p = t.player;
    if (v.b3C70) {
      if (v.p3C74 !== null) fishFeed(run, v.p3C74, false);
      p.pushGroup('FeedStop');
      v.p3C74 = null;
      v.b3C70 = false;
    }
    p.pushGroup('DroppedA');
    p.pushGroup('RestingA');
  }
}
