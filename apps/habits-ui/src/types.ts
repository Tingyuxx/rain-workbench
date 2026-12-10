export type HabitFrequency =
  | { type: 'daily' }
  | { type: 'weekly'; times: number }
  | { type: 'days'; days: number[] };

export type HabitTarget =
  | { type: 'check' }
  | { type: 'count'; amount: number; unit: string }
  | { type: 'duration'; minutes: number };

export interface HabitSummary {
  id: string;
  name: string;
  since: string;
  frequency: HabitFrequency;
  target: HabitTarget;
  icon: string;
  accent: string;
  note: boolean;
  sort: number;
  todayDue: boolean;
  todayValue: number;
  todayDone: boolean;
  weekValue: number;
  streak: number;
  streakUnit: 'day' | 'week';
}

export interface HabitRecord {
  habitId: string;
  date: string;
  value: number;
  note: string;
  updated: string;
}

export interface HabitState {
  habits: HabitSummary[];
  records: HabitRecord[];
  today: string;
}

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
  overall: {
    due: number;
    done: number;
    rate: number | null;
    avg: number;
  };
  daily: MonthDayTrend[];
  habits: MonthHabitReport[];
}
