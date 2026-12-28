import { afterEach, expect, test, vi } from 'vitest';
import { draws } from '@/sim/context';
import { startSession } from '../helpers/session';
import { haveData } from '../helpers/port';

afterEach(() => { vi.unstubAllGlobals(); });

// where a module of the faithful version's hands over nothing but its random numbers
test.skipIf(!haveData)('the faithful version\'s random numbers know their session, and with it our streams', async () => {
  const { ob } = await startSession();
  expect(ob.rng.session).toBe(ob);
  expect(Object.keys(ob.rng)).not.toContain('session');
  expect(draws(ob.rng, 'test')).toBe(draws({ session: ob }, 'test'));
}, 120_000);
