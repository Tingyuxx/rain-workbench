import type {
  BackupKind,
  BackupModuleId,
  BackupModuleProgress,
  BackupProgress,
  BackupStatus,
  RestoreDiffStatus,
} from '@workbench/shared/backup/backup';
import type { BackupHealthLevel } from '@workbench/shared/backup/health';
import { formatBytes } from './update';

export type BackupTone =
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger';

export function backupHealthTone(level: BackupHealthLevel): BackupTone {
  switch (level) {
    case 'ok':
      return 'success';
    case 'stale':
      return 'warning';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function backupHealthLabel(level: BackupHealthLevel): string {
  switch (level) {
    case 'ok':
      return '正常';
    case 'stale':
      return '已超期';
    case 'error':
      return '上次失败';
    default:
      return '从未备份';
  }
}

/** 相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前。 */
export function formatBackupAge(
  iso: string | null | undefined,
  now = new Date(),
): string {
  if (!iso) return '—';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '—';
  const diff = Math.max(0, now.getTime() - time);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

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

const MODULE_LABELS: Record<BackupModuleId, string> = {
  notes: '笔记与模板',
  media: '媒体文件',
  finance: '财务',
  habits: '打卡',
  navigation: '导航',
  ai: 'AI 会话',
  plugins: '插件配置',
  other: '其他数据',
};

export function backupModuleLabel(id: BackupModuleId): string {
  return (MODULE_LABELS as Record<string, string>)[id] ?? '其他数据';
}

export function restoreDiffStatusLabel(status: RestoreDiffStatus): string {
  switch (status) {
    case 'added':
      return '新增';
    case 'modified':
      return '修改';
    case 'deleted':
      return '删除';
    default:
      return '';
  }
}

export function backupModulePercent(module: BackupModuleProgress): number {
  if (module.bytesTotal > 0) {
    return Math.min(
      100,
      Math.round((module.bytesDone / module.bytesTotal) * 100),
    );
  }
  if (module.filesTotal > 0) {
    return Math.min(
      100,
      Math.round((module.filesDone / module.filesTotal) * 100),
    );
  }
  return 0;
}

export function formatBackupSpeed(bytesPerSecond: number): string {
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatBackupEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.max(1, Math.round(seconds));
  if (total < 60) return `${total} 秒`;
  return `${Math.floor(total / 60)} 分 ${total % 60} 秒`;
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
