// A pet that comes out of the carrying case is cut off at the case's door. A mother does so with her kitten in her mouth.
import '@engine/petbrain.js';
import { expect, test } from 'vitest';
import { PetSprite } from '@/sim/body/pet-sprite';
import { StagePicture } from '@/sim/draw/picture';

const W = 60, H = 40, BEHIND = 7, PET = 99;

test.each([false, true])('a pet in the door shows only in the opening (something in its mouth: %s)', (holds) => {
  const shown = new Uint8Array(W * H).fill(BEHIND), picture = new StagePicture(W, H), rect = [10, 5, 50, 35], clipRect = [20, 15, 30, 25];
  picture.load(shown);
  const pet = { s: { rect }, brain: { clipOn: 1, clipTop: -32000, clipBottom: 0, clipRect } };
  const clip = (PetSprite.prototype as unknown as { clipOf(this: unknown, p: StagePicture): { fn(): void } }).clipOf.call(pet, picture);
  for (let y = 5; y < 35; y++) picture.row(y, 10, 50, PET);
  if (holds) { const { img } = picture.canvas(); img.fill(PET, 20 * W + 5, 20 * W + 35); }          // (reaches out of the pet to the left)
  clip.fn();
  picture.store(shown);
  const pixels = [...shown].flatMap((c, i) => (c === PET ? [[i % W, Math.floor(i / W)] as const] : []));
  const beside = pixels.filter(([x, y]) => holds && y === 20 && x >= 5 && x < 10);                  // (the clip is the pet's, not that of what it holds)
  expect(beside).toHaveLength(holds ? 5 : 0);
  expect(pixels).toHaveLength(10 * 10 + beside.length);
  expect(pixels.every(([x, y]) => beside.some((p) => p[0] === x && p[1] === y) || (x >= 20 && x < 30 && y >= 15 && y < 25))).toBe(true);
});
