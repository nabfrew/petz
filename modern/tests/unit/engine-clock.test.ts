// The engine's clock is rewritten as its modules are loaded; when the faithful version changes, that must fail
// loudly, never leave a session on half of a mode.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CLOCKS, checkEngine, withSessionClock } from '../support/port-clock.mjs';

const petmath = 'export const timeGetTime = (run) => (run.session?.uptime ?? 0) + run.tick * 30;\n';

describe('the engine\'s clock', () => {
  test('goes by the session\'s frame length, or 30 ms without a session', () => {
    const time = (run: unknown): number => new Function('run', `${withSessionClock('petmath.js', petmath).replace('export', '')}; return timeGetTime(run);`)(run);
    expect(time({ tick: 100, session: { uptime: 17, frameMs: 50 } })).toBe(5017);
    expect(time({ tick: 100, session: { uptime: 17 } })).toBe(3017);
    expect(time({ tick: 100 })).toBe(3000);
  });

  test('an expression that is missing or there twice is an error that names the file', () => {
    expect(() => withSessionClock('petmath.js', petmath.replace('* 30', '* FRAME'))).toThrow(/petmath\.js.*0 times, not 1/);
    expect(() => withSessionClock('petmath.js', petmath + petmath)).toThrow(/petmath\.js.*2 times, not 1/);
  });

  test('so is a clock in a place nobody has listed; counts of frames are left alone', () => {
    for (const s of ['run.tick * 30', '30 * this.ses.tick', 'this.f3E20 * 30 / 17', 'run.tick * 0.03', 'ob.shl.f360 / 33.3']) {
      expect(() => withSessionClock('toybeh/New_Toy.js', `const t = ${s};`), s).toThrow(/toybeh\/New_Toy\.js/);
    }
    const counts = 'if (run.tick % 14 === 0) v.next = run.tick + 14 * 30; // run.tick\n// run.tick * 30\nv.speed = x * 0.03 * 30.0;';
    expect(withSessionClock('toybeh/New_Toy.js', counts)).toBe(counts);
  });

  test('the faithful version has every expression where the list says, and no line moves', () => {
    checkEngine('../faithful');
    for (const f of Object.keys(CLOCKS)) {
      const was = readFileSync(`../faithful/${f}`, 'utf8'), is = withSessionClock(f, was);
      expect(is).toContain('frameMs ?? 30');
      expect(is.split('\n')).toHaveLength(was.split('\n').length);
    }
  });
});
