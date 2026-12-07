import { defineConfig, devices } from '@playwright/test';

// SmartWeb E2E — runs against the real stack (FastAPI :8020 + Vite :5176).
//
//   npm run e2e            # headless, desktop + mobile
//   npm run e2e:ui         # interactive
//   E2E_SEED_SCALE=1 npm run e2e   # also seeds 100 tenants for the scale suite
//
// Workers are pinned to 1: the backend is a single SQLite file and the suites
// mutate the same tenant rows (AI counters, theme overrides, lock state).
const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:5176';

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.artifacts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: false,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'e2e/.report', open: 'never' }],
    ['json', { outputFile: 'e2e/.report/results.json' }],
  ],
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
      testIgnore: /responsive\.spec\.js/,
    },
    {
      name: 'mobile',
      use: { ...devices['Pixel 5'], viewport: { width: 375, height: 812 } },
      testMatch: /responsive\.spec\.js/,
    },
  ],
  webServer: {
    command: 'npm run dev',
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
