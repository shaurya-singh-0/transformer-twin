import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/live-acceptance.spec.ts'],
  outputDir: './node_modules/.cache/playwright-live-results',
  reporter: [['list']],
  timeout: 60_000,
  use: {
    baseURL: process.env.WEB_URL ?? 'http://localhost:5173',
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
