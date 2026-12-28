// Copies the extracted game data (../data) into public/data/, which Vite serves and builds in. Files that are there already
// are left alone, with what the other scripts add to them. Runs by itself before `npm run dev` and `npm run build`.
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../../data', import.meta.url));
const out = fileURLToPath(new URL('../public/data', import.meta.url));
const manifest = (dir) => { try { return readFileSync(`${dir}/manifest.json`, 'utf8'); } catch { return null; } };

if (!existsSync(`${src}/manifest.json`)) {
  console.error('No game data yet: run extract/extract.py on your own copy of the game first (see README.md).');
  process.exit(1);
}
if (manifest(src) !== manifest(out)) {
  rmSync(out, { recursive: true, force: true });
  rmSync(fileURLToPath(new URL('../public/packs', import.meta.url)), { recursive: true, force: true });
  cpSync(src, out, { recursive: true });
}
