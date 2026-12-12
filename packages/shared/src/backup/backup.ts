export type BackupKind = 'auto' | 'manual';

export interface BackupSettings {
  /** 每日首次启动自动备份 */
  enabled: boolean;
  /** 备份根目录（绝对路径） */
  targetDir: string;
  /** 最近一次自动备份的本地日期 YYYY-MM-DD，用于每日去重 */
  lastAutoDate: string | null;
}

export interface BackupStatus {
  lastSuccessAt: string | null;
  lastError: string | null;
  lastSize: number | null;
  lastPath: string | null;
}

export interface BackupSummary {
  path: string;
  kind: BackupKind;
  createdAt: string;
  totalBytes: number;
  fileCount: number;
  dbCount: number;
}

export interface BackupView {
  settings: BackupSettings;
  status: BackupStatus;
  defaultTargetDir: string;
  backups: BackupSummary[];
}

export const EMPTY_BACKUP_STATUS: BackupStatus = {
  lastSuccessAt: null,
  lastError: null,
  lastSize: null,
  lastPath: null,
};

export function normalizeBackupSettings(
  value: unknown,
  defaultTargetDir: string,
): BackupSettings {
  const obj =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
    targetDir:
      typeof obj.targetDir === 'string' && obj.targetDir.trim()
        ? obj.targetDir
        : defaultTargetDir,
    lastAutoDate:
      typeof obj.lastAutoDate === 'string' && obj.lastAutoDate
        ? obj.lastAutoDate
        : null,
  };
}

export function normalizeBackupStatus(value: unknown): BackupStatus {
  const obj =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const str = (input: unknown): string | null =>
    typeof input === 'string' ? input : null;
  return {
    lastSuccessAt: str(obj.lastSuccessAt),
    lastError: str(obj.lastError),
    lastSize:
      typeof obj.lastSize === 'number' && Number.isFinite(obj.lastSize)
        ? obj.lastSize
        : null,
    lastPath: str(obj.lastPath),
  };
}
