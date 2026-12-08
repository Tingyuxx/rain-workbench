import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { JsonStore } from '@workbench/storage';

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

export interface HabitRecord {
  habitId: string;
  date: string;
  value: number;
  note: string;
  updated: string;
}

export interface HabitData {
  habits: Habit[];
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

function localTodayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseFrequency(value: unknown): HabitFrequency | null {
  if (!isRecord(value)) return null;
  if (value.type === 'daily') return { type: 'daily' };
  if (value.type === 'weekly') {
    const times = Number(value.times);
    if (!Number.isInteger(times) || times < 1 || times > 7) return null;
    return { type: 'weekly', times };
  }
  if (value.type === 'days') {
    const days = Array.isArray(value.days)
      ? [...new Set(value.days)].filter(
          (day): day is number =>
            Number.isInteger(day) && day >= 0 && day <= 6,
        )
      : [];
    return days.length > 0 ? { type: 'days', days } : null;
  }
  return null;
}

function parseTarget(value: unknown): HabitTarget | null {
  if (!isRecord(value)) return null;
  if (value.type === 'check') return { type: 'check' };
  if (value.type === 'count') {
    const amount = Number(value.amount);
    const unit = typeof value.unit === 'string' ? value.unit.trim() : '';
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) return null;
    return { type: 'count', amount, unit: unit.slice(0, 10) || '次' };
  }
  if (value.type === 'duration') {
    const minutes = Number(value.minutes);
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 1440) {
      return null;
    }
    return { type: 'duration', minutes };
  }
  return null;
}

function parseHabit(value: unknown): Habit | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || typeof value.name !== 'string') {
    return null;
  }
  const frequency = parseFrequency(value.frequency);
  const target = parseTarget(value.target);
  if (!frequency || !target) return null;
  return {
    id: value.id,
    name: value.name.slice(0, 40),
    frequency,
    target,
    created: typeof value.created === 'string' ? value.created : '',
    archived: value.archived === true,
    paused: value.paused === true,
    sort: typeof value.sort === 'number' ? value.sort : 0,
  };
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

function parseData(value: unknown): HabitData | undefined {
  if (!isRecord(value)) return undefined;
  // 顶层结构缺失视为文件损坏，避免被当成空库静默覆盖
  if (!Array.isArray(value.habits) || !Array.isArray(value.records)) {
    return undefined;
  }
  const habits = value.habits
    .map(parseHabit)
    .filter((item): item is Habit => item !== null);
  const records = value.records
    .map(parseRecord)
    .filter((item): item is HabitRecord => item !== null);
  return { habits, records };
}

export class HabitsStore {
  private readonly json: JsonStore<HabitData>;
  private data: HabitData | null = null;

  constructor(dataDir: string) {
    this.json = new JsonStore(path.join(dataDir, 'data.json'), parseData);
  }

  private load(): HabitData {
    if (!this.data) {
      const result = this.json.readSync();
      if (result.error) {
        throw new Error(
          `打卡数据读取失败，请检查 data.json：${
            result.error instanceof Error
              ? result.error.message
              : String(result.error)
          }`,
        );
      }
      this.data = result.value ?? { habits: [], records: [] };
    }
    return this.data;
  }

  private async persist(): Promise<void> {
    await this.json.write(this.load());
  }

  async state(): Promise<HabitData> {
    const data = this.load();
    return {
      habits: [...data.habits].sort((a, b) => a.sort - b.sort),
      records: [...data.records],
    };
  }

  async saveHabit(input: {
    id?: string;
    name: string;
    frequency: HabitFrequency;
    target: HabitTarget;
  }): Promise<Habit> {
    const data = this.load();
    const name = input.name.trim();
    if (!name) throw new Error('打卡名称不能为空');
    const frequency = parseFrequency(input.frequency);
    const target = parseTarget(input.target);
    if (!frequency) throw new Error('频率设置无效');
    if (!target) throw new Error('目标设置无效');

    if (input.id) {
      const existing = data.habits.find((habit) => habit.id === input.id);
      if (!existing) throw new Error('打卡项不存在');
      existing.name = name.slice(0, 40);
      existing.frequency = frequency;
      existing.target = target;
      await this.persist();
      return { ...existing };
    }

    const habit: Habit = {
      id: randomUUID(),
      name: name.slice(0, 40),
      frequency,
      target,
      created: new Date().toISOString(),
      archived: false,
      paused: false,
      sort: data.habits.reduce((max, item) => Math.max(max, item.sort + 1), 0),
    };
    data.habits.push(habit);
    await this.persist();
    return { ...habit };
  }

  async deleteHabit(id: string): Promise<void> {
    const data = this.load();
    data.habits = data.habits.filter((habit) => habit.id !== id);
    data.records = data.records.filter((record) => record.habitId !== id);
    await this.persist();
  }

  async setHabitStatus(input: {
    id: string;
    archived?: boolean;
    paused?: boolean;
  }): Promise<Habit> {
    const data = this.load();
    const habit = data.habits.find((item) => item.id === input.id);
    if (!habit) throw new Error('打卡项不存在');
    if (input.archived !== undefined) habit.archived = input.archived;
    if (input.paused !== undefined) habit.paused = input.paused;
    await this.persist();
    return { ...habit };
  }

  async checkIn(input: {
    habitId: string;
    date: string;
    value?: number;
    note?: string;
  }): Promise<HabitRecord> {
    const data = this.load();
    const habit = data.habits.find((item) => item.id === input.habitId);
    if (!habit) throw new Error('打卡项不存在');
    if (!isValidDate(input.date)) throw new Error('日期无效');
    if (input.date > localTodayKey()) {
      throw new Error('不能给未来日期打卡');
    }

    const value =
      input.value === undefined
        ? 1
        : Math.min(Math.max(Number(input.value), 0), 1000000);
    if (!Number.isFinite(value)) throw new Error('数值无效');

    const note = (input.note ?? '').slice(0, 200);
    const existing = data.records.find(
      (record) =>
        record.habitId === input.habitId && record.date === input.date,
    );
    const updated = new Date().toISOString();
    if (existing) {
      existing.value = value;
      existing.note = note;
      existing.updated = updated;
      await this.persist();
      return { ...existing };
    }

    const record: HabitRecord = {
      habitId: input.habitId,
      date: input.date,
      value,
      note,
      updated,
    };
    data.records.push(record);
    await this.persist();
    return { ...record };
  }

  async uncheck(input: { habitId: string; date: string }): Promise<void> {
    const data = this.load();
    if (!isValidDate(input.date)) throw new Error('日期无效');
    data.records = data.records.filter(
      (record) =>
        !(record.habitId === input.habitId && record.date === input.date),
    );
    await this.persist();
  }
}
