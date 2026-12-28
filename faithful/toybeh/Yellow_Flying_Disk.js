// Yellow Flying Disk.toy (Dogz CD only).  the Green
// Flying Disk's code, adj[6] = 4.
import { T as G } from './Green_Flying_Disk.js';
import { initAdj } from './White_Pillow.js';

const ADJ = [[2, 0x22], [6, 4], [7, 8], [8, 40, 11], [9, 75, 11], [10, 18, 5], [19, 55, 11], [25, 90, 11],
  [26, 35, 11], [34, 90, 11]];

export class T extends G {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x10001120
}
