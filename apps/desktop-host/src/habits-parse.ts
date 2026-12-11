import type {
  CustomHabit,
  FreeRecord,
  HabitData,
  HabitRecord,
} from './habits-types';
import { isValidDate } from './habits-types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseRecord(value: unknown): HabitRecord | null {
  if (!isRecord(value)) return null;
  if (typeof value.habitId !== 'string' || !isValidDate(value.date)) {
    return null;
  }
  const raw = Number(value.value);
  if (!Number.isFinite(raw) || raw < 0 || raw > 1000000) return null;
  return {
    habitId: value.habitId,
    date: value.date,
    value: raw,
    note: typeof value.note === 'string' ? value.note.slice(0, 200) : '',
    updated: typeof value.updated === 'string' ? value.updated : '',
  };
}

function parseFreeRecord(value: unknown): FreeRecord | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string' ||
    !isValidDate(value.date) ||
    typeof value.name !== 'string'
  ) {
    return null;
  }
  const raw = Number(value.value);
  if (!Number.isFinite(raw) || raw < 0 || raw > 1000000) return null;
  return {
    id: value.id,
    date: value.date,
    name: value.name.slice(0, 40),
    value: raw,
    unit: typeof value.unit === 'string' ? value.unit.slice(0, 10) : '个',
    note: typeof value.note === 'string' ? value.note.slice(0, 200) : '',
    updated: typeof value.updated === 'string' ? value.updated : '',
  };
}

function parsePause(value: unknown): { from: string; to: string | null } | null {
  if (!isRecord(value) || !isValidDate(value.from)) return null;
  return {
    from: value.from,
    to: isValidDate(value.to) ? value.to : null,
  };
}

function parseCustomHabit(value: unknown): CustomHabit | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.id !== 'string' ||
    typeof value.name !== 'string' ||
    !isValidDate(value.since)
  ) {
    return null;
  }
  const pauses = (Array.isArray(value.pauses) ? value.pauses : [])
    .map(parsePause)
    .filter((item): item is { from: string; to: string | null } => !!item);
  // 兼容早期数据：单个 archivedAt 视为仍在停用的区间
  if (pauses.length === 0 && isValidDate(value.archivedAt)) {
    pauses.push({ from: value.archivedAt, to: null });
  }
  return {
    id: value.id,
    name: value.name.slice(0, 40),
    unit: typeof value.unit === 'string' ? value.unit.slice(0, 10) : '个',
    since: value.since,
    pauses,
    sort: typeof value.sort === 'number' ? value.sort : 0,
    created: typeof value.created === 'string' ? value.created : '',
  };
}

/**
 * 只持久化记录与自定义项；内置打卡项定义在代码里（habits-presets）。
 * 旧 v2 文件缺少的新数组按空处理；结构类型不对仍视为损坏。
 */
export function parseHabitData(value: unknown): HabitData | undefined {
  if (!isRecord(value)) return undefined;
  if (!Array.isArray(value.records)) return undefined;
  if ('habits' in value && !Array.isArray(value.habits)) return undefined;
  if ('freeRecords' in value && !Array.isArray(value.freeRecords)) {
    return undefined;
  }
  if ('customHabits' in value && !Array.isArray(value.customHabits)) {
    return undefined;
  }
  const records = value.records
    .map(parseRecord)
    .filter((item): item is HabitRecord => item !== null);
  const freeRecords = ((value.freeRecords as unknown[]) ?? [])
    .map(parseFreeRecord)
    .filter((item): item is FreeRecord => item !== null);
  const customHabits = ((value.customHabits as unknown[]) ?? [])
    .map(parseCustomHabit)
    .filter((item): item is CustomHabit => item !== null);
  return { version: 3, records, freeRecords, customHabits };
}

export function normalizeName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new Error('名称不能为空');
  return name.slice(0, 40);
}

export function normalizeUnit(value: unknown): string {
  const unit = typeof value === 'string' ? value.trim() : '';
  return (unit || '个').slice(0, 10);
}

export function normalizeValue(value: unknown): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw < 0) throw new Error('数值无效');
  return Math.min(raw, 1000000);
}
