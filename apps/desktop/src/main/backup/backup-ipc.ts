import path from 'node:path';
import {
  app,
  dialog,
  ipcMain,
  shell,
  type BrowserWindow,
  type IpcMainInvokeEvent,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from 'electron';
import {
  RESTORABLE_BACKUP_MODULES,
  type BackupModuleId,
} from '@workbench/shared/backup/backup';
import type { BackupService } from './backup-service';

interface RegisterBackupIpcOptions {
  service: BackupService;
  getWindow: () => BrowserWindow | null;
}

/** 解析并校验部分恢复的模块参数；未传则返回 undefined（完整恢复）。 */
function parseRestoreModules(
  input: { modules?: unknown } | undefined,
): BackupModuleId[] | undefined {
  if (input?.modules === undefined) return undefined;
  if (!Array.isArray(input.modules)) {
    throw new Error('modules 参数无效');
  }
  const modules = input.modules.filter(
    (id): id is BackupModuleId =>
      typeof id === 'string' &&
      RESTORABLE_BACKUP_MODULES.includes(id as BackupModuleId),
  );
  if (modules.length !== input.modules.length) {
    throw new Error('包含不支持部分恢复的模块');
  }
  if (modules.length === 0) {
    throw new Error('请至少选择一个恢复模块');
  }
  return modules;
}

export function registerBackupIpc({
  service,
  getWindow,
}: RegisterBackupIpcOptions): void {
  const isTrusted = (event: IpcMainInvokeEvent): boolean => {
    const window = getWindow();
    return (
      window !== null &&
      !window.isDestroyed() &&
      event.senderFrame === window.webContents.mainFrame
    );
  };

  const handle = (
    channel: string,
    action: (params?: unknown) => unknown,
  ): void => {
    ipcMain.handle(channel, (event, params) => {
      if (!isTrusted(event)) {
        throw new Error('unauthorized sender');
      }
      return action(params);
    });
  };

  handle('workbench:backup:get-state', () => service.getView());

  handle('workbench:backup:dashboard', () => service.dashboard());

  handle('workbench:backup:create', () => service.create('manual'));

  handle('workbench:backup:set-enabled', (params) => {
    const enabled = (params as { enabled?: unknown } | undefined)?.enabled;
    if (typeof enabled !== 'boolean') {
      throw new Error('缺少 enabled 参数');
    }
    return service.setEnabled(enabled);
  });

  handle('workbench:backup:update-settings', (params) => {
    const input = (params ?? {}) as {
      retainDaily?: unknown;
      retainWeekly?: unknown;
      retainMonthly?: unknown;
      autoDelayMs?: unknown;
      mediaMode?: unknown;
      staleAlertDays?: unknown;
      drillEnabled?: unknown;
      drillIntervalDays?: unknown;
    };
    const patch: {
      retainDaily?: number;
      retainWeekly?: number;
      retainMonthly?: number;
      autoDelayMs?: number;
      mediaMode?: 'all' | 'no-videos' | 'data-only';
      staleAlertDays?: number;
      drillEnabled?: boolean;
      drillIntervalDays?: number;
    } = {};
    if (typeof input.retainDaily === 'number') {
      patch.retainDaily = input.retainDaily;
    }
    if (typeof input.retainWeekly === 'number') {
      patch.retainWeekly = input.retainWeekly;
    }
    if (typeof input.retainMonthly === 'number') {
      patch.retainMonthly = input.retainMonthly;
    }
    if (typeof input.autoDelayMs === 'number') {
      patch.autoDelayMs = input.autoDelayMs;
    }
    if (
      input.mediaMode === 'all' ||
      input.mediaMode === 'no-videos' ||
      input.mediaMode === 'data-only'
    ) {
      patch.mediaMode = input.mediaMode;
    }
    if (typeof input.staleAlertDays === 'number') {
      patch.staleAlertDays = input.staleAlertDays;
    }
    if (typeof input.drillEnabled === 'boolean') {
      patch.drillEnabled = input.drillEnabled;
    }
    if (typeof input.drillIntervalDays === 'number') {
      patch.drillIntervalDays = input.drillIntervalDays;
    }
    return service.updateStrategy(patch);
  });

  handle('workbench:backup:cancel', () => {
    service.cancelCreate();
    return { ok: true };
  });

  handle('workbench:backup:verify', (params) => {
    const backupPath = (params as { path?: unknown } | undefined)?.path;
    if (typeof backupPath !== 'string' || !backupPath) {
      throw new Error('缺少备份路径');
    }
    return service.maintenance.verify(backupPath);
  });

  handle('workbench:backup:preview', () => service.previewBackup());

  handle('workbench:backup:preview-cleanup', () => service.previewCleanup());

  handle('workbench:backup:delete', (params) => {
    const backupPath = (params as { path?: unknown } | undefined)?.path;
    if (typeof backupPath !== 'string' || !backupPath) {
      throw new Error('缺少备份路径');
    }
    return service.deleteBackup(backupPath);
  });

  handle('workbench:backup:open-backup-folder', async (params) => {
    const backupPath = (params as { path?: unknown } | undefined)?.path;
    if (typeof backupPath !== 'string' || !backupPath) {
      throw new Error('缺少备份路径');
    }
    const resolved = await service.backupFolderPath(backupPath);
    if (process.env.WORKBENCH_E2E === '1') return { ok: true, opened: false };
    const message = await shell.openPath(resolved);
    if (message) throw new Error(message);
    return { ok: true, opened: true };
  });

  handle('workbench:backup:drill', () => service.maintenance.runDrill());

  handle('workbench:backup:choose-target', async () => {
    if (process.env.WORKBENCH_E2E === '1') return service.getView();
    const window = getWindow();
    const result = window
      ? await dialog.showOpenDialog(window, {
          title: '选择备份文件夹',
          properties: ['openDirectory', 'createDirectory'],
        })
      : await dialog.showOpenDialog({
          title: '选择备份文件夹',
          properties: ['openDirectory', 'createDirectory'],
        });
    const chosen = result.canceled ? undefined : result.filePaths[0];
    return chosen ? service.setTargetDir(chosen) : service.getView();
  });

  handle('workbench:backup:open-folder', async () => {
    if (process.env.WORKBENCH_E2E === '1') return { ok: true, opened: false };
    const message = await shell.openPath(await service.targetDir());
    if (message) throw new Error(message);
    return { ok: true, opened: true };
  });

  handle('workbench:backup:restore-diff', (params) => {
    const input = params as { path?: unknown; modules?: unknown } | undefined;
    const backupDir = input?.path;
    if (typeof backupDir !== 'string' || !backupDir) {
      throw new Error('缺少备份路径');
    }
    return service.previewRestore(backupDir, parseRestoreModules(input));
  });

  handle('workbench:backup:restore', async (params) => {
    const input = params as { path?: unknown; modules?: unknown } | undefined;
    const backupDir = input?.path;
    if (typeof backupDir !== 'string' || !backupDir) {
      throw new Error('缺少备份路径');
    }
    const modules = parseRestoreModules(input);
    await service.prepareRestore(backupDir, modules);
    if (process.env.WORKBENCH_E2E === '1') {
      return { ok: true, restartRequired: true, relaunched: false };
    }
    app.relaunch();
    app.quit();
    return { ok: true, restartRequired: true, relaunched: true };
  });

  handle('workbench:backup:operations-list', () => service.operations.list());

  handle('workbench:backup:operations-restore', async (params) => {
    const snapshotPath = (params as { path?: unknown } | undefined)?.path;
    if (typeof snapshotPath !== 'string' || !snapshotPath) {
      throw new Error('缺少快照路径');
    }
    await service.operations.restore(snapshotPath);
    if (process.env.WORKBENCH_E2E === '1') {
      return { ok: true, restartRequired: true, relaunched: false };
    }
    app.relaunch();
    app.quit();
    return { ok: true, restartRequired: true, relaunched: true };
  });

  handle('workbench:backup:operations-delete', async (params) => {
    const snapshotPath = (params as { path?: unknown } | undefined)?.path;
    if (typeof snapshotPath !== 'string' || !snapshotPath) {
      throw new Error('缺少快照路径');
    }
    await service.operations.remove(snapshotPath);
    return { ok: true };
  });

  handle('workbench:backup:operations-open-folder', async (params) => {
    const snapshotPath = (params as { path?: unknown } | undefined)?.path;
    if (typeof snapshotPath !== 'string' || !snapshotPath) {
      throw new Error('缺少快照路径');
    }
    const resolved = service.operations.folderPath(snapshotPath);
    if (process.env.WORKBENCH_E2E === '1') return { ok: true, opened: false };
    const message = await shell.openPath(resolved);
    if (message) throw new Error(message);
    return { ok: true, opened: true };
  });

  handle('workbench:backup:export-package', async (params) => {
    const input = params as { path?: unknown } | undefined;
    const backupPath = input?.path;
    if (typeof backupPath !== 'string' || !backupPath) {
      throw new Error('缺少备份路径');
    }
    // 生产环境一律走系统保存对话框，拒绝渲染层指定任意目标路径。
    let dest =
      process.env.WORKBENCH_E2E === '1'
        ? process.env.WORKBENCH_PACKAGE_EXPORT_PATH
        : undefined;
    if (!dest) {
      const window = getWindow();
      const options: SaveDialogOptions = {
        title: '导出备份整包',
        defaultPath: `听雨工作台备份-${path.basename(backupPath)}.zip`,
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
      };
      const result = window
        ? await dialog.showSaveDialog(window, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return { ok: false };
      dest = result.filePath;
    }
    await service.packages.export(backupPath, dest);
    return { ok: true, path: dest };
  });

  handle('workbench:backup:import-package', async () => {
    // 生产环境一律走系统打开对话框，不接受渲染层指定 zip 路径。
    let zipPath =
      process.env.WORKBENCH_E2E === '1'
        ? process.env.WORKBENCH_PACKAGE_IMPORT_PATH
        : undefined;
    if (!zipPath) {
      const window = getWindow();
      const options: OpenDialogOptions = {
        title: '导入备份整包',
        properties: ['openFile'],
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
      };
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false };
      }
      zipPath = result.filePaths[0];
    }
    const view = await service.packages.import(zipPath);
    return { ok: true, view };
  });

  handle('workbench:backup:package-cancel', () => {
    service.packages.cancel();
    return { ok: true };
  });

  service.subscribe((view) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    try {
      window.webContents.send('workbench:backup:state', view);
    } catch (error) {
      console.error('[backup] 推送状态失败：', error);
    }
  });

  service.subscribeProgress((progress) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    try {
      window.webContents.send('workbench:backup:progress', progress);
    } catch (error) {
      console.error('[backup] 推送进度失败：', error);
    }
  });

  service.packages.subscribe((progress) => {
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    try {
      window.webContents.send('workbench:backup:package-progress', progress);
    } catch (error) {
      console.error('[backup] 推送整包进度失败：', error);
    }
  });
}
