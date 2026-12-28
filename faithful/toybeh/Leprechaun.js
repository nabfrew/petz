// Leprechaun.toy.  the Wool Chew Doll's code, its own adj
// values and 8 sounds.
import { T as C } from './Wool_Chew_Doll.js';

const ADJ = [[2, 7], [6, 3], [7, 9], [8, 35, 11], [9, 35, 11], [10, 60, 5], [11, 65, 11], [19, 90, 11],
  [23, 15, 11], [24, 35, 11], [26, 30, 11]];

export class T extends C { static ADJ = ADJ; static N_SOUNDS = 8; }
