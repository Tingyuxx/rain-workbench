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
  /** 超过 N 天未成功备份时提醒；0 关闭 */
  staleAlertDays: number;
  /** 自动恢复演练开关 */
  drillEnabled: boolean;
  /** 恢复演练间隔天数 */
  drillIntervalDays: number;
}

export const DEFAULT_RETAIN_DAILY = 7;
export const DEFAULT_RETAIN_WEEKLY = 4;
export const DEFAULT_RETAIN_MONTHLY = 6;
export const DEFAULT_AUTO_DELAY_MS = 30_000;
export const DEFAULT_STALE_ALERT_DAYS = 3;
export const DEFAULT_DRILL_INTERVAL_DAYS = 30;
export const MIN_DRILL_INTERVAL_DAYS = 7;
export const MAX_DRILL_INTERVAL_DAYS = 90;

/** 备份进度按功能模块归组。 */
export type BackupModuleId =
  | 'notes'
  | 'media'
  | 'finance'
  | 'habits'
  | 'navigation'
  | 'ai'
  | 'plugins'
  | 'other';

export interface BackupModuleProgress {
  id: BackupModuleId;
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
}

export interface BackupProgress {
  phase: 'scan' | 'copy' | 'db' | 'finalize';
  filesDone: number;
  filesTotal: number;
  bytesDone: number;
  bytesTotal: number;
  currentPath?: string;
  /** 当前正在处理的模块 */
  currentModule?: BackupModuleId;
  /** 各模块累计进度（只含有内容的模块，顺序固定） */
  modules?: BackupModuleProgress[];
}

export interface BackupStatus {
  lastSuccessAt: string | null;
  lastError: string | null;
  lastSize: number | null;
  lastPath: string | null;
  /** 最近一次备份尝试（含失败） */
  lastAttemptAt: string | null;
  /** 最近手动校验 */
  lastVerifyAt: string | null;
  lastVerifyOk: boolean | null;
  /** 最近恢复演练 */
  lastDrillAt: string | null;
  lastDrillOk: boolean | null;
  lastDrillError: string | null;
  lastDrillFiles: number | null;
  lastDrillBytes: number | null;
  /** 超期提醒去重（本地日期） */
  lastStaleNoticeDate: string | null;
  /** 一次性提示（如空间不足淘汰备份） */
  lastNotice: string | null;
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
  /** 备份创建时的应用版本 */
  appVersion?: string;
  /** manifest.format 是否为当前应用支持的版本 */
  compatible?: boolean;
  /** manifest 格式版本 */
  format?: number;
}

export interface BackupView {
  settings: BackupSettings;
  status: BackupStatus;
  defaultTargetDir: string;
  /** 当前应用版本，用于恢复确认提示 */
  currentAppVersion: string;
  backups: BackupSummary[];
}

export interface BackupCleanupPreviewEntry {
  path: string;
  createdAt: string;
  totalBytes: number;
}

export interface BackupCleanupPreview {
  remove: BackupCleanupPreviewEntry[];
  /** 释放空间上限（硬链接共享时实际释放更少） */
  freedBytes: number;
}

export interface BackupDrillResult {
  ok: boolean;
  /** 抽样并成功复制校验的文件数 */
  files: number;
  /** 抽样文件与数据库副本的总字节数 */
  bytes: number;
  databases: number;
  at: string;
  error?: string;
}

export const EMPTY_BACKUP_STATUS: BackupStatus = {
  lastSuccessAt: null,
  lastError: null,
  lastSize: null,
  lastPath: null,
  lastAttemptAt: null,
  lastVerifyAt: null,
  lastVerifyOk: null,
  lastDrillAt: null,
  lastDrillOk: null,
  lastDrillError: null,
  lastDrillFiles: null,
  lastDrillBytes: null,
  lastStaleNoticeDate: null,
  lastNotice: null,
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
    staleAlertDays: clampInt(
      obj.staleAlertDays,
      0,
      30,
      DEFAULT_STALE_ALERT_DAYS,
    ),
    drillEnabled:
      typeof obj.drillEnabled === 'boolean' ? obj.drillEnabled : true,
    drillIntervalDays: clampInt(
      obj.drillIntervalDays,
      MIN_DRILL_INTERVAL_DAYS,
      MAX_DRILL_INTERVAL_DAYS,
      DEFAULT_DRILL_INTERVAL_DAYS,
    ),
  };
}

export function normalizeBackupStatus(value: unknown): BackupStatus {
  const obj =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const str = (input: unknown): string | null =>
    typeof input === 'string' ? input : null;
  const bool = (input: unknown): boolean | null =>
    typeof input === 'boolean' ? input : null;
  const num = (input: unknown): number | null =>
    typeof input === 'number' && Number.isFinite(input) ? input : null;
  return {
    lastSuccessAt: str(obj.lastSuccessAt),
    lastError: str(obj.lastError),
    lastSize: num(obj.lastSize),
    lastPath: str(obj.lastPath),
    lastAttemptAt: str(obj.lastAttemptAt),
    lastVerifyAt: str(obj.lastVerifyAt),
    lastVerifyOk: bool(obj.lastVerifyOk),
    lastDrillAt: str(obj.lastDrillAt),
    lastDrillOk: bool(obj.lastDrillOk),
    lastDrillError: str(obj.lastDrillError),
    lastDrillFiles: num(obj.lastDrillFiles),
    lastDrillBytes: num(obj.lastDrillBytes),
    lastStaleNoticeDate: str(obj.lastStaleNoticeDate),
    lastNotice: str(obj.lastNotice),
  };
}
