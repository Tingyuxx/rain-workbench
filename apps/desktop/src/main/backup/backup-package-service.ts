import type {
  BackupPackageProgress,
  BackupView,
} from '@workbench/shared/backup/backup';
import { exportBackupPackage, importBackupPackage } from './backup-package';
import { resolveBackupFolder } from './backup-query';
import type { BackupSettingsStore } from './backup-settings';

export interface BackupPackageControllerOptions {
  store: BackupSettingsStore;
  assertIdle: () => void;
  getView: () => Promise<BackupView>;
  notifyView: (view: BackupView) => void;
}

/** 整包导出 / 导入集中到一处，避免 BackupService 膨胀。 */
export class BackupPackageController {
  private busy = false;
  private cancelHook: (() => void) | null = null;
  private lastProgressAt = 0;
  private listeners = new Set<(progress: BackupPackageProgress) => void>();

  constructor(private readonly options: BackupPackageControllerOptions) {}

  isBusy(): boolean {
    return this.busy;
  }

  subscribe(
    listener: (progress: BackupPackageProgress) => void,
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(progress: BackupPackageProgress): void {
    for (const listener of this.listeners) {
      try {
        listener(progress);
      } catch {
        // 进度推送失败不影响导出/导入
      }
    }
  }

  /** 节流进度：最多 200ms 一次，完成时必发。 */
  private emit(progress: BackupPackageProgress): void {
    const now = Date.now();
    const final =
      progress.filesTotal > 0 && progress.filesDone >= progress.filesTotal;
    if (final || now - this.lastProgressAt >= 200) {
      this.lastProgressAt = now;
      this.notify(progress);
    }
  }

  cancel(): void {
    this.cancelHook?.();
  }

  async export(backupDir: string, destZip: string): Promise<void> {
    this.options.assertIdle();
    // 同步占位后再做异步校验，避免并发操作穿过互斥检查。
    this.busy = true;
    let cancelled = false;
    this.cancelHook = () => {
      cancelled = true;
    };
    try {
      const resolved = await resolveBackupFolder(
        this.options.store,
        backupDir,
      );
      await exportBackupPackage(resolved, destZip, {
        isCancelled: () => cancelled,
        onProgress: (progress) => this.emit(progress),
      });
    } finally {
      this.busy = false;
      this.cancelHook = null;
    }
  }

  async import(zipPath: string): Promise<BackupView> {
    this.options.assertIdle();
    this.busy = true;
    let cancelled = false;
    this.cancelHook = () => {
      cancelled = true;
    };
    try {
      const settings = await this.options.store.loadSettings();
      await importBackupPackage(zipPath, settings.targetDir, {
        isCancelled: () => cancelled,
        onProgress: (progress) => this.emit(progress),
      });
    } finally {
      this.busy = false;
      this.cancelHook = null;
    }
    const view = await this.options.getView();
    this.options.notifyView(view);
    return view;
  }
}
