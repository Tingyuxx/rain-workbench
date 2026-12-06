import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@workbench/shared': path.resolve('packages/shared/src'),
      '@workbench/kernel': path.resolve('packages/boot/kernel/src/index.ts'),
      '@workbench/ipc': path.resolve('packages/host/ipc/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
