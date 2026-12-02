/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Dev server on 5173 only. /api (JSON) and /auth (login, logout: full-page navigations) are proxied to the Flask test port (8765), never 8080.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/app/' : '/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api': { target: 'http://127.0.0.1:8765', changeOrigin: false },
      '/auth': { target: 'http://127.0.0.1:8765', changeOrigin: false },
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
