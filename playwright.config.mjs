import { defineConfig, devices } from '@playwright/test';

// UI smoke tests against the static kiosk page (no bridge, simulated board).
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1280, height: 720 }, // Pi kiosk baseline
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', testIgnore: /touch\.spec/, use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    // real taps on a phone-sized touch screen, plus a fake bridge for disconnect / reconnect
    { name: 'touch', testMatch: /touch\.spec/, use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'python3 -m http.server 4173 --bind 127.0.0.1 -d web',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
  },
});
