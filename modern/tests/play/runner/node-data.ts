// The game's data (public/data, npm run data) read from disk, for running without a browser.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { dataBundle } from './data-bundle';

export interface GameData {
  fetchBuf(path: string): Promise<ArrayBuffer>;
  fetchJson(path: string): Promise<any>;
  /** The same at once, or null when there is no such file. */
  readText(path: string): string | null;
}

export function nodeData(root = process.cwd()): GameData {
  const dir = resolve(root, 'public/data');
  const cache = new Map<string, ArrayBuffer>(), bundle = root === process.cwd() ? dataBundle() : null;
  const read = (address: string): ArrayBuffer => {
    const path = decodeURIComponent(address);                // (as in the browser: src/platform/assets.ts)
    let b = cache.get(path);
    if (!b) {
      if (process.env.PETZ_DATA_PRESENT === '') throw new Error(`${path}: this test needs the game data, and is to be skipped without it (haveData)`);
      const f = bundle?.read(path) ?? readFileSync(join(dir, path));
      cache.set(path, (b = f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer));
    }
    return b;
  };
  return {
    fetchBuf: async (path) => read(path),
    fetchJson: async (path) => JSON.parse(new TextDecoder().decode(read(path))),
    readText: (path) => (cache.has(path) || existsSync(join(dir, path)) ? new TextDecoder('latin1').decode(read(path)) : null),
  };
}
