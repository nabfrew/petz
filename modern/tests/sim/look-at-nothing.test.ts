// The brain's null as a sprite to look at. The original has an "empty" sprite for it, which is a place like any other:
// the upper left corner. A pet told to look at it turns its head there; told not to look at anything, it looks forward.
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { PORT_RULES } from '@/core/fixes';
import { Rng } from '@/core/random';
import { newContext } from '@/sim/context';
import type { BallzBody } from '@/sim/body/ballz-body';
import { Env } from '@/sim/body/env';
import { Frames } from '@/sim/body/frames';
import { ScriptPlayer } from '@/sim/body/script-player';
import { PetFudge } from '@/sim/pet/petfudge';
afterAll(() => { vi.unstubAllGlobals(); });

function pet() {
  const xb = { nb: 4, movements: {}, L: { numBallz: 4, defaultGlueBall: 0, keyBalls: {}, defaultScales: [100, 100], headRotationLimits: [-80, 80], headTiltLimits: [-70, 70] } } as unknown as BallzBody;
  const vm = new ScriptPlayer(new Frames(xb, () => { throw new Error('nothing is loaded'); }), new Env({ session: newContext(60, PORT_RULES, new Rng(1)), rand: () => 0 }));
  vm.initScriptSprite();
  return { vm, fudge: new PetFudge({ vm, xb, s: { rect: [300, 300, 400, 400] }, run: {}, brain: null }, 'Catz/Siamese') };
}

test('to look at the empty sprite is to look at the upper left corner', () => {
  const { vm, fudge } = pet();
  fudge.brainEvent(['setHeadTracking', 1, null, 0, 2500, 0]);
  expect(vm.tracked).not.toBeNull();
  expect(fudge.pointOf(vm.tracked!)).toEqual([0, 0]);
});

test('looking at nothing ends it', () => {
  const { vm, fudge } = pet();
  fudge.brainEvent(['setHeadTracking', 1, 'cursor', 0, 2500, 0]);
  expect(vm.tracked).toBe('cursor');
  fudge.brainEvent(['setHeadTracking', 0, null, 0, 2500, 0]);
  expect(vm.tracked).toBeNull();
});
