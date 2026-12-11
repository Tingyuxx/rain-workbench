import type { HabitPreset, HabitRecord } from './habits-types';
import {
  addDays,
  computeStreak,
  countCompletedInWeek,
  isCompleted,
  isDue,
  mondayKey,
  weeklyRequirement,
} from './habits-stats';

export interface MonthDayCell {
  date: string;
  due: boolean;
  future: boolean;
  value: number;
  completed: boolean;
}

export interface MonthHabitReport {
  id: string;
  name: string;
  icon: string;
  accent: string;
  unit: 'day' | 'week';
  due: number;
  done: number;
  rate: number | null;
  streak: number;
  streakUnit: 'day' | 'week';
  days: MonthDayCell[];
}

export interface MonthDayTrend {
  date: string;
  due: number;
  done: number;
  future: boolean;
}

export interface MonthReport {
  month: string;
  today: string;
  /** 总览只统计每日/指定星期项，周频率按项单独计算 */
  overall: { due: number; done: number; rate: number | null; avg: number };
  daily: MonthDayTrend[];
  habits: MonthHabitReport[];
}

export function isValidMonth(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function currentMonthKey(todayKey: string): string {
  return todayKey.slice(0, 7);
}

function monthDates(month: string): string[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const total = new Date(year, monthNumber, 0).getDate();
  return Array.from(
    { length: total },
    (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
  );
}

function rateOf(due: number, done: number): number | null {
  return due === 0 ? null : done / due;
}

function weekStartsInMonth(month: string): string[] {
  const dates = monthDates(month);
  const first = dates[0];
  const last = dates[dates.length - 1];
  let cursor = mondayKey(first);
  if (cursor < first) cursor = addDays(cursor, 7);
  const starts: string[] = [];
  while (cursor <= last) {
    starts.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return starts;
}

export function buildMonthReport(
  habits: HabitPreset[],
  records: HabitRecord[],
  month: string,
  todayKey: string,
): MonthReport {
  const byHabit = new Map<string, Map<string, HabitRecord>>();
  for (const record of records) {
    let map = byHabit.get(record.habitId);
    if (!map) {
      map = new Map();
      byHabit.set(record.habitId, map);
    }
    map.set(record.date, record);
  }

  const dates = monthDates(month);
  const dailyDue = new Map<string, number>();
  const dailyDone = new Map<string, number>();

  const habitReports = habits.map((habit): MonthHabitReport => {
    const map = byHabit.get(habit.id) ?? new Map<string, HabitRecord>();
    const days: MonthDayCell[] = dates.map((date) => {
      const record = map.get(date);
      const future = date > todayKey;
      const completed = record ? isCompleted(habit, record.value) : false;
      const due =
        habit.frequency.type === 'weekly' ? false : isDue(habit, date);
      if (due && !future) {
        dailyDue.set(date, (dailyDue.get(date) ?? 0) + 1);
        if (completed) dailyDone.set(date, (dailyDone.get(date) ?? 0) + 1);
      }
      return { date, due, future, value: record?.value ?? 0, completed };
    });

    let due = 0;
    let done = 0;
    if (habit.frequency.type === 'weekly') {
      for (const start of weekStartsInMonth(month)) {
        if (addDays(start, 6) < habit.since) continue;
        if (start > todayKey) continue;
        const required = weeklyRequirement(habit, start);
        // 整周停用不产生应打卡，也不计入漏打卡
        if (required === 0) continue;
        const met =
          countCompletedInWeek(habit, map, start, todayKey) >= required;
        const settled = addDays(start, 6) < todayKey;
        if (met) {
          due += 1;
          done += 1;
        } else if (settled) {
          due += 1;
        }
      }
    } else {
      for (const cell of days) {
        if (!cell.due || cell.future) continue;
        due += 1;
        if (cell.completed) done += 1;
      }
    }

    const { streak, unit } = computeStreak(habit, map, todayKey);
    return {
      id: habit.id,
      name: habit.name,
      icon: habit.icon,
      accent: habit.accent,
      unit: habit.frequency.type === 'weekly' ? 'week' : 'day',
      due,
      done,
      rate: rateOf(due, done),
      streak,
      streakUnit: unit,
      days,
    };
  });

  const daily: MonthDayTrend[] = dates.map((date) => {
    if (date > todayKey) {
      return { date, due: 0, done: 0, future: true };
    }
    return {
      date,
      due: dailyDue.get(date) ?? 0,
      done: dailyDone.get(date) ?? 0,
      future: false,
    };
  });

  // 总览不混合「天」和「周」两种量纲，只汇总每日/指定星期项
  const dayReports = habitReports.filter((item) => item.unit === 'day');
  const due = dayReports.reduce((sum, item) => sum + item.due, 0);
  const done = dayReports.reduce((sum, item) => sum + item.done, 0);
  const elapsed = dates.filter((date) => date <= todayKey).length;

  return {
    month,
    today: todayKey,
    overall: {
      due,
      done,
      rate: rateOf(due, done),
      avg: elapsed > 0 ? done / elapsed : 0,
    },
    daily,
    habits: habitReports,
  };
}
