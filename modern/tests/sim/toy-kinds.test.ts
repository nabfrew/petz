// What toys do that no other test says in words: rolling, being taken and let go of, a box that never runs out.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { TestSession } from '../helpers/session';
import { APP_FIXES } from '@/core/fixes';
import { startSession } from '../helpers/session';
import { haveData } from '../helpers/port';

describe.skipIf(!haveData)('toys in the game', () => {
  let g: TestSession, run: any;
  beforeAll(async () => {
    g = await startSession();
    g.ob.goToAreaByName('Family Room');
    g.until(() => g.s.area === 'Family Room');
    run = g.ob.run;
    for (const name of ['Beach Ball', 'Tennis Ball', 'Beef Treat Box']) await run.loadToy(g.ob.io, name);
  }, 60_000);
  afterAll(() => { vi.unstubAllGlobals(); });

  /** The first pictures the ball shows when it moves that way. */
  const rolling = (name: string, dx: number, dy: number, fixes: object): string | undefined => {
    const t = run.makeToy(name, [600, 400]), code = run.beh[t.id], pushed: string[] = [];
    const push = t.player.pushGroup.bind(t.player);
    t.player.pushGroup = (group: string) => { pushed.push(group); push(group); };
    const before = run.session.fixes;
    run.session.fixes = fixes;
    code.setVelocity(t, dx, dy);
    code.runClicksDropped(run, t, null, null);
    pushed.length = 0;
    t.player.reset(true);
    for (let i = 0; i < 3 && !pushed.length; i++) { t.vars.heading = Math.atan2(dy, dx); code.roll(run, t); }
    run.session.fixes = before;
    code.setShouldIBeDeleted(run, t);
    return pushed[0];
  };

  test('a ball rolls the way it goes', () => {
    expect([[9, 9], [-9, 9], [9, -9], [-9, -9]].map(([dx, dy]) => rolling('Tennis Ball', dx!, dy!, {}))).toEqual(['UsedD', 'UsedB', 'UsedF', 'UsedH']);
  });

  test('OB-51: the Beach Ball rolls the way it goes, not only down and to the right', () => {
    const ways = [[7, 5], [-7, 5], [7, -5], [-7, -5]] as const;
    expect(new Set(ways.map(([dx, dy]) => rolling('Beach Ball', dx, dy, {})))).toEqual(new Set(['UsedG']));
    expect(ways.map(([dx, dy]) => rolling('Beach Ball', dx, dy, APP_FIXES))).toEqual(['UsedG', 'UsedC', 'UsedE', 'UsedA']);
  });

  test('there is always one more in a treat box, and what came out of it can go back', () => {
    const box = run.makeToy('Beef Treat Box', [500, 500]), code = run.beh[box.id];
    code.fixRects(run, box, true);
    const [treat] = box.vars.hosted;
    expect(treat.vars.host_toy).toBe(box);
    code.hostRemove(run, box, treat, run);
    expect(box.vars.hosted).toHaveLength(1);
    expect(box.vars.hosted[0]).not.toBe(treat);
    code.moveAlpoInside(run, box, treat, 'cursor');
    expect(box.vars.hosted).toHaveLength(1);
    expect(treat.vars.delete).toBeTruthy();
  });

  test('the hand picks a ball up, carries it and throws it', () => {
    const t = run.makeToy('Tennis Ball', [600, 400]);
    g.frames(40);
    const middle = (): [number, number] => [Math.trunc((t.rect[0] + t.rect[2]) / 2), Math.trunc((t.rect[1] + t.rect[3]) / 2)];
    run.move(...middle()); g.frames(2);
    run.press(...middle(), 'left'); g.frames(2);
    expect(t.vars.holder).toBe('cursor');
    run.move(500, 300); g.frames(3);
    expect(Math.hypot(middle()[0] - 500, middle()[1] - 300)).toBeLessThan(25);
    run.move(530, 290); g.frames(1);
    run.release(560, 280, 'left'); g.frames(1);
    expect(t.vars.holder).toBeNull();
    expect(t.vars.speed).toBeGreaterThan(10);
  });

  /** Lets go of a thing, as the hand does when it does not move. */
  const letGoOf = (t: any): void => { t.vars.releasedBy = 'cursor'; };
  const toy = async (name: string, at: [number, number]): Promise<any> => { await run.loadToy(g.ob.io, name); return run.makeToy(name, at); };
  const gone = (...toys: any[]): void => { for (const t of toys) run.beh[t.id].setShouldIBeDeleted(run, t); g.frames(2); };

  test('what is put on a stool stays there, in front of it, and falls when that is pulled away', async () => {
    const stool = await toy('Tall Stool', [500, 440]);
    g.frames(40);
    // (now and then one bounces off)
    let mug: any = null;
    for (let i = 0; i < 12 && mug === null; i++) {
      const next = await toy('Stars Mug', [500, 290 - 4 * i]);
      g.frames(2);
      letGoOf(next);
      g.frames(40);
      if (next.vars.ledge !== null) mug = next; else gone(next);
    }
    expect(mug).not.toBeNull();
    expect(mug.zfix).toBe(stool.id);
    const lay = mug.rect[3];
    expect(Math.abs(lay - stool.rect[1])).toBeLessThan(20);
    const ledges = run.ledges.length;
    stool.vars.grabbable = true;
    run.beh[stool.id].setGrabbing(run, stool, 'cursor');
    run.move(500, 300);
    run.beh[stool.id].runClicksGrabbed(run, stool, null);
    g.frames(40);
    expect(mug.vars.ledge).toBeNull();
    expect(mug.zfix).toBeNull();
    expect(mug.rect[3]).toBeGreaterThan(lay);
    gone(stool, mug);
    expect(run.ledges).toHaveLength(ledges - 2);
  });

  test('a carpet unrolls where it is let go of, and rolls up again when it is clicked on', async () => {
    const carpet = await toy('Blue Carpet', [600, 620]), code = run.beh[carpet.id], width = (): number => carpet.rect[2] - carpet.rect[0];
    g.frames(2);
    const rolled = width();
    code.runClicksDropped(run, carpet, null, null);
    g.frames(60);
    expect(width()).toBeGreaterThan(rolled * 1.3);
    expect(carpet.z).toBeLessThan(0);
    // it floats when the genie wants it, but not while something is on it
    run.move(20, 20); g.frames(1);
    expect(code.doFloatCarpet(run, { ...carpet, rect: [0, 0, 1024, 768] })).toBe(false);
    expect(code.doFloatCarpet(run, { ...carpet, rect: [0, 0, 1, 1] })).toBe(true);
    g.frames(60);
    run.move((carpet.rect[0] + carpet.rect[2]) / 2, (carpet.rect[1] + carpet.rect[3]) / 2); g.frames(1);
    run.press((carpet.rect[0] + carpet.rect[2]) / 2, (carpet.rect[1] + carpet.rect[3]) / 2, 'left'); g.frames(2);
    run.release((carpet.rect[0] + carpet.rect[2]) / 2, (carpet.rect[1] + carpet.rect[3]) / 2, 'left'); g.frames(60);
    expect(width()).toBeLessThan(rolled * 1.2);
    gone(carpet);
  });

  test('a flying disk that is thrown hard comes back from outside, and lands', async () => {
    const disk = await toy('Green Flying Disk', [500, 400]), code = run.beh[disk.id], out = (): boolean => disk.rect[0] >= 1024 || disk.rect[2] <= 0;
    disk.vars.speed = 80; disk.vars.heading = 0;
    run.move(400, 400); g.frames(1); run.move(500, 400);
    code.runClicksDropped(run, disk, null, null);
    let left = 0, was = false;
    for (let f = 0; f < 1500 && !disk.vars.physical; f++) { g.frames(1); const is = out(); if (is && !was) left++; was = is; }
    expect(left).toBeGreaterThan(1);
    expect(disk.vars.physical).toBe(true);
    g.frames(60);
    expect(out()).toBe(false);
    gone(disk);
  });

  test('a picture stays on the wall where it is hung, and falls elsewhere', async () => {
    const frame = await toy('Red Picture Frame', [500, 450]), code = run.beh[frame.id];
    expect(frame.vars.physical).toBe(false);
    code.runClicksDropped(run, frame, null, null);
    expect(frame.vars.physical).toBe(true);
    gone(frame);
  });

  test('OB-254: tidying up puts the other toys into the case first, and the basket if there is room left', async () => {
    const { cleanUp } = await import('@/sim/keeping/clean-up'), shelves = { ...await import('@/sim/keeping/homes'), ...await import('@/sim/keeping/records') };
    const taken = async (fixes: object): Promise<string[]> => {
      const before = run.session.fixes;
      const remove = (t: any): void => shelves.deleteToy(g.ob, run, t);
      run.session.fixes = fixes;
      const shelf = (): any[] => shelves.shelfToys(g.ob.case);
      if (shelf().every((t) => t !== null)) remove(shelf()[5]);
      run.area.filter((q: any) => q?.toy).forEach(remove);
      g.frames(3);
      expect(shelf().filter((t) => t === null)).toHaveLength(1);
      const pair = [await toy('Jingle Ball', [700, 600]), await toy('Wicker Basket', [500, 600])];
      cleanUp(g.ob, false);
      const names = pair.filter((t) => t.vars.in_case).map((t) => t.toy);
      pair.forEach(remove);
      g.frames(3);
      run.session.fixes = before;
      return names;
    };
    expect(await taken({})).toEqual(['Wicker Basket']);
    expect(await taken(APP_FIXES)).toEqual(['Jingle Ball']);
  });
});
