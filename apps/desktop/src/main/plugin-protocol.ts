import { app, net, protocol } from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  isValidPluginId,
  resolvePluginAsset,
} from './protocol/plugin-assets';
import { isAllowedRequestOrigin } from './protocol/request-origin';

const pluginContentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

export function registerPluginProtocol(pluginsRoot: string): void {
  protocol.handle('workbench-plugin', async (request) => {
    if (
      !isAllowedRequestOrigin(request.headers.get('Origin'), {
        isPackaged: app.isPackaged,
      })
    ) {
      return new Response('Forbidden', { status: 403 });
    }
    const url = new URL(request.url);
    const pluginId = url.hostname;
    const root = pluginsRoot;

    if (!isValidPluginId(pluginId)) {
      return new Response('Not found', { status: 404 });
    }

    const filePath = resolvePluginAsset(
      path.join(root, pluginId),
      pluginId,
      request.url,
    );

    if (!filePath) {
      return new Response('Not found', { status: 404 });
    }

    const relative = path.relative(root, filePath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return new Response('Not found', { status: 404 });
    }

    try {
      const response = await net.fetch(pathToFileURL(filePath).toString());
      const headers = new Headers(response.headers);
      headers.set(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: workbench-media:; media-src workbench-media: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
      );
      const contentType =
        pluginContentTypes[path.extname(filePath).toLowerCase()];
      if (contentType) headers.set('Content-Type', contentType);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(response.body, {
        status: response.status,
        headers,
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}
