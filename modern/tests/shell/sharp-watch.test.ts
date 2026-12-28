// When sharp Petz switch themselves off (src/shell/sharp-watch.ts).
import { describe, expect, test } from 'vitest';
import { SharpWatch } from '@/shell/sharp-watch';

const FRAME = 50;
/** Plays for so many milliseconds -> when it had enough, or null. */
function play(w: SharpWatch, ms: number, work: number, sharp: number, frames = 1): number | null {
  for (let t = 0; t < ms;) { t += Math.max(work, frames * FRAME); if (w.note(frames, work, sharp)) return t; }
  return null;
}

describe('sharp Petz', () => {
  test('are too much when for 15 seconds frames take longer than they last', () => {
    const at = play(new SharpWatch(FRAME), 60_000, 82, 60)!;
    expect(at).toBeGreaterThanOrEqual(15_000);
    expect(at).toBeLessThan(15_500);
  });
  test('stay while the machine keeps up, also when it plays several frames in one go', () => {
    expect(play(new SharpWatch(FRAME), 60_000, 45, 40)).toBeNull();
    expect(play(new SharpWatch(FRAME), 60_000, 90, 80, 2)).toBeNull();
    expect(play(new SharpWatch(FRAME), 60_000, 110, 80, 2)).not.toBeNull();
  });
  test('stay when it is something else that takes the time', () => {
    expect(play(new SharpWatch(FRAME), 60_000, 120, 40)).toBeNull();
  });
  test('stay when it was only for a while, or one frame took very long', () => {
    const w = new SharpWatch(FRAME);
    for (let i = 0; i < 10; i++) {
      expect(play(w, 9_000, 90, 70)).toBeNull();
      expect(play(w, 10_000, 20, 15)).toBeNull();
    }
    for (let i = 0; i < 20; i++) {
      expect(w.note(1, 8000, 7000)).toBe(false);
      expect(play(w, 5_000, 20, 15)).toBeNull();
    }
  });
  test('a pause or a trip starts the count again', () => {
    const w = new SharpWatch(FRAME);
    for (let i = 0; i < 5; i++) { expect(play(w, 14_000, 90, 70)).toBeNull(); w.reset(); }
    expect(play(w, 16_000, 90, 70)).not.toBeNull();
  });
});
