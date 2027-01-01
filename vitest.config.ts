import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    isolate: true,
    testTimeout: 10000,
    include: ['src/__tests__/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/.codef-backups/**', '**/.next/**', '**/dist/**'],
  },
});