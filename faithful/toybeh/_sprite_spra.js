// Sprite_Spra and Sprite_Mist: the exe's spray bottle and its mist.
import { getDrawPoint, setDrawPoint } from '../scenebeh/_engine.js';
import { setDrawRect } from './_foley.js';
import { GrabToy, toyRunClicksDropped, speedOf } from './_grab.js';
import { ToyHost, deleteChild, initHost } from './_toy_host.js';
import { SpriteBowl } from './_sprite_bowl.js';
import { SpriteSeed } from './_sprite_seed.js';
import { initAdj } from './White_Pillow.js';
import { loadFilmstrip } from '../filmstrip.js';
import * as SS from '../spritesearch.js';
import { brainOf } from '../petsensors.js';
import * as CS from '../caseshelf.js';

const K_SPRAY_FOLEY = 30.0;        // 0x005AB6E0

// Oberon::MoveAlpoToHere(q, -1) 0x0054A5D0: RemAlpo from where q is, AddAlpo appended, NumberSprites
export function moveAlpoToHere(run, q) {
  if (run.session) CS.rehome(run.session, q, run);     // the port's per-area dicts
  if (run.crib.includes(q)) {
    run.crib.splice(run.crib.indexOf(q), 1);
    run.remInHost(q);
  } else if (run.inArea(q)) {
    if (run.xstage) run.xstage.fixStage(q);
    run.areaRemove(q);
    run.remInHost(q);
  }
  run.area.push(q);
  run.addInHost(q);
  run.numberSprites();
}

export const getIsBehind = (run, p, q) => SS.getIsBehind(run, p, q);

export const overlaps = (a, b) => a[0] < b[2] && a[1] < b[3] && a[2] > b[0] && a[3] > b[1];

export class SpriteSpra extends ToyHost {
  static DONT_BRING_TO_SCREEN_SAVER = true;   // vslot 0x2E0 0x00580990
  static GRAB_CURS = 5;                   // +0x366C: Sprite_Spra ctor 0x0058096C
  // Sprite_Spra::Sprite_Spra 0x005808B0
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s366C: 5, mist: null,
      hosted: [], eopen: 0 });
  }

  // Sprite_Spra::InitToyHostStuff 0x00580A60
  initHostStuff(run, t) {
    initHost(run, t, 0, (m, r) => this.realFillOnce(run, t, m, r));
    const q = this.newChild(run, t, 1);
    t.vars.mist = q;
    if (q) q.vars.bottle = t;
  }

  // Sprite_Spra::RunClicksDropped 0x00580AB0 (the spray). Cleanup Area may have deleted the
  // mist: the pointer is never cleared [ORIG-BUG OB-641]
  runClicksDropped(run, t, dropped, resting) {
    toyRunClicksDropped(run, this, t, dropped, resting);
    const q = t.vars.mist ?? null;
    if (q === null) return;
    if (!(speedOf(t) < K_SPRAY_FOLEY)) this.foley(run, t, 1, -1);
    const who = t.vars.f3C50 ?? null;
    const [x, y] = getDrawPoint(t);
    moveAlpoToHere(run, q);
    q.player.reset(false);
    q.player.pushGroup('UsedA');
    setDrawRect(run, q, q.strip.bounds(q.strip.commentIndex('UsedA')));
    setDrawPoint(q, x + q.vars.off[0], y + q.vars.off[1]);
    q.vars.who = who;
  }

  // Sprite_Spra::SetShouldIBeDeleted 0x00580BC0: the mist's, then AlpoSprite's
  setShouldIBeDeleted(run, t) {
    const q = t.vars.mist ?? null;
    if (q !== null) deleteChild(run, q);                 // (it may be in the Crib)
    super.setShouldIBeDeleted(run, t);
  }
}
SpriteSpra.EOPEN = 0;

const strips = new Map();      // the mists' strips, loaded by preload

// The pet q all but hidden by the case (the mist's 0x005803B5.. and the watering can's 0x005833B2..)
export function hiddenByCase(run, q) {
  const cs = run.case ? run.case.s : null;
  if (!cs || !getIsBehind(run, q, cs)) return false;
  const a = q.rect, c = cs.rect;
  const bb = overlaps(a, c) ? [Math.max(a[0], c[0]), Math.max(a[1], c[1]), Math.min(a[2], c[2]), Math.min(a[3], c[3])]
    : [0, 0, 0, 0];             // XTRect_SetEmpty 0x004260E0
  return (a[2] - a[0]) - (bb[2] - bb[0]) < 0x32 && (a[3] - a[1]) - (bb[3] - bb[1]) < 0x32;
}

export class SpriteMist extends GrabToy {
  static nameOf() { return 'Mist'; }

  static async preload(io, run, name) {
    const key = `${name}/${this.BASE}`;
    if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, this.BASE));
  }

  // Sprite_Mist::Sprite_Mist 0x005800E0
  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { clipable: false, f3667: false, physical: false, saveable: false, bottle: null,
      who: null, off: [0, 0] });
  }

  // the DLL's InitToyResources: <bottle dir>\<BASE>.flm, +0x1A = 0; no _Away strip
  initResources(run, t) {
    t.strip = strips.get(`${t.toy}/${this.constructor.BASE}`);
    t.away = null;
    run.newPlayer(t);
    t.player.cur = 0;
    t.frame = 0;
  }

  // the DLL's InitToyExtraCode: adj values when `first`, then always the offset
  initExtra(run, t, first) {
    if (first) initAdj(this, run, t, this.constructor.ADJ);
    t.vars.off = [...this.constructor.OFF];
  }

  // Sprite_Mist::RunUpdate 0x00580280
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const p = t.player;
    if (p.empty()) {
      t.vars.who = null;
      run.moveToCrib(t);
      run.numberSprites();
    }
    if (p.cur === 2) this.hit(run, t);
    run.updateFilmstripAndRect(t);
  }

  // after a pet's PushEvent(0xE): nothing in Sprite_Mist (the Love Potion's DLL copy adds its own)
  petHit(run, t, q, br) {}

  // the +0x1A == 2 frame (0x0058031C..0x005807B7)
  hit(run, t) {
    const v = t.vars;
    const [L, T, R, B] = t.rect;
    const r = [L, T, R - 0x1E, B];
    const bottle = v.bottle ?? null;
    const who = v.who ?? SS.CURSOR;
    const lst = [];
    SS.getHostList(SS.areaHost(run), lst, new SS.Match(), 0, run);
    for (const q of lst) {
      if (SS.isPet(q)) {
        const near = !hiddenByCase(run, q);
        const e = overlaps(r, q.rect) && near ? 0xE : 0xD;
        const br = brainOf(q);
        if (br) {
          br.pushEvent(e, bottle, who);
          if (e === 0xE) this.petHit(run, t, q, br);
        }
      } else if (SS.isMouse(q)) {
        const mo = q.mouseObj ?? null;
        if (mo !== null && overlaps(r, q.rect) && mo.state !== 1) {
          mo.detachSprites();                          // vslot 0x3A4 (-1, 0x29A)
          mo.bio[1].setVal(100);
          if (bottle !== null && typeof bottle === 'object' && SS.getAdj(bottle, 7) === 0x1A) mo.f3DAC = 1;
        }
      } else if (SS.isToy(q)) {
        if (!overlaps(r, q.rect)) continue;
        const b = run.beh[q.id] ?? null;
        const adj = q.vars.adj;
        if (adj[0xE] === 0) adj[0xE] = 1;
        if (adj[2] === 5 && (adj[7] !== 4 || !this.constructor.ADJ7_4_TEST)) {
          if (v.adj[7] === 0x17) { if (adj[7] === 6) adj[0x11] = Math.min(adj[0x11] + 0x14, 100); }
          else if (b instanceof SpriteBowl) b.setRush(run, q, 3);     // vslot 0x2F4
          else run.event(q, 'unported', 'vslot 0x2F4', 3);
        }
        if (adj[2] === 0x1F) {
          if (v.adj[7] === 0x17) { if (adj[7] === 6) adj[0x11] = Math.min(adj[0x11] + 0x14, 100); }
          else if (b instanceof SpriteSeed) b.setRush(run, q, 3);     // vslot 0x2FC
          else run.event(q, 'unported', 'vslot 0x2FC', 3);
        }
      }
    }
  }
}
SpriteMist.BASE = null;
SpriteMist.ADJ = [];
SpriteMist.OFF = [0, 0];
SpriteMist.ADJ7_4_TEST = true;   // the plant test's `adj 7 != 4` (0x005806B4; the Love Potion's copy lacks it)
