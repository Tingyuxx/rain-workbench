import path from 'node:path';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'apps/desktop-host/src/index.ts',
    'echo-worker': 'apps/desktop-host/src/echo-worker.ts',
  },
  outDir: 'apps/desktop-host/dist',
  format: ['cjs'],
  target: 'node24',
  platform: 'node',
  bundle: true,
  splitting: false,
  clean: true,
  sourcemap: true,
  external: ['node:sqlite'],
  noExternal: ['cordis', 'cosmokit', '@standard-schema/spec', 'zod', 'yaml'],
  esbuildOptions(options) {
    options.alias = {
      '@workbench/app-boot': path.resolve('packages/boot/app-boot/src/index.ts'),
      '@workbench/kernel': path.resolve('packages/boot/kernel/src/index.ts'),
      '@workbench/ipc': path.resolve('packages/host/ipc/src/index.ts'),
      '@workbench/storage': path.resolve('packages/host/storage/src/index.ts'),
      '@workbench/shared': path.resolve('packages/shared/src'),
    };
  },
});
