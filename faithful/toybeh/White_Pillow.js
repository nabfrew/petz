// White Pillow.toy (Pill_W1).  the
// three pillow DLLs share this code; only adj[6] differs (White 0, Blue 5, Tasselled 2).
import { Toy } from './_toy.js';
import { CURSOR } from '../spritesearch.js';
import { cdiv } from '../toyphys.js';

// InitToyExtraCode 0x100012D0: [slot, value] or [slot, base, n] = base + (rand()>>2) % n
const ADJ = [[2, 0x16], [6, null], [7, 10], [8, 100], [9, 35, 11], [10, 30, 5], [19, 75, 11],
  [23, 90, 11], [24, 15, 11], [26, 15, 11]];

// The DLLs' InitToyExtraCode pattern: SetAdjValue per entry, rand() drawn in call order.
export function initAdj(beh, run, t, spec, adj6 = null) {
  for (const e of spec) {
    if (e.length === 2) beh.setAdj(t, e[0], e[1] === null ? adj6 : e[1]);
    else beh.setAdj(t, e[0], e[1] + ((run.rand() >> 2) % e[2]));
  }
}

export class Pillow extends Toy {
  static ADJ6 = 0;
  static PILL_REM = true;      // +0x204 is Sprite_Pill's (Tasselled / Red Round: a plain call)
  constructor(run, t) {
    super(run, t);
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
  }
  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ, this.constructor.ADJ6); }

  // Sprite_Pill::GetDropTest 0x0057D3D0: the rects (top + h/4 against the dropped's top + h/2)
  getDropTest(run, t, d) {
    const r = t.rect, o = d.rect;
    const top = r[1] + cdiv(r[3] - r[1], 4), otop = o[1] + cdiv(o[3] - o[1], 2);
    if (!(r[0] < o[2] && top < o[3] && r[2] > o[0] && r[3] > otop)) return 0;
    if (!run.inArea(t)) return 0;
    this.setUsed(run, t, null);
    return 1;
  }

  // Sprite_Pill::RemInHostExtraCode 0x0057D4A0: grabbed out of the case / closet -> TakeOutA, GrabbedA
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars, p = t.player;
    if (this.constructor.PILL_REM && (v.s3C40 ?? null) !== null && (v.rem_host === 'case' || v.rem_host === 'closet') && p) {
      p.reset(false);
      p.pushGroup('TakeOutA');
      p.pushGroup('GrabbedA');
      v.f3666 = false;
    }
    super.remInHostExtra(run, t, grabbed, resting);
  }

  // Sprite_Pill::RunUpdate 0x0057D350.: in the cursor's hand or a pet's mouth
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const p = t.player, g = t.vars.s3C40 ?? null;
    if (p.empty() && g !== null && (g === CURSOR || (t.vars.s3320 ?? null) !== null)) p.pushGroup('GrabbedA');
    run.updateFilmstripAndRect(t);
  }
}

export class T extends Pillow {}
