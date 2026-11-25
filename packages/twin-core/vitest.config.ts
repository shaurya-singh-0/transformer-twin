import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/testing.ts'],
      reporter: ['text', 'lcov'],
      // Build plan section 4.1 rule 5: twin-core stays at or above 90% of lines.
      thresholds: { lines: 90 },
    },
  },
});
