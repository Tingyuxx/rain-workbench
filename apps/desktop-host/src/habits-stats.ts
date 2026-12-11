import type { HabitPreset, HabitRecord } from './habits-types';

export interface HabitSummary extends HabitPreset {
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

export function targetValue(habit: HabitPreset): number {
  if (habit.target.type === 'check') return 1;
  if (habit.target.type === 'count') return habit.target.amount;
  if (habit.target.type === 'duration') return habit.target.minutes;
  // 自由记录项：当天记录任意大于 0 的数值即算完成
  return 1;
}

export function isCompleted(habit: HabitPreset, value: number): boolean {
  return value >= targetValue(habit);
}

export function isScheduled(habit: HabitPreset, dateKey: string): boolean {
  if (habit.frequency.type === 'days') {
    return habit.frequency.days.includes(weekdayOf(dateKey));
  }
  return true;
}

export function isPausedOn(habit: HabitPreset, dateKey: string): boolean {
  return Boolean(
    habit.pauses?.some(
      (pause) => dateKey >= pause.from && (!pause.to || dateKey < pause.to),
    ),
  );
}

export function isDue(habit: HabitPreset, dateKey: string): boolean {
  if (dateKey < habit.since) return false;
  if (isPausedOn(habit, dateKey)) return false;
  return isScheduled(habit, dateKey);
}

export function mondayKey(dateKey: string): string {
  const date = parseDateKey(dateKey);
  const day = date.getDay();
  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  return toDateKey(date);
}

/** 某一周（从 start 起 7 天）里达标的次数；不统计未来和生效日之前的日期。 */
export function countCompletedInWeek(
  habit: HabitPreset,
  records: Map<string, HabitRecord>,
  start: string,
  todayKey: string,
): number {
  let count = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = addDays(start, offset);
    if (key > todayKey) break;
    if (key < habit.since) continue;
    const record = records.get(key);
    if (record && isCompleted(habit, record.value)) count += 1;
  }
  return count;
}

export function weekCompletedCount(
  habit: HabitPreset,
  records: Map<string, HabitRecord>,
  todayKey: string,
): number {
  if (habit.frequency.type !== 'weekly') return 0;
  return countCompletedInWeek(habit, records, mondayKey(todayKey), todayKey);
}

/** 一周内被停用占用的天数；用于降低/跳过该周的要求 */
export function pausedDaysInWeek(habit: HabitPreset, start: string): number {
  let paused = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    if (isPausedOn(habit, addDays(start, offset))) paused += 1;
  }
  return paused;
}

/** 周目标在停用后实际需要的次数；0 表示整周停用、无需打卡 */
export function weeklyRequirement(
  habit: HabitPreset,
  start: string,
): number {
  if (habit.frequency.type !== 'weekly') return 0;
  const active = 7 - pausedDaysInWeek(habit, start);
  return Math.min(habit.frequency.times, Math.max(active, 0));
}

export function computeStreak(
  habit: HabitPreset,
  records: Map<string, HabitRecord>,
  todayKey: string,
): { streak: number; unit: 'day' | 'week' } {
  if (habit.frequency.type === 'weekly') {
    const isMet = (start: string): boolean => {
      const required = weeklyRequirement(habit, start);
      if (required === 0) return true;
      return countCompletedInWeek(habit, records, start, todayKey) >= required;
    };

    let cursor = mondayKey(todayKey);
    // 这一周还没达标时不算中断，从上一周继续数
    if (!isMet(cursor)) cursor = addDays(cursor, -7);

    let streak = 0;
    for (let guard = 0; guard < 520; guard += 1) {
      if (addDays(cursor, 6) < habit.since) break;
      if (weeklyRequirement(habit, cursor) === 0) {
        // 整周停用：跳过，不计入也不打断
        cursor = addDays(cursor, -7);
        continue;
      }
      if (!isMet(cursor)) break;
      streak += 1;
      cursor = addDays(cursor, -7);
    }
    return { streak, unit: 'week' };
  }

  let cursor = todayKey;
  if (isPausedOn(habit, cursor)) {
    cursor = addDays(cursor, -1);
  } else if (isScheduled(habit, cursor)) {
    const today = records.get(cursor);
    // 今天还没打不算中断
    if (!today || !isCompleted(habit, today.value)) {
      cursor = addDays(cursor, -1);
    }
  }

  let streak = 0;
  for (let guard = 0; guard < 3650; guard += 1) {
    if (cursor < habit.since) break;
    if (isPausedOn(habit, cursor)) {
      // 停用日跳过：不要求打卡，也不打断连续天数
      cursor = addDays(cursor, -1);
      continue;
    }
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
  habits: HabitPreset[],
  records: HabitRecord[],
  todayKey: string,
): HabitSummary[] {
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
    const weeklyRequired =
      habit.frequency.type === 'weekly'
        ? weeklyRequirement(habit, mondayKey(todayKey))
        : 0;
    const todayDone =
      habit.frequency.type === 'weekly'
        ? weeklyRequired === 0 || weekValue >= weeklyRequired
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
