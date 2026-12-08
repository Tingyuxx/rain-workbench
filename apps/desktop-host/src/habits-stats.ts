import type { Habit, HabitRecord } from './habits-store';

export interface HabitView extends Habit {
  todayDue: boolean;
  todayValue: number;
  todayDone: boolean;
  weekValue: number;
  streak: number;
  streakUnit: 'day' | 'week';
}

export function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(key: string, delta: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + delta);
  return toDateKey(date);
}

export function weekdayOf(key: string): number {
  return parseDateKey(key).getDay();
}

export function targetValue(habit: Habit): number {
  if (habit.target.type === 'check') return 1;
  if (habit.target.type === 'count') return habit.target.amount;
  return habit.target.minutes;
}

export function isCompleted(habit: Habit, value: number): boolean {
  return value >= targetValue(habit);
}

function isScheduled(habit: Habit, dateKey: string): boolean {
  if (habit.frequency.type === 'days') {
    return habit.frequency.days.includes(weekdayOf(dateKey));
  }
  return true;
}

export function isDue(habit: Habit, dateKey: string): boolean {
  if (habit.archived || habit.paused) return false;
  return isScheduled(habit, dateKey);
}

function mondayKey(dateKey: string): string {
  const date = parseDateKey(dateKey);
  const day = date.getDay();
  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  return toDateKey(date);
}

function countWeek(
  habit: Habit,
  records: Map<string, HabitRecord>,
  start: string,
  todayKey: string,
): number {
  let count = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = addDays(start, offset);
    // 不统计未来日期，避免异常数据抬高周完成数
    if (key > todayKey) break;
    const record = records.get(key);
    if (record && isCompleted(habit, record.value)) count += 1;
  }
  return count;
}

export function weekCompletedCount(
  habit: Habit,
  records: Map<string, HabitRecord>,
  todayKey: string,
): number {
  if (habit.frequency.type !== 'weekly') return 0;
  return countWeek(habit, records, mondayKey(todayKey), todayKey);
}

function lastCompletedKey(
  habit: Habit,
  records: Map<string, HabitRecord>,
): string | null {
  let last: string | null = null;
  for (const [key, record] of records) {
    if (!isCompleted(habit, record.value)) continue;
    if (last === null || key > last) last = key;
  }
  return last;
}

export function computeStreak(
  habit: Habit,
  records: Map<string, HabitRecord>,
  todayKey: string,
): { streak: number; unit: 'day' | 'week' } {
  // 暂停/归档时冻结在最后一次完成的日期，不把连续记录清零
  const frozen = habit.paused || habit.archived;

  if (habit.frequency.type === 'weekly') {
    const times = habit.frequency.times;

    let cursor: string;
    if (frozen) {
      const last = lastCompletedKey(habit, records);
      if (!last) return { streak: 0, unit: 'week' };
      cursor = mondayKey(last);
    } else {
      cursor = mondayKey(todayKey);
    }
    // 这一周还没达标时不算中断，从上一周继续数
    if (countWeek(habit, records, cursor, todayKey) < times) {
      cursor = addDays(cursor, -7);
    }

    let streak = 0;
    for (let guard = 0; guard < 520; guard += 1) {
      if (countWeek(habit, records, cursor, todayKey) < times) break;
      streak += 1;
      cursor = addDays(cursor, -7);
    }
    return { streak, unit: 'week' };
  }

  let cursor: string;
  if (frozen) {
    const last = lastCompletedKey(habit, records);
    if (!last) return { streak: 0, unit: 'day' };
    cursor = last;
  } else {
    cursor = todayKey;
    if (isScheduled(habit, cursor)) {
      const today = records.get(cursor);
      // 今天还没打不算中断
      if (!today || !isCompleted(habit, today.value)) {
        cursor = addDays(cursor, -1);
      }
    }
  }

  let streak = 0;
  for (let guard = 0; guard < 3650; guard += 1) {
    if (isScheduled(habit, cursor)) {
      const record = records.get(cursor);
      if (record && isCompleted(habit, record.value)) {
        streak += 1;
        cursor = addDays(cursor, -1);
        continue;
      }
      break;
    }
    cursor = addDays(cursor, -1);
  }
  return { streak, unit: 'day' };
}

export function buildViews(
  habits: Habit[],
  records: HabitRecord[],
  todayKey: string,
): HabitView[] {
  const byHabit = new Map<string, Map<string, HabitRecord>>();
  for (const record of records) {
    let map = byHabit.get(record.habitId);
    if (!map) {
      map = new Map();
      byHabit.set(record.habitId, map);
    }
    map.set(record.date, record);
  }

  return habits.map((habit) => {
    const map = byHabit.get(habit.id) ?? new Map<string, HabitRecord>();
    const today = map.get(todayKey);
    const todayValue = today?.value ?? 0;
    const weekValue = weekCompletedCount(habit, map, todayKey);
    const todayDone =
      habit.frequency.type === 'weekly'
        ? weekValue >= habit.frequency.times
        : today
          ? isCompleted(habit, today.value)
          : false;
    const { streak, unit } = computeStreak(habit, map, todayKey);
    return {
      ...habit,
      todayDue: isDue(habit, todayKey),
      todayValue,
      todayDone,
      weekValue,
      streak,
      streakUnit: unit,
    };
  });
}
