import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: path.resolve('apps/media-ui'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve('apps/desktop/resources/plugins/media-images'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve('apps/media-ui/index.html'),
    },
  },
});
