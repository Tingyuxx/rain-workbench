import fs from 'node:fs/promises';
import path from 'node:path';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import {
  normalizeBackupSettings,
  type BackupCleanupPreview,
  type BackupKind,
  type BackupProgress,
  type BackupSettings,
  type BackupStatus,
  type BackupSummary,
  type BackupView,
} from '@workbench/shared/backup/backup';
import { BackupSettingsStore } from './backup-settings';
import { previewCleanup as computeCleanupPreview } from './backup-cleanup-preview';
import { planRestore, writeRestoreMarker } from './backup-restore';
import type { BackupVerifyResult } from './backup-verify';
import { verifyBackup } from './backup-verify';

// 全量含媒体可能较慢，宿主调用放宽到 10 分钟（默认 30s 不够）。
const BACKUP_TIMEOUT_MS = 10 * 60 * 1000;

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

function isCancelledMessage(message: string): boolean {
  return message.includes('取消');
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

interface HostBackupResult {
  path: string;
  createdAt: string;
  totalBytes: number;
  evicted?: string[];
}

function unwrap(response: RpcResponse): unknown {
  if ('error' in response) throw new Error(response.error.message);
  return response.result;
}

function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export class BackupService {
  private readonly store: BackupSettingsStore;
  private busy = false;
  private idleWaiters: Array<() => void> = [];
  private listeners = new Set<(view: BackupView) => void>();
  private progressListeners = new Set<(progress: BackupProgress) => void>();
  private activeCancel: (() => void) | null = null;
  private verifying = false;

  constructor(private readonly options: BackupServiceOptions) {
    this.store = new BackupSettingsStore(
      options.profileDir,
      options.defaultTargetDir,
    );
  }

  private async listBackups(targetDir: string): Promise<BackupSummary[]> {
    let items;
    try {
      items = await fs.readdir(targetDir, { withFileTypes: true });
    } catch {
      return [];
    }

    const summaries: BackupSummary[] = [];
    for (const item of items) {
      if (!item.isDirectory() || !item.name.startsWith('workbench-')) continue;
      try {
        const raw = await fs.readFile(
          path.join(targetDir, item.name, 'manifest.json'),
          'utf8',
        );
        const manifest = JSON.parse(raw) as Record<string, unknown>;
        if (manifest.format !== 1) continue;
        summaries.push({
          path: path.join(targetDir, item.name),
          kind: manifest.kind === 'auto' ? 'auto' : 'manual',
          createdAt: String(manifest.createdAt ?? ''),
          totalBytes: Number(manifest.totalBytes ?? 0),
          fileCount: Array.isArray(manifest.files)
            ? manifest.files.length
            : 0,
          dbCount: Array.isArray(manifest.databases)
            ? manifest.databases.length
            : 0,
          durationMs: optionalNumber(manifest.durationMs),
          copiedBytes: optionalNumber(manifest.copiedBytes),
          copiedFiles: optionalNumber(manifest.copiedFiles),
          linkedBytes: optionalNumber(manifest.linkedBytes),
          linkedFiles: optionalNumber(manifest.linkedFiles),
        });
      } catch {
        // 无 manifest 的目录忽略
      }
    }

    summaries.sort((a, b) =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
    );
    return summaries;
  }

  async getView(): Promise<BackupView> {
    const [settings, status] = await Promise.all([
      this.store.loadSettings(),
      this.store.loadStatus(),
    ]);
    return {
      settings,
      status,
      defaultTargetDir: this.options.defaultTargetDir,
      backups: await this.listBackups(settings.targetDir),
    };
  }

  isBusy(): boolean {
    return this.busy;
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

  /** 等待进行中的备份结束；超时后放行（退出流程用）。 */
  waitIdle(timeoutMs = 60_000): Promise<void> {
    if (!this.busy) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.idleWaiters = this.idleWaiters.filter((fn) => fn !== waiter);
        resolve();
      }, timeoutMs);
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

  async create(kind: BackupKind): Promise<BackupView> {
    if (this.busy) throw new Error('已有备份正在进行，请稍后再试');
    if (this.verifying) throw new Error('正在校验备份，请稍后再试');
    this.busy = true;
    try {
      const settings = await this.store.loadSettings();
      const status = await this.store.loadStatus();
      const attemptedAt = new Date().toISOString();
      await this.store.saveStatus({ ...status, lastAttemptAt: attemptedAt });
      const task = this.options.callHostStream(
        'backup.create',
        {
          targetDir: settings.targetDir,
          kind,
          appVersion: this.options.appVersion,
          mediaMode: settings.mediaMode,
          retainDaily: settings.retainDaily,
          retainWeekly: settings.retainWeekly,
          retainMonthly: settings.retainMonthly,
        },
        {
          timeoutMs: BACKUP_TIMEOUT_MS,
          onProgress: (progress) => this.notifyProgress(progress),
        },
      );
      this.activeCancel = task.cancel;
      try {
        const result = unwrap(await task.promise) as HostBackupResult;
        const evicted = result.evicted?.length ?? 0;
        await this.store.saveStatus({
          ...status,
          lastAttemptAt: attemptedAt,
          lastSuccessAt: result.createdAt,
          lastError: null,
          lastSize: result.totalBytes,
          lastPath: result.path,
          lastNotice:
            evicted > 0
              ? `空间不足，已删除 ${evicted} 份最旧自动备份（保留最新一份）`
              : null,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!isCancelledMessage(message)) {
          await this.store.saveStatus({ ...status, lastError: message });
        }
        throw error;
      } finally {
        this.activeCancel = null;
      }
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
    if (this.busy || this.verifying) return 'busy';
    try {
      await this.create('auto');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 仅当与手动备份/校验撞车时稍后重试；其它错误（如快照校验失败）仍上抛
      if (
        message.includes('已有备份') ||
        message.includes('正在校验备份')
      ) {
        return 'busy';
      }
      throw error;
    }
    const latest = await this.store.loadSettings();
    await this.store.saveSettings({ ...latest, lastAutoDate: today });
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
    const status = await this.store.loadStatus();
    await this.store.saveStatus({ ...status, lastStaleNoticeDate: date });
  }

  async setEnabled(enabled: boolean): Promise<BackupView> {
    const settings = await this.store.loadSettings();
    await this.store.saveSettings({ ...settings, enabled });
    const view = await this.getView();
    this.notify(view);
    return view;
  }

  async setTargetDir(targetDir: string): Promise<BackupView> {
    const resolved = path.resolve(targetDir);
    if (isInside(this.options.profileDir, resolved)) {
      throw new Error('备份目录不能位于 profile 内部');
    }
    await fs.mkdir(resolved, { recursive: true });
    const settings = await this.store.loadSettings();
    await this.store.saveSettings({ ...settings, targetDir: resolved });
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
    const settings = await this.store.loadSettings();
    const next = normalizeBackupSettings(
      { ...settings, ...patch },
      this.options.defaultTargetDir,
    );
    await this.store.saveSettings(next);
    const view = await this.getView();
    this.notify(view);
    return view;
  }

  /**
   * 校验所选备份并写入恢复标记；真正的数据替换在下次启动时进行。
   * 这里只做清单与路径安全预检，SHA-256 全量校验留到重启时。
   */
  async prepareRestore(backupDir: string): Promise<void> {
    const resolved = path.resolve(backupDir);
    const manifestRaw = await fs
      .readFile(path.join(resolved, 'manifest.json'), 'utf8')
      .catch(() => null);
    if (!manifestRaw) {
      throw new Error('所选目录不是有效备份（缺少 manifest.json）');
    }
    let manifest: unknown;
    try {
      manifest = JSON.parse(manifestRaw);
    } catch {
      throw new Error('备份清单无法解析');
    }
    planRestore(resolved, this.options.profileDir, manifest, 'precheck');
    await writeRestoreMarker(this.options.profileDir, {
      backupDir: resolved,
      createdAt: new Date().toISOString(),
    });
  }

  /** 预览下一次自动备份后的清理结果（不删除任何文件）。 */
  async previewCleanup(): Promise<BackupCleanupPreview> {
    const settings = await this.store.loadSettings();
    return computeCleanupPreview(settings.targetDir, {
      daily: settings.retainDaily,
      weekly: settings.retainWeekly,
      monthly: settings.retainMonthly,
    });
  }

  /** 只读校验备份完整性（体检）；结果持久化到状态供健康面板展示。 */
  async verify(backupDir: string): Promise<BackupVerifyResult> {
    if (this.busy) throw new Error('备份进行中，请稍后再试');
    if (this.verifying) throw new Error('正在校验备份，请稍候');
    this.verifying = true;
    try {
      const result = await verifyBackup(backupDir, this.options.profileDir);
      const status = await this.store.loadStatus();
      await this.store.saveStatus({
        ...status,
        lastVerifyAt: new Date().toISOString(),
        lastVerifyOk: result.ok,
      });
      this.notify(await this.getView());
      return result;
    } finally {
      this.verifying = false;
    }
  }
}
