import fs from 'node:fs/promises';
import path from 'node:path';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import {
  normalizeBackupSettings,
  type BackupCleanupPreview,
  type BackupDrillResult,
  type BackupKind,
  type BackupModuleId,
  type BackupPreviewStats,
  type BackupProgress,
  type BackupSettings,
  type BackupStatus,
  type BackupView,
  type RestoreDiffSummary,
} from '@workbench/shared/backup/backup';
import { BackupSettingsStore } from './backup-settings';
import { runBackupCreateJob } from './backup-job';
import { buildBackupView } from './backup-view';
import {
  cleanupPreviewFromSettings,
  deleteViaHost,
  previewViaHost,
  resolveBackupFolder,
} from './backup-query';
import { runRestoreDrill } from './backup-drill';
import { listBackupSummaries } from './backup-list';
import { prepareRestorePlan } from './backup-restore-prep';
import { computeRestoreDiff } from './backup-restore-diff';
import { BackupOperationsController, isInsidePath } from './backup-operations';
import { BackupPackageController } from './backup-package-service';
import { verifyBackup, type BackupVerifyResult } from './backup-verify';

export interface BackupServiceOptions {
  profileDir: string;
  appVersion: string;
  defaultTargetDir: string;
  callHostStream: (
    method: string,
    params: unknown,
    opts: { timeoutMs?: number; onProgress?: (p: BackupProgress) => void },
  ) => { promise: Promise<RpcResponse>; cancel: () => void };
}

export class BackupService {
  private readonly store: BackupSettingsStore;
  readonly operations: BackupOperationsController;
  readonly packages: BackupPackageController;
  private busy = false;
  private idleWaiters: Array<() => void> = [];
  private listeners = new Set<(view: BackupView) => void>();
  private progressListeners = new Set<(progress: BackupProgress) => void>();
  private activeCancel: (() => void) | null = null;
  private verifying = false;
  private deleting = false;
  /** 差异预览请求序号：新请求会让仍在跑的旧请求尽快中止 */
  private diffToken = 0;

  constructor(private readonly options: BackupServiceOptions) {
    this.store = new BackupSettingsStore(
      options.profileDir,
      options.defaultTargetDir,
    );
    this.operations = new BackupOperationsController({
      profileDir: options.profileDir,
      assertIdle: () => this.assertIdle(),
    });
    this.packages = new BackupPackageController({
      store: this.store,
      assertIdle: () => this.assertIdle(),
      getView: () => this.getView(),
      notifyView: (view) => this.notify(view),
    });
  }

  getView(): Promise<BackupView> {
    return buildBackupView(this.store, {
      defaultTargetDir: this.options.defaultTargetDir,
      appVersion: this.options.appVersion,
    });
  }

  isBusy(): boolean {
    return this.busy || this.packages.isBusy();
  }

  /** 订阅状态变化（手动/自动备份、设置变更），返回退订函数。 */
  subscribe(listener: (view: BackupView) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(view: BackupView): void {
    for (const listener of this.listeners) {
      try {
        listener(view);
      } catch {
        // 推送失败不影响备份本身
      }
    }
  }

  subscribeProgress(
    listener: (progress: BackupProgress) => void,
  ): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private notifyProgress(progress: BackupProgress): void {
    for (const listener of this.progressListeners) {
      try {
        listener(progress);
      } catch {
        // 进度推送失败不影响备份
      }
    }
  }

  /** 取消进行中的手动备份（自动备份不暴露取消）。 */
  cancelCreate(): void {
    this.activeCancel?.();
  }

  /** 等待进行中的备份或整包操作结束；超时后放行（退出流程用）。 */
  async waitIdle(timeoutMs = 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.packages.isBusy() && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!this.busy) return;
    const remaining = Math.max(0, deadline - Date.now());
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.idleWaiters = this.idleWaiters.filter((fn) => fn !== waiter);
        resolve();
      }, remaining);
      const waiter = (): void => {
        clearTimeout(timer);
        resolve();
      };
      this.idleWaiters.push(waiter);
    });
  }

  private setIdle(): void {
    this.busy = false;
    const waiters = this.idleWaiters;
    this.idleWaiters = [];
    for (const waiter of waiters) waiter();
  }

  /** 与备份 / 校验 / 删除 / 整包操作互斥的统一预检。 */
  private assertIdle(): void {
    if (this.busy) throw new Error('备份进行中，请稍后再试');
    if (this.verifying) throw new Error('正在校验备份，请稍候');
    if (this.deleting) throw new Error('正在删除备份，请稍候');
    if (this.packages.isBusy()) {
      throw new Error('整包导出/导入进行中，请稍后再试');
    }
  }

  async create(kind: BackupKind): Promise<BackupView> {
    if (this.busy) throw new Error('已有备份正在进行，请稍后再试');
    if (this.verifying) throw new Error('正在校验备份，请稍后再试');
    if (this.deleting) throw new Error('正在删除备份，请稍后再试');
    if (this.packages.isBusy()) {
      throw new Error('整包导出/导入进行中，请稍后再试');
    }
    this.busy = true;
    try {
      await runBackupCreateJob(kind, {
        store: this.store,
        appVersion: this.options.appVersion,
        callHostStream: this.options.callHostStream,
        notifyProgress: (progress) => this.notifyProgress(progress),
        setActiveCancel: (cancel) => {
          this.activeCancel = cancel;
        },
      });
    } catch (error) {
      this.notify(await this.getView());
      throw error;
    } finally {
      this.setIdle();
    }
    const view = await this.getView();
    this.notify(view);
    return view;
  }

  /**
   * 每日自动备份：返回 done（已备份）/ already（当天已完成）/
   * disabled（已关闭）/ busy（手动备份或校验进行中，稍后重试）。
   */
  async runDailyBackup(
    today: string,
  ): Promise<'done' | 'already' | 'disabled' | 'busy'> {
    const settings = await this.store.loadSettings();
    if (!settings.enabled) return 'disabled';
    if (settings.lastAutoDate === today) return 'already';
    if (this.busy || this.verifying || this.packages.isBusy()) return 'busy';
    try {
      await this.create('auto');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 仅当与手动备份/校验/整包撞车时稍后重试；其它错误（如快照校验失败）仍上抛
      if (
        message.includes('已有备份') ||
        message.includes('正在校验备份') ||
        message.includes('整包')
      ) {
        return 'busy';
      }
      throw error;
    }
    await this.store.mutateSettings((current) => ({
      ...current,
      lastAutoDate: today,
    }));
    return 'done';
  }

  /** 调度器读取设置与状态（不扫描备份目录）。 */
  async health(): Promise<{ settings: BackupSettings; status: BackupStatus }> {
    const [settings, status] = await Promise.all([
      this.store.loadSettings(),
      this.store.loadStatus(),
    ]);
    return { settings, status };
  }

  /** 记录超期提醒日期，避免同一天重复通知。 */
  async recordStaleNotice(date: string): Promise<void> {
    await this.store.mutateStatus((current) => ({
      ...current,
      lastStaleNoticeDate: date,
    }));
  }

  async setEnabled(enabled: boolean): Promise<BackupView> {
    await this.store.mutateSettings((current) => ({ ...current, enabled }));
    const view = await this.getView();
    this.notify(view);
    return view;
  }

  async setTargetDir(targetDir: string): Promise<BackupView> {
    const resolved = path.resolve(targetDir);
    if (isInsidePath(this.options.profileDir, resolved)) {
      throw new Error('备份目录不能位于 profile 内部');
    }
    await fs.mkdir(resolved, { recursive: true });
    await this.store.mutateSettings((current) => ({
      ...current,
      targetDir: resolved,
    }));
    const view = await this.getView();
    this.notify(view);
    return view;
  }

  async targetDir(): Promise<string> {
    const settings = await this.store.loadSettings();
    return settings.targetDir;
  }

  /** 更新保留份数/启动延迟/是否含媒体；数值经 normalize 收敛到合法范围。 */
  async updateStrategy(
    patch: Partial<
      Pick<
        BackupSettings,
        | 'retainDaily'
        | 'retainWeekly'
        | 'retainMonthly'
        | 'autoDelayMs'
        | 'mediaMode'
        | 'staleAlertDays'
        | 'drillEnabled'
        | 'drillIntervalDays'
      >
    >,
  ): Promise<BackupView> {
    await this.store.mutateSettings((current) =>
      normalizeBackupSettings(
        { ...current, ...patch },
        this.options.defaultTargetDir,
      ),
    );
    const view = await this.getView();
    this.notify(view);
    return view;
  }

  /**
   * 校验所选备份并写入恢复标记；真正的数据替换在下次启动时进行。
   * 这里只做清单与路径安全预检，SHA-256 全量校验留到重启时。
   */
  async prepareRestore(
    backupDir: string,
    modules?: BackupModuleId[],
  ): Promise<void> {
    this.assertIdle();
    await prepareRestorePlan(this.options.profileDir, backupDir, modules);
  }

  /** 只读预览：该备份与当前 profile 的文件级差异（不修改任何文件）。 */
  previewRestore(
    backupDir: string,
    modules?: BackupModuleId[],
  ): Promise<RestoreDiffSummary> {
    this.assertIdle();
    const token = (this.diffToken += 1);
    return computeRestoreDiff({
      profileDir: this.options.profileDir,
      backupDir,
      modules,
      isCancelled: () => token !== this.diffToken,
    });
  }

  /** 只读预览本次备份将新增/修改/复用多少文件。 */
  previewBackup(): Promise<BackupPreviewStats> {
    this.assertIdle();
    return previewViaHost(this.store, this.options.callHostStream);
  }

  /** 校验路径指向备份根目录下的一级备份，并返回真实路径。 */
  backupFolderPath(backupDir: string): Promise<string> {
    return resolveBackupFolder(this.store, backupDir);
  }

  /** 删除单份备份（移入隔离区），并按剩余备份重算最近成功状态。 */
  async deleteBackup(backupDir: string): Promise<BackupView> {
    this.assertIdle();
    this.deleting = true;
    try {
      await deleteViaHost(this.store, this.options.callHostStream, backupDir);
      const view = await this.getView();
      this.notify(view);
      return view;
    } finally {
      this.deleting = false;
    }
  }

  /** 预览下一次自动备份后的清理结果（不删除任何文件）。 */
  previewCleanup(): Promise<BackupCleanupPreview> {
    return cleanupPreviewFromSettings(this.store);
  }

  /** 自动演练前置条件：没有任务在跑，且至少有一份格式兼容的备份。 */
  async drillReady(): Promise<boolean> {
    if (this.busy || this.verifying) return false;
    const settings = await this.store.loadSettings();
    const backups = await listBackupSummaries(settings.targetDir);
    return backups.some((item) => item.compatible !== false);
  }

  /** 立即执行一次恢复演练：抽样复制最新兼容备份并校验，结果写入状态。 */
  async runDrill(): Promise<BackupDrillResult> {
    this.assertIdle();
    this.busy = true;
    try {
      const settings = await this.store.loadSettings();
      const latest = (await listBackupSummaries(settings.targetDir)).find(
        (item) => item.compatible !== false,
      );
      if (!latest) throw new Error('没有可演练的备份');
      const result = await runRestoreDrill({ backupDir: latest.path });
      await this.store.mutateStatus((current) => ({
        ...current,
        lastDrillAt: result.at,
        lastDrillOk: result.ok,
        lastDrillError: result.error ?? null,
        lastDrillFiles: result.files,
        lastDrillBytes: result.bytes,
      }));
      this.notify(await this.getView());
      return result;
    } finally {
      this.setIdle();
    }
  }

  /** 只读校验备份完整性（体检）；结果持久化到状态供健康面板展示。 */
  async verify(backupDir: string): Promise<BackupVerifyResult> {
    this.assertIdle();
    this.verifying = true;
    try {
      const result = await verifyBackup(backupDir, this.options.profileDir);
      await this.store.mutateStatus((current) => ({
        ...current,
        lastVerifyAt: new Date().toISOString(),
        lastVerifyOk: result.ok,
      }));
      this.notify(await this.getView());
      return result;
    } finally {
      this.verifying = false;
    }
  }
}
