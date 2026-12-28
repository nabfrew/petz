// Chewy Sneaker (Toyz/Chewy Sneaker.toy): the Wool Chew Doll's Sprite_Chew class with its own
// InitToyExtraCode / PlayFoleySound.
import { T as C } from './Wool_Chew_Doll.js';
import { playFoleySound, playSoundIndex } from './_foley.js';

export class T extends C {
  static ADJ = [[2, 7], [6, 3], [7, 10], [8, 35, 11], [9, 35, 11], [10, 50, 5], [11, 65, 11], [19, 90, 11],
    [23, 35, 11], [24, 35, 11], [26, 20, 11]];
  // PlayFoleySound 0x10001250
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, ((run.rand() >> 2) % 2) + 2, false, 100, 0, 0);
    else if (kind === 1 || kind === 5) playSoundIndex(run, t, (run.rand() >> 2) % 2, false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }
}
