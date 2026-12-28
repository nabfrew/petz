// The bake codec: our build-time MsvcRand must equal the faithful version's (web/petmath.js) exactly, since it
// resolves the data the original derived from seeds. This exactness stops at the bake: the game
// itself uses src/core/random.ts and its tests pin behaviour, not draws.
import { describe, expect, test } from 'vitest';
import { MsvcRand } from '@/bake/msvc-rand';
import { fresh } from '../helpers/port';

describe('bake codec: MsvcRand equals the faithful version\'s', () => {
  test.each([1, 0, 42, 0x7fffffff, 0xffffffff])('seed %i: 10 000 draws', async (seed) => {
    const { MsvcRand: PortRand } = await fresh(() => import('@port/petmath.js'));
    const port = new PortRand(seed);
    const ours = new MsvcRand(seed);
    for (let i = 0; i < 10_000; i++) expect(ours.rand()).toBe(port.rand());
    expect(ours.draws).toBe(10_000);
  });

  test('srand reseeds like the faithful version', async () => {
    const { MsvcRand: PortRand } = await fresh(() => import('@port/petmath.js'));
    const port = new PortRand(7);
    const ours = new MsvcRand(7);
    port.rand(); ours.rand();
    port.srand(1234); ours.srand(1234);
    for (let i = 0; i < 100; i++) expect(ours.rand()).toBe(port.rand());
  });

  test('crand is the faithful version\'s (rand() >> 2) % n', async () => {
    const { crand } = await fresh(() => import('@port/petbrain.js'));
    const { MsvcRand: PortRand } = await fresh(() => import('@port/petmath.js'));
    const port = new PortRand(99);
    const ours = new MsvcRand(99);
    for (let i = 0; i < 1000; i++) expect(ours.crand(100)).toBe(crand(port, 100));
  });
});
