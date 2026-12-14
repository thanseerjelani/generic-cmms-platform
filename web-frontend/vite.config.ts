import { fileURLToPath, URL } from 'node:url';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],

  resolve: {
    alias: {
      // '@/' maps to 'src/' — matches the paths in tsconfig.json
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },

  server: {
    port: 3000,
    host: true,
    // Proxy API and health requests through the Nginx API Gateway during local development.
    // Browser -> Vite Proxy (:3000) -> Nginx Gateway (127.0.0.1:8080) -> Services
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },

  // ── Vitest configuration ───────────────────────────────────────────────────
  test: {
    // Use jsdom so React components can be rendered in tests.
    environment: 'jsdom',
    // Import global test utilities automatically (expect, vi, describe, etc.)
    globals: true,
    // Run the setup file before each test suite.
    setupFiles: ['./tests/setup.ts'],
    // Process CSS so Tailwind utility class names don't cause import errors.
    css: true,
    // Coverage provider
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['tests/**', 'src/main.tsx', '**/*.d.ts'],
    },
  },
});
