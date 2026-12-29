import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
// @ts-expect-error (plain JavaScript, shared with the scripts)
import { alias, define, haveData, modern, port } from './tests/support/port.mjs';

export default defineConfig({
  plugins: [port()],
  define: define(),
  resolve: { alias },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 180_000,
    globalSetup: 'tests/helpers/bundle-data.ts',
    setupFiles: 'tests/helpers/pause.ts',
    // The tests do nothing but calculate: more of them at once than this are no faster, only take more memory (about 400 MB each).
    maxWorkers: Math.max(1, Math.round(availableParallelism() * 0.6)), minWorkers: 1,
    // A test that computes for over a minute without a pause cannot answer vitest in that time. That is no failure.
    onUnhandledError: (error) => (String(error.message).includes('Timeout calling "onTaskUpdate"') ? false : undefined),
    env: { PETZ_DATA_PRESENT: haveData ? '1' : '', PETZ_DATA_BUNDLE: haveData ? `${modern}/node_modules/.cache/petz-tests` : '' },
    server: { deps: { inline: [/[\\/]faithful[\\/]/] } },
  },
});
