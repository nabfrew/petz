// Catnip Plant (Toyz/Catnip Plant.toy): a Sprite_Bowl DLL.
import { SpriteBowl, grabbing } from './_sprite_bowl.js';
import { playSoundIndex } from './_foley.js';
import { cdiv, getDrawPoint } from '../scenebeh/_engine.js';

const AWAY = ['AwayA', 'AwayB', 'AwayC', 'AwayD', 'AwayE', 'AwayF'];      // 0x10003144

export class T extends SpriteBowl {
  constructor(run, t) {
    super(run, t);
    this.t = t;                   // GetEatOffset reads the sprite (goalsolo passes `a` only)
  }

  // InitToyExtraCode 0x10001120
  initExtra(run, t, first) {
    super.initExtra(run, t, first);
    t.vars.b3C7C = true;
    t.vars.s3C88 = 10;
  }

  // PlayFoleySound 0x10001230
  foley(run, t, kind, flavor) {
    if (kind === 5) playSoundIndex(run, t, 2, false, 100, 0, 0);
    else super.foley(run, t, kind, flavor);
  }

  // GetEatOffset 0x100012F0
  getEatOffset(a) {
    const t = this.t;
    const v = Math.abs(a) <= 0x40 ? a : (a > 0x40 ? 0x80 : -0x80) - a;
    return [0 - cdiv(v, 4), t.rect[1] - getDrawPoint(t)[1] + 5];   // 0 - : no -0
  }

  // MoveAwayFrameTo 0x10001380: Away[level]'s first frame
  awayIndex(run, t) { return t.away.commentIndex(AWAY[t.vars.s3C78]); }

  // RemInHostExtraCode 0x100013C0
  remInHostExtra(run, t, grabbed, resting) {
    super.remInHostExtra(run, t, grabbed, resting);
    if (grabbing(t) && (t.vars.rem_host === 'case' || t.vars.rem_host === 'closet')) playSoundIndex(run, t, 1, false, 100, 0, 0);
  }
}
T.ADJ = [[2, 5, null], [6, 3, null], [7, 6, null], [8, 75, 11], [9, 55, 11], [10, 26, 5],
  [11, 75, 11], [12, 75, 11], [15, 90, 11]];
T.CAPACITY = 5;
T.WATER = false;
