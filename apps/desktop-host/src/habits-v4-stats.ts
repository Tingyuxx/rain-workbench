import type {
  HabitDataV4,
  HabitGroupV4,
  HabitLogV4,
  HabitSettingsV4,
  HabitV4,
  QuickLogV4,
} from './habits-v4-types';
import {
  addDays,
  computeStreak,
  countCompletedInWeek,
  isCompleted,
  isDue,
  mondayKey,
  weekValue,
  weeklyRequirement,
} from './habits-v4-schedule';

export interface HabitTodaySummary extends HabitV4 {
  todayDue: boolean;
  todayValue: number;
  todayDone: boolean;
  todaySkipped: boolean;
  todayLog: HabitLogV4 | null;
  weekValue: number;
  weekTarget: number;
  streak: number;
  streakUnit: 'day' | 'week';
}

export interface HabitsTodayState {
  today: string;
  settings: HabitSettingsV4;
  groups: HabitGroupV4[];
  habits: HabitTodaySummary[];
  quickLogs: QuickLogV4[];
}

function logsByHabit(
  logs: HabitLogV4[],
): Map<string, Map<string, HabitLogV4>> {
  const result = new Map<string, Map<string, HabitLogV4>>();
  for (const log of logs) {
    let map = result.get(log.habitId);
    if (!map) {
      map = new Map();
      result.set(log.habitId, map);
    }
    map.set(log.date, log);
  }
  return result;
}

export function buildTodayState(
  data: HabitDataV4,
  today: string,
): HabitsTodayState {
  const grouped = logsByHabit(data.logs);

  const habits = data.habits.map((habit): HabitTodaySummary => {
    const map = grouped.get(habit.id) ?? new Map<string, HabitLogV4>();
    const log = map.get(today) ?? null;
    const week = weekValue(habit, map, today);
    const weekTarget =
      habit.schedule.type === 'timesPerWeek'
        ? weeklyRequirement(habit, map, mondayKey(today))
        : 0;
    const due = isDue(habit, today);
    const todayDone =
      habit.schedule.type === 'timesPerWeek'
        ? weekTarget === 0
          ? false
          : week >= weekTarget
        : Boolean(log && !log.skipped && isCompleted(habit.goal, log.value));
    const { streak, unit } = computeStreak(habit, map, today);
    return {
      ...habit,
      todayDue: due,
      todayValue: log?.value ?? 0,
      todayDone,
      todaySkipped: log?.skipped === true,
      todayLog: log,
      weekValue: week,
      weekTarget,
      streak,
      streakUnit: unit,
    };
  });

  return {
    today,
    settings: { ...data.settings },
    groups: [...data.groups].sort((a, b) => a.sort - b.sort),
    habits: habits.sort((a, b) => a.sort - b.sort),
    quickLogs: data.quickLogs
      .filter((item) => item.date === today)
      .sort((a, b) => a.updated.localeCompare(b.updated)),
  };
}

export interface HabitMonthDayCell {
  date: string;
  due: boolean;
  future: boolean;
  value: number;
  completed: boolean;
  skipped: boolean;
}

export interface HabitMonthReport {
  id: string;
  name: string;
  icon: string;
  color: string;
  unit: 'day' | 'week';
  due: number;
  done: number;
  rate: number | null;
  streak: number;
  streakUnit: 'day' | 'week';
  days: HabitMonthDayCell[];
}

export interface MonthDayTrend {
  date: string;
  due: number;
  done: number;
  future: boolean;
}

export interface HabitsMonthState {
  month: string;
  today: string;
  overall: { due: number; done: number; rate: number | null; avg: number };
  daily: MonthDayTrend[];
  habits: HabitMonthReport[];
}

export interface YearDayCell {
  date: string;
  due: number;
  done: number;
  future: boolean;
}

export interface HabitsYearState {
  year: number;
  today: string;
  days: YearDayCell[];
  totalDue: number;
  totalDone: number;
  perfectDays: number;
  activeDays: number;
  rate: number | null;
}

function rateOf(due: number, done: number): number | null {
  return due === 0 ? null : done / due;
}

function datesInMonth(month: string): string[] {
  const [year, monthNumber] = month.split('-').map(Number);
  const total = new Date(year, monthNumber, 0).getDate();
  return Array.from(
    { length: total },
    (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`,
  );
}

function weeksStartingInMonth(month: string): string[] {
  const dates = datesInMonth(month);
  let cursor = mondayKey(dates[0]);
  if (cursor < dates[0]) cursor = addDays(cursor, 7);
  const starts: string[] = [];
  while (cursor <= dates[dates.length - 1]) {
    starts.push(cursor);
    cursor = addDays(cursor, 7);
  }
  return starts;
}

export function buildMonthState(
  data: HabitDataV4,
  month: string,
  today: string,
): HabitsMonthState {
  const grouped = logsByHabit(data.logs);
  const dates = datesInMonth(month);
  const dailyDue = new Map<string, number>();
  const dailyDone = new Map<string, number>();

  const habits = [...data.habits]
    .sort((a, b) => a.sort - b.sort)
    .map((habit): HabitMonthReport => {
      const logs = grouped.get(habit.id) ?? new Map<string, HabitLogV4>();
      const unit = habit.schedule.type === 'timesPerWeek' ? 'week' : 'day';
      const days = dates.map((date): HabitMonthDayCell => {
        const log = logs.get(date);
        const skipped = log?.skipped === true;
        const completed = Boolean(
          log && !skipped && isCompleted(habit.goal, log.value),
        );
        const due = isDue(habit, date);
        const future = date > today;
        if (unit === 'day' && due && !future && !skipped) {
          dailyDue.set(date, (dailyDue.get(date) ?? 0) + 1);
          if (completed) dailyDone.set(date, (dailyDone.get(date) ?? 0) + 1);
        }
        return {
          date,
          due,
          future,
          value: log?.value ?? 0,
          completed,
          skipped,
        };
      });

      let due = 0;
      let done = 0;
      if (unit === 'week') {
        const times =
          habit.schedule.type === 'timesPerWeek' ? habit.schedule.times : 0;
        for (const start of weeksStartingInMonth(month)) {
          if (start > today) continue;
          const end = addDays(start, 6);
          let active = 0;
          for (let offset = 0; offset < 7; offset += 1) {
            const date = addDays(start, offset);
            if (date > today) break;
            if (!isDue(habit, date)) continue;
            if (logs.get(date)?.skipped) continue;
            active += 1;
          }
          const required = Math.min(times, active);
          if (required === 0) continue;
          const met =
            countCompletedInWeek(habit, logs, start, today) >= required;
          if (met) {
            due += 1;
            done += 1;
          } else if (end < today) {
            due += 1;
          }
        }
      } else {
        for (const cell of days) {
          if (!cell.due || cell.future || cell.skipped) continue;
          due += 1;
          if (cell.completed) done += 1;
        }
      }

      const { streak, unit: streakUnit } = computeStreak(habit, logs, today);
      return {
        id: habit.id,
        name: habit.name,
        icon: habit.icon,
        color: habit.color,
        unit,
        due,
        done,
        rate: rateOf(due, done),
        streak,
        streakUnit,
        days,
      };
    });

  const daily: MonthDayTrend[] = dates.map((date) =>
    date > today
      ? { date, due: 0, done: 0, future: true }
      : {
          date,
          due: dailyDue.get(date) ?? 0,
          done: dailyDone.get(date) ?? 0,
          future: false,
        },
  );

  // 总览不混合「天」和「周」两种量纲，只汇总每日/指定星期项
  const dayReports = habits.filter((item) => item.unit === 'day');
  const due = dayReports.reduce((sum, item) => sum + item.due, 0);
  const done = dayReports.reduce((sum, item) => sum + item.done, 0);
  const elapsed = dates.filter((date) => date <= today).length;

  return {
    month,
    today,
    overall: {
      due,
      done,
      rate: rateOf(due, done),
      avg: elapsed > 0 ? done / elapsed : 0,
    },
    daily,
    habits,
  };
}

export function buildYearState(
  data: HabitDataV4,
  year: number,
  today: string,
): HabitsYearState {
  const grouped = logsByHabit(data.logs);
  // 年度热力图按天着色，周频率习惯不参与每日分母（仍在月报中单独统计）
  const dayHabits = data.habits
    .filter((habit) => habit.schedule.type !== 'timesPerWeek')
    .map((habit) => ({
      habit,
      logs: grouped.get(habit.id) ?? new Map<string, HabitLogV4>(),
    }));

  const days: YearDayCell[] = [];
  let totalDue = 0;
  let totalDone = 0;
  let perfectDays = 0;
  let activeDays = 0;

  let cursor = `${year}-01-01`;
  const end = `${year}-12-31`;
  while (cursor <= end) {
    const future = cursor > today;
    let due = 0;
    let done = 0;
    if (!future) {
      for (const { habit, logs } of dayHabits) {
        if (!isDue(habit, cursor)) continue;
        const log = logs.get(cursor);
        if (log?.skipped) continue;
        due += 1;
        if (log && isCompleted(habit.goal, log.value)) done += 1;
      }
      totalDue += due;
      totalDone += done;
      if (due > 0) {
        activeDays += 1;
        if (done >= due) perfectDays += 1;
      }
    }
    days.push({ date: cursor, due, done, future });
    cursor = addDays(cursor, 1);
  }

  return {
    year,
    today,
    days,
    totalDue,
    totalDone,
    perfectDays,
    activeDays,
    rate: rateOf(totalDue, totalDone),
  };
}
