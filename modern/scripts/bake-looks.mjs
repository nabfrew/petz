// Works out the game's fixed looks (src/bake/looks.ts) and writes them to public/data/looks.json, one of the files the
// packs hold. `npm run pack-data` does it; without the file the game looks the same, but works
// them out itself each time.
//
//   node scripts/bake-looks.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { dataDir, dataFiles, root } from './pack-lib.mjs';

export const looksFile = join(dataDir, 'looks.json');

export async function bakeLooks() {
  const vite = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', appType: 'custom', publicDir: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { bakeLooks: bake } = await vite.ssrLoadModule('/src/bake/looks.ts'), { fileText } = await vite.ssrLoadModule('/src/sim/looks/description.ts');
    const json = JSON.stringify(bake(dataFiles(), (f) => fileText(readFileSync(join(dataDir, f)))));
    // (the packs go by the file's date)
    if (!existsSync(looksFile) || readFileSync(looksFile, 'utf8') !== json) writeFileSync(looksFile, json);
  } finally { await vite.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (!existsSync(join(dataDir, 'manifest.json'))) { console.error('bake-looks: no public/data (npm run data)'); process.exit(1); }
  await bakeLooks();
  console.log('bake-looks: public/data/looks.json');
}
