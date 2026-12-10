import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: path.resolve('apps/finance-ui'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve('apps/desktop/resources/plugins/finance-ui'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve('apps/finance-ui/index.html'),
    },
  },
});
