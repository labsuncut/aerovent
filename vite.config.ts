/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative asset paths so the same build works at a domain root and under /aerovent/ on GitHub Pages.
  base: './',
  plugins: [react()],
  server: { port: 5183, strictPort: true },
  preview: { port: 5184, strictPort: true },
  test: {
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
  },
});
