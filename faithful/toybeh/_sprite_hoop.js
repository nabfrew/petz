// Sprite_Hoop (the Gold / Silver Hoop DLLs' exe class).
import { isPet } from '../spritesearch.js';
import { GrabToy, toyRunClicksDropped } from './_grab.js';
import { initAdj } from './White_Pillow.js';

export class SpriteHoop extends GrabToy {
  static GRAB_CURS = 5;               // ctor 0x0057978B
  static HOLD_MAGIC = [0xC0, 0x9A];   // GetHoldMagic 0x00579870
  static ADJ = [];

  initExtra(run, t, first) { if (first) initAdj(this, run, t, this.constructor.ADJ); }   // the DLL's 0x100012B0

  // RunUpdate 0x00579890
  update(run, t) {
    super.update(run, t);
    t.vars.f3667 = (t.player ? t.player.comment : '') !== 'DroppedA';
  }

  // RunClicksDropped 0x00579920
  runClicksDropped(run, t, dropped, resting) {
    if (isPet(t.vars.f3C50 ?? null)) dropped = 'RestingA';
    toyRunClicksDropped(run, this, t, dropped, resting);
  }
}
