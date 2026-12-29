// How toys fly, bounce and come to rest, against the faithful version's: the same thing in the same scene with the same luck.
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { doDefaultPhysics, do2DPhysics, type Mover, type Surroundings } from '@/sim/toys/flight';
import { inOurNames, inPortNames } from '@play/port-names';
import { SurfaceMap } from '@/sim/toys/ground';
import { Motion, readyToMove, stateOf } from '@/sim/toys/state';
import type { Rect, Sprite } from '@/sim/mind/sprites';
import { Dice } from '../helpers/mind';
import { FOR_RELEASE } from '../helpers/port';

// With the faithful version's exact sines: a last bit decides now and then whether 1.9999 or 2 pixels are gone.
vi.mock('@engine/x87.js', () => import('@port/x87.js').catch(() => import('@/sim/math/x87')));

/** The faithful version leaves two bits out of every draw but these: how a thing is shaken off a ledge. Ours only asks for a number below n. */
const WHOLE = [2000, 600];
const intOf = (dice: Dice) => (n: number): number => (WHOLE.includes(n) ? dice.rand() : dice.rand() >> 2) % n;
const draws = (dice: Dice) => { const int = intOf(dice); return { int, range: (lo: number, hi: number) => lo + int(hi - lo + 1), percent: (p: number) => int(100) < p }; };

interface Case { thing: Mover; others: Sprite[]; ledges: [number, Rect][]; hand: number[][]; bounce: number; tipsBar: boolean; isCase: boolean; seed: number; floor: number; dropped: boolean; letGo: boolean }

function ours(c: Case, dice: Dice, log: unknown[]): Surroundings {
  const way = ([x, y, px, py]: number[]): [number, number] => [x! - px!, y! - py!];
  return { random: () => draws(dice), playpen: [0, 0, 1024, 768], tipsBar: c.tipsBar, others: c.others, userGrab: null, case: c.isCase ? c.thing : null, ledges: c.ledges,
    goneLedge: () => [0, 0, 0, 0], handNow: way(c.hand[0]!), handBefore: way(c.hand[1]!), horizon: () => c.floor, bouncey: () => c.bounce,
    speed: (o) => o.vars?.speed ?? 0, dropped: () => c.dropped, foley: (_t, kind) => { log.push(kind); }, setDrawRect: (t, r) => { t.rect = [...r]; stateOf(t).grabRect = [0, 0, 0, 0]; } };
}

/** All numbers of a state, for a comparison that forgives a last bit. */
const numbers = (t: Mover): number[] => JSON.stringify([t.rect, t.vars]).match(/-?\d+(\.\d+)?(e-?\d+)?|true|false|null/g)!.map((x) => (x === 'true' ? 1 : x === 'false' ? 0 : x === 'null' ? -9 : Number(x)));

describe('flight, as in the faithful version', () => {
  let port: any;
  beforeAll(async () => { port = await import('@port/toyphys.js'); });

  function theirs(c: Case, dice: Dice, log: unknown[]): any {
    const svc = new port.Services(dice);
    Object.assign(svc, { taskbar: c.tipsBar, others: c.others, case: c.isCase ? c.thing : null, ledgeList: c.ledges, mouse: c.hand[0], mouse2: c.hand[1],
      horizon: () => c.floor, bouncey: () => c.bounce, dropped: () => c.dropped, foley: (_t: unknown, kind: number) => { log.push(kind); } });
    return svc;
  }

  function randomCase(dice: Dice): Case {
    const n = (lo: number, hi: number): number => lo + dice.int(hi - lo + 1), one = <T>(...of: T[]): T => of[dice.int(of.length)]!;
    const rect = (x: number, y: number, w: number, h: number): Rect => [x, y, x + w, y + h];
    const thing: Mover = { rect: rect(n(-250, 1200), n(-250, 800), n(10, 120), n(10, 120)) }, s = readyToMove(thing);
    const ledges: [number, Rect][] = Array.from({ length: n(0, 3) }, (_, i) => [i, rect(n(0, 900), n(200, 700), n(40, 300), n(0, 40))]);
    thing.vars!.adj![10] = one(-1, 3, 10, 30, 100); thing.vars!.adj![26] = one(-1, 15, 60, 95); thing.vars!.adj![21] = one(-1, 10, 30, 50); thing.vars!.adj![0] = one(6, 6, 6, 4);
    s.speed = one(0, 0, 0.5, n(1, 14), n(1, 60)); s.heading = (n(0, 720) - 360) * Math.PI / 180;
    s.motion = one(Motion.air, Motion.floor, Motion.ledge, Motion.over); s.fresh = one(true, false, false);
    s.restX = n(-9, 9) / 10; s.restY = n(-9, 9) / 10; s.depth = n(0, 60); s.depthStep = one(1, -1);
    s.ground = one([...thing.rect] as Rect, rect(thing.rect[0], thing.rect[1] - 20, 40, 40)); s.thud = one(true, false); s.order = 5;
    s.bounces = Array.from({ length: 5 }, () => rect(n(0, 900), n(0, 700), 40, 40));
    if (s.motion === Motion.ledge && ledges.length) { s.ledge = 0; const [l, t, r, b] = ledges[0]![1], d = one(0, 0, 7); s.ledgeRect = one<Rect>([l, t, r, b], [l + d, t + d, r + d, b + d], [l, t, r + 5, b + 5]); }
    if (one(true, false) && s.motion !== Motion.ledge) thing.rect = rect(thing.rect[0], 600 - (thing.rect[3] - thing.rect[1]) + n(-3, 30), thing.rect[2] - thing.rect[0], thing.rect[3] - thing.rect[1]);
    const others = Array.from({ length: n(0, 2) }, (_, i): Sprite => ({ id: `o${i}`, rect: rect(thing.rect[0] + n(-60, 60), thing.rect[1] + n(-60, 60), 90, 120),
      vars: { adj: [one(6, 0, 4)], speed: one(0, 0, 3), order: one(1, 9) } as Sprite['vars'] }));
    return { thing, others, ledges, hand: [[n(0, 60), n(0, 60), n(0, 60), n(0, 60)], [n(0, 30), n(0, 30), n(0, 30), n(0, 30)]], bounce: one(0, 0.5, 1), tipsBar: one(false, false, true),
      isCase: one(false, false, false, true), seed: n(1, 1e6), floor: one(600, 600, 700, 760), dropped: one(false, false, true), letGo: one(false, false, false, true) };
  }

  /** The same case, with the names that the faithful version has for it. */
  function forPort(c: Case): Case {
    const copy = structuredClone(c);
    for (const sprite of [copy.thing, ...copy.others]) sprite.vars = inPortNames('thing', sprite.vars!);
    return copy;
  }

  test.skipIf(!FOR_RELEASE).each([[false, 4000], [true, 1000]])('a few frames of any thing at all (flat scene: %s)', (flat, count) => {
    const dice = new Dice(7), kinds = new Set<string>();
    for (let k = 0; k < count; k++) {
      const c = randomCase(dice), copy = forPort(c), ourDice = new Dice(c.seed), theirDice = new Dice(c.seed), log: unknown[] = [], theirLog: unknown[] = [];
      for (let f = 0; f < 4; f++) {
        const before = stateOf(c.thing).motion, scene = ours(c, ourDice, log), other = theirs(copy, theirDice, theirLog);
        if (flat) { do2DPhysics(c.thing, scene); port.do2DPhysics(copy.thing, other); } else {
          doDefaultPhysics(c.thing, scene, c.letGo); port.doDefaultPhysics(copy.thing, other, copy.letGo);
        }
        kinds.add(`${before}>${stateOf(c.thing).motion}`);
        const their = { ...copy.thing, vars: inOurNames('thing', copy.thing.vars!) as Mover['vars'] }, a = numbers(c.thing), b = numbers(their);
        const off = a.length === b.length ? a.findIndex((x, i) => Math.abs(x - b[i]!) > 1e-9 * Math.max(1, Math.abs(x))) : -2;
        if (off !== -1) expect({ k, f, state: c.thing }).toEqual({ k, f, state: their });
        expect([log, ourDice.drawn]).toEqual([theirLog, theirDice.drawn]);
        c.dropped = c.letGo = copy.dropped = copy.letGo = false;
      }
    }
    if (!flat) expect([...kinds].sort()).toEqual(expect.arrayContaining(['0>0', '0>1', '0>2', '0>3', '1>0', '1>1', '1>2', '1>3', '2>0', '2>1', '2>2', '3>1', '3>3']));
  });

  test('the ground answers like the faithful version\'s, outside of it too', () => {
    const file = { cellSize: 8, cols: 128, map: Array.from({ length: 128 * 96 }, (_, i) => (i * 7) % 15), horizon: Array.from({ length: 128 }, (_, i) => 500 + (i * 13) % 90) };
    const a = new SurfaceMap(file, [0, 0, 1024, 768]), b = new port.SurfaceMap(file, [0, 0, 1024, 768]);
    for (const x of [-50, 0, 7, 8, 500, 1023, 1024, 2000]) {
      expect(a.horizonAt(x)).toBe(b.horizonAt(x));
      expect(a.lowestHorizon(x, x + 90)).toBe(b.lowestHorizon(x, x + 90));
      for (const y of [-9, 0, 300, 767, 768, 900]) expect(a.bouncey(x, y, 100)).toBe(b.bouncey(x, y, 100));
    }
  });
});

describe('flight', () => {
  test('a ball let go of in the air falls, bounces and comes to rest on the floor', () => {
    const thing: Mover = { rect: [500, 100, 540, 140] }, dice = new Dice(1), s = readyToMove(thing), log: unknown[] = [];
    Object.assign(thing.vars!.adj!, { 0: 6, 10: 10, 26: 60, 21: 50 });
    s.speed = 4;
    const c: Case = { thing, others: [], ledges: [], hand: [[0, 0, 0, 0], [0, 0, 0, 0]], bounce: 1, tipsBar: false, isCase: false, seed: 1, floor: 600, dropped: true, letGo: false };
    for (let f = 0; f < 400; f++) { doDefaultPhysics(thing, ours(c, dice, log)); c.dropped = false; }
    expect(s.motion).toBe(Motion.floor);
    expect(s.speed).toBe(0);
    expect(thing.rect[3]).toBeGreaterThanOrEqual(600);
    expect(log.length).toBeGreaterThan(1);
  });
});
