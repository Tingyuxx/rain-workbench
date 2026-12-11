import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { JsonStore } from '@workbench/storage';
import type {
  CustomHabit,
  FreeRecord,
  HabitData,
  HabitRecord,
} from './habits-types';
import { isValidDate } from './habits-types';
import {
  normalizeName,
  normalizeUnit,
  normalizeValue,
  parseHabitData,
} from './habits-parse';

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
    this.json = new JsonStore(
      path.join(dataDir, 'data.json'),
      parseHabitData,
    );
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
      this.data = result.value ?? {
        version: 3,
        records: [],
        freeRecords: [],
        customHabits: [],
      };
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
    return {
      version: 3,
      records: [...data.records],
      freeRecords: [...data.freeRecords],
      customHabits: [...data.customHabits],
    };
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

  private assertWritableDate(date: unknown): string {
    if (!isValidDate(date)) throw new Error('日期无效');
    if (date > localTodayKey()) throw new Error('不能记录未来日期');
    return date;
  }

  private upsertRecord(
    data: HabitData,
    habitId: string,
    date: string,
    value: number,
    note: string,
    updated: string,
  ): HabitRecord {
    const existing = data.records.find(
      (record) => record.habitId === habitId && record.date === date,
    );
    if (existing) {
      existing.value = value;
      existing.note = note;
      existing.updated = updated;
      return existing;
    }
    const record: HabitRecord = {
      habitId,
      date,
      value,
      note,
      updated,
    };
    data.records.push(record);
    return record;
  }

  /**
   * 自由打卡一次写入：
   * - persist=true 时复用同名同单位的活动常用项（或新建），并写入当天记录
   * - persist=false 时只写当天临时记录
   */
  async quickAdd(input: {
    date: string;
    name: string;
    value: number;
    unit?: string;
    note?: string;
    persist?: boolean;
  }): Promise<{
    freeRecord?: FreeRecord;
    customHabit?: CustomHabit;
    record?: HabitRecord;
  }> {
    const data = this.load();
    const date = this.assertWritableDate(input.date);
    const name = normalizeName(input.name);
    const unit = normalizeUnit(input.unit);
    const value = normalizeValue(input.value);
    const note = (input.note ?? '').trim().slice(0, 200);
    const updated = new Date().toISOString();

    let result: {
      freeRecord?: FreeRecord;
      customHabit?: CustomHabit;
      record?: HabitRecord;
    };

    if (input.persist) {
      let custom = data.customHabits.find(
        (item) =>
          item.name === name &&
          item.unit === unit &&
          !item.pauses.some((pause) => !pause.to),
      );
      if (!custom) {
        // 同名同单位的历史常用项还在停用中：直接恢复它，避免产生重复项
        custom = data.customHabits.find(
          (item) => item.name === name && item.unit === unit,
        );
        if (custom) {
          for (const pause of custom.pauses) {
            // 补记停用期之前的日期不恢复到未来
            if (!pause.to && date >= pause.from) pause.to = date;
          }
        }
      }
      if (!custom) {
        custom = {
          id: `custom-${randomUUID()}`,
          name,
          unit,
          since: date,
          pauses: [],
          sort: data.customHabits.reduce(
            (max, item) => Math.max(max, item.sort + 1),
            0,
          ),
          created: updated,
        };
        data.customHabits.push(custom);
      }
      const record = this.upsertRecord(
        data,
        custom.id,
        date,
        value,
        note,
        updated,
      );
      result = { customHabit: { ...custom }, record: { ...record } };
    } else {
      let free = data.freeRecords.find(
        (item) =>
          item.date === date && item.name === name && item.unit === unit,
      );
      if (!free) {
        free = {
          id: `free-${randomUUID()}`,
          date,
          name,
          unit,
          value,
          note,
          updated,
        };
        data.freeRecords.push(free);
      } else {
        free.value = value;
        free.note = note;
        free.updated = updated;
      }
      result = { freeRecord: { ...free } };
    }

    await this.persist();
    return result;
  }

  async saveFree(input: {
    id?: string;
    date: string;
    name: string;
    value: number;
    unit?: string;
    note?: string;
  }): Promise<FreeRecord> {
    const data = this.load();
    const date = this.assertWritableDate(input.date);
    const name = normalizeName(input.name);
    const unit = normalizeUnit(input.unit);
    const value = normalizeValue(input.value);
    const note = (input.note ?? '').trim().slice(0, 200);
    const updated = new Date().toISOString();

    const existing = input.id
      ? data.freeRecords.find((item) => item.id === input.id)
      : undefined;
    if (existing) {
      existing.date = date;
      existing.name = name;
      existing.unit = unit;
      existing.value = value;
      existing.note = note;
      existing.updated = updated;
      await this.persist();
      return { ...existing };
    }

    const record: FreeRecord = {
      id: `free-${randomUUID()}`,
      date,
      name,
      unit,
      value,
      note,
      updated,
    };
    data.freeRecords.push(record);
    await this.persist();
    return { ...record };
  }

  async deleteFree(id: string): Promise<void> {
    const data = this.load();
    data.freeRecords = data.freeRecords.filter((item) => item.id !== id);
    await this.persist();
  }

  async archiveCustom(input: {
    id: string;
    archived: boolean;
  }): Promise<CustomHabit> {
    const data = this.load();
    const custom = data.customHabits.find((item) => item.id === input.id);
    if (!custom) throw new Error('常用项不存在');
    const today = localTodayKey();
    const open = custom.pauses.find((pause) => !pause.to);
    if (input.archived) {
      if (!open) custom.pauses.push({ from: today, to: null });
    } else {
      for (const pause of custom.pauses) {
        if (!pause.to) pause.to = today;
      }
    }
    await this.persist();
    return { ...custom, pauses: custom.pauses.map((pause) => ({ ...pause })) };
  }

  hasCustomHabit(id: string): boolean {
    return this.load().customHabits.some((item) => item.id === id);
  }
}
