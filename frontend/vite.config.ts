/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

// Dev server on 5173 only. /api (JSON) and /auth (login, logout: full-page navigations) are proxied to API_TARGET: by default the Flask
// test port 8765 (start it with `npm run dev:live`). Pointing it at a running app (API_TARGET=http://127.0.0.1:8080) is the user's explicit
// choice: writes then hit THAT app's data.
const API_TARGET = process.env.API_TARGET ?? 'http://127.0.0.1:8765';
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/app/' : '/',
  plugins: [react(), tailwindcss()],
  // `@legacy/<file>.js` = the pure legacy modules in static/js/src (smart templates, priority defaults ...), imported UNCHANGED.
  // Lives OUTSIDE frontend/: the Docker UI stage must copy static/js/src next to frontend/ (see the Phase 5 section of src/data/README.md).
  resolve: { alias: { '@legacy': fileURLToPath(new URL('../static/js/src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    fs: { allow: ['..'] },
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/auth': { target: API_TARGET, changeOrigin: false },
      // The default report cover (data/defaultCover.ts fetches /assets/cover.png as a data URL, like the legacy page).
      '/assets': { target: API_TARGET, changeOrigin: false },
    },
  },
  preview: { port: 5173, strictPort: true, host: '127.0.0.1' },
  build: { outDir: 'dist', sourcemap: false, target: 'es2022' },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
    // designRules.test.ts runs ESLint inside the test; it needs ~10 s under parallel load.
    testTimeout: 30000,
  },
}));
