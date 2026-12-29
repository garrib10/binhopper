/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // The React app calls /api/...; in development Vite forwards it to FastAPI.
    // `vite preview` reuses this proxy. The system tests point it at their own API port.
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8000' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'proxy.test.ts', 'test/**/*.test.ts'],
    coverage: {  // npm run coverage; shown on each PR, never fails one (#305)
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'proxy.ts'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test-setup.ts', 'src/api-types.ts', 'src/main.tsx', 'src/**/*.d.ts'],
      reporter: ['text', 'json-summary', 'json'],
    },
  },
});
