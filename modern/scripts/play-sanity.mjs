// How far can the comparison of headless sessions be trusted? The long version of what
// tests/play/compare.test.ts checks (about 15 minutes on a quiet machine). One Calico, sessions of a
// minute, level 0.05.
//
//   node scripts/play-sanity.mjs
//
// 1. The faithful version against itself: every pair of blocks of sessions. About 5 % may be called different.
// 2. The faithful version against each deliberate change of tests/play/perturbed-worker.ts, by the number
//    of sessions: how often is it noticed?
// 3. Sessions with the picture drawn against sessions without: they must not differ (this once found
//    that an engine without a stage is another game: tests/play/runner/port-adapter.ts).
import { pathToFileURL } from 'node:url';
import { bundle } from '../tests/support/bundle.mjs';

const built = await bundle({ compare: 'tests/play/runner/compare.ts', pool: 'tests/play/runner/pool.ts', cli: 'tests/play/runner/cli.ts',
  port: 'tests/play/runner/worker-main.ts', perturbed: 'tests/play/perturbed-worker.ts' });
try {
  const [{ compareRuns }, { runMany }, { speed, describe }] = await Promise.all(['compare', 'pool', 'cli'].map((k) => import(pathToFileURL(built.files[k]).href)));
  const play = async (what, from, n, file, extra = {}) => {
    const t0 = performance.now();
    const done = await runMany(Array.from({ length: n }, (_, i) => ({ seed: from + i, pets: [{ breed: 'Calico' }], frames: 2000, ...extra })), file);
    console.log(`${what}: ${speed(done, performance.now() - t0)}`);
    return done.map((d) => d.report);
  };
  const blocks = (l, size) => Array.from({ length: Math.floor(l.length / size) }, (_, i) => l.slice(i * size, (i + 1) * size));
  const rate = (pairs) => {
    const hits = pairs.filter(([a, b], i) => compareRuns(a, b, { shuffles: 999, seed: i }).different).length;
    return `${hits} of ${pairs.length} (${(100 * hits / pairs.length).toFixed(1)} %)`;
  };

  const port = await play('port', 1, 320, built.files.port);
  for (const size of [8, 16, 40]) {
    const l = blocks(port, size);
    console.log(`  against itself, ${size} and ${size} sessions, all pairs of blocks, called different: ${rate(l.flatMap((a, i) => l.slice(0, i).map((b) => [b, a])))}`);
  }
  for (const [i, kind] of ['hungrier', 'no-play', 'play-less'].entries()) {
    process.env.PETZ_PERTURB = kind;
    const changed = await play(kind, 10001 + 1000 * i, 80, built.files.perturbed);
    for (const size of [8, 16, 40]) {
      const l = blocks(port, size);
      console.log(`  noticed with ${size} and ${size} sessions: ${rate(blocks(changed, size).map((b, j) => [l[j], b]))}`);
    }
  }
  const drawn = await play('drawn', 20001, 80, built.files.port, { draw: true });
  console.log(describe(compareRuns(port.slice(0, 160), drawn), 5));
} catch (e) {
  console.error(`play-sanity: ${e.stack}`);
  process.exitCode = 2;
} finally {
  built.remove();
}
