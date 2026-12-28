// The toys that are data, against the faithful version's: what they are like, what they sound like, what the game reads off them.
import { readdirSync } from 'node:fs';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { madeFor } from '@play/port-names';
import { SurfaceMap } from '@/sim/toys/ground';
import { newToyVars } from '@/sim/toys/toy';
import { CURSOR } from '@/sim/mind/sprites';
import { Dice } from '../helpers/mind';

// (a body is only asked for, and told how it lies)
vi.mock('@/sim/toys/toy-body', async (real) => ({ ...await real<object>(), ToyBody: class {
  constructor(run: any, t: any, name: string, resting: () => unknown) { run.log.push(name); t.ballz = {}; run.log.push(resting()); }
} }));

const WEB = '../faithful/toybeh', FILES = readdirSync(WEB).filter((f) => !f.startsWith('_') && f.endsWith('.js')).map((f) => f.slice(0, -3)).sort();

/** As much of a scene as making a toy and hearing it takes. `kind`: of the ground everywhere. */
function scene(seed: number, kind: number) {
  const dice = new Dice(seed), log: unknown[] = [], int = (n: number) => (dice.rand() >> 2) % n;
  const stream = { int, range: (lo: number, hi: number) => lo + int(hi - lo + 1), percent: (p: number) => int(100) < p };
  const run = {
    tick: 1, statics: {}, vars: {}, beh: {}, area: [], crib: [], props: {}, playpen: [0, 0, 1024, 768], alpoSoundInit: true, name: 'Kitchen',
    rand: () => dice.rand(), rng: dice, percentChance: (p: number) => (dice.rand() >> 2) % 100 < p,
    session: { rng: dice, streams: { named: () => stream }, alpoSoundInit: true, runs: () => [], shl: {}, spriteIds: () => [], pictures: new Map(), reg: { get: (_key: string, unset: unknown) => unset, set: () => {} } },
    surface: new SurfaceMap({ cellSize: 8, cols: 128, map: Array(128 * 96).fill(kind), horizon: Array(128).fill(400) }, [0, 0, 1024, 768]),
    sound: (_t: unknown, index: number) => { log.push(index); },
    event: (_t: unknown, ...what: unknown[]) => { log.push(what); },
    inArea: () => true,
    log,
    toyBallz: { attach: (_r: unknown, t: any, name: string) => { log.push(name); t.ballz = {}; return { init: (resting: () => unknown) => { log.push(resting()); } }; } },
  };
  return { run, dice, log };
}

function made(Class: any, name: string, seed: number, ground: number, newToyVars: () => any) {
  const s = scene(seed, ground);
  const t: any = { id: 'toy', toy: name, sid: 5000, rect: [100, 100, 140, 140], z: 0, frame: 0, strip: { commentIndex: () => 0, commentCount: () => 8, bounds: () => [0, 0, 40, 40] }, away: null, player: { pushGroup: (group: string) => { s.log.push(group); } }, vars: newToyVars() };
  if (name === 'Candy Hearts') t.vars.s3C70 = 0;                  // (the faithful version's: which heart it is, the faithful version draws with its picture)
  const code = new Class(s.run, t);
  s.run.beh = { toy: code } as never;
  if (code.pictureLoaded) code.pictureLoaded = () => {};       // (there is no strip to paint it into)
  code.initExtra(s.run, t, true);
  return { ...s, t, code };
}

describe('a toy of the catalogue', () => {
  let port: { newToyVars(): any };
  // (the faithful version's modules import each other in circles, which only works from here)
  beforeAll(async () => { await import('@engine/petbrain.js'); await import('@port/petbrain.js'); port = await import('@port/toybeh/_toy.js' as string); });

  test('is one that the faithful version has, and none is missing', async () => {
    const { CATALOGUE } = await import('@/sim/toys/catalogue');
    expect(Object.keys(CATALOGUE).map((name) => name.replaceAll(' ', '_')).sort()).toEqual(FILES);
  });
  const FIELDS = ['LNZ', 'GRAB_CURS', 'HOLD_MAGIC', 'HAND_BALL', 'MOUTH_BALL', 'DRINKABLE', 'CASE', 'FLOOR', 'ITEM_CODE', 'ABLE', 'DONT_BRING_TO_SCREEN_SAVER', 'SET_USED_TBD'];

  test.each(FILES)('is like the faithful version\'s: %s', async (file) => {
    const name = file.replaceAll('_', ' ');
    const theirs = await import(/* @vite-ignore */ `@port/toybeh/${file}.js`), ours = (await import('@/sim/toys/catalogue')).CATALOGUE[name] as any;
    expect(ours.T).toBeTypeOf('function');
    expect(Object.keys(ours.CLASSES ?? {})).toEqual(Object.keys(theirs.CLASSES ?? {}));
    const pairs = [[ours.T, theirs.T], ...Object.keys(theirs.CLASSES ?? {}).map((k) => [ours.CLASSES[k], theirs.CLASSES[k]])];
    for (const [Ours, Theirs] of pairs) {
      for (const field of FIELDS) expect(Ours[field] ?? null, field).toEqual(Theirs[field] ?? null);
      expect(Ours.nameOf?.(1)).toBe(Theirs.nameOf?.(1));
      expect(typeof Ours.preload).toBe(typeof Theirs.preload);
      for (let seed = 1; seed <= 120; seed++) {
        const ground = seed % 14, a = made(Ours, name, seed, ground, newToyVars), b = made(Theirs, name, seed, ground, port.newToyVars);
        expect(a.t.vars.adj).toEqual(b.t.vars.adj);
        expect(a.code.getGrabCurs(a.t)).toBe(b.code.getGrabCurs(b.t));
        for (const [holder, speed] of [[null, 0], [CURSOR, 0], [null, 11], [null, 40]]) {
          for (const [whose, one] of [['ours', a], ['port', b]] as const) Object.assign(one.t.vars, madeFor(whose, 'thing', { holder, speed }));
          for (let kind = 0; kind <= 8; kind++) for (const stuff of [-1, 10]) for (const one of [a, b]) one.code.foley(one.run, one.t, kind, stuff);
        }
        expect(a.log).toEqual(b.log);
        expect(a.dice.drawn).toBe(b.dice.drawn);
        if (a.code.getEatOffset) for (let angle = -128; angle <= 128; angle += 7) expect(a.code.getEatOffset(angle).map((n: number) => n + 0)).toEqual(b.code.getEatOffset(angle).map((n: number) => n + 0));
      }
    }
  });
});
