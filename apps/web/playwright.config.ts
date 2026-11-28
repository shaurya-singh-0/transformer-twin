import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/live-acceptance.spec.ts'],
  outputDir: './node_modules/.cache/playwright-results',
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'pnpm dev --port 5173 --host 127.0.0.1',
    url: 'http://127.0.0.1:5173/health',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
