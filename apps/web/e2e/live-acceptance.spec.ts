import { expect, test } from '@playwright/test';

const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');

test.describe('W9 Full-Stack Live E2E Acceptance (API + Mongo + Simulator + Web)', () => {
  test.beforeEach(async ({ request }) => {
    await request.post(`${API_URL}/api/sim/stop`, { data: {} });
    await request.post(`${API_URL}/api/sim/scenario`, { data: { scenario: 'normal', seed: 1 } });
    await request.post(`${API_URL}/api/sim/reset`, { data: { seed: 1 } });
    await request.post(`${API_URL}/api/sim/fast-forward`, { data: { ticks: 96, post: true } });
    await request.post(`${API_URL}/api/sim/start`, { data: {} });
  });

  test.afterAll(async ({ request }) => {
    await request.post(`${API_URL}/api/sim/stop`, { data: {} });
    await request.post(`${API_URL}/api/sim/scenario`, { data: { scenario: 'normal', seed: 1 } });
    await request.post(`${API_URL}/api/sim/reset`, { data: { seed: 1 } });
    await request.post(`${API_URL}/api/sim/fast-forward`, { data: { ticks: 96, post: true } });
    await request.post(`${API_URL}/api/sim/start`, { data: {} });
  });

  test('verifies live SSE overview, arcing cap & Duval D2, history replay, what-if AT7, and explain badges', async ({
    page,
    request,
  }) => {
    // 1. Live Overview connected to real API + SSE
    await page.goto('/');
    await expect(page.getByText('SIMULATED DATA')).toBeVisible();
    await expect(page.getByText('MOCK API', { exact: true })).toHaveCount(0);
    await expect(page.getByTestId('stream-badge')).toContainText('SSE LIVE', { timeout: 15_000 });
    await expect(page.getByTestId('kpi-hotspot')).toBeVisible();
    await expect(page.getByTestId('health-score')).toBeVisible();

    // 2. Switch to arcing and fast-forward so real twin-core caps health <= 25 and Duval hits D2
    await request.post(`${API_URL}/api/sim/stop`, { data: {} });
    await request.post(`${API_URL}/api/sim/scenario`, { data: { scenario: 'arcing', seed: 1 } });
    await request.post(`${API_URL}/api/sim/reset`, { data: { seed: 1 } });
    await request.post(`${API_URL}/api/sim/fast-forward`, { data: { ticks: 48, post: true } });
    await request.post(`${API_URL}/api/sim/start`, { data: {} });

    await page.reload();
    await expect(page.getByTestId('stream-badge')).toContainText('SSE LIVE', { timeout: 15_000 });
    await expect(page.getByTestId('health-cap-warning')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('health-score')).toContainText('25');

    // 3. Gas & Duval Triangle page against real Mongo history + API
    await page.getByRole('link', { name: /Gas & Duval/i }).click();
    await expect(
      page.getByRole('heading', { name: /Gas Analysis & Duval Triangle/i }),
    ).toBeVisible();
    await expect(page.getByTestId('duval-current-point')).toHaveAttribute('data-zone', 'D2', {
      timeout: 10_000,
    });
    await expect(page.getByTestId('gas-iec-cases')).toContainText('D2');

    // Explain drawer shows verified + ours badges
    await page.getByRole('button', { name: /Explain Overall DGA status/i }).click();
    await expect(page.getByTestId('explain-sources')).toContainText('verified');
    await expect(page.getByTestId('explain-sources')).toContainText('ours');
    await page.getByRole('button', { name: 'Close explain drawer' }).click();

    // 4. History & Replay across pages
    await page.getByRole('link', { name: /History/i }).click();
    await expect(
      page.getByRole('heading', { name: /History & Time-Travel Replay/i }),
    ).toBeVisible();
    await expect(page.getByTestId('replay-slider')).toBeVisible();
    await page.getByRole('button', { name: 'Step replay backward' }).click();
    await expect(page.getByTestId('replay-banner')).toBeVisible();

    await page.getByRole('link', { name: 'Overview' }).click();
    await expect(page.getByTestId('replay-banner')).toBeVisible();
    await page.getByTestId('exit-replay-btn').click();
    await expect(page.getByTestId('replay-banner')).not.toBeVisible();

    // 5. What-If AT7 against real API
    await page.getByRole('link', { name: /What-if/i }).click();
    await page.getByTestId('whatif-preset-at7').click();
    await expect(page.getByTestId('whatif-steady-hotspot')).toContainText('127.5 °C', {
      timeout: 10_000,
    });
  });
});
