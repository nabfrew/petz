// Sprite_Bttl (the exe's message bottle class).
import { Toy } from './_toy.js';
import { toyRunClicksGrabbed } from './_grab.js';
import { toyEvent, toyEvents } from '../banner.js';

export class SpriteBttl extends Toy {
  static GRAB_CURS = 5;                   // +0x366C: ctor 0x0057252F
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { s3C70: -1, physical: true, f365C: true, f365D: true, f365E: false, f3660: false,
      f366A: true, f3667: true });
  }
  // Sprite_Bttl::InitToyResources 0x00572640
  initResources(run, t) {
    const n = toyEvents(run, t).length;
    if (n > 0) t.vars.s3C70 = (run.rand() >> 2) % n;
  }
  // Sprite_Bttl::RunClicksGrabbed 0x00572670
  runClicksGrabbed(run, t, group) {
    toyRunClicksGrabbed(run, this, t, group);
    if (t.vars.s3C70 >= 0) toyEvent(run, t, t.vars.s3C70);
  }
}
