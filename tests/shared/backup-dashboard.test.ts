import { describe, expect, it } from 'vitest';
import {
  applyRunToHistory,
  buildDashboard,
  computeGrowth,
  emptyHistory,
  MAX_HISTORY_DAYS,
  normalizeHistory,
  recordDrill,
  recordVerify,
  type BackupHistoryFile,
} from '@workbench/shared/backup/dashboard';

const storage = {
  backupCount: 2,
  logicalBytes: 1000,
  linkedBytes: 400,
  trashCount: 0,
};

function day(offset: number, bytes: number): BackupHistoryFile['days'] {
  return [
    {
      date: `2026-12-${String(offset).padStart(2, '0')}`,
      success: 1,
      failure: 0,
      bytes,
      linkedBytes: 0,
    },
  ];
}

describe('backup dashboard history', () => {
  it('accumulates success, failure and cancelled runs into day buckets', () => {
    let history = emptyHistory();
    history = applyRunToHistory(history, {
      startedAt: '2026-12-13T01:00:00.000Z',
      ok: true,
      totalBytes: 100,
      linkedBytes: 40,
    });
    history = applyRunToHistory(history, {
      startedAt: '2026-12-13T02:00:00.000Z',
      ok: true,
      totalBytes: 50,
      linkedBytes: 10,
    });
    history = applyRunToHistory(history, {
      startedAt: '2026-12-13T03:00:00.000Z',
      ok: false,
      totalBytes: 0,
    });
    history = applyRunToHistory(history, {
      startedAt: '2026-12-13T04:00:00.000Z',
      ok: false,
      cancelled: true,
      totalBytes: 0,
    });

    expect(history.totals).toEqual({
      success: 2,
      failure: 1,
      cancelled: 1,
    });
    const bucket = history.days.find((item) => item.date.startsWith('2026-12-13'));
    expect(bucket?.success).toBe(2);
    expect(bucket?.failure).toBe(1);
    expect(bucket?.bytes).toBe(150);
    expect(bucket?.linkedBytes).toBe(50);
  });

  it('caps history days and event lists', () => {
    let history = emptyHistory();
    for (let index = 0; index < MAX_HISTORY_DAYS + 5; index += 1) {
      const date = new Date(2024, 0, 1 + index);
      history = applyRunToHistory(history, {
        startedAt: date.toISOString(),
        ok: true,
        totalBytes: 1,
      });
      history = recordVerify(history, { at: date.toISOString(), ok: true });
      history = recordDrill(history, {
        at: date.toISOString(),
        ok: true,
        files: 1,
        bytes: 1,
      });
    }
    expect(history.days).toHaveLength(MAX_HISTORY_DAYS);
    expect(history.verifies).toHaveLength(50);
    expect(history.drills).toHaveLength(50);
  });

  it('normalizes malformed history safely', () => {
    const history = normalizeHistory({
      totals: { success: 3, failure: -1, cancelled: 'x' },
      days: [{ date: '2026-12-12', bytes: 10 }, null],
      verifies: [{ at: '2026-12-12', ok: true }, { bad: true }],
      drills: [],
    });
    expect(history.totals).toEqual({
      success: 3,
      failure: 0,
      cancelled: 0,
    });
    expect(history.days).toHaveLength(1);
    expect(history.verifies).toHaveLength(1);
  });
});

describe('computeGrowth', () => {
  const now = new Date(2026, 11, 13, 12, 0, 0);

  it('averages positive days in the recent window', () => {
    const days = [
      ...day(10, 100),
      ...day(11, 200),
      ...day(12, 300),
    ];
    const growth = computeGrowth(days, 6000, now, 14);
    expect(growth.perDayBytes).toBe(200);
    expect(growth.daysUntilFull).toBe(30);
    expect(growth.sampleDays).toBe(3);
  });

  it('handles zero growth and missing free space', () => {
    expect(computeGrowth([], 1000, now).perDayBytes).toBe(0);
    expect(computeGrowth([], 1000, now).daysUntilFull).toBeNull();
    const growth = computeGrowth([...day(12, 300)], null, now);
    expect(growth.perDayBytes).toBe(300);
    expect(growth.daysUntilFull).toBeNull();
  });

  it('ignores days outside the sample window and future days', () => {
    const days = [
      {
        date: '2026-11-01',
        success: 1,
        failure: 0,
        bytes: 9999,
        linkedBytes: 0,
      },
      {
        date: '2026-12-20',
        success: 1,
        failure: 0,
        bytes: 8888,
        linkedBytes: 0,
      },
      ...day(12, 100),
    ];
    const growth = computeGrowth(days, 1000, now, 14);
    expect(growth.perDayBytes).toBe(100);
  });
});

describe('buildDashboard', () => {
  it('returns sorted days and growth', () => {
    const history = applyRunToHistory(emptyHistory(), {
      startedAt: new Date(2026, 11, 13, 1).toISOString(),
      ok: true,
      totalBytes: 500,
    });
    const dashboard = buildDashboard({
      history,
      storage,
      targetDir: 'D:/backups',
      freeBytes: 5000,
      now: new Date(2026, 11, 13, 12),
    });
    expect(dashboard.storage).toEqual(storage);
    expect(dashboard.days).toHaveLength(1);
    expect(dashboard.growth.perDayBytes).toBe(500);
    expect(dashboard.growth.daysUntilFull).toBe(10);
  });
});
