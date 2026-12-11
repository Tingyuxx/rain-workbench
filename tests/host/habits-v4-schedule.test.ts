import { describe, expect, it } from 'vitest';
import {
  computeStreak,
  isCompleted,
  isDue,
  weekValue,
  weeklyRequirement,
} from '../../apps/desktop-host/src/habits-v4-schedule';
import type {
  HabitLogV4,
  HabitV4,
} from '../../apps/desktop-host/src/habits-v4-types';

function habit(overrides: Partial<HabitV4> = {}): HabitV4 {
  return {
    id: 'h1',
    name: '运动',
    icon: 'sport',
    color: '#3f7d95',
    groupId: null,
    schedule: { type: 'daily' },
    goal: { type: 'check' },
    noteEnabled: true,
    createdAt: '2026-01-01',
    archivedAt: null,
    pauses: [],
    sort: 0,
    ...overrides,
  };
}

function log(date: string, value = 1, skipped = false): HabitLogV4 {
  return {
    habitId: 'h1',
    date,
    value,
    note: '',
    skipped,
    updated: '2026-12-10T00:00:00.000Z',
  };
}

function mapOf(logs: HabitLogV4[]): Map<string, HabitLogV4> {
  return new Map(logs.map((item) => [item.date, item]));
}

describe('habits v4 schedule', () => {
  it('supports daily, weekdays, everyNDays and weekly quotas', () => {
    expect(isDue(habit(), '2026-12-10')).toBe(true);
    const weekdays = habit({ schedule: { type: 'weekdays', days: [1, 3] } });
    expect(isDue(weekdays, '2026-12-07')).toBe(true); // 周一
    expect(isDue(weekdays, '2026-12-08')).toBe(false);
    const every = habit({
      schedule: { type: 'everyNDays', n: 3, anchor: '2026-12-01' },
    });
    expect(isDue(every, '2026-12-04')).toBe(true);
    expect(isDue(every, '2026-12-05')).toBe(false);
    const weekly = habit({ schedule: { type: 'timesPerWeek', times: 3 } });
    expect(isDue(weekly, '2026-12-10')).toBe(true);
  });

  it('handles archived dates and paused intervals', () => {
    const habit1 = habit({ archivedAt: '2026-12-09' });
    expect(isDue(habit1, '2026-12-08')).toBe(true);
    expect(isDue(habit1, '2026-12-09')).toBe(false);

    const paused = habit({ pauses: [{ from: '2026-12-05', to: null }] });
    expect(isDue(paused, '2026-12-04')).toBe(true);
    expect(isDue(paused, '2026-12-05')).toBe(false);
  });

  it('evaluates atLeast, atMost, duration and free goals', () => {
    expect(isCompleted({ type: 'check' }, 1)).toBe(true);
    expect(isCompleted({ type: 'atLeast', target: 30, unit: '个' }, 29)).toBe(
      false,
    );
    expect(isCompleted({ type: 'atLeast', target: 30, unit: '个' }, 30)).toBe(
      true,
    );
    expect(isCompleted({ type: 'atMost', limit: 1, unit: '小时' }, 0)).toBe(
      true,
    );
    expect(isCompleted({ type: 'atMost', limit: 1, unit: '小时' }, 2)).toBe(
      false,
    );
    expect(isCompleted({ type: 'duration', minutes: 30 }, 30)).toBe(true);
    expect(isCompleted({ type: 'free', unit: '个' }, 0)).toBe(false);
    expect(isCompleted({ type: 'free', unit: '个' }, 5)).toBe(true);
  });

  it('counts weekly value and lowers requirement for paused/skipped days', () => {
    const weekly = habit({ schedule: { type: 'timesPerWeek', times: 5 } });
    const logs = mapOf([
      log('2026-12-07'),
      log('2026-12-08'),
      log('2026-12-09', 0, true),
    ]);
    expect(weekValue(weekly, logs, '2026-12-10')).toBe(2);
    expect(weeklyRequirement(weekly, logs, '2026-12-07')).toBe(5);

    const paused = habit({
      schedule: { type: 'timesPerWeek', times: 5 },
      pauses: [{ from: '2026-12-07', to: '2026-12-10' }],
    });
    expect(weeklyRequirement(paused, logs, '2026-12-07')).toBe(4);
  });

  it('narrows weekly quotas to active days for mid-week creation and archive', () => {
    const logs = mapOf([
      log('2026-12-11'),
      log('2026-12-12'),
      log('2026-12-13'),
    ]);
    const created = habit({
      schedule: { type: 'timesPerWeek', times: 5 },
      createdAt: '2026-12-11',
    });
    expect(weeklyRequirement(created, logs, '2026-12-07')).toBe(3);
    expect(weekValue(created, logs, '2026-12-13')).toBe(3);

    const archived = habit({
      schedule: { type: 'timesPerWeek', times: 5 },
      archivedAt: '2026-12-11',
    });
    expect(weeklyRequirement(archived, logs, '2026-12-07')).toBe(4);
    expect(weekValue(archived, logs, '2026-12-13')).toBe(0);
  });

  it('keeps daily streak across skipped and paused days', () => {
    const paused = habit({ pauses: [{ from: '2026-12-06', to: null }] });
    const logs = mapOf([log('2026-12-05'), log('2026-12-04')]);
    expect(computeStreak(paused, logs, '2026-12-08')).toEqual({
      streak: 2,
      unit: 'day',
    });

    const skipped = habit();
    const withSkip = mapOf([
      log('2026-12-08'),
      log('2026-12-07', 0, true),
      log('2026-12-06'),
    ]);
    expect(computeStreak(skipped, withSkip, '2026-12-08')).toEqual({
      streak: 2,
      unit: 'day',
    });
  });

  it('computes weekly streak with quota after pauses', () => {
    const weekly = habit({ schedule: { type: 'timesPerWeek', times: 2 } });
    const logs = [
      log('2026-12-01'),
      log('2026-12-02'),
      log('2026-12-08'),
      log('2026-12-09'),
    ];
    expect(computeStreak(weekly, mapOf(logs), '2026-12-10')).toEqual({
      streak: 2,
      unit: 'week',
    });
  });
});
