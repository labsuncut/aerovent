import { defineConfig } from '@playwright/test';

// Uses the locally installed Google Chrome (no browser download needed).
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5183', channel: 'chrome', headless: true, viewport: { width: 1440, height: 900 } },
  webServer: { command: 'npm run dev', url: 'http://localhost:5183', reuseExistingServer: true, timeout: 60_000 },
});
