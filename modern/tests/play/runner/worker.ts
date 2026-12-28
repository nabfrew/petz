// A worker process: runs the sessions it is sent on the faithful version's engine, one after another.
import { portAdapter } from './port-adapter';
import type { Reply } from './pool';
import { runSession, type RunSpec } from './run';
import type { EngineAdapter } from './adapter';

/** `engine` is another one than the faithful version's where a test measures a changed engine. */
export function serve(engine: EngineAdapter = portAdapter()): void {
  const send = (r: Reply): void => { process.send!(r); };
  process.on('message', ({ job, spec }: { job: number; spec: RunSpec }) => {
    runSession(engine, spec).then((done) => send({ job, done }), (e) => send({ job, failed: e instanceof Error ? e.stack ?? e.message : String(e) }));
  });
  process.on('disconnect', () => process.exit(0));
  send({ ready: true });
}
