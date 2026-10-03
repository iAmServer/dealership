import { defineConfig } from 'vitest/config';

// Playwright owns e2e/*.spec.ts; Vitest runs the unit tests in src/.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
