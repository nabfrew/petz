// What is kept of the toys from one time the game is played to the next: the case, the rooms, what is in other toys, and in holes.
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Fixes } from '@/core/fixes';
import { Attr, Kind } from '@/sim/mind/words';
import { isSpriteInStrongContainer } from '@/sim/mind/sprites';
import { Dice, pet, scene, sprite, toy } from '../helpers/mind';
import { startSession, type TestSession } from '../helpers/session';
import { haveData } from '../helpers/port';
import { PrefixedStorage } from '@/platform/storage';

const storage = (values: Map<string, string>): PrefixedStorage => new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
  getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, '');

describe.skipIf(!haveData)('what is kept', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const start = async (values: Map<string, string>, fixes: Fixes): Promise<TestSession> => {
    const g = await startSession({ pace: '4.0', registry: storage(values), fixes });
    makeHole = (await import('@/sim/toys/dug')).makeHoleHere;       // (not before the engine: its modules load each other in circles)
    g.frames(5);                                                                  // (without pets it goes to the Adoption Center)
    return g;
  };
  /** The game is played, ended, and played again. */
  const again = async (fixes: Fixes, play: (g: TestSession) => void, later: Fixes = fixes): Promise<TestSession> => {
    const values = new Map<string, string>(), first = await start(values, fixes);
    play(first);
    first.s.quit();
    vi.unstubAllGlobals();
    return start(values, later);
  };
  const go = (g: TestSession, name: string): any => {
    if (g.ob.current.name !== name) g.ob.goToAreaByName(name);
    g.until(() => g.s.area === name);
    g.frames(3);
    return g.ob.run;
  };
  const inCase = (g: TestSession): (string | null)[] => g.ob.case.s.vars.hosted.map((t: any) => t?.toy ?? null);
  const holes = (run: any): any[] => run.area.filter((s: any) => s.toy === 'Hole');
  /** Digs a hole of that depth in the Back Yard, with toys in it. */
  const bury = (g: TestSession, depth: number, ...names: string[]): void => {
    const run = go(g, 'Back Yard');
    let hole: any = null;
    for (let y = 740; y > 300 && !hole; y -= 20) for (let x = 200; x < 900 && !hole; x += 40) hole = makeHole(run, x, y);
    expect(hole).toBeTruthy();
    hole.vars.adj[Attr.size] = 100;
    hole.vars.eopen = 1;
    for (const name of names) hole.moveInside(run, run.makeToy(name, [500, 600]), null);
    hole.vars.adj[Attr.size] = depth;
    g.frames(2);
  };
  let makeHole: (run: unknown, x: number, y: number) => any;

  test('what is in the case, where, and what lies about in a room', async () => {
    let before: (string | null)[] = [];
    const g = await again({}, (first) => {
      const run = go(first, 'Family Room');
      expect(inCase(first).slice(0, 3)).toEqual(['Paint Can', 'Music Box', 'Water Spray Bottle']);
      run.moveToArea(run.makeToy('Tennis Ball', [400, 620]));
      first.frames(5);
      before = inCase(first);
    });
    const run = go(g, 'Family Room');
    expect([...inCase(g)].sort()).toEqual([...before].sort());
    expect(run.area.map((s: any) => s.toy)).toContain('Tennis Ball');
    expect(go(g, 'Beach').area.map((s: any) => s.toy)).not.toContain('Tennis Ball');
  }, 60_000);

  test.each([
    [true, 0, ['Bone', 'Bone Treat Box'], 0], [true, 100, ['Bone', 'Bone Treat Box'], 100], [false, 0, [], -1],
  ])('OB-301: with the fix %s, a hole filled up to %i holds %j afterwards', async (fixed, depth, found, deep) => {
    let treats = 0;
    const g = await again({ 'OB-301': fixed }, (first) => {
      bury(first, depth, 'Bone', 'Bone Treat Box');
      treats = holes(first.ob.run)[0].vars.hosted[1].vars.hosted.length;
      expect(treats).toBeGreaterThan(0);
    });
    const run = go(g, 'Back Yard'), [hole, ...more] = holes(run);
    expect(more).toEqual([]);
    expect(hole.vars.hosted.map((t: any) => t.toy)).toEqual(found);
    expect(hole.vars.adj[Attr.size]).toBe(deep);
    if (!fixed) return;
    expect(hole.vars.hosted[1].vars.hosted).toHaveLength(treats);                 // what is in the box too
    g.frames(10);
    expect(hole.vars.eopen).toBe(depth >= 80 ? 1 : 0);
  }, 60_000);

  test('OB-301: two holes keep their things apart, and what was kept without the fix still loads', async () => {
    let g = await again({ 'OB-301': true }, (first) => {
      bury(first, 0, 'Bone');
      const run = first.ob.run, other = makeHole(run, 300, 700) ?? makeHole(run, 600, 700);
      if (other) { other.vars.eopen = 1; other.moveInside(run, run.makeToy('Stick', [500, 600]), null); first.frames(2); }
    });
    expect(holes(go(g, 'Back Yard')).map((h) => String(h.vars.hosted.map((t: any) => t.toy))).sort()).toEqual(['Bone', 'Stick']);
    vi.unstubAllGlobals();
    g = await again({}, (first) => { bury(first, 0, 'Bone'); }, { 'OB-301': true });
    expect(holes(go(g, 'Back Yard')).map((h) => h.vars.hosted)).toEqual([[]]);
  }, 90_000);
});

test.each([[true, true], [false, false]])('OB-390: with the fix %s, what lies in an open hole is out of reach: %s', (fixed, outOfReach) => {
  const bone = toy('bone', 100, 100), hole = sprite('hole', 100, 100, { toy: 'Hole', vars: { adj: toy('', 0, 0, { [Attr.kind]: Kind.hole }).vars!.adj!, hosted: [bone], eopen: 1 } });
  Object.assign(bone.vars!, { host_toy: hole });
  const run = scene(new Dice(1), [hole], { 'OB-390': fixed }), b = pet(run, 'dog', 200, 100);
  expect(isSpriteInStrongContainer(b as never, bone)).toBe(outOfReach);
  hole.vars!.eopen = 0;
  expect(isSpriteInStrongContainer(b as never, bone)).toBe(true);
  // a basket is another matter
  hole.vars!.adj![Attr.kind] = Kind.basket;
  hole.vars!.eopen = 3;
  expect(isSpriteInStrongContainer(b as never, bone)).toBe(false);
});
