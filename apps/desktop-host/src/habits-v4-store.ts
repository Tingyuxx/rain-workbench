import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { JsonStore } from '@workbench/storage';
import type { HabitPreset } from './habits-types';
import { parseHabitData } from './habits-parse';
import type {
  HabitDataV4,
  HabitGoalV4,
  HabitGroupV4,
  HabitLogV4,
  HabitScheduleV4,
  HabitSettingsV4,
  HabitV4,
  QuickLogV4,
} from './habits-v4-types';
import {
  emptyHabitData,
  isValidDateKey,
  logicalTodayKey,
} from './habits-v4-types';
import { parseHabitDataV4 } from './habits-v4-parse';
import { migrateV3ToV4 } from './habits-v4-migrate';
import { applyImport as applyImportData } from './habits-v4-export';

export interface SaveHabitInput {
  id?: string;
  name: string;
  icon?: string;
  color?: string;
  groupId?: string | null;
  schedule: HabitScheduleV4;
  goal: HabitGoalV4;
  noteEnabled?: boolean;
}

export interface SaveLogInput {
  habitId: string;
  date: string;
  value: number;
  note?: string;
  skipped?: boolean;
}

export interface SaveQuickInput {
  id?: string;
  date: string;
  name: string;
  value: number;
  unit?: string;
  note?: string;
}

function normalizeName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new Error('名称不能为空');
  return name.slice(0, 40);
}

function normalizeValue(value: unknown): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw < 0) throw new Error('数值无效');
  return Math.min(raw, 1_000_000);
}

function normalizeNote(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 200) : '';
}

export class HabitsV4Store {
  private readonly json: JsonStore<HabitDataV4>;
  private readonly dataPath: string;
  private readonly builtinPresets: HabitPreset[];
  private data: HabitDataV4 | null = null;
  private migratedFromV3 = false;
  private backupDone = false;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(dataDir: string, builtinPresets: HabitPreset[] = []) {
    this.dataPath = path.join(dataDir, 'data.json');
    this.builtinPresets = builtinPresets;
    this.json = new JsonStore(
      this.dataPath,
      (value) => this.parse(value),
    );
  }

  private parse(value: unknown): HabitDataV4 | undefined {
    const v4 = parseHabitDataV4(value);
    if (v4) return v4;
    const v3 = parseHabitData(value);
    if (!v3) return undefined;
    this.migratedFromV3 = true;
    return migrateV3ToV4(v3, this.builtinPresets);
  }

  private load(): HabitDataV4 {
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
      this.data = result.value ?? emptyHabitData();
    }
    return this.data;
  }

  private async backupV3(): Promise<void> {
    if (this.backupDone || !this.migratedFromV3) return;
    try {
      const raw = await fs.readFile(this.dataPath, 'utf8');
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const target = path.join(
        path.dirname(this.dataPath),
        `data.v3.backup.${stamp}.json`,
      );
      await fs.writeFile(target, raw, 'utf8');
      this.backupDone = true;
    } catch (error) {
      // 原文件不存在或读取失败时不阻断迁移；没有旧数据也就无需备份
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.warn('[habits-v4] 迁移备份失败:', error);
      }
      this.backupDone = true;
    }
  }

  private persist(): Promise<void> {
    const next = this.writeChain
      .catch(() => {})
      .then(async () => {
        await this.backupV3();
        await this.json.write(this.load());
      });
    this.writeChain = next;
    return next;
  }

  async state(): Promise<HabitDataV4> {
    return structuredClone(this.load());
  }

  private ensureHabit(id: string): HabitV4 {
    const habit = this.load().habits.find((item) => item.id === id);
    if (!habit) throw new Error('习惯不存在');
    return habit;
  }

  private assertWritableDate(date: unknown): string {
    if (!isValidDateKey(date)) throw new Error('日期无效');
    const data = this.load();
    if (date > logicalTodayKey(new Date(), data.settings.dayStartHour)) {
      throw new Error('不能记录未来日期');
    }
    return date;
  }

  async saveHabit(input: SaveHabitInput): Promise<HabitV4> {
    const data = this.load();
    const name = normalizeName(input.name);
    const today = logicalTodayKey(new Date(), data.settings.dayStartHour);

    if (input.id) {
      const existing = data.habits.find((item) => item.id === input.id);
      if (existing) {
        existing.name = name;
        existing.icon = input.icon ?? existing.icon;
        existing.color = input.color ?? existing.color;
        existing.groupId =
          input.groupId === undefined ? existing.groupId : input.groupId;
        existing.schedule = input.schedule;
        existing.goal = input.goal;
        if (input.noteEnabled !== undefined) {
          existing.noteEnabled = input.noteEnabled;
        }
        await this.persist();
        return structuredClone(existing);
      }
    }

    const habit: HabitV4 = {
      id: input.id ?? `habit-${randomUUID()}`,
      name,
      icon: input.icon ?? 'circle',
      color: input.color ?? '#3f7d95',
      groupId: input.groupId ?? null,
      schedule: input.schedule,
      goal: input.goal,
      noteEnabled: input.noteEnabled ?? true,
      createdAt: today,
      archivedAt: null,
      pauses: [],
      sort: data.habits.reduce((max, item) => Math.max(max, item.sort + 1), 0),
    };
    data.habits.push(habit);
    await this.persist();
    return structuredClone(habit);
  }

  async archiveHabit(id: string, archived: boolean): Promise<HabitV4> {
    const data = this.load();
    const habit = this.ensureHabit(id);
    habit.archivedAt = archived
      ? logicalTodayKey(new Date(), data.settings.dayStartHour)
      : null;
    await this.persist();
    return structuredClone(habit);
  }

  async deleteHabit(
    id: string,
  ): Promise<{ habit: HabitV4; logs: HabitLogV4[] }> {
    const data = this.load();
    const habit = this.ensureHabit(id);
    const logs = data.logs.filter((log) => log.habitId === id);
    data.habits = data.habits.filter((item) => item.id !== id);
    data.logs = data.logs.filter((log) => log.habitId !== id);
    await this.persist();
    return { habit: structuredClone(habit), logs: structuredClone(logs) };
  }

  async reorderHabits(ids: string[]): Promise<void> {
    const data = this.load();
    const rank = new Map(ids.map((id, index) => [id, index]));
    data.habits = data.habits
      .slice()
      .sort(
        (a, b) =>
          (rank.get(a.id) ?? ids.length + a.sort) -
          (rank.get(b.id) ?? ids.length + b.sort),
      )
      .map((habit, index) => ({ ...habit, sort: index }));
    await this.persist();
  }

  async saveGroup(input: {
    id?: string;
    name: string;
  }): Promise<HabitGroupV4> {
    const data = this.load();
    const name = normalizeName(input.name);
    if (input.id) {
      const group = data.groups.find((item) => item.id === input.id);
      if (group) {
        group.name = name;
        await this.persist();
        return { ...group };
      }
    }
    const group: HabitGroupV4 = {
      id: input.id ?? `group-${randomUUID()}`,
      name,
      sort: data.groups.reduce((max, item) => Math.max(max, item.sort + 1), 0),
    };
    data.groups.push(group);
    await this.persist();
    return { ...group };
  }

  async deleteGroup(
    id: string,
  ): Promise<{ group: HabitGroupV4; habits: HabitV4[] }> {
    const data = this.load();
    const group = data.groups.find((item) => item.id === id);
    if (!group) throw new Error('分组不存在');
    const habits = structuredClone(
      data.habits.filter((habit) => habit.groupId === id),
    );
    data.groups = data.groups.filter((item) => item.id !== id);
    for (const habit of data.habits) {
      if (habit.groupId === id) habit.groupId = null;
    }
    await this.persist();
    return { group: { ...group }, habits };
  }

  async saveLog(input: SaveLogInput): Promise<HabitLogV4> {
    const data = this.load();
    this.ensureHabit(input.habitId);
    const date = this.assertWritableDate(input.date);
    const skipped = input.skipped === true;
    const value = skipped ? 0 : normalizeValue(input.value);
    const note = normalizeNote(input.note);
    const updated = new Date().toISOString();

    const existing = data.logs.find(
      (log) => log.habitId === input.habitId && log.date === date,
    );
    if (existing) {
      existing.value = value;
      existing.note = note;
      existing.skipped = skipped;
      existing.updated = updated;
      await this.persist();
      return { ...existing };
    }
    const log: HabitLogV4 = {
      habitId: input.habitId,
      date,
      value,
      note,
      skipped,
      updated,
    };
    data.logs.push(log);
    await this.persist();
    return { ...log };
  }

  async removeLog(habitId: string, date: string): Promise<void> {
    const data = this.load();
    data.logs = data.logs.filter(
      (log) => !(log.habitId === habitId && log.date === date),
    );
    await this.persist();
  }

  async saveQuick(input: SaveQuickInput): Promise<QuickLogV4> {
    const data = this.load();
    const date = this.assertWritableDate(input.date);
    const name = normalizeName(input.name);
    const value = normalizeValue(input.value);
    const unit = (input.unit?.trim() || '个').slice(0, 10);
    const note = normalizeNote(input.note);
    const updated = new Date().toISOString();

    if (input.id) {
      const existing = data.quickLogs.find((item) => item.id === input.id);
      if (existing) {
        existing.date = date;
        existing.name = name;
        existing.value = value;
        existing.unit = unit;
        existing.note = note;
        existing.updated = updated;
        await this.persist();
        return { ...existing };
      }
    }

    const quick: QuickLogV4 = {
      id: input.id ?? `quick-${randomUUID()}`,
      date,
      name,
      value,
      unit,
      note,
      updated,
    };
    data.quickLogs.push(quick);
    await this.persist();
    return { ...quick };
  }

  async removeQuick(id: string): Promise<void> {
    const data = this.load();
    data.quickLogs = data.quickLogs.filter((item) => item.id !== id);
    await this.persist();
  }

  async importData(
    incoming: HabitDataV4,
    mode: 'merge' | 'replace',
  ): Promise<HabitDataV4> {
    // 导入前先落一份完整备份，替换模式尤其需要可回退
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(path.dirname(this.dataPath), `data.backup.${stamp}.json`);
    await fs.writeFile(target, JSON.stringify(this.load(), null, 2), 'utf8');
    this.data = applyImportData(this.load(), incoming, mode);
    await this.persist();
    return this.state();
  }

  async saveSettings(patch: Partial<HabitSettingsV4>): Promise<HabitSettingsV4> {
    const data = this.load();
    if (patch.dayStartHour !== undefined) {
      if (
        !Number.isInteger(patch.dayStartHour) ||
        patch.dayStartHour < 0 ||
        patch.dayStartHour > 12
      ) {
        throw new Error('一天的起始小时无效');
      }
      data.settings.dayStartHour = patch.dayStartHour;
    }
    if (patch.allowSkip !== undefined) {
      data.settings.allowSkip = patch.allowSkip;
    }
    await this.persist();
    return { ...data.settings };
  }
}
