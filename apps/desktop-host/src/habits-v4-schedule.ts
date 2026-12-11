import type {
  HabitGoalV4,
  HabitLogV4,
  HabitV4,
} from './habits-v4-types';
import { isValidDateKey } from './habits-v4-types';

export function parseDateKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toDateKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function addDays(key: string, delta: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + delta);
  return toDateKey(date);
}

export function weekdayOf(key: string): number {
  return parseDateKey(key).getDay();
}

export function mondayKey(key: string): string {
  const date = parseDateKey(key);
  const day = date.getDay();
  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  return toDateKey(date);
}

function daysBetween(from: string, to: string): number {
  const left = parseDateKey(from).getTime();
  const right = parseDateKey(to).getTime();
  return Math.round((right - left) / 86_400_000);
}

export function isPausedOn(habit: HabitV4, dateKey: string): boolean {
  return habit.pauses.some(
    (pause) => dateKey >= pause.from && (!pause.to || dateKey < pause.to),
  );
}

export function isScheduled(habit: HabitV4, dateKey: string): boolean {
  const schedule = habit.schedule;
  if (schedule.type === 'daily') return true;
  if (schedule.type === 'weekdays') {
    return schedule.days.includes(weekdayOf(dateKey));
  }
  if (schedule.type === 'timesPerWeek') return true;
  const diff = daysBetween(schedule.anchor, dateKey);
  return diff >= 0 && diff % schedule.n === 0;
}

export function isDue(habit: HabitV4, dateKey: string): boolean {
  if (dateKey < habit.createdAt.slice(0, 10)) return false;
  if (habit.archivedAt && dateKey >= habit.archivedAt) return false;
  if (isPausedOn(habit, dateKey)) return false;
  return isScheduled(habit, dateKey);
}

export function isCompleted(goal: HabitGoalV4, value: number): boolean {
  if (goal.type === 'check') return value >= 1;
  if (goal.type === 'atLeast') return value >= goal.target;
  if (goal.type === 'atMost') return value <= goal.limit;
  if (goal.type === 'duration') return value >= goal.minutes;
  return value > 0;
}

/** 进度条的上限；atMost 无法用简单比例表示，返回 limit 供 UI 反向显示 */
export function goalValue(goal: HabitGoalV4): number {
  if (goal.type === 'check') return 1;
  if (goal.type === 'atLeast') return goal.target;
  if (goal.type === 'atMost') return goal.limit;
  if (goal.type === 'duration') return goal.minutes;
  return 1;
}

export function countCompletedInWeek(
  habit: HabitV4,
  logs: Map<string, HabitLogV4>,
  start: string,
  todayKey: string,
): number {
  let count = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = addDays(start, offset);
    if (key > todayKey) break;
    // isDue 覆盖创建前、归档后与暂停区间，停用期的记录不再计入周目标
    if (!isDue(habit, key)) continue;
    const log = logs.get(key);
    if (!log || log.skipped) continue;
    if (isCompleted(habit.goal, log.value)) count += 1;
  }
  return count;
}

export function weekValue(
  habit: HabitV4,
  logs: Map<string, HabitLogV4>,
  todayKey: string,
): number {
  if (habit.schedule.type !== 'timesPerWeek') return 0;
  return countCompletedInWeek(habit, logs, mondayKey(todayKey), todayKey);
}

/** 每周目标在停用/跳过后的实际要求；0 表示整周无需打卡 */
export function weeklyRequirement(
  habit: HabitV4,
  logs: Map<string, HabitLogV4>,
  start: string,
): number {
  if (habit.schedule.type !== 'timesPerWeek') return 0;
  let inactive = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const key = addDays(start, offset);
    // 创建前、归档后、暂停中都算非活跃，避免首周/停用周目标虚高
    if (!isDue(habit, key)) inactive += 1;
    else if (logs.get(key)?.skipped) inactive += 1;
  }
  const active = 7 - inactive;
  return Math.min(habit.schedule.times, Math.max(active, 0));
}

export function computeStreak(
  habit: HabitV4,
  logs: Map<string, HabitLogV4>,
  todayKey: string,
): { streak: number; unit: 'day' | 'week' } {
  if (habit.schedule.type === 'timesPerWeek') {
    const isMet = (start: string): boolean => {
      const required = weeklyRequirement(habit, logs, start);
      if (required === 0) return true;
      return countCompletedInWeek(habit, logs, start, todayKey) >= required;
    };

    let cursor = mondayKey(todayKey);
    if (!isMet(cursor)) cursor = addDays(cursor, -7);

    let streak = 0;
    for (let guard = 0; guard < 520; guard += 1) {
      if (addDays(cursor, 6) < habit.createdAt.slice(0, 10)) break;
      if (weeklyRequirement(habit, logs, cursor) === 0) {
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
  if (isDue(habit, cursor)) {
    const log = logs.get(cursor);
    if (!log || (!log.skipped && !isCompleted(habit.goal, log.value))) {
      cursor = addDays(cursor, -1);
    }
  } else {
    cursor = addDays(cursor, -1);
  }

  let streak = 0;
  for (let guard = 0; guard < 3650; guard += 1) {
    if (cursor < habit.createdAt.slice(0, 10)) break;
    if (!isDue(habit, cursor)) {
      cursor = addDays(cursor, -1);
      continue;
    }
    const log = logs.get(cursor);
    if (log?.skipped) {
      cursor = addDays(cursor, -1);
      continue;
    }
    if (log && isCompleted(habit.goal, log.value)) {
      streak += 1;
      cursor = addDays(cursor, -1);
      continue;
    }
    break;
  }
  return { streak, unit: 'day' };
}

export function isValidSchedule(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as { type?: unknown };
  if (record.type === 'daily') return true;
  if (record.type === 'weekdays') {
    return (
      Array.isArray((value as { days?: unknown }).days) &&
      (value as { days: unknown[] }).days.every(
        (day) => Number.isInteger(day) && Number(day) >= 0 && Number(day) <= 6,
      )
    );
  }
  if (record.type === 'timesPerWeek') {
    const times = (value as { times?: unknown }).times;
    return (
      typeof times === 'number' &&
      Number.isInteger(times) &&
      times >= 1 &&
      times <= 7
    );
  }
  if (record.type === 'everyNDays') {
    const n = (value as { n?: unknown }).n;
    const anchor = (value as { anchor?: unknown }).anchor;
    return (
      typeof n === 'number' &&
      Number.isInteger(n) &&
      n >= 2 &&
      n <= 365 &&
      isValidDateKey(anchor)
    );
  }
  return false;
}

export function isValidGoal(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  const finite = (input: unknown): boolean =>
    typeof input === 'number' && Number.isFinite(input) && input >= 0;
  if (record.type === 'check') return true;
  if (record.type === 'atLeast' || record.type === 'atMost') {
    const amount = record.type === 'atLeast' ? record.target : record.limit;
    return finite(amount) && typeof record.unit === 'string';
  }
  if (record.type === 'duration') return finite(record.minutes);
  if (record.type === 'free') return typeof record.unit === 'string';
  return false;
}
