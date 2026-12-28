// Water Spray Bottle (Toyz/Water Spray Bottle.toy): the bottle (Sprite_Spra) and its mist
// (Sprite_Mist).
import { SpriteSpra, SpriteMist } from './_sprite_spra.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const BOTTLE_ADJ = [[2, 27], [6, 5], [7, 14], [8, 50], [9, 80], [10, 28, 5], [11, 20], [18, 100], [19, 40],
  [26, 20], [32, 40], [14, 20, 11]];
const MIST_ADJ = [[2, 28], [4, 100], [6, 5], [7, 14], [8, 75, 11], [9, 5, 11], [11, 15, 11], [32, 55, 11],
  [14, 90, 11]];

export class T extends SpriteSpra {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, BOTTLE_ADJ); }   // 0x100012D0

  // PlayFoleySound 0x100013C0
  foley(run, t, kind, flavor) {
    if (kind === 1) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, 0, false, 100, 0, 0);
    } else playFoleySound(run, t, kind, flavor);
  }
}

// Sprite_Mist_W1 (LoadInfo 1)
export class Mist extends SpriteMist {}
Mist.BASE = 'MIST_W1';
Mist.ADJ = MIST_ADJ;
Mist.OFF = [-0x35, -0x17];

export const CLASSES = { 1: Mist };
