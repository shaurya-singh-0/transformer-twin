import { expect, test } from '@playwright/test';

test.describe('W8 History, Replay, Gas/Duval, What-If, and Explain', () => {
  test('navigates History & Replay, Gas & Duval SVG, and What-If AT7 end-to-end in mock mode', async ({
    page,
  }) => {
    await page.goto('/?mock=1');

    // 1. History & Replay
    await page.getByRole('link', { name: /History/i }).click();
    await expect(
      page.getByRole('heading', { name: /History & Time-Travel Replay/i }),
    ).toBeVisible();
    await expect(page.getByTestId('replay-slider')).toBeVisible();

    await page.getByTestId('range-24h').click();
    await expect(page.getByTestId('range-24h')).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', { name: 'Step replay backward' }).click();
    await expect(page.getByTestId('replay-banner')).toBeVisible();

    // Overview agrees with replay state
    await page.getByRole('link', { name: 'Overview' }).click();
    await expect(page.getByTestId('replay-banner')).toBeVisible();
    await page.getByTestId('exit-replay-btn').click();
    await expect(page.getByTestId('replay-banner')).not.toBeVisible();

    // 2. Gas & Duval SVG
    await page.getByRole('link', { name: /Gas & Duval/i }).click();
    await expect(
      page.getByRole('heading', { name: /Gas Analysis & Duval Triangle/i }),
    ).toBeVisible();
    await expect(page.getByTestId('duval-current-point')).toBeVisible();

    // Switch to arcing to verify Duval moves to D2 and trail is plotted
    await page.getByLabel('Simulation scenario').selectOption('arcing');
    await expect(page.getByTestId('duval-current-point')).toHaveAttribute('data-zone', 'D2', {
      timeout: 10_000,
    });
    await expect(page.getByTestId('gas-iec-cases')).toContainText('D2');

    // Open Explain drawer on Gas page and verify verified/ours badges
    await page.getByRole('button', { name: /Explain Overall DGA status/i }).click();
    await expect(page.getByTestId('explain-sources')).toContainText('verified');
    await expect(page.getByTestId('explain-sources')).toContainText('ours');
    await page.getByRole('button', { name: 'Close explain drawer' }).click();

    // 3. What-If page (AT7 spec 9.2 preset)
    await page.getByRole('link', { name: /What-if/i }).click();
    await expect(
      page.getByRole('heading', { name: /What-If Thermal & Aging Simulator/i }),
    ).toBeVisible();
    await page.getByTestId('whatif-preset-at7').click();
    await expect(page.getByTestId('whatif-steady-hotspot')).toContainText('127.5 °C');
    await expect(page.getByTestId('whatif-assumptions')).toContainText('Constant forcing');

    // 4. Verify mobile layout across What-If, Gas & Duval, and History has no horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    for (const navLabel of ['What-if', 'Gas & Duval', 'History']) {
      await page.getByRole('button', { name: 'Open navigation menu' }).click();
      await page.getByRole('link', { name: navLabel }).click();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `horizontal overflow on ${navLabel}`).toBe(false);
    }
  });
});
