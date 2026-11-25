import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    // Let the OS choose a port so parallel Studio worktrees test their own build.
    command: 'pnpm preview --port 0',
    wait: {
      stdout:
        /Local:\s+(?<playwright_test_base_url>http:\/\/127\.0\.0\.1:\d+\/)/,
    },
  },
});
