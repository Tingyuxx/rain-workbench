import path from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';

const alias = {
  '@workbench/shared': path.resolve('packages/shared/src'),
};

export default defineConfig({
  main: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: path.resolve('apps/desktop/src/main/index.ts'),
        output: { format: 'cjs', entryFileNames: 'index.js' },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: path.resolve('apps/desktop/src/preload/index.ts'),
        output: { format: 'cjs', entryFileNames: 'index.js' },
      },
    },
  },
  renderer: {
    root: path.resolve('apps/web'),
    resolve: { alias },
    plugins: [react()],
    build: {
      rollupOptions: {
        input: path.resolve('apps/web/index.html'),
      },
    },
  },
});
