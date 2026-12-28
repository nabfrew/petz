// How the tests reach the faithful version (../faithful, plain JavaScript that runs in Node as it is).
//
//   '@port/x.js'      the faithful version's module
//   '@engine/x.js'    the same thing of whichever version is being played (tests/play): this one's, under the faithful
//                     version's names, or with PETZ_ENGINE=port the faithful version's own
//
// The faithful version's data comes through our src/platform/assets.ts, so it can be given to it without a browser.
import { existsSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withSessionClock } from './port-clock.mjs';

const slashes = (p) => p.replaceAll('\\', '/');
export const modern = slashes(fileURLToPath(new URL('../..', import.meta.url))).replace(/\/$/, '');
export const faithful = slashes(resolve(modern, '../faithful'));

/** Which version is played: asked for each time something is built, as a test may build both. */
const engine = () => {
  const e = process.env.PETZ_ENGINE ?? 'ours';
  if (!['ours', 'port'].includes(e)) throw new Error(`PETZ_ENGINE: ours or port, not '${e}'`);
  return e;
};

/** What of ours goes by the faithful version's names. */
const OURS = {
  'x87.js': 'src/sim/math/x87.ts',
  'goalmanager.js': 'src/sim/mind/goal-manager.ts',
  ...Object.fromEntries(['petbrain', 'breedinit', 'born', 'goallove'].map((f) => [`${f}.js`, `src/sim/pet/${f}.ts`])),
  ...Object.fromEntries(['voice', 'genetics', 'scriptvm', 'render', 'pet', 'petsprite', 'scene', 'clothes', 'oberon', 'adoption', 'shell'].map((f) => [`${f}.js`, `tests/play/ours/${f}.ts`])),
};

export const alias = [
  { find: /^@(?=\/)/, replacement: `${modern}/src` },
  { find: /^@play(?=\/)/, replacement: `${modern}/tests/play/runner` },
];

export const define = () => ({ __PETZ_ENGINE__: JSON.stringify(engine()) });

/** The Vite plugin that does all this. */
export const port = (played = engine()) => ({
  name: 'faithful-version',
  enforce: 'pre',
  resolveId(source, importer) {
    const named = /^@(port|engine)\/(.+)$/.exec(source);
    const from = importer && slashes(importer).split('?')[0];
    const file = named?.[2] ?? (/^\.\.?\//.test(source) && from?.startsWith(`${faithful}/`) ? posix.relative(faithful, posix.join(posix.dirname(from), source)) : null);
    if (file === null) return null;
    if (file === 'assets.js') return `${modern}/src/platform/assets.ts`;
    if (named?.[1] !== 'engine' || played === 'port') return `${faithful}/${file}`;
    if (!OURS[file]) throw new Error(`${source}, asked for by ${importer}: nothing of ours has that name (tests/support/port.mjs)`);
    return `${modern}/${OURS[file]}`;
  },
  // The pace of 4.2, which the faithful version does not have
  transform(code, id) {
    const path = slashes(id).split('?')[0];
    return path.startsWith(`${faithful}/`) && path.endsWith('.js') ? { code: withSessionClock(path.slice(faithful.length + 1), code), map: null } : null;
  },
});

/** Is the game's data there (npm run data)? PETZ_NO_DATA=1 plays that it is not. */
export const haveData = !process.env.PETZ_NO_DATA && existsSync(`${modern}/public/data/manifest.json`);
