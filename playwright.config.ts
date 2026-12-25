import { defineConfig, devices } from '@playwright/test';

const iphone = {
  ...devices['iPhone 13'],
  browserName: 'webkit' as const,
  deviceScaleFactor: 1,
  viewport: { width: 390, height: 844 },
};

const desktop = {
  ...devices['Desktop Chrome'],
  // The separate headless shell crashes when a tap moves between the Owner and Provider pages. Full Chromium does not.
  channel: 'chromium',
  viewport: { width: 1280, height: 800 },
};

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    port: 4173,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: 'iphone-webkit', use: iphone },
    { name: 'desktop-chromium', use: desktop },
  ],
});
