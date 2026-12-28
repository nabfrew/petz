// Flute (Toyz/Flute.toy).
import * as SS from '../spritesearch.js';
import { getDrawPoint } from '../scenebeh/_engine.js';
import { brainOf } from '../petsensors.js';
import { Toy } from './_toy.js';
import { toyRunClicksGrabbed, getGrabbing } from './_grab.js';
import { initAdj } from './White_Pillow.js';
import { T as SnakeBasket } from './Snake_Basket.js';

const ADJ = [[2, 0x43], [6, 4], [7, 0xD], [8, 100], [0x21, 0x32], [9, 50, 11], [10, 50, 5]];
const CHARM_DIST = 200.0;      // 0x100037D0 (float)

// the pets within 200 px of the flute: +0x3ED8 = 1, EyesClosed (vslot 0x3C0)
export function charmPets(run, t) {
  const lst = [];
  SS.getHostList(SS.areaHost(run), lst, new SS.PetzMatch(), 0, run);
  const [fx, fy] = getDrawPoint(t);
  for (const q of lst) {
    if (q === null || !SS.isPet(q)) continue;
    const [px, py] = getDrawPoint(q);
    const dx = px - fx, dy = py - fy;
    if (!(Math.sqrt(dx * dx + dy * dy) < CHARM_DIST)) continue;
    const b = brainOf(q);
    if (b === null) { run.event(t, 'fluteCharm', q.id); continue; }   // PORT: no brain
    b.f3ED8 = 1;
    b.ev('eyes', 'closed');                                         // vslot 0x3C0 EyesClosed
  }
}

function tune(run, t, chance) {
  run.sound(t, (run.rand() >> 2) % 4, 0, 100, 0, 0);
  t.player.pushGroup('Playing');
  run.event(t, 'petEvent', 8);                                       // PushEventToAllPetz(8, ..)
  if (run.percentChance(chance)) charmPets(run, t);
}

export class T extends Toy {
  static GRAB_CURS = 4;                   // +0x366C (0x100011F5)
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { physical: true, f365D: true, f365C: false, f365E: false, f3660: false, f366A: true, f3667: true });
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }   // 0x100012E0

  // RunClicksGrabbed 0x10001380
  runClicksGrabbed(run, t, group) {
    toyRunClicksGrabbed(run, this, t, group);
    tune(run, t, 15);
  }

  // 0x10001580
  play(run, t) {
    const r = t.rect, lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const q of lst) {
      if (q === t || !SS.isToy(q)) continue;
      const b = run.beh[q.id];
      if (!(b instanceof SnakeBasket)) continue;
      const a = q.rect;
      if (!(a[0] < r[2] && a[1] < r[3] && a[2] > r[0] && a[3] > r[1])) continue;
      if (!b.charmable(run, q)) continue;                            // CSnakeBasket vslot 0
      b.charm(run, q);                                               // CSnakeBasket vslot 4
      tune(run, t, 30);
    }
  }

  // Host RunUpdate 0x100018A0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    if (t.player.empty() && getGrabbing(t) !== null) this.play(run, t);
    run.updateFilmstripAndRect(t);
  }
}
