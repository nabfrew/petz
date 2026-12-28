// Hearts Mug.toy.  the Stars Mug's code, adj[6] = 10, the
// foley's sound (rand()>>2) % 2.
import { T as S } from './Stars_Mug.js';

export class T extends S {
  static ADJ = [[2, 5], [6, 10], ...S.ADJ.slice(2)];
  soundIndex(run, t) { return (run.rand() >> 2) % 2; }
}
