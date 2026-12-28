// Cotton Candy Treat Box: the Bone Treat Box's code with its own strips, adj values and FixRects
// heights, no foley override.
import { T as Box, Treat as BoneTreat } from './Bone_Treat_Box.js';
import { Toy } from './_toy.js';

export class T extends Box {
  foley(run, t, kind, flavor) { Toy.prototype.foley.call(this, run, t, kind, flavor); }   // AlpoSprite's
}
T.ADJ = [[2, 32], [6, 7], [7, 5], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11], [19, 15, 11], [26, 5, 11]];
T.CASE = 5;                    // FixRects 0x10001410
T.FLOOR = 10;

export class Treat extends BoneTreat {
  static nameOf() { return 'Cotton Candy Treat'; }
}
Treat.BASE = 'TREA_C2';
Treat.ADJ = [[2, 33], [6, 7], [7, 5], [8, 5, 6], [9, 5, 11], [10, 28, 5], [11, 90, 11], [12, 100], [13, 10, 11], [23, 15, 11], [26, 15, 11]];

export const CLASSES = { 1: Treat };
