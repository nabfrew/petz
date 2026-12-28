// Xmas Ornament Box (Toyz/Xmas Ornament Box.toy): the box and the three ornaments.
// the model: _sprite_xmas.js.
import { cdiv } from '../scenebeh/_engine.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { cursorIn, toyRunClicksDropped } from './_grab.js';
import { ORNAMENT, XmasBox, XmasItem } from './_sprite_xmas.js';

export class T extends XmasBox {
  // FixRects' tail 0x100021FC
  compartments(r) {
    const w = cdiv(r[2] - r[0], 3) - 5, top = r[1] + 10, bot = r[3] - 10;
    const a = r[0] + 7, b = a + w + 2, c = b + w;
    return [[a, top, a + w, bot], [b, top, b + w, bot], [c, top, c + w, bot]];
  }

  // the cursor not in g_Case's draw rect
  clickAllowed(run, t) {
    const c = run.case ?? null;
    return c === null || !cursorIn(run, c.s.rect);
  }
}
T.ITEM_CODE = ORNAMENT;
T.ADJ = [[2, 0x31], [6, 5], [7, 0xC], [8, 80, 11], [9, 65, 11], [10, 28, 5], [0xB, 0], [0xC, 0], [0x13, 15, 11],
  [0x1A, 5, 11]];

export class Ornament extends XmasItem {
  // PlayFoleySound 0x10001C70
  foley(run, t, kind, flavor) {
    if (kind === 1 || kind === 5) playSoundIndex(run, t, (run.rand() >> 2) % 2, false, 100, 0, 0);
    else playFoleySound(run, t, kind, flavor);
  }

  // RunClicksDropped 0x100017E0
  runClicksDropped(run, t, dropped, resting) {
    if (this.hangOnTree(run, t)) return;
    t.vars.s3C74 = false;
    toyRunClicksDropped(run, this, t, dropped, resting);
  }
}
Object.assign(Ornament, {
  KEY: 'Ornament', NAME: 'Xmas Ornament', BASES: ['XMAS_B1', 'XMAS_B2', 'XMAS_B3'], KIND_ADJ: [2, 10, 3],
  ADJ: [[2, ORNAMENT], [7, 8], [8, 0xF], [9, 15, 11], [10, 25, 5], [0x1C, 80, 11], [0xC, 0], [0x17, 10, 11],
    [0x1A, 25, 11]],
});

export const CLASSES = { 1: Ornament };
