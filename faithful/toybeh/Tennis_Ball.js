// Tennis Ball (Toyz/Tennis Ball.toy): a Sprite_Ball DLL.
import { BallDLL } from './_ball_dll.js';

export class T extends BallDLL {
  static ADJ = [[2, 1], [6, 4], [7, 9], [8, 20, 11], [9, 15, 11], [11, 45, 11], [19, 50, 11], [23, 20, 6],
    [25, 90, 11], [26, 90, 11], [27, 15, 11], [35, 5, 11], [10, 4, 5]];
  static FOLEY = {1: [true, 0, 0], 4: [true, 0, 0]};
}
