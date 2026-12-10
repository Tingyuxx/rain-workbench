import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  protocol,
  safeStorage,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import { fork, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import {
  ErrorCodes,
  fail,
  type RpcResponse,
} from '@workbench/shared/protocol/envelope';
import { MEDIA_SCHEME } from './media-assets';
import { handleLocalMedia, LOCAL_MEDIA_METHODS } from './media-local';
import { handleLocalNav, LOCAL_NAV_METHODS } from './navigation-local';
import { handleLocalAi, LOCAL_AI_METHODS } from './ai/ai-local';
import { SecretStore } from './ai/ai-secret';
import {
  createChatService,
  LOCAL_AI_CHAT_METHODS,
  type ChatService,
} from './ai/chat-service';
import { AiSessionStore } from './ai/session-store';
import { registerMediaProtocol } from './media-protocol';
import { registerPluginProtocol } from './plugin-protocol';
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
let chatService: ChatService | null = null;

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

function mediaRootPath(): string {
  return path.join(profileDirPath(), 'data', 'media-store', 'media');
}

function aiSecretDir(): string {
  return path.join(app.getPath('userData'), 'ai');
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

function createWindow(): BrowserWindow {
  // E2E 模式：窗口移到屏幕外、不激活、不进任务栏，避免打扰用户
  const hidden = process.env.WORKBENCH_E2E === '1';
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    ...(hidden ? { x: -32000, y: -32000 } : {}),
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
  window.once('ready-to-show', () => {
    if (hidden) {
      window.setSkipTaskbar(true);
      window.showInactive();
      return;
    }
    window.show();
  });

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  return window;
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  registerPluginProtocol(pluginsRoot());
  registerMediaProtocol(mediaRootPath());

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

  chatService = createChatService({
    callHost,
    secret: new SecretStore(safeStorage, aiSecretDir()),
    sessions: new AiSessionStore(
      path.join(profileDirPath(), 'data', 'ai-core', 'sessions'),
    ),
    emit: (event) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        mainWindow.webContents.send('workbench:ai:stream', event);
      } catch (error) {
        console.error('[ai] 推送事件失败：', error);
      }
    },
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
        if (LOCAL_MEDIA_METHODS.has(method)) {
          return await handleLocalMedia(method, params, mediaRootPath());
        }
        if (LOCAL_NAV_METHODS.has(method)) {
          return await handleLocalNav(method, params);
        }
        if (LOCAL_AI_METHODS.has(method)) {
          return await handleLocalAi(method, params, {
            callHost,
            secret: new SecretStore(safeStorage, aiSecretDir()),
          });
        }
        if (LOCAL_AI_CHAT_METHODS.has(method)) {
          if (!chatService) {
            return fail('main', ErrorCodes.Internal, 'AI 服务不可用');
          }
          return await chatService.handle(method, params);
        }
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
