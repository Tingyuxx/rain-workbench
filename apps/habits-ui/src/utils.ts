import type { HabitPause, HabitSummary } from './types';

export function isHabitPaused(habit: { pauses?: HabitPause[] }): boolean {
  return Boolean(habit.pauses?.some((pause) => !pause.to));
}

const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function frequencyLabel(habit: HabitSummary): string {
  if (habit.frequency.type === 'daily') return '每天';
  if (habit.frequency.type === 'weekly') {
    return `每周 ${habit.frequency.times} 次`;
  }
  return habit.frequency.days
    .slice()
    .sort()
    .map((day) => `周${WEEKDAY_NAMES[day]}`)
    .join('、');
}

export function targetLabel(habit: HabitSummary): string {
  if (habit.target.type === 'count') {
    return `${habit.target.amount} ${habit.target.unit}`;
  }
  if (habit.target.type === 'duration') return `${habit.target.minutes} 分钟`;
  if (habit.target.type === 'free') return `按 ${habit.target.unit} 记录`;
  return '完成';
}

export function targetValue(habit: HabitSummary): number {
  if (habit.target.type === 'count') return habit.target.amount;
  if (habit.target.type === 'duration') return habit.target.minutes;
  return 1;
}

export function percentText(rate: number | null): string {
  return rate === null ? '—' : `${Math.round(rate * 100)}%`;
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

export function mondayOf(key: string): string {
  const date = parseDateKey(key);
  const day = date.getDay();
  date.setDate(date.getDate() + (day === 0 ? -6 : 1 - day));
  return toDateKey(date);
}

export function recordKey(habitId: string, date: string): string {
  return `${habitId}:${date}`;
}

export function formatDateLabel(date: string): string {
  const parsed = parseDateKey(date);
  return `${parsed.getMonth() + 1} 月 ${parsed.getDate()} 日 · 周${
    WEEKDAY_NAMES[parsed.getDay()]
  }`;
}

export function monthLabel(month: string): string {
  const [year, value] = month.split('-').map(Number);
  return `${year} 年 ${value} 月`;
}

export function currentMonthKey(today: string): string {
  return today.slice(0, 7);
}

export function shiftMonth(month: string, delta: number): string {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(year, value - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
