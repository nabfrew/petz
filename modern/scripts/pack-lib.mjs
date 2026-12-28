// Which copy of the game data and which version of the game the packs in public/packs were made from.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const dataDir = join(root, 'public', 'data');
export const packDir = join(root, 'public', 'packs');

/** Every data file: its path, '/' between folders. */
export const dataFiles = () => readdirSync(dataDir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name).slice(dataDir.length + 1).replaceAll('\\', '/')).sort();

/** Changes when a data file, the engine or the packing changes. By sizes and dates: fast. */
export function madeFrom() {
  const h = createHash('sha256');
  for (const f of dataFiles()) { const s = statSync(join(dataDir, f)); h.update(`${f} ${s.size} ${Math.round(s.mtimeMs)}\n`); }
  for (const f of ['scripts/pack-data.mjs', 'src/bake/start-files.ts', 'src/bake/looks.ts', 'src/engine/session.ts', 'src/engine/kits.ts', 'src/platform/packs.ts']) {
    const p = join(root, f);
    h.update(existsSync(p) ? readFileSync(p) : f);
  }
  return h.digest('hex').slice(0, 16);
}

/** The packs are there and up to date. */
export function packsAreFresh() {
  try { return JSON.parse(readFileSync(join(packDir, 'packs.json'), 'utf8')).from === madeFrom(); } catch { return false; }
}
