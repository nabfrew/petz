// Paint Can (Toyz/Paint Can.toy): the can (Sprite_PCan_X1) and its brush (Sprite_PBru_X1).
import { SpritePCan, SpritePBru } from './_sprite_pcan.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const CAN_ADJ = [[2, 0x14], [6, 8], [7, 0x17], [8, 75, 11], [9, 75, 11], [10, 28, 5], [15, 5, 11], [26, 15, 11],
  [32, 15, 11], [30, 100], [14, 10, 11]];
const BRUSH_ADJ = [[2, 0x13], [6, 8], [7, 0x17], [8, 75, 11], [9, 75, 11], [10, 32, 5], [15, 5, 11], [26, 15, 11],
  [32, 15, 11], [30, 100], [14, 10, 11]];

export class T extends SpritePCan {
  // InitToyExtraCode 0x100015A0
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    this.exeInitExtra(run, t, first);
  }

  // PlayFoleySound 0x100016D0
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, 4 + ((run.rand() >> 2) % 4), false, 100, 0, 0);
    else if (kind === 1 || kind === 4) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, 2 + ((run.rand() >> 2) % 2), false, 100, 0, 0);
    } else if (kind === 3) playSoundIndex(run, t, 1, false, 100, 0, 0);
    else if (kind === 5) playSoundIndex(run, t, 0, false, 100, 0, 0);
    else if (kind === 8) playSoundIndex(run, t, 8 + ((run.rand() >> 2) % 2), false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }
}
T.ADJ = CAN_ADJ;

// Sprite_PBru_X1 (LoadInfo 1)
export class Brush extends SpritePBru {
  // InitToyExtraCode 0x10001260
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    this.exeInitExtra(run, t, first);
  }

  // PlayFoleySound 0x10001390
  foley(run, t, kind, flavor) {
    if (kind === 8) playSoundIndex(run, t, 8 + ((run.rand() >> 2) % 2), false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }
}
Brush.ADJ = BRUSH_ADJ;

export const CLASSES = { 1: Brush };
