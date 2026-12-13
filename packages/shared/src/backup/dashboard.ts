import type { BackupStorageStats } from './backup';

/** 历史最多保留天数与事件条数。 */
export const MAX_HISTORY_DAYS = 730;
export const MAX_VERIFY_EVENTS = 50;
export const MAX_DRILL_EVENTS = 50;
export const GROWTH_SAMPLE_DAYS = 14;

export interface BackupHistoryTotals {
  success: number;
  failure: number;
  cancelled: number;
}

export interface BackupHistoryDay {
  /** 本地日期 YYYY-MM-DD */
  date: string;
  success: number;
  failure: number;
  bytes: number;
  linkedBytes: number;
}

export interface BackupVerifyEvent {
  at: string;
  ok: boolean;
  error?: string;
}

export interface BackupDrillEvent {
  at: string;
  ok: boolean;
  error?: string;
  files: number;
  bytes: number;
}

export interface BackupHistoryFile {
  totals: BackupHistoryTotals;
  days: BackupHistoryDay[];
  verifies: BackupVerifyEvent[];
  drills: BackupDrillEvent[];
}

export interface BackupGrowth {
  perDayBytes: number;
  daysUntilFull: number | null;
  sampleDays: number;
}

export interface BackupDashboardData {
  totals: BackupHistoryTotals;
  days: BackupHistoryDay[];
  verifies: BackupVerifyEvent[];
  drills: BackupDrillEvent[];
  storage: BackupStorageStats;
  targetDir: string;
  freeBytes: number | null;
  growth: BackupGrowth;
}

export interface BackupRunSummary {
  startedAt: string;
  ok: boolean;
  cancelled?: boolean;
  totalBytes: number;
  linkedBytes?: number;
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : 0;
}

/** 本地日期键，与备份的每日去重口径一致。 */
export function localDateKey(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  );
}

export function emptyHistory(): BackupHistoryFile {
  return {
    totals: { success: 0, failure: 0, cancelled: 0 },
    days: [],
    verifies: [],
    drills: [],
  };
}

function normalizeDay(value: unknown): BackupHistoryDay | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.date !== 'string' || !record.date) return null;
  return {
    date: record.date,
    success: finite(record.success),
    failure: finite(record.failure),
    bytes: finite(record.bytes),
    linkedBytes: finite(record.linkedBytes),
  };
}

function normalizeVerify(value: unknown): BackupVerifyEvent | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.at !== 'string' || typeof record.ok !== 'boolean') {
    return null;
  }
  return {
    at: record.at,
    ok: record.ok,
    ...(typeof record.error === 'string' ? { error: record.error } : {}),
  };
}

function normalizeDrill(value: unknown): BackupDrillEvent | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.at !== 'string' || typeof record.ok !== 'boolean') {
    return null;
  }
  return {
    at: record.at,
    ok: record.ok,
    files: finite(record.files),
    bytes: finite(record.bytes),
    ...(typeof record.error === 'string' ? { error: record.error } : {}),
  };
}

function sortDays(days: BackupHistoryDay[]): BackupHistoryDay[] {
  return [...days]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-MAX_HISTORY_DAYS);
}

/** 容错解析历史文件；结构不符时回退空历史。 */
export function normalizeHistory(value: unknown): BackupHistoryFile {
  if (!value || typeof value !== 'object') return emptyHistory();
  const record = value as Record<string, unknown>;
  const totals =
    record.totals && typeof record.totals === 'object'
      ? (record.totals as Record<string, unknown>)
      : {};
  const days = Array.isArray(record.days)
    ? (record.days.map(normalizeDay).filter(Boolean) as BackupHistoryDay[])
    : [];
  const verifies = Array.isArray(record.verifies)
    ? (record.verifies
        .map(normalizeVerify)
        .filter(Boolean) as BackupVerifyEvent[])
    : [];
  const drills = Array.isArray(record.drills)
    ? (record.drills.map(normalizeDrill).filter(Boolean) as BackupDrillEvent[])
    : [];
  return {
    totals: {
      success: finite(totals.success),
      failure: finite(totals.failure),
      cancelled: finite(totals.cancelled),
    },
    days: sortDays(days),
    verifies: verifies.slice(0, MAX_VERIFY_EVENTS),
    drills: drills.slice(0, MAX_DRILL_EVENTS),
  };
}

/** 把一次备份运行累计进历史（成功/失败/取消 + 日桶）。 */
export function applyRunToHistory(
  history: BackupHistoryFile,
  run: BackupRunSummary,
): BackupHistoryFile {
  const totals = { ...history.totals };
  const days = new Map(history.days.map((day) => [day.date, { ...day }]));

  const parsed = new Date(run.startedAt);
  const date = Number.isFinite(parsed.getTime()) ? localDateKey(parsed) : '';
  const day = date
    ? days.get(date) ?? {
        date,
        success: 0,
        failure: 0,
        bytes: 0,
        linkedBytes: 0,
      }
    : null;

  if (run.cancelled) {
    totals.cancelled += 1;
  } else if (run.ok) {
    totals.success += 1;
    if (day) {
      day.success += 1;
      day.bytes += finite(run.totalBytes);
      day.linkedBytes += finite(run.linkedBytes);
    }
  } else {
    totals.failure += 1;
    if (day) day.failure += 1;
  }
  if (date && day) days.set(date, day);

  return {
    totals,
    days: sortDays([...days.values()]),
    verifies: history.verifies,
    drills: history.drills,
  };
}

export function recordVerify(
  history: BackupHistoryFile,
  event: BackupVerifyEvent,
): BackupHistoryFile {
  return {
    ...history,
    verifies: [event, ...history.verifies].slice(0, MAX_VERIFY_EVENTS),
  };
}

export function recordDrill(
  history: BackupHistoryFile,
  event: BackupDrillEvent,
): BackupHistoryFile {
  return {
    ...history,
    drills: [event, ...history.drills].slice(0, MAX_DRILL_EVENTS),
  };
}

/** 用最近窗口内的正增长日桶估算日均增长与写满天数。 */
export function computeGrowth(
  days: BackupHistoryDay[],
  freeBytes: number | null,
  now: Date,
  sampleDays = GROWTH_SAMPLE_DAYS,
): BackupGrowth {
  const cutoff = localDateKey(
    new Date(now.getTime() - (sampleDays - 1) * 24 * 60 * 60 * 1000),
  );
  const todayKey = localDateKey(now);
  const window = days.filter(
    (day) => day.date >= cutoff && day.date <= todayKey && day.bytes > 0,
  );
  const sampleCount = window.length;
  const perDayBytes =
    sampleCount > 0
      ? Math.round(
          window.reduce((sum, day) => sum + day.bytes, 0) / sampleCount,
        )
      : 0;
  const daysUntilFull =
    freeBytes !== null && freeBytes > 0 && perDayBytes > 0
      ? Math.max(1, Math.floor(freeBytes / perDayBytes))
      : null;
  return { perDayBytes, daysUntilFull, sampleDays: sampleCount };
}

export interface BuildDashboardInput {
  history: BackupHistoryFile;
  storage: BackupStorageStats;
  targetDir: string;
  freeBytes: number | null;
  now: Date;
}

export function buildDashboard({
  history,
  storage,
  targetDir,
  freeBytes,
  now,
}: BuildDashboardInput): BackupDashboardData {
  return {
    totals: history.totals,
    days: [...history.days].sort((a, b) => a.date.localeCompare(b.date)),
    verifies: history.verifies,
    drills: history.drills,
    storage,
    targetDir,
    freeBytes,
    growth: computeGrowth(history.days, freeBytes, now),
  };
}
