// Sprite_TBox (treat boxes) and Sprite_SBox (seed packets):
import { cdiv, getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { ToyHost, initHost } from './_toy_host.js';
import { cursorIn } from './_grab.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound } from './_foley.js';

// SetGrabRect (vslot 0x230) AlpoSprite 0x00520A90: +0x3BB4
export function setGrabRect(q, r) { q.vars.s3BB4 = [...r]; }

export class SpriteBox extends ToyHost {
  static GRAB_CURS = 5;                   // +0x366C: Sprite_TBox / Sprite_SBox ctors
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { inside: [0, 0, 0, 0], hosted: [], eopen: 1 });   // +0x3C70..+0x3C7C
    t.dropTest = (r, d) => this.getDropTest(r, t, d);
    t.moveInside = (r, d, by) => this.moveAlpoInside(r, t, d, by);
  }

  // InitToyHostStuff: InitHost(1, false, 0), then GetNew (vslot 0x2F0)
  initHostStuff(run, t) {
    initHost(run, t, 1, (m, r) => this.realFillOnce(run, t, m, r));
    this.getNew(run, t);
  }

  // GetNewTrea 0x00582130 / GetNewSeed 0x0057FCA0
  getNew(run, t) {
    const q = this.newChild(run, t, this.constructor.ITEM_INDEX);
    this.moveAlpoInside(run, t, q, null);
  }

  // Host vslot 0x14 MoveAlpoInside
  moveAlpoInside(run, t, q, by) {
    if (q.vars.adj[2] === this.constructor.ITEM_CODE && by !== null) {
      const b = run.beh[q.id];
      if (b) b.setShouldIBeDeleted(run, q);
      return true;
    }
    const r = t.vars.inside;
    setDrawPoint(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
    setGrabRect(q, r);
    this.hostAdd(run, t, q);
    return true;
  }

  // RemAlpoExtraCode: the box emptied -> GetNew; then AlpoSprite::RemAlpoExtraCode
  remAlpoExtra(run, t, q) {
    if (!this.hosted(t).some((x) => x !== null)) this.getNew(run, t);
    super.remAlpoExtra(run, t, q);
  }

  // GetDropTest(d) (vslot 0x1A8)
  getDropTest(run, t, d) {
    const r = t.vars.inside;
    const [x, y] = getDrawPoint(d);
    const inside = r[0] <= x && x < r[2] && r[1] <= y && y < r[3];
    if (!(inside || cursorIn(run, r))) return 0;
    if ((d.vars[this.constructor.ABLE] ?? false) && this.getMoreRoom(run, t)) return 2;
    return run.inArea(t) ? 1 : 0;
  }

  getMoreRoom(run, t) { return true; }         // vslot 0x1AC: true

  inCase(run, t) { return !!t.vars.in_case; }  // +0x3B68 == g_Case

  // FixRects (vslot 0x1B0)
  fixRects(run, t, flag) {
    const v = t.vars;
    const kids = this.hosted(t).filter((q) => q !== null);
    if (v.moved || flag) {
      v.moved = false;
      const r = [...t.rect];
      r[3] = r[1] + (this.inCase(run, t) ? this.constructor.CASE : this.constructor.FLOOR);
      v.inside = r;
      for (const q of kids) {
        setDrawPoint(q, cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2));
        this.childSetDirty(run, t, q);               // SetDrawPoint's SetDirty(true)
      }
    }
    if (kids.length) setGrabRect(kids[kids.length - 1], v.inside);
  }
}
SpriteBox.ITEM_CODE = 0x21;
SpriteBox.CASE = 20;
SpriteBox.FLOOR = 25;
SpriteBox.ABLE = 'tboxable';
SpriteBox.ITEM_INDEX = 1;

// The box DLLs' PlayFoleySound (Bone Treat Box 0x10001410, the seed packets 0x10001460)
export function boxFoley(run, t, kind, flavor) {
  if (kind === 0) playSoundIndex(run, t, ((run.rand() >> 2) % 2) + 4, false, 100, 0, 0);
  else if (kind === 1 || kind === 4) {
    playSurfaceContactSound(run, t);
    playSoundIndex(run, t, (run.rand() >> 2) % 4, false, 100, 0, 0);
  } else playFoleySound(run, t, kind, flavor);
}

// The item ctors' flags (Sprite_Trea 0x00581A60, Sprite_Seed 0x0057ED30)
export function itemVars(t, tboxable = true, sboxable = true, holeable = true, saveable = false) {
  Object.assign(t.vars, { holeable, sboxable, tboxable, saveable });
}
