import path from 'node:path';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'apps/desktop-host/src/index.ts' },
  outDir: 'apps/desktop-host/dist',
  format: ['cjs'],
  target: 'node22',
  platform: 'node',
  bundle: true,
  splitting: false,
  clean: true,
  sourcemap: true,
  noExternal: ['cordis', 'cosmokit', '@standard-schema/spec', 'zod'],
  esbuildOptions(options) {
    options.alias = {
      '@workbench/kernel': path.resolve('packages/boot/kernel/src/index.ts'),
      '@workbench/ipc': path.resolve('packages/host/ipc/src/index.ts'),
      '@workbench/shared': path.resolve('packages/shared/src'),
    };
  },
});
