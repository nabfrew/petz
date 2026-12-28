// Mice and cockroaches: they come out, are caught, let go, and are at home in their holes otherwise.
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mouse } from '@/sim/mice/mouse';
import { CURSOR } from '@/sim/mind/sprites';
import { startSession, type TestSession } from '../helpers/session';
import { haveData } from '../helpers/port';

describe.skipIf(!haveData)('mice', () => {
  let g: TestSession, mice: Mouse[], Doing: typeof import('@/sim/mice/mouse-mind').Doing, Outing: typeof import('@/sim/mice/mouse-mind').Outing;
  beforeAll(async () => {
    g = await startSession({ pace: '4.0' });
    g.frames(5);                                                   // (without pets it goes to the Adoption Center)
    mice = g.ob.mice;
    ({ Doing, Outing } = await import('@/sim/mice/mouse-mind'));   // (not before the engine: its modules load each other in circles)
  }, 60_000);
  afterAll(() => { vi.unstubAllGlobals(); });

  const go = (name: string): void => {
    if (g.ob.current.name !== name) g.ob.goToAreaByName(name);
    g.until(() => g.s.area === name);
    g.frames(3);
  };
  const middle = ([l, t, r, b]: readonly number[]): [number, number] => [(l! + r!) / 2, (t! + b!) / 2];
  /** Out of its hole at once: bold, and somewhere in the middle of the floor. */
  const outside = (m: Mouse): void => {
    for (const p of g.ob.allPets()) g.ob.resetPet?.(p);
    m.mind.begin(Doing.peeks);
    Object.assign(m, { fear: 0, outing: 100 });
    if (m.mind.outing !== Outing.explores) m.mind.go(Outing.explores);
    m.moveTo([500, 600]);
    m.mind.target = null;
  };
  beforeEach(() => { go('Family Room'); g.ob.run.move(20, 20); for (const m of mice) m.resetMouse(); g.frames(40); });

  test('there are two mice and three cockroaches, each with a number of its own, at home in a hole', () => {
    expect(mice.map((m) => m.roach)).toEqual([false, false, true, true, true]);
    expect(new Set(mice.map((m) => m.sid)).size).toBe(5);
    for (const m of mice.slice(0, 2)) {
      m.resetMouse();                                             // (it may have gone out again)
      expect(m.state).toBe(Doing.waits);
      expect(m.s.vars.host_toy, m.s.id).toBeTruthy();
      expect(m.s.vars.host_toy!.vars.hosted).toContain(m.s);
      expect(m.lairs).toContain(m.s.vars.host_toy);
      expect(g.ob.run.area).not.toContain(m.s);
    }
  });

  test('one that is caught hangs by its tail from the hand, is frightened, and falls when let go', () => {
    const m = mice[0]!, { run } = g.ob;
    outside(m);
    g.frames(2);
    const [x, y] = middle(m.s.rect);
    run.move(x, y);
    run.press(x, y, 'left');
    g.frames(1);
    expect([m.grabber, m.state]).toEqual([CURSOR, Doing.dangles]);
    run.move(500, 200);
    g.frames(20);
    expect(m.fear).toBeGreaterThan(40);
    const [tailX, tailY] = m.ballAt(15);
    expect(Math.hypot(tailX - 500, tailY - 200)).toBeLessThan(40);
    run.release(500, 200, 'left');
    g.frames(2);
    expect([m.grabber, m.state]).toEqual([null, Doing.falls]);
    g.until(() => m.state !== Doing.falls, 300);
    expect(m.place[1]).toBeGreaterThan(400);
    // and then it runs home
    m.fear = 100;
    g.until(() => m.state === Doing.waits, 2000);
    g.until(() => !!m.s.vars.host_toy, 200);
  });

  test('one takes a crumb of cheese home, and eats it there', () => {
    const m = mice[1]!, { run } = g.ob, cheese = run.makeToy('Cheese', [500, 620]);
    outside(m);
    m.mind.target = cheese;
    g.until(() => { m.fear = Math.min(m.fear, 5); m.outing = 100; m.full = 0; if (!m.held && m.state === Doing.walks) m.mind.target = cheese; return m.held !== null; }, 6000);
    const crumb = m.held!;
    expect(crumb).not.toBe(cheese);
    expect(m.s.vars.hosted ?? m.s.vars.ballzStacked).toContain(crumb);
    g.until(() => m.state === Doing.waits, 3000);
    expect(m.held).toBeNull();
    g.frames(3);
    expect(!!crumb.vars!.delete || !run.beh[crumb.id]).toBe(true);
    if (!cheese.vars.delete) run.beh[cheese.id].setShouldIBeDeleted(run, cheese);
  });

  test('when the room is left all go home, and are in the holes of the next', () => {
    outside(mice[0]!);
    g.frames(2);
    go('Back Yard');
    for (const m of mice.slice(0, 2)) {
      expect(m.mind.outing).toBe(Outing.home);
      expect(g.ob.run.area.includes(m.s) || !!m.s.vars.host_toy).toBe(true);
      expect(g.ob.areas.filter((a: any) => a.run && a.run !== g.ob.run && a.run.area.includes(m.s))).toEqual([]);
    }
    g.until(() => mice.slice(0, 2).every((m) => g.ob.run.sc.sprites.some((s: any) => s.id === m.s.vars.host_toy?.id)), 300);
  });

  test('something a mouse is after that is deleted is forgotten', () => {
    const m = mice[0]!, { run } = g.ob, ball = run.makeToy('Tennis Ball', [500, 600]);
    m.mind.target = ball;
    run.beh[ball.id].setShouldIBeDeleted(run, ball);
    g.frames(3);
    expect(m.mind.target).not.toBe(ball);
  });

  test('cockroaches stay in once bug spray has been used', () => {
    const [, , roach, other] = mice as [Mouse, Mouse, Mouse, Mouse, Mouse];
    go('Kitchen');
    g.ob.shl.installedAt = g.ob.timeNow() - 8 * 86400;
    g.ob.shl.frame = g.ob.tick = 0x41a0;
    const mayComeOut = (m: Mouse): boolean => (m.mind as unknown as { mayComeOut(): boolean }).mayComeOut();
    expect(mayComeOut(roach)).toBe(true);
    roach.poisoned = 1;
    expect([mayComeOut(roach), mayComeOut(other)]).toEqual([false, false]);
    roach.poisoned = 0;
  });
});
