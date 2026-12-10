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
    expect(state.version).toBe(2);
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

  it('refuses to overwrite corrupted data files', async () => {
    const file = path.join(dir, 'data.json');
    for (const broken of [
      '{broken',
      JSON.stringify({ habits: {}, records: [] }),
      JSON.stringify({ records: 'nope' }),
    ]) {
      await fs.writeFile(file, broken, 'utf8');
      const corrupted = new HabitsStore(dir);
      await expect(corrupted.state()).rejects.toThrow('打卡数据读取失败');
      expect(await fs.readFile(file, 'utf8')).toBe(broken);
    }
  });
});
