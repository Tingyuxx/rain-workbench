import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import type {
  BackupKind,
  BackupProgress,
  BackupRun,
} from '@workbench/shared/backup/backup';
import type { BackupSettingsStore } from './backup-settings';
import type { BackupHistoryStore } from './backup-history';

const BACKUP_TIMEOUT_MS = 10 * 60 * 1000;

export interface BackupJobContext {
  store: BackupSettingsStore;
  history: BackupHistoryStore;
  appVersion: string;
  callHostStream: (
    method: string,
    params: unknown,
    opts: { timeoutMs?: number; onProgress?: (p: BackupProgress) => void },
  ) => { promise: Promise<RpcResponse>; cancel: () => void };
  notifyProgress: (progress: BackupProgress) => void;
  setActiveCancel: (cancel: (() => void) | null) => void;
}

interface HostBackupResult {
  path: string;
  createdAt: string;
  totalBytes: number;
  evicted?: string[];
  removed?: string[];
  durationMs?: number;
  copiedBytes?: number;
  copiedFiles?: number;
  linkedBytes?: number;
  linkedFiles?: number;
}

function unwrap(response: RpcResponse): unknown {
  if ('error' in response) throw new Error(response.error.message);
  return response.result;
}

function isCancelledMessage(message: string): boolean {
  return message === '已取消' || message === '备份已取消';
}

/** 执行一次备份并写入状态与运行记录；忙碌校验与视图推送由调用方负责。 */
export async function runBackupCreateJob(
  kind: BackupKind,
  context: BackupJobContext,
): Promise<void> {
  const settings = await context.store.loadSettings();
  const startedAt = new Date();
  const attemptedAt = startedAt.toISOString();
  await context.store.mutateStatus((current) => ({
    ...current,
    lastAttemptAt: attemptedAt,
  }));

  const task = context.callHostStream(
    'backup.create',
    {
      targetDir: settings.targetDir,
      kind,
      appVersion: context.appVersion,
      mediaMode: settings.mediaMode,
      retainDaily: settings.retainDaily,
      retainWeekly: settings.retainWeekly,
      retainMonthly: settings.retainMonthly,
    },
    {
      timeoutMs: BACKUP_TIMEOUT_MS,
      onProgress: (progress) => context.notifyProgress(progress),
    },
  );
  context.setActiveCancel(task.cancel);

  try {
    const result = unwrap(await task.promise) as HostBackupResult;
    const evicted = result.evicted?.length ?? 0;
    await context.store.mutateStatus((current) => ({
      ...current,
      lastAttemptAt: attemptedAt,
      lastSuccessAt: result.createdAt,
      lastError: null,
      lastSize: result.totalBytes,
      lastPath: result.path,
      lastNotice:
        evicted > 0
          ? `空间不足，已删除 ${evicted} 份最旧自动备份（保留最新一份）`
          : null,
    }));
    const run: BackupRun = {
      kind,
      startedAt: attemptedAt,
      finishedAt: new Date().toISOString(),
      ok: true,
      durationMs: result.durationMs ?? Date.now() - startedAt.getTime(),
      totalBytes: result.totalBytes,
      copiedBytes: result.copiedBytes,
      copiedFiles: result.copiedFiles,
      linkedBytes: result.linkedBytes,
      linkedFiles: result.linkedFiles,
      evicted,
      quarantined: result.removed?.length ?? 0,
    };
    await context.store.appendRun(run).catch((error: unknown) => {
      console.error('[backup] 写入运行记录失败：', error);
    });
    await context.history.recordRun(run).catch((error: unknown) => {
      console.error('[backup] 写入历史聚合失败：', error);
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!isCancelledMessage(message)) {
      await context.store.mutateStatus((current) => ({
        ...current,
        lastAttemptAt: attemptedAt,
        lastError: message,
      }));
    }
    const run: BackupRun = {
      kind,
      startedAt: attemptedAt,
      finishedAt: new Date().toISOString(),
      ok: false,
      cancelled: isCancelledMessage(message),
      error: message,
      durationMs: Date.now() - startedAt.getTime(),
      totalBytes: 0,
    };
    await context.store.appendRun(run).catch((runError: unknown) => {
      console.error('[backup] 写入运行记录失败：', runError);
    });
    await context.history.recordRun(run).catch((runError: unknown) => {
      console.error('[backup] 写入历史聚合失败：', runError);
    });
    throw error;
  } finally {
    context.setActiveCancel(null);
  }
}
