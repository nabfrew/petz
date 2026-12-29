// Access to the faithful version from the tests. Its modules are plain JavaScript; most run in Node as they are. Import
// them through '@port/...' (tests/support/port.mjs). Modules that need a page (dialogs, drawing to a canvas, sound) need
// vi.mock stubs in the test file.
//
// Enter the brain's module graph through petbrain.js, as the game does: importing goalexec.js first fails (an import
// cycle through toybeh/_toy_host.js reaches GrabToy before it is defined).
import { vi } from 'vitest';

/** False without the game data in public/data (npm run data): the tests that need it skip. */
export const haveData = process.env.PETZ_DATA_PRESENT === '1';
/** In `npm run test:release` only: what takes long and says no more than that the faithful version does the same. Quick ones run always. */
export const FOR_RELEASE = import.meta.env.MODE === 'release';

/**
 * A fresh copy of the faithful version's modules (no state shared with an earlier import). Pass a static
 * import so Vite can resolve the alias: fresh(() => import('@port/petbrain.js')).
 */
export async function fresh<T = any>(load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  return load();
}

/** The original-bug ids a markdown text mentions (OB-01, OB-57, ...). */
export function origBugIds(text: string): Set<string> {
  return new Set([...text.matchAll(/\bOB-\d{2,}\b/g)].map((m) => m[0]));
}
