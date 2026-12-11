import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', timeout: 90_000, workers: 1,
  use: { baseURL: 'http://127.0.0.1:3000', channel: 'chrome', trace: 'off', screenshot: 'off' },
  reporter: 'list',
});
