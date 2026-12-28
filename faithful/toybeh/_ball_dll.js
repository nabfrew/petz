// The Sprite_Ball DLLs of the sixth toy batch.
import { SpriteBall } from './_sprite_ball.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound } from './_foley.js';
import { initAdj } from './White_Pillow.js';

// FOLEY: {kind: [surface, base, n]}: PlaySurfaceContactSound first when surface, then
// PlaySoundIndex(base + (rand()>>2) % n) (n = 0: base, no rand()); other kinds: AlpoSprite's.
export function dllFoley(run, t, spec, kind, flavor) {
  const e = spec[kind];
  if (e === undefined) { playFoleySound(run, t, kind, flavor); return; }
  const [surface, base, n] = e;
  if (surface) playSurfaceContactSound(run, t);
  playSoundIndex(run, t, base + (n ? (run.rand() >> 2) % n : 0), false, 100, 0, 0);
}

export class BallDLL extends SpriteBall {
  static ADJ = [];
  static FOLEY = {};
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // 0x10001120
  foley(run, t, kind, flavor) { dllFoley(run, t, this.constructor.FOLEY, kind, flavor); }   // vslot 0x2AC
}
