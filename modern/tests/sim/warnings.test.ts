// Two warnings of the original's, in the game's own session.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { APP_FIXES, PORT_RULES, type Fixes } from '@/core/fixes';
import { bmp } from '@play/made-up-scenes';
import { adoptTwo } from '../helpers/adopting';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

describe.skipIf(!haveData)('warnings', () => {
  test('two mothers whose babies are with them may make the game slow: each time a second one comes out, until the player wants no more of it', async () => {
    const t = await startSession({ fixes: APP_FIXES }), { s, ob } = t, [mimi, molly] = await adoptTwo(t, ['Calico', 'Siamese'], ['Mimi', 'Molly']);
    const { comesOut } = await import('@/sim/mind/coming-out');
    const said = async (answer: boolean): Promise<string[]> => {
      const texts: string[] = [];
      for (let i = 0; i < 3; i++) {
        while (s.ui) { const ui = await s.ui; if (ui.kind === 'message') { expect(ui.shutoff).toBe(true); texts.push(`${ui.title}: ${ui.text}`); } s.answer(s.messageAnswer(true, answer)); }
        s.frame();
      }
      return texts;
    };
    /** The one comes out of the door while the other is there. */
    const out = (babies: [number, number]): void => { [mimi.babyId, molly.babyId] = babies; comesOut(molly, true, false); [mimi.babyId, molly.babyId] = [-1, -1]; };
    expect(await said(false)).toEqual([]);
    out([-1, 901]);
    expect(await said(false)).toEqual([]);
    out([900, -1]);
    expect(await said(false)).toEqual([]);
    const WARNING = expect.stringMatching(/^Program Performance Warning: Possible Poor Program Performance:.*Playing with two Mothers with dependent children/s);
    for (const isEnough of [false, false, true]) { out([900, 901]); expect(await said(isEnough)).toEqual([WARNING]); }
    out([900, 901]);
    expect(await said(false)).toEqual([]);
    expect(ob.dlg.warnsPerformance).toBe(0);
  }, 120_000);

  test('CH-40: a picture that is larger than its frame is made to fit, and the game says so', async () => {
    const choose = async (fixes: Fixes): Promise<unknown[]> => {
      const t = await startSession({ fixes }), { s, ob } = t, asked: unknown[] = [];
      t.frames(5);
      await ob.run.loadToy(ob.io, 'Red Picture Frame');
      const frame = ob.run.makeToy('Red Picture Frame', [500, 400]), { inFrame } = await import('@/sim/toys/pictures');
      // white on the outside, so that one sees where it ends
      const ringed = (w: number, h: number): Uint8Array => bmp(w, h, (x, y) => (x === 0 || y === 0 || x === w - 1 || y === h - 1 ? 1 : 2));
      for (const [name, file] of [['fits.bmp', ringed(100, 70)], ['small.bmp', ringed(40, 30)], ['wide.bmp', ringed(400, 70)], ['high.bmp', ringed(50, 71)], ['none.bmp', Uint8Array.of(1)]] as const) {
        ob.pushRequest(12, frame);
        s.frame();
        const said: string[] = [];
        expect((await s.ui)!.kind).toBe('picture');
        s.answer(s.addPicture(name, file));
        while (s.ui) { const ui = await s.ui; if (ui.kind === 'message') { expect(ui.shutoff).toBe(false); said.push(`${ui.title}: ${ui.text}`); } s.answer(s.messageAnswer(true, false)); }
        const { img, w } = inFrame(frame.vars.pict, 100, 70), { pict } = frame.vars, inside = [...img.keys()].filter((i) => img[i] === pict.img[pict.w + 1]).map((i) => [i % w, Math.floor(i / w)] as const);
        const size = [0, 1].map((k) => Math.max(...inside.map((p) => p[k]!)) - Math.min(...inside.map((p) => p[k]!)) + 1);
        asked.push([frame.vars.pictName, size, said]);
        t.frames(4);                                          // (some are left out after a dialog)
      }
      return asked;
    };
    const FITS = (name: string): unknown => expect.stringMatching(new RegExp(`^Petz 4 Warning: The BMP file ${name} is not 100 pixels x 70 pixels\\. +It will be scaled to fit in the picture frame$`)), BAD = expect.stringMatching(/^Error loading BMP: Sorry:.*none\.bmp because it is not a valid BMP/s);
    const seen = await choose(APP_FIXES) as [string, number[], string[]][];
    expect(seen.map(([name, , said]) => [name, said])).toEqual([['fits.bmp', []], ['small.bmp', []], ['wide.bmp', [FITS('wide\\.bmp')]], ['high.bmp', [FITS('high\\.bmp')]], ['high.bmp', [BAD]]]);
    // whole, within the edge of six, and of its own shape; the small one as it is
    const [, small, wide, high] = seen.map(([, size]) => size);
    expect(small).toEqual([38, 28]);
    expect(wide![0]).toBeGreaterThan(84); expect(wide![0]).toBeLessThanOrEqual(88); expect(wide![1]).toBeLessThanOrEqual(15);
    expect(high![1]).toBeGreaterThan(54); expect(high![1]).toBeLessThanOrEqual(58); expect(high![0]).toBeLessThanOrEqual(41);
    const port = await choose(PORT_RULES) as typeof seen;
    expect(port.map(([name, size]) => [name, size])).toEqual(seen.map(([name, size]) => [name, size]));
    expect(port.map(([, , said]) => said)).toEqual([[], [], [], [], [BAD]]);
  }, 180_000);
});
