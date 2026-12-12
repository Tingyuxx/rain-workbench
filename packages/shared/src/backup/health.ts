import type { BackupSettings, BackupStatus } from './backup';

const DAY_MS = 86_400_000;

/** 自动备份失败后的退避重试间隔：15 分钟、1 小时、4 小时。 */
export const BACKUP_RETRY_DELAYS_MS = [15 * 60_000, 60 * 60_000, 4 * 60 * 60_000];

export type BackupHealthLevel = 'never' | 'error' | 'stale' | 'ok';

export interface BackupHealth {
  level: BackupHealthLevel;
  /** 距上次成功的天数；从未成功为 null */
  ageDays: number | null;
  nextAutoHint: string;
}

export function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 上次成功早于昨天 00:00（昨天与今天都没有成功）时视为错过一整天。 */
export function isMissedDay(lastSuccessAt: string | null, now: Date): boolean {
  if (!lastSuccessAt) return false;
  const last = Date.parse(lastSuccessAt);
  if (!Number.isFinite(last)) return false;
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();
  return last < startOfToday - DAY_MS;
}

export function computeBackupHealth(
  settings: BackupSettings,
  status: BackupStatus,
  now: Date,
): BackupHealth {
  const last = status.lastSuccessAt ? Date.parse(status.lastSuccessAt) : NaN;
  const ageDays = Number.isFinite(last)
    ? Math.max(0, Math.floor((now.getTime() - last) / DAY_MS))
    : null;

  let level: BackupHealthLevel;
  if (ageDays === null) level = 'never';
  else if (status.lastError) level = 'error';
  else if (
    settings.staleAlertDays > 0 &&
    ageDays >= settings.staleAlertDays
  ) {
    level = 'stale';
  } else level = 'ok';

  return { level, ageDays, nextAutoHint: nextAutoHint(settings, now) };
}

/** 启动后首次自动备份的延迟：错过整天则立即补跑，否则用配置/覆盖值。 */
export function initialAutoDelayMs(
  settings: BackupSettings,
  status: BackupStatus,
  now: Date,
  override?: number,
): number {
  if (isMissedDay(status.lastSuccessAt, now)) return 0;
  if (override !== undefined && Number.isFinite(override) && override >= 0) {
    return override;
  }
  return settings.autoDelayMs;
}

/** 下次自动备份的界面提示文案。 */
export function nextAutoHint(settings: BackupSettings, now: Date): string {
  if (!settings.enabled) return '已关闭';
  if (settings.lastAutoDate === localDateKey(now)) return '明天首次启动后';
  const seconds = Math.round(settings.autoDelayMs / 1000);
  return seconds <= 0 ? '今天启动后立即执行' : `今天启动后约 ${seconds} 秒`;
}

/** 第 attempt 次失败后的重试间隔；超出次数返回 null。 */
export function retryDelayMs(attempt: number): number | null {
  if (attempt < 0 || attempt >= BACKUP_RETRY_DELAYS_MS.length) return null;
  return BACKUP_RETRY_DELAYS_MS[attempt] ?? null;
}

/**
 * 恢复演练是否到期：从未演练视为到期；上次失败则在 1 天后重试，
 * 避免一次失败把下次演练推迟整个间隔。
 */
export function isDrillDue(
  lastDrillAt: string | null,
  intervalDays: number,
  now: Date,
  lastDrillOk: boolean | null = null,
): boolean {
  if (!lastDrillAt) return true;
  const last = Date.parse(lastDrillAt);
  if (!Number.isFinite(last)) return true;
  const interval = lastDrillOk === false ? 1 : intervalDays;
  return now.getTime() - last >= interval * DAY_MS;
}
