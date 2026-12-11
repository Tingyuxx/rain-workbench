import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HabitsV4Store } from '../../apps/desktop-host/src/habits-v4-store';
import { logicalTodayKey } from '../../apps/desktop-host/src/habits-v4-types';

let dir: string;
let store: HabitsV4Store;

function today(): string {
  return logicalTodayKey(new Date(), 4);
}

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'workbench-habits-v4-'));
  store = new HabitsV4Store(dir);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('habits v4 store', () => {
  it('creates a habit, logs a check-in and a quick record', async () => {
    const habit = await store.saveHabit({
      name: '俯卧撑',
      schedule: { type: 'daily' },
      goal: { type: 'atLeast', target: 30, unit: '个' },
    });
    await store.saveLog({
      habitId: habit.id,
      date: today(),
      value: 35,
      note: '三组',
    });
    await store.saveQuick({
      date: today(),
      name: '拉伸',
      value: 10,
      unit: '分钟',
    });

    const reloaded = new HabitsV4Store(dir);
    const state = await reloaded.state();
    expect(state.version).toBe(4);
    expect(state.habits).toHaveLength(1);
    expect(state.logs[0]).toMatchObject({ value: 35, note: '三组' });
    expect(state.quickLogs[0]).toMatchObject({ name: '拉伸', value: 10 });
  });

  it('skips a day and prevents future logs', async () => {
    const habit = await store.saveHabit({
      name: '早睡',
      schedule: { type: 'daily' },
      goal: { type: 'check' },
    });
    await store.saveLog({
      habitId: habit.id,
      date: today(),
      value: 1,
      skipped: true,
    });
    const state = await store.state();
    expect(state.logs[0]).toMatchObject({ skipped: true, value: 0 });

    await expect(
      store.saveLog({
        habitId: habit.id,
        date: '2999-01-01',
        value: 1,
      }),
    ).rejects.toThrow('未来');
  });

  it('migrates v3 data and writes a backup on first save', async () => {
    const v3 = {
      version: 3,
      records: [
        {
          habitId: 'custom-1',
          date: '2026-12-07',
          value: 30,
          note: '',
          updated: '2026-12-07T00:00:00.000Z',
        },
      ],
      freeRecords: [],
      customHabits: [
        {
          id: 'custom-1',
          name: '深蹲',
          unit: '个',
          since: '2026-12-01',
          pauses: [],
          sort: 0,
          created: '2026-12-01T00:00:00.000Z',
        },
      ],
    };
    await fs.writeFile(
      path.join(dir, 'data.json'),
      JSON.stringify(v3),
      'utf8',
    );

    const migrated = new HabitsV4Store(dir);
    const state = await migrated.state();
    expect(state.version).toBe(4);
    expect(state.habits[0]).toMatchObject({ id: 'custom-1', name: '深蹲' });
    expect(state.logs).toHaveLength(1);

    await migrated.saveQuick({
      date: today(),
      name: '拉伸',
      value: 5,
      unit: '分钟',
    });
    const files = await fs.readdir(dir);
    expect(files.some((name) => name.startsWith('data.v3.backup.'))).toBe(true);

    const upgraded = JSON.parse(
      await fs.readFile(path.join(dir, 'data.json'), 'utf8'),
    );
    expect(upgraded.version).toBe(4);
    expect(upgraded.habits).toHaveLength(1);
  });

  it('rejects corrupted v4 files without overwriting them', async () => {
    const file = path.join(dir, 'data.json');
    const broken = JSON.stringify({
      version: 4,
      habits: [{ id: 'x', name: 'bad', schedule: { type: 'nope' } }],
      logs: [],
      quickLogs: [],
      groups: [],
    });
    await fs.writeFile(file, broken, 'utf8');
    const corrupted = new HabitsV4Store(dir);
    await expect(corrupted.state()).rejects.toThrow('打卡数据读取失败');
    expect(await fs.readFile(file, 'utf8')).toBe(broken);
  });

  it('archives, reorders and groups habits', async () => {
    const first = await store.saveHabit({
      name: '阅读',
      schedule: { type: 'daily' },
      goal: { type: 'duration', minutes: 20 },
    });
    const second = await store.saveHabit({
      name: '跑步',
      schedule: { type: 'timesPerWeek', times: 3 },
      goal: { type: 'duration', minutes: 30 },
    });
    const group = await store.saveGroup({ name: '训练' });
    await store.saveHabit({
      id: second.id,
      name: '跑步',
      schedule: { type: 'timesPerWeek', times: 3 },
      goal: { type: 'duration', minutes: 30 },
      groupId: group.id,
    });
    await store.reorderHabits([second.id, first.id]);
    await store.archiveHabit(first.id, true);

    const state = await store.state();
    expect(state.habits[0].id).toBe(second.id);
    expect(state.habits[0].groupId).toBe(group.id);
    expect(state.habits[1].archivedAt).toBe(today());

    await store.archiveHabit(first.id, false);
    const restored = (await store.state()).habits.find(
      (item) => item.id === first.id,
    );
    expect(restored?.archivedAt).toBeNull();
    expect(restored?.pauses).toContainEqual({ from: today(), to: today() });

    await store.deleteGroup(group.id);
    expect((await store.state()).habits[0].groupId).toBeNull();
  });

  it('writes a backup before importing data', async () => {
    await store.saveHabit({
      name: '阅读',
      schedule: { type: 'daily' },
      goal: { type: 'check' },
    });
    const current = await store.state();
    await store.importData(current, 'replace');
    const files = await fs.readdir(dir);
    expect(files.some((name) => name.startsWith('data.backup.'))).toBe(true);
    expect((await store.state()).habits).toHaveLength(1);
  });

  it('restores deleted habits, logs and group membership by id', async () => {
    const group = await store.saveGroup({ name: '训练' });
    const habit = await store.saveHabit({
      name: '拉伸',
      schedule: { type: 'daily' },
      goal: { type: 'duration', minutes: 15 },
      groupId: group.id,
      createdAt: '2026-12-01',
      sort: 5,
      pauses: [{ from: '2026-12-02', to: '2026-12-03' }],
    });
    await store.saveLog({ habitId: habit.id, date: today(), value: 15 });
    const removedHabit = await store.deleteHabit(habit.id);
    expect((await store.state()).logs).toHaveLength(0);

    const { habit: snapshot } = removedHabit;
    await store.saveHabit({
      id: snapshot.id,
      name: snapshot.name,
      icon: snapshot.icon,
      color: snapshot.color,
      groupId: snapshot.groupId,
      schedule: snapshot.schedule,
      goal: snapshot.goal,
      noteEnabled: snapshot.noteEnabled,
      createdAt: snapshot.createdAt,
      archivedAt: snapshot.archivedAt,
      pauses: snapshot.pauses,
      sort: snapshot.sort,
    });
    for (const log of removedHabit.logs) await store.saveLog(log);
    let state = await store.state();
    expect(state.habits[0]).toMatchObject({
      id: habit.id,
      createdAt: '2026-12-01',
      sort: 5,
      pauses: [{ from: '2026-12-02', to: '2026-12-03' }],
    });
    expect(state.logs).toHaveLength(1);

    const removedGroup = await store.deleteGroup(group.id);
    expect((await store.state()).habits[0].groupId).toBeNull();
    await store.saveGroup({ id: group.id, name: '训练' });
    for (const member of removedGroup.habits) {
      await store.saveHabit({
        id: member.id,
        name: member.name,
        icon: member.icon,
        color: member.color,
        groupId: member.groupId,
        schedule: member.schedule,
        goal: member.goal,
        noteEnabled: member.noteEnabled,
      });
    }
    state = await store.state();
    expect(state.groups[0].id).toBe(group.id);
    expect(state.habits[0].groupId).toBe(group.id);
  });
});
