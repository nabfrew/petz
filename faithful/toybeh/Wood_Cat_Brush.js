// Wood Cat Brush.toy (Brus_C1).  the Blue Dog Brush's
// code with its own adj table.
import { T as Brush } from './Blue_Dog_Brush.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 6], [6, 5], [7, 12], [8, 40, 11], [9, 55, 11], [10, 28, 5], [19, 15, 11],
  [23, 15, 11], [24, 15, 11], [26, 15, 11], [29, 90, 11], [31, 90, 11]];

export class T extends Brush {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x10001120
}
