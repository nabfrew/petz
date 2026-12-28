// Flowers (Toyz/Flowers.toy): class 0, Sprite_Bowl_F1 (the plant), and class 1, Sprite_BFly_X1
// 'Butterfly'.
import { Toy } from './_toy.js';
import { playFoleySound } from './_foley.js';
import { SpriteBowl, GRABBED, grabbing } from './_sprite_bowl.js';
import { hostEopen3 } from './_grab.js';
import { cdiv, getDrawPoint, smoothPolarOffset, intersects, alpoRunAlways } from '../scenebeh/_engine.js';
import { Match, AdjMatch, T_EQ, PetzMatch, M_ALL, F_CLEAR, CURSOR, getHostList, areaHost, isPet, isToy, getAdj } from '../spritesearch.js';
import { ballOffset } from '../alignreq.js';
import { loadFilmstrip } from '../filmstrip.js';
import { GoalToken } from '../goalmanager.js';
import { brainOf } from '../petsensors.js';
import * as CU from '../cursorsprite.js';
import * as X87 from '../x87.js';

const PI = Math.PI, TWO_PI = 2 * Math.PI;      // 0x10007828 / 0x10007838
const FLY = ['FlyA', 'FlyB'];                   // table 0x1000714C
const REST = ['RestingA', 'RestingB'];          // table 0x10007144
const STRIPS = ['BFLY_O1', 'BFLY_Y1'];          // 0x10007710 / 0x10007738
const R = (run, n) => (run.rand() >> 2) % n;

class ToyzMatch extends Match { test(sp) { return isToy(sp); } }   // Test 0x0053E1D0

function statics(run) {
  if (!run.statics.Flowers) run.statics.Flowers = { g7858: 0.0, g7860: 0.0, g7868: 0.0 };
  return run.statics.Flowers;
}

// the heading wrap (0x100019FA / 0x1000230E)
function wrap(a) {
  if (a > PI) do { a -= TWO_PI; } while (a > PI);
  if (a < -PI) do { a += TWO_PI; } while (a < -PI);
  return a;
}
function clampSpeed(s) { s = s < 3.0 ? s : 3.0; return s > 0.5 ? s : 0.5; }

// vslot 0x280 GetSpeed
export function getSpeed(run, sp) {
  if (isToy(sp)) {
    const b = run.beh[sp.id];
    if (b && b.getSpeed) return b.getSpeed(run, sp);
  }
  return sp.vars?.s3BD8 ?? 0.0;
}

// +0x3320 (XTSmartPtr +0x3314), the pet holding this sprite: vars.s3320, set by the pet's
// SetControlSprite 0x00459DB0 (shift mode 0), cleared by EndControlSprite 0x00459F50
export function holderPet(run, t) {
  const h = t.vars?.s3320 ?? null;
  return isPet(h) ? h : null;
}

// ScriptSprite::GetHoldPoint 0x00459CD0 (a pet's +0x3310: -1 unless goalexec holds something at a ball)
// A ToySprite3D (t.ballz): its +0x3310, the ball a pet holds it at (-1 when none holds it).
export function scriptHoldPoint(sp) {
  const body = sp.ballz ?? null;
  if (body !== null && body.vm !== null) {
    const b = sp.vars.s3310 ?? -1;
    if (b !== null && b > -1) return body.ballOffset(b);
    const r = sp.rect;
    return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
  }
  const pet = isPet(sp) ? sp.pet : null, br = pet ? pet.brain ?? null : null;
  const ball = br && br.f330C != null ? br.f3310 : -1;
  if (ball != null && ball > -1) return ballOffset(pet.vm, sp.rect, ball);
  const r = sp.rect;
  return [cdiv(r[0] + r[2], 2), cdiv(r[1] + r[3], 2)];
}

// vslot 0x3C GetHoldPoint, AlpoSprite 0x00522300
export function holdPoint(run, sp) {
  if (sp === CURSOR) return run.cursorPoint();        // no filmstrip, +0x3310 = -1
  if (isPet(sp) || !sp.player || getAdj(sp, 5) === 100) return scriptHoldPoint(sp);
  const h = holderPet(run, sp);
  if (h) {
    const br = h.pet.brain ?? null;
    if (br && br.f3310 === br.mapFromUBall(3)) {
      const r = sp.rect;
      return [cdiv(r[0] + r[2], 2), cdiv(2 * r[1] + 20, 2)];
    }
  }
  const beh = run.beh[sp.id], [mx, my] = (beh && beh.constructor.HOLD_MAGIC) || [128, 90];
  const b = sp.strip.bounds(sp.player.cur), [dx, dy] = getDrawPoint(sp);
  return [mx - cdiv(b[0] + b[2], 2) + dx, my - cdiv(b[1] + b[3], 2) + dy];
}

export class BFly extends Toy {
  nonGrabbableFlying = true;                   // vslot 0x268 GetNonGrabbableFlyingSprite 0x10001340

  static nameOf() { return 'Butterfly'; }

  setUsed(run, t, who = null) {}               // SetUsed 0x100012D0 (vslot 0x278): empty

  // the BFly_O1 / BFly_Y1 strips (InitToyResources loads one by colour)
  static async preload(io, run, name) {
    for (const base of STRIPS) {
      const key = `Toyz/${name}/${base}`;
      if (!run.toyStrips.has(key)) run.toyStrips.set(key, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, base));
    }
  }

  // ctor 0x10001120
  constructor(run, t) {
    super(run, t);
    const v = t.vars;
    v.clipable = false;                       // +0x3665
    v.f3667 = false;
    v.physical = false;                       // +0x3669
    v.f366A = false;
    v.s3C70 = 0.0;
    v.s3C78 = 0.0;
    v.s3C80 = R(run, 2);
    v.s3C84 = R(run, 0x348) + 0x690;
    v.s3C88 = R(run, 0xD2) + 0xD2;
    v.target = null;                          // XDLink +0x3C8C (+0x3C98)
    v.s3CA0 = 0.0;
    v.s3CA8 = false;
    v.s3CAC = 0;
    v.s3CB0 = 0;
    v.s3CB4 = 0;
  }

  // InitToyResources 0x10001450
  initResources(run, t) {
    t.strip = run.toyStrip('Flowers', STRIPS[t.vars.s3C80]);
    t.away = null;
    t.frame = 0;
    run.newPlayer(t);
    t.player.cur = 0;
    t.player.pushGroup(FLY[R(run, 2)]);
  }

  // InitToyExtraCode 0x10001540
  initExtra(run, t, first) {
    t.z = 20000;
    t.flag = true;
    if (first) {
      this.setAdj(t, 2, 3);
      const c = t.vars.s3C80;
      if (c === 0) this.setAdj(t, 6, 8);
      else if (c === 1) this.setAdj(t, 6, 4);
      this.setAdj(t, 7, 10);
      this.setAdj(t, 8, R(run, 11) + 10);
      this.setAdj(t, 9, R(run, 11) + 10);
      this.setAdj(t, 10, 0);
      this.setAdj(t, 0x1C, 100);
      this.setAdj(t, 0x22, 10);
    }
    const pets = [];
    getHostList(areaHost(run), pets, new PetzMatch(M_ALL), 0, run);
    for (const p of pets) {
      const br = brainOf(p) ?? null;
      if (br === null) { run.event(t, 'learnAboutSprite', p.id); continue; }     // PORT: a pet without a brain
      br.learnAboutSprite(p);                     // the pet itself, not the butterfly (0x10001713)  [ORIG-BUG OB-580]
      br.reinforceAssociation(new GoalToken(-1, 0, p), true, false);
    }
  }

  getSpeed() { return 1.0; }                  // vslot 0x280 0x100012C0

  // PlayFoleySound 0x10002440
  foley(run, t, kind, flavor) {
    if ((kind >= 0 && kind <= 1) || kind === 4) return;
    playFoleySound(run, t, kind, flavor);
  }

  // vslot 0x2F4 0x10002240
  wander(run, t) {
    const v = t.vars;
    v.s3C70 = v.s3C70 + (R(run, 2) ? 0.2 : -0.2);
    v.s3C78 = v.s3C78 + (R(run, 2) ? 0.2 : -0.2);
    v.s3C70 = clampSpeed(v.s3C70);
    v.s3C78 = wrap(v.s3C78);
    smoothPolarOffset(t, v.s3C70, v.s3C78);
    const g = statics(run);
    smoothPolarOffset(t, g.g7860, g.g7868);
  }

  // vslot 0x2F8 0x100023C0
  takeOff(run, t) {
    const v = t.vars;
    t.z = 20000;
    v.s3C88 = R(run, 70) + 70;
    v.s3CA0 = 0.0;
    v.s3CA8 = false;
    t.player.reset(false);
    t.player.pushGroup(FLY[R(run, 2)]);
  }

  setTarget(t, sp) { t.vars.target = sp; }   // vslot 0x2F0 0x100012E0

  // Host RunUpdate 0x10001870
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    const h = holderPet(run, t);
    if (h) {
      run.event(h, 'detachSprites', -1, 0x29A);
      run.event(h, 'handleSpriteDestroyed', t.id);
    }
    const g = statics(run);
    if (run.tick !== g.g7858) {              // the wind (0x1000192F)
      g.g7860 = g.g7860 + (R(run, 2) ? 0.1 : -0.1);
      g.g7868 = g.g7868 + (R(run, 2) ? 0.1 : -0.1);
      g.g7860 = clampSpeed(g.g7860);
      g.g7868 = wrap(g.g7868);
      g.g7858 = run.tick;
    }
    if (v.s3C84 !== 0) {
      v.s3C84 -= 1;
      if (v.target !== null) this.withTarget(run, t);
      else if (v.s3C88 !== 0) { v.s3C88 -= 1; this.wander(run, t); }
      else this.pickTarget(run, t);
    } else {                                  // 0x10001FBD
      v.target = null;
      if (v.s3CA8) this.takeOff(run, t);
      if (intersects(run.playpen, t.rect)) this.wander(run, t);
      else this.del(run, t);
    }
    this.sprayed(run, t);
    const pl = t.player;
    if (pl.empty()) pl.pushGroup(v.s3CA8 ? REST[v.s3CAC] : FLY[R(run, 2)]);
    run.updateFilmstripAndRect(t);
  }

  // 0x10001A8B
  withTarget(run, t) {
    const v = t.vars, sp = v.target;
    const [tx, ty] = holdPoint(run, sp);
    const r = sp === CURSOR ? run.cursorRect : sp.rect;
    const lx = r[0] + cdiv(r[2] - r[0], 2), ly = r[1] + cdiv(r[3] - r[1], 4);
    const same = v.s3CB0 === tx && v.s3CB4 === ty;
    if (v.s3CA8) {
      if (v.s3C88 !== 0) {
        v.s3C88 -= 1;
        if (!same) this.takeOff(run, t);
      } else {
        v.target = null;
        this.takeOff(run, t);
      }
    } else if (v.s3C88 !== 0) {
      v.s3C88 -= 1;
      let d = getDrawPoint(t), ex = lx - d[0], ey = ly - d[1];
      if (same && ex * ex + ey * ey <= 225) {
        t.z = 0;
        v.s3C88 = R(run, 0x8C) + 0x8C;
        v.s3CA8 = true;
        v.s3CAC = R(run, 2);
      } else {
        this.wander(run, t);
        if (v.s3CA0 < 4.0) v.s3CA0 = v.s3CA0 + 0.1;
        d = getDrawPoint(t); ex = lx - d[0]; ey = ly - d[1];
        const a = ex === 0 && ey === 0 ? 0.0 : X87.atan2(ey, ex);
        smoothPolarOffset(t, v.s3CA0, a);
      }
    } else {
      v.s3C88 = R(run, 70) + 70;
      v.target = null;
      v.s3CA0 = 0.0;
    }
    v.s3CB0 = tx; v.s3CB4 = ty;
  }

  // 0x10001D76
  pickTarget(run, t) {
    const v = t.vars, lst = [], pick = [];
    getHostList(areaHost(run), lst, new Match(M_ALL), 0, run);
    CU.intoList(run, lst);
    for (const sp of lst) {
      if (sp === t) continue;
      if ((sp === CURSOR ? CU.getSpeed(run) : getSpeed(run, sp)) !== 0.0) continue;
      if (sp === CURSOR) { pick.push(sp); continue; }     // 0x10001DFF: it flies after the hand and sits on it
      if (!(isPet(sp) || isToy(sp))) continue;
      pick.push(sp);
      const a2 = getAdj(sp, 2), a7 = getAdj(sp, 7);
      if ((a2 === 5 || a2 === 0x1F) && (a7 === 6 || a7 === 0xC)) { pick.push(sp); pick.push(sp); }
    }
    if (pick.length) {
      v.s3C88 = R(run, 0x15E) + 0x15E;
      const sp = pick[R(run, pick.length)];
      if (sp !== v.target) this.setTarget(t, sp);
    } else v.s3C88 = R(run, 70) + 70;
  }

  // 0x1000206A
  sprayed(run, t) {
    const lst = [];
    getHostList(areaHost(run), lst, new ToyzMatch(M_ALL), F_CLEAR, run);
    for (const sp of lst) if (getAdj(sp, 2) === 0x1C && intersects(t.rect, sp.rect)) this.takeOff(run, t);
  }

  // SetShouldIBeDeleted(1) 0x00522760
  del(run, t) {
    t.vars.delete = true;
    run.event(t, 'delete');
    run.moveToCrib(t);
  }
}

// ------------------------------------------------------------------------------ class 0
const AWAY = ['AwayB', 'AwayC', 'AwayA', 'AwayD', 'AwayE', 'AwayF'];      // table 0x10007154
const GROW = ['GrowA', 'GrowB', 'UsedC', 'UsedD', 'UsedE', 'UsedF'];      // table 0x10007184
// the areas whose GetIsIndoor (vslot 0x3C) says false
const OUTDOOR = ['Adoption_Center', 'Arabia', 'Back_Yard', 'Beach', 'Editor', 'Gypsy_Circus', 'Snow_Scene',
  'South_Seas_Island', 'Wild_West'];

export class T extends SpriteBowl {
  constructor(run, t) {                      // ctor 0x10002470
    super(run, t);
    this.t = t;
    const v = t.vars;
    v.s3C70 = 5; v.s3C78 = 2; v.s3C74 = 0x3C; v.b3C7C = true;
    v.s3C88 = 10;
    v.s3C84 = R(run, 0x380) + 0xE0;
    v.s3C90 = R(run, 0x46) + 0x46;
  }

  // RunAlways 0x10002750
  runAlways(run, t) {
    alpoRunAlways(t);
    if (grabbing(t)) return;
    const v = t.vars, inCase = !!v.in_case;
    if (inCase) {
      if (!v.b3C7C) { v.s3C74 = 100; v.s3C78 = 0; }
      if (this.getAdj(t, 7) === 6) this.setAdj(t, 0x11, 0);
    }
    v.s3C84 = Math.max(v.s3C84 - 1, 0);
    if (!(v.s3C70 && v.s3C78 && v.b3C7C && v.s3C84 === 0)) return;
    v.s3C78 = Math.max(v.s3C78 - 1, 0);
    v.s3C74 = cdiv((v.s3C70 - v.s3C78) * 100, v.s3C70);
    v.s3C84 = v.s3C80 ? R(run, 0x38) + 0x70 : R(run, 0xE0) + 0x380;
    v.s3C80 = Math.max(v.s3C80 - 1, 0);
    if (inCase) return;
    if (hostEopen3(run, t)) t.player.pushGroup(GROW[v.s3C78]);
    t.xsDirty = t.xsWhole = true;
  }

  // RunUpdate 0x10002910
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars, g = grabbing(t);
    if (g !== null && (g === 'cursor' || (v.s3320 ?? null) !== null)) {
      if (t.player.empty()) t.player.pushGroup(GRABBED[v.s3C78]);
    } else if (v.s3C78 < 2) {
      if (v.s3C90) v.s3C90 -= 1;
      else {
        v.s3C90 = R(run, 0x348) + 0x1A4;
        const m = new AdjMatch(M_ALL, [[2, T_EQ, 3]]);
        if ((OUTDOOR.includes(run.name) || (run.user && !run.user.indoor)) && run.area.filter((sp) => m.screenAlpo(sp) !== null).length < 5) this.callButterfly(run, t);
      }
    }
    run.updateFilmstripAndRect(t);
  }

  callButterfly(run, t) {                    // 0x10002B10
    const q = run.dllNew('Flowers', 1);
    run.initToy(q, true);
    const pp = run.playpen;
    let x, y;
    if (R(run, 2)) {
      x = R(run, 2) ? pp[2] + 10 : -10;
      y = R(run, pp[3]);
    } else {
      x = R(run, pp[2]);
      y = R(run, 2) ? pp[3] + 10 : -10;
    }
    run.beh[q.id].setTarget(q, t);
    run.placeToy(q, x, y);
    run.numberSprites();
  }

  foley(run, t, kind, flavor) { playFoleySound(run, t, kind, flavor); }     // AlpoSprite's 0x00522EC0

  getEatOffset(a) {                          // 0x10002C30
    const t = this.t, v = Math.abs(a) <= 0x40 ? a : (a > 0x40 ? 0x80 : -0x80) - a;
    return [0 - cdiv(v, 4), t.rect[1] - getDrawPoint(t)[1] + 5];
  }

  awayIndex(run, t) { return t.away.commentIndex(AWAY[t.vars.s3C78]); }     // 0x10002CC0
}
T.ADJ = [[2, 5], [6, 3], [7, 0xC], [8, 75, 11], [9, 55, 11], [10, 30, 5], [12, 0], [0x1C, 100]];   // 0x10002690

export const CLASSES = { 1: BFly };
