import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: path.resolve('apps/habits-ui'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve('apps/desktop/resources/plugins/habits-ui'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve('apps/habits-ui/index.html'),
    },
  },
});
