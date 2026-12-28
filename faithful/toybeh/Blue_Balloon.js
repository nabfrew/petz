// Blue Balloon (Blln_B1): own GetHoldMagic 0x10001220 and FixRects 0x10001240, adj[6] = 5.
import { Balloon } from './_balloon.js';
import { cdiv } from '../scenebeh/_engine.js';

export class T extends Balloon {
  static ADJ6 = 5;
  static HOLD_MAGIC = [0x40, 0xa4];

  // FixRects 0x10001240: the grab rect = the left half of the draw rect
  fixRects(run, t, flag) {
    const r = t.rect;
    t.vars.s3BB4 = [r[0], r[1], cdiv(r[0] + r[2], 2), r[3]];
  }
}
