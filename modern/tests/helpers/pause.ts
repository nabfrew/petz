// A test that calculates for a minute without a pause hears nothing of what the runner answers, and the whole run counts as
// failed ("Timeout calling onTaskUpdate"). So there is one after every test (vitest.config.ts, setupFiles), and in the long ones.
import { afterEach } from 'vitest';

// (the real one, whatever a test does to the clock)
const soon = globalThis.setImmediate, later = globalThis.setTimeout;
/** Lets the runner hear that the test is still at work. */
export const pause = (): Promise<void> => new Promise((go) => { later(() => { soon(go); }, 0); });

afterEach(pause);
