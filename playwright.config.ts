import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '*.e2e.ts',
  use: { baseURL: 'http://127.0.0.1:5183', channel: process.env.CHROME_CHANNEL || 'chromium',
    viewport: { width: 1440, height: 900 } },
  webServer: { command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5183',
    url: 'http://127.0.0.1:5183', reuseExistingServer: false },
});
