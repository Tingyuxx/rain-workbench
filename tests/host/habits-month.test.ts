import { describe, expect, it } from 'vitest';
import {
  buildMonthReport,
  isValidMonth,
} from '../../apps/desktop-host/src/habits-month';
import type {
  HabitPreset,
  HabitRecord,
} from '../../apps/desktop-host/src/habits-types';

function habit(overrides: Partial<HabitPreset> = {}): HabitPreset {
  return {
    id: 'h1',
    name: '运动',
    since: '2026-01-01',
    frequency: { type: 'daily' },
    target: { type: 'check' },
    icon: 'circle',
    accent: '#3f9f63',
    note: false,
    sort: 0,
    ...overrides,
  };
}

function record(habitId: string, date: string, value = 1): HabitRecord {
  return {
    habitId,
    date,
    value,
    note: '',
    updated: '2026-12-07T00:00:00.000Z',
  };
}

describe('habits month report', () => {
  it('computes a daily rate and excludes future days', () => {
    const report = buildMonthReport(
      [habit()],
      [record('h1', '2026-12-01'), record('h1', '2026-12-02')],
      '2026-12',
      '2026-12-10',
    );

    expect(report.habits[0]).toMatchObject({ due: 10, done: 2 });
    expect(report.habits[0].rate).toBeCloseTo(0.2);
    expect(report.habits[0].days[0]).toMatchObject({
      due: true,
      future: false,
      completed: true,
    });
    expect(report.habits[0].days[10]).toMatchObject({ future: true });
    expect(report.daily[0]).toMatchObject({
      due: 1,
      done: 1,
      future: false,
    });
  });

  it('starts counting at the habit since date', () => {
    const report = buildMonthReport(
      [habit({ since: '2026-12-05' })],
      [record('h1', '2026-12-01'), record('h1', '2026-12-05')],
      '2026-12',
      '2026-12-10',
    );
    expect(report.habits[0]).toMatchObject({ due: 6, done: 1 });
  });

  it('counts only selected weekdays', () => {
    const report = buildMonthReport(
      [habit({ frequency: { type: 'days', days: [1] } })],
      [record('h1', '2026-12-07')],
      '2026-12',
      '2026-12-10',
    );
    // 12 月的周一：7 / 14 / 21 / 28，今天之前只有 7 号
    expect(report.habits[0]).toMatchObject({ due: 1, done: 1 });
  });

  it('counts weekly quotas with grace for the current week', () => {
    const weekly = habit({ frequency: { type: 'weekly', times: 2 } });
    const met = buildMonthReport(
      [weekly],
      [record('h1', '2026-12-07'), record('h1', '2026-12-08')],
      '2026-12',
      '2026-12-10',
    );
    expect(met.habits[0]).toMatchObject({
      unit: 'week',
      due: 1,
      done: 1,
      rate: 1,
    });

    const partial = buildMonthReport(
      [weekly],
      [record('h1', '2026-12-07')],
      '2026-12',
      '2026-12-10',
    );
    expect(partial.habits[0]).toMatchObject({ due: 0, done: 0, rate: null });
  });

  it('counts settled weeks in a past month', () => {
    const weekly = habit({ frequency: { type: 'weekly', times: 2 } });
    const records = [
      '2026-11-02',
      '2026-11-03',
      '2026-11-09',
      '2026-11-10',
      '2026-11-16',
      '2026-11-17',
      '2026-11-23',
      '2026-11-24',
      '2026-11-30',
    ].map((date) => record('h1', date));

    const report = buildMonthReport(
      [weekly],
      records,
      '2026-11',
      '2026-12-10',
    );
    expect(report.habits[0]).toMatchObject({ due: 5, done: 4 });
  });

  it('aggregates the overall rate and daily trend', () => {
    const report = buildMonthReport(
      [habit({ id: 'a' }), habit({ id: 'b' })],
      [record('a', '2026-12-01')],
      '2026-12',
      '2026-12-10',
    );
    expect(report.overall).toMatchObject({ due: 20, done: 1, avg: 0.1 });
    expect(report.daily[0]).toMatchObject({ due: 2, done: 1 });
    expect(report.daily[9]).toMatchObject({ due: 2, done: 0 });
  });

  it('keeps weekly quotas out of the daily overall', () => {
    const weekly = habit({
      id: 'w',
      frequency: { type: 'weekly', times: 2 },
    });
    const report = buildMonthReport(
      [habit({ id: 'a' }), weekly],
      [
        record('a', '2026-12-01'),
        record('w', '2026-12-07'),
        record('w', '2026-12-08'),
      ],
      '2026-12',
      '2026-12-10',
    );
    expect(report.overall).toMatchObject({ due: 10, done: 1 });
    expect(report.habits.find((item) => item.id === 'w')).toMatchObject({
      due: 1,
      done: 1,
    });
  });

  it('validates month keys', () => {
    expect(isValidMonth('2026-12')).toBe(true);
    expect(isValidMonth('2026-13')).toBe(false);
    expect(isValidMonth('2026-1')).toBe(false);
  });
});
