import { defineConfig } from 'vitest/config';
// @ts-expect-error (plain JavaScript, shared with the scripts)
import { alias, define, haveData, port } from './tests/support/port.mjs';

export default defineConfig({
  plugins: [port()],
  define: define(),
  resolve: { alias },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 180_000,
    // A test that computes for over a minute without a pause cannot answer vitest in that time. That is no failure.
    onUnhandledError: (error) => (String(error.message).includes('Timeout calling "onTaskUpdate"') ? false : undefined),
    env: { PETZ_DATA_PRESENT: haveData ? '1' : '' },
    server: { deps: { inline: [/[\\/]faithful[\\/]/] } },
  },
});
