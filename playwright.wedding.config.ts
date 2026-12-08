import { defineConfig, devices } from '@playwright/test';

/**
 * Wedding-day simulation against the local Firebase emulators.
 * Never point this file at savetheday.io.
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *   FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 \
 *   WEDDING_SIM=1 \
 *   npx playwright test -c playwright.wedding.config.ts
 */
process.env.WEDDING_SIM = '1';
process.env.PLAYWRIGHT_BASE_URL = 'http://127.0.0.1:5173';

const baseURL = 'http://127.0.0.1:5173';

function isProductionHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'savetheday.io' || host.endsWith('.savetheday.io');
  } catch {
    return false;
  }
}

if (isProductionHost(baseURL)) {
  throw new Error('Refusing to start the wedding simulation against production.');
}

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: ['**/wedding-day.sim.e2e.test.ts'],
  fullyParallel: false,
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5173 --strictPort',
    url: baseURL,
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      ...process.env,
      VITE_FIREBASE_EMULATOR: '1',
    },
  },
});
