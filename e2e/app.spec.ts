import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

const VIEWS = ['overview', 'scenarios', 'energy', 'maintenance', 'alarms', 'workbench', 'limits'] as const;

async function open(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.getByTestId('sim-banner')).toBeVisible();
  return errors;
}

async function loadScenario(page: Page, id: string, speed = '60'): Promise<void> {
  await page.getByTestId('nav-scenarios').click();
  await page.getByTestId(`scenario-${id}`).click();
  await page.getByTestId('speed').selectOption(speed);
}

test('navigation reaches every view without runtime errors', async ({ page }) => {
  const errors = await open(page);
  for (const view of VIEWS) {
    await page.getByTestId(`nav-${view}`).click();
    await expect(page.getByTestId(`nav-${view}`)).toHaveAttribute('aria-current', 'page');
  }
  await expect(page.getByTestId('limits-statement')).toContainText('not a certified safety controller');
  await page.getByTestId('nav-workbench').click();
  for (const tab of ['calc', 'architecture', 'logic', 'fishbone', 'risks', 'equipment', 'trace', 'registers', 'project']) {
    await page.getByTestId(`wb-tab-${tab}`).click();
    await expect(page.getByTestId(`wb-panel-${tab}`)).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('scenario selection runs the crusher sequence to proven extraction', async ({ page }) => {
  await open(page);
  await loadScenario(page, 'crusher', '20');
  await expect(page.getByTestId('narration')).not.toBeEmpty();
  await page.getByTestId('nav-overview').click();
  await expect(page.getByTestId('permit')).toContainText('Granted', { timeout: 30_000 });
  await expect(page.getByTestId('top-mode')).toContainText(/Active extraction|Elevated/);
  // simulation clock is advancing
  const t1 = await page.getByTestId('sim-time').textContent();
  await expect(async () => expect(await page.getByTestId('sim-time').textContent()).not.toBe(t1)).toPass();
});

test('pause, step and reset control the simulation clock', async ({ page }) => {
  await open(page);
  await loadScenario(page, 'empty', '1');
  await page.getByTestId('run-toggle').click(); // pause
  const paused = await page.getByTestId('sim-time').textContent();
  await page.waitForTimeout(700);
  expect(await page.getByTestId('sim-time').textContent()).toBe(paused);
  for (let i = 0; i < 4; i += 1) await page.getByTestId('step-once').click(); // 4 × 0.5 s
  expect(await page.getByTestId('sim-time').textContent()).not.toBe(paused);
  await page.getByTestId('reset-sim').click();
  await expect(page.getByTestId('sim-time')).toHaveText('00:00:00');
});

test('equipment inspection shows function, readings and status', async ({ page }) => {
  await open(page);
  await page.getByTestId('eq-fan').click();
  await expect(page.getByTestId('inspector-name')).toContainText(/fan/i);
  await expect(page.getByTestId('inspector-status')).toBeVisible();
  await expect(page.getByTestId('inspector')).toContainText('Function');
  // keyboard access
  await page.getByTestId('eq-hood').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('inspector-name')).toContainText(/hood/i);
});

test('parameter validation rejects out-of-range and non-physical input', async ({ page }) => {
  await open(page);
  await page.getByTestId('nav-scenarios').click();
  const width = page.getByLabel(/Hood opening width/);
  await width.fill('2');
  await expect(page.getByRole('alert')).toBeVisible();
  await width.fill('0.9');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.getByTestId('nav-workbench').click();
  await expect(page.getByTestId('calc-airflow-result')).toHaveText('1200');
  await page.getByTestId('calc-vol').fill('-5');
  await expect(page.getByRole('alert')).toContainText('negative');
  await expect(page.getByTestId('calc-airflow-result')).toHaveText('—');
  await page.getByTestId('calc-vol').fill('150');
  await expect(page.getByTestId('calc-airflow-result')).toHaveText('1800');
  await expect(page.getByTestId('calc-hood-result')).toHaveText('864');
  await page.getByTestId('calc-width').fill('1.4');
  await expect(page.getByTestId('calc-hood-result')).toHaveText('—');
});

test('alarm management: fan failure latches, acknowledge does not clear', async ({ page }) => {
  await open(page);
  await loadScenario(page, 'fanFailure', '60');
  await page.getByTestId('nav-alarms').click();
  const row = page.locator('[data-testid=alarm-table] tr[data-code=FAN_FAIL]');
  await expect(row).toBeVisible({ timeout: 45_000 });
  await expect(row).toHaveAttribute('data-status', 'active');
  await expect(page.getByTestId('top-mode')).toContainText(/Fault/);
  await page.getByTestId('alarms-ack-all').click();
  await expect(row).toHaveAttribute('data-acked', 'true');
  await expect(row).toHaveAttribute('data-status', 'active'); // acknowledged ≠ cleared
  await page.getByTestId('alarm-filter-critical').click();
  await expect(row).toBeVisible();
  await page.getByTestId('alarm-filter-cleared').click();
  await expect(row).toHaveCount(0);
});

test('CSV exports are labelled as simulated data', async ({ page }) => {
  await open(page);
  await loadScenario(page, 'fanFailure', '60');
  await page.getByTestId('nav-alarms').click();
  await expect(page.locator('[data-testid=alarm-table] tr[data-code=FAN_FAIL]')).toBeVisible({ timeout: 45_000 });
  for (const kind of ['telemetry', 'alarms'] as const) {
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`export-${kind}`).click()]);
    expect(download.suggestedFilename()).toContain('SIMULATED');
    const text = await readFile(await download.path(), 'utf8');
    expect(text.startsWith('# AEROVENT — SIMULATED DATA')).toBe(true);
    expect(text.split('\n').length).toBeGreaterThan(4);
    if (kind === 'alarms') expect(text).toContain('FAN_FAIL');
  }
});

test('Arabic switches the interface to right-to-left', async ({ page }) => {
  await open(page);
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.getByTestId('nav-overview')).toContainText('نظرة عامة');
  await page.getByTestId('lang-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
});

test('responsive: phone and tablet widths have no horizontal overflow', async ({ page }) => {
  for (const size of [{ width: 390, height: 844 }, { width: 820, height: 1180 }]) {
    await page.setViewportSize(size);
    await open(page);
    for (const view of VIEWS) {
      await page.getByTestId(`nav-${view}`).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${view} at ${size.width}px`).toBeLessThanOrEqual(1);
    }
    await page.getByTestId('nav-overview').click();
    await expect(page.getByTestId('lab-twin')).toBeVisible();
  }
});
