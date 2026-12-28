// What is in the case when the game ends is in it when it starts again, each thing in what it was in.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FileMap, PrefixedStorage } from '@/platform/storage';
import { haveData } from '../helpers/port';
import { startSession } from '../helpers/session';

afterEach(() => { vi.unstubAllGlobals(); });

describe.skipIf(!haveData)('toys after a restart', () => {
  test('the case holds the same, and the Paint Can its brush', async () => {
    const values = new Map<string, string>(), files = { pets: new FileMap(), photos: new FileMap(), pictures: new FileMap(), unreadable: new FileMap(), older: new FileMap() };
    const registry = (): PrefixedStorage => new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null,
      getItem: (k) => values.get(k) ?? null, setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, '');
    const play = async (): Promise<string[]> => {
      const { s, ob, frames } = await startSession({ registry: registry(), files });
      frames(5);
      const name = (t: any): string => `${t.vars.name || t.toy} ${t.sid ?? ''}`;
      const held = ob.case.s.vars.hosted.map((t: any) => (t ? `${name(t)}: ${(t.vars.hosted ?? []).filter(Boolean).map(name).join(', ')}` : ''));
      s.quit();
      return held;
    };
    const first = await play();
    expect(first).toContain('Paint Can 100: Paint Brush 101');
    expect(await play()).toEqual(first);
    expect(await play()).toEqual(first);
  }, 200_000);
});
