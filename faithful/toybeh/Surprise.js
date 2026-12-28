// Surprise (Toyz/Surprise.toy): the present, its lid, the Bubble Maker in it and the bubbles.
import { behOf } from '../caseshelf.js';
import { getDrawPoint, smoothPolarOffset } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';
import * as CS from '../caseshelf.js';
import * as SS from '../spritesearch.js';
import { postPhoto } from '../shell.js';
import { brainOf } from '../petsensors.js';
import { setDirtyRect, setDirtyRegion } from '../hold.js';
import { playFoleySound, playSoundIndex, playSurfaceContactSound, setDrawRect } from './_foley.js';
import { GrabToy, cursorIn, runClicks, toyRunClicksDropped, toyRunClicksGrabbed } from './_grab.js';
import { SpriteBask, followLog } from './_sprite_bask.js';
import { moveAlpoToHere } from './_sprite_spra.js';
import { Toy } from './_toy.js';
import { hostName, initHost, registry, takeOut } from './_toy_host.js';
import { setDrawPoint } from './Red_Boomerang.js';
import { initAdj } from './White_Pillow.js';

const PI = Math.PI;
const PRES_ADJ = [[2, 0x18], [6, 0], [7, 0xC], [8, 0x64], [9, 0x28], [0xA, 0x19], [0x13, 0x14]];
const LID_ADJ = [[2, 0x19], [6, 0], [7, 0xC], [8, 0x32], [9, 0x14], [0xA, 0x19], [0x13, 0x14], [0x1A, 0x14]];
const MAKER_ADJ = [[2, -1], [6, 5], [7, 8], [8, 35, 11], [9, 35, 11], [0xA, 21, 5], [0x1A, 25, 11], [0x20, 50, 11],
  [0x1B, 75, 11]];
const LID = 0x19;                                  // adj 2 of the lid
const IN_BASKET_DY = 0x14;                         // 0x0057DCF3
const SIZES = [0, 0, 1, 1, 2, 2, 2, 3, 3, 3];      // 0x100044F8
const USED = ['UsedA', 'UsedB', 'UsedC', 'UsedD'];
const POP = ['PopA', 'PopB', 'PopC', 'PopD'];
const MAX_BUBBLES = 0x28;
const K_WALK = 0.2, K_WIND = 0.1, WALK_MAX = 5.0, WIND_MAX = 3.0;

const strips = new Map();
const hostIsAlpo = (run, t) => !(run.inArea(t) || run.crib.includes(t));
const alive = (l) => l.filter((q) => q !== null);

// the present
export class T extends SpriteBask {
  static DONT_BRING_TO_SCREEN_SAVER = true;   // vslot 0x2E0 0x10001250
  static async preload(io) {
    for (const b of ['PRES_W2', 'PRES_W2_AWAY', 'BUBL_B1', 'BUBL_B1_AWAY', 'BUBL_B2']) {
      if (!strips.has(b)) strips.set(b, await loadFilmstrip(io, 'Toyz/Surprise', b));
    }
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365D: true, basket: true, s3674: LID });
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, PRES_ADJ); }                  // 0x10002420
  initHostStuff(run, t) { initHost(run, t, 3, (m, r) => this.realFillOnce(run, t, m, r)); }

  // RealFillOnce 0x10002490, Sprite_Pres::RealFillOnce 0x0057DE20
  realFillOnce(run, t, mode, refill) {
    if (refill) return;
    for (const index of [2, 1]) {
      const q = this.newChild(run, t, index);
      const [x, y] = getDrawPoint(t);
      setDrawPoint(run, q, x, y - 0x32);
      this.moveAlpoInside(run, t, q, null);
    }
  }

  loadToyz(run, t) {                     // Host::LoadToyz 0x0053DB60: through its own MoveAlpoInside
    const reg = registry(run);
    if (reg === null) return;
    for (const rec of CS.saved(reg, hostName(t))) this.moveAlpoInside(run, t, CS.loadOne(run, rec), null);
  }

  destroy(ob, run, t) { this.saveHosted(ob, run, t); }
  isOpen(t) { return (t.vars.eopen ?? 0) !== 0; }
  let_(t, name) { return name + (this.isOpen(t) ? 'B' : 'A'); }

  // Sprite_Pres::RunClicks 0x0057DE90
  click(run, t) {
    if (!this.isOpen(t)) {
      for (const q of [...this.hosted(t)]) if (q !== null && SS.getAdj(q, 2) === LID) behOf(run, q).click(run, q);
    }
    if (this.isOpen(t)) {
      for (const q of [...this.hosted(t)].reverse()) {
        const b = q !== null ? behOf(run, q) : null;
        if (b?.click) b.click(run, q);
      }
    }
    runClicks(run, this, t);
  }

  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, this.let_(t, 'Grabbed')); }      // 0x0057E000
  runClicksDropped(run, t, dropped, resting) {                                                        // 0x0057E020
    toyRunClicksDropped(run, this, t, this.let_(t, 'Dropped'), this.let_(t, 'Resting'));
  }

  // Sprite_Pres::SetUsed 0x0057E940
  setUsed(run, t, who = null) {
    const p = t.player;
    if (!p) {
      if (who !== null) Toy.prototype.setUsed.call(this, run, t, who);
      return;
    }
    if (p.empty()) {
      p.pushGroup(this.let_(t, 'Used'));
      p.pushGroup(this.let_(t, 'Resting'));
    }
    this.foley(run, t, 1, -1);
  }

  // Sprite_Pres::RunUpdate 0x0057DF80
  update(run, t) {
    if (this.isOpen(t)) {
      for (const q of [...this.hosted(t)].reverse()) {
        if (q === null || !this.hosted(t).includes(q)) continue;
        const b = behOf(run, q);
        if (b) b.update(run, q);
      }
    }
    this.alpoRunUpdate(run, t);
    if (!this.isOpen(t) && run.percentChance(2) && t.player.empty()
        && this.hosted(t).some((q) => q !== null && q.pet)) t.player.pushGroup('UsedA');
    run.updateFilmstripAndRect(t);
  }

  // Sprite_Pres::RemInHostExtraCode 0x0057E430
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars, p = t.player;
    if ((v.s3C40 ?? null) !== null && (v.rem_host === 'case' || v.rem_host === 'closet')) {
      p.reset(false);
      p.pushGroup(this.let_(t, 'TakeOut'));
      p.pushGroup(this.let_(t, 'Grabbed'));
      v.f3666 = false;
    }
    Toy.prototype.remInHostExtra.call(this, run, t, this.let_(t, 'Grabbed'), this.let_(t, 'Resting'));
  }

  getMoreRoom(run, t) { return t.vars.eopen === 3; }                                        // 0x0057DC70

  // Sprite_Pres::GetDropTest 0x0057E050
  getDropTest(run, t, d) {
    const r = t.vars.inside;
    const [x, y] = getDrawPoint(d);
    if (!(r[0] <= x && x < r[2] && r[1] <= y && y < r[3]) && !cursorIn(run, r)) return 0;
    if (hostIsAlpo(run, t)) return 0;
    return (d.vars ?? {}).f3660 && this.getMoreRoom(run, t) ? 2 : 1;
  }

  // Host vslot 0x14 Sprite_Pres::MoveAlpoInside 0x0057E130
  moveAlpoInside(run, t, q, by) {
    this.setRects(run, t, q, true);
    setDirtyRect(run, t, q.rect, false);
    setDirtyRegion(run, t, q, false);
    if (by !== null && by !== undefined) this.foley(run, t, SS.getAdj(q, 2) === LID ? 9 : 0xB, -1);
    this.hostAdd(run, t, q);
    if (q.pet && q.pet.brain) q.pet.brain.host = t;
    run.numberSprites();
    return true;
  }

  // Sprite_Pres::PutStuffInShelf 0x0057E1C0
  putStuffInShelf(run, t, c) {
    for (const q of alive(this.hosted(t))) {
      if (SS.getAdj(q, 2) === LID) continue;
      if (!((q.vars.caseable ?? true) && CS.moveAlpoInside(c, run, q, t))) takeOut(run, q);
    }
  }

  setOpen(t, n) {
    t.vars.eopen = n;
    t.vars.basket = n !== 0;                               // IsBasketLike 0x0057DC90
  }

  // Sprite_Pres::AddAlpoExtraCode 0x0057E2F0
  addAlpoExtra(run, t, q) {
    if (SS.getAdj(q, 2) === LID) {
      if (this.isOpen(t)) postPhoto(run);
      this.setOpen(t, 0);
      t.player.pushGroup('RestingA');
      run.updateFilmstripAndRect(t);
    }
    super.addAlpoExtra(run, t, q);
    this.alpoExtraDirty(run, t);
  }

  // Sprite_Pres::RemAlpoExtraCode 0x0057E380
  remAlpoExtra(run, t, q) {
    if (SS.getAdj(q, 2) === LID) {
      if (!this.isOpen(t)) postPhoto(run);
      this.setOpen(t, 3);
      t.player.pushGroup('RestingB');
      run.updateFilmstripAndRect(t);
      this.foley(run, t, 0xA, -1);
    }
    super.remAlpoExtra(run, t, q);
    this.alpoExtraDirty(run, t);
  }

  // Sprite_Pres::FixRects 0x0057E500
  fixRects(run, t, flag) {
    const v = t.vars;
    followLog(t, alive(this.hosted(t)));
    if (v.moved || flag) {
      flag = true;
      v.moved = false;
      const r = [...t.rect];
      if (hostIsAlpo(run, t)) r[3] = r[1] + 10;
      else {
        r[3] = r[1] + (this.isOpen(t) ? 0x1E : 0x2D);
        r[1] -= 10;
      }
      v.inside = r;
    }
    for (const q of alive(this.hosted(t))) {
      if (q.toy) this.setRects(run, t, q, flag);
      setDirtyRect(run, t, q.rect, false);
      setDirtyRegion(run, t, q, false);
    }
    const g = [...t.rect];
    g[1] = v.inside[3];
    v.s3BB4 = g;
  }

  // Sprite_Pres::SetRects 0x0057E780
  setRects(run, t, q, flag) {
    const ins = t.vars.inside;
    if (hostIsAlpo(run, t)) { q.vars.s3BB4 = [...ins]; return; }
    const r = [...q.rect];
    const shift = (dx, dy) => { r[0] += dx; r[1] += dy; r[2] += dx; r[3] += dy; };
    if (flag) {
      const [L, Tp, , B] = t.rect;
      if (SS.getAdj(q, 2) === LID) shift(L - r[0], Tp - r[1]);
      else {
        if (r[0] < ins[0] + 10) shift(ins[0] - r[0] + 10, 0);
        if (r[2] > ins[2] - 10) shift(ins[2] - r[2] - 10, 0);
        if (r[1] > ins[3] - 0x14) shift(0, ins[3] - r[1] - 0x14);
        if (r[1] < ins[1] - 5) shift(0, ins[1] - r[1] - 5);
        if (r[3] > B - 10) shift(0, B - r[3] - 10);
      }
      setDrawRect(run, q, [...r]);
    }
    r[3] = ins[3];
    q.vars.s3BB4 = r;
  }

  getInBasketPoint(t) { const [x, y] = getDrawPoint(t); return [x, y + IN_BASKET_DY]; }     // 0x0057DCE0
  getCenterLipPoint(t) { return getDrawPoint(t); }                                          // 0x0057DD10
  awayIndex(run, t) { return t.away.commentIndex(this.let_(t, 'Away')); }                   // 0x0057E9D0

  // Sprite_Pres::Draw 0x0057EA20
  drawItems(run, t) {
    const st = t.strip, cur = t.frame, r = t.rect;
    const out = [[st, cur, r[0], r[1]]];
    if (!this.isOpen(t)) return out;
    for (const q of alive(this.hosted(t))) {
      if (q.pet) out.push(['pet', q]);
      else out.push(...this.drawStacked(run, q));
    }
    const gi = st.commentIndex(t.player.comment);
    if (gi > st.commentIndex('TakeOutB')) {
      const f = cur + st.commentCount(gi);
      const ob = st.bounds(cur), nb = st.bounds(f);
      out.push([st, f, r[0] + nb[0] - ob[0], r[1] + nb[1] - ob[1], true]);
    }
    return out;
  }

  // PlayFoleySound 0x10002530
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, (run.rand() >> 2) % 3);
    else if (kind === 1 || kind === 4) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 3);
    } else if (kind === 9) playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 7);
    else if (kind === 0xA) playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 5);
    else if (kind === 0xB) playSoundIndex(run, t, 9);
    else playFoleySound(run, t, kind, flavor);
  }
}

function initStrip(run, t, base, away) {
  t.strip = strips.get(base);
  t.away = away ? strips.get(`${base}_AWAY`) : null;
  run.newPlayer(t);
  t.player.cur = 0;
  t.frame = 0;
}

// Sprite_PLid (LoadInfo 1)
export class Lid extends GrabToy {
  static nameOf() { return 'Surprise Lid'; }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { name: 'Surprise Lid', f365D: true, f3660: true, s3670: 0x18 });
  }

  initResources(run, t) { initStrip(run, t, 'PRES_W2', true); }                             // 0x100021D0
  initExtra(run, t, first) { if (first) initAdj(this, run, t, LID_ADJ); }                   // 0x100022F0

  // Sprite_PLid::RemInHostExtraCode 0x0057DB00
  remInHostExtra(run, t, grabbed, resting) {
    const v = t.vars, p = t.player;
    if ((v.s3C40 ?? null) !== null && (v.rem_host === 'case' || v.rem_host === 'closet')) {
      p.reset(false);
      p.pushGroup('TakeOutA');
      p.pushGroup('GrabbedA');
      v.f3666 = false;
    }
    Toy.prototype.remInHostExtra.call(this, run, t, grabbed, resting);
  }

  // PlayFoleySound 0x10002370
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, (run.rand() >> 2) & 1);
    else if (kind === 1 || kind === 4) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 2);
    } else playFoleySound(run, t, kind, flavor);
  }
}

// module statics: the count of bubbles 0x100079A0, the wind 0x10007990 / 98, its last frame 0x10007988
function statics(run) {
  if (!run.statics.Surprise) run.statics.Surprise = { count: 0, wind: 0.0, angle: 0.0, frame: 0.0 };
  return run.statics.Surprise;
}

// the Bubble Maker (LoadInfo 2)
export class Maker extends GrabToy {
  static nameOf() { return 'Bubble Maker'; }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { name: 'Bubble Maker', f365C: true, f365D: true, f365E: true, f3660: true });
  }

  initResources(run, t) { initStrip(run, t, 'BUBL_B1', true); }                             // 0x10001DB0
  initExtra(run, t, first) { if (first) initAdj(this, run, t, MAKER_ADJ); }                 // 0x10001ED0

  // Host RunUpdate 0x10001FD0
  update(run, t) {
    this.alpoRunUpdate(run, t);
    if (t.player.empty()) {
      t.player.pushGroup('UsedA');
      if (statics(run).count < MAX_BUBBLES) {
        const q = run.dllNew(t.toy, 3);
        run.initToy(q, true);
        const [x, y] = getDrawPoint(t);
        setDrawPoint(run, q, x - 10, y - 0x12);
        Object.assign(q.vars, { s3BD8: 7.0, s3BE0: ((run.rand() >> 2) % 3) * K_WIND + PI, s3BE8: 0.0, s3BF0: 0.0 });
        moveAlpoToHere(run, q);
        if (run.percentChance(0x14)) run.event(q, 'petEventFrom', 5, t);
      }
      playSoundIndex(run, t, ((run.rand() >> 2) & 1) + 2);
    }
    run.updateFilmstripAndRect(t);
  }

  // PlayFoleySound 0x10002150
  foley(run, t, kind, flavor) {
    if (kind === 0) playSoundIndex(run, t, 0);
    else if (kind === 1 || kind === 4) {
      playSurfaceContactSound(run, t);
      playSoundIndex(run, t, 1);
    } else playFoleySound(run, t, kind, flavor);
  }
}

// a bubble (LoadInfo 3)
export class Bubble extends GrabToy {
  static nameOf() { return 'Bubble'; }

  // the ctor 0x10001120
  constructor(run, t) {
    super(run, t);
    const s = statics(run);
    s.count += 1;
    (t.dlinks ??= []).push(() => { s.count -= 1; });       // the dtor 0x10001290
    Object.assign(t.vars, { name: 'Bubble', saveable: false, f3668: false, f366A: false, physical: false, s3C70: 0,
      s3C74: (run.rand() >> 2) % 300 + 100, s3C78: false, s3C80: 0.0, s3C88: 0.0 });
  }

  initResources(run, t) { initStrip(run, t, 'BUBL_B2', false); }                            // 0x10001360

  // InitToyExtraCode 0x10001420
  initExtra(run, t, first) {
    const v = t.vars;
    t.z = 20000;
    t.flag = true;
    v.s3C70 = SIZES[(run.rand() >> 2) % 10];
    if (first) {
      initAdj(this, run, t, run.percentChance(0x41) ? [[2, 0x22], [0x22, 90, 11]] : [[2, 1]]);
      initAdj(this, run, t, [[6, 0xB], [7, 0xE], [8, v.s3C70 * 5, 11], [9, 10, 11], [0xA, 1, 5], [0x13, 55, 11],
        [0x17, 15, 11], [0x19, 90, 11], [0x1A, 90, 11], [0x1B, 15, 11], [0x24, 0x14]]);
    }
    const pets = [];
    SS.getHostList(SS.areaHost(run), pets, new SS.PetzMatch(SS.M_ALL), SS.F_ALL, run);
    for (const q of pets) brainOf(q)?.learnAboutSprite(t);
  }

  getSpeed(run, t) { return 1.0; }                                                          // 0x10001240

  // Host RunUpdate 0x10001750
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    v.s3C80 = ((run.rand() >> 2) & 1 ? K_WALK : -K_WALK) + v.s3C80;
    let a = ((run.rand() >> 2) & 1 ? K_WALK : -K_WALK) + v.s3C88;
    v.s3C80 = Math.max(Math.min(v.s3C80, WALK_MAX), 0.0);
    while (a > PI) a -= PI + PI;
    while (a < -PI) a += PI + PI;
    v.s3C88 = a;
    const s = statics(run);
    if (run.tick !== s.frame) {                            // the wind's angle never wraps [ORIG-BUG OB-172]
      s.wind = ((run.rand() >> 2) & 1 ? K_WIND : -K_WIND) + s.wind;
      s.angle = ((run.rand() >> 2) & 1 ? K_WIND : -K_WIND) + s.angle;
      s.wind = Math.max(Math.min(s.wind, WIND_MAX), 0.0);
      s.frame = run.tick;
    }
    smoothPolarOffset(t, v.s3C80, v.s3C88);
    smoothPolarOffset(t, s.wind, s.angle);
    if (!v.s3C78) {
      const n = v.s3C74;
      v.s3C74 = n - 1;
      const r = t.rect, [x, y] = run.chist[0];
      if (n === 0 || (r[0] <= x && x < r[2] && r[1] <= y && y < r[3] && run.percentChance(0x4B))) this.pop(run, t);
    }
    if (t.player.empty()) {
      if (v.s3C78) {
        const c = v.s3320 ?? null;                         // +0x3320: a pet that holds it lets go
        const br = c !== null && c.pet ? brainOf(c) : null;
        if (br) br._endControlSprite();
        this.setShouldIBeDeleted(run, t);
      } else t.player.pushGroup(USED[v.s3C70]);
    }
    run.updateFilmstripAndRect(t);
  }

  // 0x10001B60
  pop(run, t) {
    const v = t.vars;
    v.s3C78 = true;
    t.player.reset(false);
    t.player.pushGroup(POP[v.s3C70]);
    playSoundIndex(run, t, (run.rand() >> 2) % (v.s3C70 >= 2 ? 6 : 4));
  }

  setUsed(run, t, who = null) { this.pop(run, t); }                                         // 0x10001B40

  // PlayFoleySound 0x10001BE0
  foley(run, t, kind, flavor) { if (kind !== 0 && kind !== 1 && kind !== 4) playFoleySound(run, t, kind, flavor); }
}

export const CLASSES = { 1: Lid, 2: Maker, 3: Bubble };
