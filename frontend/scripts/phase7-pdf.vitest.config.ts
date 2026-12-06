import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Config used ONLY by scripts/check-phase7-pdf.py to run scripts/lib/phase7-pdf-build.vitest.ts (kept apart from vite.config.ts so `npm test` never runs it).
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  resolve: { alias: { '@legacy': fileURLToPath(new URL('../../static/js/src', import.meta.url)) } },
  test: {
    environment: 'node',
    globals: true,
    include: ['scripts/lib/phase7-pdf-build.vitest.ts'],
    css: false,
    testTimeout: 120000,
  },
});
