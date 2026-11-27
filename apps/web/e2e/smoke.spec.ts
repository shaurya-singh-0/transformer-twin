import { expect, test } from '@playwright/test';

test.describe('W7 Dashboard smoke test (mock API mode)', () => {
  test('renders overview, updates on scenario switch, opens explain, toggles theme, and handles alerts', async ({
    page,
  }) => {
    await page.goto('/?mock=1');

    await expect(page.getByText('SIMULATED DATA')).toBeVisible();
    await expect(page.getByTestId('stream-badge')).toContainText('SSE LIVE');
    await expect(page.getByTestId('kpi-hotspot')).toBeVisible();
    await expect(page.getByTestId('health-score')).toBeVisible();

    // Switch to arcing scenario and verify cap warning + critical alert appear
    await page.getByLabel('Simulation scenario').selectOption('arcing');
    await expect(page.getByTestId('health-cap-warning')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('health-score')).toContainText('25');

    // Open Explain drawer from virtual hot-spot KPI
    await page.getByRole('button', { name: /Explain Virtual hot-spot temperature/i }).click();
    await expect(page.getByRole('dialog', { name: 'Explain metric' })).toBeVisible();
    await page.getByRole('button', { name: 'Close explain drawer' }).click();

    // Toggle dark/light theme
    const html = page.locator('html');
    const initialTheme = await html.getAttribute('data-theme');
    await page.getByTestId('theme-toggle').click();
    const toggledTheme = await html.getAttribute('data-theme');
    expect(toggledTheme).not.toBe(initialTheme);

    // Navigate to Alerts page and acknowledge an open alert
    await page.getByRole('link', { name: /Alerts/i }).click();
    await expect(page.getByRole('heading', { name: /Alerts & Alarm Health/i })).toBeVisible();
    const ackBtn = page.getByRole('button', { name: 'Acknowledge' }).first();
    await expect(ackBtn).toBeVisible();
    await ackBtn.click();
    await expect(
      page.locator('.alerts-list').getByText('acknowledged', { exact: true }).first(),
    ).toBeVisible();

    // Verify responsive mobile layout has no horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('link', { name: 'Overview' }).click();
    await expect(page.getByTestId('kpi-hotspot')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);
  });
});
