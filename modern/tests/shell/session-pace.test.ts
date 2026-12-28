// The game's own Session in the 4.2 mode: the engine's clock goes by the frame length the page
// steps it with, and what 4.2 broke works.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

describe.skipIf(!haveData)('a session at the pace of 4.2', () => {
  test('counts 50 ms a frame, and Ctrl+G and Ctrl+O find their places', async () => {
    const { s, ob } = await startSession({ pace: '4.2' }), start = ob.timeNow();
    expect([s.pace, s.frameMs]).toEqual(['4.2', 50]);
    expect(ob.tick).toBe(0);
    while (ob.tick < 60) s.frame();
    expect(ob.timeNow() - start).toBe(3);
    for (const [key, area] of [['g', 'Gypsy Circus'], ['o', 'South Seas Island']] as const) {
      expect(s.accelerator(key)).toBe(true);
      for (let i = 0; i < 3; i++) s.frame();
      expect(s.area).toBe(area);
    }
  });

  test('the two notes in picture frames are the English ones', () => {
    // (looked at: "Picture No Longer Available", "Right Click to Select Image")
    const md5 = (n: number): string => createHash('md5').update(readFileSync(`public/data/Petz_4/BITMAP/${n}.bmp`)).digest('hex');
    expect([md5(513), md5(514)]).toEqual(['e83cdb6e8f896ce135f97c539c1695b9', '6e416cc61c248421595b97577c2b1a3e']);
  });
});
