// The player's hand, its pictures, the names on the heart and the player's own pictures, next to the faithful version's.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { nodeData } from '@play/node-data';
import { CursorShape } from '@/sim/scene/cursor-shape';
import { namesThatFit } from '@/sim/scene/heart';
import { inFrame, loadOurPicture, readPicture, tinyPicture } from '@/sim/toys/pictures';
import { pointerPixels } from '@/shell/pointer-pictures';
import { haveData } from '../helpers/port';
import { Dice } from '../helpers/mind';

const bmp = (w: number, h: number, dice: { int(n: number): number }): Uint8Array => {
  const row = (w + 3) & ~3, file = new Uint8Array(54 + 1024 + row * h), v = new DataView(file.buffer);
  file.set([0x42, 0x4d]);
  v.setUint32(10, 1078, true); v.setUint32(14, 40, true); v.setInt32(18, w, true); v.setInt32(22, h, true); v.setUint16(26, 1, true); v.setUint16(28, 8, true);
  for (let i = 54; i < file.length; i++) file[i] = dice.int(256);
  return file;
};

describe.skipIf(!haveData)('as in the faithful version', () => {
  let Port: any, Hand: any, Images: any, Hart: any;
  const io = nodeData();
  beforeAll(async () => {
    await import('@port/petbrain.js' as string);
    [Hand, Port, Images, Hart] = await Promise.all([import('@port/cursorsprite.js' as string), import('@port/sprite_pict.js' as string), import('@port/cursorimage.js' as string), import('@port/hart.js' as string)]);
    await Promise.all([Port.preloadPicture(io), loadOurPicture(io as never)]);
  }, 60_000);

  test('the hand goes from posture to posture, and makes its gestures', () => {
    const dice = new Dice(7), ours = new CursorShape(null), its = new Hand.XCursor(null);
    its.jumpCutToCursor(0); ours.jumpCutToCursor(0);
    for (let i = 0; i < 20_000; i++) {
      const what = dice.int(40), n = dice.int(8), film = dice.int(23);
      if (what === 0) { ours.jumpCutToCursor(n); its.jumpCutToCursor(n, false); }
      else if (what === 1) { ours.pushTransitionToNeutral(n); its.pushTransitionToNeutral(n); }
      else if (what === 2) { ours.pushStoredAction(film); its.pushStoredAction(film, 1); }
      else if (what === 3 && n === 0) { ours.forget(); its.resetStack(0); }
      ours.update(); its.update();
      expect([ours.shape, ours.isCursorStackEmpty()], `step ${i}`).toEqual([its.f120, its.isCursorStackEmpty()]);
    }
  });

  test('its pictures', async () => {
    const file = await io.fetchJson('cursors.json');
    for (const [name, pointer] of Object.entries<any>(file)) expect(Buffer.from(pointerPixels(pointer)).equals(Buffer.from(Images.decodeCursor(pointer))), name).toBe(true);
  });

  test('what of two names has room on the heart', () => {
    const bytes = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
    for (let a = 0; a < 32; a++) for (let b = 0; b < 32; b++) {
      const names = ['Abcdefghijklmnopqrstuvwxyz123456'.slice(0, a), 'ZYXWVUTSRQPONMLKJIHGFEDCBA654321'.slice(0, b)] as const;
      expect(namesThatFit(...names)).toEqual(Hart.startNames(bytes(names[0]), bytes(names[1])).map((n: number[]) => String.fromCharCode(...n)));
    }
  });

  test("the player's pictures, in every size of a frame", () => {
    const dice = new Dice(3), same = (a: any, b: any): boolean => a.w === b.w && a.h === b.h && Buffer.from(a.img).equals(Buffer.from(b.img));
    for (let i = 0; i < 60; i++) {
      const file = bmp(1 + dice.int(i % 3 ? 90 : 400), 1 + dice.int(i % 3 ? 90 : 400), dice), w = 20 + dice.int(120), h = 20 + dice.int(120);
      const ours = readPicture(file) as any, its = Port.parsePicture(file);
      expect(same(ours, its)).toBe(true);
      expect(same(inFrame(ours, w, h), Port.drawPictureTo(its, w, h)), `${ours.w} x ${ours.h} in ${w} x ${h}`).toBe(true);
      const [tiny, , ...at] = tinyPicture({ vars: { pict: ours } } as never, [100, 200, 181, 263]), [away, , ...there] = Port.awayItem([100, 200, 181, 263], its);
      expect([same(tiny, away.c), at]).toEqual([true, there]);
    }
    expect(same(inFrame(null, 61, 47), Port.drawPictureTo(Port.defaultPicture(), 61, 47))).toBe(true);
  });

  test('files that are none', () => {
    const dice = new Dice(1), good = bmp(9, 9, dice), bad: (Uint8Array | null)[] = [null, new Uint8Array(3), good.slice(0, 40), good.slice(0, 700), readFileSync('package.json')];
    for (const [at, value] of [[28, 24], [30, 1], [0, 1], [26, 2]] as const) { const file = good.slice(); file[at] = value; bad.push(file); }
    for (const file of bad) { const ours = readPicture(file), its = Port.parsePicture(file); expect(typeof ours === 'number' ? ours : [...ours.img]).toEqual(typeof its === 'number' ? its : [...its.img]); }
  });
});
