import { describe, expect, it } from 'vitest';
import {
  normalizeBackupSettings,
  normalizeBackupStatus,
  type BackupSettings,
  type BackupStatus,
} from '@workbench/shared/backup/backup';
import {
  BACKUP_RETRY_DELAYS_MS,
  computeBackupHealth,
  initialAutoDelayMs,
  isDrillDue,
  isMissedDay,
  nextAutoHint,
  retryDelayMs,
} from '@workbench/shared/backup/health';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 12, 12);

function settings(patch: Partial<BackupSettings> = {}): BackupSettings {
  return normalizeBackupSettings(patch, 'C:/backups');
}

function status(patch: Partial<BackupStatus> = {}): BackupStatus {
  return normalizeBackupStatus(patch);
}

describe('backup settings normalization', () => {
  it('fills health defaults for legacy settings files', () => {
    const value = settings();
    expect(value.staleAlertDays).toBe(3);
    expect(value.drillEnabled).toBe(true);
    expect(value.drillIntervalDays).toBe(30);
  });

  it('clamps the new numeric fields', () => {
    expect(settings({ staleAlertDays: -5 }).staleAlertDays).toBe(0);
    expect(settings({ staleAlertDays: 99 }).staleAlertDays).toBe(30);
    expect(settings({ drillIntervalDays: 1 }).drillIntervalDays).toBe(7);
    expect(settings({ drillIntervalDays: 999 }).drillIntervalDays).toBe(90);
    expect(settings({ drillEnabled: false }).drillEnabled).toBe(false);
  });

  it('fills status defaults for legacy status files', () => {
    const value = status();
    expect(value.lastAttemptAt).toBeNull();
    expect(value.lastVerifyOk).toBeNull();
    expect(value.lastDrillOk).toBeNull();
    expect(value.lastDrillFiles).toBeNull();
    expect(value.lastStaleNoticeDate).toBeNull();
    expect(value.lastNotice).toBeNull();
  });

  it('keeps valid status fields', () => {
    const value = status({
      lastVerifyOk: false,
      lastDrillFiles: 12,
      lastDrillBytes: 1024,
      lastNotice: 'hello',
    });
    expect(value.lastVerifyOk).toBe(false);
    expect(value.lastDrillFiles).toBe(12);
    expect(value.lastDrillBytes).toBe(1024);
    expect(value.lastNotice).toBe('hello');
  });
});

describe('backup health', () => {
  it('reports never when no backup succeeded', () => {
    const health = computeBackupHealth(settings(), status(), NOW);
    expect(health.level).toBe('never');
    expect(health.ageDays).toBeNull();
  });

  it('reports ok for a recent success', () => {
    const health = computeBackupHealth(
      settings(),
      status({ lastSuccessAt: new Date(NOW.getTime() - DAY).toISOString() }),
      NOW,
    );
    expect(health.level).toBe('ok');
    expect(health.ageDays).toBe(1);
  });

  it('reports error when the last attempt failed', () => {
    const health = computeBackupHealth(
      settings(),
      status({
        lastSuccessAt: new Date(NOW.getTime() - DAY).toISOString(),
        lastError: 'disk full',
      }),
      NOW,
    );
    expect(health.level).toBe('error');
  });

  it('reports stale past the configured threshold', () => {
    const health = computeBackupHealth(
      settings({ staleAlertDays: 3 }),
      status({ lastSuccessAt: new Date(NOW.getTime() - 4 * DAY).toISOString() }),
      NOW,
    );
    expect(health.level).toBe('stale');
    expect(health.ageDays).toBe(4);
  });

  it('disables stale alerts when the threshold is zero', () => {
    const health = computeBackupHealth(
      settings({ staleAlertDays: 0 }),
      status({ lastSuccessAt: new Date(NOW.getTime() - 30 * DAY).toISOString() }),
      NOW,
    );
    expect(health.level).toBe('ok');
  });
});

describe('missed day detection', () => {
  it('treats no history and yesterday as not missed', () => {
    expect(isMissedDay(null, NOW)).toBe(false);
    expect(
      isMissedDay(new Date(2026, 11, 11, 23, 0).toISOString(), NOW),
    ).toBe(false);
  });

  it('treats a gap of a full day as missed', () => {
    expect(
      isMissedDay(new Date(2026, 11, 10, 23, 0).toISOString(), NOW),
    ).toBe(true);
  });

  it('ignores invalid timestamps', () => {
    expect(isMissedDay('not-a-date', NOW)).toBe(false);
  });
});

describe('initial auto delay', () => {
  it('runs immediately after a missed day', () => {
    expect(
      initialAutoDelayMs(
        settings({ autoDelayMs: 30_000 }),
        status({ lastSuccessAt: new Date(2026, 11, 10, 23).toISOString() }),
        NOW,
      ),
    ).toBe(0);
  });

  it('uses the override or the configured delay otherwise', () => {
    expect(
      initialAutoDelayMs(settings({ autoDelayMs: 30_000 }), status(), NOW, 5000),
    ).toBe(5000);
    expect(
      initialAutoDelayMs(settings({ autoDelayMs: 30_000 }), status(), NOW),
    ).toBe(30_000);
  });
});

describe('next auto hint', () => {
  it('reports disabled and today/missed states', () => {
    expect(nextAutoHint(settings({ enabled: false }), NOW)).toBe('已关闭');
    expect(nextAutoHint(settings({ lastAutoDate: '2026-12-12' }), NOW)).toBe(
      '明天首次启动后',
    );
    expect(nextAutoHint(settings({ autoDelayMs: 30_000 }), NOW)).toBe(
      '今天启动后约 30 秒',
    );
    expect(nextAutoHint(settings({ autoDelayMs: 0 }), NOW)).toBe(
      '今天启动后立即执行',
    );
  });
});

describe('retry backoff', () => {
  it('returns the configured delays and stops afterwards', () => {
    expect(BACKUP_RETRY_DELAYS_MS).toEqual([900_000, 3_600_000, 14_400_000]);
    expect(retryDelayMs(0)).toBe(900_000);
    expect(retryDelayMs(1)).toBe(3_600_000);
    expect(retryDelayMs(2)).toBe(14_400_000);
    expect(retryDelayMs(3)).toBeNull();
    expect(retryDelayMs(-1)).toBeNull();
  });
});

describe('drill due', () => {
  it('is due when never run or past the interval', () => {
    expect(isDrillDue(null, 30, NOW)).toBe(true);
    expect(isDrillDue('bad-date', 30, NOW)).toBe(true);
    expect(
      isDrillDue(new Date(NOW.getTime() - 29 * DAY).toISOString(), 30, NOW),
    ).toBe(false);
    expect(
      isDrillDue(new Date(NOW.getTime() - 30 * DAY).toISOString(), 30, NOW),
    ).toBe(true);
  });

  it('retries a failed drill after one day instead of the full interval', () => {
    expect(
      isDrillDue(
        new Date(NOW.getTime() - DAY).toISOString(),
        30,
        NOW,
        false,
      ),
    ).toBe(true);
    expect(
      isDrillDue(
        new Date(NOW.getTime() - 60 * 60_000).toISOString(),
        30,
        NOW,
        false,
      ),
    ).toBe(false);
    expect(
      isDrillDue(
        new Date(NOW.getTime() - 2 * DAY).toISOString(),
        30,
        NOW,
        true,
      ),
    ).toBe(false);
  });
});
