export type BackupKind = 'auto' | 'manual';

/** 媒体范围：全部 / 不含视频原文件（保留缩略图与索引）/ 仅数据 */
export type BackupMediaMode = 'all' | 'no-videos' | 'data-only';

export interface BackupSettings {
  /** 每日首次启动自动备份 */
  enabled: boolean;
  /** 备份根目录（绝对路径） */
  targetDir: string;
  /** 最近一次自动备份的本地日期 YYYY-MM-DD，用于每日去重 */
  lastAutoDate: string | null;
  /** 自动备份保留：最近 N 日（manual 永不删） */
  retainDaily: number;
  /** 每周额外保留一份，最近 N 周（0 关闭） */
  retainWeekly: number;
  /** 每月额外保留一份，最近 N 月（0 关闭） */
  retainMonthly: number;
  /** 启动后延迟执行每日备份的毫秒数（环境变量优先） */
  autoDelayMs: number;
  /** 媒体范围 */
  mediaMode: BackupMediaMode;
}

export const DEFAULT_RETAIN_DAILY = 7;
export const DEFAULT_RETAIN_WEEKLY = 4;
export const DEFAULT_RETAIN_MONTHLY = 6;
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
  /** 本次备份耗时（毫秒） */
  durationMs?: number;
  /** 实际复制的字节/文件数（未命中硬链接） */
  copiedBytes?: number;
  copiedFiles?: number;
  /** 硬链接复用节省的字节/文件数 */
  linkedBytes?: number;
  linkedFiles?: number;
  /** 媒体范围 */
  mediaMode?: BackupMediaMode;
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

function normalizeMediaMode(value: unknown, legacy: unknown): BackupMediaMode {
  if (value === 'all' || value === 'no-videos' || value === 'data-only') {
    return value;
  }
  // 旧字段 includeMedia 兼容：false → 仅数据
  if (legacy === false) return 'data-only';
  return 'all';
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
    // 旧字段 retainAuto 兼容为「最近 N 日」
    retainDaily: clampInt(
      obj.retainDaily ?? obj.retainAuto,
      1,
      30,
      DEFAULT_RETAIN_DAILY,
    ),
    retainWeekly: clampInt(obj.retainWeekly, 0, 52, DEFAULT_RETAIN_WEEKLY),
    retainMonthly: clampInt(obj.retainMonthly, 0, 24, DEFAULT_RETAIN_MONTHLY),
    autoDelayMs: clampInt(
      obj.autoDelayMs,
      0,
      3_600_000,
      DEFAULT_AUTO_DELAY_MS,
    ),
    mediaMode: normalizeMediaMode(obj.mediaMode, obj.includeMedia),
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
