import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitsStore } from '../../apps/desktop-host/src/habits-store';

let dir: string;
let store: HabitsStore;

function dateKey(offsetDays: number): string {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-habits-'));
  store = new HabitsStore(dir);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('habits store', () => {
  it('creates a record and persists across instances', async () => {
    await store.checkIn({ habitId: 'water', date: '2026-12-01', value: 3 });

    const reloaded = new HabitsStore(dir);
    const state = await reloaded.state();
    expect(state.version).toBe(3);
    expect(state.freeRecords).toEqual([]);
    expect(state.customHabits).toEqual([]);
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({
      habitId: 'water',
      date: '2026-12-01',
      value: 3,
    });
  });

  it('overwrites a record but keeps omitted value and note', async () => {
    await store.checkIn({
      habitId: 'water',
      date: '2026-12-01',
      value: 3,
      note: '第一句',
    });

    await store.checkIn({ habitId: 'water', date: '2026-12-01', note: '第二句' });
    let state = await store.state();
    expect(state.records[0]).toMatchObject({ value: 3, note: '第二句' });

    await store.checkIn({ habitId: 'water', date: '2026-12-01', value: 5 });
    state = await store.state();
    expect(state.records[0]).toMatchObject({ value: 5, note: '第二句' });
  });

  it('removes a record', async () => {
    await store.checkIn({ habitId: 'water', date: '2026-12-01', value: 3 });
    await store.uncheck({ habitId: 'water', date: '2026-12-01' });
    const state = await store.state();
    expect(state.records).toHaveLength(0);
  });

  it('rejects invalid and future dates', async () => {
    await expect(
      store.checkIn({ habitId: 'water', date: '2026-13-01' }),
    ).rejects.toThrow('日期');
    await expect(
      store.checkIn({ habitId: 'water', date: dateKey(1) }),
    ).rejects.toThrow('未来');
    await expect(
      store.checkIn({ habitId: 'water', date: dateKey(0) }),
    ).resolves.toMatchObject({ date: dateKey(0) });
  });

  it('reads legacy files with habits and keeps only records', async () => {
    const file = path.join(dir, 'data.json');
    await fs.writeFile(
      file,
      JSON.stringify({
        habits: [{ id: 'water', name: '喝水' }],
        records: [
          {
            habitId: 'water',
            date: '2026-01-01',
            value: 4,
            note: '',
            updated: '',
          },
        ],
      }),
      'utf8',
    );

    const legacy = new HabitsStore(dir);
    const state = await legacy.state();
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({ habitId: 'water', value: 4 });

    await legacy.uncheck({ habitId: 'water', date: '2026-01-01' });
    const written = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(written.habits).toBeUndefined();
    expect(written.records).toEqual([]);
  });

  it('quick-adds temporary and persistent entries', async () => {
    const today = dateKey(0);
    const temp = await store.quickAdd({
      date: today,
      name: '俯卧撑',
      value: 30,
      unit: '个',
      note: '3 组',
    });
    expect(temp.freeRecord).toMatchObject({
      name: '俯卧撑',
      value: 30,
      unit: '个',
      note: '3 组',
    });
    expect(temp.customHabit).toBeUndefined();

    const common = await store.quickAdd({
      date: today,
      name: '深蹲',
      value: 50,
      unit: '个',
      persist: true,
    });
    expect(common.customHabit?.id).toMatch(/^custom-/);
    expect(common.record?.value).toBe(50);

    // 同名同单位再次保存为常用项时复用原定义
    const again = await store.quickAdd({
      date: today,
      name: '深蹲',
      value: 60,
      unit: '个',
      persist: true,
    });
    expect(again.customHabit?.id).toBe(common.customHabit?.id);

    const state = await store.state();
    expect(state.freeRecords).toHaveLength(1);
    expect(state.customHabits).toHaveLength(1);
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({ value: 60 });
  });

  it('edits and deletes temporary records', async () => {
    const today = dateKey(0);
    const temp = await store.quickAdd({
      date: today,
      name: '引体向上',
      value: 5,
      unit: '个',
    });

    await store.saveFree({
      id: temp.freeRecord?.id,
      date: today,
      name: '引体向上',
      value: 8,
      unit: '个',
      note: '最后一组',
    });
    let state = await store.state();
    expect(state.freeRecords[0]).toMatchObject({
      value: 8,
      note: '最后一组',
    });

    await store.deleteFree(state.freeRecords[0].id);
    state = await store.state();
    expect(state.freeRecords).toEqual([]);

    await expect(
      store.quickAdd({
        date: dateKey(1),
        name: '未来',
        value: 1,
      }),
    ).rejects.toThrow('未来');
  });

  it('archives and restores a custom habit', async () => {
    const today = dateKey(0);
    const added = await store.quickAdd({
      date: today,
      name: '平板支撑',
      value: 60,
      unit: '秒',
      persist: true,
    });
    const id = added.customHabit?.id as string;

    await store.archiveCustom({ id, archived: true });
    let state = await store.state();
    expect(state.customHabits[0].pauses).toEqual([
      { from: today, to: null },
    ]);

    await store.archiveCustom({ id, archived: false });
    state = await store.state();
    expect(state.customHabits[0].pauses).toEqual([
      { from: today, to: today },
    ]);

    // 停用后再次「存为常用项」复用原定义并恢复，不产生同名重复项
    await store.archiveCustom({ id, archived: true });
    const again = await store.quickAdd({
      date: today,
      name: '平板支撑',
      value: 90,
      unit: '秒',
      persist: true,
    });
    expect(again.customHabit?.id).toBe(id);
    const finalState = await store.state();
    expect(finalState.customHabits).toHaveLength(1);
    expect(finalState.customHabits[0].pauses.at(-1)?.to).toBe(today);
  });

  it('refuses to overwrite corrupted data files', async () => {
    const file = path.join(dir, 'data.json');
    for (const broken of [
      '{broken',
      JSON.stringify({ habits: {}, records: [] }),
      JSON.stringify({ records: 'nope' }),
      JSON.stringify({ records: [], freeRecords: {} }),
      JSON.stringify({ records: [], customHabits: 'nope' }),
    ]) {
      await fs.writeFile(file, broken, 'utf8');
      const corrupted = new HabitsStore(dir);
      await expect(corrupted.state()).rejects.toThrow('打卡数据读取失败');
      expect(await fs.readFile(file, 'utf8')).toBe(broken);
    }
  });
});
