import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  workers: 4,
  fullyParallel: true,
  forbidOnly: true,
  reporter: 'list',
  use: { actionTimeout: 8_000 },
});
