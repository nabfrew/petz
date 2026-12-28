// Flea Spray Bottle (Toyz/Flea Spray Bottle.toy): the Water Spray Bottle's DLL with other numbers.
import { SpriteSpra, SpriteMist } from './_sprite_spra.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const BOTTLE_ADJ = [[2, 27], [6, 0], [7, 26], [8, 40], [9, 40], [10, 28, 5], [16, 100], [15, 20], [18, 40],
  [26, 20], [32, 20], [14, 10, 11]];
const MIST_ADJ = [[2, 28], [4, 100], [6, 10], [7, 23], [8, 75, 11], [9, 5, 11], [15, 15, 11], [18, 35, 11],
  [32, 55, 11], [14, 90, 11]];

export class T extends SpriteSpra {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, BOTTLE_ADJ); }   // 0x100012F0

  // PlayFoleySound 0x100013E0
  foley(run, t, kind, flavor) {
    if (kind === 1) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, 0, false, 100, 0, 0);
    } else playFoleySound(run, t, kind, flavor);
  }
}

// Sprite_Mist_F1 (LoadInfo 1)
export class Mist extends SpriteMist {}
Mist.BASE = 'MIST_F1';
Mist.ADJ = MIST_ADJ;
Mist.OFF = [-0x19, -0x19];

export const CLASSES = { 1: Mist };
