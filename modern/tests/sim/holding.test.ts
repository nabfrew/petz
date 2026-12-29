// What a pet holds, drawn with it: the faithful version's own hold.js draws the same into a copy of the whole window.
import '@engine/petbrain.js';
import { expect, test } from 'vitest';
import { Rng } from '@/core/random';
import { StagePicture } from '@/sim/draw/picture';
import type { StackMode } from '@/sim/draw/scene';
import { drawBeside, giveTo, hostSpriteOf, mouthOf, putInScene, takeAway } from '@/sim/toys/holding';
import { onBodyOf } from '@/sim/stage/on-body';
import { setStageSize } from '@/sim/stage/size';
import { FOR_RELEASE } from '../helpers/port';

const W = 90, H = 70;

/** A strip of one frame a colour each, with holes. */
const strip = (r: Rng, w: number, h: number) => {
  const px = Uint8Array.from({ length: w * h }, () => (r.int(4) ? r.int(200) : 0xfd));
  return { bounds: () => [0, 0, w, h], pixels: () => ({ w, h, px }), commentIndex: () => 0, draw(to: { W: number; H: number; img: Uint8Array }, _: number, left: number, top: number) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[y * w + x] !== 0xfd && left + x >= 0 && left + x < to.W && top + y >= 0 && top + y < to.H) to.img[(top + y) * to.W + left + x] = px[y * w + x]!;
  } };
};

test.skipIf(!FOR_RELEASE)('draws what the faithful version draws, straight into the picture', async () => {
  await import('@port/petbrain.js');
  const port = await import('@port/hold.js') as any, scene = await import('@port/scene.js') as any, r = new Rng(4);
  const { StagePort } = await import('@port/render.js') as any;
  setStageSize(W, H); scene.setStageSize(W, H);
  try {
    let changed = 0;
    for (let i = 0; i < 400; i++) {
      const at = (): number[] => { const x = r.int(100) - 15, y = r.int(80) - 15; return [x, y, x + r.int(40), y + r.int(30)]; };
      const parts = [strip(r, 30, 20), strip(r, 12, 25)], rect = at(), places = [at(), at()], own = r.int(2) === 0, rim = r.int(2) === 0;
      const curve = ['curve', at(), at(), 77], items = [...parts.map((p, n) => [p, 0, places[n]![0], places[n]![1], n ? own : false]), ...(r.int(4) ? [] : [curve])];
      const body = r.int(5) === 0;
      const thing: any = { id: 'toy:1', rect, strip: parts[0], frame: 0, vars: {}, toyDraw: () => items, ...(body && { petDraw: (to: any) => { to.img.fill(9, 300, 400); } }) };
      const run: any = { st: {}, beh: { 'toy:1': rim ? { drawFrontItems: () => [[parts[1], 0, places[1]![0], places[1]![1]]] } : {} } };
      const pet: any = { vars: { ballzStacked: [null, thing] } }, mode = r.int(3) as StackMode, before = Uint8Array.from({ length: W * H }, () => r.int(250));
      const wanted = before.slice(), theirs = new StagePort(W, H, [W, H]);
      theirs.load(wanted); port.stackedHook(run, pet, 3).draw(theirs, thing, mode); theirs.store(wanted);
      const got = before.slice(), picture = new StagePicture(W, H);
      picture.load(got); onBodyOf(run, pet, 3)!.draw(picture.canvas(), thing, mode);
      expect(Buffer.compare(got, wanted), `${i}`).toBe(0);
      if (Buffer.compare(got, before)) changed++;
    }
    expect(changed).toBeGreaterThan(200);
  } finally { setStageSize(); scene.setStageSize(); }
});

test('nothing lies on a pet without its being told so', () => {
  expect(onBodyOf({} as never, { id: 'p', rect: [0, 0, 1, 1] }, 3)).toBeNull();
  expect(onBodyOf({} as never, { id: 'p', rect: [0, 0, 1, 1], vars: { ballzStacked: [null, null] } as never }, 3)).toBeNull();
});

test('a thing goes from the scene to a pet, to another and back, and is always in one place', () => {
  const told: string[] = [], code = { addInHostExtra: () => { told.push('put'); }, remInHostExtra: () => { told.push('taken'); } };
  const ball: any = { id: 'ball', toy: 'Ball', rect: [0, 0, 9, 9], vars: {} }, rex: any = { id: 'rex', pet: {}, rect: [0, 0, 9, 9] }, tom: any = { id: 'tom', pet: {}, rect: [0, 0, 9, 9] };
  const run: any = { area: [rex, ball, tom], crib: [], beh: { ball: code }, numberSprites() {}, areaRemove(s: unknown) { this.area = this.area.filter((q: unknown) => q !== s); } };
  giveTo(run, ball, rex);
  expect([run.area.includes(ball), mouthOf(rex), hostSpriteOf(run, ball)]).toEqual([false, [ball], rex]);
  giveTo(run, ball, tom);
  expect([mouthOf(rex), mouthOf(tom), hostSpriteOf(run, ball)]).toEqual([[null], [ball], tom]);
  putInScene(run, ball);
  expect([mouthOf(tom), run.area.at(-1), hostSpriteOf(run, ball)]).toEqual([[null], ball, null]);
  takeAway(run, ball);
  expect(run.area).toEqual([rex, tom]);
  expect(told).toEqual(['taken', 'put', 'taken', 'put', 'taken', 'put', 'taken']);
  drawBeside(ball, rex, 3);
  expect([ball.zfix, ball.zmode, ball.vars.zNeighbour]).toEqual(['rex', 3, rex]);
  drawBeside(ball, null, -1);
  expect([ball.zfix, ball.zmode]).toEqual([null, null]);
});
