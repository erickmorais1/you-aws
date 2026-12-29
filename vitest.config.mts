import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,mjs}'],
    testTimeout: 30_000,
    hookTimeout: 120_000, // a síntese da stack leva alguns segundos
  },
});
