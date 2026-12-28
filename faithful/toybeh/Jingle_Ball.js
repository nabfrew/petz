// Jingle Ball (Toyz/Jingle Ball.toy): a Sprite_Ball DLL.
import { SpriteBall } from './_sprite_ball.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 1], [6, 0], [7, 13], [8, 15, 11], [9, 35, 11], [10, 2, 5], [19, 35, 11], [25, 90, 11],
  [26, 75, 11], [27, 45, 11], [33, 90, 11]];

export class T extends SpriteBall {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x10001120

  // PlayFoleySound 0x10001250
  foley(run, t, kind, flavor) {
    if (kind === 1) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, ((run.rand() >> 2) % 4) + 2, false, 100, 0, 0);
    } else if (kind === 4) playSoundIndex(run, t, (run.rand() >> 2) % 2, false, 100, 0, 0);
    else if (kind === 5) playSoundIndex(run, t, ((run.rand() >> 2) % 4) + 2, false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }
}
