// The game runs at its own speed on any screen, and never races after a pause.
import { describe, expect, it } from 'vitest';
import { GAME_PACE, PACES, frameMs } from '@/core/pace';
import { FrameClock } from '@/shell/frame-clock';

const run = (c: FrameClock, from: number, to: number, every: number): number => {
  let n = 0;
  for (let t = from; t <= to; t += every) n += c.steps(t);
  return n;
};

describe('FrameClock', () => {
  it.each([1000 / 60, 1000 / 144, 1000 / 30, 1000 / 24])('runs 2000 frames a minute, 1200 in 4.2, on a screen that refreshes every %f ms', (every) => {
    const [a, b] = PACES.map((p) => run(new FrameClock(frameMs(p)), 0, 60_000, every));
    expect(Math.abs(a! - 2000)).toBeLessThanOrEqual(3);
    expect(Math.abs(b! - 1200)).toBeLessThanOrEqual(3);
  });

  it('knows no other paces', () => {
    expect(frameMs()).toBe(30);                 // the faithful version's, for the headless runs
    expect(frameMs(GAME_PACE)).toBe(50);        // the game's own
    expect(() => frameMs('4.1' as never)).toThrow(/4\.1/);
  });

  it('starts with nothing owed, whatever the time is', () => {
    expect(new FrameClock(30).steps(987_654)).toBe(0);
  });

  it('forgets a long stall', () => {
    const c = new FrameClock(30);
    c.steps(0);
    expect(c.steps(60_000)).toBeLessThanOrEqual(3);
    expect(c.steps(60_010)).toBe(0);
  });

  it('makes up for a short stutter', () => {
    const c = new FrameClock(30);
    c.steps(0);
    expect(c.steps(65)).toBe(2);
    expect(c.steps(90)).toBe(1);
  });

  it('stands still while anything holds it, and does not catch up after', () => {
    const c = new FrameClock(30);
    c.steps(0);
    c.hold('paused');
    c.hold('hidden');
    expect(c.steps(1000)).toBe(0);
    c.release('hidden');
    expect(c.isHeld()).toBe(true);
    expect(c.steps(2000)).toBe(0);
    c.release('paused');
    expect(c.steps(3_600_000)).toBe(0);
    expect(c.steps(3_600_030)).toBe(1);
  });

  it('is not upset by a clock that goes back', () => {
    const c = new FrameClock(30);
    c.steps(1000);
    expect(c.steps(500)).toBe(0);
    expect(c.steps(531)).toBe(1);
  });

  it('shows every frame when the machine is too slow for the game, instead of every third', () => {
    let now = 0, steps = 0;
    const c = new FrameClock(50), play = (cost: number): number => c.run(now, () => { steps++; now += cost; }, () => now);
    play(0);
    now += 160;
    expect(play(70)).toBe(1);
    now += 160;
    expect(play(10)).toBe(3);                   // (a short stutter is still made up for)
    expect(steps).toBe(4);
  });
});
