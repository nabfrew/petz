// The game's own Session (src/engine/session.ts) without a browser: the data comes from public/data,
// what is saved stays in memory, and the sounds only go into a list.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { vi } from 'vitest';
import type { Session, SessionFiles, SessionOptions } from '@/engine/session';
import { FileMap, PrefixedStorage } from '@/platform/storage';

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

/** Ends with vi.unstubAllGlobals(). */
export async function startSession(more: Partial<SessionOptions> = {}): Promise<TestSession> {
  const misspelt: string[] = [];
  vi.stubGlobal('document', { baseURI: 'http://data.invalid/' });
  vi.stubGlobal('fetch', async (url: string) => {
    const file = `public${decodeURIComponent(new URL(url).pathname)}`;
    if (!existsSync(file)) return new Response(null, { status: 404 });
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
  const frames = (n: number): void => { for (let i = 0; i < n; i++) s.frame(); };
  const until = (holds: () => boolean, within = 3000): void => {
    for (let i = 0; !holds(); i++) { if (i === within) throw new Error(`not in ${within} frames: ${holds}`); s.frame(); }
  };
  return { s, files, ob: (s as unknown as { ob: any }).ob, sounds, misspelt, frames, until };
}
