// Mosquito (Toyz/Mosquito.toy): the Red Butterfly's Sprite_FBug with a buzzing vslot 0x2F0.
import { T as Butterfly } from './Red_Butterfly.js';
import { playSoundIndex } from './_foley.js';

export class T extends Butterfly {
  slot2f0(run, t, arg) { playSoundIndex(run, t, (run.rand() >> 2) % 6, false, 100, 0, 0); }   // 0x10001180
}
