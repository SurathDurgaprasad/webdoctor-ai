import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 180000,
    hookTimeout: 60000,
    pool: 'forks',
    // Files run one at a time: the PDF and CLI tests start Chromium and child
    // processes, and running them side by side made slow machines time out.
    fileParallelism: false,
    setupFiles: ['tests/helpers/no-network.ts'],
  },
});
