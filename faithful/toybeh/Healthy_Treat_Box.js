// Healthy Treat Box (Toyz/Healthy Treat Box.toy): the Bone Treat Box's code with its own strips and adj values.
import { T as Box, Treat as BoneTreat } from './Bone_Treat_Box.js';

export class T extends Box {}
T.ADJ = [[2, 32], [6, 9], [7, 28], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11], [19, 15, 11], [26, 5, 11]];

export class Treat extends BoneTreat {
  static nameOf() { return 'Healthy Treat'; }
}
Treat.BASE = 'TREA_L1';
Treat.ADJ = [[2, 33], [6, 9], [7, 0], [8, 5, 6], [9, 5, 11], [10, 28, 5], [11, 70, 11], [12, 100], [13, 90, 11], [23, 15, 11], [26, 15, 11]];

export const CLASSES = { 1: Treat };
