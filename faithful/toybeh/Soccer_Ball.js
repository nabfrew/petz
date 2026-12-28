// Soccer Ball (Toyz/Soccer Ball.toy): a Sprite_Ball DLL.
import { BallDLL } from './_ball_dll.js';

export class T extends BallDLL {
  static ADJ = [[2, 1], [6, 0], [7, 9], [8, 40, 11], [9, 30, 11], [11, 45, 11], [19, 40, 11], [23, 5, 6],
    [25, 90, 11], [26, 80, 11], [27, 15, 11], [35, 50, 11], [10, 2, 5]];
  static FOLEY = {0: [false, 0, 2], 1: [true, 2, 2], 2: [false, 0, 2], 4: [true, 2, 2]};
}
