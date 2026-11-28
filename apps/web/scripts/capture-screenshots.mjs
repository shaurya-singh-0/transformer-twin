/**
 * Captures high-resolution screenshots of the live Docker/local dashboard
 * for README.md into `docs/screenshots/*.png`.
 *
 * Run with the stack up:
 *   pnpm --filter @twin/web exec node scripts/capture-screenshots.mjs
 */
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, '..', '..', '..', 'docs', 'screenshots');
const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
const WEB_URL = (process.env.WEB_URL ?? 'http://localhost:5173').replace(/\/+$/, '');

async function apiPost(path, body = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`POST ${path} failed (${res.status}): ${await res.text()}`);
  }
  return res.json();
}

async function seedScenario(scenario, ticks) {
  await apiPost('/api/sim/stop');
  await apiPost('/api/sim/scenario', { scenario, seed: 1 });
  await apiPost('/api/sim/reset', { seed: 1 });
  await apiPost('/api/sim/fast-forward', { ticks, post: true });
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  try {
    // 1. Overview (Normal operation, 96 ticks = 8 h)
    await seedScenario('normal', 96);
    await apiPost('/api/sim/start');
    await page.goto(`${WEB_URL}/`, { waitUntil: 'networkidle' });
    await page.getByTestId('stream-badge').waitFor({ state: 'visible' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: resolve(OUT_DIR, 'overview-normal.png'), fullPage: false });

    // 2. Overview (Arcing event: health cap <= 25 + critical alerts)
    await seedScenario('arcing', 48);
    await page.goto(`${WEB_URL}/`, { waitUntil: 'networkidle' });
    await page.getByTestId('health-cap-warning').waitFor({ state: 'visible' });
    await page.waitForTimeout(800);
    await page.screenshot({ path: resolve(OUT_DIR, 'overview-arcing.png'), fullPage: false });

    // 3. Explain Drawer (open from Virtual Hot-Spot on Overview)
    await page.getByRole('button', { name: /Explain Virtual hot-spot temperature/i }).click();
    await page.getByTestId('explain-sources').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: resolve(OUT_DIR, 'explain-drawer.png'), fullPage: false });
    await page.getByRole('button', { name: 'Close explain drawer' }).click();

    // 4. Gas & Duval Triangle (Developing thermal fault T1 -> T2 -> T3 trail)
    await seedScenario('thermal_fault', 120);
    await page.goto(`${WEB_URL}/gas`, { waitUntil: 'networkidle' });
    await page.getByTestId('duval-current-point').waitFor({ state: 'visible' });
    await page.waitForTimeout(800);
    await page.screenshot({ path: resolve(OUT_DIR, 'gas-duval.png'), fullPage: true });

    // 5. History & Time-Travel Replay (Heatwave overload 144 ticks = 12 h)
    await seedScenario('heatwave', 144);
    await page.goto(`${WEB_URL}/history`, { waitUntil: 'networkidle' });
    await page.getByTestId('range-24h').click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Step replay backward' }).click();
    await page.getByTestId('replay-banner').waitFor({ state: 'visible' });
    await page.waitForTimeout(600);
    await page.screenshot({ path: resolve(OUT_DIR, 'history-replay.png'), fullPage: false });

    // 6. What-If Simulator (Spec 9.2 AT7 preset: K=1.2, 30 C, 20 h -> 127.5 C)
    await page.getByTestId('exit-replay-btn').click();
    await page.goto(`${WEB_URL}/whatif`, { waitUntil: 'networkidle' });
    await page.getByTestId('whatif-preset-at7').click();
    await page.getByTestId('whatif-steady-hotspot').waitFor({ state: 'visible' });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: resolve(OUT_DIR, 'whatif-at7.png'), fullPage: false });

    // Restore clean live normal run
    await seedScenario('normal', 96);
    await apiPost('/api/sim/start');
    console.log(`Captured 6 screenshots in ${OUT_DIR}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
