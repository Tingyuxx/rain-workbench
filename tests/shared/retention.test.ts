import { describe, expect, it } from 'vitest';
import {
  retentionTimestamp,
  selectAutoKeep,
} from '@workbench/shared/backup/retention';

const DAY = 24 * 60 * 60 * 1000;
// 本地中午，避免时区导致跨日/跨月判断抖动
const BASE = new Date(2026, 5, 20, 12).getTime();

function entries(count: number): Array<{ dir: string; createdAt: number }> {
  return Array.from({ length: count }, (_, index) => ({
    dir: `d${index}`,
    createdAt: BASE - index * DAY,
  }));
}

describe('GFS auto retention', () => {
  it('keeps the newest N daily backups', () => {
    const keep = selectAutoKeep(entries(20), {
      daily: 3,
      weekly: 0,
      monthly: 0,
    });
    expect([...keep].sort()).toEqual(['d0', 'd1', 'd2']);
  });

  it('keeps one representative per recent week and month', () => {
    // BASE=6/20 周六（周一 6/15）；d6=6/14 周日属上一周（周一 6/08），是那周最新
    const week = selectAutoKeep(entries(30), {
      daily: 0,
      weekly: 2,
      monthly: 0,
    });
    expect([...week].sort()).toEqual(['d0', 'd6']);

    // BASE=6/20 本地：d0 属 6 月，d20=5/31 属 5 月
    const month = selectAutoKeep(entries(40), {
      daily: 0,
      weekly: 0,
      monthly: 2,
    });
    expect([...month].sort()).toEqual(['d0', 'd20']);
  });

  it('disables a tier when its count is zero', () => {
    expect(
      selectAutoKeep(entries(10), { daily: 0, weekly: 0, monthly: 0 }).size,
    ).toBe(0);
    expect(
      selectAutoKeep(entries(10), { daily: 0, weekly: 2, monthly: 0 }).size,
    ).toBe(2);
  });
});

describe('retention timestamp', () => {
  const now = new Date(BASE);

  it('uses a valid manifest time', () => {
    expect(
      retentionTimestamp(
        new Date(BASE - DAY).toISOString(),
        'workbench-20260619-120000',
        now,
      ),
    ).toBe(BASE - DAY);
  });

  it('falls back to the directory name for future timestamps', () => {
    expect(
      retentionTimestamp(
        new Date(BASE + 10 * DAY).toISOString(),
        'workbench-20260620-120000',
        now,
      ),
    ).toBe(BASE);
  });

  it('falls back to the directory name for invalid timestamps', () => {
    expect(
      retentionTimestamp('bad-date', 'workbench-20260618-090000', now),
    ).toBe(new Date(2026, 5, 18, 9).getTime());
  });

  it('returns zero when neither source is usable', () => {
    expect(retentionTimestamp('bad-date', 'broken-dir', now)).toBe(0);
  });
});
