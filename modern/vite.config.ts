import { build, defineConfig, type Plugin, type Rollup } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
// @ts-expect-error (plain JavaScript, shared with the scripts)
import { packsAreFresh } from './scripts/pack-lib.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));

// In development the packs (npm run pack-data) are optional, and out of date ones are not served:
// the game then asks for every file by itself.
const freshPacks = (): Plugin => ({
  name: 'fresh-packs',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!/\/packs\/packs\.json(\?|$)/.test(req.url ?? '') || packsAreFresh()) { next(); return; }
      res.statusCode = 404;
      res.end();
    });
  },
});

const alias = [{ find: /^@(?=\/)/, replacement: resolve(root, 'src') }];

// The live pet of the Petz Publisher's pages (src/player/main.ts): one ordinary script, which the finished pages take along.
// (A page that is opened from a disk may not load modules.) In development it is made when it is asked for.
const PLAYER = 'page-player.js';
async function buildPlayer(): Promise<string> {
  const made = await build({
    root, configFile: false, envFile: false, publicDir: false, logLevel: 'warn', mode: 'production', esbuild: { charset: 'ascii', legalComments: 'none' }, resolve: { alias },
    build: { write: false, target: 'es2022', minify: 'esbuild', chunkSizeWarningLimit: 4000, rollupOptions: { input: resolve(root, 'src/player/main.ts'), output: { format: 'iife', name: 'PetzPlayer', inlineDynamicImports: true } } },
  }) as Rollup.RollupOutput | Rollup.RollupOutput[];
  return [made].flat()[0]!.output[0].code;
}
const pagePlayer = (): Plugin => ({
  name: 'page-player',
  async generateBundle() { this.emitFile({ type: 'asset', fileName: PLAYER, source: await buildPlayer() }); },
  configureServer(server) {
    let made: Promise<string> | null = null;
    server.watcher.on('change', () => { made = null; });
    server.middlewares.use((req, res, next) => {
      if (new URL(req.url ?? '/', 'http://x').pathname !== `/${PLAYER}`) { next(); return; }
      (made ??= buildPlayer()).then((code) => { res.setHeader('Content-Type', 'text/javascript'); res.end(code); }, (e) => { made = null; next(e); });
    });
  },
});

// `--mode app` builds without the game data, for the ready-made app (app/build.py)
export default defineConfig(({ mode }) => ({
  plugins: [freshPacks(), pagePlayer()],
  // relative URLs, so the build works from any folder
  base: './',
  resolve: { alias },
  publicDir: mode === 'app' ? false : 'public',
  worker: { format: 'es' },
  build: {
    target: 'es2022', outDir: mode === 'app' ? 'dist-app' : 'dist', assetsInlineLimit: 0, chunkSizeWarningLimit: 2000,
    // A start loads the module of every toy and scene, one after the other: the engine is one file.
    rollupOptions: { output: { manualChunks: (id) => (/[\\/]src[\\/]sim[\\/]/.test(id) ? 'engine' : undefined) } },
  },
  server: { port: 5175 },
}));
