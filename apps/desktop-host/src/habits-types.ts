export type HabitFrequency =
  | { type: 'daily' }
  | { type: 'weekly'; times: number }
  | { type: 'days'; days: number[] };

export type HabitTarget =
  | { type: 'check' }
  | { type: 'count'; amount: number; unit: string }
  | { type: 'duration'; minutes: number }
  | { type: 'free'; unit: string };

/** 停用区间：from 起不再应打卡，to 为恢复日（不含）；to=null 表示仍在停用 */
export interface HabitPause {
  from: string;
  to: string | null;
}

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
  /** 常用项停用区间，历史保留 */
  pauses?: HabitPause[];
}

export interface HabitRecord {
  habitId: string;
  date: string;
  value: number;
  note: string;
  updated: string;
}

/** 只记当天的自由打卡，不参与完成率与连续天数 */
export interface FreeRecord {
  id: string;
  date: string;
  name: string;
  value: number;
  unit: string;
  note: string;
  updated: string;
}

/** 用户保存的常用项，对应一个 free 目标的 HabitPreset */
export interface CustomHabit {
  id: string;
  name: string;
  unit: string;
  since: string;
  pauses: HabitPause[];
  sort: number;
  created: string;
}

export interface HabitData {
  version: 3;
  records: HabitRecord[];
  freeRecords: FreeRecord[];
  customHabits: CustomHabit[];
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
