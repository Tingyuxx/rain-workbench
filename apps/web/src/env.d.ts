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

export {};

declare global {
  interface Window {
    workbench?: {
      invoke: (method: string, params?: unknown) => Promise<unknown>;
      update?: {
        getState: () => Promise<UpdateState>;
        check: () => Promise<UpdateState>;
        download: () => Promise<UpdateState>;
        retryDownload: () => Promise<UpdateState>;
        pause: () => Promise<UpdateState>;
        resume: () => Promise<UpdateState>;
        cancelDownload: () => Promise<UpdateState>;
        install: () => Promise<UpdateState>;
        installOnQuit: () => Promise<UpdateState>;
        setPreferences: (
          patch: Partial<UpdatePreferences>,
        ) => Promise<UpdateState>;
        snooze: () => Promise<UpdateState>;
        skipVersion: () => Promise<UpdateState>;
        unskip: () => Promise<UpdateState>;
        openRelease: (options?: { current?: boolean }) => Promise<unknown>;
        onState: (listener: (state: UpdateState) => void) => () => void;
      };
      window?: {
        minimize: () => void;
        toggleMaximize: () => void;
        close: () => void;
        isMaximized: () => Promise<boolean>;
        onMaximizedChange: (
          listener: (maximized: boolean) => void,
        ) => () => void;
      };
      backup?: {
        getState: () => Promise<BackupView>;
        dashboard: () => Promise<BackupDashboardData>;
        create: () => Promise<BackupView>;
        setEnabled: (enabled: boolean) => Promise<BackupView>;
        updateSettings: (patch: {
          retainDaily?: number;
          retainWeekly?: number;
          retainMonthly?: number;
          autoDelayMs?: number;
          mediaMode?: 'all' | 'no-videos' | 'data-only';
          staleAlertDays?: number;
          drillEnabled?: boolean;
          drillIntervalDays?: number;
        }) => Promise<BackupView>;
        chooseTarget: () => Promise<BackupView>;
        openFolder: () => Promise<{ ok: boolean; opened: boolean }>;
        restore: (
          path: string,
          modules?: BackupModuleId[],
        ) => Promise<{ ok: boolean; restartRequired: boolean; relaunched: boolean }>;
        previewRestore: (
          path: string,
          modules?: BackupModuleId[],
        ) => Promise<RestoreDiffSummary>;
        listOperations: () => Promise<OperationSnapshotSummary[]>;
        restoreOperation: (
          path: string,
        ) => Promise<{ ok: boolean; restartRequired: boolean; relaunched: boolean }>;
        deleteOperation: (path: string) => Promise<{ ok: boolean }>;
        openOperationFolder: (
          path: string,
        ) => Promise<{ ok: boolean; opened: boolean }>;
        exportPackage: (
          path: string,
        ) => Promise<{ ok: boolean; path?: string }>;
        importPackage: () => Promise<{ ok: boolean; view?: BackupView }>;
        cancelPackage: () => Promise<{ ok: boolean }>;
        onPackageProgress: (
          listener: (progress: BackupPackageProgress) => void,
        ) => () => void;
        cancel: () => Promise<{ ok: boolean }>;
        verify: (
          path: string,
        ) => Promise<{
          ok: boolean;
          files: number;
          databases: number;
          error?: string;
        }>;
        preview: () => Promise<BackupPreviewStats>;
        deleteBackup: (path: string) => Promise<BackupView>;
        openBackupFolder: (
          path: string,
        ) => Promise<{ ok: boolean; opened: boolean }>;
        previewCleanup: () => Promise<BackupCleanupPreview>;
        drill: () => Promise<BackupDrillResult>;
        onProgress: (
          listener: (progress: BackupProgress) => void,
        ) => () => void;
        onState: (listener: (view: BackupView) => void) => () => void;
      };
      host?: {
        onFailed: (listener: (message: string) => void) => () => void;
      };
      ai?: {
        onEvent: (listener: (event: AiStreamEvent) => void) => () => void;
      };
    };
  }
}
