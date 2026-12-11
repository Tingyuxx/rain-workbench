import { describe, expect, it } from 'vitest';
import {
  buildMonthState,
  buildTodayState,
  buildYearState,
} from '../../apps/desktop-host/src/habits-v4-stats';
import {
  DEFAULT_HABIT_SETTINGS,
  type HabitDataV4,
  type HabitV4,
} from '../../apps/desktop-host/src/habits-v4-types';

function habit(id: string, overrides: Partial<HabitV4> = {}): HabitV4 {
  return {
    id,
    name: id,
    icon: 'circle',
    color: '#3f7d95',
    groupId: null,
    schedule: { type: 'daily' },
    goal: { type: 'check' },
    noteEnabled: true,
    createdAt: '2026-12-01',
    archivedAt: null,
    pauses: [],
    sort: 0,
    ...overrides,
  };
}

function data(): HabitDataV4 {
  return {
    version: 4,
    habits: [
      habit('check', { name: '早睡' }),
      habit('count', {
        name: '喝水',
        goal: { type: 'atLeast', target: 8, unit: '杯' },
      }),
      habit('weekly', {
        name: '跑步',
        schedule: { type: 'timesPerWeek', times: 3 },
      }),
      habit('paused', {
        name: '停用',
        pauses: [{ from: '2026-12-10', to: null }],
      }),
    ],
    logs: [
      {
        habitId: 'check',
        date: '2026-12-10',
        value: 1,
        note: '',
        skipped: false,
        updated: '',
      },
      {
        habitId: 'count',
        date: '2026-12-10',
        value: 8,
        note: '',
        skipped: false,
        updated: '',
      },
      {
        habitId: 'weekly',
        date: '2026-12-08',
        value: 1,
        note: '',
        skipped: false,
        updated: '',
      },
    ],
    quickLogs: [
      {
        id: 'q1',
        date: '2026-12-10',
        name: '拉伸',
        value: 10,
        unit: '分钟',
        note: '',
        updated: '2026-12-10T01:00:00.000Z',
      },
      {
        id: 'q2',
        date: '2026-12-09',
        name: '昨天',
        value: 1,
        unit: '个',
        note: '',
        updated: '',
      },
    ],
    groups: [],
    settings: { ...DEFAULT_HABIT_SETTINGS },
  };
}

describe('habits v4 today state', () => {
  it('summarizes due, done, weekly and paused habits', () => {
    const state = buildTodayState(data(), '2026-12-10');
    const byName = new Map(state.habits.map((item) => [item.name, item]));

    expect(byName.get('早睡')).toMatchObject({
      todayDue: true,
      todayDone: true,
      todayValue: 1,
    });
    expect(byName.get('喝水')).toMatchObject({
      todayDone: true,
      todayValue: 8,
    });
    expect(byName.get('跑步')).toMatchObject({
      todayDue: true,
      weekValue: 1,
      weekTarget: 3,
      todayDone: false,
    });
    expect(byName.get('停用')?.todayDue).toBe(false);
    expect(state.quickLogs.map((item) => item.name)).toEqual(['拉伸']);
  });

  it('marks skipped logs without counting them done', () => {
    const source = data();
    source.logs.push({
      habitId: 'weekly',
      date: '2026-12-10',
      value: 0,
      note: '',
      skipped: true,
      updated: '',
    });
    const state = buildTodayState(source, '2026-12-10');
    const weekly = state.habits.find((item) => item.name === '跑步');
    expect(weekly).toMatchObject({
      todaySkipped: true,
      todayDone: false,
      todayDue: true,
    });
  });
});

describe('habits v4 month and year state', () => {
  it('builds a month report with day and week habits', () => {
    const month = buildMonthState(data(), '2026-12', '2026-12-10');
    const byName = new Map(month.habits.map((item) => [item.name, item]));

    expect(month.overall).toMatchObject({ due: 29, done: 2 });
    expect(byName.get('早睡')).toMatchObject({ unit: 'day', due: 10, done: 1 });
    expect(byName.get('喝水')).toMatchObject({ due: 10, done: 1 });
    expect(byName.get('跑步')).toMatchObject({ unit: 'week', due: 0, done: 0 });
    expect(byName.get('停用')).toMatchObject({ due: 9, done: 0 });

    const todayCell = month.daily.find((item) => item.date === '2026-12-10');
    expect(todayCell).toMatchObject({ due: 2, done: 2, future: false });
    expect(month.daily.find((item) => item.date === '2026-12-11')).toMatchObject(
      { future: true },
    );
    const sleepCell = byName
      .get('早睡')
      ?.days.find((item) => item.date === '2026-12-10');
    expect(sleepCell).toMatchObject({ due: true, completed: true });
  });

  it('excludes skipped days from month due counts', () => {
    const source = data();
    source.logs.push({
      habitId: 'check',
      date: '2026-12-09',
      value: 0,
      note: '',
      skipped: true,
      updated: '',
    });
    const month = buildMonthState(source, '2026-12', '2026-12-10');
    const sleep = month.habits.find((item) => item.name === '早睡');
    expect(sleep).toMatchObject({ due: 9, done: 1 });
    expect(month.overall.due).toBe(28);
    expect(
      sleep?.days.find((item) => item.date === '2026-12-09'),
    ).toMatchObject({ skipped: true, completed: false });
    expect(
      month.daily.find((item) => item.date === '2026-12-09')?.due,
    ).toBe(2);
  });

  it('counts a weekly quota over the habit active days only', () => {
    const source = data();
    source.habits = [
      habit('weekly-mid', {
        name: '读书',
        schedule: { type: 'timesPerWeek', times: 5 },
        createdAt: '2026-12-11',
      }),
    ];
    source.logs = ['2026-12-11', '2026-12-12', '2026-12-13'].map((date) => ({
      habitId: 'weekly-mid',
      date,
      value: 1,
      note: '',
      skipped: false,
      updated: '',
    }));
    const month = buildMonthState(source, '2026-12', '2026-12-13');
    expect(month.habits[0]).toMatchObject({
      unit: 'week',
      due: 1,
      done: 1,
    });
  });

  it('builds a year heatmap from day habits', () => {
    const year = buildYearState(data(), 2026, '2026-12-10');
    expect(year.days).toHaveLength(365);
    expect(year).toMatchObject({
      totalDue: 29,
      totalDone: 2,
      perfectDays: 1,
      activeDays: 10,
    });
    expect(year.days.find((item) => item.date === '2026-12-10')).toMatchObject({
      due: 2,
      done: 2,
      future: false,
    });
    expect(year.days.find((item) => item.date === '2026-12-11')?.future).toBe(
      true,
    );
  });
});
