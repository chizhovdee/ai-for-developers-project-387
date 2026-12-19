import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser',
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: 0,
  reporter:
    process.env['BROWSER_EVIDENCE'] === 'true'
      ? [
          ['list'],
          ['html', { open: 'never' }],
          ['json', { outputFile: 'playwright-report/results.json' }],
        ]
      : 'list',
  use: {
    browserName: 'chromium',
    trace: process.env['BROWSER_EVIDENCE'] === 'true' ? 'on' : 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
