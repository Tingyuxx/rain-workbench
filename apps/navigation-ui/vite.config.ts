import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: path.resolve('apps/navigation-ui'),
  base: './',
  plugins: [react()],
  build: {
    outDir: path.resolve('apps/desktop/resources/plugins/navigation-ui'),
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve('apps/navigation-ui/index.html'),
    },
  },
});
