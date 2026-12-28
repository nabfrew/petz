// Many sessions at once, spread over a few worker processes (worker.ts, bundled).
import { fork } from 'node:child_process';
import type { RunReport, RunSpec, Timing } from './run';

export interface Finished { readonly report: RunReport; readonly timing: Timing }
/** What a worker sends back: `{ ready }` once, then one of these per job. */
export type Reply = { readonly ready: true } | { readonly job: number; readonly done: Finished } | { readonly job: number; readonly failed: string };

export const MAX_WORKERS = 4;

/** Runs every spec; the results are in the order of the specs, whoever finished first. */
export async function runMany(specs: readonly RunSpec[], workerFile: string, workers = MAX_WORKERS, onDone?: (done: number) => void): Promise<Finished[]> {
  const out: Finished[] = new Array(specs.length);
  let next = 0, done = 0;
  const one = (): Promise<void> => new Promise((ok, fail) => {
    const p = fork(workerFile, [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let idle = false;
    const give = (): void => {
      if (next < specs.length) { const job = next++; p.send({ job, spec: specs[job] }); }
      else { idle = true; p.disconnect(); }
    };
    p.on('message', (m: Reply) => {
      if ('failed' in m) { next = specs.length; p.kill(); fail(new Error(`seed ${specs[m.job]!.seed}: ${m.failed}`)); return; }
      if ('done' in m) { out[m.job] = m.done; onDone?.(++done); }
      give();
    });
    p.on('error', fail);
    p.on('exit', (code) => (idle ? ok() : fail(new Error(`a worker ended early (exit code ${code})`))));
  });
  await Promise.all(Array.from({ length: Math.min(Math.max(1, workers), MAX_WORKERS, specs.length) }, one));
  return out;
}
