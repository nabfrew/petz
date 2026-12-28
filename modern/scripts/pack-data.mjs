// Packs the files every start of the game asks for (about 4150, 104 MB) into a few compressed
// files in public/packs, which src/platform/assets.ts reads instead. The list of files is not
// written down anywhere: a session is started here, without a browser, and what it asks for is
// packed in that order (src/bake/start-files.ts). Files with the same contents are packed once.
//
//   node scripts/pack-data.mjs [--force]     does nothing when the packs are up to date
//
// The packs hold copyrighted game data: gitignored, like public/data.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { createServer } from 'vite';
import { bakeLooks, looksFile } from './bake-looks.mjs';
import { dataDir, dataFiles, madeFrom, packDir, packsAreFresh, root } from './pack-lib.mjs';

/** Bytes in a pack before compression. The first is small: the loading screen waits for it. */
const FIRST = 400_000, REST = 12_000_000;

if (!existsSync(join(dataDir, 'manifest.json'))) { console.error('pack-data: no public/data (npm run data)'); process.exit(1); }
if (!existsSync(looksFile) || !packsAreFresh()) await bakeLooks();
if (!process.argv.includes('--force') && packsAreFresh()) { console.log('pack-data: public/packs is up to date'); process.exit(0); }

const t0 = Date.now(), from = madeFrom();
const read = (path) => { try { return new Uint8Array(readFileSync(join(dataDir, path))); } catch { return null; } };
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

const vite = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', appType: 'custom', publicDir: false,
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
let start;
try { start = await (await vite.ssrLoadModule('/src/bake/start-files.ts')).startFiles(read); }
finally { await vite.close(); }
// (Windows finds a file whatever its capitals: only names the data really has count)
const all = dataFiles(), names = new Set(all);
const strays = start.files.filter((f) => !names.has(f));
if (strays.length) console.warn(`pack-data: left out, spelt differently in the data: ${strays.join(', ')}`);

const table = { files: {}, absent: start.absent }, contents = [[]], places = new Map();
let size = 0;
for (const f of start.files) {
  if (!names.has(f)) continue;
  const bytes = read(f), h = hash(bytes);
  if (!places.has(h)) {
    if (size > 0 && size + bytes.length > (contents.length === 1 ? FIRST : REST)) { contents.push([]); size = 0; }
    contents.at(-1).push(bytes);
    places.set(h, [contents.length - 1, size, bytes.length]);
    size += bytes.length;
  }
  table.files[f] = places.get(h);
}

const zip = promisify(gzip);
const made = await Promise.all([Buffer.from(JSON.stringify(table)), ...contents.map((c) => Buffer.concat(c))].map((b) => zip(b, { level: 9 })));
const everything = createHash('sha256');
for (const f of all) everything.update(`${f} ${hash(read(f))}\n`);

rmSync(packDir, { recursive: true, force: true });
mkdirSync(packDir, { recursive: true });
// (.bin: some servers take a .gz apart on the way)
const [tableFile, ...packs] = made.map((b, i) => {
  const file = `${i ? `start-${i}` : 'table'}-${hash(b)}.bin`;
  writeFileSync(join(packDir, file), b);
  return { file, size: b.length };
});
writeFileSync(join(packDir, 'packs.json'), JSON.stringify({ format: 1, data: everything.digest('hex').slice(0, 16), from, table: tableFile.file, packs }));
console.log(`pack-data: ${Object.keys(table.files).length} files (${(contents.flat().reduce((n, b) => n + b.length, 0) / 1e6).toFixed(0)} MB) in ${packs.length} packs, `
  + `${(made.reduce((n, b) => n + b.length, 0) / 1e6).toFixed(1)} MB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
