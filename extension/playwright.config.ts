import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  workers: 4,
  fullyParallel: true,
  forbidOnly: true,
  reporter: 'list',
  use: { actionTimeout: 8_000 },
  // Full-size libraries take most of a computer, and some of these tests measure time. So they run last, one at a time.
  // The pattern is matched against the project's name as well, so that must not have full-size in it.
  projects: [
    { name: 'quick', grepInvert: /full-size/ },
    { name: 'large', grep: /full-size/, workers: 1, dependencies: ['quick'] },
  ],
});
