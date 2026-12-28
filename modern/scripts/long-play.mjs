// Plays the game for hours at random, in Node, and says what breaks (tests/long/player.ts has what it does and looks at).
//
//   node scripts/long-play.mjs [--seeds 1-4] [--minutes 60] [--at-once 2] [--out FOLDER] [--talk]
//
// `minutes`: of the game, for each seed. The same seed and minutes play the same game again. With --out a report of each
// seed, as JSON. Exit code 1: something was found. Nothing here is compared with the faithful version: scripts/play.mjs does that.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? dflt : process.argv[i + 1]; };
const [from, to = from] = arg('seeds', '1-4').split('-').map(Number), minutes = arg('minutes', '60'), out = arg('out', null);
const { bundle, root } = await import('../tests/support/bundle.mjs');
if (out) mkdirSync(out, { recursive: true });
const { files, remove } = await bundle({ main: 'tests/long/main.ts' });
const seeds = Array.from({ length: to - from + 1 }, (_, i) => from + i);
let failed = false;
const work = async () => {
  for (let seed; (seed = seeds.shift()) !== undefined;) {
    const code = await new Promise((done) => {
      spawn(process.execPath, ['--expose-gc', '--max-old-space-size=3000', files.main, String(seed), minutes, ...(out ? [resolve(join(out, `${seed}.json`))] : [])],
        { cwd: root, stdio: 'inherit', env: { ...process.env, ...(process.argv.includes('--talk') && { LONG_PLAY_TALKS: '1' }) } }).on('close', done);
    });
    if (code !== 0) failed = true;
  }
};
try { await Promise.all(Array.from({ length: Number(arg('at-once', 2)) }, work)); } finally { remove(); }
process.exitCode = failed ? 1 : 0;
