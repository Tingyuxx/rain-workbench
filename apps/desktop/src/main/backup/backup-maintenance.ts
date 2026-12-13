import type {
  BackupDrillResult,
  BackupView,
} from '@workbench/shared/backup/backup';
import { listBackupSummaries } from './backup-list';
import { runRestoreDrill } from './backup-drill';
import { verifyBackup, type BackupVerifyResult } from './backup-verify';
import type { BackupHistoryStore } from './backup-history';
import type { BackupSettingsStore } from './backup-settings';

export interface BackupMaintenanceControllerOptions {
  profileDir: string;
  store: BackupSettingsStore;
  history: BackupHistoryStore;
  assertIdle: () => void;
  beginBusy: () => void;
  endBusy: () => void;
  getView: () => Promise<BackupView>;
  notifyView: (view: BackupView) => void;
  isBusy: () => boolean;
}

/** 恢复演练与备份校验：维护自身的 verifying 标志并记录历史。 */
export class BackupMaintenanceController {
  private verifying = false;

  constructor(
    private readonly options: BackupMaintenanceControllerOptions,
  ) {}

  isVerifying(): boolean {
    return this.verifying;
  }

  /** 自动演练前置条件：没有任务在跑，且至少有一份格式兼容的备份。 */
  async drillReady(): Promise<boolean> {
    if (this.options.isBusy() || this.verifying) return false;
    const settings = await this.options.store.loadSettings();
    const backups = await listBackupSummaries(settings.targetDir);
    return backups.some((item) => item.compatible !== false);
  }

  /** 立即执行一次恢复演练：抽样复制最新兼容备份并校验，结果写入状态。 */
  async runDrill(): Promise<BackupDrillResult> {
    this.options.assertIdle();
    this.options.beginBusy();
    try {
      const settings = await this.options.store.loadSettings();
      const latest = (await listBackupSummaries(settings.targetDir)).find(
        (item) => item.compatible !== false,
      );
      if (!latest) throw new Error('没有可演练的备份');
      const result = await runRestoreDrill({ backupDir: latest.path });
      await this.options.store.mutateStatus((current) => ({
        ...current,
        lastDrillAt: result.at,
        lastDrillOk: result.ok,
        lastDrillError: result.error ?? null,
        lastDrillFiles: result.files,
        lastDrillBytes: result.bytes,
      }));
      await this.options.history
        .recordDrill({
          at: result.at,
          ok: result.ok,
          files: result.files,
          bytes: result.bytes,
          ...(result.error ? { error: result.error } : {}),
        })
        .catch((error: unknown) => {
          console.error('[backup] 写入演练历史失败：', error);
        });
      this.options.notifyView(await this.options.getView());
      return result;
    } finally {
      this.options.endBusy();
    }
  }

  /** 只读校验备份完整性（体检）；结果持久化到状态供健康面板展示。 */
  async verify(backupDir: string): Promise<BackupVerifyResult> {
    this.options.assertIdle();
    this.verifying = true;
    try {
      const result = await verifyBackup(
        backupDir,
        this.options.profileDir,
      );
      const at = new Date().toISOString();
      await this.options.store.mutateStatus((current) => ({
        ...current,
        lastVerifyAt: at,
        lastVerifyOk: result.ok,
      }));
      await this.options.history
        .recordVerify({
          at,
          ok: result.ok,
          ...(result.error ? { error: result.error } : {}),
        })
        .catch((error: unknown) => {
          console.error('[backup] 写入校验历史失败：', error);
        });
      this.options.notifyView(await this.options.getView());
      return result;
    } finally {
      this.verifying = false;
    }
  }
}
