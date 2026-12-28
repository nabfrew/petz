// Hair Ball (Toyz/Hair Ball.toy): a Sprite_Ball DLL.
import { BallDLL } from './_ball_dll.js';

export class T extends BallDLL {
  static ADJ = [[2, 1], [6, 9], [7, 17], [8, 35, 11], [9, 15, 11], [10, 4, 5], [11, 55, 11], [12, 15, 11],
    [23, 35, 11], [24, 55, 11], [25, 75, 11], [26, 15, 11], [35, 50, 11]];
  static FOLEY = {0: [false, 2, 2], 1: [true, 0, 2], 4: [true, 0, 2]};
}
