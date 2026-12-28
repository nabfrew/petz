// Desert Tortoise (Toyz/Desert Tortoise.toy, Sprite_Tort_X1).
import { Toy } from './_toy.js';
import { intersects, smoothPolarOffset } from '../scenebeh/_engine.js';
import { Match, getHostList, areaHost, isPet } from '../spritesearch.js';
import { cursorIn, wasClicked, toyRunClicksGrabbed, toyRunClicksDropped } from './_grab.js';
import { loadFilmstrip } from '../filmstrip.js';

const K180 = 0.005555555555555556;               // 0x10003480
export const LEFT = Math.PI * 170.0 * K180;      // 0x10005670
export const RIGHT = Math.PI * 10.0 * K180;      // 0x100056A0
const RIGHT_STRIP = 'TORT_X1_RIGHT';
const strips = new Map();

export class T extends Toy {
  nonGrabbableFlying = true;                   // vslot 0x268 GetNonGrabbableFlyingSprite 0x10001280

  static async preload(io, run, name) {
    const key = `${name}/${RIGHT_STRIP}`;
    if (!strips.has(key)) strips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, RIGHT_STRIP));
  }

  // ctor 0x10001160 (its rand() is drawn at DLLNew, before InitToy)
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    v.s3663 = false;
    v.s3664 = true;
    v.hide = ((run.rand() >> 2) % 14) + 14;      // +0x3C70
    v.state = 5;                                 // +0x3C74
    v.dir = 0.0;                                 // +0x3C80
  }

  // InitToyResources 0x10001520
  initResources(run, t) {
    const left = t.player;
    left.cur = 0;
    const right = new left.constructor(strips.get(`${t.toy}/${RIGHT_STRIP}`));
    right.cur = 0;
    const v = t.vars;
    v.players = [left, right];
    this.chooseStrip(t);
    t.player.reset(false);
    v.dir = run.percentChance(50) ? LEFT : RIGHT;
    v.physical = false;
  }

  chooseStrip(t) {
    const [left, right] = t.vars.players, p = t.vars.dir === LEFT ? left : right;
    t.player = p;
    t.strip = p.strip;
    t.frame = p.cur;
  }

  // InitToyExtraCode 0x10001470
  initExtra(run, t, first) {
    if (!first) return;
    this.setAdj(t, 2, 0x45);
    this.setAdj(t, 6, 9);
    this.setAdj(t, 7, 12);
    this.setAdj(t, 8, 100);
    this.setAdj(t, 9, ((run.rand() >> 2) % 11) + 35);
    this.setAdj(t, 10, ((run.rand() >> 2) % 5) + 30);
    this.setAdj(t, 19, ((run.rand() >> 2) % 11) + 20);
  }

  hide(run, t) {
    const v = t.vars;
    v.hide = ((run.rand() >> 2) % 28) + 28;
    v.s3BD8 = 0.0;
    v.state = 0;
    t.player.reset(false);
    t.player.pushGroup('In');
  }

  // Host RunUpdate 0x10001B20
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    const lst = [];
    getHostList(areaHost(run), lst, new Match(), 0, run);
    const touched = lst.some((q) => isPet(q) && intersects(q.rect, t.rect));
    if (touched) { if (v.state !== 0) this.hide(run, t); }
    else if (cursorIn(run, t.rect) && wasClicked(run, t)) { if (v.state !== 0) this.hide(run, t); }
    else if (t.player.empty()) this.step(run, t);
    if (v.state === 2) {
      v.s3BD8 = 1.0;
      v.s3BE0 = v.dir;
      smoothPolarOffset(t, v.s3BD8, v.s3BE0);
    }
    run.updateFilmstripAndRect(t);
  }

  // 0x100017F0
  // RunClicksGrabbed 0x10001E80: physical = 1, ToySprite's, state 7
  runClicksGrabbed(run, t, group) {
    t.vars.physical = true;
    toyRunClicksGrabbed(run, this, t, group);
    t.vars.state = 7;
  }

  // RunClicksDropped 0x10001E60: state 6, ToySprite's
  runClicksDropped(run, t, dropped, resting) {
    t.vars.state = 6;
    toyRunClicksDropped(run, this, t, dropped, resting);
  }

  step(run, t) {
    const v = t.vars, r = t.rect, [L, T_, R, B] = run.playpen;
    if (!(r[0] < R && r[1] < B && r[2] > L && r[3] > T_)) {
      if (r[1] > B) this.setShouldIBeDeleted(run, t);   // vslot 0x6C: AlpoSprite's 0x00522760
      else v.dir = v.dir === LEFT ? RIGHT : LEFT;
    }
    this.chooseStrip(t);
    const fp = t.player;
    fp.reset(false);
    switch (v.state) {
      case 0:
        if (v.hide >= 0 || (v.s3C40 ?? null) !== null) v.hide -= 1;   // GetGrabbing (vslot 0x220)
        else { fp.pushGroup('Out'); v.state = 5; }
        break;
      case 1:
        fp.pushGroup('Walk');
        v.state = 2;
        break;
      case 2:
        if (run.percentChance(20)) { fp.pushGroup('WalkToStand'); v.state = 4; }
        else if (run.percentChance(10)) this.hide(run, t);
        else fp.pushGroup('Walk');
        break;
      case 3:
        if (run.percentChance(5)) fp.pushGroup('Look');
        else if (run.percentChance(3)) { fp.pushGroup('ToWalk'); v.state = 1; }
        else if (run.percentChance(3)) this.hide(run, t);
        else fp.pushGroup('Stand');
        break;
      case 4:
        fp.pushGroup('Stand');
        v.state = 5;
        break;
      case 5:
        if (run.percentChance(30)) { fp.pushGroup('Look'); v.state = 3; }
        else if (run.percentChance(30)) { fp.pushGroup('ToWalk'); v.state = 1; }
        else if (run.percentChance(10)) this.hide(run, t);
        else fp.pushGroup('Stand');
        break;
      case 6:
        if (v.s3BD8 === 0.0 && v.s3C18 === 1) { v.state = 0; v.physical = false; }
        break;
      default:
        break;
    }
  }
}
