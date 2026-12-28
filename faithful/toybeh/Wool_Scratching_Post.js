// Wool Scratching Post.toy (Post_W1).
import { Toy } from './_toy.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x17], [6, 0], [7, 10], [8, 100], [9, 90, 11], [10, 28, 5], [19, 35, 11],
  [23, 15, 11], [24, 55, 11], [26, 10, 11]];

export class T extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Post ctor 0x0057D6E2
  static ADJ = ADJ;                       // Burlap Scratching Post: adj[6], adj[7] differ
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001120

  // Sprite_Post::RemInHostExtraCode 0x0057D7C0: as Sprite_Pill's (out of the case / closet -> TakeOutA, GrabbedA)
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars, p = t.player;
    if ((v.s3C40 ?? null) !== null && (v.rem_host === 'case' || v.rem_host === 'closet') && p) {
      p.reset(false);
      p.pushGroup('TakeOutA');
      p.pushGroup('GrabbedA');
      v.f3666 = false;
    }
    super.remInHostExtra(run, t, grabbed, resting);
  }

  // PlayFoleySound 0x10001230: kind 8 -> PlaySoundIndex((rand()>>2) % 8, 0, 100, 0, 0).
  foley(run, t, kind, flavor) {
    if (kind !== 8) return super.foley(run, t, kind, flavor);
    run.sound(t, (run.rand() >> 2) % 8, 0, 100, 0, 0);
  }
}
