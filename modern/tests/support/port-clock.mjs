// The faithful version's clock is its frame count times 30, written out in several of its modules. Here those
// places read the session's own frame length instead (`frameMs` on the faithful version's Oberon, from the context
// a session is created with; 30 without one), so that the pace of version 4.2 is possible (src/core/pace.ts).
// tests/support/port.mjs does this to the modules as they are loaded, for the tests and the headless runner. The files in
// ../faithful stay as they are.
//
// It is strict, so that a change over there cannot lose the mode without a word: every expression
// must be there exactly as often as listed, and no other of the kind may turn up. When it complains,
// look at the module: is the new place a clock (list it) or a count of frames (leave it out)?
// Once the faithful version takes the value from one place itself, delete this file, its test and its plugin.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const len = (session) => `(${session}?.frameMs ?? 30)`;

/** Module -> [the expression, how often, whose frame length it is]. */
export const CLOCKS = {
  'petmath.js': [['run.tick * 30', 1, len('run.session')]],                    // timeGetTime
  'petinit.js': [['run.tick * 30', 1, len('run.session')]],                    // timeNow, in seconds
  'oberon.js': [['this.tick * 30', 2, len('this')]],                           // timeNow, and the performance counter
  'mice.js': [['this.ses.tick * 30', 1, len('this.ses')]],                     // clock17
  'exeareas.js': [['run.tick * 30', 1, len('run.session')]],                   // the password is not asked for twice in 200 ms
  'petsensors.js': [['this.f3E20 * 30', 1, len('this.pet?.run?.session')]],    // timeGetTime17 of a pet without a clock yet
};

/**
 * Oberon.create takes `ours`, the session's context (src/sim/context.ts), and has it from the first moment.
 * The faithful version's random numbers know their session, so that a module of ours that is only given those by
 * the faithful version's modules can still draw from a stream of its own: draws(rng, label). So does its stage.
 */
const PORT_RNG = 'ob.rng = new MsvcRand(uptime === null ? seed : Math.trunc(uptime / 17));';
const CONTEXT = [
  ['desktop = null, exeAreas = XA.AREAS } = {}) {', 'desktop = null, exeAreas = XA.AREAS, ours = null } = {}) {'],
  ['const ob = new Oberon();', 'const ob = Object.assign(new Oberon(), ours);'],
  ['new XStage(new Uint8Array(W * H), PLAYPEN)', 'new XStage(new Uint8Array(W * H), PLAYPEN, ob)'],
  [PORT_RNG, `${PORT_RNG} Object.defineProperty(ob.rng, 'session', { value: ob });`],
];

/** A counter of frames times (or divided by) the frame's length, however it is spelt. */
const COUNTER = String.raw`\b(?:tick|tick0|f360|f3E20|frameCounter\(\w*\)|frame\(\))`;
const LENGTH = String.raw`(?:30|0\.030?|33(?:\.3+)?)(?![\w.])`;
const LEFT_OVER = new RegExp(String.raw`${COUNTER}\)?\s*[*/]\s*${LENGTH}|(?<![\w.])${LENGTH}\s*\*\s*\(?(?:[\w?]+\.)*${COUNTER}`);

/** `file`: the module's path inside the faithful version's web/. Returns the source the game runs. */
export function withSessionClock(file, source) {
  let out = source;
  for (const [was, is] of file === 'oberon.js' ? CONTEXT : []) {
    if (out.split(was).length !== 2) throw new Error(`engine-clock: oberon.js: '${was}' is not there once (tests/support/port-clock.mjs)`);
    out = out.replace(was, is);
  }
  for (const [expression, times, length] of CLOCKS[file] ?? []) {
    const found = out.split(expression).length - 1;
    if (found !== times) throw new Error(`engine-clock: ${file}: '${expression}' is there ${found} times, not ${times} (tests/support/port-clock.mjs)`);
    out = out.replaceAll(expression, expression.replace(/30$/, length));
  }
  const line = out.split('\n').find((l) => !/^\s*\/\//.test(l) && LEFT_OVER.test(l));
  if (line) throw new Error(`engine-clock: ${file}: a clock that is not listed in tests/support/port-clock.mjs: ${line.trim()}`);
  return out;
}

/** Checks the whole folder, also for listed modules that are gone. */
export function checkEngine(dir) {
  const files = readdirSync(dir, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.js'));
  for (const f of Object.keys(CLOCKS)) if (!files.includes(f)) throw new Error(`engine-clock: ${f} is not in the engine any more (tests/support/port-clock.mjs)`);
  for (const f of files) withSessionClock(f, readFileSync(join(dir, f), 'utf8'));
}
