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
    plugins: [
      react(),
      {
        // 生产 CSP 保持严格；仅开发服务器为 React HMR 放开 inline 与 localhost
        name: 'dev-csp-relax',
        apply: 'serve',
        transformIndexHtml(html: string) {
          return html
            .replace("script-src 'self';", "script-src 'self' 'unsafe-inline';")
            .replace(
              "connect-src 'self';",
              "connect-src 'self' ws://localhost:* http://localhost:*;",
            );
        },
      },
    ],
    build: {
      rollupOptions: {
        input: path.resolve('apps/web/index.html'),
      },
    },
  },
});
