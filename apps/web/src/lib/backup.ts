import type {
  BackupKind,
  BackupProgress,
  BackupStatus,
} from '@workbench/shared/backup/backup';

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

export function backupPhaseLabel(phase: BackupProgress['phase']): string {
  switch (phase) {
    case 'scan':
      return '扫描文件';
    case 'copy':
      return '复制文件';
    case 'db':
      return '数据库快照';
    case 'finalize':
      return '收尾';
    default:
      return '';
  }
}

export function backupPercent(progress: BackupProgress): number {
  if (progress.bytesTotal > 0) {
    return Math.min(
      100,
      Math.round((progress.bytesDone / progress.bytesTotal) * 100),
    );
  }
  if (progress.filesTotal > 0) {
    return Math.min(
      100,
      Math.round((progress.filesDone / progress.filesTotal) * 100),
    );
  }
  return 0;
}
