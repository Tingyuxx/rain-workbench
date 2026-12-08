import { describe, expect, it } from 'vitest';
import {
  computeStreak,
  isCompleted,
  isDue,
  buildViews,
} from '../../apps/desktop-host/src/habits-stats';
import type {
  Habit,
  HabitRecord,
} from '../../apps/desktop-host/src/habits-store';

function habit(overrides: Partial<Habit> = {}): Habit {
  return {
    id: 'h1',
    name: '运动',
    frequency: { type: 'daily' },
    target: { type: 'check' },
    created: '2026-12-01T00:00:00.000Z',
    archived: false,
    paused: false,
    sort: 0,
    ...overrides,
  };
}

function record(date: string, value = 1): HabitRecord {
  return {
    habitId: 'h1',
    date,
    value,
    note: '',
    updated: '2026-12-07T00:00:00.000Z',
  };
}

function mapOf(records: HabitRecord[]): Map<string, HabitRecord> {
  return new Map(records.map((item) => [item.date, item]));
}

describe('habit stats', () => {
  it('checks due rules for daily, days and paused habits', () => {
    expect(isDue(habit(), '2026-12-07')).toBe(true);
    const mondays = habit({ frequency: { type: 'days', days: [1] } });
    expect(isDue(mondays, '2026-12-07')).toBe(true); // 周一
    expect(isDue(mondays, '2026-12-08')).toBe(false);
    expect(isDue(habit({ paused: true }), '2026-12-07')).toBe(false);
    expect(isDue(habit({ archived: true }), '2026-12-07')).toBe(false);
  });

  it('checks completion by target type', () => {
    expect(isCompleted(habit(), 1)).toBe(true);
    expect(isCompleted(habit(), 0)).toBe(false);
    const cups = habit({
      target: { type: 'count', amount: 8, unit: '杯' },
    });
    expect(isCompleted(cups, 7)).toBe(false);
    expect(isCompleted(cups, 8)).toBe(true);
    const reading = habit({ target: { type: 'duration', minutes: 30 } });
    expect(isCompleted(reading, 29)).toBe(false);
    expect(isCompleted(reading, 30)).toBe(true);
  });

  it('counts a daily streak and ignores an unfinished today', () => {
    const records = mapOf([
      record('2026-12-07'),
      record('2026-12-06'),
      record('2026-12-05'),
    ]);
    expect(computeStreak(habit(), records, '2026-12-07')).toEqual({
      streak: 3,
      unit: 'day',
    });

    const withoutToday = mapOf([
      record('2026-12-06'),
      record('2026-12-05'),
    ]);
    expect(computeStreak(habit(), withoutToday, '2026-12-07')).toEqual({
      streak: 2,
      unit: 'day',
    });
  });

  it('counts a streak for selected weekdays', () => {
    const mondays = habit({ frequency: { type: 'days', days: [1] } });
    const records = mapOf([
      record('2026-12-07'),
      record('2026-11-30'),
      record('2026-11-23'),
    ]);
    expect(computeStreak(mondays, records, '2026-12-07')).toEqual({
      streak: 3,
      unit: 'day',
    });
  });

  it('counts weekly streaks when the weekly target is met', () => {
    const weekly = habit({ frequency: { type: 'weekly', times: 2 } });
    const records = mapOf([
      record('2026-12-07'),
      record('2026-12-08'),
      record('2026-11-30'),
      record('2026-12-01'),
    ]);
    expect(computeStreak(weekly, records, '2026-12-08')).toEqual({
      streak: 2,
      unit: 'week',
    });
  });

  it('marks a weekly habit done once the weekly quota is met', () => {
    const weekly = habit({ frequency: { type: 'weekly', times: 2 } });
    const views = buildViews(
      [weekly],
      [record('2026-12-07'), record('2026-12-08')],
      '2026-12-08',
    );
    expect(views[0]).toMatchObject({
      todayDue: true,
      todayDone: true,
      weekValue: 2,
    });

    const partial = buildViews([weekly], [record('2026-12-07')], '2026-12-08');
    expect(partial[0]).toMatchObject({ todayDone: false, weekValue: 1 });
  });

  it('ignores future records when counting the current week', () => {
    const weekly = habit({ frequency: { type: 'weekly', times: 2 } });
    const views = buildViews(
      [weekly],
      [record('2026-12-07'), record('2026-12-09')],
      '2026-12-08',
    );
    expect(views[0]).toMatchObject({ todayDone: false, weekValue: 1 });
  });

  it('freezes streaks while a habit is paused', () => {
    const dailyRecords = mapOf([
      record('2026-12-07'),
      record('2026-12-06'),
      record('2026-12-05'),
    ]);
    expect(
      computeStreak(habit({ paused: true }), dailyRecords, '2026-12-10'),
    ).toEqual({ streak: 3, unit: 'day' });

    const weekly = habit({
      frequency: { type: 'weekly', times: 2 },
      paused: true,
    });
    const weeklyRecords = mapOf([
      record('2026-12-07'),
      record('2026-12-08'),
      record('2026-11-30'),
      record('2026-12-01'),
    ]);
    expect(computeStreak(weekly, weeklyRecords, '2026-12-20')).toEqual({
      streak: 2,
      unit: 'week',
    });
  });

  it('builds views with today value and completion', () => {
    const views = buildViews(
      [habit(), habit({ id: 'h2', name: '喝水', target: { type: 'count', amount: 8, unit: '杯' } })],
      [record('2026-12-07'), { ...record('2026-12-07'), habitId: 'h2', value: 5 }],
      '2026-12-07',
    );
    expect(views[0]).toMatchObject({
      todayDue: true,
      todayValue: 1,
      todayDone: true,
      streak: 1,
    });
    expect(views[1]).toMatchObject({
      todayValue: 5,
      todayDone: false,
    });
  });
});
