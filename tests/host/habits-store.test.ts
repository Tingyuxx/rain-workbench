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
  it('saves habits with defaults and persists across instances', async () => {
    const saved = await store.saveHabit({
      name: '阅读',
      frequency: { type: 'daily' },
      target: { type: 'duration', minutes: 30 },
    });
    expect(saved).toMatchObject({
      name: '阅读',
      archived: false,
      paused: false,
      sort: 0,
    });

    const reloaded = new HabitsStore(dir);
    const state = await reloaded.state();
    expect(state.habits[0]?.name).toBe('阅读');
  });

  it('checks in, overwrites and removes a record', async () => {
    const habit = await store.saveHabit({
      name: '喝水',
      frequency: { type: 'daily' },
      target: { type: 'count', amount: 8, unit: '杯' },
    });

    await store.checkIn({ habitId: habit.id, date: '2026-12-07', value: 3 });
    await store.checkIn({
      habitId: habit.id,
      date: '2026-12-07',
      value: 8,
      note: '完成',
    });
    let state = await store.state();
    expect(state.records).toHaveLength(1);
    expect(state.records[0]).toMatchObject({ value: 8, note: '完成' });

    await store.uncheck({ habitId: habit.id, date: '2026-12-07' });
    state = await store.state();
    expect(state.records).toHaveLength(0);
  });

  it('archives and pauses habits', async () => {
    const habit = await store.saveHabit({
      name: '早睡',
      frequency: { type: 'daily' },
      target: { type: 'check' },
    });

    const archived = await store.setHabitStatus({
      id: habit.id,
      archived: true,
    });
    expect(archived.archived).toBe(true);
    const paused = await store.setHabitStatus({ id: habit.id, paused: true });
    expect(paused.paused).toBe(true);
  });

  it('deletes a habit together with its records', async () => {
    const habit = await store.saveHabit({
      name: '冥想',
      frequency: { type: 'daily' },
      target: { type: 'check' },
    });
    await store.checkIn({ habitId: habit.id, date: '2026-12-07' });

    await store.deleteHabit(habit.id);

    const state = await store.state();
    expect(state.habits).toHaveLength(0);
    expect(state.records).toHaveLength(0);
  });

  it('rejects invalid names, frequencies and dates', async () => {
    await expect(
      store.saveHabit({
        name: ' ',
        frequency: { type: 'daily' },
        target: { type: 'check' },
      }),
    ).rejects.toThrow('名称');
    await expect(
      store.saveHabit({
        name: '坏频率',
        frequency: { type: 'weekly', times: 9 },
        target: { type: 'check' },
      }),
    ).rejects.toThrow('频率');

    const habit = await store.saveHabit({
      name: '检查',
      frequency: { type: 'daily' },
      target: { type: 'check' },
    });
    await expect(
      store.checkIn({ habitId: habit.id, date: '2026-13-01' }),
    ).rejects.toThrow('日期');
  });

  it('rejects check-ins for future dates', async () => {
    const habit = await store.saveHabit({
      name: '不穿越',
      frequency: { type: 'daily' },
      target: { type: 'check' },
    });

    await expect(
      store.checkIn({ habitId: habit.id, date: dateKey(1) }),
    ).rejects.toThrow('未来');
    await expect(
      store.checkIn({ habitId: habit.id, date: dateKey(0) }),
    ).resolves.toMatchObject({ date: dateKey(0) });
  });

  it('refuses to overwrite a structurally invalid data file', async () => {
    const file = path.join(dir, 'data.json');
    await fs.writeFile(
      file,
      JSON.stringify({ habits: {}, records: [] }),
      'utf8',
    );

    const corrupted = new HabitsStore(dir);
    await expect(corrupted.state()).rejects.toThrow('打卡数据读取失败');
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toEqual({
      habits: {},
      records: [],
    });
  });

  it('refuses to overwrite a corrupted data file', async () => {
    const file = path.join(dir, 'data.json');
    await fs.writeFile(file, '{broken', 'utf8');

    const corrupted = new HabitsStore(dir);
    await expect(corrupted.state()).rejects.toThrow('打卡数据读取失败');
    expect(await fs.readFile(file, 'utf8')).toBe('{broken');
  });
});
