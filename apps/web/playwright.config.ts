import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against a migrated, seeded database (`pnpm db:deploy && pnpm db:seed`).
 * Locally they reuse servers started with `pnpm dev`; in CI they start the built apps.
 */
export default defineConfig({
  testDir: './e2e',
  // One worker: tests share the seeded database and sign in as the same users.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @dealership/api start',
      cwd: '../..',
      url: 'http://localhost:3001/health',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: 'pnpm start',
      url: 'http://localhost:3000/en/login',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
