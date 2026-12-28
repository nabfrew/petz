// Candy Hearts: a treat box whose treats (three strips) carry a message.
import { T as Box, Treat as BoneTreat } from './Bone_Treat_Box.js';
import { loadFilmstrip } from '../filmstrip.js';
import { toyEvent, toyEvents } from '../banner.js';
import { getGrabbed } from './_grab.js';

const strips = new Map();

export class T extends Box {}
T.ADJ = [[2, 32], [6, 9], [7, 5], [8, 55, 11], [9, 55, 11], [10, 28, 5], [11, 90, 11], [19, 15, 11], [26, 5, 11]];

export class Treat extends BoneTreat {
  static nameOf() { return 'Candy Heart'; }

  static async preload(io, run, name) {
    for (const b of this.BASES) {
      const key = `${name}/${b}`;
      if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, b));
    }
  }

  // InitToyResources 0x10001120 (2 draws)
  initResources(run, t) {
    const v = t.vars;
    v.s3C70 = (run.rand() >> 2) % 3;
    t.strip = strips.get(`${t.toy}/${this.constructor.BASES[v.s3C70]}`);
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
    v.s3C74 = (run.rand() >> 2) % toyEvents(run, t).length;
  }

  // InitToyExtraCode 0x10001240: adj 6 by the variant (+0x3C70)
  initExtra(run, t, first) {
    if (first) this.setAdj(t, 6, [7, 0, 4][t.vars.s3C70]);
    super.initExtra(run, t, first);
  }

  // Host RunUpdate 0x100013A0: GetGrabbed (vslot 0x1D4: this frame) -> its message; the index is < the count
  update(run, t) {
    super.update(run, t);
    if (getGrabbed(t)) toyEvent(run, t, t.vars.s3C74);
  }
}
Treat.BASES = ['TREA_H1', 'TREA_H2', 'TREA_H3'];
Treat.ADJ = [[2, 33], [7, 5], [8, 5, 6], [9, 5, 11], [10, 28, 5], [11, 90, 11], [12, 100],
  [13, 90, 11], [23, 15, 11], [26, 15, 11], [17, 5]];

export const CLASSES = { 1: Treat };
