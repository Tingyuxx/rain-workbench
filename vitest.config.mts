import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@workbench/shared': path.resolve('packages/shared/src'),
      '@workbench/app-boot': path.resolve('packages/boot/app-boot/src/index.ts'),
      '@workbench/kernel': path.resolve('packages/boot/kernel/src/index.ts'),
      '@workbench/ipc': path.resolve('packages/host/ipc/src/index.ts'),
      '@workbench/storage': path.resolve('packages/host/storage/src/index.ts'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // 复用 worker，省掉每文件 ~600ms 的进程启动；测试之间不共享持久状态
    pool: 'forks',
    isolate: false,
  },
});
