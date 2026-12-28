// Love Potion Bottle (Toyz/Love Potion Bottle.toy): a spray bottle whose mist's RunUpdate copy also
// stirs the sprayed pet's affinities and courtship.
import { SpriteSpra, SpriteMist } from './_sprite_spra.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { initAdj } from './White_Pillow.js';

const BOTTLE_ADJ = [[2, 27], [6, 7], [8, 40], [9, 40], [10, 28, 5], [15, 20], [26, 20], [32, 20], [14, 10, 11],
  [17, 65, 35]];
const MIST_ADJ = [[2, 28], [4, 100], [6, 7], [7, 23], [8, 75, 11], [9, 5, 11], [15, 45, 11], [32, 55, 11],
  [14, 90, 11], [17, 65, 35]];

export class T extends SpriteSpra {
  initExtra(run, t, first) { if (first) initAdj(this, run, t, BOTTLE_ADJ); }   // 0x10001A30

  // PlayFoleySound 0x10001B10
  foley(run, t, kind, flavor) {
    if (kind === 1) {
      this.surfaceContactSound(run, t);
      playSoundIndex(run, t, (run.rand() >> 2) % 2, false, 100, 0, 0);
    } else playFoleySound(run, t, kind, flavor);
  }
}

// Sprite_Mist_L1 (LoadInfo 1)
export class Mist extends SpriteMist {
  // 0x100015AC..0x1000176F
  petHit(run, t, q, br) {
    for (const o of br.getOtherPetSprites(-1)) {
      if (!run.percentChance(0x28)) continue;
      if (!br.doIKnowOfSprite(o)) br.setFreshPetAffinity(o);
      const [ok] = br.getAffinity(o);
      if (!ok) br.setFreshPetAffinity(o);
      if (run.percentChance(0x23)) br.modifyCourtshipStage(o, 1);
    }
  }
}
Mist.BASE = 'MIST_L1';
Mist.ADJ = MIST_ADJ;
Mist.OFF = [-0x28, -0x14];
Mist.ADJ7_4_TEST = false;

export const CLASSES = { 1: Mist };
