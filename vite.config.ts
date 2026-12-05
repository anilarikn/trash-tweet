import { defineConfig } from 'vitest/config';

// Dev server: serves the playground (/playground/) and the popup (/src/popup/)
// with a localStorage-backed storage shim. The extension itself is built by
// scripts/build.mjs.
export default defineConfig({
  root: '.',
  publicDir: 'public',
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
  },
});
