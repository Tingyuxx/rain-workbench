export type HabitFrequency =
  | { type: 'daily' }
  | { type: 'weekly'; times: number }
  | { type: 'days'; days: number[] };

export type HabitTarget =
  | { type: 'check' }
  | { type: 'count'; amount: number; unit: string }
  | { type: 'duration'; minutes: number };

export interface HabitPreset {
  id: string;
  name: string;
  /** 生效日 YYYY-MM-DD，之前的日期不算应打卡 */
  since: string;
  frequency: HabitFrequency;
  target: HabitTarget;
  /** 图标注册表键名 */
  icon: string;
  accent: string;
  /** 完成后是否允许写备注 */
  note: boolean;
  sort: number;
}

export interface HabitRecord {
  habitId: string;
  date: string;
  value: number;
  note: string;
  updated: string;
}

export interface HabitData {
  version: 2;
  records: HabitRecord[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}
