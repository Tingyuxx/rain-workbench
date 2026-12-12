import type { BackupKind, BackupStatus } from '@workbench/shared/backup/backup';

export type BackupTone = 'neutral' | 'success' | 'danger';

export function backupTone(status: BackupStatus | null): BackupTone {
  if (!status) return 'neutral';
  if (status.lastError) return 'danger';
  if (status.lastSuccessAt) return 'success';
  return 'neutral';
}

export function backupStatusText(status: BackupStatus | null): string {
  if (!status) return '读取中…';
  if (status.lastError) return '上次备份失败';
  if (status.lastSuccessAt) return '已备份';
  return '尚未备份';
}

export function backupKindLabel(kind: BackupKind): string {
  return kind === 'auto' ? '自动' : '手动';
}
