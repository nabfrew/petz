// Blue Dog Brush.toy (Brus_D1).
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';
import { setGrabbing } from './_grab.js';
import { getHostList, areaHost, PetzMatch, M_ALL } from '../spritesearch.js';

const ADJ = [[2, 6], [6, 5], [7, 12], [8, 40, 11], [9, 55, 11], [10, 29, 5], [19, 15, 11],
  [23, 15, 11], [24, 15, 11], [26, 15, 11], [29, 90, 11], [31, 90, 11]];

export class T extends Toy {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x10001120

  // PlayFoleySound 0x10001270: kind 5 -> PlaySoundIndex((rand()>>2) % 4, 0, 100, 0, 0).
  foley(run, t, kind, flavor) {
    if (kind !== 5) return super.foley(run, t, kind, flavor);
    run.sound(t, (run.rand() >> 2) % 4, 0, 100, 0, 0);
  }

  // Sprite_Brus::SetUsed 0x00572350 (vslot 0x278): SetGrabbing(NULL, who) (vslot 0x224).
  setUsed(run, t, who = null) { setGrabbing(run, t, null, who); }

  // Sprite_Brus::RunUpdate 0x00572190: held (the cursor, or a pet at a ball: +0x3320) with the frame
  // stack empty -> every other pet overlapping: PushGroup("UsedA"), foley(5, -1).
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const g = t.vars.s3C40 ?? null;
    if (t.player.empty() && g !== null && (g === 'cursor' || (t.vars.s3320 ?? null) !== null)) {
      const pets = [];
      getHostList(areaHost(run), pets, new PetzMatch(M_ALL), 0, run);
      const [L, T, R, B] = t.rect;
      for (const p of pets) {
        if (p === g) continue;
        const [pl, pt, pr, pb] = p.rect;
        if (L < pr && T < pb && R > pl && B > pt) {
          t.player.pushGroup('UsedA');
          this.foley(run, t, 5, -1);
        }
      }
    }
    run.updateFilmstripAndRect(t);
  }
}
