import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  UpdatePreferences,
  UpdateState,
} from '@workbench/shared/update/update';
import type { AiStreamEvent } from '@workbench/shared/ai/chat';
import type { BackupDashboardData } from '@workbench/shared/backup/dashboard';
import type {
  BackupCleanupPreview,
  BackupDrillResult,
  BackupModuleId,
  BackupPreviewStats,
  BackupPackageProgress,
  BackupProgress,
  BackupView,
  OperationSnapshotSummary,
  RestoreDiffSummary,
} from '@workbench/shared/backup/backup';

const update = {
  getState: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:get-state'),
  check: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:check'),
  download: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:download'),
  retryDownload: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:retry-download'),
  pause: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:pause'),
  resume: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:resume'),
  cancelDownload: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:cancel-download'),
  install: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:install'),
  installOnQuit: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:install-on-quit'),
  setPreferences: (
    patch: Partial<UpdatePreferences>,
  ): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:set-preferences', patch),
  snooze: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:snooze'),
  skipVersion: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:skip'),
  unskip: (): Promise<UpdateState> =>
    ipcRenderer.invoke('workbench:update:unskip'),
  openRelease: (options?: { current?: boolean }): Promise<unknown> =>
    ipcRenderer.invoke('workbench:update:open-release', options),
  onState: (listener: (state: UpdateState) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, state: UpdateState): void => {
      listener(state);
    };
    ipcRenderer.on('workbench:update:state', handler);
    return () => {
      ipcRenderer.removeListener('workbench:update:state', handler);
    };
  },
};

const windowControls = {
  minimize: (): void => {
    ipcRenderer.send('workbench:window:minimize');
  },
  toggleMaximize: (): void => {
    ipcRenderer.send('workbench:window:toggle-maximize');
  },
  close: (): void => {
    ipcRenderer.send('workbench:window:close');
  },
  isMaximized: (): Promise<boolean> =>
    ipcRenderer.invoke('workbench:window:is-maximized'),
  onMaximizedChange: (
    listener: (maximized: boolean) => void,
  ): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      maximized: boolean,
    ): void => {
      listener(maximized);
    };
    ipcRenderer.on('workbench:window:maximized', handler);
    return () => {
      ipcRenderer.removeListener('workbench:window:maximized', handler);
    };
  },
};

const backup = {
  getState: (): Promise<BackupView> =>
    ipcRenderer.invoke('workbench:backup:get-state'),
  dashboard: (): Promise<BackupDashboardData> =>
    ipcRenderer.invoke('workbench:backup:dashboard'),
  create: (): Promise<BackupView> =>
    ipcRenderer.invoke('workbench:backup:create'),
  setEnabled: (enabled: boolean): Promise<BackupView> =>
    ipcRenderer.invoke('workbench:backup:set-enabled', { enabled }),
  updateSettings: (patch: {
    retainDaily?: number;
    retainWeekly?: number;
    retainMonthly?: number;
    autoDelayMs?: number;
    mediaMode?: 'all' | 'no-videos' | 'data-only';
    staleAlertDays?: number;
    drillEnabled?: boolean;
    drillIntervalDays?: number;
  }): Promise<BackupView> =>
    ipcRenderer.invoke('workbench:backup:update-settings', patch),
  chooseTarget: (): Promise<BackupView> =>
    ipcRenderer.invoke('workbench:backup:choose-target'),
  openFolder: (): Promise<{ ok: boolean; opened: boolean }> =>
    ipcRenderer.invoke('workbench:backup:open-folder'),
  restore: (
    backupPath: string,
    modules?: BackupModuleId[],
  ): Promise<{ ok: boolean; restartRequired: boolean; relaunched: boolean }> =>
    ipcRenderer.invoke('workbench:backup:restore', {
      path: backupPath,
      modules,
    }),
  previewRestore: (
    backupPath: string,
    modules?: BackupModuleId[],
  ): Promise<RestoreDiffSummary> =>
    ipcRenderer.invoke('workbench:backup:restore-diff', {
      path: backupPath,
      modules,
    }),
  listOperations: (): Promise<OperationSnapshotSummary[]> =>
    ipcRenderer.invoke('workbench:backup:operations-list'),
  restoreOperation: (
    snapshotPath: string,
  ): Promise<{ ok: boolean; restartRequired: boolean; relaunched: boolean }> =>
    ipcRenderer.invoke('workbench:backup:operations-restore', {
      path: snapshotPath,
    }),
  deleteOperation: (snapshotPath: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('workbench:backup:operations-delete', {
      path: snapshotPath,
    }),
  openOperationFolder: (
    snapshotPath: string,
  ): Promise<{ ok: boolean; opened: boolean }> =>
    ipcRenderer.invoke('workbench:backup:operations-open-folder', {
      path: snapshotPath,
    }),
  exportPackage: (backupPath: string): Promise<{ ok: boolean; path?: string }> =>
    ipcRenderer.invoke('workbench:backup:export-package', { path: backupPath }),
  importPackage: (): Promise<{ ok: boolean; view?: BackupView }> =>
    ipcRenderer.invoke('workbench:backup:import-package'),
  cancelPackage: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('workbench:backup:package-cancel'),
  onPackageProgress: (
    listener: (progress: BackupPackageProgress) => void,
  ): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      progress: BackupPackageProgress,
    ): void => {
      listener(progress);
    };
    ipcRenderer.on('workbench:backup:package-progress', handler);
    return () => {
      ipcRenderer.removeListener('workbench:backup:package-progress', handler);
    };
  },
  cancel: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('workbench:backup:cancel'),
  verify: (
    backupPath: string,
  ): Promise<{ ok: boolean; files: number; databases: number; error?: string }> =>
    ipcRenderer.invoke('workbench:backup:verify', { path: backupPath }),
  preview: (): Promise<BackupPreviewStats> =>
    ipcRenderer.invoke('workbench:backup:preview'),
  deleteBackup: (backupPath: string): Promise<BackupView> =>
    ipcRenderer.invoke('workbench:backup:delete', { path: backupPath }),
  openBackupFolder: (
    backupPath: string,
  ): Promise<{ ok: boolean; opened: boolean }> =>
    ipcRenderer.invoke('workbench:backup:open-backup-folder', {
      path: backupPath,
    }),
  previewCleanup: (): Promise<BackupCleanupPreview> =>
    ipcRenderer.invoke('workbench:backup:preview-cleanup'),
  drill: (): Promise<BackupDrillResult> =>
    ipcRenderer.invoke('workbench:backup:drill'),
  onProgress: (listener: (progress: BackupProgress) => void): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      progress: BackupProgress,
    ): void => {
      listener(progress);
    };
    ipcRenderer.on('workbench:backup:progress', handler);
    return () => {
      ipcRenderer.removeListener('workbench:backup:progress', handler);
    };
  },
  onState: (listener: (view: BackupView) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, view: BackupView): void => {
      listener(view);
    };
    ipcRenderer.on('workbench:backup:state', handler);
    return () => {
      ipcRenderer.removeListener('workbench:backup:state', handler);
    };
  },
};

const host = {
  onFailed: (listener: (message: string) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, message: string): void => {
      listener(message);
    };
    ipcRenderer.on('workbench:host:failed', handler);
    return () => {
      ipcRenderer.removeListener('workbench:host:failed', handler);
    };
  },
};

const ai = {
  onEvent: (listener: (event: AiStreamEvent) => void): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      event: AiStreamEvent,
    ): void => {
      listener(event);
    };
    ipcRenderer.on('workbench:ai:stream', handler);
    return () => {
      ipcRenderer.removeListener('workbench:ai:stream', handler);
    };
  },
};

contextBridge.exposeInMainWorld('workbench', {
  invoke: (method: string, params?: unknown): Promise<unknown> =>
    ipcRenderer.invoke('workbench:invoke', method, params),
  update,
  backup,
  window: windowControls,
  host,
  ai,
});
