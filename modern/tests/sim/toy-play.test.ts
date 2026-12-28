// Toys that do something to one another, with the real game.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PORT_RULES } from '@/core/fixes';
import { stateOf } from '@/sim/toys/state';
import { FileMap, PrefixedStorage } from '@/platform/storage';
import { haveData } from '../helpers/port';
import { startSession, type TestSession } from '../helpers/session';

describe.skipIf(!haveData)('toys that belong together', () => {
  let g: TestSession;
  const start = async (area: string): Promise<void> => {
    const values = new Map<string, string>(), registry = new PrefixedStorage({ get length() { return values.size; }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null,
      setItem: (k: string, v: string) => { values.set(k, v); }, removeItem: (k: string) => { values.delete(k); } } as never, '');
    g = await startSession({ registry, files: { pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap() }, fixes: PORT_RULES } as never);
    g.frames(5);
    if (g.s.area === area) return;
    g.ob.goToAreaByName(area);
    g.until(() => g.s.area === area);
    g.frames(10);
  };
  const toy = async (name: string, at: readonly [number, number]): Promise<any> => {
    await g.ob.run.loadToy(g.ob.io, name);
    const t = g.ob.run.makeToy(name, at);
    g.frames(30);
    return t;
  };
  const code = (t: any): any => g.ob.run.beh[t.id];
  const middle = (r: number[]): [number, number] => [Math.trunc((r[0]! + r[2]!) / 2), Math.trunc((r[1]! + r[3]!) / 2)];
  const take = (t: any): void => { const { run } = g.ob, at = middle(t.rect); run.move(...at); g.frames(3); run.press(...at, 'left'); g.frames(8); };
  const shown = (t: any): string[] => { const all: string[] = [], push = t.player.pushGroup.bind(t.player); t.player.pushGroup = (group: string) => { all.push(group); push(group); }; return all; };
  afterEach(() => { vi.unstubAllGlobals(); });

  test('a snake comes out of its basket when the flute is held over it (OB-53 is no bug)', async () => {
    await start('Arabia');
    const basket = await toy('Snake Basket', [600, 560]), flute = await toy('Flute', [400, 620]), groups = shown(basket);
    g.frames(300);
    expect(groups).not.toContain('PopOut');
    take(flute);
    g.ob.run.move(...middle(basket.rect));
    g.until(() => groups.includes('PopOut'), 2000);
    expect(stateOf(basket).grabbable).toBe(false);
    g.ob.run.move(400, 300);
    g.until(() => stateOf(basket).grabbable === true, 2000);
  }, 120_000);

  test('the cannon shoots a ball of confetti, which bursts', async () => {
    await start('Gypsy Circus');
    const cannon = await toy('Circus Cannon', [650, 560]), ball = await toy('Confetti Ball', [420, 620]), { run } = g.ob, groups = shown(cannon);
    take(ball);
    const to = middle(code(cannon).part(cannon, 'LoadLoc'));
    for (let i = 0; i < 20; i++) { run.move(420 + (to[0] - 420) * i / 19 | 0, 620 + (to[1] - 620) * i / 19 | 0); g.frames(1); }
    g.frames(5);
    run.release(...to, 'left');
    g.frames(5);
    expect(cannon.vars.hosted.filter(Boolean)).toEqual([ball]);
    const fuse = middle(code(cannon).part(cannon, 'FuseLoc'));
    run.move(...fuse); g.frames(3); run.press(...fuse, 'left'); g.frames(2); run.release(...fuse, 'left');
    g.until(() => groups.includes('Launch'), 200);
    g.until(() => !run.area.includes(ball), 300);
  }, 120_000);

  test('the present: its lid comes off, the bubble maker out of it blows bubbles', async () => {
    await start('Family Room');
    const present = await toy('Surprise', [560, 560]), { run } = g.ob, [maker, lid] = present.vars.hosted;
    expect(present.vars.eopen).toBe(0);
    const at = middle(stateOf(lid).grabRect);
    run.move(...at); g.frames(3); run.press(...at, 'left'); g.frames(8);
    run.move(300, 600); g.frames(12); run.release(300, 600, 'left'); g.frames(20);
    expect(present.vars.eopen).toBe(3);
    expect(run.area).toContain(lid);
    const out = middle(stateOf(maker).grabRect);
    run.move(...out); g.frames(3); run.press(...out, 'left'); g.frames(8);
    run.move(850, 550); g.frames(12); run.release(850, 550, 'left'); g.frames(20);
    expect(present.vars.hosted.filter(Boolean)).toEqual([]);
    g.until(() => run.area.some((s: any) => s?.vars.name === 'Bubble'), 1000);
    g.until(() => run.statics.Surprise.count > 5, 3000);
  }, 60_000);
});
