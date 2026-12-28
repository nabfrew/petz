// Propeller Plane (Toyz/Propeller Plane.toy, PLAN_B1 + PLAN_B1B).
import { cdiv, cmod, getDrawPoint, intersects, smoothPolarOffset } from '../scenebeh/_engine.js';
import { loadFilmstrip } from '../filmstrip.js';
import { playFoleySound, playSoundIndex } from './_foley.js';
import { GrabToy, distance, toyRunClicksDropped, toyRunClicksGrabbed } from './_grab.js';
import { wrapPi, setDrawPoint } from './Red_Boomerang.js';
import { initAdj } from './White_Pillow.js';

const PI = Math.PI, HALF_PI = PI / 2;
const K_THROW = 20.0 + 10.0, K_FLY = 20.0, K_LOSS = 4.0, K_MOVE = 30.0, U = 0.031415926535;

const ADJ = [[2, 0x22], [6, 5], [7, 8], [8, 40, 11], [9, 75, 11], [10, 18, 5], [0x13, 30, 11], [0x19, 30, 11],
  [0x1A, 35, 11], [0x22, 90, 11]];

const at = (n, steps) => Array.from({ length: n }, (_, i) => steps[i] ?? [0.0, 0.0]);

// (heading change, speed factor; 0.0 = the speed stays) a frame
const V = U + U;
const BANK_UP = at(24, { 1: [V, 0.0], 2: [V, 0.0], 3: [V, 0.0], 20: [-V, 0.0], 21: [-V, 0.0], 22: [-V, 0.0] });     // 0x10006448
const BANK_DOWN = at(24, { 1: [-U, 0.0], 2: [-U, 0.0], 3: [-U, 0.0], 20: [V, 0.0], 21: [V, 0.0], 22: [V, 0.0] });   // 0x100065C8
const LOOP = [[-4, 1.1], [-4, 1.2], [-4, 1.3], [-4, 1.4], [-2, 1.5], [2, 1.4], [4, 1.3], [12, 1.2], [7, 1.2], [7, 1.1],
  [7, 1.05], [7, 1.0], [8, 0.9], [7, 0.8], [7, 0.7], [7, 0.6], [7, 0.5], [7, 0.45], [7, 0.4], [8, 0.035],
  [7, 0.3], [7, 0.25], [8, 0.2], [9, 0.25], [8, 0.35], [9, 0.45], [8, 0.55], [8, 0.65], [5, 0.75], [6, 0.8],
  [5, 0.85], [6, 0.9], [5, 0.95], [6, 1.0], [5, 1.05], [6, 1.1], [6, 1.15], [3, 1.08], [3, 1.0], [0, 0.0],
  [-2, 1.0], [-2, 1.0], [-2, 1.0]].map(([n, k]) => [n * U, k]);                                                    // 0x10006748
const U_TURN = [...[1.0, 0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.0].map((k) => [0.0, k]), [PI, 0.1],
  ...[0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 0.0, 0.0, 0.0].map((k) => [0.0, k])];                            // 0x10006040
const PATHS = { up: BANK_UP, down: BANK_DOWN, loop: LOOP, turn: U_TURN };
// the jump table 0x100024FC
const FLY = ['FlyA', null, 0, 0];
const MANOEUVRES = [FLY, FLY, FLY, ['BankUpA', 'up', 0, 0], ['BankDownA', 'down', 0, 5], ['LoopA', 'loop', 3, 2],
  ['BarrelRollA', null, 3, 2], ['UTurnA', 'turn', 0, 2]];

const strips = new Map();

export class T extends GrabToy {
  static async preload(io, run, name) {
    if (!strips.has(name)) strips.set(name, await loadFilmstrip(io, `Toyz/${name.replace(/ /g, '_')}`, 'PLAN_B1B'));
  }

  constructor(run, t) {
    super(run, t);
    Object.assign(t.vars, { f365C: true, f365D: true, f365E: true, f3660: true, s3C70: -1, s3BE0: PI,
      s3C74: true, s3C78: 0.0, s3C80: null, s3C84: 0 });
  }

  // InitToyResources 0x10001F20
  initResources(run, t) {
    super.initResources(run, t);
    const v = t.vars;
    v.strips = [[t.strip, t.player]];
    t.strip = strips.get(t.toy);
    run.newPlayer(t);
    t.player.cur = 0;
    v.strips.push([t.strip, t.player]);
    this.chooseStrip(run, t);
  }

  initExtra(run, t, first) { if (first) initAdj(this, run, t, ADJ); }     // InitToyExtraCode 0x10002050

  // 0x10002A90
  fliesLeft(t) {
    const v = t.vars;
    const a = v.s3BE0 = wrapPi(v.s3BE0);
    return a > HALF_PI || -HALF_PI > a || (v.s3BD8 ?? 0.0) === 0.0;
  }

  // 0x10002E70
  chooseStrip(run, t) {
    const v = t.vars;
    v.s3C74 = this.fliesLeft(t);
    v.s3C78 = v.s3BD8 ?? 0.0;
    [t.strip, t.player] = v.strips[v.s3C74 ? 0 : 1];
    t.frame = t.player.cur;                                // Draw reads the strip's own +0x1A
    t.player.reset(false);
  }

  straighten(t) { t.vars.s3BE0 = this.fliesLeft(t) ? PI : 0.0; }          // 0x10002B40

  // 0x10002250
  manoeuvre(run, t) {
    const v = t.vars;
    const [group, path, snd, n] = MANOEUVRES[cmod(run.rand() >> 2, 8)];
    v.s3C84 = 0;
    v.s3C80 = path;
    if (n) playSoundIndex(run, t, cmod(run.rand() >> 2, n) + snd);
    this.chooseStrip(run, t);
    t.player.pushGroup(group);
  }

  // 0x10002520
  nextStep(run, t, back) {
    const v = t.vars;
    const [L, T_, R, B] = run.playpen;
    const r = t.rect;
    if (!back) {
      if (!intersects(r, run.playpen)) {
        const y0 = getDrawPoint(t)[1];
        const q = cdiv(B - T_, 4);
        let y = cmod(run.rand() >> 2, q + q) - q + y0;
        y = Math.max(Math.min(y, 3 * q), q);
        const half = cdiv(r[2] - r[0], 2);
        let x;
        if (this.fliesLeft(t)) { x = L - half - 2; v.s3BE0 = 0.0; } else { x = half + R + 2; v.s3BE0 = PI; }
        v.s3C70 = cmod(run.rand() >> 2, 12);
        setDrawPoint(run, t, x, y);
        return;
      }
      v.s3BD8 -= K_LOSS;
    }
    if (v.s3BD8 < K_FLY) {
      this.chooseStrip(run, t);
      t.player.pushGroup('LandA');
      t.player.pushGroup('RestingA');
      v.clipable = true;
      v.physical = true;
      playSoundIndex(run, t, cmod(run.rand() >> 2, 2) + 5);
    } else this.manoeuvre(run, t);
  }

  // Host RunUpdate 0x10002900
  update(run, t) {
    this.alpoRunUpdate(run, t);
    const v = t.vars;
    if (!this.getPhysical(run, t)) {
      if (v.s3C70 > 0) v.s3C70 -= 1;
      else {
        const back = v.s3C70 === 0;
        v.s3C70 = -1;
        if (back) {
          playSoundIndex(run, t, cmod(run.rand() >> 2, 5));
          run.event(t, 'petEventFrom', 5, 'cursor');
        }
        smoothPolarOffset(t, v.s3BD8, v.s3BE0);
        if (t.player.empty()) this.nextStep(run, t, back);
        else if (v.s3C80 !== null && v.s3C84 < PATHS[v.s3C80].length) {
          const [a, k] = PATHS[v.s3C80][v.s3C84];
          v.s3BE0 = v.s3C74 ? v.s3BE0 + a : v.s3BE0 - a;
          if (k !== 0.0) v.s3BD8 = v.s3C78 * k;
          v.s3C84 += 1;
        }
      }
    }
    run.updateFilmstripAndRect(t);
  }

  runClicksGrabbed(run, t, group) { toyRunClicksGrabbed(run, this, t, group); }      // 0x10002E60

  // RunClicksDropped 0x10002F70
  runClicksDropped(run, t, dropped, resting) {
    const v = t.vars;
    if (K_THROW > v.s3BD8) {
      this.chooseStrip(run, t);
      toyRunClicksDropped(run, this, t, dropped, resting);
      v.clipable = true;
      v.physical = true;
      return;
    }
    v.clipable = false;
    v.physical = false;
    const n = Math.min(cdiv(Math.trunc(distance(run) - K_MOVE), 25), 7) + 1;
    v.s3C70 = -1;
    this.straighten(t);
    v.s3BD8 = n + n + K_FLY;
    t.player.reset(false);
    this.manoeuvre(run, t);
    this.foley(run, t, 6, -1);
    run.event(t, 'petEventFrom', 5, v.f3C50 ?? null);
  }

  // PlayFoleySound 0x10002160
  foley(run, t, kind, flavor) {
    if (kind === 6) playSoundIndex(run, t, cmod(run.rand() >> 2, 3));
    else playFoleySound(run, t, kind, flavor);
  }
}
