// Rubber Star Ball (Toyz/Rubber Star Ball.toy): a Sprite_Ball DLL.
import { SpriteBall } from './_sprite_ball.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound } from './_foley.js';

const ADJ = [[8, 40], [9, 40], [11, 45], [19, 55], [23, 15], [25, 90], [26, 90], [27, 15], [35, 50]];

export class T extends SpriteBall {
  static ADJ6 = 4;                       // Rubber Duo Ball: 6, and adj[8], adj[9] 35 (0x10001140/72/8F)
  static ADJ = ADJ;
  // InitToyExtraCode 0x10001120: 10 or 11 rand() when `first`.
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 2, 1);
    this.setAdj(t, 6, this.constructor.ADJ6);
    this.setAdj(t, 7, 9);
    for (const [i, base] of this.constructor.ADJ) this.setAdj(t, i, ((run.rand() >> 2) % 11) + base);
    const r = (run.rand() >> 2) % 100;          // jump table 0x100012E0
    if (r <= 1) this.setAdj(t, 10, 1);
    else if (r <= 3) this.setAdj(t, 10, 33);
    else if (r === 4) this.setAdj(t, 10, 99);
    else this.setAdj(t, 10, ((run.rand() >> 2) % 2) + 1);
  }

  // PlayFoleySound 0x10001300
  foley(run, t, kind, flavor) {
    if (kind !== 1 && kind !== 4) { playFoleySound(run, t, kind, flavor); return; }
    playSurfaceContactSound(run, t);
    playSoundIndex(run, t, 0, false, 100, 0, 0);
  }
}
