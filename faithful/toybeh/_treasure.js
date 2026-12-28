// The Sprite_Shel treasure DLLs: the gems (Ruby, Diamond, Emerald, Sapphire), DoubloonA / B / C,
// ScarabA / B and the Pirate Skull.
import { playFoleySound, playSoundIndex } from './_foley.js';
import { toyRunClicksDropped } from './_grab.js';
import { Shell } from './_shell.js';
import { initAdj } from './White_Pillow.js';

const GEM_ADJ = [[7, 13], [8, 15, 11], [28, 100], [9, 15, 11], [10, 28, 5], [26, 15, 11]];

export class Treasure extends Shell {
  static ADJ = [];
  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }
  foley(run, t, kind, flavor) { playFoleySound(run, t, kind, flavor); }
}

export class Gem extends Treasure {
  // Host RunUpdate 0x100011F0: AlpoSprite::RunUpdate only (no UpdateFilmstripAndRect)
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const p = t.player;
    if (p && p.empty() && run.percentChance(1) && run.percentChance(10)) p.pushGroup('HiLiteA');
  }

  // PlayFoleySound 0x10001260
  foley(run, t, kind, flavor) {
    if (kind === 1 || kind === 4) this.surfaceContactSound(run, t);   // vslot 0x2B0
    else if (kind !== 0) { playFoleySound(run, t, kind, flavor); return; }
    playSoundIndex(run, t, ((run.rand() >> 2) % 3) + this.constructor.SOUND0, false, 100, 0, 0);
  }
}

// the doubloons' and scarabs' PlayFoleySound (0x10001250 / 0x100011D0): sound 0
export class Clink extends Treasure {
  foley(run, t, kind, flavor) {
    if (kind === 1 || kind === 4) this.surfaceContactSound(run, t);
    else if (kind !== 0) { playFoleySound(run, t, kind, flavor); return; }
    playSoundIndex(run, t, 0, false, 100, 0, 0);
  }
}

export class Doubloon extends Clink {
  static ADJ = [[2, 26], [6, 0], [7, 13], [8, 15, 11], [28, 100], [9, 15, 11], [10, 28, 5], [26, 15, 11]];

  // RunClicksDropped 0x100011F0 (vslot 0x1A0)
  runClicksDropped(run, t, dropped, resting) {
    let g;
    if (run.percentChance(10)) g = 'DroppedA';
    else g = run.percentChance(50) ? 'DroppedB' : 'DroppedC';
    toyRunClicksDropped(run, this, t, g, resting);
  }
}

export class Scarab extends Clink {
  static ADJ = [[2, 76], [6, 4], [7, 13], [8, 15, 11], [28, 100], [9, 15, 11], [10, 28, 5]];
}

export class PirateSkull extends Treasure {
  static ADJ = [[2, 1], [6, 0], [7, 23], [8, 15, 11], [9, 15, 11], [11, 0], [12, 0], [10, 28, 5], [26, 15, 11]];
}

// a gem class with its adj 2 / adj 6
export function gem(adj2, adj6, sound0 = 1) {
  return class extends Gem { static ADJ = [[2, adj2], [6, adj6], ...GEM_ADJ]; static SOUND0 = sound0; };       // (sound0: 0 for the Diamond, 0x100012B6)
}
