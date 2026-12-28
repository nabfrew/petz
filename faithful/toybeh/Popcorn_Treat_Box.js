// Popcorn Treat Box: the Bone Treat Box's code with its own strips, adj values and FixRects heights.
import { T as Box, Treat as BoneTreat } from './Bone_Treat_Box.js';

export class T extends Box {}
T.ADJ = [[2, 32], [6, 0], [7, 5], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11], [19, 15, 11], [26, 5, 11]];
T.CASE = 5;                    // FixRects 0x100014C0
T.FLOOR = 10;

export class Treat extends BoneTreat {
  static nameOf() { return 'Popcorn Treat'; }
}
Treat.BASE = 'TREA_P1';
Treat.ADJ = [[2, 33], [6, 0], [7, 5], [8, 5, 6], [9, 5, 11], [10, 28, 5], [11, 90, 11], [12, 100], [13, 10, 11], [23, 15, 11], [26, 15, 11]];

export const CLASSES = { 1: Treat };
