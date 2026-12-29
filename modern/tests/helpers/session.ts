// The game's own Session (src/engine/session.ts) without a browser: the data comes from public/data,
// what is saved stays in memory, and the sounds only go into a list.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { vi } from 'vitest';
import type { Session, SessionFiles, SessionOptions } from '@/engine/session';
import { dataBundle } from '@play/data-bundle';
import { FileMap, PrefixedStorage } from '@/platform/storage';
import { pause } from './pause';
import { FOR_RELEASE } from './port';

const folders = new Map<string, Set<string>>();
/** Is there a file of exactly this name? (A disk under Windows does not mind capitals, a phone's server does.) */
function spelledRight(file: string): boolean {
  const parts = file.split('/');
  return parts.every((name, i) => {
    if (i === 0) return true;
    const dir = parts.slice(0, i).join('/');
    if (!folders.has(dir)) folders.set(dir, new Set(readdirSync(dir)));
    return folders.get(dir)!.has(name);
  });
}

export interface TestSession {
  s: Session;
  /** What it keeps. */
  files: SessionFiles;
  /** The engine itself, to bring about what takes days. */
  ob: any;
  /** The sound events so far, as the engine logs them: [frame, sprite, what, arguments]. */
  sounds: [number, string | null, string, any[]][];
  /** Files asked for by a name that differs from theirs in capitals. */
  misspelt: string[];
  frames(n: number): void;
  /** Frames until it holds. */
  until(holds: () => boolean, within?: number): void;
}

/**
 * Ends with vi.unstubAllGlobals(). `isDrawn`: for a test that looks at the picture, which else is left out (all else that
 * drawing does is done, and the game is the same: tests/play/scenarios.test.ts). For a release all are drawn.
 */
export async function startSession({ isDrawn = FOR_RELEASE, ...more }: Partial<SessionOptions> & { isDrawn?: boolean } = {}): Promise<TestSession> {
  await pause();
  const misspelt: string[] = [];
  vi.stubGlobal('document', { baseURI: 'http://data.invalid/' });
  vi.stubGlobal('fetch', async (url: string) => {
    const path = decodeURIComponent(new URL(url).pathname), file = `public${path}`, bundle = path.startsWith('/data/') ? dataBundle() : null;
    const bundled = bundle?.read(path.slice(6));                // (found by its exact name)
    if (bundled) return new Response(bundled);
    if (bundle?.isAbsent(path.slice(6)) || !existsSync(file)) return new Response(null, { status: 404 });
    if (!spelledRight(file)) misspelt.push(file);
    return new Response(readFileSync(file));
  });
  const { Session } = await import('@/engine/session');
  const values = new Map<string, string>(), folder = (): FileMap => new FileMap();
  const sounds: TestSession['sounds'] = [], files = more.files ?? { pets: folder(), photos: folder(), pictures: folder(), unreadable: folder(), older: folder() };
  const s = await Session.start({
    registry: new PrefixedStorage({ get length() { return values.size; }, key: (i) => [...values.keys()][i] ?? null, getItem: (k) => values.get(k) ?? null,
      setItem: (k, v) => { values.set(k, v); }, removeItem: (k) => { values.delete(k); } }, ''),
    files,
    sounds: () => ({ handle: (_run, events) => { sounds.push(...events as TestSession['sounds']); } }),
    painter: () => {}, seed: 1, onError: (e) => { throw e; }, ...more,
  }, () => {});
  const { ob } = s as unknown as { ob: any };
  if (!isDrawn) (await import('@play/without-pixels')).withoutPixels(ob.xstage);
  const frames = (n: number): void => { for (let i = 0; i < n; i++) s.frame(); };
  const until = (holds: () => boolean, within = 3000): void => {
    for (let i = 0; !holds(); i++) { if (i === within) throw new Error(`not in ${within} frames: ${holds}`); s.frame(); }
  };
  return { s, files, ob, sounds, misspelt, frames, until };
}
