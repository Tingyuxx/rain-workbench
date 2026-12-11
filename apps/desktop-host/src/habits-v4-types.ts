export interface HabitPauseV4 {
  from: string;
  to: string | null;
}

export type HabitScheduleV4 =
  | { type: 'daily' }
  | { type: 'weekdays'; days: number[] }
  | { type: 'timesPerWeek'; times: number }
  | { type: 'everyNDays'; n: number; anchor: string };

export type HabitGoalV4 =
  | { type: 'check' }
  | { type: 'atLeast'; target: number; unit: string }
  | { type: 'atMost'; limit: number; unit: string }
  | { type: 'duration'; minutes: number }
  | { type: 'free'; unit: string };

export interface HabitV4 {
  id: string;
  name: string;
  icon: string;
  color: string;
  groupId: string | null;
  schedule: HabitScheduleV4;
  goal: HabitGoalV4;
  noteEnabled: boolean;
  createdAt: string;
  archivedAt: string | null;
  pauses: HabitPauseV4[];
  sort: number;
}

export interface HabitLogV4 {
  habitId: string;
  date: string;
  value: number;
  note: string;
  skipped: boolean;
  updated: string;
}

export interface QuickLogV4 {
  id: string;
  date: string;
  name: string;
  value: number;
  unit: string;
  note: string;
  updated: string;
}

export interface HabitGroupV4 {
  id: string;
  name: string;
  sort: number;
}

export interface HabitSettingsV4 {
  /** 一天的起点小时；凌晨记录可归到前一天 */
  dayStartHour: number;
  allowSkip: boolean;
}

export interface HabitDataV4 {
  version: 4;
  habits: HabitV4[];
  logs: HabitLogV4[];
  quickLogs: QuickLogV4[];
  groups: HabitGroupV4[];
  settings: HabitSettingsV4;
}

export const DEFAULT_HABIT_SETTINGS: HabitSettingsV4 = {
  dayStartHour: 4,
  allowSkip: true,
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function dateKeyOf(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** 按 dayStartHour 计算“今天”，例如凌晨 2 点仍算前一天 */
export function logicalTodayKey(
  now: Date,
  dayStartHour = DEFAULT_HABIT_SETTINGS.dayStartHour,
): string {
  const shifted = new Date(now);
  shifted.setHours(shifted.getHours() - dayStartHour);
  return dateKeyOf(shifted);
}

export function emptyHabitData(): HabitDataV4 {
  return {
    version: 4,
    habits: [],
    logs: [],
    quickLogs: [],
    groups: [],
    settings: { ...DEFAULT_HABIT_SETTINGS },
  };
}
