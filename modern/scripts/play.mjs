// Plays sessions of the game without a browser and compares sets of them (tests/play).
//
//   node scripts/play.mjs run --pets Calico,Labrador --frames 20000 --seeds 1-12 --out port.json
//       one report per seed, as JSON (without --out: on the standard output). --area "Kitchen",
//       --engine port (the faithful version's alone; default ours, the modern one), --rules game (with the
//       modern version's fixes; default port: without), --pace 4.2 (default 4.0), --workers 1..4, --spec FILE: the rest of a RunSpec
//       (tests/play/runner/run.ts): toys, needs, script
//   node scripts/play.mjs compare port.json ours.json [--level 0.05] [--lines 15] [--out FILE]
//       is the second set within the first one's own spread? Exit code 1: different. The seeds of
//       the two sets must not overlap.
//
// 2000 frames are a minute of play (1200 at the pace of 4.2; the two are never compared). Needs
// npm run data. How far the comparison can be trusted:
// scripts/play-sanity.mjs.
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

// (read when the engine is bundled)
const argv = process.argv.slice(2), at = argv.indexOf('--engine');
if (at >= 0) {
  const [, engine] = argv.splice(at, 2);
  if (!['port', 'ours'].includes(engine)) { console.error('play: --engine port or ours'); process.exit(1); }
  process.env.PETZ_ENGINE = engine;
}
const { bundle, root } = await import('../tests/support/bundle.mjs');

if (!existsSync(join(root, 'public/data/manifest.json'))) { console.error('play: no game data. Run npm run data.'); process.exit(1); }
const built = await bundle({ cli: 'tests/play/runner/cli.ts', worker: 'tests/play/runner/worker-main.ts' });
try {
  const { main } = await import(pathToFileURL(built.files.cli).href);
  await main(argv, built.files.worker);
} catch (e) {
  console.error(`play: ${e.message}`);
  process.exitCode = 2;
} finally {
  built.remove();
}
