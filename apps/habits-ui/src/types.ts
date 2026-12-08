export type HabitFrequency =
  | { type: 'daily' }
  | { type: 'weekly'; times: number }
  | { type: 'days'; days: number[] };

export type HabitTarget =
  | { type: 'check' }
  | { type: 'count'; amount: number; unit: string }
  | { type: 'duration'; minutes: number };

export interface Habit {
  id: string;
  name: string;
  frequency: HabitFrequency;
  target: HabitTarget;
  created: string;
  archived: boolean;
  paused: boolean;
  sort: number;
}

export interface HabitView extends Habit {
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
  habits: HabitView[];
  records: HabitRecord[];
  today: string;
}
