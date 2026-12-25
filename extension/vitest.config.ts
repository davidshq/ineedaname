import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

export default defineConfig({
  plugins: [WxtVitest()],
  test: { include: ['src/**/*.test.ts', 'tests/support/**/*.test.ts', 'tools/**/*.test.ts'] },
});
