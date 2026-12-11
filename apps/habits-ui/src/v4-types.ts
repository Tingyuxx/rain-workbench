export type HabitSchedule =
  | { type: 'daily' }
  | { type: 'weekdays'; days: number[] }
  | { type: 'timesPerWeek'; times: number }
  | { type: 'everyNDays'; n: number; anchor: string };

export type HabitGoal =
  | { type: 'check' }
  | { type: 'atLeast'; target: number; unit: string }
  | { type: 'atMost'; limit: number; unit: string }
  | { type: 'duration'; minutes: number }
  | { type: 'free'; unit: string };

export interface HabitPause {
  from: string;
  to: string | null;
}

export interface HabitV4 {
  id: string;
  name: string;
  icon: string;
  color: string;
  groupId: string | null;
  schedule: HabitSchedule;
  goal: HabitGoal;
  noteEnabled: boolean;
  createdAt: string;
  archivedAt: string | null;
  pauses: HabitPause[];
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
  dayStartHour: number;
  allowSkip: boolean;
}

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
