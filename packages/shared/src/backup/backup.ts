export type BackupKind = 'auto' | 'manual';

export interface BackupSettings {
  /** 每日首次启动自动备份 */
  enabled: boolean;
  /** 备份根目录（绝对路径） */
  targetDir: string;
  /** 最近一次自动备份的本地日期 YYYY-MM-DD，用于每日去重 */
  lastAutoDate: string | null;
  /** 自动备份保留份数（manual 永不删） */
  retainAuto: number;
  /** 启动后延迟执行每日备份的毫秒数（环境变量优先） */
  autoDelayMs: number;
  /** 是否备份媒体原文件与缩略图（false=仅数据） */
  includeMedia: boolean;
}

export const DEFAULT_RETAIN_AUTO = 7;
export const DEFAULT_AUTO_DELAY_MS = 30_000;

export interface BackupProgress {
  phase: 'scan' | 'copy' | 'db' | 'finalize';
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  currentPath?: string;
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

function clampInt(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const num =
    typeof value === 'number' && Number.isFinite(value)
      ? Math.round(value)
      : fallback;
  return Math.min(max, Math.max(min, num));
}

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
    retainAuto: clampInt(obj.retainAuto, 1, 30, DEFAULT_RETAIN_AUTO),
    autoDelayMs: clampInt(
      obj.autoDelayMs,
      0,
      3_600_000,
      DEFAULT_AUTO_DELAY_MS,
    ),
    includeMedia:
      typeof obj.includeMedia === 'boolean' ? obj.includeMedia : true,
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
