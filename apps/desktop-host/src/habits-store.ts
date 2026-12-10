import path from 'node:path';
import { JsonStore } from '@workbench/storage';
import type { HabitData, HabitRecord } from './habits-types';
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

/**
 * 只持久化记录，打卡项定义在代码里（habits-presets）。
 * 旧文件里的 `habits` 字段会被忽略，但结构类型不对仍视为损坏。
 */
function parseData(value: unknown): HabitData | undefined {
  if (!isRecord(value)) return undefined;
  if (!Array.isArray(value.records)) return undefined;
  if ('habits' in value && !Array.isArray(value.habits)) return undefined;
  const records = value.records
    .map(parseRecord)
    .filter((item): item is HabitRecord => item !== null);
  return { version: 2, records };
}

function localTodayKey(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export class HabitsStore {
  private readonly json: JsonStore<HabitData>;
  private data: HabitData | null = null;
  private writeChain: Promise<void> = Promise.resolve();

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
      this.data = result.value ?? { version: 2, records: [] };
    }
    return this.data;
  }

  private persist(): Promise<void> {
    // 串行写盘：并发打卡时避免旧快照的 rename 排在后面覆盖新快照
    const next = this.writeChain
      .catch(() => {})
      .then(() => this.json.write(this.load()));
    this.writeChain = next;
    return next;
  }

  async state(): Promise<HabitData> {
    const data = this.load();
    return { version: 2, records: [...data.records] };
  }

  async checkIn(input: {
    habitId: string;
    date: string;
    value?: number;
    note?: string;
  }): Promise<HabitRecord> {
    const data = this.load();
    if (!isValidDate(input.date)) throw new Error('日期无效');
    if (input.date > localTodayKey()) {
      throw new Error('不能给未来日期打卡');
    }

    const existing = data.records.find(
      (record) =>
        record.habitId === input.habitId && record.date === input.date,
    );

    // 省略 value 时沿用旧值：只改备注不会把数量/时长覆盖成 1
    const raw =
      input.value === undefined
        ? (existing?.value ?? 1)
        : Number(input.value);
    if (!Number.isFinite(raw)) throw new Error('数值无效');
    const value = Math.min(Math.max(raw, 0), 1000000);
    const note =
      input.note === undefined
        ? (existing?.note ?? '')
        : input.note.slice(0, 200);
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
