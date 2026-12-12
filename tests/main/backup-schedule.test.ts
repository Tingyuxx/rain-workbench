import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeBackupSettings,
  normalizeBackupStatus,
  type BackupSettings,
  type BackupStatus,
} from '@workbench/shared/backup/backup';
import { startBackupScheduler } from '../../apps/desktop/src/main/backup/backup-schedule';
import type { BackupService } from '../../apps/desktop/src/main/backup/backup-service';

const NOW = new Date(2026, 11, 12, 12);

interface Stub {
  service: BackupService;
  runDailyBackup: ReturnType<typeof vi.fn>;
  recordStaleNotice: ReturnType<typeof vi.fn>;
  status: BackupStatus;
}

function stub(options: {
  settings?: Partial<BackupSettings>;
  status?: Partial<BackupStatus>;
  run?: () => Promise<'done' | 'already' | 'disabled' | 'busy'>;
}): Stub {
  const settings = normalizeBackupSettings(options.settings ?? {}, 'C:/b');
  const status = normalizeBackupStatus(options.status ?? {});
  const runDailyBackup = vi.fn(
    options.run ?? (async () => 'done' as const),
  );
  const recordStaleNotice = vi.fn(async (date: string) => {
    status.lastStaleNoticeDate = date;
  });
  const service = {
    health: async () => ({ settings, status }),
    runDailyBackup,
    recordStaleNotice,
  } as unknown as BackupService;
  return { service, runDailyBackup, recordStaleNotice, status };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

describe('backup scheduler', () => {
  it('runs immediately after a missed day', async () => {
    const s = stub({
      status: { lastSuccessAt: new Date(2026, 11, 10, 23).toISOString() },
    });
    const scheduler = startBackupScheduler({
      service: s.service,
      now: () => NOW,
      delayMs: 60_000,
    });
    await flush();

    expect(s.runDailyBackup).toHaveBeenCalledWith('2026-12-12');
    scheduler.stop();
  });

  it('retries failures with 15m/1h/4h backoff and notifies once', async () => {
    const s = stub({
      status: { lastSuccessAt: NOW.toISOString() },
      run: async () => {
        throw new Error('boom');
      },
    });
    const onFailure = vi.fn();
    const scheduler = startBackupScheduler({
      service: s.service,
      now: () => NOW,
      delayMs: 0,
      onFailure,
    });
    await flush();
    expect(s.runDailyBackup).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(s.runDailyBackup).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(s.runDailyBackup).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4 * 60 * 60_000);
    expect(s.runDailyBackup).toHaveBeenCalledTimes(4);
    expect(onFailure).toHaveBeenCalledTimes(1);

    scheduler.stop();
  });

  it('repeats the stale notice at most once per day', async () => {
    const s = stub({
      settings: { staleAlertDays: 3 },
      status: { lastSuccessAt: new Date(2026, 11, 8, 12).toISOString() },
      run: async () => 'already',
    });
    const onStale = vi.fn();
    const scheduler = startBackupScheduler({
      service: s.service,
      now: () => NOW,
      delayMs: 0,
      onStale,
    });
    await flush();
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(s.recordStaleNotice).toHaveBeenCalledWith('2026-12-12');

    // 触发下一次每日巡检，同一天不再重复提醒
    await vi.advanceTimersByTimeAsync(12 * 60 * 60_000 + 60_000);
    expect(onStale).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it('does not raise stale alerts while a backup is running', async () => {
    const s = stub({
      settings: { staleAlertDays: 3 },
      status: { lastSuccessAt: new Date(2026, 11, 8, 12).toISOString() },
      run: async () => 'busy',
    });
    const onStale = vi.fn();
    const scheduler = startBackupScheduler({
      service: s.service,
      now: () => NOW,
      delayMs: 0,
      onStale,
    });
    await flush();

    expect(s.runDailyBackup).toHaveBeenCalledTimes(1);
    expect(onStale).not.toHaveBeenCalled();
    scheduler.stop();
  });

  it('resets the backoff when a retry crosses midnight', async () => {
    let current = new Date(2026, 11, 12, 23, 50);
    const s = stub({
      status: { lastSuccessAt: current.toISOString() },
      run: async () => {
        throw new Error('boom');
      },
    });
    const scheduler = startBackupScheduler({
      service: s.service,
      now: () => current,
      delayMs: 0,
    });
    await flush();
    expect(s.runDailyBackup).toHaveBeenCalledTimes(1);

    current = new Date(2026, 11, 13, 0, 5);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(s.runDailyBackup).toHaveBeenCalledTimes(2);

    // 新的一天重新从 15 分钟档开始，而不是继续 1 小时档
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(s.runDailyBackup).toHaveBeenCalledTimes(3);
    scheduler.stop();
  });

  it('schedules the next check at midnight after success', async () => {
    const s = stub({ status: { lastSuccessAt: NOW.toISOString() } });
    const scheduler = startBackupScheduler({
      service: s.service,
      now: () => NOW,
      delayMs: 0,
    });
    await flush();
    expect(s.runDailyBackup).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(12 * 60 * 60_000 + 60_000);
    expect(s.runDailyBackup).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });
});
