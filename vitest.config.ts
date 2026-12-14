import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: {
    jsx: {
      runtime: 'automatic',
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'apps/frontend/src/**/*.test.tsx'],
    testTimeout: 30_000,
    hookTimeout: 10_000,
  },
});
