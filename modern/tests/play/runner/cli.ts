// The command line of the headless runner; started by scripts/play.mjs, which has the usage.
import { readFileSync, writeFileSync } from 'node:fs';
export { makeBundle } from './data-bundle';
import { frameMs, type Pace } from '@/core/pace';
import { framesPerHour } from './adapter';
import { compareRuns, FAMILIES, type Comparison } from './compare';
import { MAX_WORKERS, runMany, type Finished } from './pool';
import type { RunReport, RunSpec } from './run';

type Args = { readonly words: string[]; readonly opts: Map<string, string> };

function parse(argv: readonly string[], known: readonly string[]): Args {
  const words: string[] = [], opts = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) { words.push(a); continue; }
    if (!known.includes(a.slice(2))) throw new Error(`unknown option ${a} (${known.map((k) => `--${k}`).join(', ')})`);
    if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`);
    opts.set(a.slice(2), argv[++i]!);
  }
  return { words, opts };
}

/** '1-8,20' -> 1..8 and 20 */
export function seedList(text: string): number[] {
  return text.split(',').flatMap((t) => {
    const m = /^(\d+)(?:-(\d+))?$/.exec(t.trim());
    if (!m) throw new Error(`--seeds: '${t}' is no number or range`);
    const from = Number(m[1]), to = Number(m[2] ?? m[1]);
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });
}

const num = (a: Args, k: string, dflt: number): number => {
  const v = Number(a.opts.get(k) ?? dflt);
  if (!Number.isFinite(v)) throw new Error(`--${k}: not a number`);
  return v;
};

async function run(argv: readonly string[], workerFile: string): Promise<void> {
  const a = parse(argv, ['spec', 'pets', 'area', 'pace', 'rules', 'frames', 'seeds', 'workers', 'out']);
  const base = (a.opts.has('spec') ? JSON.parse(readFileSync(a.opts.get('spec')!, 'utf8')) : {}) as Partial<RunSpec>;
  const spec = {
    ...base,
    pets: a.opts.has('pets') ? a.opts.get('pets')!.split(',').filter(Boolean).map((breed) => ({ breed: breed.trim() })) : base.pets ?? [{ breed: 'Calico' }],
    ...(a.opts.has('area') ? { area: a.opts.get('area')! } : {}),
    ...(a.opts.has('pace') ? { pace: a.opts.get('pace') as Pace } : {}),
    ...(a.opts.has('rules') ? { rules: a.opts.get('rules') as RunSpec['rules'] } : {}),
    frames: num(a, 'frames', base.frames ?? 20_000),
  };
  if (![undefined, 'port', 'game'].includes(spec.rules)) throw new Error(`--rules: port or game, not '${spec.rules}'`);
  frameMs(spec.pace);                                              // (complains about a wrong one before anything runs)
  const seeds = seedList(a.opts.get('seeds') ?? String(base.seed ?? 1));
  const t0 = performance.now();
  const done = await runMany(seeds.map((seed) => ({ ...spec, seed })), workerFile, num(a, 'workers', MAX_WORKERS), (n) => console.error(`${n} of ${seeds.length} sessions`));
  const text = JSON.stringify(done.map((d) => d.report), null, 1);
  if (a.opts.has('out')) writeFileSync(a.opts.get('out')!, text); else console.log(text);
  console.error(speed(done, performance.now() - t0));
  for (const { report } of done) if (report.error) { console.error(`seed ${report.spec.seed} stopped at frame ${report.error.frame}: ${report.error.message}`); process.exitCode = 1; }
}

export function speed(done: readonly Finished[], wallMs: number): string {
  const frames = done.reduce((s, d) => s + d.report.frames, 0), ms = done.reduce((s, d) => s + d.timing.runMs, 0);
  const petHours = done.reduce((s, d) => s + d.report.pets.reduce((t, p) => t + p.frames, 0) / framesPerHour(d.report.spec.pace), 0);
  return `${frames} frames, ${(frames / ms * 1000).toFixed(0)} a second in each worker; ${petHours.toFixed(2)} pet-hours in ${(wallMs / 1000).toFixed(0)} s`;
}

export function describe(c: Comparison, lines = 15): string {
  const f = (v: number): string => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toPrecision(3));
  const out = [`${c.sessions[0]} sessions against ${c.sessions[1]}: ${c.different ? 'DIFFERENT' : 'no difference found'} (p = ${c.p.toFixed(4)}, level ${c.level})`];
  for (const k of FAMILIES) out.push(`  ${k}: ${c.families[k].measures} measures, p = ${c.families[k].p.toFixed(4)} by itself`);
  out.push('  most different (mean of each set, p over everything, the difference that would have been enough):');
  for (const d of c.differences.slice(0, lines)) out.push(`    ${d.p <= c.level ? '*' : ' '} ${d.family} | ${d.measure}: ${f(d.a)} / ${f(d.b)}, p = ${d.p.toFixed(4)}, enough: ${f(d.detectable)}`);
  return out.join('\n');
}

function compareFiles(argv: readonly string[]): void {
  const a = parse(argv, ['level', 'lines', 'out']);
  if (a.words.length !== 2) throw new Error('compare needs two files made by `run --out`');
  const [x, y] = a.words.map((f) => JSON.parse(readFileSync(f, 'utf8')) as RunReport[]) as [RunReport[], RunReport[]];
  const c = compareRuns(x, y, { level: num(a, 'level', 0.05) });
  console.log(describe(c, num(a, 'lines', 15)));
  if (a.opts.has('out')) writeFileSync(a.opts.get('out')!, JSON.stringify(c, null, 1));
  if (c.different) process.exitCode = 1;
}

export async function main(argv: readonly string[], workerFile: string): Promise<void> {
  const [cmd, ...rest] = argv;
  if (cmd === 'run') await run(rest, workerFile);
  else if (cmd === 'compare') compareFiles(rest);
  else throw new Error('run or compare? (usage: scripts/play.mjs)');
}
