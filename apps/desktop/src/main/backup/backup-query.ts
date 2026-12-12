import fsp from 'node:fs/promises';
import path from 'node:path';
import type { RpcResponse } from '@workbench/shared/protocol/envelope';
import type {
  BackupCleanupPreview,
  BackupPreviewStats,
} from '@workbench/shared/backup/backup';
import { previewCleanup } from './backup-cleanup-preview';
import { listBackupSummaries } from './backup-list';
import type { BackupSettingsStore } from './backup-settings';

const PREVIEW_TIMEOUT_MS = 2 * 60 * 1000;
const DELETE_TIMEOUT_MS = 60_000;

export type BackupHostCall = (
  method: string,
  params: unknown,
  opts: { timeoutMs?: number },
) => { promise: Promise<RpcResponse>; cancel: () => void };

function unwrap(response: RpcResponse): unknown {
  if ('error' in response) throw new Error(response.error.message);
  return response.result;
}

/** 只读预览本次备份的新增/修改/复用统计。 */
export async function previewViaHost(
  store: BackupSettingsStore,
  callHost: BackupHostCall,
): Promise<BackupPreviewStats> {
  const settings = await store.loadSettings();
  const response = await callHost(
    'backup.preview',
    { targetDir: settings.targetDir, mediaMode: settings.mediaMode },
    { timeoutMs: PREVIEW_TIMEOUT_MS },
  ).promise;
  return unwrap(response) as BackupPreviewStats;
}

/** 预览下一次自动备份后的清理结果。 */
export function cleanupPreviewFromSettings(
  store: BackupSettingsStore,
): Promise<BackupCleanupPreview> {
  return store.loadSettings().then((settings) =>
    previewCleanup(settings.targetDir, {
      daily: settings.retainDaily,
      weekly: settings.retainWeekly,
      monthly: settings.retainMonthly,
    }),
  );
}

/** 校验路径是备份根目录下的一级备份，并返回真实路径。 */
export async function resolveBackupFolder(
  store: BackupSettingsStore,
  backupDir: string,
): Promise<string> {
  const settings = await store.loadSettings();
  const resolved = path.resolve(backupDir);
  if (
    path.dirname(resolved) !== path.resolve(settings.targetDir) ||
    !path.basename(resolved).startsWith('workbench-')
  ) {
    throw new Error('不是有效的备份目录');
  }
  const stat = await fsp.stat(resolved).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error('备份目录不存在');
  }
  return resolved;
}

/** 删除单份备份并重算最近成功状态。 */
export async function deleteViaHost(
  store: BackupSettingsStore,
  callHost: BackupHostCall,
  backupDir: string,
): Promise<void> {
  const resolved = await resolveBackupFolder(store, backupDir);
  const settings = await store.loadSettings();
  const response = await callHost(
    'backup.delete',
    { targetDir: settings.targetDir, path: resolved },
    { timeoutMs: DELETE_TIMEOUT_MS },
  ).promise;
  unwrap(response);

  const remaining = await listBackupSummaries(settings.targetDir);
  const newest = remaining[0];
  await store.mutateStatus((current) => ({
    ...current,
    lastSuccessAt: newest?.createdAt ?? null,
    lastSize: newest?.totalBytes ?? null,
    lastPath: newest?.path ?? null,
  }));
  if (!newest) {
    // 没有恢复点后允许当天重新触发自动备份
    await store.mutateSettings((current) => ({
      ...current,
      lastAutoDate: null,
    }));
  }
}
