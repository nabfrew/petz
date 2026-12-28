// Bundles a headless entry (TypeScript, with the engine it plays) into plain Node modules, so that
// worker processes start without Vite. (The engine runs equally fast under Vitest.)
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { alias, define, modern, port } from './port.mjs';

export const root = modern;

/** @param {Record<string, string>} input name -> source file; returns name -> bundled file, and `remove` */
export async function bundle(input) {
  const cache = join(root, 'node_modules', '.cache');
  mkdirSync(cache, { recursive: true });
  const outDir = mkdtempSync(join(cache, 'petz-headless-'));       // one per launch: two may run at once
  await build({
    root, configFile: false, plugins: [port()], define: define(), resolve: { alias }, logLevel: 'error', publicDir: false,
    build: { ssr: true, outDir, emptyOutDir: false, target: 'node22', minify: false, modulePreload: false,
      rollupOptions: { input: Object.fromEntries(Object.entries(input).map(([k, f]) => [k, resolve(root, f)])), output: { entryFileNames: '[name].mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' } } },
  });
  return { files: Object.fromEntries(Object.keys(input).map((k) => [k, join(outDir, `${k}.mjs`)])),
    remove: () => rmSync(outDir, { recursive: true, force: true }) };
}
