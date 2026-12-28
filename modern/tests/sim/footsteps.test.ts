// Steps are heard everywhere, and seen on soft ground.
import '@engine/petbrain.js';
import { expect, test } from 'vitest';
import { newContext } from '@/sim/context';
import { PORT_RULES } from '@/core/fixes';
import { Rng } from '@/core/random';
import { stepOn, takeSteps } from '@/sim/body/footsteps';

const DIRT = 1, FLOOR = 0;
const scene = (kind: number, user?: object) => {
  const heard: number[] = [], strip = { bounds: () => [0, 0, 10, 6], commentIndex: () => 0 };
  const run: any = { session: newContext(30, PORT_RULES, new Rng(1)), surface: { kindAt: () => kind }, user, footStrips: { D1: strip, C1: strip }, props: {}, beh: {}, crib: [], area: [],
    sound: (_: unknown, n: number) => { heard.push(n); }, numberSprites() {}, updateFilmstripAndRect() {}, moveToCrib(s: unknown) { this.crib.push(s); },
    prep(s: any) { const groups: string[] = []; Object.assign(s, { vars: {}, player: { cur: 0, groups, pushGroup: (g: string) => groups.push(g), empty: () => groups.length === 0 } }); this.props[s.id] = s; return s; } };
  return { run, heard };
};

test('a print is left on dirt, where the paw is, and goes when it has faded', () => {
  const { run, heard } = scene(DIRT);
  stepOn(run, [100, 50], true, 1, false);
  expect(heard[0]! - heard[0]! % 10).toBe(10 * (1 + 4 * (1 + 3)));
  const [print] = run.area;
  expect([print.rect, run.crib, run.props]).toEqual([[95, 47, 105, 53], [], {}]);
  run.beh[print.id].update(run, print);
  expect(print.vars.delete).toBeUndefined();
  print.player.groups.length = 0;
  run.beh[print.id].update(run, print);
  expect(print.vars.delete).toBe(true);
});

test('none on a floor, none after a jump, none where the pet leaves none; heard all the same', () => {
  for (const [kind, foot, quiet] of [[FLOOR, 0, false], [DIRT, 2, false], [DIRT, 0, true]] as const) {
    const { run, heard } = scene(kind);
    stepOn(run, [9, 9], false, foot, quiet);
    expect([run.area.length, heard.length]).toEqual([0, 1]);
  }
});

test('a scene of the player\'s own has its own sounds and kinds of ground', () => {
  const played: unknown[] = [], user = { footsteps: true, belowAt: () => ({ sounds: ['a', 'b'], foot: 2 }), play: (_: unknown, s: unknown) => { played.push(s); } }, { run, heard } = scene(FLOOR, user);
  stepOn(run, [9, 9], false, 0, false);
  expect([run.area.length, heard.length, played.length]).toEqual([1, 0, 1]);
  user.footsteps = false;
  stepOn(run, [9, 9], false, 0, false);
  expect(played).toHaveLength(1);
});

test('the animation says which paws', () => {
  const { run, heard } = scene(FLOOR), who: any = { s: { rect: [0, 0, 20, 30] }, xb: { getCartesian: () => ({ balls: Array(20).fill([0, 0]), bbox: [0, 0, 0, 0] }) }, vm: {}, mapFromUBall: (n: number) => n };
  const groups = (cues: number): number[] => { heard.length = 0; takeSteps(run, who, cues); return heard.map((n) => Math.floor(n / 40)); };
  expect([groups(1 << 19), groups(1 << 23), groups((1 << 20) | (1 << 26)), groups(1 << 27), groups(1)]).toEqual([[0], [1], [0, 1], [2], []]);
});
