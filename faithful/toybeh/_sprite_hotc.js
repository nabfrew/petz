// Sprite_HotC (the exe's mug, a SpriteDrinkable).
import { Toy } from './_toy.js';
import { toyRunClicksGrabbed, toyRunClicksDropped } from './_grab.js';
import { cdiv } from '../scenebeh/_engine.js';

const GRABBED = ['GrabbedA', 'GrabbedE'], DROPPED = ['DroppedA', 'DroppedE'], RESTING = ['RestingA', 'RestingE'],
  ANIMATE = ['AnimateA', 'AnimateE'];

export class SpriteHotC extends Toy {
  static GRAB_CURS = 5;                   // +0x366C
  static DRINKABLE = true;                // dynamic_cast<SpriteDrinkable *> (goalsolo.js)
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s3C74: 0 });
  }

  // Sprite_HotC::SetUsed 0x00579C80
  setUsed(run, t, who = null) {
    const p = t.player, lv = t.vars.s3C74;
    if (p.empty()) { p.pushGroup(ANIMATE[lv]); p.pushGroup(RESTING[lv]); }
    this.foley(run, t, 1, -1);
  }

  // Sprite_HotC::RunClicksGrabbed 0x00579C40 / RunClicksDropped 0x00579C60
  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, GRABBED[t.vars.s3C74]); }
  runClicksDropped(run, t, dropped, resting) {
    const lv = t.vars.s3C74;
    toyRunClicksDropped(run, this, t, DROPPED[lv], RESTING[lv]);
  }

  // Sprite_HotC::AddInHostExtraCode 0x00579D80
  addInHostExtra(run, t, hostOpen) {
    if (t.vars.add_host === 'case' || t.vars.add_host === 'closet') t.vars.s3C74 = 0;
    Toy.prototype.addInHostExtra.call(this, run, t, hostOpen);
  }

  // Sprite_HotC::RemInHostExtraCode 0x00579DE0
  remInHostExtra(run, t, grabbed, resting) {
    const lv = t.vars.s3C74;
    Toy.prototype.remInHostExtra.call(this, run, t, GRABBED[lv], RESTING[lv]);
  }

  // Sprite_HotC::GetEatOffset 0x00579D20
  static getEatOffset(a) {
    a = a < 20 ? a : 20;
    a = a > -20 ? a : -20;
    return [-cdiv(a, 4), -5];
  }
  getEatOffset(a) { return SpriteHotC.getEatOffset(a); }

  // Sprite_HotC::DoDrink 0x00579CE0 / IsMoreToDrink 0x00579D10
  doDrink(run, t, pet = null) {
    if (t.vars.s3C74 === 0) { t.player.pushGroup('DrinkA'); t.vars.s3C74 = 1; }
  }
  isMoreToDrink(run, t) { return t.vars.s3C74 === 0; }
}
