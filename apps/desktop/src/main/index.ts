import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  protocol,
  safeStorage,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import path from 'node:path';
import { ErrorCodes, fail } from '@workbench/shared/protocol/envelope';
import { MEDIA_SCHEME } from './media-assets';
import { handleLocalMedia, LOCAL_MEDIA_METHODS } from './media-local';
import { handleLocalNav, LOCAL_NAV_METHODS } from './navigation-local';
import { createAiIpc, type AiIpc } from './ai/ai-ipc';
import {
  aiSecretDir,
  hostEntryPath,
  mediaRootPath,
  pluginsRoot,
  profileDirPath,
} from './profile-paths';
import { registerMediaProtocol } from './media-protocol';
import { registerPluginProtocol } from './plugin-protocol';
import { registerUpdateIpc } from './update/update-ipc';
import { registerBackup } from './backup/backup-bootstrap';
import { restoreOnStartup } from './backup/backup-restore-startup';
import type { BackupService } from './backup/backup-service';
import {
  callHost,
  initHost,
  shutdownHost,
  startHost,
  startHostRequest,
} from './host-client';
import { createUpdateScheduler } from './update/update-scheduler';
import { createUpdateService } from './update/create-update-service';

const isDev = !app.isPackaged;
const projectRoot = app.getAppPath();

// 单实例锁按 profile 隔离：E2E 会并行启动多个实例，不能互相抢占。
// userData 只在显式指定 profile 时改到该目录，生产默认路径不变。
if (process.env.WORKBENCH_PROFILE_DIR) {
  app.setPath('userData', path.resolve(process.env.WORKBENCH_PROFILE_DIR));
}
const hasSingleInstanceLock = app.requestSingleInstanceLock();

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

let mainWindow: BrowserWindow | null = null;
let quitting = false;
let waitingForBackup = false;
let aiIpc: AiIpc | null = null;
let backupService: BackupService | null = null;

initHost({
  hostEntry: hostEntryPath(isDev, projectRoot),
  bundlesDir: isDev
    ? path.resolve(projectRoot, 'bundles')
    : path.join(process.resourcesPath, 'bundles'),
  profileDir: profileDirPath(),
});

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
      // E2E 窗口离屏且非激活，关闭后台节流，避免计时器被降频放大时序抖动
      ...(hidden ? { backgroundThrottling: false } : {}),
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

  window.webContents.on(
    'did-fail-load',
    (_event, code, description) => {
      if (code === -3) return; // 正常导航取消
      console.error('[main] 界面加载失败：', code, description);
      dialog.showErrorBox(
        '界面加载失败',
        `无法加载应用界面（${code}）：${description}\n请重启应用。`,
      );
    },
  );

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  return window;
}

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  Menu.setApplicationMenu(null);
  // 若上次请求了恢复备份，必须在宿主/更新服务读写数据之前完成替换
  await restoreOnStartup(profileDirPath(), {
    showError: (message) => {
      console.error('[backup]', message);
      // E2E 下不弹阻塞式对话框，避免卡住启动
      if (process.env.WORKBENCH_E2E !== '1') {
        dialog.showErrorBox('恢复备份失败', message);
      }
    },
  });
  registerPluginProtocol(pluginsRoot(isDev, projectRoot));
  registerMediaProtocol(mediaRootPath());

  const updateE2E =
    process.env.WORKBENCH_UPDATE_E2E === '1' && !app.isPackaged;
  const updateService = await createUpdateService({
    profileDir: profileDirPath(),
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged || updateE2E,
    e2e: updateE2E,
  });
  registerUpdateIpc({
    service: updateService,
    getWindow: () => mainWindow,
  });

  backupService = registerBackup({
    profileDir: profileDirPath(),
    appVersion: app.getVersion(),
    callHostStream: (method, params, opts) =>
      startHostRequest(
        method,
        params,
        opts.timeoutMs ?? 30000,
        opts.onProgress,
      ),
    getWindow: () => mainWindow,
  });

  aiIpc = createAiIpc({
    callHost,
    safeStorage,
    secretDir: aiSecretDir(),
    sessionsDir: path.join(profileDirPath(), 'data', 'ai-core', 'sessions'),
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
      if (!isTrustedWindowSender(event)) {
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
        if (method.startsWith('ai.')) {
          if (!aiIpc) {
            return fail('main', ErrorCodes.Internal, 'AI 服务不可用');
          }
          const aiResponse = await aiIpc.handle(method, params);
          return (
            aiResponse ??
            fail(
              'main',
              ErrorCodes.MethodNotFound,
              `unknown method: ${method}`,
            )
          );
        }
        // 备份只允许经专用 IPC（workbench:backup:*）调用，禁止渲染层绕过
        // BackupService 直接触发宿主备份
        if (method.startsWith('backup.')) {
          return fail(
            'main',
            ErrorCodes.MethodNotFound,
            `unknown method: ${method}`,
          );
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

  // 先显示窗口，宿主在后台启动；渲染层调用会通过 callHost 等待就绪，
  // 避免最坏 15s 的白屏/假死。
  mainWindow = createWindow();

  try {
    await startHost();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[main] desktop-host 启动失败：', error);
    dialog.showErrorBox(
      '宿主启动失败',
      `本地服务未能启动：\n${message}\n\n部分功能将不可用，请重启应用。`,
    );
    mainWindow?.webContents.send('workbench:host:failed', message);
  }

  if (app.isPackaged && !updateE2E) {
    const maybeCheck = createUpdateScheduler(updateService);
    app.on('browser-window-focus', maybeCheck);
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

app.on('before-quit', (event) => {
  if (quitting) return;
  // 备份进行中：先等它结束（最多 60 秒），避免半截快照与残留临时目录。
  if (!waitingForBackup && backupService?.isBusy()) {
    waitingForBackup = true;
    event.preventDefault();
    void backupService.waitIdle(60000).finally(() => app.quit());
    return;
  }
  quitting = true;
  shutdownHost();
});
