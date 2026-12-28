import { writeFileSync } from 'node:fs';
import { Player } from './player';

const [seed, minutes, out] = process.argv.slice(2);
const report = await new Player(Number(seed), Number(minutes), (line) => { if (process.env.LONG_PLAY_TALKS || line.startsWith('!')) console.log(`[${seed}] ${line}`); }).play();
if (out) writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`[${seed}] ${minutes} minutes, ${report.sessions} sessions, ${report.troubles.length} troubles`);
process.exitCode = report.troubles.length ? 1 : 0;
