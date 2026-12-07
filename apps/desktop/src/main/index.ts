import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  net,
  protocol,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import { fork, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import {
  ErrorCodes,
  fail,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import {
  MEDIA_SCHEME,
  mediaContentType,
  parseRange,
  resolveMediaFile,
} from './media-assets';
import {
  isValidPluginId,
  resolvePluginAsset,
} from './protocol/plugin-assets';
import { registerUpdateIpc } from './update/update-ipc';
import { UpdateService, type UpdaterLike } from './update/update-service';

const isDev = !app.isPackaged;
const projectRoot = app.getAppPath();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'workbench-plugin',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    scheme: MEDIA_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let host: ChildProcess | null = null;
let hostReady: Promise<void> | null = null;
let mainWindow: BrowserWindow | null = null;
let nextRequestId = 0;
let quitting = false;

const pending = new Map<
  string,
  {
    resolve: (value: RpcResponse) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function hostEntryPath(): string {
  return isDev
    ? path.resolve(projectRoot, 'apps/desktop-host/dist/index.js')
    : path.join(process.resourcesPath, 'host', 'index.js');
}

function pluginsRoot(): string {
  return isDev
    ? path.resolve(projectRoot, 'apps/desktop/resources/plugins')
    : path.join(process.resourcesPath, 'plugins');
}

function rejectPending(error: Error): void {
  for (const [id, waiter] of pending) {
    clearTimeout(waiter.timer);
    waiter.reject(error);
    pending.delete(id);
  }
}

function profileDirPath(): string {
  return (
    process.env.WORKBENCH_PROFILE_DIR ??
    path.join(app.getPath('userData'), 'profile')
  );
}

function startHost(): Promise<void> {
  if (hostReady) return hostReady;

  hostReady = new Promise<void>((resolve, reject) => {
    const child = fork(hostEntryPath(), [], {
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        WORKBENCH_BUNDLES_DIR: isDev
          ? path.resolve(projectRoot, 'bundles')
          : path.join(process.resourcesPath, 'bundles'),
        WORKBENCH_PROFILE_DIR: profileDirPath(),
      },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    host = child;

    let settled = false;

    const settle = (error?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => {
      settle(new Error('desktop-host 启动超时'));
      child.kill();
    }, 15000);

    child.on('message', (message: any) => {
      if (message?.type === 'ready') {
        settle();
      }

      if (message?.type === 'rpc:response') {
        const waiter = pending.get(message.response.id);
        if (!waiter) return;
        clearTimeout(waiter.timer);
        pending.delete(message.response.id);
        waiter.resolve(message.response as RpcResponse);
      }
    });

    child.on('exit', (code, signal) => {
      const wasReady = settled;
      host = null;
      hostReady = null;
      clearTimeout(timer);
      rejectPending(new Error(`desktop-host 已退出：${code ?? signal}`));
      if (!wasReady) {
        settle(new Error(`desktop-host 启动前退出：${code ?? signal}`));
      }
    });

    child.on('error', (error) => {
      host = null;
      hostReady = null;
      clearTimeout(timer);
      rejectPending(error);
      settle(error);
    });
  });

  return hostReady;
}

async function callHost(
  method: string,
  params?: unknown,
): Promise<RpcResponse> {
  await startHost();
  if (!host) {
    return fail('host', ErrorCodes.Internal, 'desktop-host 不可用');
  }

  const id = String(++nextRequestId);

  return new Promise<RpcResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`desktop-host 请求超时：${method}`));
    }, 30000);

    pending.set(id, { resolve, reject, timer });
    host!.send({ type: 'rpc', request: { id, method, params } });
  });
}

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

function registerPluginProtocol(): void {
  protocol.handle('workbench-plugin', async (request) => {
    const url = new URL(request.url);
    const pluginId = url.hostname;
    const root = pluginsRoot();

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
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: workbench-media:; media-src workbench-media: blob:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'",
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

function registerMediaProtocol(): void {
  const mediaRoot = path.join(
    profileDirPath(),
    'data',
    'media-store',
    'media',
  );

  protocol.handle(MEDIA_SCHEME, async (request) => {
    const filePath = resolveMediaFile(mediaRoot, request.url);
    if (!filePath) return new Response('Not found', { status: 404 });

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      return new Response('Not found', { status: 404 });
    }
    if (!stat.isFile()) return new Response('Not found', { status: 404 });

    const contentType = mediaContentType(filePath);
    const headers = new Headers({
      'Content-Type': contentType ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
    });

    const range = parseRange(request.headers.get('range'), stat.size);
    if (range === 'invalid') {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${stat.size}` },
      });
    }

    if (range) {
      headers.set('Content-Length', String(range.end - range.start + 1));
      headers.set(
        'Content-Range',
        `bytes ${range.start}-${range.end}/${stat.size}`,
      );
      const stream = fs.createReadStream(filePath, {
        start: range.start,
        end: range.end,
      });
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
        status: 206,
        headers,
      });
    }

    headers.set('Content-Length', String(stat.size));
    const stream = fs.createReadStream(filePath);
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream, {
      status: 200,
      headers,
    });
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: '听雨工作台',
    backgroundColor: '#f3f3f3',
    frame: false,
    thickFrame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  const notifyMaximized = (): void => {
    if (!window.isDestroyed()) {
      window.webContents.send(
        'workbench:window:maximized',
        window.isMaximized(),
      );
    }
  };
  window.on('maximize', notifyMaximized);
  window.on('unmaximize', notifyMaximized);

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  // 插件 iframe 只允许加载自定义协议资源，拒绝外部网页与脚本跳转
  window.webContents.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || event.url === 'about:blank') return;
    try {
      if (new URL(event.url).protocol !== 'workbench-plugin:') {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });
  window.once('ready-to-show', () => window.show());

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  return window;
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  registerPluginProtocol();
  registerMediaProtocol();

  autoUpdater.logger = console;
  const updateService = new UpdateService({
    updater: autoUpdater as unknown as UpdaterLike,
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
  });
  registerUpdateIpc({
    service: updateService,
    getWindow: () => mainWindow,
  });

  const isTrustedWindowSender = (
    event: IpcMainEvent | IpcMainInvokeEvent,
  ): boolean =>
    !!mainWindow &&
    !mainWindow.isDestroyed() &&
    event.senderFrame === mainWindow.webContents.mainFrame;

  ipcMain.on('workbench:window:minimize', (event) => {
    if (isTrustedWindowSender(event)) mainWindow?.minimize();
  });
  ipcMain.on('workbench:window:toggle-maximize', (event) => {
    if (!isTrustedWindowSender(event) || !mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('workbench:window:close', (event) => {
    if (isTrustedWindowSender(event)) mainWindow?.close();
  });
  ipcMain.handle('workbench:window:is-maximized', (event) => {
    if (!isTrustedWindowSender(event)) {
      throw new Error('unauthorized sender');
    }
    return mainWindow?.isMaximized() ?? false;
  });

  ipcMain.handle(
    'workbench:invoke',
    async (event, method: string, params?: unknown) => {
      if (!mainWindow || event.senderFrame !== mainWindow.webContents.mainFrame) {
        return fail('unknown', ErrorCodes.InvalidRequest, 'unauthorized sender');
      }

      if (typeof method !== 'string' || method.length === 0) {
        return fail('unknown', ErrorCodes.InvalidRequest, 'invalid method');
      }

      try {
        return await callHost(method, params);
      } catch (error) {
        return fail(
          'unknown',
          ErrorCodes.Internal,
          error instanceof Error ? error.message : String(error),
        );
      }
    },
  );

  try {
    await startHost();
  } catch (error) {
    console.error('[main] desktop-host 启动失败：', error);
  }

  mainWindow = createWindow();

  if (app.isPackaged) {
    setTimeout(() => {
      updateService.check().catch((error) => {
        console.error('[update] 自动检查更新失败：', error);
      });
    }, 5000);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (quitting) return;
  quitting = true;
  host?.send({ type: 'shutdown' });
  setTimeout(() => {
    host?.kill();
    host = null;
  }, 1500);
});
